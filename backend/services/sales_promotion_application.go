package services

import (
	"app-sistem-akuntansi/models"
	"fmt"
	"math"
	"strings"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// applyPromotionsToDraftSale applies the server-calculated result before the
// draft is persisted. It stores a readable snapshot so issued invoices remain
// explainable even after a campaign later changes.
func (s *SalesServiceV2) applyPromotionsToDraftSale(tx *gorm.DB, sale *models.Sale, request models.SaleCreateRequest) error {
	if sale == nil {
		return fmt.Errorf("sale is required")
	}
	// PromotionCode is the calculated/audit snapshot exposed on the sale. Keep
	// the optional user selection in its own field so a later draft edit does
	// not accidentally turn an automatically-applied code list into a filter.
	if selection := strings.TrimSpace(sale.PromotionSelectionCode); selection != "" {
		request.PromotionCode = selection
	}

	// DiscountPercent is a legacy display field and can contain a previous
	// fixed promotion. Re-evaluation must start from the manual header rate,
	// otherwise an update would compound an old automatic discount.
	manualRate := saleManualHeaderDiscountPercent(sale)
	sale.ManualDiscountPercent = manualRate
	sale.DiscountPercent = manualRate
	request.DiscountPercent = manualRate

	var invoiceID *uint
	if sale.ID != 0 && sale.Type == models.SaleTypeInvoice {
		invoiceID = &sale.ID
	}
	result, err := NewSalesPromotionService(s.db).evaluateForDocument(tx, request, invoiceID)
	if err != nil {
		return err
	}
	if len(result.Lines) != len(sale.SaleItems) {
		return fmt.Errorf("promotion result does not match sales item count")
	}

	for index := range sale.SaleItems {
		line := result.Lines[index]
		item := &sale.SaleItems[index]
		item.ManualDiscountAmount = roundPromotionMoney(math.Max(0, line.ManualDiscountAmount))
		item.DiscountPercent = line.EffectiveDiscountPercent
		gross := float64(item.Quantity) * item.UnitPrice
		// The evaluator has already calculated the exact (money-rounded) amount.
		// Do not reconstruct it from DiscountPercent: that field has only two
		// decimal places in the database, so a fixed Rp500.000 discount on a
		// Rp6.000.000 line would otherwise be persisted as Rp499.800.
		item.DiscountAmount = roundPromotionMoney(math.Min(gross, math.Max(0, line.TotalDiscountAmount)))
		item.LineTotal = roundPromotionMoney(math.Max(0, gross-item.DiscountAmount))
	}

	// Retain DiscountPercent as a compatibility/display value, but persist the
	// exact header discount amount as the accounting source of truth. This is
	// required for fixed and cashback promotions, which cannot be represented
	// safely by a two-decimal percentage on arbitrary invoice totals.
	postLineSubtotal := salePromotionPostLineSubtotal(sale.SaleItems)
	headerDiscountAmount, headerPromotionAmount := applyHeaderPromotionApplications(
		postLineSubtotal,
		manualRate,
		result.HeaderApplications,
	)
	if len(result.HeaderApplications) > 0 && headerPromotionAmount > 0 {
		sale.PromotionHeaderDiscountAmount = headerPromotionAmount
		sale.DiscountAmount = headerDiscountAmount
		sale.DiscountPercent = promotionDisplayPercent(headerDiscountAmount, postLineSubtotal)
	} else {
		sale.PromotionHeaderDiscountAmount = 0
	}
	sale.PromotionDiscountAmount = roundPromotionMoney(result.LinePromotionDiscountAmount + headerPromotionAmount)
	sale.PromotionCode = strings.Join(promotionCodes(result), ", ")
	sale.PromotionSummary = promotionSummary(result)

	return nil
}

// saleManualHeaderDiscountPercent returns the persisted manual source of
// truth for new drafts. Older rows do not have ManualDiscountPercent; for
// those rows we retain the legacy effective percentage only when no promotion
// snapshot exists. If a legacy promotion snapshot exists, using its effective
// percentage would double-count a previous automatic promotion, so the
// conservative fallback is zero (or the recoverable exact manual remainder at
// header level).
func saleManualHeaderDiscountPercent(sale *models.Sale) float64 {
	if sale == nil {
		return 0
	}
	if sale.ManualDiscountPercent > promotionTolerance {
		return clampPromotionPercent(sale.ManualDiscountPercent)
	}
	if !saleHasPromotionSnapshot(sale) {
		return clampPromotionPercent(sale.DiscountPercent)
	}

	manualHeaderAmount := math.Max(0, sale.DiscountAmount-sale.PromotionHeaderDiscountAmount)
	postLineSubtotal := salePromotionPostLineSubtotal(sale.SaleItems)
	if manualHeaderAmount <= promotionTolerance || postLineSubtotal <= promotionTolerance {
		return 0
	}
	return promotionDisplayPercent(manualHeaderAmount, postLineSubtotal)
}

func saleHasPromotionSnapshot(sale *models.Sale) bool {
	if sale == nil {
		return false
	}
	return sale.PromotionDiscountAmount > promotionTolerance ||
		sale.PromotionHeaderDiscountAmount > promotionTolerance ||
		strings.TrimSpace(sale.PromotionCode) != "" ||
		strings.TrimSpace(sale.PromotionSummary) != ""
}

// salePromotionRecalculationRequest creates the canonical evaluator input for
// a draft edit. When items are not being replaced, it uses the persisted
// manual item snapshots instead of the effective DiscountAmount, which may
// already include a previous automatic promotion.
func salePromotionRecalculationRequest(sale *models.Sale, replacementItems []models.SaleItemRequest) models.SaleCreateRequest {
	request := models.SaleCreateRequest{
		CustomerID:      sale.CustomerID,
		Date:            sale.Date,
		PromotionCode:   strings.TrimSpace(sale.PromotionSelectionCode),
		DiscountPercent: saleManualHeaderDiscountPercent(sale),
	}
	if replacementItems != nil {
		request.Items = replacementItems
		return request
	}

	request.Items = make([]models.SaleItemRequest, 0, len(sale.SaleItems))
	legacyWithoutPromotionSnapshot := !saleHasPromotionSnapshot(sale)
	for _, item := range sale.SaleItems {
		manualDiscount := math.Max(0, item.ManualDiscountAmount)
		// Rows written before the manual snapshot columns were introduced have
		// zero values. If no promotion snapshot exists, DiscountAmount was a
		// manual-only value and is safe to retain. When a promotion snapshot is
		// present, using that effective amount would risk double-counting it, so
		// the conservative fallback is no manual item discount.
		if manualDiscount <= promotionTolerance && legacyWithoutPromotionSnapshot {
			manualDiscount = math.Max(0, item.DiscountAmount)
		}
		manualDiscount = roundPromotionMoney(manualDiscount)
		request.Items = append(request.Items, models.SaleItemRequest{
			ProductID:      item.ProductID,
			ProductName:    item.ProductName,
			Description:    item.Description,
			Location:       item.Location,
			Quantity:       float64(item.Quantity),
			UnitPrice:      item.UnitPrice,
			DiscountAmount: &manualDiscount,
			Taxable:        boolPointer(item.Taxable),
		})
	}
	return request
}

func boolPointer(value bool) *bool {
	return &value
}

func salePromotionPostLineSubtotal(items []models.SaleItem) float64 {
	total := decimal.Zero
	for _, item := range items {
		total = total.Add(decimal.NewFromFloat(item.LineTotal))
	}
	return promotionRound(total).InexactFloat64()
}

// applyHeaderPromotionApplications applies the already-matched header rules
// to the actual post-line subtotal. Percentage rules remain sequential, while
// fixed and immediate-rebate rules retain their exact nominal value. A manual
// header percentage is applied first, matching the existing stacking order.
func applyHeaderPromotionApplications(
	postLineSubtotal float64,
	manualRate float64,
	applications []SalesPromotionApplication,
) (totalHeaderDiscount float64, promotionHeaderDiscount float64) {
	current := promotionRound(decimal.NewFromFloat(math.Max(0, postLineSubtotal)))
	if !current.IsPositive() {
		return 0, 0
	}

	manualRate = clampPromotionPercent(manualRate)
	if manualRate > 0 {
		manualDiscount := promotionRound(current.Mul(decimal.NewFromFloat(manualRate)).Div(decimal.NewFromInt(100)))
		if manualDiscount.GreaterThan(current) {
			manualDiscount = current
		}
		current = current.Sub(manualDiscount)
	}

	promotionDiscount := decimal.Zero
	for _, application := range applications {
		if !current.IsPositive() {
			break
		}

		discount := promotionApplicationAmountAtBase(application, current)
		if discount.GreaterThan(current) {
			discount = current
		}
		if !discount.IsPositive() {
			continue
		}
		promotionDiscount = promotionDiscount.Add(discount)
		current = current.Sub(discount)
	}

	base := promotionRound(decimal.NewFromFloat(math.Max(0, postLineSubtotal)))
	totalDiscount := promotionRound(base.Sub(current))
	promotionDiscount = promotionRound(promotionDiscount)
	return totalDiscount.InexactFloat64(), promotionDiscount.InexactFloat64()
}

func promotionApplicationAmountAtBase(application SalesPromotionApplication, base decimal.Decimal) decimal.Decimal {
	if !base.IsPositive() {
		return decimal.Zero
	}

	switch application.BenefitType {
	case SalesPromotionBenefitPercentage:
		remaining := base
		discount := decimal.Zero
		for _, component := range application.Components {
			if component.Percent <= 0 {
				continue
			}
			componentAmount := promotionRound(remaining.Mul(decimal.NewFromFloat(component.Percent)).Div(decimal.NewFromInt(100)))
			if componentAmount.GreaterThan(remaining) {
				componentAmount = remaining
			}
			discount = discount.Add(componentAmount)
			remaining = remaining.Sub(componentAmount)
		}
		return promotionRound(discount)
	case SalesPromotionBenefitFixedDiscount, SalesPromotionBenefitImmediateRebate:
		return promotionRound(decimal.NewFromFloat(math.Max(0, application.DiscountAmount)))
	default:
		return decimal.Zero
	}
}

func promotionDisplayPercent(discountAmount, subtotal float64) float64 {
	if subtotal <= 0 || discountAmount <= 0 {
		return 0
	}
	return percentageOf(
		promotionRound(decimal.NewFromFloat(discountAmount)),
		promotionRound(decimal.NewFromFloat(subtotal)),
	)
}

func promotionCodes(result *SalesPromotionEvaluationResult) []string {
	seen := map[string]struct{}{}
	codes := make([]string, 0)
	appendCode := func(code string) {
		code = strings.TrimSpace(code)
		if code == "" {
			return
		}
		if _, exists := seen[code]; exists {
			return
		}
		seen[code] = struct{}{}
		codes = append(codes, code)
	}
	for _, line := range result.Lines {
		for _, application := range line.Applications {
			appendCode(application.PromotionCode)
		}
	}
	for _, application := range result.HeaderApplications {
		appendCode(application.PromotionCode)
	}
	return codes
}

func promotionSummary(result *SalesPromotionEvaluationResult) string {
	parts := make([]string, 0)
	seen := map[string]struct{}{}
	add := func(code, display string) {
		label := strings.TrimSpace(code)
		if text := strings.TrimSpace(display); text != "" {
			label += " (" + text + ")"
		}
		if label == "" {
			return
		}
		if _, exists := seen[label]; exists {
			return
		}
		seen[label] = struct{}{}
		parts = append(parts, label)
	}
	for _, line := range result.Lines {
		for _, application := range line.Applications {
			add(application.PromotionCode, application.DisplayText)
		}
	}
	for _, application := range result.HeaderApplications {
		add(application.PromotionCode, application.DisplayText)
	}
	return strings.Join(parts, "; ")
}

func clampPromotionPercent(value float64) float64 {
	return math.Max(0, math.Min(100, value))
}

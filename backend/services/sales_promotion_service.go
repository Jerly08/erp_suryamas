package services

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// SalesPromotionService owns the local promotion catalogue and the shared
// rule-source adapter used by both preview and draft-sales application.
type SalesPromotionService struct {
	db *gorm.DB
}

func NewSalesPromotionService(db *gorm.DB) *SalesPromotionService {
	return &SalesPromotionService{db: db}
}

func (s *SalesPromotionService) CreatePromotion(request models.SalesPromotionUpsertRequest, createdBy uint) (*models.SalesPromotion, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("sales promotion service is not configured")
	}

	var promotionID uint
	err := s.db.Transaction(func(tx *gorm.DB) error {
		promotion, scopes, targets, tiers, err := s.preparePromotion(tx, request, nil, createdBy)
		if err != nil {
			return err
		}
		if err := tx.Create(&promotion).Error; err != nil {
			return fmt.Errorf("create sales promotion: %w", err)
		}
		if err := savePromotionChildren(tx, promotion.ID, scopes, targets, tiers); err != nil {
			return err
		}
		promotionID = promotion.ID
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.GetPromotion(promotionID)
}

func (s *SalesPromotionService) UpdatePromotion(id uint, request models.SalesPromotionUpsertRequest) (*models.SalesPromotion, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("sales promotion service is not configured")
	}
	if id == 0 {
		return nil, fmt.Errorf("sales promotion ID is required")
	}

	err := s.db.Transaction(func(tx *gorm.DB) error {
		var existing models.SalesPromotion
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&existing, id).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				return fmt.Errorf("sales promotion not found")
			}
			return fmt.Errorf("load sales promotion: %w", err)
		}

		promotion, scopes, targets, tiers, err := s.preparePromotion(tx, request, &existing, existing.CreatedBy)
		if err != nil {
			return err
		}
		promotion.ID = existing.ID
		promotion.CreatedAt = existing.CreatedAt
		if err := tx.Save(&promotion).Error; err != nil {
			return fmt.Errorf("update sales promotion: %w", err)
		}

		if err := tx.Where("sales_promotion_id = ?", promotion.ID).Delete(&models.SalesPromotionScope{}).Error; err != nil {
			return fmt.Errorf("replace promotion scopes: %w", err)
		}
		if err := tx.Where("sales_promotion_id = ?", promotion.ID).Delete(&models.SalesPromotionTarget{}).Error; err != nil {
			return fmt.Errorf("replace promotion targets: %w", err)
		}
		if err := tx.Where("sales_promotion_id = ?", promotion.ID).Delete(&models.SalesPromotionDiscountTier{}).Error; err != nil {
			return fmt.Errorf("replace promotion discount tiers: %w", err)
		}
		return savePromotionChildren(tx, promotion.ID, scopes, targets, tiers)
	})
	if err != nil {
		return nil, err
	}
	return s.GetPromotion(id)
}

func (s *SalesPromotionService) GetPromotion(id uint) (*models.SalesPromotion, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("sales promotion service is not configured")
	}
	if id == 0 {
		return nil, fmt.Errorf("sales promotion ID is required")
	}

	var promotion models.SalesPromotion
	if err := promotionQuery(s.db).First(&promotion, id).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, fmt.Errorf("sales promotion not found")
		}
		return nil, fmt.Errorf("load sales promotion: %w", err)
	}
	return &promotion, nil
}

func (s *SalesPromotionService) ListPromotions(filter models.SalesPromotionFilter) ([]models.SalesPromotion, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("sales promotion service is not configured")
	}

	query := promotionQuery(s.db)
	if filter.ActiveOnly || filter.ActiveOn != nil {
		query = query.Where("is_active = ?", true)
	}

	var promotions []models.SalesPromotion
	if err := query.Order("priority DESC, start_date DESC, id DESC").Find(&promotions).Error; err != nil {
		return nil, fmt.Errorf("list sales promotions: %w", err)
	}
	if filter.ActiveOn != nil {
		active := promotions[:0]
		for index := range promotions {
			if salesPromotionModelIsActiveOn(&promotions[index], *filter.ActiveOn) {
				active = append(active, promotions[index])
			}
		}
		promotions = active
	}
	return promotions, nil
}

func (s *SalesPromotionService) DeletePromotion(id uint) error {
	if s == nil || s.db == nil {
		return fmt.Errorf("sales promotion service is not configured")
	}
	if id == 0 {
		return fmt.Errorf("sales promotion ID is required")
	}

	return s.db.Transaction(func(tx *gorm.DB) error {
		var promotion models.SalesPromotion
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&promotion, id).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				return fmt.Errorf("sales promotion not found")
			}
			return fmt.Errorf("load sales promotion: %w", err)
		}
		if err := tx.Where("sales_promotion_id = ?", id).Delete(&models.SalesPromotionScope{}).Error; err != nil {
			return fmt.Errorf("delete promotion scopes: %w", err)
		}
		if err := tx.Where("sales_promotion_id = ?", id).Delete(&models.SalesPromotionTarget{}).Error; err != nil {
			return fmt.Errorf("delete promotion targets: %w", err)
		}
		if err := tx.Where("sales_promotion_id = ?", id).Delete(&models.SalesPromotionDiscountTier{}).Error; err != nil {
			return fmt.Errorf("delete promotion tiers: %w", err)
		}
		if err := tx.Delete(&promotion).Error; err != nil {
			return fmt.Errorf("delete sales promotion: %w", err)
		}
		return nil
	})
}

// PreviewActivePromotions evaluates active campaigns without creating a Sale,
// journal, payment, or Accurate integration. It deliberately adapts the
// preview payload to SaleCreateRequest and delegates to
// EvaluateSaleCreateRequest, so a preview and a saved draft use the same rule
// source, stacking order, minimum checks, and rounding rules.
func (s *SalesPromotionService) PreviewActivePromotions(request models.SalesPromotionPreviewRequest) (*models.SalesPromotionPreviewResult, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("sales promotion service is not configured")
	}

	transactionDate, err := parsePromotionDate(request.TransactionDate, time.Now())
	if err != nil {
		return nil, fmt.Errorf("invalid transaction_date: %w", err)
	}

	createRequest := models.SaleCreateRequest{
		CustomerID:      request.CustomerID,
		Date:            transactionDate,
		PromotionCode:   strings.TrimSpace(request.PromotionCode),
		DiscountPercent: request.DiscountPercent,
		Items:           make([]models.SaleItemRequest, 0, len(request.Items)),
	}
	subtotalFromItems := 0.0
	for index, item := range request.Items {
		if item.ProductID == 0 {
			return nil, fmt.Errorf("item %d requires product_id", index+1)
		}
		if item.LineAmount < 0 {
			return nil, fmt.Errorf("item %d has an invalid line amount", index+1)
		}

		quantity := item.Quantity
		unitPrice := item.UnitPrice
		if item.LineAmount > 0 {
			// The original preview API accepted line_amount as an override.
			// Preserve that input while letting the shared evaluator work from
			// the canonical quantity x unit_price representation.
			if quantity <= 0 {
				quantity = 1
			}
			unitPrice = item.LineAmount / quantity
		}
		if quantity <= 0 {
			return nil, fmt.Errorf("item %d quantity must be greater than zero", index+1)
		}
		if unitPrice < 0 {
			return nil, fmt.Errorf("item %d unit_price cannot be negative", index+1)
		}

		lineAmount := roundPromotionMoney(quantity * unitPrice)
		subtotalFromItems = roundPromotionMoney(subtotalFromItems + lineAmount)
		createRequest.Items = append(createRequest.Items, models.SaleItemRequest{
			ProductID:       item.ProductID,
			Quantity:        quantity,
			UnitPrice:       unitPrice,
			DiscountPercent: item.DiscountPercent,
			DiscountAmount:  item.DiscountAmount,
		})
	}

	if subtotalFromItems <= 0 {
		return nil, fmt.Errorf("invoice_subtotal or at least one positive item amount is required")
	}
	// A mismatched legacy invoice_subtotal would make preview diverge from the
	// SaleCreateRequest that is ultimately persisted. Reject it rather than
	// presenting a commercially incorrect preview. Sending zero remains valid
	// for older clients that only provide item values.
	if request.InvoiceSubtotal > 0 && math.Abs(roundPromotionMoney(request.InvoiceSubtotal)-subtotalFromItems) > promotionTolerance {
		return nil, fmt.Errorf("invoice_subtotal must equal the gross total of preview items")
	}

	evaluation, err := s.evaluateForDocument(s.db, createRequest, request.InvoiceID)
	if err != nil {
		return nil, err
	}
	return salesPromotionPreviewFromEvaluation(evaluation, request.DiscountPercent), nil
}

// salesPromotionPreviewFromEvaluation preserves the original preview response
// fields while exposing additional evaluator totals for clients that need to
// render a full sales-tax summary. DiscountAmount on each line is promotion
// only; a manual item discount is deliberately not folded into that value.
func salesPromotionPreviewFromEvaluation(evaluation *SalesPromotionEvaluationResult, manualHeaderDiscountPercent float64) *models.SalesPromotionPreviewResult {
	result := &models.SalesPromotionPreviewResult{
		Applications:                  make([]models.SalesPromotionPreviewApplication, 0),
		LineDiscounts:                 make([]models.SalesPromotionPreviewLineDiscount, 0),
		GrossSubtotal:                 0,
		ManualItemDiscountAmount:      0,
		ManualHeaderDiscountAmount:    0,
		LinePromotionDiscountAmount:   0,
		HeaderPromotionDiscountAmount: 0,
		HeaderDiscountAmount:          0,
		TotalPromotionDiscountAmount:  0,
		NetBeforeTax:                  0,
	}
	if evaluation == nil {
		return result
	}

	result.GrossSubtotal = evaluation.GrossSubtotal
	result.ManualItemDiscountAmount = evaluation.ManualItemDiscountAmount
	result.LinePromotionDiscountAmount = evaluation.LinePromotionDiscountAmount
	result.HeaderDiscountAmount, result.HeaderPromotionDiscountAmount = applyHeaderPromotionApplications(
		evaluation.PostLinePromotionSubtotal,
		clampPromotionPercent(manualHeaderDiscountPercent),
		evaluation.HeaderApplications,
	)
	result.ManualHeaderDiscountAmount = roundPromotionMoney(math.Max(0, result.HeaderDiscountAmount-result.HeaderPromotionDiscountAmount))
	result.TotalPromotionDiscountAmount = roundPromotionMoney(result.LinePromotionDiscountAmount + result.HeaderPromotionDiscountAmount)
	result.NetBeforeTax = roundPromotionMoney(math.Max(0, evaluation.PostLinePromotionSubtotal-result.HeaderDiscountAmount))
	// Stable aliases used by the existing frontend API contract.
	result.InvoiceDiscountAmount = result.HeaderPromotionDiscountAmount
	result.TotalDiscountAmount = result.TotalPromotionDiscountAmount

	for _, line := range evaluation.Lines {
		result.LineDiscounts = append(result.LineDiscounts, models.SalesPromotionPreviewLineDiscount{
			ItemIndex:      line.ItemIndex,
			ProductID:      line.ProductID,
			LineAmount:     line.GrossAmount,
			DiscountAmount: line.PromotionDiscountAmount,
		})
		for _, application := range line.Applications {
			productID := line.ProductID
			result.Applications = append(result.Applications, previewPromotionApplication(application, &productID))
		}
	}
	for _, application := range previewHeaderPromotionApplications(evaluation.HeaderApplications, evaluation.PostLinePromotionSubtotal, manualHeaderDiscountPercent) {
		result.Applications = append(result.Applications, previewPromotionApplication(application, nil))
	}

	return result
}

// previewHeaderPromotionApplications recomputes the application amounts after
// a manual header discount. CreateSale follows this same sequence in
// applyHeaderPromotionApplications, so percentage-based header promo previews
// do not overstate their benefit when a manual header discount is present.
func previewHeaderPromotionApplications(
	applications []SalesPromotionApplication,
	postLineSubtotal float64,
	manualHeaderDiscountPercent float64,
) []SalesPromotionApplication {
	current := promotionRound(decimal.NewFromFloat(math.Max(0, postLineSubtotal)))
	manualRate := clampPromotionPercent(manualHeaderDiscountPercent)
	if manualRate > 0 && current.IsPositive() {
		manualDiscount := promotionRound(current.Mul(decimal.NewFromFloat(manualRate)).Div(decimal.NewFromInt(100)))
		if manualDiscount.GreaterThan(current) {
			manualDiscount = current
		}
		current = current.Sub(manualDiscount)
	}

	previewApplications := make([]SalesPromotionApplication, 0, len(applications))
	for _, application := range applications {
		if !current.IsPositive() {
			break
		}
		previewApplication := application
		previewApplication.BaseAmount = current.InexactFloat64()
		discount := promotionApplicationAmountAtBase(previewApplication, current)
		if discount.GreaterThan(current) {
			discount = current
		}
		if !discount.IsPositive() {
			continue
		}
		previewApplication.DiscountAmount = discount.InexactFloat64()
		previewApplications = append(previewApplications, previewApplication)
		current = current.Sub(discount)
	}
	return previewApplications
}

func previewPromotionApplication(application SalesPromotionApplication, productID *uint) models.SalesPromotionPreviewApplication {
	discountType := models.SalesPromotionDiscountFixed
	switch application.BenefitType {
	case SalesPromotionBenefitPercentage:
		discountType = models.SalesPromotionDiscountPercentage
		if len(application.Components) > 1 {
			discountType = models.SalesPromotionDiscountTieredPercentage
		}
	case SalesPromotionBenefitImmediateRebate:
		discountType = models.SalesPromotionDiscountCashbackImmediate
	}

	scope := string(application.Scope)
	if scope == string(SalesPromotionScopeLine) {
		scope = models.SalesPromotionScopeProduct
	} else if scope == string(SalesPromotionScopeHeader) {
		scope = models.SalesPromotionScopeInvoice
	}

	return models.SalesPromotionPreviewApplication{
		PromotionID:     application.PromotionID,
		PromotionCode:   application.PromotionCode,
		PromotionName:   application.PromotionName,
		Scope:           scope,
		ProductID:       productID,
		DiscountType:    discountType,
		DiscountDisplay: application.DisplayText,
		DiscountAmount:  application.DiscountAmount,
	}
}

const promotionTolerance = 0.005

func promotionQuery(db *gorm.DB) *gorm.DB {
	return db.Preload("Scopes", func(tx *gorm.DB) *gorm.DB { return tx.Order("scope ASC, id ASC") }).
		Preload("Targets", func(tx *gorm.DB) *gorm.DB { return tx.Order("target_type ASC, target_id ASC, id ASC") }).
		Preload("DiscountTiers", func(tx *gorm.DB) *gorm.DB { return tx.Order("sequence ASC, id ASC") })
}

func (s *SalesPromotionService) preparePromotion(
	tx *gorm.DB,
	request models.SalesPromotionUpsertRequest,
	existing *models.SalesPromotion,
	createdBy uint,
) (models.SalesPromotion, []models.SalesPromotionScope, []models.SalesPromotionTarget, []models.SalesPromotionDiscountTier, error) {
	name := strings.TrimSpace(request.Name)
	if name == "" {
		return models.SalesPromotion{}, nil, nil, nil, fmt.Errorf("promotion name is required")
	}

	startFallback := time.Now()
	if existing != nil {
		startFallback = existing.StartDate
	}
	startDate, err := parsePromotionDate(request.StartDate, startFallback)
	if err != nil {
		return models.SalesPromotion{}, nil, nil, nil, fmt.Errorf("invalid start_date: %w", err)
	}
	endDate, err := parseOptionalPromotionDate(request.EndDate)
	if err != nil {
		return models.SalesPromotion{}, nil, nil, nil, fmt.Errorf("invalid end_date: %w", err)
	}
	if request.EndDate == nil && existing != nil {
		endDate = existing.EndDate
	}
	if endDate != nil && endDate.Before(startDate) {
		return models.SalesPromotion{}, nil, nil, nil, fmt.Errorf("end_date cannot be earlier than start_date")
	}

	scopes, err := normalizePromotionScopes(request.Scopes)
	if err != nil {
		return models.SalesPromotion{}, nil, nil, nil, err
	}
	customerIDs, err := uniquePromotionIDs(request.CustomerIDs, "customer_ids")
	if err != nil {
		return models.SalesPromotion{}, nil, nil, nil, err
	}
	productIDs, err := uniquePromotionIDs(request.ProductIDs, "product_ids")
	if err != nil {
		return models.SalesPromotion{}, nil, nil, nil, err
	}
	invoiceIDs, err := uniquePromotionIDs(request.InvoiceIDs, "invoice_ids")
	if err != nil {
		return models.SalesPromotion{}, nil, nil, nil, err
	}
	if err := validatePromotionScopeTargets(scopes, customerIDs, productIDs); err != nil {
		return models.SalesPromotion{}, nil, nil, nil, err
	}
	if err := validatePromotionTargetReferences(tx, customerIDs, productIDs, invoiceIDs); err != nil {
		return models.SalesPromotion{}, nil, nil, nil, err
	}

	discountType := strings.ToUpper(strings.TrimSpace(request.DiscountType))
	// The frontend uses the friendlier NOMINAL label; persist the canonical
	// FIXED value used by the evaluator and accounting snapshot.
	switch discountType {
	case "NOMINAL", "AMOUNT":
		discountType = models.SalesPromotionDiscountFixed
	}
	tiers, tierValues, err := normalizePromotionTiers(request.DiscountTiers)
	if err != nil {
		return models.SalesPromotion{}, nil, nil, nil, err
	}
	if len(tiers) > 0 {
		if discountType == "" {
			discountType = models.SalesPromotionDiscountTieredPercentage
		}
		if discountType != models.SalesPromotionDiscountTieredPercentage && discountType != models.SalesPromotionDiscountPercentage {
			return models.SalesPromotion{}, nil, nil, nil, fmt.Errorf("discount tiers require PERCENTAGE or TIERED_PERCENTAGE discount_type")
		}
		discountType = models.SalesPromotionDiscountTieredPercentage
	} else {
		if err := validatePromotionDiscount(discountType, request.DiscountValue); err != nil {
			return models.SalesPromotion{}, nil, nil, nil, err
		}
	}

	if request.MinimumAmount < 0 {
		return models.SalesPromotion{}, nil, nil, nil, fmt.Errorf("minimum_amount cannot be negative")
	}

	code := strings.ToUpper(strings.TrimSpace(request.Code))
	if code == "" && existing != nil {
		code = existing.Code
	}
	if code == "" {
		code, err = s.nextPromotionCode(tx, startDate)
		if err != nil {
			return models.SalesPromotion{}, nil, nil, nil, err
		}
	}
	if len(code) > 50 {
		return models.SalesPromotion{}, nil, nil, nil, fmt.Errorf("promotion code may not exceed 50 characters")
	}
	if err := validatePromotionCodeUniqueness(tx, code, promotionIDOrZero(existing)); err != nil {
		return models.SalesPromotion{}, nil, nil, nil, err
	}

	isActive := true
	stackable := true
	if existing != nil {
		isActive = existing.IsActive
		stackable = existing.Stackable
	}
	if request.IsActive != nil {
		isActive = *request.IsActive
	}
	if request.Stackable != nil {
		stackable = *request.Stackable
	}

	display := strings.TrimSpace(request.DiscountDisplay)
	if display == "" && len(tierValues) > 0 {
		display = formatPromotionTierDisplay(tierValues)
	}
	if display == "" {
		display = defaultPromotionDiscountDisplay(discountType, request.DiscountValue)
	}

	exclusive := existing != nil && existing.MinimumExclusive
	if request.MinimumExclusive != nil {
		exclusive = *request.MinimumExclusive
	}
	promotion := models.SalesPromotion{
		MinimumExclusive: exclusive,
		Code:             code,
		Name:             name,
		Description:      strings.TrimSpace(request.Description),
		StartDate:        startDate,
		EndDate:          endDate,
		IsActive:         isActive,
		Priority:         request.Priority,
		Stackable:        stackable,
		MinimumAmount:    roundPromotionMoney(request.MinimumAmount),
		DiscountType:     discountType,
		DiscountValue:    roundPromotionMoney(request.DiscountValue),
		DiscountDisplay:  display,
		CreatedBy:        createdBy,
	}
	if existing != nil {
		if request.Priority == 0 {
			promotion.Priority = existing.Priority
		}
		if request.DiscountDisplay == "" && len(tierValues) == 0 && request.DiscountValue == 0 && request.DiscountType == "" {
			promotion.DiscountType = existing.DiscountType
			promotion.DiscountValue = existing.DiscountValue
			promotion.DiscountDisplay = existing.DiscountDisplay
		}
	}

	targets := makePromotionTargets(customerIDs, productIDs, invoiceIDs)
	return promotion, scopes, targets, tiers, nil
}

func savePromotionChildren(tx *gorm.DB, promotionID uint, scopes []models.SalesPromotionScope, targets []models.SalesPromotionTarget, tiers []models.SalesPromotionDiscountTier) error {
	for index := range scopes {
		scopes[index].SalesPromotionID = promotionID
		if err := tx.Create(&scopes[index]).Error; err != nil {
			return fmt.Errorf("create promotion scope: %w", err)
		}
	}
	for index := range targets {
		targets[index].SalesPromotionID = promotionID
		if err := tx.Create(&targets[index]).Error; err != nil {
			return fmt.Errorf("create promotion target: %w", err)
		}
	}
	for index := range tiers {
		tiers[index].SalesPromotionID = promotionID
		if err := tx.Create(&tiers[index]).Error; err != nil {
			return fmt.Errorf("create promotion discount tier: %w", err)
		}
	}
	return nil
}

func normalizePromotionScopes(input []string) ([]models.SalesPromotionScope, error) {
	seen := make(map[string]struct{})
	for _, rawScope := range input {
		scope := strings.ToUpper(strings.TrimSpace(rawScope))
		switch scope {
		case models.SalesPromotionScopeInvoice, models.SalesPromotionScopeCustomer, models.SalesPromotionScopeProduct, models.SalesPromotionScopeCustomerProduct:
			seen[scope] = struct{}{}
		case "":
			continue
		default:
			return nil, fmt.Errorf("unsupported promotion scope %q", rawScope)
		}
	}
	if len(seen) == 0 {
		return nil, fmt.Errorf("at least one promotion scope is required")
	}

	// The form sends CUSTOMER + PRODUCT. Persist the intended conjunction as a
	// single scope so it cannot accidentally apply to every customer or product.
	if _, customer := seen[models.SalesPromotionScopeCustomer]; customer {
		if _, product := seen[models.SalesPromotionScopeProduct]; product {
			delete(seen, models.SalesPromotionScopeCustomer)
			delete(seen, models.SalesPromotionScopeProduct)
			seen[models.SalesPromotionScopeCustomerProduct] = struct{}{}
		}
	}

	ordered := []string{
		models.SalesPromotionScopeInvoice,
		models.SalesPromotionScopeCustomer,
		models.SalesPromotionScopeProduct,
		models.SalesPromotionScopeCustomerProduct,
	}
	result := make([]models.SalesPromotionScope, 0, len(seen))
	for _, scope := range ordered {
		if _, exists := seen[scope]; exists {
			result = append(result, models.SalesPromotionScope{Scope: scope})
		}
	}
	return result, nil
}

func uniquePromotionIDs(input []uint, field string) ([]uint, error) {
	seen := make(map[uint]struct{}, len(input))
	result := make([]uint, 0, len(input))
	for _, id := range input {
		if id == 0 {
			return nil, fmt.Errorf("%s may not contain zero", field)
		}
		if _, exists := seen[id]; exists {
			return nil, fmt.Errorf("%s may not contain duplicates", field)
		}
		seen[id] = struct{}{}
		result = append(result, id)
	}
	return result, nil
}

func validatePromotionScopeTargets(scopes []models.SalesPromotionScope, customerIDs, productIDs []uint) error {
	set := make(map[string]bool, len(scopes))
	for _, scope := range scopes {
		set[scope.Scope] = true
	}
	if set[models.SalesPromotionScopeCustomer] && len(customerIDs) == 0 {
		return fmt.Errorf("CUSTOMER scope requires customer_ids")
	}
	if set[models.SalesPromotionScopeProduct] && len(productIDs) == 0 {
		return fmt.Errorf("PRODUCT scope requires product_ids")
	}
	if set[models.SalesPromotionScopeCustomerProduct] && (len(customerIDs) == 0 || len(productIDs) == 0) {
		return fmt.Errorf("CUSTOMER_PRODUCT scope requires both customer_ids and product_ids")
	}
	return nil
}

func validatePromotionTargetReferences(tx *gorm.DB, customerIDs, productIDs, invoiceIDs []uint) error {
	if len(customerIDs) > 0 {
		var count int64
		if err := tx.Model(&models.Contact{}).Where("id IN ? AND type = ?", customerIDs, models.ContactTypeCustomer).Count(&count).Error; err != nil {
			return fmt.Errorf("validate promotion customers: %w", err)
		}
		if count != int64(len(customerIDs)) {
			return fmt.Errorf("each customer_id must reference an active customer")
		}
	}
	if len(productIDs) > 0 {
		var count int64
		if err := tx.Model(&models.Product{}).Where("id IN ?", productIDs).Count(&count).Error; err != nil {
			return fmt.Errorf("validate promotion products: %w", err)
		}
		if count != int64(len(productIDs)) {
			return fmt.Errorf("each product_id must reference an existing product")
		}
	}
	if len(invoiceIDs) > 0 {
		var count int64
		if err := tx.Model(&models.Sale{}).Where("id IN ?", invoiceIDs).Count(&count).Error; err != nil {
			return fmt.Errorf("validate promotion invoices: %w", err)
		}
		if count != int64(len(invoiceIDs)) {
			return fmt.Errorf("each invoice_id must reference an existing sales document")
		}
	}
	return nil
}

func normalizePromotionTiers(input []models.SalesPromotionTierInput) ([]models.SalesPromotionDiscountTier, []float64, error) {
	tiers := make([]models.SalesPromotionDiscountTier, 0, len(input))
	values := make([]float64, 0, len(input))
	for index, inputTier := range input {
		tierType := strings.ToUpper(strings.TrimSpace(inputTier.DiscountType))
		if tierType != "" && tierType != models.SalesPromotionDiscountPercentage && tierType != models.SalesPromotionDiscountTieredPercentage {
			return nil, nil, fmt.Errorf("discount tier %d must be percentage based", index+1)
		}
		if inputTier.Value <= 0 || inputTier.Value > 100 {
			return nil, nil, fmt.Errorf("discount tier %d must be greater than 0 and at most 100", index+1)
		}
		value := roundPromotionPercent(inputTier.Value)
		tiers = append(tiers, models.SalesPromotionDiscountTier{Sequence: index + 1, Percent: value})
		values = append(values, value)
	}
	return tiers, values, nil
}

func validatePromotionDiscount(discountType string, value float64) error {
	switch discountType {
	case models.SalesPromotionDiscountPercentage:
		if value <= 0 || value > 100 {
			return fmt.Errorf("percentage discount_value must be greater than 0 and at most 100")
		}
	case models.SalesPromotionDiscountFixed, models.SalesPromotionDiscountCashbackImmediate:
		if value <= 0 {
			return fmt.Errorf("fixed discount_value must be greater than 0")
		}
	default:
		return fmt.Errorf("unsupported discount_type %q", discountType)
	}
	return nil
}

func makePromotionTargets(customerIDs, productIDs, invoiceIDs []uint) []models.SalesPromotionTarget {
	targets := make([]models.SalesPromotionTarget, 0, len(customerIDs)+len(productIDs)+len(invoiceIDs))
	for _, id := range customerIDs {
		targets = append(targets, models.SalesPromotionTarget{TargetType: models.SalesPromotionTargetCustomer, TargetID: id})
	}
	for _, id := range productIDs {
		targets = append(targets, models.SalesPromotionTarget{TargetType: models.SalesPromotionTargetProduct, TargetID: id})
	}
	for _, id := range invoiceIDs {
		targets = append(targets, models.SalesPromotionTarget{TargetType: models.SalesPromotionTargetInvoice, TargetID: id})
	}
	return targets
}

func (s *SalesPromotionService) nextPromotionCode(tx *gorm.DB, date time.Time) (string, error) {
	prefix := "PROMO-" + date.Format("20060102")
	var count int64
	if err := tx.Model(&models.SalesPromotion{}).Where("code LIKE ?", prefix+"-%").Count(&count).Error; err != nil {
		return "", fmt.Errorf("generate promotion code: %w", err)
	}
	return fmt.Sprintf("%s-%04d", prefix, count+1), nil
}

func validatePromotionCodeUniqueness(tx *gorm.DB, code string, exceptID uint) error {
	var count int64
	query := tx.Model(&models.SalesPromotion{}).Where("UPPER(code) = ?", strings.ToUpper(code))
	if exceptID > 0 {
		query = query.Where("id <> ?", exceptID)
	}
	if err := query.Count(&count).Error; err != nil {
		return fmt.Errorf("validate promotion code: %w", err)
	}
	if count > 0 {
		return fmt.Errorf("sales promotion code %q already exists", code)
	}
	return nil
}

func promotionIDOrZero(promotion *models.SalesPromotion) uint {
	if promotion == nil {
		return 0
	}
	return promotion.ID
}

func parsePromotionDate(raw string, fallback time.Time) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return salesPromotionCalendarDay(fallback), nil
	}
	if parsed, err := time.ParseInLocation("2006-01-02", raw, salesPromotionCalendarLocation); err == nil {
		return parsed, nil
	}
	if parsed, err := time.Parse(time.RFC3339, raw); err == nil {
		return salesPromotionCalendarDay(parsed), nil
	}
	return time.Time{}, fmt.Errorf("expected YYYY-MM-DD or RFC3339")
}

var salesPromotionCalendarLocation = func() *time.Location {
	location, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		return time.FixedZone("WIB", 7*60*60)
	}
	return location
}()

// salesPromotionCalendarDay treats a promotion period as a WIB calendar-date
// range, not as a pair of instants. This makes a promo starting on 7 October
// usable for every transaction dated 7 October in Indonesia, including before
// 07:00 WIB (which is still the previous day in UTC).
func salesPromotionCalendarDay(value time.Time) time.Time {
	local := value.In(salesPromotionCalendarLocation)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, salesPromotionCalendarLocation)
}

func salesPromotionDateRangeIncludes(start time.Time, end *time.Time, transactionDate time.Time) bool {
	transactionDay := salesPromotionCalendarDay(transactionDate)
	if !start.IsZero() && transactionDay.Before(salesPromotionCalendarDay(start)) {
		return false
	}
	if end != nil && !end.IsZero() && transactionDay.After(salesPromotionCalendarDay(*end)) {
		return false
	}
	return true
}

func salesPromotionModelIsActiveOn(promotion *models.SalesPromotion, transactionDate time.Time) bool {
	if promotion == nil || !promotion.IsActive {
		return false
	}
	return salesPromotionDateRangeIncludes(promotion.StartDate, promotion.EndDate, transactionDate)
}

func parseOptionalPromotionDate(raw *string) (*time.Time, error) {
	if raw == nil {
		return nil, nil
	}
	if strings.TrimSpace(*raw) == "" {
		return nil, nil
	}
	parsed, err := parsePromotionDate(*raw, time.Now())
	if err != nil {
		return nil, err
	}
	return &parsed, nil
}

func promotionScopes(promotion *models.SalesPromotion) map[string]bool {
	result := make(map[string]bool, len(promotion.Scopes))
	for _, scope := range promotion.Scopes {
		result[scope.Scope] = true
	}
	return result
}

func promotionTargets(promotion *models.SalesPromotion) map[string]map[uint]bool {
	result := map[string]map[uint]bool{
		models.SalesPromotionTargetCustomer: {},
		models.SalesPromotionTargetProduct:  {},
		models.SalesPromotionTargetInvoice:  {},
	}
	for _, target := range promotion.Targets {
		if _, exists := result[target.TargetType]; !exists {
			result[target.TargetType] = map[uint]bool{}
		}
		result[target.TargetType][target.TargetID] = true
	}
	return result
}

func promotionMatchesInvoice(promotion *models.SalesPromotion, targets map[string]map[uint]bool, request models.SalesPromotionPreviewRequest) bool {
	if !targetMatches(targets, models.SalesPromotionTargetCustomer, request.CustomerID) {
		return false
	}
	if len(targets[models.SalesPromotionTargetInvoice]) == 0 {
		return true
	}
	return request.InvoiceID != nil && targets[models.SalesPromotionTargetInvoice][*request.InvoiceID]
}

func promotionMatchesLine(promotion *models.SalesPromotion, targets map[string]map[uint]bool, scopes map[string]bool, customerID, productID uint) bool {
	if !targetMatches(targets, models.SalesPromotionTargetProduct, productID) {
		return false
	}
	if scopes[models.SalesPromotionScopeCustomerProduct] || scopes[models.SalesPromotionScopeCustomer] {
		return targetMatches(targets, models.SalesPromotionTargetCustomer, customerID)
	}
	// A product promotion may optionally be narrowed to listed customers even
	// without a CUSTOMER_PRODUCT scope, which keeps legacy seed data usable.
	return targetMatches(targets, models.SalesPromotionTargetCustomer, customerID)
}

func targetMatches(targets map[string]map[uint]bool, targetType string, candidate uint) bool {
	allowed := targets[targetType]
	if len(allowed) == 0 {
		return true
	}
	return candidate > 0 && allowed[candidate]
}

func calculatePromotionDiscount(promotion *models.SalesPromotion, base float64) float64 {
	if promotion == nil || base <= 0 {
		return 0
	}
	if len(promotion.DiscountTiers) > 0 {
		remaining := base
		for _, tier := range promotion.DiscountTiers {
			remaining = remaining * (1 - tier.Percent/100)
		}
		return roundPromotionMoney(math.Max(0, base-remaining))
	}
	switch promotion.DiscountType {
	case models.SalesPromotionDiscountPercentage:
		return roundPromotionMoney(base * promotion.DiscountValue / 100)
	case models.SalesPromotionDiscountFixed, models.SalesPromotionDiscountCashbackImmediate:
		return roundPromotionMoney(math.Min(base, promotion.DiscountValue))
	default:
		return 0
	}
}

func promotionApplication(promotion *models.SalesPromotion, scope string, productID *uint, discount float64) models.SalesPromotionPreviewApplication {
	return models.SalesPromotionPreviewApplication{
		PromotionID:     promotion.ID,
		PromotionCode:   promotion.Code,
		PromotionName:   promotion.Name,
		Scope:           scope,
		ProductID:       productID,
		DiscountType:    promotion.DiscountType,
		DiscountDisplay: promotion.DiscountDisplay,
		DiscountAmount:  roundPromotionMoney(discount),
	}
}

// EvaluateSaleCreateRequest adapts persisted promotion headers to the shared
// evaluator used by SalesServiceV2. An explicit promotion_code limits the
// calculation to that campaign; an empty code applies all eligible active,
// stackable campaigns. No journal, payment, or external integration is used.
func (s *SalesPromotionService) EvaluateSaleCreateRequest(tx *gorm.DB, request models.SaleCreateRequest) (*SalesPromotionEvaluationResult, error) {
	return s.evaluateForDocument(tx, request, nil)
}

func (s *SalesPromotionService) evaluateForDocument(tx *gorm.DB, request models.SaleCreateRequest, invoiceID *uint) (*SalesPromotionEvaluationResult, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("sales promotion service is not configured")
	}
	if request.Date.IsZero() {
		return nil, fmt.Errorf("sale date is required to evaluate promotions")
	}

	db := tx
	if db == nil {
		db = s.db
	}
	// Keep existing deployments and lightweight legacy test databases usable
	// during the short window before migration 098 has installed the promotion
	// tables. No promotion is applied until the catalogue is available.
	if !db.Migrator().HasTable(&models.SalesPromotion{}) {
		return NewSalesPromotionEvaluator(db).EvaluateSaleCreateRequest(db, request, nil)
	}
	// Promotion dates are business calendar dates in WIB. Do not compare them
	// in SQL as instants: a 07-Oct 05:30 WIB sale is 06-Oct in UTC and would
	// otherwise incorrectly miss a promotion that starts on 07-Oct.
	query := promotionQuery(db).Where("is_active = ?", true)
	requestedCode := strings.ToUpper(strings.TrimSpace(request.PromotionCode))
	if requestedCode != "" {
		query = query.Where("UPPER(code) = ?", requestedCode)
	}

	var promotions []models.SalesPromotion
	if err := query.Order("priority DESC, code ASC, id ASC").Find(&promotions).Error; err != nil {
		return nil, fmt.Errorf("load active sales promotions: %w", err)
	}
	eligiblePromotions := promotions[:0]
	for index := range promotions {
		if salesPromotionModelIsActiveOn(&promotions[index], request.Date) &&
			promotionMatchesInvoice(&promotions[index], promotionTargets(&promotions[index]), models.SalesPromotionPreviewRequest{CustomerID: request.CustomerID, InvoiceID: invoiceID}) {
			eligiblePromotions = append(eligiblePromotions, promotions[index])
		}
	}
	promotions = eligiblePromotions
	if requestedCode != "" && len(promotions) == 0 {
		return nil, fmt.Errorf("sales promotion %q tidak aktif atau tidak ditemukan pada tanggal transaksi", requestedCode)
	}

	rules := make([]SalesPromotionRule, 0, len(promotions))
	for index := range promotions {
		rule, ok := salesPromotionRuleFromModel(&promotions[index])
		if ok {
			rules = append(rules, rule)
		}
	}
	return NewSalesPromotionEvaluator(db).EvaluateSaleCreateRequest(db, request, rules)
}

func salesPromotionRuleFromModel(promotion *models.SalesPromotion) (SalesPromotionRule, bool) {
	if promotion == nil || !promotion.IsActive {
		return SalesPromotionRule{}, false
	}

	hasLineScope := false
	for _, configuredScope := range promotion.Scopes {
		if configuredScope.Scope == models.SalesPromotionScopeProduct || configuredScope.Scope == models.SalesPromotionScopeCustomerProduct {
			hasLineScope = true
			break
		}
	}
	rule := SalesPromotionRule{
		ID:               promotion.ID,
		Code:             promotion.Code,
		Name:             promotion.Name,
		Version:          1,
		Active:           promotion.IsActive,
		StartsAt:         &promotion.StartDate,
		EndsAt:           promotion.EndDate,
		Priority:         promotion.Priority,
		Stackable:        promotion.Stackable,
		MinimumExclusive: promotion.MinimumExclusive,
		Scope:            SalesPromotionScopeHeader,
		DisplayText:      strings.TrimSpace(promotion.DiscountDisplay),
	}
	if hasLineScope {
		rule.Scope = SalesPromotionScopeLine
		rule.MinimumLineAmount = promotion.MinimumAmount
	} else {
		rule.MinimumInvoiceAmount = promotion.MinimumAmount
	}

	for _, target := range promotion.Targets {
		switch target.TargetType {
		case models.SalesPromotionTargetCustomer:
			rule.TargetCustomerIDs = append(rule.TargetCustomerIDs, target.TargetID)
		case models.SalesPromotionTargetProduct:
			rule.TargetProductIDs = append(rule.TargetProductIDs, target.TargetID)
		}
	}
	switch promotion.DiscountType {
	case models.SalesPromotionDiscountPercentage, models.SalesPromotionDiscountTieredPercentage:
		rule.BenefitType = SalesPromotionBenefitPercentage
		for _, tier := range promotion.DiscountTiers {
			rule.PercentageSteps = append(rule.PercentageSteps, tier.Percent)
		}
		if len(rule.PercentageSteps) == 0 {
			rule.Percentage = promotion.DiscountValue
		}
	case models.SalesPromotionDiscountCashbackImmediate:
		rule.BenefitType = SalesPromotionBenefitImmediateRebate
		rule.FixedAmount = promotion.DiscountValue
	case models.SalesPromotionDiscountFixed:
		rule.BenefitType = SalesPromotionBenefitFixedDiscount
		rule.FixedAmount = promotion.DiscountValue
	default:
		return SalesPromotionRule{}, false
	}
	return rule, true
}

func invoiceApplicationScope(scopes map[string]bool) string {
	if scopes[models.SalesPromotionScopeCustomer] {
		return models.SalesPromotionScopeCustomer
	}
	return models.SalesPromotionScopeInvoice
}

func formatPromotionTierDisplay(values []float64) string {
	parts := make([]string, 0, len(values))
	for _, value := range values {
		parts = append(parts, strconv.FormatFloat(value, 'f', -1, 64))
	}
	return strings.Join(parts, " + ")
}

func defaultPromotionDiscountDisplay(discountType string, value float64) string {
	if discountType == models.SalesPromotionDiscountPercentage {
		return strconv.FormatFloat(value, 'f', -1, 64) + "%"
	}
	if discountType == models.SalesPromotionDiscountCashbackImmediate {
		return "Cashback langsung Rp" + strconv.FormatFloat(value, 'f', -1, 64)
	}
	return "Rp" + strconv.FormatFloat(value, 'f', -1, 64)
}

func roundPromotionMoney(value float64) float64 {
	return math.Round(value*100) / 100
}

func roundPromotionPercent(value float64) float64 {
	return math.Round(value*10000) / 10000
}

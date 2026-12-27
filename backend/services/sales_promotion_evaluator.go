package services

import (
	"app-sistem-akuntansi/models"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// SalesPromotionScope identifies the part of a sale to which a promotion is
// applied. A LINE promotion is evaluated separately for every eligible sale
// item; a HEADER promotion is evaluated once after all line promotions.
type SalesPromotionScope string

const (
	SalesPromotionScopeLine   SalesPromotionScope = "LINE"
	SalesPromotionScopeHeader SalesPromotionScope = "HEADER"
)

// SalesPromotionBenefitType describes the commercial result of a rule.
// IMMEDIATE_REBATE is intentionally an invoice deduction, not a deferred
// customer-wallet cashback. That matches a "cashback langsung potong invoice"
// commercial policy while keeping the accounting effect explicit.
type SalesPromotionBenefitType string

const (
	SalesPromotionBenefitPercentage      SalesPromotionBenefitType = "PERCENTAGE"
	SalesPromotionBenefitFixedDiscount   SalesPromotionBenefitType = "FIXED_DISCOUNT"
	SalesPromotionBenefitImmediateRebate SalesPromotionBenefitType = "IMMEDIATE_REBATE"
)

// SalesPromotionThresholdBasis controls which amount is compared to a minimum
// value. Gross is before any discount. Net is after manual line discounts and
// automatic line promotions, but before header promotions.
type SalesPromotionThresholdBasis string

const (
	SalesPromotionThresholdGross SalesPromotionThresholdBasis = "GROSS"
	SalesPromotionThresholdNet   SalesPromotionThresholdBasis = "NET"
)

// SalesPromotionRule is the evaluator's read model. Persistence is deliberately
// kept outside this service so the evaluator can be used for preview, Sales
// Order creation, invoice creation, and a future promotion master-table adapter.
//
// Product selectors are OR-ed together. Customer eligibility is AND-ed with the
// product selectors and other conditions. Rules are processed by descending
// Priority, then Code, then ID. A non-stackable or Exclusive applied rule blocks
// lower-priority rules in the same scope for the same line/header.
type SalesPromotionRule struct {
	ID      uint   `json:"id"`
	Code    string `json:"code"`
	Name    string `json:"name"`
	Version int    `json:"version"`

	Active   bool       `json:"active"`
	StartsAt *time.Time `json:"starts_at,omitempty"`
	EndsAt   *time.Time `json:"ends_at,omitempty"`
	Priority int        `json:"priority"`

	Stackable bool `json:"stackable"`
	Exclusive bool `json:"exclusive"`

	Scope       SalesPromotionScope       `json:"scope"`
	BenefitType SalesPromotionBenefitType `json:"benefit_type"`
	// DisplayText carries the catalogue's customer-facing discount label into
	// the evaluation snapshot. It has no bearing on calculation.
	DisplayText string `json:"display_text,omitempty"`

	// PercentageSteps supports a cascading expression such as 25 + 10 + 5.
	// The evaluator applies each component to the remaining amount, rather than
	// simply adding the percentages. Percentage is used for a single component.
	Percentage      float64   `json:"percentage"`
	PercentageSteps []float64 `json:"percentage_steps,omitempty"`
	FixedAmount     float64   `json:"fixed_amount"`

	TargetCustomerIDs   []uint   `json:"target_customer_ids,omitempty"`
	TargetProductIDs    []uint   `json:"target_product_ids,omitempty"`
	TargetProductSKUs   []string `json:"target_product_skus,omitempty"`
	TargetProductModels []string `json:"target_product_models,omitempty"`

	MinimumQuantity      float64                      `json:"minimum_quantity"`
	MinimumExclusive     bool                         `json:"minimum_exclusive"`
	MinimumLineAmount    float64                      `json:"minimum_line_amount"`
	MinimumInvoiceAmount float64                      `json:"minimum_invoice_amount"`
	ThresholdBasis       SalesPromotionThresholdBasis `json:"threshold_basis"`
}

// SalesPromotionEvaluationRequest contains the commercial information required
// to evaluate a sale. Rules must be passed by the caller; this makes rule-source
// selection explicit and avoids evaluating an unversioned database record.
type SalesPromotionEvaluationRequest struct {
	CustomerID      uint                     `json:"customer_id"`
	TransactionDate time.Time                `json:"transaction_date"`
	Items           []models.SaleItemRequest `json:"items"`
	Rules           []SalesPromotionRule     `json:"rules"`
}

// SalesPromotionComponent records the exact amount of a cascading percentage
// component so the result can later be snapshotted to an SO/invoice and shown as
// text such as "25 + 10 + 5".
type SalesPromotionComponent struct {
	Percent float64 `json:"percent"`
	Amount  float64 `json:"amount"`
}

// SalesPromotionApplication is an immutable-friendly calculation summary. The
// caller should persist this result with the transaction rather than re-running
// changed promotion rules for historical invoices.
type SalesPromotionApplication struct {
	PromotionID      uint                      `json:"promotion_id"`
	PromotionCode    string                    `json:"promotion_code"`
	PromotionName    string                    `json:"promotion_name"`
	PromotionVersion int                       `json:"promotion_version"`
	Scope            SalesPromotionScope       `json:"scope"`
	BenefitType      SalesPromotionBenefitType `json:"benefit_type"`
	Sequence         int                       `json:"sequence"`
	BaseAmount       float64                   `json:"base_amount"`
	DiscountAmount   float64                   `json:"discount_amount"`
	DisplayText      string                    `json:"display_text"`
	Components       []SalesPromotionComponent `json:"components,omitempty"`
}

// SalesPromotionLineResult exposes both the additional promotion discount and
// the effective line discount. The latter can be applied to the existing
// SaleItem.DiscountPercent field while the caller is being migrated to a proper
// adjustment/snapshot model.
type SalesPromotionLineResult struct {
	ItemIndex                 int                         `json:"item_index"`
	ProductID                 uint                        `json:"product_id"`
	ProductCode               string                      `json:"product_code,omitempty"`
	ProductSKU                string                      `json:"product_sku,omitempty"`
	ProductModel              string                      `json:"product_model,omitempty"`
	GrossAmount               float64                     `json:"gross_amount"`
	ManualDiscountAmount      float64                     `json:"manual_discount_amount"`
	PromotionDiscountAmount   float64                     `json:"promotion_discount_amount"`
	TotalDiscountAmount       float64                     `json:"total_discount_amount"`
	AdditionalDiscountPercent float64                     `json:"additional_discount_percent"`
	EffectiveDiscountPercent  float64                     `json:"effective_discount_percent"`
	NetAmount                 float64                     `json:"net_amount"`
	PromotionText             string                      `json:"promotion_text,omitempty"`
	Applications              []SalesPromotionApplication `json:"applications,omitempty"`
}

// SalesPromotionEvaluationResult provides integration-ready aggregate values.
// HeaderDiscountPercent is the effective percentage of the post-line-promotion
// base and is supplied only for compatibility with the current Sale model;
// HeaderDiscountAmount remains authoritative because a fixed rebate cannot be
// represented safely as a durable percentage when the base changes.
type SalesPromotionEvaluationResult struct {
	GrossSubtotal                 float64                     `json:"gross_subtotal"`
	ManualItemDiscountAmount      float64                     `json:"manual_item_discount_amount"`
	LinePromotionDiscountAmount   float64                     `json:"line_promotion_discount_amount"`
	HeaderPromotionDiscountAmount float64                     `json:"header_promotion_discount_amount"`
	ImmediateRebateAmount         float64                     `json:"immediate_rebate_amount"`
	TotalPromotionDiscountAmount  float64                     `json:"total_promotion_discount_amount"`
	TotalDiscountAmount           float64                     `json:"total_discount_amount"`
	PostLinePromotionSubtotal     float64                     `json:"post_line_promotion_subtotal"`
	NetBeforeTax                  float64                     `json:"net_before_tax"`
	HeaderDiscountPercent         float64                     `json:"header_discount_percent"`
	Lines                         []SalesPromotionLineResult  `json:"lines"`
	HeaderApplications            []SalesPromotionApplication `json:"header_applications,omitempty"`
}

// SalesPromotionEvaluator calculates promotions on the server. It is read-only:
// a caller may pass its current transaction to make SKU/model lookups consistent
// with a create/update operation, or omit it when no product selector is used.
type SalesPromotionEvaluator struct {
	db *gorm.DB
}

func NewSalesPromotionEvaluator(db *gorm.DB) *SalesPromotionEvaluator {
	return &SalesPromotionEvaluator{db: db}
}

// EvaluateSaleCreateRequest is the preferred CreateSale integration point.
// It does not mutate the request, because the result must be persisted as a
// promotion snapshot rather than flattened silently into legacy percent fields.
func (e *SalesPromotionEvaluator) EvaluateSaleCreateRequest(
	tx *gorm.DB,
	request models.SaleCreateRequest,
	rules []SalesPromotionRule,
) (*SalesPromotionEvaluationResult, error) {
	return e.Evaluate(tx, SalesPromotionEvaluationRequest{
		CustomerID:      request.CustomerID,
		TransactionDate: request.Date,
		Items:           request.Items,
		Rules:           rules,
	})
}

func (e *SalesPromotionEvaluator) Evaluate(
	tx *gorm.DB,
	request SalesPromotionEvaluationRequest,
) (*SalesPromotionEvaluationResult, error) {
	if len(request.Items) == 0 {
		return nil, fmt.Errorf("sales promotion evaluation requires at least one sale item")
	}

	rules, err := prepareActiveSalesPromotionRules(request.Rules, request.TransactionDate)
	if err != nil {
		return nil, err
	}

	productContexts, err := e.loadPromotionProductContexts(tx, request.Items, rules)
	if err != nil {
		return nil, err
	}

	result := &SalesPromotionEvaluationResult{
		Lines: make([]SalesPromotionLineResult, 0, len(request.Items)),
	}

	lineRules := filterSalesPromotionRulesByScope(rules, SalesPromotionScopeLine)
	lineNetAmounts := make([]decimal.Decimal, len(request.Items))

	for itemIndex, item := range request.Items {
		grossAmount, manualDiscount, err := calculateManualSaleItemDiscount(item)
		if err != nil {
			return nil, fmt.Errorf("invalid sale item #%d: %w", itemIndex+1, err)
		}

		currentAmount := grossAmount.Sub(manualDiscount)
		product := productContexts[item.ProductID]
		lineResult := SalesPromotionLineResult{
			ItemIndex:            itemIndex,
			ProductID:            item.ProductID,
			ProductCode:          product.Code,
			ProductSKU:           product.SKU,
			ProductModel:         product.Model,
			GrossAmount:          grossAmount.InexactFloat64(),
			ManualDiscountAmount: manualDiscount.InexactFloat64(),
		}

		stackLocked := false
		sequence := 0
		for _, rule := range lineRules {
			if stackLocked || !ruleMatchesCustomer(rule, request.CustomerID) {
				continue
			}
			if !ruleMatchesProduct(rule, item.ProductID, product) {
				continue
			}
			if !lineRuleMeetsConditions(rule, item, grossAmount, grossAmount.Sub(manualDiscount)) {
				continue
			}

			application, amount, err := calculateSalesPromotionApplication(rule, currentAmount, sequence+1)
			if err != nil {
				return nil, fmt.Errorf("evaluate promotion %s for item #%d: %w", promotionRuleIdentifier(rule), itemIndex+1, err)
			}
			if !amount.IsPositive() {
				continue
			}

			sequence++
			lineResult.Applications = append(lineResult.Applications, application)
			currentAmount = currentAmount.Sub(amount)
			if !rule.Stackable || rule.Exclusive {
				stackLocked = true
			}
		}

		promotionDiscount := grossAmount.Sub(manualDiscount).Sub(currentAmount)
		totalDiscount := grossAmount.Sub(currentAmount)
		lineResult.PromotionDiscountAmount = promotionDiscount.InexactFloat64()
		lineResult.TotalDiscountAmount = totalDiscount.InexactFloat64()
		lineResult.AdditionalDiscountPercent = percentageOf(promotionDiscount, grossAmount)
		lineResult.EffectiveDiscountPercent = percentageOf(totalDiscount, grossAmount)
		lineResult.NetAmount = currentAmount.InexactFloat64()
		lineResult.PromotionText = promotionApplicationText(lineResult.Applications)

		result.GrossSubtotal += lineResult.GrossAmount
		result.ManualItemDiscountAmount += lineResult.ManualDiscountAmount
		result.LinePromotionDiscountAmount += lineResult.PromotionDiscountAmount
		result.Lines = append(result.Lines, lineResult)
		lineNetAmounts[itemIndex] = currentAmount
	}

	result.GrossSubtotal = promotionRound(decimal.NewFromFloat(result.GrossSubtotal)).InexactFloat64()
	result.ManualItemDiscountAmount = promotionRound(decimal.NewFromFloat(result.ManualItemDiscountAmount)).InexactFloat64()
	result.LinePromotionDiscountAmount = promotionRound(decimal.NewFromFloat(result.LinePromotionDiscountAmount)).InexactFloat64()

	postLineSubtotal := decimal.Zero
	for _, amount := range lineNetAmounts {
		postLineSubtotal = postLineSubtotal.Add(amount)
	}
	postLineSubtotal = promotionRound(postLineSubtotal)
	result.PostLinePromotionSubtotal = postLineSubtotal.InexactFloat64()

	headerRules := filterSalesPromotionRulesByScope(rules, SalesPromotionScopeHeader)
	headerCurrentAmount := postLineSubtotal
	headerStackLocked := false
	headerSequence := 0
	grossSubtotal := promotionRound(decimal.NewFromFloat(result.GrossSubtotal))
	for _, rule := range headerRules {
		if headerStackLocked || !ruleMatchesCustomer(rule, request.CustomerID) {
			continue
		}
		if ruleHasProductSelector(rule) && !headerRuleMatchesAnyProduct(rule, request.Items, productContexts) {
			continue
		}
		if !headerRuleMeetsConditions(rule, grossSubtotal, postLineSubtotal) {
			continue
		}

		application, amount, err := calculateSalesPromotionApplication(rule, headerCurrentAmount, headerSequence+1)
		if err != nil {
			return nil, fmt.Errorf("evaluate header promotion %s: %w", promotionRuleIdentifier(rule), err)
		}
		if !amount.IsPositive() {
			continue
		}

		headerSequence++
		result.HeaderApplications = append(result.HeaderApplications, application)
		headerCurrentAmount = headerCurrentAmount.Sub(amount)
		if rule.BenefitType == SalesPromotionBenefitImmediateRebate {
			result.ImmediateRebateAmount += amount.InexactFloat64()
		}
		if !rule.Stackable || rule.Exclusive {
			headerStackLocked = true
		}
	}

	headerDiscount := postLineSubtotal.Sub(headerCurrentAmount)
	result.HeaderPromotionDiscountAmount = headerDiscount.InexactFloat64()
	result.ImmediateRebateAmount = promotionRound(decimal.NewFromFloat(result.ImmediateRebateAmount)).InexactFloat64()
	result.TotalPromotionDiscountAmount = promotionRound(decimal.NewFromFloat(result.LinePromotionDiscountAmount).Add(headerDiscount)).InexactFloat64()
	result.TotalDiscountAmount = promotionRound(decimal.NewFromFloat(result.ManualItemDiscountAmount).Add(decimal.NewFromFloat(result.TotalPromotionDiscountAmount))).InexactFloat64()
	result.NetBeforeTax = headerCurrentAmount.InexactFloat64()
	result.HeaderDiscountPercent = percentageOf(headerDiscount, postLineSubtotal)

	return result, nil
}

type promotionProductContext struct {
	Code  string
	SKU   string
	Model string
}

func (e *SalesPromotionEvaluator) loadPromotionProductContexts(
	tx *gorm.DB,
	items []models.SaleItemRequest,
	rules []SalesPromotionRule,
) (map[uint]promotionProductContext, error) {
	contexts := make(map[uint]promotionProductContext)
	if !salesPromotionRulesNeedProductContext(rules) {
		return contexts, nil
	}

	productIDs := make([]uint, 0, len(items))
	seenIDs := make(map[uint]struct{})
	for _, item := range items {
		if item.ProductID == 0 {
			continue
		}
		if _, exists := seenIDs[item.ProductID]; exists {
			continue
		}
		seenIDs[item.ProductID] = struct{}{}
		productIDs = append(productIDs, item.ProductID)
	}
	if len(productIDs) == 0 {
		return contexts, nil
	}

	db := tx
	if db == nil {
		db = e.db
	}
	if db == nil {
		return nil, fmt.Errorf("a database transaction is required to evaluate SKU/model promotion targets")
	}

	var products []models.Product
	if err := db.Select("id", "code", "sku", "model").Where("id IN ?", productIDs).Find(&products).Error; err != nil {
		return nil, fmt.Errorf("load promotion product targets: %w", err)
	}
	for _, product := range products {
		contexts[product.ID] = promotionProductContext{
			Code:  product.Code,
			SKU:   product.SKU,
			Model: product.Model,
		}
	}
	for _, productID := range productIDs {
		if _, found := contexts[productID]; !found {
			return nil, fmt.Errorf("product %d was not found while evaluating promotion targets", productID)
		}
	}

	return contexts, nil
}

func prepareActiveSalesPromotionRules(rules []SalesPromotionRule, transactionDate time.Time) ([]SalesPromotionRule, error) {
	activeRules := make([]SalesPromotionRule, 0, len(rules))
	for _, rule := range rules {
		if !rule.Active {
			continue
		}
		if transactionDate.IsZero() {
			return nil, fmt.Errorf("transaction date is required to evaluate active promotions")
		}
		if err := validateSalesPromotionRule(rule); err != nil {
			return nil, err
		}
		if !salesPromotionRuleIsActiveOn(rule, transactionDate) {
			continue
		}
		activeRules = append(activeRules, rule)
	}

	sort.SliceStable(activeRules, func(left, right int) bool {
		if activeRules[left].Priority != activeRules[right].Priority {
			return activeRules[left].Priority > activeRules[right].Priority
		}
		leftCode := strings.ToUpper(strings.TrimSpace(promotionRuleIdentifier(activeRules[left])))
		rightCode := strings.ToUpper(strings.TrimSpace(promotionRuleIdentifier(activeRules[right])))
		if leftCode != rightCode {
			return leftCode < rightCode
		}
		return activeRules[left].ID < activeRules[right].ID
	})

	return activeRules, nil
}

func validateSalesPromotionRule(rule SalesPromotionRule) error {
	if rule.Scope != SalesPromotionScopeLine && rule.Scope != SalesPromotionScopeHeader {
		return fmt.Errorf("promotion %s has an invalid scope", promotionRuleIdentifier(rule))
	}
	if rule.StartsAt != nil && rule.EndsAt != nil && rule.EndsAt.Before(*rule.StartsAt) {
		return fmt.Errorf("promotion %s ends before it starts", promotionRuleIdentifier(rule))
	}
	if rule.MinimumQuantity < 0 || rule.MinimumLineAmount < 0 || rule.MinimumInvoiceAmount < 0 {
		return fmt.Errorf("promotion %s has a negative eligibility threshold", promotionRuleIdentifier(rule))
	}
	if rule.ThresholdBasis != "" && rule.ThresholdBasis != SalesPromotionThresholdGross && rule.ThresholdBasis != SalesPromotionThresholdNet {
		return fmt.Errorf("promotion %s has an invalid threshold basis", promotionRuleIdentifier(rule))
	}

	switch rule.BenefitType {
	case SalesPromotionBenefitPercentage:
		if rule.FixedAmount != 0 {
			return fmt.Errorf("percentage promotion %s cannot include a fixed amount", promotionRuleIdentifier(rule))
		}
		if rule.Percentage > 0 && len(rule.PercentageSteps) > 0 {
			return fmt.Errorf("percentage promotion %s must use either percentage or percentage steps", promotionRuleIdentifier(rule))
		}
		steps := promotionPercentageSteps(rule)
		if len(steps) == 0 {
			return fmt.Errorf("percentage promotion %s requires a positive percentage", promotionRuleIdentifier(rule))
		}
		for _, step := range steps {
			if step <= 0 || step > 100 {
				return fmt.Errorf("percentage promotion %s has an invalid percentage step", promotionRuleIdentifier(rule))
			}
		}
	case SalesPromotionBenefitFixedDiscount, SalesPromotionBenefitImmediateRebate:
		if rule.FixedAmount <= 0 {
			return fmt.Errorf("fixed promotion %s requires a positive fixed amount", promotionRuleIdentifier(rule))
		}
		if rule.Percentage != 0 || len(rule.PercentageSteps) > 0 {
			return fmt.Errorf("fixed promotion %s cannot include percentage values", promotionRuleIdentifier(rule))
		}
	default:
		return fmt.Errorf("promotion %s has an invalid benefit type", promotionRuleIdentifier(rule))
	}

	return nil
}

func filterSalesPromotionRulesByScope(rules []SalesPromotionRule, scope SalesPromotionScope) []SalesPromotionRule {
	filtered := make([]SalesPromotionRule, 0, len(rules))
	for _, rule := range rules {
		if rule.Scope == scope {
			filtered = append(filtered, rule)
		}
	}
	return filtered
}

func salesPromotionRuleIsActiveOn(rule SalesPromotionRule, transactionDate time.Time) bool {
	var start time.Time
	if rule.StartsAt != nil {
		start = *rule.StartsAt
	}
	return salesPromotionDateRangeIncludes(start, rule.EndsAt, transactionDate)
}

func ruleMatchesCustomer(rule SalesPromotionRule, customerID uint) bool {
	if len(rule.TargetCustomerIDs) == 0 {
		return true
	}
	for _, targetCustomerID := range rule.TargetCustomerIDs {
		if customerID != 0 && customerID == targetCustomerID {
			return true
		}
	}
	return false
}

func ruleMatchesProduct(rule SalesPromotionRule, productID uint, product promotionProductContext) bool {
	if !ruleHasProductSelector(rule) {
		return true
	}
	for _, targetProductID := range rule.TargetProductIDs {
		if productID != 0 && productID == targetProductID {
			return true
		}
	}
	for _, targetSKU := range rule.TargetProductSKUs {
		if strings.EqualFold(strings.TrimSpace(targetSKU), strings.TrimSpace(product.SKU)) ||
			strings.EqualFold(strings.TrimSpace(targetSKU), strings.TrimSpace(product.Code)) {
			return true
		}
	}
	for _, targetModel := range rule.TargetProductModels {
		if strings.EqualFold(strings.TrimSpace(targetModel), strings.TrimSpace(product.Model)) {
			return true
		}
	}
	return false
}

func headerRuleMatchesAnyProduct(
	rule SalesPromotionRule,
	items []models.SaleItemRequest,
	products map[uint]promotionProductContext,
) bool {
	for _, item := range items {
		if ruleMatchesProduct(rule, item.ProductID, products[item.ProductID]) {
			return true
		}
	}
	return false
}

func ruleHasProductSelector(rule SalesPromotionRule) bool {
	return len(rule.TargetProductIDs) > 0 || len(rule.TargetProductSKUs) > 0 || len(rule.TargetProductModels) > 0
}

func salesPromotionRulesNeedProductContext(rules []SalesPromotionRule) bool {
	for _, rule := range rules {
		if ruleHasProductSelector(rule) {
			return true
		}
	}
	return false
}

func (rule SalesPromotionRule) meetsMinimum(basis decimal.Decimal, minimum float64) bool {
	threshold := decimal.NewFromFloat(minimum)
	if rule.MinimumExclusive {
		return basis.GreaterThan(threshold)
	}
	return basis.GreaterThanOrEqual(threshold)
}

func lineRuleMeetsConditions(
	rule SalesPromotionRule,
	item models.SaleItemRequest,
	grossAmount decimal.Decimal,
	netAfterManualDiscount decimal.Decimal,
) bool {
	if item.Quantity < rule.MinimumQuantity {
		return false
	}
	basis := grossAmount
	if rule.ThresholdBasis == SalesPromotionThresholdNet {
		basis = netAfterManualDiscount
	}
	return rule.meetsMinimum(basis, rule.MinimumLineAmount)
}

func headerRuleMeetsConditions(rule SalesPromotionRule, grossSubtotal, netAfterLinePromotions decimal.Decimal) bool {
	basis := grossSubtotal
	if rule.ThresholdBasis == SalesPromotionThresholdNet {
		basis = netAfterLinePromotions
	}
	return rule.meetsMinimum(basis, rule.MinimumInvoiceAmount)
}

func calculateManualSaleItemDiscount(item models.SaleItemRequest) (decimal.Decimal, decimal.Decimal, error) {
	if item.Quantity <= 0 {
		return decimal.Zero, decimal.Zero, fmt.Errorf("quantity must be greater than zero")
	}
	if item.UnitPrice < 0 {
		return decimal.Zero, decimal.Zero, fmt.Errorf("unit price cannot be negative")
	}

	grossAmount := promotionRound(decimal.NewFromFloat(item.Quantity).Mul(decimal.NewFromFloat(item.UnitPrice)))
	percentage := item.DiscountPercent
	if percentage == nil {
		percentage = item.Discount
	}
	if item.DiscountAmount != nil && percentage != nil && *item.DiscountAmount > 0 && *percentage > 0 {
		return decimal.Zero, decimal.Zero, fmt.Errorf("discount amount and discount percent cannot both be positive")
	}

	manualDiscount := decimal.Zero
	if item.DiscountAmount != nil {
		if *item.DiscountAmount < 0 {
			return decimal.Zero, decimal.Zero, fmt.Errorf("discount amount cannot be negative")
		}
		manualDiscount = promotionRound(decimal.NewFromFloat(*item.DiscountAmount))
	} else if percentage != nil {
		if *percentage < 0 || *percentage > 100 {
			return decimal.Zero, decimal.Zero, fmt.Errorf("discount percent must be between 0 and 100")
		}
		manualDiscount = promotionRound(grossAmount.Mul(decimal.NewFromFloat(*percentage)).Div(decimal.NewFromInt(100)))
	}
	if manualDiscount.GreaterThan(grossAmount) {
		manualDiscount = grossAmount
	}

	return grossAmount, manualDiscount, nil
}

func calculateSalesPromotionApplication(
	rule SalesPromotionRule,
	baseAmount decimal.Decimal,
	sequence int,
) (SalesPromotionApplication, decimal.Decimal, error) {
	if !baseAmount.IsPositive() {
		return SalesPromotionApplication{}, decimal.Zero, nil
	}

	application := SalesPromotionApplication{
		PromotionID:      rule.ID,
		PromotionCode:    promotionRuleIdentifier(rule),
		PromotionName:    promotionRuleName(rule),
		PromotionVersion: promotionRuleVersion(rule),
		Scope:            rule.Scope,
		BenefitType:      rule.BenefitType,
		Sequence:         sequence,
		BaseAmount:       baseAmount.InexactFloat64(),
		DisplayText:      strings.TrimSpace(rule.DisplayText),
	}

	var discountAmount decimal.Decimal
	switch rule.BenefitType {
	case SalesPromotionBenefitPercentage:
		remainingAmount := baseAmount
		steps := promotionPercentageSteps(rule)
		components := make([]SalesPromotionComponent, 0, len(steps))
		for _, step := range steps {
			componentAmount := promotionRound(remainingAmount.Mul(decimal.NewFromFloat(step)).Div(decimal.NewFromInt(100)))
			if componentAmount.GreaterThan(remainingAmount) {
				componentAmount = remainingAmount
			}
			components = append(components, SalesPromotionComponent{
				Percent: step,
				Amount:  componentAmount.InexactFloat64(),
			})
			discountAmount = discountAmount.Add(componentAmount)
			remainingAmount = remainingAmount.Sub(componentAmount)
		}
		application.Components = components
		if application.DisplayText == "" {
			application.DisplayText = percentageStepsDisplay(steps)
		}
	case SalesPromotionBenefitFixedDiscount, SalesPromotionBenefitImmediateRebate:
		discountAmount = promotionRound(decimal.NewFromFloat(rule.FixedAmount))
		if discountAmount.GreaterThan(baseAmount) {
			discountAmount = baseAmount
		}
		if application.DisplayText == "" {
			if rule.BenefitType == SalesPromotionBenefitImmediateRebate {
				application.DisplayText = "Cashback potong invoice"
			} else {
				application.DisplayText = "Diskon nominal"
			}
		}
	default:
		return SalesPromotionApplication{}, decimal.Zero, fmt.Errorf("invalid benefit type")
	}

	discountAmount = promotionRound(discountAmount)
	application.DiscountAmount = discountAmount.InexactFloat64()
	return application, discountAmount, nil
}

func promotionPercentageSteps(rule SalesPromotionRule) []float64 {
	if len(rule.PercentageSteps) > 0 {
		return append([]float64(nil), rule.PercentageSteps...)
	}
	if rule.Percentage > 0 {
		return []float64{rule.Percentage}
	}
	return nil
}

func promotionRuleIdentifier(rule SalesPromotionRule) string {
	if code := strings.TrimSpace(rule.Code); code != "" {
		return code
	}
	if rule.ID != 0 {
		return fmt.Sprintf("PROMO-%d", rule.ID)
	}
	return "PROMO-UNSPECIFIED"
}

func promotionRuleName(rule SalesPromotionRule) string {
	if name := strings.TrimSpace(rule.Name); name != "" {
		return name
	}
	return promotionRuleIdentifier(rule)
}

func promotionRuleVersion(rule SalesPromotionRule) int {
	if rule.Version > 0 {
		return rule.Version
	}
	return 1
}

func percentageStepsDisplay(steps []float64) string {
	labels := make([]string, 0, len(steps))
	for _, step := range steps {
		labels = append(labels, decimal.NewFromFloat(step).String())
	}
	return strings.Join(labels, " + ")
}

func promotionApplicationText(applications []SalesPromotionApplication) string {
	labels := make([]string, 0, len(applications))
	for _, application := range applications {
		if application.DisplayText != "" {
			labels = append(labels, application.DisplayText)
		}
	}
	return strings.Join(labels, " + ")
}

func promotionRound(value decimal.Decimal) decimal.Decimal {
	return value.Round(2)
}

func percentageOf(amount, base decimal.Decimal) float64 {
	if !base.IsPositive() || !amount.IsPositive() {
		return 0
	}
	return promotionRound(amount.Mul(decimal.NewFromInt(100)).Div(base)).InexactFloat64()
}

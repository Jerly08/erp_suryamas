package models

import (
	"encoding/json"
	"fmt"
	"time"

	"gorm.io/gorm"
)

// Sales promotion scopes describe where a promotion is evaluated. A promotion
// can carry more than one scope for a demo campaign, but each scope is stored
// once so targeting remains auditable rather than being hidden in free text.
const (
	SalesPromotionScopeInvoice         = "INVOICE"
	SalesPromotionScopeCustomer        = "CUSTOMER"
	SalesPromotionScopeProduct         = "PRODUCT"
	SalesPromotionScopeCustomerProduct = "CUSTOMER_PRODUCT"
)

// Sales promotion discount types. CASHBACK_IMMEDIATE is intentionally treated
// as an invoice deduction; it is not a later cash liability or separate
// payment, matching the requested same-invoice cashback behaviour.
const (
	SalesPromotionDiscountPercentage        = "PERCENTAGE"
	SalesPromotionDiscountFixed             = "FIXED"
	SalesPromotionDiscountTieredPercentage  = "TIERED_PERCENTAGE"
	SalesPromotionDiscountCashbackImmediate = "CASHBACK_IMMEDIATE"
)

const (
	SalesPromotionTargetCustomer = "CUSTOMER"
	SalesPromotionTargetProduct  = "PRODUCT"
	SalesPromotionTargetInvoice  = "INVOICE"
)

// SalesPromotion is a reusable campaign header. It deliberately contains no
// linkage to Accurate or a posted sales document: this demo data layer can be
// previewed before a promotion is applied to an order/invoice.
type SalesPromotion struct {
	ID               uint           `json:"id" gorm:"primaryKey"`
	Code             string         `json:"code" gorm:"not null;size:50;index"`
	Name             string         `json:"name" gorm:"not null;size:160"`
	Description      string         `json:"description" gorm:"type:text"`
	StartDate        time.Time      `json:"start_date" gorm:"not null;index"`
	EndDate          *time.Time     `json:"end_date,omitempty" gorm:"index"`
	IsActive         bool           `json:"is_active" gorm:"not null;default:true;index"`
	Priority         int            `json:"priority" gorm:"not null;default:0;index"`
	Stackable        bool           `json:"stackable" gorm:"not null;default:true"`
	MinimumExclusive bool           `json:"minimum_exclusive" gorm:"not null;default:false"`
	MinimumAmount    float64        `json:"minimum_amount" gorm:"type:decimal(15,2);not null;default:0"`
	DiscountType     string         `json:"discount_type" gorm:"not null;size:40"`
	DiscountValue    float64        `json:"discount_value" gorm:"type:decimal(15,4);not null;default:0"`
	DiscountDisplay  string         `json:"discount_display" gorm:"size:120"`
	CreatedBy        uint           `json:"created_by" gorm:"index"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`
	DeletedAt        gorm.DeletedAt `json:"-" gorm:"index"`

	Scopes        []SalesPromotionScope        `json:"scopes" gorm:"foreignKey:SalesPromotionID"`
	Targets       []SalesPromotionTarget       `json:"targets" gorm:"foreignKey:SalesPromotionID"`
	DiscountTiers []SalesPromotionDiscountTier `json:"discount_tiers" gorm:"foreignKey:SalesPromotionID"`
}

// SalesPromotionScope identifies a level where the header can apply.
type SalesPromotionScope struct {
	ID               uint           `json:"id" gorm:"primaryKey"`
	SalesPromotionID uint           `json:"sales_promotion_id" gorm:"not null;index"`
	Scope            string         `json:"scope" gorm:"not null;size:40"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`
	DeletedAt        gorm.DeletedAt `json:"-" gorm:"index"`
}

// SalesPromotionTarget keeps customer, product/SKU, and optional invoice
// eligibility explicit. A CUSTOMER_PRODUCT scope requires at least one target
// of each type, and evaluation requires both to match.
type SalesPromotionTarget struct {
	ID               uint           `json:"id" gorm:"primaryKey"`
	SalesPromotionID uint           `json:"sales_promotion_id" gorm:"not null;index"`
	TargetType       string         `json:"target_type" gorm:"not null;size:30"`
	TargetID         uint           `json:"target_id" gorm:"not null;index"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`
	DeletedAt        gorm.DeletedAt `json:"-" gorm:"index"`
}

// SalesPromotionDiscountTier represents a sequential percentage discount. For
// example 25, 10, 5 is calculated as 25% then 10% of the remainder, then 5%
// of the new remainder. DiscountDisplay exposes it as "25 + 10 + 5".
type SalesPromotionDiscountTier struct {
	ID               uint           `json:"id" gorm:"primaryKey"`
	SalesPromotionID uint           `json:"sales_promotion_id" gorm:"not null;index"`
	Sequence         int            `json:"sequence" gorm:"not null"`
	Percent          float64        `json:"percent" gorm:"type:decimal(8,4);not null"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`
	DeletedAt        gorm.DeletedAt `json:"-" gorm:"index"`
}

// SalesPromotionUpsertRequest matches the demo frontend payload. Dates accept
// either YYYY-MM-DD or RFC3339 strings and are parsed by the service.
type SalesPromotionUpsertRequest struct {
	Code             string                    `json:"code,omitempty"`
	Name             string                    `json:"name"`
	Description      string                    `json:"description,omitempty"`
	StartDate        string                    `json:"start_date"`
	EndDate          *string                   `json:"end_date,omitempty"`
	IsActive         *bool                     `json:"is_active,omitempty"`
	Scopes           []string                  `json:"scopes"`
	CustomerIDs      []uint                    `json:"customer_ids,omitempty"`
	ProductIDs       []uint                    `json:"product_ids,omitempty"`
	InvoiceIDs       []uint                    `json:"invoice_ids,omitempty"`
	MinimumExclusive *bool                     `json:"minimum_exclusive,omitempty"`
	MinimumAmount    float64                   `json:"minimum_amount,omitempty"`
	DiscountType     string                    `json:"discount_type"`
	DiscountValue    float64                   `json:"discount_value,omitempty"`
	DiscountDisplay  string                    `json:"discount_display,omitempty"`
	DiscountTiers    []SalesPromotionTierInput `json:"discount_tiers,omitempty"`
	Priority         int                       `json:"priority,omitempty"`
	Stackable        *bool                     `json:"stackable,omitempty"`
}

// SalesPromotionTierInput accepts the compact frontend number form (25) and
// the richer form ({"value":25,"discount_type":"PERCENTAGE"}). Tiered
// promotions are percentage-only; the service validates the final type.
type SalesPromotionTierInput struct {
	Value        float64 `json:"value"`
	DiscountType string  `json:"discount_type,omitempty"`
}

func (input *SalesPromotionTierInput) UnmarshalJSON(data []byte) error {
	var numeric float64
	if err := json.Unmarshal(data, &numeric); err == nil {
		input.Value = numeric
		input.DiscountType = SalesPromotionDiscountPercentage
		return nil
	}

	var object struct {
		Value           *float64 `json:"value"`
		Percent         *float64 `json:"percent"`
		DiscountPercent *float64 `json:"discount_percent"`
		DiscountType    string   `json:"discount_type"`
	}
	if err := json.Unmarshal(data, &object); err != nil {
		return fmt.Errorf("discount tier must be a number or object: %w", err)
	}
	switch {
	case object.Value != nil:
		input.Value = *object.Value
	case object.Percent != nil:
		input.Value = *object.Percent
	case object.DiscountPercent != nil:
		input.Value = *object.DiscountPercent
	default:
		return fmt.Errorf("discount tier object requires value, percent, or discount_percent")
	}
	input.DiscountType = object.DiscountType
	return nil
}

type SalesPromotionFilter struct {
	ActiveOn   *time.Time
	ActiveOnly bool
}

// SalesPromotionPreviewRequest is deliberately document-agnostic: it lets the
// sales form preview a promotion before it creates a Sales Order or invoice.
// Its item values are evaluated through the same rule engine as CreateSale.
// Items are authoritative; invoice_subtotal is retained for backward
// compatibility and must equal their gross total when it is supplied.
type SalesPromotionPreviewRequest struct {
	CustomerID      uint    `json:"customer_id"`
	InvoiceID       *uint   `json:"invoice_id,omitempty"`
	TransactionDate string  `json:"transaction_date,omitempty"`
	InvoiceSubtotal float64 `json:"invoice_subtotal"`
	// PromotionCode optionally restricts the preview to one campaign, exactly
	// like SaleCreateRequest.promotion_code. Empty means all eligible campaigns.
	PromotionCode string `json:"promotion_code,omitempty"`
	// DiscountPercent is the manual header discount to apply before header
	// promotions. It is optional for existing clients and defaults to zero.
	DiscountPercent float64                     `json:"discount_percent,omitempty"`
	Items           []SalesPromotionPreviewItem `json:"items"`
}

type SalesPromotionPreviewItem struct {
	ProductID       uint     `json:"product_id"`
	Quantity        float64  `json:"quantity"`
	UnitPrice       float64  `json:"unit_price"`
	LineAmount      float64  `json:"line_amount"`
	DiscountPercent *float64 `json:"discount_percent,omitempty"`
	DiscountAmount  *float64 `json:"discount_amount,omitempty"`
}

type SalesPromotionPreviewApplication struct {
	PromotionID     uint    `json:"promotion_id"`
	PromotionCode   string  `json:"promotion_code"`
	PromotionName   string  `json:"promotion_name"`
	Scope           string  `json:"scope"`
	ProductID       *uint   `json:"product_id,omitempty"`
	DiscountType    string  `json:"discount_type"`
	DiscountDisplay string  `json:"discount_display"`
	DiscountAmount  float64 `json:"discount_amount"`
}

type SalesPromotionPreviewLineDiscount struct {
	// ItemIndex makes duplicate product rows unambiguous. Older consumers can
	// continue to match by product_id or response order.
	ItemIndex      int     `json:"item_index"`
	ProductID      uint    `json:"product_id"`
	LineAmount     float64 `json:"line_amount"`
	DiscountAmount float64 `json:"discount_amount"`
}

type SalesPromotionPreviewResult struct {
	Applications  []SalesPromotionPreviewApplication  `json:"applications"`
	LineDiscounts []SalesPromotionPreviewLineDiscount `json:"line_discounts"`
	// InvoiceDiscountAmount is retained as the stable name for header-level
	// promotion discount. HeaderPromotionDiscountAmount is the clearer alias
	// for new consumers.
	InvoiceDiscountAmount         float64 `json:"invoice_discount_amount"`
	TotalDiscountAmount           float64 `json:"total_discount_amount"`
	GrossSubtotal                 float64 `json:"gross_subtotal"`
	ManualItemDiscountAmount      float64 `json:"manual_item_discount_amount"`
	ManualHeaderDiscountAmount    float64 `json:"manual_header_discount_amount"`
	LinePromotionDiscountAmount   float64 `json:"line_promotion_discount_amount"`
	HeaderPromotionDiscountAmount float64 `json:"header_promotion_discount_amount"`
	HeaderDiscountAmount          float64 `json:"header_discount_amount"`
	TotalPromotionDiscountAmount  float64 `json:"total_promotion_discount_amount"`
	NetBeforeTax                  float64 `json:"net_before_tax"`
}

package models

import (
	"github.com/shopspring/decimal"
	"time"
)

// Quantities are stored in indivisible inventory units. Money is rounded only at posting.
type ProductionOrder struct {
	DueDate    *time.Time           `json:"due_date"`
	ID         uint                 `json:"id"`
	ProductID  uint                 `json:"product_id"`
	BomID      uint                 `json:"bom_id"`
	Revision   int                  `json:"revision"`
	SaleID     *uint                `json:"sale_id"`
	Target     int                  `json:"target"`
	Started    int                  `json:"started"`
	Completed  int                  `json:"completed"`
	Status     string               `json:"status"`
	Planned    decimal.Decimal      `json:"planned"`
	Materials  decimal.Decimal      `json:"materials"`
	LaborHours decimal.Decimal      `json:"labor_hours"`
	Labor      decimal.Decimal      `json:"labor"`
	Overhead   decimal.Decimal      `json:"overhead"`
	Received   decimal.Decimal      `json:"received"`
	LastDate   time.Time            `json:"last_date"`
	CreatedBy  uint                 `json:"created_by"`
	CreatedAt  time.Time            `json:"created_at"`
	UpdatedAt  time.Time            `json:"updated_at"`
	Version    int                  `json:"version"`
	RequestKey string               `json:"-"`
	Lines      []ProductionMaterial `json:"lines" gorm:"foreignKey:OrderID"`
	Events     []ProductionEvent    `json:"events" gorm:"foreignKey:OrderID"`
}

func (o ProductionOrder) WIP() decimal.Decimal {
	return o.Materials.Add(o.Labor).Add(o.Overhead).Sub(o.Received)
}

type ProductionMaterial struct {
	ID           uint            `json:"id"`
	OrderID      uint            `json:"order_id"`
	ProductID    uint            `json:"product_id"`
	Unit         string          `json:"unit"`
	PerUnit      decimal.Decimal `json:"per_unit"`
	Required     int             `json:"required"`
	PlannedPrice decimal.Decimal `json:"planned_price"`
	Reserved     int             `json:"reserved"`
	Consumed     int             `json:"consumed"`
	Amount       decimal.Decimal `json:"amount"`
}

type ProductionEvent struct {
	ReversesID        *uint           `json:"reverses_id,omitempty"`
	ID                uint            `json:"id"`
	OrderID           uint            `json:"order_id"`
	Action            string          `json:"action"`
	Quantity          int             `json:"quantity"`
	Materials         decimal.Decimal `json:"materials"`
	LaborHours        decimal.Decimal `json:"labor_hours"`
	Labor             decimal.Decimal `json:"labor"`
	Overhead          decimal.Decimal `json:"overhead"`
	Amount            decimal.Decimal `json:"amount"`
	JournalID         *uint64         `json:"journal_id"`
	PurchaseRequestID *uint           `json:"purchase_request_id"`
	ActorID           uint            `json:"actor_id"`
	Date              time.Time       `json:"date"`
	CreatedAt         time.Time       `json:"created_at"`
	Note              string          `json:"note"`
}

type ProductionRequest struct {
	DueDate    string            `json:"due_date"`
	BomID      uint              `json:"bom_id"`
	SaleID     *uint             `json:"sale_id"`
	Date       string            `json:"date"`
	Quantity   int               `json:"quantity"`
	Note       string            `json:"note" binding:"max=300"`
	Version    int               `json:"version"`
	RequestKey string            `json:"request_key"`
	LaborHours decimal.Decimal   `json:"labor_hours"`
	Labor      decimal.Decimal   `json:"labor"`
	Overhead   decimal.Decimal   `json:"overhead"`
	Inputs     []ProductionInput `json:"inputs"`
}

type ProductionInput struct {
	ProductID uint            `json:"product_id"`
	Quantity  decimal.Decimal `json:"quantity"`
	Unit      string          `json:"unit"`
}

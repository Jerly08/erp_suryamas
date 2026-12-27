package models

import (
	"github.com/shopspring/decimal"
	"time"
)

type PurchaseReturn struct {
	ID             uint            `json:"id"`
	PurchaseID     uint            `json:"purchase_id"`
	PurchaseItemID uint            `json:"purchase_item_id"`
	ProductID      uint            `json:"product_id"`
	RequestKey     string          `json:"-"`
	Code           string          `json:"code"`
	Date           time.Time       `json:"date"`
	Quantity       int             `json:"quantity"`
	Net            decimal.Decimal `json:"net"`
	VAT            decimal.Decimal `json:"vat"`
	Payable        decimal.Decimal `json:"payable"`
	Advance        decimal.Decimal `json:"advance"`
	Reason         string          `json:"reason"`
	ActorID        uint            `json:"actor_id"`
	JournalID      *uint64         `json:"journal_id"`
	CreatedAt      time.Time       `json:"created_at"`
}
type ReturnRequest struct {
	ItemID     uint   `json:"purchase_item_id" binding:"required"`
	Quantity   int    `json:"quantity" binding:"gt=0"`
	Date       string `json:"date" binding:"required"`
	Reason     string `json:"reason" binding:"required,max=300"`
	RequestKey string `json:"request_key" binding:"required,uuid4"`
}

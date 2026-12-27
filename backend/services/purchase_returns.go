package services

import (
	"app-sistem-akuntansi/models"
	"fmt"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strings"
	"time"
)

type ReturnOption struct {
	ID        uint            `json:"id"`
	Product   string          `json:"product"`
	Available int             `json:"available"`
	Received  int             `json:"received"`
	Returned  int             `json:"returned"`
	Quantity  int             `json:"quantity"`
	Net       decimal.Decimal `json:"net"`
	VAT       decimal.Decimal `json:"vat"`
}
type ReturnOverview struct {
	Items       []ReturnOption          `json:"items"`
	History     []models.PurchaseReturn `json:"history"`
	Outstanding float64                 `json:"outstanding"`
}

func returnShare(amount decimal.Decimal, original, previous, qty int) decimal.Decimal {
	portion := func(q int) decimal.Decimal {
		return amount.Mul(decimal.NewFromInt(int64(q))).DivRound(decimal.NewFromInt(int64(original)), 2)
	}
	return portion(previous + qty).Sub(portion(previous))
}

// Build the same eligibility data for preview and posting. Only the latter
// runs with the purchase and product rows locked.
func PurchaseReturnOverview(tx *gorm.DB, po *models.Purchase, date time.Time) (ReturnOverview, error) {
	result := ReturnOverview{Outstanding: po.OutstandingAmount, Items: []ReturnOption{}, History: []models.PurchaseReturn{}}
	if po.Status != "APPROVED" && po.Status != "PAID" && po.Status != "COMPLETED" {
		return result, fmt.Errorf("PO_STATUS")
	}
	if po.TotalTaxDeductions != 0 || po.OtherTaxAdditions != 0 || po.OtherCostAmount != 0 || po.FreightCost != 0 || po.OrderDiscountAmount != 0 || po.VATTreatment == models.PurchaseVATTreatmentComponentDPPNilaiLain {
		return result, fmt.Errorf("SPECIAL_PO")
	}
	if err := tx.Where("purchase_id=?", po.ID).Order("id desc").Find(&result.History).Error; err != nil {
		return result, err
	}
	var receiptItems []struct {
		PurchaseItemID uint
		Qty            int
	}
	if err := tx.Table("purchase_receipt_items i").Select("i.purchase_item_id,sum(i.quantity_received) AS qty").Joins("JOIN purchase_receipts r ON r.id=i.receipt_id").
		Where("r.purchase_id=? AND r.received_date<? AND r.status IN ('PARTIAL','COMPLETE') AND r.deleted_at IS NULL AND i.deleted_at IS NULL", po.ID, date.AddDate(0, 0, 1)).Group("i.purchase_item_id").Scan(&receiptItems).Error; err != nil {
		return result, err
	}
	amounts := decimal.Zero
	for _, item := range po.PurchaseItems {
		amounts = amounts.Add(decimal.NewFromFloat(item.TotalPrice))
	}
	if !amounts.IsPositive() || !amounts.Add(decimal.NewFromFloat(po.PPNAmount)).Equal(decimal.NewFromFloat(po.TotalAmount)) {
		return result, fmt.Errorf("SPECIAL_PO")
	}
	cumulative := decimal.Zero
	for _, item := range po.PurchaseItems {
		net := decimal.NewFromFloat(item.TotalPrice)
		vat := decimal.NewFromFloat(po.PPNAmount)
		current := cumulative.Add(net)
		tax := vat.Mul(current).DivRound(amounts, 2).Sub(vat.Mul(cumulative).DivRound(amounts, 2))
		cumulative = current
		if item.Product == nil || !isInventoryValuationPurchaseItem(&item) || item.Product.IsAssembly || item.Quantity <= 0 || !net.IsPositive() {
			continue
		}
		p := item.Product
		opt := ReturnOption{ID: item.ID, Product: p.Code + " · " + p.Name, Quantity: item.Quantity, Net: net, VAT: tax}
		for _, v := range receiptItems {
			if v.PurchaseItemID == item.ID {
				opt.Received = v.Qty
			}
		}
		for _, v := range result.History {
			if v.PurchaseItemID == item.ID {
				opt.Returned += v.Quantity
			}
		}
		opt.Available = max(0, min(opt.Received, item.Quantity)-opt.Returned)
		opt.Available = min(opt.Available, max(0, p.Stock-p.ReservedProduction))
		result.Items = append(result.Items, opt)
	}
	return result, nil
}

func PostPurchaseReturn(tx *gorm.DB, id, user uint, r models.ReturnRequest) (*models.PurchaseReturn, error) {
	var po models.Purchase
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Preload("PurchaseItems", func(q *gorm.DB) *gorm.DB { return q.Order("id") }).Preload("PurchaseItems.Product").First(&po, id).Error; err != nil {
		return nil, err
	}
	date, err := productionDate(tx, r.Date)
	if err != nil {
		return nil, err
	}
	if date.Before(documentDay(po.Date)) || strings.TrimSpace(r.Reason) == "" || user == 0 || r.RequestKey == "" || r.Quantity < 1 {
		return nil, fmt.Errorf("INVALID_RETURN")
	}
	var existing int64
	if err := tx.Model(&models.PurchaseReturn{}).Where("request_key=?", r.RequestKey).Count(&existing).Error; err != nil {
		return nil, err
	}
	if existing != 0 {
		return nil, fmt.Errorf("DUPLICATE_RETURN")
	}
	view, err := PurchaseReturnOverview(tx, &po, date)
	if err != nil {
		return nil, err
	}
	var opt ReturnOption
	for _, v := range view.Items {
		if v.ID == r.ItemID {
			opt = v
		}
	}
	if r.Quantity > opt.Available {
		return nil, fmt.Errorf("RETURN_LIMIT")
	}
	var p models.Product
	for _, i := range po.PurchaseItems {
		if i.ID == r.ItemID {
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&p, *i.ProductID).Error; err != nil {
				return nil, err
			}
		}
	}
	if p.ID == 0 || p.IsAssembly || p.IsService || p.Stock-p.ReservedProduction < r.Quantity {
		return nil, fmt.Errorf("RETURN_LIMIT")
	}
	var original models.SSOTJournalEntry
	if err := tx.Preload("Lines").Where("source_type='PURCHASE' AND source_id=? AND status='POSTED' AND reversed_by IS NULL", id).First(&original).Error; err != nil {
		return nil, fmt.Errorf("PO_JOURNAL")
	}
	ret := models.PurchaseReturn{PurchaseID: id, ProductID: p.ID, PurchaseItemID: r.ItemID, Reason: strings.TrimSpace(r.Reason), ActorID: user, Quantity: r.Quantity, Date: date, RequestKey: r.RequestKey}
	ret.Net = returnShare(opt.Net, opt.Quantity, opt.Returned, r.Quantity)
	ret.VAT = returnShare(opt.VAT, opt.Quantity, opt.Returned, r.Quantity)
	total := ret.Net.Add(ret.VAT)
	if !ret.Net.IsPositive() || po.OutstandingAmount < 0 {
		return nil, fmt.Errorf("INVALID_RETURN")
	}
	if models.IsCreditPurchaseMethod(po.PaymentMethod) {
		ret.Payable = decimal.Min(total, decimal.NewFromFloat(po.OutstandingAmount))
	}
	ret.Advance = total.Sub(ret.Payable)
	code, err := nextDocumentCode(tx, "purchase_returns", "code", "DN/"+date.Format("2006/01")+"/")
	if err != nil {
		return nil, err
	}
	ret.Code = code
	if err := tx.Create(&ret).Error; err != nil {
		return nil, err
	}
	desc := code + " · " + po.Code + " · " + p.Code
	var lines []JournalLineRequest
	add := func(account uint, debit, credit decimal.Decimal) error {
		for _, l := range original.Lines {
			if l.AccountID == uint64(account) && ((debit.IsPositive() && l.CreditAmount.IsPositive()) || (credit.IsPositive() && l.DebitAmount.IsPositive())) {
				lines = append(lines, JournalLineRequest{AccountID: uint64(account), Description: desc, DebitAmount: debit, CreditAmount: credit})
				return nil
			}
		}
		return fmt.Errorf("PO_JOURNAL")
	}
	if ret.Payable.IsPositive() {
		if po.CreditAccountID == nil {
			return nil, fmt.Errorf("PO_JOURNAL")
		}
		if err := add(*po.CreditAccountID, ret.Payable, decimal.Zero); err != nil {
			return nil, err
		}
		if err := reduceReturnTerms(tx, &po, ret.Payable); err != nil {
			return nil, err
		}
		if err := tx.Model(&po).Update("outstanding_amount", decimal.NewFromFloat(po.OutstandingAmount).Sub(ret.Payable).InexactFloat64()).Error; err != nil {
			return nil, err
		}
	}
	if ret.Advance.IsPositive() {
		var a models.Account
		if err := tx.Where("code='1104-001' AND type='ASSET' AND is_active AND NOT is_header").First(&a).Error; err != nil {
			return nil, fmt.Errorf("ADVANCE_ACCOUNT")
		}
		lines = append(lines, JournalLineRequest{AccountID: uint64(a.ID), Description: desc, DebitAmount: ret.Advance})
	}
	helper := NewTaxAccountHelper(tx)
	inv, err := helper.GetInventoryAccount(tx)
	if err != nil {
		return nil, err
	}
	if err := add(inv.ID, decimal.Zero, ret.Net); err != nil {
		return nil, err
	}
	if ret.VAT.IsPositive() {
		vat, err := helper.GetPurchaseInputVATAccount(tx)
		if err != nil {
			return nil, err
		}
		if err := add(vat.ID, decimal.Zero, ret.VAT); err != nil {
			return nil, err
		}
	}
	if err := adjustRawBalance(tx, &p, -r.Quantity, ret.Net.Neg()); err != nil {
		return nil, err
	}
	card := models.Inventory{ProductID: p.ID, ReferenceType: "PURCHASE_RETURN", ReferenceID: ret.ID, Type: "OUT", Quantity: r.Quantity, TotalCost: ret.Net.InexactFloat64(), UnitCost: ret.Net.DivRound(decimal.NewFromInt(int64(r.Quantity)), 2).InexactFloat64(), TransactionDate: date, Notes: desc}
	if err := tx.Create(&card).Error; err != nil {
		return nil, err
	}
	journal, err := NewUnifiedJournalService(tx).CreateJournalEntryWithTx(tx, &JournalEntryRequest{EntryDate: date, Reference: code, Description: desc, Notes: ret.Reason, CreatedBy: uint64(user), SourceType: "PURCHASE_RETURN", SourceID: uint64(po.ID), AutoPost: true, SystemGenerated: true, Lines: lines})
	if err != nil {
		return nil, err
	}
	if journal.Status != "POSTED" {
		return nil, fmt.Errorf("PO_JOURNAL")
	}
	if err := tx.Model(journal).Update("source_code", code).Error; err != nil {
		return nil, err
	}
	ret.JournalID = &journal.ID
	return &ret, tx.Model(&ret).Update("journal_id", journal.ID).Error
}

// Reduce the last unpaid installment first without fabricating cash receipts.
func reduceReturnTerms(tx *gorm.DB, po *models.Purchase, amount decimal.Decimal) error {
	if err := tx.Where("purchase_id=?", po.ID).Order("sequence,id").Find(&po.PaymentTerms).Error; err != nil {
		return err
	}
	if len(po.PaymentTerms) == 0 {
		return nil
	}
	if err := hydratePurchasePaymentTermsWithAllocations(tx, po); err != nil {
		return err
	}
	for i := len(po.PaymentTerms) - 1; i >= 0 && amount.IsPositive(); i-- {
		term := &po.PaymentTerms[i]
		open := decimal.NewFromFloat(term.OutstandingAmount)
		reduction := decimal.Min(open, amount)
		if reduction.IsZero() {
			continue
		}
		status := term.Status
		if reduction.Equal(open) {
			status = models.PurchasePaymentTermPaid
		}
		if err := tx.Model(term).Updates(map[string]any{"amount": decimal.NewFromFloat(term.Amount).Sub(reduction).InexactFloat64(), "status": status}).Error; err != nil {
			return err
		}
		amount = amount.Sub(reduction)
	}
	if amount.IsPositive() {
		return fmt.Errorf("RETURN_LIMIT")
	}
	return nil
}

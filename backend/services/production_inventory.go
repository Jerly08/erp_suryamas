package services

import (
	"app-sistem-akuntansi/models"
	"fmt"
	"strings"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func ProductionClassify(tx *gorm.DB, id uint, kind string) error {
	switch kind {
	case "RAW", "COMPONENT", "PACKAGING", "CONSUMABLE", "TRADING", "SEMI", "FINISHED":
	default:
		return fmt.Errorf("invalid product class")
	}
	var p models.Product
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&p, id).Error; err != nil {
		return err
	}
	if p.IsService || !p.IsActive {
		return fmt.Errorf("pilih barang aktif")
	}
	if p.ProductionKind == kind {
		return nil
	}
	made := kind == "FINISHED" || kind == "SEMI"
	if made != p.IsAssembly || p.ReservedProduction != 0 {
		return fmt.Errorf("gunakan produk rakitan untuk hasil produksi dan barang biasa untuk bahan")
	}
	if made {
		var n int64
		if err := tx.Model(&models.SaleItem{}).Where("product_id=?", id).Count(&n).Error; err != nil {
			return err
		}
		if n != 0 || p.Stock != 0 || p.IsProduced() {
			return fmt.Errorf("gunakan SKU rakitan baru tanpa riwayat penjualan atau produksi")
		}
	}
	updates := map[string]interface{}{"production_kind": kind}
	if made {
		updates["cost_price"] = 0
		updates["purchase_price"] = 0
	}
	return tx.Table("products").Where("id=?", id).Updates(updates).Error
}

func productionQty(q decimal.Decimal, unit, base string) (int, error) {
	from, to := strings.ToLower(strings.TrimSpace(unit)), strings.ToLower(strings.TrimSpace(base))
	if from == "" || to == "" || !q.IsPositive() {
		return 0, fmt.Errorf("invalid quantity or unit")
	}
	if from != to {
		pair := from + "/" + to
		switch pair {
		case "kg/g", "l/ml", "m/mm":
			q = q.Mul(decimal.NewFromInt(1000))
		case "m/cm":
			q = q.Mul(decimal.NewFromInt(100))
		case "cm/mm":
			q = q.Mul(decimal.NewFromInt(10))
		default:
			return 0, fmt.Errorf("satuan %s tidak sesuai %s", unit, base)
		}
	}
	if !q.IsInteger() || q.GreaterThan(decimal.NewFromInt(1000000000)) {
		return 0, fmt.Errorf("jumlah harus bulat dalam satuan stok %s", base)
	}
	return int(q.IntPart()), nil
}

// A receipt updates the moving average. Keep the exact extended value so the
// final issue drains any rounding remainder, even for multiple batches.
func productionStockValue(p *models.Product, qty int) decimal.Decimal {
	if p.Stock <= 0 || qty <= 0 {
		return decimal.Zero
	}
	return decimal.NewFromFloat(p.ProductionValue).Mul(decimal.NewFromInt(int64(qty))).DivRound(decimal.NewFromInt(int64(p.Stock)), 2)
}
func changeProducedStock(tx *gorm.DB, p *models.Product, delta int, amount decimal.Decimal) error {
	qty := p.Stock + delta
	value := decimal.NewFromFloat(p.ProductionValue).Add(amount).Round(2)
	if qty < p.ReservedProduction || value.IsNegative() || (qty == 0 && !value.IsZero()) || (qty > 0 && value.IsZero()) {
		return fmt.Errorf("saldo produk %s tidak konsisten", p.Code)
	}
	cost := decimal.Zero
	if qty > 0 {
		cost = value.DivRound(decimal.NewFromInt(int64(qty)), 2)
	}
	return tx.Table("products").Where("id=?", p.ID).Updates(map[string]interface{}{"stock": qty, "production_value": value, "cost_price": cost, "updated_at": gorm.Expr("CURRENT_TIMESTAMP")}).Error
}

func recordProductionStock(tx *gorm.DB, e *models.ProductionEvent, p *models.Product, qty int, value decimal.Decimal, direction string) error {
	remaining := 0
	if direction == "IN" {
		remaining = qty
	}
	return tx.Create(&models.Inventory{ProductID: p.ID, ReferenceType: "PRODUCTION", ReferenceID: e.ID, Type: direction, Quantity: qty, RemainingQty: remaining,
		UnitCost: value.DivRound(decimal.NewFromInt(int64(qty)), 2).InexactFloat64(), TotalCost: value.InexactFloat64(), TransactionDate: e.Date, Notes: fmt.Sprintf("MO-%06d %s", e.OrderID, e.Action)}).Error
}
func productionJournal(tx *gorm.DB, e *models.ProductionEvent, raw, semi decimal.Decimal) error {
	ref := fmt.Sprintf("MO-%06d", e.OrderID)
	var lines []JournalLineRequest
	appendLine := func(id uint64, debit, credit decimal.Decimal) {
		lines = append(lines, JournalLineRequest{AccountID: id, DebitAmount: debit, CreditAmount: credit, Description: ref + " " + e.Action})
	}
	accounts, err := productionMapping(tx)
	if err != nil {
		return err
	}
	wip := uint64(accounts.WIP)
	if e.Action == "receive" {
		appendLine(uint64(accounts.Finished), e.Amount, decimal.Zero)
		appendLine(wip, decimal.Zero, e.Amount)
	} else {
		appendLine(wip, e.Amount, decimal.Zero)
		for _, v := range []struct {
			id     uint
			amount decimal.Decimal
		}{
			{accounts.Raw, raw}, {accounts.Finished, semi}, {accounts.Labor, e.Labor}, {accounts.Overhead, e.Overhead},
		} {
			if v.amount.IsPositive() {
				appendLine(uint64(v.id), decimal.Zero, v.amount)
			}
		}
	}
	journal, err := NewUnifiedJournalService(tx).CreateJournalEntryWithTx(tx, &JournalEntryRequest{EntryDate: e.Date, Reference: ref, Description: ref + " " + e.Action, Notes: e.Note,
		CreatedBy: uint64(e.ActorID), SourceType: "PRODUCTION", SourceID: uint64(e.ID), AutoPost: true, SystemGenerated: true, Lines: lines})
	if err != nil {
		return err
	}
	if journal.Status != "POSTED" {
		return fmt.Errorf("jurnal produksi belum terposting")
	}
	if err = tx.Model(journal).Update("source_code", ref).Error; err != nil {
		return err
	}
	return tx.Model(e).Update("journal_id", journal.ID).Error
}

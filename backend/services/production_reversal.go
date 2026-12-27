package services

import (
	"app-sistem-akuntansi/models"
	"fmt"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// Undo in reverse posting order. Each compensating event points to its original.
// Reopening the same order keeps its BOM snapshot and lets the operator repost.
func reverseProduction(tx *gorm.DB, o *models.ProductionOrder, e *models.ProductionEvent, products map[uint]*models.Product) error {
	if e.Note == "" {
		return fmt.Errorf("alasan koreksi wajib diisi")
	}
	var prev models.ProductionEvent
	if err := tx.Where("order_id=? AND action IN ('issue','receive') AND id NOT IN (SELECT reverses_id FROM production_events WHERE order_id=? AND reverses_id IS NOT NULL)", o.ID, o.ID).Order("id DESC").First(&prev).Error; err != nil || prev.JournalID == nil {
		return fmt.Errorf("tidak ada transaksi produksi yang dapat dibalik")
	}
	var j models.SSOTJournalEntry
	if err := tx.Preload("Lines").Where("source_type='PRODUCTION' AND source_id=? AND status='POSTED' AND reversed_by IS NULL", prev.ID).First(&j, *prev.JournalID).Error; err != nil || len(j.Lines) < 2 || !j.TotalDebit.Equal(prev.Amount) {
		return fmt.Errorf("periksa jurnal produksi asal")
	}
	e.ReversesID = &prev.ID
	e.Quantity = prev.Quantity
	e.Amount = prev.Amount
	e.LaborHours, e.Labor, e.Overhead, e.Materials = prev.LaborHours, prev.Labor, prev.Overhead, prev.Materials
	if err := tx.Create(e).Error; err != nil {
		return err
	}
	var cards []models.Inventory
	if err := tx.Where("reference_type='PRODUCTION' AND reference_id=?", prev.ID).Find(&cards).Error; err != nil {
		return err
	}
	if prev.Action == "receive" {
		p := products[o.ProductID]
		if len(cards) != 1 || cards[0].Type != "IN" || cards[0].ProductID != p.ID || cards[0].Quantity != prev.Quantity || !decimal.NewFromFloat(cards[0].TotalCost).Equal(prev.Amount) {
			return fmt.Errorf("periksa kartu stok barang jadi")
		}
		var used int64
		if err := tx.Model(&models.Inventory{}).Where("product_id=? AND id>? AND type='OUT' AND NOT (reference_type='PRODUCTION' AND reference_id IN (SELECT id FROM production_events WHERE order_id=? AND action='reverse'))", p.ID, cards[0].ID, o.ID).Count(&used).Error; err != nil {
			return err
		}
		if used > 0 || p.Stock-p.ReservedProduction < prev.Quantity {
			return fmt.Errorf("hasil sudah keluar atau dicadangkan")
		}
		if err := changeProducedStock(tx, p, -prev.Quantity, prev.Amount.Neg()); err != nil {
			return err
		}
		if err := recordProductionStock(tx, e, p, prev.Quantity, prev.Amount, "OUT"); err != nil {
			return err
		}
		o.Completed -= prev.Quantity
		o.Received = o.Received.Sub(prev.Amount)
		o.Status = "IN_PROGRESS"
	} else {
		if len(cards) != len(o.Lines) || o.Started-prev.Quantity < o.Completed {
			return fmt.Errorf("periksa pengeluaran bahan")
		}
		byProduct := map[uint]models.Inventory{}
		for _, v := range cards {
			byProduct[v.ProductID] = v
		}
		o.Started -= prev.Quantity
		total := decimal.Zero
		for i := range o.Lines {
			l := &o.Lines[i]
			p := products[l.ProductID]
			c := byProduct[p.ID]
			amount := decimal.NewFromFloat(c.TotalCost)
			if c.Type != "OUT" || c.Quantity <= 0 || l.Consumed < c.Quantity || l.Amount.LessThan(amount) || !amount.IsPositive() || p.Unit != l.Unit {
				return fmt.Errorf("periksa kartu stok bahan %s", p.Code)
			}
			total = total.Add(amount)
			if p.IsProduced() {
				if err := changeProducedStock(tx, p, c.Quantity, amount); err != nil {
					return err
				}
			} else if err := adjustRawBalance(tx, p, c.Quantity, amount); err != nil {
				return err
			}
			if err := recordProductionStock(tx, e, p, c.Quantity, amount, "IN"); err != nil {
				return err
			}
			reserved := int(decimal.NewFromInt(int64(l.Required)).Mul(decimal.NewFromInt(int64(o.Target - o.Started))).Div(decimal.NewFromInt(int64(o.Target))).Ceil().IntPart())
			newReserved := p.ReservedProduction + reserved - l.Reserved
			if newReserved > p.Stock+c.Quantity {
				return fmt.Errorf("stok tidak cukup untuk memulihkan reservasi")
			}
			if err := tx.Table("products").Where("id=?", p.ID).Update("reserved_production", newReserved).Error; err != nil {
				return err
			}
			l.Reserved = reserved
			l.Consumed -= c.Quantity
			l.Amount = l.Amount.Sub(amount)
			if err := tx.Save(l).Error; err != nil {
				return err
			}
		}
		if !total.Equal(prev.Materials) {
			return fmt.Errorf("nilai kartu bahan berbeda dari jurnal")
		}
		o.Materials = o.Materials.Sub(prev.Materials)
		o.LaborHours = o.LaborHours.Sub(prev.LaborHours)
		o.Labor = o.Labor.Sub(prev.Labor)
		o.Overhead = o.Overhead.Sub(prev.Overhead)
		if o.Started == 0 {
			o.Status = "RESERVED"
		}
	}
	ref := fmt.Sprintf("MO-%06d", o.ID)
	desc := fmt.Sprintf("%s · Pembalikan #%d (%s)", ref, j.ID, prev.Action)
	lines := make([]JournalLineRequest, 0, len(j.Lines))
	for _, line := range j.Lines {
		lines = append(lines, JournalLineRequest{AccountID: line.AccountID, DebitAmount: line.CreditAmount, CreditAmount: line.DebitAmount, Description: desc})
	}
	rev, err := NewUnifiedJournalService(tx).CreateJournalEntryWithTx(tx, &JournalEntryRequest{EntryDate: e.Date, Reference: ref, Description: desc, Notes: e.Note, CreatedBy: uint64(e.ActorID), SourceType: "PRODUCTION", SourceID: uint64(e.ID), AutoPost: true, SystemGenerated: true, Lines: lines})
	if err != nil {
		return err
	}
	if rev.Status != "POSTED" {
		return fmt.Errorf("jurnal pembalik belum dibukukan")
	}
	if err := tx.Model(rev).Updates(map[string]any{"source_code": ref, "reversed_from": j.ID}).Error; err != nil {
		return err
	}
	if err := tx.Model(&j).Update("reversed_by", rev.ID).Error; err != nil {
		return err
	}
	return tx.Model(e).Update("journal_id", rev.ID).Error
}

// Caller locks the product. Preserve extended value when undoing a historical cost.
func adjustRawBalance(tx *gorm.DB, p *models.Product, delta int, amount decimal.Decimal) error {
	stock := p.Stock + delta
	cost := p.CostPrice
	if cost == 0 {
		cost = p.PurchasePrice
	}
	value := decimal.NewFromFloat(cost).Mul(decimal.NewFromInt(int64(p.Stock))).Add(amount).Round(2)
	if stock < p.ReservedProduction || value.IsNegative() || (stock == 0 && !value.IsZero()) || (stock > 0 && value.IsZero()) {
		return fmt.Errorf("stok atau nilai persediaan tidak mencukupi")
	}
	if stock > 0 {
		units := decimal.NewFromInt(int64(stock))
		avg := value.DivRound(units, 2)
		if !avg.Mul(units).Equal(value) {
			return fmt.Errorf("nilai stok tersisa memerlukan penyesuaian pembulatan")
		}
		cost = avg.InexactFloat64()
	}
	return tx.Model(&models.Product{}).Where("id=?", p.ID).Updates(map[string]any{"stock": stock, "cost_price": cost, "purchase_price": cost}).Error
}

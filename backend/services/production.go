package services

import (
	"app-sistem-akuntansi/models"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func productionDate(tx *gorm.DB, raw string) (time.Time, error) {
	loc := time.FixedZone("WIB", 7*3600)
	date, err := time.Parse("2006-01-02", raw)
	if err != nil || raw > time.Now().In(loc).Format("2006-01-02") {
		return date, fmt.Errorf("tanggal produksi tidak valid")
	}
	var count int64
	if err := tx.Model(&models.AccountingPeriod{}).Where("(is_closed OR is_locked) AND DATE(start_date) <= ? AND DATE(end_date) >= ?", raw, raw).Count(&count).Error; err != nil {
		return date, err
	}
	if count > 0 {
		return date, fmt.Errorf("CLOSED_PERIOD:%s", raw)
	}
	return date, nil
}

func checkProductionSale(tx *gorm.DB, saleID, productID uint, qty int) error {
	var sale models.Sale
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("type=? AND status=?", models.SaleTypeOrder, models.SaleStatusConfirmed).First(&sale, saleID).Error; err != nil {
		return fmt.Errorf("pilih pesanan penjualan terkonfirmasi")
	}
	var ordered, planned int
	if err := tx.Model(&models.SaleItem{}).Where("sale_id=? AND product_id=?", saleID, productID).Select("COALESCE(sum(quantity),0)").Scan(&ordered).Error; err != nil {
		return err
	}
	if err := tx.Model(&models.ProductionOrder{}).Where("sale_id=? AND product_id=? AND status <> 'CANCELLED'", saleID, productID).Select("COALESCE(sum(target),0)").Scan(&planned).Error; err != nil {
		return err
	}
	if planned+qty > ordered {
		return fmt.Errorf("jumlah melebihi sisa pesanan (%d)", ordered-planned)
	}
	return nil
}

func CreateProduction(tx *gorm.DB, r models.ProductionRequest, user uint) (uint, error) {
	if err := validateProductionAccounts(tx); err != nil {
		return 0, err
	}
	date, err := productionDate(tx, r.Date)
	if err != nil {
		return 0, err
	}
	key, err := uuid.Parse(r.RequestKey)
	if err != nil || key == uuid.Nil || r.Quantity < 1 || r.Quantity > 1000000 || r.BomID == 0 || user == 0 {
		return 0, fmt.Errorf("invalid production order")
	}
	var b models.BOM
	if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Preload("Items.ComponentProduct").Preload("TargetProduct").First(&b, r.BomID).Error; err != nil {
		return 0, err
	}
	if !b.TargetProduct.IsProduced() || !b.TargetProduct.IsActive || !b.TargetProduct.IsAssembly || len(b.Items) == 0 {
		return 0, fmt.Errorf("tetapkan klasifikasi hasil produksi dan BOM terlebih dahulu")
	}
	if r.SaleID != nil {
		if *r.SaleID == 0 {
			return 0, fmt.Errorf("invalid sales order")
		}
		if err := checkProductionSale(tx, *r.SaleID, b.TargetProductID, r.Quantity); err != nil {
			return 0, err
		}
	}
	o := models.ProductionOrder{ProductID: b.TargetProductID, BomID: b.ID, Revision: b.Revision, SaleID: r.SaleID, Target: r.Quantity,
		Status: "DRAFT", CreatedBy: user, RequestKey: key.String(), Version: 1, LastDate: date}
	if r.DueDate != "" {
		due, err := time.Parse("2006-01-02", r.DueDate)
		if err != nil || due.Before(date) {
			return 0, fmt.Errorf("tenggat sebelum tanggal produksi")
		}
		o.DueDate = &due
	}
	seen := map[uint]bool{}
	for _, line := range b.Items {
		p := line.ComponentProduct
		if p.ID == 0 || seen[p.ID] || !p.IsActive || p.IsService || p.IsKit() || p.ID == o.ProductID {
			return 0, fmt.Errorf("komponen tidak aktif, ganda, atau tidak valid")
		}
		seen[p.ID] = true
		per := decimal.NewFromFloat(line.RequirementQuantity)
		unit := line.BaseUnit
		if unit == "" {
			unit = p.Unit
		}
		qty, err := productionQty(per.Mul(decimal.NewFromInt(int64(r.Quantity))), unit, p.Unit)
		if err != nil {
			return 0, fmt.Errorf("%s: %w", p.Name, err)
		}
		price := decimal.NewFromFloat(line.UnitPrice)
		o.Planned = o.Planned.Add(price.Mul(per).Mul(decimal.NewFromInt(int64(r.Quantity))).Round(2))
		o.Lines = append(o.Lines, models.ProductionMaterial{ProductID: p.ID, Unit: p.Unit, Required: qty, PerUnit: decimal.NewFromInt(int64(qty)).Div(decimal.NewFromInt(int64(r.Quantity))), PlannedPrice: price})
	}
	if err := tx.Create(&o).Error; err != nil {
		return 0, err
	}
	return o.ID, tx.Create(&models.ProductionEvent{OrderID: o.ID, Action: "create", Date: date, ActorID: user, Quantity: o.Target, Note: r.Note}).Error
}

func productionProducts(tx *gorm.DB, o *models.ProductionOrder) (map[uint]*models.Product, error) {
	ids := []uint{o.ProductID}
	for _, line := range o.Lines {
		ids = append(ids, line.ProductID)
	}
	var rows []models.Product
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Order("id").Where("id IN ?", ids).Find(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) != len(ids) {
		return nil, fmt.Errorf("produk tidak ditemukan")
	}
	products := map[uint]*models.Product{}
	for i := range rows {
		products[rows[i].ID] = &rows[i]
	}
	return products, nil
}

// Call inside one transaction. The lock and client version prevent stale or
// repeated submissions from moving stock twice.
func ProcessProduction(tx *gorm.DB, id uint, action string, r models.ProductionRequest, user uint) error {
	if action == "reserve" || action == "issue" || action == "receive" {
		if err := validateProductionAccounts(tx); err != nil {
			return err
		}
	}
	var o models.ProductionOrder
	if id == 0 || user == 0 {
		return fmt.Errorf("invalid production request")
	}
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Preload("Lines").First(&o, id).Error; err != nil {
		return err
	}
	if r.Version != o.Version || o.Status == "CANCELLED" || (o.Status == "COMPLETED" && action != "reverse") {
		return fmt.Errorf("status berubah atau produksi sudah ditutup")
	}
	date, err := productionDate(tx, r.Date)
	if err != nil {
		return err
	}
	if date.Format("2006-01-02") < o.LastDate.Format("2006-01-02") {
		return fmt.Errorf("tanggal mendahului transaksi terakhir")
	}
	if action == "reserve" && o.SaleID != nil {
		if err := checkProductionSale(tx, *o.SaleID, o.ProductID, 0); err != nil {
			return err
		}
	}
	products, err := productionProducts(tx, &o)
	if err != nil {
		return err
	}
	target := products[o.ProductID]
	if action != "cancel" && (!target.IsProduced() || !target.IsActive) {
		return fmt.Errorf("produk tujuan tidak aktif")
	}
	e := models.ProductionEvent{OrderID: id, Action: action, ActorID: user, Date: date, Note: strings.TrimSpace(r.Note)}
	if action == "reverse" {
		if err := reverseProduction(tx, &o, &e, products); err != nil {
			return err
		}
		o.Version++
		o.LastDate = date
		return tx.Omit(clause.Associations).Save(&o).Error
	}
	if action == "issue" || action == "receive" {
		e.Quantity = r.Quantity
	}
	if err := tx.Create(&e).Error; err != nil {
		return err
	}
	switch action {
	case "reserve", "cancel", "request":
		if o.Started > 0 || (o.Status != "DRAFT" && action != "cancel") {
			return fmt.Errorf("tahap produksi tidak sesuai")
		}
		if action == "request" {
			if err := productionPR(tx, &o, &e, products); err != nil {
				return err
			}
			break
		}
		for i := range o.Lines {
			l := &o.Lines[i]
			p := products[l.ProductID]
			delta := -l.Reserved
			if action == "reserve" {
				if p.Unit != l.Unit || !p.IsActive || p.IsService || p.IsKit() {
					return fmt.Errorf("periksa komponen %s", p.Name)
				}
				delta = l.Required
				if p.Stock-p.ReservedProduction < delta {
					return fmt.Errorf("stok %s kurang %d %s", p.Name, delta-p.Stock+p.ReservedProduction, l.Unit)
				}
			}
			if err := tx.Table("products").Where("id=?", p.ID).Update("reserved_production", p.ReservedProduction+delta).Error; err != nil {
				return err
			}
			if err := tx.Model(l).Update("reserved", l.Reserved+delta).Error; err != nil {
				return err
			}
		}
		o.Status = "RESERVED"
		if action == "cancel" {
			o.Status = "CANCELLED"
		}
	case "issue":
		if o.Status != "RESERVED" && o.Status != "IN_PROGRESS" || r.Quantity <= 0 || r.Quantity > o.Target-o.Started {
			return fmt.Errorf("jumlah mulai produksi tidak valid")
		}
		if err := issueProduction(tx, &o, &e, products, r); err != nil {
			return err
		}
		o.Started += r.Quantity
		o.Status = "IN_PROGRESS"
	case "receive":
		open := o.Started - o.Completed
		if o.Status != "IN_PROGRESS" || r.Quantity <= 0 || r.Quantity > open {
			return fmt.Errorf("jumlah hasil melebihi unit dalam proses")
		}
		e.Amount = o.WIP().Mul(decimal.NewFromInt(int64(r.Quantity))).DivRound(decimal.NewFromInt(int64(open)), 2)
		if !e.Amount.IsPositive() {
			return fmt.Errorf("biaya hasil tidak valid")
		}
		if err := changeProducedStock(tx, target, r.Quantity, e.Amount); err != nil {
			return err
		}
		if err := recordProductionStock(tx, &e, target, r.Quantity, e.Amount, "IN"); err != nil {
			return err
		}
		if err := productionJournal(tx, &e, decimal.Zero, decimal.Zero); err != nil {
			return err
		}
		o.Completed += r.Quantity
		o.Received = o.Received.Add(e.Amount)
		if o.Completed == o.Target {
			o.Status = "COMPLETED"
		}
	default:
		return fmt.Errorf("invalid action")
	}
	if err := tx.Model(&e).Select("materials", "labor_hours", "labor", "overhead", "amount").Updates(e).Error; err != nil {
		return err
	}
	o.Version++
	o.LastDate = date
	return tx.Omit(clause.Associations).Save(&o).Error
}

func issueProduction(tx *gorm.DB, o *models.ProductionOrder, e *models.ProductionEvent, products map[uint]*models.Product, r models.ProductionRequest) error {
	for _, v := range []decimal.Decimal{r.LaborHours, r.Labor, r.Overhead} {
		if v.IsNegative() || !v.Equal(v.Round(2)) || v.GreaterThan(decimal.NewFromInt(1000000000000)) {
			return fmt.Errorf("biaya tidak valid")
		}
	}
	if len(r.Inputs) != len(o.Lines) {
		return fmt.Errorf("isi semua pemakaian aktual")
	}
	inputs := map[uint]models.ProductionInput{}
	for _, input := range r.Inputs {
		inputs[input.ProductID] = input
	}
	raw, semi := decimal.Zero, decimal.Zero
	for i := range o.Lines {
		l := &o.Lines[i]
		p := products[l.ProductID]
		input, ok := inputs[p.ID]
		if !ok || p.IsKit() || p.IsService || !p.IsActive || p.Unit != l.Unit {
			return fmt.Errorf("periksa komponen %s", p.Name)
		}
		qty, err := productionQty(input.Quantity, input.Unit, l.Unit)
		if err != nil {
			return fmt.Errorf("%s: %w", p.Code, err)
		}
		// Release only this order's share. A smaller actual issue frees surplus.
		remaining := decimal.NewFromInt(int64(l.Required)).Mul(decimal.NewFromInt(int64(o.Target - o.Started - r.Quantity))).Div(decimal.NewFromInt(int64(o.Target))).Ceil().IntPart()
		release := l.Reserved - int(remaining)
		if p.Stock-p.ReservedProduction+release < qty || release > p.ReservedProduction {
			return fmt.Errorf("stok bebas %s tidak cukup", p.Code)
		}
		p.ReservedProduction -= release
		if err := tx.Table("products").Where("id=?", p.ID).Update("reserved_production", p.ReservedProduction).Error; err != nil {
			return err
		}
		var cost decimal.Decimal
		if p.IsProduced() {
			cost = productionStockValue(p, qty)
			if err := changeProducedStock(tx, p, -qty, cost.Neg()); err != nil {
				return err
			}
			semi = semi.Add(cost)
		} else {
			cost = decimal.NewFromFloat(resolveSaleEstimatedUnitCost(p)).Mul(decimal.NewFromInt(int64(qty))).Round(2)
			if err := tx.Model(p).Update("stock", p.Stock-qty).Error; err != nil {
				return err
			}
			raw = raw.Add(cost)
		}
		if !cost.IsPositive() {
			return fmt.Errorf("biaya bahan %s kosong", p.Code)
		}
		if err := recordProductionStock(tx, e, p, qty, cost, "OUT"); err != nil {
			return err
		}
		l.Reserved = int(remaining)
		l.Consumed += qty
		l.Amount = l.Amount.Add(cost)
		if err := tx.Save(l).Error; err != nil {
			return err
		}
	}
	e.Materials = raw.Add(semi)
	e.LaborHours = r.LaborHours
	o.LaborHours = o.LaborHours.Add(e.LaborHours)
	e.Labor = r.Labor
	e.Overhead = r.Overhead
	e.Amount = e.Materials.Add(e.Labor).Add(e.Overhead)
	o.Materials = o.Materials.Add(e.Materials)
	o.Labor = o.Labor.Add(e.Labor)
	o.Overhead = o.Overhead.Add(e.Overhead)
	return productionJournal(tx, e, raw, semi)
}

func productionPR(tx *gorm.DB, o *models.ProductionOrder, e *models.ProductionEvent, products map[uint]*models.Product) error {
	var count int64
	if err := tx.Model(&models.ProductionEvent{}).Where("order_id=? AND purchase_request_id IS NOT NULL", o.ID).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return fmt.Errorf("permintaan pembelian sudah dibuat")
	}
	pr := models.PurchaseRequest{PRNumber: fmt.Sprintf("PR-MO-%06d", o.ID), RequesterID: e.ActorID, Title: fmt.Sprintf("Bahan MO-%06d", o.ID), Department: "Produksi", Status: "DRAFT", Notes: e.Note}
	for _, l := range o.Lines {
		p := products[l.ProductID]
		qty := l.Required - p.Stock + p.ReservedProduction
		if qty <= 0 || p.IsProduced() {
			continue
		}
		amount := float64(qty) * p.PurchasePrice
		pr.Items = append(pr.Items, models.PurchaseRequestItem{ProductID: &p.ID, ItemName: p.Name, Quantity: qty, EstimatedPrice: p.PurchasePrice, TotalEstimatedPrice: amount})
		pr.TotalEstimatedAmount += amount
	}
	if len(pr.Items) == 0 {
		return fmt.Errorf("tidak ada kekurangan bahan beli")
	}
	sort.Slice(pr.Items, func(i, j int) bool { return *pr.Items[i].ProductID < *pr.Items[j].ProductID })
	if err := tx.Create(&pr).Error; err != nil {
		return err
	}
	return tx.Model(e).Update("purchase_request_id", pr.ID).Error
}

package services

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const salesCreditNoteTolerance = 0.005

// salesCreditNotePlan is calculated from the immutable issued invoice.  It
// deliberately separates the amount that reduces receivables (TotalAmount)
// from the item revenue returned to reporting (SaleReturnItem.TotalAmount).
// The latter excludes allocated invoice-level discount, PPN, shipping, and
// withholding taxes.
type salesCreditNotePlan struct {
	ReturnItems         []models.SaleReturnItem
	RevenueByAccount    map[uint64]decimal.Decimal
	RawSubtotal         decimal.Decimal
	NetRevenue          decimal.Decimal
	DiscountAmount      decimal.Decimal
	PPNAmount           decimal.Decimal
	OtherTaxAdditions   decimal.Decimal
	ShippingAmount      decimal.Decimal
	PPhAmount           decimal.Decimal
	PPh21Amount         decimal.Decimal
	PPh23Amount         decimal.Decimal
	OtherTaxDeductions  decimal.Decimal
	TotalAmount         decimal.Decimal
	StockRestorations   []salesCreditNoteStockRestoration
	InventoryCostAmount decimal.Decimal
	ProducedCost        decimal.Decimal
}

type salesCreditNoteStockRestoration struct {
	SaleItemID uint
	ProductID  uint
	Quantity   int
	UnitCost   decimal.Decimal
	TotalCost  decimal.Decimal
}

type salesCreditNoteRequestedItem struct {
	request models.SaleReturnItemRequest
	item    models.SaleItem
	product models.Product
	raw     decimal.Decimal
}

// CreateSaleReturn creates and posts a credit note in one transaction.  It is
// intentionally not a destructive invoice cancellation: the issued invoice,
// original journal, stock history, and any payment history remain intact.
//
// The route is restricted to a sales approver because a completed credit note
// immediately affects revenue, output tax, inventory, and receivables.  The
// same approving user is stored on the SaleReturn audit record.
func (s *SalesServiceV2) CreateSaleReturn(
	saleID uint,
	request models.SaleReturnRequest,
	userID uint,
) (*models.SaleReturn, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("sales service is not initialized")
	}
	if saleID == 0 {
		return nil, fmt.Errorf("sale not found")
	}
	if userID == 0 {
		return nil, fmt.Errorf("pengguna penyetuju credit note tidak valid")
	}
	if request.ReturnDate.IsZero() {
		return nil, fmt.Errorf("tanggal credit note wajib diisi")
	}
	if strings.TrimSpace(request.Reason) == "" {
		return nil, fmt.Errorf("alasan credit note wajib diisi")
	}
	if len(request.ReturnItems) == 0 {
		return nil, fmt.Errorf("minimal satu item retur wajib diisi")
	}
	if request.SaleID != 0 && request.SaleID != saleID {
		return nil, fmt.Errorf("sale_id pada body tidak sesuai dengan invoice tujuan")
	}

	// The current demo scope supports returned goods through a credit note.  A
	// cash refund needs its own approved cash/bank workflow and is deliberately
	// rejected rather than manufacturing a fake cash movement.
	returnType := strings.ToUpper(strings.TrimSpace(request.Type))
	switch returnType {
	case "", "RETURN", models.ReturnTypeCreditNote:
		returnType = models.ReturnTypeCreditNote
	case models.ReturnTypeRefund:
		return nil, fmt.Errorf("refund tunai belum tersedia; gunakan credit note untuk mengurangi piutang invoice")
	default:
		return nil, fmt.Errorf("tipe retur tidak valid: %s", request.Type)
	}

	var createdReturnID uint
	var affectedProjectID uint
	affectedProducts := make(map[uint]struct{})
	if err := s.db.Transaction(func(tx *gorm.DB) error {
		var sale models.Sale
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Preload("Customer").
			First(&sale, saleID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return fmt.Errorf("sale not found")
			}
			return fmt.Errorf("failed to lock invoice: %w", err)
		}

		if err := validateInvoiceForCreditNote(&sale, request.ReturnDate); err != nil {
			return err
		}
		if err := CheckClosedPeriod(tx, request.ReturnDate); err != nil {
			return err
		}

		// A custom instalment plan represents a separately auditable schedule.
		// Reducing it silently would make scheduled outstanding amounts disagree
		// with receipt allocation. Keep that edge case safe until its dedicated
		// rescheduling flow is implemented.
		if strings.EqualFold(strings.TrimSpace(sale.PaymentTerms), "CUSTOM") {
			var scheduleCount int64
			if err := tx.Model(&models.SalePaymentSchedule{}).Where("sale_id = ?", sale.ID).Count(&scheduleCount).Error; err != nil {
				return fmt.Errorf("failed to inspect invoice payment schedules: %w", err)
			}
			if scheduleCount > 0 {
				return fmt.Errorf("credit note untuk invoice dengan termin pembayaran CUSTOM belum didukung; sesuaikan termin melalui workflow keuangan terlebih dahulu")
			}
		}

		var originalJournal models.SSOTJournalEntry
		if err := tx.Preload("Lines").
			Where("source_type = ? AND source_id = ? AND status = ? AND deleted_at IS NULL", models.SSOTSourceTypeSale, uint64(sale.ID), models.SSOTStatusPosted).
			Order("entry_date ASC, id ASC").
			First(&originalJournal).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return fmt.Errorf("invoice ini belum memiliki jurnal penjualan POSTED; credit note tidak dapat dibuat dengan aman")
			}
			return fmt.Errorf("failed to inspect original invoice journal: %w", err)
		}

		var saleItems []models.SaleItem
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Preload("Product").
			Where("sale_id = ?", sale.ID).
			Order("id ASC").
			Find(&saleItems).Error; err != nil {
			return fmt.Errorf("failed to lock invoice items: %w", err)
		}
		sale.SaleItems = saleItems

		reservedQuantities, err := loadReservedSaleReturnQuantities(tx, sale.ID)
		if err != nil {
			return err
		}
		plan, err := buildSalesCreditNotePlan(tx, &sale, request, reservedQuantities)
		if err != nil {
			return err
		}

		if plan.TotalAmount.LessThanOrEqual(decimal.NewFromFloat(salesCreditNoteTolerance)) {
			return fmt.Errorf("nilai credit note harus lebih besar dari nol")
		}
		outstanding := decimal.NewFromFloat(sale.OutstandingAmount).Round(2)
		if plan.TotalAmount.GreaterThan(outstanding.Add(decimal.NewFromFloat(salesCreditNoteTolerance))) {
			return fmt.Errorf(
				"nilai credit note %.2f melebihi sisa piutang invoice %.2f; kelebihan atas piutang harus diproses melalui refund atau customer credit yang disetujui",
				plan.TotalAmount.InexactFloat64(),
				outstanding.InexactFloat64(),
			)
		}

		now := time.Now()
		approverID := userID
		saleReturn := models.SaleReturn{
			SaleID:      sale.ID,
			UserID:      userID,
			ApproverID:  &approverID,
			ApprovedAt:  &now,
			Type:        returnType,
			Date:        request.ReturnDate,
			Reason:      strings.TrimSpace(request.Reason),
			TotalAmount: plan.TotalAmount.InexactFloat64(),
			Status:      models.ReturnStatusApproved,
			Notes:       strings.TrimSpace(request.Notes),
		}
		if err := tx.Create(&saleReturn).Error; err != nil {
			return fmt.Errorf("failed to create credit note: %w", err)
		}

		returnNumber, creditNoteNumber := salesCreditNoteNumbers(request.ReturnDate, saleReturn.ID)
		if err := tx.Model(&models.SaleReturn{}).Where("id = ?", saleReturn.ID).Updates(map[string]interface{}{
			"return_number":      returnNumber,
			"credit_note_number": creditNoteNumber,
			"updated_at":         now,
		}).Error; err != nil {
			return fmt.Errorf("failed to assign credit note number: %w", err)
		}
		saleReturn.ReturnNumber = returnNumber
		saleReturn.CreditNoteNumber = creditNoteNumber

		for index := range plan.ReturnItems {
			plan.ReturnItems[index].SaleReturnID = saleReturn.ID
			if err := tx.Create(&plan.ReturnItems[index]).Error; err != nil {
				return fmt.Errorf("failed to create credit note item: %w", err)
			}
		}

		journal, err := createSalesCreditNoteJournal(tx, &sale, &saleReturn, &originalJournal, plan, userID)
		if err != nil {
			return err
		}
		journalID := journal.ID
		if err := tx.Model(&models.SaleReturn{}).Where("id = ?", saleReturn.ID).Updates(map[string]interface{}{
			"journal_entry_id": journalID,
			"updated_at":       now,
		}).Error; err != nil {
			return fmt.Errorf("failed to link credit note journal: %w", err)
		}
		saleReturn.JournalEntryID = &journalID

		for _, stockRestore := range plan.StockRestorations {
			if err := restoreSalesCreditNoteStock(tx, saleReturn.ID, request.ReturnDate, creditNoteNumber, stockRestore); err != nil {
				return err
			}
			affectedProducts[stockRestore.ProductID] = struct{}{}
		}

		newOutstanding := outstanding.Sub(plan.TotalAmount).Round(2)
		if newOutstanding.LessThan(decimal.NewFromFloat(salesCreditNoteTolerance)) {
			newOutstanding = decimal.Zero
		}
		newStatus := models.SaleStatusInvoiced
		if newOutstanding.IsZero() {
			newStatus = models.SaleStatusCredited
		} else if sale.PaidAmount > salesCreditNoteTolerance {
			newStatus = models.SaleStatusPartiallyPaid
		}
		auditNote := fmt.Sprintf(
			"[CREDIT NOTE %s posted by user %d at %s] %s",
			creditNoteNumber,
			userID,
			now.Format(time.RFC3339),
			strings.TrimSpace(request.Reason),
		)
		internalNotes := strings.TrimSpace(strings.Join([]string{sale.InternalNotes, auditNote}, "\n"))
		if err := tx.Model(&models.Sale{}).Where("id = ?", sale.ID).Updates(map[string]interface{}{
			"outstanding_amount": newOutstanding.InexactFloat64(),
			"status":             newStatus,
			"internal_notes":     internalNotes,
			"updated_at":         now,
		}).Error; err != nil {
			return fmt.Errorf("failed to reduce invoice receivable: %w", err)
		}

		createdReturnID = saleReturn.ID
		if sale.ProjectID != nil && *sale.ProjectID > 0 {
			affectedProjectID = *sale.ProjectID
		}
		return nil
	}); err != nil {
		return nil, err
	}

	if len(affectedProducts) > 0 {
		s.syncStockAlertsForProducts(affectedProducts)
	}
	if affectedProjectID > 0 {
		s.recalculateProjectSalesRevenue(affectedProjectID)
	}
	return s.GetSaleReturnByID(createdReturnID)
}

func validateInvoiceForCreditNote(sale *models.Sale, creditNoteDate time.Time) error {
	if sale == nil {
		return fmt.Errorf("sale not found")
	}
	if !strings.EqualFold(strings.TrimSpace(sale.Type), models.SaleTypeInvoice) {
		return fmt.Errorf("credit note hanya dapat dibuat dari dokumen INVOICE yang sudah diposting")
	}
	if !isFinanciallyPostedSaleStatus(sale.Status) {
		return fmt.Errorf("credit note hanya dapat dibuat dari invoice yang sudah diposting")
	}
	if strings.TrimSpace(sale.InvoiceNumber) == "" {
		return fmt.Errorf("credit note membutuhkan nomor invoice yang sudah diterbitkan")
	}
	if sale.OutstandingAmount <= salesCreditNoteTolerance {
		return fmt.Errorf("invoice sudah tidak memiliki piutang tersisa; gunakan workflow refund/customer credit untuk transaksi yang sudah lunas")
	}
	if sale.Date.After(creditNoteDate) {
		return fmt.Errorf("tanggal credit note tidak boleh lebih awal dari tanggal invoice")
	}
	return nil
}

func loadReservedSaleReturnQuantities(tx *gorm.DB, saleID uint) (map[uint]int, error) {
	type aggregateRow struct {
		SaleItemID uint
		Quantity   int
	}
	var rows []aggregateRow
	if err := tx.Table("sale_return_items").
		Select("sale_return_items.sale_item_id AS sale_item_id, COALESCE(SUM(sale_return_items.quantity), 0) AS quantity").
		Joins("JOIN sale_returns ON sale_returns.id = sale_return_items.sale_return_id").
		Where("sale_returns.sale_id = ? AND sale_returns.deleted_at IS NULL AND sale_return_items.deleted_at IS NULL AND sale_returns.status IN ?", saleID, []string{models.ReturnStatusPending, models.ReturnStatusApproved}).
		Group("sale_return_items.sale_item_id").
		Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("failed to calculate previously returned quantities: %w", err)
	}

	reserved := make(map[uint]int, len(rows))
	for _, row := range rows {
		reserved[row.SaleItemID] = row.Quantity
	}
	return reserved, nil
}

func buildSalesCreditNotePlan(
	tx *gorm.DB,
	sale *models.Sale,
	request models.SaleReturnRequest,
	reservedQuantities map[uint]int,
) (salesCreditNotePlan, error) {
	plan := salesCreditNotePlan{RevenueByAccount: make(map[uint64]decimal.Decimal)}
	if sale == nil || len(sale.SaleItems) == 0 {
		return plan, fmt.Errorf("invoice tidak memiliki item yang dapat diretur")
	}

	itemsByID := make(map[uint]models.SaleItem, len(sale.SaleItems))
	originalSubtotal := decimal.Zero
	originalTaxableSubtotal := decimal.Zero
	for _, item := range sale.SaleItems {
		itemsByID[item.ID] = item
		lineTotal := decimal.NewFromFloat(item.LineTotal).Round(2)
		originalSubtotal = originalSubtotal.Add(lineTotal)
		if item.Taxable {
			originalTaxableSubtotal = originalTaxableSubtotal.Add(lineTotal)
		}
	}
	if originalSubtotal.LessThanOrEqual(decimal.Zero) {
		return plan, fmt.Errorf("invoice memiliki subtotal nol sehingga nilai credit note tidak dapat dihitung")
	}

	seen := make(map[uint]struct{}, len(request.ReturnItems))
	requestedItems := make([]salesCreditNoteRequestedItem, 0, len(request.ReturnItems))
	for _, requested := range request.ReturnItems {
		if requested.SaleItemID == 0 || requested.Quantity <= 0 {
			return plan, fmt.Errorf("item credit note tidak valid")
		}
		if _, exists := seen[requested.SaleItemID]; exists {
			return plan, fmt.Errorf("item invoice %d dikirim lebih dari satu kali pada credit note", requested.SaleItemID)
		}
		seen[requested.SaleItemID] = struct{}{}

		item, exists := itemsByID[requested.SaleItemID]
		if !exists {
			return plan, fmt.Errorf("item %d bukan bagian dari invoice ini", requested.SaleItemID)
		}
		if item.Quantity <= 0 {
			return plan, fmt.Errorf("kuantitas sumber untuk item %d tidak valid", item.ID)
		}

		var product models.Product
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&product, item.ProductID).Error; err != nil {
			return plan, fmt.Errorf("failed to lock returned product %d: %w", item.ProductID, err)
		}
		if product.IsKit() {
			return plan, fmt.Errorf("retur untuk produk rakitan '%s' belum didukung secara otomatis; gunakan koreksi stok BOM yang disetujui", product.Name)
		}

		returnableQuantity := saleReturnableQuantity(&item, &product)
		alreadyReturned := reservedQuantities[item.ID]
		if requested.Quantity+alreadyReturned > returnableQuantity {
			return plan, fmt.Errorf(
				"kuantitas retur untuk item '%s' melebihi kuantitas yang telah dipenuhi (maksimum tersisa %d, diminta %d)",
				returnSaleItemName(&item, &product),
				maxInt(0, returnableQuantity-alreadyReturned),
				requested.Quantity,
			)
		}

		rawAmount := decimal.NewFromFloat(item.LineTotal).
			Mul(decimal.NewFromInt(int64(requested.Quantity))).
			Div(decimal.NewFromInt(int64(item.Quantity))).
			Round(2)
		if rawAmount.LessThanOrEqual(decimal.Zero) {
			return plan, fmt.Errorf("nilai retur untuk item '%s' harus lebih besar dari nol", returnSaleItemName(&item, &product))
		}

		requestedItems = append(requestedItems, salesCreditNoteRequestedItem{
			request: requested,
			item:    item,
			product: product,
			raw:     rawAmount,
		})
		plan.RawSubtotal = plan.RawSubtotal.Add(rawAmount)
	}

	if plan.RawSubtotal.LessThanOrEqual(decimal.Zero) {
		return plan, fmt.Errorf("nilai credit note harus lebih besar dari nol")
	}

	returnRatio := plan.RawSubtotal.Div(originalSubtotal)
	plan.DiscountAmount = decimal.NewFromFloat(sale.DiscountAmount).Mul(returnRatio).Round(2)
	allocatedDiscount := decimal.Zero
	for index, requested := range requestedItems {
		itemDiscount := decimal.Zero
		if index == len(requestedItems)-1 {
			itemDiscount = plan.DiscountAmount.Sub(allocatedDiscount)
		} else {
			itemDiscount = plan.DiscountAmount.Mul(requested.raw).Div(plan.RawSubtotal).Round(2)
			allocatedDiscount = allocatedDiscount.Add(itemDiscount)
		}
		if itemDiscount.GreaterThan(requested.raw) {
			return plan, fmt.Errorf("alokasi diskon untuk item '%s' tidak valid", returnSaleItemName(&requested.item, &requested.product))
		}
		netRevenue := requested.raw.Sub(itemDiscount).Round(2)
		plan.NetRevenue = plan.NetRevenue.Add(netRevenue)

		revenueAccountID := requested.item.RevenueAccountID
		if revenueAccountID == 0 {
			var err error
			revenueAccountID, err = findDefaultRevenueAccountID(tx)
			if err != nil {
				return plan, fmt.Errorf("failed to resolve revenue account for returned item '%s': %w", returnSaleItemName(&requested.item, &requested.product), err)
			}
		} else {
			var err error
			revenueAccountID, err = normalizeToDetailRevenueAccountID(tx, revenueAccountID)
			if err != nil {
				return plan, fmt.Errorf("akun pendapatan item retur '%s' tidak valid: %w", returnSaleItemName(&requested.item, &requested.product), err)
			}
		}
		plan.RevenueByAccount[uint64(revenueAccountID)] = plan.RevenueByAccount[uint64(revenueAccountID)].Add(requested.raw)

		plan.ReturnItems = append(plan.ReturnItems, models.SaleReturnItem{
			SaleItemID:  requested.item.ID,
			Quantity:    requested.request.Quantity,
			Reason:      strings.TrimSpace(requested.request.Reason),
			UnitPrice:   requested.item.UnitPrice,
			TotalAmount: netRevenue.InexactFloat64(),
		})

		if !requested.product.IsService {
			unitCost := creditNoteUnitCost(&requested.item, &requested.product)
			costAmount := unitCost.Mul(decimal.NewFromInt(int64(requested.request.Quantity))).Round(2)
			if requested.product.IsProduced() {
				original := decimal.NewFromFloat(requested.item.ActualCOGSAmount)
				share := func(q int) decimal.Decimal {
					return original.Mul(decimal.NewFromInt(int64(q))).DivRound(decimal.NewFromInt(int64(requested.item.Quantity)), 2)
				}
				previous := reservedQuantities[requested.item.ID]
				costAmount = share(previous + requested.request.Quantity).Sub(share(previous))
				if !costAmount.IsPositive() {
					return plan, fmt.Errorf("nilai retur produksi tidak valid")
				}
				plan.ProducedCost = plan.ProducedCost.Add(costAmount)
			} else {
				plan.InventoryCostAmount = plan.InventoryCostAmount.Add(costAmount)
			}
			plan.StockRestorations = append(plan.StockRestorations, salesCreditNoteStockRestoration{
				SaleItemID: requested.item.ID,
				ProductID:  requested.product.ID,
				Quantity:   requested.request.Quantity,
				UnitCost:   unitCost, TotalCost: costAmount,
			})
		}
	}

	returnTaxableRaw := decimal.Zero
	for _, requested := range requestedItems {
		if requested.item.Taxable {
			returnTaxableRaw = returnTaxableRaw.Add(requested.raw)
		}
	}
	originalDiscountRate := decimal.Zero
	if !originalSubtotal.IsZero() {
		originalDiscountRate = decimal.NewFromFloat(sale.DiscountAmount).Div(originalSubtotal)
	}
	if originalDiscountRate.IsNegative() {
		originalDiscountRate = decimal.Zero
	}
	if originalDiscountRate.GreaterThan(decimal.NewFromInt(1)) {
		originalDiscountRate = decimal.NewFromInt(1)
	}
	returnTaxableNet := returnTaxableRaw.Mul(decimal.NewFromInt(1).Sub(originalDiscountRate)).Round(2)
	originalTaxableNet := originalTaxableSubtotal.Mul(decimal.NewFromInt(1).Sub(originalDiscountRate)).Round(2)
	shippingAmount := decimal.NewFromFloat(sale.ShippingCost).Mul(returnRatio).Round(2)
	plan.ShippingAmount = shippingAmount

	returnTaxableBase := returnTaxableNet
	if sale.ShippingTaxable {
		returnTaxableBase = returnTaxableBase.Add(shippingAmount)
	}
	originalTaxableBase := decimal.NewFromFloat(sale.TaxableAmount).Round(2)
	if originalTaxableBase.LessThanOrEqual(decimal.Zero) {
		originalTaxableBase = originalTaxableNet
		if sale.ShippingTaxable {
			originalTaxableBase = originalTaxableBase.Add(decimal.NewFromFloat(sale.ShippingCost))
		}
	}

	if originalTaxableBase.GreaterThan(decimal.Zero) {
		plan.PPNAmount = decimal.NewFromFloat(sale.PPN).Mul(returnTaxableBase).Div(originalTaxableBase).Round(2)
	}
	if originalTaxableNet.GreaterThan(decimal.Zero) {
		plan.PPhAmount = decimal.NewFromFloat(sale.PPh).Mul(returnTaxableNet).Div(originalTaxableNet).Round(2)
		plan.PPh21Amount = decimal.NewFromFloat(sale.PPh21Amount).Mul(returnTaxableNet).Div(originalTaxableNet).Round(2)
		plan.PPh23Amount = decimal.NewFromFloat(sale.PPh23Amount).Mul(returnTaxableNet).Div(originalTaxableNet).Round(2)
	}
	plan.OtherTaxAdditions = decimal.NewFromFloat(sale.OtherTaxAdditions).Mul(returnRatio).Round(2)
	plan.OtherTaxDeductions = decimal.NewFromFloat(sale.OtherTaxDeductions).Mul(returnRatio).Round(2)
	plan.TotalAmount = plan.NetRevenue.
		Add(plan.ShippingAmount).
		Add(plan.PPNAmount).
		Add(plan.OtherTaxAdditions).
		Sub(plan.PPhAmount).
		Sub(plan.PPh21Amount).
		Sub(plan.PPh23Amount).
		Sub(plan.OtherTaxDeductions).
		Round(2)

	return plan, nil
}

func saleReturnableQuantity(item *models.SaleItem, product *models.Product) int {
	if item == nil {
		return 0
	}
	if product != nil && product.IsService {
		return item.Quantity
	}

	// Only quantities fulfilled from the original invoice stock movement are
	// eligible. Backorder settlements use a separate adjustment journal and
	// must be corrected in their own controlled workflow.
	if item.AvailableQuantity > 0 {
		return minInt(item.Quantity, item.AvailableQuantity)
	}
	if item.FulfilledQuantity > 0 && item.BackorderQuantity == 0 {
		return minInt(item.Quantity, item.FulfilledQuantity)
	}
	// Legacy invoices created before fulfillment fields existed were fully
	// fulfilled by the old sales flow. Preserve a safe migration path only when
	// there is no recorded backorder.
	if item.BackorderQuantity == 0 && item.FulfillmentStatus == "" {
		return item.Quantity
	}
	return 0
}

func creditNoteUnitCost(item *models.SaleItem, product *models.Product) decimal.Decimal {
	if item == nil {
		return decimal.Zero
	}
	if item.AvailableQuantity > 0 && item.ActualCOGSAmount > 0 {
		return decimal.NewFromFloat(item.ActualCOGSAmount).Div(decimal.NewFromInt(int64(item.AvailableQuantity))).Round(2)
	}
	if item.EstimatedUnitCost > 0 {
		return decimal.NewFromFloat(item.EstimatedUnitCost).Round(2)
	}
	if product != nil && product.CostPrice > 0 {
		return decimal.NewFromFloat(product.CostPrice).Round(2)
	}
	return decimal.Zero
}

func returnSaleItemName(item *models.SaleItem, product *models.Product) string {
	if item != nil && strings.TrimSpace(item.ProductName) != "" {
		return item.ProductName
	}
	if product != nil && strings.TrimSpace(product.Name) != "" {
		return product.Name
	}
	return "item"
}

func createSalesCreditNoteJournal(
	tx *gorm.DB,
	sale *models.Sale,
	saleReturn *models.SaleReturn,
	originalJournal *models.SSOTJournalEntry,
	plan salesCreditNotePlan,
	userID uint,
) (*models.SSOTJournalEntry, error) {
	if sale == nil || saleReturn == nil || originalJournal == nil {
		return nil, fmt.Errorf("credit note journal context is incomplete")
	}

	lines := make([]JournalLineRequest, 0, len(plan.RevenueByAccount)+10)
	for accountID, amount := range plan.RevenueByAccount {
		if amount.LessThanOrEqual(decimal.Zero) {
			continue
		}
		lines = append(lines, JournalLineRequest{
			AccountID:    accountID,
			DebitAmount:  amount,
			CreditAmount: decimal.Zero,
			Description:  fmt.Sprintf("Retur pendapatan - %s", saleReturn.CreditNoteNumber),
		})
	}

	resolveByCode := func(codes ...string) (*models.Account, error) {
		for _, code := range codes {
			var account models.Account
			if err := tx.Where("code = ? AND is_active = ? AND deleted_at IS NULL", code, true).First(&account).Error; err == nil {
				if account.IsHeader {
					child, childErr := resolveFirstActiveDetailChildAccount(tx, account.ID)
					if childErr == nil {
						return child, nil
					}
					continue
				}
				return &account, nil
			}
		}
		return nil, fmt.Errorf("akun aktif tidak ditemukan (%s)", strings.Join(codes, "/"))
	}
	taxHelper := NewTaxAccountHelper(tx)

	if plan.DiscountAmount.GreaterThan(decimal.NewFromFloat(salesCreditNoteTolerance)) {
		discountAccount, err := resolveByCode("4102")
		if err != nil {
			return nil, fmt.Errorf("akun potongan penjualan tidak tersedia untuk credit note: %w", err)
		}
		lines = append(lines, JournalLineRequest{
			AccountID:    uint64(discountAccount.ID),
			DebitAmount:  decimal.Zero,
			CreditAmount: plan.DiscountAmount,
			Description:  fmt.Sprintf("Pembalikan potongan penjualan - %s", saleReturn.CreditNoteNumber),
		})
	}
	if plan.PPNAmount.GreaterThan(decimal.NewFromFloat(salesCreditNoteTolerance)) {
		ppnAccount, err := taxHelper.GetSalesOutputVATAccount(tx)
		if err != nil {
			return nil, fmt.Errorf("akun PPN keluaran tidak tersedia untuk credit note: %w", err)
		}
		lines = append(lines, JournalLineRequest{
			AccountID:    uint64(ppnAccount.ID),
			DebitAmount:  plan.PPNAmount,
			CreditAmount: decimal.Zero,
			Description:  fmt.Sprintf("Pembalikan PPN keluaran - %s", saleReturn.CreditNoteNumber),
		})
	}
	if plan.OtherTaxAdditions.GreaterThan(decimal.NewFromFloat(salesCreditNoteTolerance)) {
		account, err := resolveByCode("2108", "2103")
		if err != nil {
			return nil, fmt.Errorf("akun penambahan pajak lainnya tidak tersedia untuk credit note: %w", err)
		}
		lines = append(lines, JournalLineRequest{
			AccountID:    uint64(account.ID),
			DebitAmount:  plan.OtherTaxAdditions,
			CreditAmount: decimal.Zero,
			Description:  fmt.Sprintf("Pembalikan penambahan pajak - %s", saleReturn.CreditNoteNumber),
		})
	}
	if plan.ShippingAmount.GreaterThan(decimal.NewFromFloat(salesCreditNoteTolerance)) {
		shippingAccount, err := taxHelper.GetSalesShippingRevenueAccount(tx)
		if err != nil {
			return nil, fmt.Errorf("akun pendapatan ongkir tidak tersedia untuk credit note: %w", err)
		}
		lines = append(lines, JournalLineRequest{
			AccountID:    uint64(shippingAccount.ID),
			DebitAmount:  plan.ShippingAmount,
			CreditAmount: decimal.Zero,
			Description:  fmt.Sprintf("Pembalikan pendapatan ongkir - %s", saleReturn.CreditNoteNumber),
		})
	}

	appendWithholdingReversal := func(amount decimal.Decimal, label string, resolve func(*gorm.DB) (*models.Account, error)) error {
		if amount.LessThanOrEqual(decimal.NewFromFloat(salesCreditNoteTolerance)) {
			return nil
		}
		account, err := resolve(tx)
		if err != nil {
			return fmt.Errorf("akun %s tidak tersedia untuk credit note: %w", label, err)
		}
		lines = append(lines, JournalLineRequest{
			AccountID:    uint64(account.ID),
			DebitAmount:  decimal.Zero,
			CreditAmount: amount,
			Description:  fmt.Sprintf("Pembalikan %s dibayar dimuka - %s", label, saleReturn.CreditNoteNumber),
		})
		return nil
	}
	if err := appendWithholdingReversal(plan.PPhAmount, "PPh", taxHelper.GetWithholdingTax21Account); err != nil {
		return nil, err
	}
	if err := appendWithholdingReversal(plan.PPh21Amount, "PPh 21", taxHelper.GetWithholdingTax21Account); err != nil {
		return nil, err
	}
	if err := appendWithholdingReversal(plan.PPh23Amount, "PPh 23", taxHelper.GetWithholdingTax23Account); err != nil {
		return nil, err
	}
	if plan.OtherTaxDeductions.GreaterThan(decimal.NewFromFloat(salesCreditNoteTolerance)) {
		account, err := resolveByCode("1105-003", "1105-001")
		if err != nil {
			return nil, fmt.Errorf("akun potongan pajak lainnya tidak tersedia untuk credit note: %w", err)
		}
		lines = append(lines, JournalLineRequest{
			AccountID:    uint64(account.ID),
			DebitAmount:  decimal.Zero,
			CreditAmount: plan.OtherTaxDeductions,
			Description:  fmt.Sprintf("Pembalikan potongan pajak lain - %s", saleReturn.CreditNoteNumber),
		})
	}

	receivableAccount, err := resolveSalesReceivableAccount(tx, sale)
	if err != nil {
		return nil, fmt.Errorf("akun piutang invoice tidak tersedia untuk credit note: %w", err)
	}
	lines = append(lines, JournalLineRequest{
		AccountID:    uint64(receivableAccount.ID),
		DebitAmount:  decimal.Zero,
		CreditAmount: plan.TotalAmount,
		Description:  fmt.Sprintf("Kurangi piutang usaha - %s", saleReturn.CreditNoteNumber),
	})

	if plan.ProducedCost.IsPositive() {
		cogs, err := taxHelper.GetCOGSAccount(tx)
		if err != nil {
			return nil, err
		}
		fg, err := productionAccount(tx, productionFinished)
		if err != nil {
			return nil, err
		}
		if !originalJournalHasCOGSAndInventory(originalJournal, uint64(cogs.ID), fg) {
			return nil, fmt.Errorf("jurnal produksi asal tidak cocok")
		}
		lines = append(lines, JournalLineRequest{AccountID: fg, DebitAmount: plan.ProducedCost, Description: "Retur hasil produksi " + saleReturn.CreditNoteNumber},
			JournalLineRequest{AccountID: uint64(cogs.ID), CreditAmount: plan.ProducedCost, Description: "Pembalikan HPP " + saleReturn.CreditNoteNumber})
	}
	if plan.InventoryCostAmount.GreaterThan(decimal.NewFromFloat(salesCreditNoteTolerance)) {
		cogsAccount, err := taxHelper.GetCOGSAccount(tx)
		if err != nil {
			return nil, fmt.Errorf("akun HPP tidak tersedia untuk credit note: %w", err)
		}
		inventoryAccount, err := taxHelper.GetInventoryAccount(tx)
		if err != nil {
			return nil, fmt.Errorf("akun persediaan tidak tersedia untuk credit note: %w", err)
		}
		if !originalJournalHasCOGSAndInventory(originalJournal, uint64(cogsAccount.ID), uint64(inventoryAccount.ID)) {
			return nil, fmt.Errorf("invoice asal tidak memiliki jurnal HPP/persediaan yang dapat dibalik; gunakan koreksi inventory yang disetujui")
		}
		lines = append(lines,
			JournalLineRequest{
				AccountID:    uint64(inventoryAccount.ID),
				DebitAmount:  plan.InventoryCostAmount,
				CreditAmount: decimal.Zero,
				Description:  fmt.Sprintf("Persediaan masuk dari retur - %s", saleReturn.CreditNoteNumber),
			},
			JournalLineRequest{
				AccountID:    uint64(cogsAccount.ID),
				DebitAmount:  decimal.Zero,
				CreditAmount: plan.InventoryCostAmount,
				Description:  fmt.Sprintf("Pembalikan HPP retur - %s", saleReturn.CreditNoteNumber),
			},
		)
	}

	if len(lines) < 2 {
		return nil, fmt.Errorf("credit note tidak menghasilkan jurnal yang valid")
	}
	journal, err := NewUnifiedJournalService(tx).CreateJournalEntryWithTx(tx, &JournalEntryRequest{
		EntryDate:       saleReturn.Date,
		Reference:       saleReturn.CreditNoteNumber,
		Description:     fmt.Sprintf("Credit Note %s untuk Invoice %s", saleReturn.CreditNoteNumber, sale.InvoiceNumber),
		Notes:           fmt.Sprintf("Retur penjualan %s. Alasan: %s", saleReturn.ReturnNumber, saleReturn.Reason),
		CreatedBy:       uint64(userID),
		SourceType:      models.SSOTSourceTypeSalesCreditNote,
		SourceID:        uint64(saleReturn.ID),
		AutoPost:        true,
		SystemGenerated: true,
		Lines:           lines,
	})
	if err != nil {
		return nil, fmt.Errorf("failed to post credit note journal: %w", err)
	}
	if err := tx.Model(journal).Update("source_code", saleReturn.CreditNoteNumber).Error; err != nil {
		return nil, fmt.Errorf("failed to set credit note journal source: %w", err)
	}
	journal.SourceCode = saleReturn.CreditNoteNumber
	return journal, nil
}

func originalJournalHasCOGSAndInventory(journal *models.SSOTJournalEntry, cogsAccountID, inventoryAccountID uint64) bool {
	if journal == nil {
		return false
	}
	var hasCOGSDebit, hasInventoryCredit bool
	for _, line := range journal.Lines {
		if line.AccountID == cogsAccountID && line.DebitAmount.GreaterThan(decimal.Zero) {
			hasCOGSDebit = true
		}
		if line.AccountID == inventoryAccountID && line.CreditAmount.GreaterThan(decimal.Zero) {
			hasInventoryCredit = true
		}
	}
	return hasCOGSDebit && hasInventoryCredit
}

func restoreSalesCreditNoteStock(
	tx *gorm.DB,
	returnID uint,
	returnDate time.Time,
	creditNoteNumber string,
	restore salesCreditNoteStockRestoration,
) error {
	if restore.ProductID == 0 || restore.Quantity <= 0 {
		return fmt.Errorf("invalid stock return data")
	}
	var product models.Product
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&product, restore.ProductID).Error; err != nil {
		return fmt.Errorf("failed to lock product stock for credit note: %w", err)
	}
	if product.IsService || product.IsKit() {
		return fmt.Errorf("produk retur tidak dapat diproses sebagai persediaan")
	}
	if product.IsProduced() {
		if err := changeProducedStock(tx, &product, restore.Quantity, restore.TotalCost); err != nil {
			return err
		}
	} else if err := tx.Model(&models.Product{}).Where("id = ?", product.ID).
		Updates(map[string]interface{}{
			"stock":      gorm.Expr("stock + ?", restore.Quantity),
			"updated_at": time.Now(),
		}).Error; err != nil {
		return fmt.Errorf("failed to restore product stock: %w", err)
	}

	unitCost := restore.UnitCost.Round(2)
	if err := tx.Create(&models.Inventory{
		ProductID:       product.ID,
		ReferenceType:   models.SSOTSourceTypeSalesCreditNote,
		ReferenceID:     returnID,
		Type:            models.InventoryTypeIn,
		Quantity:        restore.Quantity,
		UnitCost:        unitCost.InexactFloat64(),
		TotalCost:       restore.TotalCost.InexactFloat64(),
		RemainingQty:    restore.Quantity,
		Notes:           fmt.Sprintf("Retur dari credit note %s", creditNoteNumber),
		TransactionDate: returnDate,
	}).Error; err != nil {
		return fmt.Errorf("failed to record returned inventory: %w", err)
	}
	return nil
}

func salesCreditNoteNumbers(date time.Time, returnID uint) (string, string) {
	period := date.Format("200601")
	return fmt.Sprintf("SR/%s/%06d", period, returnID), fmt.Sprintf("CN/%s/%06d", period, returnID)
}

// GetSaleReturnByID returns one credit note with its immutable invoice and
// journal links, suitable for the Sales detail page and demo response.
func (s *SalesServiceV2) GetSaleReturnByID(returnID uint) (*models.SaleReturn, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("sales service is not initialized")
	}
	var saleReturn models.SaleReturn
	if err := s.db.
		Preload("Sale").
		Preload("Sale.Customer").
		Preload("User").
		Preload("Approver").
		Preload("JournalEntry").
		Preload("ReturnItems").
		Preload("ReturnItems.SaleItem").
		Preload("ReturnItems.SaleItem.Product").
		First(&saleReturn, returnID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, fmt.Errorf("sale return not found")
		}
		return nil, fmt.Errorf("failed to get sale return: %w", err)
	}
	return &saleReturn, nil
}

// GetSaleReturns lists issued returns/credit notes.  Pending status remains in
// the result shape for backwards compatibility with historical data, while new
// controlled returns are posted as APPROVED in the same database transaction.
func (s *SalesServiceV2) GetSaleReturns(page, limit int) ([]models.SaleReturn, int64, error) {
	if s == nil || s.db == nil {
		return nil, 0, fmt.Errorf("sales service is not initialized")
	}
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}
	query := s.db.Model(&models.SaleReturn{})
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("failed to count sale returns: %w", err)
	}

	var returns []models.SaleReturn
	if err := query.
		Preload("Sale").
		Preload("Sale.Customer").
		Preload("User").
		Preload("Approver").
		Preload("JournalEntry").
		Preload("ReturnItems").
		Preload("ReturnItems.SaleItem").
		Preload("ReturnItems.SaleItem.Product").
		Order("sale_returns.date DESC, sale_returns.id DESC").
		Offset((page - 1) * limit).
		Limit(limit).
		Find(&returns).Error; err != nil {
		return nil, 0, fmt.Errorf("failed to list sale returns: %w", err)
	}
	return returns, total, nil
}

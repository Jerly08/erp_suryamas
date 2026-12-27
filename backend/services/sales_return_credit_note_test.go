package services

import (
	"fmt"
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/glebarez/sqlite"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

type salesCreditNoteFixture struct {
	db         *gorm.DB
	service    *SalesServiceV2
	user       models.User
	sale       models.Sale
	item       models.SaleItem
	product    models.Product
	receivable models.Account
	revenue    models.Account
	discount   models.Account
	inventory  models.Account
	cogs       models.Account
	returnDate time.Time
}

func newSalesCreditNoteFixture(
	t *testing.T,
	quantity int,
	unitPrice float64,
	unitCost float64,
	discountAmount float64,
	paidAmount float64,
	outstandingAmount float64,
) salesCreditNoteFixture {
	t.Helper()

	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{
		DisableForeignKeyConstraintWhenMigrating: true,
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(
		&models.User{},
		&models.Contact{},
		&models.Account{},
		&models.TaxAccountSettings{},
		&models.Product{},
		&models.Project{},
		&models.Sale{},
		&models.SaleItem{},
		&models.SalePaymentSchedule{},
		&models.SaleReturn{},
		&models.SaleReturnItem{},
		&models.Inventory{},
		&models.AccountingPeriod{},
		&models.SSOTJournalEntry{},
		&models.SSOTJournalLine{},
	))

	user := models.User{
		Username: "credit-note-" + t.Name(),
		Email:    "credit-note-" + t.Name() + "@test.local",
		Password: "secret",
		Role:     models.RoleFinance,
		IsActive: true,
	}
	require.NoError(t, db.Create(&user).Error)

	createAccount := func(code, name, accountType, category string) models.Account {
		account := models.Account{
			Code:     code,
			Name:     name,
			Type:     accountType,
			Category: category,
			IsActive: true,
			IsHeader: false,
		}
		require.NoError(t, db.Create(&account).Error)
		return account
	}
	receivable := createAccount("1102-001", "PIUTANG USAHA", models.AccountTypeAsset, models.CategoryCurrentAsset)
	cash := createAccount("1101-001", "KAS", models.AccountTypeAsset, models.CategoryCurrentAsset)
	bank := createAccount("1101-002", "BANK", models.AccountTypeAsset, models.CategoryCurrentAsset)
	revenue := createAccount("4101-001", "PENDAPATAN PENJUALAN", models.AccountTypeRevenue, models.CategorySalesRevenue)
	discount := createAccount("4102", "RETUR DAN POTONGAN PENJUALAN", models.AccountTypeRevenue, models.CategorySalesRevenue)
	inventory := createAccount("1103-001", "PERSEDIAAN", models.AccountTypeAsset, models.CategoryCurrentAsset)
	cogs := createAccount("5101", "HARGA POKOK PENJUALAN", models.AccountTypeExpense, models.CategoryCostOfGoodsSold)
	outputVAT := createAccount("2102-001", "PPN KELUARAN", models.AccountTypeLiability, models.CategoryCurrentLiability)
	payable := createAccount("2101-001", "UTANG USAHA", models.AccountTypeLiability, models.CategoryCurrentLiability)
	expense := createAccount("6101", "BEBAN PEMBELIAN", models.AccountTypeExpense, models.CategoryOperatingExpense)

	require.NoError(t, db.Create(&models.TaxAccountSettings{
		SalesReceivableAccountID:  receivable.ID,
		SalesCashAccountID:        cash.ID,
		SalesBankAccountID:        bank.ID,
		SalesRevenueAccountID:     revenue.ID,
		SalesOutputVATAccountID:   outputVAT.ID,
		PurchasePayableAccountID:  payable.ID,
		PurchaseCashAccountID:     cash.ID,
		PurchaseBankAccountID:     bank.ID,
		PurchaseInputVATAccountID: outputVAT.ID,
		PurchaseExpenseAccountID:  expense.ID,
		InventoryAccountID:        &inventory.ID,
		COGSAccountID:             &cogs.ID,
		IsActive:                  true,
		ApplyToAllCompanies:       true,
		UpdatedBy:                 user.ID,
	}).Error)

	customer := models.Contact{
		Code:     "CUSTOMER-" + t.Name(),
		Name:     "Pelanggan Credit Note",
		Type:     models.ContactTypeCustomer,
		IsActive: true,
	}
	require.NoError(t, db.Create(&customer).Error)

	product := models.Product{
		Code:      "PRODUCT-" + t.Name(),
		Name:      "Produk Credit Note",
		Unit:      "pcs",
		Stock:     10,
		CostPrice: unitCost,
		IsActive:  true,
	}
	require.NoError(t, db.Create(&product).Error)

	saleDate := time.Date(2026, time.September, 15, 0, 0, 0, 0, time.UTC)
	rawSubtotal := float64(quantity) * unitPrice
	totalAmount := rawSubtotal - discountAmount
	receivableID := receivable.ID
	sale := models.Sale{
		Code:                "SO-CN-" + t.Name(),
		InvoiceNumber:       "INV-CN-" + t.Name(),
		CustomerID:          customer.ID,
		UserID:              user.ID,
		Type:                models.SaleTypeInvoice,
		Date:                saleDate,
		DueDate:             saleDate.AddDate(0, 0, 30),
		Currency:            "IDR",
		ExchangeRate:        1,
		Subtotal:            rawSubtotal,
		DiscountAmount:      discountAmount,
		TotalAmount:         totalAmount,
		PaidAmount:          paidAmount,
		OutstandingAmount:   outstandingAmount,
		PaymentTerms:        "NET_30",
		PaymentMethodType:   "CREDIT",
		ReceivableAccountID: &receivableID,
		Status:              models.SaleStatusInvoiced,
	}
	require.NoError(t, db.Create(&sale).Error)

	item := models.SaleItem{
		SaleID:            sale.ID,
		ProductID:         product.ID,
		ProductName:       product.Name,
		Quantity:          quantity,
		UnitPrice:         unitPrice,
		LineTotal:         rawSubtotal,
		AvailableQuantity: quantity,
		FulfilledQuantity: quantity,
		BackorderQuantity: 0,
		EstimatedUnitCost: unitCost,
		ActualCOGSAmount:  float64(quantity) * unitCost,
		FulfillmentStatus: models.SaleFulfillmentStatusInStock,
		RevenueAccountID:  revenue.ID,
	}
	require.NoError(t, db.Create(&item).Error)

	saleSourceID := uint64(sale.ID)
	originalJournal := models.SSOTJournalEntry{
		EntryNumber: "JE-ORIGINAL-" + t.Name(),
		SourceType:  models.SSOTSourceTypeSale,
		SourceID:    &saleSourceID,
		EntryDate:   saleDate,
		Description: "Original posted invoice",
		Reference:   sale.InvoiceNumber,
		TotalDebit:  decimal.NewFromFloat(totalAmount + discountAmount + float64(quantity)*unitCost),
		TotalCredit: decimal.NewFromFloat(rawSubtotal + float64(quantity)*unitCost),
		Status:      models.SSOTStatusPosted,
		IsBalanced:  true,
		CreatedBy:   uint64(user.ID),
	}
	require.NoError(t, db.Create(&originalJournal).Error)
	require.NoError(t, db.Create(&[]models.SSOTJournalLine{
		{
			JournalID: originalJournal.ID, AccountID: uint64(receivable.ID), LineNumber: 1,
			DebitAmount: decimal.NewFromFloat(totalAmount), Description: "Piutang invoice",
		},
		{
			JournalID: originalJournal.ID, AccountID: uint64(revenue.ID), LineNumber: 2,
			CreditAmount: decimal.NewFromFloat(rawSubtotal), Description: "Pendapatan invoice",
		},
		{
			JournalID: originalJournal.ID, AccountID: uint64(discount.ID), LineNumber: 3,
			DebitAmount: decimal.NewFromFloat(discountAmount), Description: "Potongan invoice",
		},
		{
			JournalID: originalJournal.ID, AccountID: uint64(cogs.ID), LineNumber: 4,
			DebitAmount: decimal.NewFromFloat(float64(quantity) * unitCost), Description: "HPP invoice",
		},
		{
			JournalID: originalJournal.ID, AccountID: uint64(inventory.ID), LineNumber: 5,
			CreditAmount: decimal.NewFromFloat(float64(quantity) * unitCost), Description: "Persediaan invoice",
		},
	}).Error)

	return salesCreditNoteFixture{
		db:         db,
		service:    &SalesServiceV2{db: db},
		user:       user,
		sale:       sale,
		item:       item,
		product:    product,
		receivable: receivable,
		revenue:    revenue,
		discount:   discount,
		inventory:  inventory,
		cogs:       cogs,
		returnDate: saleDate.AddDate(0, 0, 1),
	}
}

func createCreditNoteRequest(itemID uint, date time.Time, quantity int) models.SaleReturnRequest {
	return models.SaleReturnRequest{
		ReturnDate: date,
		Type:       models.ReturnTypeCreditNote,
		Reason:     "Barang dikembalikan pelanggan",
		ReturnItems: []models.SaleReturnItemRequest{
			{SaleItemID: itemID, Quantity: quantity, Reason: "Barang rusak"},
		},
	}
}

func journalLineAmounts(lines []models.SSOTJournalLine, accountID uint64) (decimal.Decimal, decimal.Decimal) {
	debit := decimal.Zero
	credit := decimal.Zero
	for _, line := range lines {
		if line.AccountID == accountID {
			debit = debit.Add(line.DebitAmount)
			credit = credit.Add(line.CreditAmount)
		}
	}
	return debit, credit
}

func TestCreateSaleReturnPostsCreditNoteReversesAccountsAndPreventsCumulativeOverReturn(t *testing.T) {
	fixture := newSalesCreditNoteFixture(t, 2, 50, 40, 10, 0, 90)

	created, err := fixture.service.CreateSaleReturn(
		fixture.sale.ID,
		createCreditNoteRequest(fixture.item.ID, fixture.returnDate, 1),
		fixture.user.ID,
	)
	require.NoError(t, err)
	require.Equal(t, models.ReturnTypeCreditNote, created.Type)
	require.Equal(t, models.ReturnStatusApproved, created.Status)
	require.NotEmpty(t, created.ReturnNumber)
	require.NotEmpty(t, created.CreditNoteNumber)
	require.NotNil(t, created.ApproverID)
	require.Equal(t, fixture.user.ID, *created.ApproverID)
	require.NotNil(t, created.ApprovedAt)
	require.NotNil(t, created.JournalEntryID)
	require.InDelta(t, 45, created.TotalAmount, 0.001)
	require.Len(t, created.ReturnItems, 1)
	// Return-item totals are tax-exclusive net revenue after allocated invoice
	// discount. The return header remains the full AR credit value.
	require.InDelta(t, 45, created.ReturnItems[0].TotalAmount, 0.001)

	var updatedSale models.Sale
	require.NoError(t, fixture.db.First(&updatedSale, fixture.sale.ID).Error)
	require.Equal(t, models.SaleStatusInvoiced, updatedSale.Status)
	require.InDelta(t, 45, updatedSale.OutstandingAmount, 0.001)
	require.InDelta(t, 0, updatedSale.PaidAmount, 0.001)

	var updatedProduct models.Product
	require.NoError(t, fixture.db.First(&updatedProduct, fixture.product.ID).Error)
	require.Equal(t, 11, updatedProduct.Stock)

	var inventoryRows []models.Inventory
	require.NoError(t, fixture.db.Where("reference_type = ? AND reference_id = ?", models.SSOTSourceTypeSalesCreditNote, created.ID).Find(&inventoryRows).Error)
	require.Len(t, inventoryRows, 1)
	require.Equal(t, models.InventoryTypeIn, inventoryRows[0].Type)
	require.Equal(t, 1, inventoryRows[0].Quantity)
	require.InDelta(t, 40, inventoryRows[0].TotalCost, 0.001)

	var creditJournal models.SSOTJournalEntry
	require.NoError(t, fixture.db.Preload("Lines").First(&creditJournal, *created.JournalEntryID).Error)
	require.Equal(t, models.SSOTSourceTypeSalesCreditNote, creditJournal.SourceType)
	require.Equal(t, models.SSOTStatusPosted, creditJournal.Status)
	require.True(t, creditJournal.TotalDebit.Equal(creditJournal.TotalCredit))
	require.True(t, creditJournal.TotalDebit.Equal(decimal.NewFromInt(90)))

	debit, credit := journalLineAmounts(creditJournal.Lines, uint64(fixture.revenue.ID))
	require.True(t, debit.Equal(decimal.NewFromInt(50)))
	require.True(t, credit.IsZero())
	debit, credit = journalLineAmounts(creditJournal.Lines, uint64(fixture.discount.ID))
	require.True(t, debit.IsZero())
	require.True(t, credit.Equal(decimal.NewFromInt(5)))
	debit, credit = journalLineAmounts(creditJournal.Lines, uint64(fixture.receivable.ID))
	require.True(t, debit.IsZero())
	require.True(t, credit.Equal(decimal.NewFromInt(45)))
	debit, credit = journalLineAmounts(creditJournal.Lines, uint64(fixture.inventory.ID))
	require.True(t, debit.Equal(decimal.NewFromInt(40)))
	require.True(t, credit.IsZero())
	debit, credit = journalLineAmounts(creditJournal.Lines, uint64(fixture.cogs.ID))
	require.True(t, debit.IsZero())
	require.True(t, credit.Equal(decimal.NewFromInt(40)))

	// The second request cannot reserve quantities beyond the original fulfilled
	// invoice quantity, even though it is made after the first transaction.
	_, err = fixture.service.CreateSaleReturn(
		fixture.sale.ID,
		createCreditNoteRequest(fixture.item.ID, fixture.returnDate.AddDate(0, 0, 1), 2),
		fixture.user.ID,
	)
	require.Error(t, err)
	require.Contains(t, err.Error(), "melebihi")

	var returnCount int64
	require.NoError(t, fixture.db.Model(&models.SaleReturn{}).Count(&returnCount).Error)
	require.Equal(t, int64(1), returnCount)

	_, err = fixture.service.CreateSaleReturn(
		fixture.sale.ID,
		createCreditNoteRequest(fixture.item.ID, fixture.returnDate.AddDate(0, 0, 1), 1),
		fixture.user.ID,
	)
	require.NoError(t, err)
	require.NoError(t, fixture.db.First(&updatedSale, fixture.sale.ID).Error)
	require.Equal(t, models.SaleStatusCredited, updatedSale.Status)
	require.InDelta(t, 0, updatedSale.OutstandingAmount, 0.001)
}

func TestCreateSaleReturnCanSettleRemainingReceivableWithoutMarkingInvoicePaid(t *testing.T) {
	// Invoice 100, receipt 20, then credit note 80. No new receipt is created;
	// CREDITED records settlement by credit note while PaidAmount stays 20.
	fixture := newSalesCreditNoteFixture(t, 5, 20, 10, 0, 20, 80)

	created, err := fixture.service.CreateSaleReturn(
		fixture.sale.ID,
		createCreditNoteRequest(fixture.item.ID, fixture.returnDate, 4),
		fixture.user.ID,
	)
	require.NoError(t, err)
	require.InDelta(t, 80, created.TotalAmount, 0.001)

	var updatedSale models.Sale
	require.NoError(t, fixture.db.First(&updatedSale, fixture.sale.ID).Error)
	require.Equal(t, models.SaleStatusCredited, updatedSale.Status)
	require.Equal(t, models.SaleStatusCredited, models.ResolveSaleSettlementStatus(updatedSale.Status, updatedSale.PaidAmount, updatedSale.OutstandingAmount))
	require.InDelta(t, 20, updatedSale.PaidAmount, 0.001)
	require.InDelta(t, 0, updatedSale.OutstandingAmount, 0.001)

	_, err = fixture.service.CreateSaleReturn(
		fixture.sale.ID,
		createCreditNoteRequest(fixture.item.ID, fixture.returnDate.AddDate(0, 0, 1), 1),
		fixture.user.ID,
	)
	require.Error(t, err)
	require.Contains(t, err.Error(), "tidak memiliki piutang")
}

func TestCreateSaleReturnRejectsNonPostedInvoice(t *testing.T) {
	fixture := newSalesCreditNoteFixture(t, 1, 100, 20, 0, 0, 100)
	require.NoError(t, fixture.db.Model(&models.Sale{}).Where("id = ?", fixture.sale.ID).Update("status", models.SaleStatusConfirmed).Error)

	_, err := fixture.service.CreateSaleReturn(
		fixture.sale.ID,
		createCreditNoteRequest(fixture.item.ID, fixture.returnDate, 1),
		fixture.user.ID,
	)
	require.Error(t, err)
	require.Contains(t, err.Error(), "sudah diposting")

	var returnCount int64
	require.NoError(t, fixture.db.Model(&models.SaleReturn{}).Count(&returnCount).Error)
	require.Equal(t, int64(0), returnCount)
}

func Example_salesCreditNoteNumbers() {
	returnNumber, creditNoteNumber := salesCreditNoteNumbers(time.Date(2026, time.September, 16, 0, 0, 0, 0, time.UTC), 42)
	fmt.Println(returnNumber, creditNoteNumber)
	// Output: SR/202609/000042 CN/202609/000042
}

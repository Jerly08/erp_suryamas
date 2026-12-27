package services

import (
	"strings"
	"testing"
	"time"

	"app-sistem-akuntansi/models"
	"app-sistem-akuntansi/repositories"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

type integratedCustomerReceiptFixture struct {
	db        *gorm.DB
	service   *EnhancedPaymentServiceWithJournal
	user      models.User
	customer  models.Contact
	cashBank  models.CashBank
	sale      models.Sale
	otherSale models.Sale
	date      time.Time
}

func setupIntegratedCustomerReceiptFixture(t *testing.T) integratedCustomerReceiptFixture {
	t.Helper()

	db, err := gorm.Open(sqlite.Open("file:"+strings.ReplaceAll(t.Name(), "/", "_")+"?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(
		&models.User{},
		&models.Contact{},
		&models.ContactAddress{},
		&models.Account{},
		&models.Settings{},
		&models.AccountingPeriod{},
		&models.CashBank{},
		&models.CashBankTransaction{},
		&models.Sale{},
		&models.SalePayment{},
		&models.SalePaymentSchedule{},
		&models.Payment{},
		&models.PaymentAllocation{},
		&models.CustomerAdvance{},
		&models.SSOTJournalEntry{},
		&models.SSOTJournalLine{},
	))

	user := models.User{
		Username: "integrated-payment-idempotency-user-" + strings.ReplaceAll(t.Name(), "/", "-"),
		Email:    "integrated-payment-idempotency-" + strings.ReplaceAll(t.Name(), "/", "-") + "@test.local",
		Password: "secret",
		Role:     models.RoleFinanceManager,
		IsActive: true,
	}
	customer := models.Contact{
		Code:     "CUS-INTEGRATED-IDEM-" + strings.ReplaceAll(t.Name(), "/", "-"),
		Name:     "Customer Integrated Payment",
		Type:     models.ContactTypeCustomer,
		IsActive: true,
	}
	accounts := []models.Account{
		{Code: "1101-001", Name: "Bank Penerimaan", Type: models.AccountTypeAsset, IsActive: true},
		{Code: "1102-001", Name: "Piutang Usaha", Type: models.AccountTypeAsset, IsActive: true},
	}
	require.NoError(t, db.Create(&user).Error)
	require.NoError(t, db.Create(&customer).Error)
	for index := range accounts {
		require.NoError(t, db.Create(&accounts[index]).Error)
	}
	require.NoError(t, db.Create(&models.Settings{CompanyName: "Integrated Receipt Idempotency"}).Error)

	date := time.Now().Add(-time.Hour).UTC()
	makeSale := func(code string) models.Sale {
		return models.Sale{
			Code:              code,
			InvoiceNumber:     code,
			CustomerID:        customer.ID,
			UserID:            user.ID,
			Date:              date,
			DueDate:           date.AddDate(0, 0, 30),
			Currency:          "IDR",
			ExchangeRate:      1,
			TotalAmount:       100,
			OutstandingAmount: 100,
			Status:            models.SaleStatusInvoiced,
		}
	}
	sale := makeSale("INV-INTEGRATED-IDEM-001")
	otherSale := makeSale("INV-INTEGRATED-IDEM-002")
	cashBank := models.CashBank{
		Code:      "BANK-INTEGRATED-IDEM-" + strings.ReplaceAll(t.Name(), "/", "-"),
		Name:      "Bank Integrated Idempotency",
		Type:      models.CashBankTypeBank,
		AccountID: accounts[0].ID,
		Currency:  "IDR",
		IsActive:  true,
		UserID:    user.ID,
	}
	require.NoError(t, db.Create(&sale).Error)
	require.NoError(t, db.Create(&otherSale).Error)
	require.NoError(t, db.Create(&cashBank).Error)

	paymentRepo := repositories.NewPaymentRepository(db)
	service := NewEnhancedPaymentServiceWithJournal(
		db,
		*paymentRepo,
		repositories.NewContactRepository(db),
		repositories.NewCashBankRepository(db),
		repositories.NewSalesRepository(db),
		repositories.NewPurchaseRepository(db),
		NewUnifiedJournalService(db),
	)

	return integratedCustomerReceiptFixture{
		db:        db,
		service:   service,
		user:      user,
		customer:  customer,
		cashBank:  cashBank,
		sale:      sale,
		otherSale: otherSale,
		date:      date,
	}
}

func (fixture integratedCustomerReceiptFixture) requestFor(invoiceID uint, reference string) *PaymentWithJournalRequest {
	return &PaymentWithJournalRequest{
		ContactID:         fixture.customer.ID,
		CashBankID:        fixture.cashBank.ID,
		Date:              fixture.date,
		Amount:            100,
		Method:            models.PaymentMethodBankTransfer,
		Reference:         reference,
		UserID:            fixture.user.ID,
		AutoCreateJournal: true,
		InvoiceAllocations: []AllocationItem{{
			InvoiceID: &invoiceID,
			Amount:    100,
		}},
	}
}

func TestCreatePaymentWithJournalIsIdempotentForSameCustomerInvoiceReference(t *testing.T) {
	fixture := setupIntegratedCustomerReceiptFixture(t)

	created, err := fixture.service.CreatePaymentWithJournal(fixture.requestFor(fixture.sale.ID, "BANK-RECEIPT-IDEM-001"))
	require.NoError(t, err)
	require.NotNil(t, created.Payment)
	require.Equal(t, "BANK-RECEIPT-IDEM-001", created.Payment.CustomerReceiptReferenceKey)

	retried, err := fixture.service.CreatePaymentWithJournal(fixture.requestFor(fixture.sale.ID, " bank-receipt-idem-001 "))
	require.NoError(t, err)
	require.NotNil(t, retried.Payment)
	require.Equal(t, created.Payment.ID, retried.Payment.ID)
	require.Contains(t, retried.Message, "already exists")

	var paymentCount int64
	require.NoError(t, fixture.db.Model(&models.Payment{}).Count(&paymentCount).Error)
	require.Equal(t, int64(1), paymentCount)

	var allocationCount int64
	require.NoError(t, fixture.db.Model(&models.PaymentAllocation{}).Count(&allocationCount).Error)
	require.Equal(t, int64(1), allocationCount)

	var salePaymentCount int64
	require.NoError(t, fixture.db.Model(&models.SalePayment{}).Where("sale_id = ?", fixture.sale.ID).Count(&salePaymentCount).Error)
	require.Equal(t, int64(1), salePaymentCount)

	var journalCount int64
	require.NoError(t, fixture.db.Model(&models.SSOTJournalEntry{}).Where("source_type = ?", models.SSOTSourceTypePayment).Count(&journalCount).Error)
	require.Equal(t, int64(1), journalCount)

	var cashBankTransactionCount int64
	require.NoError(t, fixture.db.Model(&models.CashBankTransaction{}).Where("reference_id = ?", created.Payment.ID).Count(&cashBankTransactionCount).Error)
	require.Equal(t, int64(1), cashBankTransactionCount)

	var refreshedSale models.Sale
	require.NoError(t, fixture.db.First(&refreshedSale, fixture.sale.ID).Error)
	require.Equal(t, models.SaleStatusPaid, refreshedSale.Status)
	require.InDelta(t, 100, refreshedSale.PaidAmount, 0.001)
	require.Zero(t, refreshedSale.OutstandingAmount)
}

func TestCreatePaymentWithJournalMatchesDraftUsingStableReceiptReferenceKey(t *testing.T) {
	fixture := setupIntegratedCustomerReceiptFixture(t)

	draftRequest := fixture.requestFor(fixture.sale.ID, "DRAFT-RECEIPT-IDEM-001")
	draftRequest.SaveAsDraft = true
	created, err := fixture.service.CreatePaymentWithJournal(draftRequest)
	require.NoError(t, err)
	require.NotNil(t, created.Payment)
	require.Equal(t, models.PaymentStatusDraft, created.Payment.Status)
	require.True(t, models.HasPendingDraftAllocationsReference(created.Payment.Reference))
	require.Equal(t, "DRAFT-RECEIPT-IDEM-001", created.Payment.CustomerReceiptReferenceKey)

	retryRequest := fixture.requestFor(fixture.sale.ID, " draft-receipt-idem-001 ")
	retryRequest.SaveAsDraft = true
	retried, err := fixture.service.CreatePaymentWithJournal(retryRequest)
	require.NoError(t, err)
	require.Equal(t, created.Payment.ID, retried.Payment.ID)
	require.Contains(t, retried.Message, "already exists")

	var paymentCount int64
	require.NoError(t, fixture.db.Model(&models.Payment{}).Count(&paymentCount).Error)
	require.Equal(t, int64(1), paymentCount)

	var refreshedSale models.Sale
	require.NoError(t, fixture.db.First(&refreshedSale, fixture.sale.ID).Error)
	require.Equal(t, models.SaleStatusInvoiced, refreshedSale.Status)
	require.InDelta(t, 100, refreshedSale.OutstandingAmount, 0.001)
}

func TestCreatePaymentWithJournalRejectsSameReferenceForAnotherInvoice(t *testing.T) {
	fixture := setupIntegratedCustomerReceiptFixture(t)

	_, err := fixture.service.CreatePaymentWithJournal(fixture.requestFor(fixture.sale.ID, "BANK-RECEIPT-CONFLICT-001"))
	require.NoError(t, err)

	_, err = fixture.service.CreatePaymentWithJournal(fixture.requestFor(fixture.otherSale.ID, "bank-receipt-conflict-001"))
	require.ErrorContains(t, err, "already used by another active customer receipt")

	var paymentCount int64
	require.NoError(t, fixture.db.Model(&models.Payment{}).Count(&paymentCount).Error)
	require.Equal(t, int64(1), paymentCount)

	var untouchedSale models.Sale
	require.NoError(t, fixture.db.First(&untouchedSale, fixture.otherSale.ID).Error)
	require.Equal(t, models.SaleStatusInvoiced, untouchedSale.Status)
	require.InDelta(t, 100, untouchedSale.OutstandingAmount, 0.001)
}

func TestCustomerReceiptReferenceUniqueViolationIsRecognizedPrecisely(t *testing.T) {
	require.True(t, isCustomerReceiptReferenceUniqueViolation(&pgconn.PgError{
		Code:           "23505",
		ConstraintName: "ux_payments_active_customer_receipt_reference",
	}))
	require.False(t, isCustomerReceiptReferenceUniqueViolation(&pgconn.PgError{
		Code:           "23505",
		ConstraintName: "payments_code_key",
	}))
}

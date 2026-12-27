package services

import (
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/stretchr/testify/require"
)

func TestProcessPaymentReturnsExistingActivePaymentForSameReference(t *testing.T) {
	db := openSalesDeleteTestDB(t)
	now := time.Date(2026, 10, 7, 10, 30, 0, 0, time.UTC)

	user := models.User{
		Username:  "payment-idempotency-user",
		Email:     "payment-idempotency-user@test.local",
		Password:  "secret",
		Role:      "finance",
		FirstName: "Payment",
	}
	require.NoError(t, db.Create(&user).Error)

	customer := models.Contact{Code: "CUST-PAY-IDEM", Name: "Customer Payment Idempotency", Type: "CUSTOMER"}
	require.NoError(t, db.Create(&customer).Error)

	sale := models.Sale{
		Code:              "INV-PAY-IDEM-001",
		InvoiceNumber:     "INV-PAY-IDEM-001",
		CustomerID:        customer.ID,
		UserID:            user.ID,
		Date:              now,
		Status:            models.SaleStatusPaid,
		Currency:          "IDR",
		ExchangeRate:      1,
		TotalAmount:       100,
		PaidAmount:        100,
		OutstandingAmount: 0,
	}
	require.NoError(t, db.Create(&sale).Error)

	existingPayment := models.SalePayment{
		SaleID:        sale.ID,
		Amount:        100,
		NativeAmount:  100,
		Currency:      "IDR",
		ExchangeRate:  1,
		BookAmountIDR: 100,
		PaymentDate:   now,
		PaymentMethod: "BANK_TRANSFER",
		Reference:     "BANK-RECEIPT-001",
		UserID:        user.ID,
		Status:        models.SalePaymentStatusCompleted,
	}
	require.NoError(t, db.Create(&existingPayment).Error)

	paymentSourceID := uint64(existingPayment.ID)
	createPostedSSOTJournal(t, db, "SALES_PAYMENT", &paymentSourceID, "PAY-IDEM-001", []models.SSOTJournalLine{})

	service := newSalesDeleteTestService(db)
	retriedPayment, err := service.ProcessPayment(sale.ID, models.SalePaymentRequest{
		Amount:        100,
		PaymentDate:   now.Add(time.Minute),
		PaymentMethod: "BANK_TRANSFER",
		Reference:     "  bank-receipt-001  ",
	}, user.ID)
	require.NoError(t, err)
	require.Equal(t, existingPayment.ID, retriedPayment.ID)

	var paymentCount int64
	require.NoError(t, db.Model(&models.SalePayment{}).Where("sale_id = ?", sale.ID).Count(&paymentCount).Error)
	require.Equal(t, int64(1), paymentCount)

	var journalCount int64
	require.NoError(t, db.Model(&models.SSOTJournalEntry{}).
		Where("source_type = ? AND source_id = ?", "SALES_PAYMENT", paymentSourceID).
		Count(&journalCount).Error)
	require.Equal(t, int64(1), journalCount)

	var refreshedSale models.Sale
	require.NoError(t, db.First(&refreshedSale, sale.ID).Error)
	require.Equal(t, models.SaleStatusPaid, refreshedSale.Status)
	require.InDelta(t, 100, refreshedSale.PaidAmount, 0.001)
	require.InDelta(t, 0, refreshedSale.OutstandingAmount, 0.001)
}

func TestProcessPaymentAllowsReferenceReuseAfterCancelledPayment(t *testing.T) {
	db := openSalesDeleteTestDB(t)
	now := time.Date(2026, 10, 7, 11, 0, 0, 0, time.UTC)

	user := models.User{
		Username:  "payment-reuse-user",
		Email:     "payment-reuse-user@test.local",
		Password:  "secret",
		Role:      "finance",
		FirstName: "Payment",
	}
	require.NoError(t, db.Create(&user).Error)

	customer := models.Contact{Code: "CUST-PAY-REUSE", Name: "Customer Payment Reuse", Type: "CUSTOMER"}
	require.NoError(t, db.Create(&customer).Error)

	cashAccount := createTestAccount(t, db, "1101", "Kas", models.AccountTypeAsset, 0)
	receivableAccount := createTestAccount(t, db, "1102", "Piutang Usaha", models.AccountTypeAsset, 100)
	sale := models.Sale{
		Code:                "INV-PAY-REUSE-001",
		InvoiceNumber:       "INV-PAY-REUSE-001",
		CustomerID:          customer.ID,
		UserID:              user.ID,
		Date:                now,
		Status:              models.SaleStatusInvoiced,
		Currency:            "IDR",
		ExchangeRate:        1,
		PaymentMethodType:   "CREDIT",
		ReceivableAccountID: &receivableAccount.ID,
		TotalAmount:         100,
		OutstandingAmount:   100,
	}
	require.NoError(t, db.Create(&sale).Error)

	cancelledPayment := models.SalePayment{
		SaleID:        sale.ID,
		Amount:        100,
		NativeAmount:  100,
		Currency:      "IDR",
		ExchangeRate:  1,
		BookAmountIDR: 100,
		PaymentDate:   now.Add(-time.Hour),
		PaymentMethod: "CASH",
		Reference:     "REUSED-AFTER-CANCELLATION",
		UserID:        user.ID,
		Status:        models.SalePaymentStatusCancelled,
	}
	require.NoError(t, db.Create(&cancelledPayment).Error)

	service := newSalesDeleteTestService(db)
	createdPayment, err := service.ProcessPayment(sale.ID, models.SalePaymentRequest{
		Amount:        100,
		PaymentDate:   now,
		PaymentMethod: "CASH",
		Reference:     "reused-after-cancellation",
	}, user.ID)
	require.NoError(t, err)
	require.NotEqual(t, cancelledPayment.ID, createdPayment.ID)
	require.Equal(t, models.SalePaymentStatusCompleted, createdPayment.Status)

	// A delivery retry after the first transaction has committed must return the
	// same receipt, even though the invoice is now PAID. It must not create a
	// second journal for the completed payment.
	retriedPayment, err := service.ProcessPayment(sale.ID, models.SalePaymentRequest{
		Amount:        100,
		PaymentDate:   now.Add(time.Minute),
		PaymentMethod: "CASH",
		Reference:     " REUSED-AFTER-CANCELLATION ",
	}, user.ID)
	require.NoError(t, err)
	require.Equal(t, createdPayment.ID, retriedPayment.ID)

	var paymentCount int64
	require.NoError(t, db.Model(&models.SalePayment{}).Where("sale_id = ?", sale.ID).Count(&paymentCount).Error)
	require.Equal(t, int64(2), paymentCount)

	var paymentJournalCount int64
	require.NoError(t, db.Model(&models.SSOTJournalEntry{}).
		Where("source_type = ? AND source_id = ?", "SALES_PAYMENT", uint64(createdPayment.ID)).
		Count(&paymentJournalCount).Error)
	require.Equal(t, int64(1), paymentJournalCount)

	var refreshedCashAccount models.Account
	require.NoError(t, db.First(&refreshedCashAccount, cashAccount.ID).Error)
	require.InDelta(t, 100, refreshedCashAccount.Balance, 0.001)

	var refreshedSale models.Sale
	require.NoError(t, db.First(&refreshedSale, sale.ID).Error)
	require.Equal(t, models.SaleStatusPaid, refreshedSale.Status)
	require.InDelta(t, 100, refreshedSale.PaidAmount, 0.001)
	require.InDelta(t, 0, refreshedSale.OutstandingAmount, 0.001)
}

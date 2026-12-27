package services

import (
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestGetPPNBalanceUsesFreshSettingsAndSSOTBalance(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Skipf("sqlite test unavailable: %v", err)
	}

	require.NoError(t, db.AutoMigrate(
		&models.User{},
		&models.Account{},
		&models.TaxAccountSettings{},
		&models.SSOTJournalEntry{},
		&models.SSOTJournalLine{},
	))

	user := models.User{
		Username:  "finance-tax",
		Email:     "finance-tax@test.local",
		Password:  "secret",
		Role:      "finance",
		FirstName: "Finance Tax",
	}
	require.NoError(t, db.Create(&user).Error)

	oldInputVAT := createTestAccount(t, db, "1240", "PPN MASUKAN LAMA", models.AccountTypeAsset, 0)
	currentInputVAT := createTestAccount(t, db, "2102-002", "PPN MASUKAN", models.AccountTypeLiability, 0)
	outputVAT := createTestAccount(t, db, "2102-001", "PPN KELUARAN", models.AccountTypeLiability, 0)

	oldSettings := models.TaxAccountSettings{
		SalesOutputVATAccountID:   outputVAT.ID,
		PurchaseInputVATAccountID: oldInputVAT.ID,
		IsActive:                  true,
		ApplyToAllCompanies:       true,
		UpdatedBy:                 user.ID,
	}
	require.NoError(t, db.Create(&oldSettings).Error)

	service := NewTaxPaymentService(db)

	require.NoError(t, db.Model(&models.TaxAccountSettings{}).
		Where("id = ?", oldSettings.ID).
		Update("is_active", false).Error)

	newSettings := models.TaxAccountSettings{
		SalesOutputVATAccountID:   outputVAT.ID,
		PurchaseInputVATAccountID: currentInputVAT.ID,
		IsActive:                  true,
		ApplyToAllCompanies:       true,
		UpdatedBy:                 user.ID,
	}
	require.NoError(t, db.Create(&newSettings).Error)

	createPostedSSOTJournal(t, db, models.SSOTSourceTypePurchase, nil, "PO-PPN-BALANCE", []models.SSOTJournalLine{
		makeSSOTLine(1, uint64(currentInputVAT.ID), 11000, 0, "PPN Masukan"),
		makeSSOTLine(2, uint64(outputVAT.ID), 0, 0, "Counter"),
	})

	var refreshedInputVAT models.Account
	require.NoError(t, db.First(&refreshedInputVAT, currentInputVAT.ID).Error)
	require.InDelta(t, 0, refreshedInputVAT.Balance, 0.01)

	balance, err := service.GetPPNBalance("INPUT")
	require.NoError(t, err)
	require.InDelta(t, 11000, balance, 0.01)
}

func TestCreatePPNPaymentUsesSSOTBalancesWhenAccountBalanceStale(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Skipf("sqlite test unavailable: %v", err)
	}

	require.NoError(t, db.AutoMigrate(
		&models.User{},
		&models.Contact{},
		&models.Account{},
		&models.CashBank{},
		&models.CashBankTransaction{},
		&models.Payment{},
		&models.SSOTJournalEntry{},
		&models.SSOTJournalLine{},
		&models.TaxAccountSettings{},
		&models.AccountingPeriod{},
	))

	user := models.User{
		Username:  "finance-create-tax",
		Email:     "finance-create-tax@test.local",
		Password:  "secret",
		Role:      "finance",
		FirstName: "Finance Create Tax",
	}
	require.NoError(t, db.Create(&user).Error)

	require.NoError(t, db.Create(&models.Contact{
		ID:   1,
		Code: "CUST-001",
		Name: "Pelanggan",
		Type: "CUSTOMER",
	}).Error)

	bankAccount := createTestAccount(t, db, "1101-001", "BANK TEST", models.AccountTypeAsset, 1000)
	ppnOutputAccount := createTestAccount(t, db, "2102-001", "PPN KELUARAN", models.AccountTypeLiability, 0)
	ppnInputAccount := createTestAccount(t, db, "2102-002", "PPN MASUKAN", models.AccountTypeLiability, 0)

	require.NoError(t, db.Create(&models.TaxAccountSettings{
		SalesOutputVATAccountID:   ppnOutputAccount.ID,
		PurchaseInputVATAccountID: ppnInputAccount.ID,
		SalesBankAccountID:        bankAccount.ID,
		PurchaseBankAccountID:     bankAccount.ID,
		IsActive:                  true,
		ApplyToAllCompanies:       true,
		UpdatedBy:                 user.ID,
	}).Error)

	cashBank := models.CashBank{
		Code:             "BNK-TEST-PPN",
		Name:             "BANK TEST",
		Type:             models.CashBankTypeBank,
		AccountID:        bankAccount.ID,
		Currency:         "IDR",
		Balance:          1000,
		BookBalanceIDR:   1000,
		LastExchangeRate: 1,
		IsActive:         true,
		UserID:           user.ID,
	}
	require.NoError(t, db.Create(&cashBank).Error)

	equity := createTestAccount(t, db, "3105", "Ekuitas saldo awal", models.AccountTypeEquity, 1000)
	ar := createTestAccount(t, db, "1102-001", "Piutang", models.AccountTypeAsset, 110)
	ap := createTestAccount(t, db, "2101-001", "Utang", models.AccountTypeLiability, 50)
	opening := createPostedSSOTJournal(t, db, "OPENING", nil, "OPENING-BANK", []models.SSOTJournalLine{
		makeSSOTLine(1, uint64(bankAccount.ID), 1000, 0, "Opening bank"),
		makeSSOTLine(2, uint64(equity.ID), 0, 1000, "Opening equity"),
	})
	createPostedSSOTJournal(t, db, models.SSOTSourceTypeSale, nil, "SALE-PPN", []models.SSOTJournalLine{
		makeSSOTLine(1, uint64(ppnOutputAccount.ID), 0, 110, "PPN Keluaran"),
		makeSSOTLine(2, uint64(ar.ID), 110, 0, "Piutang"),
	})
	createPostedSSOTJournal(t, db, models.SSOTSourceTypePurchase, nil, "PURCHASE-PPN", []models.SSOTJournalLine{
		makeSSOTLine(1, uint64(ppnInputAccount.ID), 50, 0, "PPN Masukan"),
		makeSSOTLine(2, uint64(ap.ID), 0, 50, "Utang"),
	})

	service := NewTaxPaymentService(db)
	req := CreatePPNPaymentRequest{
		PPNType:    "INPUT",
		Date:       time.Date(2026, 3, 24, 11, 0, 0, 0, time.UTC),
		CashBankID: cashBank.ID,
		Notes:      "test setor ppn",
	}

	// A pre-filled bank balance with no opening movement used to become -60.
	// Reject the incomplete history before writing any payment or journal.
	_, err = service.CreatePPNPayment(req, user.ID)
	require.ErrorContains(t, err, "rekonsiliasi")
	var count int64
	require.NoError(t, db.Model(&models.Payment{}).Count(&count).Error)
	require.Zero(t, count)
	require.NoError(t, db.Model(&models.SSOTJournalEntry{}).Count(&count).Error)
	require.EqualValues(t, 3, count)
	var before models.CashBank
	require.NoError(t, db.First(&before, cashBank.ID).Error)
	require.Equal(t, 1000.0, before.Balance)
	require.NoError(t, db.Create(&models.CashBankTransaction{
		CashBankID: cashBank.ID, ReferenceType: TransactionTypeOpeningBalance, ReferenceID: uint(opening.ID),
		Amount: 1000, BookAmountIDR: 1000, BalanceAfter: 1000, TransactionDate: opening.EntryDate,
	}).Error)

	payment, err := service.CreatePPNPayment(req, user.ID)
	require.NoError(t, err)
	require.NotNil(t, payment)
	require.InDelta(t, 60, payment.Amount, 0.01)
	require.Equal(t, "TAX-PPN", payment.Contact.Code)
	require.NotEqualValues(t, 1, payment.ContactID)

	var refreshedCashBank models.CashBank
	require.NoError(t, db.First(&refreshedCashBank, cashBank.ID).Error)
	require.InDelta(t, 940, refreshedCashBank.Balance, 0.01)
	require.InDelta(t, 940, refreshedCashBank.BookBalanceIDR, 0.01)
	requireAccountBalance(t, db, bankAccount.ID, 940)
	require.NoError(t, validateRemittanceBalance(db, &refreshedCashBank))
	var movement models.CashBankTransaction
	require.NoError(t, db.Where("reference_type = ? AND reference_id = ?", "PAYMENT", payment.ID).First(&movement).Error)
	require.Equal(t, -60.0, movement.Amount)
	require.Equal(t, -60.0, movement.BookAmountIDR)
	require.Equal(t, 940.0, movement.BalanceAfter)
	require.NotNil(t, payment.JournalEntryID)
	assertJournalLineTotals(t, db, uint64(*payment.JournalEntryID), map[string][2]float64{
		"2102-001": {110, 0},
		"2102-002": {0, 50},
		"1101-001": {0, 60},
	})
	_, err = service.CreatePPNPayment(req, user.ID)
	require.ErrorContains(t, err, "tidak ada PPN")
	require.NoError(t, db.Model(&models.CashBankTransaction{}).Count(&count).Error)
	require.EqualValues(t, 2, count)
}

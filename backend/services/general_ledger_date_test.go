package services

import (
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestGeneralLedgerUsesAccountingDayAndJournalOrder(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&models.Settings{}, &models.Account{}, &models.SSOTJournalEntry{}, &models.SSOTJournalLine{}))
	account := models.Account{Code: "1103-001", Name: "Inventory", Type: "ASSET"}
	require.NoError(t, db.Create(&account).Error)
	id := uint64(account.ID)
	day := time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC)
	post := func(code string, date time.Time, debit, credit int64) {
		t.Helper()
		entry := models.SSOTJournalEntry{EntryNumber: code, EntryDate: date, Status: models.SSOTStatusPosted, SourceType: "TEST"}
		require.NoError(t, db.Create(&entry).Error)
		require.NoError(t, db.Create(&models.SSOTJournalLine{
			JournalID: entry.ID, AccountID: id, LineNumber: 1,
			DebitAmount: decimal.NewFromInt(debit), CreditAmount: decimal.NewFromInt(credit),
		}).Error)
	}
	post("PRIOR", day.Add(-time.Hour), 100, 0)
	post("OPENING", day.Add(17*time.Hour+12*time.Minute), 480000, 0)
	post("ISSUE", day, 0, 320000)
	post("NEXT", day.AddDate(0, 0, 1), 200, 0)

	service := NewSSOTReportIntegrationService(db, nil, nil)
	for _, filter := range []*uint64{&id, nil} {
		ledger, err := service.GenerateGeneralLedgerFromSSot(day, day, filter)
		require.NoError(t, err)
		require.Len(t, ledger.Transactions, 2)
		require.Equal(t, 100.0, ledger.OpeningBalance)
		require.Equal(t, "OPENING", ledger.Transactions[0].JournalCode)
		require.Equal(t, day, ledger.Transactions[0].Date)
		require.Equal(t, 480100.0, ledger.Transactions[0].Balance)
		require.Equal(t, "ISSUE", ledger.Transactions[1].JournalCode)
		require.Equal(t, 160100.0, ledger.Transactions[1].Balance)
		require.Equal(t, 160100.0, ledger.ClosingBalance)
	}
}

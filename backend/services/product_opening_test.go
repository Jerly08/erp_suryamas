package services

import (
	"app-sistem-akuntansi/models"
	"testing"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestProductOpeningJournalAndStockCardAreAtomic(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(salesFulfillmentTestDSN(t)), &gorm.Config{DisableForeignKeyConstraintWhenMigrating: true})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&models.Product{}, &models.Inventory{}, &models.Account{},
		&models.TaxAccountSettings{}, &models.AccountingPeriod{}, &models.SSOTJournalEntry{}, &models.SSOTJournalLine{}))
	createTestAccount(t, db, "1103-001", "Persediaan", models.AccountTypeAsset, 0)
	p := models.Product{Code: "QA-01", Name: "Komponen", Unit: "pcs", Stock: 10, CostPrice: 30000}
	require.Error(t, CreateProductWithOpening(db, &p, 1))
	var count int64
	require.NoError(t, db.Model(&models.Product{}).Count(&count).Error)
	require.Zero(t, count, "missing opening equity must roll back the product")
	createTestAccount(t, db, "3105", "Ekuitas saldo awal", models.AccountTypeEquity, 0)
	p.ID = 0
	require.NoError(t, CreateProductWithOpening(db, &p, 1))
	j := requireSingleJournal(t, db, "STOCK_OPENING", uint64(p.ID), "")
	require.Equal(t, models.SSOTStatusPosted, j.Status)
	assertJournalLineTotals(t, db, j.ID, map[string][2]float64{
		"1103-001": {300000, 0},
		"3105":     {0, 300000},
	})
	var m models.Inventory
	require.NoError(t, db.Where("product_id = ? AND reference_type = 'OPENING'", p.ID).First(&m).Error)
	require.EqualValues(t, j.ID, m.ReferenceID)
	require.Equal(t, p.Stock, m.Quantity)
	require.Equal(t, p.Stock, m.RemainingQty)
	require.Equal(t, 300000.0, m.TotalCost)
}

package services

import (
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestDashboardRevenueCountsInvoiceOnceWhenSalesOrderHasChildInvoice(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{
		DisableForeignKeyConstraintWhenMigrating: true,
	})
	if err != nil {
		t.Skipf("sqlite test unavailable: %v", err)
	}
	require.NoError(t, db.AutoMigrate(&models.Sale{}, &models.SaleReturn{}, &models.SaleReturnItem{}, &models.Purchase{}))

	periodDate := time.Date(2026, time.May, 10, 0, 0, 0, 0, time.UTC)
	sourceOrderID := uint(1)
	fixtures := []models.Sale{
		{
			ID:                sourceOrderID,
			Code:              "SO-001",
			CustomerID:        1,
			UserID:            1,
			Type:              models.SaleTypeOrder,
			Status:            models.SaleStatusCompleted,
			Date:              periodDate,
			NetBeforeTax:      100000,
			TotalAmount:       100000,
			PaidAmount:        0,
			OutstandingAmount: 0,
		},
		{
			ID:                2,
			Code:              "INV-001",
			CustomerID:        1,
			UserID:            1,
			SourceOrderID:     &sourceOrderID,
			Type:              models.SaleTypeInvoice,
			Status:            models.SaleStatusInvoiced,
			Date:              periodDate,
			NetBeforeTax:      100000,
			TotalAmount:       100000,
			OutstandingAmount: 90000,
		},
		{
			ID:                3,
			Code:              "INV-002",
			CustomerID:        1,
			UserID:            1,
			Type:              models.SaleTypeInvoice,
			Status:            models.SaleStatusPartiallyPaid,
			Date:              periodDate,
			NetBeforeTax:      50000,
			TotalAmount:       50000,
			PaidAmount:        20000,
			OutstandingAmount: 30000,
		},
		{
			ID:           4,
			Code:         "QT-001",
			CustomerID:   1,
			UserID:       1,
			Type:         models.SaleTypeQuotation,
			Status:       models.SaleStatusConfirmed,
			Date:         periodDate,
			NetBeforeTax: 25000,
			TotalAmount:  25000,
		},
		{
			ID:           5,
			Code:         "LEGACY-001",
			CustomerID:   1,
			UserID:       1,
			Type:         "",
			Status:       models.SaleStatusPaid,
			Date:         periodDate,
			NetBeforeTax: 20000,
			TotalAmount:  20000,
			PaidAmount:   20000,
		},
	}
	require.NoError(t, db.Create(&fixtures).Error)
	creditNote := models.SaleReturn{
		SaleID:           2,
		UserID:           1,
		ReturnNumber:     "RET-001",
		CreditNoteNumber: "CN-001",
		Type:             models.ReturnTypeCreditNote,
		Date:             time.Date(2026, time.May, 12, 0, 0, 0, 0, time.UTC),
		Reason:           "Customer return",
		TotalAmount:      11200,
		Status:           models.ReturnStatusApproved,
	}
	require.NoError(t, db.Create(&creditNote).Error)
	require.NoError(t, db.Create(&models.SaleReturnItem{
		SaleReturnID: creditNote.ID,
		SaleItemID:   1,
		Quantity:     1,
		UnitPrice:    10000,
		TotalAmount:  10000,
	}).Error)

	totals, err := NewDashboardService(db).getCurrentPeriodTotals("2026-05-01", "2026-05-31")
	require.NoError(t, err)
	// The source order is ignored, the child invoice is counted once, and the
	// tax-exclusive credit-note line reduces current-period revenue.
	require.InDelta(t, 160000, totals["sales"], 0.01)
	require.InDelta(t, 120000, totals["receivables"], 0.01)
}

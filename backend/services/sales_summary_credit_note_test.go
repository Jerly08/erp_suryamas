package services

import (
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestSalesSummaryAndProjectRevenueSubtractApprovedCreditNotes(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{
		DisableForeignKeyConstraintWhenMigrating: true,
	})
	if err != nil {
		t.Skipf("sqlite test unavailable: %v", err)
	}
	require.NoError(t, db.AutoMigrate(
		&models.Contact{},
		&models.Project{},
		&models.Sale{},
		&models.SaleReturn{},
	))

	customer := models.Contact{Code: "CUST-SUMMARY-CN", Name: "Customer Credit Note", Type: models.ContactTypeCustomer}
	require.NoError(t, db.Create(&customer).Error)
	project := models.Project{Code: "PRJ-SUMMARY-CN", Name: "Project Credit Note", Status: "ACTIVE"}
	require.NoError(t, db.Create(&project).Error)

	periodDate := time.Date(2026, time.October, 7, 0, 0, 0, 0, time.UTC)
	sale := models.Sale{
		Code:              "INV-SUMMARY-CN-001",
		InvoiceNumber:     "INV-SUMMARY-CN-001",
		CustomerID:        customer.ID,
		UserID:            1,
		ProjectID:         &project.ID,
		Type:              models.SaleTypeInvoice,
		Status:            models.SaleStatusCredited,
		Date:              periodDate,
		Currency:          "IDR",
		ExchangeRate:      1,
		TotalAmount:       112000,
		OutstandingAmount: 0,
	}
	require.NoError(t, db.Create(&sale).Error)
	require.NoError(t, db.Create(&models.SaleReturn{
		SaleID:           sale.ID,
		UserID:           1,
		ReturnNumber:     "SR/SUMMARY/001",
		CreditNoteNumber: "CN/SUMMARY/001",
		Type:             models.ReturnTypeCreditNote,
		Date:             periodDate,
		Reason:           "Barang dikembalikan",
		TotalAmount:      112000,
		Status:           models.ReturnStatusApproved,
	}).Error)

	service := &SalesServiceV2{db: db}
	summary, err := service.GetSalesSummary(models.SalesFilter{Type: models.SaleTypeInvoice})
	require.NoError(t, err)
	require.Equal(t, int64(1), summary.TotalSales)
	require.InDelta(t, 0, summary.TotalAmount, 0.001)
	require.Len(t, summary.TopCustomers, 1)
	require.InDelta(t, 0, summary.TopCustomers[0].TotalAmount, 0.001)

	service.recalculateProjectSalesRevenue(project.ID)
	var refreshedProject models.Project
	require.NoError(t, db.First(&refreshedProject, project.ID).Error)
	require.InDelta(t, 0, refreshedProject.TotalSalesRevenue, 0.001)
}

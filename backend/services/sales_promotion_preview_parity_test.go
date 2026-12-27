package services

import (
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestSalesPromotionPreviewMatchesDraftApplicationIncludingManualHeaderDiscount(t *testing.T) {
	db := openSalesPromotionApplicationTestDB(t)
	product := createSalesPromotionApplicationProduct(t, db, "PREVIEW-PARITY-6M")
	promotionService := NewSalesPromotionService(db)

	_, err := promotionService.CreatePromotion(models.SalesPromotionUpsertRequest{
		Code:          "PREVIEW-LINE-500K",
		Name:          "Line fixed discount",
		StartDate:     "2026-10-01",
		Scopes:        []string{models.SalesPromotionScopeProduct},
		ProductIDs:    []uint{product.ID},
		MinimumAmount: 5_000_000,
		DiscountType:  models.SalesPromotionDiscountFixed,
		DiscountValue: 500_000,
	}, 1)
	require.NoError(t, err)
	_, err = promotionService.CreatePromotion(models.SalesPromotionUpsertRequest{
		Code:          "PREVIEW-HEADER-10PCT",
		Name:          "Header percentage discount",
		StartDate:     "2026-10-01",
		Scopes:        []string{models.SalesPromotionScopeInvoice},
		DiscountType:  models.SalesPromotionDiscountPercentage,
		DiscountValue: 10,
	}, 1)
	require.NoError(t, err)

	manualHeaderDiscount := 10.0
	createRequest := models.SaleCreateRequest{
		CustomerID:      1,
		Date:            salesPromotionApplicationDate(),
		DiscountPercent: manualHeaderDiscount,
		Items: []models.SaleItemRequest{{
			ProductID: product.ID,
			Quantity:  1,
			UnitPrice: 6_000_000,
		}},
	}
	sale := &models.Sale{
		DiscountPercent:       manualHeaderDiscount,
		ManualDiscountPercent: manualHeaderDiscount,
		SaleItems: []models.SaleItem{{
			ProductID: product.ID,
			Quantity:  1,
			UnitPrice: 6_000_000,
			LineTotal: 6_000_000,
			Taxable:   false,
		}},
	}
	require.NoError(t, (&SalesServiceV2{db: db}).applyPromotionsToDraftSale(db, sale, createRequest))
	applyCalculatedSalesAmounts(sale, sale.SaleItems)

	preview, err := promotionService.PreviewActivePromotions(models.SalesPromotionPreviewRequest{
		CustomerID:      1,
		TransactionDate: "2026-10-07",
		InvoiceSubtotal: 6_000_000,
		DiscountPercent: manualHeaderDiscount,
		Items: []models.SalesPromotionPreviewItem{{
			ProductID: product.ID,
			Quantity:  1,
			UnitPrice: 6_000_000,
		}},
	})
	require.NoError(t, err)

	require.Len(t, preview.LineDiscounts, 1)
	require.InDelta(t, 500_000, preview.LineDiscounts[0].DiscountAmount, 0.01)
	require.InDelta(t, sale.PromotionHeaderDiscountAmount, preview.InvoiceDiscountAmount, 0.01)
	require.InDelta(t, sale.PromotionDiscountAmount, preview.TotalDiscountAmount, 0.01)
	require.InDelta(t, sale.PromotionDiscountAmount, preview.TotalPromotionDiscountAmount, 0.01)
	require.InDelta(t, 550_000, preview.ManualHeaderDiscountAmount, 0.01)
	require.InDelta(t, sale.DiscountAmount, preview.HeaderDiscountAmount, 0.01)
	require.InDelta(t, sale.NetBeforeTax, preview.NetBeforeTax, 0.01)
	require.Len(t, preview.Applications, 2)
}

func TestUpdateSaleReappliesAndClearsPromotionWhenItemsChange(t *testing.T) {
	db := openSalesPromotionUpdateTestDB(t)
	product := createSalesPromotionApplicationProduct(t, db, "UPDATE-PROMO-6M")
	revenueAccount := models.Account{
		Code:     "4101-UPDATE-PROMO",
		Name:     "Sales revenue",
		Type:     models.AccountTypeRevenue,
		IsActive: true,
	}
	require.NoError(t, db.Create(&revenueAccount).Error)

	promotionService := NewSalesPromotionService(db)
	_, err := promotionService.CreatePromotion(models.SalesPromotionUpsertRequest{
		Code:          "UPDATE-LINE-500K",
		Name:          "Update line discount",
		StartDate:     "2026-10-01",
		Scopes:        []string{models.SalesPromotionScopeProduct},
		ProductIDs:    []uint{product.ID},
		MinimumAmount: 5_000_000,
		DiscountType:  models.SalesPromotionDiscountFixed,
		DiscountValue: 500_000,
	}, 1)
	require.NoError(t, err)

	sale := models.Sale{
		Code:                  "SO-UPDATE-PROMO",
		CustomerID:            1,
		UserID:                1,
		Status:                models.SaleStatusDraft,
		Date:                  salesPromotionApplicationDate(),
		PaymentMethodType:     "CASH",
		ManualDiscountPercent: 10,
		DiscountPercent:       10,
	}
	require.NoError(t, db.Create(&sale).Error)
	item := models.SaleItem{
		SaleID:           sale.ID,
		ProductID:        product.ID,
		ProductName:      product.Name,
		Quantity:         1,
		UnitPrice:        6_000_000,
		LineTotal:        6_000_000,
		Taxable:          false,
		RevenueAccountID: revenueAccount.ID,
	}
	require.NoError(t, db.Create(&item).Error)
	sale.SaleItems = []models.SaleItem{item}

	service := &SalesServiceV2{
		db:                  db,
		salesJournalService: &SalesJournalServiceV2{db: db},
	}
	initialRequest := models.SaleCreateRequest{
		CustomerID:      1,
		Date:            sale.Date,
		DiscountPercent: 10,
		Items: []models.SaleItemRequest{{
			ProductID: product.ID,
			Quantity:  1,
			UnitPrice: 6_000_000,
		}},
	}
	require.NoError(t, service.applyPromotionsToDraftSale(db, &sale, initialRequest))
	applyCalculatedSalesAmounts(&sale, sale.SaleItems)
	require.NoError(t, db.Save(&sale).Error)
	require.NoError(t, db.Save(&sale.SaleItems).Error)
	require.InDelta(t, 500_000, sale.PromotionDiscountAmount, 0.01)

	outsidePromotionDate := time.Date(2026, 9, 30, 0, 0, 0, 0, time.UTC)
	updatedForDate, err := service.UpdateSale(sale.ID, models.SaleUpdateRequest{
		Date: &outsidePromotionDate,
	}, 1)
	require.NoError(t, err)
	require.InDelta(t, 0, updatedForDate.PromotionDiscountAmount, 0.01)
	require.Len(t, updatedForDate.SaleItems, 1)
	require.InDelta(t, 0, updatedForDate.SaleItems[0].DiscountAmount, 0.01)
	require.InDelta(t, 6_000_000, updatedForDate.SaleItems[0].LineTotal, 0.01)
	require.InDelta(t, 600_000, updatedForDate.DiscountAmount, 0.01)
	require.InDelta(t, 5_400_000, updatedForDate.TotalAmount, 0.01)

	insidePromotionDate := salesPromotionApplicationDate()
	updated, err := service.UpdateSale(sale.ID, models.SaleUpdateRequest{
		Date: &insidePromotionDate,
		Items: []models.SaleItemRequest{{
			ProductID:        product.ID,
			ProductName:      product.Name,
			Quantity:         1,
			UnitPrice:        4_000_000,
			Taxable:          boolPointer(false),
			RevenueAccountID: revenueAccount.ID,
		}},
	}, 1)
	require.NoError(t, err)
	require.InDelta(t, 0, updated.PromotionDiscountAmount, 0.01)
	require.InDelta(t, 0, updated.PromotionHeaderDiscountAmount, 0.01)
	require.Empty(t, updated.PromotionCode)
	require.Len(t, updated.SaleItems, 1)
	require.InDelta(t, 0, updated.SaleItems[0].DiscountAmount, 0.01)
	require.InDelta(t, 4_000_000, updated.SaleItems[0].LineTotal, 0.01)
	require.InDelta(t, 10, updated.ManualDiscountPercent, 0.01)
	require.InDelta(t, 400_000, updated.DiscountAmount, 0.01)
	require.InDelta(t, 3_600_000, updated.TotalAmount, 0.01)
}

func openSalesPromotionUpdateTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(
		&models.Product{},
		&models.Account{},
		&models.Contact{},
		&models.AccountingPeriod{},
		&models.Sale{},
		&models.SaleItem{},
		&models.SalePaymentSchedule{},
		&models.SalesPromotion{},
		&models.SalesPromotionScope{},
		&models.SalesPromotionTarget{},
		&models.SalesPromotionDiscountTier{},
	))
	return db
}

func TestPromotionMinimumComparisonForProductAndInvoice(t *testing.T) {
	for _, scope := range []string{models.SalesPromotionScopeProduct, models.SalesPromotionScopeInvoice} {
		t.Run(scope, func(t *testing.T) {
			db := openSalesPromotionApplicationTestDB(t)
			p := createSalesPromotionApplicationProduct(t, db, "MINIMUM-THRESHOLD")
			service := NewSalesPromotionService(db)
			req := models.SalesPromotionUpsertRequest{Name: "Minimum", Code: "MINIMUM", StartDate: "2026-01-01", Scopes: []string{scope}, MinimumAmount: 5000000, DiscountType: models.SalesPromotionDiscountFixed, DiscountValue: 500000}
			if scope == models.SalesPromotionScopeProduct {
				req.ProductIDs = []uint{p.ID}
			}
			promo, err := service.CreatePromotion(req, 1)
			require.NoError(t, err)
			check := func(price, expected float64) {
				t.Helper()
				preview, err := service.PreviewActivePromotions(models.SalesPromotionPreviewRequest{CustomerID: 1, TransactionDate: "2026-10-07", Items: []models.SalesPromotionPreviewItem{{ProductID: p.ID, Quantity: 1, UnitPrice: price}}})
				require.NoError(t, err)
				require.Equal(t, expected, preview.TotalDiscountAmount)
			}
			check(4999999, 0)
			check(5000000, 500000)
			exclusive := true
			req.MinimumExclusive = &exclusive
			promo, err = service.UpdatePromotion(promo.ID, req)
			require.NoError(t, err)
			require.True(t, promo.MinimumExclusive)
			check(5000000, 0)
			check(5000000.01, 500000)
			check(5000001, 500000)
			exclusive = false
			_, err = service.UpdatePromotion(promo.ID, req)
			require.NoError(t, err)
			check(5000000, 500000)
		})
	}
}

func TestTargetedPromotionOnlyAppliesToItsDraftInvoice(t *testing.T) {
	db := openSalesPromotionUpdateTestDB(t)
	product := createSalesPromotionApplicationProduct(t, db, "TARGETED-SKU")
	invoice := models.Sale{Code: "DRAFT-INV", Type: models.SaleTypeInvoice, Status: models.SaleStatusDraft, Date: salesPromotionApplicationDate(), CustomerID: 1}
	require.NoError(t, db.Create(&invoice).Error)
	service := NewSalesPromotionService(db)
	_, err := service.CreatePromotion(models.SalesPromotionUpsertRequest{
		Name: "For one invoice", Code: "DRAFT-ONLY", StartDate: "2026-01-01",
		Scopes: []string{models.SalesPromotionScopeInvoice}, InvoiceIDs: []uint{invoice.ID},
		DiscountType: models.SalesPromotionDiscountFixed, DiscountValue: 100,
	}, 1)
	require.NoError(t, err)
	req := models.SalesPromotionPreviewRequest{CustomerID: 1, TransactionDate: "2026-10-07", Items: []models.SalesPromotionPreviewItem{{ProductID: product.ID, Quantity: 1, UnitPrice: 500}}}
	preview, err := service.PreviewActivePromotions(req)
	require.NoError(t, err)
	require.Zero(t, preview.TotalDiscountAmount)
	req.InvoiceID = &invoice.ID
	preview, err = service.PreviewActivePromotions(req)
	require.NoError(t, err)
	require.Equal(t, 100.0, preview.TotalDiscountAmount)
	invoice.SaleItems = []models.SaleItem{{ProductID: product.ID, Quantity: 1, UnitPrice: 500, LineTotal: 500}}
	current := models.SaleCreateRequest{CustomerID: 1, Date: invoice.Date, Items: []models.SaleItemRequest{{ProductID: product.ID, Quantity: 1, UnitPrice: 500}}}
	require.NoError(t, (&SalesServiceV2{db: db}).applyPromotionsToDraftSale(db, &invoice, current))
	require.Equal(t, preview.TotalDiscountAmount, invoice.PromotionDiscountAmount)
}

package services

import (
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestApplyPromotionsToDraftSalePersistsExactFixedLineDiscount(t *testing.T) {
	db := openSalesPromotionApplicationTestDB(t)
	product := createSalesPromotionApplicationProduct(t, db, "PROMO-LINE-6M")
	service := &SalesServiceV2{db: db}

	_, err := NewSalesPromotionService(db).CreatePromotion(models.SalesPromotionUpsertRequest{
		Code:          "FIXED-LINE-500K",
		Name:          "Fixed line discount",
		StartDate:     "2026-10-01",
		Scopes:        []string{models.SalesPromotionScopeProduct},
		ProductIDs:    []uint{product.ID},
		MinimumAmount: 5_000_000,
		DiscountType:  models.SalesPromotionDiscountFixed,
		DiscountValue: 500_000,
	}, 1)
	require.NoError(t, err)

	request := models.SaleCreateRequest{
		CustomerID:    1,
		Date:          salesPromotionApplicationDate(),
		PromotionCode: "FIXED-LINE-500K",
		Items: []models.SaleItemRequest{{
			ProductID: product.ID,
			Quantity:  1,
			UnitPrice: 6_000_000,
		}},
	}
	sale := &models.Sale{SaleItems: []models.SaleItem{{
		ProductID: product.ID,
		Quantity:  1,
		UnitPrice: 6_000_000,
		LineTotal: 6_000_000,
		Taxable:   false,
	}}}

	require.NoError(t, service.applyPromotionsToDraftSale(db, sale, request))
	applyCalculatedSalesAmounts(sale, sale.SaleItems)

	require.Equal(t, 8.33, sale.SaleItems[0].DiscountPercent)
	require.Equal(t, 500_000.0, sale.SaleItems[0].DiscountAmount)
	require.Equal(t, 5_500_000.0, sale.SaleItems[0].LineTotal)
	require.Equal(t, 5_500_000.0, sale.SaleItems[0].FinalAmount)
	require.Equal(t, 500_000.0, sale.PromotionDiscountAmount)
	require.Equal(t, 0.0, sale.PromotionHeaderDiscountAmount)
	require.Equal(t, 0.0, sale.DiscountAmount)
	require.Equal(t, 5_500_000.0, sale.TotalAmount)
}

func TestApplyPromotionsToDraftSalePersistsExactFixedAndCashbackHeaderDiscount(t *testing.T) {
	for _, testCase := range []struct {
		promotionType    string
		discountValue    float64
		expectedDiscount float64
		expectedPercent  float64
		expectedTaxable  float64
		expectedPPN      float64
		expectedTotal    float64
	}{
		{
			promotionType:    models.SalesPromotionDiscountFixed,
			discountValue:    500_000,
			expectedDiscount: 500_000,
			expectedPercent:  8.33,
			expectedTaxable:  5_500_000,
			expectedPPN:      605_000,
			expectedTotal:    6_105_000,
		},
		{
			promotionType:    models.SalesPromotionDiscountCashbackImmediate,
			discountValue:    500_000,
			expectedDiscount: 500_000,
			expectedPercent:  8.33,
			expectedTaxable:  5_500_000,
			expectedPPN:      605_000,
			expectedTotal:    6_105_000,
		},
		{
			promotionType:    models.SalesPromotionDiscountPercentage,
			discountValue:    10,
			expectedDiscount: 600_000,
			expectedPercent:  10,
			expectedTaxable:  5_400_000,
			expectedPPN:      594_000,
			expectedTotal:    5_994_000,
		},
	} {
		t.Run(testCase.promotionType, func(t *testing.T) {
			db := openSalesPromotionApplicationTestDB(t)
			product := createSalesPromotionApplicationProduct(t, db, "PROMO-HEADER-6M-"+testCase.promotionType)
			service := &SalesServiceV2{db: db}
			code := "HEADER-" + testCase.promotionType + "-DEMO"

			_, err := NewSalesPromotionService(db).CreatePromotion(models.SalesPromotionUpsertRequest{
				Code:          code,
				Name:          "Fixed header discount",
				StartDate:     "2026-10-01",
				Scopes:        []string{models.SalesPromotionScopeInvoice},
				DiscountType:  testCase.promotionType,
				DiscountValue: testCase.discountValue,
			}, 1)
			require.NoError(t, err)

			request := models.SaleCreateRequest{
				CustomerID:    1,
				Date:          salesPromotionApplicationDate(),
				PromotionCode: code,
				Items: []models.SaleItemRequest{{
					ProductID: product.ID,
					Quantity:  1,
					UnitPrice: 6_000_000,
				}},
			}
			sale := &models.Sale{
				PPNRate: 11,
				SaleItems: []models.SaleItem{{
					ProductID: product.ID,
					Quantity:  1,
					UnitPrice: 6_000_000,
					LineTotal: 6_000_000,
					Taxable:   true,
				}},
			}

			require.NoError(t, service.applyPromotionsToDraftSale(db, sale, request))
			applyCalculatedSalesAmounts(sale, sale.SaleItems)

			require.Equal(t, testCase.expectedDiscount, sale.PromotionHeaderDiscountAmount)
			require.Equal(t, testCase.expectedDiscount, sale.PromotionDiscountAmount)
			require.Equal(t, testCase.expectedDiscount, sale.DiscountAmount)
			require.Equal(t, testCase.expectedPercent, sale.DiscountPercent)
			require.Equal(t, testCase.expectedTaxable, sale.TaxableAmount)
			require.Equal(t, testCase.expectedPPN, sale.PPN)
			require.Equal(t, testCase.expectedTotal, sale.TotalAmount)
			require.Equal(t, testCase.expectedTotal, sale.SaleItems[0].FinalAmount)

			// The persisted amount, not the rounded display percentage, must also
			// survive a later calculation such as invoice creation.
			reloaded := &models.Sale{
				DiscountPercent:               sale.DiscountPercent,
				DiscountAmount:                sale.DiscountAmount,
				PromotionHeaderDiscountAmount: sale.PromotionHeaderDiscountAmount,
				PPNRate:                       sale.PPNRate,
				SaleItems:                     sale.SaleItems,
			}
			applyCalculatedSalesAmounts(reloaded, reloaded.SaleItems)
			require.Equal(t, testCase.expectedDiscount, reloaded.DiscountAmount)
			require.Equal(t, testCase.expectedTotal, reloaded.TotalAmount)
		})
	}
}

func TestApplyPromotionsToDraftSaleCombinesManualAndFixedHeaderDiscountExactly(t *testing.T) {
	db := openSalesPromotionApplicationTestDB(t)
	product := createSalesPromotionApplicationProduct(t, db, "PROMO-HEADER-MANUAL")
	service := &SalesServiceV2{db: db}

	_, err := NewSalesPromotionService(db).CreatePromotion(models.SalesPromotionUpsertRequest{
		Code:          "HEADER-FIXED-MANUAL-500K",
		Name:          "Fixed header discount with manual discount",
		StartDate:     "2026-10-01",
		Scopes:        []string{models.SalesPromotionScopeInvoice},
		DiscountType:  models.SalesPromotionDiscountFixed,
		DiscountValue: 500_000,
	}, 1)
	require.NoError(t, err)

	request := models.SaleCreateRequest{
		CustomerID:    1,
		Date:          salesPromotionApplicationDate(),
		PromotionCode: "HEADER-FIXED-MANUAL-500K",
		Items: []models.SaleItemRequest{{
			ProductID: product.ID,
			Quantity:  1,
			UnitPrice: 6_000_000,
		}},
	}
	sale := &models.Sale{
		DiscountPercent: 10,
		SaleItems: []models.SaleItem{{
			ProductID: product.ID,
			Quantity:  1,
			UnitPrice: 6_000_000,
			LineTotal: 6_000_000,
			Taxable:   false,
		}},
	}

	require.NoError(t, service.applyPromotionsToDraftSale(db, sale, request))
	applyCalculatedSalesAmounts(sale, sale.SaleItems)

	require.Equal(t, 500_000.0, sale.PromotionHeaderDiscountAmount)
	require.Equal(t, 1_100_000.0, sale.DiscountAmount)
	require.Equal(t, 18.33, sale.DiscountPercent)
	require.Equal(t, 4_900_000.0, sale.TotalAmount)
}

func TestSalesPromotionUsesJakartaCalendarDateAtStartOfPromotion(t *testing.T) {
	db := openSalesPromotionApplicationTestDB(t)
	product := createSalesPromotionApplicationProduct(t, db, "PROMO-WIB-START")
	promotionService := NewSalesPromotionService(db)

	_, err := promotionService.CreatePromotion(models.SalesPromotionUpsertRequest{
		Code:          "WIB-START-DATE",
		Name:          "Promotion effective on its WIB start date",
		StartDate:     "2026-10-07",
		EndDate:       stringPtr("2026-10-07"),
		Scopes:        []string{models.SalesPromotionScopeProduct},
		ProductIDs:    []uint{product.ID},
		DiscountType:  models.SalesPromotionDiscountFixed,
		DiscountValue: 500_000,
	}, 1)
	require.NoError(t, err)

	jakarta := time.FixedZone("WIB", 7*60*60)
	request := models.SaleCreateRequest{
		CustomerID:    1,
		Date:          time.Date(2026, 10, 7, 5, 30, 0, 0, jakarta),
		PromotionCode: "WIB-START-DATE",
		Items: []models.SaleItemRequest{{
			ProductID: product.ID,
			Quantity:  1,
			UnitPrice: 6_000_000,
		}},
	}

	result, err := promotionService.EvaluateSaleCreateRequest(db, request)
	require.NoError(t, err)
	require.Equal(t, 500_000.0, result.LinePromotionDiscountAmount)

	promotions, err := promotionService.ListPromotions(models.SalesPromotionFilter{ActiveOn: &request.Date})
	require.NoError(t, err)
	require.Len(t, promotions, 1)
	require.Equal(t, "WIB-START-DATE", promotions[0].Code)
}

func stringPtr(value string) *string { return &value }

func openSalesPromotionApplicationTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(
		&models.Product{},
		&models.SalesPromotion{},
		&models.SalesPromotionScope{},
		&models.SalesPromotionTarget{},
		&models.SalesPromotionDiscountTier{},
	))
	return db
}

func createSalesPromotionApplicationProduct(t *testing.T, db *gorm.DB, code string) models.Product {
	t.Helper()
	product := models.Product{
		Code:     code,
		SKU:      code,
		Name:     code,
		Unit:     "pcs",
		IsActive: true,
	}
	require.NoError(t, db.Create(&product).Error)
	return product
}

func salesPromotionApplicationDate() time.Time {
	return time.Date(2026, 10, 7, 0, 0, 0, 0, time.UTC)
}

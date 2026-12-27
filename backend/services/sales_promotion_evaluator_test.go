package services

import (
	"testing"
	"time"

	"app-sistem-akuntansi/models"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestSalesPromotionEvaluatorEvaluatesCoreSalesPromotionRules(t *testing.T) {
	db := openSalesPromotionEvaluatorTestDB(t)
	product := models.Product{
		Code:     "SKU-5M-A",
		SKU:      "SKU-5M-A",
		Name:     "Model A Product",
		Model:    "MODEL-A",
		Unit:     "pcs",
		IsActive: true,
	}
	require.NoError(t, db.Create(&product).Error)

	transactionDate := time.Date(2026, 10, 7, 10, 0, 0, 0, time.UTC)
	periodStart := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)
	periodEnd := time.Date(2026, 10, 31, 23, 59, 59, 0, time.UTC)

	evaluator := NewSalesPromotionEvaluator(db)
	result, err := evaluator.Evaluate(nil, SalesPromotionEvaluationRequest{
		CustomerID:      42,
		TransactionDate: transactionDate,
		Items: []models.SaleItemRequest{
			{ProductID: product.ID, Quantity: 1, UnitPrice: 6_000_000},
			{ProductID: product.ID, Quantity: 1, UnitPrice: 6_000_000},
		},
		Rules: []SalesPromotionRule{
			{
				ID:                  1,
				Code:                "MODEL-TIER",
				Version:             2,
				Active:              true,
				Priority:            100,
				Stackable:           true,
				Scope:               SalesPromotionScopeLine,
				BenefitType:         SalesPromotionBenefitPercentage,
				PercentageSteps:     []float64{25, 10, 5},
				TargetProductModels: []string{"MODEL-A"},
			},
			{
				ID:                2,
				Code:              "SKU-OVER-5M",
				Active:            true,
				Priority:          90,
				Stackable:         true,
				Scope:             SalesPromotionScopeLine,
				BenefitType:       SalesPromotionBenefitFixedDiscount,
				FixedAmount:       500_000,
				TargetProductSKUs: []string{"SKU-5M-A"},
				MinimumLineAmount: 5_000_000,
				ThresholdBasis:    SalesPromotionThresholdGross,
			},
			{
				ID:                3,
				Code:              "CUSTOMER-PRODUCT-OCT",
				Active:            true,
				Priority:          80,
				Stackable:         true,
				Scope:             SalesPromotionScopeLine,
				BenefitType:       SalesPromotionBenefitPercentage,
				Percentage:        5,
				StartsAt:          &periodStart,
				EndsAt:            &periodEnd,
				TargetCustomerIDs: []uint{42},
				TargetProductIDs:  []uint{product.ID},
			},
			{
				ID:                   4,
				Code:                 "INVOICE-OVER-10M",
				Active:               true,
				Priority:             100,
				Stackable:            true,
				Scope:                SalesPromotionScopeHeader,
				BenefitType:          SalesPromotionBenefitPercentage,
				Percentage:           5,
				MinimumInvoiceAmount: 10_000_000,
				ThresholdBasis:       SalesPromotionThresholdGross,
			},
			{
				ID:          5,
				Code:        "CASHBACK-ON-INVOICE",
				Active:      true,
				Priority:    90,
				Stackable:   true,
				Scope:       SalesPromotionScopeHeader,
				BenefitType: SalesPromotionBenefitImmediateRebate,
				FixedAmount: 500_000,
			},
		},
	})
	require.NoError(t, err)

	require.InDelta(t, 12_000_000, result.GrossSubtotal, 0.01)
	require.InDelta(t, 5_639_750, result.LinePromotionDiscountAmount, 0.01)
	require.InDelta(t, 6_360_250, result.PostLinePromotionSubtotal, 0.01)
	require.InDelta(t, 818_012.50, result.HeaderPromotionDiscountAmount, 0.01)
	require.InDelta(t, 500_000, result.ImmediateRebateAmount, 0.01)
	require.InDelta(t, 6_457_762.50, result.TotalPromotionDiscountAmount, 0.01)
	require.InDelta(t, 5_542_237.50, result.NetBeforeTax, 0.01)

	require.Len(t, result.Lines, 2)
	for _, line := range result.Lines {
		require.InDelta(t, 2_819_875, line.PromotionDiscountAmount, 0.01)
		require.InDelta(t, 3_180_125, line.NetAmount, 0.01)
		require.Contains(t, line.PromotionText, "25 + 10 + 5")
		require.Len(t, line.Applications, 3)
		require.Equal(t, uint(1), line.Applications[0].PromotionID)
		require.Equal(t, 2, line.Applications[0].PromotionVersion)
	}
	require.Len(t, result.HeaderApplications, 2)
	require.Equal(t, "INVOICE-OVER-10M", result.HeaderApplications[0].PromotionCode)
	require.Equal(t, "CASHBACK-ON-INVOICE", result.HeaderApplications[1].PromotionCode)
}

func TestSalesPromotionEvaluatorSupportsNilRulesAndReturnsIntegrationFields(t *testing.T) {
	manualDiscount := 10.0
	evaluator := NewSalesPromotionEvaluator(nil)
	result, err := evaluator.EvaluateSaleCreateRequest(nil, models.SaleCreateRequest{
		CustomerID: 1,
		Items: []models.SaleItemRequest{{
			Quantity:       2,
			UnitPrice:      100,
			DiscountAmount: &manualDiscount,
		}},
	}, nil)
	require.NoError(t, err)
	require.InDelta(t, 200, result.GrossSubtotal, 0.01)
	require.InDelta(t, 10, result.ManualItemDiscountAmount, 0.01)
	require.InDelta(t, 0, result.LinePromotionDiscountAmount, 0.01)
	require.InDelta(t, 0, result.HeaderPromotionDiscountAmount, 0.01)
	require.InDelta(t, 190, result.NetBeforeTax, 0.01)
	require.Len(t, result.Lines, 1)
	require.InDelta(t, 5, result.Lines[0].EffectiveDiscountPercent, 0.01)
	require.InDelta(t, 0, result.Lines[0].AdditionalDiscountPercent, 0.01)
}

func openSalesPromotionEvaluatorTestDB(t *testing.T) *gorm.DB {
	t.Helper()

	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Skipf("sqlite test unavailable: %v", err)
	}
	require.NoError(t, db.AutoMigrate(&models.Product{}))
	return db
}

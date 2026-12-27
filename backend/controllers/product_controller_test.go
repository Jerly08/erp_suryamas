package controllers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"app-sistem-akuntansi/models"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGetProductsSearchMatchesSKUCaseInsensitively(t *testing.T) {
	gin.SetMode(gin.TestMode)

	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&models.Product{}))
	// GetProducts enriches the listing with backorder metrics. These minimal
	// tables keep this endpoint test focused on its search behavior.
	require.NoError(t, db.Exec(`CREATE TABLE sales (id INTEGER PRIMARY KEY, type TEXT, status TEXT, deleted_at DATETIME)`).Error)
	require.NoError(t, db.Exec(`CREATE TABLE sale_items (
		id INTEGER PRIMARY KEY,
		product_id INTEGER,
		sale_id INTEGER,
		backorder_quantity INTEGER,
		available_quantity INTEGER,
		fulfilled_quantity INTEGER,
		deleted_at DATETIME
	)`).Error)

	require.NoError(t, db.Create(&models.Product{
		Code:        "E2E-P-051913",
		SKU:         "SKU-051913",
		Name:        "Produk Demo Promo",
		Description: "Produk demonstrasi",
		Unit:        "pcs",
		IsActive:    true,
	}).Error)
	require.NoError(t, db.Create(&models.Product{
		Code:     "OTHER-PRODUCT",
		SKU:      "SKU-OTHER",
		Name:     "Produk Lain",
		Unit:     "pcs",
		IsActive: true,
	}).Error)

	controller := NewProductController(db, nil, nil)
	router := gin.New()
	router.GET("/products", controller.GetProducts)

	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/products?search=sku-051913", nil))

	require.Equal(t, http.StatusOK, recorder.Code)
	var response struct {
		Data []models.Product `json:"data"`
	}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))

	products := response.Data
	require.Len(t, products, 1)
	require.Equal(t, "E2E-P-051913", products[0].Code)
}

package controllers

import (
	"app-sistem-akuntansi/models"
	"app-sistem-akuntansi/services"
	"encoding/json"
	"fmt"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// Use a disposable schema copy. No transaction data from the source is required.
func TestManufacturingOverviewAndBOM(t *testing.T) {
	dsn := os.Getenv("MFG_TEST_DSN")
	if dsn == "" {
		t.Skip("requires mfg_sandbox")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	must(err)
	var name string
	must(db.Raw("select current_database()").Scan(&name).Error)
	if name != "mfg_sandbox" {
		t.Fatal("wrong database")
	}
	overview := ProductionController{DB: db}
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest("GET", "/manufacturing", nil)
	c.Set("role", "admin")
	overview.List(c)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	tx := db.Begin()
	must(tx.Error)
	defer tx.Rollback()
	must(tx.Exec(`INSERT INTO users(id,username,email,password) VALUES(801,'setmo','mo2@example.test','disabled');
 INSERT INTO products(id,name,code,unit,stock,cost_price,purchase_price,is_active,is_service,is_assembly) VALUES
 (801,'Material','MAT8','g',10000,12,12,true,false,false),(802,'Inner','SEMI8','pcs',0,0,0,true,false,true),(803,'Output','FIN8','pcs',0,0,0,true,false,true);
 INSERT INTO contacts(id,code,name,type) VALUES(801,'C801','Test','CUSTOMER');
 INSERT INTO sales(id,customer_id,user_id,code,type,status) VALUES(801,801,801,'SO801','ORDER','CONFIRMED')`).Error)
	must(services.ProductionClassify(tx, 802, "SEMI"))
	must(services.ProductionClassify(tx, 803, "FINISHED"))
	must(tx.Exec("INSERT INTO sale_items(sale_id,product_id,quantity) VALUES(801,803,2)").Error)
	post := func(handler gin.HandlerFunc, body any, id string) int {
		payload, err := json.Marshal(body)
		must(err)
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/", strings.NewReader(string(payload)))
		c.Set("user_id", uint(801))
		c.Params = gin.Params{{Key: "id", Value: id}}
		handler(c)
		if w.Code >= 500 {
			t.Fatal(w.Body.String())
		}
		return w.Code
	}
	bom := NewBOMController(tx)
	inner := models.BOMCreateRequest{Code: "B801", Name: "Inner", TargetProductID: 802, TargetQuantity: 1, Items: []models.BOMItemCreatePayload{{ComponentProductID: 801, RequirementQuantity: 25}}}
	outer := models.BOMCreateRequest{Code: "B802", Name: "Output", TargetProductID: 803, TargetQuantity: 1, Items: []models.BOMItemCreatePayload{{ComponentProductID: 802, RequirementQuantity: 2}}}
	if post(bom.CreateBOM, inner, "") >= 300 || post(bom.CreateBOM, outer, "") >= 300 {
		t.Fatal("nested BOM")
	}
	var b models.BOM
	must(tx.Where("code=?", "B802").First(&b).Error)
	if b.TotalCost != 600 {
		t.Fatalf("planned cost %v", b.TotalCost)
	}
	order := ProductionController{DB: tx}
	so := uint(801)
	req := models.ProductionRequest{BomID: b.ID, SaleID: &so, Quantity: 2, Date: time.Now().UTC().Format("2006-01-02"), RequestKey: uuid.NewString()}
	if post(order.Write("create"), req, "") != 409 {
		t.Fatal("order accepted without accounts")
	}
	must(tx.Exec("INSERT INTO settings(company_name) VALUES ('QA')").Error)
	must(services.NewSettingsService(tx).InitializeCOA(models.CompanyTypeManufacturing, 801))
	defer services.ClearSettingsCache()
	if post(order.Write("create"), req, "") != 200 {
		t.Fatal("create order")
	}
	req.RequestKey = uuid.NewString()
	if post(order.Write("create"), req, "") != 409 {
		t.Fatal("excess order accepted")
	}
	outer.Items[0].RequirementQuantity = 3
	if post(bom.UpdateBOM, outer, fmt.Sprint(b.ID)) >= 300 {
		t.Fatal("revision")
	}
	must(tx.First(&b, b.ID).Error)
	var o models.ProductionOrder
	must(tx.Preload("Lines").Where("sale_id=801").First(&o).Error)
	if o.Revision != 1 || o.Lines[0].Required != 4 || b.Revision != 2 {
		t.Fatalf("snapshot order %+v version %d", o, b.Revision)
	}
	var target models.Product
	must(tx.First(&target, 802).Error)
	inner.Items[0].ComponentProductID = 803
	if validateProductionBOM(tx, target, inner) == nil {
		t.Fatal("cycle accepted")
	}
}

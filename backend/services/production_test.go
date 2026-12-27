package services

import (
	"app-sistem-akuntansi/models"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"os"
	"testing"
	"time"
)

func TestProductionUnits(t *testing.T) {
	for _, v := range []struct {
		raw, from, to string
		want          int
	}{{"1.25", "kg", "g", 1250}, {"0.5", "L", "ml", 500}, {"0.1", "m", "cm", 10}, {"0.2", "pcs", "pcs", 0}, {"1", "kg", "ml", 0}, {"0", "g", "g", 0}} {
		n, err := productionQty(decimal.RequireFromString(v.raw), v.from, v.to)
		if n != v.want || (err != nil) != (v.want == 0) {
			t.Fatalf("%v: %d %v", v, n, err)
		}
	}
}
func TestProductionLedger(t *testing.T) {
	dsn := os.Getenv("MFG_TEST_DSN")
	if dsn == "" {
		t.Skip("requires disposable mfg_sandbox with migrations")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	must(err)
	tx := db.Begin()
	must(tx.Error)
	defer tx.Rollback()
	var name string
	must(tx.Raw("select current_database()").Scan(&name).Error)
	if name != "mfg_sandbox" {
		t.Fatal("wrong test db")
	}
	must(tx.Exec(`INSERT INTO users(id,username,email,password) VALUES (901,'testmo','mo@example.test','disabled');
 INSERT INTO accounts(code,name,type,is_header,is_active) VALUES('1103','Inventory','ASSET',true,true),('1103-001','Raw','ASSET',false,true),('2100','Current','LIABILITY',true,true);
 INSERT INTO products(id,name,code,unit,stock,cost_price,is_active,is_service,is_assembly) VALUES (901,'Material','MAT','g',2500,10,true,false,false),(902,'Assembly','FIN','pcs',0,0,true,false,true);
 INSERT INTO boms(id,name,code,target_product_id,target_quantity,total_cost) VALUES(901,'Assembly','BOM901',902,2,12500);
 INSERT INTO bom_items(bom_id,component_product_id,requirement_quantity,base_unit,unit_price) VALUES(901,901,1250,'g',10)`).Error)
	must(ProductionClassify(tx, 902, "FINISHED"))
	r := models.ProductionRequest{BomID: 901, Quantity: 2, Date: time.Now().UTC().Format("2006-01-02"), RequestKey: uuid.NewString()}
	id, err := CreateProduction(tx, r, 901)
	must(err)
	apply := func(action string, v int) error {
		r.Version = v
		return tx.Transaction(func(tr *gorm.DB) error { return ProcessProduction(tr, id, action, r, 901) })
	}
	must(apply("reserve", 1))
	if apply("reserve", 1) == nil {
		t.Fatal("duplicate reservation")
	}
	r.RequestKey = uuid.NewString()
	other, err := CreateProduction(tx, r, 901)
	must(err)
	id, other = other, id
	if apply("reserve", 1) == nil {
		t.Fatal("stock double booked")
	}
	must(apply("request", 1))
	must(apply("cancel", 2))
	id = other
	r.Quantity = 1
	r.Labor = decimal.NewFromInt(500)
	r.Overhead = decimal.NewFromInt(100)
	r.Inputs = []models.ProductionInput{{ProductID: 901, Quantity: decimal.RequireFromString("1.25"), Unit: "kg"}}
	must(apply("issue", 2))
	if apply("issue", 2) == nil || apply("cancel", 3) == nil {
		t.Fatal("replay or cancel after issue")
	}
	must(apply("issue", 3))
	must(apply("receive", 4))
	var o models.ProductionOrder
	must(tx.First(&o, id).Error)
	if !o.WIP().Equal(decimal.NewFromInt(13100)) {
		t.Fatalf("wrong partial WIP %+v", o)
	}
	must(apply("receive", 5))
	var p, m models.Product
	must(tx.First(&p, 902).Error)
	must(tx.First(&m, 901).Error)
	if p.Stock != 2 || p.ProductionValue != 26200 || p.CostPrice != 13100 || m.Stock != 0 || m.ReservedProduction != 0 {
		t.Fatalf("invalid stock %+v %+v", p, m)
	}
	must(tx.Preload("Events").First(&o, id).Error)
	if o.Status != "COMPLETED" || !o.WIP().IsZero() || len(o.Events) != 6 {
		t.Fatalf("invalid order %+v", o)
	}
	var n int64
	must(tx.Raw(`select count(*) from production_events e join unified_journal_ledger j on j.id=e.journal_id where e.order_id=? and j.status='POSTED' and e.amount>0`, id).Scan(&n).Error)
	if n != 4 {
		t.Fatal("unposted journals", n)
	}

	// Reverse partial receipts and issues in LIFO order, then restore the fixture.
	must(tx.SavePoint("before_undo").Error)
	if apply("reverse", 6) == nil {
		t.Fatal("missing reason")
	}
	r.Note = "Cost correction"
	must(apply("reverse", 6))
	if apply("reverse", 6) == nil {
		t.Fatal("duplicate reversal")
	}
	must(apply("reverse", 7))
	must(apply("reverse", 8))
	must(apply("reverse", 9))
	must(tx.First(&m, 901).Error)
	must(tx.First(&p, 902).Error)
	must(tx.First(&o, id).Error)
	if m.Stock != 2500 || m.ReservedProduction != 2500 || p.Stock != 0 || o.Status != "RESERVED" || !o.WIP().IsZero() {
		t.Fatal("incorrect reversal", m.Stock, m.ReservedProduction, p.Stock, o.Status, o.WIP())
	}
	must(tx.RollbackTo("before_undo").Error)
	must(tx.First(&p, 902).Error)
	// Verify invoice COGS and credit note restoration against the original ledger.
	must(tx.Exec(`INSERT INTO accounts(code,name,type,is_header,is_active) VALUES('1102-001','Piutang Usaha','ASSET',false,true),('4101-001','Sales','REVENUE',false,true),('5101','HPP','EXPENSE',false,true),('2103-009','Clearing','LIABILITY',false,true);
 INSERT INTO settings(company_name,company_type) VALUES ('QA','TRADING');
 INSERT INTO contacts(id,code,name,type) VALUES(901,'C901','Test','CUSTOMER');
 INSERT INTO sales(id,customer_id,user_id,code,type,status,date,due_date,payment_method_type,invoice_number,subtotal,total_amount,outstanding_amount,net_before_tax) VALUES(901,901,901,'QA901','INVOICE','INVOICED',current_date,current_date,'CREDIT','INV901',20000,20000,20000,20000);
 INSERT INTO sale_items(id,sale_id,product_id,product_name,quantity,unit_price,line_total,final_amount,estimated_unit_cost,actual_cogs_amount,available_quantity,fulfilled_quantity) VALUES(901,901,902,'Assembly',1,20000,20000,20000,13100,13100,1,1)`).Error)
	var sale models.Sale
	must(tx.Preload("SaleItems.Product").First(&sale, 901).Error)
	ss := NewSettingsService(tx)
	settingsCacheMutex.Lock()
	settingsCache = nil
	settingsCacheMutex.Unlock()
	defer func() { settingsCacheMutex.Lock(); settingsCache = nil; settingsCacheMutex.Unlock() }()
	svc := NewSalesJournalServiceSSOT(tx, NewCOAService(tx), ss)
	must(svc.CreateSalesJournal(&sale, tx))
	must(changeProducedStock(tx, &p, -1, productionStockValue(&p, 1).Neg()))
	sales := NewSalesServiceV2(tx, nil, nil, svc, NewStockService(tx), nil, nil, ss, nil)
	_, err = sales.CreateSaleReturn(901, models.SaleReturnRequest{ReturnDate: time.Now().AddDate(0, 0, 1), Reason: "QA", ReturnItems: []models.SaleReturnItemRequest{{SaleItemID: 901, Quantity: 1}}}, 901)
	must(err)
	must(tx.First(&p, 902).Error)
	if p.Stock != 2 || p.ProductionValue != 26200 {
		t.Fatal("credit note valuation", p.Stock, p.ProductionValue)
	}
}

package services

import (
	"app-sistem-akuntansi/models"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"os"
	"testing"
	"time"
)

func TestDocumentDayAndReturnRounding(t *testing.T) {
	date := time.Date(2026, 10, 31, 17, 1, 0, 0, time.UTC)
	require.Equal(t, "2026-11-01", documentDay(date).Format("2006-01-02"))
	total := decimal.NewFromInt(100)
	sum := decimal.Zero
	for i := 0; i < 3; i++ {
		sum = sum.Add(returnShare(total, 3, i, 1))
	}
	require.True(t, total.Equal(sum))
	require.Equal(t, "-11", vatSigned("INPUT", "ASSET", decimal.NewFromInt(-11)).String())
	require.Equal(t, "-11", vatSigned("INPUT", "LIABILITY", decimal.NewFromInt(11)).String())
}
func TestSupplierReturnLedger(t *testing.T) {
	dsn := os.Getenv("MFG_TEST_DSN")
	if dsn == "" {
		t.Skip("requires disposable mfg_sandbox with migrations")
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	tx := db.Begin()
	defer tx.Rollback()
	var name string
	require.NoError(t, tx.Raw("select current_database()").Scan(&name).Error)
	require.Equal(t, "mfg_sandbox", name)
	require.NoError(t, tx.Exec(`INSERT INTO users(id,username,email,password) VALUES(901,'testret','ret@example.test','disabled');
 INSERT INTO accounts(id,code,name,type,is_header,is_active,balance) VALUES(901,'1103-001','Raw','ASSET',false,true,40000),(902,'1105-005','PPN MASUKAN','ASSET',false,true,4400),(903,'2101-001','Utang','LIABILITY',false,true,44400),(904,'1104-001','Uang muka','ASSET',false,true,0);
 INSERT INTO products(id,name,code,unit,stock,cost_price,is_active,is_service,is_assembly) VALUES(901,'Test','TEST','pcs',4,10000,true,false,false);
 INSERT INTO contacts(id,code,name,type) VALUES(901,'V901','Test','VENDOR');
 INSERT INTO purchases(id,user_id,vendor_id,date,code,status,payment_method,credit_account_id,total_amount,ppn_amount,outstanding_amount) VALUES(901,901,901,'2026-01-01','PO901','APPROVED','CREDIT',903,44400,4400,44400);
 INSERT INTO purchase_items(id,purchase_id,product_id,quantity,unit_price,total_price) VALUES(901,901,901,4,10000,40000);
 INSERT INTO purchase_payment_terms(purchase_id,amount,due_date,sequence) VALUES(901,44400,'2026-03-01',1);
 INSERT INTO purchase_receipts(id,purchase_id,receipt_number,received_date,received_by,status) VALUES(901,901,'GR901','2026-01-03',901,'PARTIAL');
 INSERT INTO purchase_receipt_items(receipt_id,purchase_item_id,quantity_received) VALUES(901,901,3);
 INSERT INTO unified_journal_ledger(id,source_id,source_type,entry_number,status,entry_date,description,created_by,total_debit,total_credit) VALUES(901,901,'PURCHASE','PO901','DRAFT','2026-01-01','PO901',901,44400,44400);
 INSERT INTO unified_journal_lines(journal_id,account_id,line_number,debit_amount,credit_amount) VALUES(901,901,1,40000,0),(901,902,2,4400,0),(901,903,3,0,44400);
 UPDATE unified_journal_ledger SET status='POSTED' WHERE id=901;`).Error)
	var ret *models.PurchaseReturn
	req := models.ReturnRequest{ItemID: 901, Date: "2026-01-05", Quantity: 4, Reason: "QA", RequestKey: uuid.NewString()}
	submit := func() error {
		return tx.Transaction(func(q *gorm.DB) error { var e error; ret, e = PostPurchaseReturn(q, 901, 901, req); return e })
	}
	require.ErrorContains(t, submit(), "RETURN_LIMIT")
	req.Quantity = 2
	require.NoError(t, submit())
	require.Equal(t, "22200", ret.Payable.String())
	require.Equal(t, "2200", ret.VAT.String())
	require.ErrorContains(t, submit(), "DUPLICATE_RETURN")
	var po models.Purchase
	require.NoError(t, tx.Preload("PaymentTerms").First(&po, 901).Error)
	require.Equal(t, 22200.0, po.OutstandingAmount)
	require.Equal(t, 22200.0, po.PaymentTerms[0].Amount)
	require.NoError(t, tx.Model(&po).Updates(map[string]any{"paid_amount": 22200, "outstanding_amount": 0}).Error)
	req.RequestKey = uuid.NewString()
	req.Quantity = 1
	require.NoError(t, submit())
	require.Equal(t, "11100", ret.Advance.String())
	var p models.Product
	require.NoError(t, tx.First(&p, 901).Error)
	require.Equal(t, 1, p.Stock)
	code, e := PaymentNumber(tx, "CUSTOMER", time.Date(2026, 10, 31, 17, 1, 0, 0, time.UTC))
	require.NoError(t, e)
	require.Equal(t, "RCV-2026/11-0001", code)
}

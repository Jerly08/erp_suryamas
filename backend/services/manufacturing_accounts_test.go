package services

import (
	"app-sistem-akuntansi/database"
	"app-sistem-akuntansi/models"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"os"
	"testing"
)

func TestProductionAccountMapping(t *testing.T) {
	dsn := os.Getenv("MFG_TEST_DSN")
	if dsn == "" {
		t.Skip("requires mfg_sandbox")
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	tx := db.Begin()
	defer tx.Rollback()
	defer ClearSettingsCache()
	var name string
	require.NoError(t, tx.Raw("select current_database()").Scan(&name).Error)
	require.Equal(t, "mfg_sandbox", name)
	require.NoError(t, tx.Exec(`INSERT INTO users(id,username,email,password) VALUES(991,'coa','coa@example.test','disabled');
 INSERT INTO settings(company_name) VALUES ('QA');
 INSERT INTO accounts(code,name,type,category,is_header,is_active) VALUES ('2181','Conflict','ASSET','CURRENT_ASSET',false,true);`).Error)
	service := NewSettingsService(tx)
	require.Error(t, service.InitializeCOA("MANUFACTURING", 991))
	var cfg models.Settings
	require.NoError(t, tx.First(&cfg).Error)
	require.Empty(t, cfg.CompanyType)
	require.NoError(t, tx.Exec("DELETE FROM accounts WHERE code='2181'").Error)
	require.NoError(t, service.InitializeCOA("MANUFACTURING", 991))
	require.Error(t, service.InitializeCOA("SERVICE", 991))
	require.Error(t, service.UpdateSettings(map[string]any{"company_type": "SERVICE"}, 991))
	chart, err := ReadManufacturingChart(tx, true)
	require.NoError(t, err)
	require.True(t, chart.Ready)
	initial := chart.IDs
	req := UpdateManufacturingChart{IDs: initial, Previous: initial}
	for _, bad := range []uint{0, initial.Raw, initial.Labor, 999999} {
		req.IDs.WIP = bad
		require.ErrorContains(t, SaveManufacturingChart(tx, 991, req), "COA_INVALID")
	}
	a := models.Account{Code: "1103-987", Name: "Custom WIP", Type: "ASSET", Category: "CURRENT_ASSET", IsActive: true}
	require.NoError(t, tx.Create(&a).Error)
	req.IDs.WIP = a.ID
	require.NoError(t, SaveManufacturingChart(tx, 991, req))
	require.ErrorContains(t, SaveManufacturingChart(tx, 991, req), "COA_STALE")
	require.NoError(t, database.SeedAccountsImproved(tx))
	require.NoError(t, EnsureManufacturingAccounts(tx, 991))
	saved, err := productionMapping(tx)
	require.NoError(t, err)
	require.Equal(t, req.IDs, saved)
	// The shared tax settings must not undo a custom mapping.
	svc := &TaxAccountService{db: tx}
	active, err := activeChart(tx, "")
	require.NoError(t, err)
	_, err = svc.UpdateSettings(active.ID, &models.TaxAccountSettingsUpdateRequest{InventoryAccountID: &a.ID}, 991)
	require.Error(t, err)
	require.NoError(t, tx.SavePoint("stock_roles").Error)
	raw := models.Account{Code: "1103-985", Name: "Material", Type: "ASSET", Category: "CURRENT_ASSET", IsActive: true}
	cogs := models.Account{Code: "5110", Name: "Product COGS", Type: "EXPENSE", Category: "COST_OF_GOODS_SOLD", IsActive: true}
	require.NoError(t, tx.Create(&raw).Error)
	require.NoError(t, tx.Create(&cogs).Error)
	other := saved
	other.Raw, other.COGS = raw.ID, cogs.ID
	require.NoError(t, SaveManufacturingChart(tx, 991, UpdateManufacturingChart{IDs: other, Previous: saved}))
	helper := &TaxAccountHelper{db: tx}
	inv, err := helper.GetInventoryAccount(tx)
	require.NoError(t, err)
	require.Equal(t, raw.ID, inv.ID)
	exp, err := helper.GetCOGSAccount(tx)
	require.NoError(t, err)
	require.Equal(t, cogs.ID, exp.ID)
	require.NoError(t, tx.Model(&raw).Update("is_active", false).Error)
	_, err = helper.GetInventoryAccount(tx)
	require.ErrorIs(t, err, errProductionChart)
	require.NoError(t, tx.RollbackTo("stock_roles").Error)
	require.NoError(t, tx.Model(&a).Update("balance", 1).Error)
	require.ErrorContains(t, SaveManufacturingChart(tx, 991, UpdateManufacturingChart{IDs: initial, Previous: saved}), "COA_BALANCE")
	require.NoError(t, tx.Model(&a).Update("is_active", false).Error)
	require.ErrorIs(t, validateProductionAccounts(tx), errProductionChart)
	var count int64
	require.NoError(t, tx.Model(&models.SettingsHistory{}).Where("field='manufacturing_accounts'").Count(&count).Error)
	require.EqualValues(t, 1, count)
}

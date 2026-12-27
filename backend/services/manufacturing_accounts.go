package services

import (
	"app-sistem-akuntansi/models"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strings"
)

// The inventory and COGS IDs are shared with purchases, sales and returns.
// The other four roles are specific to production.
type ManufacturingIDs struct {
	Raw      uint `json:"raw"`
	WIP      uint `json:"wip"`
	Finished uint `json:"finished"`
	Labor    uint `json:"labor"`
	Overhead uint `json:"overhead"`
	COGS     uint `json:"cogs"`
}
type manufacturingRole struct {
	key, column, code, kind, category string
	id                                *uint
}

func (m *ManufacturingIDs) roles() []manufacturingRole {
	return []manufacturingRole{
		{"raw", "inventory_account_id", "1103-001", "ASSET", "CURRENT_ASSET", &m.Raw},
		{"wip", "wip_account_id", "1103-102", "ASSET", "CURRENT_ASSET", &m.WIP},
		{"finished", "finished_account_id", "1103-103", "ASSET", "CURRENT_ASSET", &m.Finished},
		{"labor", "labor_accrual_account_id", "2181", "LIABILITY", "CURRENT_LIABILITY", &m.Labor},
		{"overhead", "overhead_accrual_account_id", "2182", "LIABILITY", "CURRENT_LIABILITY", &m.Overhead},
		{"cogs", "cogs_account_id", "5101", "EXPENSE", "COST_OF_GOODS_SOLD", &m.COGS},
	}
}
func mappedIDs(s *models.TaxAccountSettings) ManufacturingIDs {
	var ids ManufacturingIDs
	roles := ids.roles()
	for i, v := range []*uint{s.InventoryAccountID, s.WIPAccountID, s.FinishedAccountID, s.LaborAccrualAccountID, s.OverheadAccrualAccountID, s.COGSAccountID} {
		if v != nil {
			*roles[i].id = *v
		}
	}
	return ids
}

type COAOption struct {
	ID   uint   `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}
type ManufacturingChart struct {
	IDs     ManufacturingIDs       `json:"ids"`
	Options map[string][]COAOption `json:"options,omitempty"`
	Issues  map[string]string      `json:"issues"`
	Ready   bool                   `json:"ready"`
}

func (r manufacturingRole) accepts(a models.Account) bool {
	if !a.IsActive || a.IsHeader || a.Type != r.kind || a.Category != r.category || a.DeletedAt.Valid {
		return false
	}
	// Exclude unrelated current assets and liabilities, and reserve standard codes
	// for their original functions. Company-specific detail accounts are allowed.
	if a.Code == "1103-002" && a.Name == "PERSEDIAAN BARANG DALAM PROSES" {
		return r.key == "wip"
	}
	if a.Code == "1103-003" && a.Name == "PERSEDIAAN BARANG JADI" {
		return r.key == "finished"
	}
	for _, other := range (&ManufacturingIDs{}).roles() {
		if a.Code == other.code {
			return r.key == other.key
		}
	}
	switch r.kind {
	case "ASSET":
		return strings.HasPrefix(a.Code, "1103-")
	case "LIABILITY":
		return strings.HasPrefix(a.Code, "218") || (strings.HasPrefix(a.Code, "2103-") && a.Code != "2103-009")
	default:
		return true
	}
}
func activeChart(tx *gorm.DB, lock string) (models.TaxAccountSettings, error) {
	var s models.TaxAccountSettings
	q := tx.Where("is_active").Order("updated_at DESC,id DESC")
	if lock != "" {
		q = q.Clauses(clause.Locking{Strength: lock})
	}
	err := q.First(&s).Error
	return s, err
}

// Called inside onboarding and on startup after seeding. Never overwrite a
// saved mapping. A trading installation with existing orders keeps access.
func EnsureManufacturingAccounts(db *gorm.DB, actor uint) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var company models.Settings
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&company).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}
		if !ManufacturingEnabled(tx, company.CompanyType) {
			return nil
		}
		s, err := activeChart(tx, "UPDATE")
		fresh := errors.Is(err, gorm.ErrRecordNotFound)
		if fresh {
			defaults, e := (&TaxAccountService{db: tx}).buildDefaultTaxAccountSettings()
			if e != nil {
				return e
			}
			s = *defaults
			if actor != 0 {
				s.UpdatedBy = actor
			}
			if err := tx.Create(&s).Error; err != nil {
				return err
			}
		} else if err != nil {
			return err
		}
		ids := mappedIDs(&s)
		updates := map[string]any{}
		for _, r := range ids.roles() {
			if *r.id != 0 {
				continue
			}
			var a models.Account
			err := tx.Where("code=?", r.code).First(&a).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				continue
			}
			if err != nil {
				return err
			}
			if r.accepts(a) {
				updates[r.column] = a.ID
			}
		}
		if len(updates) == 0 {
			return nil
		}
		return tx.Model(&s).Updates(updates).Error
	})
}

func inspectChart(tx *gorm.DB, ids ManufacturingIDs, options bool, lock string) (ManufacturingChart, error) {
	out := ManufacturingChart{IDs: ids, Issues: map[string]string{}}
	var rows []models.Account
	var selected []uint
	for _, r := range ids.roles() {
		selected = append(selected, *r.id)
	}
	q := tx.Select("id,code,name,type,category,is_active,is_header,balance").Order("code")
	if options {
		out.Options = map[string][]COAOption{}
		q = q.Where("is_active AND NOT is_header")
	} else {
		q = q.Where("id IN ? OR code IN ?", selected, []string{"1103-002", "1103-003"})
	}
	if lock != "" {
		q = q.Clauses(clause.Locking{Strength: lock})
	}
	if err := q.Find(&rows).Error; err != nil {
		return out, err
	}
	seen := map[uint]string{}
	for _, r := range ids.roles() {
		id := *r.id
		out.Issues[r.key] = "invalid"
		if id == 0 {
			out.Issues[r.key] = "missing"
		}
		for _, a := range rows {
			if !r.accepts(a) {
				continue
			}
			if options {
				out.Options[r.key] = append(out.Options[r.key], COAOption{a.ID, a.Code, a.Name})
			}
			if a.ID == id {
				delete(out.Issues, r.key)
			}
		}
		if id != 0 {
			if other, ok := seen[id]; ok {
				out.Issues[r.key] = "duplicate"
				out.Issues[other] = "duplicate"
			}
			seen[id] = r.key
		}
	}
	for _, a := range rows {
		if !a.IsActive || a.Balance == 0 {
			continue
		}
		if a.Code == "1103-002" && a.Name == "PERSEDIAAN BARANG DALAM PROSES" && a.ID != ids.WIP {
			out.Issues["wip"] = "legacy"
		}
		if a.Code == "1103-003" && a.Name == "PERSEDIAAN BARANG JADI" && a.ID != ids.Finished {
			out.Issues["finished"] = "legacy"
		}
	}
	out.Ready = len(out.Issues) == 0
	return out, nil
}
func ReadManufacturingChart(tx *gorm.DB, options bool) (ManufacturingChart, error) {
	s, err := activeChart(tx, "")
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return ManufacturingChart{}, err
	}
	return inspectChart(tx, mappedIDs(&s), options, "")
}
func productionMapping(tx *gorm.DB) (ManufacturingIDs, error) {
	s, err := activeChart(tx, "SHARE")
	if err != nil {
		return ManufacturingIDs{}, errProductionChart
	}
	chart, err := inspectChart(tx, mappedIDs(&s), false, "SHARE")
	if err != nil {
		return ManufacturingIDs{}, err
	}
	if !chart.Ready {
		return ManufacturingIDs{}, errProductionChart
	}
	return chart.IDs, nil
}
func validateProductionAccounts(tx *gorm.DB) error { _, err := productionMapping(tx); return err }

type UpdateManufacturingChart struct {
	IDs      ManufacturingIDs `json:"ids"`
	Previous ManufacturingIDs `json:"previous"`
}

func SaveManufacturingChart(db *gorm.DB, actor uint, req UpdateManufacturingChart) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var company models.Settings
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&company).Error; err != nil {
			return err
		}
		if company.CompanyType != models.CompanyTypeManufacturing || actor == 0 {
			return errors.New("COA_COMPANY")
		}
		s, err := activeChart(tx, "UPDATE")
		if err != nil {
			return err
		}
		old := mappedIDs(&s)
		if req.Previous != old {
			return errors.New("COA_STALE")
		}
		chart, err := inspectChart(tx, req.IDs, false, "UPDATE")
		if err != nil {
			return err
		}
		if !chart.Ready {
			return errors.New("COA_INVALID")
		}
		if req.IDs == old {
			return nil
		}
		changes := map[string]any{"updated_by": actor}
		before := old.roles()
		for i, r := range req.IDs.roles() {
			original := *before[i].id
			if original == *r.id {
				continue
			}
			var occupied int64
			if err := tx.Unscoped().Model(&models.Account{}).Where("id IN ? AND balance<>0", []uint{original, *r.id}).Count(&occupied).Error; err != nil {
				return err
			}
			if occupied == 0 {
				// A stale cached zero must not allow a live ledger balance to be stranded.
				if err := tx.Raw(`SELECT count(*) FROM (
 SELECT l.account_id FROM unified_journal_lines l JOIN unified_journal_ledger j ON j.id=l.journal_id
 WHERE l.account_id IN ? AND j.status='POSTED' AND j.deleted_at IS NULL
 GROUP BY l.account_id HAVING sum(l.debit_amount-l.credit_amount)<>0) balances`, []uint{original, *r.id}).Scan(&occupied).Error; err != nil {
					return err
				}
			}
			if occupied > 0 {
				return errors.New("COA_BALANCE")
			}
			changes[r.column] = *r.id
		}
		if err := tx.Model(&s).Updates(changes).Error; err != nil {
			return err
		}
		prior, _ := json.Marshal(old)
		after, _ := json.Marshal(req.IDs)
		return tx.Create(&models.SettingsHistory{SettingsID: company.ID, Field: "manufacturing_accounts", OldValue: string(prior), NewValue: string(after), ChangedBy: actor, Action: "UPDATE"}).Error
	})
}

func hasProductionFields(s models.TaxAccountSettings) bool {
	return s.WIPAccountID != nil || s.FinishedAccountID != nil || s.LaborAccrualAccountID != nil || s.OverheadAccrualAccountID != nil
}
func (s *TaxAccountService) preserveProductionChart(next *models.TaxAccountSettings) error {
	current, err := activeChart(s.db, "UPDATE")
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	if !hasProductionFields(current) {
		return nil
	}
	if next.InventoryAccountID != nil && *next.InventoryAccountID != mappedIDs(&current).Raw || next.COGSAccountID != nil && *next.COGSAccountID != mappedIDs(&current).COGS {
		return errors.New("ubah pemetaan melalui COA Manufaktur")
	}
	if next.ID != 0 && mappedIDs(&current) != mappedIDs(next) {
		return errors.New("konfigurasi COA manufaktur tidak cocok")
	}
	next.InventoryAccountID = current.InventoryAccountID
	next.COGSAccountID = current.COGSAccountID
	next.WIPAccountID = current.WIPAccountID
	next.FinishedAccountID = current.FinishedAccountID
	next.LaborAccrualAccountID = current.LaborAccrualAccountID
	next.OverheadAccrualAccountID = current.OverheadAccrualAccountID
	return nil
}

func ManufacturingEnabled(db *gorm.DB, kind string) bool {
	if kind == models.CompanyTypeManufacturing {
		return true
	}
	if kind != models.CompanyTypeTrading {
		return false
	}
	var order []uint
	return db.Model(&models.ProductionOrder{}).Limit(1).Pluck("id", &order).Error == nil && len(order) > 0
}

var errProductionChart = errors.New("COA_PRODUCTION_INCOMPLETE")

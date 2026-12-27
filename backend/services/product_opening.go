package services

import (
	"app-sistem-akuntansi/models"
	"fmt"
	"time"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// CreateProductWithOpening keeps the master, stock card and posted opening in one transaction.
// A stock-free product or a service does not generate a journal.
func CreateProductWithOpening(db *gorm.DB, p *models.Product, actor uint) error {
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(p).Error; err != nil {
			return err
		}
		if p.Stock == 0 || p.IsService {
			return nil
		}
		if actor == 0 || p.Stock < 0 || p.IsAssembly {
			return fmt.Errorf("stok awal memerlukan pengguna aktif dan produk non-rakitan")
		}
		unit := decimal.NewFromFloat(p.CostPrice).Round(2)
		if !unit.IsPositive() {
			return fmt.Errorf("isi harga pokok untuk stok awal atau buat produk dengan stok nol")
		}
		inv, err := (&TaxAccountHelper{db: tx}).GetInventoryAccount(tx)
		if err != nil || !accountMatchesRole(inv, []string{models.AccountTypeAsset}) || inv.Code == productionWIP || inv.Code == productionFinished {
			return fmt.Errorf("akun persediaan bahan atau barang dagang tidak valid")
		}
		var equity models.Account
		if err := tx.Where("code = ? AND type = ? AND is_active AND NOT is_header", "3105", "EQUITY").First(&equity).Error; err != nil {
			return fmt.Errorf("akun ekuitas saldo awal 3105 tidak tersedia: %w", err)
		}
		amount := unit.Mul(decimal.NewFromInt(int64(p.Stock)))
		now := time.Now()
		label := "Saldo awal persediaan " + p.Code
		journal, err := NewUnifiedJournalService(tx).CreateJournalEntryWithTx(tx, &JournalEntryRequest{
			EntryDate: now, Reference: p.Code, Description: label, CreatedBy: uint64(actor),
			SourceType: "STOCK_OPENING", SourceID: uint64(p.ID), SystemGenerated: true, AutoPost: true,
			Lines: []JournalLineRequest{
				{AccountID: uint64(inv.ID), DebitAmount: amount, Description: label},
				{AccountID: uint64(equity.ID), CreditAmount: amount, Description: label},
			},
		})
		if err != nil {
			return fmt.Errorf("gagal membuat jurnal stok awal: %w", err)
		}
		if journal.Status != models.SSOTStatusPosted {
			return fmt.Errorf("jurnal stok awal belum terposting")
		}
		return tx.Create(&models.Inventory{
			ProductID: p.ID, ReferenceType: "OPENING", ReferenceID: uint(journal.ID),
			Type: "IN", Quantity: p.Stock, RemainingQty: p.Stock, UnitCost: unit.InexactFloat64(),
			TotalCost: amount.InexactFloat64(), TransactionDate: now, Notes: label,
		}).Error
	})
}

-- Raw material and COGS continue to use the shared inventory and COGS settings.
ALTER TABLE tax_account_settings
 ADD COLUMN IF NOT EXISTS wip_account_id bigint REFERENCES accounts(id) ON DELETE RESTRICT,
 ADD COLUMN IF NOT EXISTS finished_account_id bigint REFERENCES accounts(id) ON DELETE RESTRICT,
 ADD COLUMN IF NOT EXISTS labor_accrual_account_id bigint REFERENCES accounts(id) ON DELETE RESTRICT,
 ADD COLUMN IF NOT EXISTS overhead_accrual_account_id bigint REFERENCES accounts(id) ON DELETE RESTRICT;

-- Retire only unused original template accounts. Never move balances or journal lines.
UPDATE accounts a SET is_active=false,updated_at=now()
WHERE EXISTS (SELECT 1 FROM settings WHERE company_type='MANUFACTURING' AND deleted_at IS NULL)
 AND (a.code,a.name) IN (('1103-002','PERSEDIAAN BARANG DALAM PROSES'),('1103-003','PERSEDIAAN BARANG JADI'))
 AND a.type='ASSET' AND a.category='CURRENT_ASSET' AND NOT a.is_header
 AND a.is_active AND a.deleted_at IS NULL AND a.balance=0
 AND NOT EXISTS (SELECT 1 FROM unified_journal_lines WHERE account_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM journal_entries WHERE account_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM transactions WHERE account_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM accounts WHERE parent_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM tax_account_settings t WHERE a.id IN (t.inventory_account_id,t.purchase_input_vat_account_id,t.sales_receivable_account_id,t.sales_cash_account_id,t.sales_bank_account_id,t.purchase_cash_account_id,t.purchase_bank_account_id));

-- Leave historical material expense accounts untouched. An occupied 5101
-- requires explicit review in the manufacturing account screen.
UPDATE accounts a SET name='HARGA POKOK PENJUALAN PRODUK JADI',category='COST_OF_GOODS_SOLD',updated_at=now()
WHERE EXISTS (SELECT 1 FROM settings WHERE company_type='MANUFACTURING' AND deleted_at IS NULL)
 AND a.code='5101' AND a.name='BIAYA BAHAN BAKU' AND a.category='DIRECT_MATERIAL'
 AND a.type='EXPENSE' AND NOT a.is_header AND a.deleted_at IS NULL AND a.balance=0
 AND NOT EXISTS (SELECT 1 FROM unified_journal_lines WHERE account_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM journal_entries WHERE account_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM transactions WHERE account_id=a.id);

-- Run after the demo API has reloaded the manufacturing account template.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'erp_suryamas_demo'
     OR NOT EXISTS (SELECT 1 FROM settings WHERE company_type='MANUFACTURING')
     OR NOT EXISTS (SELECT 1 FROM tax_account_settings WHERE is_active)
     OR EXISTS (SELECT 1 FROM unified_journal_ledger)
     OR EXISTS (SELECT 1 FROM cash_banks) THEN
    RAISE EXCEPTION 'Requires the empty manufacturing presentation database';
  END IF;
END $$;
UPDATE accounts SET name='HARGA POKOK PENJUALAN PRODUK JADI',category='COST_OF_GOODS_SOLD'
 WHERE code='5101' AND NOT is_header AND balance=0;
UPDATE tax_account_settings SET
 inventory_account_id=(SELECT id FROM accounts WHERE code='1103-001' AND deleted_at IS NULL),
 cogs_account_id=(SELECT id FROM accounts WHERE code='5101' AND deleted_at IS NULL),
 sales_output_vat_account_id=(SELECT id FROM accounts WHERE code='2102-001' AND deleted_at IS NULL)
 WHERE is_active;
INSERT INTO cash_banks(code,name,type,account_id,bank_name,account_no,account_holder_name,currency,
 balance,book_balance_id_r,last_exchange_rate,is_active,is_restricted,is_holding_account,
 allow_direct_transactions,frozen_amount,user_id,created_at,updated_at)
SELECT 'BNK-001','Giro Operasional','BANK',id,'Bank Nusantara','0000000000',
 'PT Lentera Prima Nusantara','IDR',0,0,1,true,false,false,true,0,
 (SELECT id FROM users WHERE username='finance'),now(),now()
FROM accounts WHERE code='1101-003' AND deleted_at IS NULL;
COMMIT;

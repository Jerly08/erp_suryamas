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
-- The application initializes all six accounts, including inventory and COGS.
INSERT INTO cash_banks(code,name,type,account_id,bank_name,account_no,account_holder_name,currency,
 balance,book_balance_id_r,last_exchange_rate,is_active,is_restricted,is_holding_account,
 allow_direct_transactions,frozen_amount,user_id,created_at,updated_at)
SELECT 'BNK-001','Giro Operasional','BANK',id,'Bank Nusantara','0000000000',
 'PT Lentera Prima Nusantara','IDR',0,0,1,true,false,false,true,0,
 (SELECT id FROM users WHERE username='finance'),now(),now()
FROM accounts WHERE code='1101-003' AND deleted_at IS NULL;
COMMIT;

-- Migration: Fix Account Mapping for Tax and Revenue
-- Date: 2025-09-26
-- Purpose: Ensure proper account types for PPN and Revenue accounts

-- Preserve existing account names, classifications and activation choices.
-- Create missing accounts if they don't exist
INSERT INTO accounts (code, name, type, is_active, is_header, created_at, updated_at)
SELECT '2103', 'PPN Keluaran', 'LIABILITY', true, false, NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE code = '2103');

INSERT INTO accounts (code, name, type, is_active, is_header, created_at, updated_at)
SELECT '4101', 'Pendapatan Penjualan', 'REVENUE', true, false, NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE code = '4101');

-- The runner records the result in migration_logs.migration_name.

ALTER TABLE payments ADD COLUMN IF NOT EXISTS journal_entry_id BIGINT;
CREATE INDEX IF NOT EXISTS idx_payments_journal_entry_id ON payments(journal_entry_id);

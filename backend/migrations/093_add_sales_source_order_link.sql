-- Migration: Link invoices created from a Sales Order to their source document.
--
-- A Sales Order is an operational commitment, while an Invoice is the financial
-- document that posts journals, stock movements, and receivables.  Keeping the
-- link on the invoice prevents an order from being mutated into an invoice and
-- preserves both audit trails.

ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS source_order_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_sales_source_order_active
    ON sales (source_order_id)
    WHERE source_order_id IS NOT NULL AND deleted_at IS NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_sales_source_order'
    ) THEN
        ALTER TABLE sales
            ADD CONSTRAINT fk_sales_source_order
            FOREIGN KEY (source_order_id)
            REFERENCES sales(id)
            ON DELETE RESTRICT
            NOT VALID;
    END IF;
END $$;

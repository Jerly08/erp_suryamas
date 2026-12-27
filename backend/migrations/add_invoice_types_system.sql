-- PostgreSQL migration 037 owns the tables, constraints, and counters.
-- Keep this legacy filename idempotent without reseeding or resetting counters.
CREATE INDEX IF NOT EXISTS idx_invoice_types_is_active ON invoice_types(is_active);
CREATE INDEX IF NOT EXISTS idx_invoice_counters_year ON invoice_counters(year);
CREATE INDEX IF NOT EXISTS idx_sales_invoice_type_id ON sales(invoice_type_id);
CREATE INDEX IF NOT EXISTS idx_sales_date_status ON sales(date, status);
CREATE INDEX IF NOT EXISTS idx_sales_status_invoice_type ON sales(status, invoice_type_id);

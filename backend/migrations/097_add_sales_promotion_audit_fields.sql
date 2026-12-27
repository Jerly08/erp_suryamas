-- Persist the promotion result on the sale.  The rule itself remains in the
-- Sales Promotion module, while this snapshot keeps issued documents
-- explainable even when a campaign is later changed or deactivated.
DO $$
BEGIN
    IF to_regclass('public.sales') IS NOT NULL THEN
        ALTER TABLE public.sales
            ADD COLUMN IF NOT EXISTS promotion_code VARCHAR(50),
            ADD COLUMN IF NOT EXISTS promotion_summary TEXT,
            ADD COLUMN IF NOT EXISTS promotion_discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0;

        CREATE INDEX IF NOT EXISTS idx_sales_promotion_code
            ON public.sales (promotion_code)
            WHERE deleted_at IS NULL AND promotion_code IS NOT NULL;
    END IF;
END $$;

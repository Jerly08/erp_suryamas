-- Keep user-entered discounts separate from calculated sales-promotion
-- amounts. Draft sales can then be recalculated after an item/customer/date
-- change without treating a prior automatic promotion as a manual discount.
DO $$
BEGIN
    IF to_regclass('public.sales') IS NOT NULL THEN
        ALTER TABLE public.sales
            ADD COLUMN IF NOT EXISTS manual_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS promotion_selection_code VARCHAR(50);

        CREATE INDEX IF NOT EXISTS idx_sales_promotion_selection_code
            ON public.sales (promotion_selection_code)
            WHERE deleted_at IS NULL AND promotion_selection_code IS NOT NULL;
    END IF;

    IF to_regclass('public.sale_items') IS NOT NULL THEN
        ALTER TABLE public.sale_items
            ADD COLUMN IF NOT EXISTS manual_discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0;
    END IF;
END $$;

-- Keep the exact header-level promotion deduction (including immediate
-- cashback) separate from the legacy percentage display field. This avoids
-- losing a fixed nominal discount when the invoice base is not a round amount.
DO $$
BEGIN
    IF to_regclass('public.sales') IS NOT NULL THEN
        ALTER TABLE public.sales
            ADD COLUMN IF NOT EXISTS promotion_header_discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0;
    END IF;
END $$;

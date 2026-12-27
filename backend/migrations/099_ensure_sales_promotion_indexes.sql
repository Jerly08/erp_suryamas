-- 098 may have run before a legacy startup path created the promotion tables.
-- Re-assert the indexes after the models are included in the active startup
-- AutoMigrate path. All operations are idempotent.
DO $$
BEGIN
    IF to_regclass('public.sales_promotions') IS NOT NULL THEN
        CREATE UNIQUE INDEX IF NOT EXISTS ux_sales_promotions_active_code
            ON public.sales_promotions (UPPER(BTRIM(code)))
            WHERE deleted_at IS NULL AND BTRIM(code) <> '';
        CREATE INDEX IF NOT EXISTS idx_sales_promotions_active_period
            ON public.sales_promotions (is_active, start_date, end_date);
    END IF;

    IF to_regclass('public.sales_promotion_targets') IS NOT NULL THEN
        CREATE UNIQUE INDEX IF NOT EXISTS ux_sales_promotion_targets_active
            ON public.sales_promotion_targets (sales_promotion_id, target_type, target_id)
            WHERE deleted_at IS NULL;
    END IF;

    IF to_regclass('public.sales_promotion_scopes') IS NOT NULL THEN
        CREATE UNIQUE INDEX IF NOT EXISTS ux_sales_promotion_scopes_active
            ON public.sales_promotion_scopes (sales_promotion_id, scope)
            WHERE deleted_at IS NULL;
    END IF;

    IF to_regclass('public.sales_promotion_discount_tiers') IS NOT NULL THEN
        CREATE UNIQUE INDEX IF NOT EXISTS ux_sales_promotion_tiers_active_sequence
            ON public.sales_promotion_discount_tiers (sales_promotion_id, sequence)
            WHERE deleted_at IS NULL;
    END IF;
END $$;

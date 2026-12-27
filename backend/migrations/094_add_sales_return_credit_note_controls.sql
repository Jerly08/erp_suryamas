-- Sales return / credit-note controls.
--
-- A posted invoice must remain immutable.  This migration adds the narrow
-- audit fields and database guards used by the controlled credit-note flow;
-- it does not rewrite or delete historical sales data.

DO $$
BEGIN
    IF to_regclass('public.sale_returns') IS NOT NULL THEN
        ALTER TABLE public.sale_returns
            ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP WITH TIME ZONE,
            ADD COLUMN IF NOT EXISTS journal_entry_id BIGINT;

        CREATE INDEX IF NOT EXISTS idx_sale_returns_approved_at
            ON public.sale_returns (approved_at);
        CREATE INDEX IF NOT EXISTS idx_sale_returns_journal_entry_id
            ON public.sale_returns (journal_entry_id);
    END IF;
END $$;

-- 092 installed a status guard before CREDITED existed.  Replace it explicitly
-- so databases that have already run 092 accept the new invoice lifecycle
-- status.  The constraint remains NOT VALID to keep legacy data deployment
-- safe while enforcing all subsequent inserts and updates.
DO $$
BEGIN
    IF to_regclass('public.sales') IS NOT NULL THEN
        ALTER TABLE public.sales
            DROP CONSTRAINT IF EXISTS chk_sales_integrity_status;

        ALTER TABLE public.sales
            ADD CONSTRAINT chk_sales_integrity_status
            CHECK (
                COALESCE(status, '') IN (
                    'DRAFT', 'PENDING', 'CONFIRMED', 'INVOICED',
                    'OVERDUE', 'PAID', 'PARTIALLY_PAID', 'COMPLETED',
                    'CANCELLED', 'CREDITED'
                )
            ) NOT VALID;
    END IF;
END $$;

-- A return line must refer to one original invoice line only once.  Existing
-- installations may have historical duplicates, so create the index only when
-- it is safe and leave a diagnostic warning instead of blocking startup.
DO $$
BEGIN
    IF to_regclass('public.sale_return_items') IS NOT NULL
       AND to_regclass('public.ux_sale_return_items_active_return_sale_item') IS NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.sale_return_items
            WHERE deleted_at IS NULL
            GROUP BY sale_return_id, sale_item_id
            HAVING COUNT(*) > 1
        ) THEN
            EXECUTE $index$
                CREATE UNIQUE INDEX ux_sale_return_items_active_return_sale_item
                ON public.sale_return_items (sale_return_id, sale_item_id)
                WHERE deleted_at IS NULL
            $index$;
        ELSE
            RAISE WARNING
                'Skipping ux_sale_return_items_active_return_sale_item: duplicate legacy return lines require remediation';
        END IF;
    END IF;
END $$;

-- Credit-note and return identifiers are generated from the persisted return
-- ID.  Partial unique indexes preserve that audit identity without imposing a
-- cleanup project on old rows that may contain blanks or duplicates.
DO $$
BEGIN
    IF to_regclass('public.sale_returns') IS NOT NULL
       AND to_regclass('public.ux_sale_returns_active_credit_note_number') IS NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.sale_returns
            WHERE deleted_at IS NULL
              AND NULLIF(BTRIM(credit_note_number), '') IS NOT NULL
            GROUP BY credit_note_number
            HAVING COUNT(*) > 1
        ) THEN
            EXECUTE $index$
                CREATE UNIQUE INDEX ux_sale_returns_active_credit_note_number
                ON public.sale_returns (credit_note_number)
                WHERE deleted_at IS NULL
                  AND credit_note_number IS NOT NULL
                  AND BTRIM(credit_note_number) <> ''
            $index$;
        ELSE
            RAISE WARNING
                'Skipping ux_sale_returns_active_credit_note_number: duplicate legacy credit-note numbers require remediation';
        END IF;
    END IF;

    IF to_regclass('public.sale_returns') IS NOT NULL
       AND to_regclass('public.ux_sale_returns_active_return_number') IS NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.sale_returns
            WHERE deleted_at IS NULL
              AND NULLIF(BTRIM(return_number), '') IS NOT NULL
            GROUP BY return_number
            HAVING COUNT(*) > 1
        ) THEN
            EXECUTE $index$
                CREATE UNIQUE INDEX ux_sale_returns_active_return_number
                ON public.sale_returns (return_number)
                WHERE deleted_at IS NULL
                  AND return_number IS NOT NULL
                  AND BTRIM(return_number) <> ''
            $index$;
        ELSE
            RAISE WARNING
                'Skipping ux_sale_returns_active_return_number: duplicate legacy return numbers require remediation';
        END IF;
    END IF;
END $$;

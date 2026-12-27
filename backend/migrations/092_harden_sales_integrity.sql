-- Corrective migration for the sales constraints that were intentionally skipped
-- by the legacy 020/021 migrations.  The original migration mixed unsafe checks
-- (for example a time-dependent function in a CHECK constraint) with schema assumptions that
-- no longer match the application.  This replacement is deliberately additive.
--
-- CHECK and FOREIGN KEY constraints are NOT VALID so PostgreSQL does not scan or
-- reject historical rows during deployment.  PostgreSQL still enforces them for
-- every new INSERT and every UPDATE after this migration is installed.  Existing
-- data can be cleaned and each constraint validated separately in a maintenance
-- window later.

-- Sales header guards. Keep payment-balance and due-date rules in service code:
-- cancellation and settlement flows deliberately have different balance states.
DO $$
BEGIN
    IF to_regclass('public.sales') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.sales'::regclass
              AND conname = 'chk_sales_integrity_nonnegative'
        ) THEN
            ALTER TABLE public.sales
                ADD CONSTRAINT chk_sales_integrity_nonnegative
                CHECK (
                    COALESCE(total_amount, 0) >= 0
                    AND COALESCE(paid_amount, 0) >= 0
                    AND COALESCE(outstanding_amount, 0) >= 0
                    AND COALESCE(subtotal, 0) >= 0
                    AND COALESCE(discount_amount, 0) >= 0
                    AND COALESCE(taxable_amount, 0) >= 0
                    AND COALESCE(shipping_cost, 0) >= 0
                ) NOT VALID;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.sales'::regclass
              AND conname = 'chk_sales_integrity_rates'
        ) THEN
            ALTER TABLE public.sales
                ADD CONSTRAINT chk_sales_integrity_rates
                CHECK (
                    COALESCE(discount_percent, 0) BETWEEN 0 AND 100
                    AND COALESCE(ppn_percent, 0) BETWEEN 0 AND 100
                    AND COALESCE(p_ph_percent, 0) BETWEEN 0 AND 100
                    AND COALESCE(ppn_rate, 0) BETWEEN 0 AND 100
                    AND COALESCE(p_ph21_rate, 0) BETWEEN 0 AND 100
                    AND COALESCE(p_ph23_rate, 0) BETWEEN 0 AND 100
                    AND COALESCE(exchange_rate, 1) > 0
                ) NOT VALID;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.sales'::regclass
              AND conname = 'chk_sales_integrity_status'
        ) THEN
            ALTER TABLE public.sales
                ADD CONSTRAINT chk_sales_integrity_status
                CHECK (
                    COALESCE(status, '') IN (
                        'DRAFT', 'PENDING', 'CONFIRMED', 'INVOICED',
                        'OVERDUE', 'PAID', 'PARTIALLY_PAID', 'COMPLETED', 'CANCELLED'
                    )
                ) NOT VALID;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.sales'::regclass
              AND conname = 'chk_sales_integrity_type'
        ) THEN
            ALTER TABLE public.sales
                ADD CONSTRAINT chk_sales_integrity_type
                CHECK (COALESCE(type, '') IN ('QUOTATION', 'ORDER', 'INVOICE')) NOT VALID;
        END IF;
    END IF;
END $$;

-- Sale-item guards. These leave tax calculation and rounding to the server-side
-- pricing service while preventing impossible quantities, amounts, and discounts.
DO $$
BEGIN
    IF to_regclass('public.sale_items') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.sale_items'::regclass
              AND conname = 'chk_sale_items_integrity_values'
        ) THEN
            ALTER TABLE public.sale_items
                ADD CONSTRAINT chk_sale_items_integrity_values
                CHECK (
                    quantity > 0
                    AND COALESCE(unit_price, 0) >= 0
                    AND COALESCE(discount_amount, 0) >= 0
                    AND COALESCE(line_total, 0) >= 0
                    AND COALESCE(final_amount, 0) >= 0
                ) NOT VALID;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.sale_items'::regclass
              AND conname = 'chk_sale_items_integrity_discount'
        ) THEN
            ALTER TABLE public.sale_items
                ADD CONSTRAINT chk_sale_items_integrity_discount
                CHECK (
                    COALESCE(discount_percent, 0) BETWEEN 0 AND 100
                    AND COALESCE(discount_amount, 0)
                        <= (quantity * COALESCE(unit_price, 0)) + 0.01
                ) NOT VALID;
        END IF;
    END IF;
END $$;

-- Receipt guards. The migration intentionally does not use a time-dependent
-- CHECK constraint: PostgreSQL requires CHECK expressions to be immutable.
DO $$
BEGIN
    IF to_regclass('public.sale_payments') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.sale_payments'::regclass
              AND conname = 'chk_sale_payments_integrity_values'
        ) THEN
            ALTER TABLE public.sale_payments
                ADD CONSTRAINT chk_sale_payments_integrity_values
                CHECK (
                    amount > 0
                    AND exchange_rate > 0
                    AND COALESCE(native_amount, 0) >= 0
                    AND COALESCE(book_amount_id_r, 0) >= 0
                ) NOT VALID;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.sale_payments'::regclass
              AND conname = 'chk_sale_payments_integrity_status'
        ) THEN
            ALTER TABLE public.sale_payments
                ADD CONSTRAINT chk_sale_payments_integrity_status
                CHECK (COALESCE(status, '') IN ('COMPLETED', 'PENDING', 'CANCELLED')) NOT VALID;
        END IF;
    END IF;
END $$;

-- A duplicated non-empty invoice number is always unsafe. Create the index only
-- after checking legacy rows, so a historical duplicate does not block startup.
DO $$
BEGIN
    IF to_regclass('public.sales') IS NOT NULL
       AND to_regclass('public.ux_sales_active_invoice_number_integrity') IS NULL
       AND to_regclass('public.idx_sales_invoice_number_unique') IS NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.sales
            WHERE deleted_at IS NULL
              AND NULLIF(btrim(invoice_number), '') IS NOT NULL
            GROUP BY invoice_number
            HAVING COUNT(*) > 1
        ) THEN
            EXECUTE $index$
                CREATE UNIQUE INDEX ux_sales_active_invoice_number_integrity
                ON public.sales (invoice_number)
                WHERE deleted_at IS NULL
                  AND invoice_number IS NOT NULL
                  AND btrim(invoice_number) <> ''
            $index$;
        ELSE
            RAISE WARNING
                'Skipping ux_sales_active_invoice_number_integrity: duplicate active invoice numbers require remediation';
        END IF;
    END IF;
END $$;

-- Referential integrity uses RESTRICT rather than CASCADE. A hard delete must
-- be explicit and child records must be handled first, preserving the financial
-- audit trail. NOT VALID keeps legacy orphaned rows from blocking deployment.
DO $$
BEGIN
    IF to_regclass('public.sales') IS NOT NULL AND to_regclass('public.contacts') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conrelid = 'public.sales'::regclass
              AND confrelid = 'public.contacts'::regclass
              AND contype = 'f'
              AND conkey = ARRAY[
                    (SELECT attnum::smallint FROM pg_attribute
                     WHERE attrelid = 'public.sales'::regclass AND attname = 'customer_id')
                  ]::smallint[]
       ) THEN
        ALTER TABLE public.sales
            ADD CONSTRAINT fk_sales_integrity_customer
            FOREIGN KEY (customer_id) REFERENCES public.contacts(id)
            ON DELETE RESTRICT NOT VALID;
    END IF;

    IF to_regclass('public.sales') IS NOT NULL AND to_regclass('public.users') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conrelid = 'public.sales'::regclass
              AND confrelid = 'public.users'::regclass
              AND contype = 'f'
              AND conkey = ARRAY[
                    (SELECT attnum::smallint FROM pg_attribute
                     WHERE attrelid = 'public.sales'::regclass AND attname = 'user_id')
                  ]::smallint[]
       ) THEN
        ALTER TABLE public.sales
            ADD CONSTRAINT fk_sales_integrity_user
            FOREIGN KEY (user_id) REFERENCES public.users(id)
            ON DELETE RESTRICT NOT VALID;
    END IF;

    IF to_regclass('public.sales') IS NOT NULL AND to_regclass('public.contacts') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conrelid = 'public.sales'::regclass
              AND confrelid = 'public.contacts'::regclass
              AND contype = 'f'
              AND conkey = ARRAY[
                    (SELECT attnum::smallint FROM pg_attribute
                     WHERE attrelid = 'public.sales'::regclass AND attname = 'sales_person_id')
                  ]::smallint[]
       ) THEN
        ALTER TABLE public.sales
            ADD CONSTRAINT fk_sales_integrity_sales_person
            FOREIGN KEY (sales_person_id) REFERENCES public.contacts(id)
            ON DELETE SET NULL NOT VALID;
    END IF;

    IF to_regclass('public.sale_items') IS NOT NULL AND to_regclass('public.sales') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conrelid = 'public.sale_items'::regclass
              AND confrelid = 'public.sales'::regclass
              AND contype = 'f'
              AND conkey = ARRAY[
                    (SELECT attnum::smallint FROM pg_attribute
                     WHERE attrelid = 'public.sale_items'::regclass AND attname = 'sale_id')
                  ]::smallint[]
       ) THEN
        ALTER TABLE public.sale_items
            ADD CONSTRAINT fk_sale_items_integrity_sale
            FOREIGN KEY (sale_id) REFERENCES public.sales(id)
            ON DELETE RESTRICT NOT VALID;
    END IF;

    IF to_regclass('public.sale_items') IS NOT NULL AND to_regclass('public.products') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conrelid = 'public.sale_items'::regclass
              AND confrelid = 'public.products'::regclass
              AND contype = 'f'
              AND conkey = ARRAY[
                    (SELECT attnum::smallint FROM pg_attribute
                     WHERE attrelid = 'public.sale_items'::regclass AND attname = 'product_id')
                  ]::smallint[]
       ) THEN
        ALTER TABLE public.sale_items
            ADD CONSTRAINT fk_sale_items_integrity_product
            FOREIGN KEY (product_id) REFERENCES public.products(id)
            ON DELETE RESTRICT NOT VALID;
    END IF;

    IF to_regclass('public.sale_payments') IS NOT NULL AND to_regclass('public.sales') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conrelid = 'public.sale_payments'::regclass
              AND confrelid = 'public.sales'::regclass
              AND contype = 'f'
              AND conkey = ARRAY[
                    (SELECT attnum::smallint FROM pg_attribute
                     WHERE attrelid = 'public.sale_payments'::regclass AND attname = 'sale_id')
                  ]::smallint[]
       ) THEN
        ALTER TABLE public.sale_payments
            ADD CONSTRAINT fk_sale_payments_integrity_sale
            FOREIGN KEY (sale_id) REFERENCES public.sales(id)
            ON DELETE RESTRICT NOT VALID;
    END IF;

    IF to_regclass('public.sale_payments') IS NOT NULL AND to_regclass('public.users') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conrelid = 'public.sale_payments'::regclass
              AND confrelid = 'public.users'::regclass
              AND contype = 'f'
              AND conkey = ARRAY[
                    (SELECT attnum::smallint FROM pg_attribute
                     WHERE attrelid = 'public.sale_payments'::regclass AND attname = 'user_id')
                  ]::smallint[]
       ) THEN
        ALTER TABLE public.sale_payments
            ADD CONSTRAINT fk_sale_payments_integrity_user
            FOREIGN KEY (user_id) REFERENCES public.users(id)
            ON DELETE RESTRICT NOT VALID;
    END IF;
END $$;

-- A non-empty bank/receipt reference is the idempotency key for one invoice.
-- The service locks the sale row before checking this index; the index remains
-- the final PostgreSQL safeguard for any concurrent or future write path.
--
-- Historical duplicate references are not silently changed by a migration.
-- Instead, skip the index and raise a warning so the records can be reconciled
-- with their existing journals before enforcing the stronger guarantee.
DO $$
BEGIN
    IF to_regclass('public.sale_payments') IS NULL THEN
        RAISE WARNING
            'Skipping ux_sale_payments_active_reference_idempotency: sale_payments table does not exist';
    ELSIF to_regclass('public.ux_sale_payments_active_reference_idempotency') IS NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.sale_payments
            WHERE deleted_at IS NULL
              AND NULLIF(BTRIM(reference), '') IS NOT NULL
              AND (status IS NULL OR UPPER(BTRIM(status)) <> 'CANCELLED')
            GROUP BY sale_id, UPPER(BTRIM(reference))
            HAVING COUNT(*) > 1
        ) THEN
            CREATE UNIQUE INDEX ux_sale_payments_active_reference_idempotency
                ON public.sale_payments (sale_id, UPPER(BTRIM(reference)))
                WHERE deleted_at IS NULL
                  AND NULLIF(BTRIM(reference), '') IS NOT NULL
                  AND (status IS NULL OR UPPER(BTRIM(status)) <> 'CANCELLED');
        ELSE
            RAISE WARNING
                'Skipping ux_sale_payments_active_reference_idempotency: duplicate active payment references require reconciliation';
        END IF;
    END IF;
END $$;

-- The integrated-payment UI creates records in payments (rather than the
-- legacy sale_payments table above). Keep its normalized external receipt key
-- separate from payments.reference because draft allocations temporarily add
-- an internal marker to the display reference.
--
-- Do not rewrite or delete legacy accounting data. If historical active
-- duplicate references exist, leave the index unapplied and raise a warning;
-- the service still serializes new PostgreSQL requests by receipt reference.
DO $$
BEGIN
    IF to_regclass('public.payments') IS NULL THEN
        RAISE WARNING
            'Skipping customer receipt reference idempotency: payments table does not exist';
    ELSE
        ALTER TABLE public.payments
            ADD COLUMN IF NOT EXISTS customer_receipt_reference_key VARCHAR(100);

        ALTER TABLE public.payments
            ALTER COLUMN customer_receipt_reference_key SET DEFAULT '';

        -- Backfill only customer receipts. The expression mirrors the internal
        -- draft-marker removal used by models.StripInternalPaymentReference.
        IF to_regclass('public.contacts') IS NOT NULL THEN
            UPDATE public.payments AS p
            SET customer_receipt_reference_key = UPPER(BTRIM(
                REGEXP_REPLACE(
                    REGEXP_REPLACE(
                        REGEXP_REPLACE(BTRIM(COALESCE(p.reference, '')),
                            '^__ALLOC_PENDING__[[:space:]]*', '', 'i'),
                        '^__EXP_LIAB_OVERPAY__[[:space:]]*', '', 'i'),
                    '^__ALLOC_PENDING__[[:space:]]*', '', 'i')
            ))
            FROM public.contacts AS c
            WHERE p.contact_id = c.id
              AND UPPER(BTRIM(COALESCE(c.type, ''))) = 'CUSTOMER'
              AND NULLIF(BTRIM(COALESCE(p.reference, '')), '') IS NOT NULL
              AND NULLIF(BTRIM(COALESCE(p.customer_receipt_reference_key, '')), '') IS NULL;
        END IF;

        IF to_regclass('public.ux_payments_active_customer_receipt_reference') IS NULL THEN
            IF NOT EXISTS (
                SELECT 1
                FROM public.payments
                WHERE deleted_at IS NULL
                  AND NULLIF(BTRIM(COALESCE(customer_receipt_reference_key, '')), '') IS NOT NULL
                  AND (
                      status IS NULL OR
                      UPPER(BTRIM(status)) NOT IN ('REJECTED', 'FAILED', 'REVERSED')
                  )
                GROUP BY contact_id, UPPER(BTRIM(customer_receipt_reference_key))
                HAVING COUNT(*) > 1
            ) THEN
                EXECUTE $index$
                    CREATE UNIQUE INDEX ux_payments_active_customer_receipt_reference
                    ON public.payments (contact_id, UPPER(BTRIM(customer_receipt_reference_key)))
                    WHERE deleted_at IS NULL
                      AND NULLIF(BTRIM(COALESCE(customer_receipt_reference_key, '')), '') IS NOT NULL
                      AND (
                          status IS NULL OR
                          UPPER(BTRIM(status)) NOT IN ('REJECTED', 'FAILED', 'REVERSED')
                      )
                $index$;
            ELSE
                RAISE WARNING
                    'Skipping ux_payments_active_customer_receipt_reference: duplicate active customer receipt references require reconciliation';
            END IF;
        END IF;
    END IF;
END $$;

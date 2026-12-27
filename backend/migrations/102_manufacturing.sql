-- Manufacturing is opt-in per SKU. The old trading chart and item balances remain intact.
DO $$
BEGIN
    ALTER TABLE products ADD COLUMN IF NOT EXISTS production_kind varchar(16) NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS reserved_production bigint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS production_value numeric(20,2) NOT NULL DEFAULT 0;
    ALTER TABLE boms ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_reserved_production_check' AND conrelid='products'::regclass) THEN
        ALTER TABLE products ADD CONSTRAINT products_reserved_production_check
        CHECK (reserved_production >= 0 AND (reserved_production = 0 OR stock >= reserved_production)
            AND production_value >= 0 AND (production_kind NOT IN ('FINISHED','SEMI') OR (is_assembly AND stock>=0)));
    END IF;
    CREATE TABLE IF NOT EXISTS production_orders (
        id bigserial PRIMARY KEY,
        product_id bigint NOT NULL REFERENCES products(id),
        bom_id bigint NOT NULL REFERENCES boms(id),
        revision integer NOT NULL,
        sale_id bigint REFERENCES sales(id),
        target integer NOT NULL CHECK (target > 0),
        started integer NOT NULL DEFAULT 0,
        completed integer NOT NULL DEFAULT 0,
        status text NOT NULL CHECK (status IN ('DRAFT','RESERVED','IN_PROGRESS','COMPLETED','CANCELLED')),
        planned numeric(20,2) NOT NULL,
        materials numeric(20,2) NOT NULL DEFAULT 0,
        labor numeric(20,2) NOT NULL DEFAULT 0,
        overhead numeric(20,2) NOT NULL DEFAULT 0,
        received numeric(20,2) NOT NULL DEFAULT 0,
        last_date date NOT NULL,
        created_by bigint NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        version integer NOT NULL DEFAULT 1,
        request_key uuid NOT NULL UNIQUE,
        CHECK(completed >= 0 AND started >= completed AND target >= started),
        CHECK(received >= 0 AND received <= materials+labor+overhead)
    );
    CREATE INDEX IF NOT EXISTS production_order_sale ON production_orders(sale_id,product_id);
    CREATE TABLE IF NOT EXISTS production_materials (
        id bigserial PRIMARY KEY,
        order_id bigint NOT NULL REFERENCES production_orders(id),
        product_id bigint NOT NULL REFERENCES products(id),
        unit text NOT NULL,
        per_unit numeric(16,4) NOT NULL CHECK(per_unit > 0),
        required bigint NOT NULL CHECK(required > 0),
        planned_price numeric(15,2) NOT NULL,
        reserved bigint NOT NULL DEFAULT 0 CHECK(reserved >= 0),
        consumed bigint NOT NULL DEFAULT 0 CHECK(consumed >= 0),
        amount numeric(20,2) NOT NULL DEFAULT 0,
        UNIQUE(order_id,product_id)
    );
    CREATE TABLE IF NOT EXISTS production_events (
        id bigserial PRIMARY KEY,
        order_id bigint NOT NULL REFERENCES production_orders(id),
        action text NOT NULL,
        quantity integer NOT NULL DEFAULT 0,
        materials numeric(20,2) NOT NULL DEFAULT 0,
        labor numeric(20,2) NOT NULL DEFAULT 0,
        overhead numeric(20,2) NOT NULL DEFAULT 0,
        amount numeric(20,2) NOT NULL DEFAULT 0,
        journal_id bigint REFERENCES unified_journal_ledger(id),
        purchase_request_id bigint REFERENCES purchase_requests(id),
        actor_id bigint NOT NULL REFERENCES users(id),
        date date NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        note varchar(300)
    );
    ALTER TABLE production_orders ADD COLUMN IF NOT EXISTS due_date date,
        ADD COLUMN IF NOT EXISTS labor_hours numeric(16,2) NOT NULL DEFAULT 0;
    ALTER TABLE production_events ADD COLUMN IF NOT EXISTS labor_hours numeric(16,2) NOT NULL DEFAULT 0;
    CREATE INDEX IF NOT EXISTS production_events_order ON production_events(order_id);
END $$;

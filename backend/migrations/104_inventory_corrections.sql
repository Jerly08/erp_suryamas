ALTER TABLE production_events ADD COLUMN IF NOT EXISTS reverses_id bigint REFERENCES production_events(id);
CREATE UNIQUE INDEX IF NOT EXISTS production_reverse_once ON production_events(reverses_id) WHERE reverses_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS purchase_returns (
 id bigserial PRIMARY KEY,
 purchase_id bigint NOT NULL REFERENCES purchases(id),
 purchase_item_id bigint NOT NULL REFERENCES purchase_items(id),
 product_id bigint NOT NULL REFERENCES products(id),
 request_key uuid NOT NULL UNIQUE,
 code varchar(40) NOT NULL UNIQUE,
 date date NOT NULL,
 quantity bigint NOT NULL CHECK(quantity>0),
 net numeric(20,2) NOT NULL CHECK(net>0),
 vat numeric(20,2) NOT NULL CHECK(vat>=0),
 payable numeric(20,2) NOT NULL CHECK(payable>=0),
 advance numeric(20,2) NOT NULL CHECK(advance>=0),
 reason varchar(300) NOT NULL,
 actor_id bigint NOT NULL REFERENCES users(id),
 journal_id bigint UNIQUE REFERENCES unified_journal_ledger(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (net+vat=payable+advance)
);
CREATE INDEX IF NOT EXISTS purchase_returns_po ON purchase_returns(purchase_id,purchase_item_id);
CREATE TABLE IF NOT EXISTS document_counters (
 namespace text PRIMARY KEY,
 last_number bigint NOT NULL
);

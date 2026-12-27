-- Existing campaigns retain their inclusive minimum.
ALTER TABLE IF EXISTS sales_promotions
    ADD COLUMN IF NOT EXISTS minimum_exclusive BOOLEAN NOT NULL DEFAULT FALSE;

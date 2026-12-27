-- Read-only, current balances (all posted dates). Report differences, never post a plug.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH mapping AS (
 SELECT coalesce((SELECT a.code FROM tax_account_settings t JOIN accounts a
      ON a.id=t.inventory_account_id WHERE t.is_active AND t.deleted_at IS NULL
      ORDER BY t.updated_at DESC,t.id DESC LIMIT 1),'1103-001') AS raw_code,
    coalesce((SELECT a.code FROM tax_account_settings t JOIN accounts a ON a.id=t.wip_account_id
     WHERE t.is_active AND t.deleted_at IS NULL ORDER BY t.updated_at DESC,t.id DESC LIMIT 1),'1103-102') AS wip_code,
    coalesce((SELECT a.code FROM tax_account_settings t JOIN accounts a ON a.id=t.finished_account_id
     WHERE t.is_active AND t.deleted_at IS NULL ORDER BY t.updated_at DESC,t.id DESC LIMIT 1),'1103-103') AS finished_code
), expected AS (
 SELECT raw_code AS code, 'Bahan & dagang' AS bucket,
    coalesce(sum(p.stock*coalesce(nullif(p.cost_price,0),p.purchase_price,0)),0) AS valuation
 FROM mapping LEFT JOIN products p ON p.deleted_at IS NULL AND NOT p.is_service AND NOT p.is_assembly
   AND p.production_kind NOT IN ('FINISHED','SEMI') GROUP BY raw_code
 UNION ALL SELECT (SELECT wip_code FROM mapping),'Dalam proses',coalesce(sum(materials+labor+overhead-received),0) FROM production_orders
 UNION ALL SELECT (SELECT finished_code FROM mapping),'Hasil produksi',coalesce(sum(production_value),0) FROM products
   WHERE deleted_at IS NULL AND production_kind IN ('SEMI','FINISHED')
), gl AS (
 SELECT l.account_id, sum(l.debit_amount-l.credit_amount) AS balance
 FROM unified_journal_lines l JOIN unified_journal_ledger j ON j.id=l.journal_id
 WHERE j.status='POSTED' AND j.deleted_at IS NULL GROUP BY l.account_id
)
SELECT e.code,e.bucket,e.valuation,coalesce(g.balance,0) AS posted,a.balance AS cached,
       e.valuation-coalesce(g.balance,0) AS difference,
       CASE WHEN a.id IS NULL OR NOT a.is_active OR a.is_header OR a.type<>'ASSET' THEN 'CHECK ACCOUNT'
            WHEN a.balance IS DISTINCT FROM coalesce(g.balance,0) THEN 'CHECK CACHE'
            WHEN e.valuation<>coalesce(g.balance,0) THEN 'MISMATCH' ELSE 'OK' END AS result
FROM expected e LEFT JOIN accounts a ON a.code=e.code AND a.deleted_at IS NULL
LEFT JOIN gl g ON g.account_id=a.id ORDER BY e.code;

-- Exceptions only. A missing opening or an unrecorded stock movement needs investigation.
WITH movements AS (
 SELECT product_id, sum(CASE type WHEN 'IN' THEN quantity WHEN 'OUT' THEN -quantity END) AS qty,
   sum(CASE type WHEN 'IN' THEN total_cost WHEN 'OUT' THEN -total_cost END) AS amount
 FROM inventories WHERE deleted_at IS NULL GROUP BY product_id
), items AS (
 SELECT p.code,p.stock,coalesce(m.qty,0) AS card_qty,
   CASE WHEN p.production_kind IN ('SEMI','FINISHED') THEN p.production_value
        ELSE p.stock*coalesce(nullif(p.cost_price,0),p.purchase_price,0) END AS valuation,
   coalesce(m.amount,0) AS card_amount
 FROM products p LEFT JOIN movements m ON m.product_id=p.id
 WHERE p.deleted_at IS NULL AND NOT p.is_service AND (NOT p.is_assembly OR p.production_kind IN ('SEMI','FINISHED'))
)
SELECT * FROM items WHERE stock<>card_qty OR valuation<>card_amount ORDER BY code;
COMMIT;

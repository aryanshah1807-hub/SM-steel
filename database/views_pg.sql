CREATE OR REPLACE VIEW vw_dim_steel AS
SELECT s.id AS specification_id, c.id AS category_id, c.name AS category_name,
       s.name AS specification_name, c.name || ' - ' || s.name AS full_steel_name,
       s.min_stock_tonnes, s.is_active
FROM steel_specifications s
JOIN steel_categories c ON s.category_id = c.id;

CREATE OR REPLACE VIEW vw_fact_transactions AS
SELECT "TransactionID", "SpecificationID", "TransactionType", "Quantity", "TransactionDate",
       "ReferenceNumber", "PartyID", "GodownID", "TransactionStatus", "CreatedBy", "CreatedAt"
FROM inventory_transactions
WHERE "TransactionStatus" = 'ACTIVE' AND "TransactionDate" >= '2026-12-06';

CREATE OR REPLACE VIEW vw_daily_stock AS
SELECT d.specification_id, d.stock_date, d.opening_stock, d.purchases,
       d.sales, d.adjustments, d.closing_stock
FROM daily_stock_summary d
WHERE d.stock_date >= '2026-12-05';

CREATE OR REPLACE VIEW vw_current_stock AS
SELECT s.id AS specification_id, s.category_id,
       COALESCE(d.closing_stock, ob.quantity_tonnes, 0.000) AS current_stock_tonnes,
       COALESCE(d.stock_date, ob.balance_date) AS as_of_date
FROM steel_specifications s
LEFT JOIN opening_balances ob ON ob.specification_id = s.id
LEFT JOIN daily_stock_summary d ON d.specification_id = s.id
  AND d.stock_date = (SELECT MAX(d2.stock_date) FROM daily_stock_summary d2 WHERE d2.specification_id = s.id);

CREATE OR REPLACE VIEW vw_stock_health AS
SELECT cs.specification_id, ds.category_name, ds.specification_name, cs.current_stock_tonnes, ds.min_stock_tonnes,
       CASE WHEN cs.current_stock_tonnes <= 0 THEN 'Out of Stock'
            WHEN cs.current_stock_tonnes <= ds.min_stock_tonnes THEN 'Low Stock'
            ELSE 'Healthy' END AS health_status
FROM vw_current_stock cs
JOIN vw_dim_steel ds ON ds.specification_id = cs.specification_id;

CREATE OR REPLACE VIEW vw_ageing AS
SELECT s.id AS specification_id,
       MAX(CASE WHEN t."TransactionType" = 'PURCHASE' THEN t."TransactionDate" END) AS last_purchase_date,
       MAX(CASE WHEN t."TransactionType" = 'SALE' THEN t."TransactionDate" END) AS last_sale_date,
       (CURRENT_DATE - MAX(CASE WHEN t."TransactionType" = 'SALE' THEN t."TransactionDate" END)) AS days_since_last_sale
FROM steel_specifications s
LEFT JOIN vw_fact_transactions t ON t."SpecificationID" = s.id
GROUP BY s.id;

CREATE OR REPLACE VIEW vw_audit AS
SELECT h.id, h.transaction_id, h.action, h.reason, u.full_name AS changed_by, h.changed_at
FROM transaction_edit_history h
JOIN users u ON u.id = h.changed_by;

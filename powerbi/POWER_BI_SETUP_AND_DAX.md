# Power BI Desktop Setup & DAX Guide (Localhost)

## 1. Create Read-Only MySQL User
Run in MySQL as `root`:
```sql
CREATE USER IF NOT EXISTS 'pbi_readonly'@'localhost' IDENTIFIED BY 'PbiReadOnly123!';
GRANT SELECT ON steel_inventory.vw_dim_steel TO 'pbi_readonly'@'localhost';
GRANT SELECT ON steel_inventory.vw_fact_transactions TO 'pbi_readonly'@'localhost';
GRANT SELECT ON steel_inventory.vw_daily_stock TO 'pbi_readonly'@'localhost';
GRANT SELECT ON steel_inventory.vw_current_stock TO 'pbi_readonly'@'localhost';
GRANT SELECT ON steel_inventory.vw_stock_health TO 'pbi_readonly'@'localhost';
GRANT SELECT ON steel_inventory.vw_ageing TO 'pbi_readonly'@'localhost';
GRANT SELECT ON steel_inventory.vw_audit TO 'pbi_readonly'@'localhost';
FLUSH PRIVILEGES;
```

## 2. Connect Power BI Desktop to Local MySQL
1. Open **Power BI Desktop** -> **Get Data** -> **Database** -> **MySQL database**.
2. Server: `localhost:3306` | Database: `steel_inventory` | Mode: **Import**.
3. Credentials: **Database** -> User `pbi_readonly`, Password `PbiReadOnly123!`.
4. Select all 7 `vw_*` views and click **Load**.
5. In **Model** view, link `vw_dim_steel[specification_id]` (1) -> `vw_fact_transactions[SpecificationID]` (*), `vw_current_stock[specification_id]` (1), `vw_stock_health[specification_id]` (1), `vw_ageing[specification_id]` (1).

## 3. Refreshing Data
After recording purchases/sales on the website, click **Home -> Refresh** in Power BI Desktop.

## 4. Full DAX Measures
```dax
Total Purchases = CALCULATE(SUM(vw_fact_transactions[Quantity]), vw_fact_transactions[TransactionType] = "PURCHASE")
Total Sales = CALCULATE(SUM(vw_fact_transactions[Quantity]), vw_fact_transactions[TransactionType] = "SALE")
Total Adjustments = CALCULATE(SUM(vw_fact_transactions[Quantity]), vw_fact_transactions[TransactionType] = "ADJUSTMENT")
Total Stock = SUM(vw_current_stock[current_stock_tonnes])
Today Purchases = CALCULATE([Total Purchases], vw_fact_transactions[TransactionDate] = TODAY())
Today Sales = CALCULATE([Total Sales], vw_fact_transactions[TransactionDate] = TODAY())
Low Stock Count = CALCULATE(COUNTROWS(vw_stock_health), vw_stock_health[health_status] = "Low Stock")
Out of Stock Count = CALCULATE(COUNTROWS(vw_stock_health), vw_stock_health[health_status] = "Out of Stock")
```

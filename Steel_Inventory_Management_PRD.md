# Steel Inventory Management System — Product Requirements Document (PRD)

**Version:** 1.0 (Phase 1 Deliverable)  
**Target Environment:** Localhost (Phase 2) -> Hosted Production (Phase 3, Future)  
**Source Data:** `3.SM STEELS STK.xlsx` (`3_SM_STEELS_STK.xlsx`)  
**Go-Live Cutoff Date:** 2026-12-06 (Opening Balances dated 2026-12-05)

---

## 1. Executive Summary

This document defines the complete product, database, API, UI/UX, migration, and analytics requirements to replace the company's manual Excel godown stock tracking (`3.SM STEELS STK.xlsx`) with a modern, auditable **Steel Inventory Management System**.

The system consists of:
1. **Responsive Web Application** (React + Tailwind CSS + Recharts) for non-technical godown and office staff to record purchases, sales, stock adjustments, and corrections in **tonnes (t)**.
2. **Backend REST API** (FastAPI, Python 3.11+) enforcing business rules, role-based access control (RBAC), idempotency, and transactional stock recalculation.
3. **MySQL 8.x (InnoDB) Database** as the single source of truth, storing all transactions, opening balances, audit logs, and daily stock summaries.
4. **Microsoft Power BI Desktop** connected to local MySQL (`localhost:3306`) via a dedicated read-only user, providing 8 executive and operational dashboard pages.

---

## 2. Project Overview and Problem

### 2.1 Current State & Pain Points
- Stock is tracked in `3.SM STEELS STK.xlsx` across two sheets: `Sheet1` (31 Oct 2026 physical count) and `Sheet2` (daily horizontal blocks of `PURCHASE | SALES | CLOSING`).
- **Error-Prone Manual Entry:** Irregular column spacing, text-formatted date headers (`07-11.2026`), `#VALUE!` formula errors, and manual notes (`DONE`, `EXCESS`, `SALES NOT TAKEN`) mixed into numeric cells.
- **No Audit Trail:** Past cells can be overwritten without recording who changed them, when, or why.
- **No Concurrent Access:** Only one user can edit the Excel file at a time.
- **No Real-Time Analytics:** Management cannot easily view category-wise stock, ageing, or purchase vs. sales trends.

### 2.2 Target Architecture
```mermaid
flowchart LR
    U[Staff / Admin Browser] -->|HTTPS / HTTP REST JSON| FE[React + Tailwind + Recharts]
    FE -->|REST API + JWT| API[FastAPI Backend]
    API -->|SQLAlchemy / PyMySQL InnoDB| DB[(MySQL 8.x)]
    PBI[Power BI Desktop] -->|MySQL Connector/NET Read-Only| DB
```

---

## 3. Objectives and Scope

### 3.1 In Scope (Phase 2 — Localhost)
- User authentication (JWT + bcrypt) and RBAC (`Admin`, `Employee`).
- Opening balance migration from `3.SM STEELS STK.xlsx` using **Sheet2's 2026-12-05 CLOSING** directly as the opening stock of **2026-12-06** (Sheet1 is not used).
- Recording Purchases, Sales, and Stock Adjustments (in tonnes, `DECIMAL(12,3)`) from **2026-12-06** onward.
- Full edit, reversal (soft-delete), restore, and backdated entry support with automatic chronological stock recalculation.
- Negative stock blocking on sales (with Admin-only override + reason).
- Website Dashboard, Inventory View, Transaction History, Daily Stock Report, Alerts, Stock Ageing, Suppliers/Customers, Excel/PDF Exports, and Bulk Excel Import.
- MySQL 8.x schema + 8 Power BI-ready SQL views.
- Power BI Desktop `.pbix` design specification (8 pages, DAX measures, local MySQL connection).

### 3.2 Out of Scope
- Tally comparison (`AS PER TALLY` and `DIFF.` columns are ignored completely).
- Pre-2026-12-06 daily transaction history in the live database.
- Batch/lot-level FIFO/LIFO costing or financial accounting (invoices, GST, ledger).
- QR/Barcode scanning (marked as future enhancement).
- Cloud deployment and Power BI Service publishing (deferred to Phase 3).

---

## 4. Excel Workbook Analysis (`3.SM STEELS STK.xlsx`)

### 4.1 Workbook Structure
- **File:** `3.SM STEELS STK.xlsx` (2 sheets: `Sheet1`, `Sheet2`).
- **Sheet1 (`TALLY STOCK AS ON 31.10.2026`):** 192 rows, 4 main columns (`PARTICULARS`, `AS PER TALLY`, `PHYSICAL`, `DIFF.`). Contains **99 specifications** across **5 categories** (note: `CHQ` has no header row above Row 7; `PLATE IMPORT` is not present in Sheet1).
  - `CHEQUERED COIL` (raw `CHQ`): 5 specs
  - `PLATE BQ516GR70`: 7 specs
  - `PLATE E350BR`: 13 specs
  - `PLATE HSM`: 29 specs
  - `PM PLATE`: 45 specs
  - **Formulas:** 45 `PHYSICAL` cells use addition formulas (e.g., `=4.95+0.83`); calculated values were extracted. Zero negative values in Sheet1.
- **Sheet2 (Daily Blocks):** 193 rows, 160 columns, **37 date blocks** (`PURCHASE | SALES | CLOSING`) from `2026-11-02` (serial `46328`) to `2026-12-12` (serial `46368`).
  - **Missing Date Blocks (2 Nov – 5 Dec):** `2026-11-01`, `2026-11-08`, `2026-11-09`, `2026-11-11`, `2026-11-22`.
  - **Text-Formatted Header:** `07-11.2026` at Column 23 (not an Excel date serial).
  - **Irregular Column Spacing:** Standard 4-column stride (`P, S, C, blank`), but 5-column gap at Col 39->44 and 7-column gaps at Col 68->75, 99->106, and 134->141.
  - **Formula Errors & Text Notes:** `#VALUE!` errors appear in Row 87 (Cols 97, 101, 108, 112, 116, 120, 124). Text notes (e.g., `DONE`, `EXCESS`, `SALES NOT TAKEN`) appear in Sheet2 and must be ignored during numeric import.
  - **6 Dec 2026 Entries (Not Imported — Re-enter via Website):**
    - `CHQ 5X1250`: Sale `1.43 t`
    - `PLATE 5X1500` (under `PLATE E350BR` / `PLATE HSM` block): Purchase `1.50 t`
    - `PLATE 10X1250`: Purchase `9.60 t`
    - `PLATE 20X1250`: Purchase `10.04 t`
  - **7 Dec – 12 Dec 2026 Blocks:** Empty templates (ignored).

### 4.2 Discrepancies & Validation Findings
1. **Specs Only in Sheet2 (3 specs):**
   - `PLATE 25X2000X12000(E350BR)` -> Assigned to `PLATE E350BR`
   - `PLATE 25X2000` -> Assigned to `PLATE HSM`
   - `PM PLATE 16X1500` -> Assigned to `PM PLATE`
2. **Opening Stock Mismatches (Sheet1 Physical vs. Sheet2 Col B):**
   - `PLATE 16X2500X12000(E350BR)`: Sheet1 Physical = `287.91 t`, Sheet2 Opening = `291.27 t` (Diff: `-3.36 t`). *Rule: Use Sheet1 Physical (`287.91 t`).*
   - `PM PLATE 36X2500`: Sheet1 Physical = `129.60 t`, Sheet2 Opening = `120.96 t` (Diff: `+8.64 t`). *Rule: Use Sheet1 Physical (`129.60 t`).*
3. **Negative Computed 5 Dec Closing Stock (10 specs — Import as-is & Flag):**
   - `PLATE 32X2500X12000` (`PLATE E350BR`): `-2.84 t`
   - `PLATE 20X2000` (`PLATE HSM` / `E350BR` block): `-3.58 t`
   - `PM PLATE 14X2000`: `-0.04 t`
   - `PM PLATE 16X1500`: `-0.13 t`
   - `PM PLATE 30X2000`: `-1.05 t`
   - `PM PLATE 32X1500`: `-2.65 t`
   - `PM PLATE 32X2000`: `-0.88 t`
   - `PM PLATE 50X2000`: `-0.41 t`
   - `PM PLATE 60X2500`: `-0.11 t`
   - `PM PLATE 63X2500`: `-0.41 t`

### 4.3 Name-Cleaning Rules & Sample Mapping
- **Rule 1:** Main category is `CHEQUERED COIL`, and its specifications/subcategories keep `CHQ` (e.g., `CHQ 3X1250`, `CHQ 4X1250`).
- **Rule 2:** For the other 4 main categories (`PLATE BQ516GR70`, `PLATE E350BR`, `PLATE HSM`, `PM PLATE`), strip steel grades (`-516/70`, `(516-70)`, `(E350BR)`, `-E350BR`), HSN codes (`72085110`, etc.), brackets, and extra spaces.
- **Uniqueness:** `(category_id, specification_name)` is unique. **0 collisions** found within any single category.

| Category | Raw Excel Name (`legacy_name`) | Cleaned Specification Name |
| :--- | :--- | :--- |
| `CHEQUERED COIL` | `CHQ 3X1250` | `CHQ 3X1250` |
| `PLATE BQ516GR70` | `PLATE 10X2500X12000 -516/70 -72085110` | `PLATE 10X2500X12000` |
| `PLATE BQ516GR70` | `PLATE 16X2500X12000(516-70)72085110` | `PLATE 16X2500X12000` |
| `PLATE E350BR` | `PLATE 14X2500X12000 (E350BR)  72085110` | `PLATE 14X2500X12000` |
| `PLATE E350BR` | `PLATE 36X2400X10000 -E350BR -72085110` | `PLATE 36X2400X10000` |
| `PLATE HSM` | `PLATE 3X1250` | `PLATE 3X1250` |
| `PM PLATE` | `PM PLATE 8X2500` | `PM PLATE 8X2500` |

*(Full 102-row mapping table will be generated by the Phase 2 migration validation script before DB load.)*

---

## 5. Functional Requirements

- **FR-001 (Authentication):** All pages and API endpoints require a valid JWT. No anonymous access to stock data.
- **FR-002 (Purchase Entry):** Staff record steel arriving at the godown in tonnes (`> 0`, up to 3 decimals) with date (`>= 2026-12-06`), category, specification, optional supplier, reference, and remarks.
- **FR-003 (Sales Entry):** Staff record steel leaving the godown. System displays available stock on the selected date and remaining stock before confirmation. Blocks negative stock unless an Admin provides an override reason.
- **FR-004 (Edit / Reverse / Restore):** Any logged-in employee can edit (quantity, date, party, remarks), reverse (soft-delete), or restore a transaction with a mandatory reason.
- **FR-005 (Chronological Recalculation):** Any backdated entry, edit, reversal, or restore automatically recalculates `daily_stock_summary` from the affected date forward to the latest date.
- **FR-006 (Stock Adjustment):** Admins can post dated physical-count adjustments (`+` or `-`) with a mandatory reason.
- **FR-007 (Opening Balance Correction):** Only Admins can correct the `2026-12-05` opening balance, logged in `audit_logs`.
- **FR-008 (Alerts):** System flags Low Stock (`<= min_stock_tonnes`), Out of Stock (`<= 0`), Unusually Large Entry (`>= configurable threshold`, default `50.000 t` or `> 3x` 30-day avg), and Corrections.
- **FR-009 (Exports & Bulk Import):** Export reports to Excel (`.xlsx`) and PDF; bulk import transactions from Excel with duplicate/validation preview.
- **FR-010 (Idempotency):** Every write request (`POST` purchase/sale/adjustment) accepts an `Idempotency-Key` header to prevent duplicate submissions on double-click or network retry.

---

## 6. Website Module Specifications

1. **Dashboard:** KPI cards (Total Stock, Today's Purchase, Today's Sales, Period Purchase/Sales, Active Specs, Low-Stock Count, Out-of-Stock Count) with previous-period comparison; 6 Recharts graphs matching Power BI definitions.
2. **Purchase Entry:** Cascading Category -> Specification dropdowns, Quantity (`t`), Date (default today, min `2026-12-06`), Supplier (optional), Reference/Invoice (optional), Remarks.
3. **Sales Entry:** Same layout + Customer (optional) + live Stock Preview card (`Stock on Selected Date`, `Sale Qty`, `Remaining Stock`). Red warning + block if `Remaining < 0` (Admin override checkbox + reason).
4. **Add New Steel:** Admin-only modal/page to add Category or Specification (`category_id`, `specification_name`, `min_stock_tonnes`, optional `initial_stock` on `2026-12-05` or today).
5. **Inventory View:** Grouped by Category, showing Current Stock (`t`), Min Stock, Status badge (Healthy/Low/Out), and quick link to Specification Timeline.
6. **Transaction History:** Searchable, paginated table (`ID`, `Date`, `Type`, `Category`, `Spec`, `Qty`, `Party`, `Ref`, `Employee`, `CreatedAt`, `Status`) with filters and `Edit` / `Reverse` / `Restore` modals.
7. **Daily Stock Report:** Date picker (`>= 2026-12-05`), showing Opening, Purchases, Sales, Adjustments, Closing per spec, with Category and Company totals.
8. **Stock Adjustment (Admin):** Select spec & date, enter Physical Count, system computes `Difference = Physical - System`, requires reason.
9. **Suppliers & Customers:** CRUD directories with per-party transaction history.
10. **Reports & Exports:** Date-range selector + Excel/PDF download for Daily, Monthly, Purchase, Sales, Category-wise, Spec-wise, and Transaction History.
11. **Alerts & Notifications:** Configurable `min_stock_tonnes` per spec and `large_entry_threshold_tonnes` in Settings.
12. **Stock Ageing:** Shows `Last Purchase Date`, `Last Sale Date`, `Days Since Last Sale`, `Current Stock`, and buckets (`30+`, `60+`, `90+` days). Distinguishes `No Sales History` from `Zero Stock`.
13. **Extras:** Global search bar (e.g. `"3X1250"` shows `CHEQUERED COIL - CHEQUERED COIL 3X1250`), Specification Movement Timeline with running balance, Bulk Excel Import with preview, Activity Log.
14. **User Management & Settings (Admin):** Create/deactivate users, reset passwords, set `edit_lock_date` (default `NULL`), and configure alert thresholds.

---

## 7. Roles and Permissions

| Action | Employee | Admin |
| :--- | :---: | :---: |
| Login / Logout / View Dashboard & Reports | Yes | Yes |
| Record Purchase / Record Sale (non-negative) | Yes | Yes |
| Edit / Reverse / Restore any transaction (with reason) | Yes | Yes |
| Override Negative Stock Block (with reason) | No | Yes |
| Post Stock Adjustment / Correct 5 Dec Opening Balance | No | Yes |
| Add / Edit / Deactivate Categories & Specifications | No | Yes |
| Manage Users / Set Edit Lock Date / View Full Audit Log | No | Yes |

*Fallback Option:* A single shared company login is documented as an option, but **not recommended** because `CreatedBy` and `audit_logs` would not identify individual staff members.

---

## 8. MySQL Database Design (MySQL 8.x, InnoDB)

All quantity columns use `DECIMAL(12,3)` (never `FLOAT`/`DOUBLE`). All tables use `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`.

### 8.1 Core Tables
1. **`roles`**: `id (PK, TINYINT)`, `name (VARCHAR(30) UNIQUE)` (`ADMIN`, `EMPLOYEE`).
2. **`users`**: `id (PK, BIGINT AI)`, `username (VARCHAR(50) UNIQUE)`, `password_hash (VARCHAR(255))`, `full_name (VARCHAR(100))`, `role_id (FK -> roles.id)`, `is_active (BOOLEAN DEFAULT TRUE)`, `created_at (DATETIME)`.
3. **`steel_categories`**: `id (PK, INT AI)`, `name (VARCHAR(100) UNIQUE)`, `is_active (BOOLEAN DEFAULT TRUE)`, `created_at (DATETIME)`.
4. **`steel_specifications`**: `id (PK, INT AI)`, `category_id (FK -> steel_categories.id)`, `name (VARCHAR(150))`, `legacy_name (VARCHAR(200))`, `min_stock_tonnes (DECIMAL(12,3) DEFAULT 0.000)`, `is_active (BOOLEAN DEFAULT TRUE)`, `created_at (DATETIME)`. **UNIQUE KEY `uq_cat_spec` (`category_id`, `name`)**.
5. **`godowns`**: `id (PK, INT AI)`, `name (VARCHAR(100) UNIQUE)`, `is_active (BOOLEAN DEFAULT TRUE)` (Default row: `1, 'Main Godown'`).
6. **`opening_balances`**: `id (PK, BIGINT AI)`, `specification_id (FK, UNIQUE)`, `godown_id (FK DEFAULT 1)`, `balance_date (DATE DEFAULT '2026-12-05')`, `quantity_tonnes (DECIMAL(12,3))`, `updated_by (FK -> users.id)`, `updated_at (DATETIME)`.
7. **`suppliers`** & **`customers`**: `id (PK, BIGINT AI)`, `name (VARCHAR(150) UNIQUE)`, `phone (VARCHAR(30))`, `is_active (BOOLEAN DEFAULT TRUE)`.
8. **`inventory_transactions`**:
   - `TransactionID (PK, BIGINT AI)`
   - `SpecificationID (FK -> steel_specifications.id)`
   - `TransactionType (ENUM('PURCHASE','SALE','ADJUSTMENT'))`
   - `Quantity (DECIMAL(12,3))` (signed for `ADJUSTMENT`, `> 0` for `PURCHASE`/`SALE`)
   - `TransactionDate (DATE NOT NULL)` (`CHECK (TransactionDate >= '2026-12-06')`)
   - `ReferenceNumber (VARCHAR(100) NULL)`
   - `PartyID (BIGINT NULL)` (references supplier or customer based on type)
   - `GodownID (INT DEFAULT 1, FK -> godowns.id)`
   - `Remarks (VARCHAR(500) NULL)`
   - `IdempotencyKey (VARCHAR(64) UNIQUE NULL)`
   - `TransactionStatus (ENUM('ACTIVE','REVERSED') DEFAULT 'ACTIVE')`
   - `CreatedBy (FK -> users.id)`, `CreatedAt (DATETIME)`, `UpdatedAt (DATETIME)`
   - **Index:** `idx_tx_spec_date (SpecificationID, TransactionDate, TransactionStatus)` for fast chronological recalculation.
9. **`transaction_edit_history`**: `id (PK, BIGINT AI)`, `transaction_id (FK)`, `action (ENUM('EDIT','REVERSE','RESTORE'))`, `old_values (JSON)`, `new_values (JSON)`, `reason (VARCHAR(500) NOT NULL)`, `changed_by (FK -> users.id)`, `changed_at (DATETIME)`.
10. **`daily_stock_summary`**: `id (PK, BIGINT AI)`, `specification_id (FK)`, `stock_date (DATE)`, `opening_stock (DECIMAL(12,3))`, `purchases (DECIMAL(12,3))`, `sales (DECIMAL(12,3))`, `adjustments (DECIMAL(12,3))`, `closing_stock (DECIMAL(12,3))`. **UNIQUE KEY `uq_spec_date` (`specification_id`, `stock_date`)**.
11. **`audit_logs`**, **`notifications`**, **`settings`** (`setting_key PK`, `setting_value`), **`stock_transfers`** (multi-godown ready; excluded from purchase/sale totals).

### 8.2 Power BI Read-Only SQL Views
```sql
CREATE OR REPLACE VIEW vw_dim_steel AS
SELECT s.id AS specification_id, c.id AS category_id, c.name AS category_name,
       s.name AS specification_name, CONCAT(c.name, ' - ', s.name) AS full_steel_name,
       s.min_stock_tonnes, s.is_active
FROM steel_specifications s
JOIN steel_categories c ON s.category_id = c.id;

CREATE OR REPLACE VIEW vw_fact_transactions AS
SELECT TransactionID, SpecificationID, TransactionType, Quantity, TransactionDate,
       ReferenceNumber, PartyID, GodownID, TransactionStatus, CreatedBy, CreatedAt
FROM inventory_transactions
WHERE TransactionStatus = 'ACTIVE' AND TransactionDate >= '2026-12-06';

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
       MAX(CASE WHEN t.TransactionType = 'PURCHASE' THEN t.TransactionDate END) AS last_purchase_date,
       MAX(CASE WHEN t.TransactionType = 'SALE' THEN t.TransactionDate END) AS last_sale_date,
       DATEDIFF(CURDATE(), MAX(CASE WHEN t.TransactionType = 'SALE' THEN t.TransactionDate END)) AS days_since_last_sale
FROM steel_specifications s
LEFT JOIN vw_fact_transactions t ON t.SpecificationID = s.id
GROUP BY s.id;

CREATE OR REPLACE VIEW vw_audit AS
SELECT h.id, h.transaction_id, h.action, h.reason, u.full_name AS changed_by, h.changed_at
FROM transaction_edit_history h
JOIN users u ON u.id = h.changed_by;
```

---

## 9. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    roles ||--o{ users : has
    steel_categories ||--o{ steel_specifications : contains
    steel_specifications ||--|| opening_balances : starts_with
    steel_specifications ||--o{ inventory_transactions : records
    steel_specifications ||--o{ daily_stock_summary : summarizes
    users ||--o{ inventory_transactions : creates
    inventory_transactions ||--o{ transaction_edit_history : tracks
    godowns ||--o{ inventory_transactions : stores_in
```

---

## 10. Inventory Logic & Backdated Edits

### 10.1 Hybrid Ledger + Summary Approach
We use **`inventory_transactions` (source of truth)** + **`daily_stock_summary` (materialized daily cache)**.
- **Formula:** `Closing(D) = Opening(D) + Purchases(D) - Sales(D) + Adjustments(D)`, where `Opening(D) = Closing(D - 1)`.
- **Concurrency & Locking:** Every write/edit/reversal executes inside a single MySQL `START TRANSACTION` with `SELECT ... FROM opening_balances WHERE specification_id = ? FOR UPDATE` to serialize concurrent writes for the same specification.
- **Negative Stock Check:** During recalculation from `min_affected_date` to `MAX(date)`, if any date's `closing_stock < 0` (and `TransactionType = 'SALE'` or an edit/reversal caused it), the transaction is rolled back unless `override_negative = true` by an `ADMIN` with a reason.

### 10.2 Worked Numeric Examples (Starting 5 Dec Opening = `100.000 t`)
1. **Edit Up (6 Dec Purchase `5 t` -> `10 t` on 16 Dec):** 6 Dec Closing rises from `105 t` to `110 t`; all dates `>= 6 Dec` shift by `+5.000 t`.
2. **Edit Down (6 Dec Purchase `10 t` -> `4 t`):** 6 Dec Closing drops by `6.000 t`; if 10 Dec had `3 t` stock, 10 Dec becomes `-3.000 t` -> **Blocked** unless Admin overrides.
3. **Reversal (Soft-delete 8 Dec Sale of `12 t`):** `TransactionStatus` becomes `REVERSED`; 8 Dec and all later dates increase by `+12.000 t`.
4. **Restore (Restore 8 Dec Sale of `12 t`):** `TransactionStatus` becomes `ACTIVE`; 8 Dec and all later dates decrease by `-12.000 t`.
5. **Backdated Purchase (Add `20 t` on 7 Dec):** Recalculates from 7 Dec onward; every date `>= 7 Dec` increases by `+20.000 t`.
6. **Backdated Sale Causing Negative Stock (Add `50 t` sale on 7 Dec when 9 Dec closing was `30 t`):** 9 Dec would become `-20.000 t` -> **Blocked** with HTTP `409 Conflict` showing the exact date (`2026-12-09`) and projected stock (`-20.000 t`).

---

## 11. Migration Strategy & Validation Report

1. **Extract & Clean:** Python script reads **Sheet2** of `3.SM STEELS STK.xlsx` (`data_only=True`), normalizes names (keeping `CHQ ...` under `CHEQUERED COIL`), and maps the 3 Sheet2-only specs.
2. **Extract 5 Dec Closing:** Read **Sheet2's 2026-12-05 CLOSING** column directly as the opening balance of 6 Dec 2026 (Sheet1 is ignored).
3. **Generate Validation Report (CSV/Markdown):** Lists all 102 specs with `Category`, `Specification`, `Sheet2_5Dec_Closing`, and `Flags` (`NEGATIVE_CLOSING`, `SHEET2_ONLY`).
4. **Load:** Import categories, specifications, and `opening_balances` dated `2026-12-05` (including any negative values as-is, which the Admin will correct via the website).

---

## 12. Backend API Specifications (FastAPI)

**Justification:** FastAPI (Python 3.11+) provides native Pydantic validation (`Decimal` precision), automatic OpenAPI/Swagger docs, async/sync SQLAlchemy support, and shares Python's ecosystem with the Excel migration script.

- **Auth:** `POST /api/v1/auth/login` (rate-limited 5/min/IP), `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`.
- **Users (Admin):** `GET/POST /api/v1/users`, `PATCH /api/v1/users/{id}` (deactivate/reset password).
- **Steel Master:** `GET/POST /api/v1/categories`, `GET/POST /api/v1/specifications`, `PATCH /api/v1/specifications/{id}`.
- **Transactions:**
  - `POST /api/v1/transactions/purchase` (requires `Idempotency-Key` header)
  - `POST /api/v1/transactions/sale` (requires `Idempotency-Key` header; returns `409` on negative stock unless Admin `override_negative=true`)
  - `GET /api/v1/transactions` (paginated, filterable)
  - `PATCH /api/v1/transactions/{id}` (edit with `reason`)
  - `POST /api/v1/transactions/{id}/reverse` & `POST /api/v1/transactions/{id}/restore` (with `reason`)
- **Stock & Reports:** `GET /api/v1/stock/current`, `GET /api/v1/stock/daily?date=YYYY-MM-DD`, `GET /api/v1/stock/timeline/{spec_id}`, `POST /api/v1/adjustments` (Admin), `POST /api/v1/opening-balances/correct` (Admin), `GET /api/v1/dashboard/kpis`, `GET /api/v1/reports/export?format=xlsx|pdf`, `POST /api/v1/import/excel`, `GET /api/v1/audit-logs` (Admin).

---

## 13. Power BI Architecture & Refresh Options

- **Connectivity (Localhost):** Power BI Desktop connects to `localhost:3306` using **MySQL Connector/NET** and a dedicated read-only MySQL user (`pbi_readonly` with `SELECT` on `vw_*` views only).
- **Import vs. DirectQuery:** **Import Mode is recommended** for localhost because 102 specs + daily transactions is tiny (<5 MB), enabling instant slicer/DAX performance.
- **Refresh:** Users click **Home -> Refresh** in Power BI Desktop after new website entries. Updates appear after refresh, not instantaneously.
- **Future (Phase 3):** Power BI Service requires Microsoft work/school accounts (Pro licenses) for named viewers and an On-Premises Data Gateway for MySQL. Never use "Publish to web". Staff without Microsoft accounts can use the in-website React dashboard.

---

## 14. Power BI Dashboard Page Designs (8 Pages, <= 8 Visuals Each)

1. **Company Overview:** 8 KPI cards; Stock by Category (Horizontal Bar); Purchase vs. Sales (Line); Stock Distribution (Donut); Top 10 by Stock (Bar); Top 10 Most Sold (Bar).
2. **Category-wise Inventory:** Matrix (Category -> Specification) with Opening, Purchases, Sales, Closing, Movement.
3. **Individual Steel Analysis:** Specification Slicer, Stock Trend Line, Last Purchase/Sale Date cards, Recent Transactions table.
4. **Purchase Analysis:** Daily/Weekly/Monthly Purchase Trend, Top Purchased Specs, Purchase by Category.
5. **Sales Analysis:** Daily/Weekly/Monthly Sales Trend, Top 10 Sold, Non-Moving / Declining Sales table.
6. **Stock Ageing & Inventory Health:** Health Donut (Green Healthy / Yellow Low / Red Out), Non-Moving Table (`30/60/90+` days).
7. **Stock Movement:** Waterfall Chart (`Opening -> +Purchases -> -Sales -> +/-Adjustments -> Closing`), Date-wise Movement table.
8. **Transaction Monitoring:** Recent Transactions, Count by Employee, Reversed/Edited/Adjusted Transactions table.

---

## 15. Graph Specifications

Every chart on both the Website and Power BI answers a specific business question:
- **Stock by Category (Horizontal Bar):** *Where is our steel capital concentrated?*
- **Purchase vs. Sales (Line):** *Are we buying faster than we are selling?*
- **Stock Movement (Waterfall):** *How did opening stock become closing stock?*
- **Top 10 by Stock / Most Sold (Bar):** *Which specs dominate our godown and our sales?*
- **Stock Health (Donut):** *How many specs need immediate reorder?*

---

## 16. KPI Definitions

- **Total Stock (t):** Sum of `current_stock_tonnes` across all active specifications.
- **Today's Purchases / Sales (t):** Sum of `ACTIVE` purchases / sales where `TransactionDate = TODAY`.
- **Monthly Purchases / Sales (t):** Sum of `ACTIVE` purchases / sales in the current calendar month (from `2026-12-06` onward).
- **Low-Stock Count:** Count of active specs where `0 < current_stock_tonnes <= min_stock_tonnes`.
- **Out-of-Stock Count:** Count of active specs where `current_stock_tonnes <= 0`.

---

## 17. DAX Measures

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
*Double-counting is avoided* because `vw_current_stock` has 1 row per specification, and `vw_dim_steel` filters `vw_fact_transactions` and `vw_current_stock` via 1-to-many relationships.

---

## 18. UI/UX & Wireframes

- **Theme:** Clean industrial light theme (Slate/Navy sidebar, Emerald for Purchases/Healthy, Amber for Low Stock, Rose for Sales/Out of Stock).
- **Sidebar:** Dashboard, Purchase Entry, Sales Entry, Inventory, Steel Categories, Transaction History, Stock Adjustments, Reports, Suppliers, Customers, Notifications, User Management, Settings.

```text
+-------------------------------------------------------------------+
| [Search: "3X1250"...]                      [User: Admin] [Logout] |
+----------------+--------------------------------------------------+
| Dashboard      |  KPI: Total Stock | Today Purch | Today Sales    |
| Purchase Entry |  ----------------------------------------------  |
| Sales Entry    |  [Line Chart: Purchase vs Sales]  [Donut: Cat]   |
| Inventory      |  ----------------------------------------------  |
| History        |  [Bar: Top 10 Stock]  [Alerts: 10 Negative/Low]  |
+----------------+--------------------------------------------------+
```

---

## 19. Security

- Passwords hashed with `bcrypt`; JWT tokens with 8-hour expiry.
- Login rate limiting (5 attempts/minute/IP).
- Parameterized SQL queries via SQLAlchemy ORM (zero raw string interpolation).
- Dedicated `pbi_readonly` MySQL user with `SELECT` only on `vw_*` views.
- All secrets (`DB_PASSWORD`, `JWT_SECRET`) stored in `.env` (never committed).

---

## 20. Non-Functional Requirements

- **Performance:** API responses `< 200 ms` for reads, `< 500 ms` for transaction writes + recalculation.
- **Data Integrity:** `DECIMAL(12,3)` for all quantities; InnoDB `ACID` transactions with `FOR UPDATE` row locks.
- **Backup:** Local `mysqldump` script provided in Phase 2.
- **Browser Support:** Chrome, Edge, Firefox (desktop & mobile responsive).

---

## 21. Testing Strategy & Test Cases

| ID | Scenario | Expected Result |
| :--- | :--- | :--- |
| TC-01 | Record Purchase (`10.500 t`) | Saved in DB, `daily_stock_summary` updated, Power BI reflects after refresh |
| TC-02 | Record Sale causing negative stock (Employee) | Blocked with `409 Conflict` |
| TC-03 | Record Sale causing negative stock (Admin override) | Saved with `audit_logs` entry |
| TC-04 | Edit 6 Dec entry `5 t -> 10 t` on 16 Dec | All dates `>= 6 Dec` recalculated by `+5 t` |
| TC-05 | Reverse & Restore transaction | Status toggles `ACTIVE <-> REVERSED`, stock recalculated |
| TC-06 | Backdated Purchase on 7 Dec | All dates `>= 7 Dec` recalculated |
| TC-07 | Duplicate submission (same `Idempotency-Key`) | Returns original response, no duplicate row |
| TC-08 | Same spec name in 2 categories | Stored & displayed separately as `(Category, Spec)` |
| TC-09 | Concurrent sales on same spec | Serialized via `FOR UPDATE`, no lost update |

---

## 22. Edge Cases

- **Negative Opening Stock:** 10 specs from 5 Dec are imported as-is and flagged.
- **Zero / Negative Quantity Input:** Rejected with `422 Unprocessable Entity` (`Qty > 0` for Purchase/Sale).
- **Entry Before 2026-12-06:** Rejected by both API validation and MySQL `CHECK` constraint.
- **Deactivated Specification:** Hidden from new entry forms, but preserved in historical reports.
- **Power BI Refresh During Write:** InnoDB MVCC ensures Power BI reads a consistent snapshot.

---

## 23. Local Setup Guide & Future Deployment

- **Localhost (Phase 2):**
  1. Start MySQL 8.x (`localhost:3306`), run `schema.sql` and `views.sql`.
  2. Run `python migrate_excel.py` -> review validation report -> run `python migrate_excel.py --load`.
  3. Run `python create_admin.py` to create the first Admin user.
  4. Start FastAPI (`uvicorn app.main:app --reload --port 8000`) and React (`npm run dev` on `localhost:5173`).
- **Future Deployment (Phase 3):** Managed MySQL, hosted FastAPI, static React hosting (HTTPS), environment-variable config only.

---

## 24. Future Enhancements

- Multi-godown stock transfers UI.
- QR/Barcode label printing and scanning.
- Batch/lot-level FIFO ageing.

---

## 25. Development Roadmap

- **Phase 1 (Current):** PRD & Excel Validation Analysis -> *Await Approval*.
- **Phase 2:** MySQL Schema + Migration Script + FastAPI Backend + React Frontend + Power BI Views & DAX Guide + Tests.
- **Phase 3 (Future):** Cloud Deployment & Power BI Service.

---

## 26. Acceptance Criteria

- All 102 specifications and 5 Dec opening balances match the approved validation report.
- Every purchase, sale, edit, reversal, restore, and adjustment updates MySQL and `daily_stock_summary` accurately.
- Power BI Desktop connects to `localhost:3306` and refreshes all 8 pages without errors.

---

## 27. Open Questions & Assumptions (Awaiting Your Approval)

1. **CHQ Specification Naming (Confirmed):** `CHEQUERED COIL` is the main category; its subcategories/specifications keep `CHQ` (e.g., `CHQ 3X1250`).
2. **Sheet2-Only Specs (3 specs):** Assigned `PLATE 25X2000X12000(E350BR)` -> `PLATE E350BR`, `PLATE 25X2000` -> `PLATE HSM`, `PM PLATE 16X1500` -> `PM PLATE`.
3. **Opening Balance Source (Confirmed):** Use Sheet2's 5 Dec 2026 `CLOSING` directly (Sheet1 is ignored).
4. **Negative 5 Dec Closings (Confirmed):** Imported as-is; Admin will adjust them via the website.
5. **Individual Logins vs. Shared Login:** Individual employee accounts are recommended for auditability. *Recommended: Individual accounts.*
6. **Power BI vs. Website-Only Users:** Who among the 5–6 viewers will use Power BI Desktop/Service vs. the in-website dashboard? *Recommended: Management uses Power BI; godown/office staff use the website.*

-- Steel Inventory Management System - PostgreSQL Schema

CREATE TABLE IF NOT EXISTS roles (
    id SMALLINT PRIMARY KEY,
    name VARCHAR(30) NOT NULL UNIQUE
);

INSERT INTO roles (id, name) VALUES (1, 'ADMIN'), (2, 'EMPLOYEE')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role_id SMALLINT NOT NULL REFERENCES roles(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS steel_categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS steel_specifications (
    id SERIAL PRIMARY KEY,
    category_id INT NOT NULL REFERENCES steel_categories(id),
    name VARCHAR(150) NOT NULL,
    legacy_name VARCHAR(200) NULL,
    min_stock_tonnes NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_cat_spec UNIQUE (category_id, name)
);

CREATE TABLE IF NOT EXISTS godowns (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO godowns (id, name) VALUES (1, 'Main Godown')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS opening_balances (
    id BIGSERIAL PRIMARY KEY,
    specification_id INT NOT NULL UNIQUE REFERENCES steel_specifications(id),
    godown_id INT NOT NULL DEFAULT 1 REFERENCES godowns(id),
    balance_date DATE NOT NULL DEFAULT '2026-12-05',
    quantity_tonnes NUMERIC(12,3) NOT NULL,
    updated_by BIGINT NULL REFERENCES users(id),
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS suppliers (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    phone VARCHAR(30) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS customers (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    phone VARCHAR(30) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS inventory_transactions (
    "TransactionID" BIGSERIAL PRIMARY KEY,
    "SpecificationID" INT NOT NULL REFERENCES steel_specifications(id),
    "TransactionType" VARCHAR(20) NOT NULL CHECK ("TransactionType" IN ('PURCHASE', 'SALE', 'ADJUSTMENT')),
    "Quantity" NUMERIC(12,3) NOT NULL,
    "TransactionDate" DATE NOT NULL,
    "ReferenceNumber" VARCHAR(100) NULL,
    "PartyID" BIGINT NULL,
    "GodownID" INT NOT NULL DEFAULT 1 REFERENCES godowns(id),
    "Remarks" VARCHAR(500) NULL,
    "IdempotencyKey" VARCHAR(64) NULL UNIQUE,
    "TransactionStatus" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK ("TransactionStatus" IN ('ACTIVE', 'REVERSED')),
    "CreatedBy" BIGINT NOT NULL REFERENCES users(id),
    "CreatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UpdatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tx_spec_date ON inventory_transactions ("SpecificationID", "TransactionDate", "TransactionStatus");
CREATE INDEX IF NOT EXISTS idx_tx_date ON inventory_transactions ("TransactionDate");

CREATE TABLE IF NOT EXISTS transaction_edit_history (
    id BIGSERIAL PRIMARY KEY,
    transaction_id BIGINT NOT NULL REFERENCES inventory_transactions("TransactionID"),
    action VARCHAR(20) NOT NULL CHECK (action IN ('EDIT', 'REVERSE', 'RESTORE')),
    old_values JSONB NULL,
    new_values JSONB NULL,
    reason VARCHAR(500) NOT NULL,
    changed_by BIGINT NOT NULL REFERENCES users(id),
    changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS daily_stock_summary (
    id BIGSERIAL PRIMARY KEY,
    specification_id INT NOT NULL REFERENCES steel_specifications(id),
    stock_date DATE NOT NULL,
    opening_stock NUMERIC(12,3) NOT NULL,
    purchases NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    sales NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    adjustments NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    closing_stock NUMERIC(12,3) NOT NULL,
    CONSTRAINT uq_spec_date UNIQUE (specification_id, stock_date)
);

CREATE INDEX IF NOT EXISTS idx_dss_date ON daily_stock_summary (stock_date);

CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NULL REFERENCES users(id),
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(50) NULL,
    details JSONB NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
    id BIGSERIAL PRIMARY KEY,
    type VARCHAR(50) NOT NULL,
    message VARCHAR(500) NOT NULL,
    specification_id INT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    setting_value VARCHAR(255) NOT NULL
);

INSERT INTO settings (setting_key, setting_value) VALUES
('edit_lock_date', ''),
('large_entry_threshold_tonnes', '50.000')
ON CONFLICT (setting_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS stock_transfers (
    id BIGSERIAL PRIMARY KEY,
    specification_id INT NOT NULL REFERENCES steel_specifications(id),
    from_godown_id INT NOT NULL REFERENCES godowns(id),
    to_godown_id INT NOT NULL REFERENCES godowns(id),
    quantity_tonnes NUMERIC(12,3) NOT NULL,
    transfer_date DATE NOT NULL,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

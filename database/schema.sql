-- Steel Inventory Management System - MySQL 8.x (InnoDB) Schema
CREATE DATABASE IF NOT EXISTS steel_inventory CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE steel_inventory;

CREATE TABLE IF NOT EXISTS roles (
    id TINYINT PRIMARY KEY,
    name VARCHAR(30) NOT NULL UNIQUE
) ENGINE=InnoDB;

INSERT IGNORE INTO roles (id, name) VALUES (1, 'ADMIN'), (2, 'EMPLOYEE');

CREATE TABLE IF NOT EXISTS users (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role_id TINYINT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS steel_categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS steel_specifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT NOT NULL,
    name VARCHAR(150) NOT NULL,
    legacy_name VARCHAR(200) NULL,
    min_stock_tonnes DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_cat_spec (category_id, name),
    CONSTRAINT fk_spec_cat FOREIGN KEY (category_id) REFERENCES steel_categories(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS godowns (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

INSERT IGNORE INTO godowns (id, name) VALUES (1, 'Main Godown');

CREATE TABLE IF NOT EXISTS opening_balances (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    specification_id INT NOT NULL UNIQUE,
    godown_id INT NOT NULL DEFAULT 1,
    balance_date DATE NOT NULL DEFAULT '2026-12-05',
    quantity_tonnes DECIMAL(12,3) NOT NULL,
    updated_by BIGINT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_ob_spec FOREIGN KEY (specification_id) REFERENCES steel_specifications(id),
    CONSTRAINT fk_ob_godown FOREIGN KEY (godown_id) REFERENCES godowns(id),
    CONSTRAINT fk_ob_user FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS suppliers (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    phone VARCHAR(30) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS customers (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    phone VARCHAR(30) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inventory_transactions (
    TransactionID BIGINT AUTO_INCREMENT PRIMARY KEY,
    SpecificationID INT NOT NULL,
    TransactionType ENUM('PURCHASE', 'SALE', 'ADJUSTMENT') NOT NULL,
    Quantity DECIMAL(12,3) NOT NULL,
    TransactionDate DATE NOT NULL,
    ReferenceNumber VARCHAR(100) NULL,
    PartyID BIGINT NULL,
    GodownID INT NOT NULL DEFAULT 1,
    Remarks VARCHAR(500) NULL,
    IdempotencyKey VARCHAR(64) NULL UNIQUE,
    TransactionStatus ENUM('ACTIVE', 'REVERSED') NOT NULL DEFAULT 'ACTIVE',
    CreatedBy BIGINT NOT NULL,
    CreatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UpdatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_tx_spec_date (SpecificationID, TransactionDate, TransactionStatus),
    INDEX idx_tx_date (TransactionDate),
    CONSTRAINT chk_tx_date CHECK (TransactionDate >= '2026-12-06'),
    CONSTRAINT fk_tx_spec FOREIGN KEY (SpecificationID) REFERENCES steel_specifications(id),
    CONSTRAINT fk_tx_godown FOREIGN KEY (GodownID) REFERENCES godowns(id),
    CONSTRAINT fk_tx_user FOREIGN KEY (CreatedBy) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS transaction_edit_history (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    transaction_id BIGINT NOT NULL,
    action ENUM('EDIT', 'REVERSE', 'RESTORE') NOT NULL,
    old_values JSON NULL,
    new_values JSON NULL,
    reason VARCHAR(500) NOT NULL,
    changed_by BIGINT NOT NULL,
    changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_teh_tx FOREIGN KEY (transaction_id) REFERENCES inventory_transactions(TransactionID),
    CONSTRAINT fk_teh_user FOREIGN KEY (changed_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS daily_stock_summary (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    specification_id INT NOT NULL,
    stock_date DATE NOT NULL,
    opening_stock DECIMAL(12,3) NOT NULL,
    purchases DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    sales DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    adjustments DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    closing_stock DECIMAL(12,3) NOT NULL,
    UNIQUE KEY uq_spec_date (specification_id, stock_date),
    INDEX idx_dss_date (stock_date),
    CONSTRAINT fk_dss_spec FOREIGN KEY (specification_id) REFERENCES steel_specifications(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(50) NULL,
    details JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_al_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notifications (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    type VARCHAR(50) NOT NULL,
    message VARCHAR(500) NOT NULL,
    specification_id INT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    setting_value VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO settings (setting_key, setting_value) VALUES
('edit_lock_date', ''),
('large_entry_threshold_tonnes', '50.000');

CREATE TABLE IF NOT EXISTS stock_transfers (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    specification_id INT NOT NULL,
    from_godown_id INT NOT NULL,
    to_godown_id INT NOT NULL,
    quantity_tonnes DECIMAL(12,3) NOT NULL,
    transfer_date DATE NOT NULL,
    created_by BIGINT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_st_spec FOREIGN KEY (specification_id) REFERENCES steel_specifications(id),
    CONSTRAINT fk_st_from FOREIGN KEY (from_godown_id) REFERENCES godowns(id),
    CONSTRAINT fk_st_to FOREIGN KEY (to_godown_id) REFERENCES godowns(id),
    CONSTRAINT fk_st_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

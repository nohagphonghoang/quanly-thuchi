CREATE DATABASE IF NOT EXISTS quanly_thuchi
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE quanly_thuchi;

CREATE TABLE roles (
  role_id TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(30) NOT NULL,
  description VARCHAR(255) NOT NULL DEFAULT '',
  PRIMARY KEY (role_id),
  UNIQUE KEY uq_roles_name (name)
) ENGINE=InnoDB;

CREATE TABLE users (
  user_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_id TINYINT UNSIGNED NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_email (email),
  KEY ix_users_role_active (role_id, is_active),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(role_id)
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  log_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id VARCHAR(80) NULL,
  details JSON NULL,
  ip_address VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (log_id),
  KEY ix_audit_user_created (user_id, created_at),
  KEY ix_audit_action_created (action, created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE system_error_logs (
  error_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  severity ENUM('info','warning','error','critical') NOT NULL DEFAULT 'error',
  source VARCHAR(100) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  context JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (error_id),
  KEY ix_error_severity_created (severity, created_at),
  CONSTRAINT fk_error_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE categories (
  category_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  scope_user_id BIGINT UNSIGNED GENERATED ALWAYS AS (COALESCE(user_id, 0)) VIRTUAL,
  parent_id BIGINT UNSIGNED NULL,
  name VARCHAR(100) NOT NULL,
  category_type ENUM('Thu','Chi','Chung') NOT NULL DEFAULT 'Chung',
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (category_id),
  UNIQUE KEY uq_categories_scope_name (scope_user_id, name),
  KEY ix_categories_type (category_type),
  CONSTRAINT fk_categories_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id) REFERENCES categories(category_id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE tags (
  tag_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tag_id),
  UNIQUE KEY uq_tags_user_name (user_id, name),
  CONSTRAINT fk_tags_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE wallets (
  wallet_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  wallet_type ENUM('cash','bank','ewallet','other') NOT NULL DEFAULT 'other',
  opening_balance DECIMAL(15,0) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (wallet_id),
  UNIQUE KEY uq_wallets_user_name (user_id, name),
  KEY ix_wallets_user_active (user_id, is_active),
  CONSTRAINT fk_wallets_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE transactions (
  transaction_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  wallet_id BIGINT UNSIGNED NULL,
  counter_wallet_id BIGINT UNSIGNED NULL,
  category_id BIGINT UNSIGNED NULL,
  transaction_type ENUM('Thu','Chi','Transfer') NOT NULL,
  transaction_date DATE NOT NULL,
  amount DECIMAL(15,0) NOT NULL,
  description VARCHAR(255) NOT NULL,
  reconcile_status ENUM('Unmatched','Pending','Matched') NOT NULL DEFAULT 'Unmatched',
  category_confidence DECIMAL(5,4) NOT NULL DEFAULT 0,
  category_explanation VARCHAR(255) NOT NULL DEFAULT '',
  category_source ENUM('User','ML','Default') NOT NULL DEFAULT 'Default',
  external_fingerprint VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (transaction_id),
  UNIQUE KEY uq_transactions_fingerprint (user_id, external_fingerprint),
  KEY ix_transactions_user_date (user_id, transaction_date),
  KEY ix_transactions_user_type_date (user_id, transaction_type, transaction_date),
  KEY ix_transactions_category_date (category_id, transaction_date),
  KEY ix_transactions_wallet (user_id, wallet_id),
  KEY ix_transactions_counter_wallet (user_id, counter_wallet_id),
  CONSTRAINT chk_transactions_amount CHECK (amount > 0),
  CONSTRAINT fk_transactions_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_transactions_wallet FOREIGN KEY (wallet_id) REFERENCES wallets(wallet_id) ON DELETE SET NULL,
  CONSTRAINT fk_transactions_counter_wallet FOREIGN KEY (counter_wallet_id) REFERENCES wallets(wallet_id) ON DELETE SET NULL,
  CONSTRAINT fk_transactions_category FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE transaction_tags (
  transaction_id BIGINT UNSIGNED NOT NULL,
  tag_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (transaction_id, tag_id),
  CONSTRAINT fk_tx_tags_transaction FOREIGN KEY (transaction_id) REFERENCES transactions(transaction_id) ON DELETE CASCADE,
  CONSTRAINT fk_tx_tags_tag FOREIGN KEY (tag_id) REFERENCES tags(tag_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE recurring_rules (
  rule_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  name VARCHAR(120) NOT NULL,
  amount DECIMAL(15,0) NOT NULL,
  frequency ENUM('weekly','monthly','quarterly','yearly') NOT NULL,
  next_run_date DATE NOT NULL,
  end_date DATE NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (rule_id),
  KEY ix_recurring_user_next (user_id, next_run_date, is_active),
  CONSTRAINT chk_recurring_amount CHECK (amount > 0),
  CONSTRAINT fk_recurring_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_recurring_category FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE invoices (
  invoice_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  matched_tx_id BIGINT UNSIGNED NULL,
  vendor_name VARCHAR(190) NOT NULL,
  invoice_date DATE NOT NULL,
  total_amount DECIMAL(15,0) NOT NULL DEFAULT 0,
  ocr_confidence DECIMAL(5,4) NOT NULL DEFAULT 0,
  similarity_score DECIMAL(5,4) NOT NULL DEFAULT 0,
  status ENUM('Unmatched','Pending','Matched') NOT NULL DEFAULT 'Unmatched',
  file_path VARCHAR(500) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (invoice_id),
  KEY ix_invoices_user_date (user_id, invoice_date),
  KEY ix_invoices_matched_tx (matched_tx_id),
  CONSTRAINT fk_invoices_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_invoices_transaction FOREIGN KEY (matched_tx_id) REFERENCES transactions(transaction_id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE budgets (
  budget_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  month_year CHAR(7) NOT NULL,
  limit_amount DECIMAL(15,0) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (budget_id),
  UNIQUE KEY uq_budgets_user_category_month (user_id, category_id, month_year),
  CONSTRAINT chk_budgets_amount CHECK (limit_amount >= 0),
  CONSTRAINT fk_budgets_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_budgets_category FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE saving_goals (
  goal_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  target_amount DECIMAL(15,0) NOT NULL,
  saved_amount DECIMAL(15,0) NOT NULL DEFAULT 0,
  target_date DATE NULL,
  status ENUM('active','completed','paused') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (goal_id),
  KEY ix_goals_user_status (user_id, status),
  CONSTRAINT chk_goal_amount CHECK (target_amount > 0 AND saved_amount >= 0),
  CONSTRAINT fk_goals_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE ml_models (
  model_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  model_type ENUM('category','forecast','anomaly') NOT NULL,
  version VARCHAR(40) NOT NULL,
  parameters JSON NOT NULL,
  metrics JSON NOT NULL,
  status ENUM('training','active','inactive','failed') NOT NULL DEFAULT 'inactive',
  trained_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (model_id),
  UNIQUE KEY uq_ml_model_type_version (model_type, version),
  KEY ix_ml_type_status (model_type, status)
) ENGINE=InnoDB;

CREATE TABLE training_labels (
  label_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  description VARCHAR(255) NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  source ENUM('user','admin','rule') NOT NULL DEFAULT 'user',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (label_id),
  KEY ix_labels_category_active (category_id, is_active),
  CONSTRAINT fk_labels_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_labels_category FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE expense_forecasts (
  forecast_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  model_id BIGINT UNSIGNED NULL,
  forecast_month CHAR(7) NOT NULL,
  forecast_scope ENUM('this_month','next_month') NOT NULL,
  layer ENUM('fixed','variable','seasonal') NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  item_name VARCHAR(120) NOT NULL,
  predicted_amount DECIMAL(15,0) NOT NULL,
  min_amount DECIMAL(15,0) NOT NULL,
  max_amount DECIMAL(15,0) NOT NULL,
  confidence DECIMAL(5,4) NOT NULL DEFAULT 0,
  basis VARCHAR(255) NOT NULL DEFAULT '',
  expected_date DATE NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (forecast_id),
  KEY ix_forecast_user_month_scope (user_id, forecast_month, forecast_scope),
  CONSTRAINT chk_forecast_range CHECK (predicted_amount >= 0 AND min_amount >= 0 AND min_amount <= predicted_amount AND predicted_amount <= max_amount),
  CONSTRAINT fk_forecast_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_forecast_model FOREIGN KEY (model_id) REFERENCES ml_models(model_id) ON DELETE SET NULL,
  CONSTRAINT fk_forecast_category FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE anomaly_alerts (
  alert_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  transaction_id BIGINT UNSIGNED NOT NULL,
  model_id BIGINT UNSIGNED NULL,
  score DECIMAL(7,4) NOT NULL,
  confidence DECIMAL(5,4) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  feedback ENUM('pending','correct','false_positive') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (alert_id),
  UNIQUE KEY uq_alert_transaction (transaction_id),
  KEY ix_alert_user_feedback (user_id, feedback),
  CONSTRAINT chk_alert_score CHECK (score >= 0 AND confidence BETWEEN 0 AND 1),
  CONSTRAINT fk_alert_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_alert_transaction FOREIGN KEY (transaction_id) REFERENCES transactions(transaction_id) ON DELETE CASCADE,
  CONSTRAINT fk_alert_model FOREIGN KEY (model_id) REFERENCES ml_models(model_id) ON DELETE SET NULL
) ENGINE=InnoDB;

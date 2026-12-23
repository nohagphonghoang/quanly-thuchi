ALTER TABLE transactions
  ADD COLUMN category_confidence DECIMAL(5, 4) NOT NULL DEFAULT 0,
  ADD COLUMN category_explanation VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN category_source ENUM('User', 'ML', 'Default') NOT NULL DEFAULT 'Default';

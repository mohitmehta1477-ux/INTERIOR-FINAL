-- Additive Hostinger payment support. Import into the existing CRM database.
-- Existing CRM payment/project/receipt tables must already be present.
CREATE TABLE IF NOT EXISTS hostinger_payment_links (
  payment_request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  token CHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  expires_at DATETIME(6) NOT NULL,
  submitted_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
CREATE TABLE IF NOT EXISTS hostinger_payment_proofs (
  payment_request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  file_name VARCHAR(191) NOT NULL,
  mime VARCHAR(100) NOT NULL,
  bytes MEDIUMBLOB NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
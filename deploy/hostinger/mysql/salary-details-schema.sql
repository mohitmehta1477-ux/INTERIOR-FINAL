-- Import into the existing Hostinger CRM database. Safe to re-import.
-- Optional payslip fields, employee identity snapshot and editable salary rows.
CREATE TABLE IF NOT EXISTS hostinger_salary_details (
  slip_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  details_json LONGTEXT NOT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  CONSTRAINT hostinger_salary_details_json CHECK (JSON_VALID(details_json))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

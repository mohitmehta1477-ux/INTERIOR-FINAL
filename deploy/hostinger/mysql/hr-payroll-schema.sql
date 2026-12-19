-- HRMS: attendance correction requests, reusable salary structures and each employee's pay set-up (structure, monthly gross, shift).
-- Additive and safe to import again. Shift timings, leave allowances and payroll policy are kept in the existing app_settings table.
CREATE TABLE IF NOT EXISTS hostinger_attendance_corrections (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  work_date DATE NOT NULL,
  requested_status VARCHAR(20) NOT NULL,
  requested_check_in VARCHAR(5) NULL,
  requested_check_out VARCHAR(5) NULL,
  reason VARCHAR(1000) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending',
  decided_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  decided_at DATETIME(6) NULL,
  decision_note VARCHAR(1000) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY attendance_correction_user (user_id, work_date),
  KEY attendance_correction_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS hostinger_salary_structures (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  details_json LONGTEXT NOT NULL,
  created_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY salary_structure_name (name),
  CONSTRAINT hostinger_salary_structures_json CHECK (JSON_VALID(details_json))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS hostinger_employee_pay (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  structure_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  monthly_gross DECIMAL(14,2) NOT NULL DEFAULT 0,
  shift_id VARCHAR(36) NULL,
  updated_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Import into the existing Hostinger CRM database. Safe to re-import.
-- HR-controlled sharing: a salary slip or offer letter shows in the employee's My HR only while a row exists here.
CREATE TABLE IF NOT EXISTS hostinger_hr_shares (
  kind VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  record_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  shared_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  shared_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (kind, record_id)
) ENGINE=InnoDB;

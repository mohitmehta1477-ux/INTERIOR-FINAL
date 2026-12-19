-- Import into the existing Hostinger CRM database. Safe to re-import.
-- Raw requests received from the biometric machine, exactly as sent, for protocol verification.
-- No fingerprint templates are expected or decoded; cookies and authorization headers are never stored.
CREATE TABLE IF NOT EXISTS biometric_raw_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  received_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  method VARCHAR(10) CHARACTER SET ascii NOT NULL,
  path VARCHAR(2000) NOT NULL,
  remote_ip VARCHAR(64) CHARACTER SET ascii NULL,
  headers_json TEXT NOT NULL,
  body_text MEDIUMTEXT NULL,
  body_base64 MEDIUMTEXT NULL,
  body_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY biometric_raw_requests_received (received_at)
) ENGINE=InnoDB;

-- Initial office access for protocol discovery; Super Admin can edit this without redeployment.
-- Re-import never overwrites a setting that has already been edited. Attendance remains disabled.
INSERT IGNORE INTO app_settings (`key`, `value`)
VALUES ('biometric_capture_security', '{"allowed_cidrs":["182.69.182.68/32"],"attendance_enabled":false}');

-- Additive Phase 2 support. Apply to the existing CRM database; never reimport the baseline.
CREATE TABLE IF NOT EXISTS hostinger_lead_files (
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 lead_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 kind VARCHAR(16) NOT NULL, name VARCHAR(200) NOT NULL, mime VARCHAR(100) NOT NULL,
 bytes MEDIUMBLOB NOT NULL, created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 INDEX lead_files_lead (lead_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_lead_email_jobs (
 event_key VARCHAR(191) PRIMARY KEY, recipient VARCHAR(191) NOT NULL,
 subject VARCHAR(300) NOT NULL, body TEXT NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'pending', attempts INT NOT NULL DEFAULT 0,
 available_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 sent_at DATETIME(6) NULL, created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;

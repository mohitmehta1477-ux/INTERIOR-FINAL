-- Automatic social posting: one queued post per task and platform, and short-lived media links for Instagram. Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_publish_jobs (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, file_id CHAR(36) NOT NULL,
 caption TEXT NOT NULL, title VARCHAR(100) NOT NULL, run_at DATETIME(6) NOT NULL,
 status VARCHAR(20) NOT NULL DEFAULT 'pending', attempts INT NOT NULL DEFAULT 0, failure VARCHAR(40),
 external_id VARCHAR(200), url VARCHAR(2000), claimed_at DATETIME(6), finished_at DATETIME(6),
 created_by CHAR(36) NOT NULL, created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY social_job(task_id,platform), KEY social_job_due(status,run_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_media_links (
 token_hash CHAR(64) PRIMARY KEY, file_id CHAR(36) NOT NULL, expires_at DATETIME(6) NOT NULL, KEY social_link_expiry(expires_at)
) ENGINE=InnoDB;
-- A post's extra files (carousel), video thumbnail and tags. Posts without any have no row.
CREATE TABLE IF NOT EXISTS hostinger_social_publish_options (
 job_id CHAR(36) PRIMARY KEY, extra_file_ids TEXT NOT NULL, thumbnail_file_id CHAR(36), tags TEXT NOT NULL
) ENGINE=InnoDB;
-- A post's format (regular video, Short, Reel, image, text, multi-image, carousel), YouTube visibility and how far sending has got.
CREATE TABLE IF NOT EXISTS hostinger_social_publish_formats (
 job_id CHAR(36) PRIMARY KEY, format VARCHAR(20) NOT NULL, visibility VARCHAR(20), stage VARCHAR(20)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_post_settings(job_id CHAR(36) PRIMARY KEY,settings TEXT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_channels(platform VARCHAR(20) NOT NULL, account_id VARCHAR(200) NOT NULL,account_name VARCHAR(200) NOT NULL,encrypted_credentials TEXT NOT NULL,expires_at DATETIME,checked_at DATETIME,PRIMARY KEY(platform,account_id)) ENGINE=InnoDB;
INSERT IGNORE INTO ihe_post_settings(job_id,settings) SELECT j.id,JSON_OBJECT('account',a.account_id) FROM hostinger_social_publish_jobs j JOIN hostinger_social_accounts a ON a.platform=j.platform;

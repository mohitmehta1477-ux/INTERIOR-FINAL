-- Every additive Hostinger CRM table in one file. Safe to import again: each table uses IF NOT EXISTS and no existing record is changed.
-- Import into the same database that already has profiles, user_roles, leads and projects. The project-closure safeguard (mysql/execution-closure-schema.sql) is a separate one-time import.

-- ===== hostinger-login-tables.sql =====
-- Additive Hostinger login setup. Apply to the existing CRM database; do not reimport the baseline.
-- No users, passwords or sessions are seeded. Existing ownership UUIDs must be preserved.
CREATE TABLE IF NOT EXISTS `hostinger_identities` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `password_hash` VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `email_verified_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `hostinger_identity_email_unique` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `hostinger_sessions` (
  `token_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `expires_at` DATETIME(6) NOT NULL,
  `revoked_at` DATETIME(6) NULL,
  PRIMARY KEY (`token_hash`),
  KEY `hostinger_sessions_user` (`user_id`),
  CONSTRAINT `hostinger_sessions_identity_fk` FOREIGN KEY (`user_id`) REFERENCES `hostinger_identities` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- Roles remain in the existing separate user_roles table, never profile metadata.
-- Profile/role-to-identity FK additions wait for a reconciled identity import.
-- Hostinger-only additive schema. Contains no account or customer records.
CREATE TABLE IF NOT EXISTS `hostinger_rate_limits` (
  `key_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `window_start` DATETIME(6) NOT NULL,
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`key_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
-- ===== mysql/rate-limit-schema.sql =====
-- Hostinger-only additive schema. Contains no account or customer records.
CREATE TABLE IF NOT EXISTS `hostinger_rate_limits` (
  `key_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `window_start` DATETIME(6) NOT NULL,
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`key_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
-- ===== mysql/lead-support-schema.sql =====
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

-- ===== mysql/quotation-schema.sql =====
-- Additive quotation review state; existing CRM data is not replaced.
CREATE TABLE IF NOT EXISTS hostinger_quotation_reviews (
 quotation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 requested_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 reviewer_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 status VARCHAR(24) NOT NULL,
 gst_required BOOLEAN NOT NULL,
 discount_required BOOLEAN NOT NULL,
 reviewed_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 reviewed_at DATETIME(6) NULL,
 note VARCHAR(500) NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;

-- ===== mysql/payment-schema.sql =====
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
-- ===== mysql/task-schema.sql =====
-- Hostinger-only additive schema for private task completion files. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_task_files` (
  `task_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `file_name` VARCHAR(200) NOT NULL,
  `mime` VARCHAR(120) NOT NULL,
  `bytes` MEDIUMBLOB NOT NULL,
  `uploaded_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- ===== mysql/handover-schema.sql =====
-- Hostinger-only additive schema: private handover documents and customer review links. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_handover_files` (
  `handover_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mime` VARCHAR(120) NOT NULL,
  `bytes` MEDIUMBLOB NOT NULL,
  PRIMARY KEY (`handover_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
CREATE TABLE IF NOT EXISTS `hostinger_handover_links` (
  `handover_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token` CHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `expires_at` DATETIME(6) NOT NULL,
  PRIMARY KEY (`handover_id`),
  UNIQUE KEY `hostinger_handover_links_token` (`token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- ===== mysql/date-request-schema.sql =====
-- Hostinger-only additive schema: customer approval links for completion date changes. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_date_request_links` (
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token` CHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `expires_at` DATETIME(6) NOT NULL,
  PRIMARY KEY (`request_id`),
  UNIQUE KEY `hostinger_date_request_links_token` (`token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- ===== mysql/customer-schema.sql =====
-- Additive customer email-invitation support. Import into the Hostinger CRM database.
CREATE TABLE IF NOT EXISTS hostinger_customer_invites (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  expires_at DATETIME(6) NOT NULL,
  used_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT hostinger_customer_invite_identity FOREIGN KEY (user_id) REFERENCES hostinger_identities(id)
) ENGINE=InnoDB;
-- ===== mysql/hr-schema.sql =====
-- Hostinger-only additive schema for private employee document files. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_employee_document_files` (
  `document_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mime` VARCHAR(120) NOT NULL,
  `bytes` MEDIUMBLOB NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`document_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- ===== mysql/escalation-schema.sql =====
-- Hostinger-only additive schema for private customer issue files. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_escalation_files` (
  `attachment_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mime` VARCHAR(120) NOT NULL,
  `bytes` MEDIUMBLOB NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`attachment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- ===== mysql/site-visit-schema.sql =====
-- Additive Hostinger table: private site visit photos (never public links).
CREATE TABLE IF NOT EXISTS hostinger_site_visit_photos (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  update_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  project_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  file_name VARCHAR(200) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  bytes LONGBLOB NOT NULL,
  uploaded_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY hostinger_site_visit_photos_update (update_id),
  KEY hostinger_site_visit_photos_project (project_id)
) ENGINE=InnoDB;

-- ===== mysql/password-reset-schema.sql =====
-- Additive Hostinger table: one-time email password reset links (only token hashes are stored).
CREATE TABLE IF NOT EXISTS hostinger_password_resets (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  expires_at DATETIME(6) NOT NULL,
  used_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT hostinger_password_reset_identity FOREIGN KEY (user_id) REFERENCES hostinger_identities(id)
) ENGINE=InnoDB;

-- ===== salary-details-schema.sql =====
-- Import into the existing Hostinger CRM database. Safe to re-import.
-- Optional payslip fields, employee identity snapshot and editable salary rows.
CREATE TABLE IF NOT EXISTS hostinger_salary_details (
  slip_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  details_json LONGTEXT NOT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  CONSTRAINT hostinger_salary_details_json CHECK (JSON_VALID(details_json))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== mysql/hr-share-schema.sql =====
-- Import into the existing Hostinger CRM database. Safe to re-import.
-- HR-controlled sharing: a salary slip or offer letter shows in the employee's My HR only while a row exists here.
CREATE TABLE IF NOT EXISTS hostinger_hr_shares (
  kind VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  record_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  shared_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  shared_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (kind, record_id)
) ENGINE=InnoDB;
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
-- Social work is isolated from customer project tasks. Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_tasks (
 id CHAR(36) PRIMARY KEY, department_id CHAR(36) NOT NULL, manager_id CHAR(36) NOT NULL, assignee_id CHAR(36) NOT NULL,
 title VARCHAR(200) NOT NULL, category VARCHAR(30) NOT NULL, priority VARCHAR(20) NOT NULL,
 instructions TEXT NOT NULL, start_at DATETIME(6) NOT NULL, deadline DATETIME(6) NOT NULL, target INT NOT NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'assigned', started_at DATETIME(6), submitted_at DATETIME(6), approved_at DATETIME(6), completed_at DATETIME(6),
 quality INT, delivered INT NOT NULL DEFAULT 0, submissions INT NOT NULL DEFAULT 0, revisions INT NOT NULL DEFAULT 0,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_scope(department_id,assignee_id), KEY social_deadline(deadline)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_events (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, actor_id CHAR(36) NOT NULL, action VARCHAR(40) NOT NULL, note TEXT NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_events(task_id,created_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_files (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, name VARCHAR(200) NOT NULL, mime VARCHAR(100) NOT NULL, bytes LONGBLOB NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_files(task_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_publications (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, scheduled_at DATETIME(6), published_at DATETIME(6), url VARCHAR(2000),
 status VARCHAR(30) NOT NULL, UNIQUE KEY social_platform(task_id,platform)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_accounts (
 platform VARCHAR(20) PRIMARY KEY, account_id VARCHAR(200) NOT NULL, encrypted_credentials TEXT NOT NULL, updated_by CHAR(36) NOT NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;

-- ===== mysql/social-publish-schema.sql =====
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
-- ===== mysql/social-workflow-schema.sql =====
-- Social Media & Marketing: video shoots, subtasks, time tracking, deadline requests, recurring work, targets and platform analytics.
-- Additive and safe to import again. Existing social tables are not changed.
CREATE TABLE IF NOT EXISTS hostinger_social_task_extras (
 task_id CHAR(36) PRIMARY KEY, group_id CHAR(36), needs_shoot TINYINT(1) NOT NULL DEFAULT 0, videographer_id CHAR(36),
 shoot_status VARCHAR(20), shoot_location VARCHAR(300), footage_url VARCHAR(2000), footage_at DATETIME(6),
 blocked_by CHAR(36), recurring_id CHAR(36), KEY social_extra_videographer(videographer_id), KEY social_extra_group(group_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_file_meta (
 file_id CHAR(36) PRIMARY KEY, kind VARCHAR(20) NOT NULL, uploaded_by CHAR(36) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_subtasks (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, title VARCHAR(200) NOT NULL, position INT NOT NULL,
 after_previous TINYINT(1) NOT NULL DEFAULT 0, done_at DATETIME(6), done_by CHAR(36),
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_subtasks(task_id,position)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_time_entries (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL,
 started_at DATETIME(6) NOT NULL, ended_at DATETIME(6), KEY social_time_task(task_id), KEY social_time_user(user_id,started_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_deadline_requests (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, requested_by CHAR(36) NOT NULL, requested_deadline DATETIME(6) NOT NULL,
 reason TEXT NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending', decided_by CHAR(36), decided_at DATETIME(6), decision_note TEXT,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_deadline_requests(task_id,status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_recurring (
 id CHAR(36) PRIMARY KEY, department_id CHAR(36) NOT NULL, manager_id CHAR(36) NOT NULL, assignee_id CHAR(36) NOT NULL,
 title VARCHAR(200) NOT NULL, category VARCHAR(30) NOT NULL, priority VARCHAR(20) NOT NULL, instructions TEXT NOT NULL, target INT NOT NULL,
 frequency VARCHAR(10) NOT NULL, duration_hours INT NOT NULL, next_run DATETIME(6) NOT NULL, active TINYINT(1) NOT NULL DEFAULT 1,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_recurring_due(active,next_run)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_targets (
 user_id CHAR(36) NOT NULL, period VARCHAR(10) NOT NULL, units INT NOT NULL, set_by CHAR(36) NOT NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY (user_id,period)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_post_analytics (
 task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, external_id VARCHAR(200) NOT NULL,
 views BIGINT, likes BIGINT, comments BIGINT, shares BIGINT, reach BIGINT,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (task_id,platform)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_account_analytics (
 platform VARCHAR(20) NOT NULL, day DATE NOT NULL, followers BIGINT, views BIGINT, posts BIGINT,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (platform,day)
) ENGINE=InnoDB;
-- Large social media files: the bytes live in a private folder on the server, never in the database or the public
-- web folder. These tables hold only what is known about each file and each upload in progress. Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_file_store (
 file_id CHAR(36) PRIMARY KEY, storage_key VARCHAR(120) NOT NULL, size BIGINT NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), UNIQUE KEY social_store_key(storage_key)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_uploads (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, kind VARCHAR(20) NOT NULL,
 name VARCHAR(200) NOT NULL, mime VARCHAR(100) NOT NULL, size BIGINT NOT NULL, chunk_size INT NOT NULL,
 received BIGINT NOT NULL DEFAULT 0, status VARCHAR(20) NOT NULL DEFAULT 'uploading', file_id CHAR(36),
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 KEY social_upload_task(task_id), KEY social_upload_stale(status,updated_at)
) ENGINE=InnoDB;
-- Real account connections: the company's own Google and Meta app settings, sign-in attempts in progress and what
-- is known about each connected account. Secrets and tokens are stored sealed. Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_apps (
 provider VARCHAR(20) PRIMARY KEY, client_id VARCHAR(300) NOT NULL, encrypted_secret TEXT NOT NULL,
 updated_by CHAR(36) NOT NULL, updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_oauth_states (
 state_hash CHAR(64) PRIMARY KEY, platform VARCHAR(20) NOT NULL, user_id CHAR(36) NOT NULL, expires_at DATETIME(6) NOT NULL,
 encrypted_grant MEDIUMTEXT, created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 KEY social_oauth_user(user_id,platform), KEY social_oauth_expiry(expires_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_connections (
 platform VARCHAR(20) PRIMARY KEY, account_name VARCHAR(200) NOT NULL, method VARCHAR(20) NOT NULL DEFAULT 'oauth',
 token_expires_at DATETIME(6), connected_by CHAR(36) NOT NULL, connected_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 last_sync_at DATETIME(6), last_error VARCHAR(40), needs_reconnect TINYINT NOT NULL DEFAULT 0, renewed_at DATETIME(6)
) ENGINE=InnoDB;

-- ===== mysql/social-worktype-schema.sql =====
-- Social Media & Marketing: the kind of work a task is (video shoot, editing, design...). Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_social_task_types (
 task_id CHAR(36) PRIMARY KEY, work_type VARCHAR(30) NOT NULL, KEY social_work_type(work_type)
) ENGINE=InnoDB;

-- ===== mysql/social-reminders-schema.sql =====
-- Social Media & Marketing: which automatic reminder already went to whom, so none is sent twice. Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_social_reminders (
 ref VARCHAR(40) NOT NULL, kind VARCHAR(20) NOT NULL, mark VARCHAR(40) NOT NULL, user_id CHAR(36) NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY (ref,kind,mark,user_id)
) ENGINE=InnoDB;

-- ===== mysql/social-analytics-schema.sql =====
-- Social Media & Marketing: the connected accounts' own latest posts with the figures the platforms report,
-- including posts made outside the CRM. Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_social_platform_posts (
 platform VARCHAR(20) NOT NULL, external_id VARCHAR(200) NOT NULL, title VARCHAR(200) NOT NULL DEFAULT '', url VARCHAR(500),
 published_at DATETIME(6), views BIGINT, likes BIGINT, comments BIGINT, shares BIGINT, reach BIGINT,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (platform,external_id), KEY social_platform_posts_day(platform,published_at)
) ENGINE=InnoDB;

-- ===== mysql/social-insights-schema.sql =====
-- Social Media analytics dashboard: day-by-day figures as the platforms report them, each video's figures per day,
-- the picture, length and kind of every post, and when each account was last read. Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_social_daily_metrics (
 platform VARCHAR(20) NOT NULL, day DATE NOT NULL, metric VARCHAR(40) NOT NULL, value DOUBLE NOT NULL,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (platform,day,metric)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_post_daily (
 platform VARCHAR(20) NOT NULL, external_id VARCHAR(200) NOT NULL, day DATE NOT NULL,
 views BIGINT, watch_minutes DOUBLE, likes BIGINT, comments BIGINT, shares BIGINT, subscribers BIGINT,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (platform,external_id,day), KEY social_post_daily_day(platform,day)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_post_details (
 platform VARCHAR(20) NOT NULL, external_id VARCHAR(200) NOT NULL, thumbnail_url VARCHAR(1000), duration_seconds INT, kind VARCHAR(20),
 PRIMARY KEY (platform,external_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_sync_state (
 platform VARCHAR(20) PRIMARY KEY, last_attempt_at DATETIME(6), last_success_at DATETIME(6), last_error VARCHAR(40)
) ENGINE=InnoDB;

-- ===== mysql/ads-schema.sql =====
-- Ad campaigns (Meta Ads, Google Ads) inside Social Media & Marketing. Additive and safe to import again.
-- A campaign belongs to one Marketing task; tokens and the Google Ads developer token are stored sealed.
CREATE TABLE IF NOT EXISTS hostinger_ads_settings (
 name VARCHAR(40) PRIMARY KEY, encrypted_value TEXT NOT NULL, updated_by CHAR(36) NOT NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_ads_accounts (
 provider VARCHAR(20) PRIMARY KEY, account_id VARCHAR(100) NOT NULL, account_name VARCHAR(200) NOT NULL, currency VARCHAR(10) NOT NULL DEFAULT '',
 encrypted_credentials MEDIUMTEXT NOT NULL, token_expires_at DATETIME(6), connected_by CHAR(36) NOT NULL,
 connected_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), last_sync_at DATETIME(6), last_error VARCHAR(40),
 needs_reconnect TINYINT NOT NULL DEFAULT 0, renewed_at DATETIME(6)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_ads_campaigns (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, code VARCHAR(20) NOT NULL, provider VARCHAR(20) NOT NULL, name VARCHAR(200) NOT NULL DEFAULT '',
 status VARCHAR(20) NOT NULL DEFAULT 'draft', details MEDIUMTEXT NOT NULL, external TEXT, currency VARCHAR(10) NOT NULL DEFAULT '',
 last_error VARCHAR(40), last_error_detail VARCHAR(300), created_by CHAR(36) NOT NULL, launched_by CHAR(36), launched_at DATETIME(6),
 synced_at DATETIME(6), leads_synced_at DATETIME(6), created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY ads_campaign_task(task_id), UNIQUE KEY ads_campaign_code(code), KEY ads_campaign_status(status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_ads_metrics (
 campaign_id CHAR(36) NOT NULL, day DATE NOT NULL, impressions BIGINT NOT NULL DEFAULT 0, clicks BIGINT NOT NULL DEFAULT 0,
 spend DECIMAL(18,2) NOT NULL DEFAULT 0, results BIGINT NOT NULL DEFAULT 0, fetched_at DATETIME(6) NOT NULL,
 PRIMARY KEY (campaign_id,day)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_ads_leads (
 lead_id CHAR(36) PRIMARY KEY, campaign_id CHAR(36) NOT NULL, provider VARCHAR(20) NOT NULL, external_id VARCHAR(100),
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY ads_lead_external(provider,external_id), KEY ads_lead_campaign(campaign_id,created_at)
) ENGINE=InnoDB;

-- ===== mysql/social-post-text-schema.sql =====
-- What a Manager wrote for a post on one platform: its title, caption and keywords. Posts without any have no row. Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_publication_text (
 task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, title VARCHAR(200) NOT NULL, caption TEXT NOT NULL, keywords VARCHAR(500) NOT NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (task_id,platform)
) ENGINE=InnoDB;

-- ===== mysql/social-publish-log-schema.sql =====
-- Every attempt to publish a post: what happened, the reason and the platform's own words (shortened, without tokens). Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_publish_log (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, attempt INT NOT NULL DEFAULT 0,
 outcome VARCHAR(20) NOT NULL, reason VARCHAR(40), detail VARCHAR(300),
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_publish_log(task_id,created_at)
) ENGINE=InnoDB;

-- ===== mysql/hr-payroll-schema.sql =====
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

-- ===== mysql/ads-budget-schema.sql =====
-- Ad campaigns: a request to raise a launched campaign's daily budget, applied at the platform only after approval.
-- Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_ads_budget_requests (
 id CHAR(36) PRIMARY KEY, campaign_id CHAR(36) NOT NULL, from_budget DECIMAL(14,2) NOT NULL, to_budget DECIMAL(14,2) NOT NULL,
 reason VARCHAR(500) NOT NULL DEFAULT '', status VARCHAR(10) NOT NULL DEFAULT 'pending', requested_by CHAR(36) NOT NULL,
 decided_by CHAR(36), decided_at DATETIME(6), failure VARCHAR(300), created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 KEY ads_budget_campaign(campaign_id,status)
) ENGINE=InnoDB;
-- More than one ad account per platform, and campaigns created directly at Meta or Google. Additive and safe to import again.
-- The first account of each platform stays in hostinger_ads_accounts; nothing existing is moved or changed.
CREATE TABLE IF NOT EXISTS hostinger_ads_more_accounts (
 provider VARCHAR(20) NOT NULL, account_id VARCHAR(100) NOT NULL, account_name VARCHAR(200) NOT NULL, currency VARCHAR(10) NOT NULL DEFAULT '',
 encrypted_credentials MEDIUMTEXT NOT NULL, token_expires_at DATETIME(6), connected_by CHAR(36) NOT NULL,
 connected_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), last_sync_at DATETIME(6), last_error VARCHAR(40),
 needs_reconnect TINYINT NOT NULL DEFAULT 0, renewed_at DATETIME(6),
 PRIMARY KEY (provider,account_id)
) ENGINE=InnoDB;
-- One row per campaign found at the platform that the CRM did not launch. Its daily figures go into hostinger_ads_metrics
-- and its leads into hostinger_ads_leads under this row's id, so both keep their existing no-duplicate keys.
CREATE TABLE IF NOT EXISTS hostinger_ads_external_campaigns (
 id CHAR(36) PRIMARY KEY, provider VARCHAR(20) NOT NULL, account_id VARCHAR(100) NOT NULL, external_id VARCHAR(100) NOT NULL,
 name VARCHAR(300) NOT NULL DEFAULT '', status VARCHAR(20) NOT NULL DEFAULT 'active', kind VARCHAR(60) NOT NULL DEFAULT '',
 daily_budget DECIMAL(18,2), currency VARCHAR(10) NOT NULL DEFAULT '',
 first_seen_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), synced_at DATETIME(6),
 UNIQUE KEY ads_external_campaign(provider,account_id,external_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_ads_account_sync (
 provider VARCHAR(20) NOT NULL, account_id VARCHAR(100) NOT NULL, synced_at DATETIME(6) NOT NULL, last_error VARCHAR(40),
 campaigns INT NOT NULL DEFAULT 0,
 PRIMARY KEY (provider,account_id)
) ENGINE=InnoDB;

-- Preserve CRM removal across subsequent platform reads. No customer data.
CREATE TABLE IF NOT EXISTS hostinger_ads_exclusions (
 provider VARCHAR(20) NOT NULL, account_id VARCHAR(100) NOT NULL, external_id VARCHAR(100) NOT NULL,
 removed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(provider,account_id,external_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_post_settings(job_id CHAR(36) PRIMARY KEY,settings TEXT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_growth_log(id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,kind VARCHAR(50) NOT NULL,ref VARCHAR(120) NOT NULL,stamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,detail VARCHAR(400) NOT NULL, UNIQUE KEY event_once(kind,ref),KEY(stamp)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_templates(id CHAR(36) PRIMARY KEY,owner_id CHAR(36) NOT NULL,title VARCHAR(80) NOT NULL,caption TEXT NOT NULL,tags TEXT NOT NULL,KEY(owner_id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_digest(owner_id CHAR(36) PRIMARY KEY,frequency VARCHAR(12) NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_channels(platform VARCHAR(20) NOT NULL, account_id VARCHAR(200) NOT NULL,account_name VARCHAR(200) NOT NULL,encrypted_credentials TEXT NOT NULL,expires_at DATETIME,checked_at DATETIME,PRIMARY KEY(platform,account_id)) ENGINE=InnoDB;
INSERT IGNORE INTO ihe_post_settings(job_id,settings) SELECT j.id,JSON_OBJECT('account',a.account_id) FROM hostinger_social_publish_jobs j JOIN hostinger_social_accounts a ON a.platform=j.platform;
CREATE TABLE IF NOT EXISTS ihe_public_points(task_id CHAR(36) PRIMARY KEY,points TEXT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_bin (id CHAR(36) PRIMARY KEY,kind VARCHAR(25) NOT NULL,label VARCHAR(220) NOT NULL,parent_id CHAR(36), expires DATETIME NOT NULL,KEY(expires)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_bin_rows (seq BIGINT AUTO_INCREMENT PRIMARY KEY,bin_id CHAR(36) NOT NULL,source_name VARCHAR(80) NOT NULL,payload LONGTEXT NOT NULL,KEY(bin_id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_quality (lead_ref CHAR(36) PRIMARY KEY,rating VARCHAR(24) NOT NULL,owner_id CHAR(36) NOT NULL,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_threads (id CHAR(36) PRIMARY KEY,network VARCHAR(16) NOT NULL,destination VARCHAR(80) NOT NULL,peer VARCHAR(80) NOT NULL,owner_id CHAR(36),inbound DATETIME NOT NULL,answered DATETIME,alerted DATETIME,UNIQUE KEY conversation(network,destination,peer), KEY(owner_id,inbound)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_messages (id CHAR(64) PRIMARY KEY,thread_id CHAR(36) NOT NULL,body TEXT NOT NULL,sent DATETIME(6) NOT NULL,actor_id CHAR(36),state VARCHAR(20) NOT NULL,KEY(thread_id,sent)) ENGINE=InnoDB;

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

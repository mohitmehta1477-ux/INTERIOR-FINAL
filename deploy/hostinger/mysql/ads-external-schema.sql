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

-- Preserve CRM removal across subsequent platform reads. No customer data.
CREATE TABLE IF NOT EXISTS hostinger_ads_exclusions (
 provider VARCHAR(20) NOT NULL, account_id VARCHAR(100) NOT NULL, external_id VARCHAR(100) NOT NULL,
 removed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(provider,account_id,external_id)
) ENGINE=InnoDB;

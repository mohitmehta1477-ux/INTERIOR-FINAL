-- Ad campaigns: a request to raise a launched campaign's daily budget, applied at the platform only after approval.
-- Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_ads_budget_requests (
 id CHAR(36) PRIMARY KEY, campaign_id CHAR(36) NOT NULL, from_budget DECIMAL(14,2) NOT NULL, to_budget DECIMAL(14,2) NOT NULL,
 reason VARCHAR(500) NOT NULL DEFAULT '', status VARCHAR(10) NOT NULL DEFAULT 'pending', requested_by CHAR(36) NOT NULL,
 decided_by CHAR(36), decided_at DATETIME(6), failure VARCHAR(300), created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 KEY ads_budget_campaign(campaign_id,status)
) ENGINE=InnoDB;

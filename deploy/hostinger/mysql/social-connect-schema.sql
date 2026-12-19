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

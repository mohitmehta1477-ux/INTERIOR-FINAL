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
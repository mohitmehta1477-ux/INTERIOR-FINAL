-- Hostinger-only auth foundation; apply AFTER mysql-baseline.sql to a new staging database.
-- No users, passwords or sessions are seeded. Existing ownership UUIDs must be preserved.
CREATE TABLE `hostinger_identities` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `password_hash` VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `email_verified_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `hostinger_identity_email_unique` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `hostinger_sessions` (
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
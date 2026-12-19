-- Additive customer email-invitation support. Import into the Hostinger CRM database.
CREATE TABLE IF NOT EXISTS hostinger_customer_invites (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  expires_at DATETIME(6) NOT NULL,
  used_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT hostinger_customer_invite_identity FOREIGN KEY (user_id) REFERENCES hostinger_identities(id)
) ENGINE=InnoDB;
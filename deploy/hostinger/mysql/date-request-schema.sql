-- Hostinger-only additive schema: customer approval links for completion date changes. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_date_request_links` (
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token` CHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `expires_at` DATETIME(6) NOT NULL,
  PRIMARY KEY (`request_id`),
  UNIQUE KEY `hostinger_date_request_links_token` (`token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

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

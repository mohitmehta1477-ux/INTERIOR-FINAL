-- Hostinger-only additive schema for private employee document files. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_employee_document_files` (
  `document_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mime` VARCHAR(120) NOT NULL,
  `bytes` MEDIUMBLOB NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`document_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

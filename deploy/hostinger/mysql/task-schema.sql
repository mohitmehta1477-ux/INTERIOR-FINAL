-- Hostinger-only additive schema for private task completion files. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_task_files` (
  `task_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `file_name` VARCHAR(200) NOT NULL,
  `mime` VARCHAR(120) NOT NULL,
  `bytes` MEDIUMBLOB NOT NULL,
  `uploaded_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

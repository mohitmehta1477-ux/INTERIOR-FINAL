-- Additive Hostinger table: private site visit photos (never public links).
CREATE TABLE IF NOT EXISTS hostinger_site_visit_photos (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  update_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  project_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  file_name VARCHAR(200) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  bytes LONGBLOB NOT NULL,
  uploaded_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY hostinger_site_visit_photos_update (update_id),
  KEY hostinger_site_visit_photos_project (project_id)
) ENGINE=InnoDB;

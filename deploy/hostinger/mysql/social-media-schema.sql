-- Large social media files: the bytes live in a private folder on the server, never in the database or the public
-- web folder. These tables hold only what is known about each file and each upload in progress. Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_file_store (
 file_id CHAR(36) PRIMARY KEY, storage_key VARCHAR(120) NOT NULL, size BIGINT NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), UNIQUE KEY social_store_key(storage_key)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_uploads (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, kind VARCHAR(20) NOT NULL,
 name VARCHAR(200) NOT NULL, mime VARCHAR(100) NOT NULL, size BIGINT NOT NULL, chunk_size INT NOT NULL,
 received BIGINT NOT NULL DEFAULT 0, status VARCHAR(20) NOT NULL DEFAULT 'uploading', file_id CHAR(36),
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 KEY social_upload_task(task_id), KEY social_upload_stale(status,updated_at)
) ENGINE=InnoDB;

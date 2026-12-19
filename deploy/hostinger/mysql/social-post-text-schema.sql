-- What a Manager wrote for a post on one platform: its title, caption and keywords. Posts without any have no row. Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_publication_text (
 task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, title VARCHAR(200) NOT NULL, caption TEXT NOT NULL, keywords VARCHAR(500) NOT NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (task_id,platform)
) ENGINE=InnoDB;

-- Every attempt to publish a post: what happened, the reason and the platform's own words (shortened, without tokens). Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_publish_log (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, attempt INT NOT NULL DEFAULT 0,
 outcome VARCHAR(20) NOT NULL, reason VARCHAR(40), detail VARCHAR(300),
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_publish_log(task_id,created_at)
) ENGINE=InnoDB;

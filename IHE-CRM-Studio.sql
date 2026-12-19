-- Preserve CRM removal across subsequent platform reads. No customer data.
CREATE TABLE IF NOT EXISTS hostinger_ads_exclusions (
 provider VARCHAR(20) NOT NULL, account_id VARCHAR(100) NOT NULL, external_id VARCHAR(100) NOT NULL,
 removed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(provider,account_id,external_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_post_settings(job_id CHAR(36) PRIMARY KEY,settings TEXT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_growth_log(id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,kind VARCHAR(50) NOT NULL,ref VARCHAR(120) NOT NULL,stamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,detail VARCHAR(400) NOT NULL, UNIQUE KEY event_once(kind,ref),KEY(stamp)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_templates(id CHAR(36) PRIMARY KEY,owner_id CHAR(36) NOT NULL,title VARCHAR(80) NOT NULL,caption TEXT NOT NULL,tags TEXT NOT NULL,KEY(owner_id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_digest(owner_id CHAR(36) PRIMARY KEY,frequency VARCHAR(12) NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_channels(platform VARCHAR(20) NOT NULL, account_id VARCHAR(200) NOT NULL,account_name VARCHAR(200) NOT NULL,encrypted_credentials TEXT NOT NULL,expires_at DATETIME,checked_at DATETIME,PRIMARY KEY(platform,account_id)) ENGINE=InnoDB;
INSERT IGNORE INTO ihe_post_settings(job_id,settings) SELECT j.id,JSON_OBJECT('account',a.account_id) FROM hostinger_social_publish_jobs j JOIN hostinger_social_accounts a ON a.platform=j.platform;
CREATE TABLE IF NOT EXISTS ihe_public_points(task_id CHAR(36) PRIMARY KEY,points TEXT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_bin (id CHAR(36) PRIMARY KEY,kind VARCHAR(25) NOT NULL,label VARCHAR(220) NOT NULL,parent_id CHAR(36), expires DATETIME NOT NULL,KEY(expires)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_bin_rows (seq BIGINT AUTO_INCREMENT PRIMARY KEY,bin_id CHAR(36) NOT NULL,source_name VARCHAR(80) NOT NULL,payload LONGTEXT NOT NULL,KEY(bin_id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_quality (lead_ref CHAR(36) PRIMARY KEY,rating VARCHAR(24) NOT NULL,owner_id CHAR(36) NOT NULL,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_threads (id CHAR(36) PRIMARY KEY,network VARCHAR(16) NOT NULL,destination VARCHAR(80) NOT NULL,peer VARCHAR(80) NOT NULL,owner_id CHAR(36),inbound DATETIME NOT NULL,answered DATETIME,alerted DATETIME,UNIQUE KEY conversation(network,destination,peer), KEY(owner_id,inbound)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ihe_messages (id CHAR(64) PRIMARY KEY,thread_id CHAR(36) NOT NULL,body TEXT NOT NULL,sent DATETIME(6) NOT NULL,actor_id CHAR(36),state VARCHAR(20) NOT NULL,KEY(thread_id,sent)) ENGINE=InnoDB;

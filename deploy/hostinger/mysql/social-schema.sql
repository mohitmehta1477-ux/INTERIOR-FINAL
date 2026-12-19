-- Social work is isolated from customer project tasks. Re-import is safe.
CREATE TABLE IF NOT EXISTS hostinger_social_tasks (
 id CHAR(36) PRIMARY KEY, department_id CHAR(36) NOT NULL, manager_id CHAR(36) NOT NULL, assignee_id CHAR(36) NOT NULL,
 title VARCHAR(200) NOT NULL, category VARCHAR(30) NOT NULL, priority VARCHAR(20) NOT NULL,
 instructions TEXT NOT NULL, start_at DATETIME(6) NOT NULL, deadline DATETIME(6) NOT NULL, target INT NOT NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'assigned', started_at DATETIME(6), submitted_at DATETIME(6), approved_at DATETIME(6), completed_at DATETIME(6),
 quality INT, delivered INT NOT NULL DEFAULT 0, submissions INT NOT NULL DEFAULT 0, revisions INT NOT NULL DEFAULT 0,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_scope(department_id,assignee_id), KEY social_deadline(deadline)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_events (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, actor_id CHAR(36) NOT NULL, action VARCHAR(40) NOT NULL, note TEXT NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_events(task_id,created_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_files (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, name VARCHAR(200) NOT NULL, mime VARCHAR(100) NOT NULL, bytes LONGBLOB NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_files(task_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_publications (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, scheduled_at DATETIME(6), published_at DATETIME(6), url VARCHAR(2000),
 status VARCHAR(30) NOT NULL, UNIQUE KEY social_platform(task_id,platform)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_accounts (
 platform VARCHAR(20) PRIMARY KEY, account_id VARCHAR(200) NOT NULL, encrypted_credentials TEXT NOT NULL, updated_by CHAR(36) NOT NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;

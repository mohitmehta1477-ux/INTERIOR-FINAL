-- Social Media & Marketing: video shoots, subtasks, time tracking, deadline requests, recurring work, targets and platform analytics.
-- Additive and safe to import again. Existing social tables are not changed.
CREATE TABLE IF NOT EXISTS hostinger_social_task_extras (
 task_id CHAR(36) PRIMARY KEY, group_id CHAR(36), needs_shoot TINYINT(1) NOT NULL DEFAULT 0, videographer_id CHAR(36),
 shoot_status VARCHAR(20), shoot_location VARCHAR(300), footage_url VARCHAR(2000), footage_at DATETIME(6),
 blocked_by CHAR(36), recurring_id CHAR(36), KEY social_extra_videographer(videographer_id), KEY social_extra_group(group_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_file_meta (
 file_id CHAR(36) PRIMARY KEY, kind VARCHAR(20) NOT NULL, uploaded_by CHAR(36) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_subtasks (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, title VARCHAR(200) NOT NULL, position INT NOT NULL,
 after_previous TINYINT(1) NOT NULL DEFAULT 0, done_at DATETIME(6), done_by CHAR(36),
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_subtasks(task_id,position)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_time_entries (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL,
 started_at DATETIME(6) NOT NULL, ended_at DATETIME(6), KEY social_time_task(task_id), KEY social_time_user(user_id,started_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_deadline_requests (
 id CHAR(36) PRIMARY KEY, task_id CHAR(36) NOT NULL, requested_by CHAR(36) NOT NULL, requested_deadline DATETIME(6) NOT NULL,
 reason TEXT NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending', decided_by CHAR(36), decided_at DATETIME(6), decision_note TEXT,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_deadline_requests(task_id,status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_recurring (
 id CHAR(36) PRIMARY KEY, department_id CHAR(36) NOT NULL, manager_id CHAR(36) NOT NULL, assignee_id CHAR(36) NOT NULL,
 title VARCHAR(200) NOT NULL, category VARCHAR(30) NOT NULL, priority VARCHAR(20) NOT NULL, instructions TEXT NOT NULL, target INT NOT NULL,
 frequency VARCHAR(10) NOT NULL, duration_hours INT NOT NULL, next_run DATETIME(6) NOT NULL, active TINYINT(1) NOT NULL DEFAULT 1,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), KEY social_recurring_due(active,next_run)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_targets (
 user_id CHAR(36) NOT NULL, period VARCHAR(10) NOT NULL, units INT NOT NULL, set_by CHAR(36) NOT NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY (user_id,period)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_post_analytics (
 task_id CHAR(36) NOT NULL, platform VARCHAR(20) NOT NULL, external_id VARCHAR(200) NOT NULL,
 views BIGINT, likes BIGINT, comments BIGINT, shares BIGINT, reach BIGINT,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (task_id,platform)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_account_analytics (
 platform VARCHAR(20) NOT NULL, day DATE NOT NULL, followers BIGINT, views BIGINT, posts BIGINT,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (platform,day)
) ENGINE=InnoDB;

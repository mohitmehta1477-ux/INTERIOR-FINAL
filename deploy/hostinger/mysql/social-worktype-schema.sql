-- Social Media & Marketing: the kind of work a task is (video shoot, editing, design...). Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_social_task_types (
 task_id CHAR(36) PRIMARY KEY, work_type VARCHAR(30) NOT NULL, KEY social_work_type(work_type)
) ENGINE=InnoDB;

-- Social Media & Marketing: which automatic reminder already went to whom, so none is sent twice. Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_social_reminders (
 ref VARCHAR(40) NOT NULL, kind VARCHAR(20) NOT NULL, mark VARCHAR(40) NOT NULL, user_id CHAR(36) NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY (ref,kind,mark,user_id)
) ENGINE=InnoDB;

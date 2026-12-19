-- Social Media analytics dashboard: day-by-day figures as the platforms report them, each video's figures per day,
-- the picture, length and kind of every post, and when each account was last read. Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_social_daily_metrics (
 platform VARCHAR(20) NOT NULL, day DATE NOT NULL, metric VARCHAR(40) NOT NULL, value DOUBLE NOT NULL,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (platform,day,metric)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_post_daily (
 platform VARCHAR(20) NOT NULL, external_id VARCHAR(200) NOT NULL, day DATE NOT NULL,
 views BIGINT, watch_minutes DOUBLE, likes BIGINT, comments BIGINT, shares BIGINT, subscribers BIGINT,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (platform,external_id,day), KEY social_post_daily_day(platform,day)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_post_details (
 platform VARCHAR(20) NOT NULL, external_id VARCHAR(200) NOT NULL, thumbnail_url VARCHAR(1000), duration_seconds INT, kind VARCHAR(20),
 PRIMARY KEY (platform,external_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hostinger_social_sync_state (
 platform VARCHAR(20) PRIMARY KEY, last_attempt_at DATETIME(6), last_success_at DATETIME(6), last_error VARCHAR(40)
) ENGINE=InnoDB;

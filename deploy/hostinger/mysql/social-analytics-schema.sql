-- Social Media & Marketing: the connected accounts' own latest posts with the figures the platforms report,
-- including posts made outside the CRM. Additive and safe to import again.
CREATE TABLE IF NOT EXISTS hostinger_social_platform_posts (
 platform VARCHAR(20) NOT NULL, external_id VARCHAR(200) NOT NULL, title VARCHAR(200) NOT NULL DEFAULT '', url VARCHAR(500),
 published_at DATETIME(6), views BIGINT, likes BIGINT, comments BIGINT, shares BIGINT, reach BIGINT,
 fetched_at DATETIME(6) NOT NULL, PRIMARY KEY (platform,external_id), KEY social_platform_posts_day(platform,published_at)
) ENGINE=InnoDB;

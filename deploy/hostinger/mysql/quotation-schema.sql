-- Additive quotation review state; existing CRM data is not replaced.
CREATE TABLE IF NOT EXISTS hostinger_quotation_reviews (
 quotation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 requested_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 reviewer_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 status VARCHAR(24) NOT NULL,
 gst_required BOOLEAN NOT NULL,
 discount_required BOOLEAN NOT NULL,
 reviewed_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 reviewed_at DATETIME(6) NULL,
 note VARCHAR(500) NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;

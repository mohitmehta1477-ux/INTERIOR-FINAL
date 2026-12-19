-- MySQL 8.0.16+ STRUCTURAL BASELINE. Not a complete CRM backend.
-- UTC timestamps; application-generated UUIDs; server authorization required.
-- Apply only to a NEW empty database. Do not run against Cloud.
CREATE TABLE `app_settings` (
  `key` VARCHAR(191) NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `value` JSON NOT NULL DEFAULT ('{}'),
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `attendance` (
  `check_in` LONGTEXT NULL,
  `check_out` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `marked_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `notes` LONGTEXT NULL,
  `status` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `work_date` DATE NOT NULL,
  `approved_at` DATETIME(6) NULL,
  `approved_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `attendance_user_date_uk` (`user_id`, `work_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `audit_logs` (
  `action` LONGTEXT NOT NULL,
  `actor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `entity_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `entity_label` LONGTEXT NULL,
  `entity_type` LONGTEXT NOT NULL,
  `field_name` LONGTEXT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `new_value` LONGTEXT NULL,
  `old_value` LONGTEXT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `departments` (
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `description` LONGTEXT NULL,
  `head_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `designations` (
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `default_role` ENUM('super_admin','sales_head','sales_executive','customer','team_head','team_member','finance_head','finance_manager','finance_executive','hr_head','hr_executive','vendor') NULL,
  `department_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `description` LONGTEXT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `is_head` BOOLEAN NOT NULL,
  `level` LONGTEXT NULL,
  `reports_to_designation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `title` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `discount_approvals` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `lead_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `quotation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `requested_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `approver_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `requested_percent` DECIMAL(30,10) NOT NULL,
  `reason` LONGTEXT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'pending',
  `decision_note` LONGTEXT NULL,
  `decided_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `decided_at` DATETIME(6) NULL,
  `used_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `kind` LONGTEXT NOT NULL DEFAULT ('discount'),
  PRIMARY KEY (`id`),
  KEY `discount_approvals_lead_idx` (`lead_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `employee_documents` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `title` LONGTEXT NOT NULL,
  `doc_type` LONGTEXT NOT NULL DEFAULT ('other'),
  `storage_path` LONGTEXT NOT NULL,
  `file_name` LONGTEXT NOT NULL,
  `content_type` LONGTEXT NULL,
  `size_bytes` DECIMAL(30,10) NULL,
  `uploaded_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `employee_personal_contacts` (
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `personal_phone` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `escalation_attachments` (
  `content_type` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `escalation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `file_name` LONGTEXT NOT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `size_bytes` DECIMAL(30,10) NULL,
  `storage_path` LONGTEXT NOT NULL,
  `uploaded_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `escalation_events` (
  `action` LONGTEXT NOT NULL,
  `actor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `actor_name` LONGTEXT NULL,
  `actor_side` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `escalation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `note` LONGTEXT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `escalations` (
  `closed_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `customer_feedback` LONGTEXT NULL,
  `details` LONGTEXT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `raised_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `resolution_note` LONGTEXT NULL,
  `resolved_at` DATETIME(6) NULL,
  `resolved_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `status` ENUM('open','resolved','closed') NOT NULL,
  `title` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `holidays` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `holiday_date` DATE NOT NULL,
  `title` LONGTEXT NOT NULL,
  `description` LONGTEXT NULL,
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `holidays_holiday_date_key` UNIQUE (`holiday_date`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `lead_activities` (
  `activity_type` LONGTEXT NOT NULL,
  `completed_at` DATETIME(6) NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `duration_minutes` DECIMAL(30,10) NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `lead_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `notes` LONGTEXT NULL,
  `outcome` LONGTEXT NULL,
  `scheduled_for` LONGTEXT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `leads` (
  `address` LONGTEXT NULL,
  `area_sqft` DECIMAL(30,10) NULL,
  `assigned_to` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bhk` LONGTEXT NULL,
  `budget` DECIMAL(30,10) NULL,
  `city` LONGTEXT NULL,
  `closed_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `email` LONGTEXT NULL,
  `heard_from` LONGTEXT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `layout_url` LONGTEXT NULL,
  `lead_code` LONGTEXT NULL,
  `name` LONGTEXT NOT NULL,
  `next_follow_up` LONGTEXT NULL,
  `notes` LONGTEXT NULL,
  `phone` LONGTEXT NULL,
  `picture_url` LONGTEXT NULL,
  `pincode` LONGTEXT NULL,
  `project_type` LONGTEXT NOT NULL,
  `property_type` LONGTEXT NULL,
  `requirement` LONGTEXT NULL,
  `source` LONGTEXT NULL,
  `state` LONGTEXT NULL,
  `status` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `leave_requests` (
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `decided_at` DATETIME(6) NULL,
  `decided_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `decision_note` LONGTEXT NULL,
  `end_date` DATE NOT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `leave_type` LONGTEXT NOT NULL,
  `reason` LONGTEXT NULL,
  `start_date` DATE NOT NULL,
  `status` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `notifications` (
  `body` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `is_read` BOOLEAN NOT NULL,
  `link` LONGTEXT NULL,
  `title` LONGTEXT NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `offer_letters` (
  `annual_ctc` DECIMAL(30,10) NOT NULL,
  `body` LONGTEXT NULL,
  `candidate_email` LONGTEXT NULL,
  `candidate_name` LONGTEXT NOT NULL,
  `candidate_phone` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `department_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `designation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `designation_title` LONGTEXT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `joining_date` DATE NULL,
  `status` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `payment_events` (
  `action` LONGTEXT NOT NULL,
  `actor_email` LONGTEXT NULL,
  `actor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `actor_name` LONGTEXT NULL,
  `actor_side` LONGTEXT NOT NULL,
  `amount` DECIMAL(30,10) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `note` LONGTEXT NULL,
  `payment_request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `quotation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `payment_requests` (
  `amount` DECIMAL(30,10) NOT NULL,
  `assigned_to` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `confirmed_at` DATETIME(6) NULL,
  `confirmed_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `customer_email` LONGTEXT NULL,
  `customer_name` LONGTEXT NOT NULL,
  `customer_note` LONGTEXT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `lead_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `link_sent_at` DATETIME(6) NULL,
  `method` LONGTEXT NOT NULL,
  `notes` LONGTEXT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `project_payment_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `proof_path` LONGTEXT NULL,
  `public_token` LONGTEXT NULL,
  `purpose` LONGTEXT NOT NULL,
  `quotation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `requested_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `status` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `performance_reviews` (
  `comments` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `goals_met` DECIMAL(30,10) NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `improvements` LONGTEXT NULL,
  `period_month` LONGTEXT NOT NULL,
  `rating` DECIMAL(30,10) NOT NULL,
  `reviewer_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `strengths` LONGTEXT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `permissions` (
  `action` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `resource` LONGTEXT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `profiles` (
  `company` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `department_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `designation` LONGTEXT NULL,
  `designation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `email` LONGTEXT NULL,
  `employee_code` LONGTEXT NULL,
  `full_name` LONGTEXT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT 1,
  `joined_on` LONGTEXT NOT NULL,
  `manager_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `manager_locked` BOOLEAN NOT NULL DEFAULT 0,
  `phone` LONGTEXT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_assignments` (
  `actor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `from_department_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `from_owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `note` LONGTEXT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `to_department_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `to_owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_date_requests` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `requested_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `old_date` DATE NULL,
  `new_date` DATE NOT NULL,
  `reason` LONGTEXT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('pending'),
  `decided_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_files` (
  `category` LONGTEXT NOT NULL,
  `content_type` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `file_name` LONGTEXT NOT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `is_customer_visible` BOOLEAN NOT NULL,
  `lead_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `size_bytes` DECIMAL(30,10) NULL,
  `storage_path` LONGTEXT NOT NULL,
  `title` LONGTEXT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `uploaded_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_handovers` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `requested_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `note` LONGTEXT NULL,
  `file_path` LONGTEXT NOT NULL,
  `file_name` LONGTEXT NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('pending'),
  `customer_note` LONGTEXT NULL,
  `decided_at` DATETIME(6) NULL,
  `execution_assigned_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `kind` LONGTEXT NOT NULL DEFAULT ('design'),
  PRIMARY KEY (`id`),
  `migration_pending_project` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  UNIQUE KEY `handovers_one_pending` (`migration_pending_project`),
  KEY `project_handovers_project_idx` (`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_members` (
  `added_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `role_note` LONGTEXT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_payments` (
  `amount` DECIMAL(30,10) NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `due_date` DATE NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `notes` LONGTEXT NULL,
  `paid_at` DATETIME(6) NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `recorded_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `reference` LONGTEXT NULL,
  `stage` LONGTEXT NOT NULL,
  `status` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_task_logs` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `task_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `log_date` DATE NOT NULL,
  `note` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_tasks` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `title` LONGTEXT NOT NULL,
  `assigned_to` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `due_date` DATE NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('todo'),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `start_date` DATE NULL,
  `attachment_path` LONGTEXT NULL,
  `attachment_name` LONGTEXT NULL,
  `description` LONGTEXT NULL,
  `deliverable` LONGTEXT NULL,
  `sort_order` INT NULL,
  `dates_locked` BOOLEAN NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `project_updates` (
  `actor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `amount` DECIMAL(30,10) NULL,
  `body` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `email_sent` BOOLEAN NOT NULL,
  `event_type` LONGTEXT NOT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `is_internal` BOOLEAN NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `title` LONGTEXT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `projects` (
  `advance_paid` DECIMAL(30,10) NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `customer_email` LONGTEXT NULL,
  `customer_name` LONGTEXT NULL,
  `customer_user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `department_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `end_date` DATE NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `lead_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` LONGTEXT NOT NULL,
  `notify_customer` BOOLEAN NOT NULL DEFAULT 1,
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `quotation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `services` JSON NOT NULL DEFAULT ('{}'),
  `start_date` DATE NULL,
  `status` LONGTEXT NOT NULL,
  `total_amount` DECIMAL(30,10) NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `parent_project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `awaiting_construction_head` BOOLEAN NOT NULL DEFAULT 0,
  `selected_vendor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `projects_origin_quote_unique` (`quotation_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `quotation_status_history` (
  `actor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `actor_label` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `note` LONGTEXT NULL,
  `quotation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `status` LONGTEXT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `quotations` (
  `advance_amount` DECIMAL(30,10) NOT NULL,
  `advance_label` LONGTEXT NULL,
  `advance_percent` DECIMAL(30,10) NULL,
  `apons` DECIMAL(30,10) NOT NULL,
  `area_sqft` DECIMAL(30,10) NULL,
  `assigned_department_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `balance_label` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `customer_email` LONGTEXT NULL,
  `customer_name` LONGTEXT NOT NULL,
  `customer_remark` LONGTEXT NULL,
  `decided_at` DATETIME(6) NULL,
  `discount_amount` DECIMAL(30,10) NOT NULL,
  `discount_percent` DECIMAL(30,10) NOT NULL,
  `gst_amount` DECIMAL(30,10) NOT NULL,
  `gst_enabled` BOOLEAN NOT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `items` JSON NOT NULL DEFAULT ('{}'),
  `lead_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mrp` DECIMAL(30,10) NOT NULL,
  `notes` LONGTEXT NULL,
  `paid_at` DATETIME(6) NULL,
  `payment_reference` LONGTEXT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `public_token` LONGTEXT NOT NULL,
  `quote_number` LONGTEXT NOT NULL,
  `rate_per_sqft` DECIMAL(30,10) NOT NULL,
  `revision_note` LONGTEXT NULL,
  `root_quotation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `sent_at` DATETIME(6) NOT NULL,
  `status` LONGTEXT NOT NULL,
  `subtotal` DECIMAL(30,10) NOT NULL,
  `superseded_at` DATETIME(6) NULL,
  `tax_percent` DECIMAL(30,10) NOT NULL,
  `total_amount` DECIMAL(30,10) NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `valid_until` LONGTEXT NULL,
  `version` INT NOT NULL,
  `viewed_at` DATETIME(6) NULL,
  `payment_schedule` JSON NULL DEFAULT ('[]'),
  `payment_type` LONGTEXT NULL DEFAULT ('parts'),
  `parts_count` INT NULL DEFAULT 5,
  `purpose` LONGTEXT NULL,
  `special_requirements` LONGTEXT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `receipt_counters` (
  `fy` VARCHAR(191) NOT NULL,
  `last_seq` DECIMAL(30,10) NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`fy`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `receipts` (
  `fy` LONGTEXT NOT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `issued_at` DATETIME(6) NOT NULL,
  `payment_request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `receipt_no` LONGTEXT NOT NULL,
  `seq` DECIMAL(30,10) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `receipts_payment_request_id_key` (`payment_request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `refund_requests` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `payment_request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `amount` DECIMAL(30,10) NOT NULL,
  `reason` LONGTEXT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('pending'),
  `requested_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `decided_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `decided_at` DATETIME(6) NULL,
  `decision_note` LONGTEXT NULL,
  `processed_at` DATETIME(6) NULL,
  `reference` LONGTEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `refund_requests_amount_check` CHECK (`amount` > 0),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `salary_slips` (
  `allowances` DECIMAL(30,10) NOT NULL,
  `basic` DECIMAL(30,10) NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `days_paid` DECIMAL(30,10) NOT NULL,
  `deductions` DECIMAL(30,10) NOT NULL,
  `hra` DECIMAL(30,10) NOT NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `notes` LONGTEXT NULL,
  `period_month` LONGTEXT NOT NULL,
  `status` LONGTEXT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `sales_targets` (
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `lead_target` DECIMAL(30,10) NOT NULL,
  `period_month` LONGTEXT NOT NULL,
  `revenue_target` DECIMAL(30,10) NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `services` (
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `default_amount` DECIMAL(30,10) NOT NULL,
  `department_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `is_active` BOOLEAN NOT NULL,
  `name` LONGTEXT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `site_visit_requests` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `requested_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `visit_date` DATE NOT NULL,
  `purpose` LONGTEXT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('pending'),
  `approver_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `decided_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `decided_at` DATETIME(6) NULL,
  `decision_note` LONGTEXT NULL,
  `used_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `user_permissions` (
  `action` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `expires_at` DATETIME(6) NULL,
  `granted_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `module` LONGTEXT NOT NULL,
  `note` LONGTEXT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `user_roles` (
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `role` ENUM('super_admin','sales_head','sales_executive','customer','team_head','team_member','finance_head','finance_manager','finance_executive','hr_head','hr_executive','vendor') NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_roles_user_id_role_key` (`user_id`, `role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `vendor_bids` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `vendor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `quotation_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `rates` JSON NOT NULL,
  `total` DECIMAL(30,10) NOT NULL,
  `submitted_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  CONSTRAINT `vendor_bids_project_id_vendor_id_key` UNIQUE (`project_id`, `vendor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `vendors` (
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` LONGTEXT NOT NULL,
  `address` LONGTEXT NOT NULL,
  `pincode` LONGTEXT NOT NULL,
  `phone` LONGTEXT NOT NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT 1,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE `work_logs` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `log_date` DATE NOT NULL,
  `hours` DECIMAL(30,10) NULL,
  `summary` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

ALTER TABLE `discount_approvals` ADD CONSTRAINT `discount_approvals_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `leads` (`id`) ON DELETE CASCADE;
ALTER TABLE `discount_approvals` ADD CONSTRAINT `discount_approvals_quotation_id_fkey` FOREIGN KEY (`quotation_id`) REFERENCES `quotations` (`id`) ON DELETE SET NULL;
ALTER TABLE `employee_personal_contacts` ADD CONSTRAINT `employee_personal_contacts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `profiles` (`id`) ON DELETE CASCADE;
ALTER TABLE `project_date_requests` ADD CONSTRAINT `project_date_requests_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE;
ALTER TABLE `project_handovers` ADD CONSTRAINT `project_handovers_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE;
ALTER TABLE `project_task_logs` ADD CONSTRAINT `project_task_logs_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE;
ALTER TABLE `project_task_logs` ADD CONSTRAINT `project_task_logs_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `project_tasks` (`id`) ON DELETE CASCADE;
ALTER TABLE `project_tasks` ADD CONSTRAINT `project_tasks_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE;
ALTER TABLE `projects` ADD CONSTRAINT `projects_parent_project_id_fkey` FOREIGN KEY (`parent_project_id`) REFERENCES `projects` (`id`) ON DELETE SET NULL;
ALTER TABLE `projects` ADD CONSTRAINT `projects_selected_vendor_id_fkey` FOREIGN KEY (`selected_vendor_id`) REFERENCES `vendors` (`user_id`);
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_payment_request_id_fkey` FOREIGN KEY (`payment_request_id`) REFERENCES `payment_requests` (`id`) ON DELETE SET NULL;
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE SET NULL;
ALTER TABLE `site_visit_requests` ADD CONSTRAINT `site_visit_requests_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE;
ALTER TABLE `vendor_bids` ADD CONSTRAINT `vendor_bids_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`);
ALTER TABLE `vendor_bids` ADD CONSTRAINT `vendor_bids_quotation_id_fkey` FOREIGN KEY (`quotation_id`) REFERENCES `quotations` (`id`);
ALTER TABLE `vendor_bids` ADD CONSTRAINT `vendor_bids_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`user_id`);
ALTER TABLE `vendors` ADD CONSTRAINT `vendors_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `profiles` (`id`);
ALTER TABLE `work_logs` ADD CONSTRAINT `work_logs_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE SET NULL;

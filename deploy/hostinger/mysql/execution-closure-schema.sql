-- Import once after task/handover support. No records are changed.
-- DELIMITER is required when importing this file in phpMyAdmin.
DELIMITER $$
CREATE TRIGGER hostinger_execution_closure_guard BEFORE UPDATE ON projects FOR EACH ROW
BEGIN
  IF NEW.parent_project_id IS NOT NULL AND NEW.status IN ('completed','closed') AND OLD.status NOT IN ('completed','closed') THEN
    IF NOT EXISTS(SELECT 1 FROM project_tasks WHERE project_id=NEW.id)
      OR EXISTS(SELECT 1 FROM project_tasks t LEFT JOIN hostinger_task_files f ON f.task_id=t.id WHERE t.project_id=NEW.id AND (t.status<>'done' OR f.task_id IS NULL OR OCTET_LENGTH(f.bytes)=0))
      OR EXISTS(SELECT 1 FROM escalations WHERE project_id=NEW.id AND status NOT IN ('closed','resolved'))
      OR NEW.advance_paid+COALESCE((SELECT SUM(amount) FROM project_payments WHERE project_id=NEW.id AND status='paid'),0)<NEW.total_amount-0.5
      OR EXISTS(SELECT 1 FROM payment_requests WHERE project_id=NEW.id AND status IN ('pending','assigned'))
      OR NEW.owner_id IS NULL OR NEW.end_date IS NULL
      OR NOT EXISTS(SELECT 1 FROM departments d JOIN profiles h ON h.id=d.head_id WHERE d.id=NEW.department_id AND LOWER(d.name)='construction' AND h.is_active=1)
      OR NOT EXISTS(SELECT 1 FROM project_handovers h JOIN hostinger_handover_files f ON f.handover_id=h.id WHERE h.project_id=NEW.id AND h.kind='execution_final' AND h.status='approved_closed' AND h.decided_at IS NOT NULL AND OCTET_LENGTH(f.bytes)>0)
    THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='execution-closure-not-ready'; END IF;
  END IF;
END$$
DELIMITER ;
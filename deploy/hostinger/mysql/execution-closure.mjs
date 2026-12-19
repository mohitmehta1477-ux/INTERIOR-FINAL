/** Node-only. Status-only readiness; the database trigger independently guards closure. */
export async function executionClosureChecks(c, projectId) {
  const [rows] = await c.execute(`SELECT
    EXISTS(SELECT 1 FROM project_tasks WHERE project_id=p.id) AND NOT EXISTS(
      SELECT 1 FROM project_tasks t LEFT JOIN hostinger_task_files f ON f.task_id=t.id
      WHERE t.project_id=p.id AND (t.status<>'done' OR f.task_id IS NULL OR OCTET_LENGTH(f.bytes)=0)) tasksComplete,
    NOT EXISTS(SELECT 1 FROM escalations WHERE project_id=p.id AND status NOT IN ('closed','resolved')) issuesClear,
    p.advance_paid+COALESCE((SELECT SUM(amount) FROM project_payments WHERE project_id=p.id AND status='paid'),0)>=p.total_amount-0.5
      AND NOT EXISTS(SELECT 1 FROM payment_requests WHERE project_id=p.id AND status IN ('pending','assigned')) duesClear,
    p.owner_id IS NOT NULL AND EXISTS(SELECT 1 FROM departments d JOIN profiles h ON h.id=d.head_id WHERE d.id=p.department_id AND LOWER(d.name)='construction' AND h.is_active=1) headAssigned,
    p.end_date IS NOT NULL dateSet
    FROM projects p WHERE p.id=?`, [projectId]);
  if (!rows[0]) throw new Error('project-not-found');
  return Object.fromEntries(Object.entries(rows[0]).map(([key, value]) => [key, Boolean(Number(value))]));
}

export async function assertExecutionReady(c, projectId) {
  const checks = await executionClosureChecks(c, projectId);
  if (!Object.values(checks).every(Boolean)) throw new Error('execution-closure-not-ready');
}
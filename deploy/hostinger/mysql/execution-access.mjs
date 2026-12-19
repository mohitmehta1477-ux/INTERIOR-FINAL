import { resolveSession } from './auth.mjs';
export async function requireActor(pool, token) {
  const actor = await resolveSession(pool, token);
  if (!actor) throw new Error('sign-in-required');
  return actor;
}
export async function constructionHead(connection, actorId, projectId) {
  const [rows] = await connection.execute("SELECT p.id FROM projects p JOIN departments d ON d.id = p.department_id JOIN profiles pr ON pr.id = ? AND pr.is_active = 1 WHERE p.id = ? AND p.parent_project_id IS NOT NULL AND LOWER(d.name) = 'construction' AND d.head_id = ?", [actorId, projectId, actorId]);
  return rows.length === 1;
}
export async function vendorEligible(connection, vendorId, projectId) {
  const [rows] = await connection.execute("SELECT p.id FROM vendors v JOIN profiles pr ON pr.id = v.user_id AND pr.is_active = 1 JOIN user_roles r ON r.user_id = v.user_id AND r.role = 'vendor' JOIN projects p ON p.id = ? JOIN leads l ON l.id = p.lead_id WHERE v.user_id = ? AND v.is_active = 1 AND TRIM(l.pincode) = v.pincode AND p.parent_project_id IS NOT NULL AND p.quotation_id IS NOT NULL AND (p.selected_vendor_id IS NULL OR p.selected_vendor_id = v.user_id) AND p.status NOT IN ('closed','completed','cancelled')", [projectId, vendorId]);
  return rows.length > 0;
}
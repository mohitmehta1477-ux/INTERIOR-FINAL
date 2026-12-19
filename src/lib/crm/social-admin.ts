import { socialRequest } from "./social";

/** Super Admin data management for Social Media & Marketing. The server checks the role, the typed confirmation and what holds a record back. */
export interface AdminTask { id: string; title: string; category: string; workType: string; status: string; deadline: string | null; createdAt: string | null; assignee: string | null; files: number; posts: number; campaign: { provider: string; name: string; status: string } | null; block: string | null; blockText: string | null }
export interface AdminPublication { taskId: string; platform: string; status: string; url: string | null; at: string | null; title: string }
export interface AdminData { tasks: AdminTask[]; publications: AdminPublication[] }
export interface AdminDeleteResult { deleted: string[]; refused: { id: string; title?: string; reason: string; text?: string }[] }
const confirm = "DELETE";
export const socialAdminApi = {
  data: (month: string) => socialRequest<AdminData>("social-admin-data", month ? { month } : {}),
  deleteTasks: (ids: string[]) => socialRequest<AdminDeleteResult>("social-admin-delete-tasks", { ids, confirm }),
  deletePublications: (items: { taskId: string; platform: string }[]) => socialRequest<AdminDeleteResult>("social-admin-delete-publications", { items, confirm }),
  deleteFiles: (ids: string[]) => socialRequest<AdminDeleteResult>("social-admin-delete-files", { ids, confirm }),
};
/** A server refusal code in plain words. */
export const refusalText = (reason: string, text?: string) => text ?? ({
  "record-not-found": "Already removed.", "social-publish-in-progress": "The post is being sent. Wait for it to finish.", "social-publish-check-first": "Check the platform first and record whether the post went out.",
  "social-file-in-use": "A waiting post or the ad campaign uses this file.", "social-transition-refused": "Not allowed at this task's stage.", "permission-denied": "Not allowed.",
}[reason] ?? "Could not be removed.");

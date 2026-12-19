import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isFilledString } from "@/lib/checked";

const BUCKET = "project-files";

/** Tasks of one project with their date-wise work entries. */
export const listProjectTasks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ projectId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: tasks, error } = await sb
      .from("project_tasks")
      .select("*")
      .eq("project_id", data.projectId)
      .order("sort_order", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const { data: logs } = await sb
      .from("project_task_logs")
      .select("id, task_id, user_id, log_date, note, created_at")
      .eq("project_id", data.projectId)
      .order("log_date", { ascending: false });

    const paths = (tasks ?? []).map((t) => t.attachment_path).filter(isFilledString);
    const urls: Record<string, string> = {};
    if (paths.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: signed } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUrls(paths, 3600);
      for (const s of signed ?? []) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
    }

    const { data: proj } = await sb
      .from("projects")
      .select("department_id")
      .eq("id", data.projectId)
      .maybeSingle();
    const { data: dept } = proj?.department_id
      ? await sb.from("departments").select("head_id").eq("id", proj.department_id).maybeSingle()
      : { data: null };
    const { data: me } = await sb
      .from("profiles")
      .select("department_id")
      .eq("id", context.userId)
      .maybeSingle();
    const canCreate =
      !!proj &&
      (dept?.head_id === context.userId ||
        (!!me?.department_id && me.department_id === proj.department_id));

    const items = (tasks ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      description: (t.description ?? null),
      deliverable: (t.deliverable ?? null),
      order: (t.sort_order ?? null),
      assignedTo: (t.assigned_to ?? null),
      startDate: (t.start_date ?? null),
      dueDate: (t.due_date ?? null),
      status: t.status,
      datesLocked: t.dates_locked !== false,
      attachmentName: (t.attachment_name ?? null),
      attachmentUrl: t.attachment_path ? (urls[t.attachment_path] ?? null) : null,
      logs: (logs ?? [])
        .filter((l) => l.task_id === t.id)
        .map((l) => ({
          id: l.id,
          userId: l.user_id,
          date: l.log_date,
          note: l.note,
        })),
    }));
    return { canCreate, items };
  });

const fileSchema = z.object({
  name: z.string().max(200),
  type: z.string().max(120),
  dataBase64: z.string().max(14_000_000),
});

const createSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  startDate: z.string().min(8).max(20),
  dueDate: z.string().min(8).max(20),
});

export const createProjectTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => createSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (data.dueDate < data.startDate)
      throw new Error("End date start date se pehle nahi ho sakti.");
    const { data: allowed } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    if (!allowed) throw new Error("Task sirf design team (head ya designer) bana sakti hai.");
    const { data: proj } = await context.supabase
      .from("projects")
      .select("start_date, end_date")
      .eq("id", data.projectId)
      .maybeSingle();
    if (!proj?.end_date) throw new Error("Pehle project ki planned completion date set kijiye.");
    if ((proj.start_date && data.startDate < proj.start_date) || data.dueDate > proj.end_date) {
      throw new Error(
        "Task ki dates project ki start date aur planned completion date ke beech honi chahiye.",
      );
    }

    const { error } = await context.supabase.from("project_tasks").insert({
      project_id: data.projectId,
      title: data.title,
      start_date: data.startDate,
      due_date: data.dueDate,
      created_by: context.userId,
    });
    if (error) throw new Error(error.message);

    await context.supabase.from("project_updates").insert({
      project_id: data.projectId,
      event_type: "task_assigned",
      title: `Task created: ${data.title}`,
      body: `${data.startDate} to ${data.dueDate}`,
      actor_id: context.userId,
      email_sent: false,
      is_internal: true,
    });
    return { ok: true };
  });

export const setProjectTaskStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ taskId: z.string().uuid(), status: z.enum(["todo", "in_progress"]) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("project_tasks")
      .update({ status: data.status })
      .eq("id", data.taskId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const addProjectTaskLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        taskId: z.string().uuid(),
        projectId: z.string().uuid(),
        date: z.string().min(8).max(20),
        note: z.string().trim().min(2).max(2000),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("project_task_logs").insert({
      task_id: data.taskId,
      project_id: data.projectId,
      user_id: context.userId,
      log_date: data.date,
      note: data.note,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Mark a task done — a file upload is mandatory. */
export const completeProjectTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ taskId: z.string().uuid(), file: fileSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: task } = await sb
      .from("project_tasks")
      .select("id, project_id, title")
      .eq("id", data.taskId)
      .maybeSingle();
    if (!task) throw new Error("Task not found.");
    const { data: allowed } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: task.project_id,
    });
    if (!allowed) throw new Error("Aap ye task complete nahi kar sakte.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const safe = data.file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${task.project_id}/tasks/${crypto.randomUUID()}-${safe}`;
    const bytes = Uint8Array.from(atob(data.file.dataBase64), (c) => c.charCodeAt(0));
    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, bytes, { contentType: data.file.type || "application/octet-stream" });
    if (upErr) throw new Error(`File upload failed: ${upErr.message}`);

    const { error } = await sb
      .from("project_tasks")
      .update({ status: "done", attachment_path: path, attachment_name: data.file.name })
      .eq("id", task.id);
    if (error) throw new Error(error.message);

    await context.supabase.from("project_updates").insert({
      project_id: task.project_id,
      event_type: "task_done",
      title: `Task completed: ${task.title}`,
      body: `File: ${data.file.name}`,
      actor_id: context.userId,
      email_sent: false,
      is_internal: true,
    });
    return { ok: true };
  });

/** Team adjusts an auto-created task's dates (inside the project dates) and locks them. */
export const confirmTaskDates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        taskId: z.string().uuid(),
        startDate: z.string().min(8).max(20),
        dueDate: z.string().min(8).max(20),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    if (data.dueDate < data.startDate)
      throw new Error("End date start date se pehle nahi ho sakti.");
    const { data: task } = await sb
      .from("project_tasks")
      .select("id, project_id, title, dates_locked")
      .eq("id", data.taskId)
      .maybeSingle();
    if (!task) throw new Error("Task not found.");
    if (task.dates_locked) throw new Error("Is task ki dates pehle hi lock hain.");
    const { data: proj } = await sb
      .from("projects")
      .select("start_date, end_date")
      .eq("id", task.project_id)
      .maybeSingle();
    if (!proj?.end_date) throw new Error("Pehle project ki planned completion date set kijiye.");
    if ((proj.start_date && data.startDate < proj.start_date) || data.dueDate > proj.end_date) {
      throw new Error(
        "Task ki dates project ki start date aur planned completion date ke beech honi chahiye.",
      );
    }
    const { error } = await sb
      .from("project_tasks")
      .update({ start_date: data.startDate, due_date: data.dueDate, dates_locked: true })
      .eq("id", task.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

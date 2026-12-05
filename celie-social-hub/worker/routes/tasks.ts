/** Daily Task Manager: today's plan, manual tasks and configurable templates. */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { PRIORITIES, TASK_CATEGORIES, TASK_RECURRENCES, TASK_STATUSES } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit } from "../lib/audit";
import { Where, all, first, hydrate, insert, run, update, type Row } from "../lib/db";
import { badRequest, businessRule, forbidden, notFound } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, can, requirePermission } from "../lib/rbac";
import { isIsoDate, nowIso, todayInStudio } from "../lib/time";
import { parseBody, zIsoDate } from "../lib/validation";
import { refreshManualPublication } from "../domain/content";
import { generateDailyPlan } from "../domain/tasks";

export const taskRoutes = new Hono<AppEnv>();

const SELECT = `t.*, u.display_name AS assigned_to_name, cu.display_name AS completed_by_name, tt.title AS template_title`;
const FROM = `daily_tasks t LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN users cu ON cu.id = t.completed_by LEFT JOIN task_templates tt ON tt.id = t.template_id`;
const view = (r: Row) => hydrate(r, { bool: ["human_only"] });

async function loadTask(c: Context<AppEnv>, id: string) {
  return view(assertInScope(c.get("user"), await first<Row>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} WHERE t.id = ?`, [id]), "Task"));
}

taskRoutes.get("/tasks", requirePermission("tasks:read"), async (c) => {
  const q = c.req.query();
  const user = c.get("user");
  const date = q.date || todayInStudio();
  if (!isIsoDate(date)) throw badRequest("date must be YYYY-MM-DD");
  const where = new Where().branch(user, "t.branch_id").eq("t.category", q.category).eq("t.priority", q.priority);
  if (q.range === "overdue") where.add("t.task_date < ? AND t.status IN ('todo','in_progress')", date);
  else if (q.range === "open") where.add("t.status IN ('todo','in_progress') AND t.task_date <= ?", date);
  else where.add("t.task_date = ?", date);
  if (q.status) where.in("t.status", q.status.split(","));
  if (q.assigned_to === "me") where.add("t.assigned_to = ?", user.id);
  else if (q.assigned_to === "unassigned") where.add("t.assigned_to IS NULL");
  else where.eq("t.assigned_to", q.assigned_to);
  const rows = await all<Row>(
    c.env.DB,
    `SELECT ${SELECT} FROM ${FROM} ${where.sql} ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END, CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, tt.sort_order, t.created_at LIMIT 300`,
    where.params,
  );
  const overdue = await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM daily_tasks t ${new Where().branch(user, "t.branch_id").add("t.task_date < ? AND t.status IN ('todo','in_progress')", date).sql}`, [
    ...new Where().branch(user, "t.branch_id").params,
    date,
  ]);
  const data = rows.map(view);
  const summary = {
    date,
    total: data.length,
    done: data.filter((t) => t.status === "done").length,
    open: data.filter((t) => t.status === "todo" || t.status === "in_progress").length,
    skipped: data.filter((t) => t.status === "skipped").length,
    overdue: overdue?.n ?? 0,
  };
  return c.json({ data, summary, permissions: { can_manage: can(user, "tasks:manage") } });
});

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  category: z.enum(TASK_CATEGORIES).default("other"),
  task_date: zIsoDate.optional(),
  assigned_to: z.string().max(64).nullable().optional(),
  priority: z.enum(PRIORITIES).default("normal"),
  link_path: z
    .string()
    .trim()
    .max(300)
    .regex(/^\/[^/]/, "Use an in-app path such as /customers")
    .nullable()
    .optional(),
  related_entity_type: z.string().max(40).nullable().optional(),
  related_entity_id: z.string().max(64).nullable().optional(),
  branch_id: z.string().max(64).nullable().optional(),
});

taskRoutes.post("/tasks", requirePermission("tasks:write"), async (c) => {
  const body = await parseBody(c, createSchema);
  const user = c.get("user");
  if (body.assigned_to && body.assigned_to !== user.id && !can(user, "tasks:manage")) throw forbidden("Only task managers can assign tasks to others");
  if (body.assigned_to && !(await first(c.env.DB, `SELECT id FROM users WHERE id = ? AND status = 'active'`, [body.assigned_to]))) throw badRequest("Assignee must be an active user");
  const id = newId("tsk");
  const now = nowIso();
  await insert(c.env.DB, "daily_tasks", {
    ...body,
    id,
    branch_id: branchForWrite(user, body.branch_id),
    task_date: body.task_date ?? todayInStudio(),
    assigned_to: body.assigned_to === undefined ? user.id : body.assigned_to,
    status: "todo",
    human_only: true,
    generated_by: "user",
    created_at: now,
    updated_at: now,
  });
  await audit(c, { action: "task.created", entity_type: "task", entity_id: id, metadata: { category: body.category } });
  return c.json({ data: await loadTask(c, id) }, 201);
});

const patchSchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  assigned_to: z.string().max(64).nullable().optional(),
  priority: z.enum(PRIORITIES).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  task_date: zIsoDate.optional(),
  title: z.string().trim().min(1).max(200).optional(),
});

taskRoutes.patch("/tasks/:id", requirePermission("tasks:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadTask(c, id);
  const user = c.get("user");
  const body = await parseBody(c, patchSchema);
  const manager = can(user, "tasks:manage");
  if (!manager && before.assigned_to && before.assigned_to !== user.id) throw forbidden("This task is assigned to someone else");
  if (!manager && (body.assigned_to !== undefined && body.assigned_to !== user.id)) throw forbidden("Only task managers can reassign tasks");
  if (!manager && (body.title !== undefined || body.task_date !== undefined) && before.generated_by !== "user") throw forbidden("Generated tasks can only be edited by task managers");
  if (body.assigned_to && !(await first(c.env.DB, `SELECT id FROM users WHERE id = ? AND status = 'active'`, [body.assigned_to]))) throw badRequest("Assignee must be an active user");
  const now = nowIso();
  const patch: Row = { ...body, updated_at: now };
  if (body.status === "done" && before.status !== "done") Object.assign(patch, { completed_at: now, completed_by: user.id });
  if (body.status && body.status !== "done") Object.assign(patch, { completed_at: null, completed_by: null });
  if (body.status === "done" && !before.assigned_to) patch.assigned_to = user.id;
  await update(c.env.DB, "daily_tasks", id, patch);
  if (before.category === "manual_posting" && before.related_entity_type === "content" && before.related_entity_id && body.status) {
    await refreshManualPublication(c.env, String(before.related_entity_id));
  }
  await audit(c, { action: body.status ? `task.${body.status}` : "task.updated", entity_type: "task", entity_id: id, metadata: { fields: Object.keys(body), category: before.category } });
  return c.json({ data: await loadTask(c, id) });
});

taskRoutes.delete("/tasks/:id", requirePermission("tasks:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadTask(c, id);
  const user = c.get("user");
  if (before.generated_by !== "user") throw businessRule("Generated tasks cannot be deleted; mark them skipped instead");
  if (!can(user, "tasks:manage") && before.assigned_to !== user.id) throw forbidden("You can only delete your own tasks");
  await run(c.env.DB, `DELETE FROM daily_tasks WHERE id = ?`, [id]);
  await audit(c, { action: "task.deleted", entity_type: "task", entity_id: id });
  return c.json({ data: { deleted: true } });
});

taskRoutes.post("/tasks/generate", requirePermission("tasks:manage"), async (c) => {
  const body = await parseBody(c, z.object({ date: zIsoDate.optional() }));
  const result = await generateDailyPlan(c.env, body.date ?? todayInStudio(), "manual_generate");
  await audit(c, { action: "tasks.generated", entity_type: "task", metadata: { date: result.date, created: result.created } });
  return c.json({ data: result });
});

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const templateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  category: z.enum(TASK_CATEGORIES),
  recurrence: z.enum(TASK_RECURRENCES).default("daily"),
  weekday: z.number().int().min(0).max(6).nullable().optional(),
  assignee_role_id: z.string().max(64).nullable().optional(),
  assignee_user_id: z.string().max(64).nullable().optional(),
  target_count: z.number().int().min(1).max(100).nullable().optional(),
  only_when_pending: z.boolean().default(true),
  priority: z.enum(PRIORITIES).default("normal"),
  enabled: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(10000).default(100),
});

const templateView = (r: Row) => hydrate(r, { bool: ["only_when_pending", "enabled"] });

function checkTemplate(t: { recurrence?: string; weekday?: number | null }) {
  if (t.recurrence === "weekly" && (t.weekday === null || t.weekday === undefined)) throw badRequest("Weekly templates need a weekday");
}

taskRoutes.get("/task-templates", requirePermission("tasks:read"), async (c) => {
  const rows = await all<Row>(
    c.env.DB,
    `SELECT tt.*, r.name AS assignee_role_name, u.display_name AS assignee_user_name FROM task_templates tt LEFT JOIN roles r ON r.id = tt.assignee_role_id LEFT JOIN users u ON u.id = tt.assignee_user_id ORDER BY tt.sort_order, tt.created_at`,
  );
  return c.json({ data: rows.map(templateView) });
});

taskRoutes.post("/task-templates", requirePermission("tasks:manage"), async (c) => {
  const body = await parseBody(c, templateSchema);
  checkTemplate(body);
  const id = newId("tt");
  const now = nowIso();
  await insert(c.env.DB, "task_templates", { ...body, weekday: body.recurrence === "weekly" ? body.weekday : null, id, created_at: now, updated_at: now });
  await audit(c, { action: "task_template.created", entity_type: "task_template", entity_id: id, metadata: { category: body.category } });
  return c.json({ data: templateView((await first<Row>(c.env.DB, `SELECT * FROM task_templates WHERE id = ?`, [id]))!) }, 201);
});

taskRoutes.patch("/task-templates/:id", requirePermission("tasks:manage"), async (c) => {
  const id = c.req.param("id");
  const before = await first<Row>(c.env.DB, `SELECT * FROM task_templates WHERE id = ?`, [id]);
  if (!before) throw notFound("Template");
  const body = await parseBody(c, templateSchema.partial());
  checkTemplate({ recurrence: body.recurrence ?? String(before.recurrence), weekday: body.weekday === undefined ? (before.weekday as number | null) : body.weekday });
  await update(c.env.DB, "task_templates", id, { ...body, updated_at: nowIso() });
  await audit(c, { action: "task_template.updated", entity_type: "task_template", entity_id: id, metadata: { fields: Object.keys(body) } });
  return c.json({ data: templateView((await first<Row>(c.env.DB, `SELECT * FROM task_templates WHERE id = ?`, [id]))!) });
});

taskRoutes.delete("/task-templates/:id", requirePermission("tasks:manage"), async (c) => {
  const id = c.req.param("id");
  if (id === "tt_manual") throw businessRule("The manual posting template is required for human-operated profiles; disable it instead");
  const res = await run(c.env.DB, `DELETE FROM task_templates WHERE id = ?`, [id]);
  if (!(res.meta?.changes ?? 0)) throw notFound("Template");
  await audit(c, { action: "task_template.deleted", entity_type: "task_template", entity_id: id });
  return c.json({ data: { deleted: true } });
});

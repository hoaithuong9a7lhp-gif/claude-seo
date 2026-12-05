/**
 * Daily Task Scheduler. Turns enabled task templates into a concrete daily plan for the team.
 *
 * Every generated task is work for a person. Tasks that touch customers or personal profiles are
 * flagged `human_only`; the hub never performs those actions itself. Generation is idempotent per
 * template and day (generation_key), so the cron and the "Generate now" button can both run safely.
 */
import { weekdayOf } from "../../shared/format";
import type { Env } from "../env";
import { all, first, run } from "../lib/db";
import { newId } from "../lib/ids";
import { nowIso, studioDayBounds } from "../lib/time";
import { getSetting } from "./settings";

interface TemplateRow {
  id: string;
  title: string;
  description: string | null;
  category: string;
  recurrence: "daily" | "weekdays" | "weekly";
  weekday: number | null;
  assignee_role_id: string | null;
  assignee_user_id: string | null;
  target_count: number | null;
  only_when_pending: number;
  priority: string;
}

export function templateRunsOn(t: Pick<TemplateRow, "recurrence" | "weekday">, date: string): boolean {
  const wd = weekdayOf(date);
  if (t.recurrence === "daily") return true;
  if (t.recurrence === "weekdays") return wd >= 1 && wd <= 5;
  return t.weekday === wd;
}

const LINKS: Record<string, string> = {
  draft_content: "/content/new",
  review_content: "/content?status=in_review",
  respond_inquiries: "/community",
  review_creators: "/creators?status=applied,reviewing",
  update_customers: "/customers/local?lead_status=new",
  follow_up_customers: "/customers/local?follow_up=due&consent=true",
  verify_deliverables: "/creators?tab=collaborations",
  review_performance: "/analytics",
  manual_posting: "/tasks?category=manual_posting",
};

async function pendingCount(env: Env, category: string, date: string, dueSoonHours: number): Promise<{ count: number | null; urgent: boolean }> {
  const { end } = studioDayBounds(date);
  const one = async (sql: string, params: unknown[] = []) => (await first<{ n: number }>(env.DB, sql, params))?.n ?? 0;
  switch (category) {
    case "review_content":
      return { count: await one(`SELECT COUNT(*) AS n FROM content_items WHERE status = 'in_review'`), urgent: false };
    case "respond_inquiries":
      return { count: await one(`SELECT COUNT(*) AS n FROM inquiries WHERE status = 'open'`), urgent: false };
    case "review_creators":
      return { count: await one(`SELECT COUNT(*) AS n FROM creators WHERE status IN ('applied','reviewing')`), urgent: false };
    case "update_customers":
      return { count: await one(`SELECT COUNT(*) AS n FROM customers WHERE lead_status = 'new' AND last_contacted_at IS NULL AND referral_code NOT LIKE 'ERASED-%'`), urgent: false };
    case "verify_deliverables": {
      const n = await one(`SELECT COUNT(*) AS n FROM creator_collaborations WHERE status IN ('service_completed','submitted')`);
      const urgent = await one(`SELECT COUNT(*) AS n FROM creator_collaborations WHERE status IN ('service_completed','submitted') AND verification_due_at <= ?`, [
        new Date(Date.parse(end) + dueSoonHours * 3_600_000).toISOString(),
      ]);
      return { count: n, urgent: urgent > 0 };
    }
    case "manual_posting":
      return { count: 0, urgent: false }; // manual posting tasks are created per post when content is scheduled
    default:
      return { count: null, urgent: false };
  }
}

async function resolveAssignee(env: Env, t: TemplateRow): Promise<string | null> {
  if (t.assignee_user_id) {
    const u = await first<{ id: string }>(env.DB, `SELECT id FROM users WHERE id = ? AND status = 'active'`, [t.assignee_user_id]);
    if (u) return u.id;
  }
  if (!t.assignee_role_id) return null;
  // Spread work: pick the active user in the role with the fewest open tasks.
  const u = await first<{ id: string }>(
    env.DB,
    `SELECT u.id FROM users u WHERE u.role_id = ? AND u.status = 'active'
      ORDER BY (SELECT COUNT(*) FROM daily_tasks d WHERE d.assigned_to = u.id AND d.status IN ('todo','in_progress')), u.created_at LIMIT 1`,
    [t.assignee_role_id],
  );
  return u?.id ?? null;
}

export interface GenerationResult {
  date: string;
  created: number;
  skipped: { template_id: string; reason: string }[];
}

export async function generateDailyPlan(env: Env, date: string, generatedBy: "cron" | "manual_generate"): Promise<GenerationResult> {
  const settings = await getSetting(env, "tasks");
  const result: GenerationResult = { date, created: 0, skipped: [] };
  const templates = await all<TemplateRow>(env.DB, `SELECT * FROM task_templates WHERE enabled = 1 ORDER BY sort_order, created_at`);
  const now = nowIso();

  for (const t of templates) {
    if (!templateRunsOn(t, date)) {
      result.skipped.push({ template_id: t.id, reason: "not scheduled today" });
      continue;
    }
    if (t.category === "manual_posting") {
      result.skipped.push({ template_id: t.id, reason: "created per post when content is scheduled" });
      continue;
    }
    if (t.category === "follow_up_customers") {
      result.created += await generateFollowUps(env, t, date, generatedBy, settings.follow_up_batch_limit);
      continue;
    }
    const { count, urgent } = await pendingCount(env, t.category, date, settings.verification_due_soon_hours);
    if (t.only_when_pending && count === 0) {
      result.skipped.push({ template_id: t.id, reason: "nothing pending" });
      continue;
    }
    const res = await run(
      env.DB,
      `INSERT INTO daily_tasks (id, branch_id, task_date, template_id, generation_key, title, description, category, assigned_to, status, priority, related_count, link_path, human_only, generated_by, created_at, updated_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, 1, ?, ?, ?) ON CONFLICT(generation_key) DO NOTHING`,
      [
        newId("tsk"),
        date,
        t.id,
        `tpl:${t.id}:${date}`,
        t.title,
        t.description,
        t.category,
        await resolveAssignee(env, t),
        urgent ? "high" : t.priority,
        count ?? t.target_count,
        LINKS[t.category] ?? null,
        generatedBy,
        now,
        now,
      ],
    );
    if ((res.meta?.changes ?? 0) > 0) result.created++;
    else result.skipped.push({ template_id: t.id, reason: "already generated" });
  }
  return result;
}

/** One task per consenting customer whose follow-up date has arrived (capped by settings). */
async function generateFollowUps(env: Env, t: TemplateRow, date: string, generatedBy: string, limit: number): Promise<number> {
  const { end } = studioDayBounds(date);
  const customers = await all<{ id: string; display_name: string; consent_channels: string }>(
    env.DB,
    `SELECT id, display_name, consent_channels FROM customers
      WHERE marketing_consent = 1 AND next_follow_up_at IS NOT NULL AND next_follow_up_at <= ? AND lead_status NOT IN ('lost') AND referral_code NOT LIKE 'ERASED-%'
      ORDER BY next_follow_up_at LIMIT ?`,
    [end, limit],
  );
  const assignee = await resolveAssignee(env, t);
  const now = nowIso();
  let created = 0;
  for (const cu of customers) {
    const channels = (JSON.parse(cu.consent_channels || "[]") as string[]).join(", ") || "none";
    const res = await run(
      env.DB,
      `INSERT INTO daily_tasks (id, branch_id, task_date, template_id, generation_key, title, description, category, assigned_to, status, priority, related_entity_type, related_entity_id, link_path, human_only, generated_by, created_at, updated_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, 'follow_up_customers', ?, 'todo', ?, 'customer', ?, ?, 1, ?, ?, ?) ON CONFLICT(generation_key) DO NOTHING`,
      [
        newId("tsk"),
        date,
        t.id,
        `follow_up:${cu.id}:${date}`,
        `Follow up: ${cu.display_name}`,
        `Personal one-to-one message only, on a consented channel (${channels}). Log the contact on the customer record.`,
        assignee,
        t.priority,
        cu.id,
        `/customers/${cu.id}`,
        generatedBy,
        now,
        now,
      ],
    );
    if ((res.meta?.changes ?? 0) > 0) created++;
  }
  return created;
}

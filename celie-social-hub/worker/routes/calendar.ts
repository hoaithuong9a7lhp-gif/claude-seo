/** Content Calendar: scheduled content, events and campaign windows in one view. */
import { Hono } from "hono";
import { z } from "zod";
import { EVENT_TYPES } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit } from "../lib/audit";
import { Where, all, first, insert, run, update } from "../lib/db";
import { badRequest } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, requirePermission } from "../lib/rbac";
import { nowIso, isIsoDate } from "../lib/time";
import { parseBody, zIsoDateTime } from "../lib/validation";

export const calendarRoutes = new Hono<AppEnv>();

calendarRoutes.get("/", requirePermission("calendar:read"), async (c) => {
  const { from, to } = c.req.query();
  if (!from || !to || !isIsoDate(from) || !isIsoDate(to)) throw badRequest("Provide from and to as YYYY-MM-DD");
  const start = new Date(`${from}T00:00:00+07:00`).toISOString();
  const end = new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000 - 1).toISOString();
  if (Date.parse(end) - Date.parse(start) > 100 * 86_400_000) throw badRequest("Range is limited to 100 days");
  const user = c.get("user");
  const cw = new Where().branch(user, "ci.branch_id").add("ci.status <> 'archived'").add("COALESCE(ci.scheduled_at, ci.published_at) BETWEEN ? AND ?", start, end);
  const ew = new Where().branch(user).add("starts_at <= ? AND COALESCE(ends_at, starts_at) >= ?", end, start);
  const kw = new Where().branch(user).add("COALESCE(starts_at, '0000') <= ? AND COALESCE(ends_at, '9999') >= ?", end, start).add("status <> 'draft' OR starts_at IS NOT NULL");
  const [content, events, campaigns] = await Promise.all([
    all(c.env.DB, `SELECT ci.id, ci.title, ci.status, ci.pillar, ci.format, ci.primary_language, ci.scheduled_at, ci.published_at, ci.target_profile_ids FROM content_items ci ${cw.sql} ORDER BY COALESCE(ci.scheduled_at, ci.published_at)`, cw.params),
    all(c.env.DB, `SELECT * FROM calendar_events ${ew.sql} ORDER BY starts_at`, ew.params),
    all(c.env.DB, `SELECT id, name, status, starts_at, ends_at FROM campaigns ${kw.sql} ORDER BY starts_at`, kw.params),
  ]);
  return c.json({
    data: {
      content: content.map((r) => ({ ...r, scheduled_at: r.scheduled_at ?? r.published_at, target_profile_ids: JSON.parse(String(r.target_profile_ids ?? "[]")) })),
      events: events.map((e) => ({ ...e, all_day: e.all_day === 1 })),
      campaigns,
    },
  });
});

const eventSchema = z.object({
  title: z.string().trim().min(1).max(200),
  event_type: z.enum(EVENT_TYPES).default("other"),
  starts_at: zIsoDateTime,
  ends_at: zIsoDateTime.nullable().optional(),
  all_day: z.boolean().default(false),
  notes: z.string().trim().max(2000).nullable().optional(),
  branch_id: z.string().max(64).nullable().optional(),
});

calendarRoutes.post("/events", requirePermission("calendar:write"), async (c) => {
  const body = await parseBody(c, eventSchema);
  if (body.ends_at && Date.parse(body.ends_at) < Date.parse(body.starts_at)) throw badRequest("End must be after start");
  const id = newId("evt");
  const now = nowIso();
  await insert(c.env.DB, "calendar_events", { ...body, id, branch_id: branchForWrite(c.get("user"), body.branch_id), created_by: c.get("user").id, created_at: now, updated_at: now });
  await audit(c, { action: "calendar.event_created", entity_type: "calendar_event", entity_id: id, metadata: { event_type: body.event_type } });
  return c.json({ data: await first(c.env.DB, `SELECT * FROM calendar_events WHERE id = ?`, [id]) }, 201);
});

calendarRoutes.patch("/events/:id", requirePermission("calendar:write"), async (c) => {
  const id = c.req.param("id");
  assertInScope(c.get("user"), await first(c.env.DB, `SELECT * FROM calendar_events WHERE id = ?`, [id]), "Event");
  const body = await parseBody(c, eventSchema.partial());
  await update(c.env.DB, "calendar_events", id, { ...body, branch_id: undefined, updated_at: nowIso() });
  await audit(c, { action: "calendar.event_updated", entity_type: "calendar_event", entity_id: id, metadata: { fields: Object.keys(body) } });
  return c.json({ data: await first(c.env.DB, `SELECT * FROM calendar_events WHERE id = ?`, [id]) });
});

calendarRoutes.delete("/events/:id", requirePermission("calendar:write"), async (c) => {
  const id = c.req.param("id");
  assertInScope(c.get("user"), await first(c.env.DB, `SELECT * FROM calendar_events WHERE id = ?`, [id]), "Event");
  await run(c.env.DB, `DELETE FROM calendar_events WHERE id = ?`, [id]);
  await audit(c, { action: "calendar.event_deleted", entity_type: "calendar_event", entity_id: id });
  return c.json({ data: { deleted: true } });
});

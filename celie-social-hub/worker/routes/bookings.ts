/** Booking Management and the service menu. Bookings are entered by staff (or from a confirmed inquiry). */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { BOOKING_SOURCES, BOOKING_STATUSES, SERVICE_CATEGORIES } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { csvResponse, toCsv } from "../lib/csv";
import { Where, all, first, hydrate, insert, paginate, parsePaging, parseSort, run, update, type Row } from "../lib/db";
import { badRequest, invalidTransition, notFound } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, requirePermission } from "../lib/rbac";
import { isIsoDate, nowIso } from "../lib/time";
import { parseBody, zIsoDateTime, zMoney } from "../lib/validation";

export const bookingRoutes = new Hono<AppEnv>();

const BOOKING_TRANSITIONS: Record<string, string[]> = {
  requested: ["confirmed", "cancelled", "completed", "no_show"],
  confirmed: ["completed", "cancelled", "no_show", "requested"],
  completed: [],
  cancelled: ["requested"],
  no_show: ["requested"],
};

const SELECT = `b.*, cu.display_name AS customer_name, cu.customer_type, cu.preferred_language AS customer_language, s.category AS service_category, u.display_name AS created_by_name,
  e.status AS enrollment_status, e.campaign_id`;
const FROM = `bookings b LEFT JOIN customers cu ON cu.id = b.customer_id LEFT JOIN services s ON s.id = b.service_id LEFT JOIN users u ON u.id = b.created_by
  LEFT JOIN campaign_enrollments e ON e.id = b.campaign_enrollment_id`;

async function loadBooking(c: Context<AppEnv>, id: string) {
  return assertInScope(c.get("user"), await first<Row>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} WHERE b.id = ?`, [id]), "Booking");
}

function listWhere(c: Context<AppEnv>, q: Record<string, string>) {
  const where = new Where()
    .branch(c.get("user"), "b.branch_id")
    .eq("b.customer_id", q.customer_id)
    .eq("b.source", q.source)
    .eq("b.technician", q.technician)
    .eq("b.service_id", q.service_id)
    .search(["cu.display_name", "b.service_name", "b.technician"], q.q);
  if (q.status) where.in("b.status", q.status.split(","));
  if (q.from) {
    if (!isIsoDate(q.from)) throw badRequest("from must be YYYY-MM-DD");
    where.add("b.scheduled_at >= ?", new Date(`${q.from}T00:00:00+07:00`).toISOString());
  }
  if (q.to) {
    if (!isIsoDate(q.to)) throw badRequest("to must be YYYY-MM-DD");
    where.add("b.scheduled_at < ?", new Date(new Date(`${q.to}T00:00:00+07:00`).getTime() + 86_400_000).toISOString());
  }
  if (q.upcoming === "1") where.add("b.scheduled_at >= ? AND b.status IN ('requested','confirmed')", nowIso());
  return where;
}

/** Same technician, overlapping time window, still active. Returned as a warning; staff decide. */
async function overlapWarnings(c: Context<AppEnv>, b: { id?: string; technician?: string | null; scheduled_at: string; duration_min: number }): Promise<string[]> {
  if (!b.technician) return [];
  const start = Date.parse(b.scheduled_at);
  const end = start + b.duration_min * 60_000;
  const rows = await all<{ id: string; scheduled_at: string; duration_min: number; customer_name: string | null }>(
    c.env.DB,
    `SELECT b.id, b.scheduled_at, b.duration_min, cu.display_name AS customer_name FROM bookings b LEFT JOIN customers cu ON cu.id = b.customer_id
      WHERE b.technician = ? AND b.status IN ('requested','confirmed') AND b.id <> ? AND b.scheduled_at BETWEEN ? AND ?`,
    [b.technician, b.id ?? "", new Date(start - 12 * 3_600_000).toISOString(), new Date(end).toISOString()],
  );
  return rows
    .filter((r) => Date.parse(r.scheduled_at) < end && Date.parse(r.scheduled_at) + r.duration_min * 60_000 > start)
    .map((r) => `${b.technician} already has ${r.customer_name ?? "a booking"} at ${new Date(r.scheduled_at).toLocaleTimeString("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" })}`);
}

bookingRoutes.get("/bookings", requirePermission("bookings:read"), async (c) => {
  const q = c.req.query();
  const result = await paginate<Row>(c.env.DB, {
    select: SELECT,
    from: FROM,
    where: listWhere(c, q),
    orderBy: parseSort(q, { scheduled_at: "b.scheduled_at", created_at: "b.created_at", status: "b.status" }, q.upcoming === "1" ? "b.scheduled_at ASC" : "b.scheduled_at DESC"),
    paging: parsePaging(q),
  });
  return c.json(result);
});

bookingRoutes.get("/bookings/export.csv", requirePermission("bookings:read"), async (c) => {
  const where = listWhere(c, c.req.query());
  const rows = await all<Row>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} ${where.sql} ORDER BY b.scheduled_at DESC LIMIT 10000`, where.params);
  await audit(c, { action: "bookings.exported", entity_type: "booking", metadata: { rows: rows.length } });
  return csvResponse(
    `celie-bookings-${new Date().toISOString().slice(0, 10)}.csv`,
    toCsv(
      [
        { header: "Booking ID", value: (r: Row) => r.id },
        { header: "Scheduled at (UTC)", value: (r: Row) => r.scheduled_at },
        { header: "Customer", value: (r: Row) => r.customer_name },
        { header: "Customer type", value: (r: Row) => r.customer_type },
        { header: "Service", value: (r: Row) => r.service_name },
        { header: "Duration (min)", value: (r: Row) => r.duration_min },
        { header: "Technician", value: (r: Row) => r.technician },
        { header: "Status", value: (r: Row) => r.status },
        { header: "Source", value: (r: Row) => r.source },
        { header: "Quoted (VND)", value: (r: Row) => r.price_quoted },
        { header: "Final (VND)", value: (r: Row) => r.price_final },
        { header: "Campaign enrollment", value: (r: Row) => r.campaign_enrollment_id },
      ],
      rows,
    ),
  );
});

const bookingFields = {
  customer_id: z.string().max(64).nullable().optional(),
  service_id: z.string().max(64).nullable().optional(),
  service_name: z.string().trim().min(1).max(120).optional(),
  scheduled_at: zIsoDateTime,
  duration_min: z.number().int().min(5).max(600).optional(),
  technician: z.string().trim().max(80).nullable().optional(),
  source: z.enum(BOOKING_SOURCES).default("other"),
  price_quoted: zMoney.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  branch_id: z.string().max(64).nullable().optional(),
};

async function serviceDefaults(c: Context<AppEnv>, serviceId: string | null | undefined) {
  if (!serviceId) return null;
  const s = await first<{ name: string; duration_min: number; price: number; active: number }>(c.env.DB, `SELECT name, duration_min, price, active FROM services WHERE id = ?`, [serviceId]);
  if (!s) throw notFound("Service");
  return s;
}

bookingRoutes.post("/bookings", requirePermission("bookings:write"), async (c) => {
  const body = await parseBody(c, z.object({ ...bookingFields, status: z.enum(["requested", "confirmed"]).default("requested") }));
  const user = c.get("user");
  if (body.customer_id) assertInScope(user, await first(c.env.DB, `SELECT id, branch_id FROM customers WHERE id = ?`, [body.customer_id]), "Customer");
  const service = await serviceDefaults(c, body.service_id);
  const serviceName = body.service_name ?? service?.name;
  if (!serviceName) throw badRequest("Choose a service or enter a service name");
  const duration = body.duration_min ?? service?.duration_min ?? 60;
  const id = newId("bkg");
  const now = nowIso();
  await insert(c.env.DB, "bookings", {
    id,
    branch_id: branchForWrite(user, body.branch_id),
    customer_id: body.customer_id ?? null,
    service_id: body.service_id ?? null,
    service_name: serviceName,
    scheduled_at: body.scheduled_at,
    duration_min: duration,
    technician: body.technician ?? null,
    status: body.status,
    source: body.source,
    price_quoted: body.price_quoted ?? service?.price ?? null,
    notes: body.notes ?? null,
    created_by: user.id,
    created_at: now,
    updated_at: now,
  });
  if (body.customer_id) {
    await run(c.env.DB, `UPDATE customers SET lead_status = 'booked', updated_at = ? WHERE id = ? AND lead_status IN ('new','contacted','interested')`, [now, body.customer_id]);
  }
  const warnings = await overlapWarnings(c, { id, technician: body.technician, scheduled_at: body.scheduled_at, duration_min: duration });
  await audit(c, { action: "booking.created", entity_type: "booking", entity_id: id, metadata: { source: body.source, status: body.status } });
  return c.json({ data: await loadBooking(c, id), warnings }, 201);
});

bookingRoutes.get("/bookings/:id", requirePermission("bookings:read"), async (c) => c.json({ data: await loadBooking(c, c.req.param("id")) }));

bookingRoutes.patch("/bookings/:id", requirePermission("bookings:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadBooking(c, id);
  if (["completed"].includes(String(before.status))) throw invalidTransition("completed", "edited");
  const body = await parseBody(c, z.object(bookingFields).partial());
  const { branch_id: _b, ...rest } = body;
  if (rest.customer_id) assertInScope(c.get("user"), await first(c.env.DB, `SELECT id, branch_id FROM customers WHERE id = ?`, [rest.customer_id]), "Customer");
  if (rest.service_id) {
    const s = await serviceDefaults(c, rest.service_id);
    rest.service_name ??= s?.name;
    rest.duration_min ??= s?.duration_min;
  }
  await update(c.env.DB, "bookings", id, { ...rest, updated_at: nowIso() });
  const after = await loadBooking(c, id);
  const warnings = await overlapWarnings(c, { id, technician: after.technician as string | null, scheduled_at: String(after.scheduled_at), duration_min: Number(after.duration_min) });
  await audit(c, { action: "booking.updated", entity_type: "booking", entity_id: id, metadata: { fields: changedFields(before, rest as Row) } });
  return c.json({ data: after, warnings });
});

const statusSchema = z.object({
  status: z.enum(BOOKING_STATUSES),
  price_final: zMoney.nullable().optional(),
  reason: z.string().trim().max(300).nullable().optional(),
});

bookingRoutes.post("/bookings/:id/status", requirePermission("bookings:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadBooking(c, id);
  const body = await parseBody(c, statusSchema);
  const from = String(before.status);
  if (!(BOOKING_TRANSITIONS[from] ?? []).includes(body.status)) throw invalidTransition(from, body.status);
  const now = nowIso();
  const patch: Row = { status: body.status, updated_at: now };
  if (body.status === "completed") patch.price_final = body.price_final ?? before.price_final ?? before.price_quoted ?? null;
  if (body.reason) patch.notes = [before.notes, `${body.status}: ${body.reason}`].filter(Boolean).join("\n");
  await update(c.env.DB, "bookings", id, patch);
  if (body.status === "completed" && before.customer_id) {
    await run(c.env.DB, `UPDATE customers SET lead_status = 'customer', updated_at = ? WHERE id = ? AND lead_status IN ('new','contacted','interested','booked','inactive','lost')`, [now, before.customer_id]);
  }
  await audit(c, { action: `booking.${body.status}`, entity_type: "booking", entity_id: id, metadata: { from, to: body.status } });
  const after = await loadBooking(c, id);
  const hint =
    body.status === "completed" && after.campaign_enrollment_id && after.enrollment_status === "enrolled"
      ? "This booking is linked to a campaign enrollment. Record the completed service on the campaign page to calculate cashback."
      : undefined;
  return c.json({ data: after, ...(hint ? { hint } : {}) });
});

bookingRoutes.delete("/bookings/:id", requirePermission("bookings:write"), async (c) => {
  const id = c.req.param("id");
  const b = await loadBooking(c, id);
  if (b.status === "completed" || b.campaign_enrollment_id) throw invalidTransition(String(b.status), "deleted");
  await run(c.env.DB, `DELETE FROM bookings WHERE id = ?`, [id]);
  await audit(c, { action: "booking.deleted", entity_type: "booking", entity_id: id });
  return c.json({ data: { deleted: true } });
});

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------

const serviceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  name_en: z.string().trim().max(120).nullable().optional(),
  category: z.enum(SERVICE_CATEGORIES),
  duration_min: z.number().int().min(5).max(600),
  price: zMoney,
  active: z.boolean().default(true),
  branch_id: z.string().max(64).nullable().optional(),
});

bookingRoutes.get("/services", async (c) => {
  const q = c.req.query();
  const where = new Where().branch(c.get("user"));
  if (q.active !== "all") where.add("active = 1");
  const rows = await all<Row>(c.env.DB, `SELECT * FROM services ${where.sql} ORDER BY category, price`, where.params);
  return c.json({ data: rows.map((r) => hydrate(r, { bool: ["active"] })) });
});

bookingRoutes.post("/services", requirePermission("settings:write"), async (c) => {
  const body = await parseBody(c, serviceSchema);
  const id = newId("svc");
  const now = nowIso();
  await insert(c.env.DB, "services", { ...body, id, branch_id: branchForWrite(c.get("user"), body.branch_id), created_at: now, updated_at: now });
  await audit(c, { action: "service.created", entity_type: "service", entity_id: id, metadata: { price: body.price } });
  return c.json({ data: hydrate((await first<Row>(c.env.DB, `SELECT * FROM services WHERE id = ?`, [id]))!, { bool: ["active"] }) }, 201);
});

bookingRoutes.patch("/services/:id", requirePermission("settings:write"), async (c) => {
  const id = c.req.param("id");
  const before = assertInScope(c.get("user"), await first<Row>(c.env.DB, `SELECT * FROM services WHERE id = ?`, [id]), "Service");
  const body = await parseBody(c, serviceSchema.partial());
  const { branch_id: _b, ...rest } = body;
  await update(c.env.DB, "services", id, { ...rest, updated_at: nowIso() });
  await audit(c, { action: "service.updated", entity_type: "service", entity_id: id, metadata: { fields: changedFields(before, rest as Row) } });
  return c.json({ data: hydrate((await first<Row>(c.env.DB, `SELECT * FROM services WHERE id = ?`, [id]))!, { bool: ["active"] }) });
});

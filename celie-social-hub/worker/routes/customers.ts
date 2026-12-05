/**
 * Local & International Customer CRM.
 *
 * Records come only from staff entry or voluntary submissions. Marketing contact requires recorded
 * consent per channel; withdrawal is one click and always honoured. Contact details are encrypted and
 * revealed only on an audited request by a user with `customers:pii`.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { ACQUISITION_SOURCES, CONSENT_CHANNELS, CONSENT_SOURCES, CUSTOMER_LANGUAGES, CUSTOMER_TYPES, DATA_SOURCES, LEAD_STATUSES } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { decrypt, encrypt } from "../lib/crypto";
import { csvResponse, toCsv } from "../lib/csv";
import { Where, all, first, hydrate, insert, paginate, parsePaging, parseSort, run, update, type Row } from "../lib/db";
import { badRequest, businessRule, conflict, notFound } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertCan, assertInScope, branchForWrite, can, requirePermission } from "../lib/rbac";
import { addDays, nowIso } from "../lib/time";
import { parseBody, zIsoDate, zIsoDateTime } from "../lib/validation";
import {
  applyCustomerFilters,
  applyCustomerSearch,
  contactColumns,
  customerByReferralCode,
  customerView,
  eraseCustomer,
  filtersFromQuery,
  findPossibleDuplicates,
  isStrongMatch,
  mergeCustomers,
  recordConsentEvent,
  revealContact,
  segmentFiltersSchema,
  uniqueReferralCode,
} from "../domain/customers";
import { getSetting } from "../domain/settings";

export const customerRoutes = new Hono<AppEnv>();

const SORTS = {
  created_at: "c.created_at",
  display_name: "c.display_name",
  lead_status: "c.lead_status",
  next_follow_up_at: "c.next_follow_up_at",
  last_contacted_at: "c.last_contacted_at",
};
const LIST_SELECT = `c.*, (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = c.id AND b.status = 'completed') AS completed_bookings, r.display_name AS referred_by_name`;
const LIST_FROM = `customers c LEFT JOIN customers r ON r.id = c.referred_by_customer_id`;

async function loadRaw(c: Context<AppEnv>, id: string): Promise<Row> {
  const row = await first<Row>(c.env.DB, `SELECT * FROM customers WHERE id = ?`, [id]);
  return assertInScope(c.get("user"), row, "Customer");
}

async function listWhere(c: Context<AppEnv>, q: Record<string, string>) {
  const where = new Where().branch(c.get("user"), "c.branch_id");
  applyCustomerFilters(where, filtersFromQuery(q));
  if (q.segment_id) {
    const seg = await first<{ filters: string; customer_type: "local" | "international" | null }>(c.env.DB, `SELECT filters, customer_type FROM customer_segments WHERE id = ?`, [q.segment_id]);
    if (!seg) throw notFound("Segment");
    const f = segmentFiltersSchema.parse(JSON.parse(seg.filters));
    applyCustomerFilters(where, { ...f, customer_type: seg.customer_type ?? f.customer_type });
  }
  await applyCustomerSearch(c.env, where, q.q);
  return where;
}

// ---------------------------------------------------------------------------
// List / export / duplicates (static paths before /:id)
// ---------------------------------------------------------------------------

customerRoutes.get("/customers", requirePermission("customers:read"), async (c) => {
  const q = c.req.query();
  const where = await listWhere(c, q);
  const result = await paginate<Row>(c.env.DB, { select: LIST_SELECT, from: LIST_FROM, where, orderBy: parseSort(q, SORTS, "c.created_at DESC"), paging: parsePaging(q) });
  return c.json({ ...result, data: result.data.map(customerView) });
});

customerRoutes.get("/customers/export.csv", requirePermission("customers:export"), async (c) => {
  const q = c.req.query();
  const includeContact = q.include_contact === "1";
  if (includeContact) assertCan(c.get("user"), "customers:pii");
  const where = await listWhere(c, q);
  const rows = await all<Row>(c.env.DB, `SELECT ${LIST_SELECT} FROM ${LIST_FROM} ${where.sql} ORDER BY c.created_at DESC LIMIT 10000`, where.params);
  const enriched = await Promise.all(
    rows.map(async (r) => ({ ...customerView(r), ...(includeContact ? await revealContact(c.env, r) : {}) }) as Row),
  );
  const columns = [
    { header: "Customer ID", value: (r: Row) => r.id },
    { header: "Type", value: (r: Row) => r.customer_type },
    { header: "Display name", value: (r: Row) => r.display_name },
    ...(includeContact
      ? [
          { header: "Phone", value: (r: Row) => r.phone },
          { header: "Email", value: (r: Row) => r.email },
          { header: "Zalo", value: (r: Row) => r.zalo },
        ]
      : [
          { header: "Phone (masked)", value: (r: Row) => r.phone_hint },
          { header: "Email (masked)", value: (r: Row) => r.email_hint },
        ]),
    { header: "Social handle", value: (r: Row) => r.social_handle },
    { header: "Preferred language", value: (r: Row) => r.preferred_language },
    { header: "Self-reported area", value: (r: Row) => r.self_reported_area },
    { header: "Country", value: (r: Row) => r.country },
    { header: "Acquisition source", value: (r: Row) => r.acquisition_source },
    { header: "Lead status", value: (r: Row) => r.lead_status },
    { header: "Marketing consent", value: (r: Row) => (r.marketing_consent ? "yes" : "no") },
    { header: "Consent channels", value: (r: Row) => r.consent_channels },
    { header: "Referral code", value: (r: Row) => r.referral_code },
    { header: "Referred by", value: (r: Row) => r.referred_by_name },
    { header: "Completed visits", value: (r: Row) => r.completed_bookings },
    { header: "Tags", value: (r: Row) => r.tags },
    { header: "Data source", value: (r: Row) => r.data_source },
    { header: "Created at", value: (r: Row) => r.created_at },
    { header: "Last contacted", value: (r: Row) => r.last_contacted_at },
  ];
  await audit(c, { action: "customers.exported", entity_type: "customer", metadata: { rows: rows.length, include_contact: includeContact, filters: q } });
  return csvResponse(`celie-customers-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(columns, enriched));
});

customerRoutes.get("/customers/duplicates", requirePermission("customers:read"), async (c) => {
  const where = new Where().branch(c.get("user"));
  const groups: { matched_on: string; customers: Row[] }[] = [];
  for (const [key, col] of [
    ["phone", "phone_hash"],
    ["email", "email_hash"],
  ] as const) {
    const hashes = await all<{ h: string }>(
      c.env.DB,
      `SELECT ${col} AS h FROM customers ${where.sql ? `${where.sql} AND` : "WHERE"} ${col} IS NOT NULL GROUP BY ${col} HAVING COUNT(*) > 1 LIMIT 50`,
      where.params,
    );
    for (const { h } of hashes) {
      const rows = await all<Row>(c.env.DB, `SELECT * FROM customers WHERE ${col} = ? ORDER BY created_at`, [h]);
      groups.push({ matched_on: key, customers: rows.map(customerView) });
    }
  }
  return c.json({ data: groups });
});

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

const baseFields = {
  customer_type: z.enum(CUSTOMER_TYPES),
  display_name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
  zalo: z.string().trim().max(60).nullable().optional(),
  social_handle: z.string().trim().max(80).nullable().optional(),
  preferred_language: z.enum(CUSTOMER_LANGUAGES).default("vi"),
  self_reported_area: z.string().trim().max(80).nullable().optional(),
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/, "Use a 2-letter country code")
    .transform((s) => s.toUpperCase())
    .nullable()
    .optional(),
  stay_start: zIsoDate.nullable().optional(),
  stay_end: zIsoDate.nullable().optional(),
  acquisition_source: z.enum(ACQUISITION_SOURCES).default("other"),
  acquisition_detail: z.string().trim().max(200).nullable().optional(),
  preferences: z.record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean(), z.array(z.string().max(60)).max(20)])).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  lead_status: z.enum(LEAD_STATUSES).default("new"),
  data_source: z.enum(DATA_SOURCES).default("manual_entry"),
  next_follow_up_at: zIsoDateTime.nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
};

const createSchema = z.object({
  ...baseFields,
  marketing_consent: z.boolean().default(false),
  consent_channels: z.array(z.enum(CONSENT_CHANNELS)).max(CONSENT_CHANNELS.length).default([]),
  consent_source: z.enum(CONSENT_SOURCES).optional(),
  consent_evidence: z.string().trim().max(500).nullable().optional(),
  referral_code_used: z.string().trim().max(20).nullable().optional(),
  branch_id: z.string().max(64).nullable().optional(),
  allow_duplicate: z.boolean().default(false),
});

function checkStay(start?: string | null, end?: string | null) {
  if (start && end && end < start) throw badRequest("Stay end must be on or after stay start");
}

customerRoutes.post("/customers", requirePermission("customers:write"), async (c) => {
  const body = await parseBody(c, createSchema);
  const user = c.get("user");
  checkStay(body.stay_start, body.stay_end);
  const crm = await getSetting(c.env, "crm");
  if (body.marketing_consent) {
    if (!body.consent_channels.length) throw badRequest("Select at least one consented channel");
    if (!body.consent_source) throw badRequest("Record how consent was given");
    if (crm.require_consent_evidence && !body.consent_evidence) throw badRequest("Consent evidence is required by CRM settings");
  }
  const contact = await contactColumns(c.env, { phone: body.phone ?? null, email: body.email ?? null, zalo: body.zalo ?? null });
  const duplicates = await findPossibleDuplicates(c.env, { phone_hash: contact.phone_hash, email_hash: contact.email_hash, social_handle: body.social_handle, display_name: body.display_name }, null);
  if (!body.allow_duplicate && duplicates.some(isStrongMatch)) {
    throw conflict("A customer with the same phone, email or social handle already exists", { possible_duplicates: duplicates });
  }
  let referredBy: string | null = null;
  if (body.referral_code_used) {
    const referrer = await customerByReferralCode(c.env, body.referral_code_used);
    if (!referrer) throw badRequest("Unknown referral code", [{ path: "referral_code_used", message: "Unknown referral code" }]);
    referredBy = referrer.id;
  }
  const id = newId("cus");
  const now = new Date();
  const nowStr = now.toISOString();
  await insert(c.env.DB, "customers", {
    id,
    branch_id: branchForWrite(user, body.branch_id),
    customer_type: body.customer_type,
    display_name: body.display_name,
    ...contact,
    social_handle: body.social_handle ?? null,
    preferred_language: body.preferred_language,
    self_reported_area: body.self_reported_area ?? null,
    country: body.country ?? null,
    stay_start: body.stay_start ?? null,
    stay_end: body.stay_end ?? null,
    acquisition_source: referredBy && body.acquisition_source === "other" ? "referral" : body.acquisition_source,
    acquisition_detail: body.acquisition_detail ?? null,
    preferences: body.preferences ?? {},
    tags: body.tags ?? [],
    marketing_consent: body.marketing_consent,
    consent_channels: body.marketing_consent ? body.consent_channels : [],
    consent_updated_at: body.marketing_consent ? nowStr : null,
    lead_status: body.lead_status,
    referral_code: await uniqueReferralCode(c.env),
    referred_by_customer_id: referredBy,
    data_source: body.data_source,
    next_follow_up_at: body.next_follow_up_at ?? (body.marketing_consent ? addDays(now, crm.default_follow_up_days).toISOString() : null),
    notes_enc: await encrypt(c.env, body.notes ?? null),
    created_by: user.id,
    created_at: nowStr,
    updated_at: nowStr,
  });
  if (body.marketing_consent) {
    await recordConsentEvent(c.env, { customer_id: id, action: "granted", channels: body.consent_channels, source: body.consent_source!, evidence: body.consent_evidence, recorded_by: user.id });
  }
  if (referredBy) {
    await insert(c.env.DB, "referrals", { id: newId("ref"), campaign_id: null, referrer_customer_id: referredBy, referred_customer_id: id, referral_code: body.referral_code_used!.toUpperCase(), status: "pending", created_at: nowStr, updated_at: nowStr });
  }
  await audit(c, {
    action: "customer.created",
    entity_type: "customer",
    entity_id: id,
    metadata: { customer_type: body.customer_type, source: body.acquisition_source, data_source: body.data_source, consent: body.marketing_consent, duplicate_override: body.allow_duplicate && duplicates.length > 0 },
  });
  const row = await first<Row>(c.env.DB, `SELECT ${LIST_SELECT} FROM ${LIST_FROM} WHERE c.id = ?`, [id]);
  return c.json({ data: customerView(row!), possible_duplicates: duplicates }, 201);
});

// ---------------------------------------------------------------------------
// Detail / update
// ---------------------------------------------------------------------------

customerRoutes.get("/customers/:id", requirePermission("customers:read"), async (c) => {
  const raw = await loadRaw(c, c.req.param("id"));
  const id = String(raw.id);
  const user = c.get("user");
  const [referredBy, bookings, enrollments, referrals, consentEvents, inquiries, stats, duplicates] = await Promise.all([
    raw.referred_by_customer_id ? first(c.env.DB, `SELECT id, display_name, referral_code FROM customers WHERE id = ?`, [raw.referred_by_customer_id]) : Promise.resolve(null),
    all(c.env.DB, `SELECT id, service_name, scheduled_at, status, price_final, price_quoted, source, campaign_enrollment_id FROM bookings WHERE customer_id = ? ORDER BY scheduled_at DESC LIMIT 50`, [id]),
    all(
      c.env.DB,
      `SELECT e.id, e.campaign_id, k.name AS campaign_name, e.status, e.slot_number, e.service_value, e.cashback_amount, e.created_at, p.status AS payout_status
         FROM campaign_enrollments e JOIN campaigns k ON k.id = e.campaign_id LEFT JOIN cashback_payouts p ON p.enrollment_id = e.id WHERE e.customer_id = ? ORDER BY e.created_at DESC`,
      [id],
    ),
    all(
      c.env.DB,
      `SELECT r.id, r.status, r.created_at, r.campaign_id, k.name AS campaign_name, cu.id AS referred_customer_id, cu.display_name AS referred_name
         FROM referrals r JOIN customers cu ON cu.id = r.referred_customer_id LEFT JOIN campaigns k ON k.id = r.campaign_id WHERE r.referrer_customer_id = ? ORDER BY r.created_at DESC`,
      [id],
    ),
    all(c.env.DB, `SELECT e.id, e.action, e.channels, e.source, e.evidence, e.created_at, u.display_name AS recorded_by_name FROM consent_events e LEFT JOIN users u ON u.id = e.recorded_by WHERE e.customer_id = ? ORDER BY e.created_at DESC`, [id]),
    all(c.env.DB, `SELECT id, channel, status, subject, last_message_at FROM inquiries WHERE customer_id = ? ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 20`, [id]),
    first<{ completed: number; spent: number; upcoming: number }>(
      c.env.DB,
      `SELECT SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed, COALESCE(SUM(CASE WHEN status = 'completed' THEN COALESCE(price_final, price_quoted, 0) ELSE 0 END), 0) AS spent,
              SUM(CASE WHEN status IN ('requested','confirmed') AND scheduled_at >= ? THEN 1 ELSE 0 END) AS upcoming FROM bookings WHERE customer_id = ?`,
      [nowIso(), id],
    ),
    findPossibleDuplicates(c.env, { phone_hash: raw.phone_hash, email_hash: raw.email_hash, social_handle: raw.social_handle as string | null }, id),
  ]);
  return c.json({
    data: {
      ...customerView(raw),
      notes: await decrypt(c.env, raw.notes_enc as string | null),
      referred_by: referredBy,
      stats: { completed_bookings: stats?.completed ?? 0, total_spent: stats?.spent ?? 0, upcoming_bookings: stats?.upcoming ?? 0, referrals_made: referrals.length },
      bookings,
      enrollments,
      referrals,
      consent_events: consentEvents.map((e) => hydrate(e, { json: ["channels"] })),
      inquiries,
      possible_duplicates: duplicates,
      permissions: { can_edit: can(user, "customers:write"), can_reveal_contact: can(user, "customers:pii"), can_delete: can(user, "customers:delete"), can_export: can(user, "customers:export") },
    },
  });
});

const patchSchema = z.object({ ...baseFields, branch_id: z.string().max(64).nullable().optional() }).partial();

customerRoutes.patch("/customers/:id", requirePermission("customers:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadRaw(c, id);
  if (String(before.referral_code).startsWith("ERASED-")) throw businessRule("Erased records cannot be edited");
  const body = await parseBody(c, patchSchema);
  checkStay(body.stay_start ?? (before.stay_start as string | null), body.stay_end ?? (before.stay_end as string | null));
  const { phone, email, zalo, notes, branch_id, ...rest } = body;
  if ((phone !== undefined || email !== undefined || zalo !== undefined) && !can(c.get("user"), "customers:pii")) {
    throw businessRule("Changing contact details requires the customers:pii permission");
  }
  const contact = await contactColumns(c.env, { phone, email, zalo });
  if (contact.phone_hash || contact.email_hash) {
    const dups = (await findPossibleDuplicates(c.env, { phone_hash: contact.phone_hash, email_hash: contact.email_hash }, id)).filter(isStrongMatch);
    if (dups.length) throw conflict("Another customer already uses this phone or email", { possible_duplicates: dups });
  }
  const patch: Row = { ...rest, ...contact, updated_at: nowIso() };
  if (notes !== undefined) patch.notes_enc = await encrypt(c.env, notes);
  if (branch_id !== undefined && !c.get("user").branch_id) patch.branch_id = branch_id;
  const fields = [...changedFields(before, rest as Row), ...Object.keys(contact).filter((k) => k.endsWith("_enc")).map((k) => k.replace("_enc", "")), ...(notes !== undefined ? ["notes"] : [])];
  await update(c.env.DB, "customers", id, patch);
  await audit(c, { action: "customer.updated", entity_type: "customer", entity_id: id, metadata: { fields } });
  const row = await first<Row>(c.env.DB, `SELECT ${LIST_SELECT} FROM ${LIST_FROM} WHERE c.id = ?`, [id]);
  return c.json({ data: customerView(row!) });
});

/** Reveals decrypted contact details. Every reveal is written to the audit log. */
customerRoutes.post("/customers/:id/reveal-contact", requirePermission("customers:pii"), async (c) => {
  const raw = await loadRaw(c, c.req.param("id"));
  const body = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(200) }));
  await audit(c, { action: "customer.contact_revealed", entity_type: "customer", entity_id: String(raw.id), summary: `Reason: ${body.reason}` });
  return c.json({ data: await revealContact(c.env, raw) });
});

// ---------------------------------------------------------------------------
// Consent & contact log
// ---------------------------------------------------------------------------

const consentSchema = z.object({
  action: z.enum(["grant", "withdraw", "update"]),
  channels: z.array(z.enum(CONSENT_CHANNELS)).max(CONSENT_CHANNELS.length).default([]),
  source: z.enum(CONSENT_SOURCES),
  evidence: z.string().trim().max(500).nullable().optional(),
});

customerRoutes.post("/customers/:id/consent", requirePermission("customers:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadRaw(c, id);
  const body = await parseBody(c, consentSchema);
  const crm = await getSetting(c.env, "crm");
  if (body.action !== "withdraw") {
    if (!body.channels.length) throw badRequest("Select at least one channel");
    if (crm.require_consent_evidence && !body.evidence) throw badRequest("Consent evidence is required by CRM settings");
  }
  const now = nowIso();
  const granted = body.action !== "withdraw";
  await update(c.env.DB, "customers", id, {
    marketing_consent: granted,
    consent_channels: granted ? body.channels : [],
    consent_updated_at: now,
    // Withdrawal stops all scheduled marketing follow-ups.
    next_follow_up_at: granted ? undefined : null,
    updated_at: now,
  });
  await recordConsentEvent(c.env, {
    customer_id: id,
    action: body.action === "grant" ? "granted" : body.action === "withdraw" ? "withdrawn" : "updated",
    channels: granted ? body.channels : (JSON.parse(String(before.consent_channels || "[]")) as string[]),
    source: body.source,
    evidence: body.evidence,
    recorded_by: c.get("user").id,
  });
  if (!granted) {
    await run(
      c.env.DB,
      `UPDATE daily_tasks SET status = 'skipped', notes = 'Consent withdrawn', updated_at = ? WHERE related_entity_type = 'customer' AND related_entity_id = ? AND category = 'follow_up_customers' AND status IN ('todo','in_progress')`,
      [now, id],
    );
  }
  await audit(c, { action: `customer.consent_${body.action}`, entity_type: "customer", entity_id: id, metadata: { channels: body.channels, source: body.source } });
  const row = await first<Row>(c.env.DB, `SELECT ${LIST_SELECT} FROM ${LIST_FROM} WHERE c.id = ?`, [id]);
  return c.json({ data: customerView(row!) });
});

const contactLogSchema = z.object({
  channel: z.enum(CONSENT_CHANNELS),
  purpose: z.enum(["marketing", "service"]),
  next_follow_up_at: zIsoDateTime.nullable().optional(),
  lead_status: z.enum(LEAD_STATUSES).optional(),
});

/**
 * Records that a person contacted this customer (one-to-one, by hand). Marketing contact is refused
 * unless consent exists for that channel; service messages (booking confirmations, replies) are allowed.
 */
customerRoutes.post("/customers/:id/contact-log", requirePermission("customers:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadRaw(c, id);
  const body = await parseBody(c, contactLogSchema);
  const channels = JSON.parse(String(before.consent_channels || "[]")) as string[];
  if (body.purpose === "marketing" && (!before.marketing_consent || !channels.includes(body.channel))) {
    throw businessRule(`No marketing consent recorded for ${body.channel}. Only service messages are allowed.`);
  }
  const now = nowIso();
  await update(c.env.DB, "customers", id, {
    last_contacted_at: now,
    next_follow_up_at: body.next_follow_up_at === undefined ? null : body.next_follow_up_at,
    lead_status: body.lead_status ?? (before.lead_status === "new" ? "contacted" : undefined),
    updated_at: now,
  });
  await run(
    c.env.DB,
    `UPDATE daily_tasks SET status = 'done', completed_at = ?, completed_by = ?, updated_at = ? WHERE related_entity_type = 'customer' AND related_entity_id = ? AND category = 'follow_up_customers' AND status IN ('todo','in_progress')`,
    [now, c.get("user").id, now, id],
  );
  await audit(c, { action: "customer.contacted", entity_type: "customer", entity_id: id, metadata: { channel: body.channel, purpose: body.purpose } });
  const row = await first<Row>(c.env.DB, `SELECT ${LIST_SELECT} FROM ${LIST_FROM} WHERE c.id = ?`, [id]);
  return c.json({ data: customerView(row!) });
});

// ---------------------------------------------------------------------------
// Merge & erasure
// ---------------------------------------------------------------------------

customerRoutes.post("/customers/:id/merge", requirePermission("customers:write", "customers:delete"), async (c) => {
  const keepId = c.req.param("id");
  await loadRaw(c, keepId);
  const body = await parseBody(c, z.object({ duplicate_id: z.string().min(3).max(64) }));
  await loadRaw(c, body.duplicate_id);
  const result = await mergeCustomers(c.env, keepId, body.duplicate_id);
  await audit(c, { action: "customer.merged", entity_type: "customer", entity_id: keepId, metadata: { merged_id: body.duplicate_id, moved: result.moved } });
  const row = await first<Row>(c.env.DB, `SELECT ${LIST_SELECT} FROM ${LIST_FROM} WHERE c.id = ?`, [keepId]);
  return c.json({ data: customerView(row!), moved: result.moved });
});

const erasureSchema = z.object({
  requested_via: z.enum(["customer_request", "staff_correction", "retention_policy"]),
  confirm_display_name: z.string().trim().min(1).max(120),
});

customerRoutes.post("/customers/:id/erase", requirePermission("customers:delete"), async (c) => {
  const id = c.req.param("id");
  const raw = await loadRaw(c, id);
  const body = await parseBody(c, erasureSchema);
  if (body.confirm_display_name !== raw.display_name) throw badRequest("Type the customer's display name exactly to confirm erasure");
  const result = await eraseCustomer(c.env, id, c.get("user"), body.requested_via);
  await audit(c, { action: "customer.erased", entity_type: "customer", entity_id: id, metadata: { mode: result.mode, requested_via: body.requested_via } });
  return c.json({ data: result });
});

// ---------------------------------------------------------------------------
// Segments
// ---------------------------------------------------------------------------

const segmentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  customer_type: z.enum(CUSTOMER_TYPES).nullable().optional(),
  filters: segmentFiltersSchema.default({}),
});

async function segmentCount(c: Context<AppEnv>, filters: z.infer<typeof segmentFiltersSchema>, type: string | null) {
  const where = new Where().branch(c.get("user"), "c.branch_id");
  applyCustomerFilters(where, { ...filters, customer_type: (type as "local" | "international" | null) ?? filters.customer_type });
  return (await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM customers c ${where.sql}`, where.params))?.n ?? 0;
}

customerRoutes.get("/segments", requirePermission("customers:read"), async (c) => {
  const rows = await all<Row>(c.env.DB, `SELECT s.*, u.display_name AS created_by_name FROM customer_segments s LEFT JOIN users u ON u.id = s.created_by ORDER BY s.name`);
  const data = await Promise.all(
    rows.map(async (r) => {
      const seg = hydrate(r, { json: ["filters"] });
      return { ...seg, customer_count: await segmentCount(c, segmentFiltersSchema.parse(seg.filters ?? {}), (r.customer_type as string | null) ?? null) };
    }),
  );
  return c.json({ data });
});

customerRoutes.post("/segments", requirePermission("customers:write"), async (c) => {
  const body = await parseBody(c, segmentSchema);
  const id = newId("seg");
  const now = nowIso();
  await insert(c.env.DB, "customer_segments", { id, name: body.name, description: body.description ?? null, customer_type: body.customer_type ?? null, filters: body.filters, created_by: c.get("user").id, created_at: now, updated_at: now });
  await audit(c, { action: "segment.created", entity_type: "segment", entity_id: id });
  return c.json({ data: hydrate((await first<Row>(c.env.DB, `SELECT * FROM customer_segments WHERE id = ?`, [id]))!, { json: ["filters"] }) }, 201);
});

customerRoutes.patch("/segments/:id", requirePermission("customers:write"), async (c) => {
  const id = c.req.param("id");
  if (!(await first(c.env.DB, `SELECT id FROM customer_segments WHERE id = ?`, [id]))) throw notFound("Segment");
  const body = await parseBody(c, segmentSchema.partial());
  await update(c.env.DB, "customer_segments", id, { ...body, updated_at: nowIso() });
  await audit(c, { action: "segment.updated", entity_type: "segment", entity_id: id, metadata: { fields: Object.keys(body) } });
  return c.json({ data: hydrate((await first<Row>(c.env.DB, `SELECT * FROM customer_segments WHERE id = ?`, [id]))!, { json: ["filters"] }) });
});

customerRoutes.delete("/segments/:id", requirePermission("customers:write"), async (c) => {
  const id = c.req.param("id");
  const res = await run(c.env.DB, `DELETE FROM customer_segments WHERE id = ?`, [id]);
  if (!(res.meta?.changes ?? 0)) throw notFound("Segment");
  await audit(c, { action: "segment.deleted", entity_type: "segment", entity_id: id });
  return c.json({ data: { deleted: true } });
});

/** Preview customers matching unsaved filters (used by the segment builder). */
customerRoutes.post("/segments/preview", requirePermission("customers:read"), async (c) => {
  const body = await parseBody(c, z.object({ filters: segmentFiltersSchema, customer_type: z.enum(CUSTOMER_TYPES).nullable().optional() }));
  const where = new Where().branch(c.get("user"), "c.branch_id");
  applyCustomerFilters(where, { ...body.filters, customer_type: body.customer_type ?? body.filters.customer_type });
  const result = await paginate<Row>(c.env.DB, { select: LIST_SELECT, from: LIST_FROM, where, orderBy: "c.created_at DESC", paging: parsePaging({ page_size: "10" }) });
  return c.json({ data: result.data.map(customerView), total: result.meta.total });
});

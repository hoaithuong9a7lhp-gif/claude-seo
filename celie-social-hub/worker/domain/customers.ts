/**
 * Customer CRM domain: encrypted contact fields, blind-index deduplication, segment filters,
 * merging and erasure.
 *
 * Customers are only ever created by staff entry or by the customer's own submission. Contact
 * details are stored encrypted (AES-GCM) with keyed HMAC indexes for exact-match deduplication.
 */
import { z } from "zod";
import { ACQUISITION_SOURCES, CONSENT_CHANNELS, CUSTOMER_LANGUAGES, CUSTOMER_TYPES, LEAD_STATUSES } from "../../shared/constants";
import { maskEmail, maskPhone } from "../../shared/format";
import type { AuthUser, Env } from "../env";
import { blindIndex, decrypt, encrypt, normalizeEmail, normalizePhone, sha256Hex } from "../lib/crypto";
import { Where, all, first, hydrate, insert, stmt, type Row } from "../lib/db";
import { badRequest, businessRule } from "../lib/errors";
import { newId, newReferralCode } from "../lib/ids";
import { nowIso } from "../lib/time";
import { zIsoDate } from "../lib/validation";

const SECRET_COLUMNS = ["phone_enc", "phone_hash", "email_enc", "email_hash", "zalo_enc", "notes_enc"];

/** Public shape of a customer row: no ciphertext, no hashes; masked hints and presence flags only. */
export function customerView(row: Row): Row {
  const out = hydrate(row, { json: ["preferences", "tags", "consent_channels"], bool: ["marketing_consent"] });
  out.has_phone = !!row.phone_enc;
  out.has_email = !!row.email_enc;
  out.has_zalo = !!row.zalo_enc;
  out.has_notes = !!row.notes_enc;
  for (const k of SECRET_COLUMNS) delete out[k];
  return out;
}

export interface ContactInput {
  phone?: string | null;
  email?: string | null;
  zalo?: string | null;
}

/** Encrypts and indexes contact fields. Only keys present in the input are returned. */
export async function contactColumns(env: Env, input: ContactInput): Promise<Row> {
  const out: Row = {};
  if (input.phone !== undefined) {
    const phone = input.phone ? normalizePhone(input.phone) : null;
    if (input.phone && !phone) throw badRequest("Phone number is not valid", [{ path: "phone", message: "Invalid phone number" }]);
    out.phone_enc = await encrypt(env, phone);
    out.phone_hash = await blindIndex(env, phone);
    out.phone_hint = phone ? maskPhone(phone) : null;
  }
  if (input.email !== undefined) {
    const email = input.email ? normalizeEmail(input.email) : null;
    if (input.email && !email) throw badRequest("Email address is not valid", [{ path: "email", message: "Invalid email" }]);
    out.email_enc = await encrypt(env, email);
    out.email_hash = await blindIndex(env, email);
    out.email_hint = email ? maskEmail(email) : null;
  }
  if (input.zalo !== undefined) {
    const zalo = input.zalo?.trim() || null;
    out.zalo_enc = await encrypt(env, zalo ? normalizePhone(zalo) ?? zalo : null);
  }
  return out;
}

export interface DuplicateMatch {
  id: string;
  display_name: string;
  customer_type: string;
  lead_status: string;
  phone_hint: string | null;
  email_hint: string | null;
  matched_on: string[];
}

/** Exact matches on phone / email (blind index) or social handle, plus same-name hints. */
export async function findPossibleDuplicates(
  env: Env,
  probe: { phone_hash?: unknown; email_hash?: unknown; social_handle?: string | null; display_name?: string | null },
  excludeId: string | null,
): Promise<DuplicateMatch[]> {
  const ors: string[] = [];
  const params: unknown[] = [];
  if (probe.phone_hash) ors.push("phone_hash = ?"), params.push(probe.phone_hash);
  if (probe.email_hash) ors.push("email_hash = ?"), params.push(probe.email_hash);
  const handle = probe.social_handle?.trim().replace(/^@/, "").toLowerCase();
  if (handle) ors.push("LOWER(REPLACE(social_handle, '@', '')) = ?"), params.push(handle);
  if (probe.display_name?.trim()) ors.push("LOWER(display_name) = ?"), params.push(probe.display_name.trim().toLowerCase());
  if (!ors.length) return [];
  const rows = await all<Row>(
    env.DB,
    `SELECT id, display_name, customer_type, lead_status, phone_hint, email_hint, phone_hash, email_hash, social_handle FROM customers WHERE (${ors.join(" OR ")}) AND id <> ? LIMIT 10`,
    [...params, excludeId ?? ""],
  );
  return rows.map((r) => {
    const matched: string[] = [];
    if (probe.phone_hash && r.phone_hash === probe.phone_hash) matched.push("phone");
    if (probe.email_hash && r.email_hash === probe.email_hash) matched.push("email");
    if (handle && String(r.social_handle ?? "").replace(/^@/, "").toLowerCase() === handle) matched.push("social_handle");
    if (probe.display_name && String(r.display_name).toLowerCase() === probe.display_name.trim().toLowerCase()) matched.push("name");
    return {
      id: String(r.id),
      display_name: String(r.display_name),
      customer_type: String(r.customer_type),
      lead_status: String(r.lead_status),
      phone_hint: (r.phone_hint as string | null) ?? null,
      email_hint: (r.email_hint as string | null) ?? null,
      matched_on: matched,
    };
  });
}

/** True when a match is on a unique contact identifier (not just the name). */
export const isStrongMatch = (m: DuplicateMatch) => m.matched_on.some((k) => k !== "name");

// ---------------------------------------------------------------------------
// Segments / list filters
// ---------------------------------------------------------------------------

export const segmentFiltersSchema = z
  .object({
    customer_type: z.enum(CUSTOMER_TYPES).optional(),
    lead_statuses: z.array(z.enum(LEAD_STATUSES)).max(LEAD_STATUSES.length).optional(),
    acquisition_sources: z.array(z.enum(ACQUISITION_SOURCES)).max(ACQUISITION_SOURCES.length).optional(),
    languages: z.array(z.enum(CUSTOMER_LANGUAGES)).max(CUSTOMER_LANGUAGES.length).optional(),
    marketing_consent: z.boolean().optional(),
    consent_channel: z.enum(CONSENT_CHANNELS).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    areas: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    created_after: zIsoDate.optional(),
    created_before: zIsoDate.optional(),
    has_completed_booking: z.boolean().optional(),
    follow_up_due: z.boolean().optional(),
  })
  .strict();
export type SegmentFilters = z.infer<typeof segmentFiltersSchema>;

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export function applyCustomerFilters(where: Where, f: SegmentFilters, alias = "c", now = new Date()): Where {
  const col = (name: string) => `${alias}.${name}`;
  where.eq(col("customer_type"), f.customer_type).in(col("lead_status"), f.lead_statuses).in(col("acquisition_source"), f.acquisition_sources).in(col("preferred_language"), f.languages);
  if (f.marketing_consent !== undefined) where.add(`${col("marketing_consent")} = ?`, f.marketing_consent ? 1 : 0);
  if (f.consent_channel) where.add(`${col("marketing_consent")} = 1 AND ${col("consent_channels")} LIKE ?`, `%"${f.consent_channel}"%`);
  if (f.tags?.length) where.add(`(${f.tags.map(() => `${col("tags")} LIKE ? ESCAPE '\\'`).join(" OR ")})`, ...f.tags.map((t) => `%"${likeEscape(t)}"%`));
  if (f.areas?.length) where.add(`(${f.areas.map(() => `${col("self_reported_area")} LIKE ? ESCAPE '\\'`).join(" OR ")})`, ...f.areas.map((a) => `%${likeEscape(a)}%`));
  if (f.created_after) where.add(`${col("created_at")} >= ?`, new Date(`${f.created_after}T00:00:00+07:00`).toISOString());
  if (f.created_before) where.add(`${col("created_at")} < ?`, new Date(new Date(`${f.created_before}T00:00:00+07:00`).getTime() + 86_400_000).toISOString());
  if (f.has_completed_booking !== undefined) {
    where.add(`${f.has_completed_booking ? "" : "NOT "}EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = ${col("id")} AND b.status = 'completed')`);
  }
  if (f.follow_up_due) where.add(`${col("next_follow_up_at")} IS NOT NULL AND ${col("next_follow_up_at")} <= ?`, now.toISOString());
  return where;
}

/** Parses list query-string parameters into segment filters. */
export function filtersFromQuery(q: Record<string, string | undefined>): SegmentFilters {
  const list = (v?: string) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined);
  const bool = (v?: string) => (v === undefined || v === "" ? undefined : ["1", "true", "yes"].includes(v.toLowerCase()));
  const parsed = segmentFiltersSchema.safeParse({
    customer_type: q.type || q.customer_type || undefined,
    lead_statuses: list(q.lead_status),
    acquisition_sources: list(q.source),
    languages: list(q.language),
    marketing_consent: bool(q.consent),
    consent_channel: q.consent_channel || undefined,
    tags: list(q.tag),
    areas: list(q.area),
    created_after: q.created_after || undefined,
    created_before: q.created_before || undefined,
    has_completed_booking: bool(q.has_completed_booking),
    follow_up_due: q.follow_up === "due" ? true : undefined,
  });
  if (!parsed.success) throw badRequest("Invalid filter", parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return parsed.data;
}

/** Free-text search across name / handle / referral code, plus exact phone or email lookup via blind index. */
export async function applyCustomerSearch(env: Env, where: Where, q: string | undefined, alias = "c"): Promise<void> {
  const term = q?.trim();
  if (!term) return;
  const like = `%${likeEscape(term)}%`;
  const clauses = [`${alias}.display_name LIKE ? ESCAPE '\\'`, `${alias}.social_handle LIKE ? ESCAPE '\\'`, `${alias}.referral_code LIKE ? ESCAPE '\\'`];
  const params: unknown[] = [like, like, like];
  const email = normalizeEmail(term);
  if (email) clauses.push(`${alias}.email_hash = ?`), params.push(await blindIndex(env, email));
  const phone = /^[+\d][\d\s.\-()]{6,}$/.test(term) ? normalizePhone(term) : null;
  if (phone) clauses.push(`${alias}.phone_hash = ?`), params.push(await blindIndex(env, phone));
  where.add(`(${clauses.join(" OR ")})`, ...params);
}

// ---------------------------------------------------------------------------
// Referral codes
// ---------------------------------------------------------------------------

export async function uniqueReferralCode(env: Env): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = newReferralCode();
    if (!(await first(env.DB, `SELECT 1 AS x FROM customers WHERE referral_code = ?`, [code]))) return code;
  }
  throw new Error("Could not allocate a unique referral code");
}

export async function customerByReferralCode(env: Env, code: string): Promise<{ id: string; display_name: string } | null> {
  return first(env.DB, `SELECT id, display_name FROM customers WHERE referral_code = ? AND referral_code NOT LIKE 'ERASED-%'`, [code.trim().toUpperCase()]);
}

// ---------------------------------------------------------------------------
// Contact reveal
// ---------------------------------------------------------------------------

export async function revealContact(env: Env, row: Row): Promise<{ phone: string | null; email: string | null; zalo: string | null }> {
  return {
    phone: await decrypt(env, row.phone_enc as string | null),
    email: await decrypt(env, row.email_enc as string | null),
    zalo: await decrypt(env, row.zalo_enc as string | null),
  };
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

/** Merges `dropId` into `keepId`: history moves to the kept record, empty fields are filled, the duplicate is removed. */
export async function mergeCustomers(env: Env, keepId: string, dropId: string): Promise<{ moved: Record<string, number> }> {
  if (keepId === dropId) throw badRequest("Choose two different customers");
  const keep = await first<Row>(env.DB, `SELECT * FROM customers WHERE id = ?`, [keepId]);
  const drop = await first<Row>(env.DB, `SELECT * FROM customers WHERE id = ?`, [dropId]);
  if (!keep || !drop) throw badRequest("Both customers must exist");
  const clash = await first<{ name: string }>(
    env.DB,
    `SELECT k.name FROM campaign_enrollments a JOIN campaign_enrollments b ON a.campaign_id = b.campaign_id JOIN campaigns k ON k.id = a.campaign_id WHERE a.customer_id = ? AND b.customer_id = ? LIMIT 1`,
    [keepId, dropId],
  );
  if (clash) throw businessRule(`Both records are enrolled in "${clash.name}". Cancel one enrollment before merging.`);

  const patch: Row = {};
  const fillable = ["phone_enc", "phone_hash", "phone_hint", "email_enc", "email_hash", "email_hint", "zalo_enc", "social_handle", "self_reported_area", "country", "stay_start", "stay_end", "acquisition_detail", "notes_enc", "referred_by_customer_id", "next_follow_up_at", "last_contacted_at"];
  for (const k of fillable) if (!keep[k] && drop[k] && !(k === "referred_by_customer_id" && drop[k] === keepId)) patch[k] = drop[k];
  if (keep.notes_enc && drop.notes_enc) {
    const merged = [await decrypt(env, keep.notes_enc as string), await decrypt(env, drop.notes_enc as string)].filter(Boolean).join("\n---\n");
    patch.notes_enc = await encrypt(env, merged);
  }
  const tags = Array.from(new Set([...(JSON.parse(String(keep.tags || "[]")) as string[]), ...(JSON.parse(String(drop.tags || "[]")) as string[])]));
  patch.tags = JSON.stringify(tags);
  const prefs = { ...(JSON.parse(String(drop.preferences || "{}")) as Row), ...(JSON.parse(String(keep.preferences || "{}")) as Row) };
  patch.preferences = JSON.stringify(prefs);
  // The most recent consent decision wins (withdrawals included).
  if (String(drop.consent_updated_at ?? "") > String(keep.consent_updated_at ?? "")) {
    patch.marketing_consent = drop.marketing_consent;
    patch.consent_channels = drop.consent_channels;
    patch.consent_updated_at = drop.consent_updated_at;
  }
  patch.updated_at = nowIso();

  const counts: Record<string, number> = {};
  const moves: [string, string][] = [
    ["bookings", "customer_id"],
    ["inquiries", "customer_id"],
    ["consent_events", "customer_id"],
    ["campaign_enrollments", "customer_id"],
    ["cashback_payouts", "customer_id"],
    ["creators", "customer_id"],
    ["referrals", "referrer_customer_id"],
  ];
  for (const [table, column] of moves) {
    const n = await first<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, [dropId]);
    counts[table] = n?.n ?? 0;
  }
  const cols = Object.keys(patch);
  await env.DB.batch([
    ...moves.map(([table, column]) => stmt(env.DB, `UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, [keepId, dropId])),
    stmt(env.DB, `UPDATE OR IGNORE referrals SET referred_customer_id = ? WHERE referred_customer_id = ?`, [keepId, dropId]),
    stmt(env.DB, `DELETE FROM referrals WHERE referred_customer_id = ? OR referrer_customer_id = referred_customer_id`, [dropId]),
    stmt(env.DB, `UPDATE customers SET referred_by_customer_id = ? WHERE referred_by_customer_id = ? AND id <> ?`, [keepId, dropId, keepId]),
    stmt(env.DB, `UPDATE customers SET referred_by_customer_id = NULL WHERE id = ? AND referred_by_customer_id = ?`, [keepId, dropId]),
    // Clear the duplicate's blind indexes first so the kept record can take them over.
    stmt(env.DB, `UPDATE customers SET phone_hash = NULL, email_hash = NULL WHERE id = ?`, [dropId]),
    stmt(env.DB, `UPDATE customers SET ${cols.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, [...cols.map((k) => patch[k]), keepId]),
    stmt(env.DB, `DELETE FROM customers WHERE id = ?`, [dropId]),
  ]);
  return { moved: counts };
}

// ---------------------------------------------------------------------------
// Erasure
// ---------------------------------------------------------------------------

/**
 * Erases a customer on request. Records with approved or paid cashback are anonymised (amounts
 * are retained for accounting); otherwise the record and its conversations are deleted.
 */
export async function eraseCustomer(env: Env, id: string, actor: AuthUser, requestedVia: string): Promise<{ mode: "deleted" | "anonymized" }> {
  const financial = await first<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM cashback_payouts WHERE customer_id = ? AND status IN ('approved','paid')`, [id]);
  const now = nowIso();
  const shared = [
    stmt(env.DB, `DELETE FROM inquiries WHERE customer_id = ?`, [id]),
    stmt(env.DB, `UPDATE bookings SET notes = NULL WHERE customer_id = ?`, [id]),
    stmt(env.DB, `UPDATE campaign_enrollments SET notes = NULL WHERE customer_id = ?`, [id]),
    stmt(env.DB, `UPDATE creators SET customer_id = NULL WHERE customer_id = ?`, [id]),
    stmt(env.DB, `INSERT INTO erasure_log (id, subject_type, subject_hash, requested_via, erased_by, erased_at) VALUES (?, 'customer', ?, ?, ?, ?)`, [
      newId("era"),
      await sha256Hex(`customer:${id}`),
      requestedVia,
      actor.id,
      now,
    ]),
  ];
  if ((financial?.n ?? 0) > 0) {
    await env.DB.batch([
      ...shared,
      stmt(env.DB, `DELETE FROM consent_events WHERE customer_id = ?`, [id]),
      stmt(
        env.DB,
        `UPDATE customers SET display_name = 'Erased customer', phone_enc = NULL, phone_hash = NULL, phone_hint = NULL, email_enc = NULL, email_hash = NULL, email_hint = NULL,
           zalo_enc = NULL, social_handle = NULL, self_reported_area = NULL, country = NULL, stay_start = NULL, stay_end = NULL, acquisition_detail = NULL,
           preferences = '{}', tags = '[]', marketing_consent = 0, consent_channels = '[]', consent_updated_at = ?, lead_status = 'inactive',
           referral_code = ?, next_follow_up_at = NULL, last_contacted_at = NULL, notes_enc = NULL, updated_at = ? WHERE id = ?`,
        [now, `ERASED-${id.slice(-10).toUpperCase()}`, now, id],
      ),
    ]);
    return { mode: "anonymized" };
  }
  await env.DB.batch([...shared, stmt(env.DB, `DELETE FROM customers WHERE id = ?`, [id])]);
  return { mode: "deleted" };
}

export async function recordConsentEvent(
  env: Env,
  e: { customer_id: string; action: "granted" | "withdrawn" | "updated"; channels: string[]; source: string; evidence?: string | null; recorded_by: string | null },
): Promise<void> {
  await insert(env.DB, "consent_events", { id: newId("cev"), ...e, channels: e.channels, evidence: e.evidence ?? null, created_at: nowIso() });
}

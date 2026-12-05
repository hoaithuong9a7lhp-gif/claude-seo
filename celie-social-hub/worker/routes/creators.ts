/**
 * Creator Management: real local creators who apply or are invited, reviewed on merit, and
 * separately agreed collaborations with a manual 7-day deliverable verification window.
 *
 * Deliverables never include reviews or ratings, and every sponsored post must carry a clear
 * disclosure. Follower counts are self-reported or manually checked; nothing is scraped.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { deliverableSchema, findReviewRequirements, verificationState } from "../../shared/campaign";
import { CREATOR_PLATFORMS, CREATOR_STATUSES, CUSTOMER_LANGUAGES, DELIVERABLE_TYPES } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { decrypt, encrypt, sha256Hex } from "../lib/crypto";
import { csvResponse, toCsv } from "../lib/csv";
import { Where, all, first, hydrate, insert, paginate, parsePaging, parseSort, run, update, type Row } from "../lib/db";
import { badRequest, businessRule, invalidTransition, notFound } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, can, requirePermission } from "../lib/rbac";
import { nowIso } from "../lib/time";
import { parseBody, zIsoDateTime, zUrl } from "../lib/validation";
import { getSetting } from "../domain/settings";

export const creatorRoutes = new Hono<AppEnv>();

const REVIEW_TRANSITIONS: Record<string, string[]> = {
  applied: ["reviewing", "approved", "rejected"],
  reviewing: ["approved", "rejected"],
  approved: ["active", "paused", "ended"],
  active: ["paused", "ended"],
  paused: ["active", "ended"],
  rejected: ["reviewing"],
  ended: [],
};

function creatorView(row: Row): Row {
  const out = hydrate(row, { json: ["languages", "niches"], bool: ["disclosure_agreed"] });
  out.has_contact = !!row.contact_enc;
  out.has_payout_details = !!row.payout_details_enc;
  delete out.contact_enc;
  delete out.payout_details_enc;
  return out;
}

function collabView(row: Row, dueSoonHours: number, now = new Date()): Row {
  const out = hydrate(row, { json: ["agreed_deliverables", "deliverable_links"], bool: ["disclosure_required", "disclosure_confirmed"] });
  out.verification_state = verificationState({ status: String(row.status), verification_due_at: (row.verification_due_at as string | null) ?? null }, now, dueSoonHours);
  return out;
}

const CREATOR_SELECT = `cr.*, u.display_name AS reviewed_by_name,
  (SELECT COUNT(*) FROM creator_collaborations cc WHERE cc.creator_id = cr.id) AS collaborations_total,
  (SELECT COUNT(*) FROM creator_collaborations cc WHERE cc.creator_id = cr.id AND cc.status = 'verified') AS collaborations_verified`;
const CREATOR_FROM = `creators cr LEFT JOIN users u ON u.id = cr.reviewed_by`;

async function loadCreatorRaw(c: Context<AppEnv>, id: string): Promise<Row> {
  return assertInScope(c.get("user"), await first<Row>(c.env.DB, `SELECT ${CREATOR_SELECT} FROM ${CREATOR_FROM} WHERE cr.id = ?`, [id]), "Creator");
}

function listWhere(c: Context<AppEnv>, q: Record<string, string>) {
  const where = new Where().branch(c.get("user"), "cr.branch_id").eq("cr.primary_platform", q.platform).search(["cr.display_name", "cr.handle", "cr.audience_area"], q.q);
  if (q.status) where.in("cr.status", q.status.split(","));
  if (q.language) where.add("cr.languages LIKE ?", `%"${q.language.replace(/[%_"]/g, "")}"%`);
  if (q.niche) where.add("cr.niches LIKE ?", `%"${q.niche.replace(/[%_"]/g, "")}"%`);
  return where;
}

// ---------------------------------------------------------------------------
// Creators
// ---------------------------------------------------------------------------

creatorRoutes.get("/creators", requirePermission("creators:read"), async (c) => {
  const q = c.req.query();
  const result = await paginate<Row>(c.env.DB, {
    select: CREATOR_SELECT,
    from: CREATOR_FROM,
    where: listWhere(c, q),
    orderBy: parseSort(q, { created_at: "cr.created_at", display_name: "cr.display_name", follower_count: "cr.follower_count", status: "cr.status" }, "cr.created_at DESC"),
    paging: parsePaging(q),
  });
  return c.json({ ...result, data: result.data.map(creatorView) });
});

creatorRoutes.get("/creators/export.csv", requirePermission("creators:read"), async (c) => {
  const where = listWhere(c, c.req.query());
  const rows = (await all<Row>(c.env.DB, `SELECT ${CREATOR_SELECT} FROM ${CREATOR_FROM} ${where.sql} ORDER BY cr.created_at DESC LIMIT 5000`, where.params)).map(creatorView);
  await audit(c, { action: "creators.exported", entity_type: "creator", metadata: { rows: rows.length } });
  return csvResponse(
    `celie-creators-${new Date().toISOString().slice(0, 10)}.csv`,
    toCsv(
      [
        { header: "Creator ID", value: (r: Row) => r.id },
        { header: "Display name", value: (r: Row) => r.display_name },
        { header: "Platform", value: (r: Row) => r.primary_platform },
        { header: "Handle", value: (r: Row) => r.handle },
        { header: "Profile URL", value: (r: Row) => r.profile_url },
        { header: "Followers", value: (r: Row) => r.follower_count },
        { header: "Follower count source", value: (r: Row) => r.follower_count_source },
        { header: "Audience area", value: (r: Row) => r.audience_area },
        { header: "Languages", value: (r: Row) => r.languages },
        { header: "Niches", value: (r: Row) => r.niches },
        { header: "Status", value: (r: Row) => r.status },
        { header: "Disclosure agreed", value: (r: Row) => (r.disclosure_agreed ? "yes" : "no") },
        { header: "Collaborations", value: (r: Row) => r.collaborations_total },
        { header: "Verified", value: (r: Row) => r.collaborations_verified },
        { header: "Created at", value: (r: Row) => r.created_at },
      ],
      rows,
    ),
  );
});

const creatorFields = {
  display_name: z.string().trim().min(1).max(120),
  primary_platform: z.enum(CREATOR_PLATFORMS),
  handle: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .transform((s) => s.replace(/^@/, "")),
  profile_url: zUrl.nullable().optional(),
  follower_count: z.number().int().min(0).max(100_000_000).nullable().optional(),
  // "verified_api" is reserved for counts read through an official API, never typed in.
  follower_count_source: z.enum(["self_reported", "manual_check"]).default("self_reported"),
  audience_area: z.string().trim().max(120).nullable().optional(),
  languages: z.array(z.enum(CUSTOMER_LANGUAGES)).max(6).default([]),
  niches: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  contact: z.string().trim().max(200).nullable().optional(),
  payout_details: z.string().trim().max(500).nullable().optional(),
  application_notes: z.string().trim().max(2000).nullable().optional(),
  disclosure_agreed: z.boolean().default(false),
  customer_id: z.string().max(64).nullable().optional(),
  branch_id: z.string().max(64).nullable().optional(),
};

function contactHint(contact: string | null | undefined): string | null {
  if (!contact) return null;
  if (contact.includes("@") && !contact.startsWith("@")) {
    const [u, d] = contact.split("@");
    return `${u.charAt(0)}***@${d}`;
  }
  const digits = contact.replace(/\D/g, "");
  return digits.length >= 4 ? `***${digits.slice(-4)}` : "***";
}

creatorRoutes.post("/creators", requirePermission("creators:write"), async (c) => {
  const body = await parseBody(c, z.object(creatorFields));
  const user = c.get("user");
  const id = newId("crt");
  const now = nowIso();
  const { contact, payout_details, branch_id, ...rest } = body;
  await insert(c.env.DB, "creators", {
    ...rest,
    id,
    branch_id: branchForWrite(user, branch_id),
    contact_enc: await encrypt(c.env, contact ?? null),
    contact_hint: contactHint(contact),
    payout_details_enc: await encrypt(c.env, payout_details ?? null),
    status: "applied",
    disclosure_agreed_at: body.disclosure_agreed ? now : null,
    created_by: user.id,
    created_at: now,
    updated_at: now,
  });
  await audit(c, { action: "creator.created", entity_type: "creator", entity_id: id, metadata: { platform: body.primary_platform, disclosure_agreed: body.disclosure_agreed } });
  return c.json({ data: creatorView(await loadCreatorRaw(c, id)) }, 201);
});

creatorRoutes.get("/creators/:id", requirePermission("creators:read"), async (c) => {
  const raw = await loadCreatorRaw(c, c.req.param("id"));
  const settings = await getSetting(c.env, "tasks");
  const collabs = await all<Row>(
    c.env.DB,
    `SELECT cc.*, k.name AS campaign_name, vu.display_name AS verified_by_name FROM creator_collaborations cc LEFT JOIN campaigns k ON k.id = cc.campaign_id LEFT JOIN users vu ON vu.id = cc.verified_by WHERE cc.creator_id = ? ORDER BY cc.created_at DESC`,
    [raw.id],
  );
  const user = c.get("user");
  return c.json({
    data: {
      ...creatorView(raw),
      collaborations: collabs.map((r) => collabView(r, settings.verification_due_soon_hours)),
      permissions: { can_edit: can(user, "creators:write"), can_review: can(user, "creators:review"), can_reveal_contact: can(user, "creators:write") },
    },
  });
});

creatorRoutes.patch("/creators/:id", requirePermission("creators:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadCreatorRaw(c, id);
  const body = await parseBody(c, z.object(creatorFields).partial());
  const { contact, payout_details, branch_id: _b, disclosure_agreed, ...rest } = body;
  if (disclosure_agreed === false && before.disclosure_agreed && ["approved", "active"].includes(String(before.status))) {
    throw businessRule("Approved creators must keep the disclosure agreement. Pause or end the creator instead.");
  }
  const patch: Row = { ...rest, updated_at: nowIso() };
  if (contact !== undefined) Object.assign(patch, { contact_enc: await encrypt(c.env, contact), contact_hint: contactHint(contact) });
  if (payout_details !== undefined) patch.payout_details_enc = await encrypt(c.env, payout_details);
  if (disclosure_agreed !== undefined) Object.assign(patch, { disclosure_agreed, disclosure_agreed_at: disclosure_agreed ? (before.disclosure_agreed_at ?? nowIso()) : null });
  const fields = [...changedFields(before, { ...rest, disclosure_agreed }), ...(contact !== undefined ? ["contact"] : []), ...(payout_details !== undefined ? ["payout_details"] : [])];
  await update(c.env.DB, "creators", id, patch);
  await audit(c, { action: "creator.updated", entity_type: "creator", entity_id: id, metadata: { fields } });
  return c.json({ data: creatorView(await loadCreatorRaw(c, id)) });
});

creatorRoutes.post("/creators/:id/review", requirePermission("creators:review"), async (c) => {
  const id = c.req.param("id");
  const before = await loadCreatorRaw(c, id);
  const body = await parseBody(c, z.object({ status: z.enum(CREATOR_STATUSES), notes: z.string().trim().max(2000).nullable().optional() }));
  const from = String(before.status);
  if (!(REVIEW_TRANSITIONS[from] ?? []).includes(body.status)) throw invalidTransition(from, body.status);
  if (["approved", "active"].includes(body.status) && !before.disclosure_agreed) {
    throw businessRule("The creator must agree to clear sponsorship disclosure before approval");
  }
  if (body.status === "rejected" && !body.notes) throw badRequest("Add a short reason for the rejection");
  const now = nowIso();
  await update(c.env.DB, "creators", id, { status: body.status, review_notes: body.notes ?? before.review_notes ?? null, reviewed_by: c.get("user").id, reviewed_at: now, updated_at: now });
  await audit(c, { action: `creator.${body.status}`, entity_type: "creator", entity_id: id, metadata: { from, to: body.status } });
  return c.json({ data: creatorView(await loadCreatorRaw(c, id)) });
});

creatorRoutes.post("/creators/:id/reveal-contact", requirePermission("creators:write"), async (c) => {
  const raw = await loadCreatorRaw(c, c.req.param("id"));
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(200) }));
  const showPayout = can(c.get("user"), "cashback:pay");
  await audit(c, { action: "creator.contact_revealed", entity_type: "creator", entity_id: String(raw.id), summary: `Reason: ${reason}`, metadata: { payout_details: showPayout } });
  const full = await first<{ contact_enc: string | null; payout_details_enc: string | null }>(c.env.DB, `SELECT contact_enc, payout_details_enc FROM creators WHERE id = ?`, [raw.id]);
  return c.json({ data: { contact: await decrypt(c.env, full?.contact_enc), payout_details: showPayout ? await decrypt(c.env, full?.payout_details_enc) : null } });
});

/** Deletes a creator record (e.g. on request). Creators with verified work are kept for campaign records. */
creatorRoutes.delete("/creators/:id", requirePermission("creators:review"), async (c) => {
  const id = c.req.param("id");
  await loadCreatorRaw(c, id);
  const verified = await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM creator_collaborations WHERE creator_id = ? AND status = 'verified'`, [id]);
  if ((verified?.n ?? 0) > 0) throw businessRule("This creator has verified collaborations. End the creator instead, or clear their contact details.");
  await run(c.env.DB, `DELETE FROM creators WHERE id = ?`, [id]);
  await insert(c.env.DB, "erasure_log", { id: newId("era"), subject_type: "creator", subject_hash: await sha256Hex(`creator:${id}`), requested_via: "staff_deletion", erased_by: c.get("user").id, erased_at: nowIso() });
  await audit(c, { action: "creator.deleted", entity_type: "creator", entity_id: id });
  return c.json({ data: { deleted: true } });
});

// ---------------------------------------------------------------------------
// Collaborations
// ---------------------------------------------------------------------------

const COLLAB_SELECT = `cc.*, cr.display_name AS creator_name, cr.handle AS creator_handle, cr.primary_platform, k.name AS campaign_name, vu.display_name AS verified_by_name, cr.branch_id`;
const COLLAB_FROM = `creator_collaborations cc JOIN creators cr ON cr.id = cc.creator_id LEFT JOIN campaigns k ON k.id = cc.campaign_id LEFT JOIN users vu ON vu.id = cc.verified_by`;

async function loadCollab(c: Context<AppEnv>, id: string) {
  const settings = await getSetting(c.env, "tasks");
  const row = assertInScope(c.get("user"), await first<Row>(c.env.DB, `SELECT ${COLLAB_SELECT} FROM ${COLLAB_FROM} WHERE cc.id = ?`, [id]), "Collaboration");
  return collabView(row, settings.verification_due_soon_hours);
}

creatorRoutes.get("/collaborations", requirePermission("creators:read"), async (c) => {
  const q = c.req.query();
  const settings = await getSetting(c.env, "tasks");
  const now = new Date();
  const where = new Where().branch(c.get("user"), "cr.branch_id").eq("cc.creator_id", q.creator_id).eq("cc.campaign_id", q.campaign_id).search(["cr.display_name", "cr.handle"], q.q);
  if (q.status) where.in("cc.status", q.status.split(","));
  if (q.due === "overdue") where.add("cc.status IN ('service_completed','submitted') AND cc.verification_due_at < ?", now.toISOString());
  if (q.due === "due_soon") where.add("cc.status IN ('service_completed','submitted') AND cc.verification_due_at BETWEEN ? AND ?", now.toISOString(), new Date(now.getTime() + settings.verification_due_soon_hours * 3_600_000).toISOString());
  if (q.due === "open") where.add("cc.status IN ('agreed','service_completed','submitted')");
  const result = await paginate<Row>(c.env.DB, {
    select: COLLAB_SELECT,
    from: COLLAB_FROM,
    where,
    orderBy: parseSort(q, { verification_due_at: "cc.verification_due_at", created_at: "cc.created_at" }, "CASE WHEN cc.verification_due_at IS NULL THEN 1 ELSE 0 END, cc.verification_due_at ASC, cc.created_at DESC"),
    paging: parsePaging(q),
  });
  return c.json({ ...result, data: result.data.map((r) => collabView(r, settings.verification_due_soon_hours, now)) });
});

const collabSchema = z.object({
  campaign_id: z.string().max(64).nullable().optional(),
  enrollment_id: z.string().max(64).nullable().optional(),
  agreed_deliverables: z.array(deliverableSchema).min(1).max(10),
  agreement_summary: z.string().trim().max(2000).nullable().optional(),
  agreed_at: zIsoDateTime.optional(),
  disclosure_required: z.boolean().default(true),
});

creatorRoutes.post("/creators/:id/collaborations", requirePermission("creators:write"), async (c) => {
  const creator = await loadCreatorRaw(c, c.req.param("id"));
  const raw = await c.req.json().catch(() => null);
  if (findReviewRequirements(raw).length) throw businessRule("Collaborations cannot include reviews or ratings (including Google reviews).");
  const body = await parseBody(c, collabSchema);
  if (!["approved", "active"].includes(String(creator.status))) throw businessRule("Only approved creators can have collaborations");
  if (!creator.disclosure_agreed) throw businessRule("The creator must agree to sponsorship disclosure first");
  if (body.campaign_id && !(await first(c.env.DB, `SELECT id FROM campaigns WHERE id = ?`, [body.campaign_id]))) throw notFound("Campaign");
  if (body.enrollment_id) {
    const enr = await first<{ campaign_id: string }>(c.env.DB, `SELECT campaign_id FROM campaign_enrollments WHERE id = ?`, [body.enrollment_id]);
    if (!enr) throw notFound("Enrollment");
    if (body.campaign_id && enr.campaign_id !== body.campaign_id) throw badRequest("The enrollment belongs to a different campaign");
  }
  const id = newId("col");
  const now = nowIso();
  await insert(c.env.DB, "creator_collaborations", {
    id,
    creator_id: creator.id,
    campaign_id: body.campaign_id ?? null,
    enrollment_id: body.enrollment_id ?? null,
    agreed_deliverables: body.agreed_deliverables,
    agreement_summary: body.agreement_summary ?? null,
    agreed_at: body.agreed_at ?? now,
    status: "agreed",
    disclosure_required: body.disclosure_required,
    created_by: c.get("user").id,
    created_at: now,
    updated_at: now,
  });
  if (creator.status === "approved") await update(c.env.DB, "creators", String(creator.id), { status: "active", updated_at: now });
  await audit(c, { action: "collaboration.agreed", entity_type: "collaboration", entity_id: id, metadata: { creator_id: creator.id, campaign_id: body.campaign_id, deliverables: body.agreed_deliverables.map((d) => d.type) } });
  return c.json({ data: await loadCollab(c, id) }, 201);
});

creatorRoutes.get("/collaborations/:id", requirePermission("creators:read"), async (c) => c.json({ data: await loadCollab(c, c.req.param("id")) }));

creatorRoutes.post("/collaborations/:id/service-completed", requirePermission("creators:write"), async (c) => {
  const collab = await loadCollab(c, c.req.param("id"));
  if (collab.status !== "agreed") throw invalidTransition(String(collab.status), "service_completed");
  const { service_date } = await parseBody(c, z.object({ service_date: zIsoDateTime }));
  const campaign = collab.campaign_id ? await first<{ verification_window_days: number }>(c.env.DB, `SELECT verification_window_days FROM campaigns WHERE id = ?`, [collab.campaign_id]) : null;
  const days = campaign?.verification_window_days ?? 7;
  await update(c.env.DB, "creator_collaborations", String(collab.id), {
    status: "service_completed",
    service_date,
    verification_due_at: new Date(Date.parse(service_date) + days * 86_400_000).toISOString(),
    updated_at: nowIso(),
  });
  await audit(c, { action: "collaboration.service_completed", entity_type: "collaboration", entity_id: String(collab.id), metadata: { window_days: days } });
  return c.json({ data: await loadCollab(c, String(collab.id)) });
});

const linkSchema = z.object({ url: zUrl, type: z.enum(DELIVERABLE_TYPES), posted_at: zIsoDateTime.nullable().optional() });

creatorRoutes.post("/collaborations/:id/deliverables", requirePermission("creators:write"), async (c) => {
  const collab = await loadCollab(c, c.req.param("id"));
  if (!["service_completed", "submitted"].includes(String(collab.status))) throw businessRule("Deliverables can be recorded after the service is completed");
  const { links } = await parseBody(c, z.object({ links: z.array(linkSchema).min(1).max(20) }));
  await update(c.env.DB, "creator_collaborations", String(collab.id), { deliverable_links: links, status: "submitted", updated_at: nowIso() });
  await audit(c, { action: "collaboration.deliverables_submitted", entity_type: "collaboration", entity_id: String(collab.id), metadata: { links: links.length } });
  return c.json({ data: await loadCollab(c, String(collab.id)) });
});

const collabVerifySchema = z.object({
  decision: z.enum(["verified", "rejected"]),
  disclosure_confirmed: z.boolean(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

/** A person opens each link and confirms the agreed deliverables and a visible sponsorship disclosure. */
creatorRoutes.post("/collaborations/:id/verify", requirePermission("campaigns:verify"), async (c) => {
  const collab = await loadCollab(c, c.req.param("id"));
  if (collab.status !== "submitted") throw businessRule("Record the deliverable links before verifying");
  const body = await parseBody(c, collabVerifySchema);
  if (body.decision === "verified" && collab.disclosure_required && !body.disclosure_confirmed) {
    throw businessRule("Every sponsored post must show a clear disclosure. Ask the creator to add it, then verify again.");
  }
  if (body.decision === "rejected" && !body.notes) throw badRequest("Explain what is missing");
  const now = nowIso();
  await update(c.env.DB, "creator_collaborations", String(collab.id), {
    status: body.decision,
    disclosure_confirmed: body.disclosure_confirmed,
    verified_by: c.get("user").id,
    verified_at: now,
    verification_notes: body.notes ?? null,
    updated_at: now,
  });
  await run(
    c.env.DB,
    `UPDATE daily_tasks SET status = 'done', completed_at = ?, completed_by = ?, updated_at = ? WHERE related_entity_type = 'collaboration' AND related_entity_id = ? AND status IN ('todo','in_progress')`,
    [now, c.get("user").id, now, collab.id],
  );
  await audit(c, {
    action: `collaboration.${body.decision}`,
    entity_type: "collaboration",
    entity_id: String(collab.id),
    metadata: { disclosure_confirmed: body.disclosure_confirmed, late: collab.verification_state === "overdue" },
  });
  return c.json({ data: await loadCollab(c, String(collab.id)) });
});

creatorRoutes.post("/collaborations/:id/reopen", requirePermission("campaigns:verify"), async (c) => {
  const collab = await loadCollab(c, c.req.param("id"));
  if (collab.status !== "rejected") throw invalidTransition(String(collab.status), "submitted");
  await update(c.env.DB, "creator_collaborations", String(collab.id), { status: "submitted", updated_at: nowIso() });
  await audit(c, { action: "collaboration.reopened", entity_type: "collaboration", entity_id: String(collab.id) });
  return c.json({ data: await loadCollab(c, String(collab.id)) });
});

creatorRoutes.post("/collaborations/:id/cancel", requirePermission("creators:write"), async (c) => {
  const collab = await loadCollab(c, c.req.param("id"));
  if (["verified", "cancelled"].includes(String(collab.status))) throw invalidTransition(String(collab.status), "cancelled");
  await update(c.env.DB, "creator_collaborations", String(collab.id), { status: "cancelled", updated_at: nowIso() });
  await audit(c, { action: "collaboration.cancelled", entity_type: "collaboration", entity_id: String(collab.id) });
  return c.json({ data: await loadCollab(c, String(collab.id)) });
});

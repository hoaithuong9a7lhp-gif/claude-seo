/**
 * Campaign Management: campaigns, eligibility, enrollments (limited slots), manual verification,
 * referral attribution. Payout handling lives in cashback.ts.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { eligibilityCriteriaSchema, findReviewRequirements, validateEconomics, canTransition, addDaysIso } from "../../shared/campaign";
import { CAMPAIGN_STATUSES, SERVICE_CATEGORIES } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { Where, all, first, hydrate, insert, paginate, parsePaging, parseSort, run, update, type Row } from "../lib/db";
import { badRequest, businessRule, invalidTransition, notFound } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, can, requirePermission } from "../lib/rbac";
import { nowIso } from "../lib/time";
import { parseBody, zIsoDateTime, zMoney } from "../lib/validation";
import { allocateEnrollment, campaignStats, checkEligibility, createPendingPayout, hydrateCampaign, loadCampaign, quote, slotsUsed, type CampaignRow } from "../domain/campaigns";

export const campaignRoutes = new Hono<AppEnv>();

const CAMPAIGN_TRANSITIONS: Record<string, string[]> = { draft: ["active", "ended"], active: ["paused", "ended"], paused: ["active", "ended"], ended: [] };

async function scopedCampaign(c: Context<AppEnv>, id: string): Promise<CampaignRow> {
  const campaign = await loadCampaign(c.env, id);
  assertInScope(c.get("user"), campaign, "Campaign");
  return campaign;
}

function slugify(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "campaign"
  );
}

/** Rejects any attempt to sneak a review/rating requirement into criteria or deliverables. */
function assertNoReviewRequirement(value: unknown) {
  const hits = findReviewRequirements(value);
  if (hits.length) throw businessRule("Campaigns cannot require reviews or ratings (including Google reviews).", hits);
}

const campaignFields = {
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{3,60}$/, "Use lowercase letters, digits and dashes")
    .optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  starts_at: zIsoDateTime.nullable().optional(),
  ends_at: zIsoDateTime.nullable().optional(),
  total_slots: z.number().int().min(1).max(10000),
  max_service_value: zMoney,
  effective_price: zMoney,
  max_cashback: zMoney,
  eligibility_criteria: z.unknown().optional(),
  disclosure_text: z.string().trim().min(10).max(1000),
  terms: z.string().trim().max(5000).nullable().optional(),
  verification_window_days: z.number().int().min(1).max(60).default(7),
  requires_creator_verification: z.boolean().default(false),
  referral_enabled: z.boolean().default(true),
  branch_id: z.string().max(64).nullable().optional(),
};

function parseCriteria(raw: unknown) {
  if (raw === undefined) return undefined;
  assertNoReviewRequirement(raw);
  const parsed = eligibilityCriteriaSchema.safeParse(raw ?? {});
  if (!parsed.success) throw badRequest("Invalid eligibility criteria", parsed.error.issues.map((i) => ({ path: `eligibility_criteria.${i.path.join(".")}`, message: i.message })));
  return parsed.data;
}

function assertEconomics(c: { max_service_value: number; effective_price: number; max_cashback: number }) {
  const problems = validateEconomics(c);
  if (problems.length) throw badRequest("Campaign economics are inconsistent", problems.map((message) => ({ path: "economics", message })));
}

function assertWindow(starts?: string | null, ends?: string | null) {
  if (starts && ends && Date.parse(ends) <= Date.parse(starts)) throw badRequest("Campaign end must be after its start");
}

async function campaignPayload(c: Context<AppEnv>, campaign: CampaignRow) {
  const user = c.get("user");
  return {
    ...campaign,
    stats: await campaignStats(c.env, campaign.id),
    permissions: { can_edit: can(user, "campaigns:write"), can_verify: can(user, "campaigns:verify"), can_approve_cashback: can(user, "cashback:approve"), can_pay_cashback: can(user, "cashback:pay") },
  };
}

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

campaignRoutes.get("/campaigns", requirePermission("campaigns:read"), async (c) => {
  const q = c.req.query();
  const where = new Where().branch(c.get("user")).eq("status", q.status).search(["name", "slug", "description"], q.q);
  const rows = await all<Row>(c.env.DB, `SELECT * FROM campaigns ${where.sql} ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, created_at DESC`, where.params);
  const data = await Promise.all(rows.map(async (r) => ({ ...hydrateCampaign(r), stats: await campaignStats(c.env, String(r.id)) })));
  return c.json({ data });
});

campaignRoutes.post("/campaigns", requirePermission("campaigns:write"), async (c) => {
  const body = await parseBody(c, z.object(campaignFields));
  assertEconomics(body);
  assertWindow(body.starts_at, body.ends_at);
  const criteria = parseCriteria(body.eligibility_criteria) ?? eligibilityCriteriaSchema.parse({});
  const id = newId("cmp");
  const now = nowIso();
  const { eligibility_criteria: _ignored, branch_id, ...rest } = body;
  await insert(c.env.DB, "campaigns", {
    ...rest,
    id,
    slug: body.slug ?? `${slugify(body.name)}-${id.slice(-4)}`,
    branch_id: branchForWrite(c.get("user"), branch_id),
    status: "draft",
    eligibility_criteria: criteria,
    created_by: c.get("user").id,
    created_at: now,
    updated_at: now,
  });
  await audit(c, { action: "campaign.created", entity_type: "campaign", entity_id: id, metadata: { total_slots: body.total_slots, max_cashback: body.max_cashback } });
  return c.json({ data: await campaignPayload(c, await loadCampaign(c.env, id)) }, 201);
});

campaignRoutes.get("/campaigns/:id", requirePermission("campaigns:read"), async (c) => {
  return c.json({ data: await campaignPayload(c, await scopedCampaign(c, c.req.param("id"))) });
});

campaignRoutes.patch("/campaigns/:id", requirePermission("campaigns:write"), async (c) => {
  const id = c.req.param("id");
  const before = await scopedCampaign(c, id);
  if (before.status === "ended") throw businessRule("Ended campaigns cannot be edited");
  const body = await parseBody(c, z.object(campaignFields).partial());
  const { eligibility_criteria, branch_id: _branch, ...rest } = body;
  const criteria = parseCriteria(eligibility_criteria);
  const enrollmentCount = (await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM campaign_enrollments WHERE campaign_id = ?`, [id]))?.n ?? 0;
  const economicsChanged = (["max_service_value", "effective_price", "max_cashback"] as const).some((k) => rest[k] !== undefined && rest[k] !== before[k]);
  if (economicsChanged && enrollmentCount > 0) throw businessRule("Cashback economics are locked once customers have enrolled");
  const merged = { max_service_value: rest.max_service_value ?? before.max_service_value, effective_price: rest.effective_price ?? before.effective_price, max_cashback: rest.max_cashback ?? before.max_cashback };
  assertEconomics(merged);
  assertWindow(rest.starts_at === undefined ? before.starts_at : rest.starts_at, rest.ends_at === undefined ? before.ends_at : rest.ends_at);
  if (rest.total_slots !== undefined) {
    const used = await slotsUsed(c.env, id);
    if (rest.total_slots < used) throw businessRule(`${used} slots are already in use; total slots cannot be lower`);
  }
  const patch: Row = { ...rest, eligibility_criteria: criteria, updated_at: nowIso() };
  const fields = changedFields(before as unknown as Row, { ...rest, eligibility_criteria: criteria });
  await update(c.env.DB, "campaigns", id, patch);
  await audit(c, { action: "campaign.updated", entity_type: "campaign", entity_id: id, metadata: { fields } });
  return c.json({ data: await campaignPayload(c, await loadCampaign(c.env, id)) });
});

campaignRoutes.post("/campaigns/:id/status", requirePermission("campaigns:write"), async (c) => {
  const id = c.req.param("id");
  const campaign = await scopedCampaign(c, id);
  const { status } = await parseBody(c, z.object({ status: z.enum(CAMPAIGN_STATUSES) }));
  if (!(CAMPAIGN_TRANSITIONS[campaign.status] ?? []).includes(status)) throw invalidTransition(campaign.status, status);
  if (status === "active") {
    assertEconomics(campaign);
    if (!campaign.disclosure_text?.trim()) throw businessRule("Add a sponsorship disclosure before activating the campaign");
    if (campaign.ends_at && Date.parse(campaign.ends_at) < Date.now()) throw businessRule("The campaign end date has passed");
  }
  const now = nowIso();
  await update(c.env.DB, "campaigns", id, { status, starts_at: status === "active" && !campaign.starts_at ? now : undefined, ends_at: status === "ended" && !campaign.ends_at ? now : undefined, updated_at: now });
  await audit(c, { action: `campaign.${status === "active" ? "activated" : status}`, entity_type: "campaign", entity_id: id, metadata: { from: campaign.status, to: status } });
  return c.json({ data: await campaignPayload(c, await loadCampaign(c.env, id)) });
});

campaignRoutes.post("/campaigns/:id/cashback-quote", requirePermission("campaigns:read"), async (c) => {
  const campaign = await scopedCampaign(c, c.req.param("id"));
  const { service_value } = await parseBody(c, z.object({ service_value: zMoney }));
  return c.json({ data: quote(campaign, service_value) });
});

const eligibilitySchema = z.object({
  customer_id: z.string().min(3).max(64),
  referral_code: z.string().trim().max(20).nullable().optional(),
  service_category: z.enum(SERVICE_CATEGORIES).nullable().optional(),
  creator_id: z.string().max(64).nullable().optional(),
});

campaignRoutes.post("/campaigns/:id/check-eligibility", requirePermission("campaigns:read", "customers:read"), async (c) => {
  const campaign = await scopedCampaign(c, c.req.param("id"));
  const body = await parseBody(c, eligibilitySchema);
  assertInScope(c.get("user"), await first(c.env.DB, `SELECT id, branch_id FROM customers WHERE id = ?`, [body.customer_id]), "Customer");
  const result = await checkEligibility(c.env, campaign, body);
  return c.json({ data: { eligible: result.eligible, checks: result.checks } });
});

campaignRoutes.get("/campaigns/:id/referrals", requirePermission("campaigns:read"), async (c) => {
  const campaign = await scopedCampaign(c, c.req.param("id"));
  const leaderboard = await all(
    c.env.DB,
    `SELECT r.referrer_customer_id AS customer_id, cu.display_name, cu.referral_code, COUNT(*) AS referrals, SUM(CASE WHEN r.status = 'qualified' THEN 1 ELSE 0 END) AS qualified
       FROM referrals r JOIN customers cu ON cu.id = r.referrer_customer_id WHERE r.campaign_id = ? GROUP BY r.referrer_customer_id ORDER BY qualified DESC, referrals DESC LIMIT 100`,
    [campaign.id],
  );
  return c.json({ data: leaderboard });
});

// ---------------------------------------------------------------------------
// Enrollments
// ---------------------------------------------------------------------------

const ENROLLMENT_SELECT = `e.*, cu.display_name AS customer_name, cu.customer_type, cu.referral_code AS customer_referral_code, cr.display_name AS creator_name, cr.handle AS creator_handle,
  rf.display_name AS referrer_name, p.id AS payout_id, p.status AS payout_status, vu.display_name AS verified_by_name,
  (SELECT cc.status FROM creator_collaborations cc WHERE cc.enrollment_id = e.id ORDER BY cc.created_at DESC LIMIT 1) AS collaboration_status,
  (SELECT cc.verification_due_at FROM creator_collaborations cc WHERE cc.enrollment_id = e.id ORDER BY cc.created_at DESC LIMIT 1) AS verification_due_at`;
const ENROLLMENT_FROM = `campaign_enrollments e JOIN customers cu ON cu.id = e.customer_id LEFT JOIN creators cr ON cr.id = e.creator_id LEFT JOIN customers rf ON rf.id = e.referrer_customer_id
  LEFT JOIN cashback_payouts p ON p.enrollment_id = e.id LEFT JOIN users vu ON vu.id = e.verified_by`;

async function loadEnrollment(c: Context<AppEnv>, id: string) {
  const row = await first<Row>(c.env.DB, `SELECT ${ENROLLMENT_SELECT}, k.branch_id FROM ${ENROLLMENT_FROM} JOIN campaigns k ON k.id = e.campaign_id WHERE e.id = ?`, [id]);
  return hydrate(assertInScope(c.get("user"), row, "Enrollment"), { json: ["eligibility_results"] });
}

campaignRoutes.get("/campaigns/:id/enrollments", requirePermission("campaigns:read"), async (c) => {
  const campaign = await scopedCampaign(c, c.req.param("id"));
  const q = c.req.query();
  const where = new Where().add("e.campaign_id = ?", campaign.id).eq("e.status", q.status).search(["cu.display_name", "cu.referral_code", "cr.handle"], q.q);
  const result = await paginate<Row>(c.env.DB, {
    select: ENROLLMENT_SELECT,
    from: ENROLLMENT_FROM,
    where,
    orderBy: parseSort(q, { slot_number: "e.slot_number", created_at: "e.created_at", status: "e.status" }, "e.slot_number ASC"),
    paging: parsePaging(q, 50),
  });
  return c.json({ ...result, data: result.data.map((r) => hydrate(r, { json: ["eligibility_results"] })) });
});

const enrollSchema = eligibilitySchema.extend({
  booking_id: z.string().max(64).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

campaignRoutes.post("/campaigns/:id/enrollments", requirePermission("campaigns:write"), async (c) => {
  const campaign = await scopedCampaign(c, c.req.param("id"));
  const body = await parseBody(c, enrollSchema);
  const user = c.get("user");
  assertInScope(user, await first(c.env.DB, `SELECT id, branch_id FROM customers WHERE id = ?`, [body.customer_id]), "Customer");
  if (body.creator_id) {
    const creator = await first<{ status: string; disclosure_agreed: number }>(c.env.DB, `SELECT status, disclosure_agreed FROM creators WHERE id = ?`, [body.creator_id]);
    if (!creator) throw notFound("Creator");
    if (!["approved", "active"].includes(creator.status)) throw businessRule("The creator must be approved before enrolling");
    if (!creator.disclosure_agreed) throw businessRule("The creator has not agreed to sponsorship disclosure");
  }
  if (body.booking_id) {
    const booking = await first<{ customer_id: string | null; campaign_enrollment_id: string | null }>(c.env.DB, `SELECT customer_id, campaign_enrollment_id FROM bookings WHERE id = ?`, [body.booking_id]);
    if (!booking) throw notFound("Booking");
    if (booking.customer_id !== body.customer_id) throw badRequest("The booking belongs to a different customer");
    if (booking.campaign_enrollment_id) throw businessRule("The booking is already linked to an enrollment");
  }
  const result = await checkEligibility(c.env, campaign, body);
  if (!result.eligible) throw businessRule("Customer is not eligible for this campaign", result.checks.filter((ch) => !ch.passed));
  const id = await allocateEnrollment(c.env, campaign, {
    customer_id: body.customer_id,
    creator_id: body.creator_id ?? null,
    booking_id: body.booking_id ?? null,
    referral_code_used: result.referral_code,
    referrer_customer_id: result.referrer_customer_id,
    eligibility_results: result.checks,
    notes: body.notes ?? null,
    enrolled_by: user.id,
  });
  await audit(c, { action: "campaign.enrolled", entity_type: "enrollment", entity_id: id, metadata: { campaign_id: campaign.id, customer_id: body.customer_id, referral: !!result.referrer_customer_id } });
  return c.json({ data: await loadEnrollment(c, id) }, 201);
});

campaignRoutes.get("/enrollments/:id", requirePermission("campaigns:read"), async (c) => {
  const enrollment = await loadEnrollment(c, c.req.param("id"));
  const [collaborations, payout] = await Promise.all([
    all(c.env.DB, `SELECT id, status, agreed_deliverables, verification_due_at, disclosure_confirmed, deliverable_links FROM creator_collaborations WHERE enrollment_id = ?`, [enrollment.id]),
    first(c.env.DB, `SELECT id, amount, status, method, approved_at, paid_at, rejection_reason FROM cashback_payouts WHERE enrollment_id = ?`, [enrollment.id]),
  ]);
  return c.json({ data: { ...enrollment, collaborations: collaborations.map((r) => hydrate(r, { json: ["agreed_deliverables", "deliverable_links"], bool: ["disclosure_confirmed"] })), payout } });
});

async function transition(c: Context<AppEnv>, enrollment: Row, to: string, patch: Row, action: string, metadata: Record<string, unknown> = {}) {
  const from = String(enrollment.status);
  if (!canTransition(from, to)) throw invalidTransition(from, to);
  const res = await run(
    c.env.DB,
    `UPDATE campaign_enrollments SET status = ?, ${Object.keys(patch).map((k) => `${k} = ?`).join(", ")}${Object.keys(patch).length ? ", " : ""}updated_at = ? WHERE id = ? AND status = ?`,
    [to, ...Object.values(patch), nowIso(), enrollment.id, from],
  );
  if (!(res.meta?.changes ?? 0)) throw invalidTransition(from, to);
  await audit(c, { action, entity_type: "enrollment", entity_id: String(enrollment.id), metadata: { campaign_id: enrollment.campaign_id, from, to, ...metadata } });
}

const completeSchema = z.object({
  service_value: zMoney,
  service_date: zIsoDateTime.optional(),
  booking_id: z.string().max(64).nullable().optional(),
  service_category: z.enum(SERVICE_CATEGORIES).nullable().optional(),
});

/** Records the completed service and the resulting cashback amount (capped by the campaign economics). */
campaignRoutes.post("/enrollments/:id/complete-service", requirePermission("campaigns:write"), async (c) => {
  const enrollment = await loadEnrollment(c, c.req.param("id"));
  const campaign = await loadCampaign(c.env, String(enrollment.campaign_id));
  const body = await parseBody(c, completeSchema);
  const criteria = campaign.eligibility_criteria;
  if (body.service_category && criteria.eligible_service_categories.length && !(criteria.eligible_service_categories as string[]).includes(body.service_category)) {
    throw businessRule(`Service category "${body.service_category}" is not eligible for this campaign`);
  }
  const q = quote(campaign, body.service_value);
  const serviceDate = body.service_date ?? nowIso();
  if (body.booking_id) {
    const booking = await first<{ customer_id: string | null }>(c.env.DB, `SELECT customer_id FROM bookings WHERE id = ?`, [body.booking_id]);
    if (!booking || booking.customer_id !== enrollment.customer_id) throw badRequest("The booking must belong to the enrolled customer");
  }
  await transition(c, enrollment, "service_completed", { service_value: body.service_value, cashback_amount: q.cashback, booking_id: body.booking_id ?? enrollment.booking_id ?? null }, "campaign.service_completed", {
    service_value: body.service_value,
    cashback: q.cashback,
  });
  // Separately agreed creator collaborations start their verification window at the service date.
  const collabs = await all<{ id: string }>(
    c.env.DB,
    `SELECT id FROM creator_collaborations WHERE (enrollment_id = ? OR (enrollment_id IS NULL AND campaign_id = ? AND creator_id = ?)) AND status = 'agreed'`,
    [enrollment.id, campaign.id, enrollment.creator_id ?? ""],
  );
  for (const col of collabs) {
    await update(c.env.DB, "creator_collaborations", col.id, {
      enrollment_id: enrollment.id,
      service_date: serviceDate,
      verification_due_at: addDaysIso(serviceDate, campaign.verification_window_days),
      status: "service_completed",
      updated_at: nowIso(),
    });
  }
  if (campaign.requires_creator_verification || collabs.length) {
    await transition(c, { ...enrollment, status: "service_completed" }, "pending_verification", {}, "campaign.verification_started", { collaborations: collabs.length });
  }
  if (body.booking_id) await run(c.env.DB, `UPDATE bookings SET campaign_enrollment_id = ?, updated_at = ? WHERE id = ? AND campaign_enrollment_id IS NULL`, [enrollment.id, nowIso(), body.booking_id]);
  return c.json({ data: { ...(await loadEnrollment(c, String(enrollment.id))), quote: q } });
});

const verifySchema = z.object({
  decision: z.enum(["verified", "rejected"]),
  notes: z.string().trim().max(1000).nullable().optional(),
});

/** Manual verification by a person with campaigns:verify. Verification creates a pending payout for approval. */
campaignRoutes.post("/enrollments/:id/verify", requirePermission("campaigns:verify"), async (c) => {
  const enrollment = await loadEnrollment(c, c.req.param("id"));
  const campaign = await loadCampaign(c.env, String(enrollment.campaign_id));
  const body = await parseBody(c, verifySchema);
  if (body.decision === "rejected" && !body.notes) throw badRequest("Explain why the enrollment is rejected");
  if (body.decision === "verified") {
    if (enrollment.service_value === null || enrollment.service_value === undefined) throw businessRule("Record the completed service before verifying");
    const collabs = await all<{ status: string }>(c.env.DB, `SELECT status FROM creator_collaborations WHERE enrollment_id = ?`, [enrollment.id]);
    if (campaign.requires_creator_verification && !collabs.length) throw businessRule("This campaign requires a verified creator collaboration");
    const open = collabs.filter((col) => col.status !== "verified" && col.status !== "cancelled");
    if (open.length) throw businessRule("Verify the creator's agreed deliverables first (Creators -> Collaborations)");
  }
  const user = c.get("user");
  await transition(c, enrollment, body.decision, { verified_by: user.id, verified_at: nowIso(), notes: body.notes ?? enrollment.notes ?? null }, `campaign.enrollment_${body.decision}`);
  let payoutId: string | null = null;
  if (body.decision === "verified") {
    payoutId = await createPendingPayout(c.env, { id: String(enrollment.id), campaign_id: String(enrollment.campaign_id), customer_id: String(enrollment.customer_id), cashback_amount: enrollment.cashback_amount as number | null });
    await run(c.env.DB, `UPDATE referrals SET status = 'qualified', updated_at = ? WHERE campaign_id = ? AND referred_customer_id = ? AND status = 'pending'`, [nowIso(), enrollment.campaign_id, enrollment.customer_id]);
  } else {
    await run(c.env.DB, `UPDATE referrals SET status = 'void', updated_at = ? WHERE campaign_id = ? AND referred_customer_id = ?`, [nowIso(), enrollment.campaign_id, enrollment.customer_id]);
  }
  return c.json({ data: { ...(await loadEnrollment(c, String(enrollment.id))), payout_id: payoutId } });
});

campaignRoutes.post("/enrollments/:id/cancel", requirePermission("campaigns:write"), async (c) => {
  const enrollment = await loadEnrollment(c, c.req.param("id"));
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  if (enrollment.payout_status === "paid") throw businessRule("Cashback has already been paid for this enrollment");
  await transition(c, enrollment, "cancelled", { notes: reason }, "campaign.enrollment_cancelled");
  const now = nowIso();
  await run(c.env.DB, `UPDATE cashback_payouts SET status = 'cancelled', updated_at = ? WHERE enrollment_id = ? AND status IN ('pending','approved')`, [now, enrollment.id]);
  await run(c.env.DB, `UPDATE referrals SET status = 'void', updated_at = ? WHERE campaign_id = ? AND referred_customer_id = ?`, [now, enrollment.campaign_id, enrollment.customer_id]);
  await run(c.env.DB, `UPDATE creator_collaborations SET status = 'cancelled', updated_at = ? WHERE enrollment_id = ? AND status IN ('agreed','service_completed','submitted')`, [now, enrollment.id]);
  return c.json({ data: await loadEnrollment(c, String(enrollment.id)) });
});

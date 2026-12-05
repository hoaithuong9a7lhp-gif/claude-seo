/**
 * Campaign domain ("The First Celie Girls" and future campaigns): eligibility, atomic slot
 * allocation, manual verification and cashback payout records.
 *
 * Cashback is never conditional on reviews or ratings. Verification is always a human decision.
 */
import { calculateCashback, eligibilityCriteriaSchema, evaluateEligibility, type EligibilityCriteria, type EligibilityResult } from "../../shared/campaign";
import type { Env } from "../env";
import { first, hydrate, insert, run, type Row } from "../lib/db";
import { businessRule, conflict, notFound } from "../lib/errors";
import { newId } from "../lib/ids";
import { nowIso } from "../lib/time";
import { customerByReferralCode } from "./customers";

export interface CampaignRow {
  id: string;
  branch_id: string | null;
  name: string;
  slug: string;
  status: string;
  starts_at: string | null;
  ends_at: string | null;
  total_slots: number;
  max_service_value: number;
  effective_price: number;
  max_cashback: number;
  eligibility_criteria: EligibilityCriteria;
  disclosure_text: string;
  terms: string | null;
  verification_window_days: number;
  requires_creator_verification: boolean;
  referral_enabled: boolean;
}

/** Enrollments that hold a slot (cancelled and rejected enrollments release theirs). */
export const ACTIVE_ENROLLMENT_SQL = `status NOT IN ('cancelled','rejected')`;

export function hydrateCampaign(row: Row): CampaignRow {
  const out = hydrate(row, { json: ["eligibility_criteria"], bool: ["requires_creator_verification", "referral_enabled"] }) as unknown as CampaignRow;
  const parsed = eligibilityCriteriaSchema.safeParse(out.eligibility_criteria ?? {});
  out.eligibility_criteria = parsed.success ? parsed.data : eligibilityCriteriaSchema.parse({});
  return out;
}

export async function loadCampaign(env: Env, id: string): Promise<CampaignRow> {
  const row = await first<Row>(env.DB, `SELECT * FROM campaigns WHERE id = ?`, [id]);
  if (!row) throw notFound("Campaign");
  return hydrateCampaign(row);
}

export async function slotsUsed(env: Env, campaignId: string): Promise<number> {
  return (await first<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM campaign_enrollments WHERE campaign_id = ? AND ${ACTIVE_ENROLLMENT_SQL}`, [campaignId]))?.n ?? 0;
}

export async function campaignStats(env: Env, campaignId: string) {
  const s = await first<Record<string, number>>(
    env.DB,
    `SELECT
       SUM(CASE WHEN ${ACTIVE_ENROLLMENT_SQL} THEN 1 ELSE 0 END) AS slots_used,
       SUM(CASE WHEN status = 'enrolled' THEN 1 ELSE 0 END) AS enrolled,
       SUM(CASE WHEN status = 'service_completed' THEN 1 ELSE 0 END) AS service_completed,
       SUM(CASE WHEN status = 'pending_verification' THEN 1 ELSE 0 END) AS pending_verification,
       SUM(CASE WHEN status IN ('verified','cashback_approved','cashback_paid') THEN 1 ELSE 0 END) AS verified,
       SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
       COUNT(*) AS total
     FROM campaign_enrollments WHERE campaign_id = ?`,
    [campaignId],
  );
  const pay = await first<Record<string, number>>(
    env.DB,
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'pending' THEN amount END), 0) AS cashback_pending_amount,
       COALESCE(SUM(CASE WHEN status = 'approved' THEN amount END), 0) AS cashback_approved_amount,
       COALESCE(SUM(CASE WHEN status = 'paid' THEN amount END), 0) AS cashback_paid_amount,
       SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS cashback_paid_count
     FROM cashback_payouts WHERE campaign_id = ?`,
    [campaignId],
  );
  const ref = await first<{ n: number; q: number }>(env.DB, `SELECT COUNT(*) AS n, SUM(CASE WHEN status = 'qualified' THEN 1 ELSE 0 END) AS q FROM referrals WHERE campaign_id = ?`, [campaignId]);
  const n = (v: number | null | undefined) => Number(v ?? 0);
  return {
    slots_used: n(s?.slots_used),
    enrolled: n(s?.enrolled),
    service_completed: n(s?.service_completed),
    pending_verification: n(s?.pending_verification),
    verified: n(s?.verified),
    rejected: n(s?.rejected),
    cancelled: n(s?.cancelled),
    total_enrollments: n(s?.total),
    cashback_pending_amount: n(pay?.cashback_pending_amount),
    cashback_approved_amount: n(pay?.cashback_approved_amount),
    cashback_paid_amount: n(pay?.cashback_paid_amount),
    cashback_paid_count: n(pay?.cashback_paid_count),
    referrals: n(ref?.n),
    referrals_qualified: n(ref?.q),
  };
}

export interface EligibilityRequest {
  customer_id: string;
  referral_code?: string | null;
  service_category?: string | null;
  creator_id?: string | null;
}

export interface EligibilityOutcome extends EligibilityResult {
  referrer_customer_id: string | null;
  referral_code: string | null;
}

export async function checkEligibility(env: Env, campaign: CampaignRow, req: EligibilityRequest, now = new Date()): Promise<EligibilityOutcome> {
  const customer = await first<{ id: string; customer_type: string; self_reported_area: string | null; marketing_consent: number }>(
    env.DB,
    `SELECT id, customer_type, self_reported_area, marketing_consent FROM customers WHERE id = ? AND referral_code NOT LIKE 'ERASED-%'`,
    [req.customer_id],
  );
  if (!customer) throw notFound("Customer");
  const [used, completed, enrolled, collab] = await Promise.all([
    slotsUsed(env, campaign.id),
    first<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM bookings WHERE customer_id = ? AND status = 'completed'`, [req.customer_id]),
    first<{ id: string }>(env.DB, `SELECT id FROM campaign_enrollments WHERE campaign_id = ? AND customer_id = ?`, [campaign.id, req.customer_id]),
    req.creator_id
      ? first<{ id: string }>(env.DB, `SELECT id FROM creator_collaborations WHERE creator_id = ? AND (campaign_id = ? OR campaign_id IS NULL) AND status IN ('agreed','service_completed','submitted','verified')`, [req.creator_id, campaign.id])
      : first<{ id: string }>(
          env.DB,
          `SELECT cc.id FROM creator_collaborations cc JOIN creators cr ON cr.id = cc.creator_id WHERE cr.customer_id = ? AND (cc.campaign_id = ? OR cc.campaign_id IS NULL) AND cc.status IN ('agreed','service_completed','submitted','verified')`,
          [req.customer_id, campaign.id],
        ),
  ]);
  let referral: { provided: boolean; valid: boolean; selfReferral: boolean } | undefined;
  let referrerId: string | null = null;
  const code = req.referral_code?.trim().toUpperCase() || null;
  if (code && campaign.referral_enabled) {
    const referrer = await customerByReferralCode(env, code);
    referrerId = referrer?.id ?? null;
    referral = { provided: true, valid: !!referrer, selfReferral: referrer?.id === req.customer_id };
  } else if (campaign.eligibility_criteria.requires_referral_code) {
    referral = { provided: false, valid: false, selfReferral: false };
  }
  const result = evaluateEligibility(campaign.eligibility_criteria, {
    now,
    campaign: { status: campaign.status, starts_at: campaign.starts_at, ends_at: campaign.ends_at, total_slots: campaign.total_slots },
    slotsUsed: used,
    customer,
    completedBookingsBefore: completed?.n ?? 0,
    alreadyEnrolled: !!enrolled,
    referralCode: referral,
    hasActiveCollaboration: !!collab,
    serviceCategory: req.service_category ?? null,
  });
  return { ...result, referrer_customer_id: referral?.valid && !referral.selfReferral ? referrerId : null, referral_code: referral?.valid ? code : null };
}

/**
 * Allocates the next slot atomically. A single INSERT ... SELECT runs as one statement in D1, so the
 * capacity check and the insert cannot interleave; UNIQUE(campaign_id, slot_number) and
 * UNIQUE(campaign_id, customer_id) backstop any race.
 */
export async function allocateEnrollment(
  env: Env,
  campaign: CampaignRow,
  input: { customer_id: string; creator_id: string | null; booking_id: string | null; referral_code_used: string | null; referrer_customer_id: string | null; eligibility_results: unknown; notes: string | null; enrolled_by: string },
): Promise<string> {
  const id = newId("enr");
  const now = nowIso();
  let res: D1Result;
  try {
    res = await run(
      env.DB,
      `INSERT INTO campaign_enrollments (id, campaign_id, customer_id, creator_id, booking_id, status, slot_number, eligibility_results, referral_code_used, referrer_customer_id, notes, enrolled_by, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, 'enrolled', COALESCE((SELECT MAX(slot_number) FROM campaign_enrollments WHERE campaign_id = ?), 0) + 1, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM campaign_enrollments WHERE campaign_id = ? AND ${ACTIVE_ENROLLMENT_SQL}) < ?`,
      [
        id,
        campaign.id,
        input.customer_id,
        input.creator_id,
        input.booking_id,
        campaign.id,
        JSON.stringify(input.eligibility_results),
        input.referral_code_used,
        input.referrer_customer_id,
        input.notes,
        input.enrolled_by,
        now,
        now,
        campaign.id,
        campaign.total_slots,
      ],
    );
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed: campaign_enrollments.campaign_id, campaign_enrollments.customer_id/i.test(e.message)) {
      throw conflict("This customer is already enrolled in the campaign");
    }
    if (e instanceof Error && /UNIQUE constraint failed/i.test(e.message)) throw conflict("Another enrollment took this slot at the same moment. Please try again.");
    throw e;
  }
  if (!(res.meta?.changes ?? 0)) throw businessRule("All campaign slots are taken");
  if (input.referrer_customer_id && input.referral_code_used) {
    await run(
      env.DB,
      `INSERT INTO referrals (id, campaign_id, referrer_customer_id, referred_customer_id, referral_code, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
       ON CONFLICT(referred_customer_id, campaign_id) DO NOTHING`,
      [newId("ref"), campaign.id, input.referrer_customer_id, input.customer_id, input.referral_code_used, now, now],
    );
  }
  if (input.booking_id) await run(env.DB, `UPDATE bookings SET campaign_enrollment_id = ?, updated_at = ? WHERE id = ?`, [id, now, input.booking_id]);
  return id;
}

export function quote(campaign: CampaignRow, serviceValue: number) {
  return calculateCashback(serviceValue, { max_service_value: campaign.max_service_value, effective_price: campaign.effective_price, max_cashback: campaign.max_cashback });
}

/** Creates the pending payout record for a verified enrollment (idempotent on enrollment). */
export async function createPendingPayout(env: Env, enrollment: { id: string; campaign_id: string; customer_id: string; cashback_amount: number | null }): Promise<string | null> {
  const amount = enrollment.cashback_amount ?? 0;
  if (amount <= 0) return null;
  const existing = await first<{ id: string; status: string }>(env.DB, `SELECT id, status FROM cashback_payouts WHERE enrollment_id = ?`, [enrollment.id]);
  const now = nowIso();
  if (existing) {
    if (existing.status === "cancelled" || existing.status === "rejected") {
      await run(env.DB, `UPDATE cashback_payouts SET status = 'pending', amount = ?, approved_by = NULL, approved_at = NULL, rejection_reason = NULL, updated_at = ? WHERE id = ?`, [amount, now, existing.id]);
    }
    return existing.id;
  }
  const id = newId("cbk");
  await insert(env.DB, "cashback_payouts", { id, enrollment_id: enrollment.id, campaign_id: enrollment.campaign_id, customer_id: enrollment.customer_id, amount, status: "pending", created_at: now, updated_at: now });
  return id;
}

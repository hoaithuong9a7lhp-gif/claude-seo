/**
 * Pure campaign rules shared by the API and the UI (cashback calculator, eligibility preview).
 * No I/O here - everything is unit-tested in tests/unit/campaign.test.ts.
 */
import { z } from "zod";
import { CUSTOMER_TYPES, DELIVERABLE_TYPES, SERVICE_CATEGORIES } from "./constants";

export interface CampaignEconomics {
  max_service_value: number;
  effective_price: number;
  max_cashback: number;
}

export interface CashbackQuote {
  service_value: number;
  eligible_value: number;
  cashback: number;
  customer_net_cost: number;
  over_cap_amount: number;
}

/**
 * Cashback = min(service value, max eligible value) - effective price, clamped to [0, max cashback].
 * For The First Celie Girls: a 300,000 VND service gets 232,000 back (net 68,000);
 * a 400,000 VND service also gets 232,000 back (net 168,000); a 60,000 VND service gets 0.
 */
export function calculateCashback(serviceValue: number, c: CampaignEconomics): CashbackQuote {
  if (!Number.isFinite(serviceValue) || serviceValue < 0) throw new Error("service_value must be a non-negative number");
  const sv = Math.round(serviceValue);
  const eligible = Math.min(sv, c.max_service_value);
  const raw = eligible - c.effective_price;
  const cashback = Math.max(0, Math.min(raw, c.max_cashback));
  return {
    service_value: sv,
    eligible_value: eligible,
    cashback,
    customer_net_cost: sv - cashback,
    over_cap_amount: Math.max(0, sv - c.max_service_value),
  };
}

/** Validates campaign economics: the configured cap must be reachable and consistent. */
export function validateEconomics(c: CampaignEconomics): string[] {
  const errors: string[] = [];
  if (c.effective_price < 0 || c.max_cashback < 0 || c.max_service_value <= 0) errors.push("Amounts must be positive.");
  if (c.effective_price + c.max_cashback > c.max_service_value)
    errors.push("Effective price + max cashback cannot exceed the max eligible service value.");
  return errors;
}

/**
 * Configurable eligibility criteria. The schema is strict: unknown keys are rejected, which is how
 * the platform guarantees no campaign can require (incentivised) reviews or ratings.
 */
export const eligibilityCriteriaSchema = z
  .object({
    new_customers_only: z.boolean().default(true),
    customer_types: z.array(z.enum(CUSTOMER_TYPES)).default([]),
    allowed_areas: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
    eligible_service_categories: z.array(z.enum(SERVICE_CATEGORIES)).default([]),
    requires_marketing_consent: z.boolean().default(false),
    requires_referral_code: z.boolean().default(false),
    requires_creator_collaboration: z.boolean().default(false),
  })
  .strict();

export type EligibilityCriteria = z.infer<typeof eligibilityCriteriaSchema>;

export const DEFAULT_CRITERIA: EligibilityCriteria = eligibilityCriteriaSchema.parse({});

/** Recursively rejects any key or deliverable that would make a review/rating a requirement. */
export function findReviewRequirements(value: unknown, path = ""): string[] {
  const hits: string[] = [];
  const pattern = /review|rating|danh_gia|đánh giá|stars?$/i;
  if (Array.isArray(value)) {
    value.forEach((v, i) => hits.push(...findReviewRequirements(v, `${path}[${i}]`)));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (pattern.test(k)) hits.push(path ? `${path}.${k}` : k);
      hits.push(...findReviewRequirements(v, path ? `${path}.${k}` : k));
    }
  } else if (typeof value === "string" && /^(google_)?review|rating$/i.test(value)) {
    hits.push(path || value);
  }
  return hits;
}

export const deliverableSchema = z.object({
  type: z.enum(DELIVERABLE_TYPES),
  quantity: z.number().int().min(1).max(20).default(1),
  notes: z.string().max(500).optional(),
});
export type Deliverable = z.infer<typeof deliverableSchema>;

export interface EligibilityContext {
  now: Date;
  campaign: { status: string; starts_at: string | null; ends_at: string | null; total_slots: number };
  slotsUsed: number;
  customer: { customer_type: string; self_reported_area: string | null; marketing_consent: number | boolean };
  completedBookingsBefore: number;
  alreadyEnrolled: boolean;
  referralCode?: { provided: boolean; valid: boolean; selfReferral: boolean };
  hasActiveCollaboration: boolean;
  serviceCategory?: string | null;
}

export interface EligibilityCheck {
  key: string;
  label: string;
  passed: boolean;
  detail?: string;
}

export interface EligibilityResult {
  eligible: boolean;
  checks: EligibilityCheck[];
}

export function normalizeArea(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/^(quan|q\.?|district|huyen)\s*/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function evaluateEligibility(criteria: EligibilityCriteria, ctx: EligibilityContext): EligibilityResult {
  const checks: EligibilityCheck[] = [];
  const now = ctx.now.getTime();
  const started = !ctx.campaign.starts_at || Date.parse(ctx.campaign.starts_at) <= now;
  const notEnded = !ctx.campaign.ends_at || Date.parse(ctx.campaign.ends_at) >= now;

  checks.push({
    key: "campaign_active",
    label: "Campaign is active",
    passed: ctx.campaign.status === "active" && started && notEnded,
    detail: ctx.campaign.status !== "active" ? `Campaign status is "${ctx.campaign.status}"` : !started ? "Campaign has not started" : !notEnded ? "Campaign has ended" : undefined,
  });

  const remaining = ctx.campaign.total_slots - ctx.slotsUsed;
  checks.push({
    key: "slots_available",
    label: "Slots available",
    passed: remaining > 0,
    detail: `${Math.max(0, remaining)} of ${ctx.campaign.total_slots} slots remaining`,
  });

  checks.push({ key: "one_per_customer", label: "Not already enrolled", passed: !ctx.alreadyEnrolled });

  if (criteria.new_customers_only) {
    checks.push({
      key: "new_customer",
      label: "New customer (no completed visits)",
      passed: ctx.completedBookingsBefore === 0,
      detail: ctx.completedBookingsBefore > 0 ? `${ctx.completedBookingsBefore} completed visit(s) on record` : undefined,
    });
  }

  if (criteria.customer_types.length) {
    checks.push({
      key: "customer_type",
      label: `Customer type: ${criteria.customer_types.join(" / ")}`,
      passed: (criteria.customer_types as string[]).includes(ctx.customer.customer_type),
    });
  }

  if (criteria.allowed_areas.length) {
    const area = ctx.customer.self_reported_area ? normalizeArea(ctx.customer.self_reported_area) : "";
    const allowed = criteria.allowed_areas.map(normalizeArea);
    checks.push({
      key: "area",
      label: `Self-reported area in: ${criteria.allowed_areas.join(", ")}`,
      passed: !!area && allowed.includes(area),
      detail: area ? undefined : "No self-reported area on record",
    });
  }

  if (criteria.requires_marketing_consent) {
    checks.push({ key: "marketing_consent", label: "Marketing consent on record", passed: !!ctx.customer.marketing_consent });
  }

  if (criteria.requires_referral_code) {
    const r = ctx.referralCode;
    checks.push({
      key: "referral_code",
      label: "Valid referral code",
      passed: !!r && r.provided && r.valid && !r.selfReferral,
      detail: !r?.provided ? "No referral code provided" : !r.valid ? "Unknown referral code" : r.selfReferral ? "Customers cannot refer themselves" : undefined,
    });
  } else if (ctx.referralCode?.provided && (!ctx.referralCode.valid || ctx.referralCode.selfReferral)) {
    checks.push({
      key: "referral_code",
      label: "Referral code (optional) is valid",
      passed: false,
      detail: ctx.referralCode.selfReferral ? "Customers cannot refer themselves" : "Unknown referral code",
    });
  }

  if (criteria.requires_creator_collaboration) {
    checks.push({ key: "creator_collaboration", label: "Agreed creator collaboration on record", passed: ctx.hasActiveCollaboration });
  }

  if (criteria.eligible_service_categories.length && ctx.serviceCategory) {
    checks.push({
      key: "service_category",
      label: `Service category in: ${criteria.eligible_service_categories.join(", ")}`,
      passed: (criteria.eligible_service_categories as string[]).includes(ctx.serviceCategory),
    });
  }

  return { eligible: checks.every((c) => c.passed), checks };
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${isoDate}`);
  return new Date(d.getTime() + days * 86_400_000).toISOString();
}

export type VerificationState = "not_started" | "on_track" | "due_soon" | "overdue" | "closed";

/** Verification window state for a creator collaboration (manual review is always required). */
export function verificationState(
  collab: { status: string; verification_due_at: string | null },
  now: Date,
  dueSoonHours = 48,
): VerificationState {
  if (["verified", "rejected", "cancelled"].includes(collab.status)) return "closed";
  if (!collab.verification_due_at) return "not_started";
  const remainingMs = Date.parse(collab.verification_due_at) - now.getTime();
  if (remainingMs < 0) return "overdue";
  if (remainingMs <= dueSoonHours * 3_600_000) return "due_soon";
  return "on_track";
}

/** Allowed enrollment status transitions (manual verification workflow). */
export const ENROLLMENT_TRANSITIONS: Record<string, string[]> = {
  enrolled: ["service_completed", "cancelled"],
  service_completed: ["pending_verification", "verified", "rejected", "cancelled"],
  pending_verification: ["verified", "rejected", "cancelled"],
  verified: ["cashback_approved", "rejected", "cancelled"],
  rejected: [],
  cashback_approved: ["cashback_paid", "verified"],
  cashback_paid: [],
  cancelled: [],
};

export function canTransition(from: string, to: string): boolean {
  return (ENROLLMENT_TRANSITIONS[from] ?? []).includes(to);
}

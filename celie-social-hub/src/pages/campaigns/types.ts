import type { EligibilityCheck, EligibilityCriteria } from "@shared/campaign";
import { formatVND } from "@/lib/format";
import { t } from "@/lib/i18n";

export interface CampaignStats {
  slots_used: number;
  enrolled: number;
  service_completed: number;
  pending_verification: number;
  verified: number;
  rejected: number;
  cancelled: number;
  total_enrollments: number;
  cashback_pending_amount: number;
  cashback_approved_amount: number;
  cashback_paid_amount: number;
  cashback_paid_count: number;
  referrals: number;
  referrals_qualified?: number;
}

export interface Campaign {
  id: string;
  branch_id: string | null;
  name: string;
  slug: string;
  description: string | null;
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
  created_at: string;
  updated_at: string;
  stats: CampaignStats;
  permissions?: { can_edit: boolean; can_verify: boolean; can_approve_cashback: boolean; can_pay_cashback: boolean };
}

export interface Enrollment {
  id: string;
  campaign_id: string;
  customer_id: string;
  slot_number: number;
  status: string;
  service_value: number | null;
  cashback_amount: number | null;
  booking_id: string | null;
  creator_id: string | null;
  referral_code_used: string | null;
  notes: string | null;
  verified_at: string | null;
  created_at: string;
  customer_name: string;
  customer_type: string;
  customer_referral_code: string | null;
  creator_name: string | null;
  creator_handle: string | null;
  referrer_name: string | null;
  payout_id: string | null;
  payout_status: string | null;
  verified_by_name: string | null;
  collaboration_status: string | null;
  verification_due_at: string | null;
  eligibility_results: EligibilityCheck[] | null;
}

export interface ReferralLeader {
  customer_id: string;
  display_name: string;
  referral_code: string | null;
  referrals: number;
  qualified: number;
}

export interface CustomerOption {
  id: string;
  display_name: string;
  customer_type: string;
  referral_code: string | null;
  self_reported_area: string | null;
  marketing_consent: boolean;
  completed_bookings?: number;
}

export interface CreatorOption {
  id: string;
  display_name: string;
  handle: string;
  primary_platform: string;
}

/** Campaign status changes the API accepts (mirrors the Worker's transition table). */
export const CAMPAIGN_TRANSITIONS: Record<string, { to: string; label: string; destructive?: boolean }[]> = {
  draft: [
    { to: "active", label: t("Activate") },
    { to: "ended", label: t("End"), destructive: true },
  ],
  active: [
    { to: "paused", label: t("Pause") },
    { to: "ended", label: t("End"), destructive: true },
  ],
  paused: [
    { to: "active", label: t("Resume") },
    { to: "ended", label: t("End"), destructive: true },
  ],
  ended: [],
};

export function economicsLine(c: Pick<Campaign, "effective_price" | "max_cashback" | "max_service_value">): string {
  return t("Pay {price} effective; cashback up to {cashback} on services up to {max}", {
    price: formatVND(c.effective_price),
    cashback: formatVND(c.max_cashback),
    max: formatVND(c.max_service_value),
  });
}

/** Parses a typed VND amount ("300.000", "300,000 ₫") into an integer, or null when empty/invalid. */
export function parseMoney(s: string): number | null {
  const digits = s.replace(/[^\d]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}

import type { DeliverableType } from "@shared/constants";
import { t } from "@/lib/i18n";

export interface Creator {
  id: string;
  display_name: string;
  primary_platform: string;
  handle: string;
  profile_url: string | null;
  follower_count: number | null;
  follower_count_source: string;
  audience_area: string | null;
  languages: string[];
  niches: string[];
  contact_hint: string | null;
  has_contact: boolean;
  has_payout_details: boolean;
  application_notes: string | null;
  status: string;
  review_notes: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  disclosure_agreed: boolean;
  disclosure_agreed_at: string | null;
  collaborations_total: number;
  collaborations_verified: number;
  customer_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreatorDetail extends Creator {
  collaborations: Collaboration[];
  permissions: { can_edit: boolean; can_review: boolean; can_reveal_contact: boolean };
}

export interface AgreedDeliverable {
  type: DeliverableType;
  quantity: number;
  notes?: string;
}

export interface DeliverableLink {
  url: string;
  type: DeliverableType;
  posted_at?: string | null;
}

export interface Collaboration {
  id: string;
  creator_id: string;
  campaign_id: string | null;
  enrollment_id: string | null;
  agreed_deliverables: AgreedDeliverable[];
  agreement_summary: string | null;
  agreed_at: string | null;
  status: string;
  disclosure_required: boolean;
  disclosure_confirmed: boolean;
  service_date: string | null;
  verification_due_at: string | null;
  deliverable_links: DeliverableLink[] | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  campaign_name: string | null;
  verified_by_name: string | null;
  verification_state: "not_started" | "on_track" | "due_soon" | "overdue" | "closed";
  creator_name?: string;
  creator_handle?: string;
  primary_platform?: string;
}

/** Review moves the API accepts (mirrors the Worker's REVIEW_TRANSITIONS). */
export const REVIEW_TRANSITIONS: Record<string, { to: string; label: string; destructive?: boolean }[]> = {
  applied: [
    { to: "reviewing", label: t("Start review") },
    { to: "approved", label: t("Approve") },
    { to: "rejected", label: t("Reject"), destructive: true },
  ],
  reviewing: [
    { to: "approved", label: t("Approve") },
    { to: "rejected", label: t("Reject"), destructive: true },
  ],
  approved: [
    { to: "active", label: t("Mark active") },
    { to: "paused", label: t("Pause") },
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
  rejected: [{ to: "reviewing", label: t("Reconsider") }],
  ended: [],
};

export const PLATFORM_NAMES: Record<string, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  facebook: "Facebook",
  threads: "Threads",
  youtube: "YouTube",
  blog: t("Blog"),
  other: t("Other"),
};

export const DELIVERABLE_LABELS: Record<DeliverableType, string> = {
  instagram_post: t("Instagram post"),
  instagram_reel: t("Instagram reel"),
  instagram_story: t("Instagram story"),
  tiktok_video: t("TikTok video"),
  facebook_post: t("Facebook post"),
  threads_post: t("Threads post"),
  youtube_video: t("YouTube video"),
  blog_post: t("Blog post"),
};

export const VERIFICATION_STATE_LABELS: Record<Collaboration["verification_state"], string> = {
  not_started: t("Window not started"),
  on_track: t("On track"),
  due_soon: t("Due soon"),
  overdue: t("Overdue"),
  closed: t("Closed"),
};

export function deliverablesSummary(items: AgreedDeliverable[] | null | undefined): string {
  if (!items?.length) return "—";
  return items.map((d) => `${d.quantity > 1 ? `${d.quantity}× ` : ""}${DELIVERABLE_LABELS[d.type] ?? d.type}`).join(", ");
}

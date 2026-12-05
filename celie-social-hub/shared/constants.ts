/**
 * Enumerations shared by the Worker (validation) and the UI (labels, filters).
 * Every list here mirrors a CHECK constraint in migrations/*.sql - keep them in sync.
 */

export const CONTENT_LANGUAGES = ["vi", "en", "zh"] as const;
export type ContentLanguage = (typeof CONTENT_LANGUAGES)[number];

export const CUSTOMER_LANGUAGES = ["vi", "en", "zh", "ko", "ja", "other"] as const;
export type CustomerLanguage = (typeof CUSTOMER_LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<CustomerLanguage, string> = {
  vi: "Vietnamese",
  en: "English",
  zh: "Chinese",
  ko: "Korean",
  ja: "Japanese",
  other: "Other",
};

export const PLATFORMS = [
  "facebook_page",
  "instagram_business",
  "facebook_personal",
  "instagram_personal",
  "tiktok",
  "threads",
  "zalo_oa",
  "youtube",
  "other",
] as const;
export type Platform = (typeof PLATFORMS)[number];

export const PLATFORM_LABELS: Record<Platform, string> = {
  facebook_page: "Facebook Page",
  instagram_business: "Instagram (professional)",
  facebook_personal: "Facebook (personal)",
  instagram_personal: "Instagram (personal)",
  tiktok: "TikTok",
  threads: "Threads",
  zalo_oa: "Zalo OA",
  youtube: "YouTube",
  other: "Other",
};

/** Platforms that can be connected through the official Meta Graph API. */
export const API_CAPABLE_PLATFORMS: readonly Platform[] = ["facebook_page", "instagram_business"];
/** Personal profiles are always human-operated: no API publishing, no automation. */
export const HUMAN_ONLY_PLATFORMS: readonly Platform[] = ["facebook_personal", "instagram_personal"];

export const ACCOUNT_TYPES = ["business", "creator", "personal"] as const;
export const CONNECTION_STATUSES = ["manual", "not_connected", "connected", "expired", "revoked", "error"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];
export const PROFILE_STATUSES = ["active", "paused", "archived"] as const;

export const CONTENT_PILLARS = [
  "local_lifestyle",
  "nail_inspiration",
  "founder_story",
  "campaign",
  "customer_education",
  "announcement",
] as const;
export type ContentPillar = (typeof CONTENT_PILLARS)[number];
export const PILLAR_LABELS: Record<ContentPillar, string> = {
  local_lifestyle: "Local lifestyle",
  nail_inspiration: "Nail inspiration",
  founder_story: "Founder story",
  campaign: "Campaign",
  customer_education: "Customer education",
  announcement: "Announcement",
};

export const CONTENT_FORMATS = ["post", "reel", "story", "carousel", "article"] as const;
export const CONTENT_STATUSES = [
  "draft",
  "in_review",
  "changes_requested",
  "approved",
  "scheduled",
  "publishing",
  "published",
  "failed",
  "archived",
] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const MEDIA_SOURCES = ["studio", "creator", "customer_submitted", "stock", "design"] as const;
export const USAGE_RIGHTS = ["owned", "licensed", "consent_obtained", "pending_consent"] as const;
export const ALLOWED_MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
] as const;
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

export const EVENT_TYPES = ["shoot", "launch", "campaign_milestone", "holiday", "meeting", "other"] as const;

export const CUSTOMER_TYPES = ["local", "international"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const ACQUISITION_SOURCES = [
  "walk_in",
  "facebook",
  "instagram",
  "tiktok",
  "zalo",
  "google_maps",
  "referral",
  "creator",
  "website",
  "event",
  "hotel_partner",
  "other",
] as const;
export type AcquisitionSource = (typeof ACQUISITION_SOURCES)[number];

export const LEAD_STATUSES = ["new", "contacted", "interested", "booked", "customer", "vip", "inactive", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const DATA_SOURCES = ["manual_entry", "self_submitted_form", "walk_in", "csv_import"] as const;
export const CONSENT_CHANNELS = ["zalo", "sms", "email", "messenger", "instagram_dm", "phone"] as const;
export const CONSENT_SOURCES = ["in_person", "web_form", "direct_message", "phone", "email", "admin_correction"] as const;

export const SERVICE_CATEGORIES = ["manicure", "pedicure", "gel", "extensions", "nail_art", "care", "other"] as const;

export const CREATOR_PLATFORMS = ["instagram", "tiktok", "facebook", "threads", "youtube", "blog", "other"] as const;
export const CREATOR_STATUSES = ["applied", "reviewing", "approved", "rejected", "active", "paused", "ended"] as const;
export const FOLLOWER_SOURCES = ["self_reported", "manual_check", "verified_api"] as const;

/**
 * Deliverables a creator may separately agree to. Reviews/ratings of any kind are deliberately
 * absent: incentivised reviews (including Google reviews) are never a campaign requirement.
 */
export const DELIVERABLE_TYPES = [
  "instagram_post",
  "instagram_reel",
  "instagram_story",
  "tiktok_video",
  "facebook_post",
  "threads_post",
  "youtube_video",
  "blog_post",
] as const;
export type DeliverableType = (typeof DELIVERABLE_TYPES)[number];

export const COLLABORATION_STATUSES = ["agreed", "service_completed", "submitted", "verified", "rejected", "cancelled"] as const;

export const CAMPAIGN_STATUSES = ["draft", "active", "paused", "ended"] as const;
export const ENROLLMENT_STATUSES = [
  "enrolled",
  "service_completed",
  "pending_verification",
  "verified",
  "rejected",
  "cashback_approved",
  "cashback_paid",
  "cancelled",
] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

export const CASHBACK_STATUSES = ["pending", "approved", "paid", "rejected", "cancelled"] as const;
export const PAYMENT_METHODS = ["bank_transfer", "momo", "zalopay", "cash", "other"] as const;

export const BOOKING_STATUSES = ["requested", "confirmed", "completed", "cancelled", "no_show"] as const;
export const BOOKING_SOURCES = ["walk_in", "phone", "facebook", "instagram", "zalo", "website", "referral", "creator", "other"] as const;

export const INQUIRY_CHANNELS = ["facebook_page", "instagram", "zalo", "website", "phone", "walk_in", "email", "other"] as const;
export const INQUIRY_STATUSES = ["open", "pending", "resolved", "spam"] as const;
export const PRIORITIES = ["low", "normal", "high"] as const;

export const TASK_CATEGORIES = [
  "draft_content",
  "review_content",
  "respond_inquiries",
  "review_creators",
  "update_customers",
  "follow_up_customers",
  "verify_deliverables",
  "review_performance",
  "manual_posting",
  "other",
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];
export const TASK_STATUSES = ["todo", "in_progress", "done", "skipped"] as const;
export const TASK_RECURRENCES = ["daily", "weekdays", "weekly"] as const;

export const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
export const DEFAULT_BRANCH_ID = "br_tanphu";

/** Words that keep their own capitalisation inside a humanized label. */
const PROPER_WORDS: Record<string, string> = {
  vip: "VIP",
  tiktok: "TikTok",
  youtube: "YouTube",
  oa: "OA",
  dm: "DM",
  ai: "AI",
  api: "API",
  sms: "SMS",
  csv: "CSV",
  url: "URL",
};

/** Human-readable label for any snake_case enum value ("instagram_dm" -> "Instagram DM"). */
export function humanize(value: string | null | undefined): string {
  if (!value) return "";
  const s = value
    .split("_")
    .map((w) => PROPER_WORDS[w] ?? w)
    .join(" ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

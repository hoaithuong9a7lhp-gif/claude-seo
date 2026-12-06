import { type CustomerLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, humanize, t } from "@/lib/i18n";
import { formatShortDate } from "@/lib/dates";

export type CustomerType = "local" | "international";

/** List / write response shape (customerView): masked hints only, never ciphertext. */
export interface CustomerRow {
  id: string;
  branch_id: string | null;
  customer_type: CustomerType;
  display_name: string;
  phone_hint: string | null;
  email_hint: string | null;
  has_phone: boolean;
  has_email: boolean;
  has_zalo: boolean;
  has_notes: boolean;
  social_handle: string | null;
  preferred_language: string;
  self_reported_area: string | null;
  country: string | null;
  stay_start: string | null;
  stay_end: string | null;
  acquisition_source: string;
  acquisition_detail: string | null;
  preferences: Record<string, unknown>;
  tags: string[];
  marketing_consent: boolean;
  consent_channels: string[];
  consent_updated_at: string | null;
  lead_status: string;
  referral_code: string;
  referred_by_customer_id: string | null;
  referred_by_name?: string | null;
  data_source: string;
  next_follow_up_at: string | null;
  last_contacted_at: string | null;
  completed_bookings?: number;
  created_at: string;
  updated_at: string;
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

export interface ConsentEvent {
  id: string;
  action: "granted" | "withdrawn" | "updated";
  channels: string[];
  source: string;
  evidence: string | null;
  created_at: string;
  recorded_by_name: string | null;
}

export interface CustomerDetail extends CustomerRow {
  notes: string | null;
  referred_by: { id: string; display_name: string; referral_code: string } | null;
  stats: { completed_bookings: number; total_spent: number; upcoming_bookings: number; referrals_made: number };
  bookings: {
    id: string;
    service_name: string;
    scheduled_at: string;
    status: string;
    price_final: number | null;
    price_quoted: number | null;
    source: string;
    campaign_enrollment_id: string | null;
  }[];
  enrollments: {
    id: string;
    campaign_id: string;
    campaign_name: string;
    status: string;
    slot_number: number | null;
    service_value: number | null;
    cashback_amount: number | null;
    created_at: string;
    payout_status: string | null;
  }[];
  referrals: {
    id: string;
    status: string;
    created_at: string;
    campaign_id: string | null;
    campaign_name: string | null;
    referred_customer_id: string;
    referred_name: string;
  }[];
  consent_events: ConsentEvent[];
  inquiries: { id: string; channel: string; status: string; subject: string | null; last_message_at: string | null }[];
  possible_duplicates: DuplicateMatch[];
  permissions: { can_edit: boolean; can_reveal_contact: boolean; can_delete: boolean; can_export: boolean };
}

export interface RevealedContact {
  phone: string | null;
  email: string | null;
  zalo: string | null;
}

export interface SegmentFilters {
  customer_type?: CustomerType;
  lead_statuses?: string[];
  acquisition_sources?: string[];
  languages?: string[];
  marketing_consent?: boolean;
  consent_channel?: string;
  tags?: string[];
  areas?: string[];
  created_after?: string;
  created_before?: string;
  has_completed_booking?: boolean;
  follow_up_due?: boolean;
}

export interface Segment {
  id: string;
  name: string;
  description: string | null;
  customer_type: CustomerType | null;
  filters: SegmentFilters;
  customer_count?: number;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export const CONSENT_CHANNEL_LABELS: Record<string, string> = {
  zalo: "Zalo",
  sms: "SMS",
  email: "Email",
  messenger: "Messenger",
  instagram_dm: "Instagram DM",
  phone: t("Phone call"),
};

export const CONSENT_SOURCE_LABELS: Record<string, string> = {
  in_person: t("In person at the studio"),
  web_form: t("Web form (opt-in)"),
  direct_message: t("Direct message"),
  phone: t("Phone call"),
  email: "Email",
  admin_correction: t("Admin correction"),
};

export const ACQUISITION_LABELS: Record<string, string> = {
  walk_in: t("Walk-in"),
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  zalo: "Zalo",
  google_maps: "Google Maps",
  referral: t("Referral"),
  creator: t("Creator"),
  website: t("Website"),
  event: t("Event"),
  hotel_partner: t("Hotel partner"),
  other: t("Other"),
};

export const DATA_SOURCE_LABELS: Record<string, string> = {
  manual_entry: t("Staff entry"),
  self_submitted_form: t("Customer's own form"),
  walk_in: t("Walk-in"),
  csv_import: t("CSV import"),
};

export const MATCH_LABELS: Record<string, string> = { phone: t("phone"), email: "email", social_handle: t("social handle"), name: t("same name") };

export const languageLabel = (v: string | null | undefined) => (v ? (LANGUAGE_LABELS[v as CustomerLanguage] ?? humanize(v)) : "—");
export const channelLabel = (v: string) => CONSENT_CHANNEL_LABELS[v] ?? humanize(v);

/** "01/01 – 14/01" (vi) / "01 Jan – 14 Jan" (en) stay window for international guests (YYYY-MM-DD values). */
export function stayWindow(start: string | null, end: string | null): string | null {
  if (!start && !end) return null;
  const fmt = (d: string) => formatShortDate(d);
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  return start ? t("from {date}", { date: fmt(start) }) : t("until {date}", { date: fmt(end!) });
}

/** Is the guest in town today (studio date)? */
export function stayState(start: string | null, end: string | null, today: string): "in_town" | "upcoming" | "left" | null {
  if (!start && !end) return null;
  if (end && end < today) return "left";
  if (start && start > today) return "upcoming";
  return "in_town";
}

import { t } from "@/lib/i18n";

export interface InquiryRow {
  id: string;
  channel: string;
  contact_name: string;
  subject: string | null;
  status: string;
  priority: string;
  language: string | null;
  assigned_to: string | null;
  assigned_to_name: string | null;
  last_message_at: string | null;
  last_inbound_at?: string | null;
  customer_id: string | null;
  customer_name: string | null;
  social_profile_id?: string | null;
  preview?: string | null;
  created_at?: string;
}

export interface InquiryMessage {
  id: string;
  direction: "inbound" | "outbound" | "note";
  body: string;
  author_name: string | null;
  delivery: "webhook" | "logged_manual" | "meta_api" | "internal";
  delivery_status: "n/a" | "sent" | "failed";
  error: string | null;
  created_at: string;
}

export interface InquiryDetail extends InquiryRow {
  messages: InquiryMessage[];
  can_send_via_api: boolean;
  api_unavailable_reason?: string | null;
  reason?: string | null;
}

export const CHANNEL_LABELS: Record<string, string> = {
  facebook_page: t("Facebook Page"),
  instagram: "Instagram",
  zalo: "Zalo",
  website: t("Website"),
  phone: t("Phone"),
  walk_in: t("Walk-in"),
  email: "Email",
  other: t("Other"),
};

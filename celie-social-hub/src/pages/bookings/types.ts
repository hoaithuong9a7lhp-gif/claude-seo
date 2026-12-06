import { t } from "@/lib/i18n";

export interface BookingRow {
  id: string;
  branch_id: string | null;
  customer_id: string | null;
  service_id: string | null;
  service_name: string;
  scheduled_at: string;
  duration_min: number;
  technician: string | null;
  status: BookingStatus;
  source: string;
  price_quoted: number | null;
  price_final: number | null;
  campaign_enrollment_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  customer_name: string | null;
  customer_type: "local" | "international" | null;
  customer_language: string | null;
  service_category: string | null;
  created_by_name: string | null;
  enrollment_status: string | null;
  campaign_id: string | null;
}

export type BookingStatus = "requested" | "confirmed" | "completed" | "cancelled" | "no_show";

export interface Service {
  id: string;
  branch_id: string | null;
  name: string;
  name_en: string | null;
  category: string;
  duration_min: number;
  price: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** Mirrors the server's allowed transitions (worker/routes/bookings.ts). */
export const BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  requested: ["confirmed", "completed", "cancelled", "no_show"],
  confirmed: ["completed", "cancelled", "no_show", "requested"],
  completed: [],
  cancelled: ["requested"],
  no_show: ["requested"],
};

export const STATUS_ACTION_LABELS: Record<BookingStatus, string> = {
  requested: t("Move back to requested"),
  confirmed: t("Confirm"),
  completed: t("Mark completed…"),
  cancelled: t("Cancel…"),
  no_show: t("Mark no-show…"),
};

/** Only labels that differ from humanize(); every other source uses the generic enum label. */
export const BOOKING_SOURCE_LABELS: Record<string, string> = {
  walk_in: t("Walk-in"),
};

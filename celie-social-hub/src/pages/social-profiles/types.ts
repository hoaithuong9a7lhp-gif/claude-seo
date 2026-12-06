import { weekdayNamesMonFirst } from "@/lib/dates";
import { t, tn } from "@/lib/i18n";

export interface ContentSchedule {
  days: number[];
  times: string[];
  posts_per_week: number;
}

export interface SocialProfile {
  id: string;
  branch_id: string | null;
  platform: string;
  display_name: string;
  account_owner: string;
  owner_authorization_at: string | null;
  profile_url: string | null;
  account_type: string;
  preferred_language: string;
  target_community: string | null;
  assigned_operator_id: string | null;
  assigned_operator_name: string | null;
  connection_method: "manual" | "meta_oauth";
  connection_status: string;
  integration_account_id: string | null;
  integration_account_name: string | null;
  integration_asset_type: string | null;
  authorized_permissions: string[];
  content_schedule: ContentSchedule | null;
  internal_notes: string | null;
  status: string;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MetaAccount {
  id: string;
  asset_type: string;
  external_id: string;
  name: string;
  username: string | null;
  parent_external_id: string | null;
  scopes: string[];
  status: string;
  last_error: string | null;
  updated_at: string;
  linked_profiles: number;
}

export interface ProfileMetric {
  id: string;
  metric_date: string;
  followers: number | null;
  reach: number | null;
  impressions: number | null;
  engagements: number | null;
  profile_views: number | null;
  source: "meta_insights" | "manual_entry";
  recorded_by_name: string | null;
  created_at: string;
}

const DAY_NAMES = weekdayNamesMonFirst();

/** Display order Monday-first; values follow JS getDay() (0 = Sunday). */
export const WEEKDAYS: { value: number; short: string }[] = [
  { value: 1, short: DAY_NAMES[0] },
  { value: 2, short: DAY_NAMES[1] },
  { value: 3, short: DAY_NAMES[2] },
  { value: 4, short: DAY_NAMES[3] },
  { value: 5, short: DAY_NAMES[4] },
  { value: 6, short: DAY_NAMES[5] },
  { value: 0, short: DAY_NAMES[6] },
];

export function describeSchedule(s: ContentSchedule | null | undefined): string {
  if (!s || (!s.days.length && !s.times.length && !s.posts_per_week)) return t("No posting rhythm set");
  const days = WEEKDAYS.filter((d) => s.days.includes(d.value)).map((d) => d.short);
  const parts = [];
  if (s.posts_per_week) parts.push(tn(s.posts_per_week, "{n} post / week", "{n} posts / week"));
  if (days.length) parts.push(days.length === 7 ? t("every day") : days.join(", "));
  if (s.times.length) parts.push(t("at {times}", { times: s.times.join(", ") }));
  return parts.join(" · ");
}

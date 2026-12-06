import type { TaskCategory } from "@shared/constants";
import { t } from "@/lib/i18n";

export interface Task {
  id: string;
  task_date: string;
  title: string;
  description: string | null;
  category: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
  status: "todo" | "in_progress" | "done" | "skipped";
  priority: "low" | "normal" | "high";
  related_entity_type: string | null;
  related_entity_id: string | null;
  related_count: number | null;
  link_path: string | null;
  human_only: boolean;
  generated_by: "cron" | "manual_generate" | "user";
  template_id: string | null;
  template_title: string | null;
  notes: string | null;
  completed_at: string | null;
  completed_by_name: string | null;
  created_at: string;
}

export interface TasksResponse {
  data: Task[];
  summary: { date: string; total: number; done: number; open: number; skipped: number; overdue: number };
  permissions: { can_manage: boolean };
}

export interface TaskTemplate {
  id: string;
  title: string;
  description: string | null;
  category: string;
  recurrence: "daily" | "weekdays" | "weekly";
  weekday: number | null;
  assignee_role_id: string | null;
  assignee_role_name: string | null;
  assignee_user_id: string | null;
  assignee_user_name: string | null;
  target_count: number | null;
  only_when_pending: boolean;
  priority: "low" | "normal" | "high";
  enabled: boolean;
  sort_order: number;
}

export interface RoleOption {
  id: string;
  name: string;
}

export const CATEGORY_LABELS: Record<TaskCategory, string> = {
  draft_content: t("Draft content"),
  review_content: t("Review content"),
  respond_inquiries: t("Respond to inquiries"),
  review_creators: t("Review creators"),
  update_customers: t("Update customer records"),
  follow_up_customers: t("Customer follow-up"),
  verify_deliverables: t("Verify deliverables"),
  review_performance: t("Review performance"),
  manual_posting: t("Manual posting"),
  other: t("Other"),
};

/** Sunday = 0, matching the Worker's weekdayOf(). Listed Monday first. */
export const WEEKDAY_OPTIONS = [
  { value: "1", label: t("Monday") },
  { value: "2", label: t("Tuesday") },
  { value: "3", label: t("Wednesday") },
  { value: "4", label: t("Thursday") },
  { value: "5", label: t("Friday") },
  { value: "6", label: t("Saturday") },
  { value: "0", label: t("Sunday") },
];

export function recurrenceLabel(tpl: Pick<TaskTemplate, "recurrence" | "weekday">): string {
  if (tpl.recurrence === "daily") return t("Every day");
  if (tpl.recurrence === "weekdays") return t("Mon–Fri");
  const day = WEEKDAY_OPTIONS.find((d) => d.value === String(tpl.weekday))?.label;
  return day ? t("Weekly, {day}", { day }) : t("Weekly");
}

/** What a person must keep in mind for categories that touch real people or personal profiles. */
export const HUMAN_NOTES: Partial<Record<TaskCategory, string>> = {
  manual_posting: t("Post by hand from the profile owner's own device. The hub never posts to personal profiles."),
  follow_up_customers: t("One-to-one message on a channel the customer consented to. Never send bulk messages."),
  respond_inquiries: t("Reply personally to each person."),
  verify_deliverables: t("Check that each post has a clear sponsorship disclosure."),
};

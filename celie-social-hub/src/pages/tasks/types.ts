import type { TaskCategory } from "@shared/constants";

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
  draft_content: "Draft content",
  review_content: "Review content",
  respond_inquiries: "Respond to inquiries",
  review_creators: "Review creators",
  update_customers: "Update customer records",
  follow_up_customers: "Customer follow-up",
  verify_deliverables: "Verify deliverables",
  review_performance: "Review performance",
  manual_posting: "Manual posting",
  other: "Other",
};

/** Sunday = 0, matching the Worker's weekdayOf(). Listed Monday first. */
export const WEEKDAY_OPTIONS = [
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" },
  { value: "0", label: "Sunday" },
];

export function recurrenceLabel(t: Pick<TaskTemplate, "recurrence" | "weekday">): string {
  if (t.recurrence === "daily") return "Every day";
  if (t.recurrence === "weekdays") return "Mon–Fri";
  const day = WEEKDAY_OPTIONS.find((d) => d.value === String(t.weekday))?.label;
  return day ? `Weekly, ${day}` : "Weekly";
}

/** What a person must keep in mind for categories that touch real people or personal profiles. */
export const HUMAN_NOTES: Partial<Record<TaskCategory, string>> = {
  manual_posting: "Post by hand from the profile owner's own device. The hub never posts to personal profiles.",
  follow_up_customers: "One-to-one message on a channel the customer consented to. Never send bulk messages.",
  respond_inquiries: "Reply personally to each person.",
  verify_deliverables: "Check that each post has a clear sponsorship disclosure.",
};

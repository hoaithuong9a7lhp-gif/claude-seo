import { humanize } from "@shared/constants";
import { Badge, type BadgeTone } from "@/components/ui/badge";

const TONES: Record<string, BadgeTone> = {};
const assign = (tone: BadgeTone, statuses: string[]) => statuses.forEach((s) => (TONES[s] = tone));

assign("success", [
  "approved", "published", "connected", "active", "completed", "done", "verified", "paid", "cashback_paid", "resolved",
  "owned", "consent_obtained", "confirmed", "qualified", "succeeded", "live", "customer", "vip", "granted", "sent", "licensed",
]);
assign("info", [
  "scheduled", "in_review", "in_progress", "submitted", "enrolled", "service_completed", "pending_verification", "booked",
  "contacted", "interested", "publishing", "reviewing", "agreed", "queued", "running", "requested", "cashback_approved", "new", "on_track",
]);
assign("warning", [
  "changes_requested", "pending", "pending_consent", "expired", "paused", "due_soon", "not_connected", "open", "high", "applied", "mock", "planned",
]);
assign("danger", ["failed", "rejected", "revoked", "error", "no_show", "overdue", "lost", "spam", "blocked", "withdrawn"]);
assign("muted", [
  "draft", "archived", "manual", "ended", "closed", "inactive", "skipped", "cancelled", "todo", "low", "not_configured", "not_started", "disabled", "n/a",
]);

export function statusTone(status: string | null | undefined): BadgeTone {
  return (status && TONES[status]) || "neutral";
}

export interface StatusBadgeProps {
  status: string | null | undefined;
  /** Override the displayed text (defaults to the humanised status). */
  label?: string;
  /** Override the colour tone. */
  tone?: BadgeTone;
  className?: string;
  dot?: boolean;
}

export function StatusBadge({ status, label, tone, className, dot }: StatusBadgeProps) {
  if (!status) return <span className="text-subtle">—</span>;
  return (
    <Badge tone={tone ?? statusTone(status)} className={className}>
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {label ?? humanize(status)}
    </Badge>
  );
}

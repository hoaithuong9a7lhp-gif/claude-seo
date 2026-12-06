import { CircleDashed, FlaskConical, Radio } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ModeBadgeProps {
  mode: string | null | undefined;
  /** Prefix, e.g. "Meta" -> "Meta · Live". */
  label?: string;
  className?: string;
  title?: string;
}

/** Live / Mock / Not configured pill used wherever an integration is involved. */
export function ModeBadge({ mode, label, className, title }: ModeBadgeProps) {
  const m = mode ?? "not_configured";
  const text = m === "live" ? t("Live") : m === "mock" ? t("Mock") : t("Not configured");
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-px text-[11px] font-medium leading-4",
        m === "live" && "border-olive/30 bg-olive-50 text-success",
        m === "mock" && "border-ochre/30 bg-ochre-50 text-warning",
        m !== "live" && m !== "mock" && "border-border-strong bg-transparent text-muted-foreground",
        className,
      )}
    >
      {m === "live" ? <Radio className="size-3" aria-hidden /> : m === "mock" ? <FlaskConical className="size-3" aria-hidden /> : <CircleDashed className="size-3" aria-hidden />}
      {label ? `${label} · ${text}` : text}
    </span>
  );
}

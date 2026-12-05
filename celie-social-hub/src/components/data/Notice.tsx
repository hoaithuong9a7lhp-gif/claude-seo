import type { ReactNode } from "react";
import { AlertTriangle, Info, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/** Inline notice band for policy statements and integration explanations. */
export function Notice({ tone = "info", title, children, className, icon }: { tone?: "info" | "warning" | "policy" | "danger"; title?: ReactNode; children?: ReactNode; className?: string; icon?: ReactNode }) {
  const Icon = tone === "warning" || tone === "danger" ? AlertTriangle : tone === "policy" ? ShieldCheck : Info;
  return (
    <div
      role={tone === "danger" ? "alert" : "note"}
      className={cn(
        "flex gap-2.5 rounded-md border px-3 py-2 text-[12.5px] leading-relaxed",
        tone === "info" && "border-info/20 bg-info-50/70 text-foreground",
        tone === "warning" && "border-warning/25 bg-warning-50 text-foreground",
        tone === "danger" && "border-danger/25 bg-danger-50 text-foreground",
        tone === "policy" && "border-olive/25 bg-olive-50 text-foreground",
        className,
      )}
    >
      <span className={cn("mt-0.5 shrink-0 [&_svg]:size-4", tone === "info" && "text-info", tone === "warning" && "text-warning", tone === "danger" && "text-danger", tone === "policy" && "text-success")}>
        {icon ?? <Icon />}
      </span>
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-muted-foreground [&_strong]:text-foreground">{children}</div>}
      </div>
    </div>
  );
}

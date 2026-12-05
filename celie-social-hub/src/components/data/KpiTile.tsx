import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

export interface KpiTileProps {
  label: string;
  value: ReactNode;
  /** Optional signed change vs a named period; `good` decides colour (direction x desirability). */
  delta?: { value: string; direction: "up" | "down" | "flat"; good?: boolean; period?: string };
  hint?: ReactNode;
  href?: string;
  className?: string;
}

export function KpiTile({ label, value, delta, hint, href, className }: KpiTileProps) {
  const body = (
    <div className={cn("flex h-full flex-col gap-1 px-4 py-3", href && "transition-colors hover:bg-accent/60", className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="display num text-[28px] font-medium leading-none text-foreground">{value}</span>
      <div className="flex min-h-4 flex-wrap items-center gap-x-2 text-[11.5px] text-muted-foreground">
        {delta && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 font-medium",
              delta.direction === "flat" ? "text-muted-foreground" : delta.good ? "text-success" : "text-danger",
            )}
          >
            {delta.direction === "up" ? <ArrowUpRight className="size-3" /> : delta.direction === "down" ? <ArrowDownRight className="size-3" /> : <Minus className="size-3" />}
            {delta.value}
            {delta.period && <span className="font-normal text-muted-foreground">{delta.period}</span>}
          </span>
        )}
        {hint && <span>{hint}</span>}
      </div>
    </div>
  );
  return href ? (
    <Link to={href} className="block h-full focus-visible:outline-offset-[-2px]">
      {body}
    </Link>
  ) : (
    body
  );
}

/** Horizontal strip of KPI tiles divided by hairlines (editorial, not boxed cards). */
export function KpiStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 divide-border overflow-hidden rounded-md border border-border bg-surface sm:grid-cols-3 lg:grid-cols-6 [&>*]:border-border [&>*]:border-b [&>*]:border-r",
        className,
      )}
    >
      {children}
    </div>
  );
}

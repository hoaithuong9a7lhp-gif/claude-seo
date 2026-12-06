import type { ReactNode } from "react";
import { formatNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/data/EmptyState";
import { SERIES } from "@/lib/chart";
import { cn } from "@/lib/utils";

export interface DateRange {
  from: string;
  to: string;
}

export function ChartCard({
  index,
  title,
  description,
  action,
  children,
  className,
}: {
  index?: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className={action ? "items-start" : "block"}>
        <div className="min-w-0">
          <CardTitle className="flex items-baseline gap-2">
            {index && <span className="display text-[13px] font-normal italic text-cherry">{index}</span>}
            {title}
          </CardTitle>
          {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export interface MeterRow {
  key: string;
  label: string;
  value: number;
  /** Optional text shown instead of the raw value (e.g. "12 · 40%"). */
  display?: ReactNode;
}

/**
 * Ranked horizontal meters for one measure (a single-series bar chart in plain HTML):
 * text in text colours, the bar carries magnitude only.
 */
export function MeterList({ rows, max, color = SERIES[0], empty = t("No data in this range"), labelWidth = "9rem", ariaLabel }: { rows: MeterRow[]; max?: number; color?: string; empty?: string; labelWidth?: string; ariaLabel?: string }) {
  if (rows.length === 0 || rows.every((r) => r.value === 0)) return <EmptyState title={empty} className="py-8" />;
  const top = Math.max(1, max ?? Math.max(...rows.map((r) => r.value)));
  return (
    <ul className="space-y-1.5" aria-label={ariaLabel}>
      {rows.map((r) => (
        <li key={r.key} className="grid items-center gap-3 text-sm" style={{ gridTemplateColumns: `${labelWidth} minmax(0,1fr) auto` }}>
          <span className="truncate text-muted-foreground" title={r.label}>
            {r.label}
          </span>
          <span className="h-2 overflow-hidden rounded-full bg-cream-dark" aria-hidden>
            <span className="block h-full rounded-full" style={{ width: `${Math.min(100, (r.value / top) * 100)}%`, background: color }} />
          </span>
          <span className="num min-w-[2.5rem] text-right font-medium">{r.display ?? formatNumber(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export function StatGrid({ items, className }: { items: { label: string; value: ReactNode; hint?: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-3", className)}>
      {items.map((i) => (
        <div key={i.label} className="bg-surface px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className="display num mt-0.5 text-xl leading-tight">{i.value}</dd>
          {i.hint && <dd className="mt-0.5 text-[11.5px] text-muted-foreground">{i.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function pctOf(part: number, whole: number): string {
  if (!whole) return "–";
  return `${Math.round((part / whole) * 100)}%`;
}

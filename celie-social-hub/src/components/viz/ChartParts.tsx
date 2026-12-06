import type { ReactNode } from "react";
import { CHART } from "@/lib/chart";
import { formatPlain } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface TooltipItem {
  name?: unknown;
  value?: unknown;
  color?: string;
  dataKey?: unknown;
}

/**
 * Tooltip body for Recharts (`content={<ChartTooltip />}`). Values are shown in the text colour,
 * the series colour only appears as a key swatch.
 */
export function ChartTooltip({
  active,
  payload,
  label,
  labelFormatter,
  valueFormatter = (v) => (typeof v === "number" ? formatPlain(v) : String(v ?? "")),
  showTotal,
}: {
  active?: boolean;
  payload?: readonly TooltipItem[];
  label?: unknown;
  labelFormatter?: (label: unknown) => ReactNode;
  valueFormatter?: (value: unknown) => ReactNode;
  showTotal?: boolean;
}) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + (typeof p.value === "number" ? p.value : 0), 0);
  return (
    <div className="min-w-36 rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-pop">
      {label !== undefined && <div className="mb-1.5 font-medium text-foreground">{labelFormatter ? labelFormatter(label) : String(label)}</div>}
      <ul className="space-y-1">
        {payload.map((p) => (
          <li key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-[2px]" style={{ background: p.color }} aria-hidden />
              {String(p.name ?? p.dataKey ?? "")}
            </span>
            <span className="num font-medium text-foreground">{valueFormatter(p.value)}</span>
          </li>
        ))}
        {showTotal && payload.length > 1 && (
          <li className="flex items-center justify-between gap-4 border-t border-border pt-1">
            <span className="text-muted-foreground">{t("Total")}</span>
            <span className="num font-medium text-foreground">{valueFormatter(total)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Static legend rendered above a chart (required whenever a chart has two or more series). */
export function ChartLegend({ items, className }: { items: { label: string; color: string }[]; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px]" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Shared axis props: quiet ticks, no axis lines. */
export const axisProps = {
  tick: CHART.tick,
  tickLine: false,
  axisLine: false,
} as const;

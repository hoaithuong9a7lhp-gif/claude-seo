import { formatVND } from "@/lib/format";
import { formatDate, formatDateTime, formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function MoneyText({ value, className }: { value: number | null | undefined; className?: string }) {
  return <span className={cn("num whitespace-nowrap", className)}>{value === null || value === undefined ? "—" : formatVND(value)}</span>;
}

/** Formats an ISO instant in studio time ("05/12/2026 14:30" in Vietnamese). */
export function DateText({ value, withTime = true, relative, className }: { value: string | null | undefined; withTime?: boolean; relative?: boolean; className?: string }) {
  if (!value) return <span className={cn("text-subtle", className)}>—</span>;
  const full = withTime ? formatDateTime(value) : formatDate(value);
  return (
    <time dateTime={value} title={full} className={cn("num whitespace-nowrap", className)}>
      {relative ? formatRelative(value) : full}
    </time>
  );
}

export function Mono({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[11.5px] text-muted-foreground", className)}>{children}</span>;
}

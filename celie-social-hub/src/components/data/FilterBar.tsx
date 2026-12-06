import { useEffect, useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField, type SelectOption } from "@/components/ui/select";
import { getLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface FilterSelect {
  key: string;
  label: string;
  value: string | undefined;
  options: readonly SelectOption[];
  onChange: (value: string | undefined) => void;
  className?: string;
}

export interface FilterBarProps {
  /** Current search text; omit to hide the search box. */
  q?: string;
  onQueryChange?: (q: string | undefined) => void;
  searchPlaceholder?: string;
  filters?: FilterSelect[];
  /** Shown when any filter/search is active. */
  onReset?: () => void;
  /** Extra controls (right side), e.g. export buttons. */
  children?: ReactNode;
  className?: string;
}

/** Search (debounced 300ms) + select filters in one row above a table. */
export function FilterBar({ q, onQueryChange, searchPlaceholder = t("Search…"), filters = [], onReset, children, className }: FilterBarProps) {
  const [text, setText] = useState(q ?? "");
  useEffect(() => setText(q ?? ""), [q]);
  useEffect(() => {
    if (!onQueryChange) return;
    if ((q ?? "") === text) return;
    const timer = setTimeout(() => onQueryChange(text.trim() || undefined), 300);
    return () => clearTimeout(timer);
  }, [text, q, onQueryChange]);

  const active = !!q || filters.some((f) => !!f.value);
  return (
    <div className={cn("mb-3 flex flex-wrap items-center gap-2", className)}>
      {onQueryChange && (
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" />
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={searchPlaceholder} className="pl-8" aria-label={t("Search")} />
        </div>
      )}
      {filters.map((f) => (
        <SelectField
          key={f.key}
          aria-label={f.label}
          className={cn("w-full sm:w-auto sm:min-w-36", f.className)}
          value={f.value}
          onValueChange={f.onChange}
          options={f.options}
          emptyLabel={allOf(f.label)}
          placeholder={f.label}
        />
      ))}
      {active && onReset && (
        <Button variant="ghost" size="sm" onClick={onReset}>
          <X /> {t("Reset")}
        </Button>
      )}
      {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Vietnamese: "Trạng thái" -> "Tất cả trạng thái". English: "Status" -> "All statuses", "Campaign" -> "All campaigns"; labels already plural stay as they are. */
function allOf(label: string): string {
  if (getLocale() === "vi") return t("All {label}", { label: label.toLocaleLowerCase("vi-VN") });
  const l = label.toLowerCase();
  // English grammar only. i18n-ignore
  if (/status$/.test(l)) return `All ${l}es`; // i18n-ignore
  if (/(s|people|consent)$/.test(l)) return `All ${l}`;
  if (/[^aeiou]y$/.test(l)) return `All ${l.slice(0, -1)}ies`; // i18n-ignore
  return `All ${l}s`;
}

import type { ReactNode } from "react";
import { Check, X } from "lucide-react";
import type { EligibilityCheck } from "@shared/campaign";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { formatInt, t, tServer } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Whole-đồng amount input. Shows thousands separators; the value is an integer or null. */
export function MoneyInput({
  id,
  value,
  onChange,
  disabled,
  placeholder = "0",
  required,
}: {
  id?: string;
  value: number | null;
  onChange: (v: number | null) => void;
  disabled?: boolean;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <div className="relative">
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        className="num pr-7"
        value={value === null ? "" : formatInt(value)}
        onChange={(e) => {
          const digits = e.target.value.replace(/[^\d]/g, "");
          const n = digits ? Number(digits) : null;
          onChange(n !== null && Number.isSafeInteger(n) ? n : null);
        }}
        disabled={disabled}
        placeholder={placeholder}
        required={required}
      />
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">₫</span>
    </div>
  );
}

/** A labelled on/off setting with an explanation. */
export function ToggleRow({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
  disabled,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <label htmlFor={id} className="min-w-0 text-sm">
        <span className="font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} className="mt-0.5" />
    </div>
  );
}

/** Multi-select as a row of checkboxes. An empty selection means "any". */
export function CheckGroup<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: readonly { value: T; label: string }[];
  value: readonly T[];
  onChange: (v: T[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {options.map((o) => (
        <label key={o.value} className="flex items-center gap-1.5 text-sm">
          <Checkbox
            checked={value.includes(o.value)}
            disabled={disabled}
            onCheckedChange={(c) => onChange(c ? [...value, o.value] : value.filter((x) => x !== o.value))}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}

/** Pass/fail list of eligibility checks as returned by the API. */
export function EligibilityChecklist({ checks, className }: { checks: EligibilityCheck[]; className?: string }) {
  return (
    <ul className={cn("divide-y divide-border rounded-md border border-border bg-surface", className)}>
      {checks.map((c) => (
        <li key={c.key} className="flex items-start gap-2.5 px-3 py-2 text-sm">
          <span
            className={cn(
              "mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full",
              c.passed ? "bg-success-50 text-success" : "bg-danger-50 text-danger",
            )}
            aria-label={c.passed ? t("Passed") : t("Failed")}
          >
            {c.passed ? <Check className="size-3" /> : <X className="size-3" />}
          </span>
          <span className="min-w-0">
            <span className={cn(!c.passed && "font-medium text-danger")}>{tServer(c.label)}</span>
            {c.detail && <span className="block text-xs text-muted-foreground">{tServer(c.detail)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Reads failed checks from a 422 business-rule error (details is the list of failed checks). */
export function checksFromDetails(details: unknown): EligibilityCheck[] {
  if (!Array.isArray(details)) return [];
  return details.filter((d): d is EligibilityCheck => !!d && typeof d === "object" && "key" in d && "label" in d && "passed" in d);
}

import { useState } from "react";
import { X } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ChipInputProps {
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  /** Transform each entry before adding (e.g. ensure a leading #). */
  normalize?: (s: string) => string | null;
  id?: string;
  disabled?: boolean;
  className?: string;
  max?: number;
}

/** Tag input: Enter or comma adds, Backspace removes the last chip. */
export function ChipInput({ value, onChange, placeholder = t("Type and press Enter"), normalize, id, disabled, className, max = 30 }: ChipInputProps) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const parts = raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const p of parts) {
      const v = normalize ? normalize(p) : p;
      if (v && !next.includes(v) && next.length < max) next.push(v);
    }
    onChange(next);
    setText("");
  };
  return (
    <div
      className={cn(
        "flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-input bg-surface px-1.5 py-1 focus-within:border-cherry focus-within:ring-2 focus-within:ring-cherry/15",
        disabled && "opacity-60",
        className,
      )}
    >
      {value.map((chip) => (
        <span key={chip} className="inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-xs">
          {chip}
          {!disabled && (
            <button type="button" aria-label={t("Remove {item}", { item: chip })} className="text-muted-foreground hover:text-danger" onClick={() => onChange(value.filter((c) => c !== chip))}>
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
      <input
        id={id}
        disabled={disabled}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === ",") && text.trim()) {
            e.preventDefault();
            add(text);
          } else if (e.key === "Backspace" && !text && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => text.trim() && add(text)}
        placeholder={value.length ? "" : placeholder}
        className="min-w-24 flex-1 bg-transparent px-1 text-[13px] outline-none placeholder:text-subtle"
      />
    </div>
  );
}

export function normalizeHashtag(s: string): string | null {
  const clean = s.replace(/\s+/g, "").replace(/^#*/, "");
  return clean ? `#${clean}` : null;
}

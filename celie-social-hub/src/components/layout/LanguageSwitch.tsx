import { Check, Languages } from "lucide-react";
import { getLocale, LOCALES, setLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { DropdownMenuItem, DropdownMenuLabel } from "@/components/ui/dropdown-menu";

/** Language items for the account menu. Choosing one reloads the page in that language. */
export function LanguageMenuItems() {
  const current = getLocale();
  return (
    <>
      <DropdownMenuLabel className="flex items-center gap-1.5">
        <Languages className="size-3.5" aria-hidden /> {t("Language")}
      </DropdownMenuLabel>
      {LOCALES.map((l) => (
        <DropdownMenuItem key={l.value} lang={l.value} onSelect={() => setLocale(l.value)} aria-checked={current === l.value} role="menuitemradio">
          <Check className={cn(current === l.value ? "opacity-100" : "opacity-0")} aria-hidden />
          {l.label}
        </DropdownMenuItem>
      ))}
    </>
  );
}

/** Compact "Tiếng Việt · English" switch for pages without the account menu (sign-in). */
export function LanguageToggle({ className }: { className?: string }) {
  const current = getLocale();
  return (
    <div role="group" aria-label={t("Language")} className={cn("flex items-center gap-1 text-xs text-muted-foreground", className)}>
      <Languages className="size-3.5" aria-hidden />
      {LOCALES.map((l, i) => (
        <span key={l.value} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden>·</span>}
          <button
            type="button"
            lang={l.value}
            aria-pressed={current === l.value}
            onClick={() => setLocale(l.value)}
            className={cn("rounded-sm px-1 py-0.5 hover:text-foreground", current === l.value && "font-medium text-foreground underline underline-offset-4")}
          >
            {l.label}
          </button>
        </span>
      ))}
    </div>
  );
}

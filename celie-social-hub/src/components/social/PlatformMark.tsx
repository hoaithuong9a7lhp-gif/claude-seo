import { HUMAN_ONLY_PLATFORMS, type Platform } from "@shared/constants";
import { PLATFORM_LABELS } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const MONOGRAM: Record<Platform, string> = {
  facebook_page: "Fb",
  instagram_business: "Ig",
  facebook_personal: "Fb",
  instagram_personal: "Ig",
  tiktok: "Tt",
  threads: "Th",
  zalo_oa: "Za",
  youtube: "Yt",
  other: "··",
};

export function platformLabel(p: string | null | undefined): string {
  return (p && PLATFORM_LABELS[p as Platform]) || p || "";
}

export function isHumanOnly(p: string | null | undefined): boolean {
  return !!p && (HUMAN_ONLY_PLATFORMS as readonly string[]).includes(p);
}

/**
 * Typographic platform mark (no third-party logos): a small monogram tile. Personal profiles get
 * a dashed outline to signal "human-operated only".
 */
export function PlatformMark({ platform, className }: { platform: string; className?: string }) {
  const personal = isHumanOnly(platform);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-sm border text-[11px] font-semibold tracking-tight",
        personal ? "border-dashed border-border-strong bg-transparent text-muted-foreground" : "border-espresso/15 bg-cream-dark text-espresso",
        className,
      )}
    >
      {MONOGRAM[platform as Platform] ?? "··"}
    </span>
  );
}

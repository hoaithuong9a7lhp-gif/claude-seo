import { useNavigate } from "react-router-dom";
import { KeyRound, LogOut, Menu } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useIntegrationStatus, type IntegrationInfo } from "@/lib/integrations";
import { t, tServer } from "@/lib/i18n";
import { initials } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Hint } from "@/components/ui/tooltip";
import { ModeBadge } from "@/components/data/ModeBadge";
import { LanguageMenuItems } from "./LanguageSwitch";

function describe(name: string, info: IntegrationInfo | undefined): string {
  if (!info) return t("{name}: unknown", { name });
  const mode = info.mode === "live" ? t("live") : info.mode === "mock" ? t("mock (offline)") : t("not configured");
  return `${name}: ${mode}${info.provider ? ` · ${info.provider}` : ""}${info.model ? ` · ${info.model}` : ""}${info.detail ? ` — ${tServer(info.detail)}` : ""}`;
}

export function IntegrationPills() {
  const { data } = useIntegrationStatus();
  if (!data) return null;
  const items: [string, string, IntegrationInfo][] = [
    ["Meta", "Meta Graph API", data.meta],
    ["AI", t("AI captions"), data.ai],
    ["R2", t("Media storage"), data.storage],
    [t("Queue"), t("Publishing queue"), data.queue],
  ];
  return (
    <div className="hidden items-center gap-1.5 lg:flex" aria-label={t("Integration status")}>
      {items.map(([short, long, info]) =>
        info ? (
          <Hint key={short} label={describe(long, info)}>
            <span tabIndex={0}>
              <ModeBadge mode={info.mode} label={short} />
            </span>
          </Hint>
        ) : null,
      )}
    </div>
  );
}

export function Topbar({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const { me, logout } = useAuth();
  const navigate = useNavigate();
  const env = me?.environment ?? "production";
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-[2px] md:px-6">
      <Button variant="ghost" size="icon" className="md:hidden" onClick={onOpenMobileNav} aria-label={t("Open navigation")}>
        <Menu />
      </Button>
      <span className="display text-xl italic text-cherry md:hidden">Celie</span>
      {env !== "production" && (
        <span className="hidden items-center gap-1.5 rounded-sm border border-dashed border-ochre/50 px-2 py-0.5 text-[11px] font-medium text-warning sm:inline-flex">
          {env === "development" ? t("Development") : env === "staging" ? t("Staging") : env} · {t("demo data")}
        </span>
      )}
      <div className="ml-auto flex items-center gap-3">
        <IntegrationPills />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex items-center gap-2 rounded-sm py-1 pl-1 pr-2 hover:bg-accent" aria-label={t("Account menu")}>
              <span className="flex size-7 items-center justify-center rounded-full bg-espresso text-[11px] font-semibold text-cream">{initials(me?.user.display_name)}</span>
              <span className="hidden text-left leading-tight sm:block">
                <span className="block text-[12.5px] font-medium">{me?.user.display_name}</span>
                <span className="block text-[11px] text-muted-foreground">{me?.user.role_name ? tServer(me.user.role_name) : null}</span>
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>{me?.user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <LanguageMenuItems />
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate("/change-password")}>
              <KeyRound /> {t("Change password")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={async () => {
                await logout();
                navigate("/login", { replace: true });
              }}
            >
              <LogOut /> {t("Sign out")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

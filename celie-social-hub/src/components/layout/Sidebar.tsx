import { NavLink, useLocation } from "react-router-dom";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Hint } from "@/components/ui/tooltip";
import { NAV, type NavItem } from "./nav";

function isActive(item: NavItem, pathname: string): boolean {
  if (item.to === "/") return pathname === "/";
  if (item.matchPrefix) return pathname === item.matchPrefix || pathname.startsWith(`${item.matchPrefix}/`);
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

export function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className={cn("flex items-baseline gap-2", collapsed && "justify-center")}>
      <span className="display text-[26px] font-medium italic leading-none text-cherry">{collapsed ? "C" : "Celie"}</span>
      {!collapsed && <span className="eyebrow text-[9.5px] text-espresso/70">Social Hub</span>}
    </div>
  );
}

export function SidebarNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { can } = useAuth();
  const { pathname } = useLocation();
  return (
    <nav aria-label={t("Main")} className="flex flex-col gap-4">
      {NAV.map((group) => {
        const items = group.items.filter((i) => can(i.permission));
        if (!items.length) return null;
        return (
          <div key={group.label}>
            {collapsed ? <div className="mx-auto mb-1 h-px w-6 bg-espresso/15" /> : <div className="eyebrow mb-1 px-2.5 text-[9.5px] text-espresso/55">{group.label}</div>}
            <ul className="flex flex-col gap-px">
              {items.map((item) => {
                const active = isActive(item, pathname);
                const link = (
                  <NavLink
                    to={item.to}
                    end={item.to === "/"}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-[13px] text-espresso/80 transition-colors hover:bg-cream-dark hover:text-espresso",
                      active && "bg-cream-dark font-medium text-cherry before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:bg-cherry",
                      collapsed && "justify-center px-0",
                    )}
                  >
                    <item.icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                    {collapsed && <span className="sr-only">{item.label}</span>}
                  </NavLink>
                );
                return <li key={item.to}>{collapsed ? <Hint label={item.label} side="right">{link}</Hint> : link}</li>;
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { me } = useAuth();
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-espresso/10 bg-sidebar md:flex",
        collapsed ? "w-14" : "w-60",
      )}
    >
      <div className={cn("flex h-14 items-center border-b border-espresso/10", collapsed ? "justify-center" : "px-4")}>
        <Brand collapsed={collapsed} />
      </div>
      <div className={cn("flex-1 overflow-y-auto py-4 scrollbar-thin", collapsed ? "px-1.5" : "px-2")}>
        <SidebarNav collapsed={collapsed} />
      </div>
      <div className={cn("border-t border-espresso/10 p-2", collapsed && "flex justify-center")}>
        {!collapsed && me?.branch && <div className="mb-1 px-2 text-[11px] text-espresso/60">{me.branch.name}</div>}
        {!collapsed && !me?.branch && <div className="mb-1 px-2 text-[11px] text-espresso/60">{t("All branches")}</div>}
        <button
          type="button"
          onClick={onToggle}
          className="flex h-7 w-full items-center gap-2 rounded-sm px-2 text-xs text-espresso/70 hover:bg-cream-dark hover:text-espresso"
          aria-label={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
        >
          {collapsed ? <PanelLeftOpen className="mx-auto size-4" /> : <PanelLeftClose className="size-4" />}
          {!collapsed && t("Collapse")}
        </button>
      </div>
    </aside>
  );
}

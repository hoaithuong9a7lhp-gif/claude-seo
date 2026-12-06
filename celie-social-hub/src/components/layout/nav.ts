import type { LucideIcon } from "lucide-react";
import {
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Contact,
  Globe,
  HandCoins,
  Images,
  LayoutDashboard,
  ListChecks,
  Megaphone,
  MessagesSquare,
  ScrollText,
  Settings,
  Share2,
  Sparkles,
  Star,
  UserCog,
} from "lucide-react";
import type { Permission } from "@shared/permissions";
import { t } from "@/lib/i18n";

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  permission: Permission;
  /** Match nested routes (e.g. /content/:id). */
  matchPrefix?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Labels are translated when the module loads; changing language reloads the page. */
export const NAV: NavGroup[] = [
  {
    label: t("Overview"),
    items: [
      { label: t("Dashboard"), to: "/", icon: LayoutDashboard, permission: "dashboard:view" },
      { label: t("Analytics"), to: "/analytics", icon: ChartColumn, permission: "analytics:read" },
    ],
  },
  {
    label: t("Social"),
    items: [
      { label: t("Social Profiles"), to: "/social-profiles", icon: Share2, permission: "profiles:read" },
      { label: t("Content Studio"), to: "/content", icon: Sparkles, permission: "content:read", matchPrefix: "/content" },
      { label: t("Media Library"), to: "/media", icon: Images, permission: "media:read" },
      { label: t("Content Calendar"), to: "/calendar", icon: CalendarDays, permission: "calendar:read" },
      { label: t("Community"), to: "/community", icon: MessagesSquare, permission: "community:read" },
    ],
  },
  {
    label: t("Customers"),
    items: [
      { label: t("Local CRM"), to: "/customers/local", icon: Contact, permission: "customers:read" },
      { label: t("International CRM"), to: "/customers/international", icon: Globe, permission: "customers:read" },
      { label: t("Creators"), to: "/creators", icon: Star, permission: "creators:read" },
      { label: t("Campaigns"), to: "/campaigns", icon: Megaphone, permission: "campaigns:read", matchPrefix: "/campaigns" },
      { label: t("Cashback"), to: "/cashback", icon: HandCoins, permission: "cashback:read" },
      { label: t("Bookings"), to: "/bookings", icon: CalendarCheck, permission: "bookings:read" },
    ],
  },
  {
    label: t("Operations"),
    items: [{ label: t("Daily Tasks"), to: "/tasks", icon: ListChecks, permission: "tasks:read" }],
  },
  {
    label: t("Admin"),
    items: [
      { label: t("Users & Roles"), to: "/users", icon: UserCog, permission: "users:manage" },
      { label: t("Audit Logs"), to: "/audit-logs", icon: ScrollText, permission: "audit:read" },
      { label: t("Settings"), to: "/settings", icon: Settings, permission: "settings:read" },
    ],
  },
];

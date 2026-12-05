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

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", to: "/", icon: LayoutDashboard, permission: "dashboard:view" },
      { label: "Analytics", to: "/analytics", icon: ChartColumn, permission: "analytics:read" },
    ],
  },
  {
    label: "Social",
    items: [
      { label: "Social Profiles", to: "/social-profiles", icon: Share2, permission: "profiles:read" },
      { label: "Content Studio", to: "/content", icon: Sparkles, permission: "content:read", matchPrefix: "/content" },
      { label: "Media Library", to: "/media", icon: Images, permission: "media:read" },
      { label: "Content Calendar", to: "/calendar", icon: CalendarDays, permission: "calendar:read" },
      { label: "Community", to: "/community", icon: MessagesSquare, permission: "community:read" },
    ],
  },
  {
    label: "Customers",
    items: [
      { label: "Local CRM", to: "/customers/local", icon: Contact, permission: "customers:read" },
      { label: "International CRM", to: "/customers/international", icon: Globe, permission: "customers:read" },
      { label: "Creators", to: "/creators", icon: Star, permission: "creators:read" },
      { label: "Campaigns", to: "/campaigns", icon: Megaphone, permission: "campaigns:read", matchPrefix: "/campaigns" },
      { label: "Cashback", to: "/cashback", icon: HandCoins, permission: "cashback:read" },
      { label: "Bookings", to: "/bookings", icon: CalendarCheck, permission: "bookings:read" },
    ],
  },
  {
    label: "Operations",
    items: [{ label: "Daily Tasks", to: "/tasks", icon: ListChecks, permission: "tasks:read" }],
  },
  {
    label: "Admin",
    items: [
      { label: "Users & Roles", to: "/users", icon: UserCog, permission: "users:manage" },
      { label: "Audit Logs", to: "/audit-logs", icon: ScrollText, permission: "audit:read" },
      { label: "Settings", to: "/settings", icon: Settings, permission: "settings:read" },
    ],
  },
];

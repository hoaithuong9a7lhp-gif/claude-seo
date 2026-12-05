/**
 * Permission catalog and system-role matrix.
 * System roles always resolve from this file (never from the DB) so they cannot drift.
 */

export const PERMISSIONS = {
  "dashboard:view": "View the dashboard",
  "profiles:read": "View social profiles",
  "profiles:write": "Create and edit social profiles",
  "profiles:connect": "Connect profiles through official OAuth",
  "content:read": "View content",
  "content:write": "Create and edit content drafts, use the AI studio",
  "content:approve": "Approve content or request changes",
  "content:publish": "Schedule and publish approved content",
  "media:read": "View media library",
  "media:write": "Upload, edit and delete media",
  "calendar:read": "View content calendar",
  "calendar:write": "Create and edit calendar events",
  "community:read": "View community inbox",
  "community:reply": "Reply to inquiries and manage threads",
  "customers:read": "View customer records (masked contact details)",
  "customers:write": "Create and edit customer records, record consent",
  "customers:pii": "Reveal full contact details",
  "customers:export": "Export customer data to CSV",
  "customers:delete": "Erase customer records",
  "creators:read": "View creators and collaborations",
  "creators:write": "Create and edit creators and collaborations",
  "creators:review": "Approve or reject creator applications",
  "tasks:read": "View daily tasks",
  "tasks:write": "Update own tasks and add tasks",
  "tasks:manage": "Configure task templates and generate plans",
  "campaigns:read": "View campaigns and enrollments",
  "campaigns:write": "Create campaigns and enroll customers",
  "campaigns:verify": "Verify services and creator deliverables",
  "cashback:read": "View cashback payouts",
  "cashback:approve": "Approve or reject cashback",
  "cashback:pay": "Mark cashback as paid",
  "bookings:read": "View bookings",
  "bookings:write": "Create and edit bookings and the service menu",
  "analytics:read": "View analytics",
  "users:manage": "Manage users and roles",
  "audit:read": "View audit logs",
  "settings:read": "View system settings",
  "settings:write": "Change system settings and branches",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const PERMISSION_GROUPS: { label: string; prefix: string }[] = [
  { label: "Dashboard", prefix: "dashboard" },
  { label: "Social profiles", prefix: "profiles" },
  { label: "Content", prefix: "content" },
  { label: "Media", prefix: "media" },
  { label: "Calendar", prefix: "calendar" },
  { label: "Community", prefix: "community" },
  { label: "Customers", prefix: "customers" },
  { label: "Creators", prefix: "creators" },
  { label: "Tasks", prefix: "tasks" },
  { label: "Campaigns", prefix: "campaigns" },
  { label: "Cashback", prefix: "cashback" },
  { label: "Bookings", prefix: "bookings" },
  { label: "Analytics", prefix: "analytics" },
  { label: "Users", prefix: "users" },
  { label: "Audit", prefix: "audit" },
  { label: "Settings", prefix: "settings" },
];

const without = (...excluded: Permission[]) => ALL_PERMISSIONS.filter((p) => !excluded.includes(p));

export const SYSTEM_ROLE_PERMISSIONS: Record<string, Permission[]> = {
  owner: [...ALL_PERMISSIONS],
  admin: [...ALL_PERMISSIONS],
  marketing_manager: without("users:manage", "settings:write", "cashback:pay", "customers:delete", "audit:read"),
  content_creator: [
    "dashboard:view",
    "profiles:read",
    "content:read",
    "content:write",
    "media:read",
    "media:write",
    "calendar:read",
    "calendar:write",
    "community:read",
    "creators:read",
    "campaigns:read",
    "tasks:read",
    "tasks:write",
    "analytics:read",
  ],
  community_operator: [
    "dashboard:view",
    "profiles:read",
    "content:read",
    "media:read",
    "calendar:read",
    "community:read",
    "community:reply",
    "customers:read",
    "customers:write",
    "customers:pii",
    "creators:read",
    "creators:write",
    "campaigns:read",
    "campaigns:write",
    "cashback:read",
    "bookings:read",
    "bookings:write",
    "tasks:read",
    "tasks:write",
  ],
  finance: [
    "dashboard:view",
    "campaigns:read",
    "cashback:read",
    "cashback:pay",
    "customers:read",
    "bookings:read",
    "analytics:read",
    "tasks:read",
    "tasks:write",
  ],
  analyst: [
    "dashboard:view",
    "profiles:read",
    "content:read",
    "media:read",
    "calendar:read",
    "community:read",
    "customers:read",
    "creators:read",
    "campaigns:read",
    "cashback:read",
    "bookings:read",
    "tasks:read",
    "analytics:read",
  ],
};

export function isPermission(value: string): value is Permission {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, value);
}

export function resolveRolePermissions(role: { id: string; is_system: number | boolean; permissions: string | string[] }): Permission[] {
  if (role.is_system && SYSTEM_ROLE_PERMISSIONS[role.id]) return SYSTEM_ROLE_PERMISSIONS[role.id];
  const list = Array.isArray(role.permissions) ? role.permissions : safeParse(role.permissions);
  return list.filter(isPermission);
}

function safeParse(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

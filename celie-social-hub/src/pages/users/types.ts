export interface AdminUser {
  id: string;
  email: string;
  display_name: string;
  role_id: string;
  role_name: string;
  branch_id: string | null;
  branch_name: string | null;
  status: "active" | "disabled";
  must_change_password: number | boolean;
  last_login_at: string | null;
  locked_until: string | null;
  created_at: string;
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  is_system: boolean;
  user_count: number;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  district: string | null;
  city: string | null;
  status: "planned" | "active" | "closed";
  opening_date: string | null;
}

export interface PermissionCatalog {
  permissions: Record<string, string>;
  groups: { label: string; prefix: string }[];
  system_roles: Record<string, string[]>;
}

export function isLocked(u: Pick<AdminUser, "locked_until">): boolean {
  return !!u.locked_until && Date.parse(u.locked_until) > Date.now();
}

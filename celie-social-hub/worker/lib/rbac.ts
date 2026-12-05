/** Permission checks and branch scoping. */
import type { MiddlewareHandler } from "hono";
import type { Permission } from "../../shared/permissions";
import type { AppEnv, AuthUser } from "../env";
import { forbidden, notFound } from "./errors";

export function can(user: AuthUser | undefined, permission: Permission): boolean {
  return !!user && user.permissions.includes(permission);
}

export function requirePermission(...permissions: Permission[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get("user");
    const missing = permissions.filter((p) => !can(user, p));
    if (missing.length) throw forbidden(`Missing permission: ${missing.join(", ")}`);
    await next();
  };
}

export function assertCan(user: AuthUser, permission: Permission): void {
  if (!can(user, permission)) throw forbidden(`Missing permission: ${permission}`);
}

/** Records outside the user's branch are reported as missing (no existence leak). */
export function assertInScope<T extends { branch_id?: unknown }>(user: AuthUser, row: T | null, what = "Record"): T {
  if (!row) throw notFound(what);
  if (user.branch_id && row.branch_id && row.branch_id !== user.branch_id) throw notFound(what);
  return row;
}

/** Branch to stamp on new records: a branch-bound user always writes to their branch. */
export function branchForWrite(user: AuthUser, requested: string | null | undefined): string | null {
  if (user.branch_id) return user.branch_id;
  return requested ?? null;
}

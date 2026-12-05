/** Users & roles, branches, system settings and audit logs. */
import { Hono } from "hono";
import { z } from "zod";
import { ALL_PERMISSIONS, PERMISSION_GROUPS, PERMISSIONS, SYSTEM_ROLE_PERMISSIONS, isPermission, resolveRolePermissions } from "../../shared/permissions";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { hashPassword } from "../lib/crypto";
import { csvResponse, toCsv } from "../lib/csv";
import { Where, all, first, insert, paginate, parsePaging, parseSort, run, update } from "../lib/db";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { newId, newTemporaryPassword } from "../lib/ids";
import { requirePermission } from "../lib/rbac";
import { revokeUserSessions } from "../lib/session";
import { nowIso } from "../lib/time";
import { parseBody, parseWith, zIsoDate } from "../lib/validation";
import { SETTINGS_SCHEMAS, getAllSettings, getSetting, isSettingKey, putSetting } from "../domain/settings";
import { encryptionStatus, reencryptBatch, reindexBatch } from "../domain/keys";

export const adminRoutes = new Hono<AppEnv>();

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

const USER_COLUMNS = `u.id, u.email, u.display_name, u.role_id, r.name AS role_name, u.branch_id, b.name AS branch_name, u.status,
  u.must_change_password, u.last_login_at, u.locked_until, u.created_at, u.updated_at`;
const USER_FROM = `users u JOIN roles r ON r.id = u.role_id LEFT JOIN branches b ON b.id = u.branch_id`;

adminRoutes.get("/users", requirePermission("users:manage"), async (c) => {
  const q = c.req.query();
  const where = new Where().eq("u.status", q.status).eq("u.role_id", q.role_id).search(["u.email", "u.display_name"], q.q);
  const result = await paginate(c.env.DB, {
    select: USER_COLUMNS,
    from: USER_FROM,
    where,
    orderBy: parseSort(q, { display_name: "u.display_name", email: "u.email", last_login_at: "u.last_login_at", created_at: "u.created_at" }, "u.display_name ASC"),
    paging: parsePaging(q, 50),
  });
  return c.json(result);
});

adminRoutes.get("/users/options", async (c) => {
  // Minimal list for assignee pickers (any signed-in user).
  const rows = await all(c.env.DB, `SELECT id, display_name, role_id FROM users WHERE status = 'active' ORDER BY display_name`);
  return c.json({ data: rows });
});

const userCreateSchema = z.object({
  email: z.string().trim().email().max(200),
  display_name: z.string().trim().min(1).max(120),
  role_id: z.string().min(1).max(64),
  branch_id: z.string().max(64).nullable().optional(),
});

async function assertRoleAssignable(c: import("hono").Context<AppEnv>, roleId: string) {
  const role = await first<{ id: string }>(c.env.DB, `SELECT id FROM roles WHERE id = ?`, [roleId]);
  if (!role) throw badRequest("Unknown role");
  if (roleId === "owner" && c.get("user").role_id !== "owner") throw forbidden("Only an owner can grant the owner role");
}

adminRoutes.post("/users", requirePermission("users:manage"), async (c) => {
  const body = await parseBody(c, userCreateSchema);
  await assertRoleAssignable(c, body.role_id);
  const exists = await first(c.env.DB, `SELECT id FROM users WHERE email = ?`, [body.email.toLowerCase()]);
  if (exists) throw conflict("A user with this email already exists");
  const temporaryPassword = newTemporaryPassword();
  const id = newId("usr");
  const now = nowIso();
  await insert(c.env.DB, "users", {
    id,
    email: body.email.toLowerCase(),
    display_name: body.display_name,
    password_hash: await hashPassword(temporaryPassword),
    role_id: body.role_id,
    branch_id: body.branch_id ?? null,
    status: "active",
    must_change_password: 1,
    created_at: now,
    updated_at: now,
  });
  await audit(c, { action: "user.created", entity_type: "user", entity_id: id, metadata: { role_id: body.role_id } });
  const user = await first(c.env.DB, `SELECT ${USER_COLUMNS} FROM ${USER_FROM} WHERE u.id = ?`, [id]);
  return c.json({ data: { user, temporary_password: temporaryPassword } }, 201);
});

adminRoutes.get("/users/:id", requirePermission("users:manage"), async (c) => {
  const user = await first(c.env.DB, `SELECT ${USER_COLUMNS} FROM ${USER_FROM} WHERE u.id = ?`, [c.req.param("id")]);
  if (!user) throw notFound("User");
  return c.json({ data: user });
});

adminRoutes.patch("/users/:id", requirePermission("users:manage"), async (c) => {
  const id = c.req.param("id");
  const me = c.get("user");
  const body = await parseBody(
    c,
    z.object({
      display_name: z.string().trim().min(1).max(120).optional(),
      role_id: z.string().max(64).optional(),
      branch_id: z.string().max(64).nullable().optional(),
      status: z.enum(["active", "disabled"]).optional(),
      unlock: z.boolean().optional(),
    }),
  );
  const before = await first<Record<string, unknown>>(c.env.DB, `SELECT * FROM users WHERE id = ?`, [id]);
  if (!before) throw notFound("User");
  if (before.role_id === "owner" && me.role_id !== "owner") throw forbidden("Only an owner can modify an owner account");
  if (body.role_id) await assertRoleAssignable(c, body.role_id);
  if (id === me.id && (body.status === "disabled" || (body.role_id && body.role_id !== before.role_id))) {
    throw badRequest("You cannot disable yourself or change your own role");
  }
  if (before.role_id === "owner" && (body.status === "disabled" || (body.role_id && body.role_id !== "owner"))) {
    const owners = await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM users WHERE role_id = 'owner' AND status = 'active'`);
    if ((owners?.n ?? 0) <= 1) throw badRequest("At least one active owner must remain");
  }
  const patch: Record<string, unknown> = {
    display_name: body.display_name,
    role_id: body.role_id,
    branch_id: body.branch_id,
    status: body.status,
  };
  if (body.unlock) Object.assign(patch, { locked_until: null, failed_login_count: 0 });
  const fields = changedFields(before, patch);
  await update(c.env.DB, "users", id, { ...patch, updated_at: nowIso() });
  if (body.status === "disabled" || (body.role_id && body.role_id !== before.role_id)) await revokeUserSessions(c.env, id);
  await audit(c, { action: "user.updated", entity_type: "user", entity_id: id, metadata: { fields, role_id: body.role_id, status: body.status } });
  return c.json({ data: await first(c.env.DB, `SELECT ${USER_COLUMNS} FROM ${USER_FROM} WHERE u.id = ?`, [id]) });
});

adminRoutes.post("/users/:id/reset-password", requirePermission("users:manage"), async (c) => {
  const id = c.req.param("id");
  const target = await first<{ role_id: string }>(c.env.DB, `SELECT role_id FROM users WHERE id = ?`, [id]);
  if (!target) throw notFound("User");
  if (target.role_id === "owner" && c.get("user").role_id !== "owner") throw forbidden("Only an owner can reset an owner's password");
  const temporaryPassword = newTemporaryPassword();
  await update(c.env.DB, "users", id, {
    password_hash: await hashPassword(temporaryPassword),
    must_change_password: 1,
    failed_login_count: 0,
    locked_until: null,
    updated_at: nowIso(),
  });
  await revokeUserSessions(c.env, id);
  await audit(c, { action: "user.password_reset", entity_type: "user", entity_id: id });
  return c.json({ data: { temporary_password: temporaryPassword } });
});

// ---------------------------------------------------------------------------
// Roles & permissions
// ---------------------------------------------------------------------------

adminRoutes.get("/permissions", requirePermission("users:manage"), (c) =>
  c.json({ data: { permissions: PERMISSIONS, groups: PERMISSION_GROUPS, system_roles: SYSTEM_ROLE_PERMISSIONS } }),
);

adminRoutes.get("/roles", async (c) => {
  const rows = await all<{ id: string; name: string; description: string | null; permissions: string; is_system: number; user_count: number }>(
    c.env.DB,
    `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS user_count FROM roles r ORDER BY r.is_system DESC, r.name`,
  );
  return c.json({ data: rows.map((r) => ({ ...r, is_system: r.is_system === 1, permissions: resolveRolePermissions(r) })) });
});

const roleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional(),
  permissions: z.array(z.string()).max(ALL_PERMISSIONS.length),
});

function validPermissions(list: string[]): string[] {
  const invalid = list.filter((p) => !isPermission(p));
  if (invalid.length) throw badRequest("Unknown permissions", invalid);
  return [...new Set(list)];
}

adminRoutes.post("/roles", requirePermission("users:manage"), async (c) => {
  const body = await parseBody(c, roleSchema);
  const id = `role_${body.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40)}`;
  if (await first(c.env.DB, `SELECT id FROM roles WHERE id = ? OR name = ?`, [id, body.name])) throw conflict("A role with this name already exists");
  const now = nowIso();
  await insert(c.env.DB, "roles", { id, name: body.name, description: body.description ?? null, permissions: validPermissions(body.permissions), is_system: 0, created_at: now, updated_at: now });
  await audit(c, { action: "role.created", entity_type: "role", entity_id: id, metadata: { permissions: body.permissions.length } });
  return c.json({ data: { id } }, 201);
});

adminRoutes.patch("/roles/:id", requirePermission("users:manage"), async (c) => {
  const id = c.req.param("id");
  const role = await first<{ is_system: number }>(c.env.DB, `SELECT is_system FROM roles WHERE id = ?`, [id]);
  if (!role) throw notFound("Role");
  if (role.is_system) throw badRequest("System roles are defined in code and cannot be edited. Create a custom role instead.");
  const body = await parseBody(c, roleSchema.partial());
  await update(c.env.DB, "roles", id, {
    name: body.name,
    description: body.description,
    permissions: body.permissions ? validPermissions(body.permissions) : undefined,
    updated_at: nowIso(),
  });
  await audit(c, { action: "role.updated", entity_type: "role", entity_id: id, metadata: { fields: Object.keys(body) } });
  return c.json({ data: { id } });
});

adminRoutes.delete("/roles/:id", requirePermission("users:manage"), async (c) => {
  const id = c.req.param("id");
  const role = await first<{ is_system: number }>(c.env.DB, `SELECT is_system FROM roles WHERE id = ?`, [id]);
  if (!role) throw notFound("Role");
  if (role.is_system) throw badRequest("System roles cannot be deleted");
  const inUse = await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM users WHERE role_id = ?`, [id]);
  if ((inUse?.n ?? 0) > 0) throw conflict("Reassign users before deleting this role");
  await run(c.env.DB, `DELETE FROM roles WHERE id = ?`, [id]);
  await audit(c, { action: "role.deleted", entity_type: "role", entity_id: id });
  return c.json({ data: { ok: true } });
});

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

const branchSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_]+$/, "Use upper-case letters, digits and _"),
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().max(300).nullable().optional(),
  district: z.string().trim().max(80).nullable().optional(),
  city: z.string().trim().max(80).optional(),
  status: z.enum(["planned", "active", "closed"]).optional(),
  opening_date: zIsoDate.nullable().optional(),
});

adminRoutes.get("/branches", async (c) => {
  return c.json({ data: await all(c.env.DB, `SELECT * FROM branches ORDER BY name`) });
});

adminRoutes.post("/branches", requirePermission("settings:write"), async (c) => {
  const body = await parseBody(c, branchSchema);
  const id = newId("br");
  const now = nowIso();
  await insert(c.env.DB, "branches", { id, ...body, city: body.city ?? "Ho Chi Minh City", status: body.status ?? "planned", created_at: now, updated_at: now });
  await audit(c, { action: "branch.created", entity_type: "branch", entity_id: id });
  return c.json({ data: await first(c.env.DB, `SELECT * FROM branches WHERE id = ?`, [id]) }, 201);
});

adminRoutes.patch("/branches/:id", requirePermission("settings:write"), async (c) => {
  const id = c.req.param("id");
  if (!(await first(c.env.DB, `SELECT id FROM branches WHERE id = ?`, [id]))) throw notFound("Branch");
  const body = await parseBody(c, branchSchema.partial());
  await update(c.env.DB, "branches", id, { ...body, updated_at: nowIso() });
  await audit(c, { action: "branch.updated", entity_type: "branch", entity_id: id, metadata: { fields: Object.keys(body) } });
  return c.json({ data: await first(c.env.DB, `SELECT * FROM branches WHERE id = ?`, [id]) });
});

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

adminRoutes.get("/settings", requirePermission("settings:read"), async (c) => c.json({ data: await getAllSettings(c.env) }));

// Brand voice is needed by content creators who may not hold settings:read.
adminRoutes.get("/settings/brand_voice", async (c) => c.json({ data: await getSetting(c.env, "brand_voice") }));

adminRoutes.put("/settings/:key", requirePermission("settings:write"), async (c) => {
  const key = c.req.param("key");
  if (!isSettingKey(key)) throw notFound("Setting");
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  const current = await getSetting(c.env, key);
  const value = parseWith(SETTINGS_SCHEMAS[key], { ...current, ...(raw as object) });
  if (key === "approval" && (value as { duplicate_warn_threshold: number; duplicate_block_threshold: number }).duplicate_warn_threshold >= (value as { duplicate_block_threshold: number }).duplicate_block_threshold) {
    throw badRequest("The warning threshold must be lower than the blocking threshold");
  }
  await putSetting(c.env, key, value as never, c.get("user").id);
  await audit(c, { action: "settings.updated", entity_type: "setting", entity_id: key, metadata: { fields: Object.keys(raw as object) } });
  return c.json({ data: value });
});

// ---------------------------------------------------------------------------
// Audit logs
// ---------------------------------------------------------------------------

function auditWhere(q: Record<string, string>) {
  return new Where()
    .eq("actor_user_id", q.actor_user_id)
    .eq("entity_type", q.entity_type)
    .eq("entity_id", q.entity_id)
    .add(q.action ? "action LIKE ?" : "1 = 1", ...(q.action ? [`${q.action.replace(/[%_]/g, "")}%`] : []))
    .add(q.from ? "created_at >= ?" : "1 = 1", ...(q.from ? [new Date(q.from).toISOString()] : []))
    .add(q.to ? "created_at <= ?" : "1 = 1", ...(q.to ? [new Date(q.to.length === 10 ? `${q.to}T23:59:59.999Z` : q.to).toISOString()] : []))
    .search(["summary", "actor_email", "action"], q.q);
}

adminRoutes.get("/audit-logs", requirePermission("audit:read"), async (c) => {
  const q = c.req.query();
  const result = await paginate(c.env.DB, {
    select: "*",
    from: "audit_logs",
    where: auditWhere(q),
    orderBy: "created_at DESC",
    paging: parsePaging(q, 50),
  });
  return c.json({ ...result, data: result.data.map((r) => ({ ...r, metadata: r.metadata ? JSON.parse(String(r.metadata)) : null })) });
});

adminRoutes.get("/audit-logs/export.csv", requirePermission("audit:read"), async (c) => {
  const q = c.req.query();
  const where = auditWhere(q);
  const rows = await all<Record<string, string>>(c.env.DB, `SELECT * FROM audit_logs ${where.sql} ORDER BY created_at DESC LIMIT 20000`, where.params);
  await audit(c, { action: "audit.exported", entity_type: "audit_log", metadata: { rows: rows.length } });
  return csvResponse(
    `audit-logs-${nowIso().slice(0, 10)}.csv`,
    toCsv(
      [
        { header: "time", value: (r) => r.created_at },
        { header: "actor", value: (r) => r.actor_email },
        { header: "action", value: (r) => r.action },
        { header: "entity_type", value: (r) => r.entity_type },
        { header: "entity_id", value: (r) => r.entity_id },
        { header: "summary", value: (r) => r.summary },
        { header: "metadata", value: (r) => r.metadata },
        { header: "ip", value: (r) => r.ip },
      ],
      rows,
    ),
  );
});

// ---------------------------------------------------------------------------
// Key rotation (see docs/SECURITY.md#key-rotation)
// ---------------------------------------------------------------------------

const batchLimit = z.number().int().min(1).max(500).default(200);

adminRoutes.get("/system/encryption", requirePermission("settings:write"), async (c) => c.json({ data: await encryptionStatus(c.env) }));

adminRoutes.post("/system/encryption/reencrypt", requirePermission("settings:write"), async (c) => {
  const { limit } = await parseBody(c, z.object({ limit: batchLimit }));
  const result = await reencryptBatch(c.env, limit);
  await audit(c, { action: "system.reencrypted", entity_type: "system", summary: `Re-encrypted ${result.updated} value(s) with the current key`, metadata: result });
  return c.json({ data: result });
});

adminRoutes.post("/system/encryption/reindex", requirePermission("settings:write"), async (c) => {
  const body = await parseBody(c, z.object({ after_id: z.string().max(64).nullable().optional(), limit: batchLimit }));
  const result = await reindexBatch(c.env, body.after_id ?? null, body.limit);
  await audit(c, { action: "system.reindexed", entity_type: "system", summary: `Recomputed lookup hashes for ${result.processed} customer(s)`, metadata: result });
  return c.json({ data: result });
});

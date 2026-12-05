/** Opaque session tokens stored as SHA-256 hashes; sliding expiry. */
import type { Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { resolveRolePermissions } from "../../shared/permissions";
import type { AppEnv, AuthUser, Env } from "../env";
import { sha256Hex } from "./crypto";
import { first, run } from "./db";
import { randomToken } from "./ids";
import { addHours, nowIso } from "./time";

export const SESSION_COOKIE = "celie_session";

export function sessionTtlHours(env: Env): number {
  const n = Number(env.SESSION_TTL_HOURS ?? 12);
  return Number.isFinite(n) && n > 0 && n <= 24 * 30 ? n : 12;
}

export async function createSession(env: Env, userId: string, ip: string | null, userAgent: string | null): Promise<{ token: string; id: string; expiresAt: string }> {
  const token = randomToken(32);
  const id = await sha256Hex(token);
  const now = new Date();
  const expiresAt = addHours(now, sessionTtlHours(env)).toISOString();
  await run(
    env.DB,
    `INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, now.toISOString(), expiresAt, now.toISOString(), ip, userAgent?.slice(0, 300) ?? null],
  );
  return { token, id, expiresAt };
}

interface SessionRow {
  session_id: string;
  expires_at: string;
  last_seen_at: string;
  user_id: string;
  email: string;
  display_name: string;
  role_id: string;
  branch_id: string | null;
  status: string;
  must_change_password: number;
  role_name: string;
  role_is_system: number;
  role_permissions: string;
}

export async function loadSession(env: Env, token: string): Promise<AuthUser | null> {
  if (!token || token.length > 200) return null;
  const id = await sha256Hex(token);
  const row = await first<SessionRow>(
    env.DB,
    `SELECT s.id AS session_id, s.expires_at, s.last_seen_at, u.id AS user_id, u.email, u.display_name, u.role_id, u.branch_id,
            u.status, u.must_change_password, r.name AS role_name, r.is_system AS role_is_system, r.permissions AS role_permissions
       FROM sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
      WHERE s.id = ?`,
    [id],
  );
  if (!row) return null;
  const now = new Date();
  if (Date.parse(row.expires_at) <= now.getTime() || row.status !== "active") {
    await run(env.DB, `DELETE FROM sessions WHERE id = ?`, [id]);
    return null;
  }
  // Sliding expiry: refresh at most every 5 minutes to limit writes.
  if (now.getTime() - Date.parse(row.last_seen_at) > 5 * 60_000) {
    await run(env.DB, `UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?`, [
      now.toISOString(),
      addHours(now, sessionTtlHours(env)).toISOString(),
      id,
    ]);
  }
  return {
    id: row.user_id,
    email: row.email,
    display_name: row.display_name,
    role_id: row.role_id,
    role_name: row.role_name,
    branch_id: row.branch_id,
    must_change_password: row.must_change_password === 1,
    permissions: resolveRolePermissions({ id: row.role_id, is_system: row.role_is_system, permissions: row.role_permissions }),
    session_id: row.session_id,
  };
}

export async function revokeSession(env: Env, sessionId: string): Promise<void> {
  await run(env.DB, `DELETE FROM sessions WHERE id = ?`, [sessionId]);
}

export async function revokeUserSessions(env: Env, userId: string, exceptSessionId?: string): Promise<void> {
  if (exceptSessionId) await run(env.DB, `DELETE FROM sessions WHERE user_id = ? AND id <> ?`, [userId, exceptSessionId]);
  else await run(env.DB, `DELETE FROM sessions WHERE user_id = ?`, [userId]);
}

export async function purgeExpiredSessions(env: Env): Promise<number> {
  const res = await run(env.DB, `DELETE FROM sessions WHERE expires_at < ?`, [nowIso()]);
  return res.meta?.changes ?? 0;
}

function isHttps(c: Context<AppEnv>): boolean {
  return new URL(c.req.url).protocol === "https:";
}

export function setSessionCookie(c: Context<AppEnv>, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isHttps(c),
    sameSite: "Lax",
    path: "/",
    maxAge: Math.round(sessionTtlHours(c.env) * 3600),
  });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: isHttps(c) });
}

export function readSessionCookie(c: Context<AppEnv>): string | undefined {
  return getCookie(c, SESSION_COOKIE);
}

export function clientIp(c: Context): string | null {
  return c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}

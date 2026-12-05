/** Authentication: bootstrap, login, logout, me, change password. */
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { audit } from "../lib/audit";
import { hashPassword, passwordProblems, timingSafeEqual, verifyPassword } from "../lib/crypto";
import { first, insert, run } from "../lib/db";
import { HttpError, badRequest, conflict, unauthenticated } from "../lib/errors";
import { newId } from "../lib/ids";
import { clearSessionCookie, clientIp, createSession, revokeSession, revokeUserSessions, setSessionCookie, loadSession } from "../lib/session";
import { addHours, nowIso } from "../lib/time";
import { parseBody } from "../lib/validation";

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

// A valid hash used to equalise timing when the email does not exist.
const DUMMY_HASH = "pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export const authRoutes = new Hono<AppEnv>();

authRoutes.post("/bootstrap", async (c) => {
  const body = await parseBody(
    c,
    z.object({
      token: z.string().min(1),
      email: z.string().trim().email().max(200),
      password: z.string().min(1).max(200),
      display_name: z.string().trim().min(1).max(120),
    }),
  );
  const expected = c.env.BOOTSTRAP_TOKEN;
  if (!expected || expected.length < 16) throw new HttpError(503, "bootstrap_disabled", "Set BOOTSTRAP_TOKEN (16+ chars) to create the first owner account");
  if (!timingSafeEqual(body.token, expected)) throw new HttpError(403, "forbidden", "Invalid bootstrap token");
  const existing = await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM users`);
  if ((existing?.n ?? 0) > 0) throw conflict("Bootstrap is only available before the first account exists");
  const problems = passwordProblems(body.password, [body.email.split("@")[0], body.display_name]);
  if (problems.length) throw badRequest("Password does not meet the policy", problems);
  const now = nowIso();
  const id = newId("usr");
  await insert(c.env.DB, "users", {
    id,
    email: body.email.toLowerCase(),
    display_name: body.display_name,
    password_hash: await hashPassword(body.password),
    role_id: "owner",
    branch_id: null,
    status: "active",
    must_change_password: 0,
    created_at: now,
    updated_at: now,
  });
  c.set("user", { id, email: body.email, display_name: body.display_name, role_id: "owner", role_name: "Owner", branch_id: null, must_change_password: false, permissions: [], session_id: "" });
  await audit(c, { action: "auth.bootstrap", entity_type: "user", entity_id: id, summary: "First owner account created" });
  return c.json({ data: { id, email: body.email } }, 201);
});

interface LoginRow {
  id: string;
  email: string;
  password_hash: string;
  status: string;
  failed_login_count: number;
  locked_until: string | null;
}

authRoutes.post("/login", async (c) => {
  const body = await parseBody(c, z.object({ email: z.string().trim().max(200), password: z.string().max(200) }));
  const user = await first<LoginRow>(
    c.env.DB,
    `SELECT id, email, password_hash, status, failed_login_count, locked_until FROM users WHERE email = ?`,
    [body.email.toLowerCase()],
  );
  if (!user) {
    await verifyPassword(body.password, DUMMY_HASH);
    throw new HttpError(401, "invalid_credentials", "Email or password is incorrect");
  }
  const now = new Date();
  if (user.locked_until && Date.parse(user.locked_until) > now.getTime()) {
    throw new HttpError(429, "locked", `Too many failed attempts. Try again after ${new Date(user.locked_until).toISOString()}`);
  }
  const ok = await verifyPassword(body.password, user.password_hash);
  c.set("user", { id: user.id, email: user.email, display_name: "", role_id: "", role_name: "", branch_id: null, must_change_password: false, permissions: [], session_id: "" });
  if (!ok) {
    const failures = user.failed_login_count + 1;
    const lock = failures >= MAX_FAILED_LOGINS;
    await run(c.env.DB, `UPDATE users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?`, [
      lock ? 0 : failures,
      lock ? addHours(now, LOCK_MINUTES / 60).toISOString() : null,
      nowIso(),
      user.id,
    ]);
    await audit(c, { action: lock ? "auth.locked" : "auth.login_failed", entity_type: "user", entity_id: user.id, metadata: { failures } });
    throw new HttpError(401, "invalid_credentials", "Email or password is incorrect");
  }
  if (user.status !== "active") throw new HttpError(403, "account_disabled", "This account is disabled. Contact an administrator.");

  await run(c.env.DB, `UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?`, [nowIso(), nowIso(), user.id]);
  const session = await createSession(c.env, user.id, clientIp(c), c.req.header("user-agent") ?? null);
  setSessionCookie(c, session.token);
  const authUser = await loadSession(c.env, session.token);
  if (!authUser) throw unauthenticated();
  c.set("user", authUser);
  await audit(c, { action: "auth.login", entity_type: "user", entity_id: user.id });
  return c.json({ data: await mePayload(c) });
});

authRoutes.post("/logout", async (c) => {
  const user = c.get("user");
  await revokeSession(c.env, user.session_id);
  clearSessionCookie(c);
  await audit(c, { action: "auth.logout", entity_type: "user", entity_id: user.id });
  return c.json({ data: { ok: true } });
});

authRoutes.get("/me", async (c) => c.json({ data: await mePayload(c) }));

authRoutes.post("/change-password", async (c) => {
  const user = c.get("user");
  const body = await parseBody(c, z.object({ current_password: z.string().max(200), new_password: z.string().max(200) }));
  const row = await first<{ password_hash: string }>(c.env.DB, `SELECT password_hash FROM users WHERE id = ?`, [user.id]);
  if (!row || !(await verifyPassword(body.current_password, row.password_hash))) {
    throw new HttpError(400, "invalid_credentials", "Current password is incorrect");
  }
  if (body.current_password === body.new_password) throw badRequest("Choose a password different from the current one");
  const problems = passwordProblems(body.new_password, [user.email.split("@")[0], user.display_name]);
  if (problems.length) throw badRequest("Password does not meet the policy", problems);
  await run(c.env.DB, `UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?`, [
    await hashPassword(body.new_password),
    nowIso(),
    user.id,
  ]);
  await revokeUserSessions(c.env, user.id, user.session_id);
  await audit(c, { action: "auth.password_changed", entity_type: "user", entity_id: user.id });
  return c.json({ data: { ok: true } });
});

async function mePayload(c: import("hono").Context<AppEnv>) {
  const user = c.get("user");
  const branch = user.branch_id
    ? await first(c.env.DB, `SELECT id, code, name, status FROM branches WHERE id = ?`, [user.branch_id])
    : null;
  return {
    user: {
      id: user.id,
      email: user.email,
      display_name: user.display_name,
      role_id: user.role_id,
      role_name: user.role_name,
      branch_id: user.branch_id,
      must_change_password: user.must_change_password,
    },
    permissions: user.permissions,
    branch,
    environment: c.env.APP_ENV,
  };
}


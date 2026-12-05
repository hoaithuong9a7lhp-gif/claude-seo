import { beforeEach, describe, expect, it } from "vitest";
import { TestClient, clientAs, createTestContext, createUser, type TestContext } from "../helpers/app";

let t: TestContext;
beforeEach(() => {
  t = createTestContext();
});

describe("bootstrap", () => {
  it("creates the first owner once, with the bootstrap token", async () => {
    const c = new TestClient(t);
    const bad = await c.post("/api/auth/bootstrap", { token: "wrong-token-xxxxxxxx", email: "owner@celie.vn", password: "retro cherry lacquer 1956", display_name: "Owner" });
    expect(bad.status).toBe(403);
    const weak = await c.post("/api/auth/bootstrap", { token: "test-bootstrap-token-123456", email: "owner@celie.vn", password: "short", display_name: "Owner" });
    expect(weak.status).toBe(400);
    const ok = await c.post("/api/auth/bootstrap", { token: "test-bootstrap-token-123456", email: "owner@celie.vn", password: "retro cherry lacquer 1956", display_name: "Owner" });
    expect(ok.status).toBe(201);
    const again = await c.post("/api/auth/bootstrap", { token: "test-bootstrap-token-123456", email: "x@celie.vn", password: "retro cherry lacquer 1956", display_name: "X" });
    expect(again.status).toBe(409);
    const me = await c.login("owner@celie.vn", "retro cherry lacquer 1956");
    expect(me.data.user.role_id).toBe("owner");
  });

  it("is disabled without a configured token", async () => {
    t = createTestContext({ BOOTSTRAP_TOKEN: undefined });
    const r = await new TestClient(t).post("/api/auth/bootstrap", { token: "anything", email: "o@celie.vn", password: "retro cherry lacquer 1956", display_name: "O" });
    expect(r.status).toBe(503);
  });
});

describe("login and sessions", () => {
  it("logs in, sets an HttpOnly cookie, and stores only a hash of the token", async () => {
    const u = await createUser(t, { role_id: "community_operator" });
    const c = new TestClient(t);
    const res = await c.request("POST", "/api/auth/login", { email: u.email, password: u.password });
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const token = /celie_session=([^;]+)/.exec(cookie)![1];
    const stored = t.db.sqlite.prepare("SELECT id FROM sessions").all() as { id: string }[];
    expect(stored).toHaveLength(1);
    expect(stored[0].id).not.toBe(token);
    expect(stored[0].id).toMatch(/^[0-9a-f]{64}$/);
    const me = await c.get("/api/auth/me");
    expect(me.body.data.permissions).toContain("customers:write");
    expect(me.body.data.permissions).not.toContain("users:manage");
  });

  it("rejects wrong passwords with the same message as unknown emails", async () => {
    const u = await createUser(t, { role_id: "analyst" });
    const c = new TestClient(t);
    const wrong = await c.post("/api/auth/login", { email: u.email, password: "nope nope nope" });
    const unknown = await c.post("/api/auth/login", { email: "ghost@celie.vn", password: "nope nope nope" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it("locks the account after 5 failures", async () => {
    const u = await createUser(t, { role_id: "analyst" });
    const c = new TestClient(t);
    for (let i = 0; i < 5; i++) await c.post("/api/auth/login", { email: u.email, password: "bad password!!" });
    const locked = await c.post("/api/auth/login", { email: u.email, password: u.password });
    expect(locked.status).toBe(429);
    const audits = t.db.sqlite.prepare("SELECT action FROM audit_logs WHERE action = 'auth.locked'").all();
    expect(audits).toHaveLength(1);
  });

  it("logout revokes the session", async () => {
    const c = await clientAs(t, "analyst");
    expect((await c.get("/api/auth/me")).status).toBe(200);
    const saved = c.cookie;
    await c.post("/api/auth/logout");
    c.cookie = saved;
    expect((await c.get("/api/auth/me")).status).toBe(401);
  });

  it("expired sessions are rejected", async () => {
    const c = await clientAs(t, "analyst");
    t.db.sqlite.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    expect((await c.get("/api/auth/me")).status).toBe(401);
  });

  it("disabled users lose access immediately", async () => {
    const c = await clientAs(t, "analyst");
    t.db.sqlite.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").run((c as any).userId);
    expect((await c.get("/api/auth/me")).status).toBe(401);
  });

  it("forces a password change for temporary passwords", async () => {
    const u = await createUser(t, { role_id: "analyst", must_change_password: true });
    const c = new TestClient(t);
    await c.login(u.email, u.password);
    expect((await c.get("/api/users/options")).status).toBe(403);
    const changed = await c.post("/api/auth/change-password", { current_password: u.password, new_password: "a brand new passphrase 2027" });
    expect(changed.status).toBe(200);
    expect((await c.get("/api/users/options")).status).toBe(200);
  });
});

describe("request guards", () => {
  it("requires authentication", async () => {
    const r = await new TestClient(t).get("/api/auth/me");
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("unauthenticated");
  });

  it("rejects state-changing requests without the CSRF header", async () => {
    const u = await createUser(t, { role_id: "owner" });
    const c = new TestClient(t);
    await c.login(u.email, u.password);
    const res = await c.request("POST", "/api/roles", { name: "x", permissions: [] }, { "x-celie-client": "" });
    expect(res.status).toBe(403);
    const cross = await c.request("POST", "/api/roles", { name: "x", permissions: [] }, { origin: "https://evil.example" });
    expect(cross.status).toBe(403);
  });

  it("sets security headers", async () => {
    const res = await new TestClient(t).request("GET", "/api/health");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("users and roles", () => {
  it("enforces users:manage and returns a one-time temporary password", async () => {
    const operator = await clientAs(t, "community_operator");
    expect((await operator.post("/api/users", { email: "new@celie.vn", display_name: "New", role_id: "analyst" })).status).toBe(403);

    const admin = await clientAs(t, "admin");
    const created = await admin.post("/api/users", { email: "new@celie.vn", display_name: "New", role_id: "analyst" });
    expect(created.status).toBe(201);
    expect(created.body.data.temporary_password).toHaveLength(20);
    const row = t.db.sqlite.prepare("SELECT password_hash, must_change_password FROM users WHERE email = 'new@celie.vn'").get() as any;
    expect(row.password_hash).not.toContain(created.body.data.temporary_password);
    expect(row.must_change_password).toBe(1);

    // Only owners can grant owner
    expect((await admin.post("/api/users", { email: "boss@celie.vn", display_name: "Boss", role_id: "owner" })).status).toBe(403);
  });

  it("custom roles validate permissions; system roles are immutable", async () => {
    const owner = await clientAs(t, "owner");
    expect((await owner.post("/api/roles", { name: "Intern", permissions: ["content:read", "made:up"] })).status).toBe(400);
    const r = await owner.post("/api/roles", { name: "Intern", permissions: ["content:read", "dashboard:view"] });
    expect(r.status).toBe(201);
    expect((await owner.patch("/api/roles/owner", { name: "x" })).status).toBe(400);
    const roles = await owner.get("/api/roles");
    const intern = roles.body.data.find((x: any) => x.name === "Intern");
    expect(intern.permissions).toEqual(["content:read", "dashboard:view"]);
  });

  it("keeps at least one active owner", async () => {
    const owner = await clientAs(t, "owner");
    const other = await createUser(t, { role_id: "admin" });
    const owners = t.db.sqlite.prepare("SELECT id FROM users WHERE role_id = 'owner'").all() as any[];
    expect((await owner.patch(`/api/users/${owners[0].id}`, { status: "disabled" })).status).toBe(400);
    expect((await owner.patch(`/api/users/${other.id}`, { status: "disabled" })).status).toBe(200);
  });

  it("writes audit entries without personal data", async () => {
    const owner = await clientAs(t, "owner");
    await owner.post("/api/users", { email: "audited@celie.vn", display_name: "A", role_id: "analyst" });
    const logs = await owner.get("/api/audit-logs?action=user.");
    expect(logs.body.data[0].action).toBe("user.created");
    expect(JSON.stringify(logs.body.data)).not.toContain("audited@celie.vn");
    const csv = await owner.request("GET", "/api/audit-logs/export.csv");
    expect(csv.headers.get("content-type")).toContain("text/csv");
  });
});

describe("settings", () => {
  it("returns defaults and validates updates", async () => {
    const owner = await clientAs(t, "owner");
    const s = await owner.get("/api/settings");
    expect(s.body.data.approval.require_distinct_approver).toBe(true);
    expect((await owner.put("/api/settings/approval", { duplicate_warn_threshold: 0.9, duplicate_block_threshold: 0.6 })).status).toBe(400);
    const ok = await owner.put("/api/settings/brand_voice", { emoji_policy: "none" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.emoji_policy).toBe("none");
    expect(ok.body.data.default_hashtags.length).toBeGreaterThan(0);
    const creator = await clientAs(t, "content_creator");
    expect((await creator.put("/api/settings/brand_voice", { emoji_policy: "light" })).status).toBe(403);
    expect((await creator.get("/api/settings/brand_voice")).status).toBe(200);
  });
});

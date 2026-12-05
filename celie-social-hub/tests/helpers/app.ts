/** Test application factory: real router + real migrations on an in-memory database. */
import { fileURLToPath } from "node:url";
import { createApp } from "../../worker/app";
import type { Env } from "../../worker/env";
import { hashPassword } from "../../worker/lib/crypto";
import { D1Shim } from "./d1-shim";
import { MemoryQueue, MemoryR2 } from "./bindings";

const MIGRATIONS = fileURLToPath(new URL("../../migrations", import.meta.url));

// Fixed, test-only keys (base64 of 32 bytes). Never used outside tests.
export const TEST_KEYS = {
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  BLIND_INDEX_KEY: Buffer.alloc(32, 9).toString("base64"),
  MEDIA_URL_SIGNING_KEY: Buffer.alloc(32, 11).toString("base64"),
};

export interface TestContext {
  env: Env;
  db: D1Shim;
  r2: MemoryR2;
  queue: MemoryQueue;
  app: ReturnType<typeof createApp>;
  fetch: (req: Request) => Promise<Response>;
}

export function createTestContext(overrides: Partial<Env> = {}): TestContext {
  const db = new D1Shim();
  db.applyMigrations(MIGRATIONS);
  const r2 = new MemoryR2();
  const queue = new MemoryQueue();
  const env = {
    DB: db as unknown as D1Database,
    MEDIA: r2 as unknown as R2Bucket,
    JOBS: queue as unknown as Queue,
    APP_ENV: "test",
    APP_BASE_URL: "http://localhost",
    META_GRAPH_VERSION: "v23.0",
    AI_PROVIDER: "template",
    AI_MODEL: "claude-opus-5-5",
    SESSION_TTL_HOURS: "12",
    BOOTSTRAP_TOKEN: "test-bootstrap-token-123456",
    ...TEST_KEYS,
    ...overrides,
  } as Env;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  return { env, db, r2, queue, app, fetch: (req) => Promise.resolve(app.fetch(req, env, ctx)) };
}

let counter = 0;

/** Inserts a user directly (fast PBKDF2 iterations for tests). */
export async function createUser(
  t: TestContext,
  opts: { role_id: string; email?: string; password?: string; branch_id?: string | null; display_name?: string; must_change_password?: boolean },
) {
  counter++;
  const email = opts.email ?? `user${counter}-${opts.role_id}@celie.test`;
  const password = opts.password ?? "correct horse battery staple";
  const id = `usr_test${counter}${opts.role_id.replace(/[^a-z]/g, "")}`;
  const now = new Date().toISOString();
  t.db.sqlite
    .prepare(
      `INSERT INTO users (id, email, display_name, password_hash, role_id, branch_id, status, must_change_password, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
    )
    .run(id, email, opts.display_name ?? `Test ${opts.role_id}`, await hashPassword(password, 1000), opts.role_id, opts.branch_id ?? null, opts.must_change_password ? 1 : 0, now, now);
  return { id, email, password };
}

export class TestClient {
  cookie: string | null = null;
  constructor(private t: TestContext) {}

  async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const h: Record<string, string> = { "x-celie-client": "web", ...headers };
    if (body !== undefined && !(body instanceof FormData)) h["content-type"] = "application/json";
    if (this.cookie) h.cookie = this.cookie;
    const res = await this.t.fetch(
      new Request(`http://localhost${path}`, {
        method,
        headers: h,
        body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      }),
    );
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const m = /celie_session=([^;]*)/.exec(setCookie);
      if (m) this.cookie = m[1] ? `celie_session=${m[1]}` : null;
    }
    return res;
  }

  async json<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const res = await this.request(method, path, body);
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  }

  get<T = any>(path: string) {
    return this.json<T>("GET", path);
  }
  post<T = any>(path: string, body: unknown = {}) {
    return this.json<T>("POST", path, body);
  }
  patch<T = any>(path: string, body: unknown = {}) {
    return this.json<T>("PATCH", path, body);
  }
  put<T = any>(path: string, body: unknown = {}) {
    return this.json<T>("PUT", path, body);
  }
  delete<T = any>(path: string, body?: unknown) {
    return this.json<T>("DELETE", path, body);
  }

  async login(email: string, password: string) {
    const r = await this.post("/api/auth/login", { email, password });
    if (r.status !== 200) throw new Error(`login failed: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
}

/** Creates a user with the given role and returns a logged-in client. */
export async function clientAs(t: TestContext, role_id: string, extra: { branch_id?: string | null } = {}) {
  const u = await createUser(t, { role_id, ...extra });
  const client = new TestClient(t);
  await client.login(u.email, u.password);
  return Object.assign(client, { userId: u.id, email: u.email });
}

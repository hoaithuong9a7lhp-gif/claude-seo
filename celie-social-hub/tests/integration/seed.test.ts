/**
 * The demo dataset must be internally consistent and honest: it is what people see first, so it has to
 * follow the same rules as the app (campaign economics, separation of duties, no faked API results).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { calculateCashback } from "../../shared/campaign";
import { decrypt } from "../../worker/lib/crypto";
import { seedDemo, type DemoSeedResult } from "../../worker/seed/demo";
import { TestClient, createTestContext, type TestContext } from "../helpers/app";

const CAMPAIGN = "cmp_first_celie_girls";

describe("demo seed", () => {
  let t: TestContext;
  let seeded: DemoSeedResult;
  const rows = <T = Record<string, unknown>>(sql: string, ...params: unknown[]) => t.db.sqlite.prepare(sql).all(...(params as never[])) as T[];
  const one = <T = Record<string, unknown>>(sql: string, ...params: unknown[]) => rows<T>(sql, ...params)[0];

  async function signIn(email: string) {
    const user = seeded.users.find((u) => u.email === email)!;
    const client = new TestClient(t);
    await client.login(user.email, user.password);
    return { client, password: user.password };
  }

  beforeAll(async () => {
    t = createTestContext();
    seeded = await seedDemo(t.env, { passwordIterations: 1000 });
  });

  it("creates one account per system role, each forced to change the generated password", () => {
    expect(seeded.users.map((u) => u.role_id).sort()).toEqual(["admin", "analyst", "community_operator", "content_creator", "finance", "marketing_manager", "owner"]);
    expect(new Set(seeded.users.map((u) => u.password)).size).toBe(7);
    for (const u of seeded.users) expect(u.password).toHaveLength(20);
    expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM users WHERE must_change_password = 1`).n).toBe(7);
  });

  it("refuses to run twice or against production", async () => {
    await expect(seedDemo(t.env, { passwordIterations: 1000 })).rejects.toThrow(/already loaded/);
    const fresh = createTestContext({ APP_ENV: "production" });
    await expect(seedDemo(fresh.env, { passwordIterations: 1000 })).rejects.toThrow(/production/);
  });

  it("marks every customer as fictional and stores contact details only encrypted", async () => {
    const customers = rows<{ tags: string; phone_enc: string | null; email_enc: string | null; email_hash: string | null; notes_enc: string | null }>(`SELECT * FROM customers`);
    expect(customers).toHaveLength(56);
    for (const cu of customers) {
      expect(JSON.parse(cu.tags)).toContain("demo");
      expect(cu.phone_enc).toBeNull();
      if (cu.email_enc) {
        expect(cu.email_hash).toMatch(/^[0-9a-f]{32}$/);
        expect(await decrypt(t.env, cu.email_enc)).toMatch(/@example\.(com|org|net)$/);
      }
    }
    // Consent: every consenting customer has a matching "granted" event; one customer withdrew.
    const consenting = rows<{ id: string }>(`SELECT id FROM customers WHERE marketing_consent = 1`);
    for (const cu of consenting) expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM consent_events WHERE customer_id = ? AND action = 'granted'`, cu.id).n).toBe(1);
    expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM consent_events WHERE action = 'withdrawn'`).n).toBe(1);
  });

  it("keeps campaign enrollments consistent with the campaign economics", () => {
    const enrollments = rows<{ status: string; slot_number: number; service_value: number | null; cashback_amount: number | null }>(
      `SELECT status, slot_number, service_value, cashback_amount FROM campaign_enrollments WHERE campaign_id = ? ORDER BY slot_number`,
      CAMPAIGN,
    );
    expect(enrollments.map((e) => e.slot_number)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
    const econ = { max_service_value: 300000, effective_price: 68000, max_cashback: 232000 };
    for (const e of enrollments) {
      if (e.service_value === null) continue;
      expect(e.service_value).toBeLessThanOrEqual(350000);
      expect(e.cashback_amount).toBe(calculateCashback(e.service_value, econ).cashback);
      expect(e.cashback_amount!).toBeLessThanOrEqual(232000);
    }
    // Payouts exist only for verified enrollments, and whoever paid never approved the same payout.
    const payouts = rows<{ status: string; approved_by: string | null; paid_by: string | null; amount: number; e_status: string; e_cashback: number }>(
      `SELECT p.status, p.approved_by, p.paid_by, p.amount, e.status AS e_status, e.cashback_amount AS e_cashback FROM cashback_payouts p JOIN campaign_enrollments e ON e.id = p.enrollment_id`,
    );
    expect(payouts).toHaveLength(11);
    for (const p of payouts) {
      expect(["verified", "cashback_approved", "cashback_paid"]).toContain(p.e_status);
      expect(p.amount).toBe(p.e_cashback);
      if (p.paid_by) expect(p.paid_by).not.toBe(p.approved_by);
    }
    // Every collaboration has the 7-day verification window from the service date.
    for (const col of rows<{ service_date: string; verification_due_at: string; disclosure_required: number }>(`SELECT * FROM creator_collaborations`)) {
      expect(Date.parse(col.verification_due_at) - Date.parse(col.service_date)).toBe(7 * 86_400_000);
      expect(col.disclosure_required).toBe(1);
    }
  });

  it("never pretends an external integration worked", () => {
    expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM publish_jobs`).n).toBe(0);
    expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM integration_accounts`).n).toBe(0);
    expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM social_profiles WHERE connection_status = 'connected'`).n).toBe(0);
    expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM social_metrics WHERE source <> 'manual_entry'`).n).toBe(0);
    expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM inquiry_messages WHERE delivery NOT IN ('logged_manual','internal')`).n).toBe(0);
    expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM content_items WHERE generation_mode = 'ai'`).n).toBe(0);
    // Every scheduled or published post has a human posting task per target profile.
    const posts = rows<{ id: string; target_profile_ids: string; status: string }>(`SELECT id, target_profile_ids, status FROM content_items WHERE status IN ('scheduled','published')`);
    expect(posts.length).toBeGreaterThan(0);
    for (const post of posts) {
      for (const pid of JSON.parse(post.target_profile_ids) as string[]) {
        const task = one<{ status: string; human_only: number }>(`SELECT status, human_only FROM daily_tasks WHERE generation_key = ?`, `manual_post:${post.id}:${pid}`);
        expect(task.human_only).toBe(1);
        expect(task.status).toBe(post.status === "published" ? "done" : "todo");
      }
    }
  });

  it("serves a consistent dashboard and campaign once the owner sets a password", async () => {
    const { client, password } = await signIn("owner@celie.demo");
    expect((await client.get("/api/dashboard")).status).toBe(403);
    expect((await client.post("/api/auth/change-password", { current_password: password, new_password: "Velvet-cherry-retro-2026!" })).status).toBe(200);
    await client.login("owner@celie.demo", "Velvet-cherry-retro-2026!");

    const dash = await client.get("/api/dashboard");
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpis.customers_total).toBe(56);
    expect(dash.body.data.campaign).toMatchObject({ id: CAMPAIGN, status: "active", slots_used: 21, verified: 11 });

    const campaign = await client.get(`/api/campaigns/${CAMPAIGN}`);
    expect(campaign.status).toBe(200);
    expect(campaign.body.data.stats).toMatchObject({ slots_used: 21, enrolled: 5, service_completed: 2, pending_verification: 3, verified: 11, rejected: 1, cancelled: 1, cashback_paid_count: 6, referrals: 5 });

    const cashback = await client.get(`/api/cashback?campaign_id=${CAMPAIGN}`);
    expect(cashback.body.totals).toMatchObject({ paid: { count: 6 }, approved: { count: 3 }, pending: { count: 2 } });

    const collabs = await client.get(`/api/collaborations?campaign_id=${CAMPAIGN}`);
    const states = (collabs.body.data as { verification_state: string }[]).map((c) => c.verification_state).sort();
    expect(states).toEqual(["closed", "due_soon", "on_track", "overdue"]);

    const tasks = await client.get(`/api/tasks?range=open`);
    expect(tasks.status).toBe(200);
    expect(tasks.body.data.length).toBeGreaterThan(0);
  });
});

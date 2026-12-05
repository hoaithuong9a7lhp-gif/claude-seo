import { beforeEach, describe, expect, it } from "vitest";
import { clientAs, createTestContext, type TestContext } from "../helpers/app";
import { encrypt } from "../../worker/lib/crypto";
import { dispatchDueContent, processPublishJob } from "../../worker/domain/content";
import { runFrequent } from "../../worker/jobs/scheduled";

let t: TestContext;
beforeEach(() => {
  t = createTestContext();
});

const CAPTION = "Bộ móng retro đỏ cherry cho cuối tuần ở Tân Phú. Hẹn bạn ở studio mới của Celie, nơi mỗi bộ móng được chăm chút như một trang tạp chí cũ.";

async function approvedContent(extra: Record<string, unknown> = {}) {
  const writer = await clientAs(t, "content_creator");
  const mm = await clientAs(t, "marketing_manager");
  const created = await writer.post("/api/content", { title: "Cherry weekend", pillar: "nail_inspiration", caption_vi: CAPTION, hashtags: ["#CelieNailStudio"], ...extra });
  expect(created.status).toBe(201);
  const id = created.body.data.id;
  expect((await writer.post(`/api/content/${id}/submit`)).status).toBe(200);
  expect((await mm.post(`/api/content/${id}/approve`, {})).status).toBe(200);
  return { writer, mm, id };
}

async function profile(mm: Awaited<ReturnType<typeof clientAs>>, body: Record<string, unknown>) {
  const r = await mm.post("/api/social-profiles", { display_name: "Celie Nail Studio", account_owner: "Celie", preferred_language: "vi", ...body });
  expect(r.status).toBe(201);
  return r.body.data;
}

describe("Content AI Studio", () => {
  it("labels template drafts honestly and refuses translation without a live AI provider", async () => {
    const w = await clientAs(t, "content_creator");
    const g = await w.post("/api/content/generate", { pillar: "local_lifestyle", brief: "Sunday coffee and nails in Tan Phu", languages: ["vi", "en"] });
    expect(g.status).toBe(200);
    expect(g.body.data.mode).toBe("mock");
    expect(g.body.data.provider).toBe("template");
    expect(g.body.data.notes[0]).toMatch(/not AI generated/);
    expect(g.body.data.captions.vi).toBeTruthy();
    const tr = await w.post("/api/content/translate", { text: CAPTION, from: "vi", to: ["en"] });
    expect(tr.status).toBe(503);
    expect(tr.body.error.code).toBe("integration_not_configured");
  });

  it("requires a different person to approve (four-eyes)", async () => {
    const mm = await clientAs(t, "marketing_manager");
    const own = (await mm.post("/api/content", { title: "Own", pillar: "founder_story", caption_en: "Why I opened a retro studio in Tan Phu, told in three short chapters." })).body.data;
    await mm.post(`/api/content/${own.id}/submit`);
    const self = await mm.post(`/api/content/${own.id}/approve`, {});
    expect(self.status).toBe(403);
    const writer = await clientAs(t, "content_creator");
    expect((await writer.post(`/api/content/${own.id}/approve`, {})).status).toBe(403);
  });

  it("requires a sponsorship disclosure on campaign content", async () => {
    const w = await clientAs(t, "content_creator");
    const item = (await w.post("/api/content", { title: "Slots open", pillar: "campaign", campaign_id: "cmp_first_celie_girls", caption_vi: "Celie mở 50 suất đầu tiên cho The First Celie Girls." })).body.data;
    expect(item.requires_disclosure).toBe(true);
    expect(item.sponsorship_disclosure).toBeTruthy();
    await w.patch(`/api/content/${item.id}`, { sponsorship_disclosure: null });
    expect((await w.post(`/api/content/${item.id}/submit`)).status).toBe(422);
  });

  it("blocks near-duplicate captions at submission", async () => {
    const { writer } = await approvedContent();
    const copy = (await writer.post("/api/content", { title: "Copy", pillar: "nail_inspiration", caption_vi: `${CAPTION} ` })).body.data;
    const r = await writer.post(`/api/content/${copy.id}/submit`);
    expect(r.status).toBe(422);
    expect(r.body.error.details.matches[0].score).toBeGreaterThanOrEqual(0.85);
  });

  it("revokes approval when approved wording is edited", async () => {
    const { writer, id } = await approvedContent();
    const r = await writer.patch(`/api/content/${id}`, { caption_vi: `${CAPTION} Đặt lịch ngay hôm nay.` });
    expect(r.body.data.status).toBe("draft");
    expect(r.body.data.approved_by).toBeNull();
    const detail = await writer.get(`/api/content/${id}`);
    expect(detail.body.data.reviews.map((x: { decision: string }) => x.decision)).toContain("unapproved");
  });
});

describe("publishing", () => {
  it("never automates personal profiles: scheduling creates manual posting tasks", async () => {
    const { mm, id } = await approvedContent();
    const noAuth = await mm.post("/api/social-profiles", { platform: "facebook_personal", account_type: "personal", display_name: "Founder", account_owner: "Founder" });
    expect(noAuth.status).toBe(400);
    const personal = await profile(mm, { platform: "facebook_personal", account_type: "personal", display_name: "Founder", owner_authorization_at: new Date().toISOString() });
    expect(personal.connection_method).toBe("manual");
    const when = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const s = await mm.post(`/api/content/${id}/schedule`, { scheduled_at: when, profile_ids: [personal.id] });
    expect(s.body.data.manual_tasks_created).toBe(1);
    expect(s.body.data.api_profiles).toBe(0);

    // The cron never creates API jobs for manual-only content.
    const tick = await runFrequent(t.env, new Date(Date.now() + 3 * 3_600_000));
    expect(tick.jobs).toBe(0);
    expect(t.queue.messages).toHaveLength(0);

    const task = t.db.sqlite.prepare("SELECT id, human_only FROM daily_tasks WHERE category = 'manual_posting'").get() as { id: string; human_only: number };
    expect(task.human_only).toBe(1);
    const op = await clientAs(t, "community_operator");
    await op.patch(`/api/tasks/${task.id}`, { status: "done" });
    expect((await mm.get(`/api/content/${id}`)).body.data.status).toBe("published");
  });

  it("blocks API publishing honestly when Meta is not configured", async () => {
    const { mm, id } = await approvedContent();
    const page = await profile(mm, { platform: "facebook_page", account_type: "business" });
    expect(page.connection_status).toBe("not_connected");
    // Simulate a previously connected page (token encrypted at rest) while the app secret is now missing.
    t.db.sqlite
      .prepare(`INSERT INTO integration_accounts (id, provider, asset_type, external_id, name, token_ciphertext, scopes, status, connected_by, created_at, updated_at) VALUES ('ia_1','meta','facebook_page','1001','Celie','${await encrypt(t.env, "page-token")}','[]','active',NULL,'2026-01-01','2026-01-01')`)
      .run();
    t.db.sqlite.prepare("UPDATE social_profiles SET integration_account_id = 'ia_1', connection_status = 'connected' WHERE id = ?").run(page.id);
    await mm.post(`/api/content/${id}/schedule`, { scheduled_at: new Date(Date.now() + 120_000).toISOString(), profile_ids: [page.id] });
    const { jobs } = await dispatchDueContent(t.env, new Date(Date.now() + 10 * 60_000));
    expect(jobs).toHaveLength(1);
    const r = await processPublishJob(t.env, jobs[0]);
    expect(r.status).toBe("blocked");
    expect(r.error).toMatch(/integration_not_configured/);
    expect((await mm.get(`/api/content/${id}`)).body.data.status).toBe("failed");
  });

  it("marks a job succeeded only when the Graph API returns a post id", async () => {
    t = createTestContext({ META_APP_ID: "123", META_APP_SECRET: "app-secret" });
    const { mm, id } = await approvedContent();
    const page = await profile(mm, { platform: "facebook_page", account_type: "business" });
    t.db.sqlite
      .prepare(`INSERT INTO integration_accounts (id, provider, asset_type, external_id, name, token_ciphertext, scopes, status, connected_by, created_at, updated_at) VALUES ('ia_1','meta','facebook_page','1001','Celie','${await encrypt(t.env, "page-token")}','[]','active',NULL,'2026-01-01','2026-01-01')`)
      .run();
    t.db.sqlite.prepare("UPDATE social_profiles SET integration_account_id = 'ia_1', connection_status = 'connected' WHERE id = ?").run(page.id);
    await mm.post(`/api/content/${id}/schedule`, { scheduled_at: new Date(Date.now() + 120_000).toISOString(), profile_ids: [page.id] });
    const { jobs } = await dispatchDueContent(t.env, new Date(Date.now() + 10 * 60_000));

    const calls: { url: string; body: string }[] = [];
    const failing = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: String(init?.body) });
      return new Response(JSON.stringify({ error: { message: "(#200) Permissions error", code: 200 } }), { status: 403 });
    }) as typeof fetch;
    const failed = await processPublishJob(t.env, jobs[0], failing);
    expect(failed.status).toBe("failed");
    expect(calls[0].url).toBe("https://graph.facebook.com/v23.0/1001/feed");
    expect(calls[0].body).toContain("access_token=page-token");

    // Reschedule and succeed.
    t.db.sqlite.prepare("UPDATE content_items SET status = 'approved' WHERE id = ?").run(id);
    await mm.post(`/api/content/${id}/schedule`, { scheduled_at: new Date(Date.now() + 120_000).toISOString(), profile_ids: [page.id] });
    const second = await dispatchDueContent(t.env, new Date(Date.now() + 10 * 60_000));
    const ok = (async () => new Response(JSON.stringify({ id: "1001_555" }), { status: 200 })) as typeof fetch;
    expect((await processPublishJob(t.env, second.jobs[0], ok)).status).toBe("succeeded");
    const detail = (await mm.get(`/api/content/${id}`)).body.data;
    expect(detail.status).toBe("published");
    expect(detail.jobs[0].external_post_id).toBe("1001_555");
  });
});

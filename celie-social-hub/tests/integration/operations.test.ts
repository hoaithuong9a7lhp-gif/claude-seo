import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { TestClient, clientAs, createTestContext, type TestContext } from "../helpers/app";
import { encrypt } from "../../worker/lib/crypto";
import { signMediaUrl } from "../../worker/domain/content";
import { runDaily } from "../../worker/jobs/scheduled";
import { todayInStudio } from "../../worker/lib/time";

let t: TestContext;
beforeEach(() => {
  t = createTestContext();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 1, 2, 3]);

describe("community inbox", () => {
  it("logs manual inquiries, notes and replies without sending anything", async () => {
    const op = await clientAs(t, "community_operator");
    const inq = (await op.post("/api/inquiries", { channel: "zalo", contact_name: "Chị Hoa", first_message: "Cuối tuần còn lịch không em?" })).body.data;
    expect(inq.assigned_to).toBe(op.userId);
    const note = await op.post(`/api/inquiries/${inq.id}/messages`, { mode: "note", body: "Prefers Saturday morning" });
    expect(note.body.data.delivery).toBe("internal");
    const logged = await op.post(`/api/inquiries/${inq.id}/messages`, { mode: "manual_log", body: "Dạ còn 10h sáng thứ Bảy ạ", direction: "outbound" });
    expect(logged.body.data.delivery).toBe("logged_manual");
    const detail = (await op.get(`/api/inquiries/${inq.id}`)).body.data;
    expect(detail.status).toBe("pending");
    expect(detail.messages).toHaveLength(3);
    expect(detail.can_send_via_api).toBe(false);
    expect(detail.api_unavailable_reason).toMatch(/native app/);
    const api = await op.post(`/api/inquiries/${inq.id}/messages`, { mode: "meta_api", body: "Hi" });
    expect(api.status).toBe(503);

    // Web client payload shape: { direction, body, send_via } and { channel, contact_name, body }.
    const webInq = await op.post("/api/inquiries", { channel: "walk_in", contact_name: "Walk-in guest", subject: null, language: "en", body: "Do you do Russian manicure?" });
    expect(webInq.status).toBe(201);
    const webNote = await op.post(`/api/inquiries/${webInq.body.data.id}/messages`, { direction: "note", body: "Asked for Mai" });
    expect(webNote.body.data.direction).toBe("note");
    const webLog = await op.post(`/api/inquiries/${webInq.body.data.id}/messages`, { direction: "outbound", body: "Yes, from 350k", send_via: "manual_log" });
    expect(webLog.body.data.delivery).toBe("logged_manual");
  });

  it("ingests signed Meta webhooks idempotently and rejects bad signatures", async () => {
    t = createTestContext({ META_APP_ID: "1", META_APP_SECRET: "app-secret", META_WEBHOOK_VERIFY_TOKEN: "verify-me" });
    t.db.sqlite
      .prepare(`INSERT INTO integration_accounts (id, provider, asset_type, external_id, name, token_ciphertext, status, created_at, updated_at) VALUES ('ia_p','meta','facebook_page','PAGE1','Celie','${await encrypt(t.env, "tok")}','active','2026-01-01','2026-01-01')`)
      .run();
    const payload = JSON.stringify({ object: "page", entry: [{ id: "PAGE1", time: Date.now(), messaging: [{ sender: { id: "PSID99" }, recipient: { id: "PAGE1" }, timestamp: Date.now(), message: { mid: "m_1", text: "Do you have English-speaking staff?" } }] }] });
    const sig = `sha256=${createHmac("sha256", "app-secret").update(payload).digest("hex")}`;
    const post = (signature: string) => t.fetch(new Request("http://localhost/api/webhooks/meta", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": signature }, body: payload }));
    expect((await post("sha256=deadbeef")).status).toBe(401);
    expect((await post(sig)).status).toBe(200);
    expect((await post(sig)).status).toBe(200);
    const rows = t.db.sqlite.prepare("SELECT * FROM inquiry_messages WHERE direction = 'inbound'").all();
    expect(rows).toHaveLength(1);
    const op = await clientAs(t, "community_operator");
    const list = await op.get("/api/inquiries");
    expect(list.body.data[0].contact_name).toBe("Messenger user ID99");
    const verify = await t.fetch(new Request("http://localhost/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42"));
    expect(await verify.text()).toBe("42");
  });
});

describe("daily tasks", () => {
  it("generates an idempotent plan from templates, with follow-ups only for consenting customers", async () => {
    const mm = await clientAs(t, "marketing_manager");
    const op = await clientAs(t, "community_operator");
    const past = new Date(Date.now() - 3_600_000).toISOString();
    await op.post("/api/customers", { customer_type: "local", display_name: "Consenting", marketing_consent: true, consent_channels: ["zalo"], consent_source: "in_person", next_follow_up_at: past });
    await op.post("/api/customers", { customer_type: "local", display_name: "No consent", next_follow_up_at: past });
    await op.post("/api/inquiries", { channel: "phone", contact_name: "Caller", first_message: "Price list?" });

    // Follow-up templates run on weekdays: use the next Monday so the test is independent of today.
    const now = new Date();
    const monday = new Date(now.getTime() + (((8 - now.getUTCDay()) % 7) || 7) * 86_400_000);
    const today = todayInStudio(monday);
    const first = await mm.post("/api/tasks/generate", { date: today });
    expect(first.status).toBe(200);
    expect(first.body.data.created).toBeGreaterThan(0);
    const again = await mm.post("/api/tasks/generate", { date: today });
    expect(again.body.data.created).toBe(0);

    const tasks = (await mm.get(`/api/tasks?date=${today}`)).body.data as { title: string; category: string; human_only: boolean; assigned_to: string | null }[];
    const followUps = tasks.filter((x) => x.category === "follow_up_customers");
    expect(followUps.map((x) => x.title)).toEqual(["Follow up: Consenting"]);
    expect(tasks.find((x) => x.category === "respond_inquiries")).toBeTruthy();
    expect(tasks.every((x) => x.human_only)).toBe(true);
    expect(tasks.find((x) => x.category === "respond_inquiries")!.assigned_to).toBe(op.userId);
  });

  it("lets people update only their own tasks unless they manage tasks", async () => {
    const op = await clientAs(t, "community_operator");
    const other = await clientAs(t, "content_creator");
    const task = (await op.post("/api/tasks", { title: "Call hotel partner" })).body.data;
    expect((await other.patch(`/api/tasks/${task.id}`, { status: "done" })).status).toBe(403);
    const done = await op.patch(`/api/tasks/${task.id}`, { status: "done" });
    expect(done.body.data.completed_by).toBe(op.userId);
    expect((await other.post("/api/tasks/generate", {})).status).toBe(403);
  });

  it("daily job generates the plan and purges old webhook payloads", async () => {
    t.db.sqlite.prepare("INSERT INTO webhook_events (id, provider, payload, signature_valid, received_at) VALUES ('w1','meta','{}',1,'2020-01-01T00:00:00.000Z')").run();
    const summary = await runDaily(t.env);
    expect(summary.webhook_events_purged).toBe(1);
    expect(summary.metrics_sync_profiles).toBeUndefined(); // Meta not configured: no fabricated sync
  });
});

describe("bookings", () => {
  it("creates bookings from the service menu, warns on overlaps and tracks lead status", async () => {
    const owner = await clientAs(t, "owner");
    const svc = (await owner.post("/api/services", { name: "Gel retro", category: "gel", duration_min: 90, price: 280000 })).body.data;
    const c = (await owner.post("/api/customers", { customer_type: "local", display_name: "Thu" })).body.data;
    const at = new Date(Date.now() + 86_400_000).toISOString();
    const b1 = await owner.post("/api/bookings", { customer_id: c.id, service_id: svc.id, scheduled_at: at, technician: "Mai" });
    expect(b1.body.data).toMatchObject({ service_name: "Gel retro", duration_min: 90, price_quoted: 280000 });
    expect(b1.body.warnings).toEqual([]);
    const b2 = await owner.post("/api/bookings", { service_name: "Polish change", scheduled_at: new Date(Date.parse(at) + 30 * 60_000).toISOString(), technician: "Mai", duration_min: 30 });
    expect(b2.body.warnings[0]).toMatch(/Mai already has/);
    expect((await owner.get(`/api/customers/${c.id}`)).body.data.lead_status).toBe("booked");
    expect((await owner.post(`/api/bookings/${b1.body.data.id}/status`, { status: "completed", price_final: 300000 })).body.data.price_final).toBe(300000);
    expect((await owner.get(`/api/customers/${c.id}`)).body.data.lead_status).toBe("customer");
    expect((await owner.post(`/api/bookings/${b1.body.data.id}/status`, { status: "cancelled" })).status).toBe(409);
    const csv = await (await owner.request("GET", "/api/bookings/export.csv")).text();
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(3);
  });
});

describe("media library", () => {
  it("accepts files by their real type, streams them privately and via signed links", async () => {
    const w = await clientAs(t, "content_creator");
    const fake = new FormData();
    fake.append("file", new File([new TextEncoder().encode("<script>alert(1)</script>")], "x.png", { type: "image/png" }));
    expect((await w.json("POST", "/api/media", fake)).status).toBe(400);

    const form = new FormData();
    form.append("file", new File([PNG], "Móng đỏ.png", { type: "image/png" }));
    form.append("alt_text", "Cherry red retro nails");
    form.append("tags", "retro, red");
    const up = await w.json("POST", "/api/media", form);
    expect(up.status).toBe(201);
    expect(up.body.data.mime_type).toBe("image/png");
    expect(up.body.data.tags).toEqual(["retro", "red"]);
    const file = await w.request("GET", `/api/media/${up.body.data.id}/file`);
    expect(file.headers.get("content-type")).toBe("image/png");
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");

    const signed = (await signMediaUrl(t.env, up.body.data.id))!;
    const anon = new TestClient(t);
    const ok = await anon.request("GET", new URL(signed).pathname + new URL(signed).search);
    expect(ok.status).toBe(200);
    const tampered = signed.replace(/sig=./, "sig=0");
    expect((await anon.request("GET", new URL(tampered).pathname + new URL(tampered).search)).status).toBe(403);

    const consent = new FormData();
    consent.append("file", new File([PNG], "guest.png"));
    consent.append("source", "customer_submitted");
    expect((await w.json("POST", "/api/media", consent)).status).toBe(422);
  });
});

describe("calendar, dashboard and analytics", () => {
  it("returns calendar items, the dashboard shape and analytics series", async () => {
    const mm = await clientAs(t, "marketing_manager");
    await mm.post("/api/calendar/events", { title: "Grand opening shoot", event_type: "shoot", starts_at: new Date(Date.now() + 2 * 86_400_000).toISOString() });
    const today = todayInStudio();
    const in7 = todayInStudio(new Date(Date.now() + 7 * 86_400_000));
    const cal = await mm.get(`/api/calendar?from=${today}&to=${in7}`);
    expect(cal.body.data.events).toHaveLength(1);
    expect(cal.body.data.events[0].all_day).toBe(false);
    expect(Array.isArray(cal.body.data.content)).toBe(true);

    await mm.post("/api/customers", { customer_type: "international", display_name: "Lena", country: "DE", acquisition_source: "hotel_partner" });
    const dash = (await mm.get("/api/dashboard")).body.data;
    expect(dash.kpis.international_customers).toBe(1);
    expect(dash.campaign.name).toBe("The First Celie Girls");
    expect(dash.acquisition_weekly.length).toBeGreaterThanOrEqual(8);
    expect(dash.acquisition_weekly.at(-1).international).toBe(1);
    expect(dash.leads_by_source).toEqual([{ source: "hotel_partner", count: 1 }]);
    expect(dash.integrations.meta.mode).toBe("not_configured");
    expect(dash.integrations.ai.mode).toBe("mock");

    const overview = (await mm.get("/api/analytics/overview")).body.data;
    expect(overview.totals.customers_new).toBe(1);
    expect(overview.bookings_weekly.length).toBeGreaterThan(10);
    const campaigns = (await mm.get("/api/analytics/campaigns")).body.data;
    expect(campaigns[0].funnel.map((f: { stage: string }) => f.stage)).toEqual(["enrolled", "service_completed", "verified", "cashback_paid"]);
    const op = await clientAs(t, "community_operator");
    expect((await op.get("/api/analytics/overview")).status).toBe(403);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { clientAs, createTestContext, type TestContext } from "../helpers/app";

let t: TestContext;
beforeEach(() => {
  t = createTestContext();
});

const baseCustomer = {
  customer_type: "local",
  display_name: "Ngọc Anh",
  phone: "0901 234 567",
  email: "ngoc.anh@example.com",
  preferred_language: "vi",
  self_reported_area: "Tân Phú",
  acquisition_source: "instagram",
};

describe("customer records", () => {
  it("encrypts contact details at rest and returns only masked hints", async () => {
    const op = await clientAs(t, "community_operator");
    const r = await op.post("/api/customers", baseCustomer);
    expect(r.status).toBe(201);
    const c = r.body.data;
    expect(c.phone_hint).toBe("***-***-4567");
    expect(c.email_hint).toBe("n***@example.com");
    expect(c.phone_enc).toBeUndefined();
    expect(c.has_phone).toBe(true);
    expect(c.referral_code).toMatch(/^CELIE-[A-Z2-9]{6}$/);

    const raw = t.db.sqlite.prepare("SELECT * FROM customers WHERE id = ?").get(c.id) as Record<string, string>;
    expect(raw.phone_enc).toMatch(/^v1\./);
    expect(JSON.stringify(raw)).not.toContain("901234567");
    expect(JSON.stringify(raw)).not.toContain("ngoc.anh@example.com");
  });

  it("blocks exact duplicates on phone/email unless explicitly overridden", async () => {
    const op = await clientAs(t, "community_operator");
    await op.post("/api/customers", baseCustomer);
    const dup = await op.post("/api/customers", { ...baseCustomer, display_name: "Anh N.", phone: "+84901234567", email: null });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details.possible_duplicates[0].matched_on).toContain("phone");
    const forced = await op.post("/api/customers", { ...baseCustomer, display_name: "Anh N.", phone: "+84901234567", email: null, allow_duplicate: true });
    expect(forced.status).toBe(201);
    const groups = await op.get("/api/customers/duplicates");
    expect(groups.body.data).toHaveLength(1);
  });

  it("finds a customer by exact phone through the blind index", async () => {
    const op = await clientAs(t, "community_operator");
    await op.post("/api/customers", baseCustomer);
    await op.post("/api/customers", { ...baseCustomer, display_name: "Someone else", phone: "0912000111", email: null });
    const r = await op.get("/api/customers?q=%2B84901234567");
    expect(r.body.meta.total).toBe(1);
    expect(r.body.data[0].display_name).toBe("Ngọc Anh");
  });

  it("separates local and international lists", async () => {
    const op = await clientAs(t, "community_operator");
    await op.post("/api/customers", baseCustomer);
    await op.post("/api/customers", { customer_type: "international", display_name: "Mia", email: "mia@example.org", preferred_language: "en", country: "au", stay_start: "2027-01-10", stay_end: "2027-01-20", acquisition_source: "hotel_partner" });
    const local = await op.get("/api/customers?type=local");
    const intl = await op.get("/api/customers?type=international");
    expect(local.body.meta.total).toBe(1);
    expect(intl.body.data[0].country).toBe("AU");
    const badStay = await op.post("/api/customers", { customer_type: "international", display_name: "X", stay_start: "2027-02-10", stay_end: "2027-02-01" });
    expect(badStay.status).toBe(400);
  });

  it("reveals contact details only with customers:pii and audits every reveal", async () => {
    const op = await clientAs(t, "community_operator");
    const created = (await op.post("/api/customers", baseCustomer)).body.data;
    const analyst = await clientAs(t, "analyst");
    expect((await analyst.post(`/api/customers/${created.id}/reveal-contact`, { reason: "call back" })).status).toBe(403);
    const r = await op.post(`/api/customers/${created.id}/reveal-contact`, { reason: "Confirm booking" });
    expect(r.status).toBe(200);
    expect(r.body.data.phone).toBe("+84901234567");
    const log = t.db.sqlite.prepare("SELECT * FROM audit_logs WHERE action = 'customer.contact_revealed'").all();
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log)).not.toContain("+84901234567");
  });

  it("records consent with evidence and honours withdrawal", async () => {
    const op = await clientAs(t, "community_operator");
    const noSource = await op.post("/api/customers", { ...baseCustomer, marketing_consent: true, consent_channels: ["zalo"] });
    expect(noSource.status).toBe(400);
    const c = (await op.post("/api/customers", { ...baseCustomer, marketing_consent: true, consent_channels: ["zalo"], consent_source: "in_person", consent_evidence: "Signed welcome card" })).body.data;
    expect(c.marketing_consent).toBe(true);
    expect(c.next_follow_up_at).not.toBeNull();

    // Marketing contact on a channel without consent is refused; service contact is allowed.
    expect((await op.post(`/api/customers/${c.id}/contact-log`, { channel: "sms", purpose: "marketing" })).status).toBe(422);
    expect((await op.post(`/api/customers/${c.id}/contact-log`, { channel: "zalo", purpose: "marketing", next_follow_up_at: new Date(Date.now() - 1000).toISOString() })).status).toBe(200);

    const w = await op.post(`/api/customers/${c.id}/consent`, { action: "withdraw", source: "direct_message" });
    expect(w.body.data.marketing_consent).toBe(false);
    expect(w.body.data.consent_channels).toEqual([]);
    expect(w.body.data.next_follow_up_at).toBeNull();
    expect((await op.post(`/api/customers/${c.id}/contact-log`, { channel: "zalo", purpose: "marketing" })).status).toBe(422);
    const detail = await op.get(`/api/customers/${c.id}`);
    expect(detail.body.data.consent_events.map((e: { action: string }) => e.action)).toEqual(["withdrawn", "granted"]);
  });

  it("exports CSV with masked contacts by default and neutralises formulas", async () => {
    const mm = await clientAs(t, "marketing_manager");
    await mm.post("/api/customers", { ...baseCustomer, display_name: "=HYPERLINK(\"x\")" });
    const res = await mm.request("GET", "/api/customers/export.csv");
    expect(res.headers.get("content-type")).toContain("text/csv");
    const csv = await res.text();
    expect(csv).toContain("***-***-4567");
    expect(csv).not.toContain("+84901234567");
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    const op = await clientAs(t, "community_operator");
    expect((await op.request("GET", "/api/customers/export.csv")).status).toBe(403);
  });

  it("merges duplicates, moving history to the kept record", async () => {
    const owner = await clientAs(t, "owner");
    const a = (await owner.post("/api/customers", { ...baseCustomer, email: null, tags: ["gel"] })).body.data;
    const b = (await owner.post("/api/customers", { ...baseCustomer, display_name: "Ngoc Anh (IG)", phone: null, email: "ngoc.anh@example.com", tags: ["vip"], allow_duplicate: true })).body.data;
    await owner.post("/api/bookings", { customer_id: b.id, service_name: "Gel manicure", scheduled_at: new Date(Date.now() + 86_400_000).toISOString() });
    const r = await owner.post(`/api/customers/${a.id}/merge`, { duplicate_id: b.id });
    expect(r.status).toBe(200);
    expect(r.body.data.email_hint).toBe("n***@example.com");
    expect(r.body.data.tags.sort()).toEqual(["gel", "vip"]);
    expect(r.body.moved.bookings).toBe(1);
    expect((await owner.get(`/api/customers/${b.id}`)).status).toBe(404);
  });

  it("erases customers: delete when no financial records, anonymise otherwise", async () => {
    const owner = await clientAs(t, "owner");
    const c = (await owner.post("/api/customers", baseCustomer)).body.data;
    const wrongName = await owner.post(`/api/customers/${c.id}/erase`, { requested_via: "customer_request", confirm_display_name: "nope" });
    expect(wrongName.status).toBe(400);
    const r = await owner.post(`/api/customers/${c.id}/erase`, { requested_via: "customer_request", confirm_display_name: "Ngọc Anh" });
    expect(r.body.data.mode).toBe("deleted");
    expect(t.db.sqlite.prepare("SELECT COUNT(*) AS n FROM erasure_log").get()).toEqual({ n: 1 });

    const c2 = (await owner.post("/api/customers", { ...baseCustomer, phone: "0909999888", email: null })).body.data;
    t.db.sqlite.prepare("UPDATE campaigns SET status = 'active' WHERE id = 'cmp_first_celie_girls'").run();
    const enr = (await owner.post("/api/campaigns/cmp_first_celie_girls/enrollments", { customer_id: c2.id })).body.data;
    await owner.post(`/api/enrollments/${enr.id}/complete-service`, { service_value: 300000 });
    await owner.post(`/api/enrollments/${enr.id}/verify`, { decision: "verified" });
    t.db.sqlite.prepare("UPDATE cashback_payouts SET status = 'paid'").run();
    const r2 = await owner.post(`/api/customers/${c2.id}/erase`, { requested_via: "customer_request", confirm_display_name: "Ngọc Anh" });
    expect(r2.body.data.mode).toBe("anonymized");
    const raw = t.db.sqlite.prepare("SELECT display_name, phone_enc, referral_code FROM customers WHERE id = ?").get(c2.id) as Record<string, string | null>;
    expect(raw.display_name).toBe("Erased customer");
    expect(raw.phone_enc).toBeNull();
    expect(raw.referral_code).toMatch(/^ERASED-/);
    expect(t.db.sqlite.prepare("SELECT amount FROM cashback_payouts").get()).toEqual({ amount: 232000 });
  });

  it("keeps branch-bound users inside their branch", async () => {
    t.db.sqlite.prepare("INSERT INTO branches (id, code, name, status, created_at, updated_at) VALUES ('br_d1', 'D1', 'District 1', 'planned', '2026-01-01', '2026-01-01')").run();
    const hq = await clientAs(t, "owner");
    const other = (await hq.post("/api/customers", { ...baseCustomer, branch_id: "br_d1" })).body.data;
    const op = await clientAs(t, "community_operator", { branch_id: "br_tanphu" });
    expect((await op.get(`/api/customers/${other.id}`)).status).toBe(404);
    expect((await op.get("/api/customers")).body.meta.total).toBe(0);
  });

  it("builds segments from strict filters", async () => {
    const mm = await clientAs(t, "marketing_manager");
    await mm.post("/api/customers", { ...baseCustomer, marketing_consent: true, consent_channels: ["zalo"], consent_source: "in_person" });
    await mm.post("/api/customers", { ...baseCustomer, display_name: "B", phone: null, email: null });
    const bad = await mm.post("/api/segments", { name: "Bad", filters: { scraped_friends: true } });
    expect(bad.status).toBe(400);
    const seg = await mm.post("/api/segments", { name: "Zalo opt-ins", filters: { consent_channel: "zalo" } });
    expect(seg.status).toBe(201);
    const list = await mm.get("/api/segments");
    expect(list.body.data[0].customer_count).toBe(1);
    const filtered = await mm.get(`/api/customers?segment_id=${seg.body.data.id}`);
    expect(filtered.body.meta.total).toBe(1);
  });
});

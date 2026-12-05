import { beforeEach, describe, expect, it } from "vitest";
import { clientAs, createTestContext, type TestContext } from "../helpers/app";

let t: TestContext;
beforeEach(() => {
  t = createTestContext();
});

const CAMPAIGN = "cmp_first_celie_girls";

async function setup() {
  const mm = await clientAs(t, "marketing_manager");
  const op = await clientAs(t, "community_operator");
  const fin = await clientAs(t, "finance");
  await mm.post(`/api/campaigns/${CAMPAIGN}/status`, { status: "active" });
  let n = 0;
  const customer = async (extra: Record<string, unknown> = {}) =>
    (await op.post("/api/customers", { customer_type: "local", display_name: `Guest ${++n}`, phone: `09000000${String(n).padStart(2, "0")}`, ...extra })).body.data;
  return { mm, op, fin, customer };
}

describe("The First Celie Girls campaign", () => {
  it("ships with the agreed economics and no review requirement", async () => {
    const { mm } = await setup();
    const k = (await mm.get(`/api/campaigns/${CAMPAIGN}`)).body.data;
    expect(k).toMatchObject({ max_service_value: 300000, effective_price: 68000, max_cashback: 232000, verification_window_days: 7, status: "active" });
    expect(k.disclosure_text.length).toBeGreaterThan(10);
    const quote = await mm.post(`/api/campaigns/${CAMPAIGN}/cashback-quote`, { service_value: 450000 });
    expect(quote.body.data).toMatchObject({ eligible_value: 300000, cashback: 232000, customer_net_cost: 218000, over_cap_amount: 150000 });
    const small = await mm.post(`/api/campaigns/${CAMPAIGN}/cashback-quote`, { service_value: 50000 });
    expect(small.body.data.cashback).toBe(0);
  });

  it("refuses review or rating requirements in eligibility criteria", async () => {
    const { mm } = await setup();
    const r1 = await mm.patch(`/api/campaigns/${CAMPAIGN}`, { eligibility_criteria: { requires_google_review: true } });
    expect(r1.status).toBe(422);
    const r2 = await mm.post("/api/campaigns", {
      name: "Spring",
      total_slots: 10,
      max_service_value: 300000,
      effective_price: 68000,
      max_cashback: 232000,
      disclosure_text: "Sponsored: discounted service from Celie.",
      eligibility_criteria: { new_customers_only: true, required_action: "google_review" },
    });
    expect(r2.status).toBe(422);
  });

  it("validates economics and locks them once customers enroll", async () => {
    const { mm, customer } = await setup();
    const bad = await mm.post("/api/campaigns", { name: "Bad", total_slots: 5, max_service_value: 100000, effective_price: 68000, max_cashback: 232000, disclosure_text: "Sponsored service disclosure." });
    expect(bad.status).toBe(400);
    const c = await customer();
    expect((await mm.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: c.id })).status).toBe(201);
    const locked = await mm.patch(`/api/campaigns/${CAMPAIGN}`, { max_cashback: 200000 });
    expect(locked.status).toBe(422);
    const tooFew = await mm.patch(`/api/campaigns/${CAMPAIGN}`, { total_slots: 0 });
    expect(tooFew.status).toBe(400);
  });

  it("checks eligibility: new customers only, one enrollment each, campaign active", async () => {
    const { mm, op, customer } = await setup();
    const returning = await customer();
    const b = (await op.post("/api/bookings", { customer_id: returning.id, service_name: "Gel", scheduled_at: new Date(Date.now() - 86_400_000).toISOString() })).body.data;
    await op.post(`/api/bookings/${b.id}/status`, { status: "completed", price_final: 250000 });
    const check = await op.post(`/api/campaigns/${CAMPAIGN}/check-eligibility`, { customer_id: returning.id });
    expect(check.body.data.eligible).toBe(false);
    expect(check.body.data.checks.find((x: { key: string }) => x.key === "new_customer").passed).toBe(false);
    const refused = await op.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: returning.id });
    expect(refused.status).toBe(422);

    const fresh = await customer();
    expect((await op.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: fresh.id })).status).toBe(201);
    expect((await op.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: fresh.id })).status).toBe(422);

    await mm.post(`/api/campaigns/${CAMPAIGN}/status`, { status: "paused" });
    const other = await customer();
    expect((await op.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: other.id })).status).toBe(422);
  });

  it("allocates limited slots atomically, even under concurrent requests", async () => {
    const { mm, op, customer } = await setup();
    await mm.patch(`/api/campaigns/${CAMPAIGN}`, { total_slots: 3 });
    const people = await Promise.all([1, 2, 3, 4, 5].map(() => customer()));
    const results = await Promise.all(people.map((p) => op.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: p.id })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 422)).toHaveLength(2);
    const slots = results.filter((r) => r.status === 201).map((r) => r.body.data.slot_number).sort();
    expect(slots).toEqual([1, 2, 3]);

    // Cancelling releases a slot.
    const first = results.find((r) => r.status === 201)!.body.data;
    await op.post(`/api/enrollments/${first.id}/cancel`, { reason: "Changed plans" });
    const late = results.find((r) => r.status === 422)!;
    const lateCustomer = people[results.indexOf(late)];
    const retry = await op.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: lateCustomer.id });
    expect(retry.status).toBe(201);
    expect(retry.body.data.slot_number).toBe(4);
  });

  it("runs the manual verification and cashback workflow with separation of duties", async () => {
    const { mm, op, fin, customer } = await setup();
    const referrer = await customer();
    const c = await customer();
    const enr = (await op.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: c.id, referral_code: referrer.referral_code })).body.data;
    expect(enr.referrer_customer_id).toBe(referrer.id);

    // Operators cannot verify; verification needs a completed service first.
    expect((await op.post(`/api/enrollments/${enr.id}/verify`, { decision: "verified" })).status).toBe(403);
    expect((await mm.post(`/api/enrollments/${enr.id}/verify`, { decision: "verified" })).status).toBe(422);

    const done = await op.post(`/api/enrollments/${enr.id}/complete-service`, { service_value: 420000 });
    expect(done.body.data.status).toBe("service_completed");
    expect(done.body.data.cashback_amount).toBe(232000);

    const verified = await mm.post(`/api/enrollments/${enr.id}/verify`, { decision: "verified" });
    expect(verified.body.data.status).toBe("verified");
    const payoutId = verified.body.data.payout_id;
    const referral = await mm.get(`/api/campaigns/${CAMPAIGN}/referrals`);
    expect(referral.body.data[0]).toMatchObject({ customer_id: referrer.id, qualified: 1 });

    // Finance cannot pay before approval; marketing manager approves; approver cannot pay.
    expect((await fin.post(`/api/cashback/${payoutId}/mark-paid`, { method: "momo", payment_reference: "MOMO-123", confirm_amount: 232000 })).status).toBe(409);
    expect((await fin.post(`/api/cashback/${payoutId}/approve`)).status).toBe(403);
    const approved = await mm.post(`/api/cashback/${payoutId}/approve`);
    expect(approved.body.data.status).toBe("approved");

    // An owner holds both permissions but still cannot pay a cashback they approved themselves.
    const owner = await clientAs(t, "owner");
    const rejected = await owner.post(`/api/cashback/${payoutId}/reject`, { reason: "Re-check amount" });
    expect(rejected.body.data.enrollment_status).toBe("verified");
    t.db.sqlite.prepare("UPDATE cashback_payouts SET status = 'pending' WHERE id = ?").run(payoutId);
    expect((await owner.post(`/api/cashback/${payoutId}/approve`)).body.data.approved_by).toBe(owner.userId);
    expect((await owner.post(`/api/cashback/${payoutId}/mark-paid`, { method: "momo", payment_reference: "MOMO-123", confirm_amount: 232000 })).status).toBe(422);

    expect((await fin.post(`/api/cashback/${payoutId}/mark-paid`, { method: "momo", payment_reference: "MOMO-123", confirm_amount: 200000 })).status).toBe(400);
    const paid = await fin.post(`/api/cashback/${payoutId}/mark-paid`, { method: "momo", payment_reference: "MOMO-123", confirm_amount: 232000 });
    expect(paid.status).toBe(200);
    expect(paid.body.data.status).toBe("paid");
    expect(paid.body.data.has_payment_reference).toBe(true);
    const raw = t.db.sqlite.prepare("SELECT payment_reference_enc FROM cashback_payouts WHERE id = ?").get(payoutId) as { payment_reference_enc: string };
    expect(raw.payment_reference_enc).not.toContain("MOMO-123");
    const enrollment = (await mm.get(`/api/enrollments/${enr.id}`)).body.data;
    expect(enrollment.status).toBe("cashback_paid");

    const list = await fin.get("/api/cashback");
    expect(list.body.totals.paid).toEqual({ count: 1, amount: 232000 });
    const csv = await (await fin.request("GET", "/api/cashback/export.csv")).text();
    expect(csv).not.toContain("MOMO-123");
  });
});

describe("creator collaborations", () => {
  it("requires disclosure for approval and verification, within a 7-day window", async () => {
    const { mm, op, customer } = await setup();
    const creator = (await op.post("/api/creators", { display_name: "Linh", primary_platform: "instagram", handle: "@linh.saigon", follower_count: 4200 })).body.data;
    expect(creator.handle).toBe("linh.saigon");
    expect(creator.follower_count_source).toBe("self_reported");
    expect((await mm.post(`/api/creators/${creator.id}/review`, { status: "approved" })).status).toBe(422);
    await op.patch(`/api/creators/${creator.id}`, { disclosure_agreed: true });
    expect((await mm.post(`/api/creators/${creator.id}/review`, { status: "approved" })).body.data.status).toBe("approved");

    const reviewDeliverable = await op.post(`/api/creators/${creator.id}/collaborations`, { campaign_id: CAMPAIGN, agreed_deliverables: [{ type: "google_review" }] });
    expect(reviewDeliverable.status).toBe(422);

    const collab = (await op.post(`/api/creators/${creator.id}/collaborations`, { campaign_id: CAMPAIGN, agreed_deliverables: [{ type: "instagram_reel", quantity: 1 }] })).body.data;
    expect(collab.status).toBe("agreed");

    const c = await customer();
    t.db.sqlite.prepare("UPDATE creators SET customer_id = ? WHERE id = ?").run(c.id, creator.id);
    const enr = (await op.post(`/api/campaigns/${CAMPAIGN}/enrollments`, { customer_id: c.id, creator_id: creator.id })).body.data;
    const serviceDate = "2027-03-01T03:00:00.000Z";
    const done = await op.post(`/api/enrollments/${enr.id}/complete-service`, { service_value: 300000, service_date: serviceDate });
    expect(done.body.data.status).toBe("pending_verification");
    const linked = (await op.get(`/api/collaborations/${collab.id}`)).body.data;
    expect(linked.verification_due_at).toBe("2027-03-08T03:00:00.000Z");
    expect(linked.enrollment_id).toBe(enr.id);

    // The enrollment cannot be verified while deliverables are unverified.
    expect((await mm.post(`/api/enrollments/${enr.id}/verify`, { decision: "verified" })).status).toBe(422);
    expect((await mm.post(`/api/collaborations/${collab.id}/verify`, { decision: "verified", disclosure_confirmed: true })).status).toBe(422);
    await op.post(`/api/collaborations/${collab.id}/deliverables`, { links: [{ url: "https://www.instagram.com/reel/abc", type: "instagram_reel" }] });
    expect((await mm.post(`/api/collaborations/${collab.id}/verify`, { decision: "verified", disclosure_confirmed: false })).status).toBe(422);
    const ok = await mm.post(`/api/collaborations/${collab.id}/verify`, { decision: "verified", disclosure_confirmed: true, notes: "Disclosure in caption" });
    expect(ok.body.data.status).toBe("verified");
    expect(ok.body.data.verification_state).toBe("closed");
    expect((await mm.post(`/api/enrollments/${enr.id}/verify`, { decision: "verified" })).body.data.status).toBe("verified");
  });

  it("keeps creator contact encrypted and lists overdue verifications", async () => {
    const { mm, op } = await setup();
    const cr = (await op.post("/api/creators", { display_name: "Vy", primary_platform: "tiktok", handle: "vy.nails", contact: "0987 654 321", disclosure_agreed: true })).body.data;
    expect(cr.contact_hint).toBe("***4321");
    expect(cr.contact_enc).toBeUndefined();
    await mm.post(`/api/creators/${cr.id}/review`, { status: "approved" });
    const col = (await op.post(`/api/creators/${cr.id}/collaborations`, { agreed_deliverables: [{ type: "tiktok_video" }] })).body.data;
    await op.post(`/api/collaborations/${col.id}/service-completed`, { service_date: new Date(Date.now() - 10 * 86_400_000).toISOString() });
    const overdue = await op.get("/api/collaborations?due=overdue");
    expect(overdue.body.data).toHaveLength(1);
    expect(overdue.body.data[0].verification_state).toBe("overdue");
    const reveal = await op.post(`/api/creators/${cr.id}/reveal-contact`, { reason: "Coordinate shoot" });
    expect(reveal.body.data.contact).toBe("0987 654 321");
    expect(reveal.body.data.payout_details).toBeNull();
  });
});

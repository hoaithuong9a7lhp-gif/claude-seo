import { describe, expect, it } from "vitest";
import {
  addDaysIso,
  calculateCashback,
  canTransition,
  eligibilityCriteriaSchema,
  evaluateEligibility,
  findReviewRequirements,
  normalizeArea,
  validateEconomics,
  verificationState,
  type EligibilityContext,
} from "../../shared/campaign";
import { CONTENT_LANGUAGES, CONTENT_PILLARS, DELIVERABLE_TYPES, humanize } from "../../shared/constants";
import { maskEmail, maskPhone } from "../../shared/format";
import { SYSTEM_ROLE_PERMISSIONS } from "../../shared/permissions";
import { findSimilar, normalizeForSimilarity, similarity } from "../../shared/similarity";
import { PILLAR_TEMPLATES } from "../../worker/integrations/templates";
import { parseWebhookMessages } from "../../worker/integrations/meta";
import { replyEligibility } from "../../worker/domain/community";
import { templateRunsOn } from "../../worker/domain/tasks";
import { mondayOf, weekStarts } from "../../worker/routes/analytics";
import { sniffMime } from "../../worker/routes/media";

const ECON = { max_service_value: 300000, effective_price: 68000, max_cashback: 232000 };

describe("cashback calculation", () => {
  it.each([
    [300000, 232000, 68000],
    [450000, 232000, 218000],
    [200000, 132000, 68000],
    [68000, 0, 68000],
    [0, 0, 0],
  ])("service %i VND -> cashback %i, customer pays %i", (service, cashback, net) => {
    const q = calculateCashback(service, ECON);
    expect(q.cashback).toBe(cashback);
    expect(q.customer_net_cost).toBe(net);
    expect(q.cashback).toBeLessThanOrEqual(ECON.max_cashback);
  });

  it("rejects negative values and inconsistent economics", () => {
    expect(() => calculateCashback(-1, ECON)).toThrow();
    expect(validateEconomics(ECON)).toEqual([]);
    expect(validateEconomics({ max_service_value: 200000, effective_price: 68000, max_cashback: 232000 }).length).toBeGreaterThan(0);
  });
});

describe("eligibility", () => {
  const ctx = (over: Partial<EligibilityContext> = {}): EligibilityContext => ({
    now: new Date("2027-01-10T00:00:00Z"),
    campaign: { status: "active", starts_at: "2027-01-01T00:00:00Z", ends_at: "2027-03-01T00:00:00Z", total_slots: 50 },
    slotsUsed: 10,
    customer: { customer_type: "local", self_reported_area: "Quận Tân Phú", marketing_consent: 0 },
    completedBookingsBefore: 0,
    alreadyEnrolled: false,
    hasActiveCollaboration: false,
    ...over,
  });

  it("passes a new local customer and explains each failed check", () => {
    const criteria = eligibilityCriteriaSchema.parse({ allowed_areas: ["Tan Phu", "Tân Bình"] });
    expect(evaluateEligibility(criteria, ctx()).eligible).toBe(true);
    const r = evaluateEligibility(criteria, ctx({ slotsUsed: 50, completedBookingsBefore: 2, alreadyEnrolled: true }));
    expect(r.eligible).toBe(false);
    expect(r.checks.filter((c) => !c.passed).map((c) => c.key).sort()).toEqual(["new_customer", "one_per_customer", "slots_available"]);
  });

  it("rejects self-referral and campaigns outside their window", () => {
    const criteria = eligibilityCriteriaSchema.parse({ requires_referral_code: true });
    expect(evaluateEligibility(criteria, ctx({ referralCode: { provided: true, valid: true, selfReferral: true } })).eligible).toBe(false);
    expect(evaluateEligibility(criteria, ctx({ referralCode: { provided: true, valid: true, selfReferral: false } })).eligible).toBe(true);
    expect(evaluateEligibility(criteria, ctx({ now: new Date("2027-04-01T00:00:00Z"), referralCode: { provided: true, valid: true, selfReferral: false } })).eligible).toBe(false);
  });

  it("normalises Vietnamese district names", () => {
    expect(normalizeArea("Quận Tân Phú")).toBe("tan phu");
    expect(normalizeArea("Q. Tân Bình")).toBe("tan binh");
    expect(normalizeArea("District 1")).toBe("1");
  });

  it("cannot express review or rating requirements", () => {
    expect(eligibilityCriteriaSchema.safeParse({ requires_google_review: true }).success).toBe(false);
    expect(findReviewRequirements({ deliverables: ["google_review", "rating"] })).toHaveLength(2);
    expect(DELIVERABLE_TYPES.some((d) => /review|rating/.test(d))).toBe(false);
  });
});

describe("verification window and transitions", () => {
  it("computes the 7-day window state", () => {
    const due = addDaysIso("2027-01-01T03:00:00.000Z", 7);
    expect(due).toBe("2027-01-08T03:00:00.000Z");
    expect(verificationState({ status: "submitted", verification_due_at: due }, new Date("2027-01-02T00:00:00Z"))).toBe("on_track");
    expect(verificationState({ status: "submitted", verification_due_at: due }, new Date("2027-01-07T00:00:00Z"))).toBe("due_soon");
    expect(verificationState({ status: "submitted", verification_due_at: due }, new Date("2027-01-09T00:00:00Z"))).toBe("overdue");
    expect(verificationState({ status: "verified", verification_due_at: due }, new Date("2027-01-09T00:00:00Z"))).toBe("closed");
  });

  it("only allows the manual workflow order", () => {
    expect(canTransition("enrolled", "cashback_paid")).toBe(false);
    expect(canTransition("enrolled", "service_completed")).toBe(true);
    expect(canTransition("verified", "cashback_approved")).toBe(true);
    expect(canTransition("cashback_paid", "cancelled")).toBe(false);
  });
});

describe("separation of duties", () => {
  it("keeps approving and paying cashback in different roles", () => {
    expect(SYSTEM_ROLE_PERMISSIONS.marketing_manager).toContain("cashback:approve");
    expect(SYSTEM_ROLE_PERMISSIONS.marketing_manager).not.toContain("cashback:pay");
    expect(SYSTEM_ROLE_PERMISSIONS.finance).toContain("cashback:pay");
    expect(SYSTEM_ROLE_PERMISSIONS.finance).not.toContain("cashback:approve");
    expect(SYSTEM_ROLE_PERMISSIONS.content_creator).not.toContain("content:approve");
  });
});

describe("duplicate detection", () => {
  it("ignores accents, hashtags and links; flags near copies", () => {
    expect(normalizeForSimilarity("Móng ĐỎ #celie https://x.y/z")).toBe("mong do");
    const a = "Bộ móng retro đỏ cherry cho cuối tuần ở Tân Phú, hẹn bạn ở studio";
    expect(similarity(a, `${a}!`)).toBeGreaterThan(0.85);
    expect(similarity(a, "Hướng dẫn chăm sóc móng gel tại nhà sau ba ngày")).toBeLessThan(0.3);
    const matches = findSimilar([a], [{ id: "c1", title: "Old", texts: ["", a, ""] }], 0.55);
    expect(matches[0]).toMatchObject({ id: "c1" });
  });
});

describe("caption templates", () => {
  it("has two variants per pillar in every content language", () => {
    for (const pillar of CONTENT_PILLARS) {
      expect(PILLAR_TEMPLATES[pillar]).toHaveLength(2);
      for (const variant of PILLAR_TEMPLATES[pillar]) for (const lang of CONTENT_LANGUAGES) expect(variant[lang].trim().length).toBeGreaterThan(10);
    }
  });
});

describe("Meta webhooks and messaging window", () => {
  it("parses inbound messages and skips echoes", () => {
    const msgs = parseWebhookMessages({
      object: "instagram",
      entry: [{ id: "IG1", messaging: [{ sender: { id: "U1" }, timestamp: 1767225600000, message: { mid: "m1", text: "hi" } }, { sender: { id: "IG1" }, message: { mid: "m2", text: "echo", is_echo: true } }] }],
    });
    expect(msgs).toEqual([{ channel: "instagram", account_id: "IG1", sender_id: "U1", message_id: "m1", text: "hi", timestamp: "2026-01-01T00:00:00.000Z" }]);
    expect(parseWebhookMessages({ object: "user" })).toEqual([]);
  });

  it("allows API replies only inside the 24-hour window on connected accounts", () => {
    const now = new Date("2027-01-02T00:00:00Z");
    const inquiry = { channel: "facebook_page", external_user_id: "U1", last_inbound_at: "2027-01-01T06:00:00Z" };
    expect(replyEligibility(inquiry, { status: "active" }, true, now).can_send_via_api).toBe(true);
    expect(replyEligibility({ ...inquiry, last_inbound_at: "2026-12-30T00:00:00Z" }, { status: "active" }, true, now).can_send_via_api).toBe(false);
    expect(replyEligibility(inquiry, { status: "active" }, false, now).reason).toMatch(/not configured/);
    expect(replyEligibility({ ...inquiry, channel: "zalo" }, { status: "active" }, true, now).can_send_via_api).toBe(false);
  });
});

describe("helpers", () => {
  it("masks contact details", () => {
    expect(maskPhone("+84901234567")).toBe("***-***-4567");
    expect(maskEmail("linh@example.com")).toBe("l***@example.com");
  });

  it("schedules templates by recurrence", () => {
    expect(templateRunsOn({ recurrence: "weekdays", weekday: null }, "2027-01-04")).toBe(true); // Monday
    expect(templateRunsOn({ recurrence: "weekdays", weekday: null }, "2027-01-09")).toBe(false); // Saturday
    expect(templateRunsOn({ recurrence: "weekly", weekday: 1 }, "2027-01-04")).toBe(true);
    expect(templateRunsOn({ recurrence: "weekly", weekday: 1 }, "2027-01-05")).toBe(false);
  });

  it("buckets weeks from Monday", () => {
    expect(mondayOf("2027-01-07")).toBe("2027-01-04");
    expect(mondayOf("2027-01-04")).toBe("2027-01-04");
    expect(weekStarts("2027-01-01", "2027-01-20")).toEqual(["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18"]);
  });

  it("detects real media types from magic bytes", () => {
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffMime(new TextEncoder().encode("RIFF____WEBPVP8 "))).toBe("image/webp");
    expect(sniffMime(new TextEncoder().encode("____ftypisom____"))).toBe("video/mp4");
    expect(sniffMime(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
  });
});

describe("humanize", () => {
  it("turns enum values into labels and keeps proper capitalisation", () => {
    expect(humanize("google_maps")).toBe("Google maps");
    expect(humanize("instagram_dm")).toBe("Instagram DM");
    expect(humanize("vip")).toBe("VIP");
    expect(humanize("tiktok")).toBe("TikTok");
    expect(humanize("zalo_oa")).toBe("Zalo OA");
    expect(humanize(null)).toBe("");
  });
});

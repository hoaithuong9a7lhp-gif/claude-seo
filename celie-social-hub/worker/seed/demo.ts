/**
 * Demo dataset for local development, staging and walkthroughs.
 *
 * Everything here is fictional and marked as such:
 *   - staff accounts use the reserved-looking domain @celie.demo and must change their password;
 *   - customer e-mails use example.com / example.org (RFC 2606); no phone numbers are generated;
 *   - every customer carries the tag "demo";
 *   - social metrics are "manual_entry" rows, never presented as Meta Insights;
 *   - no social profile is connected and no publish job is created, so nothing pretends an external
 *     API call succeeded. Published demo posts were posted by hand (their manual posting tasks are done).
 *
 * The dataset is anchored to `now`, so the dashboard, task plan and verification windows look current.
 * It is generated through the same tables and rules the API uses (campaign economics, slot numbers,
 * the 7-day verification window, separation of duties for cashback).
 */
import { addDaysIso, calculateCashback, eligibilityCriteriaSchema, evaluateEligibility } from "../../shared/campaign";
import { dateInZone, maskEmail } from "../../shared/format";
import type { Env } from "../env";
import { auditSystem } from "../lib/audit";
import { PBKDF2_ITERATIONS, blindIndex, encrypt, hashPassword, normalizeEmail } from "../lib/crypto";
import { all, first, insert, run } from "../lib/db";
import { newTemporaryPassword } from "../lib/ids";
import { generateDailyPlan } from "../domain/tasks";

export const DEMO_TAG = "demo";
export const DEMO_OWNER_ID = "usr_demo_owner";
const DAY = 86_400_000;
const BRANCH = "br_tanphu";
const CAMPAIGN = "cmp_first_celie_girls";

export interface DemoSeedOptions {
  now?: Date;
  /** PBKDF2 iterations for demo passwords (tests use fewer). */
  passwordIterations?: number;
  /** Seeding is refused when APP_ENV is "production" unless this is set. */
  allowProduction?: boolean;
}

export interface DemoSeedResult {
  users: { email: string; role_id: string; display_name: string; password: string }[];
  counts: Record<string, number>;
}

/** Small deterministic PRNG (mulberry32) so every run produces the same shape of data. */
function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
  };
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "");

// ---------------------------------------------------------------------------
// Fixed reference data
// ---------------------------------------------------------------------------

const USERS = [
  { id: DEMO_OWNER_ID, role_id: "owner", display_name: "Linh (Owner)", email: "owner@celie.demo" },
  { id: "usr_demo_admin", role_id: "admin", display_name: "Hoàng Anh", email: "admin@celie.demo" },
  { id: "usr_demo_mm", role_id: "marketing_manager", display_name: "Minh Thư", email: "marketing@celie.demo" },
  { id: "usr_demo_cc", role_id: "content_creator", display_name: "Bảo Ngọc", email: "content@celie.demo" },
  { id: "usr_demo_op", role_id: "community_operator", display_name: "Thanh Vy", email: "community@celie.demo" },
  { id: "usr_demo_fin", role_id: "finance", display_name: "Quốc Huy", email: "finance@celie.demo" },
  { id: "usr_demo_an", role_id: "analyst", display_name: "Gia Hân", email: "analyst@celie.demo" },
] as const;
const OWNER = "usr_demo_owner";
const MM = "usr_demo_mm";
const CC = "usr_demo_cc";
const OP = "usr_demo_op";
const FIN = "usr_demo_fin";

const SERVICES = [
  { id: "svc_demo_gel", name: "Sơn gel trơn", name_en: "Classic gel polish", category: "gel", duration_min: 60, price: 180000 },
  { id: "svc_demo_french", name: "Gel French cổ điển", name_en: "Retro French gel", category: "gel", duration_min: 75, price: 250000 },
  { id: "svc_demo_art", name: "Vẽ móng retro", name_en: "Retro nail art set", category: "nail_art", duration_min: 90, price: 300000 },
  { id: "svc_demo_cateye", name: "Gel mắt mèo", name_en: "Cat-eye gel", category: "gel", duration_min: 75, price: 280000 },
  { id: "svc_demo_ext", name: "Úp móng gel", name_en: "Gel extensions", category: "extensions", duration_min: 120, price: 350000 },
  { id: "svc_demo_pedi", name: "Pedicure spa", name_en: "Spa pedicure", category: "pedicure", duration_min: 60, price: 220000 },
  { id: "svc_demo_care", name: "Chăm sóc da tay", name_en: "Hand care ritual", category: "care", duration_min: 45, price: 150000 },
  { id: "svc_demo_mani", name: "Manicure cơ bản", name_en: "Basic manicure", category: "manicure", duration_min: 45, price: 120000 },
  { id: "svc_demo_removal", name: "Tháo gel", name_en: "Gel removal", category: "other", duration_min: 20, price: 50000 },
] as const;
type Service = (typeof SERVICES)[number];
const CAMPAIGN_SERVICES: Service[] = [SERVICES[0], SERVICES[1], SERVICES[2], SERVICES[3], SERVICES[4], SERVICES[5]];
const TECHNICIANS = ["Ngân", "Thảo", "Vy"] as const;

const PROFILES = [
  {
    id: "sp_demo_fb",
    platform: "facebook_page",
    display_name: "Celie Nail Studio",
    account_owner: "Celie Nail Studio (business Page)",
    account_type: "business",
    preferred_language: "vi",
    target_community: "Tân Phú and Tân Bình neighbours",
    assigned_operator_id: OP,
    connection_method: "meta_oauth",
    connection_status: "not_connected",
    owner_authorization_at: null,
    content_schedule: { days: [1, 3, 5], times: ["19:30"], posts_per_week: 3 },
    internal_notes: "Connect through Meta OAuth once the app review is approved.",
  },
  {
    id: "sp_demo_ig",
    platform: "instagram_business",
    display_name: "@celienailstudio",
    account_owner: "Celie Nail Studio (business account)",
    account_type: "business",
    preferred_language: "en",
    target_community: "Nail-art fans, expats and visitors in Saigon",
    assigned_operator_id: CC,
    connection_method: "meta_oauth",
    connection_status: "not_connected",
    owner_authorization_at: null,
    content_schedule: { days: [2, 4, 6], times: ["12:00", "20:00"], posts_per_week: 4 },
    internal_notes: null,
  },
  {
    id: "sp_demo_founder",
    platform: "facebook_personal",
    display_name: "Linh – founder's personal profile",
    account_owner: "Linh (studio founder)",
    account_type: "personal",
    preferred_language: "vi",
    target_community: "Friends, family and neighbours",
    assigned_operator_id: OWNER,
    connection_method: "manual",
    connection_status: "manual",
    owner_authorization_at: "AUTH",
    content_schedule: { days: [0], times: ["20:00"], posts_per_week: 1 },
    internal_notes: "Linh posts herself. The hub only prepares approved drafts and a reminder task.",
  },
  {
    id: "sp_demo_tiktok",
    platform: "tiktok",
    display_name: "@celie.nails",
    account_owner: "Celie Nail Studio",
    account_type: "business",
    preferred_language: "vi",
    target_community: "Gen Z in western Saigon",
    assigned_operator_id: CC,
    connection_method: "manual",
    connection_status: "manual",
    owner_authorization_at: null,
    content_schedule: { days: [2, 5], times: ["18:00"], posts_per_week: 2 },
    internal_notes: null,
  },
  {
    id: "sp_demo_zalo",
    platform: "zalo_oa",
    display_name: "Celie Nail Studio OA",
    account_owner: "Celie Nail Studio",
    account_type: "business",
    preferred_language: "vi",
    target_community: "Customers who follow the Official Account",
    assigned_operator_id: OP,
    connection_method: "manual",
    connection_status: "manual",
    owner_authorization_at: null,
    content_schedule: null,
    internal_notes: "Used for one-to-one booking confirmations with customers who opted in.",
  },
] as const;

const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Võ", "Đặng", "Bùi", "Đỗ", "Ngô", "Dương", "Lý", "Trương"];
const GIVEN = [
  "Thảo Vy", "Ngọc Hân", "Khánh Linh", "Minh Châu", "Bảo Anh", "Phương Uyên", "Thu Trang", "Gia Bảo", "Mỹ Duyên", "Kim Ngân",
  "Hoài An", "Quỳnh Như", "Tuyết Mai", "Diễm My", "Thanh Tâm", "Lan Chi", "Ngọc Trâm", "Yến Nhi", "Hà My", "Cẩm Tú",
  "Thùy Dương", "Bích Ngọc", "Hồng Nhung", "Mai Anh", "Khánh Vy", "Tường Vi", "Ánh Dương", "Thiên Kim", "Như Ý", "Kiều Oanh",
  "Minh Ngọc", "Ngọc Ánh", "Hải Yến", "Bảo Trân", "Thục Đoan", "Vân Khánh", "Phương Thảo", "Huyền Trân", "Đan Thanh", "Mộc Miên",
  "Thanh Hương", "Uyển Nhi",
];
const LOCAL_AREAS = ["Tân Phú", "Tân Phú", "Tân Phú", "Tân Phú", "Tân Phú", "Tân Bình", "Tân Bình", "Bình Tân", "Bình Tân", "Quận 11", "Quận 6", "Gò Vấp"];
const LOCAL_SOURCES = ["walk_in", "facebook", "facebook", "facebook", "instagram", "instagram", "instagram", "tiktok", "tiktok", "zalo", "zalo", "google_maps", "event"] as const;
const INTERNATIONAL = [
  { name: "Emma Walsh", country: "IE", lang: "en", area: "Quận 1 (hotel)", source: "instagram" },
  { name: "Sophie Laurent", country: "FR", lang: "en", area: "Quận 3", source: "google_maps" },
  { name: "Mia Tanaka", country: "JP", lang: "ja", area: "Quận 7", source: "hotel_partner" },
  { name: "Ji-woo Park", country: "KR", lang: "ko", area: "Tân Phú", source: "instagram" },
  { name: "Chen Xiaoyu", country: "TW", lang: "zh", area: "Tân Bình", source: "website" },
  { name: "Lim Wei Ling", country: "SG", lang: "en", area: "Quận 1 (hotel)", source: "hotel_partner" },
  { name: "Hannah Becker", country: "DE", lang: "en", area: "Quận 3", source: "google_maps" },
  { name: "Olivia Brown", country: "AU", lang: "en", area: "Tân Phú", source: "walk_in" },
  { name: "Zhang Yiran", country: "CN", lang: "zh", area: "Quận 5", source: "website" },
  { name: "Seo-yeon Kim", country: "KR", lang: "ko", area: "Quận 7", source: "instagram" },
  { name: "Ava Thompson", country: "US", lang: "en", area: "Thảo Điền", source: "google_maps" },
  { name: "Nora Jensen", country: "DK", lang: "en", area: "Quận 1 (hotel)", source: "hotel_partner" },
  { name: "Wang Shu", country: "HK", lang: "zh", area: "Tân Bình", source: "instagram" },
  { name: "Yui Sato", country: "JP", lang: "ja", area: "Quận 1 (hotel)", source: "website" },
] as const;
const NOTES = [
  "Prefers almond shape and soft nude tones.",
  "Sensitive cuticles: use a gentle pusher, no cutting.",
  "Asked about a cherry-red retro set for a wedding next month.",
  "Comes after work; prefers 18:00 or later.",
  "Allergic reaction to one brand of top coat in the past; check before using.",
  "Likes to see the colour chart before choosing.",
];
/** How each kind of customer usually books (people who found us on Maps or via a hotel tend to call). */
const BOOKING_SOURCE: Record<string, string> = {
  walk_in: "walk_in",
  event: "walk_in",
  google_maps: "phone",
  hotel_partner: "phone",
  facebook: "facebook",
  instagram: "instagram",
  zalo: "zalo",
  website: "website",
  referral: "referral",
  creator: "creator",
};

/** Enrollment plan for "The First Celie Girls", in slot order. Offsets are days relative to today. */
type EnrollmentPlan = {
  status: "cashback_paid" | "cashback_approved" | "verified" | "pending_verification" | "service_completed" | "enrolled" | "cancelled" | "rejected";
  enroll: number;
  service?: number;
  upcoming?: number;
  international?: boolean;
  creator?: "A" | "B" | "C" | "D";
  referredBySlot?: number;
};
const ENROLLMENT_PLAN: EnrollmentPlan[] = [
  { status: "cashback_paid", enroll: -22, service: -20 },
  { status: "cashback_paid", enroll: -22, service: -19 },
  { status: "cashback_paid", enroll: -21, service: -18, creator: "A" },
  { status: "cashback_paid", enroll: -20, service: -17, international: true },
  { status: "cashback_paid", enroll: -19, service: -16, referredBySlot: 1 },
  { status: "cashback_paid", enroll: -18, service: -15 },
  { status: "cashback_approved", enroll: -17, service: -14 },
  { status: "cashback_approved", enroll: -16, service: -12, referredBySlot: 2 },
  { status: "cancelled", enroll: -16 },
  { status: "cashback_approved", enroll: -15, service: -11 },
  { status: "verified", enroll: -14, service: -10 },
  { status: "rejected", enroll: -13, service: -9 },
  { status: "verified", enroll: -12, service: -7, referredBySlot: 3 },
  { status: "pending_verification", enroll: -12, service: -8, creator: "D" },
  { status: "pending_verification", enroll: -10, service: -6, creator: "B", referredBySlot: 1 },
  { status: "service_completed", enroll: -9, service: -4 },
  { status: "pending_verification", enroll: -8, service: -2, creator: "C", international: true },
  { status: "service_completed", enroll: -6, service: -1 },
  { status: "enrolled", enroll: -5, upcoming: 1 },
  { status: "enrolled", enroll: -4, upcoming: 2, referredBySlot: 4 },
  { status: "enrolled", enroll: -3, upcoming: 3, international: true },
  { status: "enrolled", enroll: -2, upcoming: 5 },
  { status: "enrolled", enroll: -1 },
];

// ---------------------------------------------------------------------------
// Seeder
// ---------------------------------------------------------------------------

export async function seedDemo(env: Env, opts: DemoSeedOptions = {}): Promise<DemoSeedResult> {
  if (env.APP_ENV === "production" && !opts.allowProduction) throw new Error("Refusing to load demo data into a production environment.");
  if (await first(env.DB, `SELECT id FROM users WHERE id = ?`, [DEMO_OWNER_ID])) throw new Error("Demo data is already loaded in this database.");
  const existing = await first<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM campaign_enrollments WHERE campaign_id = ?`, [CAMPAIGN]);
  if ((existing?.n ?? 0) > 0) throw new Error("The First Celie Girls already has enrollments. Load demo data into a fresh database.");

  const now = opts.now ?? new Date();
  const rnd = prng(0xce11e);
  const today = dateInZone(now);
  const dayStart = Date.parse(`${today}T00:00:00+07:00`);
  /** ISO instant at studio-local hh:mm, `offset` days from today. */
  const at = (offset: number, h = 10, m = 0) => new Date(dayStart + offset * DAY + (h * 60 + m) * 60_000).toISOString();
  const dateAt = (offset: number) => dateInZone(new Date(dayStart + offset * DAY + 12 * 3_600_000));
  const counts: Record<string, number> = {};
  const add = async (table: string, row: Record<string, unknown>) => {
    await insert(env.DB, table, row);
    counts[table] = (counts[table] ?? 0) + 1;
  };
  const created = at(-60, 9);

  // --- Users -----------------------------------------------------------------
  const users: DemoSeedResult["users"] = [];
  for (const u of USERS) {
    const password = newTemporaryPassword();
    await add("users", {
      id: u.id,
      email: u.email,
      display_name: u.display_name,
      password_hash: await hashPassword(password, opts.passwordIterations ?? PBKDF2_ITERATIONS),
      role_id: u.role_id,
      branch_id: null,
      status: "active",
      must_change_password: 1,
      created_at: created,
      updated_at: created,
    });
    users.push({ email: u.email, role_id: u.role_id, display_name: u.display_name, password });
  }

  // --- Branch, campaign and services ---------------------------------------
  await run(env.DB, `UPDATE branches SET status = 'active', opening_date = ?, updated_at = ? WHERE id = ?`, [dateAt(-35), at(-35, 8), BRANCH]);
  const campaignRow = await first<{ eligibility_criteria: string; total_slots: number; max_service_value: number; effective_price: number; max_cashback: number }>(
    env.DB,
    `SELECT eligibility_criteria, total_slots, max_service_value, effective_price, max_cashback FROM campaigns WHERE id = ?`,
    [CAMPAIGN],
  );
  if (!campaignRow) throw new Error("Campaign 'The First Celie Girls' is missing; apply the migrations first.");
  const econ = { max_service_value: campaignRow.max_service_value, effective_price: campaignRow.effective_price, max_cashback: campaignRow.max_cashback };
  const criteria = eligibilityCriteriaSchema.parse(JSON.parse(campaignRow.eligibility_criteria));
  const campaignStart = at(-24, 8);
  const campaignEnd = at(45, 22);
  await run(env.DB, `UPDATE campaigns SET status = 'active', starts_at = ?, ends_at = ?, created_by = ?, created_at = ?, updated_at = ? WHERE id = ?`, [campaignStart, campaignEnd, OWNER, at(-30, 9), campaignStart, CAMPAIGN]);

  for (const s of SERVICES) await add("services", { ...s, branch_id: BRANCH, active: 1, created_at: created, updated_at: created });

  // --- Social profiles and manual metrics ------------------------------------
  for (const p of PROFILES) {
    await add("social_profiles", {
      ...p,
      branch_id: BRANCH,
      owner_authorization_at: p.owner_authorization_at ? at(-45, 9) : null,
      authorized_permissions: [],
      profile_url: null,
      status: "active",
      created_by: OWNER,
      created_at: at(-45, 9),
      updated_at: at(-45, 9),
    });
  }
  const growth: Record<string, { start: number; step: number; reach: number }> = {
    sp_demo_fb: { start: 140, step: 52, reach: 900 },
    sp_demo_ig: { start: 90, step: 85, reach: 1400 },
    sp_demo_tiktok: { start: 35, step: 160, reach: 4200 },
  };
  for (const [profileId, g] of Object.entries(growth)) {
    for (let w = 9; w >= 0; w--) {
      const k = 9 - w;
      const followers = g.start + Math.round(g.step * k * (0.85 + rnd.next() * 0.3));
      const reach = Math.round(g.reach * (0.6 + k * 0.12) * (0.8 + rnd.next() * 0.4));
      await add("social_metrics", {
        id: `met_demo_${profileId.slice(8)}_${String(k).padStart(2, "0")}`,
        social_profile_id: profileId,
        metric_date: dateAt(-7 * w),
        followers,
        reach,
        impressions: Math.round(reach * (1.4 + rnd.next() * 0.4)),
        engagements: Math.round(reach * (0.04 + rnd.next() * 0.03)),
        profile_views: Math.round(reach * 0.05),
        source: "manual_entry",
        recorded_by: profileId === "sp_demo_ig" || profileId === "sp_demo_tiktok" ? CC : OP,
        created_at: at(-7 * w, 17),
      });
    }
  }

  // --- Customers ---------------------------------------------------------------
  type Role = "campaign" | "regular" | "upcoming" | "lead";
  interface DemoCustomer {
    id: string;
    type: "local" | "international";
    name: string;
    email: string | null;
    lang: string;
    area: string;
    country: string | null;
    source: string;
    created: number;
    role: Role;
    slot?: number;
    referral_code: string;
    referred_by?: string;
    lead_status: string;
    consent: string[];
    tags: string[];
  }
  const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const codes = new Set<string>();
  const referralCode = () => {
    for (;;) {
      const code = `CELIE-${Array.from({ length: 6 }, () => rnd.pick(codeAlphabet.split(""))).join("")}`;
      if (!codes.has(code)) {
        codes.add(code);
        return code;
      }
    }
  };

  // Role assignment: 20 local + 3 international campaign participants, 10 regulars, 6 upcoming, 17 leads.
  const localRoles: Role[] = [...Array<Role>(20).fill("campaign"), ...Array<Role>(7).fill("regular"), ...Array<Role>(4).fill("upcoming"), ...Array<Role>(11).fill("lead")];
  const intlRoles: Role[] = [...Array<Role>(3).fill("campaign"), ...Array<Role>(3).fill("regular"), ...Array<Role>(2).fill("upcoming"), ...Array<Role>(6).fill("lead")];
  const customers: DemoCustomer[] = [];
  GIVEN.forEach((given, i) => {
    const name = `${FAMILY[i % FAMILY.length]} ${given}`;
    const role = localRoles[i];
    customers.push({
      id: `cus_demo_l${String(i + 1).padStart(2, "0")}`,
      type: "local",
      name,
      email: rnd.chance(0.7) ? `${slug(name)}.${i + 1}@${rnd.pick(["example.com", "example.org", "example.net"])}` : null,
      lang: "vi",
      area: rnd.pick(LOCAL_AREAS),
      country: "VN",
      source: rnd.pick(LOCAL_SOURCES),
      created: role === "regular" ? -rnd.int(34, 70) : role === "campaign" ? -rnd.int(25, 40) : -rnd.int(1, 45),
      role,
      referral_code: referralCode(),
      lead_status: "new",
      consent: [],
      tags: [DEMO_TAG],
    });
  });
  INTERNATIONAL.forEach((p, i) => {
    const role = intlRoles[i];
    customers.push({
      id: `cus_demo_i${String(i + 1).padStart(2, "0")}`,
      type: "international",
      name: p.name,
      email: `${slug(p.name)}@example.com`,
      lang: p.lang,
      area: p.area,
      country: p.country,
      source: p.source,
      created: role === "regular" ? -rnd.int(30, 50) : role === "campaign" ? -rnd.int(25, 30) : -rnd.int(1, 20),
      role,
      referral_code: referralCode(),
      lead_status: "new",
      consent: [],
      tags: [DEMO_TAG, "visitor"],
    });
  });

  // Campaign participants in slot order (international ones where the plan says so).
  const localParticipants = customers.filter((c) => c.type === "local" && c.role === "campaign");
  const intlParticipants = customers.filter((c) => c.type === "international" && c.role === "campaign");
  const participants = ENROLLMENT_PLAN.map((plan, i) => {
    const cu = plan.international ? intlParticipants.shift()! : localParticipants.shift()!;
    cu.slot = i + 1;
    cu.created = Math.min(cu.created, plan.enroll - rnd.int(1, 4));
    cu.tags.push("first-celie-girls");
    return cu;
  });
  for (const [i, plan] of ENROLLMENT_PLAN.entries()) {
    if (plan.referredBySlot) {
      const cu = participants[i];
      cu.referred_by = participants[plan.referredBySlot - 1].id;
      cu.source = "referral";
    }
  }

  // Lead statuses, consent and follow-ups.
  const leadStatuses = ["new", "new", "new", "new", "new", "new", "contacted", "contacted", "contacted", "contacted", "interested", "interested", "interested", "interested", "lost", "lost", "inactive"];
  let leadIdx = 0;
  let regularIdx = 0;
  for (const cu of customers) {
    if (cu.role === "lead") cu.lead_status = leadStatuses[leadIdx++ % leadStatuses.length];
    if (cu.role === "regular") cu.lead_status = regularIdx++ < 2 ? "vip" : "customer";
    if (cu.role === "upcoming") cu.lead_status = "booked";
    const consentP = cu.role === "lead" && (cu.lead_status === "lost" || cu.lead_status === "inactive") ? 0.2 : cu.role === "campaign" ? 0.7 : 0.6;
    if (rnd.chance(consentP)) {
      const pool = cu.type === "international" ? ["instagram_dm", "messenger", "email"] : ["zalo", "zalo", "messenger", "instagram_dm"];
      const channels = new Set<string>([rnd.pick(pool)]);
      if (rnd.chance(0.4)) channels.add(rnd.pick(pool));
      if (cu.email && rnd.chance(0.3)) channels.add("email");
      cu.consent = [...channels].filter((ch) => ch !== "email" || cu.email);
    }
    if (cu.role === "regular" && rnd.chance(0.5)) cu.tags.push(rnd.pick(["nail-art", "office-worker", "refill-every-3-weeks"]));
    if (cu.role === "lead" && rnd.chance(0.4)) cu.tags.push(rnd.pick(["student", "nail-art", "wedding"]));
  }

  // Enrollment-driven lead statuses are set after bookings; first insert the customers.
  let followUpDue = 0;
  let withdrawnDone = false;
  let notesIdx = 0;
  for (const cu of customers) {
    const createdAt = at(cu.created, rnd.int(9, 19), rnd.pick([0, 15, 30, 45]));
    const email = cu.email ? normalizeEmail(cu.email) : null;
    const consenting = cu.consent.length > 0;
    let nextFollowUp: string | null = null;
    let lastContacted: string | null = null;
    if (cu.role === "lead" && ["contacted", "interested"].includes(cu.lead_status)) lastContacted = at(-rnd.int(1, 5), rnd.int(10, 18));
    if (consenting && (cu.role === "lead" || cu.role === "regular") && cu.lead_status !== "lost" && cu.lead_status !== "inactive") {
      nextFollowUp = followUpDue < 6 ? at(-rnd.int(0, 2), 9) : at(rnd.int(1, 8), 9);
      followUpDue++;
    }
    const withdraw = !withdrawnDone && cu.role === "lead" && consenting && cu.lead_status === "contacted";
    const isStay = cu.type === "international";
    const stayStart = isStay ? dateAt(cu.created + 1) : null;
    const stayEnd = isStay ? dateAt(cu.created + rnd.int(8, 21)) : null;
    await add("customers", {
      id: cu.id,
      branch_id: BRANCH,
      customer_type: cu.type,
      display_name: cu.name,
      phone_enc: null,
      phone_hash: null,
      phone_hint: null,
      email_enc: await encrypt(env, email),
      email_hash: await blindIndex(env, email),
      email_hint: email ? maskEmail(email) : null,
      zalo_enc: null,
      social_handle: cu.role !== "lead" && rnd.chance(0.35) ? `@${slug(cu.name).replace(/\./g, "_")}_demo` : null,
      preferred_language: cu.lang,
      self_reported_area: cu.area,
      country: cu.country,
      stay_start: stayStart,
      stay_end: stayEnd,
      acquisition_source: cu.source,
      acquisition_detail: cu.source === "hotel_partner" ? "Concierge recommendation (demo)" : cu.source === "event" ? "Tân Phú weekend market stall" : null,
      preferences: rnd.chance(0.3) ? { shape: rnd.pick(["almond", "square", "oval", "coffin"]), finish: rnd.pick(["glossy", "matte", "chrome"]) } : {},
      tags: cu.tags,
      marketing_consent: withdraw ? 0 : consenting ? 1 : 0,
      consent_channels: withdraw ? [] : cu.consent,
      consent_updated_at: consenting ? (withdraw ? at(-5, 15) : createdAt) : null,
      lead_status: cu.lead_status,
      referral_code: cu.referral_code,
      referred_by_customer_id: null, // set below, once every referrer exists
      data_source: cu.source === "walk_in" ? "walk_in" : cu.source === "website" ? "self_submitted_form" : "manual_entry",
      next_follow_up_at: withdraw ? null : nextFollowUp,
      last_contacted_at: lastContacted,
      notes_enc: rnd.chance(0.25) ? await encrypt(env, NOTES[notesIdx++ % NOTES.length]) : null,
      created_by: OP,
      created_at: createdAt,
      updated_at: createdAt,
    });
    if (consenting) {
      const source = cu.source === "website" ? "web_form" : cu.source === "walk_in" || cu.role === "campaign" ? "in_person" : "direct_message";
      await add("consent_events", { id: `cev_demo_${cu.id.slice(9)}`, customer_id: cu.id, action: "granted", channels: cu.consent, source, evidence: null, recorded_by: OP, created_at: createdAt });
      if (withdraw) {
        withdrawnDone = true;
        await add("consent_events", {
          id: `cev_demo_${cu.id.slice(9)}_w`,
          customer_id: cu.id,
          action: "withdrawn",
          channels: cu.consent,
          source: "direct_message",
          evidence: "Asked us by message not to send offers (demo)",
          recorded_by: OP,
          created_at: at(-5, 15),
        });
      }
    }
  }

  for (const cu of customers) if (cu.referred_by) await run(env.DB, `UPDATE customers SET referred_by_customer_id = ? WHERE id = ?`, [cu.referred_by, cu.id]);

  // --- Bookings ----------------------------------------------------------------
  let bookingSeq = 0;
  const booking = async (b: { customer?: DemoCustomer | null; service: Service; when: string; status: string; enrollmentId?: string | null; source?: string; notes?: string | null }) => {
    const id = `bk_demo_${String(++bookingSeq).padStart(3, "0")}`;
    const createdAt = new Date(Math.min(Date.parse(b.when) - 2 * DAY, now.getTime() - 3_600_000)).toISOString();
    await add("bookings", {
      id,
      branch_id: BRANCH,
      customer_id: b.customer?.id ?? null,
      service_id: b.service.id,
      service_name: b.service.name,
      scheduled_at: b.when,
      duration_min: b.service.duration_min,
      technician: rnd.pick(TECHNICIANS),
      status: b.status,
      source: b.source ?? (b.customer ? (BOOKING_SOURCE[b.customer.source] ?? "other") : "walk_in"),
      price_quoted: b.service.price,
      price_final: b.status === "completed" ? b.service.price : null,
      campaign_enrollment_id: b.enrollmentId ?? null,
      notes: b.notes ?? null,
      created_by: OP,
      created_at: createdAt,
      updated_at: b.status === "completed" || b.status === "cancelled" || b.status === "no_show" ? b.when : createdAt,
    });
    return id;
  };

  for (const cu of customers.filter((c) => c.role === "regular")) {
    const visits = cu.lead_status === "vip" ? 3 : rnd.int(1, 2);
    let day = cu.created + rnd.int(0, 3);
    for (let v = 0; v < visits && day < 0; v++) {
      await booking({ customer: cu, service: rnd.pick(SERVICES.slice(0, 8)), when: at(day, rnd.pick([10, 11, 14, 15, 16, 18, 19])), status: "completed" });
      day += rnd.int(10, 21);
    }
    if (rnd.chance(0.4)) await booking({ customer: cu, service: rnd.pick(SERVICES.slice(0, 7)), when: at(rnd.int(1, 7), rnd.pick([10, 14, 17, 19])), status: "confirmed" });
  }
  for (const [i, cu] of customers.filter((c) => c.role === "upcoming").entries()) {
    await booking({ customer: cu, service: rnd.pick(SERVICES.slice(0, 7)), when: at(rnd.int(0, 6), rnd.pick([11, 14, 16, 18, 19]), 30), status: i % 3 === 0 ? "requested" : "confirmed" });
  }
  const someLeads = customers.filter((c) => c.role === "lead").slice(0, 3);
  await booking({ customer: someLeads[0], service: SERVICES[0], when: at(-6, 15), status: "cancelled", notes: "Customer rescheduled, then cancelled (rain)." });
  await booking({ customer: someLeads[1], service: SERVICES[1], when: at(-3, 18), status: "no_show" });
  for (let w = 0; w < 4; w++) await booking({ customer: null, service: rnd.pick([SERVICES[0], SERVICES[7], SERVICES[6]]), when: at(-rnd.int(2, 30), rnd.pick([11, 15, 17])), status: "completed", notes: "Walk-in guest; did not leave contact details." });

  // --- Creators ------------------------------------------------------------------
  const creatorCustomer = (key: "A" | "B" | "C" | "D") => participants[ENROLLMENT_PLAN.findIndex((p) => p.creator === key)];
  const CREATORS = [
    { key: "A", id: "cr_demo_a", display_name: "Vy's Nail Diary", primary_platform: "instagram", handle: "vys.nail.diary.demo", follower_count: 4200, follower_count_source: "manual_check", audience_area: "Tân Phú, Tân Bình", languages: ["vi"], niches: ["beauty", "local lifestyle"], status: "active" },
    { key: "B", id: "cr_demo_b", display_name: "Saigon Weekend Journal", primary_platform: "tiktok", handle: "saigonweekend.demo", follower_count: 12800, follower_count_source: "manual_check", audience_area: "District 10, Tân Phú", languages: ["vi"], niches: ["cafés", "weekend ideas"], status: "active" },
    { key: "C", id: "cr_demo_c", display_name: "Emma Eats Saigon", primary_platform: "instagram", handle: "emma.eats.saigon.demo", follower_count: 2600, follower_count_source: "self_reported", audience_area: "Expats in Saigon", languages: ["en"], niches: ["expat life", "food"], status: "active" },
    { key: "D", id: "cr_demo_d", display_name: "Tân Phú Mỗi Ngày", primary_platform: "facebook", handle: "tanphumoingay.demo", follower_count: 8900, follower_count_source: "manual_check", audience_area: "Tân Phú", languages: ["vi"], niches: ["neighbourhood news"], status: "active" },
    { key: null, id: "cr_demo_e", display_name: "Nail Art by Hân", primary_platform: "instagram", handle: "nailart.by.han.demo", follower_count: 1500, follower_count_source: "self_reported", audience_area: "Bình Tân", languages: ["vi"], niches: ["nail art"], status: "applied" },
    { key: null, id: "cr_demo_f", display_name: "Mẹ Bỉm Sài Gòn", primary_platform: "tiktok", handle: "mebimsaigon.demo", follower_count: 22000, follower_count_source: "self_reported", audience_area: "Saigon", languages: ["vi"], niches: ["parenting", "self-care"], status: "applied" },
    { key: null, id: "cr_demo_g", display_name: "Retro Saigon Lens", primary_platform: "instagram", handle: "retro.saigon.lens.demo", follower_count: 6100, follower_count_source: "self_reported", audience_area: "District 1, District 3", languages: ["vi", "en"], niches: ["photography", "vintage"], status: "reviewing" },
    { key: null, id: "cr_demo_h", display_name: "Seoul to Saigon", primary_platform: "youtube", handle: "seoultosaigon.demo", follower_count: 3400, follower_count_source: "manual_check", audience_area: "Korean community, District 7", languages: ["ko", "en"], niches: ["travel"], status: "approved" },
    { key: null, id: "cr_demo_i", display_name: "Global Glam Deals", primary_platform: "instagram", handle: "globalglamdeals.demo", follower_count: 95000, follower_count_source: "self_reported", audience_area: "Mostly outside Vietnam", languages: ["en"], niches: ["deals"], status: "rejected" },
  ] as const;
  for (const c of CREATORS) {
    const reviewed = c.status !== "applied";
    const agreed = c.status === "active" || c.status === "approved";
    const { key, ...rest } = c;
    await add("creators", {
      ...rest,
      branch_id: BRANCH,
      profile_url: null,
      contact_enc: null,
      contact_hint: null,
      application_notes: c.status === "applied" ? "Applied through the studio's creator form (demo)." : null,
      review_notes:
        c.status === "rejected"
          ? "Audience is mostly outside Vietnam; not a fit for a local launch."
          : c.status === "reviewing"
            ? "Checking recent posts for disclosure practice."
            : reviewed
              ? "Local audience, agreed to label sponsored content."
              : null,
      reviewed_by: reviewed ? MM : null,
      reviewed_at: reviewed ? at(-26, 11) : null,
      disclosure_agreed: agreed ? 1 : 0,
      disclosure_agreed_at: agreed ? at(-26, 11) : null,
      payout_details_enc: null,
      customer_id: key ? creatorCustomer(key).id : null,
      created_by: MM,
      created_at: at(-30, 10),
      updated_at: reviewed ? at(-26, 11) : at(-30, 10),
    });
  }

  // --- Enrollments, payouts, referrals, collaborations ---------------------------
  const payoutMethods = ["momo", "bank_transfer", "zalopay", "momo", "bank_transfer", "cash"] as const;
  let paidIdx = 0;
  for (const [i, plan] of ENROLLMENT_PLAN.entries()) {
    const cu = participants[i];
    const slot = i + 1;
    const enrollmentId = `enr_demo_${String(slot).padStart(2, "0")}`;
    const enrolledAt = at(plan.enroll, rnd.int(10, 18), rnd.pick([0, 20, 40]));
    const referrer = plan.referredBySlot ? participants[plan.referredBySlot - 1] : null;
    const creatorKey = plan.creator ?? null;
    const service = CAMPAIGN_SERVICES[i % CAMPAIGN_SERVICES.length];
    const serviceAt = plan.service !== undefined ? at(plan.service, rnd.pick([10, 13, 15, 17]), 0) : null;
    const value = serviceAt ? service.price : null;
    const cashback = value !== null ? calculateCashback(value, econ).cashback : null;
    const verifiedAt = plan.service !== undefined ? at(plan.service + 1, 11) : null;
    const isVerifiedish = ["verified", "cashback_approved", "cashback_paid"].includes(plan.status);
    const eligibility = evaluateEligibility(criteria, {
      now: new Date(enrolledAt),
      campaign: { status: "active", starts_at: campaignStart, ends_at: campaignEnd, total_slots: campaignRow.total_slots },
      slotsUsed: i,
      customer: { customer_type: cu.type, self_reported_area: cu.area, marketing_consent: cu.consent.length ? 1 : 0 },
      completedBookingsBefore: 0,
      alreadyEnrolled: false,
      hasActiveCollaboration: !!creatorKey,
      referralCode: referrer ? { provided: true, valid: true, selfReferral: false } : undefined,
    }).checks;

    await add("campaign_enrollments", {
      id: enrollmentId,
      campaign_id: CAMPAIGN,
      customer_id: cu.id,
      creator_id: creatorKey ? `cr_demo_${creatorKey.toLowerCase()}` : null,
      booking_id: null,
      status: plan.status,
      slot_number: slot,
      eligibility_results: eligibility,
      service_value: value,
      cashback_amount: cashback,
      referral_code_used: referrer?.referral_code ?? null,
      referrer_customer_id: referrer?.id ?? null,
      verified_by: isVerifiedish || plan.status === "rejected" ? MM : null,
      verified_at: isVerifiedish || plan.status === "rejected" ? verifiedAt : null,
      notes:
        plan.status === "cancelled"
          ? "Customer moved to Đà Nẵng before her visit; slot released."
          : plan.status === "rejected"
            ? "The visit on record was a gel removal only, not an eligible service. Customer was informed in person."
            : null,
      enrolled_by: OP,
      created_at: enrolledAt,
      updated_at: verifiedAt ?? enrolledAt,
    });

    // Booking for the campaign visit (completed) or the upcoming appointment.
    let bookingId: string | null = null;
    if (serviceAt) {
      const svc = plan.status === "rejected" ? SERVICES[8] : service;
      bookingId = await booking({ customer: cu, service: svc, when: serviceAt, status: "completed", enrollmentId, source: referrer ? "referral" : creatorKey ? "creator" : undefined });
      if (plan.status === "rejected") await run(env.DB, `UPDATE campaign_enrollments SET service_value = ?, cashback_amount = ? WHERE id = ?`, [svc.price, calculateCashback(svc.price, econ).cashback, enrollmentId]);
    } else if (plan.upcoming !== undefined) {
      bookingId = await booking({ customer: cu, service, when: at(plan.upcoming, rnd.pick([10, 14, 16, 18]), 30), status: "confirmed", enrollmentId, source: referrer ? "referral" : undefined });
    }
    if (bookingId) await run(env.DB, `UPDATE campaign_enrollments SET booking_id = ? WHERE id = ?`, [bookingId, enrollmentId]);

    // Customer lead status follows the enrollment.
    const lead = plan.status === "cancelled" ? "inactive" : plan.status === "enrolled" ? (plan.upcoming !== undefined ? "booked" : "interested") : "customer";
    await run(env.DB, `UPDATE customers SET lead_status = ? WHERE id = ?`, [lead, cu.id]);

    // Payouts: created at verification; approved by the marketing manager; paid by finance (never the approver).
    if (isVerifiedish && cashback !== null && verifiedAt) {
      const approvedAt = plan.status === "verified" ? null : at((plan.service ?? 0) + 2, 10);
      const paidAt = plan.status === "cashback_paid" ? at((plan.service ?? 0) + 3, 16) : null;
      const method = paidAt ? payoutMethods[paidIdx++ % payoutMethods.length] : null;
      await add("cashback_payouts", {
        id: `cbp_demo_${String(slot).padStart(2, "0")}`,
        enrollment_id: enrollmentId,
        campaign_id: CAMPAIGN,
        customer_id: cu.id,
        amount: cashback,
        status: plan.status === "cashback_paid" ? "paid" : plan.status === "cashback_approved" ? "approved" : "pending",
        method,
        payment_reference_enc: paidAt ? await encrypt(env, `DEMO-${method === "cash" ? "CASH" : "TXN"}-${String(slot).padStart(4, "0")}`) : null,
        approved_by: approvedAt ? MM : null,
        approved_at: approvedAt,
        paid_by: paidAt ? FIN : null,
        paid_at: paidAt,
        rejection_reason: null,
        notes: method === "cash" ? "Paid in cash at the front desk; receipt signed." : null,
        created_at: verifiedAt,
        updated_at: paidAt ?? approvedAt ?? verifiedAt,
      });
    }

    if (referrer) {
      await add("referrals", {
        id: `ref_demo_${String(slot).padStart(2, "0")}`,
        campaign_id: CAMPAIGN,
        referrer_customer_id: referrer.id,
        referred_customer_id: cu.id,
        referral_code: referrer.referral_code,
        status: isVerifiedish ? "qualified" : plan.status === "cancelled" || plan.status === "rejected" ? "void" : "pending",
        created_at: enrolledAt,
        updated_at: verifiedAt && isVerifiedish ? verifiedAt : enrolledAt,
      });
    }

    if (creatorKey && serviceAt && plan.service !== undefined) {
      const collabStatus = creatorKey === "A" ? "verified" : creatorKey === "C" ? "service_completed" : "submitted";
      const deliverables =
        creatorKey === "B"
          ? [{ type: "tiktok_video", quantity: 1 }]
          : creatorKey === "D"
            ? [{ type: "facebook_post", quantity: 1 }]
            : [
                { type: "instagram_reel", quantity: 1 },
                { type: "instagram_story", quantity: 2 },
              ];
      const links =
        collabStatus === "service_completed"
          ? []
          : deliverables.map((d, n) => ({ url: `https://example.com/demo/${creatorKey.toLowerCase()}-${d.type}-${n + 1}`, type: d.type, posted_at: at(plan.service! + 2, 20) }));
      await add("creator_collaborations", {
        id: `col_demo_${creatorKey.toLowerCase()}`,
        creator_id: `cr_demo_${creatorKey.toLowerCase()}`,
        campaign_id: CAMPAIGN,
        enrollment_id: enrollmentId,
        agreed_deliverables: deliverables,
        agreement_summary: "Shares honest content about the visit within 7 days, labelled with the campaign disclosure. No review or rating is requested.",
        agreed_at: enrolledAt,
        service_date: serviceAt,
        verification_due_at: addDaysIso(serviceAt, 7),
        status: collabStatus,
        disclosure_required: 1,
        disclosure_confirmed: collabStatus === "verified" ? 1 : 0,
        deliverable_links: links,
        verified_by: collabStatus === "verified" ? MM : null,
        verified_at: collabStatus === "verified" ? at(plan.service + 1, 10) : null,
        verification_notes: collabStatus === "verified" ? "Reel and stories live; #sponsored disclosure visible in the caption and first frame." : null,
        created_by: MM,
        created_at: enrolledAt,
        updated_at: collabStatus === "service_completed" ? serviceAt : at(plan.service + 2, 20),
      });
    }
  }

  // --- Content -----------------------------------------------------------------------
  const disclosure = (await first<{ disclosure_text: string }>(env.DB, `SELECT disclosure_text FROM campaigns WHERE id = ?`, [CAMPAIGN]))!.disclosure_text;
  const HASHTAGS = ["#CelieNailStudio", "#CelieGirls", "#NailTanPhu", "#SaigonNails"];
  type ContentSpec = {
    id: string;
    title: string;
    pillar: string;
    format: string;
    status: string;
    vi: string;
    en?: string;
    zh?: string;
    mode: "human" | "template";
    targets: string[];
    day: number;
    hour?: number;
    campaign?: boolean;
    review?: string;
  };
  const CONTENT: ContentSpec[] = [
    {
      id: "ct_demo_01", title: "Why I opened a retro nail studio in Tân Phú", pillar: "founder_story", format: "post", status: "published", mode: "human", targets: ["sp_demo_founder"], day: -38, hour: 20,
      vi: "Mình lớn lên ở Tân Phú, với những tiệm tóc có gương viền đỏ và tạp chí cũ trên bàn. Celie là cách mình giữ lại cảm giác ấy: một góc nhỏ, chậm rãi, nơi mỗi bộ móng được làm kỹ như một trang tạp chí.",
      en: "I grew up in Tân Phú, around salons with red-framed mirrors and old magazines on the table. Celie is my way of keeping that feeling: a small, unhurried corner where every set is finished like a magazine page.",
    },
    {
      id: "ct_demo_02", title: "Cherry wine French: the autumn set", pillar: "nail_inspiration", format: "reel", status: "published", mode: "template", targets: ["sp_demo_tiktok"], day: -31, hour: 18,
      vi: "French cổ điển nhưng đổi màu: viền đỏ rượu cherry trên nền kem bơ. Hợp đi làm, hợp cả buổi hẹn cuối tuần.",
    },
    {
      id: "ct_demo_03", title: "Sunday coffee, then nails", pillar: "local_lifestyle", format: "carousel", status: "published", mode: "human", targets: ["sp_demo_tiktok"], day: -24, hour: 18,
      vi: "Chủ nhật ở Tân Phú: một ly cà phê sữa đá ở quán quen, rồi ghé Celie làm bộ móng mới. Bạn có quán cà phê ruột nào gần đây không?",
    },
    {
      id: "ct_demo_04", title: "The First Celie Girls: 50 founding slots", pillar: "campaign", format: "post", status: "published", mode: "human", targets: ["sp_demo_founder"], day: -21, hour: 20, campaign: true,
      vi: "Celie mở 50 suất The First Celie Girls cho những khách đầu tiên: chọn dịch vụ đến 300.000đ, sau buổi làm móng và xác minh, bạn được hoàn tiền để chi phí thực tế chỉ còn 68.000đ. Không cần đánh giá hay chấm sao.",
      en: "Celie is opening 50 founding slots: choose any service up to 300,000 VND and, after your visit is verified, part is paid back so you pay an effective 68,000 VND. No review or rating required.",
    },
    {
      id: "ct_demo_05", title: "How to make gel last three weeks", pillar: "customer_education", format: "carousel", status: "published", mode: "template", targets: ["sp_demo_tiktok"], day: -14, hour: 18,
      vi: "Ba thói quen nhỏ giúp gel bền đến ba tuần: thoa dầu dưỡng viền móng mỗi tối, đeo găng khi rửa chén, và đừng dùng móng để cạy nắp lon.",
    },
    {
      id: "ct_demo_06", title: "Butter cream & espresso: this week's palette", pillar: "nail_inspiration", format: "post", status: "published", mode: "human", targets: ["sp_demo_founder"], day: -7, hour: 20,
      vi: "Bảng màu tuần này lấy cảm hứng từ chính bức tường của studio: kem bơ, nâu espresso và một chút đỏ rượu.",
    },
    {
      id: "ct_demo_07", title: "Soft opening hours", pillar: "announcement", format: "story", status: "published", mode: "human", targets: ["sp_demo_tiktok"], day: -3, hour: 12,
      vi: "Giờ mở cửa thử: thứ Ba đến Chủ nhật, 9:00 đến 20:00. Nhắn tin để giữ chỗ, chúng mình trả lời từng tin một.",
    },
    {
      id: "ct_demo_08", title: "Weekend retro set: cat-eye cherry", pillar: "nail_inspiration", format: "reel", status: "scheduled", mode: "human", targets: ["sp_demo_ig", "sp_demo_fb"], day: 1, hour: 19,
      vi: "Mắt mèo đỏ cherry bắt sáng như đèn neon quán ăn thập niên 50. Cuối tuần này có ai muốn thử không?",
      en: "Cherry cat-eye that catches the light like a 1950s diner sign. Who's trying it this weekend?",
    },
    {
      id: "ct_demo_09", title: "Last slots for The First Celie Girls", pillar: "campaign", format: "post", status: "scheduled", mode: "human", targets: ["sp_demo_founder"], day: 2, hour: 12, campaign: true,
      vi: "The First Celie Girls còn những suất cuối. Mỗi người một suất, hoàn tiền sau khi xác minh buổi làm móng, không yêu cầu đánh giá.",
    },
    {
      id: "ct_demo_10", title: "Tân Phú breakfast spots near the studio", pillar: "local_lifestyle", format: "carousel", status: "approved", mode: "human", targets: [], day: -1,
      vi: "Năm quán ăn sáng quanh studio mà team Celie ghé mỗi tuần, từ hủ tiếu Nam Vang đến bánh mì chảo.",
      en: "Five breakfast spots around the studio the Celie team visits every week, from Nam Vang noodles to sizzling bánh mì.",
    },
    {
      id: "ct_demo_11", title: "Gel removal at home: please don't peel", pillar: "customer_education", format: "post", status: "in_review", mode: "template", targets: [], day: -1,
      vi: "Bóc gel tại nhà làm mỏng móng thật. Nếu chưa kịp ghé studio, hãy ngâm acetone với bông và giấy bạc 10 phút rồi đẩy nhẹ.",
    },
    {
      id: "ct_demo_12", title: "Meet the First Celie Girls", pillar: "campaign", format: "carousel", status: "in_review", mode: "human", targets: [], day: 0, campaign: true,
      vi: "Những gương mặt đầu tiên của Celie: cảm ơn các bạn đã tin một studio nhỏ ở Tân Phú. Ảnh được đăng với sự đồng ý của từng bạn.",
    },
    {
      id: "ct_demo_13", title: "A day at the studio", pillar: "founder_story", format: "reel", status: "changes_requested", mode: "human", targets: [], day: -2,
      vi: "Một ngày ở Celie bắt đầu lúc 8 giờ với bình trà và danh sách khách. Studio nail đẹp nhất Sài Gòn? Không, chỉ là nơi tụi mình làm kỹ nhất có thể.",
      review: "Lovely tone. Please remove the 'đẹp nhất Sài Gòn' line (it's on our avoid list) and add the booking link at the end.",
    },
    {
      id: "ct_demo_14", title: "Rainy-season nail care tips", pillar: "customer_education", format: "post", status: "draft", mode: "template", targets: [], day: 0,
      vi: "Mùa mưa, móng dễ bị ẩm và bong viền. Lau khô tay sau khi đi mưa và dưỡng viền móng mỗi tối nhé.",
    },
    {
      id: "ct_demo_15", title: "An English-speaking nail studio in Tân Phú", pillar: "announcement", format: "post", status: "draft", mode: "human", targets: [], day: 0,
      vi: "Celie có nhân viên nói tiếng Anh và tiếng Trung cơ bản.",
      en: "Visiting Saigon? Our team speaks English and some Mandarin, and we're a short ride from Tân Sơn Nhất airport.",
      zh: "来西贡旅行吗？我们的团队会说英语和简单的中文，距离新山一机场很近。",
    },
  ];
  const profileById = new Map<string, (typeof PROFILES)[number]>(PROFILES.map((p) => [p.id, p]));
  for (const c of CONTENT) {
    const author = c.pillar === "founder_story" && c.status === "published" ? OWNER : CC;
    const createdAt = at(Math.min(c.day, 0) - 3, 10);
    const submitted = c.status !== "draft";
    const submittedAt = submitted ? at(Math.min(c.day, 0) - 2, 15) : null;
    const approved = ["approved", "scheduled", "published"].includes(c.status);
    const approvedAt = approved ? at(Math.min(c.day, 0) - 1, 11) : null;
    const when = c.status === "scheduled" || c.status === "published" ? at(c.day, c.hour ?? 19, 30) : null;
    await add("content_items", {
      id: c.id,
      branch_id: BRANCH,
      title: c.title,
      pillar: c.pillar,
      format: c.format,
      primary_language: "vi",
      caption_vi: c.vi,
      caption_en: c.en ?? null,
      caption_zh: c.zh ?? null,
      hashtags: c.campaign ? [...HASHTAGS, "#TheFirstCelieGirls"] : HASHTAGS,
      call_to_action: c.pillar === "campaign" ? "Nhắn tin để giữ suất" : null,
      status: c.status,
      campaign_id: c.campaign ? CAMPAIGN : null,
      target_profile_ids: c.targets,
      scheduled_at: when,
      published_at: c.status === "published" ? when : null,
      requires_disclosure: c.campaign ? 1 : 0,
      sponsorship_disclosure: c.campaign ? disclosure : null,
      generation_mode: c.mode,
      ai_provider: c.mode === "template" ? "template" : null,
      ai_model: null,
      generation_brief: c.mode === "template" ? `Template draft for "${c.title}", edited by a person before review.` : null,
      duplicate_score: null,
      duplicate_of_id: null,
      created_by: author,
      submitted_at: submittedAt,
      approved_by: approved ? MM : null,
      approved_at: approvedAt,
      created_at: createdAt,
      updated_at: when && c.status === "published" ? when : (approvedAt ?? submittedAt ?? createdAt),
    });
    if (submittedAt) await add("content_reviews", { id: `crv_demo_${c.id.slice(8)}_s`, content_id: c.id, reviewer_id: author, decision: "submitted", comment: null, created_at: submittedAt });
    if (approvedAt) await add("content_reviews", { id: `crv_demo_${c.id.slice(8)}_a`, content_id: c.id, reviewer_id: MM, decision: "approved", comment: null, created_at: approvedAt });
    if (c.status === "changes_requested") await add("content_reviews", { id: `crv_demo_${c.id.slice(8)}_c`, content_id: c.id, reviewer_id: MM, decision: "changes_requested", comment: c.review ?? null, created_at: at(c.day + 1, 9) });

    // No profile is API-connected in the demo, so every scheduled or published post has a manual posting task.
    if (when) {
      for (const pid of c.targets) {
        const p = profileById.get(pid)!;
        const done = c.status === "published";
        const personal = p.platform === "facebook_personal";
        await add("daily_tasks", {
          id: `tsk_demo_${c.id.slice(8)}_${pid.slice(8)}`,
          branch_id: BRANCH,
          task_date: dateAt(c.day),
          template_id: "tt_manual",
          generation_key: `manual_post:${c.id}:${pid}`,
          title: `Post "${c.title.slice(0, 80)}" on ${p.display_name}`,
          description: `${personal ? "Personal profile - post by hand." : "Profile not connected to an API - post by hand."} Scheduled for ${when}. Use the approved caption exactly.`,
          category: "manual_posting",
          assigned_to: p.assigned_operator_id,
          status: done ? "done" : "todo",
          priority: "normal",
          related_entity_type: "content",
          related_entity_id: c.id,
          related_count: null,
          link_path: `/content/${c.id}`,
          human_only: 1,
          generated_by: "user",
          completed_at: done ? at(c.day, (c.hour ?? 19) + 0, 45) : null,
          completed_by: done ? p.assigned_operator_id : null,
          notes: null,
          created_at: approvedAt ?? createdAt,
          updated_at: done ? at(c.day, c.hour ?? 19, 45) : (approvedAt ?? createdAt),
        });
      }
    }
  }

  // --- Calendar ------------------------------------------------------------------------
  const weekday = new Date(dayStart + 12 * 3_600_000).getUTCDay(); // 0 = Sunday, in studio time
  const grandOpening = 14 + ((6 - weekday + 7) % 7); // the Saturday two to three weeks from today
  const EVENTS = [
    { id: "ev_demo_soft", title: "Soft opening", event_type: "launch", starts_at: at(-35, 0), ends_at: null, all_day: 1, notes: "Friends and neighbours only; trial sessions." },
    { id: "ev_demo_shoot", title: "Studio photo shoot: autumn retro set", event_type: "shoot", starts_at: at(4, 9), ends_at: at(4, 12), all_day: 0, notes: "Models are staff and customers who signed a photo release." },
    { id: "ev_demo_slots", title: "First Celie Girls: slot review", event_type: "campaign_milestone", starts_at: at(7, 10), ends_at: at(7, 11), all_day: 0, notes: "Check remaining slots, verification backlog and cashback to pay." },
    { id: "ev_demo_review", title: "Weekly marketing review", event_type: "meeting", starts_at: at((8 - weekday) % 7 || 7, 10), ends_at: null, all_day: 0, notes: null },
    { id: "ev_demo_grand", title: "Grand opening weekend", event_type: "launch", starts_at: at(grandOpening, 0), ends_at: at(grandOpening + 1, 23, 59), all_day: 1, notes: "Invite the First Celie Girls and local creators who agreed to collaborate." },
  ];
  for (const e of EVENTS) await add("calendar_events", { ...e, branch_id: BRANCH, created_by: MM, created_at: at(-20, 9), updated_at: at(-20, 9) });

  // --- Community inbox (all conversations logged by staff; no API messages) ---------------
  const byName = (name: string) => customers.find((c) => c.name === name)?.id ?? null;
  const leadsForInbox = customers.filter((c) => c.role === "lead");
  const INQUIRIES = [
    {
      id: "inq_demo_01", channel: "instagram", contact_name: leadsForInbox[2].name, customer_id: leadsForInbox[2].id, subject: "Còn suất First Celie Girls không?", status: "open", priority: "high", language: "vi", hours: -2,
      messages: [{ d: "inbound", b: "Chào Celie, chương trình First Celie Girls còn suất không ạ? Mình ở Tân Phú.", h: -2 }],
    },
    {
      id: "inq_demo_02", channel: "facebook_page", contact_name: "Sophie (guest)", customer_id: byName("Sophie Laurent"), subject: "Gel extensions next week?", status: "open", priority: "normal", language: "en", hours: -5,
      messages: [{ d: "inbound", b: "Hi! Do you do gel extensions? I'm staying near Tân Bình until next Sunday.", h: -5 }],
    },
    {
      id: "inq_demo_03", channel: "zalo", contact_name: leadsForInbox[5].name, customer_id: leadsForInbox[5].id, subject: "Đặt lịch thứ Bảy", status: "pending", priority: "normal", language: "vi", hours: -20,
      messages: [
        { d: "inbound", b: "Thứ Bảy này 3 giờ chiều còn chỗ không chị?", h: -22 },
        { d: "outbound", b: "Dạ còn ạ, chị muốn làm sơn gel hay vẽ móng ạ? Em giữ chỗ cho chị nhé.", h: -20 },
      ],
    },
    {
      id: "inq_demo_04", channel: "phone", contact_name: customers.find((c) => c.role === "upcoming")!.name, customer_id: customers.find((c) => c.role === "upcoming")!.id, subject: "Booking by phone", status: "resolved", priority: "normal", language: "vi", hours: -30,
      messages: [
        { d: "inbound", b: "Gọi điện hỏi giá úp móng gel và đặt lịch.", h: -31 },
        { d: "note", b: "Booked in the appointment book; customer prefers Ngân.", h: -30 },
      ],
    },
    {
      id: "inq_demo_05", channel: "instagram", contact_name: "Wang Shu", customer_id: byName("Wang Shu"), subject: "周六可以预约吗？", status: "open", priority: "normal", language: "zh", hours: -9,
      messages: [{ d: "inbound", b: "你好，请问这个周六下午可以预约吗？我想做猫眼。", h: -9 }],
    },
    {
      id: "inq_demo_06", channel: "website", contact_name: "Nail Art by Hân", customer_id: null, subject: "Creator collaboration", status: "pending", priority: "low", language: "vi", hours: -48,
      messages: [
        { d: "inbound", b: "Mình là creator vẽ móng ở Bình Tân, muốn hợp tác với Celie.", h: -50 },
        { d: "outbound", b: "Cảm ơn bạn! Celie đã nhận hồ sơ, bạn đợi team xem xét trong tuần này nhé. Nội dung hợp tác luôn cần ghi rõ là tài trợ.", h: -48 },
        { d: "note", b: "Creator application added (Nail Art by Hân).", h: -48 },
      ],
    },
    {
      id: "inq_demo_07", channel: "facebook_page", contact_name: leadsForInbox[8].name, customer_id: leadsForInbox[8].id, subject: "Giá vẽ móng", status: "resolved", priority: "normal", language: "vi", hours: -72,
      messages: [
        { d: "inbound", b: "Vẽ móng retro giá bao nhiêu vậy shop?", h: -75 },
        { d: "outbound", b: "Dạ bộ vẽ móng retro là 300.000đ, khoảng 90 phút ạ.", h: -72 },
      ],
    },
    {
      id: "inq_demo_08", channel: "email", contact_name: "Hotel concierge (demo)", customer_id: null, subject: "Recommending Celie to guests", status: "pending", priority: "normal", language: "en", hours: -26,
      messages: [
        { d: "inbound", b: "Our guests often ask for a nail studio. Could you send your English price list and opening hours?", h: -28 },
        { d: "outbound", b: "Thank you! We've sent the English menu and hours. Guests can message us on Instagram to book.", h: -26 },
      ],
    },
    {
      id: "inq_demo_09", channel: "walk_in", contact_name: leadsForInbox[10].name, customer_id: leadsForInbox[10].id, subject: "Hỏi về chăm sóc da tay", status: "resolved", priority: "low", language: "vi", hours: -96,
      messages: [{ d: "note", b: "Walked in to ask about the hand care ritual; took a menu card.", h: -96 }],
    },
    {
      id: "inq_demo_10", channel: "instagram", contact_name: "promo account", customer_id: null, subject: "Buy followers", status: "spam", priority: "low", language: "en", hours: -60,
      messages: [{ d: "inbound", b: "Grow your page fast!! 10k followers cheap, DM now", h: -60 }],
    },
  ];
  const hour = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  for (const q of INQUIRIES) {
    const firstAt = hour(Math.min(...q.messages.map((m) => m.h)));
    const lastAt = hour(Math.max(...q.messages.map((m) => m.h)));
    const inbound = q.messages.filter((m) => m.d === "inbound").map((m) => m.h);
    await add("inquiries", {
      id: q.id,
      branch_id: BRANCH,
      channel: q.channel,
      social_profile_id: q.channel === "instagram" ? "sp_demo_ig" : q.channel === "facebook_page" ? "sp_demo_fb" : q.channel === "zalo" ? "sp_demo_zalo" : null,
      external_thread_id: null,
      external_user_id: null,
      customer_id: q.customer_id,
      contact_name: q.contact_name,
      subject: q.subject,
      status: q.status,
      priority: q.priority,
      language: q.language,
      assigned_to: q.status === "spam" ? null : OP,
      last_message_at: lastAt,
      last_inbound_at: inbound.length ? hour(Math.max(...inbound)) : null,
      created_at: firstAt,
      updated_at: lastAt,
    });
    for (const [n, m] of q.messages.entries()) {
      await add("inquiry_messages", {
        id: `msg_demo_${q.id.slice(9)}_${n + 1}`,
        inquiry_id: q.id,
        direction: m.d,
        body: m.b,
        author_user_id: m.d === "inbound" ? null : OP,
        delivery: m.d === "note" ? "internal" : "logged_manual",
        delivery_status: "n/a",
        external_message_id: null,
        error: null,
        created_at: hour(m.h),
      });
    }
  }

  // --- Segments --------------------------------------------------------------------------
  const SEGMENTS = [
    { id: "seg_demo_tanphu", name: "Tân Phú neighbours who opted in", description: "Local customers in Tân Phú with marketing consent.", customer_type: "local", filters: { areas: ["Tân Phú"], marketing_consent: true } },
    { id: "seg_demo_visitors", name: "International visitors (English)", description: "International customers who prefer English.", customer_type: "international", filters: { languages: ["en"] } },
    { id: "seg_demo_followups", name: "Follow-ups due", description: "Consenting customers whose follow-up date has arrived.", customer_type: null, filters: { follow_up_due: true, marketing_consent: true } },
  ];
  for (const s of SEGMENTS) await add("customer_segments", { ...s, created_by: MM, created_at: at(-10, 10), updated_at: at(-10, 10) });

  // --- Today's plan from the templates (same generator as the cron) -------------------------
  const plan = await generateDailyPlan(env, today, "cron");
  counts.daily_tasks = (counts.daily_tasks ?? 0) + plan.created;

  await auditSystem(env, { action: "system.demo_seeded", entity_type: "system", summary: "Fictional demo dataset loaded", metadata: { counts } });
  const remaining = await all<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM campaign_enrollments WHERE campaign_id = ? AND status NOT IN ('cancelled','rejected')`, [CAMPAIGN]);
  counts.campaign_slots_used = remaining[0]?.n ?? 0;
  return { users, counts };
}

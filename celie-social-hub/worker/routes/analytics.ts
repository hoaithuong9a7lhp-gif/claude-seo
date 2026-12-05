/**
 * Dashboard and Analytics. Every number is computed from records in D1. Social metrics carry their
 * source (`meta_insights` from the Graph API, or `manual_entry` typed by staff) so the UI can label them.
 */
import { Hono, type Context } from "hono";
import type { AppEnv } from "../env";
import { all, first } from "../lib/db";
import { badRequest } from "../lib/errors";
import { can, requirePermission } from "../lib/rbac";
import { isIsoDate, nowIso, todayInStudio } from "../lib/time";
import { integrationsStatus } from "./integrations";
import { campaignStats } from "../domain/campaigns";

export const analyticsRoutes = new Hono<AppEnv>();

const DAY = 86_400_000;
/** Monday (studio time) of the week containing an ISO timestamp column. */
const WEEK_SQL = (col: string) => `date(datetime(${col}, '+7 hours'), '-6 days', 'weekday 1')`;

/** Monday (YYYY-MM-DD) of the week containing `date` (studio time). */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const wd = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - wd * DAY).toISOString().slice(0, 10);
}

export function weekStarts(fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${mondayOf(fromDate)}T12:00:00Z`); t <= Date.parse(`${toDate}T12:00:00Z`); t += 7 * DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

function range(c: Context<AppEnv>, defaultDays = 90) {
  const q = c.req.query();
  const to = q.to || todayInStudio();
  const from = q.from || todayInStudio(new Date(Date.parse(`${to}T12:00:00Z`) - (defaultDays - 1) * DAY));
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) throw badRequest("Provide a valid from/to range (YYYY-MM-DD)");
  if (Date.parse(to) - Date.parse(from) > 400 * DAY) throw badRequest("Range is limited to 400 days");
  return { from, to, start: new Date(`${from}T00:00:00+07:00`).toISOString(), end: new Date(Date.parse(`${to}T00:00:00+07:00`) + DAY - 1).toISOString() };
}

function branchClause(c: Context<AppEnv>, col = "branch_id"): { sql: string; params: unknown[] } {
  const b = c.get("user").branch_id;
  return b ? { sql: ` AND (${col} = ? OR ${col} IS NULL)`, params: [b] } : { sql: "", params: [] };
}

async function acquisitionWeekly(c: Context<AppEnv>, from: string, to: string, start: string, end: string) {
  const b = branchClause(c);
  const rows = await all<{ week_start: string; customer_type: string; n: number }>(
    c.env.DB,
    `SELECT ${WEEK_SQL("created_at")} AS week_start, customer_type, COUNT(*) AS n FROM customers WHERE created_at BETWEEN ? AND ?${b.sql} GROUP BY week_start, customer_type`,
    [start, end, ...b.params],
  );
  return weekStarts(from, to).map((week_start) => ({
    week_start,
    local: rows.find((r) => r.week_start === week_start && r.customer_type === "local")?.n ?? 0,
    international: rows.find((r) => r.week_start === week_start && r.customer_type === "international")?.n ?? 0,
  }));
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

analyticsRoutes.get("/dashboard", requirePermission("dashboard:view"), async (c) => {
  const user = c.get("user");
  const now = new Date();
  const nowStr = now.toISOString();
  const in7 = new Date(now.getTime() + 7 * DAY).toISOString();
  const ago7 = new Date(now.getTime() - 7 * DAY).toISOString();
  const b = branchClause(c);
  const count = async (sql: string, params: unknown[] = []) => (await first<{ n: number }>(c.env.DB, sql, params))?.n ?? 0;

  const [customers, upcoming7, openInquiries, inReview, scheduled7, cashback, activeCreators] = await Promise.all([
    first<Record<string, number>>(
      c.env.DB,
      `SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_7d, SUM(CASE WHEN customer_type = 'local' THEN 1 ELSE 0 END) AS local,
              SUM(CASE WHEN customer_type = 'international' THEN 1 ELSE 0 END) AS intl, SUM(marketing_consent) AS consenting
         FROM customers WHERE referral_code NOT LIKE 'ERASED-%'${b.sql}`,
      [ago7, ...b.params],
    ),
    count(`SELECT COUNT(*) AS n FROM bookings WHERE scheduled_at BETWEEN ? AND ? AND status IN ('requested','confirmed')${b.sql}`, [nowStr, in7, ...b.params]),
    count(`SELECT COUNT(*) AS n FROM inquiries WHERE status = 'open'${b.sql}`, b.params),
    count(`SELECT COUNT(*) AS n FROM content_items WHERE status = 'in_review'${b.sql}`, b.params),
    count(`SELECT COUNT(*) AS n FROM content_items WHERE status = 'scheduled' AND scheduled_at BETWEEN ? AND ?${b.sql}`, [nowStr, in7, ...b.params]),
    first<{ n: number; amount: number }>(c.env.DB, `SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amount FROM cashback_payouts WHERE status IN ('pending','approved')`),
    count(`SELECT COUNT(*) AS n FROM creators WHERE status IN ('approved','active')${b.sql}`, b.params),
  ]);

  const campaignRow = await first<{ id: string; name: string; status: string; total_slots: number }>(
    c.env.DB,
    `SELECT id, name, status, total_slots FROM campaigns WHERE status <> 'ended'${b.sql} ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, created_at LIMIT 1`,
    b.params,
  );
  let campaign = null;
  if (campaignRow) {
    const s = await campaignStats(c.env, campaignRow.id);
    campaign = { ...campaignRow, slots_used: s.slots_used, verified: s.verified, cashback_paid_amount: s.cashback_paid_amount };
  }

  const today = todayInStudio(now);
  const tasks = can(user, "tasks:read")
    ? await all(
        c.env.DB,
        `SELECT t.id, t.title, t.category, t.status, t.priority, t.related_count, t.link_path, u.display_name AS assigned_to_name
           FROM daily_tasks t LEFT JOIN users u ON u.id = t.assigned_to
          WHERE t.task_date = ? AND (t.assigned_to = ? OR t.assigned_to IS NULL)
          ORDER BY CASE t.status WHEN 'done' THEN 2 WHEN 'skipped' THEN 3 ELSE 0 END, CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.created_at LIMIT 10`,
        [today, user.id],
      )
    : [];
  const bookings = can(user, "bookings:read")
    ? await all(
        c.env.DB,
        `SELECT b.id, b.scheduled_at, COALESCE(cu.display_name, 'Walk-in') AS customer_name, b.service_name, b.status, b.technician
           FROM bookings b LEFT JOIN customers cu ON cu.id = b.customer_id WHERE b.scheduled_at >= ? AND b.status IN ('requested','confirmed')${branchClause(c, "b.branch_id").sql}
          ORDER BY b.scheduled_at LIMIT 6`,
        [nowStr, ...branchClause(c, "b.branch_id").params],
      )
    : [];
  const pipeline = await all<{ status: string; count: number }>(c.env.DB, `SELECT status, COUNT(*) AS count FROM content_items WHERE status <> 'archived'${b.sql} GROUP BY status`, b.params);
  const fromWeek = todayInStudio(new Date(now.getTime() - 7 * 7 * DAY));
  const acquisition = await acquisitionWeekly(c, fromWeek, today, new Date(`${mondayOf(fromWeek)}T00:00:00+07:00`).toISOString(), nowStr);
  const sources = await all<{ source: string; count: number }>(
    c.env.DB,
    `SELECT acquisition_source AS source, COUNT(*) AS count FROM customers WHERE referral_code NOT LIKE 'ERASED-%'${b.sql} GROUP BY acquisition_source ORDER BY count DESC`,
    b.params,
  );

  return c.json({
    data: {
      kpis: {
        customers_total: customers?.total ?? 0,
        customers_new_7d: customers?.new_7d ?? 0,
        local_customers: customers?.local ?? 0,
        international_customers: customers?.intl ?? 0,
        consenting_customers: customers?.consenting ?? 0,
        upcoming_bookings_7d: upcoming7,
        open_inquiries: openInquiries,
        content_in_review: inReview,
        content_scheduled_7d: scheduled7,
        cashback_pending_amount: cashback?.amount ?? 0,
        cashback_pending_count: cashback?.n ?? 0,
        active_creators: activeCreators,
      },
      campaign,
      tasks_today: tasks,
      upcoming_bookings: bookings,
      content_pipeline: pipeline,
      acquisition_weekly: acquisition,
      leads_by_source: sources,
      integrations: integrationsStatus(c.env),
      generated_at: nowIso(),
    },
  });
});

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

analyticsRoutes.get("/analytics/overview", requirePermission("analytics:read"), async (c) => {
  const { from, to, start, end } = range(c);
  const b = branchClause(c);
  const [acquisition, sources, funnel, languages, consent, bookingsWeekly, inquiries, totals] = await Promise.all([
    acquisitionWeekly(c, from, to, start, end),
    all(c.env.DB, `SELECT acquisition_source AS source, COUNT(*) AS count FROM customers WHERE created_at BETWEEN ? AND ?${b.sql} GROUP BY source ORDER BY count DESC`, [start, end, ...b.params]),
    all(c.env.DB, `SELECT lead_status AS status, COUNT(*) AS count FROM customers WHERE created_at BETWEEN ? AND ?${b.sql} GROUP BY lead_status`, [start, end, ...b.params]),
    all(c.env.DB, `SELECT preferred_language AS language, COUNT(*) AS count FROM customers WHERE created_at BETWEEN ? AND ?${b.sql} GROUP BY preferred_language ORDER BY count DESC`, [start, end, ...b.params]),
    first<{ total: number; consenting: number }>(c.env.DB, `SELECT COUNT(*) AS total, COALESCE(SUM(marketing_consent), 0) AS consenting FROM customers WHERE created_at BETWEEN ? AND ?${b.sql}`, [start, end, ...b.params]),
    all<{ week_start: string; completed: number; cancelled: number; no_show: number; revenue: number }>(
      c.env.DB,
      `SELECT ${WEEK_SQL("scheduled_at")} AS week_start, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
              SUM(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) AS no_show, COALESCE(SUM(CASE WHEN status = 'completed' THEN COALESCE(price_final, price_quoted, 0) END), 0) AS revenue
         FROM bookings WHERE scheduled_at BETWEEN ? AND ?${b.sql} GROUP BY week_start`,
      [start, end, ...b.params],
    ),
    all(c.env.DB, `SELECT channel, COUNT(*) AS count FROM inquiries WHERE created_at BETWEEN ? AND ?${b.sql} GROUP BY channel ORDER BY count DESC`, [start, end, ...b.params]),
    first<Record<string, number>>(
      c.env.DB,
      `SELECT (SELECT COUNT(*) FROM customers WHERE created_at BETWEEN ?1 AND ?2) AS customers_new,
              (SELECT COUNT(*) FROM bookings WHERE status = 'completed' AND scheduled_at BETWEEN ?1 AND ?2) AS bookings_completed,
              (SELECT COALESCE(SUM(COALESCE(price_final, price_quoted, 0)), 0) FROM bookings WHERE status = 'completed' AND scheduled_at BETWEEN ?1 AND ?2) AS revenue,
              (SELECT COUNT(*) FROM inquiries WHERE created_at BETWEEN ?1 AND ?2) AS inquiries,
              (SELECT COUNT(*) FROM referrals WHERE created_at BETWEEN ?1 AND ?2) AS referrals`,
      [start, end],
    ),
  ]);
  return c.json({
    data: {
      range: { from, to },
      totals: { ...totals, consenting_new: consent?.consenting ?? 0, consent_rate: consent?.total ? (consent.consenting ?? 0) / consent.total : null },
      acquisition_weekly: acquisition,
      leads_by_source: sources,
      lead_funnel: funnel,
      language_mix: languages,
      bookings_weekly: weekStarts(from, to).map((w) => {
        const r = bookingsWeekly.find((x) => x.week_start === w);
        return { week_start: w, completed: r?.completed ?? 0, cancelled: r?.cancelled ?? 0, no_show: r?.no_show ?? 0, revenue: r?.revenue ?? 0 };
      }),
      inquiries_by_channel: inquiries,
    },
  });
});

analyticsRoutes.get("/analytics/campaigns", requirePermission("analytics:read"), async (c) => {
  const b = branchClause(c);
  const campaigns = await all<{ id: string; name: string; status: string; total_slots: number; max_cashback: number; effective_price: number; max_service_value: number; starts_at: string | null; ends_at: string | null }>(
    c.env.DB,
    `SELECT id, name, status, total_slots, max_cashback, effective_price, max_service_value, starts_at, ends_at FROM campaigns WHERE 1 = 1${b.sql} ORDER BY created_at DESC`,
    b.params,
  );
  const data = await Promise.all(
    campaigns.map(async (k) => {
      const stats = await campaignStats(c.env, k.id);
      const sources = await all(
        c.env.DB,
        `SELECT cu.acquisition_source AS source, COUNT(*) AS count FROM campaign_enrollments e JOIN customers cu ON cu.id = e.customer_id WHERE e.campaign_id = ? AND e.status NOT IN ('cancelled') GROUP BY source ORDER BY count DESC`,
        [k.id],
      );
      const types = await all(
        c.env.DB,
        `SELECT cu.customer_type, COUNT(*) AS count FROM campaign_enrollments e JOIN customers cu ON cu.id = e.customer_id WHERE e.campaign_id = ? AND e.status NOT IN ('cancelled') GROUP BY cu.customer_type`,
        [k.id],
      );
      const service = await first<{ avg: number | null; total: number | null }>(c.env.DB, `SELECT AVG(service_value) AS avg, SUM(service_value) AS total FROM campaign_enrollments WHERE campaign_id = ? AND service_value IS NOT NULL`, [k.id]);
      return {
        ...k,
        stats,
        funnel: [
          { stage: "enrolled", count: stats.total_enrollments - stats.cancelled },
          { stage: "service_completed", count: stats.service_completed + stats.pending_verification + stats.verified + stats.rejected },
          { stage: "verified", count: stats.verified },
          { stage: "cashback_paid", count: stats.cashback_paid_count },
        ],
        enrollments_by_source: sources,
        enrollments_by_type: types,
        average_service_value: service?.avg ? Math.round(service.avg) : null,
        total_service_value: service?.total ?? 0,
      };
    }),
  );
  return c.json({ data });
});

analyticsRoutes.get("/analytics/content", requirePermission("analytics:read"), async (c) => {
  const { from, to, start, end } = range(c);
  const b = branchClause(c);
  const [byPillar, byStatus, weekly, jobs, byLanguage, generation] = await Promise.all([
    all(c.env.DB, `SELECT pillar, COUNT(*) AS count FROM content_items WHERE status = 'published' AND published_at BETWEEN ? AND ?${b.sql} GROUP BY pillar ORDER BY count DESC`, [start, end, ...b.params]),
    all(c.env.DB, `SELECT status, COUNT(*) AS count FROM content_items WHERE status <> 'archived'${b.sql} GROUP BY status`, b.params),
    all<{ week_start: string; count: number }>(
      c.env.DB,
      `SELECT ${WEEK_SQL("published_at")} AS week_start, COUNT(*) AS count FROM content_items WHERE status = 'published' AND published_at BETWEEN ? AND ?${b.sql} GROUP BY week_start`,
      [start, end, ...b.params],
    ),
    all(c.env.DB, `SELECT status, COUNT(*) AS count FROM publish_jobs WHERE created_at BETWEEN ? AND ? GROUP BY status`, [start, end]),
    all(c.env.DB, `SELECT primary_language AS language, COUNT(*) AS count FROM content_items WHERE created_at BETWEEN ? AND ?${b.sql} GROUP BY primary_language`, [start, end, ...b.params]),
    all(c.env.DB, `SELECT generation_mode AS mode, COUNT(*) AS count FROM content_items WHERE created_at BETWEEN ? AND ?${b.sql} GROUP BY generation_mode`, [start, end, ...b.params]),
  ]);
  return c.json({
    data: {
      range: { from, to },
      published_by_pillar: byPillar,
      status_counts: byStatus,
      published_weekly: weekStarts(from, to).map((w) => ({ week_start: w, count: weekly.find((x) => x.week_start === w)?.count ?? 0 })),
      publish_jobs: jobs,
      by_language: byLanguage,
      by_generation_mode: generation,
    },
  });
});

analyticsRoutes.get("/analytics/social", requirePermission("analytics:read"), async (c) => {
  const { from, to } = range(c);
  const b = branchClause(c);
  const profiles = await all<{ id: string; display_name: string; platform: string; connection_status: string }>(
    c.env.DB,
    `SELECT id, display_name, platform, connection_status FROM social_profiles WHERE status <> 'archived'${b.sql} ORDER BY display_name`,
    b.params,
  );
  const data = await Promise.all(
    profiles.map(async (p) => {
      const series = await all<{ metric_date: string; followers: number | null; reach: number | null; impressions: number | null; engagements: number | null; source: string }>(
        c.env.DB,
        `SELECT metric_date, followers, reach, impressions, engagements, source FROM social_metrics WHERE social_profile_id = ? AND metric_date BETWEEN ? AND ? ORDER BY metric_date`,
        [p.id, from, to],
      );
      const withFollowers = series.filter((s) => s.followers !== null);
      const firstF = withFollowers[0]?.followers ?? null;
      const lastF = withFollowers[withFollowers.length - 1]?.followers ?? null;
      return {
        ...p,
        sources: Array.from(new Set(series.map((s) => s.source))),
        latest_followers: lastF,
        follower_change: firstF !== null && lastF !== null ? lastF - firstF : null,
        total_reach: series.reduce((sum, s) => sum + (s.reach ?? 0), 0),
        series,
      };
    }),
  );
  return c.json({ data: { range: { from, to }, profiles: data } });
});

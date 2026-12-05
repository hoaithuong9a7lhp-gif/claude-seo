/** Social Profile Manager. */
import { Hono } from "hono";
import { z } from "zod";
import { ACCOUNT_TYPES, API_CAPABLE_PLATFORMS, CONTENT_LANGUAGES, HUMAN_ONLY_PLATFORMS, PLATFORMS, PROFILE_STATUSES, type Platform } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { csvResponse, toCsv } from "../lib/csv";
import { Where, all, first, hydrate, insert, paginate, parsePaging, parseSort, run, update } from "../lib/db";
import { badRequest, conflict, notFound } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, requirePermission } from "../lib/rbac";
import { nowIso } from "../lib/time";
import { parseBody, zIsoDate, zIsoDateTime, zUrl } from "../lib/validation";
import { syncProfileMetrics } from "../domain/social";

export const profileRoutes = new Hono<AppEnv>();

const scheduleSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM")).max(10).default([]),
  posts_per_week: z.number().int().min(0).max(50).default(0),
});

const baseSchema = z.object({
  platform: z.enum(PLATFORMS),
  display_name: z.string().trim().min(1).max(120),
  account_owner: z.string().trim().min(1).max(120),
  owner_authorization_at: zIsoDateTime.nullable().optional(),
  profile_url: zUrl.nullable().optional(),
  account_type: z.enum(ACCOUNT_TYPES),
  preferred_language: z.enum(CONTENT_LANGUAGES).default("vi"),
  target_community: z.string().trim().max(200).nullable().optional(),
  assigned_operator_id: z.string().max(64).nullable().optional(),
  content_schedule: scheduleSchema.nullable().optional(),
  internal_notes: z.string().trim().max(4000).nullable().optional(),
  status: z.enum(PROFILE_STATUSES).optional(),
  branch_id: z.string().max(64).nullable().optional(),
});

const JSON_COLS = ["authorized_permissions", "content_schedule"];

function validateCombination(platform: Platform, accountType: string, ownerAuthorizationAt: string | null | undefined) {
  if ((HUMAN_ONLY_PLATFORMS as readonly string[]).includes(platform)) {
    if (accountType !== "personal") throw badRequest("Personal Facebook/Instagram profiles must use account type 'personal'");
    if (!ownerAuthorizationAt) throw badRequest("Record when the profile owner authorized the studio to coordinate this personal profile (owner_authorization_at)");
  }
  if (platform === "facebook_page" && accountType === "personal") throw badRequest("Facebook Pages are business or creator accounts");
}

const SELECT = `sp.*, u.display_name AS assigned_operator_name, ia.name AS integration_account_name, ia.asset_type AS integration_asset_type`;
const FROM = `social_profiles sp LEFT JOIN users u ON u.id = sp.assigned_operator_id LEFT JOIN integration_accounts ia ON ia.id = sp.integration_account_id`;

function listWhere(c: { get: (k: "user") => AppEnv["Variables"]["user"] }, q: Record<string, string>) {
  return new Where()
    .branch(c.get("user"), "sp.branch_id")
    .eq("sp.platform", q.platform)
    .eq("sp.connection_status", q.connection_status)
    .eq("sp.assigned_operator_id", q.assigned_operator_id === "me" ? c.get("user").id : q.assigned_operator_id)
    .eq("sp.preferred_language", q.preferred_language)
    .eq("sp.status", q.status)
    .search(["sp.display_name", "sp.account_owner", "sp.target_community", "sp.profile_url"], q.q);
}

profileRoutes.get("/", requirePermission("profiles:read"), async (c) => {
  const q = c.req.query();
  const result = await paginate<Record<string, unknown>>(c.env.DB, {
    select: SELECT,
    from: FROM,
    where: listWhere(c, q),
    orderBy: parseSort(q, { display_name: "sp.display_name", platform: "sp.platform", updated_at: "sp.updated_at", connection_status: "sp.connection_status" }, "sp.display_name ASC"),
    paging: parsePaging(q),
  });
  return c.json({ ...result, data: result.data.map((r) => hydrate(r, { json: JSON_COLS })) });
});

profileRoutes.get("/export.csv", requirePermission("profiles:read"), async (c) => {
  const where = listWhere(c, c.req.query());
  const rows = await all<Record<string, unknown>>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} ${where.sql} ORDER BY sp.display_name`, where.params);
  await audit(c, { action: "profiles.exported", entity_type: "social_profile", metadata: { rows: rows.length } });
  return csvResponse(
    `social-profiles-${nowIso().slice(0, 10)}.csv`,
    toCsv(
      [
        { header: "profile_id", value: (r) => r.id },
        { header: "platform", value: (r) => r.platform },
        { header: "display_name", value: (r) => r.display_name },
        { header: "account_owner", value: (r) => r.account_owner },
        { header: "profile_url", value: (r) => r.profile_url },
        { header: "account_type", value: (r) => r.account_type },
        { header: "preferred_language", value: (r) => r.preferred_language },
        { header: "target_community", value: (r) => r.target_community },
        { header: "assigned_operator", value: (r) => r.assigned_operator_name },
        { header: "connection_status", value: (r) => r.connection_status },
        { header: "authorized_permissions", value: (r) => JSON.parse(String(r.authorized_permissions ?? "[]")) },
        { header: "status", value: (r) => r.status },
      ],
      rows,
    ),
  );
});

async function loadProfile(c: import("hono").Context<AppEnv>, id: string) {
  const row = await first<Record<string, unknown>>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} WHERE sp.id = ?`, [id]);
  return hydrate(assertInScope(c.get("user"), row, "Social profile"), { json: JSON_COLS });
}

profileRoutes.post("/", requirePermission("profiles:write"), async (c) => {
  const body = await parseBody(c, baseSchema);
  validateCombination(body.platform, body.account_type, body.owner_authorization_at);
  const apiCapable = (API_CAPABLE_PLATFORMS as readonly string[]).includes(body.platform);
  const id = newId("sp");
  const now = nowIso();
  await insert(c.env.DB, "social_profiles", {
    id,
    branch_id: branchForWrite(c.get("user"), body.branch_id),
    platform: body.platform,
    display_name: body.display_name,
    account_owner: body.account_owner,
    owner_authorization_at: body.owner_authorization_at ?? null,
    profile_url: body.profile_url ?? null,
    account_type: body.account_type,
    preferred_language: body.preferred_language,
    target_community: body.target_community ?? null,
    assigned_operator_id: body.assigned_operator_id ?? null,
    connection_method: apiCapable ? "meta_oauth" : "manual",
    connection_status: apiCapable ? "not_connected" : "manual",
    authorized_permissions: [],
    content_schedule: body.content_schedule ?? null,
    internal_notes: body.internal_notes ?? null,
    status: body.status ?? "active",
    created_by: c.get("user").id,
    created_at: now,
    updated_at: now,
  });
  await audit(c, { action: "profile.created", entity_type: "social_profile", entity_id: id, metadata: { platform: body.platform } });
  return c.json({ data: await loadProfile(c, id) }, 201);
});

profileRoutes.get("/:id", requirePermission("profiles:read"), async (c) => c.json({ data: await loadProfile(c, c.req.param("id")) }));

profileRoutes.patch("/:id", requirePermission("profiles:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadProfile(c, id);
  const body = await parseBody(c, baseSchema.partial());
  const platform = (body.platform ?? before.platform) as Platform;
  validateCombination(platform, body.account_type ?? String(before.account_type), body.owner_authorization_at !== undefined ? body.owner_authorization_at : (before.owner_authorization_at as string | null));
  const patch: Record<string, unknown> = { ...body, branch_id: body.branch_id !== undefined ? branchForWrite(c.get("user"), body.branch_id) : undefined };
  if (body.platform && body.platform !== before.platform) {
    if (before.integration_account_id) throw conflict("Unlink the connected account before changing the platform");
    const apiCapable = (API_CAPABLE_PLATFORMS as readonly string[]).includes(body.platform);
    patch.connection_method = apiCapable ? "meta_oauth" : "manual";
    patch.connection_status = apiCapable ? "not_connected" : "manual";
  }
  const fields = changedFields(before, patch);
  await update(c.env.DB, "social_profiles", id, { ...patch, updated_at: nowIso() });
  await audit(c, { action: "profile.updated", entity_type: "social_profile", entity_id: id, metadata: { fields } });
  return c.json({ data: await loadProfile(c, id) });
});

profileRoutes.delete("/:id", requirePermission("profiles:write"), async (c) => {
  const id = c.req.param("id");
  await loadProfile(c, id);
  const history = await first<{ n: number }>(
    c.env.DB,
    `SELECT (SELECT COUNT(*) FROM publish_jobs WHERE social_profile_id = ?) + (SELECT COUNT(*) FROM social_metrics WHERE social_profile_id = ?) + (SELECT COUNT(*) FROM inquiries WHERE social_profile_id = ?) AS n`,
    [id, id, id],
  );
  if ((history?.n ?? 0) > 0) {
    await update(c.env.DB, "social_profiles", id, { status: "archived", updated_at: nowIso() });
    await audit(c, { action: "profile.archived", entity_type: "social_profile", entity_id: id });
    return c.json({ data: { archived: true } });
  }
  await run(c.env.DB, `DELETE FROM social_profiles WHERE id = ?`, [id]);
  await audit(c, { action: "profile.deleted", entity_type: "social_profile", entity_id: id });
  return c.json({ data: { deleted: true } });
});

profileRoutes.post("/:id/link", requirePermission("profiles:connect"), async (c) => {
  const id = c.req.param("id");
  const profile = await loadProfile(c, id);
  const { integration_account_id } = await parseBody(c, z.object({ integration_account_id: z.string().min(3).max(64) }));
  const account = await first<{ id: string; asset_type: string; scopes: string; status: string }>(c.env.DB, `SELECT id, asset_type, scopes, status FROM integration_accounts WHERE id = ?`, [integration_account_id]);
  if (!account) throw notFound("Connected account");
  if (account.asset_type !== profile.platform) throw badRequest(`This ${account.asset_type} cannot be linked to a ${profile.platform} profile`);
  if (account.status !== "active") throw conflict("The connected account is not active. Reconnect it with Facebook Login.");
  await update(c.env.DB, "social_profiles", id, {
    integration_account_id: account.id,
    connection_method: "meta_oauth",
    connection_status: "connected",
    authorized_permissions: JSON.parse(account.scopes),
    updated_at: nowIso(),
  });
  await audit(c, { action: "profile.linked", entity_type: "social_profile", entity_id: id, metadata: { integration_account_id } });
  return c.json({ data: await loadProfile(c, id) });
});

profileRoutes.post("/:id/unlink", requirePermission("profiles:connect"), async (c) => {
  const id = c.req.param("id");
  const profile = await loadProfile(c, id);
  const apiCapable = (API_CAPABLE_PLATFORMS as readonly string[]).includes(String(profile.platform));
  await update(c.env.DB, "social_profiles", id, {
    integration_account_id: null,
    connection_status: apiCapable ? "not_connected" : "manual",
    authorized_permissions: [],
    updated_at: nowIso(),
  });
  await audit(c, { action: "profile.unlinked", entity_type: "social_profile", entity_id: id });
  return c.json({ data: await loadProfile(c, id) });
});

profileRoutes.post("/:id/sync", requirePermission("profiles:connect"), async (c) => {
  const id = c.req.param("id");
  await loadProfile(c, id);
  const result = await syncProfileMetrics(c.env, id);
  await audit(c, { action: "profile.synced", entity_type: "social_profile", entity_id: id });
  return c.json({ data: result });
});

profileRoutes.get("/:id/metrics", requirePermission("profiles:read"), async (c) => {
  const id = c.req.param("id");
  await loadProfile(c, id);
  const rows = await all(
    c.env.DB,
    `SELECT m.*, u.display_name AS recorded_by_name FROM social_metrics m LEFT JOIN users u ON u.id = m.recorded_by
      WHERE m.social_profile_id = ? ORDER BY m.metric_date DESC, m.source LIMIT 180`,
    [id],
  );
  return c.json({ data: rows });
});

const metricSchema = z.object({
  metric_date: zIsoDate,
  followers: z.number().int().min(0).nullable().optional(),
  reach: z.number().int().min(0).nullable().optional(),
  impressions: z.number().int().min(0).nullable().optional(),
  engagements: z.number().int().min(0).nullable().optional(),
  profile_views: z.number().int().min(0).nullable().optional(),
});

profileRoutes.post("/:id/metrics", requirePermission("profiles:write"), async (c) => {
  const id = c.req.param("id");
  await loadProfile(c, id);
  const b = await parseBody(c, metricSchema);
  await run(
    c.env.DB,
    `INSERT INTO social_metrics (id, social_profile_id, metric_date, followers, reach, impressions, engagements, profile_views, source, recorded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual_entry', ?, ?)
     ON CONFLICT(social_profile_id, metric_date, source) DO UPDATE SET followers = excluded.followers, reach = excluded.reach, impressions = excluded.impressions,
       engagements = excluded.engagements, profile_views = excluded.profile_views, recorded_by = excluded.recorded_by`,
    [newId("met"), id, b.metric_date, b.followers ?? null, b.reach ?? null, b.impressions ?? null, b.engagements ?? null, b.profile_views ?? null, c.get("user").id, nowIso()],
  );
  await audit(c, { action: "profile.metrics_recorded", entity_type: "social_profile", entity_id: id, metadata: { metric_date: b.metric_date } });
  return c.json({ data: { ok: true } }, 201);
});

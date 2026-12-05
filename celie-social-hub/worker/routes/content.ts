/** Content AI Studio: drafts, generation, translation, duplicates, approval workflow, scheduling. */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { CONTENT_FORMATS, CONTENT_LANGUAGES, CONTENT_PILLARS, CONTENT_STATUSES, HUMAN_ONLY_PLATFORMS } from "../../shared/constants";
import { DUPLICATE_WARN_THRESHOLD } from "../../shared/similarity";
import { dateInZone } from "../../shared/format";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { Where, all, first, hydrate, insert, paginate, parsePaging, parseSort, run, stmt, update } from "../lib/db";
import { badRequest, businessRule, forbidden, invalidTransition } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, can, requirePermission } from "../lib/rbac";
import { nowIso } from "../lib/time";
import { parseBody, zIsoDateTime } from "../lib/validation";
import { generateCaptions, translate } from "../integrations/ai";
import { checkDuplicates } from "../domain/content";
import { getSetting } from "../domain/settings";

export const contentRoutes = new Hono<AppEnv>();

const JSON_COLS = ["hashtags", "target_profile_ids"];
const BOOL_COLS = ["requires_disclosure"];
const CAPTION_FIELDS = ["caption_vi", "caption_en", "caption_zh", "hashtags", "call_to_action", "sponsorship_disclosure", "requires_disclosure"] as const;
const LOCKED_STATUSES = ["publishing", "published"];

const SELECT = `ci.*, cu.display_name AS created_by_name, au.display_name AS approved_by_name, cp.name AS campaign_name`;
const FROM = `content_items ci LEFT JOIN users cu ON cu.id = ci.created_by LEFT JOIN users au ON au.id = ci.approved_by LEFT JOIN campaigns cp ON cp.id = ci.campaign_id`;

const hashtagSchema = z.string().trim().regex(/^#[\p{L}\p{N}_]+$/u, "Hashtags start with # and contain no spaces").max(60);

const contentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  pillar: z.enum(CONTENT_PILLARS),
  format: z.enum(CONTENT_FORMATS).default("post"),
  primary_language: z.enum(CONTENT_LANGUAGES).default("vi"),
  caption_vi: z.string().max(5000).nullable().optional(),
  caption_en: z.string().max(5000).nullable().optional(),
  caption_zh: z.string().max(5000).nullable().optional(),
  hashtags: z.array(hashtagSchema).max(30).optional(),
  call_to_action: z.string().trim().max(300).nullable().optional(),
  campaign_id: z.string().max(64).nullable().optional(),
  requires_disclosure: z.boolean().optional(),
  sponsorship_disclosure: z.string().trim().max(500).nullable().optional(),
  generation_mode: z.enum(["human", "template", "ai"]).optional(),
  ai_provider: z.string().max(40).nullable().optional(),
  ai_model: z.string().max(80).nullable().optional(),
  generation_brief: z.string().max(2000).nullable().optional(),
  branch_id: z.string().max(64).nullable().optional(),
});

async function loadContent(c: Context<AppEnv>, id: string) {
  const row = await first<Record<string, unknown>>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} WHERE ci.id = ?`, [id]);
  return hydrate(assertInScope(c.get("user"), row, "Content"), { json: JSON_COLS, bool: BOOL_COLS });
}

async function recordReview(c: Context<AppEnv>, contentId: string, decision: string, comment?: string | null) {
  await insert(c.env.DB, "content_reviews", { id: newId("rev"), content_id: contentId, reviewer_id: c.get("user").id, decision, comment: comment ?? null, created_at: nowIso() });
}

async function storeDuplicateScore(c: Context<AppEnv>, id: string, texts: string[]) {
  const matches = await checkDuplicates(c.env, texts, id, 0.3);
  const best = matches[0];
  await update(c.env.DB, "content_items", id, { duplicate_score: best?.score ?? 0, duplicate_of_id: best && best.score >= DUPLICATE_WARN_THRESHOLD ? best.id : null });
  return matches;
}

function listWhere(c: Context<AppEnv>, q: Record<string, string>) {
  const w = new Where()
    .branch(c.get("user"), "ci.branch_id")
    .eq("ci.pillar", q.pillar)
    .eq("ci.campaign_id", q.campaign_id)
    .eq("ci.primary_language", q.primary_language)
    .eq("ci.created_by", q.created_by === "me" ? c.get("user").id : q.created_by)
    .search(["ci.title", "ci.caption_vi", "ci.caption_en", "ci.caption_zh"], q.q);
  if (q.status && (CONTENT_STATUSES as readonly string[]).includes(q.status)) w.eq("ci.status", q.status);
  else if (!q.status) w.add("ci.status <> 'archived'");
  if (q.from) w.add("ci.scheduled_at >= ?", new Date(q.from).toISOString());
  if (q.to) w.add("ci.scheduled_at <= ?", new Date(q.to.length === 10 ? `${q.to}T23:59:59.999Z` : q.to).toISOString());
  return w;
}

contentRoutes.get("/", requirePermission("content:read"), async (c) => {
  const q = c.req.query();
  const result = await paginate<Record<string, unknown>>(c.env.DB, {
    select: SELECT,
    from: FROM,
    where: listWhere(c, q),
    orderBy: parseSort(q, { title: "ci.title", updated_at: "ci.updated_at", scheduled_at: "ci.scheduled_at", status: "ci.status", created_at: "ci.created_at" }, "ci.updated_at DESC"),
    paging: parsePaging(q),
  });
  return c.json({ ...result, data: result.data.map((r) => hydrate(r, { json: JSON_COLS, bool: BOOL_COLS })) });
});

const generateSchema = z.object({
  pillar: z.enum(CONTENT_PILLARS),
  brief: z.string().trim().min(3).max(2000),
  languages: z.array(z.enum(CONTENT_LANGUAGES)).min(1).max(3),
  format: z.enum(CONTENT_FORMATS).default("post"),
  campaign_id: z.string().max(64).nullable().optional(),
  tone: z.string().trim().max(200).optional(),
});

contentRoutes.post("/generate", requirePermission("content:write"), async (c) => {
  const body = await parseBody(c, generateSchema);
  const campaign = body.campaign_id ? await first<{ name: string; disclosure_text: string }>(c.env.DB, `SELECT name, disclosure_text FROM campaigns WHERE id = ?`, [body.campaign_id]) : null;
  if (body.campaign_id && !campaign) throw badRequest("Unknown campaign");
  const [voice, business] = await Promise.all([getSetting(c.env, "brand_voice"), getSetting(c.env, "business")]);
  const result = await generateCaptions(c.env, { ...body, languages: [...new Set(body.languages)], campaign }, voice, business);
  await audit(c, { action: "content.generated", entity_type: "content", metadata: { mode: result.mode, provider: result.provider, model: result.model, pillar: body.pillar, languages: body.languages } });
  return c.json({ data: result });
});

contentRoutes.post("/translate", requirePermission("content:write"), async (c) => {
  const body = await parseBody(c, z.object({ text: z.string().trim().min(1).max(5000), from: z.enum(CONTENT_LANGUAGES), to: z.array(z.enum(CONTENT_LANGUAGES)).min(1).max(3) }));
  const voice = await getSetting(c.env, "brand_voice");
  const result = await translate(c.env, body.text, body.from, body.to, voice);
  await audit(c, { action: "content.translated", entity_type: "content", metadata: { from: body.from, to: body.to, model: result.model } });
  return c.json({ data: result });
});

contentRoutes.post("/check-duplicates", requirePermission("content:read"), async (c) => {
  const body = await parseBody(c, z.object({ texts: z.array(z.string().max(5000)).min(1).max(3), exclude_id: z.string().max(64).optional() }));
  const approval = await getSetting(c.env, "approval");
  const matches = await checkDuplicates(c.env, body.texts, body.exclude_id, approval.duplicate_warn_threshold);
  return c.json({ data: { matches, warn_threshold: approval.duplicate_warn_threshold, block_threshold: approval.duplicate_block_threshold } });
});

contentRoutes.post("/", requirePermission("content:write"), async (c) => {
  const body = await parseBody(c, contentSchema);
  if (body.campaign_id && !(await first(c.env.DB, `SELECT id FROM campaigns WHERE id = ?`, [body.campaign_id]))) throw badRequest("Unknown campaign");
  const id = newId("cnt");
  const now = nowIso();
  let disclosure = body.sponsorship_disclosure ?? null;
  if (body.campaign_id && !disclosure) {
    disclosure = (await first<{ disclosure_text: string }>(c.env.DB, `SELECT disclosure_text FROM campaigns WHERE id = ?`, [body.campaign_id]))?.disclosure_text ?? null;
  }
  await insert(c.env.DB, "content_items", {
    ...body,
    id,
    branch_id: branchForWrite(c.get("user"), body.branch_id),
    hashtags: body.hashtags ?? [],
    target_profile_ids: [],
    requires_disclosure: body.requires_disclosure ?? (!!body.campaign_id || body.pillar === "campaign"),
    sponsorship_disclosure: disclosure,
    generation_mode: body.generation_mode ?? "human",
    status: "draft",
    created_by: c.get("user").id,
    created_at: now,
    updated_at: now,
  });
  await storeDuplicateScore(c, id, [body.caption_vi ?? "", body.caption_en ?? "", body.caption_zh ?? ""]);
  await audit(c, { action: "content.created", entity_type: "content", entity_id: id, metadata: { pillar: body.pillar, generation_mode: body.generation_mode ?? "human" } });
  return c.json({ data: await loadContent(c, id) }, 201);
});

contentRoutes.get("/:id", requirePermission("content:read"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  const user = c.get("user");
  const [media, reviews, jobs, approval] = await Promise.all([
    all(c.env.DB, `SELECT m.id, m.filename, m.mime_type, m.alt_text, m.usage_rights, cm.position FROM content_media cm JOIN media_assets m ON m.id = cm.media_id WHERE cm.content_id = ? ORDER BY cm.position`, [id]),
    all(c.env.DB, `SELECT r.id, r.decision, r.comment, r.created_at, u.display_name AS reviewer_name FROM content_reviews r LEFT JOIN users u ON u.id = r.reviewer_id WHERE r.content_id = ? ORDER BY r.created_at DESC`, [id]),
    all(c.env.DB, `SELECT j.*, sp.display_name AS profile_name, sp.platform FROM publish_jobs j JOIN social_profiles sp ON sp.id = j.social_profile_id WHERE j.content_id = ? ORDER BY j.created_at`, [id]),
    getSetting(c.env, "approval"),
  ]);
  const duplicates = await checkDuplicates(c.env, [String(item.caption_vi ?? ""), String(item.caption_en ?? ""), String(item.caption_zh ?? "")], id, approval.duplicate_warn_threshold);
  const status = String(item.status);
  const isAuthor = item.created_by === user.id;
  return c.json({
    data: {
      ...item,
      media,
      reviews,
      jobs,
      duplicates,
      approval_rules: { require_distinct_approver: approval.require_distinct_approver, duplicate_block_threshold: approval.duplicate_block_threshold },
      permissions: {
        can_edit: can(user, "content:write") && !LOCKED_STATUSES.includes(status) && status !== "archived",
        can_approve: can(user, "content:approve") && status === "in_review" && !(approval.require_distinct_approver && isAuthor),
        can_publish: can(user, "content:publish") && ["approved", "scheduled", "failed"].includes(status),
      },
    },
  });
});

contentRoutes.patch("/:id", requirePermission("content:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadContent(c, id);
  const status = String(before.status);
  if (LOCKED_STATUSES.includes(status)) throw invalidTransition(status, "edited");
  if (status === "archived") throw businessRule("Archived content cannot be edited");
  const body = await parseBody(c, contentSchema.partial());
  if (body.campaign_id && !(await first(c.env.DB, `SELECT id FROM campaigns WHERE id = ?`, [body.campaign_id]))) throw badRequest("Unknown campaign");
  const fields = changedFields(before, body as Record<string, unknown>);
  const captionChanged = fields.some((f) => (CAPTION_FIELDS as readonly string[]).includes(f));
  const patch: Record<string, unknown> = { ...body, branch_id: body.branch_id !== undefined ? branchForWrite(c.get("user"), body.branch_id) : undefined, updated_at: nowIso() };
  // Approval covers the exact text: editing approved/scheduled captions returns the item to draft.
  if (captionChanged && ["approved", "scheduled", "failed"].includes(status)) {
    Object.assign(patch, { status: "draft", approved_by: null, approved_at: null, scheduled_at: null });
    await run(c.env.DB, `DELETE FROM daily_tasks WHERE related_entity_type = 'content' AND related_entity_id = ? AND category = 'manual_posting' AND status = 'todo'`, [id]);
    await run(c.env.DB, `DELETE FROM publish_jobs WHERE content_id = ? AND status IN ('queued','failed','blocked')`, [id]);
    await recordReview(c, id, "unapproved", "Captions edited after approval - approval revoked automatically.");
  }
  await update(c.env.DB, "content_items", id, patch);
  if (captionChanged) {
    const after = await loadContent(c, id);
    await storeDuplicateScore(c, id, [String(after.caption_vi ?? ""), String(after.caption_en ?? ""), String(after.caption_zh ?? "")]);
  }
  await audit(c, { action: "content.updated", entity_type: "content", entity_id: id, metadata: { fields, approval_revoked: captionChanged && ["approved", "scheduled", "failed"].includes(status) } });
  return c.json({ data: await loadContent(c, id) });
});

contentRoutes.delete("/:id", requirePermission("content:write"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  if (!["draft", "changes_requested"].includes(String(item.status))) throw businessRule("Only drafts can be deleted. Archive reviewed or published content instead.");
  await run(c.env.DB, `DELETE FROM content_items WHERE id = ?`, [id]);
  await audit(c, { action: "content.deleted", entity_type: "content", entity_id: id });
  return c.json({ data: { deleted: true } });
});

contentRoutes.post("/:id/submit", requirePermission("content:write"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  const status = String(item.status);
  if (!["draft", "changes_requested"].includes(status)) throw invalidTransition(status, "in_review");
  const captions = [item.caption_vi, item.caption_en, item.caption_zh].map((x) => String(x ?? "").trim());
  if (!captions.some(Boolean)) throw businessRule("Write at least one caption before submitting");
  const approval = await getSetting(c.env, "approval");
  if (approval.require_disclosure_for_campaign_content && (item.campaign_id || item.pillar === "campaign") && (!item.requires_disclosure || !String(item.sponsorship_disclosure ?? "").trim())) {
    throw businessRule("Campaign content must carry a clear sponsorship disclosure");
  }
  const dupes = await checkDuplicates(c.env, captions, id, approval.duplicate_block_threshold);
  if (dupes.length) throw businessRule(`This looks like a duplicate of "${dupes[0].title}" (similarity ${Math.round(dupes[0].score * 100)}%). Rewrite it before submitting.`, { matches: dupes });
  await update(c.env.DB, "content_items", id, { status: "in_review", submitted_at: nowIso(), updated_at: nowIso() });
  await recordReview(c, id, "submitted");
  await audit(c, { action: "content.submitted", entity_type: "content", entity_id: id });
  return c.json({ data: await loadContent(c, id) });
});

contentRoutes.post("/:id/approve", requirePermission("content:approve"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  if (item.status !== "in_review") throw invalidTransition(String(item.status), "approved");
  const { comment } = await parseBody(c, z.object({ comment: z.string().trim().max(1000).optional() }));
  const approval = await getSetting(c.env, "approval");
  if (approval.require_distinct_approver && item.created_by === c.get("user").id) throw forbidden("Four-eyes rule: someone other than the author must approve this content");
  await update(c.env.DB, "content_items", id, { status: "approved", approved_by: c.get("user").id, approved_at: nowIso(), updated_at: nowIso() });
  await recordReview(c, id, "approved", comment);
  await audit(c, { action: "content.approved", entity_type: "content", entity_id: id });
  return c.json({ data: await loadContent(c, id) });
});

contentRoutes.post("/:id/request-changes", requirePermission("content:approve"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  if (item.status !== "in_review") throw invalidTransition(String(item.status), "changes_requested");
  const { comment } = await parseBody(c, z.object({ comment: z.string().trim().min(3).max(1000) }));
  await update(c.env.DB, "content_items", id, { status: "changes_requested", updated_at: nowIso() });
  await recordReview(c, id, "changes_requested", comment);
  await audit(c, { action: "content.changes_requested", entity_type: "content", entity_id: id });
  return c.json({ data: await loadContent(c, id) });
});

contentRoutes.post("/:id/schedule", requirePermission("content:publish"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  const status = String(item.status);
  if (!["approved", "scheduled", "failed"].includes(status) || !item.approved_by) throw businessRule("Only approved content can be scheduled");
  const body = await parseBody(c, z.object({ scheduled_at: zIsoDateTime, profile_ids: z.array(z.string().max(64)).min(1).max(20) }));
  if (Date.parse(body.scheduled_at) < Date.now() + 60_000) throw badRequest("Schedule at least one minute in the future");
  const ids = [...new Set(body.profile_ids)];
  const profiles = await all<{ id: string; platform: string; connection_status: string; status: string; assigned_operator_id: string | null; display_name: string; branch_id: string | null }>(
    c.env.DB,
    `SELECT id, platform, connection_status, status, assigned_operator_id, display_name, branch_id FROM social_profiles WHERE id IN (${ids.map(() => "?").join(",")})`,
    ids,
  );
  if (profiles.length !== ids.length) throw badRequest("Unknown social profile in profile_ids");
  for (const p of profiles) {
    assertInScope(c.get("user"), p, "Social profile");
    if (p.status !== "active") throw businessRule(`${p.display_name} is not active`);
  }
  const mediaCount = await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM content_media WHERE content_id = ?`, [id]);
  if (profiles.some((p) => p.platform === "instagram_business" && p.connection_status === "connected") && !mediaCount?.n) {
    throw businessRule("Instagram publishing needs at least one attached image or video");
  }
  // Clear previous plan, then create manual posting tasks for human-operated / unconnected profiles.
  await run(c.env.DB, `DELETE FROM daily_tasks WHERE related_entity_type = 'content' AND related_entity_id = ? AND category = 'manual_posting' AND status = 'todo'`, [id]);
  await run(c.env.DB, `DELETE FROM publish_jobs WHERE content_id = ? AND status IN ('queued','failed','blocked')`, [id]);
  const taskDate = dateInZone(new Date(body.scheduled_at));
  const now = nowIso();
  const manual = profiles.filter((p) => p.connection_status !== "connected");
  const statements = manual.map((p) =>
    stmt(
      c.env.DB,
      `INSERT INTO daily_tasks (id, branch_id, task_date, template_id, generation_key, title, description, category, assigned_to, status, priority, related_entity_type, related_entity_id, link_path, human_only, generated_by, created_at, updated_at)
       VALUES (?, ?, ?, 'tt_manual', ?, ?, ?, 'manual_posting', ?, 'todo', 'normal', 'content', ?, ?, 1, 'user', ?, ?)
       ON CONFLICT(generation_key) DO UPDATE SET task_date = excluded.task_date, status = 'todo', updated_at = excluded.updated_at`,
      [
        newId("tsk"),
        p.branch_id ?? item.branch_id ?? null,
        taskDate,
        `manual_post:${id}:${p.id}`,
        `Post "${String(item.title).slice(0, 80)}" on ${p.display_name}`,
        `${(HUMAN_ONLY_PLATFORMS as readonly string[]).includes(p.platform) ? "Personal profile - post by hand." : "Profile not connected to an API - post by hand."} Scheduled for ${body.scheduled_at}. Use the approved caption exactly.`,
        p.assigned_operator_id,
        id,
        `/content/${id}`,
        now,
        now,
      ],
    ),
  );
  if (statements.length) await c.env.DB.batch(statements);
  await update(c.env.DB, "content_items", id, { status: "scheduled", scheduled_at: body.scheduled_at, target_profile_ids: ids, updated_at: nowIso() });
  await audit(c, { action: "content.scheduled", entity_type: "content", entity_id: id, metadata: { scheduled_at: body.scheduled_at, profiles: ids.length, manual_profiles: manual.length } });
  return c.json({ data: { ...(await loadContent(c, id)), manual_tasks_created: manual.length, api_profiles: profiles.length - manual.length } });
});

contentRoutes.post("/:id/unschedule", requirePermission("content:publish"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  if (!["scheduled", "failed"].includes(String(item.status))) throw invalidTransition(String(item.status), "approved");
  await run(c.env.DB, `DELETE FROM daily_tasks WHERE related_entity_type = 'content' AND related_entity_id = ? AND category = 'manual_posting' AND status = 'todo'`, [id]);
  await run(c.env.DB, `DELETE FROM publish_jobs WHERE content_id = ? AND status IN ('queued','failed','blocked')`, [id]);
  await update(c.env.DB, "content_items", id, { status: "approved", scheduled_at: null, updated_at: nowIso() });
  await audit(c, { action: "content.unscheduled", entity_type: "content", entity_id: id });
  return c.json({ data: await loadContent(c, id) });
});

contentRoutes.post("/:id/archive", requirePermission("content:write"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  if (["publishing", "scheduled"].includes(String(item.status))) throw businessRule("Unschedule the content before archiving it");
  await update(c.env.DB, "content_items", id, { status: "archived", updated_at: nowIso() });
  await audit(c, { action: "content.archived", entity_type: "content", entity_id: id });
  return c.json({ data: await loadContent(c, id) });
});

contentRoutes.get("/:id/reviews", requirePermission("content:read"), async (c) => {
  const id = c.req.param("id");
  await loadContent(c, id);
  return c.json({ data: await all(c.env.DB, `SELECT r.*, u.display_name AS reviewer_name FROM content_reviews r LEFT JOIN users u ON u.id = r.reviewer_id WHERE r.content_id = ? ORDER BY r.created_at DESC`, [id]) });
});

contentRoutes.get("/:id/jobs", requirePermission("content:read"), async (c) => {
  const id = c.req.param("id");
  await loadContent(c, id);
  return c.json({ data: await all(c.env.DB, `SELECT j.*, sp.display_name AS profile_name, sp.platform FROM publish_jobs j JOIN social_profiles sp ON sp.id = j.social_profile_id WHERE j.content_id = ? ORDER BY j.created_at`, [id]) });
});

contentRoutes.put("/:id/media", requirePermission("content:write"), async (c) => {
  const id = c.req.param("id");
  const item = await loadContent(c, id);
  if (LOCKED_STATUSES.includes(String(item.status))) throw invalidTransition(String(item.status), "edited");
  const { media_ids } = await parseBody(c, z.object({ media_ids: z.array(z.string().max(64)).max(10) }));
  const unique = [...new Set(media_ids)];
  if (unique.length) {
    const found = await all<{ id: string; usage_rights: string }>(c.env.DB, `SELECT id, usage_rights FROM media_assets WHERE id IN (${unique.map(() => "?").join(",")})`, unique);
    if (found.length !== unique.length) throw badRequest("Unknown media id");
    if (found.some((m) => m.usage_rights === "pending_consent")) throw businessRule("Media with pending consent cannot be attached until consent is recorded");
  }
  await c.env.DB.batch([
    stmt(c.env.DB, `DELETE FROM content_media WHERE content_id = ?`, [id]),
    ...unique.map((m, i) => stmt(c.env.DB, `INSERT INTO content_media (content_id, media_id, position) VALUES (?, ?, ?)`, [id, m, i])),
  ]);
  const wasApproved = ["approved", "scheduled"].includes(String(item.status));
  if (wasApproved) {
    await update(c.env.DB, "content_items", id, { status: "draft", approved_by: null, approved_at: null, scheduled_at: null, updated_at: nowIso() });
    await run(c.env.DB, `DELETE FROM daily_tasks WHERE related_entity_type = 'content' AND related_entity_id = ? AND category = 'manual_posting' AND status = 'todo'`, [id]);
    await recordReview(c, id, "unapproved", "Media changed after approval - approval revoked automatically.");
  }
  await audit(c, { action: "content.media_updated", entity_type: "content", entity_id: id, metadata: { media: unique.length, approval_revoked: wasApproved } });
  return c.json({ data: { media_ids: unique, approval_revoked: wasApproved } });
});

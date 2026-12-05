/**
 * Content domain: duplicate detection and the publishing pipeline.
 *
 * Publishing only ever happens for `approved` -> `scheduled` content, only to profiles connected
 * through the official Meta API, and a job is marked `succeeded` only when the Graph API returns a
 * post id. Human-operated profiles get manual posting tasks instead.
 */
import { findSimilar, type SimilarityCandidate } from "../../shared/similarity";
import type { Env } from "../env";
import { auditSystem } from "../lib/audit";
import { hmacHex } from "../lib/crypto";
import { all, first, run } from "../lib/db";
import { HttpError } from "../lib/errors";
import { newId } from "../lib/ids";
import { nowIso } from "../lib/time";
import { MetaClient, metaConfig } from "../integrations/meta";
import { linkedAccount } from "./social";

export interface ContentRow {
  id: string;
  title: string;
  status: string;
  pillar: string;
  primary_language: string;
  caption_vi: string | null;
  caption_en: string | null;
  caption_zh: string | null;
  hashtags: string;
  call_to_action: string | null;
  requires_disclosure: number;
  sponsorship_disclosure: string | null;
  target_profile_ids: string;
  scheduled_at: string | null;
  created_by: string | null;
  branch_id: string | null;
}

export async function duplicateCandidates(env: Env, excludeId?: string): Promise<SimilarityCandidate[]> {
  const rows = await all<{ id: string; title: string; caption_vi: string | null; caption_en: string | null; caption_zh: string | null }>(
    env.DB,
    `SELECT id, title, caption_vi, caption_en, caption_zh FROM content_items WHERE status <> 'archived' AND id <> ? ORDER BY updated_at DESC LIMIT 500`,
    [excludeId ?? ""],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, texts: [r.caption_vi ?? "", r.caption_en ?? "", r.caption_zh ?? ""] }));
}

export async function checkDuplicates(env: Env, texts: string[], excludeId: string | undefined, threshold: number) {
  return findSimilar(texts, await duplicateCandidates(env, excludeId), threshold);
}

// ---------------------------------------------------------------------------
// Signed public media URLs (Instagram fetches media from a public URL)
// ---------------------------------------------------------------------------

export async function signMediaUrl(env: Env, mediaId: string, ttlSeconds = 3600): Promise<string | null> {
  if (!env.MEDIA_URL_SIGNING_KEY) return null;
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await hmacHex(env.MEDIA_URL_SIGNING_KEY, `${mediaId}:${exp}`, "MEDIA_URL_SIGNING_KEY");
  return `${env.APP_BASE_URL.replace(/\/$/, "")}/api/public/media/${mediaId}?exp=${exp}&sig=${sig}`;
}

export async function verifyMediaSignature(env: Env, mediaId: string, exp: string, sig: string): Promise<boolean> {
  if (!env.MEDIA_URL_SIGNING_KEY || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  const expected = await hmacHex(env.MEDIA_URL_SIGNING_KEY, `${mediaId}:${exp}`, "MEDIA_URL_SIGNING_KEY");
  return expected === sig;
}

// ---------------------------------------------------------------------------
// Message composition
// ---------------------------------------------------------------------------

export function composeMessage(content: ContentRow, language: string): string {
  const captions: Record<string, string | null> = { vi: content.caption_vi, en: content.caption_en, zh: content.caption_zh };
  const caption = captions[language] || captions[content.primary_language] || content.caption_vi || content.caption_en || content.caption_zh || "";
  const tags: string[] = JSON.parse(content.hashtags || "[]");
  let text = caption.trim();
  const missingTags = tags.filter((t) => !text.includes(t));
  if (missingTags.length) text = `${text}\n\n${missingTags.join(" ")}`;
  if (content.requires_disclosure && content.sponsorship_disclosure && !text.includes(content.sponsorship_disclosure)) {
    text = `${text}\n\n${content.sponsorship_disclosure}`;
  }
  return text;
}

// ---------------------------------------------------------------------------
// Dispatch & jobs
// ---------------------------------------------------------------------------

/** Called by the 5-minute cron: creates publish jobs for due content and returns their ids. */
export async function dispatchDueContent(env: Env, now = new Date()): Promise<{ content: number; jobs: string[] }> {
  const due = await all<ContentRow>(env.DB, `SELECT * FROM content_items WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at LIMIT 50`, [now.toISOString()]);
  const jobIds: string[] = [];
  let contentCount = 0;
  for (const c of due) {
    const profileIds: string[] = JSON.parse(c.target_profile_ids || "[]");
    const connected = profileIds.length
      ? await all<{ id: string }>(env.DB, `SELECT id FROM social_profiles WHERE id IN (${profileIds.map(() => "?").join(",")}) AND connection_status = 'connected' AND status = 'active'`, profileIds)
      : [];
    if (!connected.length) continue; // manual-only: published when the manual posting tasks are completed
    for (const p of connected) {
      const id = newId("job");
      const res = await run(
        env.DB,
        `INSERT INTO publish_jobs (id, content_id, social_profile_id, status, attempts, scheduled_for, created_at) VALUES (?, ?, ?, 'queued', 0, ?, ?)
         ON CONFLICT(content_id, social_profile_id) DO NOTHING`,
        [id, c.id, p.id, c.scheduled_at, nowIso()],
      );
      if ((res.meta?.changes ?? 0) > 0) jobIds.push(id);
    }
    await run(env.DB, `UPDATE content_items SET status = 'publishing', updated_at = ? WHERE id = ? AND status = 'scheduled'`, [nowIso(), c.id]);
    contentCount++;
  }
  return { content: contentCount, jobs: jobIds };
}

export async function processPublishJob(env: Env, jobId: string, fetchImpl?: typeof fetch): Promise<{ status: string; error?: string }> {
  const job = await first<{ id: string; content_id: string; social_profile_id: string; status: string; attempts: number }>(env.DB, `SELECT * FROM publish_jobs WHERE id = ?`, [jobId]);
  if (!job || job.status === "succeeded") return { status: job?.status ?? "missing" };
  const content = await first<ContentRow>(env.DB, `SELECT * FROM content_items WHERE id = ?`, [job.content_id]);
  const finish = async (status: "succeeded" | "failed" | "blocked", extra: { external_post_id?: string; error?: string }) => {
    await run(env.DB, `UPDATE publish_jobs SET status = ?, external_post_id = ?, error = ?, finished_at = ?, attempts = attempts + 1 WHERE id = ?`, [
      status,
      extra.external_post_id ?? null,
      extra.error?.slice(0, 500) ?? null,
      nowIso(),
      jobId,
    ]);
    await refreshContentStatus(env, job.content_id);
    await auditSystem(env, { action: `publish.${status}`, entity_type: "content", entity_id: job.content_id, metadata: { job_id: jobId, social_profile_id: job.social_profile_id, error: extra.error } });
    return { status, error: extra.error };
  };

  if (!content || !["publishing", "scheduled"].includes(content.status)) return finish("blocked", { error: "Content is no longer scheduled for publishing" });
  const cfg = metaConfig(env);
  if (!cfg) return finish("blocked", { error: "integration_not_configured: Meta Graph API credentials are not set" });
  const acct = await linkedAccount(env, job.social_profile_id);
  if (!acct || acct.status !== "active") return finish("blocked", { error: "Profile is not connected to an active Meta account" });

  await run(env.DB, `UPDATE publish_jobs SET status = 'running', started_at = ? WHERE id = ?`, [nowIso(), jobId]);
  const profile = await first<{ preferred_language: string }>(env.DB, `SELECT preferred_language FROM social_profiles WHERE id = ?`, [job.social_profile_id]);
  const message = composeMessage(content, profile?.preferred_language ?? content.primary_language);
  const media = await first<{ id: string; mime_type: string }>(
    env.DB,
    `SELECT m.id, m.mime_type FROM content_media cm JOIN media_assets m ON m.id = cm.media_id WHERE cm.content_id = ? ORDER BY cm.position LIMIT 1`,
    [content.id],
  );
  const mediaUrl = media ? await signMediaUrl(env, media.id) : null;
  if (media && !mediaUrl) return finish("blocked", { error: "MEDIA_URL_SIGNING_KEY is not set; media cannot be shared with Meta" });

  try {
    const client = new MetaClient(cfg, fetchImpl);
    let postId: string;
    if (acct.asset_type === "facebook_page") {
      const r = await client.publishPagePost(acct.external_id, acct.token, { message, imageUrl: media?.mime_type.startsWith("image/") ? mediaUrl ?? undefined : undefined });
      postId = (r as { post_id?: string; id: string }).post_id ?? r.id;
    } else {
      if (!mediaUrl) return finish("failed", { error: "Instagram posts need an attached image or video" });
      const isVideo = media!.mime_type.startsWith("video/");
      const r = await client.publishInstagram(acct.external_id, acct.token, { caption: message, imageUrl: isVideo ? undefined : mediaUrl, videoUrl: isVideo ? mediaUrl : undefined });
      postId = r.id;
    }
    return finish("succeeded", { external_post_id: postId });
  } catch (e) {
    return finish("failed", { error: e instanceof HttpError ? e.message : e instanceof Error ? e.message : String(e) });
  }
}

/** Derives content status from its API publish jobs. */
export async function refreshContentStatus(env: Env, contentId: string): Promise<void> {
  const jobs = await all<{ status: string }>(env.DB, `SELECT status FROM publish_jobs WHERE content_id = ?`, [contentId]);
  if (!jobs.length) return;
  if (jobs.some((j) => j.status === "queued" || j.status === "running")) return;
  const allOk = jobs.every((j) => j.status === "succeeded");
  await run(
    env.DB,
    `UPDATE content_items SET status = ?, published_at = CASE WHEN ? = 'published' THEN ? ELSE published_at END, updated_at = ? WHERE id = ? AND status IN ('publishing','scheduled')`,
    [allOk ? "published" : "failed", allOk ? "published" : "failed", nowIso(), nowIso(), contentId],
  );
}

/** Manual-only content is marked published once every manual posting task for it is done. */
export async function refreshManualPublication(env: Env, contentId: string): Promise<void> {
  const tasks = await all<{ status: string }>(env.DB, `SELECT status FROM daily_tasks WHERE related_entity_type = 'content' AND related_entity_id = ? AND category = 'manual_posting'`, [contentId]);
  if (!tasks.length || !tasks.every((t) => t.status === "done" || t.status === "skipped")) return;
  if (!tasks.some((t) => t.status === "done")) return;
  const jobs = await first<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM publish_jobs WHERE content_id = ?`, [contentId]);
  if ((jobs?.n ?? 0) > 0) return; // API jobs drive the status
  await run(env.DB, `UPDATE content_items SET status = 'published', published_at = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'`, [nowIso(), nowIso(), contentId]);
}

/** Social profile helpers: token access and metrics sync through the official Graph API. */
import type { Env } from "../env";
import { decrypt } from "../lib/crypto";
import { first, run } from "../lib/db";
import { HttpError, conflict, notConfigured } from "../lib/errors";
import { newId } from "../lib/ids";
import { nowIso, todayInStudio } from "../lib/time";
import { MetaClient, metaConfig } from "../integrations/meta";

export interface LinkedAccount {
  profile_id: string;
  platform: string;
  account_id: string;
  asset_type: string;
  external_id: string;
  token: string;
  status: string;
}

export async function linkedAccount(env: Env, profileId: string): Promise<LinkedAccount | null> {
  const row = await first<{ id: string; platform: string; connection_status: string; ia_id: string | null; asset_type: string; external_id: string; token_ciphertext: string; ia_status: string }>(
    env.DB,
    `SELECT sp.id, sp.platform, sp.connection_status, ia.id AS ia_id, ia.asset_type, ia.external_id, ia.token_ciphertext, ia.status AS ia_status
       FROM social_profiles sp LEFT JOIN integration_accounts ia ON ia.id = sp.integration_account_id WHERE sp.id = ?`,
    [profileId],
  );
  if (!row || !row.ia_id || row.connection_status !== "connected") return null;
  return {
    profile_id: row.id,
    platform: row.platform,
    account_id: row.ia_id,
    asset_type: row.asset_type,
    external_id: row.external_id,
    token: (await decrypt(env, row.token_ciphertext)) ?? "",
    status: row.ia_status,
  };
}

/** Pulls follower counts (and best-effort daily insights) for a connected profile. */
export async function syncProfileMetrics(env: Env, profileId: string, fetchImpl?: typeof fetch): Promise<{ metric_date: string; followers: number | null; reach: number | null; warnings: string[] }> {
  const cfg = metaConfig(env);
  if (!cfg) throw notConfigured("Meta Graph API", "Set META_APP_ID and META_APP_SECRET.");
  const acct = await linkedAccount(env, profileId);
  if (!acct) throw conflict("This profile is not connected through the Meta API. Record metrics manually instead.");
  const client = new MetaClient(cfg, fetchImpl);
  const warnings: string[] = [];
  let followers: number | null = null;
  let reach: number | null = null;
  let impressions: number | null = null;
  let engagements: number | null = null;
  let profileViews: number | null = null;
  const today = todayInStudio();
  const since = Math.floor(Date.now() / 1000) - 2 * 86400;
  const until = Math.floor(Date.now() / 1000);

  try {
    if (acct.asset_type === "facebook_page") {
      const p = await client.pageFollowers(acct.external_id, acct.token);
      followers = p.followers_count ?? p.fan_count ?? null;
    } else {
      const ig = await client.instagramAccount(acct.external_id, acct.token);
      followers = ig.followers_count ?? null;
    }
  } catch (e) {
    await run(env.DB, `UPDATE integration_accounts SET status = 'error', last_error = ?, updated_at = ? WHERE id = ?`, [e instanceof Error ? e.message.slice(0, 300) : "error", nowIso(), acct.account_id]);
    throw e;
  }

  // Insight metric names change between Graph versions; failures are reported, never invented.
  try {
    const metrics = acct.asset_type === "facebook_page" ? ["page_impressions_unique", "page_post_engagements"] : ["reach", "profile_views"];
    const res = await client.insights(acct.external_id, acct.token, metrics, String(since), String(until));
    for (const m of res.data) {
      const v = m.values?.length ? m.values[m.values.length - 1].value : m.total_value?.value;
      if (typeof v !== "number") continue;
      if (m.name === "page_impressions_unique" || m.name === "reach") reach = v;
      if (m.name === "page_impressions") impressions = v;
      if (m.name === "page_post_engagements") engagements = v;
      if (m.name === "profile_views") profileViews = v;
    }
  } catch (e) {
    warnings.push(`Insights unavailable: ${e instanceof HttpError ? e.message : String(e)}`);
  }

  await run(
    env.DB,
    `INSERT INTO social_metrics (id, social_profile_id, metric_date, followers, reach, impressions, engagements, profile_views, source, recorded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'meta_insights', NULL, ?)
     ON CONFLICT(social_profile_id, metric_date, source) DO UPDATE SET followers = excluded.followers, reach = excluded.reach,
       impressions = excluded.impressions, engagements = excluded.engagements, profile_views = excluded.profile_views`,
    [newId("met"), profileId, today, followers, reach, impressions, engagements, profileViews, nowIso()],
  );
  await run(env.DB, `UPDATE social_profiles SET last_synced_at = ?, updated_at = ? WHERE id = ?`, [nowIso(), nowIso(), profileId]);
  return { metric_date: today, followers, reach, warnings };
}

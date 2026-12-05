/**
 * Background work (Cron Triggers + Queue consumer).
 *
 *  - every 5 minutes:   dispatch due scheduled content to connected Meta assets, purge expired state
 *  - 17:05 UTC (00:05 ICT): generate the day's task plan, enqueue social metrics sync, purge old data
 *
 * Without a Queue binding, publish jobs run inline so the pipeline still works in local development.
 */
import type { Env, JobMessage } from "../env";
import { auditSystem } from "../lib/audit";
import { all, run } from "../lib/db";
import { purgeExpiredSessions } from "../lib/session";
import { todayInStudio } from "../lib/time";
import { dispatchDueContent, processPublishJob } from "../domain/content";
import { syncProfileMetrics } from "../domain/social";
import { generateDailyPlan } from "../domain/tasks";
import { getSetting } from "../domain/settings";
import { metaConfig } from "../integrations/meta";

export const DAILY_CRON = "5 17 * * *";
export const WEBHOOK_RETENTION_DAYS = 30;

async function enqueue(env: Env, messages: JobMessage[], inline: (m: JobMessage) => Promise<unknown>): Promise<void> {
  if (!messages.length) return;
  if (env.JOBS) {
    for (let i = 0; i < messages.length; i += 100) await env.JOBS.sendBatch(messages.slice(i, i + 100).map((body) => ({ body })));
    return;
  }
  for (const m of messages) await inline(m);
}

export async function runFrequent(env: Env, now = new Date()): Promise<{ dispatched: number; jobs: number }> {
  const { content, jobs } = await dispatchDueContent(env, now);
  await enqueue(env, jobs.map((job_id) => ({ type: "publish", job_id }) as const), (m) => handleJob(env, m));
  await run(env.DB, `DELETE FROM oauth_states WHERE expires_at < ?`, [now.toISOString()]);
  return { dispatched: content, jobs: jobs.length };
}

export async function runDaily(env: Env, now = new Date()): Promise<Record<string, unknown>> {
  const summary: Record<string, unknown> = {};
  const tasks = await getSetting(env, "tasks");
  if (tasks.generate_daily) {
    const plan = await generateDailyPlan(env, todayInStudio(now), "cron");
    summary.tasks_created = plan.created;
  }
  if (metaConfig(env)) {
    const profiles = await all<{ id: string }>(env.DB, `SELECT id FROM social_profiles WHERE connection_status = 'connected' AND status = 'active'`);
    await enqueue(env, profiles.map((p) => ({ type: "sync_metrics", social_profile_id: p.id }) as const), (m) => handleJob(env, m));
    summary.metrics_sync_profiles = profiles.length;
  }
  summary.sessions_purged = await purgeExpiredSessions(env);
  const cutoff = new Date(now.getTime() - WEBHOOK_RETENTION_DAYS * 86_400_000).toISOString();
  const purged = await run(env.DB, `DELETE FROM webhook_events WHERE received_at < ?`, [cutoff]);
  summary.webhook_events_purged = purged.meta?.changes ?? 0;
  await auditSystem(env, { action: "system.daily_jobs", entity_type: "system", metadata: summary });
  return summary;
}

export async function handleScheduled(env: Env, cron: string, now = new Date()): Promise<void> {
  if (cron === DAILY_CRON) await runDaily(env, now);
  else await runFrequent(env, now);
}

export async function handleJob(env: Env, msg: JobMessage, fetchImpl?: typeof fetch): Promise<void> {
  if (msg.type === "publish") await processPublishJob(env, msg.job_id, fetchImpl);
  else if (msg.type === "sync_metrics") {
    try {
      await syncProfileMetrics(env, msg.social_profile_id, fetchImpl);
    } catch (e) {
      // Recorded on the integration account by syncProfileMetrics; a failed sync never fabricates data.
      await auditSystem(env, { action: "social.sync_failed", entity_type: "social_profile", entity_id: msg.social_profile_id, metadata: { error: e instanceof Error ? e.message : String(e) } });
    }
  }
}

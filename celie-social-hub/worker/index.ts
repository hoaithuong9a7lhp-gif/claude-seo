/**
 * Worker entry point: JSON API under /api, the React SPA from static assets for everything else,
 * Cron Triggers and the Queue consumer.
 */
import { createApp } from "./app";
import type { Env, JobMessage } from "./env";
import { handleJob, handleScheduled } from "./jobs/scheduled";

const app = createApp();

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return app.fetch(request, env, ctx);
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Static assets are not bound. Run `npm run build` and deploy with the [assets] binding.", { status: 404 });
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(handleScheduled(env, controller.cron, new Date(controller.scheduledTime)));
  },

  async queue(batch: MessageBatch<JobMessage>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      try {
        await handleJob(env, message.body);
        message.ack();
      } catch (e) {
        console.error("job failed", message.body, e);
        message.retry({ delaySeconds: 60 });
      }
    }
  },
} satisfies ExportedHandler<Env, JobMessage>;

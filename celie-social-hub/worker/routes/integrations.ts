/** Integration status, Meta OAuth (official Facebook Login), connected assets, Meta webhooks. */
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { audit, auditSystem } from "../lib/audit";
import { encrypt } from "../lib/crypto";
import { all, first, insert, run } from "../lib/db";
import { HttpError, notConfigured, notFound } from "../lib/errors";
import { newId, randomToken } from "../lib/ids";
import { requirePermission } from "../lib/rbac";
import { addHours, nowIso } from "../lib/time";
import { parseBody } from "../lib/validation";
import { aiStatus } from "../integrations/ai";
import { MetaClient, metaConfig, metaStatus, parseWebhookMessages, verifyWebhookSignature } from "../integrations/meta";
import { ingestInboundMessage } from "../domain/community";

export const integrationRoutes = new Hono<AppEnv>();
export const publicIntegrationRoutes = new Hono<AppEnv>();

export function integrationsStatus(env: AppEnv["Bindings"]) {
  return {
    meta: metaStatus(env),
    ai: aiStatus(env),
    storage: env.MEDIA ? { mode: "live", detail: "Cloudflare R2 bucket bound as MEDIA" } : { mode: "not_configured", detail: "Bind an R2 bucket as MEDIA to enable uploads." },
    queue: env.JOBS ? { mode: "live", detail: "Cloudflare Queue bound as JOBS" } : { mode: "not_configured", detail: "Bind a Queue as JOBS; publishing then runs inside the cron job." },
  };
}

integrationRoutes.get("/status", (c) => c.json({ data: integrationsStatus(c.env) }));

function safeRedirectPath(p: string | undefined | null): string {
  return p && /^\/[a-zA-Z0-9/_\-?=&]*$/.test(p) && !p.startsWith("//") ? p : "/social-profiles";
}

function callbackUrl(env: AppEnv["Bindings"]): string {
  return `${env.APP_BASE_URL.replace(/\/$/, "")}/api/integrations/meta/oauth/callback`;
}

integrationRoutes.post("/meta/oauth/start", requirePermission("profiles:connect"), async (c) => {
  const cfg = metaConfig(c.env);
  if (!cfg) throw notConfigured("Meta Graph API", "Set META_APP_ID and META_APP_SECRET.");
  const body = await parseBody(c, z.object({ redirect_after: z.string().max(200).optional() }));
  const state = randomToken(24);
  const now = new Date();
  await insert(c.env.DB, "oauth_states", {
    state,
    user_id: c.get("user").id,
    provider: "meta",
    redirect_after: safeRedirectPath(body.redirect_after),
    created_at: now.toISOString(),
    expires_at: addHours(now, 1 / 6).toISOString(),
  });
  await audit(c, { action: "integration.meta.oauth_started", entity_type: "integration", entity_id: "meta" });
  return c.json({ data: { url: new MetaClient(cfg).oauthDialogUrl(callbackUrl(c.env), state) } });
});

integrationRoutes.get("/meta/oauth/callback", async (c) => {
  const cfg = metaConfig(c.env);
  const { state, code, error, error_description } = c.req.query();
  const user = c.get("user");
  const row = state ? await first<{ user_id: string; redirect_after: string; expires_at: string }>(c.env.DB, `SELECT * FROM oauth_states WHERE state = ?`, [state]) : null;
  if (state) await run(c.env.DB, `DELETE FROM oauth_states WHERE state = ?`, [state]);
  const back = safeRedirectPath(row?.redirect_after);
  const go = (params: Record<string, string>) => c.redirect(`${back}${back.includes("?") ? "&" : "?"}${new URLSearchParams(params).toString()}`, 302);

  if (!cfg) return go({ meta: "error", reason: "not_configured" });
  if (!row || row.user_id !== user.id || Date.parse(row.expires_at) < Date.now()) return go({ meta: "error", reason: "invalid_state" });
  if (error || !code) return go({ meta: "error", reason: (error_description || error || "cancelled").slice(0, 100) });
  if (!user.permissions.includes("profiles:connect")) return go({ meta: "error", reason: "forbidden" });

  try {
    const client = new MetaClient(cfg);
    const short = await client.exchangeCode(code, callbackUrl(c.env));
    const long = await client.exchangeLongLived(short.access_token);
    const scopes = await client.grantedScopes(long.access_token);
    const pages = await client.listPages(long.access_token);
    const now = nowIso();
    let count = 0;
    for (const page of pages) {
      const token = await encrypt(c.env, page.access_token);
      const assets = [
        { asset_type: "facebook_page", external_id: page.id, name: page.name, username: null as string | null, parent: null as string | null },
        ...(page.instagram_business_account
          ? [{ asset_type: "instagram_business", external_id: page.instagram_business_account.id, name: page.instagram_business_account.username ?? `${page.name} (Instagram)`, username: page.instagram_business_account.username ?? null, parent: page.id }]
          : []),
      ];
      for (const a of assets) {
        await run(
          c.env.DB,
          `INSERT INTO integration_accounts (id, provider, asset_type, external_id, name, username, parent_external_id, token_ciphertext, scopes, token_expires_at, status, connected_by, created_at, updated_at)
           VALUES (?, 'meta', ?, ?, ?, ?, ?, ?, ?, NULL, 'active', ?, ?, ?)
           ON CONFLICT(provider, asset_type, external_id) DO UPDATE SET name = excluded.name, username = excluded.username, token_ciphertext = excluded.token_ciphertext,
             scopes = excluded.scopes, status = 'active', last_error = NULL, connected_by = excluded.connected_by, updated_at = excluded.updated_at`,
          [newId("int"), a.asset_type, a.external_id, a.name, a.username, a.parent, token, JSON.stringify(scopes), user.id, now, now],
        );
        count++;
      }
    }
    // Refresh granted permissions on already-linked profiles.
    await run(
      c.env.DB,
      `UPDATE social_profiles SET authorized_permissions = (SELECT scopes FROM integration_accounts ia WHERE ia.id = social_profiles.integration_account_id),
         connection_status = 'connected', updated_at = ? WHERE integration_account_id IN (SELECT id FROM integration_accounts WHERE status = 'active')`,
      [now],
    );
    await audit(c, { action: "integration.meta.connected", entity_type: "integration", entity_id: "meta", metadata: { assets: count, scopes } });
    return go({ meta: "connected", count: String(count) });
  } catch (e) {
    await audit(c, { action: "integration.meta.connect_failed", entity_type: "integration", entity_id: "meta", summary: e instanceof Error ? e.message : String(e) });
    return go({ meta: "error", reason: e instanceof HttpError ? e.message.slice(0, 120) : "connection_failed" });
  }
});

integrationRoutes.get("/meta/accounts", requirePermission("profiles:read"), async (c) => {
  const rows = await all<Record<string, unknown>>(
    c.env.DB,
    `SELECT ia.id, ia.asset_type, ia.external_id, ia.name, ia.username, ia.parent_external_id, ia.scopes, ia.status, ia.last_error, ia.updated_at,
            (SELECT COUNT(*) FROM social_profiles sp WHERE sp.integration_account_id = ia.id) AS linked_profiles
       FROM integration_accounts ia WHERE ia.provider = 'meta' ORDER BY ia.asset_type, ia.name`,
  );
  return c.json({ data: rows.map((r) => ({ ...r, scopes: JSON.parse(String(r.scopes ?? "[]")) })) });
});

integrationRoutes.delete("/meta/accounts/:id", requirePermission("profiles:connect"), async (c) => {
  const id = c.req.param("id");
  if (!(await first(c.env.DB, `SELECT id FROM integration_accounts WHERE id = ?`, [id]))) throw notFound("Connected account");
  const now = nowIso();
  await run(c.env.DB, `UPDATE social_profiles SET connection_status = 'revoked', authorized_permissions = '[]', updated_at = ? WHERE integration_account_id = ?`, [now, id]);
  await run(c.env.DB, `DELETE FROM integration_accounts WHERE id = ?`, [id]);
  await audit(c, { action: "integration.meta.account_removed", entity_type: "integration_account", entity_id: id });
  return c.json({ data: { ok: true } });
});

// ---------------------------------------------------------------------------
// Webhooks (public, verified)
// ---------------------------------------------------------------------------

publicIntegrationRoutes.get("/webhooks/meta", (c) => {
  const mode = c.req.query("hub.mode");
  const token = c.req.query("hub.verify_token");
  const challenge = c.req.query("hub.challenge");
  if (mode === "subscribe" && c.env.META_WEBHOOK_VERIFY_TOKEN && token === c.env.META_WEBHOOK_VERIFY_TOKEN && challenge) {
    return c.text(challenge, 200);
  }
  return c.json({ error: { code: "forbidden", message: "Webhook verification failed" } }, 403);
});

publicIntegrationRoutes.post("/webhooks/meta", async (c) => {
  const cfg = metaConfig(c.env);
  if (!cfg) throw notConfigured("Meta Graph API", "Webhooks need META_APP_SECRET to verify signatures.");
  const raw = await c.req.text();
  if (raw.length > 512 * 1024) throw new HttpError(413, "payload_too_large", "Payload too large");
  const valid = await verifyWebhookSignature(cfg.appSecret, raw, c.req.header("x-hub-signature-256"));
  if (!valid) throw new HttpError(401, "invalid_signature", "Invalid webhook signature");
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "validation_error", "Invalid JSON");
  }
  const eventId = newId("whk");
  await insert(c.env.DB, "webhook_events", {
    id: eventId,
    provider: "meta",
    object_type: (payload as { object?: string }).object ?? null,
    payload: raw,
    signature_valid: 1,
    received_at: nowIso(),
  });
  const messages = parseWebhookMessages(payload);
  let ingested = 0;
  try {
    for (const m of messages) {
      const r = await ingestInboundMessage(c.env, m);
      if (r) ingested++;
    }
    await run(c.env.DB, `UPDATE webhook_events SET processed_at = ? WHERE id = ?`, [nowIso(), eventId]);
  } catch (e) {
    await run(c.env.DB, `UPDATE webhook_events SET error = ? WHERE id = ?`, [e instanceof Error ? e.message.slice(0, 500) : "error", eventId]);
    await auditSystem(c.env, { action: "webhook.meta.failed", entity_type: "webhook_event", entity_id: eventId });
    throw e;
  }
  return c.json({ data: { received: messages.length, ingested } });
});

/**
 * Meta Graph API adapter (Facebook Pages + Instagram professional accounts).
 *
 * Live-only: every method performs the real HTTPS call to graph.facebook.com. When the app
 * credentials are missing the adapter reports `not_configured` and callers must refuse the
 * operation (HTTP 503) - nothing is ever simulated as successful.
 *
 * Scope of use is deliberately narrow: OAuth for Pages/IG assets the user administers, publishing
 * approved posts to those assets, reading insights, replying one-to-one to inbound messages inside
 * the platform's messaging window, and receiving signed webhooks. There is no access to personal
 * profiles, friend lists, or any non-official endpoint.
 */
import type { Env } from "../env";
import { hmacHexRaw, timingSafeEqual } from "../lib/crypto";
import { upstreamError } from "../lib/errors";

export const META_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "pages_messaging",
  "read_insights",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_messages",
  "instagram_manage_insights",
  "business_management",
];

/** Messenger / Instagram messaging: standard replies are allowed within 24h of the user's last message. */
export const MESSAGING_WINDOW_HOURS = 24;

export interface MetaConfig {
  appId: string;
  appSecret: string;
  graphVersion: string;
  webhookVerifyToken?: string;
}

export function metaConfig(env: Env): MetaConfig | null {
  if (!env.META_APP_ID || !env.META_APP_SECRET) return null;
  return {
    appId: env.META_APP_ID,
    appSecret: env.META_APP_SECRET,
    graphVersion: env.META_GRAPH_VERSION || "v23.0",
    webhookVerifyToken: env.META_WEBHOOK_VERIFY_TOKEN,
  };
}

export function metaStatus(env: Env): { mode: "live" | "not_configured"; detail: string } {
  return metaConfig(env)
    ? { mode: "live", detail: `Meta Graph API ${env.META_GRAPH_VERSION || "v23.0"} (app ${env.META_APP_ID})` }
    : { mode: "not_configured", detail: "Set META_APP_ID and META_APP_SECRET to connect Facebook Pages and Instagram professional accounts." };
}

export interface MetaPage {
  id: string;
  name: string;
  access_token: string;
  tasks?: string[];
  instagram_business_account?: { id: string; username?: string };
}

type FetchFn = typeof fetch;

export class MetaClient {
  private readonly base: string;

  constructor(
    private readonly cfg: MetaConfig,
    private readonly fetchImpl: FetchFn = (...args) => fetch(...args),
  ) {
    this.base = `https://graph.facebook.com/${cfg.graphVersion}`;
  }

  private async call<T>(method: "GET" | "POST" | "DELETE", path: string, params: Record<string, string | undefined>, token?: string): Promise<T> {
    const url = new URL(path.startsWith("http") ? path : `${this.base}${path}`);
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      if (method === "GET") url.searchParams.set(k, v);
      else body.set(k, v);
    }
    if (token) {
      if (method === "GET") url.searchParams.set("access_token", token);
      else body.set("access_token", token);
    }
    let res: Response;
    try {
      res = await this.fetchImpl(url.toString(), {
        method,
        headers: method === "GET" ? undefined : { "content-type": "application/x-www-form-urlencoded" },
        body: method === "GET" ? undefined : body.toString(),
      });
    } catch (e) {
      throw upstreamError("Meta Graph API", `network error: ${e instanceof Error ? e.message : String(e)}`);
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw upstreamError("Meta Graph API", `unexpected non-JSON response (HTTP ${res.status})`);
    }
    const err = (json as { error?: { message?: string; type?: string; code?: number; error_subcode?: number; fbtrace_id?: string } }).error;
    if (!res.ok || err) {
      throw upstreamError("Meta Graph API", err?.message ?? `HTTP ${res.status}`, {
        http_status: res.status,
        code: err?.code,
        subcode: err?.error_subcode,
        type: err?.type,
        fbtrace_id: err?.fbtrace_id,
      });
    }
    return json as T;
  }

  oauthDialogUrl(redirectUri: string, state: string, scopes = META_SCOPES): string {
    const u = new URL(`https://www.facebook.com/${this.cfg.graphVersion}/dialog/oauth`);
    u.searchParams.set("client_id", this.cfg.appId);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("state", state);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", scopes.join(","));
    return u.toString();
  }

  exchangeCode(code: string, redirectUri: string) {
    return this.call<{ access_token: string; token_type?: string; expires_in?: number }>("GET", "/oauth/access_token", {
      client_id: this.cfg.appId,
      client_secret: this.cfg.appSecret,
      redirect_uri: redirectUri,
      code,
    });
  }

  exchangeLongLived(shortToken: string) {
    return this.call<{ access_token: string; expires_in?: number }>("GET", "/oauth/access_token", {
      grant_type: "fb_exchange_token",
      client_id: this.cfg.appId,
      client_secret: this.cfg.appSecret,
      fb_exchange_token: shortToken,
    });
  }

  async grantedScopes(userToken: string): Promise<string[]> {
    const res = await this.call<{ data: { permission: string; status: string }[] }>("GET", "/me/permissions", {}, userToken);
    return res.data.filter((p) => p.status === "granted").map((p) => p.permission);
  }

  async listPages(userToken: string): Promise<MetaPage[]> {
    const pages: MetaPage[] = [];
    let next: string | undefined = undefined;
    let first = true;
    for (let i = 0; i < 10 && (first || next); i++) {
      const res: { data: MetaPage[]; paging?: { next?: string } } = first
        ? await this.call("GET", "/me/accounts", { fields: "id,name,access_token,tasks,instagram_business_account{id,username}", limit: "50" }, userToken)
        : await this.call("GET", next!, {});
      pages.push(...res.data);
      next = res.paging?.next;
      first = false;
    }
    return pages;
  }

  publishPagePost(pageId: string, pageToken: string, input: { message: string; imageUrl?: string }) {
    if (input.imageUrl) {
      return this.call<{ id: string; post_id?: string }>("POST", `/${pageId}/photos`, { url: input.imageUrl, caption: input.message, published: "true" }, pageToken);
    }
    return this.call<{ id: string }>("POST", `/${pageId}/feed`, { message: input.message }, pageToken);
  }

  /** Two-step Instagram content publishing (create container, then publish). Requires media. */
  async publishInstagram(igUserId: string, token: string, input: { caption: string; imageUrl?: string; videoUrl?: string }, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))) {
    if (!input.imageUrl && !input.videoUrl) throw upstreamError("Meta Graph API", "Instagram posts require an image or video");
    const container = await this.call<{ id: string }>(
      "POST",
      `/${igUserId}/media`,
      input.videoUrl ? { media_type: "REELS", video_url: input.videoUrl, caption: input.caption } : { image_url: input.imageUrl, caption: input.caption },
      token,
    );
    if (input.videoUrl) {
      for (let i = 0; i < 20; i++) {
        const status = await this.call<{ status_code?: string }>("GET", `/${container.id}`, { fields: "status_code" }, token);
        if (status.status_code === "FINISHED") break;
        if (status.status_code === "ERROR" || status.status_code === "EXPIRED") throw upstreamError("Meta Graph API", `media container ${status.status_code}`);
        await wait(3000);
      }
    }
    return this.call<{ id: string }>("POST", `/${igUserId}/media_publish`, { creation_id: container.id }, token);
  }

  /** One-to-one reply to a user who messaged the Page / IG account (RESPONSE messaging type). */
  sendMessage(pageId: string, pageToken: string, recipientId: string, text: string) {
    return this.call<{ recipient_id: string; message_id: string }>(
      "POST",
      `/${pageId}/messages`,
      { recipient: JSON.stringify({ id: recipientId }), messaging_type: "RESPONSE", message: JSON.stringify({ text }) },
      pageToken,
    );
  }

  pageFollowers(pageId: string, token: string) {
    return this.call<{ id: string; followers_count?: number; fan_count?: number }>("GET", `/${pageId}`, { fields: "followers_count,fan_count" }, token);
  }

  instagramAccount(igUserId: string, token: string) {
    return this.call<{ id: string; username?: string; followers_count?: number; media_count?: number }>("GET", `/${igUserId}`, { fields: "username,followers_count,media_count" }, token);
  }

  /** Daily insights; metric availability varies by Graph version, so callers treat this as best-effort. */
  insights(objectId: string, token: string, metrics: string[], since: string, until: string) {
    return this.call<{ data: { name: string; period: string; values?: { value: number; end_time: string }[]; total_value?: { value: number } }[] }>(
      "GET",
      `/${objectId}/insights`,
      { metric: metrics.join(","), period: "day", since, until },
      token,
    );
  }
}

/** Verifies `X-Hub-Signature-256: sha256=<hex>` over the raw request body. */
export async function verifyWebhookSignature(appSecret: string, rawBody: string, header: string | undefined): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const expected = await hmacHexRaw(appSecret, rawBody);
  return timingSafeEqual(header.slice(7), expected);
}

export interface InboundMessage {
  channel: "facebook_page" | "instagram";
  account_id: string; // Page id or IG account id that received the message
  sender_id: string;
  message_id: string;
  text: string;
  timestamp: string;
}

/** Extracts inbound (non-echo) text messages from a Page or Instagram webhook payload. */
export function parseWebhookMessages(payload: unknown): InboundMessage[] {
  const p = payload as { object?: string; entry?: { id: string; messaging?: { sender?: { id: string }; timestamp?: number; message?: { mid?: string; text?: string; is_echo?: boolean } }[] }[] };
  if (p?.object !== "page" && p?.object !== "instagram") return [];
  const out: InboundMessage[] = [];
  for (const entry of p.entry ?? []) {
    for (const ev of entry.messaging ?? []) {
      const m = ev.message;
      if (!m || m.is_echo || !m.mid || !ev.sender?.id || ev.sender.id === entry.id) continue;
      out.push({
        channel: p.object === "page" ? "facebook_page" : "instagram",
        account_id: entry.id,
        sender_id: ev.sender.id,
        message_id: m.mid,
        text: m.text ?? "[attachment]",
        timestamp: new Date(ev.timestamp ?? Date.now()).toISOString(),
      });
    }
  }
  return out;
}

/**
 * Community Manager: one-to-one inquiry inbox.
 *
 * Inbound Page / Instagram messages arrive through the official webhook. Replies are either sent
 * through the Send API (only inside the 24-hour window, one recipient per call, by a person
 * clicking Send) or written in the native app and logged here. There is no bulk send.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { CUSTOMER_LANGUAGES, INQUIRY_CHANNELS, INQUIRY_STATUSES, PRIORITIES } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { Where, all, first, insert, paginate, parsePaging, parseSort, run, update } from "../lib/db";
import { badRequest, businessRule, notConfigured, upstreamError } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, requirePermission } from "../lib/rbac";
import { nowIso } from "../lib/time";
import { parseBody } from "../lib/validation";
import { replyEligibility } from "../domain/community";
import { MetaClient, metaConfig } from "../integrations/meta";
import { linkedAccount } from "../domain/social";

export const communityRoutes = new Hono<AppEnv>();

const SELECT = `i.*, u.display_name AS assigned_to_name, cu.display_name AS customer_name, sp.display_name AS profile_name`;
const FROM = `inquiries i LEFT JOIN users u ON u.id = i.assigned_to LEFT JOIN customers cu ON cu.id = i.customer_id LEFT JOIN social_profiles sp ON sp.id = i.social_profile_id`;

async function loadInquiry(c: Context<AppEnv>, id: string) {
  const row = await first<Record<string, unknown>>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} WHERE i.id = ?`, [id]);
  return assertInScope(c.get("user"), row, "Inquiry");
}

async function eligibilityFor(c: Context<AppEnv>, inquiry: Record<string, unknown>) {
  const account = inquiry.social_profile_id ? await linkedAccount(c.env, String(inquiry.social_profile_id)) : null;
  return {
    account,
    eligibility: replyEligibility(
      { channel: String(inquiry.channel), external_user_id: (inquiry.external_user_id as string | null) ?? null, last_inbound_at: (inquiry.last_inbound_at as string | null) ?? null },
      account,
      !!metaConfig(c.env),
    ),
  };
}

communityRoutes.get("/", requirePermission("community:read"), async (c) => {
  const q = c.req.query();
  const user = c.get("user");
  const where = new Where()
    .branch(user, "i.branch_id")
    .eq("i.channel", q.channel)
    .eq("i.priority", q.priority)
    .eq("i.language", q.language)
    .eq("i.social_profile_id", q.social_profile_id)
    .search(["i.contact_name", "i.subject"], q.q);
  if (q.status) where.eq("i.status", q.status);
  else where.add("i.status IN ('open','pending')");
  if (q.assigned_to === "me") where.add("i.assigned_to = ?", user.id);
  else if (q.assigned_to === "unassigned") where.add("i.assigned_to IS NULL");
  else where.eq("i.assigned_to", q.assigned_to);
  const result = await paginate(c.env.DB, {
    select: SELECT,
    from: FROM,
    where,
    orderBy: parseSort(q, { last_message_at: "COALESCE(i.last_message_at, i.created_at)", created_at: "i.created_at", priority: "i.priority" }, "COALESCE(i.last_message_at, i.created_at) DESC"),
    paging: parsePaging(q, 25),
  });
  const counts = await all<{ status: string; n: number }>(
    c.env.DB,
    `SELECT status, COUNT(*) AS n FROM inquiries ${new Where().branch(user).sql} GROUP BY status`,
    new Where().branch(user).params,
  );
  return c.json({ ...result, counts: Object.fromEntries(counts.map((r) => [r.status, r.n])) });
});

const createSchema = z.object({
  channel: z.enum(INQUIRY_CHANNELS),
  contact_name: z.string().trim().min(1).max(120),
  subject: z.string().trim().max(200).nullable().optional(),
  first_message: z.string().trim().min(1).max(5000).optional(),
  /** Alias for first_message used by the web client. */
  body: z.string().trim().min(1).max(5000).optional(),
  language: z.enum(CUSTOMER_LANGUAGES).nullable().optional(),
  priority: z.enum(PRIORITIES).default("normal"),
  customer_id: z.string().max(64).nullable().optional(),
  social_profile_id: z.string().max(64).nullable().optional(),
  assigned_to: z.string().max(64).nullable().optional(),
  branch_id: z.string().max(64).nullable().optional(),
});

/** Logs an inquiry received outside the webhook (phone, walk-in, Zalo, email, ...). */
communityRoutes.post("/", requirePermission("community:reply"), async (c) => {
  const body = await parseBody(c, createSchema);
  const firstMessage = body.first_message ?? body.body;
  if (!firstMessage) throw badRequest("Enter the customer's first message");
  const user = c.get("user");
  if (body.customer_id) assertInScope(user, await first(c.env.DB, `SELECT id, branch_id FROM customers WHERE id = ?`, [body.customer_id]), "Customer");
  const id = newId("inq");
  const now = nowIso();
  await insert(c.env.DB, "inquiries", {
    id,
    branch_id: branchForWrite(user, body.branch_id),
    channel: body.channel,
    social_profile_id: body.social_profile_id ?? null,
    external_thread_id: null,
    external_user_id: null,
    customer_id: body.customer_id ?? null,
    contact_name: body.contact_name,
    subject: body.subject || firstMessage.slice(0, 120),
    status: "open",
    priority: body.priority,
    language: body.language ?? null,
    assigned_to: body.assigned_to === undefined ? user.id : body.assigned_to,
    last_message_at: now,
    last_inbound_at: null,
    created_at: now,
    updated_at: now,
  });
  await insert(c.env.DB, "inquiry_messages", {
    id: newId("msg"),
    inquiry_id: id,
    direction: "inbound",
    body: firstMessage,
    author_user_id: user.id,
    delivery: "logged_manual",
    delivery_status: "n/a",
    created_at: now,
  });
  await audit(c, { action: "inquiry.logged", entity_type: "inquiry", entity_id: id, metadata: { channel: body.channel } });
  return c.json({ data: await loadInquiry(c, id) }, 201);
});

communityRoutes.get("/:id", requirePermission("community:read"), async (c) => {
  const inquiry = await loadInquiry(c, c.req.param("id"));
  const messages = await all(
    c.env.DB,
    `SELECT m.id, m.direction, m.body, m.delivery, m.delivery_status, m.error, m.created_at, u.display_name AS author_name
       FROM inquiry_messages m LEFT JOIN users u ON u.id = m.author_user_id WHERE m.inquiry_id = ? ORDER BY m.created_at, m.id`,
    [inquiry.id],
  );
  const { eligibility } = await eligibilityFor(c, inquiry);
  return c.json({
    data: {
      ...inquiry,
      messages,
      can_send_via_api: eligibility.can_send_via_api,
      ...(eligibility.reason ? { api_unavailable_reason: eligibility.reason } : {}),
    },
  });
});

const patchSchema = z.object({
  status: z.enum(INQUIRY_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  assigned_to: z.string().max(64).nullable().optional(),
  customer_id: z.string().max(64).nullable().optional(),
  language: z.enum(CUSTOMER_LANGUAGES).nullable().optional(),
  contact_name: z.string().trim().min(1).max(120).optional(),
  subject: z.string().trim().max(200).nullable().optional(),
});

communityRoutes.patch("/:id", requirePermission("community:reply"), async (c) => {
  const id = c.req.param("id");
  const before = await loadInquiry(c, id);
  const body = await parseBody(c, patchSchema);
  if (body.customer_id) assertInScope(c.get("user"), await first(c.env.DB, `SELECT id, branch_id FROM customers WHERE id = ?`, [body.customer_id]), "Customer");
  if (body.assigned_to) {
    const assignee = await first(c.env.DB, `SELECT id FROM users WHERE id = ? AND status = 'active'`, [body.assigned_to]);
    if (!assignee) throw badRequest("Assignee must be an active user");
  }
  const fields = changedFields(before, body as Record<string, unknown>);
  await update(c.env.DB, "inquiries", id, { ...body, updated_at: nowIso() });
  await audit(c, { action: "inquiry.updated", entity_type: "inquiry", entity_id: id, metadata: { fields, status: body.status } });
  return c.json({ data: await loadInquiry(c, id) });
});

const messageSchema = z
  .object({
    mode: z.enum(["manual_log", "meta_api", "note"]).optional(),
    /** Alias used by the web client: `send_via` + `direction: "note"` instead of `mode`. */
    send_via: z.enum(["manual_log", "meta_api"]).optional(),
    body: z.string().trim().min(1).max(2000),
    direction: z.enum(["inbound", "outbound", "note"]).default("outbound"),
    mark_pending: z.boolean().default(true),
  })
  .transform((m) => ({
    mode: m.mode ?? (m.direction === "note" ? "note" : (m.send_via ?? "manual_log")),
    body: m.body,
    direction: m.direction === "note" ? ("outbound" as const) : m.direction,
    mark_pending: m.mark_pending,
  }));

/**
 * Adds one message to one thread:
 *  - note:       internal note, never leaves the hub
 *  - manual_log: a message a person sent/received in the native app, recorded for history
 *  - meta_api:   a reply sent now through the Meta Send API to this single recipient
 */
communityRoutes.post("/:id/messages", requirePermission("community:reply"), async (c) => {
  const id = c.req.param("id");
  const inquiry = await loadInquiry(c, id);
  const body = await parseBody(c, messageSchema);
  const user = c.get("user");
  const now = nowIso();
  const msgId = newId("msg");

  if (body.mode === "note") {
    await insert(c.env.DB, "inquiry_messages", { id: msgId, inquiry_id: id, direction: "note", body: body.body, author_user_id: user.id, delivery: "internal", delivery_status: "n/a", created_at: now });
    await audit(c, { action: "inquiry.note_added", entity_type: "inquiry", entity_id: id });
  } else if (body.mode === "manual_log") {
    await insert(c.env.DB, "inquiry_messages", {
      id: msgId,
      inquiry_id: id,
      direction: body.direction,
      body: body.body,
      author_user_id: user.id,
      delivery: "logged_manual",
      delivery_status: "n/a",
      created_at: now,
    });
    const statusUpdate = body.direction === "outbound" && body.mark_pending && inquiry.status === "open" ? "pending" : undefined;
    await update(c.env.DB, "inquiries", id, {
      last_message_at: now,
      last_inbound_at: body.direction === "inbound" ? now : undefined,
      status: body.direction === "inbound" && inquiry.status !== "spam" ? "open" : statusUpdate,
      updated_at: now,
    });
    await audit(c, { action: "inquiry.message_logged", entity_type: "inquiry", entity_id: id, metadata: { direction: body.direction } });
  } else {
    if (body.direction !== "outbound") throw badRequest("API messages are always outbound replies");
    const cfg = metaConfig(c.env);
    if (!cfg) throw notConfigured("Meta Graph API", "Set META_APP_ID and META_APP_SECRET, then connect the Page.");
    const { account, eligibility } = await eligibilityFor(c, inquiry);
    if (!eligibility.can_send_via_api || !account) throw businessRule(eligibility.reason ?? "This conversation cannot be replied to through the API");
    let externalId: string | null = null;
    let error: string | null = null;
    try {
      const res = await new MetaClient(cfg).sendMessage(account.external_id, account.token, String(inquiry.external_user_id), body.body);
      externalId = res.message_id ?? null;
      if (!externalId) error = "Meta did not return a message id";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await insert(c.env.DB, "inquiry_messages", {
      id: msgId,
      inquiry_id: id,
      direction: "outbound",
      body: body.body,
      author_user_id: user.id,
      delivery: "meta_api",
      delivery_status: externalId ? "sent" : "failed",
      external_message_id: externalId,
      error: error?.slice(0, 500) ?? null,
      created_at: now,
    });
    if (externalId) {
      await update(c.env.DB, "inquiries", id, { last_message_at: now, status: body.mark_pending && inquiry.status === "open" ? "pending" : undefined, updated_at: now });
    }
    await audit(c, { action: externalId ? "inquiry.reply_sent" : "inquiry.reply_failed", entity_type: "inquiry", entity_id: id, metadata: { channel: inquiry.channel, error } });
  }

  const message = await first(
    c.env.DB,
    `SELECT m.id, m.direction, m.body, m.delivery, m.delivery_status, m.error, m.created_at, u.display_name AS author_name FROM inquiry_messages m LEFT JOIN users u ON u.id = m.author_user_id WHERE m.id = ?`,
    [msgId],
  );
  const failed = message as { delivery_status?: string; error?: string } | null;
  if (failed?.delivery_status === "failed") throw upstreamError("Meta Send API", failed.error ?? "Message was not sent", { message_id: msgId });
  return c.json({ data: message }, 201);
});

/** Removes an internal note written by the current user (messages exchanged with customers are kept). */
communityRoutes.delete("/:id/messages/:messageId", requirePermission("community:reply"), async (c) => {
  const id = c.req.param("id");
  await loadInquiry(c, id);
  const msg = await first<{ direction: string; author_user_id: string | null }>(c.env.DB, `SELECT direction, author_user_id FROM inquiry_messages WHERE id = ? AND inquiry_id = ?`, [c.req.param("messageId"), id]);
  if (!msg) throw badRequest("Message not found in this inquiry");
  if (msg.direction !== "note" || msg.author_user_id !== c.get("user").id) throw businessRule("Only your own internal notes can be deleted");
  await run(c.env.DB, `DELETE FROM inquiry_messages WHERE id = ?`, [c.req.param("messageId")]);
  await audit(c, { action: "inquiry.note_deleted", entity_type: "inquiry", entity_id: id });
  return c.json({ data: { deleted: true } });
});

/** Community inbox domain: inbound message ingestion and reply eligibility. */
import type { Env } from "../env";
import { first, insert, run } from "../lib/db";
import { newId } from "../lib/ids";
import { nowIso } from "../lib/time";
import { MESSAGING_WINDOW_HOURS, type InboundMessage } from "../integrations/meta";

/** Stores an inbound webhook message; idempotent on the platform message id. Returns the inquiry id. */
export async function ingestInboundMessage(env: Env, msg: InboundMessage): Promise<{ inquiry_id: string; created: boolean } | null> {
  const dup = await first<{ inquiry_id: string }>(env.DB, `SELECT inquiry_id FROM inquiry_messages WHERE external_message_id = ?`, [msg.message_id]);
  if (dup) return { inquiry_id: dup.inquiry_id, created: false };

  const assetType = msg.channel === "facebook_page" ? "facebook_page" : "instagram_business";
  const account = await first<{ id: string }>(env.DB, `SELECT id FROM integration_accounts WHERE provider = 'meta' AND asset_type = ? AND external_id = ?`, [assetType, msg.account_id]);
  const profile = account
    ? await first<{ id: string; branch_id: string | null; assigned_operator_id: string | null; preferred_language: string }>(
        env.DB,
        `SELECT id, branch_id, assigned_operator_id, preferred_language FROM social_profiles WHERE integration_account_id = ? LIMIT 1`,
        [account.id],
      )
    : null;

  const threadId = `${msg.account_id}:${msg.sender_id}`;
  let inquiry = await first<{ id: string }>(env.DB, `SELECT id FROM inquiries WHERE channel = ? AND external_thread_id = ?`, [msg.channel, threadId]);
  const now = nowIso();
  let created = false;
  if (!inquiry) {
    const id = newId("inq");
    await insert(env.DB, "inquiries", {
      id,
      branch_id: profile?.branch_id ?? null,
      channel: msg.channel,
      social_profile_id: profile?.id ?? null,
      external_thread_id: threadId,
      external_user_id: msg.sender_id,
      contact_name: `${msg.channel === "facebook_page" ? "Messenger" : "Instagram"} user ${msg.sender_id.slice(-4)}`,
      subject: msg.text.slice(0, 120),
      status: "open",
      priority: "normal",
      language: null,
      assigned_to: profile?.assigned_operator_id ?? null,
      last_message_at: msg.timestamp,
      last_inbound_at: msg.timestamp,
      created_at: now,
      updated_at: now,
    });
    inquiry = { id };
    created = true;
  }
  await insert(env.DB, "inquiry_messages", {
    id: newId("msg"),
    inquiry_id: inquiry.id,
    direction: "inbound",
    body: msg.text.slice(0, 5000),
    author_user_id: null,
    delivery: "webhook",
    delivery_status: "n/a",
    external_message_id: msg.message_id,
    error: null,
    created_at: msg.timestamp,
  });
  await run(
    env.DB,
    `UPDATE inquiries SET last_message_at = ?, last_inbound_at = ?, status = CASE WHEN status IN ('resolved','pending') THEN 'open' ELSE status END, updated_at = ? WHERE id = ?`,
    [msg.timestamp, msg.timestamp, now, inquiry.id],
  );
  return { inquiry_id: inquiry.id, created };
}

export interface ReplyEligibility {
  can_send_via_api: boolean;
  reason?: string;
}

/** API replies are only possible for Page/IG threads, through a connected asset, inside the messaging window. */
export function replyEligibility(
  inquiry: { channel: string; external_user_id: string | null; last_inbound_at: string | null },
  account: { status: string } | null,
  metaLive: boolean,
  now = new Date(),
): ReplyEligibility {
  if (!["facebook_page", "instagram"].includes(inquiry.channel)) return { can_send_via_api: false, reason: "This channel has no API replies - reply in the native app and log it here." };
  if (!metaLive) return { can_send_via_api: false, reason: "Meta integration is not configured." };
  if (!account || account.status !== "active") return { can_send_via_api: false, reason: "The receiving Page / Instagram account is not connected." };
  if (!inquiry.external_user_id || !inquiry.last_inbound_at) return { can_send_via_api: false, reason: "No inbound message from this person yet." };
  const hours = (now.getTime() - Date.parse(inquiry.last_inbound_at)) / 3_600_000;
  if (hours > MESSAGING_WINDOW_HOURS) return { can_send_via_api: false, reason: `Outside the ${MESSAGING_WINDOW_HOURS}-hour messaging window - wait for the customer to write again.` };
  return { can_send_via_api: true };
}

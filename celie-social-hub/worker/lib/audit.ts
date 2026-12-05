/**
 * Append-only audit trail. Callers must pass non-personal metadata only: ids, statuses, field
 * names - never contact details, message bodies or tokens.
 */
import type { Context } from "hono";
import type { AppEnv, Env } from "../env";
import { insert } from "./db";
import { newId } from "./ids";
import { nowIso } from "./time";
import { clientIp } from "./session";

export interface AuditEntry {
  action: string;
  entity_type: string;
  entity_id?: string | null;
  summary?: string;
  metadata?: Record<string, unknown>;
}

const FORBIDDEN_KEYS = /phone|email|zalo|password|token|secret|body|message|contact|payment_reference|payout|notes_plain/i;

export function scrubMetadata(meta: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (FORBIDDEN_KEYS.test(k)) out[k] = "[redacted]";
    else if (k === "fields" && Array.isArray(v)) out[k] = v; // list of changed field names is fine
    else out[k] = v;
  }
  return out;
}

export async function audit(c: Context<AppEnv>, entry: AuditEntry): Promise<void> {
  const user = c.get("user");
  await insert(c.env.DB, "audit_logs", {
    id: newId("aud"),
    actor_user_id: user?.id ?? null,
    actor_email: user?.email ?? null,
    action: entry.action,
    entity_type: entry.entity_type,
    entity_id: entry.entity_id ?? null,
    summary: entry.summary?.slice(0, 500) ?? null,
    metadata: entry.metadata ? JSON.stringify(scrubMetadata(entry.metadata)) : null,
    ip: clientIp(c),
    user_agent: c.req.header("user-agent")?.slice(0, 300) ?? null,
    created_at: nowIso(),
  });
}

/** Audit entry written by background jobs (cron / queue). */
export async function auditSystem(env: Env, entry: AuditEntry): Promise<void> {
  await insert(env.DB, "audit_logs", {
    id: newId("aud"),
    actor_user_id: null,
    actor_email: "system",
    action: entry.action,
    entity_type: entry.entity_type,
    entity_id: entry.entity_id ?? null,
    summary: entry.summary?.slice(0, 500) ?? null,
    metadata: entry.metadata ? JSON.stringify(scrubMetadata(entry.metadata)) : null,
    ip: null,
    user_agent: null,
    created_at: nowIso(),
  });
}

/** Names of fields that changed (values are not recorded). */
export function changedFields(before: Record<string, unknown>, patch: Record<string, unknown>): string[] {
  return Object.keys(patch).filter((k) => patch[k] !== undefined && JSON.stringify(before[k]) !== JSON.stringify(patch[k]));
}

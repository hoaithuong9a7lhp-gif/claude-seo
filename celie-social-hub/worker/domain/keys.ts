/**
 * Key rotation support.
 *
 * DATA_ENCRYPTION_KEY: every ciphertext carries the id of the key that produced it ("v1.<kid>.…").
 * After rotating (new key in DATA_ENCRYPTION_KEY, old key in DATA_ENCRYPTION_KEY_PREVIOUS), old values
 * still decrypt; `reencryptBatch` rewrites them under the current key so the previous key can be retired.
 *
 * BLIND_INDEX_KEY: lookup hashes cannot be verified against a key id, so after changing this key every
 * customer's phone/email hash is recomputed from the encrypted value (`reindexBatch`, cursor-based).
 */
import type { Env } from "../env";
import { blindIndex, currentKeyId, decrypt, reencrypt } from "../lib/crypto";
import { all, run } from "../lib/db";

/** Every encrypted column in the schema. Keep in sync with the migrations (tests check this). */
export const ENCRYPTED_COLUMNS: Record<string, string[]> = {
  customers: ["phone_enc", "email_enc", "zalo_enc", "notes_enc"],
  creators: ["contact_enc", "payout_details_enc"],
  cashback_payouts: ["payment_reference_enc"],
  integration_accounts: ["token_ciphertext"],
};

export interface EncryptionStatus {
  current_key_id: string;
  previous_key_configured: boolean;
  outdated: Record<string, number>;
  outdated_total: number;
}

const staleClause = (column: string) => `${column} IS NOT NULL AND ${column} NOT LIKE ?`;

export async function encryptionStatus(env: Env): Promise<EncryptionStatus> {
  const kid = await currentKeyId(env);
  const outdated: Record<string, number> = {};
  for (const [table, columns] of Object.entries(ENCRYPTED_COLUMNS)) {
    for (const col of columns) {
      const rows = await all<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM ${table} WHERE ${staleClause(col)}`, [`v1.${kid}.%`]);
      const n = rows[0]?.n ?? 0;
      if (n) outdated[`${table}.${col}`] = n;
    }
  }
  return {
    current_key_id: kid,
    previous_key_configured: !!env.DATA_ENCRYPTION_KEY_PREVIOUS,
    outdated,
    outdated_total: Object.values(outdated).reduce((a, b) => a + b, 0),
  };
}

/** Re-encrypts up to `limit` values that are not under the current key. Safe to repeat. */
export async function reencryptBatch(env: Env, limit = 200): Promise<{ updated: number; remaining: number }> {
  const kid = await currentKeyId(env);
  let updated = 0;
  for (const [table, columns] of Object.entries(ENCRYPTED_COLUMNS)) {
    for (const col of columns) {
      if (updated >= limit) break;
      const rows = await all<{ id: string; value: string }>(env.DB, `SELECT id, ${col} AS value FROM ${table} WHERE ${staleClause(col)} LIMIT ?`, [`v1.${kid}.%`, limit - updated]);
      for (const r of rows) {
        // Compare-and-set: skip the row if someone changed the value meanwhile.
        const res = await run(env.DB, `UPDATE ${table} SET ${col} = ? WHERE id = ? AND ${col} = ?`, [await reencrypt(env, r.value), r.id, r.value]);
        updated += res.meta?.changes ?? 0;
      }
    }
  }
  return { updated, remaining: (await encryptionStatus(env)).outdated_total };
}

/** Recomputes customer lookup hashes with the current BLIND_INDEX_KEY, `limit` rows after `afterId`. */
export async function reindexBatch(env: Env, afterId: string | null, limit = 200): Promise<{ processed: number; next_after_id: string | null }> {
  const rows = await all<{ id: string; phone_enc: string | null; email_enc: string | null }>(
    env.DB,
    `SELECT id, phone_enc, email_enc FROM customers WHERE id > ? AND (phone_enc IS NOT NULL OR email_enc IS NOT NULL) ORDER BY id LIMIT ?`,
    [afterId ?? "", limit],
  );
  for (const r of rows) {
    // Stored values are already normalised (see contactColumns), so the hash matches new lookups.
    const phone = await decrypt(env, r.phone_enc);
    const email = await decrypt(env, r.email_enc);
    await run(env.DB, `UPDATE customers SET phone_hash = ?, email_hash = ? WHERE id = ?`, [await blindIndex(env, phone), await blindIndex(env, email), r.id]);
  }
  return { processed: rows.length, next_after_id: rows.length === limit ? rows[rows.length - 1].id : null };
}

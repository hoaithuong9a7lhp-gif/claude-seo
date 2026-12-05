/** Key rotation: re-encryption under a new data key and re-indexing under a new blind-index key. */
import { describe, expect, it } from "vitest";
import { decrypt } from "../../worker/lib/crypto";
import { ENCRYPTED_COLUMNS } from "../../worker/domain/keys";
import { seedDemo } from "../../worker/seed/demo";
import { clientAs, createTestContext } from "../helpers/app";

const NEW_DATA_KEY = Buffer.alloc(32, 21).toString("base64");
const NEW_INDEX_KEY = Buffer.alloc(32, 23).toString("base64");

describe("key rotation", () => {
  it("lists every encrypted column in the schema", () => {
    const t = createTestContext();
    const tables = t.db.sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[];
    const found: Record<string, string[]> = {};
    for (const { name } of tables) {
      const cols = (t.db.sqlite.prepare(`PRAGMA table_info("${name}")`).all() as { name: string }[]).map((c) => c.name).filter((c) => /(_enc|_ciphertext)$/.test(c));
      if (cols.length) found[name] = cols.sort();
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(ENCRYPTED_COLUMNS).map(([k, v]) => [k, [...v].sort()])));
  });

  it("re-encrypts every value under a new data key so the old key can be retired", async () => {
    const t = createTestContext();
    await seedDemo(t.env, { passwordIterations: 1000 });
    const admin = await clientAs(t, "admin");
    const manager = await clientAs(t, "marketing_manager");

    expect((await admin.get("/api/system/encryption")).body.data.outdated_total).toBe(0);

    t.env.DATA_ENCRYPTION_KEY_PREVIOUS = t.env.DATA_ENCRYPTION_KEY;
    t.env.DATA_ENCRYPTION_KEY = NEW_DATA_KEY;
    const before = (await admin.get("/api/system/encryption")).body.data;
    expect(before.previous_key_configured).toBe(true);
    expect(before.outdated_total).toBeGreaterThan(0);
    expect((await manager.get("/api/system/encryption")).status).toBe(403);
    expect((await manager.post("/api/system/encryption/reencrypt", {})).status).toBe(403);

    let remaining = before.outdated_total;
    for (let i = 0; i < 10 && remaining > 0; i++) remaining = (await admin.post("/api/system/encryption/reencrypt", { limit: 25 })).body.data.remaining;
    expect(remaining).toBe(0);

    // Retire the previous key: everything still decrypts.
    delete t.env.DATA_ENCRYPTION_KEY_PREVIOUS;
    for (const [table, columns] of Object.entries(ENCRYPTED_COLUMNS)) {
      for (const col of columns) {
        for (const row of t.db.sqlite.prepare(`SELECT ${col} AS v FROM ${table} WHERE ${col} IS NOT NULL`).all() as { v: string }[]) {
          await expect(decrypt(t.env, row.v)).resolves.toEqual(expect.any(String));
        }
      }
    }
    const audited = t.db.sqlite.prepare(`SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'system.reencrypted'`).get() as { n: number };
    expect(audited.n).toBeGreaterThan(0);
  });

  it("recomputes lookup hashes after the blind-index key changes", async () => {
    const t = createTestContext();
    await seedDemo(t.env, { passwordIterations: 1000 });
    const admin = await clientAs(t, "admin");
    const row = t.db.sqlite.prepare(`SELECT id, email_enc FROM customers WHERE email_enc IS NOT NULL ORDER BY id LIMIT 1`).get() as { id: string; email_enc: string };
    const email = (await decrypt(t.env, row.email_enc))!;
    const find = async () => ((await admin.get(`/api/customers?q=${encodeURIComponent(email)}`)).body.data as { id: string }[]).map((c) => c.id);

    expect(await find()).toContain(row.id);
    t.env.BLIND_INDEX_KEY = NEW_INDEX_KEY;
    expect(await find()).not.toContain(row.id);

    let after: string | null = null;
    let batches = 0;
    do {
      const res: { status: number; body: { data: { next_after_id: string | null } } } = await admin.post("/api/system/encryption/reindex", { after_id: after, limit: 20 });
      expect(res.status).toBe(200);
      after = res.body.data.next_after_id;
      batches++;
    } while (after && batches < 20);
    expect(await find()).toContain(row.id);
  });
});

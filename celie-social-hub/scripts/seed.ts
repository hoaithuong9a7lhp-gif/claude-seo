/**
 * Loads the fictional demo dataset (worker/seed/demo.ts) into D1.
 *
 *   npm run db:seed:local                # build the SQL, then run it against the local D1 (wrangler dev)
 *   npm run db:seed:sql                  # only write seed-output.sql (e.g. for a staging database)
 *   npm run db:seed:local -- --out x.sql # choose the output file
 *
 * How it works: the seeder runs against an in-memory copy of the real migrations, using the same
 * encryption and blind-index keys as the target Worker (read from the environment or .dev.vars). The
 * rows it creates are written as INSERT statements, and the pre-existing rows it changes (the branch
 * and the campaign) as UPDATE statements. Encrypted fields therefore decrypt in the Worker that uses
 * those keys. Load it into a freshly migrated database: it fails on conflicts rather than merging.
 *
 * Demo staff passwords are printed once. Every demo account must change its password at first sign-in.
 * Never load demo data into production (the seeder refuses when APP_ENV=production).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { D1Shim } from "../tests/helpers/d1-shim";
import type { Env } from "../worker/env";
import { seedDemo } from "../worker/seed/demo";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const option = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

function readDevVars(): Record<string, string> {
  const file = join(ROOT, ".dev.vars");
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !line.trimStart().startsWith("#")) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return out;
}

function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${String(v).replace(/'/g, "''")}'`;
}

type ForeignKey = { from: string; table: string; to: string };
type TableInfo = { name: string; columns: string[]; pk: string[]; notNull: Set<string>; fks: ForeignKey[] };

function tables(db: D1Shim): TableInfo[] {
  // sqlite_master rowid order is creation order, so referenced tables normally come first.
  const names = db.sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'd1_%' AND name NOT LIKE '_cf_%' ORDER BY rowid`).all() as { name: string }[];
  const pkOf = (name: string) =>
    (db.sqlite.prepare(`PRAGMA table_info("${name}")`).all() as { name: string; pk: number }[]).filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
  return names.map(({ name }) => {
    const info = db.sqlite.prepare(`PRAGMA table_info("${name}")`).all() as { name: string; pk: number; notnull: number }[];
    const fks = (db.sqlite.prepare(`PRAGMA foreign_key_list("${name}")`).all() as { table: string; from: string; to: string | null }[]).map((f) => ({
      from: f.from,
      table: f.table,
      to: f.to ?? pkOf(f.table)[0],
    }));
    return {
      name,
      columns: info.map((c) => c.name),
      pk: info.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name),
      notNull: new Set(info.filter((c) => c.notnull).map((c) => c.name)),
      fks,
    };
  });
}

function snapshot(db: D1Shim, t: TableInfo): Map<string, Record<string, unknown>> {
  const rows = db.sqlite.prepare(`SELECT * FROM "${t.name}" ORDER BY rowid`).all() as Record<string, unknown>[];
  return new Map(rows.map((r) => [JSON.stringify(t.pk.map((k) => r[k])), { ...r }]));
}

const where = (t: TableInfo, row: Record<string, unknown>) => t.pk.map((k) => `"${k}" = ${sqlLiteral(row[k])}`).join(" AND ");

/**
 * INSERTs for new rows in table order. A reference to a row that is not inserted yet (a customer
 * referred by a later customer, the enrollment/booking cycle) is inserted as NULL and filled in by an
 * UPDATE at the end, so the file loads with foreign keys enforced. Changes to pre-existing rows follow.
 */
function buildStatements(db: D1Shim, info: TableInfo[], before: Map<string, Map<string, Record<string, unknown>>>): string[] {
  const present = new Map<string, Set<string>>();
  const keyOf = (v: unknown) => String(v);
  for (const t of info) present.set(t.name, new Set([...before.get(t.name)!.values()].map((r) => keyOf(r[t.pk[0]]))));

  const inserts: string[] = [];
  const changes: string[] = [];
  const deferred: string[] = [];
  for (const t of info) {
    const prior = before.get(t.name)!;
    for (const [key, row] of snapshot(db, t)) {
      const old = prior.get(key);
      if (old) {
        const changed = t.columns.filter((c) => old[c] !== row[c]);
        if (changed.length === 0) continue;
        if (t.pk.length === 0) throw new Error(`Cannot express a change to ${t.name}: it has no primary key`);
        changes.push(`UPDATE "${t.name}" SET ${changed.map((c) => `"${c}" = ${sqlLiteral(row[c])}`).join(", ")} WHERE ${where(t, row)};`);
        continue;
      }
      const values: Record<string, unknown> = { ...row };
      const later: string[] = [];
      for (const fk of t.fks) {
        const v = row[fk.from];
        if (v === null || v === undefined || present.get(fk.table)?.has(keyOf(v))) continue;
        if (t.notNull.has(fk.from)) throw new Error(`${t.name}.${fk.from} must reference an existing ${fk.table} row`);
        values[fk.from] = null;
        later.push(`"${fk.from}" = ${sqlLiteral(v)}`);
      }
      inserts.push(`INSERT INTO "${t.name}" (${t.columns.map((c) => `"${c}"`).join(", ")}) VALUES (${t.columns.map((c) => sqlLiteral(values[c])).join(", ")});`);
      if (later.length) deferred.push(`UPDATE "${t.name}" SET ${later.join(", ")} WHERE ${where(t, row)};`);
      if (t.pk.length) present.get(t.name)!.add(keyOf(row[t.pk[0]]));
    }
  }
  return [...inserts, ...changes, ...deferred];
}

async function main() {
  const local = flag("--local");
  const sqlOnly = flag("--sql");
  if (!local && !sqlOnly) {
    console.error("Usage: tsx scripts/seed.ts --local | --sql [--out seed-output.sql]");
    process.exit(2);
  }
  const vars = { ...readDevVars(), ...process.env } as Record<string, string | undefined>;
  for (const name of ["DATA_ENCRYPTION_KEY", "BLIND_INDEX_KEY"]) {
    if (!vars[name]) {
      console.error(`${name} is not set. Run "npm run keys:generate -- --write" (local) or export the target environment's key.`);
      process.exit(1);
    }
  }
  const appEnv = vars.SEED_APP_ENV ?? "development";

  const db = new D1Shim();
  db.applyMigrations(join(ROOT, "migrations"));
  const info = tables(db);
  const before = new Map(info.map((t) => [t.name, snapshot(db, t)]));

  const env = {
    DB: db as unknown as D1Database,
    APP_ENV: appEnv,
    APP_BASE_URL: "http://localhost:8787",
    DATA_ENCRYPTION_KEY: vars.DATA_ENCRYPTION_KEY!,
    BLIND_INDEX_KEY: vars.BLIND_INDEX_KEY!,
  } as Env;
  const result = await seedDemo(env);

  const statements = buildStatements(db, info, before);

  const out = resolve(ROOT, option("--out") ?? "seed-output.sql");
  const header = [
    "-- CELIE SOCIAL HUB fictional demo data. Generated by scripts/seed.ts; do not commit (contains password hashes).",
    `-- Generated ${new Date().toISOString()} for APP_ENV=${appEnv}. Load into a freshly migrated database only.`,
    "",
  ];
  writeFileSync(out, `${header.join("\n")}${statements.join("\n")}\n`, { mode: 0o600 });
  console.log(`Wrote ${statements.length} statements to ${out}`);
  console.log(Object.entries(result.counts).map(([k, v]) => `  ${k}: ${v}`).join("\n"));

  if (local) {
    const database = option("--database") ?? "celie-hub";
    console.log(`\nApplying to the local D1 database "${database}"…`);
    execFileSync("npx", ["wrangler", "d1", "execute", database, "--local", "--file", out, "--yes"], { cwd: ROOT, stdio: "inherit" });
  }

  console.log("\nDemo staff accounts (shown once; each must set a new password at first sign-in):");
  for (const u of result.users) console.log(`  ${u.role_id.padEnd(19)} ${u.email.padEnd(24)} ${u.password}`);
  if (sqlOnly) console.log(`\nTo load it into staging: npx wrangler d1 execute celie-hub-staging --env staging --remote --file ${out}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

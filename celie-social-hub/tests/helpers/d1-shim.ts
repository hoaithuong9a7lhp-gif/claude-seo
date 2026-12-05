/**
 * Minimal Cloudflare D1 implementation over Node's built-in SQLite (node:sqlite), used by the
 * integration tests so the real router runs against the real migrations. Implements the subset of
 * the D1 API the Worker uses: prepare/bind/all/first/run/raw, batch, exec.
 */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

type Value = SQLInputValue;

function normalize(v: unknown): Value {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return v as Value;
}

function plain<T>(row: unknown): T {
  return row ? ({ ...(row as object) } as T) : (row as T);
}

class ShimStatement {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private params: Value[] = [],
  ) {}

  bind(...values: unknown[]): ShimStatement {
    return new ShimStatement(this.db, this.sql, values.map(normalize));
  }

  private stmt() {
    return this.db.prepare(this.sql);
  }

  async all<T = Record<string, unknown>>() {
    const start = performance.now();
    const s = this.stmt();
    const isRead = /^\s*(SELECT|WITH|PRAGMA)/i.test(this.sql) || /\bRETURNING\b/i.test(this.sql);
    if (isRead) {
      const results = s.all(...this.params).map((r) => plain<T>(r));
      return { results, success: true, meta: { duration: performance.now() - start, changes: 0, last_row_id: 0, rows_read: results.length, rows_written: 0 } };
    }
    const info = s.run(...this.params);
    return { results: [] as T[], success: true, meta: { duration: performance.now() - start, changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid), rows_read: 0, rows_written: Number(info.changes) } };
  }

  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const row = this.stmt().get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (column ? row[column] : plain<T>(row)) as T;
  }

  async run() {
    return this.all();
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const rows = this.stmt().all(...this.params) as Record<string, unknown>[];
    return rows.map((r) => Object.values(r) as T);
  }
}

export class D1Shim {
  readonly sqlite: DatabaseSync;

  constructor(path = ":memory:") {
    this.sqlite = new DatabaseSync(path);
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
  }

  prepare(sql: string) {
    return new ShimStatement(this.sqlite, sql);
  }

  async batch(statements: ShimStatement[]) {
    this.sqlite.exec("BEGIN");
    try {
      const results = [];
      for (const s of statements) results.push(await s.all());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (e) {
      this.sqlite.exec("ROLLBACK");
      throw e;
    }
  }

  async exec(sql: string) {
    this.sqlite.exec(sql);
    return { count: 1, duration: 0 };
  }

  applyMigrations(dir: string) {
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      this.sqlite.exec(readFileSync(join(dir, f), "utf8"));
    }
  }
}

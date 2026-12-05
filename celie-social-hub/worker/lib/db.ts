/**
 * Thin, typed helpers over D1. All SQL uses bound parameters; identifiers are validated.
 */
import type { AuthUser } from "../env";
import { badRequest } from "./errors";

export type Row = Record<string, unknown>;
export type Params = unknown[];

const IDENT = /^[a-z_][a-z0-9_]*$/;

function assertIdent(name: string): string {
  if (!IDENT.test(name)) throw new Error(`Invalid SQL identifier: ${name}`);
  return name;
}

/** Converts JS values to D1-bindable values. */
export function toDb(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value !== null && typeof value === "object" && !(value instanceof ArrayBuffer)) return JSON.stringify(value);
  return value;
}

export async function all<T = Row>(db: D1Database, sql: string, params: Params = []): Promise<T[]> {
  const res = await db.prepare(sql).bind(...params.map(toDb)).all<T>();
  return res.results ?? [];
}

export async function first<T = Row>(db: D1Database, sql: string, params: Params = []): Promise<T | null> {
  return (await db.prepare(sql).bind(...params.map(toDb)).first<T>()) ?? null;
}

export async function run(db: D1Database, sql: string, params: Params = []): Promise<D1Result> {
  return db.prepare(sql).bind(...params.map(toDb)).run();
}

export function stmt(db: D1Database, sql: string, params: Params = []): D1PreparedStatement {
  return db.prepare(sql).bind(...params.map(toDb));
}

export function insertStatement(db: D1Database, table: string, row: Row): D1PreparedStatement {
  const cols = Object.keys(row).filter((k) => row[k] !== undefined);
  cols.forEach(assertIdent);
  const sql = `INSERT INTO ${assertIdent(table)} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
  return stmt(db, sql, cols.map((c) => row[c]));
}

export async function insert(db: D1Database, table: string, row: Row): Promise<void> {
  await insertStatement(db, table, row).run();
}

export function updateStatement(db: D1Database, table: string, id: string, patch: Row, idColumn = "id"): D1PreparedStatement | null {
  const cols = Object.keys(patch).filter((k) => patch[k] !== undefined);
  if (!cols.length) return null;
  cols.forEach(assertIdent);
  const sql = `UPDATE ${assertIdent(table)} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE ${assertIdent(idColumn)} = ?`;
  return stmt(db, sql, [...cols.map((c) => patch[c]), id]);
}

export async function update(db: D1Database, table: string, id: string, patch: Row, idColumn = "id"): Promise<number> {
  const s = updateStatement(db, table, id, patch, idColumn);
  if (!s) return 0;
  const res = await s.run();
  return res.meta?.changes ?? 0;
}

/** Composable WHERE clause builder. Values are always bound. */
export class Where {
  private clauses: string[] = [];
  private values: unknown[] = [];

  add(clause: string, ...params: unknown[]): this {
    this.clauses.push(clause);
    this.values.push(...params);
    return this;
  }

  eq(column: string, value: unknown): this {
    if (value === undefined || value === null || value === "") return this;
    return this.add(`${column} = ?`, value);
  }

  in(column: string, values: unknown[] | undefined): this {
    if (!values || !values.length) return this;
    return this.add(`${column} IN (${values.map(() => "?").join(", ")})`, ...values);
  }

  search(columns: string[], q: string | undefined): this {
    const term = q?.trim();
    if (!term) return this;
    const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    return this.add(`(${columns.map((col) => `${col} LIKE ? ESCAPE '\\'`).join(" OR ")})`, ...columns.map(() => like));
  }

  /** Users bound to a branch see that branch plus brand-wide (NULL) rows. */
  branch(user: AuthUser | undefined, column = "branch_id"): this {
    if (!user?.branch_id) return this;
    return this.add(`(${column} = ? OR ${column} IS NULL)`, user.branch_id);
  }

  get sql(): string {
    return this.clauses.length ? `WHERE ${this.clauses.join(" AND ")}` : "";
  }

  get params(): unknown[] {
    return [...this.values];
  }
}

export interface Paging {
  page: number;
  pageSize: number;
  offset: number;
}

export function parsePaging(query: Record<string, string | undefined>, defaultSize = 25): Paging {
  const page = Math.max(1, Math.floor(Number(query.page ?? 1)) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(query.page_size ?? defaultSize)) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function parseSort(
  query: Record<string, string | undefined>,
  sortable: Record<string, string>,
  fallback: string,
): string {
  const key = query.sort ?? "";
  const col = sortable[key];
  const order = query.order?.toLowerCase() === "asc" ? "ASC" : "DESC";
  if (!col) return fallback;
  return `${col} ${order}`;
}

export interface ListMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export async function paginate<T = Row>(
  db: D1Database,
  opts: { select: string; from: string; where: Where; orderBy: string; paging: Paging },
): Promise<{ data: T[]; meta: ListMeta }> {
  const { select, from, where, orderBy, paging } = opts;
  const countRow = await first<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${from} ${where.sql}`, where.params);
  const total = countRow?.n ?? 0;
  const data = await all<T>(
    db,
    `SELECT ${select} FROM ${from} ${where.sql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    [...where.params, paging.pageSize, paging.offset],
  );
  return { data, meta: { page: paging.page, page_size: paging.pageSize, total, total_pages: Math.max(1, Math.ceil(total / paging.pageSize)) } };
}

/** Parses JSON text columns and converts 0/1 flags to booleans. */
export function hydrate<T extends Row>(row: T, spec: { json?: string[]; bool?: string[] }): T {
  const out: Row = { ...row };
  for (const k of spec.json ?? []) {
    const v = out[k];
    if (typeof v === "string") {
      try {
        out[k] = JSON.parse(v);
      } catch {
        out[k] = null;
      }
    }
  }
  for (const k of spec.bool ?? []) if (k in out) out[k] = out[k] === 1 || out[k] === true;
  return out as T;
}

export function boolParam(v: string | undefined): boolean | undefined {
  if (v === undefined || v === "") return undefined;
  if (["1", "true", "yes"].includes(v.toLowerCase())) return true;
  if (["0", "false", "no"].includes(v.toLowerCase())) return false;
  throw badRequest(`Invalid boolean: ${v}`);
}

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

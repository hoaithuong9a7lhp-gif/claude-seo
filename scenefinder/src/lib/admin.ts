/** Helpers shared by admin pages: form parsing, validation and post/redirect/get. */
export const ADMIN = 'admin';
export const s = (f: FormData, k: string, max = 500): string | null => {
  const v = f.get(k);
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
export const n = (f: FormData, k: string): number | null => {
  const v = s(f, k, 40);
  if (v == null) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
export const oneOf = <T extends string>(v: string | null, allowed: readonly T[]): T | null => (v && (allowed as readonly string[]).includes(v) ? (v as T) : null);
export const isDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const back = (url: URL, msg: string, ok = true) =>
  new Response(null, { status: 303, headers: { Location: `${url.pathname}?${ok ? 'ok' : 'err'}=${encodeURIComponent(msg)}` } });
export const usd = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
export const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');
export const csvCell = (v: unknown) => {
  let t = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // neutralise spreadsheet formulas
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

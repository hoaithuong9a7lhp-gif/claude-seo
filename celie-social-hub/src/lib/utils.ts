import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { formatInt, t } from "./i18n";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Builds a query string from a flat record, skipping empty values. */
export function toQueryString(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function initials(name: string | null | undefined): string {
  // Ignore bracketed asides ("Linh (Owner)", "Sophie (guest)") and punctuation such as "@" or "–".
  const parts = (name ?? "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .split(/\s+/)
    .map((p) => p.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (parts.length === 0) return "?";
  const first = [...parts[0]][0];
  const last = parts.length > 1 ? [...parts[parts.length - 1]][0] : "";
  return (first + last).toUpperCase();
}

/** "3 customers" / "3 khách hàng". Both noun forms need a dictionary entry. */
export function pluralize(n: number, one: string, many = `${one}s`): string {
  return `${formatInt(n)} ${t(n === 1 ? one : many)}`;
}

export function truncate(s: string | null | undefined, max = 80): string {
  if (!s) return "";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function splitList(s: string): string[] {
  return s
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

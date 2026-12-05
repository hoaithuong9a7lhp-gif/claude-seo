/** Date helpers. The studio operates in Asia/Ho_Chi_Minh (UTC+7, no DST). */
import { dateInZone } from "@shared/format";

export const STUDIO_TZ = "Asia/Ho_Chi_Minh";
const OFFSET = "+07:00";

const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: STUDIO_TZ,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: STUDIO_TZ, day: "2-digit", month: "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: STUDIO_TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const shortDateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: STUDIO_TZ, day: "2-digit", month: "short" });
const weekdayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: STUDIO_TZ, weekday: "long", day: "2-digit", month: "long", year: "numeric" });

function parse(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00${OFFSET}` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "05 Dec 2026, 14:30" */
export function formatDateTime(value: string | Date | null | undefined): string {
  const d = parse(value);
  return d ? dateTimeFmt.format(d) : "—";
}

/** "05 Dec 2026" */
export function formatDate(value: string | Date | null | undefined): string {
  const d = parse(value);
  return d ? dateFmt.format(d) : "—";
}

export function formatTime(value: string | Date | null | undefined): string {
  const d = parse(value);
  return d ? timeFmt.format(d) : "—";
}

export function formatShortDate(value: string | Date | null | undefined): string {
  const d = parse(value);
  return d ? shortDateFmt.format(d) : "—";
}

export function formatLongDay(value: string | Date | null | undefined): string {
  const d = parse(value);
  return d ? weekdayFmt.format(d) : "—";
}

/** Relative time such as "3h ago" / "in 2d". */
export function formatRelative(value: string | null | undefined, now = new Date()): string {
  const d = parse(value);
  if (!d) return "—";
  const diff = d.getTime() - now.getTime();
  const abs = Math.abs(diff);
  const units: [number, string][] = [
    [86_400_000 * 30, "mo"],
    [86_400_000, "d"],
    [3_600_000, "h"],
    [60_000, "m"],
  ];
  for (const [ms, label] of units) {
    if (abs >= ms) {
      const n = Math.floor(abs / ms);
      return diff < 0 ? `${n}${label} ago` : `in ${n}${label}`;
    }
  }
  return "just now";
}

export function todayStudio(): string {
  return dateInZone(new Date(), STUDIO_TZ);
}

/** ISO instant -> value for <input type="datetime-local"> in studio time. */
export function toLocalInput(iso: string | null | undefined): string {
  const d = parse(iso);
  if (!d) return "";
  const local = new Date(d.getTime() + 7 * 3_600_000);
  return local.toISOString().slice(0, 16);
}

/** <input type="datetime-local"> value (studio time) -> ISO instant. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(`${value.length === 16 ? `${value}:00` : value}${OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Start of a studio-local day as ISO. */
export function studioDayStartIso(date: string): string {
  return new Date(`${date}T00:00:00${OFFSET}`).toISOString();
}

/** Calendar arithmetic on YYYY-MM-DD strings (UTC-based, timezone-free). */
export function addDaysToDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdayMonFirst(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function monthGrid(year: number, monthIndex: number): string[] {
  const first = `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`;
  const start = addDaysToDate(first, -weekdayMonFirst(first));
  const days: string[] = [];
  for (let i = 0; i < 42; i++) days.push(addDaysToDate(start, i));
  return days;
}

/** Studio-local date (YYYY-MM-DD) of an ISO instant. */
export function studioDateOf(iso: string): string {
  return dateInZone(new Date(iso), STUDIO_TZ);
}

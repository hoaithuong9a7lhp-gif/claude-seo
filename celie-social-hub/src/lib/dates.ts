/** Date helpers. The studio operates in Asia/Ho_Chi_Minh (UTC+7, no DST). */
import { dateInZone } from "@shared/format";
import { getLocale, INTL_LOCALE, t } from "./i18n";

export const STUDIO_TZ = "Asia/Ho_Chi_Minh";
const OFFSET = "+07:00";

const VI = getLocale() === "vi";
const L = INTL_LOCALE;

// Vietnamese uses numeric day/month ("05/12/2026 14:30"); English keeps "05 Dec 2026, 14:30".
const dateTimeFmt = new Intl.DateTimeFormat(L, {
  timeZone: STUDIO_TZ,
  day: "2-digit",
  month: VI ? "2-digit" : "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const dateFmt = new Intl.DateTimeFormat(L, { timeZone: STUDIO_TZ, day: "2-digit", month: VI ? "2-digit" : "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat(L, { timeZone: STUDIO_TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const shortDateFmt = new Intl.DateTimeFormat(L, { timeZone: STUDIO_TZ, day: "2-digit", month: VI ? "2-digit" : "short" });
const weekdayFmt = new Intl.DateTimeFormat(L, { timeZone: STUDIO_TZ, weekday: "long", day: "2-digit", month: "long", year: "numeric" });
const monthFmt = new Intl.DateTimeFormat(L, { timeZone: "UTC", month: "long", year: "numeric" });
const weekdayShortFmt = new Intl.DateTimeFormat(L, { timeZone: "UTC", weekday: VI ? "narrow" : "short" });

/** Vietnamese Intl puts the time first ("14:30 05/12/2026"); show the date first in both languages. */
function dateThenTime(d: Date): string {
  if (!VI) return dateTimeFmt.format(d);
  return `${dateFmt.format(d)} ${timeFmt.format(d)}`;
}

/** Vietnamese Intl separates day and month with "-" for day+month only; use "/" like the full date. */
function shortDate(d: Date): string {
  const s = shortDateFmt.format(d);
  return VI ? s.replace("-", "/") : s;
}

function parse(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00${OFFSET}` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "05/12/2026 14:30" (vi) / "05 Dec 2026, 14:30" (en) */
export function formatDateTime(value: string | Date | null | undefined): string {
  const d = parse(value);
  return d ? dateThenTime(d) : "—";
}

/** "05/12/2026" (vi) / "05 Dec 2026" (en) */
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
  return d ? shortDate(d) : "—";
}

/** "Thứ Bảy, 05 tháng 12, 2026" (vi) / "Saturday, 05 December 2026" (en) */
export function formatLongDay(value: string | Date | null | undefined): string {
  const d = parse(value);
  return d ? weekdayFmt.format(d) : "—";
}

/** Month heading for a calendar grid: "Tháng 12 năm 2026" / "December 2026". */
export function formatMonthYear(year: number, monthIndex: number): string {
  const s = monthFmt.format(new Date(Date.UTC(year, monthIndex, 15)));
  return s.charAt(0).toLocaleUpperCase(L) + s.slice(1);
}

/** Short weekday names starting on Monday: ["T2", ..., "CN"] / ["Mon", ..., "Sun"]. */
export function weekdayNamesMonFirst(): string[] {
  // 2026-01-05 is a Monday.
  return Array.from({ length: 7 }, (_, i) => weekdayShortFmt.format(new Date(Date.UTC(2026, 0, 5 + i))));
}

const RELATIVE_UNITS: [number, string, string][] = [
  [86_400_000 * 30, "mo", "tháng"],
  [86_400_000, "d", "ngày"],
  [3_600_000, "h", "giờ"],
  [60_000, "m", "phút"],
];

/** Relative time: "3 giờ trước" / "còn 2 ngày" (vi), "3h ago" / "in 2d" (en). */
export function formatRelative(value: string | null | undefined, now = new Date()): string {
  const d = parse(value);
  if (!d) return "—";
  const diff = d.getTime() - now.getTime();
  const abs = Math.abs(diff);
  for (const [ms, en, vi] of RELATIVE_UNITS) {
    if (abs >= ms) {
      const n = Math.floor(abs / ms);
      if (VI) return diff < 0 ? `${n} ${vi} trước` : `còn ${n} ${vi}`;
      return diff < 0 ? `${n}${en} ago` : `in ${n}${en}`;
    }
  }
  return t("just now");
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

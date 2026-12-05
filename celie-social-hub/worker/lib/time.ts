import { dateInZone } from "../../shared/format";
import { DEFAULT_TIMEZONE } from "../../shared/constants";

export const nowIso = (): string => new Date().toISOString();

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3_600_000);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

/** Today's date (YYYY-MM-DD) in the studio's timezone. */
export function todayInStudio(now = new Date(), tz = DEFAULT_TIMEZONE): string {
  return dateInZone(now, tz);
}

/** UTC instants bounding a studio-local calendar day (Asia/Ho_Chi_Minh is UTC+7, no DST). */
export function studioDayBounds(date: string): { start: string; end: string } {
  const start = new Date(`${date}T00:00:00+07:00`);
  return { start: start.toISOString(), end: new Date(start.getTime() + 86_400_000 - 1).toISOString() };
}

export function isIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

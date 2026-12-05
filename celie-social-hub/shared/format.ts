/** Formatting helpers shared by the UI and CSV exports. */

const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const plain = new Intl.NumberFormat("en-US");

export function formatVND(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return "-";
  return vnd.format(amount);
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return "-";
  return Math.abs(n) >= 10_000 ? compact.format(n) : plain.format(n);
}

/** Calendar date (YYYY-MM-DD) of an instant in a given IANA timezone. */
export function dateInZone(d: Date, timeZone = "Asia/Ho_Chi_Minh"): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Weekday (0 = Sunday) of a YYYY-MM-DD date string. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

export function maskPhone(normalized: string): string {
  const digits = normalized.replace(/\D/g, "");
  return digits.length >= 4 ? `***-***-${digits.slice(-4)}` : "***";
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "***";
  return `${user.charAt(0)}***@${domain}`;
}

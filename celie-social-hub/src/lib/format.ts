/**
 * UI number formatting: the shared helpers with grouping in the interface language
 * (1.234 / 12,3 N in Vietnamese, 1,234 / 12.3K in English). Money is always VND in vi-VN style.
 */
import { INTL_LOCALE } from "./i18n";

export { dateInZone, formatVND, maskEmail, maskPhone, weekdayOf } from "@shared/format";

const compact = new Intl.NumberFormat(INTL_LOCALE, { notation: "compact", maximumFractionDigits: 1 });
const plain = new Intl.NumberFormat(INTL_LOCALE);
const percent = new Intl.NumberFormat(INTL_LOCALE, { style: "percent", maximumFractionDigits: 1 });

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return "-";
  return Math.abs(n) >= 10_000 ? compact.format(n) : plain.format(n);
}

/** Plain grouped number, never compact. */
export function formatPlain(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "-";
  return plain.format(n);
}

/** 0.125 -> "12,5%" (vi) / "12.5%" (en). */
export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return "-";
  return percent.format(ratio);
}

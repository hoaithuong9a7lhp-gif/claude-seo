/**
 * Interface language. Vietnamese is the default; English stays available from the account menu.
 *
 * Keys are the English source text, so English needs no dictionary and a missing translation
 * falls back to readable English. Placeholders use braces: t("Delete {name}?", { name }).
 * Switching language reloads the page, so text computed at module load (constant arrays,
 * formatters) is always in the active language.
 */
import { createElement, Fragment, type ReactNode } from "react";
import {
  humanize as humanizeEnglish,
  LANGUAGE_LABELS as EN_LANGUAGE_LABELS,
  PILLAR_LABELS as EN_PILLAR_LABELS,
  PLATFORM_LABELS as EN_PLATFORM_LABELS,
} from "@shared/constants";
import { VI } from "@/i18n/vi";
import { VI_ENUMS } from "@/i18n/vi/enums";
import { VI_ERROR_PATTERNS, VI_ERRORS, VI_FIELDS } from "@/i18n/vi/errors";
import { VI_SERVER, VI_SERVER_PATTERNS } from "@/i18n/vi/server";

export type Locale = "vi" | "en";
export const LOCALES: { value: Locale; label: string }[] = [
  // Each language is named in itself. i18n-ignore
  { value: "vi", label: "Tiếng Việt" }, // i18n-ignore
  { value: "en", label: "English" }, // i18n-ignore
];

const STORAGE_KEY = "celie.locale";

function readLocale(): Locale {
  try {
    const v = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (v === "vi" || v === "en") return v;
  } catch {
    /* storage unavailable */
  }
  return "vi";
}

const current: Locale = readLocale();

/** BCP 47 tag for Intl formatters. */
export const INTL_LOCALE = current === "vi" ? "vi-VN" : "en-GB";

if (typeof document !== "undefined") document.documentElement.lang = current;

export function getLocale(): Locale {
  return current;
}

/** Saves the choice and reloads so every label, formatter and cached query uses it. */
export function setLocale(locale: Locale): void {
  if (locale === current) return;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, locale);
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
  globalThis.location?.reload();
}

export type Vars = Record<string, string | number>;

function interpolate(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** Translates an English source string. */
export function t(key: string, vars?: Vars): string {
  return interpolate(current === "vi" ? (VI[key] ?? key) : key, vars);
}

/** Count-dependent text. `{n}` is filled with the formatted count. Vietnamese has one form. */
export function tn(n: number, one: string, other: string, vars?: Vars): string {
  return t(n === 1 ? one : other, { n: formatInt(n), ...vars });
}

/** Like t(), but placeholders may be React nodes (links, bold names, badges). */
export function tx(key: string, vars: Record<string, ReactNode>): ReactNode {
  const parts = t(key).split(/(\{\w+\})/);
  return createElement(
    Fragment,
    null,
    ...parts.map((p, i) => {
      const m = /^\{(\w+)\}$/.exec(p);
      return m && m[1] in vars ? createElement(Fragment, { key: i }, vars[m[1]]) : p;
    }),
  );
}

/** Integer with the locale's grouping ("1.234" in Vietnamese, "1,234" in English). */
export function formatInt(n: number): string {
  return new Intl.NumberFormat(INTL_LOCALE, { maximumFractionDigits: 0 }).format(n);
}

/** Label for any enum value (status, channel, source...). */
export function humanize(value: string | null | undefined): string {
  if (!value) return "";
  if (current === "en") return humanizeEnglish(value);
  return VI_ENUMS[value] ?? VI[humanizeEnglish(value)] ?? humanizeEnglish(value);
}

function localizeLabels<K extends string>(labels: Record<K, string>): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const k of Object.keys(labels) as K[]) out[k] = current === "vi" ? (VI_ENUMS[k] ?? t(labels[k])) : labels[k];
  return out;
}

export const PLATFORM_LABELS = localizeLabels(EN_PLATFORM_LABELS);
export const PILLAR_LABELS = localizeLabels(EN_PILLAR_LABELS);
/** Language names (vi/en/zh...): looked up by English name, not by code, so "other" stays "Other". */
export const LANGUAGE_LABELS = (() => {
  const out = { ...EN_LANGUAGE_LABELS };
  for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] = t(EN_LANGUAGE_LABELS[k]);
  return out;
})();

function applyPatterns(text: string, patterns: readonly ServerPattern[]): string | null {
  for (const [re, render] of patterns) {
    const m = re.exec(text);
    if (m) return render(m);
  }
  return null;
}

/** A regular expression over the English text and a function that renders the Vietnamese. */
export type ServerPattern = readonly [RegExp, (m: RegExpExecArray) => string];

/** Translates an error message sent by the Worker. Unknown messages are shown as sent. */
export function translateServerMessage(message: string): string {
  if (current === "en" || !message) return message;
  return VI_ERRORS[message] ?? VI[message] ?? applyPatterns(message, VI_ERROR_PATTERNS) ?? message;
}

/** Field name in a validation path ("display_name" or "items.0.title"). */
export function fieldLabel(path: string): string {
  if (current === "en" || !path) return path;
  const last = path.split(".").filter((p) => !/^\d+$/.test(p)).pop() ?? path;
  return VI_FIELDS[path] ?? VI_FIELDS[last] ?? path;
}

/**
 * Text the Worker writes itself, such as generated daily tasks, system role names and
 * integration status. Text typed by staff is returned unchanged.
 */
export function tServer(text: string | null | undefined): string {
  if (!text) return text ?? "";
  if (current === "en") return text;
  return VI_SERVER[text] ?? VI[text] ?? applyPatterns(text, VI_SERVER_PATTERNS) ?? text;
}

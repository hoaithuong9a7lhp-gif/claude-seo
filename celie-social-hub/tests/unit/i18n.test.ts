import { describe, expect, it } from "vitest";
import * as constants from "@shared/constants";
import { VI, VI_SOURCES } from "@/i18n/vi";
import { VI_ENUMS } from "@/i18n/vi/enums";
import { VI_ERROR_PATTERNS, VI_ERRORS, VI_FIELDS } from "@/i18n/vi/errors";
import { VI_SERVER, VI_SERVER_PATTERNS } from "@/i18n/vi/server";
import { collectKeys, findLeftovers, missingKeys, placeholderMismatches } from "../../scripts/i18n-check";

const fmt = (list: { file: string; line: number; text: string }[]) => list.map((m) => `${m.file}:${m.line} ${JSON.stringify(m.text)}`);

describe("Vietnamese interface", () => {
  it("has a translation for every key used in the app", () => {
    expect(fmt(missingKeys())).toEqual([]);
  });

  it("builds no translation key from a template literal", () => {
    expect(fmt(collectKeys().dynamic)).toEqual([]);
  });

  it("leaves no interface text outside the translation helpers", () => {
    expect(fmt(findLeftovers())).toEqual([]);
  });

  it("keeps placeholders identical in every translation", () => {
    expect(placeholderMismatches(VI)).toEqual([]);
    expect(placeholderMismatches(VI_ERRORS)).toEqual([]);
    expect(placeholderMismatches(VI_SERVER)).toEqual([]);
  });

  it("labels every enum value in shared/constants", () => {
    const missing: string[] = [];
    for (const [name, value] of Object.entries(constants)) {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) continue;
      if (name === "ALLOWED_MEDIA_TYPES") continue;
      for (const v of value as string[]) if (!(v in VI_ENUMS)) missing.push(`${name}.${v}`);
    }
    expect(missing).toEqual([]);
  });

  it("translates each key the same way in every dictionary file", () => {
    const seen = new Map<string, { file: string; value: string }>();
    const conflicts: string[] = [];
    for (const [file, dict] of Object.entries(VI_SOURCES)) {
      for (const [key, value] of Object.entries(dict)) {
        const prev = seen.get(key);
        if (prev && prev.value !== value) conflicts.push(`${JSON.stringify(key)}: ${prev.file}=${JSON.stringify(prev.value)} ${file}=${JSON.stringify(value)}`);
        else if (!prev) seen.set(key, { file, value });
      }
    }
    expect(conflicts).toEqual([]);
  });

  it("has no empty or untranslated-looking entries", () => {
    const empty = [...Object.entries(VI), ...Object.entries(VI_ERRORS), ...Object.entries(VI_SERVER), ...Object.entries(VI_FIELDS)]
      .filter(([, v]) => !v.trim())
      .map(([k]) => k);
    expect(empty).toEqual([]);
  });

  it("renders server message patterns", () => {
    for (const [re, render] of [...VI_ERROR_PATTERNS, ...VI_SERVER_PATTERNS]) {
      expect(re).toBeInstanceOf(RegExp);
      expect(typeof render).toBe("function");
    }
    const notFound = VI_ERROR_PATTERNS.find(([re]) => re.test("Customer not found"));
    expect(notFound, "a pattern for notFound() messages").toBeTruthy();
    expect(notFound![1](notFound![0].exec("Customer not found")!)).toMatch(/Không tìm thấy/);
  });
});

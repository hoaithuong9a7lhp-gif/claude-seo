import { describe, expect, it } from "vitest";
import {
  blindIndex,
  decrypt,
  encrypt,
  hashPassword,
  normalizeEmail,
  normalizePhone,
  passwordProblems,
  timingSafeEqual,
  verifyPassword,
} from "../../worker/lib/crypto";
import { TEST_KEYS } from "../helpers/app";

const env = { DATA_ENCRYPTION_KEY: TEST_KEYS.DATA_ENCRYPTION_KEY, BLIND_INDEX_KEY: TEST_KEYS.BLIND_INDEX_KEY };

describe("field encryption", () => {
  it("round-trips and never returns plaintext", async () => {
    const ct = await encrypt(env, "+84901234567");
    expect(ct).toMatch(/^v1\.[0-9a-f]{8}\./);
    expect(ct).not.toContain("0901234567");
    expect(await decrypt(env, ct)).toBe("+84901234567");
  });

  it("uses a random IV per encryption", async () => {
    expect(await encrypt(env, "same")).not.toBe(await encrypt(env, "same"));
  });

  it("treats empty values as null", async () => {
    expect(await encrypt(env, "")).toBeNull();
    expect(await decrypt(env, null)).toBeNull();
  });

  it("decrypts with the previous key after rotation", async () => {
    const ct = await encrypt(env, "secret");
    const rotated = { ...env, DATA_ENCRYPTION_KEY: Buffer.alloc(32, 42).toString("base64"), DATA_ENCRYPTION_KEY_PREVIOUS: env.DATA_ENCRYPTION_KEY };
    expect(await decrypt(rotated, ct)).toBe("secret");
    const noPrev = { ...env, DATA_ENCRYPTION_KEY: Buffer.alloc(32, 42).toString("base64") };
    await expect(decrypt(noPrev, ct)).rejects.toThrow(/No encryption key matches/);
  });

  it("rejects malformed keys with a configuration error", async () => {
    await expect(encrypt({ ...env, DATA_ENCRYPTION_KEY: "c2hvcnQ=" }, "x")).rejects.toThrow(/32 bytes/);
  });

  it("detects tampering (GCM auth tag)", async () => {
    const ct = (await encrypt(env, "hello"))!;
    const parts = ct.split(".");
    const bytes = Buffer.from(parts[3], "base64");
    bytes[0] ^= 1;
    parts[3] = bytes.toString("base64");
    await expect(decrypt(env, parts.join("."))).rejects.toThrow();
  });
});

describe("blind index", () => {
  it("is deterministic and keyed", async () => {
    const a = await blindIndex(env, "+84901234567");
    expect(a).toHaveLength(32);
    expect(await blindIndex(env, "+84901234567")).toBe(a);
    expect(await blindIndex({ ...env, BLIND_INDEX_KEY: Buffer.alloc(32, 1).toString("base64") }, "+84901234567")).not.toBe(a);
  });
});

describe("passwords", () => {
  it("hashes with PBKDF2 and verifies", async () => {
    const h = await hashPassword("a long enough passphrase", 1000);
    expect(h.startsWith("pbkdf2$1000$")).toBe(true);
    expect(await verifyPassword("a long enough passphrase", h)).toBe(true);
    expect(await verifyPassword("wrong passphrase!!", h)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });

  it("enforces the policy", () => {
    expect(passwordProblems("short")).toContain("Use at least 12 characters.");
    expect(passwordProblems("linh.nguyen-2026!", ["linh"])).toContain("Do not include your name or email.");
    expect(passwordProblems("retro cherry lacquer 1956")).toEqual([]);
  });

  it("compares in constant time semantics", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
  });
});

describe("normalisation", () => {
  it.each([
    ["0901 234 567", "+84901234567"],
    ["090-123-4567", "+84901234567"],
    ["84901234567", "+84901234567"],
    ["+84 90 123 4567", "+84901234567"],
    ["0084901234567", "+84901234567"],
    ["+1 (415) 555-0100", "+14155550100"],
    ["123", null],
    ["", null],
  ])("phone %s -> %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it("normalises emails", () => {
    expect(normalizeEmail("  Linh@Example.COM ")).toBe("linh@example.com");
    expect(normalizeEmail("not-an-email")).toBeNull();
  });
});

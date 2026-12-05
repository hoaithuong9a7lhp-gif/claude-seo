/**
 * Cryptography built on WebCrypto (available in Workers and Node >= 20).
 *  - AES-256-GCM field encryption with key ids for rotation: "v1.<kid>.<iv>.<ciphertext>"
 *  - HMAC-SHA256 blind indexes for exact-match lookup / dedupe of encrypted contact data
 *  - PBKDF2-SHA256 password hashing (100k iterations - the Workers maximum)
 */
import { HttpError } from "./errors";

const enc = new TextEncoder();
const dec = new TextDecoder();

export const PBKDF2_ITERATIONS = 100_000;

export function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function configError(message: string): HttpError {
  return new HttpError(500, "configuration_error", message);
}

function decodeKey(name: string, b64: string | undefined): Uint8Array<ArrayBuffer> {
  if (!b64) throw configError(`${name} is not set. Run "npm run keys:generate" and add it to .dev.vars or wrangler secrets.`);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = b64ToBytes(b64.trim());
  } catch {
    throw configError(`${name} must be base64.`);
  }
  if (bytes.length !== 32) throw configError(`${name} must decode to exactly 32 bytes (got ${bytes.length}).`);
  return bytes;
}

export async function sha256Hex(data: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const input = typeof data === "string" ? enc.encode(data) : data;
  return toHex(await crypto.subtle.digest("SHA-256", input));
}

// ---------------------------------------------------------------------------
// AES-256-GCM
// ---------------------------------------------------------------------------

interface AesKeyEntry {
  kid: string;
  key: CryptoKey;
}
const aesCache = new Map<string, Promise<AesKeyEntry>>();

function loadAesKey(b64: string, name: string): Promise<AesKeyEntry> {
  let p = aesCache.get(b64);
  if (!p) {
    p = (async () => {
      const raw = decodeKey(name, b64);
      const kid = (await sha256Hex(raw)).slice(0, 8);
      const key = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
      return { kid, key };
    })();
    aesCache.set(b64, p);
    p.catch(() => aesCache.delete(b64));
  }
  return p;
}

export interface KeyEnv {
  DATA_ENCRYPTION_KEY: string;
  DATA_ENCRYPTION_KEY_PREVIOUS?: string;
  BLIND_INDEX_KEY: string;
}

export async function encrypt(env: KeyEnv, plaintext: string | null | undefined): Promise<string | null> {
  if (plaintext === null || plaintext === undefined || plaintext === "") return null;
  const { kid, key } = await loadAesKey(env.DATA_ENCRYPTION_KEY, "DATA_ENCRYPTION_KEY");
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plaintext));
  return `v1.${kid}.${bytesToB64(iv)}.${bytesToB64(new Uint8Array(ct))}`;
}

export async function decrypt(env: KeyEnv, ciphertext: string | null | undefined): Promise<string | null> {
  if (!ciphertext) return null;
  const parts = ciphertext.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw configError("Unrecognised ciphertext format.");
  const [, kid, ivB64, ctB64] = parts;
  const candidates = [env.DATA_ENCRYPTION_KEY, env.DATA_ENCRYPTION_KEY_PREVIOUS].filter((k): k is string => !!k);
  for (const b64 of candidates) {
    const entry = await loadAesKey(b64, "DATA_ENCRYPTION_KEY");
    if (entry.kid !== kid) continue;
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(ivB64) }, entry.key, b64ToBytes(ctB64));
    return dec.decode(pt);
  }
  throw configError(`No encryption key matches key id ${kid}. Was DATA_ENCRYPTION_KEY rotated without setting DATA_ENCRYPTION_KEY_PREVIOUS?`);
}

/** Key id (first 8 hex chars of SHA-256 of the key) that new ciphertexts carry: "v1.<kid>.…". */
export async function currentKeyId(env: KeyEnv): Promise<string> {
  return (await loadAesKey(env.DATA_ENCRYPTION_KEY, "DATA_ENCRYPTION_KEY")).kid;
}

/** Re-encrypts a value with the current key (used by the key-rotation endpoint). */
export async function reencrypt(env: KeyEnv, ciphertext: string | null): Promise<string | null> {
  return encrypt(env, await decrypt(env, ciphertext));
}

// ---------------------------------------------------------------------------
// HMAC
// ---------------------------------------------------------------------------

const hmacCache = new Map<string, Promise<CryptoKey>>();

function loadHmacKey(b64: string, name: string): Promise<CryptoKey> {
  let p = hmacCache.get(b64);
  if (!p) {
    p = crypto.subtle.importKey("raw", decodeKey(name, b64), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    hmacCache.set(b64, p);
    p.catch(() => hmacCache.delete(b64));
  }
  return p;
}

export async function hmacHex(keyB64: string, data: string, keyName = "HMAC key"): Promise<string> {
  const key = await loadHmacKey(keyB64, keyName);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

/** HMAC with an arbitrary (non-base64) secret, e.g. Meta app secret for webhook signatures. */
export async function hmacHexRaw(secret: string, data: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, typeof data === "string" ? enc.encode(data) : data));
}

/** Deterministic keyed index of a normalised value (32 hex chars). */
export async function blindIndex(env: KeyEnv, normalized: string | null | undefined): Promise<string | null> {
  if (!normalized) return null;
  return (await hmacHex(env.BLIND_INDEX_KEY, normalized, "BLIND_INDEX_KEY")).slice(0, 32);
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const hash = await pbkdf2(password, salt, iterations);
  return `pbkdf2$${iterations}$${bytesToB64(salt)}$${bytesToB64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) return false;
  const hash = await pbkdf2(password, b64ToBytes(parts[2]), iterations);
  return timingSafeEqual(bytesToB64(hash), parts[3]);
}

/** Password policy: length over complexity (NIST 800-63B). */
export function passwordProblems(password: string, context: string[] = []): string[] {
  const problems: string[] = [];
  if (password.length < 12) problems.push("Use at least 12 characters.");
  if (password.length > 200) problems.push("Use at most 200 characters.");
  if (/^(.)\1+$/.test(password)) problems.push("Do not repeat a single character.");
  const lower = password.toLowerCase();
  for (const c of context) if (c && c.length >= 4 && lower.includes(c.toLowerCase())) problems.push("Do not include your name or email.");
  if (["password1234", "123456789012", "celienailstudio"].includes(lower)) problems.push("This password is too common.");
  return [...new Set(problems)];
}

// ---------------------------------------------------------------------------
// Normalisation for blind indexes
// ---------------------------------------------------------------------------

/** Normalises phone numbers to E.164; Vietnamese local formats (0xx…, 84…) become +84…. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().replace(/[\s.\-()]/g, "");
  if (!s) return null;
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  if (s.startsWith("+")) {
    const digits = s.slice(1).replace(/\D/g, "");
    return digits.length >= 7 ? `+${digits}` : null;
  }
  const digits = s.replace(/\D/g, "");
  if (digits.startsWith("84") && digits.length >= 11) return `+${digits}`;
  if (digits.startsWith("0") && (digits.length === 10 || digits.length === 11)) return `+84${digits.slice(1)}`;
  return digits.length >= 7 ? digits : null;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

/** Prefixed random identifiers and human-friendly codes. */

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz"; // Crockford-style base32, lowercase
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I for codes read aloud

function randomString(length: number, alphabet: string): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function newId(prefix: string): string {
  return `${prefix}_${randomString(16, ALPHABET)}`;
}

/** Referral code such as CELIE-7KQ4P2. */
export function newReferralCode(): string {
  return `CELIE-${randomString(6, CODE_ALPHABET)}`;
}

/** Temporary password shown once to an administrator (20 chars, mixed alphabet). */
export function newTemporaryPassword(): string {
  return randomString(20, "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789");
}

export function randomToken(bytes = 32): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return base64url(b);
}

export function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

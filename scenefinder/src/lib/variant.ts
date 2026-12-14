/** Deterministic variant assignment (FNV-1a). Pure, unit-tested. */
export function pickVariant(visitor: string, key: string, variants: string[]): string {
  let h = 2166136261;
  const s = `${visitor}:${key}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return variants[(h >>> 0) % variants.length];
}

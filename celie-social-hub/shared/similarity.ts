/**
 * Duplicate-content detection: character-shingle Jaccard similarity.
 * Works across Vietnamese (diacritics folded), English and Chinese (character n-grams need no
 * word segmentation). Pure and deterministic - see tests/unit/similarity.test.ts.
 */

export function normalizeForSimilarity(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[#@]\S+/g, " ") // hashtags/mentions are expected to repeat
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function shingles(text: string, size = 3): Set<string> {
  const norm = normalizeForSimilarity(text);
  const set = new Set<string>();
  if (!norm) return set;
  if (norm.length <= size) {
    set.add(norm);
    return set;
  }
  for (let i = 0; i <= norm.length - size; i++) set.add(norm.slice(i, i + size));
  return set;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  for (const s of small) if (large.has(s)) inter++;
  return inter / (a.size + b.size - inter);
}

export function similarity(a: string, b: string): number {
  return jaccard(shingles(a), shingles(b));
}

export interface SimilarityCandidate {
  id: string;
  title: string;
  texts: string[];
}

export interface SimilarityMatch {
  id: string;
  title: string;
  score: number;
}

export const DUPLICATE_WARN_THRESHOLD = 0.55;
export const DUPLICATE_BLOCK_THRESHOLD = 0.85;

/** Returns candidates whose best per-language similarity is at or above `threshold`, best first. */
export function findSimilar(texts: string[], candidates: SimilarityCandidate[], threshold = DUPLICATE_WARN_THRESHOLD, limit = 5): SimilarityMatch[] {
  const inputs = texts.filter((t) => normalizeForSimilarity(t).length >= 12).map((t) => shingles(t));
  if (!inputs.length) return [];
  const matches: SimilarityMatch[] = [];
  for (const c of candidates) {
    let best = 0;
    for (const ct of c.texts) {
      if (!ct) continue;
      const cs = shingles(ct);
      for (const i of inputs) best = Math.max(best, jaccard(i, cs));
    }
    if (best >= threshold) matches.push({ id: c.id, title: c.title, score: Math.round(best * 1000) / 1000 });
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, limit);
}

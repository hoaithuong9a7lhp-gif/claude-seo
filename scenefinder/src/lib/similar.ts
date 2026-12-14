/**
 * "More movies like this" scoring. Pure functions so they can be unit-tested and
 * later replaced by an embedding-based ranker behind the same signature.
 */
export interface SimInput {
  id: number; year: number; director?: string | null;
  tags: string[]; moods: string[]; cast: string[];
}
export interface SimResult<T> { movie: T; score: number; reasons: string[] }

const overlap = (a: string[], b: string[]) => a.filter((x) => b.includes(x));

export function scoreSimilarity(a: SimInput, b: SimInput): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const cast = overlap(a.cast, b.cast);
  if (cast.length) { score += 4 * cast.length; reasons.push(`Also stars ${cast.slice(0, 2).join(' and ')}`); }
  if (a.director && a.director === b.director) { score += 3; reasons.push(`Same director`); }
  const tags = overlap(a.tags, b.tags).filter((t) => t !== 'comedy');
  if (tags.length) { score += 2 * tags.length; reasons.push(`Shared genre: ${tags.slice(0, 2).join(', ').replace(/-/g, ' ')}`); }
  const moods = overlap(a.moods, b.moods);
  if (moods.length) { score += 1.5 * moods.length; reasons.push(`Same mood: ${moods[0].replace(/-/g, ' ')}`); }
  const gap = Math.abs(a.year - b.year);
  if (gap <= 5) { score += 1; if (gap <= 2) reasons.push('Released around the same time'); }
  return { score, reasons };
}

export function similarTo<T extends SimInput>(target: T, catalogue: T[], limit = 6): SimResult<T>[] {
  return catalogue
    .filter((m) => m.id !== target.id)
    .map((m) => ({ movie: m, ...scoreSimilarity(target, m) }))
    .filter((r) => r.score >= 3)
    .sort((x, y) => y.score - x.score || y.movie.year - x.movie.year)
    .slice(0, limit);
}

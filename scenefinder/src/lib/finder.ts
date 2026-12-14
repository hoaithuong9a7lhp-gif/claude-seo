/**
 * Scene / title finder. MVP implementation is transparent keyword matching over
 * titles, cast, characters and editorial scene notes. It sits behind `findMovies`
 * so an LLM or embedding provider can be added later without touching pages.
 * It never returns a "certain" answer: results carry a confidence band.
 */
const STOP = new Set('a an the and or of in on at to for with is are was were be this that it its his her their they he she you i we as by from into up out who what where which movie film scene one two guy man'.split(' '));

export const tokenize = (text: string) =>
  text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t));

// Tiny synonym table so everyday descriptions meet editorial wording half-way.
const CANON: Record<string, string> = {};
for (const [canon, words] of Object.entries({
  woman: 'women woman girl girls sister sisters lady ladies female',
  disguise: 'dress dressed dresses disguise disguised undercover pose posing costume pretend pretending',
  cop: 'cop cops police officer officers detective detectives',
  kid: 'kid kids child children boy',
  fight: 'fight fights fighting brawl punch punches',
  sing: 'sing sings singing sang',
  dance: 'dance dances dancing danced',
})) for (const w of words.split(' ')) CANON[w] = canon;
const stem = (t: string) => CANON[t] ?? t.replace(/(ing|ed|es|s)$/, '');

export type Confidence = 'strong' | 'possible' | 'weak';
export interface FinderHit<T> { movie: T; score: number; confidence: Confidence; matchedOn: string[]; scene: { slug?: string; title: string } | null }

export function findMovies<T extends { title: string; year: number; synopsis?: string | null; cast: string[]; characters: string[]; tags: string[]; scenes: any[] }>(
  query: string, catalogue: T[], limit = 8,
): FinderHit<T>[] {
  const qTokens = [...new Set(tokenize(query).map(stem))];
  const qNorm = query.trim().toLowerCase();
  if (!qNorm) return [];
  const hits: FinderHit<T>[] = [];
  for (const m of catalogue) {
    const fields: [string, string, number][] = [
      ['title', m.title, 5],
      ['cast', m.cast.join(' '), 3],
      ['characters', m.characters.join(' '), 2.5],
      ['scene', m.scenes.map((s) => `${s.title} ${s.keywords ?? ''} ${s.what_happens ?? ''} ${s.context ?? ''}`).join(' '), 2],
      ['plot', `${m.synopsis ?? ''} ${m.tags.join(' ')}`, 1.5],
    ];
    let score = 0;
    const matchedTokens = new Set<string>();
    const matchedOn = new Set<string>();
    for (const [name, text, weight] of fields) {
      const tokens = new Set(tokenize(text).map(stem));
      for (const qt of qTokens) if (tokens.has(qt)) { score += weight; matchedTokens.add(qt); matchedOn.add(name); }
    }
    const titleNorm = m.title.toLowerCase();
    const titleHit = qNorm.length >= 3 && titleNorm.includes(qNorm);
    if (titleHit) { score += 20; matchedOn.add('title'); }
    if (!score) continue;
    const coverage = qTokens.length ? matchedTokens.size / qTokens.length : 1;
    const confidence: Confidence = titleHit || (coverage >= 0.6 && matchedTokens.size >= 3) ? 'strong' : coverage >= 0.34 && matchedTokens.size >= 2 ? 'possible' : 'weak';
    // Which single scene explains the match best? Needs at least two query words so one stray word does not pick a scene.
    let scene: FinderHit<T>['scene'] = null, best = 1;
    for (const s of m.scenes) {
      const st = new Set(tokenize(`${s.title} ${s.keywords ?? ''} ${s.what_happens ?? ''} ${s.context ?? ''}`).map(stem));
      const n = qTokens.filter((t) => st.has(t)).length;
      if (n > best) { best = n; scene = { slug: s.slug, title: s.title }; }
    }
    hits.push({ movie: m, score: score * (0.5 + coverage) + (scene ? best : 0), confidence, matchedOn: [...matchedOn], scene });
  }
  hits.sort((a, b) => b.score - a.score);
  // Single-token queries that only brush a plot field are noise.
  return hits.filter((h) => h.confidence !== 'weak' || h.matchedOn.includes('title') || h.matchedOn.includes('cast')).slice(0, limit);
}

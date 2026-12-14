/**
 * Thin D1 access layer. All SQL lives here or in the admin pages so that swapping
 * D1 for Postgres later only touches this boundary.
 */
import { env } from 'cloudflare:workers';

export const db = () => env.DB;
export const all = async <T = any>(sql: string, ...params: unknown[]): Promise<T[]> =>
  ((await env.DB.prepare(sql).bind(...params).all()).results ?? []) as T[];
export const first = async <T = any>(sql: string, ...params: unknown[]): Promise<T | null> =>
  (await env.DB.prepare(sql).bind(...params).first()) as T | null;
export const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();

export const audit = (actor: string, action: string, entity: string, entityId: unknown, detail?: unknown) =>
  run(
    'INSERT INTO audit_logs (actor, action, entity, entity_id, detail) VALUES (?,?,?,?,?)',
    actor, action, entity, entityId == null ? null : String(entityId), detail == null ? null : JSON.stringify(detail),
  );

export const SUPPORTED_COUNTRIES = [
  { code: 'US', name: 'United States' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'CA', name: 'Canada' },
  { code: 'AU', name: 'Australia' },
] as const;
export const isSupportedCountry = (c?: string | null) => !!c && SUPPORTED_COUNTRIES.some((x) => x.code === c);

/** Availability older than this is treated as unverified and never shown as fact. */
export const AVAILABILITY_FRESH_DAYS = 30;

export interface MovieCard {
  id: number; slug: string; title: string; year: number; runtime_min: number | null;
  mpa_rating: string | null; poster_url: string | null; synopsis: string | null;
}
const CARD = 'm.id, m.slug, m.title, m.year, m.runtime_min, m.mpa_rating, m.poster_url, m.synopsis';

export const getMovie = (slug: string) => first<any>("SELECT * FROM movies WHERE slug = ? AND status = 'published'", slug);

export const getMovieTags = (movieId: number) =>
  all<{ slug: string; name: string; kind: string }>(
    'SELECT g.slug, g.name, g.kind FROM movie_genres mg JOIN genres g ON g.id = mg.genre_id WHERE mg.movie_id = ? ORDER BY g.sort_order', movieId);

export const getCast = (movieId: number) =>
  all<{ slug: string; name: string; character_name: string | null; movie_count: number }>(
    `SELECT a.slug, a.name, mc.character_name,
            (SELECT COUNT(*) FROM movie_cast x JOIN movies mm ON mm.id = x.movie_id AND mm.status='published' WHERE x.actor_id = a.id) AS movie_count
     FROM movie_cast mc JOIN actors a ON a.id = mc.actor_id WHERE mc.movie_id = ? ORDER BY mc.billing_order`, movieId);

export const getScenes = (movieId: number) =>
  all<any>("SELECT * FROM scenes WHERE movie_id = ? AND status = 'published' ORDER BY id", movieId);

export const getVerifiedAvailability = (movieId: number, country: string) =>
  all<any>(
    `SELECT sa.offer_type, sa.deep_link, sa.last_verified, sa.data_source, p.slug AS provider_slug, p.name AS provider_name,
            p.homepage_url, p.search_url_template, p.is_amazon
     FROM streaming_availability sa JOIN streaming_providers p ON p.id = sa.provider_id AND p.is_active = 1
     WHERE sa.movie_id = ? AND sa.country = ? AND sa.status = 'verified'
       AND sa.last_verified >= datetime('now', ?)
     ORDER BY CASE sa.offer_type WHEN 'stream' THEN 0 WHEN 'free' THEN 1 WHEN 'rent' THEN 2 ELSE 3 END, p.sort_order`,
    movieId, country, `-${AVAILABILITY_FRESH_DAYS} days`);

export const getSearchProviders = () =>
  all<any>('SELECT * FROM streaming_providers WHERE is_active = 1 AND search_url_template IS NOT NULL ORDER BY sort_order');

export const getActiveAffiliateLinks = (movieId: number) =>
  all<any>("SELECT * FROM affiliate_links WHERE movie_id = ? AND link_status = 'active' AND availability_status <> 'unavailable' ORDER BY id", movieId);

export const listMovies = (limit: number, offset: number) =>
  all<MovieCard>(`SELECT ${CARD} FROM movies m WHERE m.status='published' ORDER BY m.title LIMIT ? OFFSET ?`, limit, offset);
export const countMovies = async () => (await first<{ n: number }>("SELECT COUNT(*) n FROM movies WHERE status='published'"))!.n;

export const listFeatured = (limit = 8) =>
  all<MovieCard & { scene_title: string }>(
    `SELECT ${CARD}, (SELECT s.title FROM scenes s WHERE s.movie_id = m.id AND s.status='published' ORDER BY s.id LIMIT 1) AS scene_title
     FROM movies m WHERE m.status='published' AND m.is_featured = 1 ORDER BY m.id LIMIT ?`, limit);

export const listByTag = (tagSlug: string) =>
  all<MovieCard>(
    `SELECT ${CARD} FROM movies m JOIN movie_genres mg ON mg.movie_id = m.id JOIN genres g ON g.id = mg.genre_id
     WHERE g.slug = ? AND m.status='published' ORDER BY m.year DESC, m.title`, tagSlug);

export const listMoods = () =>
  all<any>(
    `SELECT g.*, (SELECT COUNT(*) FROM movie_genres mg JOIN movies m ON m.id = mg.movie_id AND m.status='published' WHERE mg.genre_id = g.id) AS n
     FROM genres g WHERE g.kind='mood' ORDER BY g.sort_order`);

export const listCollections = () =>
  all<any>(
    `SELECT c.*, (SELECT COUNT(*) FROM collection_items ci WHERE ci.collection_id = c.id) AS n
     FROM movie_collections c WHERE c.status='published' ORDER BY c.id`);

export const getCollection = (slug: string) => first<any>("SELECT * FROM movie_collections WHERE slug = ? AND status='published'", slug);
export const getCollectionItems = (collectionId: number) =>
  all<MovieCard & { note: string; position: number }>(
    `SELECT ${CARD}, ci.note, ci.position FROM collection_items ci JOIN movies m ON m.id = ci.movie_id AND m.status='published'
     WHERE ci.collection_id = ? ORDER BY ci.position`, collectionId);
export const getCollectionsForMovie = (movieId: number) =>
  all<{ slug: string; title: string }>(
    `SELECT c.slug, c.title FROM collection_items ci JOIN movie_collections c ON c.id = ci.collection_id AND c.status='published' WHERE ci.movie_id = ?`, movieId);

/** Everything the similarity engine and the scene finder need, in one round trip each. */
export const loadCatalogue = async () => {
  const [movies, tags, cast, scenes] = await Promise.all([
    all<any>(`SELECT ${CARD}, m.director FROM movies m WHERE m.status='published'`),
    all<any>('SELECT mg.movie_id, g.slug, g.kind FROM movie_genres mg JOIN genres g ON g.id = mg.genre_id'),
    all<any>('SELECT mc.movie_id, a.name, mc.character_name FROM movie_cast mc JOIN actors a ON a.id = mc.actor_id'),
    all<any>("SELECT movie_id, slug, title, keywords, what_happens, context FROM scenes WHERE status='published' AND movie_id IS NOT NULL"),
  ]);
  const byId = new Map<number, any>();
  for (const m of movies) byId.set(m.id, { ...m, tags: [], moods: [], cast: [], characters: [], scenes: [] });
  for (const t of tags) { const m = byId.get(t.movie_id); if (m) (t.kind === 'mood' ? m.moods : m.tags).push(t.slug); }
  for (const c of cast) { const m = byId.get(c.movie_id); if (m) { m.cast.push(c.name); if (c.character_name) m.characters.push(c.character_name); } }
  for (const s of scenes) byId.get(s.movie_id)?.scenes.push(s);
  return [...byId.values()];
};

// ---- guides (pillar pages) ----
export const listGuides = () => all<any>("SELECT slug, title, description, updated_at FROM guides WHERE status='published' ORDER BY id");
export const getGuide = (slug: string) => first<any>("SELECT * FROM guides WHERE slug = ? AND status='published'", slug);
export const getGuideMovies = (guideId: number) =>
  all<MovieCard>(`SELECT ${CARD} FROM guide_movies gm JOIN movies m ON m.id = gm.movie_id AND m.status='published' WHERE gm.guide_id = ?`, guideId);
export const getGuidesForMovie = (movieId: number) =>
  all<{ slug: string; title: string }>("SELECT g.slug, g.title FROM guide_movies gm JOIN guides g ON g.id = gm.guide_id AND g.status='published' WHERE gm.movie_id = ?", movieId);

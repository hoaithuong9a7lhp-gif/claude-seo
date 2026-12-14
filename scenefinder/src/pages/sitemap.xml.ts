/** XML sitemap: only canonical, indexable URLs (no search, filters, thin actor/mood pages). */
import type { APIRoute } from 'astro';
import { all } from '../lib/db';
export const GET: APIRoute = async ({ site }) => {
  const [movies, collections, moods, actors, guides] = await Promise.all([
    all<any>("SELECT slug, updated_at FROM movies WHERE status='published' ORDER BY slug"),
    all<any>("SELECT slug, updated_at FROM movie_collections WHERE status='published'"),
    all<any>(`SELECT g.slug FROM genres g WHERE g.kind='mood' AND (SELECT COUNT(*) FROM movie_genres mg JOIN movies m ON m.id=mg.movie_id AND m.status='published' WHERE mg.genre_id=g.id) >= 4`),
    all<any>(`SELECT a.slug FROM actors a WHERE (SELECT COUNT(*) FROM movie_cast mc JOIN movies m ON m.id=mc.movie_id AND m.status='published' WHERE mc.actor_id=a.id) >= 3`),
    all<any>("SELECT slug, updated_at FROM guides WHERE status='published'"),
  ]);
  const urls: [string, string?][] = [['/'], ['/movies'], ['/comedy'], ['/collections'], ['/guides'], ['/find'], ['/roulette'], ['/about'], ['/affiliate-disclosure'],
    ...movies.map((m) => [`/movies/${m.slug}`, m.updated_at] as [string, string]),
    ...collections.map((c) => [`/collections/${c.slug}`, c.updated_at] as [string, string]),
    ...guides.map((g) => [`/guides/${g.slug}`, g.updated_at] as [string, string]),
    ...moods.map((m) => [`/comedy/${m.slug}`] as [string]), ...actors.map((a) => [`/actors/${a.slug}`] as [string])];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(([p, d]) => `<url><loc>${new URL(p, site)}</loc>${d ? `<lastmod>${d.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};

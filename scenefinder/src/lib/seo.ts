/** JSON-LD builders. Only properties we can stand behind are emitted (no ratings, no offers). */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');

export const breadcrumbLd = (site: string, items: { name: string; path: string }[]) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: new URL(it.path, site).toString() })),
});

export const movieLd = (site: string, m: any, cast: { name: string }[], genres: string[]) => ({
  '@context': 'https://schema.org', '@type': 'Movie',
  name: m.title, url: new URL(`/movies/${m.slug}`, site).toString(),
  datePublished: String(m.year),
  ...(m.synopsis ? { description: m.synopsis } : {}),
  ...(m.runtime_min ? { duration: `PT${m.runtime_min}M` } : {}),
  ...(m.mpa_rating ? { contentRating: m.mpa_rating } : {}),
  ...(m.director ? { director: m.director.split(', ').map((name: string) => ({ '@type': 'Person', name })) } : {}),
  ...(cast.length ? { actor: cast.map((c) => ({ '@type': 'Person', name: c.name })) } : {}),
  ...(genres.length ? { genre: genres } : {}),
  ...(m.poster_url ? { image: m.poster_url } : {}),
});

export const itemListLd = (site: string, name: string, movies: { slug: string; title: string }[]) => ({
  '@context': 'https://schema.org', '@type': 'ItemList', name,
  itemListElement: movies.map((m, i) => ({ '@type': 'ListItem', position: i + 1, name: m.title, url: new URL(`/movies/${m.slug}`, site).toString() })),
});

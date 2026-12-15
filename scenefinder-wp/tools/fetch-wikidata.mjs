/**
 * fetch-wikidata.mjs: builds the bulk movie catalogue from Wikidata (CC0 licence, commercial use allowed).
 * Titles and names use the English label, or Wikidata's language-neutral "mul" label when there is no English one
 * (many well-known films only have the latter). Animated features are included.
 * Takes US feature films that have an IMDb ID and an English Wikipedia article, ranks them by number of
 * Wikipedia language editions (a rough notability signal, NOT a quality rating) and keeps the top N.
 * Facts only: title, year, runtime, US rating, directors, cast (best-known names first), genres, IDs. No plots, posters or scores.
 *
 * Usage:  node fetch-wikidata.mjs [--limit=20000] [--from=1930] [--to=2026]
 * Output: ../plugin/scenefinder-core/data/movies-bulk.json.gz, JSON summary on stdout.
 */
import fs from 'fs'; import zlib from 'zlib'; import { fileURLToPath } from 'url';
const arg = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const LIMIT = +arg('limit', 20000), FROM = +arg('from', 1930), TO = +arg('to', 2026);
const out = fileURLToPath(new URL('../plugin/scenefinder-core/data/movies-bulk.json.gz', import.meta.url));
const cache = fileURLToPath(new URL('./.wd-cache', import.meta.url)); fs.mkdirSync(cache, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function sparql(q, key) {
  const f = `${cache}/${key}.json`; if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  for (let t = 0; t < 6; t++) {
    try {
      const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json', 'User-Agent': 'movie-catalogue-builder/1.0 (generic client)' }, body: 'query=' + encodeURIComponent(q) });
      if (r.ok) { const j = (await r.json()).results.bindings; fs.writeFileSync(f, JSON.stringify(j)); return j; }
    } catch (e) {}
    await sleep(4000 * (t + 1));
  }
  throw new Error('query failed: ' + key);
}
const id = u => u.split('/').pop();
const films = new Map();
const pool = async (items, n, fn) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); })); };
const years = Array.from({ length: TO - FROM + 1 }, (_, i) => FROM + i);
await pool(years, 4, async y => {
  const rows = await sparql(`SELECT ?f ?l ?imdb ?links (MIN(?d) AS ?date) (SAMPLE(?rt) AS ?runtime) (SAMPLE(?mpL) AS ?mpaa) WHERE {
    VALUES ?type { wd:Q11424 wd:Q202866 wd:Q29168811 } ?f wdt:P31 ?type; wdt:P495 wd:Q30; wdt:P345 ?imdb; wdt:P577 ?d; wikibase:sitelinks ?links.
    OPTIONAL { ?f rdfs:label ?le. FILTER(LANG(?le)="en") } OPTIONAL { ?f rdfs:label ?lm. FILTER(LANG(?lm)="mul") } BIND(COALESCE(?le, ?lm) AS ?l) FILTER(BOUND(?l))
    FILTER(?d >= "${y}-01-01T00:00:00Z"^^xsd:dateTime && ?d < "${y + 1}-01-01T00:00:00Z"^^xsd:dateTime)
    ?a schema:about ?f; schema:isPartOf <https://en.wikipedia.org/>.
    OPTIONAL { ?f wdt:P2047 ?rt } OPTIONAL { ?f wdt:P1657 ?mp. ?mp rdfs:label ?mpL. FILTER(LANG(?mpL)="en") }
  } GROUP BY ?f ?l ?imdb ?links`, 'z' + y);
  for (const r of rows) {
    const q = id(r.f.value); const prev = films.get(q);
    if (prev && prev.year <= y) continue;
    films.set(q, { q, title: r.l.value, imdb: r.imdb.value, links: +r.links.value, year: y, runtime: r.runtime ? Math.round(+r.runtime.value) : 0, rating: r.mpaa ? r.mpaa.value : '' });
  }
  await sleep(300);
});
let top = [...films.values()].filter(f => /^tt\d+$/.test(f.imdb) && !/^Q\d+$/.test(f.title) && !(f.runtime > 0 && f.runtime < 40)).sort((a, b) => b.links - a.links || a.q.localeCompare(b.q)).slice(0, Math.round(LIMIT * 1.03));
// byFame: order values by how many Wikipedia editions the person has (Wikidata rarely stores billing order).
const multi = async (prop, name, key, byFame = false) => {
  await pool(Array.from({ length: Math.ceil(top.length / 250) }, (_, k) => k * 250), 4, async i => {
    const part = top.slice(i, i + 250);
    const rows = await sparql(`SELECT ?f ?vL ?n ?sl WHERE { VALUES ?f { ${part.map(f => 'wd:' + f.q).join(' ')} } ?f p:${prop} ?s. ?s ps:${prop} ?v. OPTIONAL { ?v rdfs:label ?ve. FILTER(LANG(?ve)="en") } OPTIONAL { ?v rdfs:label ?vm. FILTER(LANG(?vm)="mul") } BIND(COALESCE(?ve, ?vm) AS ?vL) FILTER(BOUND(?vL)) OPTIONAL { ?s pq:P1545 ?n } ${byFame ? '?v wikibase:sitelinks ?sl.' : ''} }`, `m${key}${top.length}-${i}`);
    const by = {}; for (const r of rows) (by[id(r.f.value)] ||= []).push([r.vL.value, r.n ? parseInt(r.n.value, 10) || 999 : 999, r.sl ? +r.sl.value : 0]);
    for (const f of part) f[name] = [...new Map((by[f.q] || []).sort((a, b) => a[1] - b[1] || b[2] - a[2]).map(v => [v[0], 1])).keys()];
    await sleep(250);
  });
};
await multi('P57', 'directors', 'dir'); await multi('P161', 'cast', 'castf', true); await multi('P136', 'genres', 'gen');
const RATE = { 'G': 'G', 'PG': 'PG', 'PG-13': 'PG-13', 'R': 'R', 'NC-17': 'NC-17' };
top = top.filter(f => !f.genres.some(g => /pornograph|erotic|adult film/i.test(g))).slice(0, LIMIT);
const clean = top.map((f, i) => ({ q: f.q, imdb: f.imdb, title: f.title, year: f.year, runtime: f.runtime > 30 && f.runtime < 400 ? f.runtime : 0,
  rating: RATE[f.rating.replace(/^MPA+ rating:? ?/i, '').trim()] || '', directors: f.directors.slice(0, 3), cast: f.cast.slice(0, 6),
  genres: f.genres.map(g => g.replace(/ film$/i, '')).filter(g => g.length < 30).slice(0, 4), rank: i + 1 }));
fs.writeFileSync(out, zlib.gzipSync(JSON.stringify({ source: 'Wikidata (CC0)', fetched: new Date().toISOString().slice(0, 10), movies: clean })));
const pct = k => Math.round(100 * clean.filter(k).length / clean.length);
console.log(JSON.stringify({ candidates: films.size, kept: clean.length, kb: Math.round(fs.statSync(out).size / 1024), with_director_pct: pct(f => f.directors.length), with_cast_pct: pct(f => f.cast.length), with_runtime_pct: pct(f => f.runtime), with_rating_pct: pct(f => f.rating), with_genre_pct: pct(f => f.genres.length), min_links: clean.at(-1).links ?? null, years: [Math.min(...clean.map(f => f.year)), Math.max(...clean.map(f => f.year))] }));

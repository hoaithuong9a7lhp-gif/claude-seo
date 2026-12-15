#!/usr/bin/env node
/**
 * wiki-demand.mjs: ranks movies by English Wikipedia page views as a DEMAND PROXY.
 *
 * This is not Google search volume and not US-only: it counts human views of the film's en.wikipedia
 * article worldwide. Use it to decide which movie pages to write first, never as a traffic forecast.
 * Source: Wikimedia Pageviews API (CC0). Slow on purpose (about one request a second) to respect rate limits.
 *
 * Usage:  node wiki-demand.mjs [--top=1000] [--months=2026090100-2026113000]
 * Output: ../docs/movie-demand.csv, JSON summary on stdout. Re-running resumes from tools/.wd-cache/.
 */
import fs from 'fs'; import zlib from 'zlib'; import { fileURLToPath } from 'url';
const arg = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const TOP = +arg('top', 1000); const [FROM, TO] = arg('months', '2026090100-2026113000').split('-');
const p = f => fileURLToPath(new URL(f, import.meta.url));
const UA = { 'User-Agent': 'SceneFinderResearch/1.0 (movie demand research; low volume)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cacheF = p('./.wd-cache/demand.json'); fs.mkdirSync(p('./.wd-cache'), { recursive: true });
const cache = fs.existsSync(cacheF) ? JSON.parse(fs.readFileSync(cacheF, 'utf8')) : { titles: {}, views: {} };
const save = () => fs.writeFileSync(cacheF, JSON.stringify(cache));
async function get(url) {
  for (let t = 0; t < 6; t++) {
    try { const r = await fetch(url, { headers: UA }); if (r.ok) return r.json(); if (r.status === 404) return null; } catch (e) {}
    await sleep(5000 * (t + 1));
  }
  return undefined;
}
const bulk = JSON.parse(zlib.gunzipSync(fs.readFileSync(p('../plugin/scenefinder-core/data/movies-bulk.json.gz')))).movies;
const curated = JSON.parse(fs.readFileSync(p('../plugin/scenefinder-core/data/catalogue.json'), 'utf8')).movies;
const key = m => `${m.title.toLowerCase()}|${m.year}`;
const norm = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const isCur = m => curated.some(c => Math.abs(c.year - m.year) <= 1 && (norm(c.title) === norm(m.title) || norm(c.title).split(' ').slice(0, 2).join(' ') === norm(m.title)));
const cur = { has: () => false };
const pick = bulk.filter((m, i) => { m.cur = isCur(m); return i < TOP || m.cur; });
// Curated films missing from the bulk file: English Wikipedia titles given by hand.
const EXTRA = { 'Mrs. Doubtfire': 'Mrs. Doubtfire', 'Home Alone': 'Home Alone', 'Liar Liar': 'Liar Liar', 'Ace Ventura: Pet Detective': 'Ace Ventura: Pet Detective', 'The Mask': 'The Mask (1994 film)', 'Happy Gilmore': 'Happy Gilmore', 'The Waterboy': 'The Waterboy', 'Meet the Parents': 'Meet the Parents', 'Dodgeball: A True Underdog Story': 'DodgeBall: A True Underdog Story', 'Wedding Crashers': 'Wedding Crashers', 'Talladega Nights: The Ballad of Ricky Bobby': 'Talladega Nights: The Ballad of Ricky Bobby', 'Scary Movie': 'Scary Movie', 'Rush Hour': 'Rush Hour (1998 film)', 'The Nutty Professor': 'The Nutty Professor (1996 film)', 'Miss Congeniality': 'Miss Congeniality (film)' };
for (const c of curated) if (EXTRA[c.title] && !pick.some(m => m.cur && norm(m.title) === norm(c.title))) { const q = 'X-' + c.slug; cache.titles[q] = EXTRA[c.title]; pick.push({ q, title: c.title, year: c.year, genres: ['comedy'], imdb: '', cur: true }); }
// 1) Wikidata IDs -> English Wikipedia titles, 50 per call
const need = pick.filter(m => !(m.q in cache.titles) && !m.q.startsWith('X-'));
for (let i = 0; i < need.length; i += 50) {
  const j = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&props=sitelinks&sitefilter=enwiki&format=json&ids=${need.slice(i, i + 50).map(m => m.q).join('|')}`);
  if (!j) break;
  for (const [q, e] of Object.entries(j.entities || {})) cache.titles[q] = e.sitelinks?.enwiki?.title || '';
  save(); await sleep(1000);
}
// 2) monthly page views per article
let fetched = 0;
for (const m of pick) {
  const t = cache.titles[m.q]; if (!t || m.q in cache.views) continue;
  const j = await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(t.replace(/ /g, '_'))}/monthly/${FROM}/${TO}`);
  if (j === undefined) break;
  const v = (j?.items || []).map(x => x.views);
  cache.views[m.q] = v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
  if (++fetched % 25 === 0) save();
  await sleep(1100);
}
save();
const rows = pick.filter(m => m.q in cache.views).map(m => ({ ...m, views: cache.views[m.q], curated: m.cur })).sort((a, b) => b.views - a.views);
const csv = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
fs.mkdirSync(p('../docs'), { recursive: true });
fs.writeFileSync(p('../docs/movie-demand.csv'), 'rank,title,year,avg_monthly_enwiki_views,has_scene_page,genres,imdb\n' + rows.map((m, i) => [i + 1, m.title, m.year, m.views, m.curated ? 'yes' : 'no', (m.genres || []).slice(0, 3).join('|'), m.imdb].map(csv).join(',')).join('\n') + '\n');
console.log(JSON.stringify({ wanted: pick.length, with_views: rows.length, period: `${FROM}-${TO}`, complete: rows.length >= pick.length - 5 }));

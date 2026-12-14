#!/usr/bin/env node
/**
 * Harvest real US search queries from Google Autocomplete for every movie in the seed
 * catalogue plus a set of generic comedy / movie-finder seeds.
 *
 * Autocomplete returns queries people actually type; it does NOT return search volume
 * or difficulty. Use the output as a keyword universe, then validate demand in Google
 * Search Console / Keyword Planner.
 *
 * Usage: node scripts/keyword-harvest.mjs [--out docs/research/keywords/raw.json] [--limit N]
 * Output: JSON { generated_at, source, seeds, keywords:[{keyword, seed, pattern, movie}] }
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { movies } from './seed-data.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const OUT = arg('--out', 'docs/research/keywords/raw.json');
const LIMIT = Number(arg('--limit', '0'));

const MOVIE_PATTERNS = {
  where_to_watch: (t) => `where to watch ${t}`,
  is_on: (t) => `is ${t} on`,
  streaming: (t) => `${t} streaming`,
  movies_like: (t) => `movies like ${t}`,
  cast: (t) => `${t} cast`,
  who_plays: (t) => `who plays in ${t}`,
  scene: (t) => `${t} scene`,
  quotes: (t) => `${t} quotes`,
  song: (t) => `${t} song`,
  parents: (t) => `${t} parents guide`,
  bare: (t) => `${t} `,
};
const GENERIC = [
  'what movie is the scene where', 'what movie is this scene from', 'what movie is this from', 'what is the movie where',
  'find a movie by', 'find movie by scene', 'find movie by description', 'movie finder by', 'name that movie from', 'identify movie from',
  'funny movie clips', 'funny movie scenes', 'funniest movie scenes', 'saw a clip on facebook what movie',
  'best comedy movies', 'best comedy movies on', 'best comedy movies of the', 'funny movies to watch', 'funny movies to watch with', 'funny movies to watch when',
  'funny movies on', 'comedy movies on netflix', 'comedy movies on prime', 'comedy movies on hulu', 'comedy movies on max', 'comedy movies on disney plus', 'comedy movies on peacock', 'comedy movies on tubi', 'free comedy movies',
  'funny movies for', 'family comedy movies', 'comedy movies for family', 'comedy movies for date night', 'comedy movies for teens', 'comedy movies for kids',
  'undercover comedy movies', 'undercover cop comedy', 'movies where men dress as women', 'buddy cop comedy', 'buddy comedy movies', 'road trip comedy movies',
  'sports comedy movies', 'high school comedy movies', 'college comedy movies', 'wedding comedy movies', 'christmas comedy movies', 'stoner comedy movies', 'spoof movies like', 'parody movies',
  '2000s comedy movies', '90s comedy movies', '80s comedy movies', '2010s comedy movies', 'early 2000s comedy movies', 'classic comedy movies', 'black comedy movies 2000s', 'black comedy movies 90s',
  'jim carrey movies', 'adam sandler movies', 'will ferrell movies', 'wayans brothers movies', 'kevin hart movies', 'eddie murphy movies', 'ben stiller movies', 'melissa mccarthy movies', 'robin williams movies', 'martin lawrence movies', 'jonah hill movies', 'vince vaughn movies',
  'movies like', 'comedy movies like', 'funny movies like', 'what to watch tonight', 'what comedy should i watch', 'random movie generator', 'movie roulette', 'comedy movie quiz',
  'is it on netflix or', 'where can i watch', 'where to stream', 'where to watch movies',
];

async function suggest(q) {
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=en&gl=us&q=${encodeURIComponent(q)}`;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
      if (r.ok) return JSON.parse(Buffer.from(await r.arrayBuffer()).toString('latin1'))[1] ?? [];
    } catch {}
    await new Promise((s) => setTimeout(s, 1500 * (i + 1)));
  }
  return null;
}

let jobs = [];
for (const m of movies) for (const [pattern, f] of Object.entries(MOVIE_PATTERNS)) jobs.push({ seed: f(m.title.toLowerCase()), pattern, movie: m.title });
for (const g of GENERIC) jobs.push({ seed: g, pattern: 'generic', movie: null });
if (LIMIT) jobs = jobs.slice(0, LIMIT);

const seen = new Map(); let failed = 0;
for (const j of jobs) {
  const list = await suggest(j.seed);
  if (!list) { failed++; continue; }
  for (const k of list) { const key = k.trim().toLowerCase(); if (!seen.has(key)) seen.set(key, { keyword: key, ...j }); }
  await new Promise((s) => setTimeout(s, 120));
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), source: 'Google Autocomplete (hl=en, gl=us)', seeds: jobs.length, failed, keywords: [...seen.values()] }, null, 1));
console.log(JSON.stringify({ ok: failed === 0, seeds: jobs.length, failed, keywords: seen.size, out: OUT }));

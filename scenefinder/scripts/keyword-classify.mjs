#!/usr/bin/env node
/**
 * Classify harvested autocomplete queries (see keyword-harvest.mjs) into intent, target
 * page and a competition tier, and write a CSV + JSON summary.
 *
 * The competition tier is a QUALITATIVE estimate from a manual SERP sample taken on
 * 2026-12-14 (which kinds of sites rank for each query type). It is not a measured
 * keyword-difficulty score and there is no search-volume data in this file.
 *
 * Usage: node scripts/keyword-classify.mjs [--in docs/research/keywords/raw.json] [--out docs/research/keywords]
 * Output: keywords.csv, summary.json (also printed)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { movies } from './seed-data.mjs';
import { slugify } from './build-seed.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const IN = arg('--in', 'docs/research/keywords/raw.json');
const OUT = arg('--out', 'docs/research/keywords');
const { keywords } = JSON.parse(readFileSync(IN, 'utf8'));
const slugOf = new Map(movies.map((m) => [m.title, `/movies/${slugify(m.title)}-${m.year}`]));

const PIRACY = /\b(123movies|soap2day|fmovies|putlocker|dailymotion|download|torrent|full movie|free online|online free|watch free|for free|bilibili|reddit|youtube|archive)\b/;
const NON_US = /\b(hindi|bollywood|telugu|tamil|malayalam|kannada|korean|indian|south|hotstar|ott|vj|philippines|germany|nz|ireland|south africa|india|uk|canada|australia|in spanish|español|netflix (uk|canada|australia))\b/;
const UK_CA_AU = /\b(uk|canada|australia)\b/;
// Titles that are also everyday phrases: autocomplete mixes in unrelated queries.
const AMBIGUOUS = new Set(['Elf', 'Friday', 'Game Night', 'The Mask', 'Bad Boys', 'Big Daddy', 'Grown Ups', 'Home Alone', 'Rush Hour', 'Mean Girls', 'Superbad']);

// tier, intent, target, why — from the SERP sample (see docs/06-keyword-research.md §3)
const RULES = {
  where_to_watch: ['high', 'transactional', 'movie#watch', 'JustWatch, Netflix, Apple TV, FlixPatrol own the SERP; needs verified availability data'],
  is_on: ['high', 'transactional', 'movie#watch', 'Same SERP as where-to-watch; answer must be verified per provider'],
  streaming: ['high', 'transactional', 'movie#watch', 'Same SERP as where-to-watch'],
  movies_like: ['medium', 'informational', 'collection', 'Mid-size publishers and similarity sites rank (bestsimilar, readysteadycut, sportskeeda)'],
  cast: ['high', 'informational', 'movie#cast', 'IMDb, Wikipedia, Rotten Tomatoes + answer box; mostly zero-click'],
  who_plays: ['high', 'informational', 'movie#cast', 'Answered directly in the SERP; mostly zero-click'],
  scene: ['low-medium', 'informational', 'movie#scenes', 'Fragmented SERP: old news posts, meme sites, quote lists, even spam pages rank'],
  quotes: ['medium', 'informational', 'movie#scenes', 'Ranker, NME, IMDb quotes; list pages, beatable on specific quotes'],
  song: ['medium', 'informational', 'movie#scenes', 'Tunefind, IMDb soundtrack; per-scene song answers are thin'],
  parents: ['high', 'informational', 'movie#worth-watching', 'IMDb Parents Guide, Common Sense Media, Kids-In-Mind'],
  bare: ['high', 'navigational', 'movie', 'Head term: Wikipedia, IMDb, streaming services'],
};
function generic(k) {
  if (/(find|finder|identify|what movie is|what is the movie|name that movie|from (screenshot|clip|picture|image|video))/.test(k)) return ['medium', 'tool', '/search (finder)', 'Small dedicated tools rank (whatisthatmovie.com, findthismovie.com); needs a real indexable tool page'];
  if (/(generator|roulette|picker|wheel|quiz|trivia|what (comedy )?should i watch|what to watch tonight)/.test(k)) return ['medium-high', 'tool', '/roulette', 'Tool sites and big publishers; roulette page is currently noindex'];
  if (/\b(jim carrey|adam sandler|will ferrell|wayans|kevin hart|eddie murphy|ben stiller|melissa mccarthy|robin williams|martin lawrence|jonah hill|vince vaughn)\b/.test(k)) return ['very high', 'informational', 'actor', 'IMDb, Wikipedia, Rotten Tomatoes, knowledge panel'];
  if (/\b(netflix|prime|hulu|max|disney|peacock|tubi|paramount|apple tv|streaming|stream|free)\b/.test(k)) return ['very high', 'transactional', 'not yet', 'Big publishers refresh monthly; needs verified per-provider availability we do not have'];
  if (/(undercover|dress as women|dressed as woman|buddy cop|spy comedy|road trip|sports comedy|high school|college|wedding|stoner|spoof|parody|early 2000s|black comedy|dark comedy)/.test(k)) return ['medium', 'informational', 'guide', 'List sites (Ranker, WatchMojo, The Numbers, IMDb lists); niche enough for a focused guide'];
  if (/(movies like|funny movies like|comedy movies like)/.test(k)) return ['medium', 'informational', 'collection', 'Mid-size publishers rank'];
  if (/(to watch when|to watch with|for (date night|teens|kids|family|families|tweens|adults|\d+ year olds|senior)|family comedy)/.test(k)) return ['high', 'informational', 'guide / mood', 'Common Sense Media, IMDb lists, Vice, Time Out, AOL; long-tail modifiers are more open'];
  if (/(clips|scenes)/.test(k)) return ['medium', 'informational', 'guide', 'YouTube and Reddit dominate; text guides are secondary'];
  return ['very high', 'informational', 'guide', 'Head term: Rotten Tomatoes, IMDb, Ranker, major publishers'];
}

const rows = keywords.map((r) => {
  const k = r.keyword;
  let [tier, intent, target, why] = r.pattern === 'generic' ? generic(k) : RULES[r.pattern];
  let status = 'target', note = '';
  if (PIRACY.test(k)) { status = 'exclude'; note = 'piracy / free-full-movie / UGC intent — off-brand'; }
  else if (NON_US.test(k)) { status = UK_CA_AU.test(k) ? 'phase-2' : 'exclude'; note = UK_CA_AU.test(k) ? 'UK/CA/AU: needs per-country availability' : 'non-target market'; }
  else if (r.movie && !k.includes(r.movie.toLowerCase().replace(/^the /, ''))) { status = 'exclude'; note = 'autocomplete drift: not about this movie'; }
  else if (r.movie && AMBIGUOUS.has(r.movie) && !/(movie|cast|scene|quote|netflix|hulu|prime|watch|stream|film|\d{4})/.test(k)) { status = 'review'; note = 'title is also an everyday phrase'; }
  else if (/\b(2|3|sequel|part 2)\b/.test(k) && r.movie) { status = 'review'; note = 'sequel query: only answer with sourced facts'; }
  const url = r.movie ? slugOf.get(r.movie) + (target.includes('#') ? '#' + target.split('#')[1] : '') : target;
  const targetUrl = r.movie && target === 'collection' ? `/collections/movies-like-${slugify(r.movie)}` : url;
  // Priority: realistic chance for a new site x closeness to the Facebook funnel.
  const p = status !== 'target' ? '-' : tier === 'low-medium' ? 'P1' : tier === 'medium' ? 'P2' : tier === 'medium-high' ? 'P3' : tier === 'high' ? 'P3' : 'P4';
  return { keyword: k, movie: r.movie ?? '', type: r.pattern, intent, competition: tier, priority: p, status, target: targetUrl, why, note };
});

const cell = (v) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
const cols = ['keyword', 'movie', 'type', 'intent', 'competition', 'priority', 'status', 'target', 'why', 'note'];
const order = { P1: 0, P2: 1, P3: 2, P4: 3, '-': 4 };
rows.sort((a, b) => order[a.priority] - order[b.priority] || a.movie.localeCompare(b.movie) || a.keyword.localeCompare(b.keyword));
writeFileSync(`${OUT}/keywords.csv`, [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n');

const count = (f) => rows.reduce((o, r) => ((o[f(r)] = (o[f(r)] ?? 0) + 1), o), {});
const summary = { total: rows.length, by_status: count((r) => r.status), by_priority: count((r) => r.priority),
  by_type_targetable: count((r) => (r.status === 'target' ? r.type : '_skipped')), by_competition_targetable: count((r) => (r.status === 'target' ? r.competition : '_skipped')) };
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));

#!/usr/bin/env node
/**
 * Build db/seed.sql from scripts/seed-data.mjs.
 *
 * Usage: node scripts/build-seed.mjs
 * Output: db/seed.sql (idempotent: INSERT OR IGNORE, safe to re-run).
 * Validates the dataset first (duplicates, unknown tags, broken collection references)
 * and exits non-zero on any problem.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DATA_SOURCE, genres, movies, collections, providers, experiments, guides, extraSceneTitles } from './seed-data.mjs';

export const slugify = (str) =>
  str
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’.:,!?]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

export function validate() {
  const errors = [];
  const tagSlugs = new Set(genres.map((g) => g[1]));
  const seen = new Set();
  for (const mv of movies) {
    const slug = `${slugify(mv.title)}-${mv.year}`;
    if (seen.has(slug)) errors.push(`duplicate movie ${slug}`);
    seen.add(slug);
    for (const t of mv.tags) if (!tagSlugs.has(t)) errors.push(`${slug}: unknown tag ${t}`);
    if (!mv.synopsis || !mv.style) errors.push(`${slug}: missing editorial text`);
    if (!mv.tags.some((t) => genres.find((g) => g[1] === t && g[0] === 'mood'))) errors.push(`${slug}: no mood tag`);
  }
  const titles = new Set(movies.map((mv) => mv.title));
  for (const t of extraSceneTitles) if (!titles.has(t)) errors.push(`scenes: unknown movie "${t}"`);
  for (const mv of movies) {
    const sceneSlugs = new Set();
    for (const sc of mv.scenes) {
      const ss = slugify(sc.title);
      if (!ss || sceneSlugs.has(ss)) errors.push(`${mv.title}: duplicate or empty scene slug "${sc.title}"`);
      sceneSlugs.add(ss);
      for (const f of ['context', 'what', 'why', 'characters', 'keywords']) if (!sc[f] || !sc[f].trim()) errors.push(`${mv.title} / ${sc.title}: missing ${f}`);
      if (`${sc.context} ${sc.what} ${sc.why}`.split(/\s+/).length < 28) errors.push(`${mv.title} / ${sc.title}: scene too thin`);
    }
  }
  const cSlugs = new Set();
  for (const c of collections) {
    if (cSlugs.has(c.slug)) errors.push(`duplicate collection ${c.slug}`);
    cSlugs.add(c.slug);
    if (c.items.length < 6) errors.push(`collection ${c.slug}: fewer than 6 items`);
    if (new Set(c.items.map((i) => i[0])).size !== c.items.length) errors.push(`collection ${c.slug}: repeated movie`);
    if (c.source && c.items.some((i) => i[0] === c.source)) errors.push(`collection ${c.slug}: lists its own source movie`);
    if (c.source && c.slug !== `movies-like-${slugify(c.source)}`) errors.push(`collection ${c.slug}: slug does not match movie slug`);
    if (c.intro.length < 150) errors.push(`collection ${c.slug}: intro too thin`);
    for (const [title, note] of c.items) {
      if (!titles.has(title)) errors.push(`collection ${c.slug}: unknown movie "${title}"`);
      if (!note) errors.push(`collection ${c.slug}: "${title}" has no editorial note`);
    }
  }
  const collectionSlugs = new Set(collections.map((c) => c.slug));
  for (const g of guides) {
    if (g.description.length > 160) errors.push(`guide ${g.slug}: description over 160 chars`);
    const words = [g.intro, ...g.sections.flatMap((x) => x.paras), ...g.faq.flat()].join(' ').split(/\s+/).length;
    if (words < 700) errors.push(`guide ${g.slug}: too thin (${words} words)`);
    const referenced = [...g.sections.flatMap((x) => x.movies), ...g.sections.flatMap((x) => (x.table?.rows ?? []).map((r) => r[0]))];
    for (const t of referenced) if (!titles.has(t)) errors.push(`guide ${g.slug}: unknown movie "${t}"`);
    for (const c of g.collections) if (!collectionSlugs.has(c)) errors.push(`guide ${g.slug}: unknown collection ${c}`);
    // A "US rating" column must agree with the movie entry, so a guide cannot drift from the catalogue.
    for (const x of g.sections) {
      const col = x.table?.head.indexOf('US rating') ?? -1;
      if (col < 0) continue;
      for (const r of x.table.rows) { const mv = movies.find((m) => m.title === r[0]); if (mv && mv.rating !== r[col]) errors.push(`guide ${g.slug}: ${r[0]} rating ${r[col]} != ${mv.rating}`); }
      const yc = x.table.head.indexOf('Year');
      if (yc >= 0) for (const r of x.table.rows) { const mv = movies.find((m) => m.title === r[0]); if (mv && String(mv.year) !== r[yc]) errors.push(`guide ${g.slug}: ${r[0]} year ${r[yc]} != ${mv.year}`); }
    }
    if (new Set(guides.map((y) => y.cluster)).size !== guides.length) errors.push('guides: duplicate cluster key');
  }
  return errors;
}

export function buildSql() {
  const out = ['PRAGMA foreign_keys = ON;'];
  genres.forEach(([kind, slug, name, desc], i) => {
    out.push(`INSERT OR IGNORE INTO genres (slug,name,kind,description,sort_order) VALUES (${q(slug)},${q(name)},${q(kind)},${q(desc)},${i});`);
  });
  providers.forEach(([slug, name, home, tpl, amazon], i) => {
    out.push(`INSERT OR IGNORE INTO streaming_providers (slug,name,homepage_url,search_url_template,is_amazon,sort_order) VALUES (${q(slug)},${q(name)},${q(home)},${q(tpl)},${amazon},${i});`);
  });
  const movieRef = (title) => `(SELECT id FROM movies WHERE title=${q(title)})`;
  for (const mv of movies) {
    const slug = `${slugify(mv.title)}-${mv.year}`;
    const featured = mv.scenes.length ? 1 : 0;
    out.push(
      `INSERT OR IGNORE INTO movies (slug,title,year,runtime_min,mpa_rating,director,synopsis,comedy_style,good_for,heads_up,status,is_featured,data_source,is_demo) VALUES (${[
        slug, mv.title, mv.year, mv.runtime, mv.rating, mv.director, mv.synopsis, mv.style, mv.goodFor, mv.headsUp, 'published', featured, DATA_SOURCE, 1,
      ].map(q).join(',')});`,
    );
    const mid = `(SELECT id FROM movies WHERE slug=${q(slug)})`;
    for (const t of mv.tags) {
      out.push(`INSERT OR IGNORE INTO movie_genres (movie_id,genre_id) VALUES (${mid},(SELECT id FROM genres WHERE slug=${q(t)}));`);
    }
    mv.cast.forEach(([name, character], i) => {
      out.push(`INSERT OR IGNORE INTO actors (slug,name,data_source) VALUES (${q(slugify(name))},${q(name)},${q(DATA_SOURCE)});`);
      out.push(`INSERT OR IGNORE INTO movie_cast (movie_id,actor_id,character_name,billing_order) VALUES (${mid},(SELECT id FROM actors WHERE slug=${q(slugify(name))}),${q(character)},${i});`);
    });
    for (const sc of mv.scenes) {
      out.push(
        `INSERT OR IGNORE INTO scenes (slug,movie_id,title,context,what_happens,why_it_works,characters,keywords,has_spoilers,status,data_source) VALUES (${[
          slugify(sc.title),
        ].map(q)},${mid},${[sc.title, sc.context, sc.what, sc.why, sc.characters, sc.keywords, sc.spoilers, 'published', 'editorial'].map(q).join(',')});`,
      );
    }
  }
  for (const c of collections) {
    out.push(`INSERT OR IGNORE INTO movie_collections (slug,title,intro,status) VALUES (${q(c.slug)},${q(c.title)},${q(c.intro)},'published');`);
    c.items.forEach(([title, note], i) => {
      out.push(`INSERT OR IGNORE INTO collection_items (collection_id,movie_id,position,note) VALUES ((SELECT id FROM movie_collections WHERE slug=${q(c.slug)}),${movieRef(title)},${i + 1},${q(note)});`);
    });
  }
  for (const g of guides) {
    const body = { sections: g.sections, faq: g.faq.map(([q2, a2]) => ({ q: q2, a: a2 })), collections: g.collections };
    out.push(`INSERT OR IGNORE INTO guides (slug,cluster_key,title,description,target_keyword,intro,body_json,status,published_at) VALUES (${[g.slug, g.cluster, g.title, g.description, g.keyword, g.intro, JSON.stringify(body), 'published'].map(q).join(',')},datetime('now'));`);
    const spokes = new Set([...g.sections.flatMap((x) => x.movies), ...g.sections.flatMap((x) => (x.table?.rows ?? []).map((r) => r[0]))]);
    for (const t of spokes) out.push(`INSERT OR IGNORE INTO guide_movies (guide_id,movie_id) VALUES ((SELECT id FROM guides WHERE slug=${q(g.slug)}),${movieRef(t)});`);
  }
  for (const e of experiments) {
    out.push(`INSERT OR IGNORE INTO experiments (key,name,hypothesis,variants,primary_metric,status,started_at) VALUES (${q(e.key)},${q(e.name)},${q(e.hypothesis)},${q(JSON.stringify(e.variants))},${q(e.metric)},${q(e.status)},${e.status === 'running' ? "datetime('now')" : 'NULL'});`);
  }
  return out.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = validate();
  if (errors.length) {
    console.error(JSON.stringify({ ok: false, errors }, null, 2));
    process.exit(1);
  }
  const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'db', 'seed.sql');
  writeFileSync(target, buildSql());
  console.log(JSON.stringify({ ok: true, movies: movies.length, collections: collections.length, file: 'db/seed.sql' }));
}

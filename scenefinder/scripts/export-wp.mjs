#!/usr/bin/env node
/**
 * Export the SceneFinder catalogue to JSON for the WordPress plugin importer.
 *
 * Usage: node scripts/export-wp.mjs [output.json]
 * Default output: ../scenefinder-wp/plugin/scenefinder-core/data/catalogue.json
 * Prints a JSON summary. Validates the dataset first and exits non-zero on any problem.
 * All rows keep data_source 'seed:manual-unverified' (demo data, not checked against a licensed source).
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { DATA_SOURCE, genres, movies, collections, providers, guides } from './seed-data.mjs';
import { slugify, validate } from './build-seed.mjs';
import { legalPages } from '../src/data/legal.ts';

const errors = validate();
if (errors.length) { console.error(JSON.stringify({ ok: false, errors })); process.exit(1); }

const movieSlug = (t) => { const m = movies.find((x) => x.title === t); return `${slugify(m.title)}-${m.year}`; };
const out = {
  data_source: DATA_SOURCE,
  terms: genres.map(([kind, slug, name, description]) => ({ kind, slug, name, description })),
  providers: providers.map(([slug, name, home, search, amazon]) => ({ slug, name, home, search, amazon: !!amazon })),
  movies: movies.map((m) => ({
    slug: `${slugify(m.title)}-${m.year}`, title: m.title, year: m.year, runtime: m.runtime, rating: m.rating, director: m.director,
    cast: m.cast.map(([name, character]) => ({ name, character })), tags: m.tags,
    synopsis: m.synopsis, style: m.style, good_for: m.goodFor, heads_up: m.headsUp, featured: m.scenes.length > 0,
    scenes: m.scenes.map((s) => ({ slug: slugify(s.title), title: s.title, context: s.context, what: s.what, why: s.why, characters: s.characters, keywords: s.keywords, spoilers: !!s.spoilers })),
  })),
  collections: collections.map((c) => ({ slug: c.slug, title: c.title, intro: c.intro, items: c.items.map(([t, note]) => ({ movie: movieSlug(t), note })) })),
  guides: guides.map((g) => ({
    slug: g.slug, cluster: g.cluster, keyword: g.keyword, title: g.title, description: g.description, intro: g.intro,
    sections: g.sections.map((s) => ({ id: s.id, h2: s.h2, paras: s.paras, movies: s.movies.map(movieSlug), table: s.table ? { head: s.table.head, rows: s.table.rows.map((r) => ({ movie: movies.some((x) => x.title === r[0]) ? movieSlug(r[0]) : null, cells: r })) } : null })),
    faq: g.faq.map(([q, a]) => ({ q, a })), collections: g.collections,
  })),
  legal: Object.entries(legalPages('')).map(([slug, p]) => ({ slug, title: p.title, description: p.description, html: p.html })),
};
const target = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scenefinder-wp', 'plugin', 'scenefinder-core', 'data', 'catalogue.json'));
writeFileSync(target, JSON.stringify(out));
console.log(JSON.stringify({ ok: true, file: target, movies: out.movies.length, scenes: out.movies.reduce((n, m) => n + m.scenes.length, 0), collections: out.collections.length, guides: out.guides.length, legal: out.legal.length }));

#!/usr/bin/env node
/**
 * Build the standalone clickable prototype (prototype/index.html) from the real seed data.
 * Usage: node prototype/build.mjs   -> prints JSON {ok, file, bytes}
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { genres, movies, collections } from '../scripts/seed-data.mjs';
import { slugify } from '../scripts/build-seed.mjs';
const here = dirname(fileURLToPath(import.meta.url));
const data = {
  moods: genres.filter((g) => g[0] === 'mood').map(([, slug, name, desc]) => ({ slug, name, desc })),
  genres: Object.fromEntries(genres.filter((g) => g[0] === 'genre').map((g) => [g[1], g[2]])),
  movies: movies.map((m) => ({ ...m, slug: `${slugify(m.title)}-${m.year}` })),
  collections,
};
const html = readFileSync(join(here, 'template.html'), 'utf8').replace('__DATA__', () => JSON.stringify(data).replace(/</g, '\\u003c'));
writeFileSync(join(here, 'index.html'), html);
console.log(JSON.stringify({ ok: true, file: 'prototype/index.html', bytes: html.length }));

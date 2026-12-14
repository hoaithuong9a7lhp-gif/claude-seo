// Unit tests for the pure business logic. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { withTag, isValidTag, searchUrl } from '../src/lib/links.ts';
import { pickVariant } from '../src/lib/variant.ts';
import { findMovies } from '../src/lib/finder.ts';
import { similarTo } from '../src/lib/similar.ts';
import { validate, buildSql, slugify } from '../scripts/build-seed.mjs';
import { movies } from '../scripts/seed-data.mjs';

test('affiliate tag is only added to Amazon hosts and only when valid', () => {
  assert.equal(withTag('https://www.amazon.com/s?k=x', 'page001-20'), 'https://www.amazon.com/s?k=x&tag=page001-20');
  assert.equal(withTag('https://www.netflix.com/search?q=x', 'page001-20'), 'https://www.netflix.com/search?q=x');
  assert.equal(withTag('https://evil-amazon.com/x', 'page001-20'), 'https://evil-amazon.com/x');
  assert.equal(withTag('https://www.amazon.com/dp/B000', null), 'https://www.amazon.com/dp/B000');
  assert.equal(withTag('https://www.amazon.com/dp/B000', '"><script>'), 'https://www.amazon.com/dp/B000');
  assert.ok(isValidTag('scenefinder-p001-20'));
  assert.ok(!isValidTag('no-suffix'));
});

test('search URL encodes the title', () => {
  assert.equal(searchUrl('https://www.amazon.com/s?k={q}&i=instant-video', "We're the Millers", 2013), "https://www.amazon.com/s?k=We're+the+Millers+2013&i=instant-video");
});

test('variant assignment is deterministic and roughly balanced', () => {
  assert.equal(pickVariant('abc', 'cta_text', ['a', 'b']), pickVariant('abc', 'cta_text', ['a', 'b']));
  let a = 0;
  for (let i = 0; i < 4000; i++) if (pickVariant(`v${i}`, 'cta_text', ['a', 'b']) === 'a') a++;
  assert.ok(a > 1800 && a < 2200, `split was ${a}/4000`);
});

const catalogue = movies.map((m, i) => ({
  id: i + 1, title: m.title, year: m.year, director: m.director, synopsis: m.synopsis, slug: slugify(m.title),
  cast: m.cast.map((c) => c[0]), characters: m.cast.map((c) => c[1]),
  tags: m.tags.filter((t) => !t.includes('comedy') || t === 'comedy'), moods: m.tags.filter((t) => t.endsWith('-comedy') || ['laugh-out-loud', 'dark-humor', 'feel-good'].includes(t)),
  scenes: m.scenes.map((s) => ({ slug: slugify(s.title), title: s.title, keywords: s.keywords, what_happens: s.what, context: s.context })),
}));

test('scene finder: brief example resolves to White Chicks first', () => {
  const hits = findMovies('Two FBI agents dress up as women and attend a party', catalogue);
  assert.equal(hits[0].movie.title, 'White Chicks');
  assert.notEqual(hits[0].confidence, 'weak');
});

test('scene finder: scene descriptions, titles and actors', () => {
  assert.equal(findMovies('big guy sings a thousand miles in the car', catalogue)[0].movie.title, 'White Chicks');
  assert.equal(findMovies('lawyer fights a blue pen', catalogue)[0].movie.title, 'Liar Liar');
  assert.equal(findMovies('mean girls', catalogue)[0].confidence, 'strong');
  assert.ok(findMovies('Jim Carrey', catalogue).length >= 4);
  assert.deepEqual(findMovies('quantum physics documentary', catalogue), []);
  assert.deepEqual(findMovies('   ', catalogue), []);
});

test('similar movies: excludes self and explains itself', () => {
  const wc = catalogue.find((m) => m.title === 'White Chicks');
  const sim = similarTo(wc, catalogue, 6);
  assert.ok(sim.length >= 4);
  assert.ok(!sim.some((r) => r.movie.id === wc.id));
  assert.ok(sim.every((r) => r.reasons.length > 0));
  assert.ok(sim.some((r) => ['Scary Movie', '21 Jump Street', 'Miss Congeniality'].includes(r.movie.title)));
});

test('seed data validates and contains no availability, prices or ratings', () => {
  assert.deepEqual(validate(), []);
  const sql = buildSql();
  assert.ok(!/INSERT[^;]*streaming_availability/.test(sql));
  assert.ok(!/INSERT[^;]*(revenue_reports|conversion_events)/.test(sql));
  assert.ok(movies.length >= 30 && movies.length <= 50);
});

test('scene finder: names the matching scene and stays honest', () => {
  const cases = [
    ['big guy sings a thousand miles in the car', 'White Chicks', 'latrell-sings-a-thousand-miles'],
    ['kid slaps aftershave on his face and screams', 'Home Alone', 'the-aftershave'],
    ['man eats spaghetti with maple syrup', 'Elf', 'spaghetti-and-syrup'],
    ['naked man jumps out of the car trunk with a crowbar', 'The Hangover', 'mr-chow-in-the-trunk'],
    ['two guys in orange and blue tuxedos', 'Dumb and Dumber', 'the-tuxedos'],
    ['girl asks what day it is october 3rd', 'Mean Girls', 'october-3rd'],
    ['boyfriend has a no ragrets tattoo', "We're the Millers", 'no-ragrets'],
  ];
  for (const [q, title, scene] of cases) {
    const top = findMovies(q, catalogue)[0];
    assert.equal(top?.movie.title, title, q);
    assert.equal(top.scene?.slug, scene, q);
  }
  assert.equal(findMovies('mean girls', catalogue)[0].scene, null, 'a bare title should not pick a scene');
  assert.deepEqual(findMovies('quantum physics documentary', catalogue), []);
});

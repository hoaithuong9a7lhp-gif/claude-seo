#!/usr/bin/env node
/**
 * make-ai-covers.mjs: turns AI-generated key art into movie covers (600x900 webp) and share cards (1200x630 jpg).
 *
 * The art must be text-free and show invented people only (no actor likeness, no copied poster).
 * The title and year are added here, so they are always spelled correctly.
 *
 * Usage:  node make-ai-covers.mjs --raw <dir>   [--only slug,slug]
 *   <dir> holds one image per movie, named <n>.png where n is the movie's position in data/catalogue.json
 *   (0-based), or <slug>.png. Movies without an image are skipped and keep their current cover.
 * Output: JSON summary on stdout.
 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const here = path.dirname(fileURLToPath(import.meta.url)); const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); const sharp = require('sharp');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const raw = arg('--raw'); const only = arg('--only') ? arg('--only').split(',') : null;
if (!raw || !fs.existsSync(raw)) { console.error('Usage: node make-ai-covers.mjs --raw <dir> [--only slug,slug]'); process.exit(1); }
const core = path.join(here, '../plugin/scenefinder-core');
const movies = JSON.parse(fs.readFileSync(core + '/data/catalogue.json', 'utf8')).movies;
const b64 = f => fs.readFileSync(f).toString('base64');
const font = (n, f) => `@font-face{font-family:${n};src:url(data:font/woff2;base64,${b64(path.join(here, 'node_modules/@fontsource', f))})}`;
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const css = `${font('Anton', 'anton/files/anton-latin-400-normal.woff2')}${font('Inter', 'inter/files/inter-latin-800-normal.woff2')}
*{margin:0;box-sizing:border-box}body{background:#000}
.p{position:relative;width:600px;height:900px;overflow:hidden;background:#000 var(--art) center top/cover;color:#fff;text-align:center}
.p .g{position:absolute;inset:auto 0 0 0;height:440px;background:linear-gradient(180deg,transparent,rgba(0,0,0,.82) 55%,rgba(0,0,0,.96))}
.p .t{position:absolute;left:28px;right:28px;bottom:88px;font:400 var(--fs)/.98 Anton;text-transform:uppercase;text-shadow:0 5px 0 rgba(0,0,0,.6);text-wrap:balance}
.p .y{position:absolute;left:50%;bottom:40px;transform:translateX(-50%);font:800 20px Inter;letter-spacing:.3em;background:#ffcf40;color:#000;padding:6px 14px 6px 20px;border-radius:99px}
.o{position:relative;width:1200px;height:630px;overflow:hidden;color:#fff;background:#07070a}
.o .bg{position:absolute;inset:-40px;background:var(--art) center 25%/cover;filter:blur(28px) brightness(.45) saturate(1.2)}
.o .a{position:absolute;left:60px;top:45px;width:360px;height:540px;border-radius:18px;background:var(--art) center top/cover;box-shadow:0 30px 80px rgba(0,0,0,.7)}
.o .c{position:absolute;left:470px;right:60px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
.o h1{font:400 var(--fo)/1 Anton;text-transform:uppercase;text-wrap:balance}
.o p{font:800 30px Inter;margin-top:22px;color:rgba(255,255,255,.92)}
.o .b{margin-top:34px;display:flex;gap:12px;align-items:center;font:800 26px Inter}.o .b i{width:16px;height:16px;border-radius:50%;background:#d7263d}`;
const short = t => t.split(':')[0].trim();
const size = (t, big, small) => { const n = t.length; return n <= 9 ? big : n <= 14 ? Math.round(big * .84) : n <= 20 ? Math.round(big * .7) : small; };

const br = await chromium.launch(); const pg = await br.newPage({ viewport: { width: 1200, height: 900 } });
const done = [], skipped = []; let bytes = 0;
for (const [i, m] of movies.entries()) {
  if (only && !only.includes(m.slug)) continue;
  const src = [`${raw}/${m.slug}.png`, `${raw}/${i}.png`].find(f => fs.existsSync(f));
  if (!src) { skipped.push(m.slug); continue; }
  const art = `url(data:image/jpeg;base64,${(await sharp(src).resize(900).jpeg({ quality: 90 }).toBuffer()).toString('base64')})`;
  const t = short(m.title);
  await pg.setContent(`<style>${css}</style><div class="p" style="--art:${art};--fs:${size(t, 118, 74)}px"><div class="g"></div><div class="t">${esc(t)}</div><div class="y">${m.year}</div></div>
<div class="o" style="--art:${art};--fo:${size(t, 110, 72)}px"><div class="bg"></div><div class="a"></div><div class="c"><h1>${esc(t)}</h1><p>Where to watch · Scenes explained</p><div class="b"><i></i>SceneFinder</div></div></div>`);
  await pg.evaluate(() => document.fonts.ready);
  let f = `${core}/assets/posters/${m.slug}.webp`;
  await sharp(await (await pg.$('.p')).screenshot()).webp({ quality: 82 }).toFile(f); bytes += fs.statSync(f).size;
  f = `${core}/assets/og/${m.slug}.jpg`;
  await sharp(await (await pg.$('.o')).screenshot()).jpeg({ quality: 84, mozjpeg: true }).toFile(f); bytes += fs.statSync(f).size;
  done.push(m.slug);
}
// Site-wide share image: a wall of the covers behind the tagline.
if (!only) {
  const imgs = movies.slice(0, 16).map(m => `<img src="data:image/webp;base64,${b64(`${core}/assets/posters/${m.slug}.webp`)}">`).join('');
  await pg.setContent(`<style>${css}.w{position:relative;width:1200px;height:630px;overflow:hidden;background:#07070a;color:#fff;font-family:Inter}.w .g{position:absolute;inset:-60px -40px;display:grid;grid-template-columns:repeat(8,1fr);gap:14px;transform:rotate(-7deg) scale(1.12);opacity:.55}.w img{width:100%;border-radius:10px;display:block}.w .sh{position:absolute;inset:0;background:radial-gradient(70% 90% at 50% 50%,rgba(7,7,10,.74),rgba(7,7,10,.93))}.w .c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}.w h1{font:400 118px/1 Anton;text-transform:uppercase}.w h1 b{color:#ff3b52;font-weight:400}.w p{font:800 30px Inter;margin-top:22px;color:rgba(255,255,255,.9)}.w .b{margin-top:34px;display:flex;gap:14px;align-items:center;font:800 28px Inter}.w .b i{width:16px;height:16px;border-radius:50%;background:#d7263d}</style><div class="w"><div class="g">${imgs}</div><div class="sh"></div><div class="c"><h1>Saw a scene?<br><b>Find the movie.</b></h1><p>Describe the scene. Get the title and where to watch.</p><div class="b"><i></i>SceneFinder</div></div></div>`);
  await pg.evaluate(() => document.fonts.ready);
  await sharp(await (await pg.$('.w')).screenshot()).jpeg({ quality: 84, mozjpeg: true }).toFile(`${core}/assets/og/default.jpg`);
}
await br.close();
console.log(JSON.stringify({ rendered: done.length, skipped, total_kb: Math.round(bytes / 1024) }));

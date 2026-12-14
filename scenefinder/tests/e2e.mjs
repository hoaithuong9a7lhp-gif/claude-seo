#!/usr/bin/env node
/**
 * End-to-end flow test (Playwright). Requires a running server with a freshly seeded DB.
 * Usage: BASE=http://localhost:4321 ADMIN=admin:change-me-locally node tests/e2e.mjs [screenshotDir]
 * Output: JSON {ok, checks:[{name, pass, detail}]}; exit code 1 on any failure.
 */
import { createRequire } from 'node:module';
// Resolved through require so a globally installed Playwright (CI images) also works.
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:4321';
const AUTH = 'Basic ' + Buffer.from(process.env.ADMIN || 'admin:change-me-locally').toString('base64');
const shots = process.argv[2];
const checks = [];
const check = (name, pass, detail = '') => checks.push({ name, pass: !!pass, detail: String(detail).slice(0, 200) });

const admin = async (path, form) => {
  const res = await fetch(BASE + path, { method: form ? 'POST' : 'GET', redirect: 'manual',
    headers: { authorization: AUTH, origin: BASE, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form) : undefined });
  return { status: res.status, location: decodeURIComponent(res.headers.get('location') || ''), text: form ? '' : await res.text() };
};
const idOf = (html, label) => new RegExp(`<option value="(\\d+)"[^>]*>\\s*${label}`).exec(html)?.[1];

// ---------- admin: page -> tracking id -> video -> export ----------
check('admin requires auth', (await fetch(BASE + '/admin')).status === 401);
const csrf = await fetch(BASE + '/admin/facebook', { method: 'POST', headers: { authorization: AUTH, origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'action=add_page' });
check('cross-origin admin POST rejected', csrf.status === 403, csrf.status);
const run = Date.now().toString(36).slice(-5);
const PAGE = `e2e${run}`, TAG = `sf-${run}-20`, VIDEO = `video${run}`;
let r = await admin('/admin/facebook', { action: 'add_page', code: PAGE, name: 'E2E test page', monetization_status: 'not_eligible', primary_country: 'US' });
check('add facebook page', r.location.includes('ok='), r.location);
let html = (await admin('/admin/affiliate')).text;
r = await admin('/admin/affiliate', { action: 'add_tag', tracking_id: 'not a tag' });
check('invalid tracking id rejected', r.location.includes('err='), r.location);
r = await admin('/admin/affiliate', { action: 'add_tag', tracking_id: TAG, facebook_page_id: idOf(html, PAGE) });
check('add tracking id for page', r.location.includes('ok='), r.location);
r = await admin('/admin/affiliate', { action: 'add_link', product_type: 'dvd', label: 'x', destination_url: 'https://bit.ly/abc' });
check('non-amazon / shortened link rejected', r.location.includes('err='), r.location);
html = (await admin('/admin/facebook')).text;
r = await admin('/admin/facebook', { action: 'add_video', facebook_page_id: idOf(html, PAGE), code: VIDEO, movie_id: idOf(html, 'White Chicks'), content_category: 'comedy-scene', target_country: 'US' });
check('map video to movie', r.location.includes('ok='), r.location);
let csv = (await admin('/admin/facebook?format=csv')).text;
check('pending video is NOT exported', !csv.includes(VIDEO));
html = (await admin('/admin/facebook')).text;
const vid = new RegExp(`<td[^>]*>${VIDEO}</td>[\\s\\S]*?name="id" value="(\\d+)"`).exec(html)?.[1];
r = await admin('/admin/facebook', { action: 'review', id: vid, review_status: 'approved' });
csv = (await admin('/admin/facebook?format=csv')).text;
const landing = csv.split('\n').find((l) => l.includes(VIDEO))?.split(',').pop();
check('approved video exported with UTM url', landing?.includes(`/movies/white-chicks-2004?utm_source=facebook&utm_medium=organic_social&utm_campaign=${PAGE}&utm_content=${VIDEO}`), landing);

// ---------- visitor: Facebook in-app browser on a phone ----------
const browser = await chromium.launch();
const FB_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0;FBDV/iPhone15,2]';
const ctx = await browser.newContext({ ...devices['iPhone 14'], userAgent: FB_UA, colorScheme: 'dark' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await ctx.route(/amazon\.com|netflix\.com|apple\.com|youtube\.com|tubitv\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>external</title>' }));
const path = new URL(landing, BASE).pathname + new URL(landing, BASE).search;
const t0 = Date.now();
await page.goto(BASE + path, { waitUntil: 'load' });
check('landing loads', (await page.locator('h1').innerText()).includes('White Chicks'), `${Date.now() - t0}ms`);
check('"found it" eyebrow shown for social traffic', await page.getByText('Found the movie you were looking for').isVisible());
const vp = page.viewportSize();
const box = await page.locator('#watch').boundingBox();
check('where-to-watch block starts in first screen', box && box.y < vp.height, `y=${Math.round(box?.y)} viewport=${vp.height}`);
const cta = page.locator('#watch a[data-amz]').first();
const ctaBox = await cta.boundingBox();
check('primary CTA visible without scrolling', ctaBox && ctaBox.y + ctaBox.height <= vp.height, `bottom=${Math.round(ctaBox.y + ctaBox.height)}`);
check('tap target >= 44px', ctaBox.height >= 44, ctaBox.height);
const href = await cta.getAttribute('href');
check('amazon link is direct and carries the page tracking id', href.startsWith('https://www.amazon.com/') && href.includes(`tag=${TAG}`), href);
check('rel=sponsored nofollow', (await cta.getAttribute('rel')).includes('sponsored') && (await cta.getAttribute('rel')).includes('nofollow'));
check('"(paid link)" label visible', await page.locator('#watch [data-paid-note]').first().isVisible());
check('Amazon Associate disclosure visible', await page.getByText('As an Amazon Associate I earn from qualifying purchases.').first().isVisible());
check('no availability claim without verified data', await page.getByText("haven't verified where").isVisible());
check('no price shown', !/\$\d/.test(await page.locator('#watch').innerText()));
check('no horizontal overflow (mobile)', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
check('sticky CTA present on mobile', await page.getByRole('link', { name: 'Where to watch' }).last().isVisible());
if (shots) await page.screenshot({ path: `${shots}/movie-mobile-dark.png` });
await page.locator('[data-save]').last().click();
check('watchlist saves without login', (await page.evaluate(() => JSON.parse(localStorage.getItem('sf_watchlist'))[0].slug)) === 'white-chicks-2004');
await page.mouse.wheel(0, 20000); await page.waitForTimeout(400);
const [popup] = await Promise.all([ctx.waitForEvent('page'), cta.click()]);
await popup.close();
// internal navigation keeps attribution
await page.goto(BASE + '/movies/step-brothers-2008', { waitUntil: 'load' });
const href2 = await page.locator('#watch a[data-amz]').first().getAttribute('href');
check('tracking id carried to next movie page', href2.includes(`tag=${TAG}`), href2);
check('carried tag also shows paid-link label', await page.locator('#watch [data-paid-note]').first().isVisible());
await page.goto(BASE + '/watchlist', { waitUntil: 'load' });
check('watchlist page lists saved movie', await page.getByRole('link', { name: 'White Chicks (2004)' }).isVisible());
await page.goto(BASE + '/search?q=' + encodeURIComponent('big guy sings a thousand miles in the car'), { waitUntil: 'load' });
check('scene search finds movie', (await page.locator('main li a').first().innerText()).includes('White Chicks'));
await page.waitForTimeout(600);
check('no browser console errors', errors.length === 0, errors.join(' | '));

// light theme + desktop + no-JS
const light = await browser.newContext({ ...devices['iPhone 14'], colorScheme: 'light' });
const lp = await light.newPage();
await lp.goto(BASE + '/movies/white-chicks-2004', { waitUntil: 'load' });
check('light theme applies', (await lp.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)) === 'rgb(250, 249, 246)');
check('no tag => plain link, no paid label', !(await lp.locator('#watch a[data-amz]').first().getAttribute('href')).includes('tag=') && !(await lp.locator('#watch [data-paid-note]').first().isVisible()));
if (shots) await lp.screenshot({ path: `${shots}/movie-mobile-light.png` });
await lp.goto(BASE + '/', { waitUntil: 'load' });
if (shots) await lp.screenshot({ path: `${shots}/home-mobile-light.png` });
const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
const dp = await desk.newPage();
await dp.goto(BASE + '/movies/white-chicks-2004', { waitUntil: 'load' });
check('no horizontal overflow (desktop)', await dp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
if (shots) await dp.screenshot({ path: `${shots}/movie-desktop-dark.png`, fullPage: true });
for (const w of [320, 768]) {
  await dp.setViewportSize({ width: w, height: 800 });
  for (const p of ['/', '/movies/anchorman-the-legend-of-ron-burgundy-2004', '/collections/best-2000s-comedy-movies', '/search?q=jim+carrey']) {
    await dp.goto(BASE + p, { waitUntil: 'load' });
    check(`no overflow ${w}px ${p}`, await dp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
}
const nojs = await browser.newContext({ ...devices['iPhone 14'], javaScriptEnabled: false });
const np = await nojs.newPage();
await np.goto(BASE + '/movies/white-chicks-2004');
check('movie page fully readable without JavaScript', (await np.locator('#watch a[data-amz]').count()) === 1 && (await np.getByText('The set-up.').first().isVisible()));
await browser.close();

// ---------- tracking landed in the database ----------
await new Promise((r) => setTimeout(r, 500));
const fb = (await admin('/admin/facebook')).text;
const row = new RegExp(`<td[^>]*>${VIDEO}</td>\\s*<td[^>]*>[^<]*</td>\\s*<td[^>]*>[^<]*</td>\\s*<td[^>]*>(\\d+)</td>\\s*<td[^>]*>(\\d+)</td>`).exec(fb);
check('video row shows 1 session and 1 outbound click', row && row[1] === '1' && row[2] === '1', row ? `sessions=${row[1]} outbound=${row[2]}` : 'row not found');
const aff = (await admin('/admin/affiliate')).text;
check('affiliate click attributed to page tracking id', new RegExp(`<code[^>]*>${TAG}</code>[\\s\\S]*?<td[^>]*>yes</td>\\s*<td[^>]*>1</td>`).test(aff));
const ov = (await admin('/admin?days=7')).text;
check('overview shows campaign row', ov.includes(PAGE));
check('north star refuses to invent a number', ov.includes('No data yet') || /\$/.test(ov));
r = await admin('/admin/revenue', { action: 'add_revenue', period_start: '2026-12-10', period_end: '2026-12-01', source: 'amazon', stage: 'confirmed', amount_usd: '5', data_source: 'x' });
check('revenue with end before start rejected', r.location.includes('err='), r.location);
const ev = await fetch(BASE + '/api/event', { method: 'POST', headers: { origin: BASE, 'user-agent': 'Mozilla/5.0 test', 'content-type': 'text/plain' }, body: JSON.stringify({ event: 'drop_table', path: '/' }) });
check('event API ignores unknown events', ev.status === 204);

const failed = checks.filter((c) => !c.pass);
console.log(JSON.stringify({ ok: failed.length === 0, passed: checks.length - failed.length, failed: failed.length, checks: failed.length ? checks : undefined, total: checks.length }, null, 1));
process.exit(failed.length ? 1 : 0);

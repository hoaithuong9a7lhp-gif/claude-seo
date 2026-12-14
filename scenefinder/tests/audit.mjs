#!/usr/bin/env node
/**
 * Lab performance + accessibility audit (Playwright + axe-core).
 * Usage: BASE=http://localhost:4322 node tests/audit.mjs
 * Emulates a mid-range phone: 4x CPU slowdown, ~1.6 Mbps / 150 ms RTT ("slow 4G").
 * Output: JSON per page {lcp_ms, cls, transfer_kb, requests, js_kb, axe_violations}.
 * These are LAB numbers on localhost; field Core Web Vitals (incl. INP) must be read from real traffic.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const axeSource = require('axe-core').source;
const BASE = process.env.BASE || 'http://localhost:4322';
const pages = ['/movies/white-chicks-2004?utm_source=facebook&utm_campaign=page001', '/', '/collections/best-2000s-comedy-movies', '/search?q=jim+carrey', '/comedy/laugh-out-loud', '/guides/undercover-comedy-movies', '/find', '/find?q=big+guy+sings+in+the+car', '/guides/r-rated-comedy-movies'];
const browser = await chromium.launch();
const out = [];
for (const scheme of ['dark', 'light']) {
  for (const path of pages) {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: scheme });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0, js = 0, requests = 0;
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; requests++; });
    const types = new Map();
    cdp.on('Network.responseReceived', (e) => types.set(e.requestId, e.type));
    cdp.on('Network.loadingFinished', (e) => { if (types.get(e.requestId) === 'Script') js += e.encodedDataLength; });
    await page.addInitScript(() => {
      window.__lcp = 0; window.__cls = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await page.mouse.wheel(0, 3000); await page.waitForTimeout(500);
    const m = await page.evaluate(() => ({ lcp: Math.round(window.__lcp), cls: +window.__cls.toFixed(4) }));
    await page.addScriptTag({ content: axeSource });
    const axe = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0].target.join(' ')}`));
    out.push({ path: path.split('?')[0], scheme, lcp_ms: m.lcp, cls: m.cls, transfer_kb: +(bytes / 1024).toFixed(1), js_kb: +(js / 1024).toFixed(1), requests, axe_violations: axe });
    await ctx.close();
  }
}
await browser.close();
const ok = out.every((r) => r.lcp_ms <= 2500 && r.cls <= 0.1 && r.axe_violations.length === 0);
console.log(JSON.stringify({ ok, budget: { lcp_ms: 2500, cls: 0.1 }, results: out }, null, 1));
process.exit(ok ? 0 : 1);

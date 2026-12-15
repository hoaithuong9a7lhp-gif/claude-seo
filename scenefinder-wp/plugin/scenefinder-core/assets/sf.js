/* SceneFinder client script. Every page is readable without it; it adds click counters,
   the device-local watchlist, the light/dark toggle and per-campaign Amazon tracking IDs. */
(function () {
  var d = document, root = d.documentElement, ss = sessionStorage, ls = localStorage, cfg = window.sfData || {};
  function safe(fn) { try { return fn(); } catch (e) { return null; } }

  // --- campaign attribution, kept for the visit so internal navigation keeps the UTM ---
  var q = new URLSearchParams(location.search), utm = {};
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(function (k) { if (q.get(k)) utm[k] = q.get(k).slice(0, 80); });
  if (Object.keys(utm).length) safe(function () { ss.setItem('sf_utm', JSON.stringify(utm)); });
  else utm = safe(function () { return JSON.parse(ss.getItem('sf_utm') || '{}'); }) || {};
  if (utm.utm_source) d.querySelectorAll('[data-sf-social]').forEach(function (n) { n.hidden = false; });

  // --- Amazon tracking ID: links stay direct amazon.com links, only ?tag= changes. Never opens anything by itself. ---
  var TAG = /^[a-z0-9][a-z0-9-]{1,60}-2\d$/i;
  var tag = (cfg.tags && utm.utm_campaign && cfg.tags[utm.utm_campaign]) || cfg.tag || '';
  if (tag && TAG.test(tag) && tag !== cfg.tag) {
    d.querySelectorAll('a[data-amz]').forEach(function (a) {
      safe(function () { var u = new URL(a.href); u.searchParams.set('tag', tag); a.href = u.toString(); a.rel = 'sponsored nofollow noopener'; a.dataset.ev = 'affiliate_click'; });
    });
    // a tagged link always carries its "(paid link)" label and the disclosure
    d.querySelectorAll('[data-paid-note]').forEach(function (n) { n.hidden = false; });
  }
  d.querySelectorAll('a[data-amz]').forEach(function (a) { if (/[?&]tag=/.test(a.href)) a.dataset.tag = safe(function () { return new URL(a.href).searchParams.get('tag'); }) || ''; });

  function send(event, extra) {
    if (!cfg.api) return;
    var json = JSON.stringify(Object.assign({ event: event, path: location.pathname }, utm, extra || {}));
    if (!(navigator.sendBeacon && navigator.sendBeacon(cfg.api, json)))
      safe(function () { fetch(cfg.api, { method: 'POST', body: json, keepalive: true, headers: { 'content-type': 'text/plain' } }); });
  }
  if (cfg.pageviews) send('pageview');
  var sr = d.querySelector('[data-sf-search]');
  if (sr) send('search', { label: sr.dataset.sfSearch });
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-ev]');
    if (a) send(a.dataset.ev, { label: a.dataset.label || null, tag: a.dataset.tag || null });
  }, true);

  // --- watchlist (this device only) ---
  function list() { return safe(function () { return JSON.parse(ls.getItem('sf_watchlist') || '[]'); }) || []; }
  function esc(s) { var n = d.createElement('span'); n.textContent = s; return n.innerHTML; }
  function paint() {
    var items = list();
    d.querySelectorAll('[data-watch-count]').forEach(function (n) { n.textContent = items.length; n.hidden = !items.length; });
    d.querySelectorAll('[data-save]').forEach(function (b) {
      var on = items.some(function (i) { return i.slug === b.dataset.slug; });
      b.setAttribute('aria-pressed', on);
      var l = b.querySelector('[data-save-label]'); if (l) l.textContent = on ? 'Saved' : (l.dataset.off || (l.dataset.off = l.textContent));
      var p = b.querySelector('path'); if (p) p.setAttribute('fill', on ? 'currentColor' : 'none');
    });
    d.querySelectorAll('[data-sf-watchlist]').forEach(function (w) {
      w.querySelector('[data-empty]').hidden = !!items.length;
      w.querySelector('[data-list]').innerHTML = items.map(function (i) {
        if (!/^[a-z0-9-]+$/.test(i.slug)) return '';
        return '<li class="sf-card sf-pad-s sf-wl"><a class="sf-linkcard__t" href="' + cfg.movieBase + i.slug + '/">' + esc(i.title) + ' <span class="sf-muted">(' + esc(String(i.year)) + ')</span></a>' +
          '<button type="button" class="sf-chip" data-save data-slug="' + i.slug + '" data-title="' + esc(i.title) + '" data-year="' + esc(String(i.year)) + '"><span data-save-label data-off="Save">Remove</span></button></li>';
      }).join('');
    });
  }
  d.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-save]');
    if (!b) return;
    var items = list(), i = items.findIndex(function (x) { return x.slug === b.dataset.slug; });
    if (i >= 0) items.splice(i, 1);
    else { items.unshift({ slug: b.dataset.slug, title: b.dataset.title, year: b.dataset.year }); send('watchlist_add', { label: b.dataset.slug }); }
    safe(function () { ls.setItem('sf_watchlist', JSON.stringify(items.slice(0, 200))); });
    paint();
  });
  paint();

  // --- light / dark ---
  d.addEventListener('click', function (e) {
    if (!(e.target.closest && e.target.closest('[data-theme-toggle]'))) return;
    var cur = root.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    var next = cur === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next; safe(function () { ls.setItem('sf_theme', next); });
  });

  // --- poster rails: arrow buttons on desktop (touch devices just swipe) ---
  d.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.sf-rail__btn'); if (!b) return;
    var r = b.parentNode.querySelector('.sf-rail'); if (r) r.scrollBy({ left: Number(b.dataset.dir) * r.clientWidth * 0.85, behavior: 'smooth' });
  });

  // --- open a collapsed scene when it is the link target ---
  function openHash() { var id = safe(function () { return decodeURIComponent(location.hash.slice(1)); }); if (!id) return; var e = d.getElementById(id); if (e && e.tagName === 'DETAILS') { e.open = true; e.scrollIntoView(); } }
  addEventListener('hashchange', openHash); openHash();
})();

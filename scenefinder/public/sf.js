/* SceneFinder client script (~2 KB). Everything on the site is readable without it;
   it adds: analytics beacons, watchlist (localStorage), theme toggle, tracking-tag carry-over. */
(function () {
  var d = document, root = d.documentElement, ss = sessionStorage, ls = localStorage;
  function safe(fn) { try { return fn(); } catch (e) { return null; } }

  // --- campaign attribution (kept in sessionStorage so internal navigation keeps the UTM) ---
  var q = new URLSearchParams(location.search), utm = {};
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(function (k) { if (q.get(k)) utm[k] = q.get(k).slice(0, 80); });
  if (Object.keys(utm).length) safe(function () { ss.setItem('sf_utm', JSON.stringify(utm)); });
  else utm = safe(function () { return JSON.parse(ss.getItem('sf_utm') || '{}'); }) || {};
  var sid = safe(function () { var s = ss.getItem('sf_sid'); if (!s) { s = Math.random().toString(36).slice(2) + Date.now().toString(36); ss.setItem('sf_sid', s); } return s; });

  // --- per-page Amazon tag carry-over: links stay direct amazon.com links, only ?tag= changes ---
  var tag = root.dataset.tag;
  if (tag && utm.utm_campaign) safe(function () { ss.setItem('sf_tag', tag); });
  var carried = safe(function () { return ss.getItem('sf_tag'); });
  if (carried && carried !== tag && /^[a-z0-9][a-z0-9-]{1,60}-2\d$/i.test(carried)) {
    d.querySelectorAll('a[data-amz]').forEach(function (a) {
      safe(function () {
        var u = new URL(a.href); u.searchParams.set('tag', carried); a.href = u.toString();
        a.rel = 'sponsored nofollow noopener'; a.dataset.tag = carried; a.dataset.ev = 'affiliate_click';
      });
    });
    // a tagged link must always carry its "(paid link)" label and the disclosure
    d.querySelectorAll('[data-paid-note]').forEach(function (n) { n.hidden = false; });
  }

  function send(event, extra) {
    var body = Object.assign({ event: event, path: location.pathname, sid: sid, movie: root.dataset.movie || null,
      ref: d.referrer ? safe(function () { return new URL(d.referrer).hostname; }) : null,
      variants: safe(function () { return JSON.parse(root.dataset.variants || '{}'); }) }, utm, extra || {});
    var json = JSON.stringify(body);
    if (!(navigator.sendBeacon && navigator.sendBeacon('/api/event', json)))
      safe(function () { fetch('/api/event', { method: 'POST', body: json, keepalive: true, headers: { 'content-type': 'text/plain' } }); });
  }
  if (!location.pathname.startsWith('/admin')) {
    send('pageview');
    var engaged = false;
    setTimeout(function () { if (!d.hidden && !engaged) { engaged = true; send('engaged'); } }, 10000);
    var marks = [50, 90], seen = {};
    addEventListener('scroll', function () {
      var pct = (scrollY + innerHeight) / d.documentElement.scrollHeight * 100;
      marks.forEach(function (m) { if (pct >= m && !seen[m]) { seen[m] = 1; send('scroll', { label: String(m), value: m }); } });
    }, { passive: true });
    d.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('[data-ev]');
      if (a) send(a.dataset.ev, { label: a.dataset.label || null, link: a.dataset.link || null, tag: a.dataset.tag || null });
    }, true);
  }

  // --- watchlist ---
  function list() { return safe(function () { return JSON.parse(ls.getItem('sf_watchlist') || '[]'); }) || []; }
  function paint() {
    var items = list(), n = d.querySelector('[data-watch-count]');
    if (n) { n.textContent = items.length; n.classList.toggle('hidden', !items.length); }
    d.querySelectorAll('[data-save]').forEach(function (b) {
      var on = items.some(function (i) { return i.slug === b.dataset.slug; });
      b.setAttribute('aria-pressed', on);
      var l = b.querySelector('[data-save-label]'); if (l) l.textContent = on ? 'Saved' : (l.dataset.off || (l.dataset.off = l.textContent));
      var p = b.querySelector('path'); if (p) p.setAttribute('fill', on ? 'currentColor' : 'none');
    });
    d.dispatchEvent(new CustomEvent('sf:watchlist', { detail: items }));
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
  window.sfWatchlist = list;
  paint();

  // --- theme ---
  var tb = d.querySelector('[data-theme-toggle]');
  if (tb) tb.addEventListener('click', function () {
    var cur = root.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    var next = cur === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next; safe(function () { ls.setItem('sf_theme', next); });
  });
})();

// Open a collapsed scene when it is the link target (chips on the movie page, or a #scene URL).
(function(){function o(){var id=decodeURIComponent(location.hash.slice(1));if(!id)return;var e=document.getElementById(id);if(e&&e.tagName==='DETAILS'){e.open=true;e.scrollIntoView();}}
addEventListener('hashchange',o);o();})();

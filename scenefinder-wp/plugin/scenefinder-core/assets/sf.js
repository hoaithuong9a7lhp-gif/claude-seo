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
  // Facebook landing: decided from the UTM parameters on the link the visitor tapped. Nothing about the device is read.
  var fromFb = /^(fb|facebook|meta|ig|instagram)/i.test(utm.utm_source || '');
  if (fromFb) d.querySelectorAll('[data-sf-fb]').forEach(function (n) { n.hidden = false; d.querySelectorAll('[data-sf-social]').forEach(function (x) { x.hidden = true; }); });

  // --- A/B wording tests: the server always prints variant A; a random variant is remembered on this device ---
  var TAG = /^[a-z0-9][a-z0-9-]{1,60}-2\d$/i, variants = [], abTag = '';
  Object.keys(cfg.ab || {}).forEach(function (slot) {
    var t = cfg.ab[slot]; if (!t || !t.v || t.v.length < 2) return;
    var k = 'sf_ab_' + t.id, i = parseInt(safe(function () { return ls.getItem(k); }), 10);
    if (!(i >= 0 && i < t.v.length)) { i = Math.floor(Math.random() * t.v.length); safe(function () { ls.setItem(k, String(i)); }); }
    variants.push(t.id + ':' + 'ABCD'.charAt(i));
    if (i > 0) d.querySelectorAll('[data-ab="' + slot + '"]').forEach(function (n) { n.textContent = t.v[i].t.replace('{title}', n.dataset.title || 'this movie'); });
    if (t.v[i].tag && TAG.test(t.v[i].tag)) abTag = t.v[i].tag;
  });

  // --- Amazon tracking ID: links stay direct amazon.com links, only ?tag= changes. Never opens anything by itself. ---
  // A test variant's own ID wins over the per-page ID while that test runs, so earnings can be read per variant.
  var tag = abTag || (cfg.tags && utm.utm_campaign && cfg.tags[utm.utm_campaign]) || cfg.tag || '';
  if (tag && TAG.test(tag) && tag !== cfg.tag) {
    d.querySelectorAll('a[data-amz]').forEach(function (a) {
      safe(function () { var u = new URL(a.href); u.searchParams.set('tag', tag); a.href = u.toString(); a.rel = 'sponsored nofollow noopener'; });
    });
    // a tagged link always carries its "(paid link)" label and the disclosure
    d.querySelectorAll('[data-paid-note]').forEach(function (n) { n.hidden = false; });
  }
  d.querySelectorAll('a[data-amz]').forEach(function (a) { if (/[?&]tag=/.test(a.href)) a.dataset.tag = safe(function () { return new URL(a.href).searchParams.get('tag'); }) || ''; });

  // Where the visit came from, in four buckets. Decided once per visit from the link's UTM tags or the referring site's name.
  var src = safe(function () { return ss.getItem('sf_src'); });
  if (src === null) {
    var ref = safe(function () { return new URL(d.referrer).hostname; }) || '';
    src = fromFb ? 'facebook' : /email|newsletter/i.test((utm.utm_medium || '') + ' ' + (utm.utm_source || '')) ? 'email'
      : utm.utm_source ? 'other' : /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|brave)\./i.test(ref) ? 'search'
      : /(^|\.)(facebook|fb|instagram)\.(com|me)$/i.test(ref) ? 'facebook' : (ref && ref !== location.hostname ? 'other' : '');
    safe(function () { ss.setItem('sf_src', src); });
  }
  // --- counters: aggregate only, no identifiers ---
  var w = innerWidth, hash = safe(function () { return decodeURIComponent(location.hash.slice(1)); }) || '';
  var base = { path: location.pathname, ptype: cfg.ptype || '', device: w < 768 ? 'mobile' : (w < 1100 ? 'tablet' : 'desktop'), src: src, variant: variants.join(',') };
  var sceneEl = hash && d.getElementById(hash);
  function payload(event, extra) { return Object.assign({ event: event, movie: cfg.slug || '' }, base, utm, extra || {}); }
  function post(body) {
    if (!cfg.api) return;
    var json = JSON.stringify(body);
    if (!(navigator.sendBeacon && navigator.sendBeacon(cfg.api, json)))
      safe(function () { fetch(cfg.api, { method: 'POST', body: json, keepalive: true, headers: { 'content-type': 'text/plain' } }); });
  }
  function send(event, extra) { post(payload(event, extra)); }
  var first = [];
  // One "session" = one browser tab visit. "Returning" = this device has opened the site on an earlier day.
  if (!safe(function () { return ss.getItem('sf_s'); })) {
    var today = new Date().toISOString().slice(0, 10), seen = safe(function () { return ls.getItem('sf_seen'); });
    first.push(payload('session_start', { label: seen && seen !== today ? 'returning' : 'new', scene: sceneEl && sceneEl.hasAttribute('data-scene') ? hash : '' }));
    safe(function () { ss.setItem('sf_s', '1'); if (!seen) ls.setItem('sf_seen', today); });
  }
  if (cfg.pageviews) first.push(payload('pageview', { scene: sceneEl && sceneEl.hasAttribute('data-scene') ? hash : '' }));
  var sr = d.querySelector('[data-sf-search]');
  if (sr) first.push(payload('search', { label: sr.dataset.sfSearch }));
  // A search with no result is kept as text + count only (no visitor attached), so editors can see what is missing.
  if (sr && sr.dataset.sfSearch === 'miss' && sr.dataset.q) first.push(payload('search_miss', { label: sr.dataset.q }));
  if (first.length) post({ batch: first });
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-ev]');
    if (a) send(a.dataset.ev, { label: a.dataset.label || null, pos: a.dataset.pos || null, movie: a.dataset.movie || cfg.slug || '', tag: a.dataset.tag || null, paid: /sponsored/.test(a.rel || '') ? 1 : 0 });
  }, true);

  // Impressions are counted here and sent in small batches (after a pause in scrolling and when the page is hidden), never one request per card.
  var shown = {}, timer = 0;
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (en) {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        var n = en.target, ab = n.dataset.ab, key = ab ? 'cta_impression|' + ab + '|' + ((n.closest('[data-pos]') || {}).dataset || {}).pos : 'movie_card_impression||' + n.dataset.card;
        shown[key] = (shown[key] || 0) + 1;
        clearTimeout(timer); timer = setTimeout(flush, 2500); // a pause in scrolling sends what was seen so far
      });
    }, { threshold: 0.5 });
    d.querySelectorAll('[data-card], [data-ab]').forEach(function (n) { io.observe(n); });
  }
  function flush() {
    var keys = Object.keys(shown); if (!keys.length) return;
    post({ batch: keys.slice(0, 24).map(function (k) { var p = k.split('|'); return payload(p[0], { label: p[1], pos: p[2] === 'undefined' ? '' : p[2], n: shown[k] }); }) });
    shown = {};
  }
  d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'hidden') flush(); });
  addEventListener('pagehide', flush);

  // --- share: the device's own share sheet, or copy the link. Nothing is posted anywhere by the site. ---
  d.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-share]'); if (!b) return;
    var url = b.dataset.url || location.href, l = b.querySelector('[data-share-label]');
    send('share_click', { label: navigator.share ? 'native' : 'copy', pos: 'hero' });
    if (navigator.share) safe(function () { navigator.share({ title: b.dataset.title, url: url }).catch(function () {}); });
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { if (l) { l.textContent = 'Link copied'; setTimeout(function () { l.textContent = 'Share'; }, 2000); } }, function () {});
  });

  // --- guess the movie ---
  d.querySelectorAll('[data-sf-quiz]').forEach(function (box) {
    var pool = safe(function () { return JSON.parse(box.dataset.sfQuiz); }) || [], total = Math.min(parseInt(box.dataset.count, 10) || 8, pool.length), round = 0, score = 0, order = [];
    function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
    function ask() {
      if (round >= total) {
        send('quiz_completed', { label: score + '/' + total });
        box.innerHTML = '<p class="sf-h3">You named ' + score + ' of ' + total + '.</p><p><button type="button" class="sf-btn" data-quiz-start>Play again</button></p>';
        return;
      }
      var q = order[round], opts = shuffle([q].concat(shuffle(pool.filter(function (x) { return x.t !== q.t; })).slice(0, 3)));
      box.innerHTML = '<p class="sf-eyebrow">Scene ' + (round + 1) + ' of ' + total + '</p><p class="sf-quiz__q">' + esc(q.q) + '</p><ul class="sf-quiz__o">' +
        opts.map(function (o) { return '<li><button type="button" class="sf-btn sf-btn--ghost" data-quiz-a="' + (o.t === q.t ? 1 : 0) + '">' + esc(o.t) + ' (' + o.y + ')</button></li>'; }).join('') + '</ul><div data-quiz-next hidden></div>';
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-quiz-start')) { order = shuffle(pool.slice()).slice(0, total); round = 0; score = 0; send('quiz_started'); ask(); return; }
      if (b.hasAttribute('data-quiz-go')) { round++; ask(); return; }
      if (!b.hasAttribute('data-quiz-a') || box.querySelector('[data-right]')) return;
      var q = order[round], ok = b.dataset.quizA === '1'; if (ok) score++;
      box.querySelectorAll('[data-quiz-a]').forEach(function (x) { x.disabled = true; if (x.dataset.quizA === '1') x.setAttribute('data-right', ''); else if (x === b) x.setAttribute('data-wrong', ''); });
      var nx = box.querySelector('[data-quiz-next]'); nx.hidden = false;
      nx.innerHTML = '<p><strong>' + (ok ? 'Correct.' : 'Not quite.') + '</strong> It is ' + esc(q.t) + ' (' + q.y + '). <a href="' + esc(q.u) + '" data-ev="movie_card_click" data-pos="quiz" data-label="quiz">Read the scene and see where to watch</a></p><p><button type="button" class="sf-btn" data-quiz-go>' + (round + 1 >= total ? 'See my result' : 'Next scene') + '</button></p>';
    });
  });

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
    else { items.unshift({ slug: b.dataset.slug, title: b.dataset.title, year: b.dataset.year }); send('watchlist_add', { label: b.dataset.slug, movie: b.dataset.slug, pos: b.dataset.pos || (b.closest('.sf-sticky') ? 'sticky' : 'page') }); }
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

  // --- a link to one scene (e.g. from a Facebook post): open it, mark it and stop below the sticky header ---
  var mv = safe(function () { return JSON.parse(d.querySelector('[data-sf-movie]').dataset.sfMovie); });
  function openHash() {
    var id = safe(function () { return decodeURIComponent(location.hash.slice(1)); }); if (!id) return;
    var e = d.getElementById(id); if (!e) return;
    if (e.tagName === 'DETAILS') e.open = true;
    if (!e.hasAttribute('data-scene')) return;
    [].forEach.call(d.querySelectorAll('[data-scene].is-target'), function (x) { x.classList.remove('is-target'); });
    e.classList.add('is-target');
    if (mv && !e.querySelector('.sf-scene__from')) {
      var p = d.createElement('p'); p.className = 'sf-eyebrow sf-scene__from'; p.textContent = 'The scene you were looking for · ' + mv.t + ' (' + mv.y + ')';
      (e.tagName === 'DETAILS' ? e.querySelector('summary') : e).insertAdjacentElement(e.tagName === 'DETAILS' ? 'afterend' : 'afterbegin', p);
    }
    e.scrollIntoView({ block: 'start' });
  }
  addEventListener('hashchange', openHash); openHash();
  // Images above the scene finish loading after the first jump; settle on the scene once more.
  addEventListener('load', function () { var t = d.querySelector('[data-scene].is-target'); if (t && scrollY > 0) t.scrollIntoView({ block: 'start' }); });

  // --- recently viewed: kept in this browser only ---
  function esc(t) { var x = d.createElement('span'); x.textContent = t == null ? '' : String(t); return x.innerHTML; }
  var recent = safe(function () { return JSON.parse(ls.getItem('sf_recent')); }) || [];
  if (!Array.isArray(recent)) recent = [];
  var box = d.querySelector('[data-sf-recent]');
  if (box) {
    var own = location.origin + '/', items = recent.filter(function (r) { return r && typeof r.u === 'string' && r.u.indexOf(own) === 0 && (!mv || r.u !== mv.u); }).slice(0, 10);
    if (items.length) {
      box.querySelector('ul').innerHTML = items.map(function (r) {
        var img = r.p && r.p.indexOf(own) === 0 ? '<img class="sf-poster" src="' + esc(r.p) + '" alt="" width="300" height="450" loading="lazy" decoding="async">'
          : '<div class="sf-poster sf-poster--ph"' + (/^[a-z]+$/.test(r.a || '') && cfg.art ? ' style="--sf-art:url(' + cfg.art + r.a + '.webp)"' : '') + '><span class="sf-poster__y">' + esc(r.y) + '</span><span class="sf-poster__t">' + esc(r.t) + '</span></div>';
        return '<li><article class="sf-mcard">' + img + '<a class="sf-mcard__l" href="' + esc(r.u) + '" data-ev="movie_card_click" data-label="recent" data-pos="recent"><span class="sf-mcard__t">' + esc(r.t) + '</span></a><span class="sf-mcard__m">' + esc(r.y) + '</span></article></li>';
      }).join('');
      box.hidden = false;
    }
  }
  if (mv && mv.u) {
    recent = [mv].concat(recent.filter(function (r) { return r && r.u !== mv.u; })).slice(0, 12);
    safe(function () { ls.setItem('sf_recent', JSON.stringify(recent)); });
  }

  // --- search suggestions while typing (titles, actors, scenes; small JSON answers from the site's own index) ---
  if (cfg.suggest) [].forEach.call(d.querySelectorAll('.sf-search input[name=q]'), function (inp, n) {
    var form = inp.form, list = d.createElement('ul'), timer, seq = 0, cur = -1, cache = {};
    list.className = 'sf-suggest'; list.id = 'sf-sg-' + n; list.setAttribute('role', 'listbox'); list.hidden = true;
    form.classList.add('sf-search--sg'); form.appendChild(list);
    inp.setAttribute('autocomplete', 'off'); inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-controls', list.id); inp.setAttribute('aria-expanded', 'false');
    function close() { list.hidden = true; cur = -1; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); }
    function show(items) {
      if (!items.length || d.activeElement !== inp) return close();
      list.innerHTML = items.map(function (it, i) {
        return '<li role="option" id="' + list.id + '-' + i + '"><a href="' + esc(it.u) + '" tabindex="-1" data-ev="search_suggest_click" data-label="' + (it.s ? 'scene' : 'title') + '"><span class="sf-suggest__t">' + esc(it.t) + ' <span class="sf-muted">(' + esc(it.y) + ')</span></span>' + (it.s ? '<span class="sf-suggest__s">Scene: ' + esc(it.s) + '</span>' : '') + '</a></li>';
      }).join('');
      list.hidden = false; cur = -1; inp.setAttribute('aria-expanded', 'true');
    }
    inp.addEventListener('input', function () {
      var q = inp.value.trim(); clearTimeout(timer);
      if (q.length < 2) return close();
      if (cache[q]) return show(cache[q]);
      timer = setTimeout(function () {
        var my = ++seq;
        fetch(cfg.suggest + (cfg.suggest.indexOf('?') < 0 ? '?' : '&') + 'q=' + encodeURIComponent(q), { credentials: 'omit' }).then(function (r) { return r.json(); })
          .then(function (j) { cache[q] = (j && j.items) || []; if (my === seq) show(cache[q]); }).catch(function () {});
      }, 220);
    });
    inp.addEventListener('keydown', function (e) {
      var opts = list.querySelectorAll('li');
      if (e.key === 'Escape') return close();
      if (list.hidden || !opts.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + opts.length + 1) % (opts.length + 1);
        [].forEach.call(opts, function (o, i) { o.classList.toggle('is-on', i === cur); });
        if (cur < opts.length && cur >= 0) inp.setAttribute('aria-activedescendant', opts[cur].id); else inp.removeAttribute('aria-activedescendant');
      } else if (e.key === 'Enter' && cur >= 0 && cur < opts.length) { e.preventDefault(); opts[cur].querySelector('a').click(); }
    });
    d.addEventListener('click', function (e) { if (!form.contains(e.target)) close(); });
  });
})();

<?php
/**
 * HTML for every SceneFinder block. Each block is one function that returns a string, so the same
 * markup is used by the theme templates, the shortcodes and the Elementor widgets.
 */
if (!defined('ABSPATH')) exit;

function sf_poster($m, $eager = false) {
    if ($img = sf_poster_img($m, $eager)) return $img;
    if (!empty($m['poster'])) {
        // Bundled covers come in two widths; the browser takes the small one for cards and phones.
        $sm = is_readable(SF_DIR . 'assets/posters-sm/' . $m['slug'] . '.webp') && strpos($m['poster'], '/assets/posters/') !== false ? SF_URL . 'assets/posters-sm/' . $m['slug'] . '.webp' : '';
        $set = $sm ? ' srcset="' . esc_url($sm) . ' 300w, ' . esc_url($m['poster']) . ' 600w" sizes="' . ($eager ? '(max-width: 640px) 30vw, 240px' : '(max-width: 640px) 36vw, 190px') . '"' : '';
        return sprintf('<img class="sf-poster" src="%s"%s alt="%s" width="300" height="450" loading="%s" decoding="async"%s>', esc_url($sm ?: $m['poster']), $set, esc_attr("{$m['title']} ({$m['year']}) cover"), $eager ? 'eager' : 'lazy', $eager ? ' fetchpriority="high"' : '');
    }
    // No licensed artwork: a typographic placeholder (pure CSS, zero requests) instead of an unlicensed poster.
    // The gradient is drawn by ::before from two CSS variables, so page builders that defer
    // background images on elements cannot blank the poster.
    $h = sf_hue($m['slug']);
    return sprintf('<div class="sf-poster sf-poster--ph" role="img" aria-label="%s" style="--sf-a:hsl(%d 46%% 30%%);--sf-b:hsl(%d 50%% 10%%);--sf-art:url(' . esc_url(SF_URL . 'assets/genres/' . sf_genre_art($m) . '.webp') . ')"><span class="sf-poster__y">%d</span><span class="sf-poster__t">%s</span></div>',
        esc_attr("{$m['title']} ({$m['year']})"), $h, ($h + 40) % 360, $m['year'], esc_html($m['title']));
}

/**
 * Which bundled genre illustration a movie without its own cover gets. The 16 illustrations are original vector art
 * (no film stills, no actors), so every page has a cover without using artwork the site has no licence for.
 * The most telling genre wins: a horror comedy gets the horror art, a plain drama gets the drama art.
 */
function sf_genre_art($m) {
    $tags = ' ' . implode(' ', (array) ($m['tags'] ?? [])) . ' ';
    $map = ['horror' => 'horror|slasher|monster|ghost|vampire|zombie|supernatural', 'scifi' => 'science-fiction|sci-fi|post-apocalyptic|dystopian|cyberpunk|alien|time-travel|superhero',
        'western' => 'western', 'war' => 'war|historical|epic|samurai', 'musical' => 'musical|music|dance|concert', 'family' => 'children|family|christmas|animated|animation|fairy-tale',
        'fantasy' => 'fantasy|sword|magic', 'documentary' => 'documentar|biograph|docudrama', 'crime' => 'crime|noir|heist|gangster|prison|mafia|detective', 'romance' => 'romantic|romance|lgbtq',
        'action' => 'action|martial-arts|spy|disaster|buddy-cop', 'thriller' => 'thriller|mystery|suspense', 'adventure' => 'adventure|road|survival|swashbuckler|sports',
        'comedy' => 'comedy|parody|satire|teen|buddy|mockumentary|slapstick', 'drama' => 'drama|coming-of-age|independent'];
    foreach ($map as $art => $re) if (preg_match('/[ -](' . $re . ')/', $tags)) return $art;
    return 'default';
}

function sf_hue($slug) { $h = 0; foreach (str_split($slug) as $c) $h = ($h * 31 + ord($c)) % 360; return $h; }

/**
 * Movie card. One stretched link (the title) makes the whole card clickable; the action row sits above it.
 * Phones always show the primary action; devices with a real pointer reveal the row on hover or keyboard focus.
 */
function sf_movie_card($m, $note = '', $cta = 'card') {
    // Year and US rating under every poster: the two facts people use to decide at a glance.
    $meta = $m['year'] . ($m['rating'] ? ' · ' . $m['rating'] : '') . ($note ? ' · ' . $note : '');
    $related = strpos($cta, 'similar') === 0 || strpos($cta, 'rec') === 0;
    $slug = esc_attr($m['slug']); $pos = esc_attr($cta);
    $sr = '<span class="screen-reader-text"> ' . esc_html($m['title']) . '</span>';
    $badge = '';
    foreach (sf_fresh_rows($m['id']) as $r) {
        if (!in_array($r['type'], ['stream', 'free'], true)) continue;
        $badge = '<span class="sf-mcard__v" title="' . esc_attr('Checked ' . date_i18n('M j, Y', strtotime($r['date']))) . '">On ' . esc_html($r['p']['name']) . '</span>';
        break;
    }
    $actions = '';
    if (sf_mon('cards')) {
        $actions = '<div class="sf-mcard__a"><a class="sf-mcard__cta" href="' . esc_url($m['url']) . '#watch" data-ev="where_to_watch_click" data-label="card" data-pos="' . $pos . '" data-movie="' . $slug . '">' . sf_ab_span('watch') . $sr . '</a>'
            . '<a class="sf-mcard__more" href="' . esc_url(sf_like_url($m)) . '" data-ev="related_movie_click" data-label="card-more" data-pos="' . $pos . '" data-movie="' . $slug . '">' . esc_html(sf_mon('cta_more')) . $sr . '</a>'
            . (sf_mon('products') && sf_products($m['slug']) ? '<a class="sf-mcard__more" href="' . esc_url($m['url']) . '#shop" data-ev="internal_cta" data-label="card-shop" data-pos="' . $pos . '" data-movie="' . $slug . '">' . esc_html(sf_mon('cta_shop')) . $sr . '</a>' : '')
            . '</div>';
    }
    $save = sprintf('<button type="button" class="sf-mcard__save" data-save data-slug="%s" data-title="%s" data-year="%d" data-pos="%s" aria-pressed="false" aria-label="%s"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg></button>',
        $slug, esc_attr($m['title']), $m['year'], $pos, esc_attr('Save ' . $m['title'] . ' to watchlist'));
    return '<article class="sf-mcard" data-card="' . $pos . '"><div class="sf-mcard__p">' . sf_poster($m) . $badge . $actions . '</div>'
        . sprintf('<a href="%s" class="sf-mcard__l" data-ev="%s" data-label="%s" data-pos="%s" data-movie="%s"><span class="sf-mcard__t">%s</span></a><span class="sf-mcard__m">%s</span>',
            esc_url($m['url']), $related ? 'related_movie_click' : 'movie_card_click', $pos, $pos, $slug, esc_html($m['title']), esc_html($meta))
        . (sf_mon('cards') ? $save : '') . '</article>';
}

/** Horizontal, swipeable row of posters with an optional heading and "see all" link. */
function sf_rail($movies, $title = '', $more_url = '', $cta = 'rail') {
    if (!$movies) return '';
    $out = '<div class="sf-railwrap">';
    if ($title) $out .= '<div class="sf-rail__head"><h2 class="sf-h2">' . esc_html($title) . '</h2>' . ($more_url ? '<a href="' . esc_url($more_url) . '">See all<span class="screen-reader-text"> ' . esc_html($title) . '</span> ›</a>' : '') . '</div>';
    $out .= '<button type="button" class="sf-rail__btn" data-dir="-1" aria-label="Scroll back">‹</button><ul class="sf-rail">';
    foreach ($movies as $m) $out .= '<li>' . sf_movie_card($m, '', $cta) . '</li>';
    return $out . '</ul><button type="button" class="sf-rail__btn" data-dir="1" aria-label="Scroll forward">›</button></div>';
}

/** Decorative poster wall for a hero background. Purely visual: hidden from assistive tech, no links. */
function sf_poster_wall($a = []) {
    $all = sf_catalogue();
    if (!$all) return '';
    $out = '<div class="sf-wall" aria-hidden="true"><div class="sf-wall__g">';
    for ($i = 0; $i < 30; $i++) { $m = $all[($i * 7) % count($all)]; $out .= str_replace(' role="img"', '', preg_replace(['/ aria-label="[^"]*"/', '/ alt="[^"]*"/'], ['', ' alt=""'], preg_replace('/ srcset="[^"]*" sizes="[^"]*"/', '', sf_poster($m)))); }
    return $out . '</div></div>';
}

function sf_grid($movies, $cols = 6, $cta = 'grid') {
    if (!$movies) return '';
    $out = '<ul class="sf-grid" style="--sf-cols:' . max(2, min(8, (int) $cols)) . '">';
    foreach ($movies as $m) $out .= '<li>' . sf_movie_card($m, '', $cta) . '</li>';
    return $out . '</ul>';
}

function sf_save_button($m, $class = 'sf-btn sf-btn--ghost', $compact = false) {
    return sprintf('<button type="button" class="%s" data-save data-slug="%s" data-title="%s" data-year="%d" aria-pressed="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg><span data-save-label>%s</span></button>',
        esc_attr($class), esc_attr($m['slug']), esc_attr($m['title']), $m['year'], $compact ? 'Save' : 'Save to watchlist');
}

function sf_breadcrumb($items) {
    $out = '<nav aria-label="Breadcrumb" class="sf-crumbs">';
    $last = count($items) - 1;
    foreach (array_values($items) as $i => $it) $out .= $i === $last ? '<span aria-current="page">' . esc_html($it[0]) . '</span>' : '<a href="' . esc_url($it[1]) . '">' . esc_html($it[0]) . '</a> › ';
    return $out . '</nav>';
}

function sf_query() { return isset($_GET['q']) ? trim(mb_substr(sanitize_text_field(wp_unslash($_GET['q'])), 0, 160)) : ''; }

function sf_search_form($a = []) {
    $a += ['action' => '', 'placeholder' => 'Describe the scene or type a title', 'button' => 'Find it', 'q' => sf_query()];
    static $n = 0; $id = 'sf-q-' . (++$n);
    return sprintf('<form class="sf-search" role="search" method="get" action="%s"><label class="screen-reader-text" for="%s">Describe a scene or type a movie title</label><input class="sf-field" id="%s" type="search" name="q" value="%s" placeholder="%s" maxlength="160" required><button class="sf-btn" type="submit">%s</button></form>',
        esc_url($a['action'] ?: sf_page_url('find')), $id, $id, esc_attr($a['q']), esc_attr($a['placeholder']), esc_html($a['button']));
}

function sf_counts() {
    $scenes = 0; $all = sf_catalogue();
    foreach ($all as $m) $scenes += count($m['scenes']);
    // "movies" = films with written scene notes (what the scene finder really searches). "titles" = every film page.
    return ['movies' => count($all), 'scenes' => $scenes, 'titles' => sf_movie_total()];
}

function sf_finder($a = []) {
    $a += ['placeholder' => 'e.g. guy sings in the car on a date', 'button' => 'Find it', 'limit' => 6, 'examples' => '', 'action' => ''];
    $q = sf_query();
    $self = is_singular() && ($a['target'] ?? 'self') !== 'find';
    $action = $a['action'] ?: ($self ? get_permalink(get_queried_object_id()) : sf_page_url('find'));
    $out = '<div class="sf-finder">' . sf_search_form(['action' => $action, 'placeholder' => $a['placeholder'], 'button' => $a['button'], 'q' => $q]);
    if ($q === '') {
        $ex = array_filter(array_map('trim', preg_split('/\R|\|/', (string) $a['examples'])));
        if ($ex) {
            $out .= '<p class="sf-finder__try">Try one of these</p><ul class="sf-chips">';
            foreach ($ex as $e) $out .= '<li><a class="sf-chip" rel="nofollow" href="' . esc_url(add_query_arg('q', rawurlencode($e), $action)) . '">' . esc_html($e) . '</a></li>';
            $out .= '</ul>';
        }
        return $out . '</div>';
    }
    $hits = sf_find($q, max(1, min(12, (int) $a['limit'])));
    $fixes = (array) ($GLOBALS['sf_last_fix'] ?? []);
    // Titles, actors and directors from the whole catalogue (fact pages without scene notes), read from the search index.
    $seen = array_map(function ($h) { return $h['movie']['id']; }, $hits);
    if (sf_idx_ready()) {
        $r = sf_idx_search($q, 8, $seen);
        if (!$hits && $r['ids']) $fixes = $r['fixed'];
        foreach ($r['ids'] as $id) if ($m = sf_movie($id)) {
            $full = count($r['words'][$id]) >= count(array_unique(sf_tokenize($q))) && !$r['fixed'];
            $hits[] = ['movie' => $m, 'score' => 0, 'confidence' => $full && stripos($m['title'], $q) !== false ? 'strong' : 'possible', 'matched' => ['title'], 'scene' => null, 'why' => sf_match_reason($m, $r['words'][$id])];
        }
    } else foreach (sf_title_search($q, 8, $seen) as $m)
        $hits[] = ['movie' => $m, 'score' => 0, 'confidence' => stripos($m['title'], $q) !== false ? 'strong' : 'possible', 'matched' => ['title'], 'scene' => null];
    // Stray one-word brushes are dropped as soon as there is anything better to show.
    if (array_filter($hits, function ($h) { return $h['confidence'] !== 'weak'; })) $hits = array_values(array_filter($hits, function ($h) { return $h['confidence'] !== 'weak'; }));
    // A confident answer always comes before a possible one, whichever list it came from.
    $rank = ['strong' => 0, 'possible' => 1, 'weak' => 2];
    usort($hits, function ($x, $y) use ($rank) { return $rank[$x['confidence']] <=> $rank[$y['confidence']] ?: $y['score'] <=> $x['score']; });
    $c = sf_counts();
    $out .= '<section class="sf-results" aria-live="polite">';
    if (!$hits) {
        $out .= '<div class="sf-card sf-pad"><p><strong>No confident match for “' . esc_html($q) . '”.</strong></p><p class="sf-muted sf-small">We\'d rather say "not sure" than guess. Try a different detail - a song, a place, what someone was wearing - or the name of an actor or the title. Scene notes cover ' . (int) $c['movies'] . ' movies so far (' . number_format_i18n($c['titles']) . ' titles can be found by name), so the scene may simply not be written up yet.</p>'
            . '<p class="sf-small"><a href="' . esc_url(sf_page_url('movies')) . '">Browse all movies A–Z</a></p></div>';
    } else {
        $labels = ['strong' => 'Strong match', 'possible' => 'Possible match', 'weak' => 'Weak match'];
        if ($fixes) { $bits = []; foreach ($fixes as $from => $to) $bits[] = '“' . esc_html($from) . '” read as “' . esc_html($to) . '”'; $out .= '<p class="sf-note">Spelling adjusted: ' . implode(', ', $bits) . '.</p>'; }
        $out .= '<p class="sf-muted sf-small">' . count($hits) . ' possible match' . (count($hits) > 1 ? 'es' : '') . ', best first. These are keyword matches against our scene notes and movie facts, so read the scene before trusting a result.</p><ul class="sf-stack">';
        $names = ['title' => 'title', 'cast' => 'cast', 'characters' => 'characters', 'scene' => 'scene notes', 'plot' => 'plot'];
        foreach ($hits as $h) {
            $m = $h['movie'];
            $why = $h['why'] ?? (!empty($h['words']) ? 'Matched “' . implode('”, “', array_slice($h['words'], 0, 5)) . '” in ' . implode(', ', array_intersect_key($names, array_flip($h['matched']))) : '');
            $out .= sprintf('<li><a href="%s" class="sf-card sf-hit" data-ev="movie_card_click" data-pos="find" data-label="find-%s"><span class="sf-hit__p">%s</span><span class="sf-hit__b"><span class="sf-conf sf-conf--%s">%s</span><span class="sf-hit__t">%s <span class="sf-muted">(%d)</span></span>%s%s</span></a></li>',
                esc_url($m['url'] . ($h['scene'] ? '#' . $h['scene']['slug'] : '')), esc_attr($h['confidence']), sf_poster($m), esc_attr($h['confidence']), esc_html($labels[$h['confidence']]), esc_html($m['title']), $m['year'],
                $h['scene'] ? '<span class="sf-hit__s">Closest scene: ' . esc_html($h['scene']['title']) . '</span>' : '<span class="sf-hit__s sf-muted sf-clamp">' . esc_html($m['synopsis']) . '</span>',
                $why ? '<span class="sf-hit__w sf-muted">' . esc_html($why) . '</span>' : '');
        }
        $out .= '</ul>';
    }
    $out .= '<p class="sf-small"><a href="' . esc_url($action) . '">Start a new search</a></p></section>';
    $out .= '<span hidden data-sf-search="' . ($hits ? 'hit' : 'miss') . '" data-n="' . count($hits) . '" data-q="' . esc_attr(mb_strtolower(mb_substr($q, 0, 80))) . '"></span>';
    return $out . '</div>';
}

/**
 * Where-to-watch block: the main conversion area.
 * Verified, fresh rows are shown as facts. With none, we say so and offer clearly labelled SEARCH links.
 */
function sf_where_to_watch($m, $a = []) {
    if (!$m) return '';
    $a += ['cta' => ''];
    // Wording comes from Monetization (and its A/B test); an Elementor widget may still override it with its own text.
    $custom = $a['cta'] !== '' && $a['cta'] !== 'Check availability on Prime Video';
    $cta_html = $custom ? esc_html($a['cta']) : '<span data-ab="prime" data-title="' . esc_attr($m['title']) . '">' . esc_html(str_replace('{title}', $m['title'], sf_cta_text('prime'))) . '</span>';
    $countries = sf_countries();
    $country = isset($_GET['country']) ? strtoupper(sanitize_text_field(wp_unslash($_GET['country']))) : 'US';
    if (!isset($countries[$country])) $country = 'US';
    $tag = sf_default_tag();
    // Another Amazon store configured for this country: its own host and tracking ID, never the US one.
    $local = $country !== 'US' ? sf_country_amz($country) : null;
    if ($local) $tag = $local['tag'];
    $providers = [];
    foreach (sf_providers() as $p) $providers[$p['slug']] = $p;
    $cutoff = gmdate('Y-m-d', time() - SF_FRESH_DAYS * DAY_IN_SECONDS);
    $rows = array_filter((array) (get_post_meta($m['id'], '_sf_availability', true) ?: []), function ($r) use ($country, $cutoff, $providers) {
        return $r['country'] === $country && $r['date'] >= $cutoff && isset($providers[$r['provider']]);
    });
    $paid_note = '<span data-paid-note' . ($tag ? '' : ' hidden') . '>(paid link) </span>';
    $link = function ($href, $amazon, $label_attr, $class, $inner) use ($tag, $local) {
        $paid = $amazon && $tag;
        if ($amazon && $local) $href = str_replace('//www.amazon.com/', '//' . $local['host'] . '/', $href);
        return sprintf('<a href="%s" target="_blank" rel="%s" class="%s" data-ev="%s" data-label="%s"%s>%s</a>',
            esc_url($amazon ? sf_with_tag($href, $tag) : $href), $paid ? 'sponsored nofollow noopener' : 'nofollow noopener', esc_attr($class), 'streaming_provider_click', esc_attr($label_attr), $amazon && !$local ? ' data-amz' : '', $inner);
    };

    $out = '<section id="watch" class="sf-card sf-pad sf-watch" aria-labelledby="watch-h"><div class="sf-watch__top"><h2 id="watch-h" class="sf-h2">Where to watch ' . esc_html($m['title']) . '</h2>';
    $out .= '<form method="get" class="sf-country"><label for="sf-country" class="sf-muted">Country</label><select id="sf-country" name="country" onchange="this.form.submit()">';
    foreach ($countries as $code => $name) $out .= '<option value="' . esc_attr($code) . '"' . selected($code, $country, false) . '>' . esc_html($name) . '</option>';
    $out .= '</select><noscript><button class="sf-chip">Go</button></noscript></form></div>';

    $has_amazon = false;
    $paid_only = (bool) sf_mon('paid_only');
    $own_links = sf_movie_links($m['id']);
    $partner_link = function ($slug) use ($own_links, $m) {
        foreach (sf_partners() as $pp) {
            if (empty($pp['on']) || $pp['slug'] !== $slug) continue;
            if (!empty($own_links[$slug])) return $own_links[$slug];
            if (!empty($pp['url'])) return sf_fill_template($pp['url'], $m);
        }
        return '';
    };
    if ($rows) {
        $groups = ['stream' => 'Stream with a subscription', 'free' => 'Watch free with ads', 'rent' => 'Rent', 'buy' => 'Buy'];
        $last = max(wp_list_pluck($rows, 'date'));
        foreach ($groups as $type => $label) {
            $in = array_filter($rows, function ($r) use ($type) { return $r['type'] === $type; });
            if (!$in) continue;
            $out .= '<h3 class="sf-watch__g">' . esc_html($label) . '</h3><ul class="sf-offers">';
            foreach ($in as $r) {
                $p = $providers[$r['provider']];
                $href = $r['url'] ?: (!empty($p['search']) ? sf_search_url($p['search'], $m['title'], $m['year']) : $p['home']);
                if (!empty($p['amazon'])) $has_amazon = true;
                // Verified fact stays visible; the outbound link is kept only where it can earn (Amazon, or a partner programme for this service).
                if ($paid_only && empty($p['amazon'])) {
                    $pl = $partner_link($p['slug']);
                    $out .= '<li>' . ($pl ? sprintf('<a href="%s" target="_blank" rel="sponsored nofollow noopener" class="sf-btn sf-btn--ghost sf-btn--wide" data-ev="streaming_provider_click" data-label="%s"><span>%s</span><span class="sf-small sf-muted">(paid link) ↗</span></a>', esc_url($pl), esc_attr("partner:{$p['slug']}:$type"), esc_html($p['name']))
                        : '<span class="sf-btn sf-btn--ghost sf-btn--wide sf-offer--text"><span>' . esc_html($p['name']) . '</span></span>') . '</li>';
                    continue;
                }
                $out .= '<li>' . $link($href, !empty($p['amazon']), "{$p['slug']}:$type", 'sf-btn sf-btn--ghost sf-btn--wide', '<span>' . esc_html($p['name']) . '</span><span class="sf-small sf-muted">' . (!empty($p['amazon']) ? $paid_note : '') . '↗</span>') . '</li>';
            }
            $out .= '</ul>';
        }
        $out .= '<p class="sf-note">Availability in ' . esc_html($countries[$country]) . ' last checked ' . esc_html(date_i18n('M j, Y', strtotime($last))) . '. Catalogues change often — confirm on the service before you subscribe or pay. <a href="' . esc_url(add_query_arg('about', $m['slug'], home_url('/contact/'))) . '">Something wrong?</a></p>';
    } else {
        $out .= '<p>See today\'s options for <strong>' . esc_html($m['title']) . '</strong>: the Prime Video results show whether it is included with Prime, or what it costs to rent or buy right now.</p>';
        $others = '';
        foreach ($providers as $p) {
            if (empty($p['search'])) continue;
            if (!empty($p['amazon'])) {
                $has_amazon = true;
                $own = $country === 'US' ? (sf_movie_links($m['id'])['amazon'] ?? '') : '';
                $out .= '<p>' . $link($own ?: sf_search_url($p['search'], $m['title'], $m['year']), true, $own ? 'amazon:direct' : 'prime-video:search', 'sf-btn sf-watch__cta', ($own ? esc_html('Open ' . $m['title'] . ' on Amazon') : $cta_html) . ' <span aria-hidden="true">↗</span>') . '</p>';
                $out .= '<p class="sf-note">' . $paid_note . ($own ? 'Opens this title\'s page on Amazon.com, where you can see how it is offered today.' : 'Opens a Prime Video search on ' . ($local ? str_replace('www.a', 'A', $local['host']) : 'Amazon.com') . '. We have not checked this title in ' . esc_html($countries[$country]) . ' ourselves, so we will not guess.') . '</p>';
            } elseif (!$paid_only) {
                $others .= '<li>' . $link(sf_search_url($p['search'], $m['title']), false, "{$p['slug']}:search", 'sf-chip', esc_html($p['name']) . ' ↗') . '</li>';
            }
        }
        if ($others) $out .= '<p class="sf-watch__g">Search other services</p><ul class="sf-chips">' . $others . '</ul>';
        $out .= '<p class="sf-note">' . ($others ? 'These are search links' : 'This is a search link') . ', not confirmation that the film is available on a service.</p>';
    }
    $out .= sf_more_ways($m, $country, !$rows && empty(sf_movie_links($m['id'])['amazon']));
    if ($has_amazon || $country === 'US') $out .= '<p class="sf-note" data-paid-note' . ($tag ? '' : ' hidden') . '>' . esc_html(SF_DISCLOSURE) . ' <a href="' . esc_url(home_url('/affiliate-disclosure/')) . '">How we make money</a></p>';
    return $out . '</section>';
}

function sf_share_button($m) {
    return '<button type="button" class="sf-btn sf-btn--ghost sf-share" data-share data-title="' . esc_attr($m['title'] . ' (' . $m['year'] . ')') . '" data-url="' . esc_url($m['url']) . '"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 12v7h16v-7M12 3v12M7 8l5-5 5 5"/></svg><span data-share-label>Share</span></button>';
}

function sf_movie_header($m) {
    if (!$m) return '';
    $facts = array_filter([(string) $m['year'], $m['runtime'] ? floor($m['runtime'] / 60) . 'h ' . ($m['runtime'] % 60) . 'm' : '', implode(', ', array_slice($m['genre_names'], 0, 3))]);
    $bd = sf_backdrop($m);
    $rec = ['t' => $m['title'], 'y' => $m['year'], 'u' => $m['url'], 'p' => $m['poster'], 'a' => $m['poster'] ? '' : sf_genre_art($m)];
    $out = '<div class="sf-mhero sf-mhero--' . esc_attr($bd['kind']) . '" style="--sf-hue:' . sf_hue($m['slug']) . '" data-sf-movie="' . esc_attr(wp_json_encode($rec)) . '">'
        . '<img class="sf-mhero__bg" src="' . esc_url($bd['url']) . '" alt="" aria-hidden="true" decoding="async"><header class="sf-mhead"><div class="sf-mhead__p">' . sf_poster($m, true) . '</div><div class="sf-mhead__b">';
    // Revealed by sf.js only for visits that carry a Facebook utm_source. The title below is always visible to everyone.
    if (sf_mon('fb')) $out .= '<p class="sf-fb" data-sf-fb hidden><strong>Looking for the movie from that Facebook clip?</strong> <span>This is it.</span></p>';
    $out .= '<p class="sf-eyebrow" data-sf-social hidden>Found the movie you were looking for</p>';
    $out .= '<h1 class="sf-h1">' . esc_html($m['title']) . ' <span class="sf-muted sf-h1__y">(' . (int) $m['year'] . ')</span></h1>';
    $out .= '<p class="sf-facts">' . ($m['rating'] ? '<span class="sf-badge">' . esc_html($m['rating']) . '</span>' : '') . '<span>' . esc_html(implode(' · ', $facts)) . '</span></p>';
    if ($m['cast']) $out .= '<p class="sf-muted sf-small sf-clamp">With ' . esc_html(implode(', ', array_slice(wp_list_pluck($m['cast'], 'name'), 0, 3))) . '</p>';
    $out .= '<div class="sf-mhead__a"><a href="#watch" class="sf-btn" data-ev="where_to_watch_click" data-label="hero" data-pos="hero">' . sf_ab_span('watch') . '</a>'
        . '<a href="#similar" class="sf-btn sf-btn--ghost" data-ev="related_movie_click" data-label="hero-more" data-pos="hero">' . esc_html(sf_mon('cta_more')) . '</a>'
        . sf_save_button($m, 'sf-btn sf-btn--ghost sf-btn--icon') . str_replace('class="sf-btn sf-btn--ghost sf-share"', 'class="sf-btn sf-btn--ghost sf-btn--icon sf-share"', sf_share_button($m)) . '</div>'
        . (count((array) $m['scenes']) > 1 ? '<p class="sf-mhead__s"><a href="#scenes-h" data-ev="internal_cta" data-label="hero-scenes" data-pos="hero">' . count($m['scenes']) . ' scenes from this movie people keep sharing ↓</a></p>' : '')
        . '</div></header></div>';
    return $out;
}

function sf_scenes($m, $a = []) {
    if (!$m || !$m['scenes']) return '';
    $a += ['open' => 3];
    $scenes = $m['scenes'];
    $out = '<section class="sf-sec" aria-labelledby="scenes-h"><h2 id="scenes-h" class="sf-h2">' . (count($scenes) > 1 ? 'The scenes people share' : 'About this scene') . '</h2>';
    if (count($scenes) > 3) {
        $out .= '<nav aria-label="Scenes on this page"><ul class="sf-chips">';
        foreach ($scenes as $s) $out .= '<li><a class="sf-chip" href="#' . esc_attr($s['slug']) . '">' . esc_html($s['title']) . '</a></li>';
        $out .= '</ul></nav>';
    }
    $out .= '<div class="sf-stack">';
    foreach (array_values($scenes) as $i => $s) {
        $body = '<div class="sf-prose"><p><strong>The set-up.</strong> ' . esc_html($s['context']) . '</p><p><strong>What happens.</strong> ' . esc_html($s['what']) . '</p><p><strong>Why it works.</strong> ' . esc_html($s['why']) . '</p></div>';
        $inner = ($s['characters'] ? '<p class="sf-muted sf-small">In the scene: ' . esc_html($s['characters']) . '</p>' : '')
            . (!empty($s['spoilers']) ? '<details class="sf-spoiler"><summary class="sf-chip sf-chip--warn">Spoiler warning — tap to read</summary>' . $body . '</details>' : $body);
        // The first scenes are open; the rest are collapsed so the page stays short on a phone.
        $inner .= '<p class="sf-scene__a"><a href="#watch" class="sf-chip sf-chip--go" data-ev="where_to_watch_click" data-label="scene" data-pos="scene">Where to watch ' . esc_html($m['title']) . ' ↓</a></p>';
        $out .= $i < (int) $a['open']
            ? '<div class="sf-card sf-pad" data-scene id="' . esc_attr($s['slug']) . '"><h3 class="sf-h3">' . esc_html($s['title']) . '</h3>' . $inner . '</div>'
            : '<details class="sf-card sf-pad" data-scene id="' . esc_attr($s['slug']) . '"><summary><h3 class="sf-h3">' . esc_html($s['title']) . '</h3></summary>' . $inner . '</details>';
    }
    return $out . '</div></section>';
}

function sf_movie_about($m) {
    if (!$m) return '';
    $out = '<section class="sf-sec" aria-labelledby="about-h"><h2 id="about-h" class="sf-h2">What it\'s about</h2><p class="sf-lead">' . esc_html($m['synopsis']) . '</p></section>';
    if (!$m['style'] && !$m['good_for'] && !$m['heads_up']) { $out .= '<p class="sf-note">Basic facts on this page come from Wikidata, an open database. We have not written scene notes for this film yet.</p>'; goto cast; }
    $out .= '<section class="sf-sec" aria-labelledby="worth-h"><h2 id="worth-h" class="sf-h2">Is it worth watching?</h2><dl class="sf-three">';
    foreach (['Comedy style' => $m['style'], 'Good for' => $m['good_for'], 'Heads-up' => ($m['rating'] ? "Rated {$m['rating']}. " : '') . $m['heads_up']] as $k => $v) $out .= '<div class="sf-card sf-pad-s"><dt class="sf-eyebrow">' . esc_html($k) . '</dt><dd>' . esc_html($v) . '</dd></div>';
    $out .= '</dl><p class="sf-note">This is an editorial description, not a score. SceneFinder does not publish ratings.</p>';
    if ($m['mood_terms']) {
        $out .= '<ul class="sf-chips">';
        foreach ($m['mood_terms'] as $t) $out .= '<li><a class="sf-chip" href="' . esc_url(get_term_link($t['slug'], 'sf_mood')) . '">' . esc_html($t['name']) . '</a></li>';
        $out .= '</ul>';
    }
    $out .= '</section>';
    cast:
    if ($m['cast']) {
        $out .= '<section class="sf-sec" aria-labelledby="cast-h"><h2 id="cast-h" class="sf-h2">Cast</h2><ul class="sf-cast">';
        foreach ($m['cast'] as $c) $out .= '<li><strong>' . esc_html($c['name']) . '</strong>' . ($c['character'] ? '<span class="sf-muted">' . esc_html($c['character']) . '</span>' : '') . '</li>';
        $out .= '</ul>' . ($m['director'] ? '<p class="sf-muted sf-small">Directed by ' . esc_html($m['director']) . '</p>' : '') . '</section>';
    }
    return $out;
}

function sf_movie_similar($m, $a = []) {
    if (!$m) return '';
    $a += ['count' => 6];
    $similar = sf_similar($m, (int) $a['count']);
    $out = '';
    if ($similar) {
        $out .= '<section id="similar" class="sf-sec" aria-labelledby="similar-h"><h2 id="similar-h" class="sf-h2">Loved ' . esc_html($m['title']) . '? You\'ll probably enjoy these.</h2><p class="sf-muted sf-small">Picked from shared cast, director and comedy style. The reason is under each title.</p><ul class="sf-grid" style="--sf-cols:6">';
        foreach ($similar as $r) $out .= '<li>' . sf_movie_card($r['movie'], $r['reason'], 'similar') . '</li>';
        $out .= '</ul>';
        $cols = sf_collections_for_movie($m['slug']);
        $like = 'movies-like-' . preg_replace('/-\d{4}$/', '', $m['slug']);
        foreach (sf_collections() as $c) if ($c['slug'] === $like) $out .= '<p><a class="sf-btn sf-btn--ghost" href="' . esc_url($c['url']) . '" data-ev="collection_click" data-label="movie-like-collection">All movies like ' . esc_html($m['title']) . ', with reasons</a></p>';
        usort($cols, function ($x, $y) { return $x['like'] <=> $y['like']; });
        if ($cols) {
            $links = array_map(function ($c) { return '<a href="' . esc_url($c['url']) . '" data-ev="collection_click" data-label="movie-featured-in">' . esc_html($c['title']) . '</a>'; }, array_slice($cols, 0, 5));
            $out .= '<p class="sf-small">Featured in: ' . implode(', ', $links) . '</p>';
        }
        $out .= '</section>';
    }
    $guides = sf_guides_for_movie($m['slug']);
    if ($guides) {
        $links = array_map(function ($g) { return '<a href="' . esc_url($g['url']) . '" data-ev="internal_cta" data-label="movie-guide">' . esc_html($g['title']) . '</a>'; }, $guides);
        $out .= '<p class="sf-small sf-sec">Read the guide: ' . implode(', ', $links) . '</p>';
    }
    return $out;
}

function sf_save_cta($m) {
    if (!$m) return '';
    return '<section class="sf-card sf-pad sf-savecta"><div><h2 class="sf-h3">Not watching tonight?</h2><p class="sf-muted sf-small">Save it to your watchlist. No account needed — it stays on this device.</p></div>' . sf_save_button($m, 'sf-btn') . '</section>';
}

/** Whether the Movie Night block belongs on this movie page (setting: every movie, only movies with scene notes, or off). */
function sf_night_for($m) {
    $on = sf_mon('night_on');
    return $m && $on !== 'off' && ($on === 'all' || !empty($m['scenes']));
}

/**
 * The default movie page, top to bottom. The theme uses this unless an Elementor layout replaces it.
 * Order follows the visit: name the film, where to watch, the scene, what to watch next, then optional shopping.
 */
/**
 * Common questions about a movie, answered only from facts already on the page (cast, director, runtime, rating, our scene notes).
 * Plain HTML on purpose: no FAQPage structured data, and no availability claim that has not been checked.
 */
function sf_movie_faq($m) {
    if (!$m) return '';
    $t = $m['title']; $qa = [];
    foreach (array_slice((array) $m['scenes'], 0, 2) as $s)
        $qa[] = ['What movie is the “' . $s['title'] . '” scene from?', 'It is from ' . $t . ' (' . $m['year'] . '). ' . wp_trim_words($s['what'], 32, '…'), '#' . $s['slug'], 'Read the full scene'];
    if ($m['cast']) $qa[] = ["Who is in $t?", 'The cast includes ' . implode(', ', array_slice(wp_list_pluck($m['cast'], 'name'), 0, 6)) . '.'];
    if ($m['director']) $qa[] = ["Who directed $t?", "$t was directed by {$m['director']}."];
    if ($m['runtime']) $qa[] = ["How long is $t?", 'The running time is ' . floor($m['runtime'] / 60) . ' h ' . ($m['runtime'] % 60) . ' min (' . $m['runtime'] . ' minutes).'];
    if ($m['rating']) $qa[] = ["What is $t rated?", "It carries an MPA rating of {$m['rating']} in the United States."];
    $qa[] = ["Where can I watch $t?", 'Streaming catalogues change often and differ by country, so we only name a service after checking it. The “Where to watch” section on this page shows what has been checked and when, and gives search links so you can confirm on the service itself before paying.', '#watch', 'Go to Where to watch'];
    if (count($qa) < 3) return '';
    $out = '<section class="sf-sec" aria-labelledby="faq-h"><h2 id="faq-h" class="sf-h2">Quick answers about ' . esc_html($t) . '</h2><div class="sf-faq">';
    foreach ($qa as $x) $out .= '<details class="sf-card sf-pad-s"><summary><h3 class="sf-h3">' . esc_html($x[0]) . '</h3></summary><p>' . esc_html($x[1]) . (isset($x[2]) ? ' <a href="' . esc_attr($x[2]) . '">' . esc_html($x[3]) . '</a>' : '') . '</p></details>';
    return $out . '</div></section>';
}

/** "Recently viewed" rail. Filled by sf.js from this browser's own storage; nothing is sent to the server. Hidden when empty. */
function sf_recent() {
    static $done = false; if ($done) return ''; $done = true;
    return '<section class="sf-sec" data-sf-recent hidden aria-labelledby="recent-h"><h2 id="recent-h" class="sf-h2">Recently viewed</h2><ul class="sf-rail"></ul></section>';
}

function sf_movie_page($m) {
    return sf_movie_header($m) . sf_where_to_watch($m) . sf_scenes($m) . sf_ad_slot(1) . sf_movie_similar($m) . sf_newsletter() . sf_movie_about($m) . sf_movie_faq($m)
        . sf_movie_products($m) . (sf_night_for($m) ? sf_movie_night() : '') . sf_prime_module() . sf_ad_slot(2) . sf_explore($m) . sf_recent() . sf_save_cta($m);
}

/**
 * Phone-only action bar: watch, shop (only when the page has a shop block), save.
 * Every button is a plain link or the save toggle; nothing opens by itself.
 */
function sf_sticky_cta($m) {
    if (!$m || !sf_mon('sticky')) return '';
    $primary = '<a href="#watch" class="sf-btn" data-ev="where_to_watch_click" data-label="sticky" data-pos="sticky">' . sf_ab_span('watch') . '</a>';
    $amazon = null;
    foreach (sf_fresh_rows($m['id']) as $r) if (!empty($r['p']['amazon'])) { $amazon = $r; break; }
    $note = '<span class="sf-sticky__n" data-paid-note' . (sf_default_tag() ? '' : ' hidden') . '>paid link</span>';
    if ($amazon) {
        $href = $amazon['url'] ?: sf_search_url($amazon['p']['search'], $m['title'], $m['year']);
        $primary = sf_amz_link($href, '<span>View on Prime Video ↗</span>' . $note, 'streaming_provider_click', $amazon['p']['slug'] . ':' . $amazon['type'], 'sf-btn', 'sticky');
    } elseif (sf_mon('sticky_primary') === 'prime') {
        foreach (sf_providers() as $p) if (!empty($p['amazon']) && !empty($p['search'])) {
            $primary = sf_amz_link(sf_search_url($p['search'], $m['title'], $m['year']), '<span>Check Prime Video ↗</span>' . $note, 'streaming_provider_click', 'prime-video:search', 'sf-btn', 'sticky');
            break;
        }
    }
    $shop = '';
    if (sf_mon('products') && sf_products($m['slug'])) $shop = '#shop'; elseif (sf_mon('night') && sf_night_for($m)) $shop = '#movie-night';
    return '<div class="sf-sticky" role="region" aria-label="Quick actions">' . $primary
        . ($shop ? '<a href="' . $shop . '" class="sf-btn sf-btn--ghost" data-ev="internal_cta" data-label="sticky-shop" data-pos="sticky">Shop</a>' : '')
        . sf_save_button($m, 'sf-btn sf-btn--ghost', true) . '</div>';
}

/** Action bar for shopping guides: jump to the products, or back to discovery. */
function sf_sticky_shop() {
    if (!sf_mon('sticky')) return '';
    return '<div class="sf-sticky" role="region" aria-label="Quick actions"><a href="#shop" class="sf-btn" data-ev="internal_cta" data-label="sticky-shop" data-pos="sticky">' . esc_html(sf_mon('cta_shop')) . '</a>'
        . '<a href="' . esc_url(sf_page_url('find')) . '" class="sf-btn sf-btn--ghost" data-ev="internal_cta" data-label="sticky-find" data-pos="sticky">Find a movie</a></div>';
}

function sf_featured_scenes($a = []) {
    $a += ['count' => 6, 'layout' => 'row'];
    $row = $a['layout'] === 'row';
    $out = ''; $n = 0;
    foreach (sf_catalogue() as $m) {
        if (!$m['featured'] || !$m['scenes']) continue;
        if ($n++ >= (int) $a['count']) break;
        $s = $m['scenes'][0]; $h = sf_hue($m['slug']);
        $img = empty($s['image']) && !empty($m['poster']) ? $m['poster'] : sf_scene_image($m, $s); $smf = 'assets/posters-sm/' . $m['slug'] . '.webp';
        $set = strpos($img, '/assets/posters/') !== false && is_readable(SF_DIR . $smf) ? ' srcset="' . esc_url(SF_URL . $smf) . ' 300w, ' . esc_url($img) . ' 600w" sizes="(max-width: 900px) 70vw, 352px"' : '';
        // Image card: the movie's backdrop (or the scene's own picture) under a dark gradient, with one line of what happens.
        $out .= $row
            ? sprintf('<li><a href="%s" class="sf-scard sf-scard--img" style="--sf-a:hsl(%d 46%% 30%%);--sf-b:hsl(%d 50%% 10%%)" data-ev="internal_cta" data-label="home-scene"><img class="sf-scard__i" src="%s"%s alt="" loading="lazy" decoding="async"><span class="sf-scard__k">The scene</span><span class="sf-scard__t">%s</span><span class="sf-scard__d">%s</span><span class="sf-scard__m">%s (%d) · Read the scene →</span></a></li>',
                esc_url($m['url'] . '#' . $s['slug']), $h, ($h + 40) % 360, esc_url($img), $set, esc_html($s['title']), esc_html(wp_trim_words($s['what'], 16, '…')), esc_html($m['title']), $m['year'])
            : '<li><a href="' . esc_url($m['url'] . '#' . $s['slug']) . '" class="sf-card sf-pad-s sf-linkcard" data-ev="internal_cta" data-label="home-scene"><span class="sf-linkcard__t">' . esc_html($s['title']) . '</span><span class="sf-muted sf-small">' . esc_html($m['title']) . ' (' . (int) $m['year'] . ')</span></a></li>';
    }
    if (!$out) return '';
    return $row ? '<div class="sf-railwrap"><button type="button" class="sf-rail__btn" data-dir="-1" aria-label="Scroll back">‹</button><ul class="sf-rail sf-rail--wide">' . $out . '</ul><button type="button" class="sf-rail__btn" data-dir="1" aria-label="Scroll forward">›</button></div>' : '<ul class="sf-cards sf-cards--3">' . $out . '</ul>';
}

function sf_scene_links($a = []) {
    $a += ['count' => 40];
    $out = '<ul class="sf-links2">'; $n = 0;
    foreach (sf_catalogue() as $m) {
        foreach ($m['scenes'] as $s) {
            if (!empty($s['spoilers'])) continue;
            if ($n++ >= (int) $a['count']) break 2;
            $out .= '<li><a href="' . esc_url($m['url'] . '#' . $s['slug']) . '" data-ev="internal_cta" data-label="find-popular"><span class="sf-u">' . esc_html($s['title']) . '</span> <span class="sf-muted sf-small">— ' . esc_html($m['title']) . ' (' . (int) $m['year'] . ')</span></a></li>';
            break;
        }
    }
    return $out . '</ul>';
}

function sf_mood_chips($a = []) {
    $a += ['style' => 'chips'];
    $terms = get_terms(['taxonomy' => 'sf_mood', 'hide_empty' => true, 'orderby' => 'term_order']);
    if (is_wp_error($terms) || !$terms) return '';
    if ($a['style'] === 'cards') {
        $out = '<ul class="sf-cards sf-cards--2">';
        foreach ($terms as $t) $out .= '<li><a class="sf-card sf-pad-s sf-linkcard" href="' . esc_url(get_term_link($t)) . '"><span class="sf-linkcard__t">' . esc_html($t->name) . '</span><span class="sf-muted sf-small">' . esc_html($t->description) . ' · ' . (int) $t->count . ' movies</span></a></li>';
        return $out . '</ul>';
    }
    $out = '<ul class="sf-chips">';
    foreach ($terms as $t) $out .= '<li><a class="sf-chip" href="' . esc_url(get_term_link($t)) . '">' . esc_html($t->name) . '</a></li>';
    return $out . '</ul>';
}

function sf_collection_cards($a = []) {
    $a += ['show' => 'curated', 'slugs' => ''];
    $want = array_filter(array_map('trim', explode(',', (string) $a['slugs'])));
    $out = '';
    foreach (sf_collections() as $c) {
        if ($want ? !in_array($c['slug'], $want, true) : (($a['show'] === 'curated' && $c['like']) || ($a['show'] === 'like' && !$c['like']))) continue;
        $out .= '<li><a href="' . esc_url($c['url']) . '" class="sf-card sf-pad-s sf-linkcard" data-ev="collection_click" data-label="collection-card"><span class="sf-linkcard__t">' . esc_html($c['title']) . '</span><span class="sf-muted sf-small">' . count($c['items']) . ' movies</span></a></li>';
    }
    return $out ? '<ul class="sf-cards sf-cards--2">' . $out . '</ul>' : '';
}

function sf_guide_cards($a = []) {
    $out = '';
    foreach (sf_guides() as $g) $out .= '<li><a href="' . esc_url($g['url']) . '" class="sf-card sf-pad-s sf-linkcard"><span class="sf-linkcard__t">' . esc_html($g['title']) . '</span><span class="sf-muted sf-small">' . esc_html($g['description']) . '</span></a></li>';
    return $out ? '<ul class="sf-stack">' . $out . '</ul>' : '';
}

/** Horizontal movie cards used inside guides and collections. $items = [['movie'=>slug,'note'=>...]] */
function sf_movie_rows($items, $numbered = false, $cta = 'guide-movie') {
    $out = '';
    foreach ($items as $i => $it) {
        $m = sf_movie_by_slug($it['movie']);
        if (!$m) continue;
        $out .= '<li class="sf-card sf-row"><div class="sf-row__p">' . sf_poster($m) . '</div><div class="sf-row__b">'
            . '<a class="sf-row__t" href="' . esc_url($m['url']) . '" data-ev="movie_card_click" data-pos="' . esc_attr($cta) . '" data-movie="' . esc_attr($m['slug']) . '" data-label="' . esc_attr($cta) . '">' . ($numbered ? ($i + 1) . '. ' : '') . esc_html($m['title']) . ' <span class="sf-muted">(' . (int) $m['year'] . ($m['rating'] ? ' · ' . esc_html($m['rating']) : '') . ')</span></a>'
            . (!empty($it['note']) ? '<span class="sf-row__n">' . esc_html($it['note']) . '</span>' : '')
            . '<span class="sf-muted sf-small sf-clamp">' . esc_html($m['synopsis']) . '</span>'
            . '<a class="sf-small" href="' . esc_url($m['url']) . '#watch" data-ev="where_to_watch_click" data-pos="' . esc_attr($cta) . '" data-movie="' . esc_attr($m['slug']) . '" data-label="row">Where to watch ' . esc_html($m['title']) . '</a>'
            . ' <span class="sf-small sf-muted" aria-hidden="true">·</span> <a class="sf-small" href="' . esc_url(sf_like_url($m)) . '" data-ev="related_movie_click" data-pos="' . esc_attr($cta) . '" data-label="row-more">Movies like ' . esc_html($m['title']) . '</a></div></li>';
    }
    return $out ? '<ul class="sf-stack sf-rows">' . $out . '</ul>' : '';
}

function sf_watchlist() {
    return '<div data-sf-watchlist><p class="sf-muted" data-empty>Your watchlist is empty. Tap “Save to watchlist” on any movie page — no account needed, it stays on this device.</p><ul class="sf-stack" data-list></ul></div>';
}

function sf_disclosure() {
    return '<p class="sf-note">' . esc_html(SF_DISCLOSURE) . ' <a href="' . esc_url(home_url('/affiliate-disclosure/')) . '">How we make money</a></p>';
}

/* ---------- shortcodes (every block works in any editor, with or without Elementor) ---------- */
add_action('init', function () {
    $movie = function ($fn) { return function ($a) use ($fn) { $a = (array) $a; return $fn(sf_context_movie($a['movie'] ?? ''), $a); }; };
    add_shortcode('sf_finder', function ($a) { return sf_finder((array) $a); });
    add_shortcode('sf_search', function ($a) { return sf_search_form((array) $a); });
    add_shortcode('sf_movie_grid', function ($a) {
        $a = shortcode_atts(['source' => 'featured', 'mood' => '', 'slugs' => '', 'count' => 12, 'columns' => 6, 'layout' => 'grid', 'title' => ''], $a);
        $all = sf_catalogue();
        if ($a['source'] === 'slugs') $all = array_filter(array_map('sf_movie_by_slug', array_map('trim', explode(',', $a['slugs']))));
        elseif ($a['source'] === 'mood') $all = array_filter($all, function ($m) use ($a) { return in_array($a['mood'], $m['moods'], true); });
        elseif ($a['source'] === 'featured') $all = array_filter($all, function ($m) { return $m['featured']; });
        $list = array_slice(array_values($all), 0, max(1, (int) $a['count']));
        if ($a['layout'] !== 'row') return sf_grid($list, $a['columns'], 'grid-' . $a['source']);
        $term = $a['source'] === 'mood' ? get_term_by('slug', $a['mood'], 'sf_mood') : null;
        $more = $term ? get_term_link($term) : ($a['source'] === 'slugs' ? '' : get_post_type_archive_link('sf_movie'));
        return sf_rail($list, $a['title'] ?: ($term ? $term->name : ''), is_string($more) ? $more : '', 'rail-' . ($a['mood'] ?: $a['source']));
    });
    add_shortcode('sf_featured_scenes', function ($a) { return sf_featured_scenes((array) $a); });
    add_shortcode('sf_scene_links', function ($a) { return sf_scene_links((array) $a); });
    add_shortcode('sf_moods', function ($a) { return sf_mood_chips((array) $a); });
    add_shortcode('sf_collections', function ($a) { return sf_collection_cards((array) $a); });
    add_shortcode('sf_guides', function ($a) { return sf_guide_cards((array) $a); });
    add_shortcode('sf_watchlist', 'sf_watchlist');
    add_shortcode('sf_poster_wall', 'sf_poster_wall');
    add_shortcode('sf_disclosure', 'sf_disclosure');
    add_shortcode('sf_movie_cards', function ($a) {
        $a = shortcode_atts(['slugs' => ''], $a);
        return sf_movie_rows(array_map(function ($s) { return ['movie' => trim($s)]; }, explode(',', $a['slugs'])));
    });
    add_shortcode('sf_recent', 'sf_recent');
    add_shortcode('sf_count', function ($a) { $a = shortcode_atts(['of' => 'movies'], $a); $c = sf_counts(); return (string) (int) ($c[$a['of']] ?? 0); });
    add_shortcode('sf_movie_header', $movie(function ($m) { return sf_movie_header($m); }));
    add_shortcode('sf_where_to_watch', $movie('sf_where_to_watch'));
    add_shortcode('sf_scenes', $movie('sf_scenes'));
    add_shortcode('sf_movie_about', $movie(function ($m) { return sf_movie_about($m); }));
    add_shortcode('sf_similar', $movie('sf_movie_similar'));
    add_shortcode('sf_save_cta', $movie(function ($m) { return sf_save_cta($m); }));
});

// Home page: the visitor's own "Recently viewed" row under the page content (hidden until there is something to show).
add_filter('the_content', function ($c) { return is_front_page() && in_the_loop() && is_main_query() ? $c . sf_recent() : $c; }, 20);

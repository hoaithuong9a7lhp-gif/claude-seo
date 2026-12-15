<?php
/**
 * Conversion layer: card actions, sticky bar, Amazon product modules, the Prime module and discovery links.
 *
 * Ground rules (same as affiliate.php):
 *  - Products exist only when the site owner pastes a real Amazon link. Nothing here invents a product or an ASIN.
 *  - No prices, ratings, discounts or stock claims: there is no licensed Amazon data feed behind this site.
 *  - A category tile is worded as what it is: an Amazon search.
 *  - Empty modules render nothing.
 *  - Amazon is never the only next step: every block sits beside on-site discovery links.
 */
if (!defined('ABSPATH')) exit;

/** Monetization settings with defaults. sf_mon('key') reads one value. */
function sf_mon($key = null) {
    static $o = null;
    if ($o === null) $o = wp_parse_args((array) get_option('sf_mon', []), [
        'cards' => 1, 'sticky' => 1, 'sticky_primary' => 'prime', 'products' => 1, 'night' => 1, 'night_on' => 'scenes', 'prime' => 1, 'prime_verified' => 0,
        'prime_url' => 'https://www.amazon.com/amazonprime', 'fb' => 1, 'explore' => 1, 'paid_only' => 1,
        'cta_watch' => 'Where to Watch', 'cta_more' => 'More Like This', 'cta_shop' => 'Shop on Amazon', 'cta_product' => 'Check Price on Amazon', 'cta_prime' => 'Explore Amazon Prime', 'cta_disc' => 'Blu-ray & DVD', 'cta_prime_search' => 'Check {title} on Prime Video',
    ]);
    return $key === null ? $o : ($o[$key] ?? null);
}

/** Wording that may be A/B tested, per slot. Every option describes the same destination truthfully. */
function sf_cta_presets() {
    return [
        'watch' => ['Where to Watch', 'Find Streaming Options', 'Check Prime Video', 'See Where to Watch'],
        'product' => ['Check Price on Amazon', 'View on Amazon', 'Shop on Amazon'],
        'disc' => ['Blu-ray & DVD', 'Own This Movie', 'Browse Blu-ray Editions'],
        // The big button when nothing is verified. It opens a Prime Video search, so every option says "check" or "options", never "watch".
        'prime' => ['Check {title} on Prime Video', 'Check availability on Prime Video', 'See today\'s options on Prime Video'],
    ];
}
function sf_cta_text($slot) {
    $map = ['watch' => 'cta_watch', 'product' => 'cta_product', 'disc' => 'cta_disc', 'prime' => 'cta_prime_search'];
    return (string) sf_mon($map[$slot]);
}
/** Text node that the A/B script may swap. Server output is always variant A, so cached pages stay valid. */
function sf_ab_span($slot) { return '<span data-ab="' . esc_attr($slot) . '">' . esc_html(sf_cta_text($slot)) . '</span>'; }

function sf_paid_note($text = '(paid link)') { return '<span class="sf-small sf-muted" data-paid-note' . (sf_default_tag() ? '' : ' hidden') . '>' . esc_html($text) . '</span>'; }

/** Direct amazon.* link. The tracking ID is added here and may be swapped per campaign by sf.js. */
function sf_amz_link($href, $inner, $event, $label, $class = 'sf-btn', $pos = '') {
    $tag = sf_default_tag();
    return sprintf('<a href="%s" target="_blank" rel="%s" class="%s" data-ev="%s" data-label="%s"%s data-amz>%s</a>', esc_url(sf_with_tag($href, $tag)),
        $tag ? 'sponsored nofollow noopener' : 'nofollow noopener', esc_attr($class), esc_attr($event), esc_attr($label), $pos ? ' data-pos="' . esc_attr($pos) . '"' : '', $inner);
}

/** Verified availability rows that are still fresh, for one country. */
function sf_fresh_rows($id, $country = 'US') {
    $providers = [];
    foreach (sf_providers() as $p) $providers[$p['slug']] = $p;
    $cutoff = gmdate('Y-m-d', time() - SF_FRESH_DAYS * DAY_IN_SECONDS);
    $rows = [];
    foreach ((array) (get_post_meta($id, '_sf_availability', true) ?: []) as $r) {
        if (($r['country'] ?? '') !== $country || ($r['date'] ?? '') < $cutoff || !isset($providers[$r['provider']])) continue;
        $rows[] = $r + ['p' => $providers[$r['provider']]];
    }
    return $rows;
}

/** URL of the "movies like X" collection when there is one, else the similar block on the movie page. */
function sf_like_url($m) {
    static $map = null;
    if ($map === null) { $map = []; foreach (sf_collections() as $c) if ($c['like']) $map[$c['slug']] = $c['url']; }
    return $map['movies-like-' . preg_replace('/-\d{4}$/', '', $m['slug'])] ?? $m['url'] . '#similar';
}

/* ------------------------------------------------------------------ products */

function sf_shop_cats() {
    return [
        'popcorn' => ['Popcorn makers', 'popcorn maker', 'Air poppers, stovetop pans and microwave bowls.'],
        'snacks' => ['Snack accessories', 'movie night snack trays popcorn bowls', 'Bowls, trays and seasoning for the sofa.'],
        'projectors' => ['Projectors', 'home projector', 'For a bigger picture than the TV gives you.'],
        'soundbars' => ['Soundbars', 'soundbar', 'Clearer dialogue than built-in TV speakers.'],
        'streaming' => ['Streaming devices', 'streaming media player', 'Sticks and boxes that add apps to any TV.'],
        'theater' => ['Home theater accessories', 'home theater accessories', 'Screens, mounts, cables and bias lighting.'],
        'blankets' => ['Blankets', 'throw blanket', 'Because the film is always longer than you think.'],
        'trivia' => ['Movie trivia games', 'movie trivia game', 'Something to argue about once the credits roll.'],
        'collectibles' => ['Collectible movie editions', 'steelbook blu-ray collector edition', 'Steelbooks and box sets for the shelf.'],
        'discs' => ['Blu-ray & DVD', 'comedy movies blu-ray', 'Own it instead of chasing it between services.'],
        'gifts' => ['Gifts for movie fans', 'gifts for movie lovers', 'Ideas for the person who quotes everything.'],
        'other' => ['Other', '', ''],
    ];
}
function sf_night_cats() { return ['popcorn', 'snacks', 'projectors', 'soundbars', 'streaming', 'theater', 'blankets', 'trivia', 'collectibles']; }

/** Product library. Each row: id, name, url (amazon.*), cat, blurb, image, where[] (movie slugs, "night", "guide:slug"). */
function sf_products($where = null) {
    $all = array_values(array_filter((array) get_option('sf_products', []), function ($p) { return !empty($p['name']) && !empty($p['url']) && sf_is_amazon_url($p['url']); }));
    if ($where === null) return $all;
    return array_values(array_filter($all, function ($p) use ($where) { return in_array($where, (array) ($p['where'] ?? []), true); }));
}

function sf_product_cards($products, $pos) {
    if (!$products) return '';
    $cats = sf_shop_cats();
    $out = '<ul class="sf-prods">';
    foreach ($products as $p) {
        $cat = $cats[$p['cat'] ?? 'other'] ?? $cats['other'];
        $img = !empty($p['image'])
            ? '<img src="' . esc_url($p['image']) . '" alt="' . esc_attr($p['name']) . '" width="160" height="160" loading="lazy" decoding="async">'
            : '<span class="sf-prod__ph" aria-hidden="true">' . esc_html(mb_strtoupper(mb_substr($cat[0], 0, 1))) . '</span>';
        $out .= '<li class="sf-card sf-prod"><div class="sf-prod__i">' . $img . '</div><div class="sf-prod__b"><span class="sf-eyebrow">' . esc_html($cat[0]) . '</span><h3 class="sf-h3">' . esc_html($p['name']) . '</h3>'
            . (!empty($p['blurb']) ? '<p class="sf-small sf-muted">' . esc_html($p['blurb']) . '</p>' : '')
            . '<p class="sf-prod__c">' . sf_amz_link($p['url'], sf_ab_span('product') . ' <span aria-hidden="true">↗</span><span class="screen-reader-text">: ' . esc_html($p['name']) . '</span>', 'amazon_product_click', 'product:' . ($p['id'] ?? ''), 'sf-btn sf-btn--ghost', $pos) . ' ' . sf_paid_note() . '</p></div></li>';
    }
    return $out . '</ul>';
}

function sf_shop_note() {
    return '<p class="sf-note">We don\'t show prices or star ratings because they change; see the current ones on Amazon. <span data-paid-note' . (sf_default_tag() ? '' : ' hidden') . '>' . esc_html(SF_DISCLOSURE) . ' <a href="' . esc_url(home_url('/affiliate-disclosure/')) . '">How we make money</a></span></p>';
}

/** Products assigned to one movie. Renders nothing when there are none. */
function sf_movie_products($m, $a = []) {
    if (!$m || !sf_mon('products')) return '';
    $items = sf_products($m['slug']);
    if (!$items) return '';
    return '<section id="shop" class="sf-sec" aria-labelledby="shop-h"><h2 id="shop-h" class="sf-h2">For fans of ' . esc_html($m['title']) . '</h2>' . sf_product_cards($items, 'movie-products') . sf_shop_note() . '</section>';
}

/** Category tiles: clearly labelled Amazon searches, used where no product has been picked yet. */
function sf_shop_tiles($keys, $pos = 'night-category') {
    $cats = sf_shop_cats(); $out = '';
    foreach ($keys as $k) {
        if (empty($cats[$k][1])) continue;
        [$name, $term, $blurb] = $cats[$k];
        $out .= '<li>' . sf_amz_link('https://www.amazon.com/s?k=' . str_replace('%20', '+', rawurlencode($term)),
            '<span class="sf-cat__t">' . esc_html($name) . '</span><span class="sf-cat__d">' . esc_html($blurb) . '</span><span class="sf-cat__c">Shop on Amazon ↗ ' . sf_paid_note() . '</span>', 'amazon_product_click', 'category:' . $k, 'sf-card sf-cat', $pos) . '</li>';
    }
    return $out ? '<ul class="sf-cats">' . $out . '</ul>' : '';
}

function sf_movie_night($a = []) {
    if (!sf_mon('night')) return '';
    $a = (array) $a + ['title' => 'Make It a Movie Night', 'subtitle' => 'Everything you need for the perfect night in.', 'where' => 'night', 'cats' => ''];
    $keys = array_filter(array_map('trim', explode(',', (string) $a['cats']))) ?: sf_night_cats();
    $picked = array_values(array_filter(sf_products($a['where']), function ($p) use ($keys) { return in_array($p['cat'] ?? 'other', $keys, true) || $p['cat'] === 'other'; }));
    $have = array_unique(wp_list_pluck($picked, 'cat'));
    $tiles = sf_shop_tiles(array_values(array_diff($keys, $have)));
    if (!$picked && !$tiles) return '';
    $out = '<section id="movie-night" class="sf-sec sf-night" aria-labelledby="night-h"><h2 id="night-h" class="sf-h2">' . esc_html($a['title']) . '</h2><p class="sf-muted">' . esc_html($a['subtitle']) . '</p>';
    $out .= sf_product_cards($picked, 'movie-night');
    if ($tiles) $out .= ($picked ? '<p class="sf-watch__g">More to browse</p>' : '') . $tiles . '<p class="sf-note">Each tile opens an Amazon search for that category. We have not picked or tested individual products there.</p>';
    return $out . sf_shop_note() . '</section>';
}

/** Prime membership module. Shown only with a tracking ID: its one purpose is a referral, and it says so. */
function sf_prime_module($a = []) {
    $tag = sf_default_tag(); $url = (string) sf_mon('prime_url');
    if (!sf_mon('prime') || !$tag || !sf_is_amazon_url($url)) return '';
    $out = '<section class="sf-card sf-pad sf-primebox" aria-labelledby="prime-h"><div><h2 id="prime-h" class="sf-h3">Planning your next movie night?</h2><p class="sf-muted sf-small">Explore Prime membership benefits, entertainment and more.</p></div>';
    $out .= '<div>' . sf_amz_link($url, esc_html(sf_mon('cta_prime')) . ' <span aria-hidden="true">↗</span>', 'amazon_prime_click', 'prime:module', 'sf-btn sf-btn--ghost', 'prime-module') . '</div>';
    $out .= '<p class="sf-note">' . sf_paid_note() . ' Prime does not include every film: check each title before you watch.' . (sf_mon('prime_verified') ? ' Amazon may offer eligible new members a free trial; the length and terms are set by Amazon.' : '') . '</p>';
    return $out . '</section>';
}

/** On-site next steps. Keeps Amazon from ever being the only way forward and links the hubs from every movie page. */
function sf_explore($m = null) {
    if (!sf_mon('explore')) return '';
    $link = function ($url, $text, $label, $event = 'internal_cta', $extra = '') { return '<li><a class="sf-chip" href="' . esc_url($url) . '" data-ev="' . $event . '" data-label="' . esc_attr($label) . '" data-pos="explore"' . $extra . '>' . esc_html($text) . '</a></li>'; };
    $out = '<section class="sf-sec" aria-labelledby="explore-h"><h2 id="explore-h" class="sf-h2">Find your next movie</h2><ul class="sf-chips">';
    $out .= $link(sf_page_url('find'), 'Find a movie by describing a scene', 'explore-find');
    $hub = (int) get_option('sf_page_moods');
    $out .= $link($hub ? get_permalink($hub) : get_post_type_archive_link('sf_movie'), 'Discover more comedies', 'explore-comedy');
    foreach (array_slice($m['mood_terms'] ?? [], 0, 2) as $t) $out .= $link(get_term_link($t['slug'], 'sf_mood'), 'More ' . strtolower($t['name']) . ' movies', 'explore-mood');
    $out .= $link(get_post_type_archive_link('sf_collection'), 'What should I watch tonight?', 'explore-collections', 'collection_click');
    $quiz = (int) get_option('sf_page_quiz');
    if ($quiz && get_post_status($quiz) === 'publish') $out .= $link(get_permalink($quiz), 'Guess the movie', 'explore-quiz');
    $out .= $link(add_query_arg('sf_random', '1', home_url('/')), 'Pick a random movie', 'explore-random', 'internal_cta', ' rel="nofollow"');
    $shop = get_page_by_path('movie-night-essentials', OBJECT, 'sf_guide');
    if ($shop && $shop->post_status === 'publish' && !sf_is_empty_shop_guide($shop->ID)) $out .= $link(get_permalink($shop), 'Movie night essentials', 'explore-shop-guide');
    return $out . '</ul></section>';
}

// "Pick a random movie": a real redirect to one curated movie page. The link is nofollow and the URL is never indexed.
add_action('template_redirect', function () {
    if (empty($_GET['sf_random'])) return;
    $all = sf_catalogue();
    if (!$all) return;
    nocache_headers();
    wp_safe_redirect($all[array_rand($all)]['url'], 302);
    exit;
});

/* ------------------------------------------------------------------ guess the movie */

/** Small quiz built from the site's own scene notes. No scores are stored anywhere. */
function sf_quiz($a = []) {
    $a = (array) $a + ['count' => 8];
    $pool = [];
    foreach (sf_catalogue() as $m) {
        foreach ($m['scenes'] as $s) {
            // skip spoilers and any description that gives the title away
            if (!empty($s['spoilers']) || stripos($s['what'] . ' ' . $s['title'], preg_replace('/^(the|a|an) /i', '', $m['title'])) !== false) continue;
            $pool[] = ['q' => $s['what'], 't' => $m['title'], 'y' => (int) $m['year'], 'u' => $m['url'] . '#' . $s['slug']];
            break;
        }
    }
    if (count($pool) < 4) return '';
    return '<div class="sf-card sf-pad sf-quiz" data-sf-quiz="' . esc_attr(wp_json_encode($pool)) . '" data-count="' . (int) $a['count'] . '"><p class="sf-muted">Read the scene, pick the film. ' . (int) min($a['count'], count($pool)) . ' rounds, no sign-up, nothing is saved.</p>'
        . '<p><button type="button" class="sf-btn" data-quiz-start>Start the quiz</button></p><noscript><p class="sf-note">The quiz needs JavaScript. You can still browse every scene from the movie pages.</p></noscript></div>';
}

add_action('init', function () {
    add_shortcode('sf_movie_night', 'sf_movie_night');
    add_shortcode('sf_prime', 'sf_prime_module');
    add_shortcode('sf_quiz', 'sf_quiz');
    add_shortcode('sf_explore', function () { return sf_explore(sf_context_movie()); });
    add_shortcode('sf_shop_tiles', function ($a) { $a = shortcode_atts(['cats' => ''], $a); return sf_shop_tiles(array_filter(array_map('trim', explode(',', $a['cats']))), 'guide-category') . sf_shop_note(); });
    add_shortcode('sf_products', function ($a) {
        $a = shortcode_atts(['where' => ''], $a);
        $items = sf_products($a['where']);
        return $items ? sf_product_cards($items, 'guide-products') . sf_shop_note() : '';
    });
    add_shortcode('sf_movie_products', function ($a) { $a = (array) $a; return sf_movie_products(sf_context_movie($a['movie'] ?? '')); });
    // Disc links for a list of films: a search in Movies & TV, never a claim that an edition exists.
    add_shortcode('sf_disc_links', function ($a) {
        $a = shortcode_atts(['slugs' => ''], $a); $out = '';
        foreach (array_filter(array_map('trim', explode(',', $a['slugs']))) as $s) {
            if (!($m = sf_movie_by_slug($s))) continue;
            $out .= '<li class="sf-card sf-pad-s sf-disc"><a class="sf-linkcard__t" href="' . esc_url($m['url']) . '" data-ev="movie_card_click" data-label="guide-disc" data-movie="' . esc_attr($m['slug']) . '">' . esc_html($m['title']) . ' <span class="sf-muted">(' . (int) $m['year'] . ')</span></a>'
                . '<span class="sf-muted sf-small sf-clamp">' . esc_html($m['synopsis']) . '</span><span>' . sf_amz_link(sf_fill_template('https://www.amazon.com/s?k={q}&i=movies-tv', $m), 'Search Blu-ray &amp; DVD on Amazon ↗', 'amazon_product_click', 'amazon:disc', 'sf-link', 'guide-disc') . ' ' . sf_paid_note() . '</span></li>';
        }
        return $out ? '<ul class="sf-stack">' . $out . '</ul><p class="sf-note">These are searches in Amazon\'s Movies &amp; TV store. We have not confirmed which editions are in print.</p>' : '';
    });
});

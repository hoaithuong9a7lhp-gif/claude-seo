<?php
/**
 * Affiliate links tool: extra Amazon buttons, partner programmes and a paste-a-list tool for per-movie links.
 *
 * Rules kept from affiliate.php:
 *  - every link is a direct link the visitor clicks; nothing redirects, cloaks or opens by itself;
 *  - paid links are rel="sponsored" and labelled "(paid link)";
 *  - a search link is never worded as proof that a film is on a service. Only a link you paste for one
 *    movie (after checking it yourself) is worded "Open on …".
 */
if (!defined('ABSPATH')) exit;

function sf_amz_extras() {
    return wp_parse_args((array) get_option('sf_amz_extras', []), ['rent' => 1, 'disc' => 1, 'prime' => 1, 'prime_url' => 'https://www.amazon.com/tryprimefree']);
}

/** Partner programmes: [slug, name, label, url template, on]. */
function sf_partners() {
    return array_values(array_filter((array) get_option('sf_partners', []), function ($p) { return !empty($p['slug']) && !empty($p['name']); }));
}

function sf_is_amazon_url($url) {
    return (bool) preg_match('/(^|\.)amazon\.(com|co\.uk|ca|com\.au)$/', (string) wp_parse_url($url, PHP_URL_HOST));
}

/** {title} {year} {q} are URL-encoded once; {title2} {q2} twice, for a destination nested inside a network deep link. */
function sf_fill_template($tpl, $m) {
    $enc = function ($s) { return str_replace('%20', '+', rawurlencode($s)); };
    $q = trim($m['title'] . ' ' . ($m['year'] ?: ''));
    return strtr($tpl, ['{title2}' => rawurlencode($enc($m['title'])), '{q2}' => rawurlencode($enc($q)), '{title}' => $enc($m['title']), '{q}' => $enc($q), '{year}' => (string) $m['year']]);
}

function sf_movie_links($id) {
    return array_filter((array) (get_post_meta($id, '_sf_links', true) ?: []));
}

/** "More ways to watch" row inside the where-to-watch card. Returns '' when nothing is switched on. */
function sf_more_ways($m, $country = 'US', $main_is_search = false) {
    $tag = sf_default_tag();
    $own = sf_movie_links($m['id']);
    $x = sf_amz_extras();
    $paid = '<span class="sf-small sf-muted">(paid link)</span>';
    $a = function ($href, $label, $ev_label, $is_paid, $amz = false, $class = 'sf-chip', $ev = 'streaming_provider_click', $ab = '') use ($paid) {
        return sprintf('<a href="%s" target="_blank" rel="%s" class="%s" data-ev="%s" data-label="%s"%s>%s ↗</a>',
            esc_url($href), $is_paid ? 'sponsored nofollow noopener' : 'nofollow noopener', esc_attr($class), $ev, esc_attr($ev_label), $amz ? ' data-amz' : '',
            ($ab ? sf_ab_span($ab) : esc_html($label)) . ($amz ? ' <span class="sf-small sf-muted" data-paid-note' . ($is_paid ? '' : ' hidden') . '>(paid link)</span>' : ($is_paid ? ' ' . $paid : '')));
    };
    $items = []; $partner_paid = false;
    foreach (sf_partners() as $p) {
        if (empty($p['on'])) continue;
        if (!empty($own[$p['slug']])) { $items[] = $a($own[$p['slug']], 'Open on ' . $p['name'], "partner:{$p['slug']}:direct", true); $partner_paid = true; }
        elseif (!empty($p['url'])) { $items[] = $a(sf_fill_template($p['url'], $m), $p['label'] ?: 'Search ' . $p['name'], "partner:{$p['slug']}:search", true); $partner_paid = true; }
    }
    if ($country === 'US') {
        if ($x['rent'] && !$main_is_search) $items[] = $a(sf_with_tag(sf_fill_template('https://www.amazon.com/s?k={q}&i=instant-video', $m), $tag), 'Rent or buy on Amazon', 'amazon:rent-buy', (bool) $tag, true);
        if ($x['disc']) $items[] = $a(sf_with_tag(sf_fill_template('https://www.amazon.com/s?k={q}&i=movies-tv', $m), $tag), sf_mon('cta_disc'), 'amazon:disc', (bool) $tag, true, 'sf-chip', 'amazon_product_click', 'disc');
    }
    $out = '';
    if ($items) $out .= '<p class="sf-watch__g">More ways to watch</p><ul class="sf-chips"><li>' . implode('</li><li>', $items) . '</li></ul>';
    // The Prime link only exists to earn a referral, so it is shown only once a tracking ID is set.
    // Free-trial wording appears only after the owner has confirmed the offer in Associates Central (Monetization > Modules).
    if ($country === 'US' && $x['prime'] && $tag && sf_is_amazon_url($x['prime_url'])) {
        $out .= sf_mon('prime_verified')
            ? '<p class="sf-prime">Not a Prime member? ' . $a(sf_with_tag($x['prime_url'], $tag), 'See the Prime free trial', 'amazon:prime-trial', true, true, 'sf-link', 'amazon_prime_click') . '<br><span class="sf-small sf-muted">Trial length and eligibility are set by Amazon. Prime does not include every film.</span></p>'
            : '<p class="sf-prime">Not a Prime member? ' . $a(sf_with_tag((string) sf_mon('prime_url'), $tag), sf_mon('cta_prime'), 'amazon:prime', true, true, 'sf-link', 'amazon_prime_click') . '<br><span class="sf-small sf-muted">Prime does not include every film: check this title before you join.</span></p>';
    }
    if ($partner_paid) $out .= '<p class="sf-note">We may earn a commission from links marked (paid link), at no extra cost to you.</p>';
    return $out;
}

/* ---------------------------------------------------------------- admin */

add_action('admin_menu', function () {
    add_submenu_page('scenefinder', 'Affiliate links', 'Affiliate links', 'manage_options', 'scenefinder-links', 'sf_links_page');
}, 20);

/** Find a movie from a slug, a page URL, "Title (Year)" or an exact title. Returns post ID or 0. */
function sf_find_movie_id($ref) {
    $ref = trim($ref);
    if ($ref === '') return 0;
    if (preg_match('#/movies/([^/?\#]+)#', $ref, $mm)) $ref = $mm[1];
    $p = get_page_by_path(sanitize_title($ref), OBJECT, 'sf_movie');
    if ($p) return (int) $p->ID;
    $year = 0; $title = $ref;
    if (preg_match('/^(.*?)\s*\((\d{4})\)$/', $ref, $mm)) { $title = $mm[1]; $year = (int) $mm[2]; }
    $q = ['post_type' => 'sf_movie', 'post_status' => 'publish', 'title' => $title, 'posts_per_page' => 5, 'fields' => 'ids', 'no_found_rows' => true];
    if ($year) $q['meta_query'] = [['key' => '_sf_year', 'value' => $year]];
    $ids = get_posts($q);
    return count($ids) === 1 ? (int) $ids[0] : 0; // an ambiguous title is not guessed
}

/**
 * Parse pasted lines "movie | partner | link" (| , tab or 2+ spaces). The partner may be left out:
 * an amazon.* link is filed under "amazon", any other link under the partner whose template uses the same site.
 */
function sf_parse_link_lines($text, $save) {
    $partners = [];
    foreach (sf_partners() as $p) $partners[$p['slug']] = $p;
    $report = ['saved' => 0, 'errors' => []];
    foreach (preg_split('/\R/', (string) $text) as $n => $line) {
        $line = trim($line);
        if ($line === '') continue;
        if (!preg_match('#https://\S+$#', $line, $um)) { $report['errors'][] = 'Line ' . ($n + 1) . ': no https:// link at the end.'; continue; }
        $url = esc_url_raw($um[0], ['https']);
        $rest = array_values(array_filter(array_map('trim', preg_split('/\s*[|\t]\s*|\s{2,}/', trim(substr($line, 0, -strlen($um[0])), " \t|,")))));
        $slug = isset($rest[1]) ? sanitize_title($rest[1]) : '';
        $id = sf_find_movie_id($rest[0] ?? '');
        if (!$id) { $report['errors'][] = 'Line ' . ($n + 1) . ': movie "' . ($rest[0] ?? '') . '" not found (or more than one match — use the page URL).'; continue; }
        if (sf_is_amazon_url($url)) $slug = 'amazon';
        elseif ($slug === 'amazon' || preg_match('/(^|\.)(amzn\.to|a\.co)$/', (string) wp_parse_url($url, PHP_URL_HOST))) { $report['errors'][] = 'Line ' . ($n + 1) . ': paste the full amazon.com link, not a short link.'; continue; }
        if (!$slug) {
            $host = preg_replace('/^www\./', '', (string) wp_parse_url($url, PHP_URL_HOST));
            foreach ($partners as $p) if ($host && preg_replace('/^www\./', '', (string) wp_parse_url($p['url'], PHP_URL_HOST)) === $host) $slug = $p['slug'];
        }
        if ($slug !== 'amazon' && !isset($partners[$slug])) { $report['errors'][] = 'Line ' . ($n + 1) . ': add the partner name after the movie (known: amazon' . ($partners ? ', ' . implode(', ', array_keys($partners)) : '') . ').'; continue; }
        if ($save) {
            $links = sf_movie_links($id);
            $links[$slug] = $slug === 'amazon' ? remove_query_arg(['tag', 'linkCode', 'linkId', 'ref_'], $url) : $url;
            update_post_meta($id, '_sf_links', $links);
        }
        $report['saved']++;
    }
    return $report;
}

add_action('admin_post_sf_links_save', function () {
    if (!current_user_can('manage_options')) wp_die('Not allowed.');
    check_admin_referer('sf_links');
    $msg = [];
    if (isset($_POST['sf_x'])) {
        $in = (array) wp_unslash($_POST['sf_x']);
        $url = esc_url_raw(trim((string) ($in['prime_url'] ?? '')), ['https']);
        update_option('sf_amz_extras', ['rent' => empty($in['rent']) ? 0 : 1, 'disc' => empty($in['disc']) ? 0 : 1, 'prime' => empty($in['prime']) ? 0 : 1, 'prime_url' => sf_is_amazon_url($url) ? remove_query_arg('tag', $url) : 'https://www.amazon.com/tryprimefree']);
        $rows = [];
        foreach ((array) wp_unslash($_POST['sf_p'] ?? []) as $r) {
            $name = sanitize_text_field($r['name'] ?? '');
            if ($name === '') continue;
            $tpl = trim((string) ($r['url'] ?? ''));
            $rows[] = ['slug' => sanitize_title($name), 'name' => $name, 'label' => sanitize_text_field($r['label'] ?? ''), 'url' => preg_match('#^https://#', $tpl) ? esc_url_raw(strtr($tpl, ['{' => '%7B', '}' => '%7D']), ['https']) : '', 'on' => empty($r['on']) ? 0 : 1];
        }
        foreach ($rows as &$r) $r['url'] = strtr($r['url'], ['%7B' => '{', '%7D' => '}']);
        update_option('sf_partners', $rows);
        $msg[] = 'Settings saved.';
    }
    if (!empty($_POST['sf_lines'])) {
        $rep = sf_parse_link_lines(sanitize_textarea_field(wp_unslash($_POST['sf_lines'])), true);
        $msg[] = $rep['saved'] . ' movie link(s) saved.';
        $msg = array_merge($msg, $rep['errors']);
    }
    set_transient('sf_links_msg', $msg, 60);
    wp_safe_redirect(admin_url('admin.php?page=scenefinder-links'));
    exit;
});

function sf_links_page() {
    $x = sf_amz_extras(); $tag = sf_default_tag();
    echo '<div class="wrap"><h1>Affiliate links</h1>';
    foreach ((array) get_transient('sf_links_msg') as $m) if ($m) echo '<div class="notice notice-info"><p>' . esc_html($m) . '</p></div>';
    delete_transient('sf_links_msg');
    if (!$tag) echo '<div class="notice notice-warning"><p>No Amazon tracking ID yet (SceneFinder &rsaquo; settings). Amazon buttons work as plain links and earn nothing until you add one.</p></div>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="sf_links_save">';
    wp_nonce_field('sf_links');

    echo '<h2>1. Amazon buttons on every movie page</h2><p class="description">Your tracking ID is added automatically. Shown to US visitors only (amazon.com).</p>';
    echo '<p><label><input type="checkbox" name="sf_x[rent]" value="1" ' . checked($x['rent'], 1, false) . '> &ldquo;Rent or buy on Amazon&rdquo; (search in the Prime Video store; hidden where the main button already does that search)</label><br>';
    echo '<label><input type="checkbox" name="sf_x[disc]" value="1" ' . checked($x['disc'], 1, false) . '> &ldquo;Blu-ray &amp; DVD&rdquo; (search in Movies &amp; TV)</label><br>';
    echo '<label><input type="checkbox" name="sf_x[prime]" value="1" ' . checked($x['prime'], 1, false) . '> &ldquo;See the Prime free trial&rdquo; (only shown once a tracking ID is set)</label></p>';
    echo '<p><label>Prime trial link <input class="regular-text code" name="sf_x[prime_url]" value="' . esc_attr($x['prime_url']) . '"></label><br><span class="description">Check this against the bounty link in Associates Central &rsaquo; Promotions &rsaquo; Bounties and paste that one here if it differs. Leave the tag off; it is added for you.</span></p>';

    echo '<h2>2. Other programmes (Paramount+, Hulu, Apple TV&hellip;)</h2><p class="description">One row per programme you were accepted into. Paste the link the network gives you (Impact, CJ, Partnerize) and put <code>{title}</code> where the movie name goes — the button then appears on every movie page as a labelled search link. Use <code>{title2}</code> when the name sits inside an already-encoded destination (<code>?u=https%3A%2F%2F&hellip;</code>). Also available: <code>{year}</code>, <code>{q}</code> (title + year). Leave the link empty to use the programme only for the per-movie links in step 3.</p>';
    echo '<table class="widefat striped" style="max-width:1100px"><thead><tr><th>On</th><th>Name</th><th>Button text</th><th>Link with {title}</th></tr></thead><tbody>';
    $rows = sf_partners();
    for ($i = 0; $i < count($rows) + 3; $i++) {
        $r = $rows[$i] ?? ['name' => '', 'label' => '', 'url' => '', 'on' => 1];
        printf('<tr><td><input type="checkbox" name="sf_p[%1$d][on]" value="1" %2$s></td><td><input name="sf_p[%1$d][name]" value="%3$s" placeholder="Paramount+"></td><td><input name="sf_p[%1$d][label]" value="%4$s" placeholder="Search Paramount+"></td><td><input class="large-text code" name="sf_p[%1$d][url]" value="%5$s" placeholder="https://…?q={title}"></td></tr>',
            $i, checked(!empty($r['on']), true, false), esc_attr($r['name']), esc_attr($r['label']), esc_attr($r['url']));
    }
    echo '</tbody></table><p class="description">Empty the name to delete a row.</p>';

    echo '<h2>3. Paste links for single movies</h2><p class="description">One per line: <code>movie | programme | link</code>. The movie can be its page URL, its slug, or <code>Title (Year)</code>. The programme can be left out for Amazon links. Separate with <code>|</code> or a tab, so you can paste straight from a spreadsheet. A pasted link replaces the search link for that movie and is worded &ldquo;Open on &hellip;&rdquo;, so only paste a link after opening it yourself.</p>';
    echo '<textarea class="large-text code" rows="8" name="sf_lines" placeholder="The Hangover (2009) | https://www.amazon.com/dp/XXXXXXXXXX&#10;white-chicks-2004 | paramount | https://…"></textarea>';
    submit_button('Save everything');
    echo '</form>';

    $ids = get_posts(['post_type' => 'sf_movie', 'post_status' => 'publish', 'meta_key' => '_sf_links', 'posts_per_page' => 200, 'fields' => 'ids', 'no_found_rows' => true]);
    echo '<h2>Movies with their own links (' . count($ids) . ')</h2>';
    if ($ids) {
        echo '<table class="widefat striped" style="max-width:1100px"><thead><tr><th>Movie</th><th>Programme</th><th>Link</th></tr></thead><tbody>';
        foreach ($ids as $id) foreach (sf_movie_links($id) as $slug => $url) echo '<tr><td><a href="' . esc_url(get_edit_post_link($id)) . '">' . esc_html(get_the_title($id)) . '</a></td><td>' . esc_html($slug) . '</td><td><code>' . esc_html($url) . '</code></td></tr>';
        echo '</tbody></table><p class="description">To change one, paste a new line for it above. To remove them, edit the movie and clear the &ldquo;Affiliate links&rdquo; box.</p>';
    }
    echo '</div>';
}

/* Per-movie box: same lines, without the movie column. */
add_action('add_meta_boxes', function () {
    add_meta_box('sf_movie_links', 'Affiliate links', function ($post) {
        $text = '';
        foreach (sf_movie_links($post->ID) as $slug => $url) $text .= "$slug | $url\n";
        echo '<p class="description">One per line: <code>programme | link</code> (<code>amazon</code> or a programme from SceneFinder &rsaquo; Affiliate links). Only links you opened and checked.</p><textarea class="widefat code" rows="3" name="sf_links_box">' . esc_textarea($text) . '</textarea>';
    }, 'sf_movie', 'normal');
});
add_action('save_post_sf_movie', function ($id) {
    if (!isset($_POST['sf_links_box'], $_POST['sf_nonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['sf_nonce'])), 'sf_save') || !current_user_can('edit_post', $id) || (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE)) return;
    $known = array_merge(['amazon'], wp_list_pluck(sf_partners(), 'slug'));
    $links = [];
    foreach (preg_split('/\R/', sanitize_textarea_field(wp_unslash($_POST['sf_links_box']))) as $l) {
        $p = array_map('trim', explode('|', $l, 2));
        if (count($p) !== 2) continue;
        $slug = sanitize_title($p[0]); $url = esc_url_raw($p[1], ['https']);
        if (!$url || !in_array($slug, $known, true) || ($slug === 'amazon') !== sf_is_amazon_url($url)) continue;
        $links[$slug] = $url;
    }
    if ($links) update_post_meta($id, '_sf_links', $links); else delete_post_meta($id, '_sf_links');
}, 20);

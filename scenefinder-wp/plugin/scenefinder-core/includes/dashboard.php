<?php
/**
 * Content health dashboard and the editorial approval gate.
 *
 * Every number on the dashboard is counted from this site's own database when the page is opened (cached 10 minutes).
 * Approval: a bulk-imported fact page stays noindex until an editor marks it "Reviewed", and it can only be marked
 * once it holds more than the imported one-line summary (see sf_review_ready()).
 */
if (!defined('ABSPATH')) exit;

/** Minimum a bulk page needs before it may be approved for indexing. */
function sf_review_ready($id) {
    $min = (int) apply_filters('sf_review_min_chars', 200);
    $cast = get_post_meta($id, '_sf_cast', true);
    return mb_strlen(trim((string) get_post_field('post_excerpt', $id))) >= $min && !empty($cast) && (int) get_post_meta($id, '_sf_year', true) > 0;
}

function sf_content_stats($fresh = false) {
    global $wpdb;
    if (!$fresh && is_array($c = get_transient('sf_content_stats'))) return $c;
    $P = $wpdb->posts; $M = $wpdb->postmeta;
    $mv = "p.post_type = 'sf_movie' AND p.post_status = 'publish'";
    $no = function ($key) use ($wpdb, $P, $M, $mv) { return (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $P p WHERE $mv AND NOT EXISTS (SELECT 1 FROM $M m WHERE m.post_id = p.ID AND m.meta_key = %s AND m.meta_value NOT IN ('', '0', 'a:0:{}'))", $key)); };
    $has = function ($key) use ($wpdb, $P, $M, $mv) { return (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $P p WHERE $mv AND EXISTS (SELECT 1 FROM $M m WHERE m.post_id = p.ID AND m.meta_key = %s AND m.meta_value NOT IN ('', '0', 'a:0:{}'))", $key)); };
    $s = ['at' => time(), 'types' => []];
    foreach ($wpdb->get_results("SELECT post_type t, post_status st, COUNT(*) n FROM $P WHERE post_type IN ('sf_movie','sf_collection','sf_guide') AND post_status IN ('publish','draft','pending','future','private') GROUP BY post_type, post_status") as $r) $s['types'][$r->t][$r->st] = (int) $r->n;
    $s['movies'] = (int) ($s['types']['sf_movie']['publish'] ?? 0);
    $s['bulk'] = $has('_sf_bulk');
    $s['curated'] = $s['movies'] - $s['bulk'];
    $s['reviewed'] = (int) $wpdb->get_var("SELECT COUNT(*) FROM $P p JOIN $M b ON b.post_id = p.ID AND b.meta_key = '_sf_bulk' JOIN $M r ON r.post_id = p.ID AND r.meta_key = '_sf_reviewed' AND r.meta_value = '1' WHERE $mv");
    $s['index_all'] = (bool) get_option('sf_index_bulk', 0);
    $s['indexable'] = $s['index_all'] ? $s['movies'] : $s['curated'] + $s['reviewed'];
    $s['noindex'] = $s['movies'] - $s['indexable'];
    $c = sf_counts(); $s['scenes'] = $c['scenes'];
    // Images: the curated films ship with bundled artwork, so they are subtracted from "no cover in the Media Library".
    $bundled_p = 0; $bundled_b = 0;
    foreach (sf_catalogue() as $m) { if (!has_post_thumbnail($m['id']) && is_readable(SF_DIR . "assets/posters/{$m['slug']}.webp")) $bundled_p++; if (!get_post_meta($m['id'], '_sf_backdrop_id', true) && is_readable(SF_DIR . "assets/posters/{$m['slug']}.webp")) $bundled_b++; }
    $s['poster_library'] = $has('_thumbnail_id'); $s['poster_bundled'] = $bundled_p; $s['poster_genre'] = max(0, $s['movies'] - $s['poster_library'] - $bundled_p);
    $s['backdrop_library'] = $has('_sf_backdrop_id'); $s['backdrop_bundled'] = $bundled_b; $s['backdrop_genre'] = max(0, $s['movies'] - $s['backdrop_library'] - $bundled_b);
    $s['no_synopsis'] = (int) $wpdb->get_var("SELECT COUNT(*) FROM $P p WHERE $mv AND p.post_excerpt = ''");
    $s['short_synopsis'] = (int) $wpdb->get_var("SELECT COUNT(*) FROM $P p WHERE $mv AND p.post_excerpt <> '' AND CHAR_LENGTH(p.post_excerpt) < 200");
    $s['no_cast'] = $no('_sf_cast'); $s['no_director'] = $no('_sf_director'); $s['no_year'] = $no('_sf_year'); $s['no_runtime'] = $no('_sf_runtime');
    $s['no_genre'] = (int) $wpdb->get_var("SELECT COUNT(*) FROM $P p WHERE $mv AND NOT EXISTS (SELECT 1 FROM {$wpdb->term_relationships} tr JOIN {$wpdb->term_taxonomy} tt ON tt.term_taxonomy_id = tr.term_taxonomy_id AND tt.taxonomy = 'sf_genre' WHERE tr.object_id = p.ID)");
    $s['dup_title_year'] = $wpdb->get_results("SELECT p.post_title t, y.meta_value y, COUNT(*) n FROM $P p JOIN $M y ON y.post_id = p.ID AND y.meta_key = '_sf_year' WHERE $mv GROUP BY p.post_title, y.meta_value HAVING COUNT(*) > 1 ORDER BY n DESC, t ASC LIMIT 15", ARRAY_A);
    $s['dup_title_year_n'] = (int) $wpdb->get_var("SELECT COUNT(*) FROM (SELECT 1 FROM $P p JOIN $M y ON y.post_id = p.ID AND y.meta_key = '_sf_year' WHERE $mv GROUP BY p.post_title, y.meta_value HAVING COUNT(*) > 1) x");
    $s['same_title_n'] = (int) $wpdb->get_var("SELECT COUNT(*) FROM (SELECT 1 FROM $P p WHERE $mv GROUP BY p.post_title HAVING COUNT(*) > 1) x");
    $s['dup_desc_n'] = (int) $wpdb->get_var("SELECT COUNT(*) FROM (SELECT 1 FROM $P p WHERE $mv AND p.post_excerpt <> '' GROUP BY p.post_excerpt HAVING COUNT(*) > 1) x");
    $s['demo'] = (int) $wpdb->get_var("SELECT COUNT(*) FROM $P p JOIN $M d ON d.post_id = p.ID AND d.meta_key = '_sf_demo' AND d.meta_value = '1' WHERE p.post_status = 'publish' AND p.post_type IN ('sf_movie','sf_collection','sf_guide')");
    $s['with_availability'] = $has('_sf_availability'); $s['with_links'] = $has('_sf_links');
    // Collections and guides that point at a movie that is not published.
    $slugs = array_flip($wpdb->get_col("SELECT post_name FROM $P p WHERE $mv"));
    $s['broken'] = [];
    foreach ($wpdb->get_results("SELECT m.post_id id, m.meta_value v FROM $M m JOIN $P p ON p.ID = m.post_id AND p.post_status = 'publish' WHERE m.meta_key = '_sf_items'") as $r)
        foreach ((array) maybe_unserialize($r->v) as $it) { $slug = is_array($it) ? ($it['movie'] ?? '') : ''; if ($slug !== '' && !isset($slugs[$slug])) $s['broken'][] = ['id' => (int) $r->id, 'slug' => $slug]; }
    $base = wp_parse_url(home_url('/'), PHP_URL_PATH) . 'movies/';
    foreach ($wpdb->get_results("SELECT ID, post_content FROM $P WHERE post_status = 'publish' AND post_type IN ('sf_guide','sf_collection','page','post') AND post_content LIKE '%/movies/%' LIMIT 400") as $r)
        if (preg_match_all('~href="[^"]*' . preg_quote($base, '~') . '([a-z0-9-]+)/?["#?]~', $r->post_content, $mm)) foreach (array_unique($mm[1]) as $slug) if (!isset($slugs[$slug])) $s['broken'][] = ['id' => (int) $r->ID, 'slug' => $slug];
    $s['broken'] = array_slice($s['broken'], 0, 50);
    // Search and clicks, last 30 days, from the aggregate counters (no visitor identifiers exist in that table).
    $E = sf_events_table(); $since = gmdate('Y-m-d', time() - 30 * DAY_IN_SECONDS);
    $s['search'] = ['hit' => 0, 'miss' => 0];
    foreach ($wpdb->get_results($wpdb->prepare("SELECT label, SUM(n) n FROM $E WHERE event = 'search' AND day >= %s GROUP BY label", $since)) as $r) if (isset($s['search'][$r->label])) $s['search'][$r->label] = (int) $r->n;
    $s['misses'] = $wpdb->get_results($wpdb->prepare("SELECT label q, SUM(n) n FROM $E WHERE event = 'search_miss' AND day >= %s AND label <> '' GROUP BY label ORDER BY n DESC, q ASC LIMIT 20", $since), ARRAY_A);
    $out = sf_outbound_events(); $in = implode(',', array_fill(0, count($out), '%s'));
    $s['clicks'] = $wpdb->get_results($wpdb->prepare("SELECT event, SUM(n) n FROM $E WHERE event IN ($in) AND day >= %s GROUP BY event ORDER BY n DESC", array_merge($out, [$since])), ARRAY_A); // phpcs:ignore
    $s['idx'] = (int) $wpdb->get_var('SELECT COUNT(DISTINCT post_id) FROM ' . sf_idx_table());
    set_transient('sf_content_stats', $s, 10 * MINUTE_IN_SECONDS);
    return $s;
}

add_action('admin_menu', function () { add_submenu_page('scenefinder', 'Content health', 'Content health', 'edit_others_posts', 'scenefinder-content', 'sf_content_page'); }, 11);

function sf_content_page() {
    if (!current_user_can('edit_others_posts')) wp_die('Not allowed');
    $fresh = isset($_GET['refresh']) && check_admin_referer('sf_content_refresh');
    $s = sf_content_stats($fresh);
    $list = function ($show) { return esc_url(admin_url('edit.php?post_type=sf_movie&sf_show=' . $show)); };
    $n = function ($v) { return number_format_i18n((int) $v); };
    $card = function ($value, $label, $href = '', $state = '') use ($n) {
        return '<div class="sf-kpi' . ($state ? ' sf-kpi--' . $state : '') . '"><strong>' . (is_numeric($value) ? $n($value) : esc_html($value)) . '</strong><span>' . esc_html($label) . '</span>' . ($href ? '<a href="' . $href . '">Open list</a>' : '') . '</div>';
    };
    $warn = function ($v) { return $v ? 'warn' : 'ok'; };
    echo '<div class="wrap sf-dash"><h1>Content health</h1><style>.sf-dash .sf-kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;margin:12px 0 24px}.sf-kpi{background:#fff;border:1px solid #dcdcde;border-left:4px solid #8c8f94;border-radius:4px;padding:12px 14px;display:flex;flex-direction:column;gap:2px}.sf-kpi strong{font-size:22px;line-height:1.2}.sf-kpi span{color:#50575e}.sf-kpi--ok{border-left-color:#2d6a4f}.sf-kpi--warn{border-left-color:#d4740e}.sf-kpi--bad{border-left-color:#c53030}.sf-dash h2{margin-top:28px}.sf-dash table{max-width:760px}</style>';
    echo '<p>Counted from this site\'s database ' . esc_html(human_time_diff($s['at'])) . ' ago. <a href="' . esc_url(wp_nonce_url(admin_url('admin.php?page=scenefinder-content&refresh=1'), 'sf_content_refresh')) . '">Count again</a></p>';

    echo '<h2>Catalogue</h2><div class="sf-kpis">' . $card($s['movies'], 'Movies published', esc_url(admin_url('edit.php?post_type=sf_movie')))
        . $card($s['curated'], 'With scene notes', $list('curated')) . $card($s['scenes'], 'Scenes explained')
        . $card((int) ($s['types']['sf_collection']['publish'] ?? 0), 'Collections', esc_url(admin_url('edit.php?post_type=sf_collection')))
        . $card((int) ($s['types']['sf_guide']['publish'] ?? 0), 'Guides', esc_url(admin_url('edit.php?post_type=sf_guide')));
    $waiting = 0; foreach ($s['types'] as $st) $waiting += ($st['draft'] ?? 0) + ($st['pending'] ?? 0);
    echo $card($waiting, 'Drafts and pending') . '</div>';

    echo '<h2>Search engines</h2><div class="sf-kpis">' . $card($s['indexable'], 'Movie pages indexable') . $card($s['noindex'], 'Movie pages kept noindex', $list('unreviewed'))
        . $card($s['reviewed'], 'Bulk pages approved by an editor', $list('reviewed')) . $card($s['demo'], 'Marked “demo text – verify”', $list('demo'), $warn($s['demo'])) . '</div>';
    echo '<p class="description">' . ($s['index_all'] ? '<strong>“Index all bulk pages” is switched on in Settings, so the approval gate is bypassed.</strong> ' : '') . 'A bulk page becomes indexable only after an editor ticks “Reviewed”. It can be ticked once the page has a synopsis of at least ' . (int) apply_filters('sf_review_min_chars', 200) . ' characters written for it, a cast list and a year. Adding scene notes turns it into a full page automatically.</p>';

    echo '<h2>Missing or weak content</h2><div class="sf-kpis">' . $card($s['no_synopsis'], 'No synopsis', $list('nosynopsis'), $warn($s['no_synopsis'])) . $card($s['short_synopsis'], 'Synopsis under 200 characters', $list('shortsynopsis'), $warn($s['short_synopsis']))
        . $card($s['no_cast'], 'No cast', $list('nocast'), $warn($s['no_cast'])) . $card($s['no_director'], 'No director', $list('nodirector'), $warn($s['no_director']))
        . $card($s['no_year'], 'No year', $list('noyear'), $s['no_year'] ? 'bad' : 'ok') . $card($s['no_runtime'], 'No running time', $list('noruntime'), $warn($s['no_runtime'])) . $card($s['no_genre'], 'No genre', '', $warn($s['no_genre'])) . '</div>';

    echo '<h2>Images</h2><div class="sf-kpis">' . $card($s['poster_library'], 'Cover in Media Library') . $card($s['poster_bundled'], 'Cover bundled with plugin') . $card($s['poster_genre'], 'Cover = genre illustration', $list('nocover'))
        . $card($s['backdrop_library'], 'Backdrop in Media Library') . $card($s['backdrop_bundled'], 'Backdrop bundled') . $card($s['backdrop_genre'], 'Backdrop = genre illustration') . '</div>';
    echo '<p class="description">No page is ever without an image: when a film has no licensed cover, its genre illustration is shown. Upload covers only for artwork you are licensed to use.</p>';

    echo '<h2>Duplicates</h2><div class="sf-kpis">' . $card($s['dup_title_year_n'], 'Same title and same year', '', $s['dup_title_year_n'] ? 'bad' : 'ok') . $card($s['same_title_n'], 'Titles shared by several films (remakes are normal)') . $card($s['dup_desc_n'], 'Synopsis used on more than one page', '', $warn($s['dup_desc_n'])) . '</div>';
    if ($s['dup_title_year']) { echo '<table class="widefat striped"><thead><tr><th>Title</th><th>Year</th><th>Pages</th></tr></thead><tbody>'; foreach ($s['dup_title_year'] as $r) echo '<tr><td><a href="' . esc_url(admin_url('edit.php?post_type=sf_movie&s=' . rawurlencode($r['t']))) . '">' . esc_html($r['t']) . '</a></td><td>' . (int) $r['y'] . '</td><td>' . (int) $r['n'] . '</td></tr>'; echo '</tbody></table>'; }

    echo '<h2>Broken internal references</h2>';
    if (!$s['broken']) echo '<p>None found: every movie named in a collection, guide or page is published.</p>';
    else { echo '<table class="widefat striped"><thead><tr><th>Where</th><th>Points to a movie that is not published</th></tr></thead><tbody>'; foreach ($s['broken'] as $b) echo '<tr><td><a href="' . esc_url(get_edit_post_link($b['id'])) . '">' . esc_html(get_the_title($b['id'])) . '</a></td><td><code>' . esc_html($b['slug']) . '</code></td></tr>'; echo '</tbody></table>'; }

    echo '<h2>Affiliate set-up</h2><div class="sf-kpis">' . $card(sf_default_tag() ? 'Set' : 'Missing', 'Amazon tracking ID', esc_url(admin_url('admin.php?page=scenefinder')), sf_default_tag() ? 'ok' : 'bad')
        . $card($s['with_availability'], 'Movies with checked availability') . $card($s['with_links'], 'Movies with their own partner links', esc_url(admin_url('admin.php?page=scenefinder-links'))) . '</div>';
    echo '<h3>Clicks that left the site, last 30 days</h3>';
    if (!$s['clicks']) echo '<p>No outbound clicks recorded yet.</p>';
    else { echo '<table class="widefat striped"><tbody>'; foreach ($s['clicks'] as $r) echo '<tr><td>' . esc_html($r['event']) . '</td><td>' . $n($r['n']) . '</td></tr>'; echo '</tbody></table><p class="description">These are clicks counted on this site. They are not sales: only the Amazon Associates report shows orders and earnings. <a href="' . esc_url(admin_url('admin.php?page=scenefinder-report')) . '">Full click report</a></p>'; }

    echo '<h2>Search</h2><div class="sf-kpis">' . $card($s['search']['hit'], 'Searches with results, 30 days') . $card($s['search']['miss'], 'Searches without a result, 30 days', '', $warn($s['search']['miss']))
        . $card($s['idx'] . ' / ' . $s['movies'], 'Movies in the search index', '', $s['idx'] >= $s['movies'] ? 'ok' : 'warn') . '</div>';
    echo '<p><button type="button" class="button" id="sf-idx-go">Rebuild search index</button> <span id="sf-idx-out"></span></p>';
    echo '<script>document.getElementById("sf-idx-go").addEventListener("click",function(){var b=this,o=document.getElementById("sf-idx-out"),first=1;b.disabled=true;(function step(){var f=new FormData();f.append("action","sf_idx");f.append("_ajax_nonce",' . wp_json_encode(wp_create_nonce('sf_idx')) . ');if(first){f.append("restart","1");first=0;}fetch(ajaxurl,{method:"POST",body:f,credentials:"same-origin"}).then(function(r){return r.json()}).then(function(j){if(!j.success){o.textContent="Stopped: "+j.data;b.disabled=false;return;}o.textContent=j.data.indexed+" movies indexed"+(j.data.ready?" - done.":" ...");if(j.data.ready)b.disabled=false;else step();}).catch(function(){o.textContent="Stopped: network error. Press the button to continue.";b.disabled=false;});})();});</script>';
    echo '<h3>What people searched for and did not find, last 30 days</h3>';
    if (!$s['misses']) echo '<p>Nothing recorded yet. Queries are stored as text with a count only - no visitor, device or IP is attached.</p>';
    else { echo '<table class="widefat striped"><thead><tr><th>Search text</th><th>Times</th></tr></thead><tbody>'; foreach ($s['misses'] as $r) echo '<tr><td>' . esc_html($r['q']) . '</td><td>' . $n($r['n']) . '</td></tr>'; echo '</tbody></table><p class="description">Each line is a page worth writing: a scene or a title people looked for here.</p>'; }
    echo '</div>';
}

// ---- Movies list: columns, filter, bulk approval ----
add_filter('manage_sf_movie_posts_columns', function ($c) {
    $new = [];
    foreach ($c as $k => $v) { $new[$k] = $v; if ($k === 'title') { $new['sf_scenes'] = 'Scenes'; $new['sf_cover'] = 'Cover'; $new['sf_index'] = 'Search engines'; } }
    return $new;
});
add_action('manage_sf_movie_posts_custom_column', function ($col, $id) {
    if ($col === 'sf_scenes') echo count((array) (get_post_meta($id, '_sf_scenes', true) ?: [])) ?: '—';
    if ($col === 'sf_cover') echo has_post_thumbnail($id) ? 'Media Library' : (is_readable(SF_DIR . 'assets/posters/' . get_post_field('post_name', $id) . '.webp') ? 'Bundled' : '<span style="color:#996800">Genre art</span>');
    if ($col === 'sf_index') {
        $bulk = get_post_meta($id, '_sf_bulk', true);
        if (!$bulk || get_option('sf_index_bulk', 0)) echo '<span style="color:#2d6a4f">Indexable</span>';
        elseif (get_post_meta($id, '_sf_reviewed', true)) echo '<span style="color:#2d6a4f">Indexable</span> (reviewed)';
        else echo '<span style="color:#996800">noindex</span>' . (sf_review_ready($id) ? ' · ready to review' : '');
    }
}, 10, 2);

function sf_show_filters() {
    return ['curated' => 'With scene notes', 'bulk' => 'Bulk fact pages', 'reviewed' => 'Bulk: reviewed', 'unreviewed' => 'Bulk: not reviewed (noindex)', 'nocover' => 'No cover in Media Library', 'nosynopsis' => 'No synopsis',
        'shortsynopsis' => 'Synopsis under 200 characters', 'nocast' => 'No cast', 'nodirector' => 'No director', 'noyear' => 'No year', 'noruntime' => 'No running time', 'demo' => 'Demo text – verify'];
}
add_action('restrict_manage_posts', function ($type) {
    if ($type !== 'sf_movie') return;
    $cur = isset($_GET['sf_show']) ? sanitize_key($_GET['sf_show']) : '';
    echo '<select name="sf_show"><option value="">All content states</option>';
    foreach (sf_show_filters() as $k => $v) echo '<option value="' . esc_attr($k) . '"' . selected($cur, $k, false) . '>' . esc_html($v) . '</option>';
    echo '</select>';
});
add_action('pre_get_posts', function ($q) {
    if (!is_admin() || !$q->is_main_query() || $q->get('post_type') !== 'sf_movie' || empty($_GET['sf_show'])) return;
    $show = sanitize_key($_GET['sf_show']);
    if (!isset(sf_show_filters()[$show])) return;
    $none = function ($k) { return ['relation' => 'OR', ['key' => $k, 'compare' => 'NOT EXISTS'], ['key' => $k, 'value' => ['', '0', 'a:0:{}'], 'compare' => 'IN']]; };
    $mq = [
        'curated' => [['key' => '_sf_bulk', 'compare' => 'NOT EXISTS']], 'bulk' => [['key' => '_sf_bulk', 'compare' => 'EXISTS']],
        'reviewed' => [['key' => '_sf_bulk', 'compare' => 'EXISTS'], ['key' => '_sf_reviewed', 'value' => '1']],
        'unreviewed' => [['key' => '_sf_bulk', 'compare' => 'EXISTS'], ['key' => '_sf_reviewed', 'compare' => 'NOT EXISTS']],
        'nocover' => [['key' => '_thumbnail_id', 'compare' => 'NOT EXISTS']], 'nocast' => [$none('_sf_cast')], 'nodirector' => [$none('_sf_director')], 'noyear' => [$none('_sf_year')], 'noruntime' => [$none('_sf_runtime')],
        'demo' => [['key' => '_sf_demo', 'value' => '1']],
    ];
    if (isset($mq[$show])) $q->set('meta_query', $mq[$show]);
    if ($show === 'nosynopsis' || $show === 'shortsynopsis') add_filter('posts_where', $f = function ($w) use (&$f, $show) {
        global $wpdb; remove_filter('posts_where', $f);
        return $w . ($show === 'nosynopsis' ? " AND {$wpdb->posts}.post_excerpt = ''" : " AND {$wpdb->posts}.post_excerpt <> '' AND CHAR_LENGTH({$wpdb->posts}.post_excerpt) < 200");
    });
});

add_filter('bulk_actions-edit-sf_movie', function ($a) { if (current_user_can('edit_others_posts')) { $a['sf_review'] = 'Mark reviewed (allow indexing)'; $a['sf_unreview'] = 'Remove “reviewed” (noindex)'; } return $a; });
add_filter('handle_bulk_actions-edit-sf_movie', function ($redirect, $action, $ids) {
    if (!in_array($action, ['sf_review', 'sf_unreview'], true) || !current_user_can('edit_others_posts')) return $redirect;
    $done = 0; $skipped = 0;
    foreach (array_map('intval', (array) $ids) as $id) {
        if (get_post_type($id) !== 'sf_movie' || !current_user_can('edit_post', $id)) continue;
        if ($action === 'sf_unreview') { delete_post_meta($id, '_sf_reviewed'); $done++; continue; }
        if (!get_post_meta($id, '_sf_bulk', true)) continue; // full pages are already indexable
        if (sf_review_ready($id)) { update_post_meta($id, '_sf_reviewed', '1'); $done++; } else $skipped++;
    }
    delete_transient('sf_content_stats');
    return add_query_arg(['sf_done' => $done, 'sf_skipped' => $skipped], remove_query_arg(['sf_done', 'sf_skipped'], $redirect));
}, 10, 3);
add_action('admin_notices', function () {
    if (!isset($_GET['sf_done'])) return;
    $d = absint($_GET['sf_done']); $k = absint($_GET['sf_skipped'] ?? 0);
    echo '<div class="notice notice-' . ($k ? 'warning' : 'success') . ' is-dismissible"><p>' . esc_html($d . ' movie page' . ($d === 1 ? '' : 's') . ' updated.' . ($k ? " $k skipped: a page needs its own synopsis of at least " . (int) apply_filters('sf_review_min_chars', 200) . ' characters, a cast list and a year before it can be approved for indexing.' : '')) . '</p></div>';
});

// Editor: the approval tick for one bulk page.
add_action('add_meta_boxes', function () {
    add_meta_box('sf_movie_index', 'Search engines', function ($post) {
        $bulk = get_post_meta($post->ID, '_sf_bulk', true);
        if (!$bulk) { echo '<p>This page has scene notes or editorial text and is indexable.</p>'; return; }
        $ready = sf_review_ready($post->ID);
        echo '<input type="hidden" name="sf_reviewed_field" value="1"><label><input type="checkbox" name="sf_reviewed" value="1"' . checked((bool) get_post_meta($post->ID, '_sf_reviewed', true), true, false) . ($ready ? '' : ' disabled') . '> Reviewed by an editor – allow indexing</label>'
            . '<p class="description">' . ($ready ? 'Tick only after reading the page and checking its facts.' : 'Not ready: write a synopsis of at least ' . (int) apply_filters('sf_review_min_chars', 200) . ' characters in the Excerpt box and make sure cast and year are filled in. Until then the page stays noindex.') . '</p>';
    }, 'sf_movie', 'side');
});

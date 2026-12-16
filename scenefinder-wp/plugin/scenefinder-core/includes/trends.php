<?php
/**
 * Trending page: the films and series people looked up most yesterday, worldwide, refreshed automatically.
 *
 * Source: the Wikimedia Pageviews API (most-viewed English Wikipedia articles of the day; the figures are public-domain data).
 * Only titles Wikipedia describes as a film or a series are kept. Sensitive subjects are left out by a word list.
 * Nothing is written by a machine: every line on the page is a measured figure or a catalogue fact, so nothing can be made up.
 * The source publishes one list per day, a few hours after midnight UTC; the tool checks every hour and updates when a new list exists.
 */
if (!defined('ABSPATH')) exit;

function sf_trends_cfg($k = null) {
    $o = (array) get_option('sf_trends_cfg', []) + ['on' => 0, 'count' => 25, 'block' => '', 'hide' => ''];
    return $k === null ? $o : ($o[$k] ?? null);
}
function sf_trends_data() { return (array) get_option('sf_trends', []) + ['day' => '', 'at' => '', 'items' => [], 'left_out' => [], 'error' => '']; }

/** Words that keep a title off the page (matched at the start of a word, in the title and in Wikipedia's one-line description). */
function sf_trends_blockwords() {
    $base = ['kill', 'murder', 'massacre', 'shooting', 'shooter', 'suicid', 'terror', 'genocid', 'holocaust', 'rape', 'rapist', 'abuse', 'molest', 'nazi', 'hitler', 'war crime', 'porn', 'erotic', 'sex',
        'nude', 'bomb', 'hostage', 'kidnap', 'assassin', 'execution', 'lynch', 'slave', 'jihad', 'isis', 'propaganda', 'documentar', 'snuff', 'exploitation', 'cartel', 'pedophil', 'incest', 'riot', 'coup', 'election', 'scandal'];
    $own = array_filter(array_map('trim', preg_split('/[\r\n,]+/', strtolower((string) sf_trends_cfg('block')))));
    return array_values(array_unique(array_merge($base, $own)));
}

function sf_trends_http($url) {
    // Wikimedia asks every client to identify itself; the site address is the contact.
    $r = wp_safe_remote_get($url, ['timeout' => 10, 'redirection' => 2, 'limit_response_size' => 2 * MB_IN_BYTES,
        'user-agent' => 'SceneFinder/' . SF_VERSION . ' (trending list; ' . home_url('/') . ')', 'headers' => ['Accept' => 'application/json']]);
    if (is_wp_error($r)) return $r;
    $code = wp_remote_retrieve_response_code($r);
    if ($code === 429) return new WP_Error('sf_429', 'Too many requests', ['wait' => max(1, min(45, (int) wp_remote_retrieve_header($r, 'retry-after') ?: 30))]);
    if ($code !== 200) return new WP_Error('sf_http', 'HTTP ' . $code);
    $j = json_decode(wp_remote_retrieve_body($r), true);
    return is_array($j) ? $j : new WP_Error('sf_json', 'Unreadable answer');
}

/** Same request, but waits once when the source asks for a pause. Answers are kept for a day, so an interrupted update resumes where it stopped. */
function sf_trends_get($url) {
    $ck = 'sf_tr_' . md5($url);
    if (is_array($hit = get_transient($ck))) return $hit;
    $j = sf_trends_http($url);
    if (is_wp_error($j) && $j->get_error_code() === 'sf_429') { sleep((int) $j->get_error_data()['wait'] + 1); $j = sf_trends_http($url); }
    if (!is_wp_error($j)) { set_transient($ck, $j, DAY_IN_SECONDS); usleep(250000); }
    return $j;
}

/** Film or series, from Wikipedia's one-line description. Returns [kind, year] or null. People, seasons, soundtracks and lists never match. */
function sf_trends_kind($title, $desc) {
    if (preg_match('/^List of|\((season \d+|soundtrack|franchise|character|film series|novel|video game|album|song)\)$/i', $title)) return null;
    if (preg_match('/^(\d{4})\b[^()]*\bfilm\b/i', $desc, $m) && !preg_match('/\bfilm (series|franchise|festival|award|studio|score)\b/i', $desc)) return ['Film', (int) $m[1]];
    if (preg_match('/^upcoming\b[^()]*\bfilm\b/i', $desc)) return ['Film', 0];
    if (preg_match('/\b(television|tv|web|streaming|animated|anime|drama|comedy) (series|miniseries|sitcom|show|drama)\b|\b(sitcom|miniseries)\b/i', $desc) && !preg_match('/\b(actor|actress|presenter|host|writer|producer|director|episode|season|character|network|channel)\b/i', $desc))
        return ['Series', preg_match('/\b((?:19|20)\d{2})\b/', $desc, $m) ? (int) $m[1] : 0];
    return null;
}

/** Fetch the newest daily list and rebuild the stored ranking. Returns a short status line. */
function sf_trends_update($force = false) {
    if (get_transient('sf_trends_lock')) return 'Already running.';
    set_transient('sf_trends_lock', 1, 10 * MINUTE_IN_SECONDS);
    @set_time_limit(300);
    $old = sf_trends_data(); $top = null; $day = '';
    foreach ([1, 2, 3] as $back) {
        $day = gmdate('Y-m-d', time() - $back * DAY_IN_SECONDS);
        if (!$force && $old['day'] === $day && $old['items']) { delete_transient('sf_trends_lock'); return 'Up to date (' . $day . ').'; }
        $top = sf_trends_http('https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/' . str_replace('-', '/', $day));
        if (!is_wp_error($top) && !empty($top['items'][0]['articles'])) break;
    }
    $fail = function ($msg) use ($old) { $old['error'] = $msg . ' (' . gmdate('Y-m-d H:i') . ' UTC). The page keeps showing the last good list.'; update_option('sf_trends', $old, false); delete_transient('sf_trends_lock'); return $old['error']; };
    if (is_wp_error($top) || empty($top['items'][0]['articles'])) return $fail('The source did not answer: ' . (is_wp_error($top) ? $top->get_error_message() : 'empty list'));

    $views = [];
    foreach ($top['items'][0]['articles'] as $a) {
        $t = str_replace('_', ' ', (string) ($a['article'] ?? ''));
        if ($t === '' || $t === 'Main Page' || preg_match('/^(Special|Wikipedia|File|Portal|Help|Category|Template|User|Talk|Draft|Module|MediaWiki|Book|Wikt):/i', $t)) continue;
        $views[$t] = (int) ($a['views'] ?? 0);
        if (count($views) >= 400) break;
    }
    $found = []; $left = []; $words = sf_trends_blockwords();
    $block = $words ? '/\b(' . implode('|', array_map(function ($w) { return preg_quote($w, '/'); }, $words)) . ')/i' : '';
    $hide = array_filter(array_map('trim', preg_split('/\R/', strtolower((string) sf_trends_cfg('hide')))));
    foreach (array_chunk(array_keys($views), 50) as $chunk) {
        $j = sf_trends_get('https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageprops%7Cdescription&ppprop=wikibase_item%7Cdisambiguation&titles=' . rawurlencode(implode('|', $chunk)));
        if (is_wp_error($j)) return $fail('Wikipedia did not answer: ' . $j->get_error_message());
        $alias = [];
        foreach (array_merge((array) ($j['query']['normalized'] ?? []), (array) ($j['query']['redirects'] ?? [])) as $n) $alias[(string) $n['to']][] = (string) $n['from'];
        foreach ((array) ($j['query']['pages'] ?? []) as $p) {
            $title = (string) ($p['title'] ?? ''); $desc = sanitize_text_field((string) ($p['description'] ?? '')); $qid = (string) ($p['pageprops']['wikibase_item'] ?? '');
            if ($title === '' || !preg_match('/^Q\d+$/', $qid) || isset($p['pageprops']['disambiguation'])) continue;
            $kind = sf_trends_kind($title, $desc);
            if (!$kind) continue;
            $v = $views[$title] ?? 0;
            foreach ($alias[$title] ?? [] as $from) $v = max($v, $views[$from] ?? 0);
            $name = trim(preg_replace('/\s*\((?:\d{4} )?(?:[A-Za-z]+ )?(?:film|TV series|miniseries|series)\)$/i', '', sanitize_text_field($title)));
            if ($block && preg_match($block, $title . ' ' . $desc, $hit)) { $left[] = [$name, 'word: ' . strtolower($hit[1])]; continue; }
            if (in_array(strtolower($name), $hide, true)) { $left[] = [$name, 'hidden by you']; continue; }
            $found[$qid] = ['qid' => $qid, 'title' => $name, 'kind' => $kind[0], 'year' => $kind[1], 'views' => $v, 'id' => 0];
        }
    }
    if (!$found) return $fail('No film or series was found in the list');
    // Link to the site's own page when the title is in the catalogue (same Wikidata item, or same title and year).
    global $wpdb;
    $in = implode(',', array_fill(0, count($found), '%s'));
    foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT pm.post_id, pm.meta_value FROM {$wpdb->postmeta} pm JOIN {$wpdb->posts} p ON p.ID = pm.post_id WHERE pm.meta_key = '_sf_qid' AND p.post_status = 'publish' AND pm.meta_value IN ($in)", array_keys($found))) as $r) // phpcs:ignore
        $found[$r->meta_value]['id'] = (int) $r->post_id;
    foreach ($found as $q => $f) {
        if (!$f['id'] && $f['kind'] === 'Film' && $f['year'] && ($p = get_page_by_path(sanitize_title($f['title'] . ' ' . $f['year']), OBJECT, 'sf_movie')) && $p->post_status === 'publish') $found[$q]['id'] = $p->ID;
        if ($found[$q]['id'] && in_array(get_post_meta($found[$q]['id'], '_sf_rating', true), ['NC-17', 'X'], true)) { $left[] = [$f['title'], 'adult rating']; unset($found[$q]); }
    }
    uasort($found, function ($a, $b) { return $b['views'] <=> $a['views']; });
    $found = array_slice(array_values($found), 0, 60);
    $oldby = []; foreach ($old['items'] as $i => $it) $oldby[$it['qid']] = $it + ['rank' => $i + 1];
    $same = $old['day'] === $day; $consecutive = $old['day'] === gmdate('Y-m-d', strtotime($day) - DAY_IN_SECONDS);
    // Movement is only shown against the day before; after a gap (or on the first run) there is nothing honest to compare with.
    $cmp = $same ? !empty($old['cmp']) : $consecutive;
    foreach ($found as &$f) {
        $o = $oldby[$f['qid']] ?? null;
        if ($same) { $f['prev'] = $o ? (int) ($o['prev'] ?? 0) : 0; $f['days'] = $o ? (int) ($o['days'] ?? 1) : 1; }
        elseif ($consecutive && $o) { $f['prev'] = (int) $o['rank']; $f['days'] = (int) ($o['days'] ?? 1) + 1; }
        else { $f['prev'] = 0; $f['days'] = 1; }
    }
    unset($f);
    update_option('sf_trends', ['day' => $day, 'at' => gmdate('c'), 'items' => $found, 'left_out' => array_slice($left, 0, 40), 'error' => '', 'cmp' => $cmp ? 1 : 0], false);
    // The page's own "last modified" date follows the data, so the sitemap tells search engines it changed.
    $pid = (int) get_option('sf_page_trending');
    if ($pid && $old['day'] !== $day && get_post_status($pid) === 'publish') wp_update_post(['ID' => $pid]);
    delete_transient('sf_trends_lock');
    return 'Updated: ' . count($found) . ' titles for ' . $day . '.';
}

add_action('sf_trends_cron', function () {
    if (!sf_trends_cfg('on')) return;
    // When the source asks for a pause, the finished parts are kept and the rest is fetched two minutes later instead of an hour later.
    if (strpos(sf_trends_update(), 'did not answer') !== false && !wp_next_scheduled('sf_trends_retry')) wp_schedule_single_event(time() + 2 * MINUTE_IN_SECONDS, 'sf_trends_retry');
});
add_action('sf_trends_retry', function () { do_action('sf_trends_cron'); });
add_action('init', function () {
    $next = wp_next_scheduled('sf_trends_cron');
    if (sf_trends_cfg('on') && !$next) wp_schedule_event(time() + 60, 'hourly', 'sf_trends_cron');
    if (!sf_trends_cfg('on') && $next) wp_clear_scheduled_hook('sf_trends_cron');
    add_shortcode('sf_trending', function ($a) { return sf_trending(shortcode_atts(['count' => 0], $a)); });
});

/** The public list. Returns '' until there is data, so an empty page never claims anything. */
function sf_trending($a = []) {
    $d = sf_trends_data();
    $n = max(5, min(50, (int) (($a['count'] ?? 0) ?: sf_trends_cfg('count'))));
    $items = array_slice($d['items'], 0, $n);
    if (!sf_trends_cfg('on') || !$items) return '<p class="sf-muted">The trending list is being prepared. Please check back soon.</p>';
    $date = date_i18n('F j, Y', strtotime($d['day']));
    $out = '<p class="sf-muted">The ' . count($items) . ' films and series people looked up most on <time datetime="' . esc_attr($d['day']) . '">' . esc_html($date) . '</time>, worldwide. '
        . 'Ranked by that day&rsquo;s page views on English Wikipedia; refreshed every day. A title can trend for many reasons (a release, an anniversary, a TV airing), so we show the numbers and do not guess why.</p><ol class="sf-trend">';
    $ld = [];
    foreach ($items as $i => $it) {
        $rank = $i + 1; $m = $it['id'] ? sf_movie($it['id']) : null;
        $move = empty($d['cmp']) ? '' : (!$it['prev'] ? '<span class="sf-trend__m sf-trend__m--new">New</span>' : ($it['prev'] > $rank ? '<span class="sf-trend__m sf-trend__m--up">&#9650; ' . ($it['prev'] - $rank) . '</span>' : ($it['prev'] < $rank ? '<span class="sf-trend__m">&#9660; ' . ($rank - $it['prev']) . '</span>' : '<span class="sf-trend__m">&ndash;</span>')));
        $meta = $it['kind'] . ($it['year'] ? ' &middot; ' . (int) $it['year'] : '') . ($m && $m['director'] ? ' &middot; directed by ' . esc_html($m['director']) : '')
            . ' &middot; ' . number_format((int) $it['views']) . ' views' . ($it['days'] > 1 ? ' &middot; day ' . (int) $it['days'] . ' on this list' : '');
        $name = $m ? '<a class="sf-linkcard__t" href="' . esc_url($m['url']) . '" data-ev="movie_card_click" data-pos="trending" data-label="' . esc_attr($m['slug']) . '">' . esc_html($it['title']) . '</a>' : '<span class="sf-linkcard__t">' . esc_html($it['title']) . '</span>';
        $unreleased = !$m && $it['kind'] === 'Film' && !$it['year']; // Wikipedia calls it "upcoming": there is nothing to watch yet, so no shop link
        $act = $unreleased ? '<span class="sf-trend__x sf-small sf-muted">Not released yet</span>' : ($m ? '<a class="sf-chip" href="' . esc_url($m['url']) . '#watch" data-ev="where_to_watch_click" data-pos="trending" data-label="' . esc_attr($m['slug']) . '">Where to watch</a>'
            : sf_amz_link(sf_search_url('https://www.amazon.com/s?k={q}&i=instant-video', $it['title'], $it['kind'] === 'Film' ? $it['year'] : 0), 'Check on Prime Video <span class="sf-small sf-muted" data-paid-note' . (sf_default_tag() ? '' : ' hidden') . '>(paid link)</span>', 'streaming_provider_click', 'amazon:trending', 'sf-chip', 'trending'));
        $out .= '<li class="sf-card sf-pad-s sf-trend__i"><span class="sf-trend__r">' . $rank . '</span><div class="sf-trend__b"><div>' . $name . ' ' . $move . '</div><div class="sf-muted sf-small">' . $meta . '</div></div>' . $act . '</li>';
        $ld[] = ['@type' => 'ListItem', 'position' => $rank, 'name' => $it['title']] + ($m ? ['url' => $m['url']] : []);
    }
    $out .= '</ol><p class="sf-note">Page-view figures: Wikimedia Foundation, public data. Updated ' . esc_html(date_i18n('F j, Y, H:i', strtotime($d['at']))) . ' UTC.' . (sf_default_tag() ? ' ' . esc_html(SF_DISCLOSURE) : '') . '</p>';
    return $out . '<script type="application/ld+json">' . wp_json_encode(['@context' => 'https://schema.org', '@type' => 'ItemList', 'name' => 'Trending movies and shows, ' . $date, 'itemListElement' => $ld]) . '</script>';
}

// ---- admin ----
add_action('admin_menu', function () { add_submenu_page('scenefinder', 'Trending', 'Trending', 'manage_options', 'scenefinder-trends', 'sf_trends_page'); }, 25);

add_action('admin_post_sf_trends', function () {
    if (!current_user_can('manage_options')) wp_die('Not allowed', 403);
    check_admin_referer('sf_trends');
    $in = (array) wp_unslash($_POST['t'] ?? []);
    $msg = 'Saved.';
    if (isset($_POST['save'])) {
        update_option('sf_trends_cfg', ['on' => empty($in['on']) ? 0 : 1, 'count' => max(5, min(50, (int) ($in['count'] ?? 25))),
            'block' => mb_substr(sanitize_textarea_field((string) ($in['block'] ?? '')), 0, 2000), 'hide' => mb_substr(sanitize_textarea_field((string) ($in['hide'] ?? '')), 0, 4000)]);
        if (!empty($in['on']) && !(int) get_option('sf_page_trending')) {
            [$id] = sf_upsert('page', 'trending', ['post_title' => 'Trending Movies and Shows Today', 'post_content' => sf_block_sc('[sf_trending]'),
                'post_excerpt' => 'The films and series people around the world looked up most yesterday, ranked by real page views and refreshed every day.'], false);
            if ($id) { update_option('sf_page_trending', $id); $msg = 'Saved. The page was created.'; }
        }
    }
    if (isset($_POST['run']) || (isset($_POST['save']) && !empty($in['on']))) $msg .= ' ' . sf_trends_update(true);
    set_transient('sf_trends_msg', $msg, 60);
    wp_safe_redirect(admin_url('admin.php?page=scenefinder-trends')); exit;
});

function sf_trends_page() {
    if (!current_user_can('manage_options')) return;
    $c = sf_trends_cfg(); $d = sf_trends_data(); $pid = (int) get_option('sf_page_trending');
    echo '<div class="wrap"><h1>Trending</h1>';
    if ($m = get_transient('sf_trends_msg')) { delete_transient('sf_trends_msg'); echo '<div class="notice notice-info"><p>' . esc_html($m) . '</p></div>'; }
    if ($d['error']) echo '<div class="notice notice-warning"><p>' . esc_html($d['error']) . '</p></div>';
    echo '<p>One public page that lists the films and series people looked up most yesterday, worldwide. It refreshes by itself. The source publishes one list a day (a few hours after midnight UTC); this site checks every hour.</p>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="sf_trends">'; wp_nonce_field('sf_trends');
    echo '<table class="form-table" role="presentation"><tr><th>Trending page</th><td><label><input type="checkbox" name="t[on]" value="1" ' . checked($c['on'], 1, false) . '> On</label>'
        . ($pid && get_post_status($pid) ? ' &nbsp; <a href="' . esc_url(get_permalink($pid)) . '" target="_blank">View page</a> &middot; <a href="' . esc_url(admin_url('nav-menus.php')) . '">add it to the menu</a>' : '') . '</td></tr>'
        . '<tr><th><label for="sf-t-n">Titles shown</label></th><td><input id="sf-t-n" type="number" min="5" max="50" name="t[count]" value="' . (int) $c['count'] . '" style="width:5em"></td></tr>'
        . '<tr><th><label for="sf-t-b">Extra blocked words</label></th><td><textarea id="sf-t-b" class="large-text" rows="2" name="t[block]" placeholder="one per line or comma separated">' . esc_textarea($c['block']) . '</textarea><p class="description">A title is left out when its name or Wikipedia description contains one of these words. Built in already: ' . esc_html(implode(', ', array_slice(sf_trends_blockwords(), 0, 41))) . '.</p></td></tr>'
        . '<tr><th><label for="sf-t-h">Titles to hide</label></th><td><textarea id="sf-t-h" class="large-text" rows="2" name="t[hide]" placeholder="one exact title per line">' . esc_textarea($c['hide']) . '</textarea></td></tr></table>';
    submit_button('Save', 'primary', 'save', false); echo ' '; submit_button('Update now', 'secondary', 'run', false); echo '</form>';
    if ($d['items']) {
        $miss = array_filter($d['items'], function ($i) { return !$i['id']; });
        echo '<h2>List for ' . esc_html($d['day']) . '</h2><p class="description">Last update ' . esc_html($d['at']) . '. ' . count($d['items']) . ' titles found, ' . count($miss) . ' of them have no page on this site yet: those are the keywords to write for first.</p>';
        echo '<table class="widefat striped" style="max-width:1000px"><thead><tr><th>#</th><th>Title</th><th>Type</th><th>Year</th><th>Views</th><th>Days</th><th>On this site</th></tr></thead><tbody>';
        foreach ($d['items'] as $i => $it) echo '<tr><td>' . ($i + 1) . '</td><td>' . esc_html($it['title']) . '</td><td>' . esc_html($it['kind']) . '</td><td>' . ((int) $it['year'] ?: '—') . '</td><td>' . number_format((int) $it['views']) . '</td><td>' . (int) $it['days'] . '</td><td>'
            . ($it['id'] ? '<a href="' . esc_url(get_edit_post_link($it['id'])) . '">Edit page</a>' : '<strong>No page yet</strong>') . '</td></tr>';
        echo '</tbody></table>';
        if ($d['left_out']) { echo '<h2>Left out as sensitive</h2><p>'; foreach ($d['left_out'] as $l) echo esc_html($l[0]) . ' <span class="description">(' . esc_html($l[1]) . ')</span>; '; echo '</p>'; }
    }
    echo '</div>';
}

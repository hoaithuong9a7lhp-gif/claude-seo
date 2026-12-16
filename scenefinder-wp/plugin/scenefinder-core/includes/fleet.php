<?php
/**
 * Running one site or many from one screen (SceneFinder > Sites).
 *  - Health: one check per step of the funnel (setup > traffic > money > measurement > search), each with a link to fix it.
 *  - Status API: GET /wp-json/sf/v1/status with this site's key returns the checks and aggregate numbers. No visitor data.
 *  - All sites: paste "address | key" for your other sites; this screen reads each status and puts them in one table.
 *  - Copy settings: export this site's SceneFinder settings as text and paste them into another site.
 */
if (!defined('ABSPATH')) exit;

function sf_fleet_key() {
    $k = (string) get_option('sf_fleet_key', '');
    if (strlen($k) < 24) { $k = wp_generate_password(40, false); update_option('sf_fleet_key', $k, false); }
    return $k;
}

/** Sessions by source and totals between two days (inclusive), from the site's own aggregate counters. */
function sf_period_stats($from, $to) {
    global $wpdb; $t = sf_events_table();
    $o = ['sessions' => 0, 'views' => 0, 'outbound' => 0, 'paid' => 0, 'signups' => 0, 'src' => ['facebook' => 0, 'search' => 0, 'email' => 0, 'other' => 0, 'direct' => 0]];
    $out = "'" . implode("','", sf_outbound_events()) . "'";
    $r = (array) $wpdb->get_row($wpdb->prepare("SELECT " . sf_sum(['session_start']) . " AS sessions, " . sf_sum(['pageview']) . " AS views, " . sf_sum(sf_outbound_events()) . " AS outbound,
        SUM(CASE WHEN (paid = 1 OR event = 'affiliate_click') AND event IN ($out) THEN n ELSE 0 END) AS paid, " . sf_sum(['newsletter_signup']) . " AS signups FROM $t WHERE day BETWEEN %s AND %s", $from, $to), ARRAY_A); // phpcs:ignore
    foreach (['sessions', 'views', 'outbound', 'paid', 'signups'] as $k) $o[$k] = (int) ($r[$k] ?? 0);
    foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT src, SUM(n) AS n FROM $t WHERE event = 'session_start' AND day BETWEEN %s AND %s GROUP BY src", $from, $to), ARRAY_A) as $row) { // phpcs:ignore
        $k = $row['src'] === '' ? 'direct' : $row['src']; if (isset($o['src'][$k])) $o['src'][$k] += (int) $row['n'];
    }
    return $o;
}

function sf_health_checks() {
    global $wpdb;
    $c = []; $adm = function ($page, $tab = '') { return admin_url('admin.php?page=' . $page . ($tab ? '&tab=' . $tab : '')); };
    $add = function ($group, $status, $label, $detail = '', $fix = '') use (&$c) { $c[] = compact('group', 'status', 'label', 'detail', 'fix'); };
    $count = function ($type, $bulk = null) { $q = ['post_type' => $type, 'post_status' => 'publish', 'posts_per_page' => 1, 'fields' => 'ids']; if ($bulk !== null) $q['meta_query'] = [['key' => '_sf_bulk', 'compare' => $bulk ? 'EXISTS' : 'NOT EXISTS']]; return (int) (new WP_Query($q))->found_posts; };

    // 1. Setup
    $https = strpos(home_url('/'), 'https://') === 0;
    $add('Setup', $https ? 'ok' : 'fail', 'Site address uses https', $https ? '' : 'Facebook, Amazon and ad networks expect https.', admin_url('options-general.php'));
    $add('Setup', get_option('permalink_structure') ? 'ok' : 'fail', 'Pretty permalinks are on', get_option('permalink_structure') ? '' : 'Movie pages need them.', admin_url('options-permalink.php'));
    $public = (int) get_option('blog_public', 1) === 1;
    $add('Setup', $public ? 'ok' : 'fail', 'Search engines are allowed', $public ? '' : '"Discourage search engines" is ticked, so Google will not index anything.', admin_url('options-reading.php'));
    $curated = $count('sf_movie', false); $bulk = $count('sf_movie', true);
    $add('Setup', $curated ? 'ok' : 'fail', 'Movies with scene notes: ' . $curated, $curated ? '' : 'Run the content import.', $adm('scenefinder'));
    $add('Setup', $bulk ? 'ok' : 'info', 'Basic movie pages: ' . number_format($bulk), $bulk ? '' : 'Optional: import the bulk catalogue so more Facebook clips have a landing page.', $adm('scenefinder'));
    foreach (['affiliate-disclosure' => 'Affiliate disclosure page', 'privacy' => 'Privacy page'] as $slug => $label) { $p = get_page_by_path($slug); $add('Setup', $p && $p->post_status === 'publish' ? 'ok' : 'fail', $label . ' is published', $p ? '' : 'Required before any paid link goes live.', $adm('scenefinder')); }

    // 2. Traffic
    $today = gmdate('Y-m-d'); $d = function ($n) { return gmdate('Y-m-d', time() - $n * DAY_IN_SECONDS); };
    $w = sf_period_stats($d(6), $today); $prev = sf_period_stats($d(13), $d(7)); $m = sf_period_stats($d(29), $today);
    $add('Traffic', get_option('sf_fb_domain_verification') ? 'ok' : 'warn', 'Facebook domain verification code is set', get_option('sf_fb_domain_verification') ? '' : 'Verify the domain in Meta Business settings so link previews can be edited.', $adm('scenefinder'));
    $add('Traffic', $w['sessions'] ? 'ok' : 'warn', 'Visits in the last 7 days: ' . number_format($w['sessions']), $w['sessions'] ? '' : 'No visit was counted. Post a link with utm_source=facebook and check again.');
    if ($prev['sessions'] >= 100 && $w['sessions'] < $prev['sessions'] * 0.5) $add('Traffic', 'fail', 'Visits fell by more than half week on week', number_format($prev['sessions']) . ' → ' . number_format($w['sessions']) . '. Check the Facebook pages for reach or link limits.', $adm('scenefinder-report'));
    if ($m['sessions'] >= 200) {
        $own = round(100 * ($m['src']['search'] + $m['src']['email'] + $m['src']['direct']) / $m['sessions']);
        $add('Traffic', $own >= 50 ? 'ok' : ($own >= 20 ? 'info' : 'warn'), 'Visits not depending on Facebook (search, email, direct), 30 days: ' . $own . '%', $own >= 50 ? '' : 'Aim for half. Publishers that relied on Facebook alone were wiped out by one feed change.');
    }

    // 3. Money
    $tag = sf_default_tag();
    $add('Money', $tag ? 'ok' : 'fail', 'Amazon tracking ID is set', $tag ? '' : 'Every Amazon button works but earns nothing.', $adm('scenefinder'));
    $np = count((array) get_option('sf_products', []));
    $add('Money', $np ? 'ok' : 'warn', 'Amazon products assigned: ' . $np, $np ? '' : 'Shopping blocks and the nine buying guides stay hidden until products are added.', $adm('scenefinder-money', 'products'));
    $ads = sf_growth('ads') && (trim((string) sf_growth('ad_1')) !== '' || trim((string) sf_growth('ad_2')) !== '');
    $add('Money', $ads ? 'ok' : 'warn', 'Display ads are running', $ads ? '' : 'Ads pay per view, also when nobody buys. Paste ad code once a network has approved the site.', $adm('scenefinder-money', 'growth'));
    $news = sf_growth('news') && sf_growth('news_action');
    $add('Money', $news ? 'ok' : 'warn', 'Email sign-up is connected', $news ? '' : 'The only audience that does not depend on Facebook or Google.', $adm('scenefinder-money', 'growth'));
    if ($tag) {
        $last = $wpdb->get_var("SELECT MAX(day) FROM " . sf_earnings_table()); // phpcs:ignore
        $stale = !$last || $last < $d(40);
        $add('Money', $stale ? 'warn' : 'ok', 'Amazon report imported' . ($last ? ' (latest day in it: ' . $last . ')' : ''), $stale ? 'Without the report the site only knows clicks, not earnings.' : '', $adm('scenefinder-money', 'earnings'));
    }
    $demo = (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->postmeta} WHERE meta_key = '_sf_demo' AND meta_value <> ''");
    if ($demo) $add('Money', 'warn', 'Pages still carrying demo data: ' . $demo, 'Replace with verified data or remove before real traffic arrives.', admin_url('edit.php?post_type=sf_movie'));

    // 4. Measurement
    $t = sf_events_table(); $has = $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $t)) === $t;
    $add('Measurement', $has ? 'ok' : 'fail', 'Counter table exists', $has ? '' : 'Deactivate and reactivate the plugin.', admin_url('plugins.php'));
    $add('Measurement', get_option('sf_track_pageviews', 1) ? 'ok' : 'warn', 'Page views are counted', get_option('sf_track_pageviews', 1) ? '' : 'Pages per visit cannot be measured while this is off.', $adm('scenefinder'));
    if ($w['sessions'] >= 50) { $pps = $w['views'] / max(1, $w['sessions']); $add('Measurement', $pps >= 1.5 ? 'ok' : 'warn', 'Pages per visit, 7 days: ' . number_format($pps, 2), $pps >= 1.5 ? '' : 'Most visitors leave after one page; ad income depends on this number.', $adm('scenefinder-money', 'performance')); }
    $tests = count(sf_ab_tests());
    $add('Measurement', 'info', 'Wording tests running: ' . $tests, '', $adm('scenefinder-money', 'tests'));

    // 5. Search
    $add('Search', get_option('sf_index_bulk', 0) ? 'warn' : 'ok', 'Basic movie pages are kept out of Google', get_option('sf_index_bulk', 0) ? 'Thousands of thin pages are open to indexing; this can drag the whole site down.' : '', $adm('scenefinder'));
    $add('Search', 'info', 'Sitemap to submit in Search Console', home_url('/wp-sitemap.xml'));
    if ($m['sessions'] >= 200) $add('Search', $m['src']['search'] ? 'ok' : 'warn', 'Visits from search engines, 30 days: ' . number_format($m['src']['search']), $m['src']['search'] ? '' : 'None yet. Check Search Console for indexing problems.');
    if (sf_trends_cfg('on')) { $td = sf_trends_data(); $stale = !$td['day'] || strtotime($td['day']) < time() - 4 * DAY_IN_SECONDS; $add('Search', $stale ? 'warn' : 'ok', 'Trending page is fresh' . ($td['day'] ? ' (' . $td['day'] . ')' : ''), $stale ? ($td['error'] ?: 'No new list for several days. Check that WP-Cron runs on this host.') : '', $adm('scenefinder-trends')); }
    foreach (sf_security_checks() as $s) $c[] = $s;
    return $c;
}

function sf_site_status() {
    $today = gmdate('Y-m-d'); $d = function ($n) { return gmdate('Y-m-d', time() - $n * DAY_IN_SECONDS); };
    $checks = sf_health_checks(); $n = ['ok' => 0, 'warn' => 0, 'fail' => 0, 'info' => 0];
    foreach ($checks as $c) $n[$c['status']]++;
    $e = sf_earnings_totals(30);
    return ['name' => get_bloginfo('name'), 'url' => home_url('/'), 'version' => SF_VERSION, 'time' => gmdate('c'), 'health' => $n, 'checks' => $checks,
        'd7' => sf_period_stats($d(6), $today), 'prev7' => sf_period_stats($d(13), $d(7)), 'd30' => sf_period_stats($d(29), $today),
        'earnings30' => ['estimated' => round($e['estimated']['amount'], 2), 'confirmed' => round($e['confirmed']['fees'] + $e['confirmed']['bounty'], 2), 'paid' => round($e['paid'], 2)]];
}

add_action('rest_api_init', function () {
    register_rest_route('sf/v1', '/status', ['methods' => 'GET', 'permission_callback' => function (WP_REST_Request $req) {
        $k = (string) $req->get_header('x-sf-key'); // header only: a key in the address would end up in server logs
        return $k !== '' && hash_equals(sf_fleet_key(), $k) ? true : new WP_Error('sf_forbidden', 'Wrong or missing key.', ['status' => 403]);
    }, 'callback' => function () { nocache_headers(); return sf_site_status(); }]);
});

function sf_fleet_sites() {
    $out = [];
    foreach (preg_split('/\R/', (string) get_option('sf_fleet_sites', '')) as $line) {
        $p = array_map('trim', explode('|', $line));
        $u = esc_url_raw($p[0] ?? '', ['https']); // https only: the key must never travel unencrypted
        if ($u && !empty($p[1]) && preg_match('/^[A-Za-z0-9]{24,64}$/', $p[1])) $out[] = ['url' => trailingslashit($u), 'key' => $p[1]];
    }
    return array_slice($out, 0, 60);
}

/** Read another site's status. Cached for 10 minutes; a site that does not answer is reported, not hidden. */
function sf_fleet_fetch($site, $fresh = false) {
    $ck = 'sf_fleet_' . md5($site['url']);
    if (!$fresh && is_array($hit = get_transient($ck))) return $hit;
    $r = wp_safe_remote_get($site['url'] . 'wp-json/sf/v1/status', ['timeout' => 6, 'redirection' => 0, 'limit_response_size' => 200 * KB_IN_BYTES, 'headers' => ['X-SF-Key' => $site['key'], 'Accept' => 'application/json']]);
    if (is_wp_error($r)) $s = ['error' => $r->get_error_message()];
    else { $code = wp_remote_retrieve_response_code($r); $j = json_decode(wp_remote_retrieve_body($r), true);
        $s = $code === 200 && is_array($j) && isset($j['health']) ? sf_fleet_clean($j) : ['error' => $code === 403 ? 'Key refused' : ($code === 404 ? 'SceneFinder 1.6+ not found there' : 'HTTP ' . $code)]; }
    $s['url'] = $site['url'];
    set_transient($ck, $s, 10 * MINUTE_IN_SECONDS);
    return $s;
}

/** Another site's answer is outside data: keep only the fields the board shows, each forced to its type. */
function sf_fleet_clean($j) {
    $num = function ($a, $keys) { $o = []; foreach ($keys as $k) $o[$k] = (int) (is_array($a) && is_scalar($a[$k] ?? null) ? $a[$k] : 0); return $o; };
    $period = function ($a) use ($num) { return $num($a, ['sessions', 'views', 'outbound', 'paid', 'signups']) + ['src' => $num(is_array($a) ? ($a['src'] ?? []) : [], ['facebook', 'search', 'email', 'other', 'direct'])]; };
    $txt = function ($v, $n) { return mb_substr(sanitize_text_field(is_scalar($v) ? (string) $v : ''), 0, $n); };
    $checks = [];
    foreach (array_slice(is_array($j['checks'] ?? null) ? $j['checks'] : [], 0, 60) as $c) {
        if (!is_array($c) || !in_array($c['status'] ?? '', ['ok', 'warn', 'fail', 'info'], true)) continue;
        $checks[] = ['group' => $txt($c['group'] ?? '', 40), 'status' => $c['status'], 'label' => $txt($c['label'] ?? '', 200), 'detail' => '', 'fix' => ''];
    }
    $e = is_array($j['earnings30'] ?? null) ? $j['earnings30'] : [];
    return ['version' => $txt($j['version'] ?? '', 20), 'health' => $num($j['health'] ?? [], ['ok', 'warn', 'fail', 'info']), 'checks' => $checks,
        'd7' => $period($j['d7'] ?? []), 'prev7' => $period($j['prev7'] ?? []), 'd30' => $period($j['d30'] ?? []),
        'earnings30' => ['confirmed' => round((float) (is_scalar($e['confirmed'] ?? null) ? $e['confirmed'] : 0), 2)]];
}

/** Pasted settings are cleaned field by field: plain text everywhere, https-only links, ad code only in the two ad fields. */
function sf_clean_setting($v, $key = '', $ads = false) {
    if (is_array($v)) { $o = []; foreach (array_slice($v, 0, 500, true) as $k => $x) $o[is_int($k) ? $k : sanitize_text_field((string) $k)] = sf_clean_setting($x, (string) $k, $ads); return $o; }
    if (is_bool($v) || is_int($v) || is_float($v) || $v === null) return $v;
    $v = wp_kses_no_null((string) $v);
    if ($ads && in_array($key, ['ad_1', 'ad_2'], true)) return trim($v);
    if (in_array($key, ['url', 'prime_url', 'news_action'], true)) {
        if (!preg_match('#^https://#i', $v)) return '';
        return strtr(esc_url_raw(strtr($v, ['{' => '%7B', '}' => '%7D']), ['https']), ['%7B' => '{', '%7D' => '}']);
    }
    return mb_substr(sanitize_textarea_field($v), 0, 2000);
}

function sf_settings_keys() { return ['sf_mon', 'sf_growth', 'sf_ab', 'sf_partners', 'sf_amz_extras', 'sf_products', 'sf_country_tags', 'sf_campaign_tags', 'sf_track_pageviews', 'sf_index_bulk']; }

add_action('admin_menu', function () { add_submenu_page('scenefinder', 'Sites', 'Sites', 'manage_options', 'scenefinder-fleet', 'sf_fleet_page'); }, 30);

add_action('admin_post_sf_fleet', function () {
    if (!current_user_can('manage_options')) wp_die('Not allowed');
    check_admin_referer('sf_fleet');
    $do = sanitize_key($_POST['do'] ?? ''); $msg = 'Saved.'; $tab = 'all';
    if ($do === 'sites') { update_option('sf_fleet_sites', sanitize_textarea_field(wp_unslash($_POST['sites'] ?? '')), false); foreach (sf_fleet_sites() as $s) delete_transient('sf_fleet_' . md5($s['url'])); }
    elseif ($do === 'refresh') { foreach (sf_fleet_sites() as $s) delete_transient('sf_fleet_' . md5($s['url'])); $msg = 'Refreshed.'; }
    elseif ($do === 'newkey') { delete_option('sf_fleet_key'); sf_fleet_key(); $msg = 'New key made. Update it wherever this site is listed.'; $tab = 'this'; }
    elseif ($do === 'import') {
        $tab = 'copy'; $raw = (string) wp_unslash($_POST['json'] ?? ''); $j = strlen($raw) <= 512 * KB_IN_BYTES ? json_decode($raw, true, 8) : null; $n = 0;
        if (!is_array($j) || ($j['_sf'] ?? '') !== 'settings') $msg = 'Not a SceneFinder settings text. Nothing changed.';
        else {
            $with_ads = !empty($_POST['with_ads']) && current_user_can('unfiltered_html');
            foreach (sf_settings_keys() as $k) {
                if (!array_key_exists($k, $j)) continue;
                $v = $j[$k];
                if (in_array($k, ['sf_track_pageviews', 'sf_index_bulk'], true)) $v = empty($v) ? 0 : 1;
                elseif (!is_array($v) && $k !== 'sf_campaign_tags') continue;
                $v = sf_clean_setting($v, '', $with_ads && $k === 'sf_growth');
                // Ad code already on this site is kept as it is unless the box is ticked by someone allowed to save scripts.
                if ($k === 'sf_growth' && !$with_ads) { $cur = (array) get_option('sf_growth', []); $v['ad_1'] = $cur['ad_1'] ?? ''; $v['ad_2'] = $cur['ad_2'] ?? ''; }
                update_option($k, $v); $n++;
            }
            $msg = "Imported $n setting groups. The Amazon tracking ID and this site's key were not touched.";
        }
    }
    wp_safe_redirect(add_query_arg(['page' => 'scenefinder-fleet', 'tab' => $tab, 'sf_msg' => rawurlencode($msg)], admin_url('admin.php'))); exit;
});

function sf_fleet_page() {
    if (!current_user_can('manage_options')) return;
    $tab = sanitize_key($_GET['tab'] ?? 'this'); $tabs = ['this' => 'This site', 'all' => 'All sites', 'copy' => 'Copy settings'];
    if (!isset($tabs[$tab])) $tab = 'this';
    echo '<div class="wrap"><h1>Sites</h1>';
    if (!empty($_GET['sf_msg'])) echo '<div class="notice notice-info"><p>' . esc_html(wp_unslash($_GET['sf_msg'])) . '</p></div>';
    echo '<h2 class="nav-tab-wrapper">'; foreach ($tabs as $k => $l) echo '<a class="nav-tab' . ($k === $tab ? ' nav-tab-active' : '') . '" href="' . esc_url(admin_url('admin.php?page=scenefinder-fleet&tab=' . $k)) . '">' . esc_html($l) . '</a>'; echo '</h2>';
    $form = function ($do) { echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '" style="margin:1em 0"><input type="hidden" name="action" value="sf_fleet"><input type="hidden" name="do" value="' . esc_attr($do) . '">'; wp_nonce_field('sf_fleet'); };
    $dot = ['ok' => '#2d6a4f', 'warn' => '#d4740e', 'fail' => '#c53030', 'info' => '#6b7280']; $word = ['ok' => 'OK', 'warn' => 'To do', 'fail' => 'Blocking', 'info' => 'Note'];
    $pct = function ($a, $b) { return $b ? round(100 * $a / $b) . '%' : '—'; };

    if ($tab === 'this') {
        $s = sf_site_status();
        echo '<p><strong>' . (int) $s['health']['fail'] . ' blocking</strong>, ' . (int) $s['health']['warn'] . ' to do, ' . (int) $s['health']['ok'] . ' OK. The list follows the path of a visitor: the site works, people arrive, the visit can earn, it is measured, Google can find it.</p>';
        $g = '';
        echo '<table class="widefat" style="max-width:1100px"><tbody>';
        foreach ($s['checks'] as $c) {
            if ($c['group'] !== $g) { $g = $c['group']; echo '<tr><th colspan="3" style="background:#f6f7f7"><strong>' . esc_html($g) . '</strong></th></tr>'; }
            echo '<tr><td style="width:90px"><span style="color:' . $dot[$c['status']] . ';font-weight:600">&#9679; ' . $word[$c['status']] . '</span></td><td><strong>' . esc_html($c['label']) . '</strong>' . ($c['detail'] ? '<br><span class="description">' . esc_html($c['detail']) . '</span>' : '') . '</td><td style="width:70px">' . ($c['fix'] && $c['status'] !== 'ok' ? '<a class="button button-small" href="' . esc_url($c['fix']) . '">Open</a>' : '') . '</td></tr>';
        }
        echo '</tbody></table>';
        echo '<h2>Show this site on another site\'s &ldquo;All sites&rdquo; board</h2><p>Paste this line there:</p><p><input class="large-text code" readonly onclick="this.select()" value="' . esc_attr(home_url('/') . ' | ' . sf_fleet_key()) . '"></p><p class="description">The key only lets someone read the totals on this page. It cannot change anything.</p>';
        $form('newkey'); submit_button('Make a new key', 'secondary', 'submit', false); echo '</form>';
    }

    if ($tab === 'all') {
        $rows = [['url' => home_url('/'), 'self' => 1] + sf_site_status()];
        foreach (sf_fleet_sites() as $site) $rows[] = sf_fleet_fetch($site);
        usort($rows, function ($a, $b) { $w = function ($r) { return isset($r['error']) ? 1000 : ($r['health']['fail'] * 10 + $r['health']['warn']); }; return $w($b) <=> $w($a); });
        $tot = ['s' => 0, 'p' => 0, 'paid' => 0, 'conf' => 0.0];
        echo '<p>Sites with the most open problems come first. Numbers are each site\'s own counters; earnings come from imported Amazon reports.</p><table class="widefat striped"><thead><tr><th>Site</th><th>Health</th><th>First thing to fix</th><th>Visits 7d</th><th>vs week before</th><th>Pages / visit</th><th>From Facebook</th><th>From search</th><th>Paid clicks 7d</th><th>Confirmed 30d</th><th>Version</th></tr></thead><tbody>';
        foreach ($rows as $r) {
            $host = wp_parse_url($r['url'], PHP_URL_HOST) . (!empty($r['self']) ? ' (this site)' : '');
            if (isset($r['error'])) { echo '<tr><td><a href="' . esc_url($r['url'] . 'wp-admin/') . '">' . esc_html($host) . '</a></td><td colspan="10"><span style="color:#c53030;font-weight:600">&#9679; No answer:</span> ' . esc_html($r['error']) . '</td></tr>'; continue; }
            $first = ''; foreach (['fail', 'warn'] as $lvl) { foreach ((array) $r['checks'] as $c) if ($c['status'] === $lvl) { $first = $c['label']; break 2; } }
            $a = $r['d7']; $b = $r['prev7']; $chg = $b['sessions'] ? round(100 * ($a['sessions'] - $b['sessions']) / $b['sessions']) : null;
            $tot['s'] += $a['sessions']; $tot['p'] += $a['views']; $tot['paid'] += $a['paid']; $tot['conf'] += (float) $r['earnings30']['confirmed'];
            echo '<tr><td><a href="' . esc_url($r['url'] . 'wp-admin/admin.php?page=scenefinder-fleet') . '"><strong>' . esc_html($host) . '</strong></a></td>'
                . '<td style="white-space:nowrap"><span style="color:' . ($r['health']['fail'] ? $dot['fail'] : ($r['health']['warn'] ? $dot['warn'] : $dot['ok'])) . ';font-weight:600">&#9679;</span> ' . (int) $r['health']['fail'] . ' blocking, ' . (int) $r['health']['warn'] . ' to do</td><td>' . esc_html($first ?: '—') . '</td>'
                . '<td>' . number_format($a['sessions']) . '</td><td' . ($chg !== null && $chg <= -50 ? ' style="color:#c53030;font-weight:600"' : '') . '>' . ($chg === null ? '—' : ($chg > 0 ? '+' : '') . $chg . '%') . '</td>'
                . '<td>' . ($a['sessions'] ? number_format($a['views'] / $a['sessions'], 2) : '—') . '</td><td>' . $pct($a['src']['facebook'], $a['sessions']) . '</td><td>' . $pct($a['src']['search'], $a['sessions']) . '</td>'
                . '<td>' . number_format($a['paid']) . '</td><td>$' . number_format((float) $r['earnings30']['confirmed'], 2) . '</td><td' . ($r['version'] !== SF_VERSION ? ' style="color:#d4740e"' : '') . '>' . esc_html($r['version']) . '</td></tr>';
        }
        echo '</tbody><tfoot><tr><th>Total</th><th colspan="2"></th><th>' . number_format($tot['s']) . '</th><th></th><th>' . ($tot['s'] ? number_format($tot['p'] / $tot['s'], 2) : '—') . '</th><th colspan="2"></th><th>' . number_format($tot['paid']) . '</th><th>$' . number_format($tot['conf'], 2) . '</th><th></th></tr></tfoot></table>';
        $form('refresh'); submit_button('Read all sites again now', 'secondary', 'submit', false); echo ' <span class="description">Otherwise each site is re-read every 10 minutes.</span></form>';
        $form('sites');
        echo '<h2>Your other sites</h2><p>One per line: <code>https://site.com/ | key</code>. Copy the line from <em>Sites &rsaquo; This site</em> on each of them. Keys are stored in this site\'s database.</p><textarea class="large-text code" rows="6" name="sites">' . esc_textarea((string) get_option('sf_fleet_sites', '')) . '</textarea>';
        submit_button('Save list'); echo '</form>';
    }

    if ($tab === 'copy') {
        $ex = ['_sf' => 'settings', '_from' => home_url('/'), '_version' => SF_VERSION];
        foreach (sf_settings_keys() as $k) { $v = get_option($k, null); if ($v !== null && $v !== [] && $v !== '') $ex[$k] = $v; }
        echo '<h2>1. Copy from this site</h2><p>Modules, button wording, tests, partner programmes, products, ad and email settings. Not included: the Amazon tracking ID, Facebook verification code and this site\'s key, because each site has its own.</p><textarea class="large-text code" rows="8" readonly onclick="this.select()">' . esc_textarea(wp_json_encode($ex)) . '</textarea>';
        $form('import');
        echo '<h2>2. Paste into this site</h2><p>This replaces the same settings here.</p><textarea class="large-text code" rows="8" name="json"></textarea><p><label><input type="checkbox" name="with_ads" value="1"> Also replace the ad code on this site</label></p>';
        submit_button('Replace settings on this site'); echo '</form>';
    }
    echo '</div>';
}

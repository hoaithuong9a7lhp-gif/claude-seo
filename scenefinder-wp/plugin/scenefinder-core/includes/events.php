<?php
/**
 * First-party counters. No cookies, no IP addresses, no user IDs and no fingerprinting: only daily totals per
 * (event, page, label, position, campaign, tracking ID, test variant, device class, country) are stored.
 * These are IMPRESSIONS and CLICKS on this site. They never identify a person and they never identify an
 * Amazon purchase: sales, bounties and earnings only come from the Amazon Associates reports (see earnings.php).
 */
if (!defined('ABSPATH')) exit;

const SF_DB_VERSION = '2';

function sf_events_table() { global $wpdb; return $wpdb->prefix . 'sf_event_counts'; }
function sf_earnings_table() { global $wpdb; return $wpdb->prefix . 'sf_earnings'; }

function sf_event_names() {
    return ['pageview', 'session_start', 'search', 'movie_card_impression', 'cta_impression', 'movie_card_click', 'where_to_watch_click', 'streaming_provider_click',
        'amazon_product_click', 'amazon_prime_click', 'watchlist_add', 'related_movie_click', 'collection_click', 'share_click', 'quiz_started', 'quiz_completed', 'internal_cta', 'newsletter_signup', 'search_miss', 'search_suggest_click',
        'provider_click', 'affiliate_click']; // the last two are pre-1.4 names, still accepted from cached pages
}
/** Clicks that leave the site. */
function sf_outbound_events() { return ['streaming_provider_click', 'amazon_product_click', 'amazon_prime_click', 'provider_click', 'affiliate_click']; }

function sf_events_install() {
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $cs = $wpdb->get_charset_collate();
    dbDelta('CREATE TABLE ' . sf_events_table() . " (
        id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
        day date NOT NULL,
        event varchar(32) NOT NULL,
        path varchar(190) NOT NULL DEFAULT '',
        label varchar(80) NOT NULL DEFAULT '',
        campaign varchar(64) NOT NULL DEFAULT '',
        content varchar(64) NOT NULL DEFAULT '',
        tag varchar(64) NOT NULL DEFAULT '',
        pos varchar(32) NOT NULL DEFAULT '',
        ptype varchar(16) NOT NULL DEFAULT '',
        movie varchar(80) NOT NULL DEFAULT '',
        scene varchar(80) NOT NULL DEFAULT '',
        variant varchar(64) NOT NULL DEFAULT '',
        device varchar(8) NOT NULL DEFAULT '',
        src varchar(12) NOT NULL DEFAULT '',
        country varchar(2) NOT NULL DEFAULT '',
        paid tinyint(1) NOT NULL DEFAULT 0,
        n int(10) unsigned NOT NULL DEFAULT 0,
        PRIMARY KEY  (id),
        KEY day_event (day, event),
        KEY path (path)
    ) $cs;");
    dbDelta('CREATE TABLE ' . sf_earnings_table() . " (
        id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
        day date NOT NULL,
        tag varchar(64) NOT NULL DEFAULT '',
        kind varchar(12) NOT NULL DEFAULT 'fees',
        status varchar(12) NOT NULL DEFAULT 'confirmed',
        items int(10) NOT NULL DEFAULT 0,
        revenue decimal(12,2) NOT NULL DEFAULT 0,
        amount decimal(12,2) NOT NULL DEFAULT 0,
        batch varchar(40) NOT NULL DEFAULT '',
        PRIMARY KEY  (id),
        KEY day_tag (day, tag),
        KEY batch (batch)
    ) $cs;");
    update_option('sf_db_version', SF_DB_VERSION);
}
add_action('plugins_loaded', function () { if (get_option('sf_db_version') !== SF_DB_VERSION) sf_events_install(); });

/** Add one aggregated count. $b is untrusted input from the browser. */
function sf_event_store($b) {
    global $wpdb;
    if (!is_array($b) || !in_array($b['event'] ?? '', sf_event_names(), true)) return;
    if ($b['event'] === 'pageview' && !get_option('sf_track_pageviews', 1)) return;
    $clip = function ($v, $n) { return mb_substr(sanitize_text_field(is_scalar($v) ? (string) $v : ''), 0, $n); };
    $pick = function ($v, $allowed) { return in_array($v, $allowed, true) ? $v : ''; };
    $tag = $clip($b['tag'] ?? '', 64);
    // Country comes only from a CDN header when one is present (Cloudflare). No IP lookup is done here.
    $cc = strtoupper((string) ($_SERVER['HTTP_CF_IPCOUNTRY'] ?? ''));
    $row = [
        'day' => gmdate('Y-m-d'), 'event' => $b['event'], 'path' => $clip(strtok((string) ($b['path'] ?? ''), '?'), 190), 'label' => $clip($b['label'] ?? '', 80),
        'campaign' => $clip($b['utm_campaign'] ?? '', 64), 'content' => $clip($b['utm_content'] ?? '', 64), 'tag' => sf_valid_tag($tag) ? $tag : '',
        'pos' => $clip($b['pos'] ?? '', 32), 'ptype' => $pick($b['ptype'] ?? '', ['home', 'movie', 'collection', 'guide', 'shop', 'mood', 'find', 'list', 'page']),
        'movie' => sanitize_title($clip($b['movie'] ?? '', 80)), 'scene' => sanitize_title($clip($b['scene'] ?? '', 80)),
        'variant' => preg_replace('/[^a-z0-9:,_-]/i', '', $clip($b['variant'] ?? '', 64)), 'device' => $pick($b['device'] ?? '', ['mobile', 'tablet', 'desktop']),
        'src' => $pick($b['src'] ?? '', ['facebook', 'search', 'email', 'other']), 'country' => preg_match('/^[A-Z]{2}$/', $cc) && $cc !== 'XX' ? $cc : '', 'paid' => empty($b['paid']) ? 0 : 1,
    ];
    $n = max(1, min(100, (int) ($b['n'] ?? 1)));
    $t = sf_events_table();
    $where = implode(' AND ', array_map(function ($k) { return "$k = %s"; }, array_keys($row)));
    if ($row['path'] !== '' && $row['path'][0] !== '/') $row['path'] = '';
    $hit = $wpdb->query($wpdb->prepare("UPDATE $t SET n = n + %d WHERE $where", array_merge([$n], array_values($row))));
    if ($hit) return;
    // New rows are limited per day, so made-up paths and labels cannot fill the database. Real rows keep counting.
    $cap = (array) get_option('sf_ev_cap', []);
    if (($cap['d'] ?? '') !== $row['day']) $cap = ['d' => $row['day'], 'n' => 0];
    if ($cap['n'] >= sf_event_row_cap()) return;
    $cap['n']++;
    update_option('sf_ev_cap', $cap, false);
    $wpdb->insert($t, $row + ['n' => $n]);
}

function sf_event_row_cap() { return max(100, (int) apply_filters('sf_event_row_cap', 20000)); }

/** True when the browser says the request was sent by a page of this site. Stops other websites from posting counters. */
function sf_same_site_request() {
    $from = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($from === '' || $from === 'null') $from = (string) ($_SERVER['HTTP_REFERER'] ?? '');
    $host = strtolower((string) wp_parse_url($from, PHP_URL_HOST));
    return $host !== '' && $host === strtolower((string) wp_parse_url(home_url('/'), PHP_URL_HOST));
}

add_action('rest_api_init', function () {
    register_rest_route('sf/v1', '/event', ['methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $req) {
        $ua = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
        $raw = (string) $req->get_body();
        $b = strlen($raw) <= 16384 && sf_same_site_request() ? json_decode($raw, true, 4) : null;
        if (is_array($b) && $ua !== '' && !preg_match('/bot|crawl|spider|preview|headless/i', $ua)) {
            // One beacon may carry a small batch (impressions are counted in the browser and sent once per page).
            foreach (array_slice(isset($b['batch']) && is_array($b['batch']) ? $b['batch'] : [$b], 0, 25) as $e) sf_event_store($e);
        }
        return new WP_REST_Response(null, 204);
    }]);
});

function sf_sum($events) { return "SUM(CASE WHEN event IN ('" . implode("','", $events) . "') THEN n ELSE 0 END)"; }

function sf_events_report($days = 30) {
    global $wpdb; $t = sf_events_table();
    $since = gmdate('Y-m-d', time() - $days * DAY_IN_SECONDS);
    $out = sf_sum(sf_outbound_events());
    $paid = "SUM(CASE WHEN (paid = 1 OR event = 'affiliate_click') AND event IN ('" . implode("','", sf_outbound_events()) . "') THEN n ELSE 0 END)";
    $views = sf_sum(['pageview']);
    return [
        'totals' => $wpdb->get_results($wpdb->prepare("SELECT event, SUM(n) AS n FROM $t WHERE day >= %s GROUP BY event ORDER BY n DESC", $since), ARRAY_A),
        'campaigns' => $wpdb->get_results($wpdb->prepare("SELECT campaign, $views AS views, $out AS outbound, $paid AS paid FROM $t WHERE day >= %s GROUP BY campaign ORDER BY views DESC LIMIT 50", $since), ARRAY_A),
        'pages' => $wpdb->get_results($wpdb->prepare("SELECT path, $views AS views, $out AS outbound, $paid AS paid FROM $t WHERE day >= %s GROUP BY path ORDER BY $out DESC, views DESC LIMIT 30", $since), ARRAY_A),
        'positions' => $wpdb->get_results($wpdb->prepare("SELECT pos, " . sf_sum(['movie_card_impression', 'cta_impression']) . " AS shown, " . sf_sum(['movie_card_click', 'related_movie_click', 'where_to_watch_click', 'collection_click', 'internal_cta']) . " AS onsite, $out AS outbound FROM $t WHERE day >= %s AND pos <> '' GROUP BY pos ORDER BY shown DESC LIMIT 40", $since), ARRAY_A),
        'devices' => $wpdb->get_results($wpdb->prepare("SELECT CONCAT(device, ' / ', src) AS seg, " . sf_sum(['session_start']) . " AS sessions, $views AS views, " . sf_sum(['where_to_watch_click']) . " AS watch, $out AS outbound FROM $t WHERE day >= %s GROUP BY device, src ORDER BY views DESC", $since), ARRAY_A),
        'labels' => $wpdb->get_results($wpdb->prepare("SELECT event, label, SUM(n) AS n, SUM(CASE WHEN paid = 1 THEN n ELSE 0 END) AS paid FROM $t WHERE day >= %s AND event IN ('" . implode("','", sf_outbound_events()) . "') GROUP BY event, label ORDER BY n DESC LIMIT 40", $since), ARRAY_A),
    ];
}

/** Site-wide engagement for a period. */
function sf_engagement($days = 30, $variant_like = '') {
    global $wpdb; $t = sf_events_table();
    $since = gmdate('Y-m-d', time() - $days * DAY_IN_SECONDS);
    $sql = "SELECT " . sf_sum(['session_start']) . " AS sessions, SUM(CASE WHEN event = 'session_start' AND label = 'returning' THEN n ELSE 0 END) AS ret, " . sf_sum(['pageview']) . " AS views, "
        . sf_sum(sf_outbound_events()) . " AS outbound FROM $t WHERE day >= %s";
    $args = [$since];
    if ($variant_like !== '') { $sql .= ' AND variant LIKE %s'; $args[] = '%' . $wpdb->esc_like($variant_like) . '%'; }
    $r = (array) $wpdb->get_row($wpdb->prepare($sql, $args), ARRAY_A);
    return array_map('intval', $r + ['sessions' => 0, 'ret' => 0, 'views' => 0, 'outbound' => 0]);
}

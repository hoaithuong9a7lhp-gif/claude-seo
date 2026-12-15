<?php
/**
 * First-party click counters. No cookies and no personal data: only daily totals per
 * (event, path, label, campaign, tracking ID) are stored. These are CLICKS, not sales:
 * conversions and earnings only ever come from the Amazon Associates reports.
 */
if (!defined('ABSPATH')) exit;

function sf_events_table() { global $wpdb; return $wpdb->prefix . 'sf_event_counts'; }

function sf_events_install() {
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    dbDelta('CREATE TABLE ' . sf_events_table() . " (
        id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
        day date NOT NULL,
        event varchar(20) NOT NULL,
        path varchar(190) NOT NULL DEFAULT '',
        label varchar(80) NOT NULL DEFAULT '',
        campaign varchar(64) NOT NULL DEFAULT '',
        content varchar(64) NOT NULL DEFAULT '',
        tag varchar(64) NOT NULL DEFAULT '',
        n int(10) unsigned NOT NULL DEFAULT 0,
        PRIMARY KEY  (id),
        KEY day_event (day, event),
        KEY path (path)
    ) " . $wpdb->get_charset_collate() . ';');
    update_option('sf_db_version', '1');
}
add_action('plugins_loaded', function () { if (get_option('sf_db_version') !== '1') sf_events_install(); });

add_action('rest_api_init', function () {
    register_rest_route('sf/v1', '/event', ['methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $req) {
        global $wpdb;
        $b = json_decode($req->get_body(), true);
        $events = ['pageview', 'provider_click', 'affiliate_click', 'internal_cta', 'watchlist_add', 'search'];
        if (!is_array($b) || !in_array($b['event'] ?? '', $events, true)) return new WP_REST_Response(null, 204);
        if ($b['event'] === 'pageview' && !get_option('sf_track_pageviews', 1)) return new WP_REST_Response(null, 204);
        $ua = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
        if ($ua === '' || preg_match('/bot|crawl|spider|preview|headless/i', $ua)) return new WP_REST_Response(null, 204);
        $clip = function ($v, $n) { return mb_substr(sanitize_text_field((string) ($v ?? '')), 0, $n); };
        $tag = $clip($b['tag'] ?? '', 64);
        $row = ['day' => gmdate('Y-m-d'), 'event' => $b['event'], 'path' => $clip(strtok((string) ($b['path'] ?? ''), '?'), 190), 'label' => $clip($b['label'] ?? '', 80),
            'campaign' => $clip($b['utm_campaign'] ?? '', 64), 'content' => $clip($b['utm_content'] ?? '', 64), 'tag' => sf_valid_tag($tag) ? $tag : ''];
        $t = sf_events_table();
        $hit = $wpdb->query($wpdb->prepare("UPDATE $t SET n = n + 1 WHERE day = %s AND event = %s AND path = %s AND label = %s AND campaign = %s AND content = %s AND tag = %s", array_values($row)));
        if (!$hit) $wpdb->insert($t, $row + ['n' => 1]);
        return new WP_REST_Response(null, 204);
    }]);
});

function sf_events_report($days = 30) {
    global $wpdb; $t = sf_events_table();
    $since = gmdate('Y-m-d', time() - $days * DAY_IN_SECONDS);
    return [
        'totals' => $wpdb->get_results($wpdb->prepare("SELECT event, SUM(n) AS n FROM $t WHERE day >= %s GROUP BY event ORDER BY n DESC", $since), ARRAY_A),
        'campaigns' => $wpdb->get_results($wpdb->prepare("SELECT campaign, SUM(CASE WHEN event='pageview' THEN n ELSE 0 END) AS views, SUM(CASE WHEN event='provider_click' THEN n ELSE 0 END) AS provider, SUM(CASE WHEN event='affiliate_click' THEN n ELSE 0 END) AS affiliate FROM $t WHERE day >= %s GROUP BY campaign ORDER BY views DESC LIMIT 50", $since), ARRAY_A),
        'pages' => $wpdb->get_results($wpdb->prepare("SELECT path, SUM(CASE WHEN event='pageview' THEN n ELSE 0 END) AS views, SUM(CASE WHEN event='provider_click' THEN n ELSE 0 END) AS provider, SUM(CASE WHEN event='affiliate_click' THEN n ELSE 0 END) AS affiliate FROM $t WHERE day >= %s GROUP BY path ORDER BY SUM(CASE WHEN event IN ('provider_click','affiliate_click') THEN n ELSE 0 END) DESC, views DESC LIMIT 30", $since), ARRAY_A),
    ];
}

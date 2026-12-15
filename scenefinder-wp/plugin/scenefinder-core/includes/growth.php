<?php
/**
 * Income that does not depend on a purchase: display ad slots, an email sign-up box and a weekly digest feed.
 *  - Everything is off until the owner switches it on (Monetization > Ads & email).
 *  - At most two ad slots on a movie page, always labelled "Advertisement", never over the content, with reserved height.
 *  - The sign-up form posts straight to the owner's email service. This site stores no email address.
 *  - The weekly feed (/feed/sf-weekly/) has one item per week, so an RSS-to-email service sends one email a week by itself.
 */
if (!defined('ABSPATH')) exit;

function sf_growth($key = null) {
    static $o = null;
    if ($o === null) $o = wp_parse_args((array) get_option('sf_growth', []), [
        'ads' => 0, 'ads_demo' => 0, 'ad_1' => '', 'ad_2' => '',
        'news' => 0, 'news_action' => '', 'news_method' => 'post', 'news_field' => 'email',
        'news_title' => 'The 5 funniest scenes people shared this week', 'news_sub' => 'One short email every week. Movie titles included, so you never have to ask "what movie is this?" again.',
    ]);
    return $key === null ? $o : ($o[$key] ?? null);
}

/** One labelled ad slot. $n is 1 (after the scenes) or 2 (lower on the page). Returns '' when ads are off or the slot is empty. */
function sf_ad_slot($n) {
    $n = (int) $n === 2 ? 2 : 1;
    if (!sf_growth('ads')) return '';
    $code = trim((string) sf_growth('ad_' . $n));
    if ($code === '' && !sf_growth('ads_demo')) return '';
    $inner = $code !== '' ? $code : '<div class="sf-ad__demo">Ad space ' . $n . ' &middot; preview only, no ad code yet</div>';
    return '<aside class="sf-ad" aria-label="Advertisement"><span class="sf-ad__l">Advertisement</span>' . $inner . '</aside>';
}

function sf_newsletter($a = []) {
    $action = (string) sf_growth('news_action');
    if (!sf_growth('news') || $action === '') return '';
    $a += ['pos' => 'movie'];
    return '<section class="sf-card sf-pad sf-news" aria-labelledby="news-h"><div><h2 id="news-h" class="sf-h3">' . esc_html(sf_growth('news_title')) . '</h2><p class="sf-muted sf-small">' . esc_html(sf_growth('news_sub')) . '</p></div>'
        . '<form class="sf-news__f" action="' . esc_url($action) . '" method="' . (sf_growth('news_method') === 'get' ? 'get' : 'post') . '" target="_blank" rel="noopener">'
        . '<label class="screen-reader-text" for="sf-news-e-' . esc_attr($a['pos']) . '">Email address</label><input id="sf-news-e-' . esc_attr($a['pos']) . '" type="email" name="' . esc_attr(sf_growth('news_field')) . '" required autocomplete="email" placeholder="you@example.com">'
        . '<button class="sf-btn" data-ev="newsletter_signup" data-label="' . esc_attr($a['pos']) . '">Send me the scenes</button></form>'
        . '<p class="sf-note">Free. Unsubscribe with one click. Your address goes to our email service only, see <a href="' . esc_url(home_url('/privacy/')) . '">privacy</a>.</p></section>';
}

add_action('init', function () {
    add_shortcode('sf_ad', function ($a) { $a = shortcode_atts(['slot' => 1], $a); return sf_ad_slot($a['slot']); });
    add_shortcode('sf_newsletter', function () { return sf_newsletter(['pos' => 'shortcode']); });
    add_feed('sf-weekly', 'sf_weekly_feed');
});
add_action('init', function () { if (get_option('sf_rw') !== SF_VERSION) { flush_rewrite_rules(false); update_option('sf_rw', SF_VERSION); } }, 99);

/** Movies for this week's digest: most viewed movie pages in the last 7 days (own counters), topped up with curated titles. */
function sf_weekly_picks($count = 5) {
    global $wpdb;
    $by = [];
    foreach (sf_catalogue() as $m) if (!empty($m['scenes'])) $by[$m['slug']] = $m;
    $picks = [];
    $t = $wpdb->prefix . 'sf_event_counts';
    $rows = $wpdb->get_col($wpdb->prepare("SELECT movie FROM $t WHERE event = 'pageview' AND movie <> '' AND day >= %s GROUP BY movie ORDER BY SUM(n) DESC LIMIT 30", gmdate('Y-m-d', time() - 7 * DAY_IN_SECONDS))); // phpcs:ignore
    foreach ((array) $rows as $slug) if (isset($by[$slug]) && count($picks) < $count) $picks[$slug] = $by[$slug];
    $ranked = count($picks);
    if (count($picks) < $count) {
        // Not enough traffic data yet: fill with a rotation that changes every week, and say so in the email.
        $rest = array_values(array_diff_key($by, $picks));
        mt_srand((int) gmdate('oW')); shuffle($rest); mt_srand();
        foreach ($rest as $m) { if (count($picks) >= $count) break; $picks[$m['slug']] = $m; }
    }
    return ['movies' => array_values($picks), 'ranked' => $ranked];
}

function sf_weekly_feed() {
    $p = sf_weekly_picks();
    $week = gmdate('o-\WW'); $monday = strtotime('monday this week 00:00 UTC');
    $html = '<p>' . ($p['ranked'] >= 3 ? 'The movie scenes our visitors looked up most this week:' : 'A fresh pick of movie scenes people keep sharing:') . '</p><ol>';
    foreach ($p['movies'] as $m) {
        $u = add_query_arg(['utm_source' => 'newsletter', 'utm_medium' => 'email', 'utm_campaign' => $week], $m['url']);
        $html .= '<li><p><a href="' . esc_url($u) . '"><strong>' . esc_html($m['scenes'][0]['title']) . '</strong></a><br>From ' . esc_html($m['title']) . ' (' . (int) $m['year'] . '). ' . esc_html(wp_trim_words($m['scenes'][0]['context'], 28)) . '</p></li>';
    }
    $html .= '</ol><p><a href="' . esc_url(add_query_arg(['utm_source' => 'newsletter', 'utm_medium' => 'email', 'utm_campaign' => $week], home_url('/find/'))) . '">Saw another scene? Find the movie.</a></p>';
    header('Content-Type: application/rss+xml; charset=UTF-8');
    echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>' . esc_html(get_bloginfo('name')) . ' weekly</title><link>' . esc_url(home_url('/')) . '</link><description>One digest a week.</description>';
    echo '<item><title>' . esc_html(sf_growth('news_title')) . '</title><link>' . esc_url(home_url('/')) . '</link><guid isPermaLink="false">sf-weekly-' . esc_html($week) . '</guid><pubDate>' . esc_html(gmdate('r', $monday)) . '</pubDate><content:encoded><![CDATA[' . $html . ']]></content:encoded></item></channel></rss>';
}

/* ---------------------------------------------------------------- admin (tab inside Monetization) */

function sf_growth_save($in) {
    $msg = []; $cur = (array) get_option('sf_growth', []);
    foreach (['ads', 'ads_demo', 'news'] as $k) $cur[$k] = empty($in[$k]) ? 0 : 1;
    foreach (['ad_1', 'ad_2'] as $k) {
        if (!isset($in[$k])) continue;
        if (current_user_can('unfiltered_html')) $cur[$k] = trim((string) $in[$k]); else $msg[] = 'Ad code was not saved: your account may not save scripts.';
    }
    $u = esc_url_raw(trim((string) ($in['news_action'] ?? '')), ['https']);
    if (!empty($in['news_action']) && !$u) $msg[] = 'The sign-up address must start with https://.';
    $cur['news_action'] = $u;
    $cur['news_method'] = ($in['news_method'] ?? '') === 'get' ? 'get' : 'post';
    $f = preg_replace('/[^A-Za-z0-9_\[\]\-]/', '', (string) ($in['news_field'] ?? 'email'));
    $cur['news_field'] = $f ?: 'email';
    foreach (['news_title', 'news_sub'] as $k) if (!empty($in[$k])) $cur[$k] = sanitize_text_field($in[$k]);
    update_option('sf_growth', $cur);
    $msg[] = 'Saved.';
    return $msg;
}

function sf_growth_tab() {
    $o = (array) get_option('sf_growth', []) + sf_growth();
    $cb = function ($k, $label) use ($o) { echo '<label><input type="checkbox" name="g[' . esc_attr($k) . ']" value="1" ' . checked(!empty($o[$k]), true, false) . '> ' . esc_html($label) . '</label><br>'; };
    echo '<h2>Display ads</h2><p class="description">Paid per view, no purchase needed. Join an ad network first (AdSense, Journey by Mediavine, Raptive&hellip;), then paste the code of one ad unit per slot. Networks that place ads automatically may add their own positions: limit them in the network\'s settings.</p><p>';
    $cb('ads', 'Show ad slots on movie pages (at most two, each labelled "Advertisement")');
    $cb('ads_demo', 'Show a grey preview box in empty slots, to check the layout before you have ad code');
    echo '</p><table class="form-table" role="presentation">';
    foreach ([1 => 'Slot 1 — after the scene notes', 2 => 'Slot 2 — before "Find your next movie"'] as $n => $label) echo '<tr><th><label for="sf_ad_' . $n . '">' . esc_html($label) . '</label></th><td><textarea id="sf_ad_' . $n . '" class="large-text code" rows="4" name="g[ad_' . $n . ']">' . esc_textarea($o['ad_' . $n]) . '</textarea></td></tr>';
    echo '</table><p class="description">Elsewhere: shortcode <code>[sf_ad slot="1"]</code>.</p>';
    echo '<h2>Email sign-up</h2><p class="description">The form sends the address straight to your email service; this site keeps no copy. In that service, create an &ldquo;RSS to email&rdquo; automation with this feed and it sends one digest a week by itself: <code>' . esc_html(home_url('/feed/sf-weekly/')) . '</code></p><p>';
    $cb('news', 'Show the sign-up box on movie pages');
    echo '</p><table class="form-table" role="presentation"><tr><th><label for="sf_na">Form address from your email service</label></th><td><input id="sf_na" class="large-text code" name="g[news_action]" value="' . esc_attr($o['news_action']) . '" placeholder="https://&hellip;"><p class="description">The <code>action</code> address of the service\'s HTML form. Empty = the box stays hidden.</p></td></tr>';
    echo '<tr><th>Method / email field name</th><td><select name="g[news_method]"><option value="post"' . selected($o['news_method'], 'post', false) . '>POST</option><option value="get"' . selected($o['news_method'], 'get', false) . '>GET</option></select> <input class="code" name="g[news_field]" value="' . esc_attr($o['news_field']) . '"></td></tr>';
    echo '<tr><th><label for="sf_nt">Headline</label></th><td><input id="sf_nt" class="large-text" name="g[news_title]" value="' . esc_attr($o['news_title']) . '"></td></tr><tr><th><label for="sf_ns">Line under it</label></th><td><input id="sf_ns" class="large-text" name="g[news_sub]" value="' . esc_attr($o['news_sub']) . '"></td></tr></table>';
}

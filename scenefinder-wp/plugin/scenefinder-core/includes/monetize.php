<?php
/**
 * SceneFinder > Monetization: module switches, button wording, Amazon products, wording tests,
 * Amazon report import, performance and a link check.
 *
 * Money is always shown in three separate buckets and never added together:
 *   Estimated  = ordered items from the Amazon Orders report (not yet shipped, fee not final)
 *   Confirmed  = fees and bounties in the Amazon Earnings / Bounty reports (still subject to returns)
 *   Paid out   = payments you typed in after Amazon actually paid
 * Clicks counted on this site are never presented as sales.
 */
if (!defined('ABSPATH')) exit;

/* ------------------------------------------------------------------ tests + country destinations */

function sf_ab_tests() { return array_filter((array) get_option('sf_ab', []), function ($t) { return !empty($t['on']) && count((array) ($t['v'] ?? [])) >= 2; }); }

// While a test runs, the server prints its variant A.
add_filter('option_sf_mon', function ($o) {
    $o = (array) $o;
    foreach (sf_ab_tests() as $slot => $t) $o[['watch' => 'cta_watch', 'product' => 'cta_product', 'disc' => 'cta_disc', 'prime' => 'cta_prime_search'][$slot] ?? '_'] = $t['v'][0]['t'];
    return $o;
});
add_filter('default_option_sf_mon', function ($o) { return apply_filters('option_sf_mon', is_array($o) ? $o : []); });

/** Other Amazon stores: country code => [host, tag]. Each store needs its own Associates account and tracking ID. */
function sf_country_amz($country = null) {
    $hosts = ['GB' => 'www.amazon.co.uk', 'CA' => 'www.amazon.ca', 'AU' => 'www.amazon.com.au'];
    $out = [];
    foreach (preg_split('/\R/', (string) get_option('sf_country_tags', '')) as $line) {
        $p = array_map('trim', explode('=', $line, 2));
        if (count($p) === 2 && isset($hosts[strtoupper($p[0])]) && sf_valid_tag($p[1])) $out[strtoupper($p[0])] = ['host' => $hosts[strtoupper($p[0])], 'tag' => $p[1]];
    }
    return $country === null ? $out : ($out[$country] ?? null);
}

/* ------------------------------------------------------------------ products */

/** Parse pasted product lines: name | amazon link | category | where | note | image URL. */
function sf_parse_product_lines($text) {
    $cats = sf_shop_cats(); $rows = []; $errors = [];
    foreach (preg_split('/\R/', (string) $text) as $i => $line) {
        if (trim($line) === '') continue;
        $p = array_map('trim', explode('|', $line));
        $n = $i + 1;
        if (count($p) < 2) { $errors[] = "Line $n: use name | Amazon link | category | where | note."; continue; }
        $url = esc_url_raw($p[1], ['https']);
        if (!$url || !sf_is_amazon_url($url)) { $errors[] = "Line $n: the link must be a full https://www.amazon… product or search link (short amzn.to links cannot carry per-page tracking IDs)."; continue; }
        $url = remove_query_arg(['tag', 'linkCode', 'linkId', 'ref_', 'ref'], $url); // your own ID is added when the page is shown
        $cat = 'other';
        foreach ($cats as $k => $c) if (strcasecmp($k, $p[2] ?? '') === 0 || strcasecmp($c[0], $p[2] ?? '') === 0) $cat = $k;
        $where = [];
        foreach (array_filter(array_map('trim', explode(',', $p[3] ?? 'night'))) as $w) {
            if (strcasecmp($w, 'night') === 0) $where[] = 'night';
            elseif (stripos($w, 'guide:') === 0) $where[] = 'guide:' . sanitize_title(substr($w, 6));
            elseif ($id = sf_find_movie_id($w)) $where[] = get_post_field('post_name', $id);
            else $errors[] = "Line $n: no single movie matches “{$w}”, so it was skipped for that movie.";
        }
        $img = !empty($p[5]) ? esc_url_raw($p[5], ['https']) : '';
        $rows[] = ['id' => substr(md5($url), 0, 8), 'name' => sanitize_text_field($p[0]), 'url' => $url, 'cat' => $cat, 'where' => array_values(array_unique($where)) ?: ['night'], 'blurb' => sanitize_text_field($p[4] ?? ''), 'image' => $img];
    }
    return [$rows, $errors];
}

/* ------------------------------------------------------------------ Amazon report import */

/**
 * Read an Amazon Associates CSV/TSV export. Column names differ between reports and change over time,
 * so columns are found by name and the result is shown back to the user before it is trusted.
 */
function sf_parse_amazon_report($raw, $fallback_day) {
    $raw = preg_replace('/^\xEF\xBB\xBF/', '', (string) $raw);
    $lines = preg_split('/\R/', $raw);
    $delim = substr_count($raw, "\t") > substr_count($raw, ',') ? "\t" : ',';
    $head = null; $rows = []; $map = [];
    $find = function ($cells, $patterns) { foreach ($patterns as $re) foreach ($cells as $i => $c) if (preg_match($re, $c)) return $i; return -1; };
    foreach ($lines as $line) {
        if (trim($line) === '') continue;
        $cells = array_map('trim', str_getcsv($line, $delim, '"', '\\'));
        if ($head === null) {
            if ($find($cells, ['/tracking\s*id/i']) < 0) continue; // title lines above the header
            $head = $cells;
            $map = ['tag' => $find($cells, ['/tracking\s*id/i']), 'day' => $find($cells, ['/date\s*shipped/i', '/^date$/i', '/date/i']),
                'amount' => $find($cells, ['/ad\s*fees/i', '/bounty/i', '/earnings/i', '/fees/i']), 'revenue' => $find($cells, ['/revenue/i', '/^price/i']), 'items' => $find($cells, ['/items\s*shipped/i', '/quantity|qty/i', '/ordered\s*items/i'])];
            continue;
        }
        $num = function ($k) use ($cells, $map) { return $map[$k] >= 0 && isset($cells[$map[$k]]) ? (float) preg_replace('/[^0-9.\-]/', '', $cells[$map[$k]]) : 0.0; };
        $tag = $cells[$map['tag']] ?? '';
        if ($tag === '' || !sf_valid_tag($tag)) continue;
        $ts = $map['day'] >= 0 && !empty($cells[$map['day']]) ? strtotime($cells[$map['day']]) : false;
        $day = $ts ? gmdate('Y-m-d', $ts) : $fallback_day;
        $key = "$day|$tag";
        $rows[$key] = ['day' => $day, 'tag' => $tag, 'items' => ($rows[$key]['items'] ?? 0) + (int) $num('items'), 'revenue' => ($rows[$key]['revenue'] ?? 0) + $num('revenue'), 'amount' => ($rows[$key]['amount'] ?? 0) + $num('amount')];
    }
    return ['head' => $head, 'map' => $map, 'rows' => array_values($rows)];
}

function sf_earnings_totals($days = 30) {
    global $wpdb; $t = sf_earnings_table();
    $since = gmdate('Y-m-d', time() - $days * DAY_IN_SECONDS);
    $out = ['estimated' => ['revenue' => 0.0, 'amount' => 0.0], 'confirmed' => ['fees' => 0.0, 'bounty' => 0.0], 'paid' => 0.0, 'tags' => []];
    foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT tag, kind, status, SUM(revenue) AS revenue, SUM(amount) AS amount, SUM(items) AS items FROM $t WHERE day >= %s GROUP BY tag, kind, status", $since), ARRAY_A) as $r) {
        if ($r['status'] === 'paid') { $out['paid'] += (float) $r['amount']; continue; }
        if ($r['status'] === 'estimated') { $out['estimated']['revenue'] += (float) $r['revenue']; $out['estimated']['amount'] += (float) $r['amount']; continue; }
        $out['confirmed'][$r['kind'] === 'bounty' ? 'bounty' : 'fees'] += (float) $r['amount'];
        $out['tags'][$r['tag']][$r['kind'] === 'bounty' ? 'bounty' : 'fees'] = ($out['tags'][$r['tag']][$r['kind'] === 'bounty' ? 'bounty' : 'fees'] ?? 0) + (float) $r['amount'];
    }
    return $out;
}

/* ------------------------------------------------------------------ admin */

add_action('admin_menu', function () {
    add_submenu_page('scenefinder', 'Monetization', 'Monetization', 'manage_options', 'scenefinder-money', 'sf_money_page');
}, 15);

add_action('admin_post_sf_money', function () {
    global $wpdb;
    if (!current_user_can('manage_options')) wp_die('Not allowed');
    check_admin_referer('sf_money');
    $tab = sanitize_key($_POST['tab'] ?? 'modules');
    $msg = [];
    $post = function ($k) { return isset($_POST[$k]) ? wp_unslash($_POST[$k]) : null; }; // phpcs:ignore

    if ($tab === 'modules') {
        $in = (array) $post('m'); $cur = (array) get_option('sf_mon', []);
        foreach (['cards', 'sticky', 'products', 'night', 'prime', 'prime_verified', 'fb', 'explore', 'paid_only'] as $k) $cur[$k] = empty($in[$k]) ? 0 : 1;
        $cur['night_on'] = in_array($in['night_on'] ?? '', ['all', 'scenes', 'off'], true) ? $in['night_on'] : 'scenes';
        $cur['sticky_primary'] = ($in['sticky_primary'] ?? '') === 'watch' ? 'watch' : 'prime';
        $presets = sf_cta_presets();
        foreach (['watch' => 'cta_watch', 'product' => 'cta_product', 'disc' => 'cta_disc', 'prime' => 'cta_prime_search'] as $slot => $k) if (in_array($in[$k] ?? '', $presets[$slot], true)) $cur[$k] = $in[$k];
        foreach (['cta_more' => ['More Like This', 'More Movies Like This'], 'cta_shop' => ['Shop on Amazon', 'Explore the Collection'], 'cta_prime' => ['Explore Amazon Prime']] as $k => $allowed) if (in_array($in[$k] ?? '', $allowed, true)) $cur[$k] = $in[$k];
        $u = esc_url_raw((string) ($in['prime_url'] ?? ''), ['https']);
        if ($u && sf_is_amazon_url($u)) $cur['prime_url'] = remove_query_arg('tag', $u);
        update_option('sf_mon', $cur);
        update_option('sf_country_tags', sanitize_textarea_field((string) $post('country_tags')));
        $msg[] = 'Settings saved.';
    } elseif ($tab === 'products') {
        $all = (array) get_option('sf_products', []);
        $drop = array_map('sanitize_key', (array) $post('drop'));
        $all = array_values(array_filter($all, function ($p) use ($drop) { return !in_array($p['id'], $drop, true); }));
        [$rows, $errors] = sf_parse_product_lines(sanitize_textarea_field((string) $post('lines')));
        foreach ($rows as $r) { $all = array_values(array_filter($all, function ($p) use ($r) { return $p['id'] !== $r['id']; })); $all[] = $r; }
        update_option('sf_products', $all, false);
        $msg[] = count($rows) . ' product(s) saved, ' . count($drop) . ' removed.';
        $msg = array_merge($msg, $errors);
    } elseif ($tab === 'tests') {
        $in = (array) $post('t'); $presets = sf_cta_presets(); $old = (array) get_option('sf_ab', []); $new = [];
        foreach ($presets as $slot => $texts) {
            $v = [];
            foreach ($texts as $i => $text) if (!empty($in[$slot]['use'][$i])) { $tag = trim((string) ($in[$slot]['tag'][$i] ?? '')); $v[] = ['t' => $text, 'tag' => sf_valid_tag($tag) ? $tag : '']; }
            $v = array_slice($v, 0, 4);
            $id = $slot . '-' . substr(md5(wp_json_encode($v)), 0, 5);
            $on = !empty($in[$slot]['on']) && count($v) >= 2;
            if (!empty($in[$slot]['on']) && count($v) < 2) $msg[] = "Test “{$slot}” was not started: tick at least two wordings.";
            $new[$slot] = ['on' => $on ? 1 : 0, 'id' => $id, 'v' => $v, 'start' => ($old[$slot]['id'] ?? '') === $id && !empty($old[$slot]['start']) ? $old[$slot]['start'] : gmdate('Y-m-d')];
        }
        update_option('sf_ab', $new);
        $msg[] = 'Tests saved.';
    } elseif ($tab === 'earnings') {
        $t = sf_earnings_table();
        if ($post('drop_batch')) { $wpdb->delete($t, ['batch' => sanitize_key($post('drop_batch'))]); $msg[] = 'Import removed.'; }
        if ((float) $post('payout_amount') > 0) {
            $day = gmdate('Y-m-d', strtotime((string) $post('payout_day')) ?: time());
            $wpdb->insert($t, ['day' => $day, 'tag' => '', 'kind' => 'payout', 'status' => 'paid', 'amount' => round((float) $post('payout_amount'), 2), 'batch' => 'payout-' . wp_generate_password(8, false)]);
            $msg[] = 'Payment recorded.';
        }
        if (!empty($_FILES['report']['tmp_name']) && (int) ($_FILES['report']['size'] ?? 0) > 8 * MB_IN_BYTES) $msg[] = 'File too large (8 MB limit).';
        elseif (!empty($_FILES['report']['tmp_name']) && is_uploaded_file($_FILES['report']['tmp_name'])) {
            $raw = (string) file_get_contents($_FILES['report']['tmp_name']); // read once, never stored on disk
            $batch = substr(sha1($raw), 0, 16);
            $type = in_array($post('type'), ['fees', 'bounty', 'orders'], true) ? $post('type') : 'fees';
            $fallback = gmdate('Y-m-d', strtotime((string) $post('report_day')) ?: time());
            if (strlen($raw) > 8 * MB_IN_BYTES) $msg[] = 'File too large (8 MB limit).';
            elseif ($wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $t WHERE batch = %s", $batch))) $msg[] = 'This exact file was imported before, so it was skipped (no double counting).';
            else {
                $r = sf_parse_amazon_report($raw, $fallback);
                if (!$r['head']) $msg[] = 'No “Tracking ID” column found. Export the report from Associates Central as CSV and try again.';
                else {
                    $sum = 0; $rev = 0;
                    foreach ($r['rows'] as $row) {
                        $wpdb->insert($t, ['day' => $row['day'], 'tag' => $row['tag'], 'kind' => $type === 'bounty' ? 'bounty' : 'fees', 'status' => $type === 'orders' ? 'estimated' : 'confirmed',
                            'items' => $row['items'], 'revenue' => round($row['revenue'], 2), 'amount' => $type === 'orders' ? 0 : round($row['amount'], 2), 'batch' => $batch]);
                        $sum += $type === 'orders' ? 0 : $row['amount']; $rev += $row['revenue'];
                    }
                    $col = function ($k) use ($r) { return $r['map'][$k] >= 0 ? '“' . $r['head'][$r['map'][$k]] . '”' : 'not found'; };
                    $msg[] = sprintf('Imported %d day/ID rows. Columns used — tracking ID: %s, date: %s, amount: %s, revenue: %s, items: %s. Totals in this file: amount %s, revenue %s. Compare these with the totals Amazon shows; if they differ, remove the import below.',
                        count($r['rows']), $col('tag'), $r['map']['day'] >= 0 ? $col('day') : 'not found (used ' . $fallback . ')', $col('amount'), $col('revenue'), $col('items'), number_format($sum, 2), number_format($rev, 2));
                }
            }
        }
    } elseif ($tab === 'growth') {
        $msg = array_merge($msg, sf_growth_save((array) $post('g')));
    } elseif ($tab === 'links') {
        set_transient('sf_link_check', sf_check_links(), HOUR_IN_SECONDS);
        $msg[] = 'Link check finished.';
    }
    set_transient('sf_money_msg', $msg, 60);
    wp_safe_redirect(admin_url('admin.php?page=scenefinder-money&tab=' . $tab));
    exit;
});

/** Format checks for Amazon links (Amazon blocks automated requests, so those are not fetched) and a HEAD request for the rest. */
function sf_check_links() {
    $links = []; $issues = []; $tag = sf_default_tag();
    foreach (sf_products() as $p) $links[] = ['Product: ' . $p['name'], $p['url']];
    foreach (get_posts(['post_type' => 'sf_movie', 'post_status' => 'publish', 'meta_key' => '_sf_links', 'posts_per_page' => 300, 'fields' => 'ids', 'no_found_rows' => true]) as $id)
        foreach (sf_movie_links($id) as $slug => $url) $links[] = [get_the_title($id) . " ($slug)", $url];
    $links[] = ['Prime module link', (string) sf_mon('prime_url')];
    $fetched = 0;
    foreach ($links as [$name, $url]) {
        $host = (string) wp_parse_url($url, PHP_URL_HOST);
        if (strpos($url, 'https://') !== 0) { $issues[] = [$name, $url, 'Not an https link']; continue; }
        if (sf_is_amazon_url($url)) {
            parse_str((string) wp_parse_url($url, PHP_URL_QUERY), $q);
            if (!empty($q['tag']) && $q['tag'] !== $tag) $issues[] = [$name, $url, 'Carries a different tracking ID (' . $q['tag'] . ')'];
            if (strpos($name, 'Product: ') === 0 && !preg_match('#/(dp|gp/product|gp/aw/d)/[A-Z0-9]{10}|/s\?|/b[/?]|/stores/#', $url)) $issues[] = [$name, $url, 'Does not look like a product, search or store page'];
            continue;
        }
        if (preg_match('/^(amzn\.to|a\.co)$/', $host)) { $issues[] = [$name, $url, 'Short link: replace with the full amazon.com link']; continue; }
        if ($fetched++ >= 40) continue;
        $r = wp_safe_remote_head($url, ['timeout' => 6, 'redirection' => 3]);
        if (is_wp_error($r)) $issues[] = [$name, $url, 'No answer: ' . $r->get_error_message()];
        elseif (wp_remote_retrieve_response_code($r) >= 400 && !in_array(wp_remote_retrieve_response_code($r), [403, 405, 429], true)) $issues[] = [$name, $url, 'HTTP ' . wp_remote_retrieve_response_code($r)];
    }
    return ['checked' => count($links), 'fetched' => min($fetched, 40), 'issues' => $issues, 'at' => current_time('mysql')];
}

function sf_money_table($head, $rows) {
    echo '<table class="widefat striped" style="max-width:1100px"><thead><tr>';
    foreach ($head as $h) echo '<th>' . esc_html($h) . '</th>';
    echo '</tr></thead><tbody>';
    if (!$rows) echo '<tr><td colspan="' . count($head) . '">No data yet.</td></tr>';
    foreach ($rows as $row) { echo '<tr>'; foreach ($row as $v) echo '<td>' . esc_html($v === '' || $v === null ? '—' : $v) . '</td>'; echo '</tr>'; }
    echo '</tbody></table>';
}

function sf_money_page() {
    global $wpdb;
    $tab = sanitize_key($_GET['tab'] ?? 'modules'); // phpcs:ignore
    $tabs = ['modules' => 'Modules & buttons', 'products' => 'Amazon products', 'tests' => 'Wording tests', 'growth' => 'Ads & email', 'earnings' => 'Amazon reports', 'performance' => 'Performance', 'links' => 'Link check'];
    if (!isset($tabs[$tab])) $tab = 'modules';
    echo '<div class="wrap"><h1>Monetization</h1><h2 class="nav-tab-wrapper">';
    foreach ($tabs as $k => $label) echo '<a class="nav-tab' . ($k === $tab ? ' nav-tab-active' : '') . '" href="' . esc_url(admin_url('admin.php?page=scenefinder-money&tab=' . $k)) . '">' . esc_html($label) . '</a>';
    echo '</h2>';
    foreach ((array) get_transient('sf_money_msg') as $m) if ($m) echo '<div class="notice notice-info"><p>' . esc_html($m) . '</p></div>';
    delete_transient('sf_money_msg');
    $tag = sf_default_tag();
    if (!$tag) echo '<div class="notice notice-warning"><p>No Amazon tracking ID is set (SceneFinder &rsaquo; settings). Amazon links work as plain links, earn nothing, and the Prime module stays hidden.</p></div>';
    $open = function ($multipart = false) use ($tab) {
        echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"' . ($multipart ? ' enctype="multipart/form-data"' : '') . '><input type="hidden" name="action" value="sf_money"><input type="hidden" name="tab" value="' . esc_attr($tab) . '">';
        wp_nonce_field('sf_money');
    };

    if ($tab === 'modules') {
        $o = (array) get_option('sf_mon', []) + sf_mon(); $presets = sf_cta_presets();
        $cb = function ($k, $label) use ($o) { echo '<label><input type="checkbox" name="m[' . esc_attr($k) . ']" value="1" ' . checked(!empty($o[$k]), true, false) . '> ' . wp_kses($label, ['em' => [], 'strong' => []]) . '</label><br>'; };
        $sel = function ($k, $opts) use ($o) { echo '<select name="m[' . esc_attr($k) . ']">'; foreach ($opts as $v => $l) { if (is_int($v)) $v = $l; echo '<option value="' . esc_attr($v) . '"' . selected($o[$k] ?? '', $v, false) . '>' . esc_html($l) . '</option>'; } echo '</select>'; };
        $open();
        echo '<h2>Modules</h2><p>';
        $cb('cards', 'Action buttons on movie cards (Where to Watch, More Like This, Save)');
        $cb('sticky', 'Action bar at the bottom of movie pages on phones');
        $cb('fb', 'Banner for visitors arriving from a Facebook link (<em>utm_source=facebook</em>)');
        $cb('explore', '&ldquo;Find your next movie&rdquo; links on movie pages');
        $cb('paid_only', 'Only link out where it can earn: hide search links to services you have no affiliate programme with, and show verified services you are not partnered with as plain text (no link)');
        $cb('products', 'Products you assigned to a movie (hidden on movies with none)');
        $cb('night', '&ldquo;Make It a Movie Night&rdquo; shopping section');
        $cb('prime', 'Amazon Prime membership module (needs a tracking ID)');
        echo '</p><table class="form-table" role="presentation"><tr><th>Movie Night section appears on</th><td>'; $sel('night_on', ['scenes' => 'Movies with scene notes', 'all' => 'Every movie page', 'off' => 'No movie pages (guides only)']);
        echo '</td></tr><tr><th>Phone bar: main button when nothing is verified</th><td>'; $sel('sticky_primary', ['prime' => '“Check Prime Video” — opens the Prime Video search (paid link)', 'watch' => 'Scroll to the where-to-watch block']);
        echo '<p class="description">When you have verified an Amazon listing for a movie, the bar shows &ldquo;View on Prime Video&rdquo; with that link instead.</p></td></tr></table>';
        echo '<h2>Button wording</h2><p class="description">Only wordings that describe the destination truthfully are offered. To compare two of them, use the Wording tests tab.</p><table class="form-table" role="presentation">';
        echo '<tr><th>Main movie button</th><td>'; $sel('cta_watch', $presets['watch']); echo '</td></tr><tr><th>Prime Video button (nothing verified)</th><td>'; $sel('cta_prime_search', $presets['prime']); echo '</td></tr><tr><th>Second card button</th><td>'; $sel('cta_more', ['More Like This', 'More Movies Like This']);
        echo '</td></tr><tr><th>Product button</th><td>'; $sel('cta_product', $presets['product']); echo '<p class="description">No price is shown on the site, so &ldquo;Check Price on Amazon&rdquo; is the default.</p></td></tr><tr><th>Disc link on movie pages</th><td>'; $sel('cta_disc', $presets['disc']);
        echo '</td></tr><tr><th>Shop shortcut</th><td>'; $sel('cta_shop', ['Shop on Amazon', 'Explore the Collection']); echo '</td></tr></table>';
        echo '<h2>Amazon Prime</h2><table class="form-table" role="presentation"><tr><th><label for="sf_prime_url">Prime link</label></th><td><input id="sf_prime_url" class="regular-text code" name="m[prime_url]" value="' . esc_attr($o['prime_url']) . '"><p class="description">Use the link Associates Central gives you for the membership programme you are enrolled in. A bounty is only paid for programmes and sign-ups Amazon counts as eligible; a visit or a click is not a commission.</p></td></tr><tr><th>Free trial wording</th><td>';
        $cb('prime_verified', 'I have checked in Associates Central that a free-trial offer is live for my account. Show &ldquo;free trial&rdquo; wording.');
        echo '<p class="description">Left off, the site never mentions a free trial.</p></td></tr></table>';
        echo '<h2>Other Amazon stores</h2><p class="description">One per line, e.g. <code>GB = yourstore-21</code> (GB, CA, AU). When a visitor picks that country on a movie page, the Amazon search goes to that store with that ID. Each store is a separate Associates programme.</p><textarea class="code" rows="3" cols="40" name="country_tags">' . esc_textarea(get_option('sf_country_tags', '')) . '</textarea>';
        submit_button(); echo '</form>';
    }

    if ($tab === 'growth') { $open(); sf_growth_tab(); submit_button(); echo '</form>'; }

    if ($tab === 'products') {
        $cats = sf_shop_cats();
        $open();
        echo '<h2>Add products</h2><p>One per line: <code>name | Amazon link | category | where | short note | image URL</code></p><ul style="list-style:disc;margin-left:1.5em"><li><strong>Amazon link</strong>: the full product link from SiteStripe or Associates Central. Your tracking ID is added automatically.</li><li><strong>category</strong>: ' . esc_html(implode(', ', array_keys($cats))) . '</li><li><strong>where</strong>: <code>night</code> (Movie Night section), a movie (slug, URL or <code>Title (Year)</code>), <code>guide:slug</code>, or several separated by commas.</li><li><strong>note</strong>: one sentence in your own words on why it fits. No prices, discounts or star ratings.</li><li><strong>image URL</strong> (optional): only an image Amazon lets you use (SiteStripe / Creators API) or a photo you took. Leave empty for a plain tile.</li></ul>';
        echo '<textarea class="large-text code" rows="7" name="lines" placeholder="Hot air popcorn maker | https://www.amazon.com/dp/XXXXXXXXXX | popcorn | night | Pops without oil, which keeps the bowl easy to clean.&#10;Blue Steel poster | https://www.amazon.com/dp/XXXXXXXXXX | collectibles | Zoolander (2001) | For the wall of anyone who can\'t turn left."></textarea>';
        $all = sf_products();
        echo '<h2>Your products (' . count($all) . ')</h2>';
        if ($all) {
            echo '<table class="widefat striped" style="max-width:1100px"><thead><tr><th>Remove</th><th>Name</th><th>Category</th><th>Shown on</th><th>Link</th></tr></thead><tbody>';
            foreach ($all as $p) echo '<tr><td><input type="checkbox" name="drop[]" value="' . esc_attr($p['id']) . '"></td><td>' . esc_html($p['name']) . '<br><span class="description">' . esc_html($p['blurb']) . '</span></td><td>' . esc_html($cats[$p['cat']][0] ?? $p['cat']) . '</td><td>' . esc_html(implode(', ', $p['where'])) . '</td><td><code>' . esc_html($p['url']) . '</code></td></tr>';
            echo '</tbody></table>';
        } else echo '<p>None yet. Until you add some, movie pages show no product block and the Movie Night section shows category tiles that open Amazon searches.</p>';
        submit_button('Save products');
        echo '<h2>Shopping guides</h2><p class="description">Each guide is written and published, but stays out of search engines, the sitemap and the site\'s own guide lists until it has at least one real product. Add a product with <code>guide:slug</code> in the &ldquo;where&rdquo; column to switch it on.</p><table class="widefat striped" style="max-width:900px"><thead><tr><th>Guide</th><th>where value</th><th>State</th></tr></thead><tbody>';
        foreach (sf_guides(true) as $g) if (get_post_meta($g['id'], '_sf_commerce', true)) echo '<tr><td><a href="' . esc_url($g['url']) . '">' . esc_html($g['title']) . '</a></td><td><code>guide:' . esc_html($g['slug']) . '</code></td><td>' . (sf_is_empty_shop_guide($g['id']) ? 'Hidden (no product yet)' : 'Live, ' . count(sf_products('guide:' . $g['slug'])) . ' product(s)') . '</td></tr>';
        echo '</tbody></table></form>';
    }

    if ($tab === 'tests') {
        $ab = (array) get_option('sf_ab', []); $names = ['watch' => 'Main movie button (cards, movie header, phone bar)', 'product' => 'Product button', 'disc' => 'Disc link on movie pages', 'prime' => 'Big Prime Video button when nothing is verified ({title} = the movie name)'];
        $open();
        echo '<p>Each visitor is given one wording at random and keeps it on that device. Pages are served the same to everyone (cache-safe); the text is swapped in the browser.</p>';
        foreach (sf_cta_presets() as $slot => $texts) {
            $t = $ab[$slot] ?? ['on' => 0, 'v' => []]; $used = wp_list_pluck((array) $t['v'], 'tag', 't');
            echo '<h2>' . esc_html($names[$slot]) . '</h2><p><label><input type="checkbox" name="t[' . esc_attr($slot) . '][on]" value="1" ' . checked(!empty($t['on']), true, false) . '> Run this test</label>' . (!empty($t['on']) ? ' <span class="description">running since ' . esc_html($t['start']) . '</span>' : '') . '</p><table class="widefat" style="max-width:700px"><thead><tr><th>Include</th><th>Wording</th><th>Tracking ID for this wording (optional)</th></tr></thead><tbody>';
            foreach ($texts as $i => $text) echo '<tr><td><input type="checkbox" name="t[' . esc_attr($slot) . '][use][' . (int) $i . ']" value="1" ' . checked(array_key_exists($text, $used), true, false) . '></td><td>' . esc_html($text) . '</td><td><input class="code" name="t[' . esc_attr($slot) . '][tag][' . (int) $i . ']" value="' . esc_attr($used[$text] ?? '') . '" placeholder="yourstore-wa-20"></td></tr>';
            echo '</tbody></table>';
        }
        echo '<p class="description">Give each wording its own tracking ID if you want Amazon earnings per wording: it is the only way to connect a wording to money. While the test runs, that ID replaces the per-Facebook-page ID. Without IDs you still get impressions, clicks and engagement.</p>';
        submit_button('Save tests'); echo '</form><p><a href="' . esc_url(admin_url('admin.php?page=scenefinder-money&tab=performance')) . '">See results under Performance</a></p>';
    }

    if ($tab === 'earnings') {
        $open(true);
        echo '<h2>Import an Amazon Associates report</h2><p>Download the CSV from Associates Central &rsaquo; Reports and upload it here. The file is read once and not kept.</p><table class="form-table" role="presentation">';
        echo '<tr><th>Report</th><td><select name="type"><option value="fees">Earnings report (shipped items) → Confirmed</option><option value="bounty">Bounty report → Confirmed</option><option value="orders">Orders report (ordered items) → Estimated</option></select></td></tr>';
        echo '<tr><th>File</th><td><input type="file" name="report" accept=".csv,.tsv,.txt"></td></tr><tr><th>Date if the file has no date column</th><td><input type="date" name="report_day" value="' . esc_attr(gmdate('Y-m-d')) . '"></td></tr></table>';
        echo '<h2>Record a payment Amazon made</h2><p><input type="date" name="payout_day" value="' . esc_attr(gmdate('Y-m-d')) . '"> <input type="number" step="0.01" min="0" name="payout_amount" placeholder="0.00" style="width:9em"> USD <span class="description">Only money that reached your bank or gift-card balance.</span></p>';
        submit_button('Import / record');
        $batches = $wpdb->get_results('SELECT batch, kind, status, MIN(day) AS d1, MAX(day) AS d2, SUM(amount) AS amount, SUM(revenue) AS revenue FROM ' . sf_earnings_table() . ' GROUP BY batch, kind, status ORDER BY MAX(id) DESC LIMIT 50', ARRAY_A);
        echo '<h2>Imports</h2><table class="widefat striped" style="max-width:900px"><thead><tr><th>Type</th><th>Status</th><th>Days</th><th>Amount</th><th>Revenue</th><th></th></tr></thead><tbody>';
        if (!$batches) echo '<tr><td colspan="6">Nothing imported yet.</td></tr>';
        foreach ((array) $batches as $b) echo '<tr><td>' . esc_html($b['kind']) . '</td><td>' . esc_html(['estimated' => 'Estimated', 'confirmed' => 'Confirmed', 'paid' => 'Paid out'][$b['status']] ?? $b['status']) . '</td><td>' . esc_html($b['d1'] . ($b['d2'] !== $b['d1'] ? ' → ' . $b['d2'] : '')) . '</td><td>' . esc_html(number_format((float) $b['amount'], 2)) . '</td><td>' . esc_html(number_format((float) $b['revenue'], 2)) . '</td><td><button class="button-link-delete" name="drop_batch" value="' . esc_attr($b['batch']) . '">Remove</button></td></tr>';
        echo '</tbody></table></form>';
    }

    if ($tab === 'performance') {
        $days = 30; $e = sf_engagement($days); $m = sf_earnings_totals($days); $r = sf_events_report($days);
        $t = sf_events_table(); $since = gmdate('Y-m-d', time() - $days * DAY_IN_SECONDS);
        $paid_clicks = (int) $wpdb->get_var($wpdb->prepare("SELECT SUM(n) FROM $t WHERE day >= %s AND paid = 1 AND event IN ('" . implode("','", sf_outbound_events()) . "')", $since));
        $conf = $m['confirmed']['fees'] + $m['confirmed']['bounty'];
        $div = function ($a, $b, $dec = 2, $suffix = '') { return $b > 0 ? number_format($a / $b, $dec) . $suffix : '—'; };
        echo '<h2>Last ' . (int) $days . ' days</h2><p>Counts are totals from this site. Money comes only from the Amazon files you imported. <strong>A click here does not identify an Amazon purchase</strong>: earnings are matched to clicks by tracking ID and period, never by person.</p>';
        sf_money_table(['Sessions', 'Pages per session', 'Returning visits', 'Outbound clicks', 'Outbound clicks per session', 'Paid-link clicks'],
            [[number_format($e['sessions']), $div($e['views'], $e['sessions']), $div($e['ret'] * 100, $e['sessions'], 1, '%'), number_format($e['outbound']), $div($e['outbound'], $e['sessions']), number_format($paid_clicks)]]);
        echo '<h2>Money (three separate buckets)</h2>';
        sf_money_table(['Estimated: ordered revenue (Orders report)', 'Confirmed: ad fees (Earnings report)', 'Confirmed: bounties', 'Paid out (entered by you)', 'Confirmed earnings per paid click (EPC)', 'Confirmed earnings per 1,000 sessions'],
            [['$' . number_format($m['estimated']['revenue'], 2), '$' . number_format($m['confirmed']['fees'], 2), '$' . number_format($m['confirmed']['bounty'], 2), '$' . number_format($m['paid'], 2), $paid_clicks ? '$' . $div($conf, $paid_clicks, 3) : '—', $e['sessions'] ? '$' . $div($conf * 1000, $e['sessions']) : '—']]);
        echo '<p class="description">Estimated is the price of ordered items, not your fee. Confirmed can still drop after returns. Only &ldquo;Paid out&rdquo; is money received.</p>';

        echo '<h2>By tracking ID</h2>';
        $clicks = $wpdb->get_results($wpdb->prepare("SELECT tag, SUM(n) AS n FROM $t WHERE day >= %s AND tag <> '' AND event IN ('" . implode("','", sf_outbound_events()) . "') GROUP BY tag", $since), OBJECT_K);
        $rows = [];
        foreach (array_unique(array_merge(array_keys($clicks), array_keys($m['tags']))) as $id) {
            $c = (int) ($clicks[$id]->n ?? 0); $f = (float) ($m['tags'][$id]['fees'] ?? 0); $b = (float) ($m['tags'][$id]['bounty'] ?? 0);
            $rows[] = [$id, number_format($c), '$' . number_format($f, 2), '$' . number_format($b, 2), $c ? '$' . number_format(($f + $b) / $c, 3) : '—'];
        }
        sf_money_table(['Tracking ID', 'Clicks on this site', 'Confirmed ad fees', 'Confirmed bounties', 'EPC'], $rows);

        echo '<h2>Wording tests</h2>';
        $tests = (array) get_option('sf_ab', []); $rows = [];
        foreach ($tests as $slot => $test) {
            if (empty($test['v']) || count($test['v']) < 2) continue;
            foreach ($test['v'] as $i => $v) {
                $key = $test['id'] . ':' . 'ABCD'[$i]; $like = '%' . $wpdb->esc_like($key) . '%';
                $click_sql = ['watch' => "event = 'where_to_watch_click'", 'product' => "event = 'amazon_product_click' AND label LIKE 'product:%%'", 'disc' => "event = 'amazon_product_click' AND label = 'amazon:disc'"][$slot];
                $imp = (int) $wpdb->get_var($wpdb->prepare("SELECT SUM(n) FROM $t WHERE day >= %s AND event = 'cta_impression' AND label = %s AND variant LIKE %s", $test['start'], $slot, $like));
                $clk = (int) $wpdb->get_var($wpdb->prepare("SELECT SUM(n) FROM $t WHERE day >= %s AND $click_sql AND variant LIKE %s", $test['start'], $like));
                $eng = sf_engagement(max(1, (int) ceil((time() - strtotime($test['start'])) / DAY_IN_SECONDS) + 1), $key);
                $earn = $v['tag'] ? (float) $wpdb->get_var($wpdb->prepare('SELECT SUM(amount) FROM ' . sf_earnings_table() . " WHERE day >= %s AND tag = %s AND status = 'confirmed'", $test['start'], $v['tag'])) : null;
                $rows[] = [$slot . (!empty($test['on']) ? '' : ' (stopped)'), 'ABCD'[$i] . ' · ' . $v['t'], number_format($imp), number_format($clk), $div($clk * 100, $imp, 2, '%'), number_format($eng['sessions']), $div($eng['views'], $eng['sessions']), $div($eng['ret'] * 100, $eng['sessions'], 1, '%'),
                    $earn === null ? 'no ID set' : '$' . number_format($earn, 2), $earn === null || !$clk ? '—' : '$' . number_format($earn / $clk, 3), $earn === null || !$eng['sessions'] ? '—' : '$' . number_format($earn * 1000 / $eng['sessions'], 2), $imp < 1000 ? 'too few impressions to compare' : ''];
            }
        }
        sf_money_table(['Test', 'Wording', 'Impressions', 'Clicks', 'CTR', 'Sessions', 'Pages / session', 'Returning', 'Confirmed earnings', 'EPC', 'Per 1,000 sessions', 'Note'], $rows);
        echo '<p class="description">Do not pick a winner on click-through rate alone. A wording that gets more clicks but fewer pages per session, fewer returning visits or lower earnings per 1,000 sessions is the worse one. Earnings need a tracking ID per wording and an imported Amazon report.</p>';

        echo '<h2>Where buttons are seen and used</h2>'; sf_money_table(['Position', 'Times shown', 'On-site clicks', 'Outbound clicks'], $r['positions']);
        echo '<h2>Outbound clicks by link</h2>'; sf_money_table(['Event', 'Link', 'Clicks', 'Of which paid links'], $r['labels']);
        echo '<h2>Device and source</h2>'; sf_money_table(['Device / source', 'Sessions', 'Page views', 'Where-to-watch clicks', 'Outbound clicks'], $r['devices']);
    }

    if ($tab === 'links') {
        $open();
        echo '<p>Checks every product link, per-movie affiliate link and the Prime link. Amazon pages are checked for format only, because Amazon blocks automated requests; open those yourself now and then.</p>';
        submit_button('Check links now'); echo '</form>';
        $c = get_transient('sf_link_check');
        if ($c) {
            echo '<h2>Last check: ' . esc_html($c['at']) . '</h2><p>' . (int) $c['checked'] . ' links looked at, ' . (int) $c['fetched'] . ' requested, ' . count($c['issues']) . ' to review.</p>';
            if ($c['issues']) sf_money_table(['Where', 'Link', 'Problem'], $c['issues']);
        }
    }
    echo '</div>';
}

<?php
/** Settings, demo-content import button and the click report. */
if (!defined('ABSPATH')) exit;

add_action('admin_init', function () {
    register_setting('scenefinder', 'sf_amazon_tag', ['sanitize_callback' => function ($v) { $v = trim((string) $v); return $v === '' || sf_valid_tag($v) ? $v : (string) get_option('sf_amazon_tag', ''); }]);
    register_setting('scenefinder', 'sf_campaign_tags', ['sanitize_callback' => 'sanitize_textarea_field']);
    register_setting('scenefinder', 'sf_fb_domain_verification', ['sanitize_callback' => function ($v) { return preg_replace('/[^a-z0-9]/i', '', (string) $v); }]);
    register_setting('scenefinder', 'sf_share_image', ['sanitize_callback' => 'esc_url_raw']);
    register_setting('scenefinder', 'sf_track_pageviews', ['sanitize_callback' => 'absint']);
    register_setting('scenefinder', 'sf_movie_layout', ['sanitize_callback' => 'absint']);
});

add_action('admin_menu', function () {
    add_menu_page('SceneFinder', 'SceneFinder', 'manage_options', 'scenefinder', 'sf_settings_page', 'dashicons-search', 3);
    add_submenu_page('scenefinder', 'Click report', 'Click report', 'manage_options', 'scenefinder-report', 'sf_report_page');
});

add_action('admin_post_sf_import', function () {
    if (!current_user_can('manage_options')) wp_die('Not allowed');
    check_admin_referer('sf_import');
    $r = sf_import(!empty($_POST['update']));
    set_transient('sf_import_result', $r, 60);
    wp_safe_redirect(admin_url('admin.php?page=scenefinder'));
    exit;
});

function sf_settings_page() {
    $r = get_transient('sf_import_result');
    delete_transient('sf_import_result');
    $c = sf_counts();
    echo '<div class="wrap"><h1>SceneFinder</h1>';
    if ($r) echo '<div class="notice notice-success"><p>Import finished: ' . esc_html(implode(', ', array_map(function ($k, $v) { return "$v $k"; }, array_keys($r), $r))) . '.</p></div>';
    echo '<p>' . (int) $c['movies'] . ' movies and ' . (int) $c['scenes'] . ' scenes published.</p>';

    echo '<h2>1. Starter content</h2><p>Creates the starter catalogue (40 movies, 310 scenes, 43 collections, 9 guides), the Home / Find / Watchlist / legal pages and the menus. Safe to run again: existing items are left untouched unless you tick the box.</p>';
    echo '<p><strong>The starter catalogue is demo data.</strong> It was written from general knowledge and has not been checked against a licensed source. Review it before you send real traffic.</p>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="sf_import">';
    wp_nonce_field('sf_import');
    echo '<p><label><input type="checkbox" name="update" value="1"> Also overwrite items that already exist (your edits to them will be lost)</label></p>';
    submit_button('Import starter content', 'secondary', 'submit', false);
    echo '</form>';

    echo '<form method="post" action="options.php">';
    settings_fields('scenefinder');
    echo '<h2>2. Amazon Associates</h2><table class="form-table" role="presentation">';
    echo '<tr><th scope="row"><label for="sf_amazon_tag">Default tracking ID</label></th><td><input class="regular-text" id="sf_amazon_tag" name="sf_amazon_tag" value="' . esc_attr(get_option('sf_amazon_tag', '')) . '" placeholder="yourstore-20"><p class="description">Leave empty until your Associates account is approved. With no ID, Amazon links are plain search links and no "(paid link)" label or disclosure is shown.</p></td></tr>';
    echo '<tr><th scope="row"><label for="sf_campaign_tags">One ID per Facebook page (optional)</label></th><td><textarea class="large-text code" rows="5" id="sf_campaign_tags" name="sf_campaign_tags" placeholder="page001=yourstore-p001-20">' . esc_textarea(get_option('sf_campaign_tags', '')) . '</textarea><p class="description">One per line: <code>utm_campaign value = tracking ID</code>. A visitor who arrives with that <code>utm_campaign</code> gets that ID on Amazon links for the visit.</p></td></tr>';
    echo '</table><p class="description">Links always go straight to amazon.com with the ID visible. Nothing opens Amazon automatically, no prices are shown, and a search link is never described as "available".</p>';

    echo '<h2>3. Movie page layout</h2><table class="form-table" role="presentation"><tr><th scope="row"><label for="sf_movie_layout">Layout</label></th><td><select id="sf_movie_layout" name="sf_movie_layout"><option value="0">Built-in layout (fastest)</option>';
    if (post_type_exists('elementor_library')) {
        foreach (get_posts(['post_type' => 'elementor_library', 'numberposts' => 100, 'post_status' => 'publish']) as $t) echo '<option value="' . (int) $t->ID . '"' . selected((int) get_option('sf_movie_layout'), $t->ID, false) . '>Elementor template: ' . esc_html($t->post_title) . '</option>';
    }
    echo '</select><p class="description">Pick an Elementor template to use it for <em>every</em> movie page: edit that one template by drag and drop and all movie pages follow. The import creates one called "SceneFinder – Movie page". The built-in layout loads no Elementor files, so it is the fastest choice for visitors arriving on a phone.</p></td></tr></table>';

    echo '<h2>Facebook</h2><table class="form-table"><tr><th><label for="sf_fb_dv">Domain verification code</label></th><td><input id="sf_fb_dv" class="regular-text" name="sf_fb_domain_verification" value="' . esc_attr(get_option('sf_fb_domain_verification', '')) . '"><p class="description">From Meta Business settings &rsaquo; Brand safety &rsaquo; Domains &rsaquo; Add &rsaquo; &ldquo;Meta tag&rdquo;. Paste only the code inside content="&hellip;". Save, then press Verify in Meta.</p></td></tr>'
        . '<tr><th><label for="sf_share">Default share image URL</label></th><td><input id="sf_share" class="regular-text" type="url" name="sf_share_image" value="' . esc_attr(get_option('sf_share_image', '')) . '"><p class="description">1200&times;630. Leave empty to use the bundled SceneFinder card. Movie pages use their own card; a featured image overrides both.</p></td></tr></table>';
    echo '<h2>4. Click counters</h2><p><label><input type="checkbox" name="sf_track_pageviews" value="1" ' . checked(get_option('sf_track_pageviews', 1), 1, false) . '> Count page views as well as clicks (turn off on very busy sites and use your analytics tool instead)</label></p>';
    submit_button();
    echo '</form></div>';
}

function sf_report_page() {
    $r = sf_events_report(30);
    $table = function ($head, $rows) {
        echo '<table class="widefat striped" style="max-width:900px"><thead><tr>';
        foreach ($head as $h) echo '<th>' . esc_html($h) . '</th>';
        echo '</tr></thead><tbody>';
        if (!$rows) echo '<tr><td colspan="' . count($head) . '">No data yet.</td></tr>';
        foreach ($rows as $row) { echo '<tr>'; foreach ($row as $v) echo '<td>' . esc_html($v === '' ? '(none)' : $v) . '</td>'; echo '</tr>'; }
        echo '</tbody></table>';
    };
    echo '<div class="wrap"><h1>Click report — last 30 days</h1><p>These are clicks counted on this site. They are <strong>not</strong> sales or earnings: read those in your Amazon Associates reports, by tracking ID.</p>';
    echo '<h2>Totals</h2>'; $table(['Event', 'Count'], $r['totals']);
    echo '<h2>By Facebook page (utm_campaign)</h2>'; $table(['Campaign', 'Page views', 'Provider clicks', 'Amazon tagged clicks'], $r['campaigns']);
    echo '<h2>Top pages by outbound clicks</h2>'; $table(['Page', 'Page views', 'Provider clicks', 'Amazon tagged clicks'], $r['pages']);
    echo '</div>';
}

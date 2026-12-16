<?php
/** Settings, demo-content import button and the click report. */
if (!defined('ABSPATH')) exit;

add_action('admin_init', function () {
    register_setting('scenefinder', 'sf_amazon_tag', ['sanitize_callback' => function ($v) { $v = trim((string) $v); return $v === '' || sf_valid_tag($v) ? $v : (string) get_option('sf_amazon_tag', ''); }]);
    register_setting('scenefinder', 'sf_campaign_tags', ['sanitize_callback' => 'sanitize_textarea_field']);
    register_setting('scenefinder', 'sf_fb_domain_verification', ['sanitize_callback' => function ($v) { return preg_replace('/[^a-z0-9]/i', '', (string) $v); }]);
    register_setting('scenefinder', 'sf_share_image', ['sanitize_callback' => 'esc_url_raw']);
    register_setting('scenefinder', 'sf_index_bulk', ['sanitize_callback' => 'absint']);
    register_setting('scenefinder', 'sf_track_pageviews', ['sanitize_callback' => 'absint']);
    register_setting('scenefinder', 'sf_harden', ['sanitize_callback' => 'absint']);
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
    $bulk_total = count(sf_bulk_data()['movies'] ?? []);
    $bulk_have = (int) (new WP_Query(['post_type' => 'sf_movie', 'post_status' => 'publish', 'meta_key' => '_sf_bulk', 'meta_value' => '1', 'posts_per_page' => 1, 'fields' => 'ids']))->found_posts;
    echo '<h2>Bulk movie catalogue</h2><p>' . number_format($bulk_total) . ' movies are bundled (facts from Wikidata, an open CC0 database: title, year, director, cast, genre, US rating). '
        . number_format($bulk_have) . ' are on this site now. Imported pages are fact pages without scene notes and stay hidden from search engines until you add a scene or change the setting below.</p>'
        . '<p><label>How many to import (most notable first) <input type="number" id="sf-bulk-n" value="' . (int) $bulk_total . '" min="100" max="' . (int) $bulk_total . '" step="100" style="width:7em"></label> '
        . '<button type="button" class="button button-primary" id="sf-bulk-go">Import movies</button> <button type="button" class="button" id="sf-bulk-del">Remove bulk movies</button> <span id="sf-bulk-msg" aria-live="polite"></span></p>'
        . '<p class="description">Runs in small steps; keep this tab open. Safe to stop and run again. Movies you have added scenes to are never removed.</p>';
    ?><script>(function(){var n='<?php echo esc_js(wp_create_nonce('sf_bulk')); ?>',msg=document.getElementById('sf-bulk-msg'),busy=false;
    function step(mode,offset,limit,done){var b=new URLSearchParams({action:'sf_bulk',_ajax_nonce:n,mode:mode,offset:offset,limit:limit});
      fetch(ajaxurl,{method:'POST',body:b,credentials:'same-origin'}).then(function(r){return r.json()}).then(function(j){if(!j.success){msg.textContent='Stopped: '+(j.data||'error');busy=false;return}
        var d=j.data;done+=mode==='delete'?d.deleted:d.created;msg.textContent=(mode==='delete'?'Removed ':'Imported ')+done+(mode==='delete'?'':' (checked '+Math.min(d.next,limit||d.total)+' of '+(limit||d.total)+')')+(d.done?'. Done.':'…');
        if(d.done){busy=false;return}step(mode,mode==='delete'?0:d.next,limit,done)}).catch(function(){msg.textContent='Connection problem. Press the button again to continue.';busy=false})}
    document.getElementById('sf-bulk-go').onclick=function(){if(busy)return;busy=true;step('import',0,parseInt(document.getElementById('sf-bulk-n').value,10)||0,0)};
    document.getElementById('sf-bulk-del').onclick=function(){if(busy||!confirm('Remove every bulk-imported movie that has no scene notes?'))return;busy=true;step('delete',0,0,0)};})();</script><?php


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
    echo '<h2>Bulk movie pages</h2><p><label><input type="checkbox" name="sf_index_bulk" value="1" ' . checked(get_option('sf_index_bulk', 0), 1, false) . '> Let search engines index bulk-imported movie pages that have no scene notes yet</label></p><p class="description">Off by default. These pages hold facts only; indexing thousands of them at once is the pattern Google&rsquo;s scaled-content policy targets. A bulk page becomes indexable on its own as soon as you add a scene to it.</p>';
    echo '<h2>4. Click counters</h2><p><label><input type="checkbox" name="sf_track_pageviews" value="1" ' . checked(get_option('sf_track_pageviews', 1), 1, false) . '> Count page views as well as clicks (turn off on very busy sites and use your analytics tool instead)</label></p>';
    echo '<h2>5. Security</h2><input type="hidden" name="sf_harden" value="0"><p><label><input type="checkbox" name="sf_harden" value="1" ' . checked(sf_harden_on(), true, false) . '> Keep the built-in hardening on</label></p><p class="description">Turns off XML-RPC and the file editor in wp-admin, hides user names from signed-out visitors, and sends browser security headers. Leave it on unless another plugin needs one of these. Open items are listed under <em>Sites &rsaquo; This site &rsaquo; Security</em>.</p>';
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
    echo '<div class="wrap"><h1>Click report — last 30 days</h1><p>These are clicks counted on this site. They are <strong>not</strong> sales or earnings: read those in your Amazon Associates reports, by tracking ID. Earnings, wording tests and per-button numbers are under <a href="' . esc_url(admin_url('admin.php?page=scenefinder-money&tab=performance')) . '">Monetization &rsaquo; Performance</a>.</p>';
    echo '<h2>Totals</h2>'; $table(['Event', 'Count'], $r['totals']);
    echo '<h2>By Facebook page (utm_campaign)</h2>'; $table(['Campaign', 'Page views', 'Outbound clicks', 'Of which paid links'], $r['campaigns']);
    echo '<h2>Top pages by outbound clicks</h2>'; $table(['Page', 'Page views', 'Outbound clicks', 'Of which paid links'], $r['pages']);
    echo '</div>';
}

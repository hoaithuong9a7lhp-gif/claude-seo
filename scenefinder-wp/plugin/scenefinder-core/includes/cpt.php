<?php
/** Post types, taxonomies and the admin edit boxes for structured movie data. */
if (!defined('ABSPATH')) exit;

function sf_register_types() {
    $common = ['public' => true, 'show_in_rest' => true, 'has_archive' => true, 'menu_icon' => 'dashicons-video-alt2'];
    register_post_type('sf_movie', $common + [
        'labels' => ['name' => 'Movies', 'singular_name' => 'Movie', 'add_new_item' => 'Add movie', 'edit_item' => 'Edit movie'],
        'rewrite' => ['slug' => 'movies', 'with_front' => false],
        'supports' => ['title', 'editor', 'excerpt', 'thumbnail', 'revisions', 'elementor'],
        'menu_position' => 20,
    ]);
    register_post_type('sf_collection', $common + [
        'labels' => ['name' => 'Collections', 'singular_name' => 'Collection', 'add_new_item' => 'Add collection', 'edit_item' => 'Edit collection'],
        'rewrite' => ['slug' => 'collections', 'with_front' => false],
        'supports' => ['title', 'editor', 'revisions'],
        'menu_icon' => 'dashicons-list-view', 'menu_position' => 21,
    ]);
    register_post_type('sf_guide', $common + [
        'labels' => ['name' => 'Guides', 'singular_name' => 'Guide', 'add_new_item' => 'Add guide', 'edit_item' => 'Edit guide'],
        'rewrite' => ['slug' => 'guides', 'with_front' => false],
        'supports' => ['title', 'editor', 'excerpt', 'thumbnail', 'revisions', 'elementor'],
        'menu_icon' => 'dashicons-book', 'menu_position' => 22,
    ]);
    register_taxonomy('sf_mood', 'sf_movie', [
        'labels' => ['name' => 'Moods', 'singular_name' => 'Mood'], 'public' => true, 'show_in_rest' => true, 'hierarchical' => true,
        'rewrite' => ['slug' => 'comedy', 'with_front' => false], 'show_admin_column' => true,
    ]);
    // Genres are a filter, not a landing page: no public archive, so no thin taxonomy URLs.
    register_taxonomy('sf_genre', 'sf_movie', [
        'labels' => ['name' => 'Genres', 'singular_name' => 'Genre'], 'public' => false, 'show_ui' => true, 'show_in_rest' => true,
        'hierarchical' => true, 'show_admin_column' => true,
    ]);
}
add_action('init', 'sf_register_types');

// Elementor only enables itself for post types listed in this option.
add_filter('option_elementor_cpt_support', function ($v) {
    return array_values(array_unique(array_merge(is_array($v) ? $v : ['page', 'post'], ['sf_movie', 'sf_guide'])));
});
add_filter('default_option_elementor_cpt_support', function () { return ['page', 'post', 'sf_movie', 'sf_guide']; });

// Show every movie on archive / mood pages (the catalogue is browsed as one grid, A-Z).
add_action('pre_get_posts', function ($q) {
    if (is_admin() || !$q->is_main_query()) return;
    if ($q->is_post_type_archive(['sf_movie', 'sf_collection', 'sf_guide']) || $q->is_tax('sf_mood')) {
        $q->set('posts_per_page', $q->is_post_type_archive('sf_movie') ? 60 : 200);
        $q->set('orderby', 'title');
        $q->set('order', 'ASC');
    }
});

// Movies and collections are structured data: use the classic edit screen so their forms are in plain view
// (the block editor tucks meta boxes into a collapsed drawer). Guides and pages keep the block editor.
add_filter('use_block_editor_for_post_type', function ($use, $type) { return in_array($type, ['sf_movie', 'sf_collection'], true) ? false : $use; }, 10, 2);

/* ---------- admin edit boxes ---------- */
add_action('add_meta_boxes', function () {
    add_meta_box('sf_movie_facts', 'Movie facts', 'sf_box_facts', 'sf_movie', 'normal', 'high');
    add_meta_box('sf_movie_scenes', 'Scenes', 'sf_box_scenes', 'sf_movie', 'normal', 'high');
    add_meta_box('sf_movie_avail', 'Verified availability', 'sf_box_avail', 'sf_movie', 'normal');
    add_meta_box('sf_collection_items', 'Movies in this collection', 'sf_box_items', 'sf_collection', 'normal', 'high');
});

function sf_field($label, $name, $value, $type = 'text', $help = '') {
    echo '<p><label><strong>' . esc_html($label) . '</strong><br>';
    if ($type === 'textarea') echo '<textarea class="widefat" rows="3" name="' . esc_attr($name) . '">' . esc_textarea($value) . '</textarea>';
    else echo '<input class="' . ($type === 'number' ? 'small-text' : 'widefat') . '" type="' . esc_attr($type) . '" name="' . esc_attr($name) . '" value="' . esc_attr($value) . '">';
    echo '</label>' . ($help ? '<br><span class="description">' . esc_html($help) . '</span>' : '') . '</p>';
}

function sf_box_facts($post) {
    wp_nonce_field('sf_save', 'sf_nonce');
    $g = function ($k) use ($post) { return get_post_meta($post->ID, "_sf_$k", true); };
    echo '<p class="description">The synopsis is the <em>Excerpt</em> field. The poster is the <em>Featured image</em> (only upload artwork you are licensed to use; with no image a text placeholder is shown).</p>';
    sf_field('Year', 'sf[year]', $g('year'), 'number');
    sf_field('Runtime (minutes)', 'sf[runtime]', $g('runtime'), 'number');
    sf_field('US rating', 'sf[rating]', $g('rating'));
    sf_field('Director', 'sf[director]', $g('director'));
    $cast = implode("\n", array_map(function ($c) { return $c['name'] . ' | ' . $c['character']; }, (array) ($g('cast') ?: [])));
    sf_field('Cast', 'sf[cast]', $cast, 'textarea', 'One per line: Actor name | Character name');
    sf_field('Comedy style', 'sf[style]', $g('style'), 'textarea');
    sf_field('Good for', 'sf[good_for]', $g('good_for'), 'textarea');
    sf_field('Heads-up (content notes)', 'sf[heads_up]', $g('heads_up'), 'textarea');
    echo '<p><label><input type="checkbox" name="sf[featured]" value="1" ' . checked($g('featured'), '1', false) . '> Featured on the home page</label></p>';
    echo '<p><label><input type="checkbox" name="sf[demo]" value="1" ' . checked($g('demo'), '1', false) . '> Demo data (not yet checked against a licensed source)</label></p>';
}

function sf_scene_fields($i, $s) {
    $n = "sf_scenes[$i]";
    echo '<div class="sf-scene" style="border:1px solid #c3c4c7;padding:8px 12px;margin:0 0 10px;background:#fff">';
    sf_field('Scene title', "{$n}[title]", $s['title'] ?? '');
    sf_field('The set-up', "{$n}[context]", $s['context'] ?? '', 'textarea');
    sf_field('What happens', "{$n}[what]", $s['what'] ?? '', 'textarea');
    sf_field('Why it works', "{$n}[why]", $s['why'] ?? '', 'textarea');
    sf_field('Characters in the scene', "{$n}[characters]", $s['characters'] ?? '');
    sf_field('Search keywords', "{$n}[keywords]", $s['keywords'] ?? '', 'text', 'Words a viewer might type to describe the clip. Used by the scene finder.');
    echo '<p><label><input type="checkbox" name="' . esc_attr("{$n}[spoilers]") . '" value="1" ' . checked(!empty($s['spoilers']), true, false) . '> Contains spoilers</label> &nbsp; <button type="button" class="button-link-delete" onclick="this.closest(\'.sf-scene\').remove()">Remove scene</button></p></div>';
}

function sf_box_scenes($post) {
    $scenes = (array) (get_post_meta($post->ID, '_sf_scenes', true) ?: []);
    echo '<div id="sf-scenes">';
    foreach (array_values($scenes) as $i => $s) sf_scene_fields($i, $s);
    echo '</div><template id="sf-scene-tpl">';
    sf_scene_fields('__i__', []);
    echo '</template><button type="button" class="button" id="sf-add-scene">Add scene</button>';
    echo "<script>document.getElementById('sf-add-scene').addEventListener('click',function(){var t=document.getElementById('sf-scene-tpl').innerHTML.replace(/__i__/g,'n'+Date.now());document.getElementById('sf-scenes').insertAdjacentHTML('beforeend',t);});</script>";
}

function sf_box_avail($post) {
    $rows = (array) (get_post_meta($post->ID, '_sf_availability', true) ?: []);
    $text = implode("\n", array_map(function ($r) { return implode(' | ', [$r['provider'], $r['type'], $r['country'], $r['date'], $r['url']]); }, $rows));
    echo '<p class="description">Only add a row after checking the service yourself. One per line:<br><code>provider-slug | stream, free, rent or buy | country code | date checked (YYYY-MM-DD) | link (optional)</code><br>Example: <code>netflix | stream | US | ' . esc_html(gmdate('Y-m-d')) . ' | https://www.netflix.com/title/123</code><br>Rows older than ' . (int) SF_FRESH_DAYS . ' days are hidden from visitors until re-checked. Provider slugs: ' . esc_html(implode(', ', wp_list_pluck(sf_providers(), 'slug'))) . '.</p>';
    echo '<textarea class="widefat code" rows="4" name="sf_availability">' . esc_textarea($text) . '</textarea>';
}

function sf_box_items($post) {
    wp_nonce_field('sf_save', 'sf_nonce');
    $items = (array) (get_post_meta($post->ID, '_sf_items', true) ?: []);
    $text = implode("\n", array_map(function ($i) { return $i['movie'] . ' | ' . $i['note']; }, $items));
    echo '<p class="description">One movie per line, in display order: <code>movie-slug | why it is on this list</code>. The slug is the last part of the movie URL, e.g. <code>white-chicks-2004</code>. The text above (main editor) is the introduction.</p>';
    echo '<textarea class="widefat code" rows="12" name="sf_items">' . esc_textarea($text) . '</textarea>';
}

add_action('save_post', function ($id, $post) {
    if (!isset($_POST['sf_nonce']) || !wp_verify_nonce(sanitize_key($_POST['sf_nonce']), 'sf_save')) return;
    if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) return;
    if (!current_user_can('edit_post', $id)) return;
    $lines = function ($raw) { return array_filter(array_map('trim', explode("\n", wp_unslash((string) $raw)))); };
    if ($post->post_type === 'sf_movie') {
        $in = wp_unslash((array) ($_POST['sf'] ?? []));
        foreach (['year', 'runtime'] as $k) update_post_meta($id, "_sf_$k", absint($in[$k] ?? 0));
        foreach (['rating', 'director'] as $k) update_post_meta($id, "_sf_$k", sanitize_text_field($in[$k] ?? ''));
        foreach (['style', 'good_for', 'heads_up'] as $k) update_post_meta($id, "_sf_$k", sanitize_textarea_field($in[$k] ?? ''));
        update_post_meta($id, '_sf_featured', empty($in['featured']) ? '0' : '1');
        update_post_meta($id, '_sf_demo', empty($in['demo']) ? '0' : '1');
        $cast = [];
        foreach ($lines($_POST['sf']['cast'] ?? '') as $l) {
            $p = array_map('trim', explode('|', $l, 2));
            if ($p[0] !== '') $cast[] = ['name' => sanitize_text_field($p[0]), 'character' => sanitize_text_field($p[1] ?? '')];
        }
        update_post_meta($id, '_sf_cast', $cast);
        $scenes = [];
        foreach ((array) wp_unslash($_POST['sf_scenes'] ?? []) as $s) {
            $title = sanitize_text_field($s['title'] ?? '');
            if ($title === '') continue;
            $scenes[] = ['slug' => sanitize_title($title), 'title' => $title, 'context' => sanitize_textarea_field($s['context'] ?? ''), 'what' => sanitize_textarea_field($s['what'] ?? ''),
                'why' => sanitize_textarea_field($s['why'] ?? ''), 'characters' => sanitize_text_field($s['characters'] ?? ''), 'keywords' => sanitize_text_field($s['keywords'] ?? ''), 'spoilers' => !empty($s['spoilers'])];
        }
        update_post_meta($id, '_sf_scenes', $scenes);
        // A bulk fact page that gets hand-written scene notes becomes a reviewed, indexable page.
        if ($scenes) delete_post_meta($id, '_sf_bulk');
        $avail = [];
        foreach ($lines($_POST['sf_availability'] ?? '') as $l) {
            $p = array_map('trim', explode('|', $l));
            $type = strtolower($p[1] ?? '');
            // A row without a valid check date is not a verified fact and is dropped.
            if (empty($p[0]) || !in_array($type, ['stream', 'free', 'rent', 'buy'], true) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $p[3] ?? '')) continue;
            $avail[] = ['provider' => sanitize_title($p[0]), 'type' => $type, 'country' => strtoupper(substr(sanitize_text_field($p[2] ?? 'US'), 0, 2)), 'date' => $p[3], 'url' => esc_url_raw($p[4] ?? '')];
        }
        update_post_meta($id, '_sf_availability', $avail);
    }
    if ($post->post_type === 'sf_collection') {
        $items = [];
        foreach ($lines($_POST['sf_items'] ?? '') as $l) {
            $p = array_map('trim', explode('|', $l, 2));
            if ($p[0] !== '') $items[] = ['movie' => sanitize_title($p[0]), 'note' => sanitize_text_field($p[1] ?? '')];
        }
        update_post_meta($id, '_sf_items', $items);
    }
}, 10, 2);

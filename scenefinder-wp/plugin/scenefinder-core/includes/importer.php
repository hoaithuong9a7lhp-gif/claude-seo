<?php
/**
 * Starter-content importer. Reads data/catalogue.json and creates movies, collections, guides,
 * pages (with drag-and-drop Elementor layouts and a shortcode fallback) and menus.
 * Idempotent: existing items are skipped unless $update is true.
 *
 * WP-CLI: wp scenefinder import [--update]   (prints a JSON summary)
 */
if (!defined('ABSPATH')) exit;

function sf_el_id() { return substr(md5(uniqid('', true) . wp_rand()), 0, 7); }
function sf_el_widget($type, $settings = []) { return ['id' => sf_el_id(), 'elType' => 'widget', 'widgetType' => $type, 'settings' => (object) $settings, 'elements' => []]; }
function sf_el_section($widgets, $settings = []) {
    return ['id' => sf_el_id(), 'elType' => 'container', 'isInner' => false, 'settings' => (object) ($settings + ['content_width' => 'boxed', 'flex_direction' => 'column']), 'elements' => $widgets];
}
function sf_el_h($text, $tag = 'h2') { return sf_el_widget('heading', ['title' => $text, 'header_size' => $tag]); }
function sf_el_text($html) { return sf_el_widget('text-editor', ['editor' => $html]); }

function sf_block_p($text, $class = '') { return '<!-- wp:paragraph' . ($class ? ' {"className":"' . $class . '"}' : '') . ' --><p' . ($class ? ' class="' . $class . '"' : '') . '>' . $text . "</p><!-- /wp:paragraph -->\n"; }
function sf_block_h($text, $level = 2, $anchor = '') {
    $attr = array_filter(['level' => $level === 2 ? null : $level, 'anchor' => $anchor ?: null]);
    return '<!-- wp:heading' . ($attr ? ' ' . wp_json_encode($attr) : '') . " --><h$level class=\"wp-block-heading\"" . ($anchor ? ' id="' . esc_attr($anchor) . '"' : '') . '>' . $text . "</h$level><!-- /wp:heading -->\n";
}
function sf_block_sc($shortcode) { return "<!-- wp:shortcode -->$shortcode<!-- /wp:shortcode -->\n"; }

/** Create or update a post by slug. Returns [id, created?]. */
function sf_upsert($type, $slug, $args, $update) {
    $existing = get_page_by_path($slug, OBJECT, $type);
    if ($existing && !$update) return [$existing->ID, false];
    $args += ['post_type' => $type, 'post_name' => $slug, 'post_status' => 'publish', 'comment_status' => 'closed', 'ping_status' => 'closed'];
    if ($existing) $args['ID'] = $existing->ID;
    $id = wp_insert_post(wp_slash($args), true);
    if (is_wp_error($id)) return [0, false];
    return [$id, !$existing];
}

function sf_set_elementor($id, $elements, $type = 'wp-page') {
    update_post_meta($id, '_elementor_data', wp_slash(wp_json_encode($elements)));
    update_post_meta($id, '_elementor_edit_mode', 'builder');
    update_post_meta($id, '_elementor_template_type', $type);
    update_post_meta($id, '_elementor_version', defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : '3.20.0');
    delete_post_meta($id, '_elementor_css');
    delete_post_meta($id, '_elementor_element_cache'); // Elementor's rendered-output cache would keep serving the old layout
}

function sf_import($update = false) {
    $data = json_decode((string) file_get_contents(SF_DIR . 'data/catalogue.json'), true);
    if (!is_array($data)) return ['errors' => 1];
    sf_register_types();
    $n = ['movies' => 0, 'collections' => 0, 'guides' => 0, 'pages' => 0];
    $home = home_url('/');

    update_option('sf_providers', $data['providers']);
    foreach ($data['terms'] as $i => $t) {
        $tax = $t['kind'] === 'mood' ? 'sf_mood' : 'sf_genre';
        if (!term_exists($t['slug'], $tax)) wp_insert_term($t['name'], $tax, ['slug' => $t['slug'], 'description' => (string) $t['description']]);
    }
    $kind = array_column($data['terms'], 'kind', 'slug');

    foreach ($data['movies'] as $m) {
        [$id, $new] = sf_upsert('sf_movie', $m['slug'], ['post_title' => $m['title'], 'post_excerpt' => $m['synopsis'], 'post_content' => ''], $update);
        if (!$id || (!$new && !$update)) continue;
        foreach (['year', 'runtime', 'rating', 'director', 'style', 'good_for', 'heads_up', 'cast', 'scenes'] as $k) update_post_meta($id, "_sf_$k", wp_slash($m[$k]));
        update_post_meta($id, '_sf_featured', $m['featured'] ? '1' : '0');
        update_post_meta($id, '_sf_demo', '1');
        update_post_meta($id, '_sf_data_source', $data['data_source']);
        wp_set_object_terms($id, array_values(array_filter($m['tags'], function ($t) use ($kind) { return ($kind[$t] ?? '') === 'mood'; })), 'sf_mood');
        wp_set_object_terms($id, array_values(array_filter($m['tags'], function ($t) use ($kind) { return ($kind[$t] ?? '') === 'genre'; })), 'sf_genre');
        $n['movies']++;
    }
    sf_flush_catalogue();

    foreach ($data['collections'] as $c) {
        [$id, $new] = sf_upsert('sf_collection', $c['slug'], ['post_title' => $c['title'], 'post_content' => sf_block_p(esc_html($c['intro']))], $update);
        if (!$id || (!$new && !$update)) continue;
        update_post_meta($id, '_sf_items', wp_slash($c['items']));
        $n['collections']++;
    }

    $movie_url = function ($slug) use ($home) { return $home . 'movies/' . $slug . '/'; };
    $titles = array_column($data['movies'], 'title', 'slug');
    foreach ($data['guides'] as $g) {
        $html = sf_block_p(esc_html($g['intro']), 'sf-lead');
        foreach ($g['sections'] as $s) {
            $html .= sf_block_h(esc_html($s['h2']), 2, $s['id']);
            foreach ($s['paras'] as $p) $html .= sf_block_p(esc_html($p));
            if ($s['table']) {
                $t = '<!-- wp:table {"hasFixedLayout":false} --><figure class="wp-block-table"><table><thead><tr>';
                foreach ($s['table']['head'] as $h) $t .= '<th>' . esc_html($h) . '</th>';
                $t .= '</tr></thead><tbody>';
                foreach ($s['table']['rows'] as $r) {
                    $t .= '<tr>';
                    foreach ($r['cells'] as $i => $cell) $t .= '<td>' . ($i === 0 && $r['movie'] ? '<a href="' . esc_url($movie_url($r['movie'])) . '">' . esc_html($cell) . '</a>' : esc_html($cell)) . '</td>';
                    $t .= '</tr>';
                }
                $html .= $t . "</tbody></table></figure><!-- /wp:table -->\n";
            }
            if ($s['movies']) $html .= sf_block_sc('[sf_movie_cards slugs="' . implode(',', $s['movies']) . '"]');
        }
        $html .= sf_block_h('Quick answers', 2, 'faq');
        foreach ($g['faq'] as $f) $html .= sf_block_h(esc_html($f['q']), 3) . sf_block_p(esc_html($f['a']));
        if ($g['collections']) $html .= sf_block_h('Keep exploring', 2, 'more') . sf_block_sc('[sf_collections slugs="' . implode(',', $g['collections']) . '"]');
        [$id, $new] = sf_upsert('sf_guide', $g['slug'], ['post_title' => $g['title'], 'post_excerpt' => $g['description'], 'post_content' => $html], $update);
        if (!$id || (!$new && !$update)) continue;
        update_post_meta($id, '_sf_description', wp_slash($g['description']));
        update_post_meta($id, '_sf_keyword', wp_slash($g['keyword']));
        update_post_meta($id, '_sf_demo', '1');
        $n['guides']++;
    }

    /* ---------- shopping guides: editorial text, no products until the owner adds real links ---------- */
    $shop = json_decode((string) @file_get_contents(SF_DIR . 'data/shop-guides.json'), true);
    foreach ((array) ($shop['guides'] ?? []) as $g) {
        $html = sf_block_p(esc_html($g['intro']), 'sf-lead');
        foreach ($g['sections'] as $s) {
            $html .= sf_block_h(esc_html($s['h2']), 2, $s['id']);
            foreach ($s['paras'] as $p) $html .= sf_block_p(esc_html($p));
            if (!empty($s['table'])) {
                $t = '<!-- wp:table {"hasFixedLayout":false} --><figure class="wp-block-table"><table><thead><tr>';
                foreach ($s['table']['head'] as $h) $t .= '<th>' . esc_html($h) . '</th>';
                $t .= '</tr></thead><tbody>';
                foreach ($s['table']['rows'] as $r) $t .= '<tr><td>' . implode('</td><td>', array_map('esc_html', $r)) . '</td></tr>';
                $html .= $t . "</tbody></table></figure><!-- /wp:table -->\n";
            }
            if (!empty($s['sc'])) $html .= sf_block_sc($s['sc']);
        }
        $html .= sf_block_h('Keep exploring', 2, 'more') . sf_block_sc('[sf_explore]');
        [$id, $new] = sf_upsert('sf_guide', $g['slug'], ['post_title' => $g['title'], 'post_excerpt' => $g['description'], 'post_content' => $html], $update);
        if (!$id || (!$new && !$update)) continue;
        update_post_meta($id, '_sf_description', wp_slash($g['description']));
        update_post_meta($id, '_sf_keyword', wp_slash($g['keyword']));
        update_post_meta($id, '_sf_demo', '1');
        update_post_meta($id, '_sf_commerce', '1');
        $n['guides']++;
    }

    /* ---------- pages ---------- */
    $page = function ($key, $slug, $title, $desc, $content, $elements = null) use (&$n, $update) {
        [$id, $new] = sf_upsert('page', $slug, ['post_title' => $title, 'post_content' => $content], $update);
        if (!$id) return 0;
        update_option("sf_page_$key", $id);
        if (!$new && !$update) return $id;
        if ($desc) update_post_meta($id, '_sf_description', wp_slash($desc));
        if ($elements) sf_set_elementor($id, $elements);
        $n['pages']++;
        return $id;
    };

    foreach ($data['legal'] as $l) {
        $html = preg_replace('~href="/([a-z-]*)"~', 'href="' . $home . '$1/"', $l['html']);
        $html = str_replace('href="' . $home . '/"', 'href="' . $home . '"', $html);
        $page('legal_' . str_replace('-', '_', $l['slug']), $l['slug'], $l['title'], $l['description'], "<!-- wp:html -->\n$html\n<!-- /wp:html -->");
    }

    $examples = "two FBI agents dress up as women at a party\nbig guy sings a thousand miles in the car\nlawyer cannot lie and beats himself up in a bathroom\nkid slaps aftershave on his face and screams\nman in a tuxedo at a job interview with his stepbrother\ngirl shows up to a halloween party in a scary costume";
    $how = '<h2>How it works</h2><ol><li><strong>Describe the scene.</strong> Say who was there, where they were and what they did. "Two men in orange and blue tuxedos at a party" is better than "a funny old comedy".</li><li><strong>Check the matches.</strong> Each result names the closest scene and is labelled as a strong or possible match. Open it to read what happens in that scene.</li><li><strong>See where to watch.</strong> Every movie page has cast, the scenes people share and where the film can be found.</li></ol>'
        . '<h2>Tips for a better match</h2><ul><li><strong>Use concrete nouns.</strong> Objects, places, jobs and costumes - "bunk beds", "golf course", "beauty pageant" - narrow things down fastest.</li><li><strong>Mention a song</strong> if one was playing. A title or a line of the lyric is often enough on its own.</li><li><strong>Add an actor</strong> if you recognised one, even if you are not sure of the name.</li><li><strong>Leave out opinions.</strong> Words like "hilarious" or "classic" match nothing.</li><li><strong>Try a second detail</strong> if the first search misses. A different moment from the same clip may be the one we have notes on.</li></ul>'
        . '<h2>What it can and can\'t do</h2><p>The finder searches our own guide: [sf_count of="movies"] comedy films and [sf_count of="scenes"] scenes, each with a written description. It does not search the whole of cinema, and it does not cover television episodes yet. If your scene is from a film we have not written up, you will get "no confident match" - which is deliberate. A wrong answer delivered confidently is worse than no answer.</p><p>It works on text only. There is no image or video upload, and nothing you type is tied to an account.</p>';
    $faq = '<h2>Questions</h2><h3>How do I find a movie if I only remember one scene?</h3><p>Type what you saw in plain words: who was in the scene, where it happened and what they did. Two or three concrete details - a car, a song, a costume, a job - work better than a summary of the whole plot.</p>'
        . '<h3>Can I upload a screenshot or a video clip?</h3><p>Not yet. The finder works on text only. We have chosen not to accept uploads until we can handle them properly, which means deleting images as soon as a search is finished.</p>'
        . '<h3>Does this use AI?</h3><p>No. It matches the words you type against scene notes written for each film in our guide, and a small list of synonyms. That makes it predictable: it cannot invent a film that does not exist, and it tells you when a match is weak.</p>'
        . '<h3>Why did it not find my movie?</h3><p>The guide currently covers [sf_count of="movies"] comedies. If the scene is from a film outside that list - or from a sequel - the finder will say it has no confident match instead of guessing.</p>'
        . '<h3>Is it free?</h3><p>Yes. There is no account and no limit on searches.</p>';
    $find_lead = '<p class="sf-lead">Saw a clip and can\'t name the film? Type what happened in the scene. We match it against [sf_count of="scenes"] scenes from [sf_count of="movies"] comedies and show you the closest ones.</p>';
    $page('quiz', 'guess-the-movie', 'Guess the Movie From the Scene',
        'A quick guess-the-movie quiz: read what happens in a famous comedy scene and pick the film. Free, no sign-up, nothing is saved.',
        '<!-- wp:html --><p class="sf-lead">Read what happens in the scene, then pick the film it comes from. The scenes are taken from the movie pages in this guide.</p><!-- /wp:html -->' . sf_block_sc('[sf_quiz count="8"]') . sf_block_h('Stuck on a scene of your own?') . sf_block_sc('[sf_finder target="find"]') . sf_block_sc('[sf_explore]'));
    $narrow = ['boxed_width' => ['unit' => 'px', 'size' => 720, 'sizes' => []]];
    $page('find', 'find', 'Find a Movie by Describing a Scene',
        'Remember a scene but not the title? Describe what happened and SceneFinder matches it against scene notes from the comedies in our guide. Free, no sign-up.',
        "<!-- wp:html -->$find_lead<!-- /wp:html -->\n" . sf_block_sc('[sf_finder examples="' . str_replace("\n", '|', $examples) . '"]') . "<!-- wp:html --><div class=\"sf-prose\">$how</div><!-- /wp:html -->\n" . sf_block_h('Scenes people look up') . sf_block_sc('[sf_scene_links]') . "<!-- wp:html --><div class=\"sf-prose\">$faq</div><!-- /wp:html -->",
        [sf_el_section([sf_el_h('Find a movie by describing a scene', 'h1'), sf_el_text($find_lead), sf_el_widget('sf-finder', ['examples' => $examples, 'target' => 'self'])], $narrow),
         sf_el_section([sf_el_text($how)], $narrow),
         sf_el_section([sf_el_h('Scenes people look up'), sf_el_text('<p class="sf-muted">One well-known scene from each film in the guide.</p>'), sf_el_widget('sf-scene-links', ['count' => 40])], $narrow),
         sf_el_section([sf_el_text($faq)], $narrow)]);

    $hero_lead = '<p class="sf-lead sf-muted">Tell us what happened in the clip. We\'ll help you name the film, explain the scene and point you to where you can watch it legally.</p>';
    $home_id = $page('home', 'home', 'Home',
        'Saw a funny movie scene online? SceneFinder tells you which movie it is, what the scene is about, where to watch it legally and what to watch next.',
        '<!-- wp:html --><p class="sf-eyebrow">Movie discovery &amp; streaming guide</p><!-- /wp:html -->' . sf_block_h('Saw a scene? Find the movie.', 1) . "<!-- wp:html -->$hero_lead<!-- /wp:html -->\n" . sf_block_sc('[sf_finder target="find" examples="two FBI agents dress up as women"]')
            . sf_block_h('Scenes people keep asking about') . sf_block_sc('[sf_featured_scenes]') . sf_block_h('What are you in the mood for?') . sf_block_sc('[sf_moods]')
            . sf_block_sc('[sf_movie_grid source="featured" count="18" layout="row" title="Featured comedies"]') . sf_block_sc('[sf_movie_grid source="mood" mood="laugh-out-loud" count="18" layout="row"]') . sf_block_sc('[sf_movie_grid source="mood" mood="family-comedy" count="18" layout="row"]')
            . sf_block_h('Collections') . sf_block_sc('[sf_collections]') . sf_block_h('Guides') . sf_block_sc('[sf_guides]'),
        [sf_el_section([sf_el_widget('sf-poster-wall'), sf_el_text('<p class="sf-eyebrow">Movie discovery &amp; streaming guide</p>'), sf_el_h('Saw a scene? Find the movie.', 'h1'), sf_el_text($hero_lead), sf_el_widget('sf-finder', ['examples' => "two FBI agents dress up as women\nbig guy sings a thousand miles in the car\nkid slaps aftershave on his face", 'target' => 'find', 'placeholder' => 'Describe the scene or type a title'])], ['css_classes' => 'sf-hero']),
         sf_el_section([sf_el_h('Scenes people keep asking about'), sf_el_widget('sf-featured-scenes', ['count' => 10, 'layout' => 'row'])]),
         sf_el_section([sf_el_widget('sf-movie-grid', ['source' => 'featured', 'count' => 18, 'layout' => 'row', 'title' => 'Featured comedies'])]),
         sf_el_section(array_map(function ($mood) { return sf_el_widget('sf-movie-grid', ['source' => 'mood', 'mood' => $mood, 'count' => 18, 'layout' => 'row']); }, ['laugh-out-loud', 'family-comedy', 'classic-comedy', 'action-comedy', 'romantic-comedy'])),
         sf_el_section([sf_el_h('Browse by mood'), sf_el_widget('sf-moods', ['style' => 'chips'])]),
         sf_el_section([sf_el_h('Collections'), sf_el_widget('sf-collections', ['show' => 'curated'])]),
         sf_el_section([sf_el_h('Guides'), sf_el_widget('sf-guides', [])])]);
    $page('watchlist', 'watchlist', 'Your watchlist', '', sf_block_sc('[sf_watchlist]'));
    $page('moods', 'comedy', 'Comedy movies by mood', 'Browse comedy movies by mood: laugh-out-loud, family, romantic, dark humor, feel-good, classic, absurd and action comedy.', sf_block_p('Pick the kind of comedy you feel like. Every list is hand-tagged.') . sf_block_sc('[sf_moods style="cards"]'));

    if ($home_id && (get_option('show_on_front') !== 'page' || $update)) { update_option('show_on_front', 'page'); update_option('page_on_front', $home_id); }
    // The front page <title> is "Site name – Tagline": replace WordPress's placeholder tagline only.
    if (in_array(get_option('blogdescription'), ['', 'Just another WordPress site'], true)) update_option('blogdescription', 'Saw a scene? Find the movie.');
    if (!get_option('permalink_structure')) update_option('permalink_structure', '/%postname%/');
    // Let the theme's own colours and fonts apply inside Elementor widgets.
    foreach (['elementor_disable_color_schemes', 'elementor_disable_typography_schemes'] as $o) if (get_option($o) === false) update_option($o, 'yes');

    /* ---------- one Elementor template that can drive every movie page ---------- */
    $tpl = post_type_exists('elementor_library') ? get_page_by_path('scenefinder-movie-page', OBJECT, 'elementor_library') : null;
    if (post_type_exists('elementor_library') && (!$tpl || $update)) {
        // "Overwrite" also resets this template, which is how an older site picks up widgets added in later versions.
        $tid = $tpl ? $tpl->ID : wp_insert_post(['post_type' => 'elementor_library', 'post_name' => 'scenefinder-movie-page', 'post_title' => 'SceneFinder – Movie page', 'post_status' => 'publish']);
        if ($tid && !is_wp_error($tid)) {
            sf_set_elementor($tid, [sf_el_section(array_map('sf_el_widget', ['sf-movie-header', 'sf-where-to-watch', 'sf-scenes', 'sf-similar', 'sf-movie-about', 'sf-movie-products', 'sf-movie-night', 'sf-prime', 'sf-explore', 'sf-save-cta']))], 'page');
            wp_set_object_terms($tid, 'page', 'elementor_library_type');
            $n['layouts'] = 1;
        }
    }

    /* ---------- menus ---------- */
    $menu = function ($name, $location, $items) {
        if (wp_get_nav_menu_object($name)) return;
        $mid = wp_create_nav_menu($name);
        if (is_wp_error($mid)) return;
        foreach ($items as [$label, $url]) wp_update_nav_menu_item($mid, 0, ['menu-item-title' => $label, 'menu-item-url' => $url, 'menu-item-status' => 'publish', 'menu-item-type' => 'custom']);
        $loc = get_theme_mod('nav_menu_locations', []);
        $loc[$location] = $mid;
        set_theme_mod('nav_menu_locations', $loc);
    };
    $menu('SceneFinder main', 'primary', [['Movies', $home . 'movies/'], ['Moods', $home . 'comedy/'], ['Collections', $home . 'collections/'], ['Guides', $home . 'guides/']]);
    $menu('SceneFinder footer', 'footer', [['All movies', $home . 'movies/'], ['Moods', $home . 'comedy/'], ['Find by scene', $home . 'find/'], ['Collections', $home . 'collections/'], ['Guides', $home . 'guides/'],
        ['About', $home . 'about/'], ['Contact', $home . 'contact/'], ['Privacy', $home . 'privacy/'], ['Terms', $home . 'terms/'], ['Affiliate disclosure', $home . 'affiliate-disclosure/'], ['Copyright', $home . 'copyright/']]);

    // Rebuild the guide -> movie back-link lists from the guide text.
    foreach (get_posts(['post_type' => 'sf_guide', 'numberposts' => -1, 'post_status' => 'any']) as $g) do_action('save_post_sf_guide', $g->ID, $g, true);
    sf_flush_catalogue();
    flush_rewrite_rules();
    return $n;
}

if (defined('WP_CLI') && WP_CLI) {
    WP_CLI::add_command('scenefinder import', function ($args, $assoc) {
        WP_CLI::line(wp_json_encode(['ok' => true] + sf_import(!empty($assoc['update']))));
    });
}

/* ---------- Bulk catalogue (facts from Wikidata, CC0) ---------- */

function sf_bulk_data() {
    static $d = null;
    if ($d === null) { $f = SF_DIR . 'data/movies-bulk.json.gz'; $d = is_readable($f) ? (json_decode(gzdecode(file_get_contents($f)), true) ?: []) : []; }
    return $d;
}

/** One factual sentence built only from the fields we hold. */
function sf_bulk_sentence($r) {
    $g = $r['genres'] ? strtolower($r['genres'][0]) . ' ' : '';
    $s = sprintf('%s is a %d %sfilm', $r['title'], $r['year'], $g === 'film ' ? '' : $g);
    if ($r['directors']) $s .= ' directed by ' . implode(' and ', array_slice($r['directors'], 0, 2));
    $c = array_slice($r['cast'], 0, 3);
    if ($c) $s .= ($r['directors'] ? ', with ' : ' with ') . (count($c) > 1 ? implode(', ', array_slice($c, 0, -1)) . ' and ' . end($c) : $c[0]);
    return $s . '.';
}

/** Imports records [$offset, $offset+$count). Existing slugs are skipped, so it is safe to re-run. */
function sf_import_bulk($offset = 0, $count = 250) {
    $all = sf_bulk_data()['movies'] ?? [];
    $made = 0; $skipped = 0;
    foreach (['save_post_sf_movie' => 99, 'set_object_terms' => 10] as $h => $pr) remove_action($h, 'sf_flush_catalogue', $pr);
    remove_all_actions('added_post_meta'); remove_all_actions('updated_post_meta');
    wp_defer_term_counting(true); wp_suspend_cache_invalidation(true);
    foreach (array_slice($all, $offset, $count) as $r) {
        $slug = sanitize_title($r['title'] . '-' . $r['year']);
        if ($slug === '' || get_page_by_path($slug, OBJECT, 'sf_movie')) { $skipped++; continue; }
        $id = wp_insert_post(['post_type' => 'sf_movie', 'post_status' => 'publish', 'post_title' => $r['title'], 'post_name' => $slug, 'post_excerpt' => sf_bulk_sentence($r),
            'meta_input' => ['_sf_year' => (int) $r['year'], '_sf_runtime' => (int) $r['runtime'], '_sf_rating' => $r['rating'], '_sf_director' => implode(', ', $r['directors']),
                '_sf_cast' => array_map(function ($n) { return ['name' => $n, 'character' => '']; }, $r['cast']), '_sf_bulk' => '1', '_sf_rank' => (int) $r['rank'], '_sf_qid' => $r['q'], '_sf_imdb' => $r['imdb']]], true);
        if (is_wp_error($id)) { $skipped++; continue; }
        if ($r['genres']) wp_set_object_terms($id, array_map('ucfirst', $r['genres']), 'sf_genre');
        $made++;
    }
    wp_suspend_cache_invalidation(false); wp_defer_term_counting(false);
    return ['created' => $made, 'skipped' => $skipped, 'next' => $offset + $count, 'total' => count($all), 'done' => $offset + $count >= count($all)];
}

/** Deletes up to $count bulk fact pages that nobody has added scene notes to. */
function sf_delete_bulk($count = 250) {
    $ids = get_posts(['post_type' => 'sf_movie', 'post_status' => 'any', 'numberposts' => $count, 'fields' => 'ids', 'meta_key' => '_sf_bulk', 'meta_value' => '1', 'no_found_rows' => true]);
    foreach ($ids as $id) wp_delete_post($id, true);
    return ['deleted' => count($ids), 'done' => count($ids) < $count];
}

add_action('wp_ajax_sf_bulk', function () {
    check_ajax_referer('sf_bulk'); if (!current_user_can('manage_options')) wp_send_json_error('forbidden', 403);
    @set_time_limit(120);
    $limit = max(0, (int) ($_POST['limit'] ?? 0)); $offset = max(0, (int) ($_POST['offset'] ?? 0));
    if (($_POST['mode'] ?? '') === 'delete') wp_send_json_success(sf_delete_bulk(200));
    $r = sf_import_bulk($offset, $limit ? min(200, max(0, $limit - $offset)) : 200);
    if ($limit && $r['next'] >= $limit) $r['done'] = true;
    wp_send_json_success($r);
});

if (defined('WP_CLI') && WP_CLI) {
    WP_CLI::add_command('scenefinder import-bulk', function ($args, $assoc) {
        $limit = (int) ($assoc['limit'] ?? 0); $total = count(sf_bulk_data()['movies'] ?? []); $end = $limit ? min($limit, $total) : $total; $sum = ['created' => 0, 'skipped' => 0];
        for ($o = 0; $o < $end; $o += 500) { $r = sf_import_bulk($o, min(500, $end - $o)); $sum['created'] += $r['created']; $sum['skipped'] += $r['skipped']; wp_cache_flush(); }
        WP_CLI::line(wp_json_encode(['ok' => true, 'available' => $total] + $sum));
    });
    WP_CLI::add_command('scenefinder delete-bulk', function () {
        $n = 0; do { $r = sf_delete_bulk(500); $n += $r['deleted']; wp_cache_flush(); } while (!$r['done']);
        WP_CLI::line(wp_json_encode(['ok' => true, 'deleted' => $n]));
    });
}

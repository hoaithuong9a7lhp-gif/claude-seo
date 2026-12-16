<?php
/** Read model: movies as plain arrays, a cached catalogue, and relationship look-ups. */
if (!defined('ABSPATH')) exit;

function sf_movie($post) {
    $post = get_post($post);
    if (!$post || $post->post_type !== 'sf_movie') return null;
    $id = $post->ID;
    $g = function ($k) use ($id) { return get_post_meta($id, "_sf_$k", true); };
    $terms = function ($tax) use ($id) { $t = get_the_terms($id, $tax); return is_array($t) ? $t : []; };
    $genres = $terms('sf_genre'); $moods = $terms('sf_mood');
    return [
        'id' => $id, 'slug' => $post->post_name, 'url' => get_permalink($id), 'title' => $post->post_title,
        'year' => (int) $g('year'), 'runtime' => (int) $g('runtime'), 'rating' => (string) $g('rating'), 'director' => (string) $g('director'),
        'synopsis' => $post->post_excerpt, 'style' => (string) $g('style'), 'good_for' => (string) $g('good_for'), 'heads_up' => (string) $g('heads_up'),
        'cast' => (array) ($g('cast') ?: []), 'scenes' => (array) ($g('scenes') ?: []),
        'tags' => wp_list_pluck($genres, 'slug'), 'genre_names' => wp_list_pluck($genres, 'name'),
        'moods' => wp_list_pluck($moods, 'slug'), 'mood_terms' => array_map(function ($t) { return ['slug' => $t->slug, 'name' => $t->name]; }, $moods),
        'poster' => sf_cover_url($id, $post->post_name), 'featured' => $g('featured') === '1', 'demo' => $g('demo') === '1',
        'bulk' => $g('bulk') === '1', 'imdb' => (string) $g('imdb'),
    ];
}

/**
 * The curated movies (hand-written scenes and notes), cached. Bulk-imported fact pages are NOT in this list:
 * there can be tens of thousands of them, so they are always read with paged queries instead.
 */
/** Curated movies, cached. Cleared whenever a movie or its terms change. */
function sf_catalogue() {
    static $mem = null;
    if ($mem !== null) return $mem;
    $cached = get_transient('sf_catalogue_' . SF_VERSION);
    if (is_array($cached)) return $mem = $cached;
    $ids = get_posts(['post_type' => 'sf_movie', 'post_status' => 'publish', 'numberposts' => -1, 'orderby' => 'title', 'order' => 'ASC', 'fields' => 'ids',
        'meta_query' => [['key' => '_sf_bulk', 'compare' => 'NOT EXISTS']]]);
    $mem = array_values(array_filter(array_map('sf_movie', $ids)));
    set_transient('sf_catalogue_' . SF_VERSION, $mem, DAY_IN_SECONDS);
    return $mem;
}
function sf_flush_catalogue() { delete_transient('sf_catalogue_' . SF_VERSION); delete_transient('sf_vocab_' . SF_VERSION); }
add_action('save_post_sf_movie', 'sf_flush_catalogue', 99);
add_action('deleted_post', 'sf_flush_catalogue');
add_action('set_object_terms', 'sf_flush_catalogue');
add_action('updated_post_meta', function ($mid, $oid, $key) { if ($key === '_thumbnail_id' || strpos((string) $key, '_sf_') === 0) sf_flush_catalogue(); }, 10, 3);
add_action('added_post_meta', function ($mid, $oid, $key) { if ($key === '_thumbnail_id' || strpos((string) $key, '_sf_') === 0) sf_flush_catalogue(); }, 10, 3);

function sf_movie_by_slug($slug) {
    foreach (sf_catalogue() as $m) if ($m['slug'] === $slug) return $m;
    $p = get_page_by_path($slug, OBJECT, 'sf_movie');
    return $p && $p->post_status === 'publish' ? sf_movie($p) : null;
}

/** The movie a widget should show: explicit slug, else the page being viewed, else (editor preview only) a sample. */
function sf_context_movie($slug = '') {
    if ($slug) return sf_movie_by_slug(sanitize_title($slug));
    $id = get_queried_object_id();
    if ($id && get_post_type($id) === 'sf_movie') return sf_movie($id);
    if (get_post_type() === 'sf_movie') return sf_movie(get_the_ID());
    if (sf_is_builder_preview()) { $all = sf_catalogue(); return $all[0] ?? null; }
    return null;
}
function sf_is_builder_preview() {
    return class_exists('\Elementor\Plugin') && (\Elementor\Plugin::$instance->editor->is_edit_mode() || \Elementor\Plugin::$instance->preview->is_preview_mode());
}

function sf_collections($curated_only = false) {
    $posts = get_posts(['post_type' => 'sf_collection', 'post_status' => 'publish', 'numberposts' => -1, 'orderby' => 'title', 'order' => 'ASC']);
    $out = [];
    foreach ($posts as $p) {
        $like = strpos($p->post_name, 'movies-like-') === 0;
        if ($curated_only && $like) continue;
        $out[] = ['id' => $p->ID, 'slug' => $p->post_name, 'title' => $p->post_title, 'url' => get_permalink($p), 'like' => $like, 'items' => (array) (get_post_meta($p->ID, '_sf_items', true) ?: [])];
    }
    return $out;
}
function sf_collections_for_movie($slug) {
    return array_values(array_filter(sf_collections(), function ($c) use ($slug) { return in_array($slug, wp_list_pluck($c['items'], 'movie'), true); }));
}

/** Guides for listings and internal links. A shopping guide with no product yet is noindex, so it is left out unless asked for. */
function sf_guides($with_hidden = false) {
    $all = sf_guides_all();
    return $with_hidden ? $all : array_values(array_filter($all, function ($g) { return !sf_is_empty_shop_guide($g['id']); }));
}
function sf_guides_all() {
    return array_map(function ($p) {
        return ['id' => $p->ID, 'slug' => $p->post_name, 'title' => $p->post_title, 'url' => get_permalink($p), 'description' => $p->post_excerpt, 'movies' => (array) (get_post_meta($p->ID, '_sf_guide_movies', true) ?: [])];
    }, get_posts(['post_type' => 'sf_guide', 'post_status' => 'publish', 'numberposts' => -1, 'orderby' => 'title', 'order' => 'ASC']));
}
function sf_guides_for_movie($slug) {
    return array_values(array_filter(sf_guides(), function ($g) use ($slug) { return in_array($slug, $g['movies'], true); }));
}
// A guide links back from every movie it mentions: keep that list in sync with the guide text on each save.
add_action('save_post_sf_guide', function ($id, $post) {
    preg_match_all('~/movies/([a-z0-9-]+)~', $post->post_content, $a);
    preg_match_all('~\[sf_movie_cards[^\]]*slugs="([^"]+)"~', $post->post_content, $b);
    $slugs = $a[1];
    foreach ($b[1] as $list) $slugs = array_merge($slugs, array_map('trim', explode(',', $list)));
    update_post_meta($id, '_sf_guide_movies', array_values(array_unique(array_filter($slugs))));
}, 10, 2);

/** "More movies like this": shared cast, director, genre, mood and era. Returns [['movie'=>..., 'reason'=>...]]. */
function sf_similar($target, $limit = 6) {
    $out = [];
    foreach (sf_catalogue() as $m) {
        if ($m['id'] === $target['id']) continue;
        $score = 0; $reasons = [];
        $cast = array_values(array_intersect(wp_list_pluck($target['cast'], 'name'), wp_list_pluck($m['cast'], 'name')));
        if ($cast) { $score += 4 * count($cast); $reasons[] = 'Also stars ' . implode(' and ', array_slice($cast, 0, 2)); }
        if ($target['director'] && $target['director'] === $m['director']) { $score += 3; $reasons[] = 'Same director'; }
        $tags = array_values(array_diff(array_intersect($target['tags'], $m['tags']), ['comedy']));
        if ($tags) { $score += 2 * count($tags); $reasons[] = 'Shared genre: ' . str_replace('-', ' ', implode(', ', array_slice($tags, 0, 2))); }
        $moods = array_values(array_intersect($target['moods'], $m['moods']));
        if ($moods) { $score += 1.5 * count($moods); $reasons[] = 'Same mood: ' . str_replace('-', ' ', $moods[0]); }
        $gap = abs($target['year'] - $m['year']);
        if ($gap <= 5) { $score += 1; if ($gap <= 2) $reasons[] = 'Released around the same time'; }
        if ($score >= 3) $out[] = ['movie' => $m, 'score' => $score, 'reason' => $reasons[0] ?? ''];
    }
    usort($out, function ($x, $y) { return $y['score'] <=> $x['score'] ?: $y['movie']['year'] <=> $x['movie']['year']; });
    $out = array_slice($out, 0, $limit);
    // Not enough curated matches (typical for bulk-imported titles): fill up from the same genre and era.
    $tags = array_values(array_diff($target['tags'], ['comedy', 'drama'])) ?: $target['tags'];
    if (count($out) < $limit && $tags) {
        $key = 'sf_sim_' . $target['id'];
        $ids = get_transient($key);
        if (!is_array($ids)) {
            $ids = get_posts(['post_type' => 'sf_movie', 'post_status' => 'publish', 'numberposts' => $limit, 'fields' => 'ids', 'post__not_in' => [$target['id']], 'no_found_rows' => true,
                'tax_query' => [['taxonomy' => 'sf_genre', 'field' => 'slug', 'terms' => $tags[0]]],
                'meta_query' => ['rank' => ['key' => '_sf_rank', 'type' => 'NUMERIC'], ['key' => '_sf_year', 'value' => [$target['year'] - 6, $target['year'] + 6], 'type' => 'NUMERIC', 'compare' => 'BETWEEN']],
                'orderby' => ['rank' => 'ASC']]);
            set_transient($key, $ids, WEEK_IN_SECONDS);
        }
        $have = array_map(function ($o) { return $o['movie']['id']; }, $out);
        foreach ($ids as $id) {
            if (count($out) >= $limit) break;
            if (in_array($id, $have, true) || !($m = sf_movie($id))) continue;
            $out[] = ['movie' => $m, 'score' => 0, 'reason' => 'Shared genre: ' . str_replace('-', ' ', $tags[0])];
        }
    }
    return $out;
}

function sf_providers() {
    $p = get_option('sf_providers');
    if (is_array($p) && $p) return $p;
    $json = json_decode((string) @file_get_contents(SF_DIR . 'data/catalogue.json'), true);
    return $json['providers'] ?? [];
}
function sf_countries() { return ['US' => 'United States', 'GB' => 'United Kingdom', 'CA' => 'Canada', 'AU' => 'Australia']; }
function sf_page_url($key) {
    $id = (int) get_option("sf_page_$key");
    return $id && get_post_status($id) === 'publish' ? get_permalink($id) : home_url('/');
}

/** Cover image: the featured image when one is set, else the bundled illustrated cover, else '' (CSS placeholder). */
function sf_cover_url($id, $slug) {
    $u = (string) get_the_post_thumbnail_url($id, 'medium_large');
    if ($u) return $u;
    return is_readable(SF_DIR . 'assets/posters/' . $slug . '.webp') ? SF_URL . 'assets/posters/' . $slug . '.webp' : '';
}

/** Share image (1200x630) for the current view: featured image, bundled per-movie card, or the site default. */
function sf_share_image() {
    $custom = (string) get_option('sf_share_image', '');
    if (is_singular()) {
        $id = get_queried_object_id();
        $u = (string) get_the_post_thumbnail_url($id, 'large');
        if ($u) return $u;
        if (is_singular('sf_movie')) {
            $slug = get_post_field('post_name', $id);
            if (is_readable(SF_DIR . 'assets/og/' . $slug . '.jpg')) return SF_URL . 'assets/og/' . $slug . '.jpg';
        }
    }
    return $custom ?: SF_URL . 'assets/og/default.jpg';
}

/** Total published movies, curated plus bulk. */
function sf_movie_total() { $c = wp_count_posts('sf_movie'); return (int) ($c->publish ?? 0); }

/** Title search across every movie, most notable first. Used to extend the scene finder to the bulk catalogue. */
function sf_title_search($q, $limit = 8, $exclude = []) {
    if (mb_strlen($q) < 3) return [];
    if (sf_idx_ready()) return array_values(array_filter(array_map('sf_movie', sf_idx_search($q, $limit, $exclude)['ids'])));
    $ids = get_posts(['post_type' => 'sf_movie', 'post_status' => 'publish', 's' => $q, 'search_columns' => ['post_title'], 'numberposts' => $limit, 'fields' => 'ids',
        'post__not_in' => $exclude, 'no_found_rows' => true, 'orderby' => 'relevance', 'suppress_filters' => false]);
    return array_values(array_filter(array_map('sf_movie', $ids)));
}

/** True when a movie page is an unreviewed bulk fact page that should stay out of search engines. */
function sf_is_thin($m) { return $m && !empty($m['bulk']) && !get_option('sf_index_bulk', 0) && !get_post_meta($m['id'], '_sf_reviewed', true); }

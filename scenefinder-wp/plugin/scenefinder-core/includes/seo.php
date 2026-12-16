<?php
/**
 * SEO output: titles, descriptions, robots rules and JSON-LD.
 * Only properties we can stand behind are emitted (no ratings, no offers, no FAQPage).
 * Titles/descriptions step aside when a dedicated SEO plugin is active; the noindex rules and JSON-LD always apply.
 */
if (!defined('ABSPATH')) exit;

function sf_is_empty_shop_guide($id) { return (bool) get_post_meta($id, '_sf_commerce', true) && !sf_products('guide:' . get_post_field('post_name', $id)); }

function sf_has_seo_plugin() { return defined('WPSEO_VERSION') || defined('RANK_MATH_VERSION') || defined('SEOPRESS_VERSION') || defined('AIOSEO_VERSION'); }

function sf_seo_title() {
    if (sf_query() !== '') return 'Scene matches for “' . sf_query() . '”';
    if (is_singular('sf_movie')) { $m = sf_movie(get_queried_object_id()); return "{$m['title']} ({$m['year']}): Where to Watch" . ($m['scenes'] ? ', Cast & Scenes Explained' : ' and Cast'); }
    if (is_singular('sf_collection') && strpos(get_queried_object()->post_name, 'movies-like-') === 0) {
        $n = count((array) get_post_meta(get_queried_object_id(), '_sf_items', true));
        return get_the_title(get_queried_object_id()) . ": $n Comedies to Watch Next";
    }
    return '';
}

function sf_seo_description() {
    if (is_singular('sf_movie')) {
        $m = sf_movie(get_queried_object_id());
        $d = "Where to watch {$m['title']} ({$m['year']}), who is in it" . ($m['scenes'] ? ', the scene everyone shares explained' : '') . " and similar movies. {$m['synopsis']}";
        return mb_strlen($d) <= 158 ? $d : preg_replace('/\s+\S*$/u', '', mb_substr($d, 0, 158)) . '…';
    }
    if (is_singular()) {
        $id = get_queried_object_id();
        $d = get_post_meta($id, '_sf_description', true) ?: get_post_field('post_excerpt', $id);
        if (!$d && get_post_type($id) === 'sf_collection') $d = wp_strip_all_tags(get_post_field('post_content', $id));
        return $d ? (mb_strlen($d) <= 160 ? $d : preg_replace('/\s+\S*$/u', '', mb_substr($d, 0, 158)) . '…') : '';
    }
    if (is_tax('sf_mood')) return (string) get_queried_object()->description;
    if (!is_paged() && ($a = sf_archive_seo())) return $a[1];
    return '';
}

/** Title and description for the three list pages. Numbers are counted from the catalogue, never typed in. */
function sf_archive_seo() {
    $c = sf_counts();
    if (is_post_type_archive('sf_movie')) return ['All Movies A–Z: Cast, Scenes and Where to Watch', 'Browse ' . number_format_i18n($c['titles']) . ' movies by title. Each page lists the cast and director and shows where to check for it legally; ' . (int) $c['movies'] . ' also have their best-known scenes explained.'];
    if (is_post_type_archive('sf_collection')) return ['Movie Collections: Movies Like the Ones You Love', 'Hand-picked lists of similar movies, each with the reason it is on the list. Start from a film you liked and find what to watch next.'];
    if (is_post_type_archive('sf_guide')) return ['Movie Guides: What to Watch and Where', 'Plain-English guides to comedy movies by type, decade and mood, with the scenes people share explained and legal ways to watch.'];
    return null;
}

add_filter('document_title_parts', function ($parts) {
    if (sf_has_seo_plugin()) return $parts;
    $t = sf_seo_title();
    if (!$t && ($a = sf_archive_seo())) $t = $a[0];
    if ($t) $parts['title'] = $t;
    // A long page title is not cut short by the site name: the name is dropped when the two together pass 60 characters.
    if (!is_front_page() && isset($parts['site']) && mb_strlen($parts['title'] . ' - ' . $parts['site']) > 60) unset($parts['site']);
    return $parts;
});

// Search-result and country-filter views are never indexed: one canonical URL per page.
add_filter('wp_robots', function ($robots) {
    $thin = is_singular('sf_movie') && sf_is_thin(sf_movie(get_queried_object_id()));
    // A shopping guide with no real product assigned yet is a draft in public: readable, but kept out of the index.
    if (is_singular('sf_guide') && sf_is_empty_shop_guide(get_queried_object_id())) $thin = true;
    // Unreviewed bulk fact pages and page 2+ of lists stay out of the index; links on them are still followed.
    if (sf_query() !== '' || isset($_GET['country']) || $thin || is_paged()) { unset($robots['index'], $robots['max-image-preview']); $robots['noindex'] = true; $robots['follow'] = true; }
    return $robots;
});

function sf_ld_breadcrumb($items) {
    $list = [];
    foreach (array_values($items) as $i => $it) $list[] = ['@type' => 'ListItem', 'position' => $i + 1, 'name' => $it[0], 'item' => $it[1]];
    return ['@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => $list];
}
function sf_ld_itemlist($name, $slugs) {
    $list = []; $i = 0;
    foreach ($slugs as $s) if ($m = sf_movie_by_slug($s)) $list[] = ['@type' => 'ListItem', 'position' => ++$i, 'name' => $m['title'], 'url' => $m['url']];
    return ['@context' => 'https://schema.org', '@type' => 'ItemList', 'name' => $name, 'itemListElement' => $list];
}

add_action('wp_head', function () {
    $ld = [];
    $home = home_url('/'); $name = get_bloginfo('name');
    if (!sf_has_seo_plugin()) {
        $desc = sf_seo_description();
        if ($desc) echo '<meta name="description" content="' . esc_attr($desc) . '">' . "\n";
        $title = sf_seo_title() ?: wp_get_document_title();
        echo '<meta property="og:site_name" content="' . esc_attr($name) . '">' . "\n" . '<meta property="og:title" content="' . esc_attr($title) . '">' . "\n";
        if ($desc) echo '<meta property="og:description" content="' . esc_attr($desc) . '">' . "\n";
        echo '<meta property="og:type" content="' . (is_singular('sf_movie') ? 'video.movie' : (is_singular('sf_guide') ? 'article' : 'website')) . '">' . "\n";
        // Share card: without og:image Facebook picks an arbitrary image (or none) for the link preview.
        $img = sf_share_image();
        $own = strpos($img, SF_URL . 'assets/og/') === 0;
        if (is_singular()) echo '<meta property="og:url" content="' . esc_url(get_permalink()) . '">' . "\n";
        echo '<meta property="og:image" content="' . esc_url($img) . '">' . "\n";
        if ($own) echo '<meta property="og:image:width" content="1200">' . "\n" . '<meta property="og:image:height" content="630">' . "\n";
        echo '<meta name="twitter:card" content="summary_large_image">' . "\n";
        if (is_post_type_archive() && !is_paged()) echo '<link rel="canonical" href="' . esc_url(get_post_type_archive_link(get_queried_object()->name)) . '">' . "\n";
        if (is_tax('sf_mood')) echo '<link rel="canonical" href="' . esc_url(get_term_link(get_queried_object())) . '">' . "\n";
    }
    if (sf_query() !== '') return;
    if (is_front_page()) {
        $ld[] = ['@context' => 'https://schema.org', '@type' => 'WebSite', 'name' => $name, 'url' => $home,
            'potentialAction' => ['@type' => 'SearchAction', 'target' => add_query_arg('q', '{search_term_string}', sf_page_url('find')), 'query-input' => 'required name=search_term_string']];
    } elseif (is_singular('sf_movie')) {
        $m = sf_movie(get_queried_object_id());
        $movie = ['@context' => 'https://schema.org', '@type' => 'Movie', 'name' => $m['title'], 'url' => $m['url'], 'datePublished' => (string) $m['year']];
        if ($m['synopsis']) $movie['description'] = $m['synopsis'];
        if ($m['runtime']) $movie['duration'] = "PT{$m['runtime']}M";
        if ($m['rating']) $movie['contentRating'] = $m['rating'];
        if ($m['director']) $movie['director'] = array_map(function ($n) { return ['@type' => 'Person', 'name' => $n]; }, explode(', ', $m['director']));
        if ($m['cast']) $movie['actor'] = array_map(function ($c) { return ['@type' => 'Person', 'name' => $c['name']]; }, $m['cast']);
        if ($m['genre_names']) $movie['genre'] = array_values($m['genre_names']);
        if ($m['poster']) $movie['image'] = $m['poster'];
        $ld[] = $movie;
        $ld[] = sf_ld_breadcrumb([['Home', $home], ['Movies', get_post_type_archive_link('sf_movie')], [$m['title'], $m['url']]]);
    } elseif (is_singular('sf_guide')) {
        $p = get_queried_object(); $url = get_permalink($p);
        $org = ['@type' => 'Organization', 'name' => $name, 'url' => $home];
        $ld[] = ['@context' => 'https://schema.org', '@type' => 'Article', 'headline' => mb_substr($p->post_title, 0, 110), 'description' => $p->post_excerpt, 'url' => $url, 'mainEntityOfPage' => $url,
            'datePublished' => get_post_time('c', true, $p), 'dateModified' => get_post_modified_time('c', true, $p), 'inLanguage' => 'en-US', 'author' => $org, 'publisher' => $org];
        $ld[] = sf_ld_breadcrumb([['Home', $home], ['Guides', get_post_type_archive_link('sf_guide')], [$p->post_title, $url]]);
        $ld[] = sf_ld_itemlist($p->post_title, (array) get_post_meta($p->ID, '_sf_guide_movies', true));
    } elseif (is_singular('sf_collection')) {
        $p = get_queried_object();
        $ld[] = sf_ld_breadcrumb([['Home', $home], ['Collections', get_post_type_archive_link('sf_collection')], [$p->post_title, get_permalink($p)]]);
        $ld[] = sf_ld_itemlist($p->post_title, wp_list_pluck((array) get_post_meta($p->ID, '_sf_items', true), 'movie'));
    } elseif (is_page() && get_queried_object_id() === (int) get_option('sf_page_find')) {
        $url = get_permalink(get_queried_object_id());
        $ld[] = ['@context' => 'https://schema.org', '@type' => 'WebApplication', 'name' => "$name scene finder", 'url' => $url, 'applicationCategory' => 'EntertainmentApplication', 'operatingSystem' => 'Any', 'isAccessibleForFree' => true,
            'description' => 'Find a comedy movie by describing a scene you remember.'];
        $ld[] = sf_ld_breadcrumb([['Home', $home], ['Find a movie by scene', $url]]);
    }
    foreach ($ld as $d) echo '<script type="application/ld+json">' . wp_json_encode($d, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) . "</script>\n";
}, 5);

// Author archives are thin pages on a guide site: keep them out of the XML sitemap.
add_filter('wp_sitemaps_add_provider', function ($provider, $name) { return $name === 'users' ? false : $provider; }, 10, 2);

/** Meta (Facebook) domain verification tag, from SceneFinder > Settings. Printed on every page so Meta can read it on the home page. */
add_action('wp_head', function () {
    $code = (string) get_option('sf_fb_domain_verification', '');
    if ($code !== '') echo '<meta name="facebook-domain-verification" content="' . esc_attr($code) . '">' . "\n";
}, 1);

// Keep unreviewed bulk fact pages out of the XML sitemap for as long as they are noindex.
add_filter('wp_sitemaps_posts_query_args', function ($args, $type) {
    if ($type === 'sf_movie' && !get_option('sf_index_bulk', 0)) $args['meta_query'] = ['relation' => 'OR', ['key' => '_sf_bulk', 'compare' => 'NOT EXISTS'], ['key' => '_sf_reviewed', 'value' => '1']];
    // Shopping guides without a real product are noindex, so they are left out as well.
    if ($type === 'sf_guide') $args['post__not_in'] = array_values(array_filter(get_posts(['post_type' => 'sf_guide', 'post_status' => 'publish', 'meta_key' => '_sf_commerce', 'meta_value' => '1', 'numberposts' => 50, 'fields' => 'ids']), 'sf_is_empty_shop_guide'));
    return $args;
}, 10, 2);

// The guides archive follows the same rule as the sitemap: no links to shopping guides that are still noindex.
add_action('pre_get_posts', function ($q) {
    if (is_admin() || !$q->is_main_query() || !$q->is_post_type_archive('sf_guide')) return;
    $q->set('post__not_in', array_values(array_filter(get_posts(['post_type' => 'sf_guide', 'post_status' => 'publish', 'meta_key' => '_sf_commerce', 'meta_value' => '1', 'numberposts' => 50, 'fields' => 'ids']), 'sf_is_empty_shop_guide')));
});

<?php
/**
 * Plugin Name: SceneFinder Core
 * Description: Movie guide data (movies, scenes, collections, guides), scene finder, compliant where-to-watch / Amazon links, and drag-and-drop Elementor widgets.
 * Version: 1.8.0
 * Requires at least: 6.4
 * Requires PHP: 7.4
 * Author: SceneFinder
 * License: GPL-2.0-or-later
 * Text Domain: scenefinder
 */
if (!defined('ABSPATH')) exit;

define('SF_VERSION', '1.8.0');
define('SF_DIR', plugin_dir_path(__FILE__));
define('SF_URL', plugin_dir_url(__FILE__));
define('SF_DISCLOSURE', 'As an Amazon Associate I earn from qualifying purchases.');
define('SF_FRESH_DAYS', 30);

foreach (['security', 'cpt', 'data', 'images', 'finder', 'search', 'affiliate', 'partners', 'commerce', 'render', 'seo', 'events', 'monetize', 'growth', 'fleet', 'trends', 'importer', 'dashboard', 'settings'] as $f) require SF_DIR . "includes/$f.php";

register_activation_hook(__FILE__, function () {
    sf_register_types();
    sf_events_install();
    flush_rewrite_rules();
});
register_deactivation_hook(__FILE__, 'flush_rewrite_rules');

// Elementor widgets are optional: every widget is also a shortcode, so the site works without Elementor.
add_action('elementor/widgets/register', function ($manager) {
    require_once SF_DIR . 'elementor/widgets.php';
    sf_register_elementor_widgets($manager);
});
add_action('elementor/elements/categories_registered', function ($manager) {
    $manager->add_category('scenefinder', ['title' => 'SceneFinder', 'icon' => 'eicon-play']);
});

add_action('wp_enqueue_scripts', function () {
    wp_enqueue_style('scenefinder', SF_URL . 'assets/sf.css', [], SF_VERSION);
    wp_enqueue_script('scenefinder', SF_URL . 'assets/sf.js', [], SF_VERSION, ['strategy' => 'defer', 'in_footer' => true]);
    wp_localize_script('scenefinder', 'sfData', [
        'api' => esc_url_raw(rest_url('sf/v1/event')),
        'tag' => sf_default_tag(),
        'tags' => sf_campaign_tags(),
        'movie' => is_singular('sf_movie') ? get_queried_object_id() : 0,
        'slug' => is_singular('sf_movie') ? (string) get_post_field('post_name', get_queried_object_id()) : '',
        'ptype' => is_front_page() ? 'home' : (is_singular('sf_movie') ? 'movie' : (is_singular('sf_collection') ? 'collection' : (is_singular('sf_guide') ? (get_post_meta(get_queried_object_id(), '_sf_commerce', true) ? 'shop' : 'guide') : (is_tax('sf_mood') ? 'mood' : (is_page((int) get_option('sf_page_find')) ? 'find' : (is_archive() ? 'list' : 'page')))))),
        'ab' => array_map(function ($t) { return ['id' => $t['id'], 'v' => $t['v']]; }, sf_ab_tests()),
        'pageviews' => (bool) get_option('sf_track_pageviews', 1),
        'movieBase' => home_url('/movies/'),
        'suggest' => esc_url_raw(rest_url('sf/v1/suggest')),
        'art' => SF_URL . 'assets/genres/',
    ]);
});
add_action('elementor/editor/after_enqueue_styles', function () {
    wp_enqueue_style('scenefinder', SF_URL . 'assets/sf.css', [], SF_VERSION);
});

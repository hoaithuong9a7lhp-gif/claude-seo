<?php
/** SceneFinder theme: supports, assets and Customizer (colours, light/dark, footer note). */
if (!defined('ABSPATH')) exit;

add_action('after_setup_theme', function () {
    add_theme_support('title-tag');
    add_theme_support('post-thumbnails');
    add_theme_support('custom-logo', ['height' => 64, 'width' => 240, 'flex-width' => true, 'flex-height' => true]);
    add_theme_support('html5', ['search-form', 'gallery', 'caption', 'style', 'script']);
    add_theme_support('align-wide');
    add_theme_support('responsive-embeds');
    register_nav_menus(['primary' => 'Header menu', 'footer' => 'Footer menu']);
});

// Elementor Pro Theme Builder can replace the header, footer and single templates.
add_action('elementor/theme/register_locations', function ($manager) { $manager->register_all_core_location(); });

add_action('wp_enqueue_scripts', function () {
    wp_enqueue_style('scenefinder-theme', get_stylesheet_uri(), wp_style_is('scenefinder', 'registered') || wp_style_is('scenefinder', 'enqueued') ? ['scenefinder'] : [], wp_get_theme()->get('Version'));
    $css = '';
    $dark = sanitize_hex_color(get_theme_mod('sf_accent_dark', ''));
    $light = sanitize_hex_color(get_theme_mod('sf_accent_light', ''));
    if ($dark) $css .= ":root{--accent:$dark}";
    if ($light) $css .= ":root[data-theme='light']{--accent:$light}@media (prefers-color-scheme:light){:root:not([data-theme='dark']){--accent:$light}}";
    if ($css) wp_add_inline_style('scenefinder-theme', $css);
}, 20);

// Apply the saved (or default) light/dark choice before first paint, so there is no flash.
add_action('wp_head', function () {
    $mode = get_theme_mod('sf_mode', 'dark');
    $default = in_array($mode, ['dark', 'light'], true) ? "'$mode'" : 'null';
    echo "<script>try{var t=localStorage.getItem('sf_theme')||$default;if(t)document.documentElement.dataset.theme=t}catch(e){}</script>\n";
    echo '<meta name="theme-color" content="#0b0b0f">' . "\n";
}, 1);

add_action('customize_register', function ($wp) {
    $wp->add_section('scenefinder', ['title' => 'SceneFinder look', 'priority' => 30]);
    $wp->add_setting('sf_mode', ['default' => 'dark', 'sanitize_callback' => function ($v) { return in_array($v, ['auto', 'dark', 'light'], true) ? $v : 'auto'; }]);
    $wp->add_control('sf_mode', ['section' => 'scenefinder', 'label' => 'Default appearance', 'type' => 'select', 'choices' => ['auto' => 'Follow the visitor\'s device', 'dark' => 'Dark', 'light' => 'Light']]);
    foreach (['sf_accent_dark' => ['Accent colour (dark mode)', '#d7263d'], 'sf_accent_light' => ['Accent colour (light mode)', '#c81e33']] as $id => [$label, $def]) {
        $wp->add_setting($id, ['default' => $def, 'sanitize_callback' => 'sanitize_hex_color']);
        $wp->add_control(new WP_Customize_Color_Control($wp, $id, ['section' => 'scenefinder', 'label' => $label, 'description' => 'Used for buttons and links. Keep enough contrast with the background.']));
    }
    $wp->add_setting('sf_footer_note', ['default' => '', 'sanitize_callback' => 'sanitize_text_field']);
    $wp->add_control('sf_footer_note', ['section' => 'scenefinder', 'label' => 'Footer note', 'type' => 'text', 'description' => 'Shown before the Amazon disclosure. Default: "SceneFinder is a movie guide. We do not host or stream films."']);
});

/** True when the plugin that provides the movie blocks is active. */
function sft_ready() { return function_exists('sf_movie'); }

/** True when this post was laid out with Elementor (then the theme prints the_content() full width). */
function sft_is_elementor($id = 0) {
    $id = $id ?: get_the_ID();
    return class_exists('\Elementor\Plugin') && $id && \Elementor\Plugin::$instance->documents->get($id) && \Elementor\Plugin::$instance->documents->get($id)->is_built_with_elementor();
}

function sft_missing_plugin() {
    echo '<div class="sft-wrap sft-pt"><p>Activate the <strong>SceneFinder Core</strong> plugin to show movie pages.</p></div>';
}

// Bundled favicon, used until a Site Icon is chosen under Appearance > Customize > Site Identity.
add_action('wp_head', 'sft_default_icon'); add_action('admin_head', 'sft_default_icon'); add_action('login_head', 'sft_default_icon');
function sft_default_icon() {
    if (has_site_icon()) return;
    $a = esc_url(get_template_directory_uri() . '/assets/');
    echo '<link rel="icon" href="' . $a . 'icon.svg" type="image/svg+xml"><link rel="icon" href="' . $a . 'favicon-32.png" sizes="32x32" type="image/png"><link rel="apple-touch-icon" href="' . $a . 'favicon-180.png">' . "\n";
}

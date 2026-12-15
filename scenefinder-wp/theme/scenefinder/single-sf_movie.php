<?php
/**
 * Movie page. Three ways to lay it out, in order:
 *  1. An Elementor template chosen in SceneFinder → Movie page layout (applies to every movie).
 *  2. This movie edited with Elementor on its own.
 *  3. The built-in layout (no Elementor files loaded: fastest on a phone).
 */
if (!defined('ABSPATH')) exit;
get_header();
if (!sft_ready()) { sft_missing_plugin(); get_footer(); return; }
the_post();
$m = sf_movie(get_the_ID());
$layout = (int) get_option('sf_movie_layout');
echo '<div class="sft-wrap sft-pt">' . sf_breadcrumb([['Home', home_url('/')], ['Movies', get_post_type_archive_link('sf_movie')], [$m['title'], '']]) . '</div>'; // phpcs:ignore
if ($layout && class_exists('\Elementor\Plugin') && get_post_status($layout) === 'publish') {
    echo \Elementor\Plugin::$instance->frontend->get_builder_content_for_display($layout); // phpcs:ignore
} elseif (sft_is_elementor()) {
    the_content();
} else {
    echo '<article class="sft-wrap">' . sf_movie_page($m); // phpcs:ignore
    if (trim(get_the_content()) !== '') { echo '<div class="sft-content sf-prose sf-sec">'; the_content(); echo '</div>'; }
    echo '</article>';
}
get_footer();

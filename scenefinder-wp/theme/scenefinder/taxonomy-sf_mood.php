<?php if (!defined('ABSPATH')) exit; get_header(); global $wp_query; ?>
<div class="sft-wrap sft-pt">
  <h1 class="sft-title"><?php echo is_tax() ? esc_html(single_term_title('', false)) . ' movies' : 'Movies A–Z'; ?></h1>
  <p class="sft-sub"><?php echo is_tax() && term_description() ? esc_html(wp_strip_all_tags(term_description())) . ' ' : ''; ?><?php echo (int) $wp_query->found_posts; ?> movies<?php echo is_tax() ? '.' : ' in the guide.'; ?></p>
  <div class="sf-sec"><?php if (sft_ready()) echo sf_grid(array_filter(array_map('sf_movie', wp_list_pluck($wp_query->posts, 'ID'))), 6, is_tax() ? 'mood' : 'index'); // phpcs:ignore ?></div>
  <div class="sft-pager"><?php the_posts_pagination(['mid_size' => 1]); ?></div>
</div>
<?php get_footer();

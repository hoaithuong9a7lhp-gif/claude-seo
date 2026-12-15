<?php
/** Fallback template: blog index, search results and any archive without its own file. */
if (!defined('ABSPATH')) exit;
get_header(); ?>
<div class="sft-wrap sft-narrow sft-pt">
  <h1 class="sft-title"><?php echo esc_html(is_search() ? 'Search: ' . get_search_query() : (is_archive() ? wp_strip_all_tags(get_the_archive_title()) : get_bloginfo('name'))); ?></h1>
  <?php if (have_posts()) : ?>
    <ul class="sf-stack">
      <?php while (have_posts()) : the_post(); ?>
        <li><a class="sf-card sf-pad-s sf-linkcard" href="<?php the_permalink(); ?>"><span class="sf-linkcard__t"><?php the_title(); ?></span><span class="sf-muted sf-small"><?php echo esc_html(wp_trim_words(get_the_excerpt(), 28)); ?></span></a></li>
      <?php endwhile; ?>
    </ul>
    <div class="sft-pager"><?php the_posts_pagination(['mid_size' => 1]); ?></div>
  <?php else : ?>
    <p class="sft-sub">Nothing found.</p>
  <?php endif; ?>
</div>
<?php get_footer();

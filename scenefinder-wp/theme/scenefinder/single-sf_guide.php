<?php
/** Guide (pillar) page. The text is ordinary editor content; the table of contents is built from its H2 headings. */
if (!defined('ABSPATH')) exit;
get_header();
the_post();
if (sft_is_elementor()) { the_content(); get_footer(); return; }
preg_match_all('~<h2[^>]*\sid="([^"]+)"[^>]*>(.*?)</h2>~s', get_the_content(), $h, PREG_SET_ORDER);
?>
<article class="sft-wrap sft-narrow sft-pt">
  <?php if (sft_ready()) echo sf_breadcrumb([['Home', home_url('/')], ['Guides', get_post_type_archive_link('sf_guide')], ['Guide', '']]); // phpcs:ignore ?>
  <h1 class="sft-title"><?php the_title(); ?></h1>
  <p class="sft-sub sf-small">By the <?php bloginfo('name'); ?> editors · Updated <?php echo esc_html(get_the_modified_date('F j, Y')); ?></p>
  <?php if (count($h) > 2) : ?>
    <nav aria-label="In this guide" class="sf-card sf-pad-s sft-toc"><p class="sf-eyebrow">In this guide</p><ol>
      <?php foreach ($h as $x) echo '<li><a href="#' . esc_attr($x[1]) . '">' . esc_html(wp_strip_all_tags($x[2])) . '</a></li>'; ?>
    </ol></nav>
  <?php endif; ?>
  <div class="sft-content"><?php the_content(); ?></div>
</article>
<?php get_footer();

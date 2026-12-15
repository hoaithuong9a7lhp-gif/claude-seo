<?php
/** Pages. Elementor layouts run full width; ordinary pages get a readable column. */
if (!defined('ABSPATH')) exit;
get_header();
while (have_posts()) : the_post();
    if (sft_is_elementor()) : the_content();
    else : ?>
<article class="sft-wrap sft-narrow sft-pt">
  <?php if (!is_front_page()) : ?><h1 class="sft-title"><?php the_title(); ?></h1><?php endif; ?>
  <div class="sft-content sf-prose"><?php the_content(); ?></div>
</article>
<?php endif;
endwhile;
get_footer();

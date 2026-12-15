<?php if (!defined('ABSPATH')) exit; get_header(); ?>
<div class="sft-wrap sft-narrow sft-pt">
  <h1 class="sft-title">Guides</h1>
  <p class="sft-sub">Longer reads that sort the comedies in our guide by type, tone and rating.</p>
  <div class="sf-sec"><?php if (sft_ready()) echo sf_guide_cards(); // phpcs:ignore ?></div>
</div>
<?php get_footer();

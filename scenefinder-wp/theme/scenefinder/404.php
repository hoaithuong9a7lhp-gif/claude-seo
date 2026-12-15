<?php if (!defined('ABSPATH')) exit; get_header(); ?>
<div class="sft-wrap sft-narrow sft-pt">
  <h1 class="sft-title">Page not found</h1>
  <p class="sft-sub">That page doesn't exist. Try describing the scene you saw instead.</p>
  <?php if (sft_ready()) echo '<div style="margin-top:1rem">' . sf_search_form() . '</div>'; // phpcs:ignore ?>
</div>
<?php get_footer();

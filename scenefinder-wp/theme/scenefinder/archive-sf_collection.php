<?php if (!defined('ABSPATH')) exit; get_header(); ?>
<div class="sft-wrap sft-narrow sft-pt">
  <h1 class="sft-title">Collections</h1>
  <p class="sft-sub">Hand-picked lists. Every entry says why it is there.</p>
  <?php if (sft_ready()) : ?>
    <div class="sf-sec"><?php echo sf_collection_cards(['show' => 'curated']); // phpcs:ignore ?></div>
    <section class="sf-sec"><h2 class="sf-h2">Movies like…</h2><p class="sft-sub sf-small">Liked one film? Start from it.</p>
      <ul class="sft-az"><?php foreach (sf_collections() as $c) if ($c['like']) echo '<li><a href="' . esc_url($c['url']) . '">' . esc_html($c['title']) . '</a></li>'; ?></ul>
    </section>
  <?php endif; ?>
</div>
<?php get_footer();

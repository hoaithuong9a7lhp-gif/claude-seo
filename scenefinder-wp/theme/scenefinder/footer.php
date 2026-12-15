<?php if (!defined('ABSPATH')) exit; ?>
</main>
<?php if (!function_exists('elementor_theme_do_location') || !elementor_theme_do_location('footer')) : ?>
<footer class="sft-footer">
  <div class="sft-wrap">
    <nav aria-label="Footer"><?php wp_nav_menu(['theme_location' => 'footer', 'container' => false, 'depth' => 1, 'fallback_cb' => '__return_empty_string']); ?></nav>
    <p><?php echo esc_html(get_theme_mod('sf_footer_note') ?: get_bloginfo('name') . ' is a movie guide. We do not host or stream films.'); ?> <?php echo esc_html(defined('SF_DISCLOSURE') ? SF_DISCLOSURE : ''); ?></p>
    <div class="sft-footer__row">
      <p>© <?php echo esc_html(gmdate('Y') . ' ' . get_bloginfo('name')); ?></p>
      <button type="button" data-theme-toggle class="sft-toggle">Switch theme</button>
    </div>
  </div>
</footer>
<?php endif; ?>
<?php if (sft_ready() && is_singular('sf_movie')) echo sf_sticky_cta(sf_movie(get_queried_object_id())); // phpcs:ignore ?>
<?php if (sft_ready() && function_exists('sf_sticky_shop') && is_singular('sf_guide') && get_post_meta(get_queried_object_id(), '_sf_commerce', true)) echo sf_sticky_shop(); // phpcs:ignore ?>
<?php wp_footer(); ?>
</body>
</html>

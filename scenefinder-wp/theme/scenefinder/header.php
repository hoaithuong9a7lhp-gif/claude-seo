<?php if (!defined('ABSPATH')) exit; ?><!doctype html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo('charset'); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<?php wp_head(); ?>
</head>
<body <?php body_class(); ?>>
<?php wp_body_open(); ?>
<a href="#main" class="screen-reader-text sft-skip">Skip to content</a>
<?php if (!function_exists('elementor_theme_do_location') || !elementor_theme_do_location('header')) : ?>
<header class="sft-header">
  <div class="sft-wrap sft-header__in">
    <a href="<?php echo esc_url(home_url('/')); ?>" class="sft-logo" aria-label="<?php echo esc_attr(get_bloginfo('name')); ?> home">
      <?php if (has_custom_logo()) : echo wp_get_attachment_image(get_theme_mod('custom_logo'), 'medium', false, ['alt' => get_bloginfo('name')]); else : ?>
        <?php if (strcasecmp(trim(get_bloginfo('name')), 'SceneFinder') === 0) : $sft = get_template_directory_uri() . '/assets/'; ?>
          <img class="sft-logo__d" src="<?php echo esc_url($sft . 'logo-dark.svg'); ?>" alt="SceneFinder" width="147" height="32">
          <img class="sft-logo__l" src="<?php echo esc_url($sft . 'logo-light.svg'); ?>" alt="SceneFinder" width="147" height="32">
        <?php else : // another site name: brand icon plus the name as text ?>
          <img src="<?php echo esc_url(get_template_directory_uri() . '/assets/icon.svg'); ?>" alt="" width="26" height="26" style="border-radius:6px">
          <?php bloginfo('name'); ?>
        <?php endif; ?>
      <?php endif; ?>
    </a>
    <nav aria-label="Primary" class="sft-nav">
      <?php $menu = wp_nav_menu(['theme_location' => 'primary', 'container' => false, 'depth' => 1, 'fallback_cb' => '__return_empty_string', 'echo' => false]); echo $menu; // phpcs:ignore ?>
      <?php if (sft_ready()) : ?>
        <a href="<?php echo esc_url(sf_page_url('watchlist')); ?>">Watchlist<span data-watch-count class="sft-count" hidden></span></a>
        <a class="sft-nav__icon" href="<?php echo esc_url(sf_page_url('find')); ?>" aria-label="Find a movie by scene">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        </a>
      <?php endif; ?>
      <?php if ($menu) : ?>
        <details class="sft-burger"><summary aria-label="Menu"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></summary><?php echo $menu; // phpcs:ignore ?></details>
      <?php endif; ?>
    </nav>
  </div>
</header>
<?php endif; ?>
<main id="main" class="sft-main">

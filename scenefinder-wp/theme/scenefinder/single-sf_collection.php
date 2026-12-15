<?php
/** Collection page: introduction (main editor) + the ordered list of movies with the reason each is on it. */
if (!defined('ABSPATH')) exit;
get_header();
if (!sft_ready()) { sft_missing_plugin(); get_footer(); return; }
the_post();
$items = (array) (get_post_meta(get_the_ID(), '_sf_items', true) ?: []);
$slug = get_post_field('post_name');
$source = strpos($slug, 'movies-like-') === 0 ? substr($slug, 12) : '';
$src_movie = null;
if ($source) foreach (sf_catalogue() as $c) if (preg_replace('/-\d{4}$/', '', $c['slug']) === $source) $src_movie = $c;
?>
<article class="sft-wrap sft-narrow sft-pt">
  <?php echo sf_breadcrumb([['Home', home_url('/')], ['Collections', get_post_type_archive_link('sf_collection')], [get_the_title(), '']]); // phpcs:ignore ?>
  <h1 class="sft-title"><?php the_title(); ?></h1>
  <div class="sft-content sf-lead"><?php the_content(); ?></div>
  <?php if ($src_movie) : ?>
    <p class="sf-muted sf-small">Not seen it yet? Start with <a href="<?php echo esc_url($src_movie['url']); ?>" data-ev="internal_cta" data-label="collection-source"><?php echo esc_html("{$src_movie['title']} ({$src_movie['year']})"); ?></a> — scenes, cast and where to watch.</p>
  <?php endif; ?>
  <div class="sf-sec"><?php echo sf_movie_rows($items, true, 'collection'); // phpcs:ignore ?></div>
  <?php
  $guides = array_filter(sf_guides(), function ($g) use ($slug) { return strpos(get_post_field('post_content', $g['id']), $slug) !== false; });
  if ($guides) echo '<p class="sf-small sf-sec">Read the guide: ' . implode(', ', array_map(function ($g) { return '<a href="' . esc_url($g['url']) . '">' . esc_html($g['title']) . '</a>'; }, $guides)) . '</p>'; // phpcs:ignore
  ?>
</article>
<?php get_footer();

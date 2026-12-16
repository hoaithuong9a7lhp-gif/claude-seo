<?php
/**
 * Image system: poster, backdrop and scene image for every movie, always with a fallback.
 *
 * Order of sources: 1) an image chosen in the Media Library, 2) artwork bundled with the plugin,
 * 3) the genre illustration. Nothing is fetched from another site while a page loads. An outside image provider
 * can be plugged in with the filters `sf_poster_url` and `sf_backdrop_url` once you hold a licence that allows it
 * (TMDB, for example, requires a commercial agreement for sites that earn money); no provider is called by default.
 */
if (!defined('ABSPATH')) exit;

add_action('after_setup_theme', function () {
    add_image_size('sf-poster', 400, 600, true);
    add_image_size('sf-poster-sm', 240, 360, true);
    add_image_size('sf-backdrop', 1280, 720, true);
    add_image_size('sf-backdrop-sm', 640, 360, true);
}, 20);

/** Wide image for the top of a movie page and for scene cards. @return array{url:string, kind:string} */
function sf_backdrop($m) {
    $id = (int) get_post_meta($m['id'], '_sf_backdrop_id', true);
    if ($id && ($u = wp_get_attachment_image_url($id, 'sf-backdrop'))) return ['url' => $u, 'kind' => 'library'];
    $u = (string) apply_filters('sf_backdrop_url', '', $m);
    if ($u !== '' && strpos($u, 'https://') === 0) return ['url' => $u, 'kind' => 'provider'];
    // Bundled cover art: only its upper part (the picture, not the lettering at the foot) is ever shown, cropped or blurred by CSS.
    if (is_readable(SF_DIR . 'assets/posters/' . $m['slug'] . '.webp')) return ['url' => SF_URL . (is_readable(SF_DIR . 'assets/posters-sm/' . $m['slug'] . '.webp') ? 'assets/posters-sm/' : 'assets/posters/') . $m['slug'] . '.webp', 'kind' => 'bundled'];
    if (!empty($m['poster'])) return ['url' => $m['poster'], 'kind' => 'bundled'];
    return ['url' => SF_URL . 'assets/genres/' . sf_genre_art($m) . '.webp', 'kind' => 'genre'];
}

/** Image for one scene: its own picture when the editor chose one, else the movie's backdrop. */
function sf_scene_image($m, $s) {
    $id = (int) ($s['image'] ?? 0);
    if ($id && ($u = wp_get_attachment_image_url($id, 'sf-backdrop-sm'))) return $u;
    return sf_backdrop($m)['url'];
}

/** Responsive <img> for a poster kept in the Media Library (WordPress adds srcset, sizes and WebP/AVIF when the host makes them). */
function sf_poster_img($m, $eager = false) {
    $tid = (int) get_post_thumbnail_id($m['id']);
    if (!$tid) return '';
    return wp_get_attachment_image($tid, 'sf-poster', false, ['class' => 'sf-poster', 'alt' => "{$m['title']} ({$m['year']}) movie poster", 'loading' => $eager ? 'eager' : 'lazy', 'decoding' => 'async',
        'sizes' => '(max-width: 640px) 34vw, 200px'] + ($eager ? ['fetchpriority' => 'high'] : []));
}

// Movie editor: choose a backdrop from the Media Library.
add_action('add_meta_boxes', function () {
    add_meta_box('sf_movie_images', 'Backdrop image', function ($post) {
        $id = (int) get_post_meta($post->ID, '_sf_backdrop_id', true);
        $src = $id ? wp_get_attachment_image_url($id, 'medium') : '';
        echo '<p class="description">Wide picture behind the title (1280&times;720 or larger). Only use images you are licensed to use. Empty: the bundled artwork or the genre illustration is shown.</p>'
            . '<p><img id="sf-bd-prev" src="' . esc_url($src) . '" style="max-width:100%;height:auto;' . ($src ? '' : 'display:none') . '" alt=""></p>'
            . '<input type="hidden" name="sf_backdrop_id" id="sf-bd-id" value="' . ($id ?: '') . '"><button type="button" class="button" id="sf-bd-pick">Choose image</button> <button type="button" class="button-link" id="sf-bd-clear">Remove</button>';
        ?><script>jQuery(function($){var f;$('#sf-bd-pick').on('click',function(){f=f||wp.media({title:'Backdrop image',library:{type:'image'},multiple:false});f.off('select').on('select',function(){var a=f.state().get('selection').first().toJSON();$('#sf-bd-id').val(a.id);$('#sf-bd-prev').attr('src',(a.sizes&&a.sizes.medium?a.sizes.medium.url:a.url)).show();});f.open();});$('#sf-bd-clear').on('click',function(){$('#sf-bd-id').val('');$('#sf-bd-prev').hide();});});</script><?php
    }, 'sf_movie', 'side');
});
add_action('admin_enqueue_scripts', function ($hook) { if (in_array($hook, ['post.php', 'post-new.php'], true) && get_post_type() === 'sf_movie') wp_enqueue_media(); });
add_action('save_post_sf_movie', function ($id) {
    if (!isset($_POST['sf_nonce'], $_POST['sf_backdrop_id']) || !wp_verify_nonce(sanitize_key($_POST['sf_nonce']), 'sf_save') || !current_user_can('edit_post', $id)) return;
    $a = absint($_POST['sf_backdrop_id']);
    if ($a && wp_attachment_is_image($a)) update_post_meta($id, '_sf_backdrop_id', $a); else delete_post_meta($id, '_sf_backdrop_id');
    if (isset($_POST['sf_reviewed_field'])) { if (!empty($_POST['sf_reviewed']) && sf_review_ready($id)) update_post_meta($id, '_sf_reviewed', '1'); else delete_post_meta($id, '_sf_reviewed'); delete_transient('sf_content_stats'); }
}, 25);

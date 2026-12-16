<?php
/**
 * Search index for the whole catalogue (built for 100,000+ movies).
 *
 * One small table maps a word to the movies whose title, cast or director contains it. A search reads a few
 * indexed rows instead of scanning every post, nothing is loaded into the browser, and no outside service is needed.
 * Misspelled words are corrected against the words that actually exist in the index (edit distance), never guessed freely.
 */
if (!defined('ABSPATH')) exit;

const SF_IDX_VERSION = '1';
function sf_idx_table() { global $wpdb; return $wpdb->prefix . 'sf_idx'; }

function sf_idx_install() {
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    dbDelta('CREATE TABLE ' . sf_idx_table() . " (
        term varchar(32) NOT NULL,
        post_id bigint(20) unsigned NOT NULL,
        w tinyint(3) unsigned NOT NULL DEFAULT 1,
        PRIMARY KEY  (term, post_id),
        KEY post_id (post_id)
    ) " . $wpdb->get_charset_collate() . ';');
    update_option('sf_idx_version', SF_IDX_VERSION);
    update_option('sf_idx_next', 0, false); // the background job fills the table from the first movie
}
add_action('plugins_loaded', function () { if (get_option('sf_idx_version') !== SF_IDX_VERSION) sf_idx_install(); }, 20);

/** Words of a movie with their weight: title 5, cast 3, director 2. */
function sf_idx_terms($id) {
    $terms = [];
    $add = function ($text, $w) use (&$terms) { foreach (sf_tokenize($text) as $t) { $t = substr($t, 0, 32); $terms[$t] = max($terms[$t] ?? 0, $w); } };
    $add(get_post_field('post_title', $id), 5);
    foreach (array_slice((array) (get_post_meta($id, '_sf_cast', true) ?: []), 0, 10) as $c) { $add($c['name'] ?? '', 3); $add($c['character'] ?? '', 2); }
    $add((string) get_post_meta($id, '_sf_director', true), 2);
    return $terms;
}

function sf_idx_post($id) {
    global $wpdb; $t = sf_idx_table(); $id = (int) $id;
    $wpdb->delete($t, ['post_id' => $id]);
    if (get_post_type($id) !== 'sf_movie' || get_post_status($id) !== 'publish') return;
    $terms = sf_idx_terms($id);
    if (!$terms) return;
    $vals = []; $args = [];
    foreach ($terms as $term => $w) { $vals[] = '(%s,%d,%d)'; array_push($args, $term, $id, $w); }
    $wpdb->query($wpdb->prepare("INSERT INTO $t (term, post_id, w) VALUES " . implode(',', $vals), $args)); // phpcs:ignore
}
add_action('save_post_sf_movie', function ($id) { if (!wp_is_post_revision($id) && !(defined('SF_BULK_IMPORT') && SF_BULK_IMPORT)) sf_idx_post($id); }, 30);
add_action('before_delete_post', function ($id) { global $wpdb; if (get_post_type($id) === 'sf_movie') $wpdb->delete(sf_idx_table(), ['post_id' => (int) $id]); });

/** Index the next batch of movies. Returns how many were done; 0 means the index is complete. */
function sf_idx_step($n = 400) {
    global $wpdb;
    $from = (int) get_option('sf_idx_next', 0);
    if ($from < 0) return 0;
    $ids = $wpdb->get_col($wpdb->prepare("SELECT ID FROM {$wpdb->posts} WHERE post_type = 'sf_movie' AND post_status = 'publish' AND ID > %d ORDER BY ID ASC LIMIT %d", $from, $n));
    if (!$ids) { update_option('sf_idx_next', -1, false); return 0; }
    update_meta_cache('post', $ids);
    foreach ($ids as $id) sf_idx_post($id);
    update_option('sf_idx_next', (int) end($ids), false);
    return count($ids);
}
function sf_idx_ready() { return (int) get_option('sf_idx_next', 0) === -1; }
function sf_idx_restart() { update_option('sf_idx_next', 0, false); if (!wp_next_scheduled('sf_idx_cron')) wp_schedule_single_event(time() + 5, 'sf_idx_cron'); }

// Background build: a short job that re-schedules itself until every movie is indexed. Safe to interrupt.
add_action('sf_idx_cron', function () {
    @set_time_limit(60);
    $t = microtime(true);
    while (microtime(true) - $t < 15 && sf_idx_step(300)) ;
    if (!sf_idx_ready() && !wp_next_scheduled('sf_idx_cron')) wp_schedule_single_event(time() + 30, 'sf_idx_cron');
});
add_action('init', function () { if (!sf_idx_ready() && !wp_next_scheduled('sf_idx_cron')) wp_schedule_single_event(time() + 10, 'sf_idx_cron'); });
add_action('wp_ajax_sf_idx', function () {
    check_ajax_referer('sf_idx'); if (!current_user_can('manage_options')) wp_send_json_error('forbidden', 403);
    if (!empty($_POST['restart'])) update_option('sf_idx_next', 0, false);
    $done = sf_idx_step(300);
    global $wpdb;
    wp_send_json_success(['done' => $done, 'ready' => sf_idx_ready(), 'indexed' => (int) $wpdb->get_var('SELECT COUNT(DISTINCT post_id) FROM ' . sf_idx_table())]);
});

function sf_idx_has($term) { global $wpdb; return sf_idx_ready() && (bool) $wpdb->get_var($wpdb->prepare('SELECT 1 FROM ' . sf_idx_table() . ' WHERE term = %s LIMIT 1', substr($term, 0, 32))); }

/** Closest existing index word for a word that matches nothing. One typo for short words, two for long ones. */
function sf_idx_fix($tok) {
    global $wpdb; $len = strlen($tok);
    if ($len < 4 || ctype_digit($tok)) return '';
    $cands = $wpdb->get_col($wpdb->prepare('SELECT DISTINCT term FROM ' . sf_idx_table() . ' WHERE term LIKE %s AND CHAR_LENGTH(term) BETWEEN %d AND %d LIMIT 600', $wpdb->esc_like(substr($tok, 0, 2)) . '%', $len - 1, $len + 1));
    $best = ''; $bd = $len >= 8 ? 3 : 2;
    foreach ($cands as $c) { $d = sf_typo_distance($tok, $c); if ($d < $bd) { $bd = $d; $best = $c; } }
    return $best;
}

/**
 * Movies matching the words of $q, best first.
 * @return array{ids:int[], fixed:array<string,string>, words:array<int,string[]>}
 */
function sf_idx_search($q, $limit = 8, $exclude = []) {
    global $wpdb; $t = sf_idx_table();
    $out = ['ids' => [], 'fixed' => [], 'words' => []];
    $toks = array_values(array_unique(sf_tokenize($q))); $year = 0;
    // A year in the query ("the wrestler 2008") picks between films of the same name; it is not a search word.
    foreach ($toks as $i => $yt) if (count($toks) > 1 && preg_match('/^(19|20)\d\d$/', $yt)) { $year = (int) $yt; unset($toks[$i]); }
    $toks = array_slice(array_values($toks), 0, 6);
    if (!$toks) return $out;
    $groups = []; // query word => index terms that stand for it
    foreach ($toks as $i => $tok) {
        $tok = substr($tok, 0, 32);
        $terms = $wpdb->get_col($wpdb->prepare("SELECT term FROM $t WHERE term = %s LIMIT 1", $tok));
        // The last word may still be being typed: accept words that start with it.
        $last = $i === count($toks) - 1;
        if (($last && strlen($tok) >= 2) || (!$terms && strlen($tok) >= 3)) $terms = array_unique(array_merge($terms, $wpdb->get_col($wpdb->prepare("SELECT DISTINCT term FROM $t WHERE term LIKE %s ORDER BY CHAR_LENGTH(term) ASC LIMIT 25", $wpdb->esc_like($tok) . '%'))));
        if (!$terms && ($fix = sf_idx_fix($tok))) { $terms = [$fix]; $out['fixed'][$tok] = $fix; }
        if ($terms) $groups[$tok] = $terms;
    }
    if (!$groups) return $out;
    $all = array_values(array_unique(array_merge(...array_values($groups))));
    $in = implode(',', array_fill(0, count($all), '%s'));
    $rows = $wpdb->get_results($wpdb->prepare("SELECT post_id, term, w FROM $t WHERE term IN ($in) LIMIT 4000", $all)); // phpcs:ignore
    $term_group = []; foreach ($groups as $g => $ts) foreach ($ts as $x) $term_group[$x][] = $g;
    $score = []; $hit = [];
    foreach ($rows as $r) foreach ($term_group[$r->term] ?? [] as $g) { $hit[$r->post_id][$g] = max($hit[$r->post_id][$g] ?? 0, (int) $r->w); }
    $need = count($groups);
    foreach ($hit as $pid => $gs) {
        if (in_array((int) $pid, $exclude, true)) continue;
        // Every word of a short query must match; a long query may miss one word.
        if (count($gs) < max(1, $need - ($need >= 4 ? 1 : 0))) continue;
        $score[$pid] = count($gs) * 10 + array_sum($gs);
    }
    if (!$score) return $out;
    arsort($score);
    $top = array_slice(array_keys($score), 0, 60, true);
    if ($year) foreach ($top as $pid) if ((int) get_post_meta($pid, '_sf_year', true) === $year) $score[$pid] += 50;
    // Among equal scores the better-known film comes first (rank 1 = most notable in the catalogue).
    update_meta_cache('post', $top);
    usort($top, function ($a, $b) use ($score) { return $score[$b] <=> $score[$a] ?: ((int) get_post_meta($a, '_sf_rank', true) ?: 999999) <=> ((int) get_post_meta($b, '_sf_rank', true) ?: 999999); });
    $out['ids'] = array_map('intval', array_slice($top, 0, $limit));
    // Words as they matched (after typo correction), in the order they were typed.
    foreach ($out['ids'] as $pid) { $out['words'][$pid] = []; foreach ($toks as $qt) if (isset($hit[$pid][substr($qt, 0, 32)])) $out['words'][$pid][] = $out['fixed'][$qt] ?? $qt; }
    return $out;
}

/** Why a title result matched, in plain words. */
function sf_match_reason($m, $words) {
    $title = ' ' . implode(' ', sf_tokenize($m['title'])) . ' '; $cast = [];
    $in_title = array_filter($words, function ($w) use ($title) { return strpos($title, ' ' . $w) !== false; });
    foreach ($m['cast'] as $c) foreach (array_diff($words, $in_title) as $w) if (stripos(remove_accents($c['name']), $w) !== false) $cast[$c['name']] = 1;
    $bits = [];
    if ($in_title) $bits[] = 'title contains “' . implode(' ', $in_title) . '”';
    if ($cast) $bits[] = 'with ' . implode(', ', array_slice(array_keys($cast), 0, 2));
    if (!$bits && $m['director']) foreach ($words as $w) if (stripos($m['director'], $w) !== false) { $bits[] = 'directed by ' . $m['director']; break; }
    return $bits ? 'Matched: ' . implode('; ', $bits) : '';
}

// Suggestions while typing. Public and read-only; answers are short and cacheable.
add_action('rest_api_init', function () {
    register_rest_route('sf/v1', '/suggest', ['methods' => 'GET', 'permission_callback' => '__return_true', 'args' => ['q' => ['type' => 'string', 'required' => true]], 'callback' => function (WP_REST_Request $req) {
        $q = trim(mb_substr(sanitize_text_field((string) $req->get_param('q')), 0, 60));
        $items = [];
        if (mb_strlen($q) >= 2) {
            $seen = [];
            foreach (sf_find($q, 3) as $h) {
                if ($h['confidence'] === 'weak') continue;
                $m = $h['movie']; $seen[] = $m['id'];
                $items[] = ['t' => $m['title'], 'y' => $m['year'], 'u' => $m['url'] . ($h['scene'] ? '#' . $h['scene']['slug'] : ''), 's' => $h['scene'] ? $h['scene']['title'] : ''];
            }
            foreach (sf_idx_search($q, 6 - count($items), $seen)['ids'] as $id) if ($m = sf_movie($id)) $items[] = ['t' => $m['title'], 'y' => $m['year'], 'u' => $m['url'], 's' => ''];
        }
        $r = new WP_REST_Response(['q' => $q, 'items' => $items]);
        $r->header('Cache-Control', 'public, max-age=300');
        return $r;
    }]);
});

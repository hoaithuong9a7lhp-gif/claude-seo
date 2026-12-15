<?php
/**
 * Affiliate link rules (Amazon Associates):
 *  - Links go DIRECTLY to amazon.* with the tag visible in the URL. No redirects, no cloaking, no auto-open.
 *  - A tag is only ever appended to amazon.* hosts.
 *  - Every tagged link is rel="sponsored nofollow noopener" and labelled "(paid link)".
 *  - No prices, and a search link is never presented as proof that a film is available.
 */
if (!defined('ABSPATH')) exit;

function sf_valid_tag($tag) { return is_string($tag) && (bool) preg_match('/^[a-z0-9][a-z0-9-]{1,60}-2\d$/i', $tag); }

function sf_with_tag($url, $tag) {
    if (!sf_valid_tag($tag)) return $url;
    $host = (string) wp_parse_url($url, PHP_URL_HOST);
    if (!preg_match('/(^|\.)amazon\.(com|co\.uk|ca|com\.au)$/', $host)) return $url;
    return add_query_arg('tag', rawurlencode($tag), remove_query_arg('tag', $url));
}

function sf_search_url($template, $title, $year = 0) {
    return str_replace('{q}', str_replace('%20', '+', rawurlencode($year ? "$title $year" : $title)), $template);
}

function sf_default_tag() {
    $t = trim((string) get_option('sf_amazon_tag', ''));
    return sf_valid_tag($t) ? $t : '';
}

/** Optional one-tag-per-Facebook-page map: utm_campaign => tracking ID. Tags are public in every link, so exposing the map is fine. */
function sf_campaign_tags() {
    $out = [];
    foreach (preg_split('/\R/', (string) get_option('sf_campaign_tags', '')) as $line) {
        $p = array_map('trim', explode('=', $line, 2));
        if (count($p) === 2 && preg_match('/^[\w-]{1,64}$/', $p[0]) && sf_valid_tag($p[1])) $out[$p[0]] = $p[1];
    }
    return $out;
}

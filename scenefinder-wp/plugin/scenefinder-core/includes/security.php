<?php
/**
 * Site hardening that needs no setup. One switch (SceneFinder > settings > Security), on by default.
 * It closes the usual ways a WordPress site is probed: XML-RPC, user-name listing, the file editor
 * in wp-admin, and missing browser security headers. It does not replace updates, backups or a strong password.
 */
if (!defined('ABSPATH')) exit;

function sf_harden_on() { return (bool) apply_filters('sf_harden', (int) get_option('sf_harden', 1) === 1); }

// The theme and plugin code editors in wp-admin: a stolen admin login could otherwise rewrite PHP files from the browser.
add_action('plugins_loaded', function () { if (sf_harden_on() && !defined('DISALLOW_FILE_EDIT')) define('DISALLOW_FILE_EDIT', true); }, 1);

add_action('init', function () {
    if (!sf_harden_on()) return;
    if (defined('XMLRPC_REQUEST') && XMLRPC_REQUEST) { status_header(403); nocache_headers(); exit('XML-RPC is switched off on this site.'); }
    // XML-RPC is the classic door for password guessing and pingback abuse; this site does not use it.
    add_filter('xmlrpc_enabled', '__return_false');
    add_filter('xmlrpc_methods', '__return_empty_array');
    add_filter('wp_headers', function ($h) { unset($h['X-Pingback']); return $h; });
    add_filter('pings_open', '__return_false', 99);
    remove_action('wp_head', 'rsd_link');
    remove_action('wp_head', 'wlwmanifest_link');
    remove_action('wp_head', 'wp_generator');
    add_filter('the_generator', '__return_empty_string');
    // Login form: do not say whether the user name or the password was the wrong part.
    add_filter('login_errors', function () { return 'The user name or password is not correct.'; });
}, 1);

// Signed-out visitors cannot list user names through the REST API...
add_filter('rest_endpoints', function ($e) {
    if (!sf_harden_on() || is_user_logged_in()) return $e;
    foreach (array_keys($e) as $route) if (strpos($route, '/wp/v2/users') === 0) unset($e[$route]);
    return $e;
});
// ...through ?author=1, or through the users sitemap.
add_action('template_redirect', function () {
    if (!sf_harden_on()) return;
    if (is_author() || isset($_GET['author'])) { wp_safe_redirect(home_url('/'), 301); exit; }
}, 1);
add_filter('wp_sitemaps_add_provider', function ($provider, $name) { return sf_harden_on() && $name === 'users' ? false : $provider; }, 10, 2);

// Browser security headers on every page, including wp-admin and the REST API.
function sf_security_headers() {
    if (!sf_harden_on() || headers_sent()) return;
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()');
    if (is_ssl()) header('Strict-Transport-Security: max-age=15552000');
}
add_action('send_headers', 'sf_security_headers');
add_action('admin_init', 'sf_security_headers');
add_action('login_init', 'sf_security_headers');
add_filter('rest_post_dispatch', function ($r) { if (sf_harden_on() && $r instanceof WP_REST_Response) $r->header('X-Content-Type-Options', 'nosniff'); return $r; });

/** Checks shown on Sites > This site. Each one names a risk that code inside a plugin cannot remove by itself. */
function sf_security_checks() {
    $c = [];
    $add = function ($status, $label, $detail = '', $fix = '') use (&$c) { $c[] = ['group' => 'Security', 'status' => $status, 'label' => $label, 'detail' => $detail, 'fix' => $fix]; };
    $add(sf_harden_on() ? 'ok' : 'warn', 'Built-in hardening is on', sf_harden_on() ? '' : 'XML-RPC, user listing and the file editor are open again.', admin_url('admin.php?page=scenefinder'));
    $admins = get_users(['role' => 'administrator', 'fields' => ['user_login'], 'number' => 20]);
    $weak = array_filter($admins, function ($u) { return in_array(strtolower($u->user_login), ['admin', 'administrator', 'root', 'test'], true); });
    $add($weak ? 'warn' : 'ok', 'No administrator uses an obvious user name', $weak ? 'An account named "admin" is the first thing password-guessing tools try. Create a new administrator and delete it.' : '', admin_url('users.php?role=administrator'));
    if (count($admins) > 3) $add('warn', count($admins) . ' administrator accounts', 'Every extra administrator is one more password that can leak. Give writers the Editor role.', admin_url('users.php?role=administrator'));
    $up = get_site_transient('update_core'); $core = is_object($up) && !empty($up->updates) && ($up->updates[0]->response ?? '') === 'upgrade';
    $pl = get_site_transient('update_plugins'); $np = is_object($pl) && !empty($pl->response) ? count($pl->response) : 0;
    $add($core || $np ? 'warn' : 'ok', 'WordPress and plugins are up to date', $core || $np ? trim(($core ? 'WordPress has an update. ' : '') . ($np ? $np . ' plugin update(s) waiting. ' : '')) . 'Most hacked sites were running an old plugin.' : '', admin_url('update-core.php'));
    if (defined('WP_DEBUG_DISPLAY') && WP_DEBUG_DISPLAY && defined('WP_DEBUG') && WP_DEBUG) $add('warn', 'Error messages are shown to visitors', 'WP_DEBUG is on in wp-config.php. Errors reveal file paths.');
    if (get_option('users_can_register')) $add('warn', 'Anyone can register an account', 'This site needs no visitor accounts. Turn it off under Settings > General.', admin_url('options-general.php'));
    $cap = (array) get_option('sf_ev_cap', []);
    if (($cap['d'] ?? '') === gmdate('Y-m-d') && ($cap['n'] ?? 0) >= sf_event_row_cap()) $add('warn', 'Click counter limit reached today', 'More new counter rows than a real audience makes. Someone may be flooding the counter; new rows are refused until tomorrow, existing ones still count.');
    return $c;
}

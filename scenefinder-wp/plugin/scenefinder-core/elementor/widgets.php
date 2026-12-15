<?php
/**
 * Elementor widgets. Each one wraps a block from includes/render.php, so what you drag onto the
 * canvas is exactly what the theme and the shortcodes output. Every widget shares the same
 * Style tab (accent, text, card and border colours), implemented as CSS variables on the widget.
 */
if (!defined('ABSPATH')) exit;

use Elementor\Controls_Manager;

abstract class SF_Widget extends \Elementor\Widget_Base {
    public function get_categories() { return ['scenefinder']; }
    public function get_keywords() { return ['scenefinder', 'movie', 'scene']; }
    public function get_style_depends() { return ['scenefinder']; }
    public function get_script_depends() { return ['scenefinder']; }
    protected function content_controls() {}
    protected function output($s) { return ''; }
    /** Widgets that show one movie get a "which movie" control; empty = the movie page being viewed. */
    protected function movie_control() {
        $this->add_control('movie', ['label' => 'Movie', 'type' => Controls_Manager::TEXT, 'placeholder' => 'white-chicks-2004', 'description' => 'Leave empty to use the movie page being viewed. Otherwise type the movie slug (the last part of its URL).']);
    }
    protected function register_controls() {
        $this->start_controls_section('sf_content', ['label' => 'Content']);
        $this->content_controls();
        $this->end_controls_section();
        $this->start_controls_section('sf_style', ['label' => 'Colours', 'tab' => Controls_Manager::TAB_STYLE]);
        foreach (['accent' => 'Accent (buttons, links)', 'accent-ink' => 'Text on accent', 'text' => 'Text', 'muted' => 'Secondary text', 'surface' => 'Card background', 'border' => 'Card border'] as $var => $label) {
            $this->add_control('sf_c_' . str_replace('-', '_', $var), ['label' => $label, 'type' => Controls_Manager::COLOR, 'selectors' => ['{{WRAPPER}}' => "--$var: {{VALUE}};"]]);
        }
        $this->add_control('sf_radius', ['label' => 'Corner radius', 'type' => Controls_Manager::SLIDER, 'range' => ['px' => ['min' => 0, 'max' => 32]], 'selectors' => ['{{WRAPPER}}' => '--sf-radius: {{SIZE}}px;']]);
        $this->end_controls_section();
    }
    protected function render() {
        $html = $this->output($this->get_settings_for_display());
        echo $html !== '' ? $html : (sf_is_builder_preview() ? '<p class="sf-note">' . esc_html($this->get_title()) . ': nothing to show here yet.</p>' : ''); // phpcs:ignore WordPress.Security.EscapeOutput -- blocks escape their own output
    }
}

class SF_W_Finder extends SF_Widget {
    public function get_name() { return 'sf-finder'; }
    public function get_title() { return 'Scene finder'; }
    public function get_icon() { return 'eicon-search'; }
    protected function content_controls() {
        $this->add_control('placeholder', ['label' => 'Placeholder', 'type' => Controls_Manager::TEXT, 'default' => 'e.g. guy sings in the car on a date']);
        $this->add_control('button', ['label' => 'Button text', 'type' => Controls_Manager::TEXT, 'default' => 'Find it']);
        $this->add_control('examples', ['label' => 'Example searches', 'type' => Controls_Manager::TEXTAREA, 'rows' => 6, 'description' => 'One per line. Shown as tappable chips under the box.']);
        $this->add_control('target', ['label' => 'Show results', 'type' => Controls_Manager::SELECT, 'default' => 'self', 'options' => ['self' => 'On this page', 'find' => 'On the Find page']]);
        $this->add_control('limit', ['label' => 'Maximum results', 'type' => Controls_Manager::NUMBER, 'default' => 6, 'min' => 1, 'max' => 12]);
    }
    protected function output($s) { return sf_finder($s); }
}

class SF_W_Movie_Grid extends SF_Widget {
    public function get_name() { return 'sf-movie-grid'; }
    public function get_title() { return 'Movie grid'; }
    public function get_icon() { return 'eicon-gallery-grid'; }
    protected function content_controls() {
        $moods = [];
        $terms = get_terms(['taxonomy' => 'sf_mood', 'hide_empty' => false]);
        if (!is_wp_error($terms)) foreach ($terms as $t) $moods[$t->slug] = $t->name;
        $this->add_control('source', ['label' => 'Show', 'type' => Controls_Manager::SELECT, 'default' => 'featured', 'options' => ['featured' => 'Featured movies', 'all' => 'All movies (A–Z)', 'mood' => 'One mood', 'slugs' => 'Hand-picked']]);
        $this->add_control('mood', ['label' => 'Mood', 'type' => Controls_Manager::SELECT, 'options' => $moods, 'condition' => ['source' => 'mood']]);
        $this->add_control('slugs', ['label' => 'Movie slugs', 'type' => Controls_Manager::TEXTAREA, 'placeholder' => 'white-chicks-2004, step-brothers-2008', 'condition' => ['source' => 'slugs']]);
        $this->add_control('layout', ['label' => 'Layout', 'type' => Controls_Manager::SELECT, 'default' => 'grid', 'options' => ['grid' => 'Grid', 'row' => 'Swipeable row']]);
        $this->add_control('title', ['label' => 'Row heading', 'type' => Controls_Manager::TEXT, 'description' => 'Empty = the mood name. A "See all" link is added automatically.', 'condition' => ['layout' => 'row']]);
        $this->add_control('count', ['label' => 'How many', 'type' => Controls_Manager::NUMBER, 'default' => 12, 'min' => 1, 'max' => 200]);
        $this->add_control('columns', ['label' => 'Columns on desktop', 'type' => Controls_Manager::NUMBER, 'default' => 6, 'min' => 2, 'max' => 8, 'condition' => ['layout' => 'grid']]);
    }
    protected function output($s) { return do_shortcode(sprintf('[sf_movie_grid source="%s" mood="%s" slugs="%s" count="%d" columns="%d" layout="%s" title="%s"]', esc_attr($s['source']), esc_attr($s['mood'] ?? ''), esc_attr($s['slugs'] ?? ''), $s['count'], $s['columns'] ?: 6, esc_attr($s['layout'] ?? 'grid'), esc_attr($s['title'] ?? ''))); }
}

class SF_W_Featured_Scenes extends SF_Widget {
    public function get_name() { return 'sf-featured-scenes'; }
    public function get_title() { return 'Featured scenes'; }
    public function get_icon() { return 'eicon-posts-grid'; }
    protected function content_controls() {
        $this->add_control('layout', ['label' => 'Layout', 'type' => Controls_Manager::SELECT, 'default' => 'row', 'options' => ['row' => 'Swipeable row', 'cards' => 'Card grid']]);
        $this->add_control('count', ['label' => 'How many', 'type' => Controls_Manager::NUMBER, 'default' => 6, 'min' => 1, 'max' => 24]);
    }
    protected function output($s) { return sf_featured_scenes($s); }
}

class SF_W_Scene_Links extends SF_Widget {
    public function get_name() { return 'sf-scene-links'; }
    public function get_title() { return 'Scene link list'; }
    public function get_icon() { return 'eicon-bullet-list'; }
    protected function content_controls() { $this->add_control('count', ['label' => 'How many', 'type' => Controls_Manager::NUMBER, 'default' => 40, 'min' => 1, 'max' => 200, 'description' => 'One spoiler-free scene per movie, linking straight to that scene.']); }
    protected function output($s) { return sf_scene_links($s); }
}

class SF_W_Moods extends SF_Widget {
    public function get_name() { return 'sf-moods'; }
    public function get_title() { return 'Mood list'; }
    public function get_icon() { return 'eicon-tags'; }
    protected function content_controls() { $this->add_control('style', ['label' => 'Style', 'type' => Controls_Manager::SELECT, 'default' => 'chips', 'options' => ['chips' => 'Chips', 'cards' => 'Cards with description']]); }
    protected function output($s) { return sf_mood_chips($s); }
}

class SF_W_Collections extends SF_Widget {
    public function get_name() { return 'sf-collections'; }
    public function get_title() { return 'Collection cards'; }
    public function get_icon() { return 'eicon-archive-posts'; }
    protected function content_controls() {
        $this->add_control('show', ['label' => 'Show', 'type' => Controls_Manager::SELECT, 'default' => 'curated', 'options' => ['curated' => 'Themed lists', 'like' => '"Movies like…" lists', 'all' => 'All collections']]);
        $this->add_control('slugs', ['label' => 'Or hand-pick (slugs)', 'type' => Controls_Manager::TEXT, 'placeholder' => 'buddy-cop-comedies, movies-like-white-chicks']);
    }
    protected function output($s) { return sf_collection_cards($s); }
}

class SF_W_Guides extends SF_Widget {
    public function get_name() { return 'sf-guides'; }
    public function get_title() { return 'Guide cards'; }
    public function get_icon() { return 'eicon-document-file'; }
    protected function content_controls() { $this->add_control('note', ['type' => Controls_Manager::RAW_HTML, 'raw' => 'Lists every published guide.']); }
    protected function output($s) { return sf_guide_cards($s); }
}

class SF_W_Watchlist extends SF_Widget {
    public function get_name() { return 'sf-watchlist'; }
    public function get_title() { return 'Watchlist'; }
    public function get_icon() { return 'eicon-favorite'; }
    protected function content_controls() { $this->add_control('note', ['type' => Controls_Manager::RAW_HTML, 'raw' => 'Shows the movies a visitor saved on their own device. No account, nothing stored on the server.']); }
    protected function output($s) { return sf_watchlist(); }
}

class SF_W_Disclosure extends SF_Widget {
    public function get_name() { return 'sf-disclosure'; }
    public function get_title() { return 'Affiliate disclosure'; }
    public function get_icon() { return 'eicon-info-circle-o'; }
    protected function content_controls() { $this->add_control('note', ['type' => Controls_Manager::RAW_HTML, 'raw' => 'The Amazon Associates disclosure line. The wording is required by the programme and is not editable here.']); }
    protected function output($s) { return sf_disclosure(); }
}

class SF_W_Poster_Wall extends SF_Widget {
    public function get_name() { return 'sf-poster-wall'; }
    public function get_title() { return 'Hero poster wall'; }
    public function get_icon() { return 'eicon-background'; }
    protected function content_controls() { $this->add_control('note', ['type' => Controls_Manager::RAW_HTML, 'raw' => 'A faded wall of posters behind a hero section. Put it in the same container as your headline; it sits behind the other widgets.']); }
    protected function output($s) { return sf_poster_wall(); }
}

class SF_W_Movie_Header extends SF_Widget {
    public function get_name() { return 'sf-movie-header'; }
    public function get_title() { return 'Movie: title & poster'; }
    public function get_icon() { return 'eicon-post-title'; }
    protected function content_controls() { $this->movie_control(); }
    protected function output($s) { return sf_movie_header(sf_context_movie($s['movie'])); }
}

class SF_W_Where_To_Watch extends SF_Widget {
    public function get_name() { return 'sf-where-to-watch'; }
    public function get_title() { return 'Movie: where to watch'; }
    public function get_icon() { return 'eicon-play'; }
    protected function content_controls() {
        $this->movie_control();
        // Both options are honest about what the link does: neither claims the film is available.
        $this->add_control('cta', ['label' => 'Prime Video button text', 'type' => Controls_Manager::SELECT, 'default' => 'Check availability on Prime Video', 'options' => ['Check availability on Prime Video' => 'Check availability on Prime Video', 'Search Prime Video for this movie' => 'Search Prime Video for this movie']]);
    }
    protected function output($s) { return sf_where_to_watch(sf_context_movie($s['movie']), ['cta' => $s['cta']]); }
}

class SF_W_Scenes extends SF_Widget {
    public function get_name() { return 'sf-scenes'; }
    public function get_title() { return 'Movie: scenes explained'; }
    public function get_icon() { return 'eicon-accordion'; }
    protected function content_controls() {
        $this->movie_control();
        $this->add_control('open', ['label' => 'Scenes open by default', 'type' => Controls_Manager::NUMBER, 'default' => 3, 'min' => 0, 'max' => 20]);
    }
    protected function output($s) { return sf_scenes(sf_context_movie($s['movie']), ['open' => $s['open']]); }
}

class SF_W_Movie_About extends SF_Widget {
    public function get_name() { return 'sf-movie-about'; }
    public function get_title() { return 'Movie: about, worth watching, cast'; }
    public function get_icon() { return 'eicon-text'; }
    protected function content_controls() { $this->movie_control(); }
    protected function output($s) { return sf_movie_about(sf_context_movie($s['movie'])); }
}

class SF_W_Similar extends SF_Widget {
    public function get_name() { return 'sf-similar'; }
    public function get_title() { return 'Movie: similar movies'; }
    public function get_icon() { return 'eicon-related'; }
    protected function content_controls() {
        $this->movie_control();
        $this->add_control('count', ['label' => 'How many', 'type' => Controls_Manager::NUMBER, 'default' => 6, 'min' => 3, 'max' => 12]);
    }
    protected function output($s) { return sf_movie_similar(sf_context_movie($s['movie']), ['count' => $s['count']]); }
}

class SF_W_Save_Cta extends SF_Widget {
    public function get_name() { return 'sf-save-cta'; }
    public function get_title() { return 'Movie: save to watchlist'; }
    public function get_icon() { return 'eicon-heart-o'; }
    protected function content_controls() { $this->movie_control(); }
    protected function output($s) { return sf_save_cta(sf_context_movie($s['movie'])); }
}

class SF_W_Movie_Products extends SF_Widget {
    public function get_name() { return 'sf-movie-products'; }
    public function get_title() { return 'Movie: products for fans'; }
    public function get_icon() { return 'eicon-products'; }
    protected function content_controls() { $this->movie_control(); }
    protected function output($s) { return sf_movie_products(sf_context_movie($s['movie'])); }
}

class SF_W_Movie_Night extends SF_Widget {
    public function get_name() { return 'sf-movie-night'; }
    public function get_title() { return 'Make It a Movie Night'; }
    public function get_icon() { return 'eicon-cart-medium'; }
    protected function content_controls() {
        $this->add_control('title', ['label' => 'Heading', 'type' => Controls_Manager::TEXT, 'default' => 'Make It a Movie Night']);
        $this->add_control('subtitle', ['label' => 'Subtitle', 'type' => Controls_Manager::TEXT, 'default' => 'Everything you need for the perfect night in.']);
        $this->add_control('cats', ['label' => 'Categories', 'type' => Controls_Manager::TEXT, 'placeholder' => 'popcorn,snacks,soundbars', 'description' => 'Leave empty for all nine. Keys: ' . implode(', ', sf_night_cats())]);
    }
    protected function output($s) { return sf_movie_night(['title' => $s['title'], 'subtitle' => $s['subtitle'], 'cats' => $s['cats']]); }
}

class SF_W_Prime extends SF_Widget {
    public function get_name() { return 'sf-prime'; }
    public function get_title() { return 'Amazon Prime module'; }
    public function get_icon() { return 'eicon-call-to-action'; }
    protected function output($s) { return sf_prime_module(); }
}

class SF_W_Explore extends SF_Widget {
    public function get_name() { return 'sf-explore'; }
    public function get_title() { return 'Find your next movie (links)'; }
    public function get_icon() { return 'eicon-navigation-horizontal'; }
    protected function output($s) { return sf_explore(sf_context_movie()); }
}

class SF_W_Quiz extends SF_Widget {
    public function get_name() { return 'sf-quiz'; }
    public function get_title() { return 'Guess the movie quiz'; }
    public function get_icon() { return 'eicon-help-o'; }
    protected function content_controls() { $this->add_control('count', ['label' => 'Rounds', 'type' => Controls_Manager::NUMBER, 'default' => 8, 'min' => 3, 'max' => 15]); }
    protected function output($s) { return sf_quiz(['count' => $s['count']]); }
}

function sf_register_elementor_widgets($manager) {
    foreach (['Finder', 'Movie_Grid', 'Featured_Scenes', 'Scene_Links', 'Moods', 'Collections', 'Guides', 'Watchlist', 'Disclosure', 'Poster_Wall', 'Movie_Header', 'Where_To_Watch', 'Scenes', 'Movie_About', 'Similar', 'Save_Cta', 'Movie_Products', 'Movie_Night', 'Prime', 'Explore', 'Quiz'] as $w) {
        $class = "SF_W_$w";
        $manager->register(new $class());
    }
}

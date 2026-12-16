<?php
/**
 * Scene / title finder. Transparent keyword matching over titles, cast, characters and scene notes.
 * No AI and no uploads. It never returns a "certain" answer: every result carries a confidence band,
 * and a query that matches nothing returns an empty list instead of a guess.
 */
if (!defined('ABSPATH')) exit;

function sf_tokenize($text) {
    static $stop = null;
    if ($stop === null) $stop = array_flip(explode(' ', 'a an the and or of in on at to for with is are was were be this that it its his her their they he she you i we as by from into up out who what where which movie film scene one two guy man'));
    $text = preg_replace('/[^a-z0-9\s]/', ' ', strtolower(remove_accents((string) $text)));
    $out = [];
    foreach (preg_split('/\s+/', $text, -1, PREG_SPLIT_NO_EMPTY) as $t) if (strlen($t) > 1 && !isset($stop[$t])) $out[] = $t;
    return $out;
}

function sf_stem($t) {
    static $canon = null;
    if ($canon === null) {
        $canon = [];
        foreach ([
            'woman' => 'women woman girl girls sister sisters lady ladies female',
            'disguise' => 'dress dressed dresses disguise disguised undercover pose posing costume pretend pretending',
            'cop' => 'cop cops police officer officers detective detectives',
            'kid' => 'kid kids child children boy',
            'fight' => 'fight fights fighting brawl punch punches',
            'sing' => 'sing sings singing sang',
            'dance' => 'dance dances dancing danced',
        ] as $c => $words) foreach (explode(' ', $words) as $w) $canon[$w] = $c;
    }
    return $canon[$t] ?? preg_replace('/(ing|ed|es|s)$/', '', $t);
}
function sf_stems($text) { return array_values(array_unique(array_map('sf_stem', sf_tokenize($text)))); }
function sf_scene_text($s) { return ($s['title'] ?? '') . ' ' . ($s['keywords'] ?? '') . ' ' . ($s['what'] ?? '') . ' ' . ($s['context'] ?? ''); }

/** Words used anywhere in the curated guide. A misspelled query word is corrected against this list, never guessed freely. */
function sf_vocab() {
    static $v = null;
    if ($v !== null) return $v;
    $c = get_transient('sf_vocab_' . SF_VERSION);
    if (is_array($c)) return $v = $c;
    $v = [];
    foreach (sf_catalogue() as $m) {
        $text = $m['title'] . ' ' . $m['synopsis'] . ' ' . implode(' ', array_map('sf_scene_text', $m['scenes']));
        foreach ($m['cast'] as $c) $text .= ' ' . $c['name'] . ' ' . $c['character'];
        foreach (sf_tokenize($text) as $t) if (strlen($t) >= 4) $v[$t] = 1;
    }
    set_transient('sf_vocab_' . SF_VERSION, $v, DAY_IN_SECONDS);
    return $v;
}

/** Edit distance where two swapped neighbouring letters ("agnets") count as one mistake. */
function sf_typo_distance($a, $b) {
    $d = levenshtein($a, $b);
    if ($d === 2 && strlen($a) === strlen($b)) for ($i = 0, $n = strlen($a) - 1; $i < $n; $i++) if ($a[$i] !== $b[$i]) return ($a[$i] === $b[$i + 1] && $a[$i + 1] === $b[$i] && substr($a, $i + 2) === substr($b, $i + 2)) ? 1 : 2;
    return $d;
}

/** Fix obvious typos in a scene query. @return array{0:string, 1:array<string,string>} the corrected text and what was changed */
function sf_fix_query($query) {
    $vocab = sf_vocab(); $stems = null; $fixed = []; $out = [];
    foreach (sf_tokenize($query) as $t) {
        $out[] = $t;
        if (strlen($t) < 5 || isset($vocab[$t]) || ctype_digit($t)) continue;
        if ($stems === null) { $stems = []; foreach ($vocab as $w => $_) $stems[sf_stem($w)] = 1; }
        if (isset($stems[sf_stem($t)])) continue;
        if (sf_idx_has($t)) continue; // a real name or title word ("hanks") is never turned into a common word
        $best = ''; $bd = strlen($t) >= 8 ? 3 : 2;
        foreach ($vocab as $w => $_) {
            $w = (string) $w; // PHP turns numeric array keys ("2012") into integers
            if ($w[0] !== $t[0] || abs(strlen($w) - strlen($t)) > 2) continue;
            $d = sf_typo_distance($t, (string) $w);
            if ($d < $bd) { $bd = $d; $best = (string) $w; }
        }
        if ($best !== '') { $fixed[$t] = $best; $out[count($out) - 1] = $best; }
    }
    return [implode(' ', $out), $fixed];
}

/** @return array<int, array{movie: array, score: float, confidence: string, matched: string[], scene: ?array, words: string[]}> */
function sf_find($query, $limit = 6) {
    $q_norm = strtolower(trim((string) $query));
    if ($q_norm === '') return [];
    [$fixed_q, $fixes] = sf_fix_query($query);
    $GLOBALS['sf_last_fix'] = $fixes;
    $word_of = []; // stem => the word as typed (after typo correction), for the "why it matched" line
    foreach (sf_tokenize($fixed_q) as $t) $word_of[sf_stem($t)] = $word_of[sf_stem($t)] ?? $t;
    $q_tokens = array_keys($word_of);
    $hits = [];
    foreach (sf_catalogue() as $m) {
        $characters = [];
        foreach ($m['cast'] as $c) $characters[] = $c['character'];
        foreach ($m['scenes'] as $s) $characters[] = $s['characters'] ?? '';
        $fields = [
            ['title', $m['title'], 5],
            ['cast', implode(' ', wp_list_pluck($m['cast'], 'name')), 3],
            ['characters', implode(' ', $characters), 2.5],
            ['scene', implode(' ', array_map('sf_scene_text', $m['scenes'])), 2],
            ['plot', $m['synopsis'] . ' ' . implode(' ', array_merge($m['tags'], $m['moods'])), 1.5],
        ];
        $score = 0; $matched_tokens = []; $matched = [];
        foreach ($fields as [$name, $text, $weight]) {
            $tokens = array_flip(sf_stems($text));
            foreach ($q_tokens as $qt) if (isset($tokens[$qt])) { $score += $weight; $matched_tokens[$qt] = 1; $matched[$name] = 1; }
        }
        $t_low = strtolower($m['title']);
        $title_hit = (strlen($q_norm) >= 3 && strpos($t_low, $q_norm) !== false) || (strlen($t_low) >= 5 && strpos(' ' . $q_norm . ' ', ' ' . $t_low . ' ') !== false);
        if ($title_hit) { $score += 20; $matched['title'] = 1; }
        if (!$score) continue;
        $n = count($matched_tokens);
        $coverage = $q_tokens ? $n / count($q_tokens) : 1;
        // Which single scene explains the match best? Needs two query words so one stray word does not pick a scene.
        $scene = null; $best = 1; $scene_title = false;
        foreach ($m['scenes'] as $s) {
            $st = array_flip(sf_stems(sf_scene_text($s)));
            $k = 0;
            foreach ($q_tokens as $t) if (isset($st[$t])) $k++;
            if ($k > $best) { $best = $k; $scene = ['slug' => $s['slug'], 'title' => $s['title']]; }
            // The words are the scene's own title ("a thousand miles"): as good as a title match.
            if ($k >= 2 && $k === count($q_tokens) && !array_diff($q_tokens, sf_stems($s['title']))) $scene_title = true;
        }
        // "Strong" is reserved for a title match, or one scene that holds most of the description by itself.
        // Words scattered over the plot, the cast and several scenes are only ever a "possible" match.
        $in_scene = $scene ? $best / max(1, count($q_tokens)) : 0;
        $confidence = ($title_hit || $scene_title || ($scene && $best >= 3 && $in_scene >= 0.6)) ? 'strong' : (($coverage >= 0.34 && $n >= 2) ? 'possible' : 'weak');
        $hits[] = ['movie' => $m, 'score' => $score * (0.5 + $coverage) + ($scene ? $best * 2 : 0) + ($confidence === 'strong' ? 15 : 0), 'confidence' => $confidence, 'matched' => array_keys($matched), 'scene' => $scene,
            'words' => array_values(array_intersect_key($word_of, $matched_tokens))];
    }
    usort($hits, function ($a, $b) { return $b['score'] <=> $a['score']; });
    // Single-word queries that only brush a plot field are noise.
    $hits = array_filter($hits, function ($h) { return $h['confidence'] !== 'weak' || in_array('title', $h['matched'], true) || in_array('cast', $h['matched'], true); });
    return array_slice(array_values($hits), 0, $limit);
}

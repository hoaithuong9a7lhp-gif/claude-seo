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

/** @return array<int, array{movie: array, score: float, confidence: string, matched: string[], scene: ?array}> */
function sf_find($query, $limit = 6) {
    $q_norm = strtolower(trim((string) $query));
    if ($q_norm === '') return [];
    $q_tokens = sf_stems($query);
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
        $title_hit = strlen($q_norm) >= 3 && strpos(strtolower($m['title']), $q_norm) !== false;
        if ($title_hit) { $score += 20; $matched['title'] = 1; }
        if (!$score) continue;
        $n = count($matched_tokens);
        $coverage = $q_tokens ? $n / count($q_tokens) : 1;
        $confidence = ($title_hit || ($coverage >= 0.6 && $n >= 3)) ? 'strong' : (($coverage >= 0.34 && $n >= 2) ? 'possible' : 'weak');
        // Which single scene explains the match best? Needs two query words so one stray word does not pick a scene.
        $scene = null; $best = 1;
        foreach ($m['scenes'] as $s) {
            $st = array_flip(sf_stems(sf_scene_text($s)));
            $k = 0;
            foreach ($q_tokens as $t) if (isset($st[$t])) $k++;
            if ($k > $best) { $best = $k; $scene = ['slug' => $s['slug'], 'title' => $s['title']]; }
        }
        $hits[] = ['movie' => $m, 'score' => $score * (0.5 + $coverage) + ($scene ? $best : 0), 'confidence' => $confidence, 'matched' => array_keys($matched), 'scene' => $scene];
    }
    usort($hits, function ($a, $b) { return $b['score'] <=> $a['score']; });
    // Single-word queries that only brush a plot field are noise.
    $hits = array_filter($hits, function ($h) { return $h['confidence'] !== 'weak' || in_array('title', $h['matched'], true) || in_array('cast', $h['matched'], true); });
    return array_slice(array_values($hits), 0, $limit);
}

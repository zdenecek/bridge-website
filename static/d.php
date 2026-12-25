<?php
/**
 * Share page of the hand viewer. Chat apps never see what follows # in a link, so the deal comes
 * here in the query string, as the viewer writes it. Without "img" this answers a page that
 * carries the preview and sends the visitor on to the viewer; with "img" it draws the preview.
 * Hands a poll or a play with hidden defenders does not show are left out of the picture.
 */

const SEATS = ['N', 'E', 'S', 'W'];
const SUITS = ['S', 'H', 'D', 'C'];
const AUCTION_SEATS = ['W', 'N', 'E', 'S'];
const STRAINS = ['C', 'D', 'H', 'S', 'N'];

const TEXTS = [
    'cs' => [
        'board' => 'Rozdání', 'deal' => 'Bridžové rozdání', 'pass' => 'pas', 'allPass' => 'všichni pas', 'nt' => 'BT',
        'contract' => 'Závazek', 'by' => 'hraje', 'passout' => 'Všichni pasovali.',
        'seats' => ['N' => 'Sever', 'E' => 'Východ', 'S' => 'Jih', 'W' => 'Západ'],
        'vul' => ['None' => 'nikdo v manši', 'NS' => 'NS v manši', 'EW' => 'EW v manši', 'All' => 'všichni v manši'],
        'vulShort' => ['None' => 'nikdo', 'NS' => 'NS', 'EW' => 'EW', 'All' => 'oba'],
        'dealer' => 'rozdává', 'youAre' => 'Jste',
        'forms' => ['t' => 'Týmy', 'p' => 'Páry', 'm' => 'Maxy'],
        'qCall' => 'Vaše hláška?', 'qLead' => 'Co vynesete?', 'qPlay' => 'Co zahrajete?',
        'open' => 'Otevřít rozdání',
    ],
    'en' => [
        'board' => 'Board', 'deal' => 'Bridge deal', 'pass' => 'Pass', 'allPass' => 'All pass', 'nt' => 'NT',
        'contract' => 'Contract', 'by' => 'by', 'passout' => 'Passed out.',
        'seats' => ['N' => 'North', 'E' => 'East', 'S' => 'South', 'W' => 'West'],
        'vul' => ['None' => 'none vulnerable', 'NS' => 'NS vulnerable', 'EW' => 'EW vulnerable', 'All' => 'all vulnerable'],
        'vulShort' => ['None' => 'none', 'NS' => 'NS', 'EW' => 'EW', 'All' => 'all'],
        'dealer' => 'dealer', 'youAre' => 'You are',
        'forms' => ['t' => 'Teams', 'p' => 'Pairs', 'm' => 'Matchpoints'],
        'qCall' => 'Your call?', 'qLead' => 'What is your lead?', 'qPlay' => 'What do you play?',
        'open' => 'Open the deal',
    ],
];

function param(string $key): string
{
    $v = $_GET[$key] ?? '';
    return is_string($v) ? trim($v) : '';
}

function parseDeal(string $text): ?array
{
    if (!preg_match('/^(?:([NESW])\s*:\s*)?(.+)$/i', trim($text), $m)) return null;
    $first = (int) array_search(strtoupper($m[1] ?: 'N'), SEATS, true);
    $parts = preg_split('/\s+/', trim($m[2]));
    if (count($parts) !== 4) return null;
    $hands = [];
    foreach ($parts as $i => $part) {
        $hand = ['S' => '', 'H' => '', 'D' => '', 'C' => ''];
        if ($part !== '-') {
            $suits = explode('.', strtoupper($part));
            if (count($suits) !== 4) return null;
            foreach ($suits as $j => $ranks) {
                if (!preg_match('/^[AKQJT2-9]{0,13}$/', $ranks)) return null;
                $hand[SUITS[$j]] = $ranks;
            }
        }
        $hands[SEATS[($first + $i) % 4]] = $hand;
    }
    return $hands;
}

function parseAuction(string $text): array
{
    $plain = preg_replace('/\([^)]*\)?/', ' ', strtoupper($text));
    $calls = [];
    foreach (preg_split('/[\s,;\-!]+/', $plain, -1, PREG_SPLIT_NO_EMPTY) as $token) {
        if (!preg_match('/^(P|X|XX|[1-7][CDHSN])$/', $token)) return [];
        $calls[] = $token;
    }
    return array_slice($calls, 0, 80);
}

function isBid(string $call): bool
{
    return (bool) preg_match('/^[1-7]/', $call);
}

function isComplete(array $calls): bool
{
    $passes = 0;
    for ($i = count($calls) - 1; $i >= 0 && $calls[$i] === 'P'; $i--) $passes++;
    return $passes === count($calls) ? $passes >= 4 : $passes >= 3;
}

/** The final contract, "passout", or null while the auction goes on. */
function contractOf(array $calls, string $dealer): array|string|null
{
    if (!isComplete($calls)) return null;
    $first = array_search($dealer, SEATS, true);
    $bid = null;
    $bidBy = 0;
    $doubled = '';
    foreach ($calls as $k => $call) {
        if (isBid($call)) {
            [$bid, $bidBy, $doubled] = [$call, ($first + $k) % 4, ''];
        } elseif ($call !== 'P') {
            $doubled = $call;
        }
    }
    if ($bid === null) return 'passout';
    foreach ($calls as $k => $call) {
        if (isBid($call) && $call[1] === $bid[1] && ($first + $k) % 2 === $bidBy % 2) {
            return ['level' => (int) $bid[0], 'strain' => $bid[1], 'doubled' => $doubled, 'declarer' => SEATS[($first + $k) % 4]];
        }
    }
    return null;
}

/** The auction as rows under W N E S: a call, 'allpass' with a span, 'ask' or null. */
function auctionRows(array $calls, string $dealer, bool $ask): array
{
    $cells = array_fill(0, array_search($dealer, AUCTION_SEATS, true), null);
    $whole = isComplete($calls) && count(array_filter($calls, 'isBid'));
    foreach ($whole ? array_slice($calls, 0, -3) : $calls as $call) $cells[] = ['call' => $call];
    if ($whole) $cells[] = ['allpass' => true];
    elseif ($ask) $cells[] = ['ask' => true];
    return array_chunk($cells, 4);
}

function isVul(string $seat, string $vul): bool
{
    return $vul === 'All' || ($vul !== 'None' && str_contains($vul, $seat));
}

$lang = param('l') === 'en' ? 'en' : 'cs';
$t = TEXTS[$lang];
$query = $_SERVER['QUERY_STRING'] ?? '';
$hands = strlen($query) <= 3000 ? parseDeal(param('d')) : null;
if (!$hands) {
    http_response_code(400);
    header('Content-Type: text/plain; charset=utf-8');
    exit('Bad deal.');
}

$board = (int) param('b');
$board = $board >= 1 && $board <= 999 ? $board : 0;
$dealer = in_array(param('dl'), SEATS, true) ? param('dl') : ($board ? SEATS[($board - 1) % 4] : 'N');
$vul = in_array(param('v'), ['None', 'NS', 'EW', 'All'], true) ? param('v') : 'None';
$calls = parseAuction(param('a'));
$contract = contractOf($calls, $dealer);

$poll = param('po') === '1';
$you = in_array(param('py'), SEATS, true) ? param('py') : 'S';
$played = preg_match_all('/[SHDC][AKQJT2-9]/', strtoupper(str_replace('10', 'T', param('pc'))), $pm) ? $pm[0] : [];
$play = preg_match('/^([1-7]?)([SHDCN])([NESW])/', param($poll ? 'pk' : 'p'), $m) ? ['level' => (int) $m[1], 'strain' => $m[2], 'declarer' => $m[3]] : null;
$played0 = is_array($contract) ? $contract : $play;

$shown = SEATS;
if ($poll) {
    $shown = array_values(array_filter(SEATS, fn ($s) => str_contains(param('pw') ?: $you, $s)));
    if (param('pp') === '1') {
        foreach ($played as $card) {
            foreach ($shown as $s) $hands[$s][$card[0]] = str_replace($card[1], '', $hands[$s][$card[0]]);
        }
    }
} elseif ($play && param('pa') === '1' && param('pd') === '1') {
    $d = array_search($play['declarer'], SEATS, true);
    $shown = [SEATS[$d], SEATS[($d + 2) % 4]];
}
foreach (SEATS as $s) {
    if (!in_array($s, $shown, true)) $hands[$s] = ['S' => '', 'H' => '', 'D' => '', 'C' => ''];
}

$suitChar = ['S' => '♠', 'H' => '♥', 'D' => '♦', 'C' => '♣'];
$bidText = fn (int $level, string $strain) => ($level ?: '') . ($strain === 'N' ? $t['nt'] : $suitChar[$strain]);
$contractText = $contract === 'passout' ? $t['passout']
    : (is_array($contract) ? "{$t['contract']} " . $bidText($contract['level'], $contract['strain']) . "{$contract['doubled']} {$t['by']} {$contract['declarer']}" : '');
$question = '';
$meta = [];
if ($poll) {
    $question = mb_substr(param('pq'), 0, 200) ?: ($played ? $t['qPlay'] : ($played0 ? $t['qLead'] : $t['qCall']));
    $form = param('pf') === 'c' ? mb_substr(param('pft'), 0, 60) : ($t['forms'][param('pf')] ?? '');
    if ($form) $meta[] = $form;
    $meta[] = $t['vul'][$vul];
    $meta[] = $played0
        ? $bidText($played0['level'], $played0['strain']) . " {$t['by']} " . $t['seats'][$played0['declarer']]
        : "{$t['dealer']} " . $t['seats'][$dealer];
}
$name = $board ? "{$t['board']} $board" : $t['deal'];
$title = $poll ? "$name: $question" : $name;
$description = $poll
    ? "{$t['youAre']} " . $t['seats'][$you] . ' · ' . implode(' · ', $meta)
    : implode(' · ', array_filter([$contractText, "{$t['dealer']} $dealer", $t['vul'][$vul]]));

if (!isset($_GET['img'])) {
    $host = preg_replace('/[^A-Za-z0-9.:\-]/', '', $_SERVER['HTTP_HOST'] ?? '');
    $self = "https://$host" . strtok($_SERVER['REQUEST_URI'] ?? '/d.php', '?');
    $viewer = ($lang === 'en' ? '/en' : '') . '/handviewer/#' . $query;
    $e = fn (string $s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: public, max-age=3600');
    ?>
<!DOCTYPE html>
<html lang="<?= $lang ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title><?= $e($title) ?></title>
<meta name="description" content="<?= $e($description) ?>">
<meta property="og:type" content="website">
<meta property="og:title" content="<?= $e($title) ?>">
<meta property="og:description" content="<?= $e($description) ?>">
<meta property="og:url" content="<?= $e("$self?$query") ?>">
<meta property="og:image" content="<?= $e("$self?$query&img=1") ?>">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace(<?= json_encode($viewer, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>);</script>
</head>
<body>
<p><a href="<?= $e($viewer) ?>"><?= $e($t['open']) ?></a></p>
</body>
</html>
<?php
    exit;
}

/* The picture, drawn at twice the size and scaled down so that curves come out smooth. */

const K = 2;
const WIDTH = 1200;
const HEIGHT = 630;
const INK = '222222';
const MUTED = '5f6661';
const RULE = 'e3e6e3';
const GREEN = '1a881a';
const RED = 'd93636';
const SUIT_COLOR = ['S' => '33339b', 'H' => 'ff0000', 'D' => 'ff9b00', 'C' => '32ad01'];

$im = imagecreatetruecolor(WIDTH * K, HEIGHT * K);
imagefill($im, 0, 0, imagecolorallocate($im, 255, 255, 255));
$fonts = [500 => __DIR__ . '/fonts/lexend/Lexend-500.ttf', 700 => __DIR__ . '/fonts/lexend/Lexend-700.ttf'];

/** A colour, mixed towards white for 0 < $opacity < 1. */
function ink(string $hex, float $opacity = 1): int
{
    global $im;
    [$r, $g, $b] = array_map('hexdec', str_split($hex, 2));
    $mix = fn ($c) => (int) round(255 - (255 - $c) * $opacity);
    return imagecolorallocate($im, $mix($r), $mix($g), $mix($b));
}

function textWidth(string $text, float $size, int $weight = 500, float $spacing = 0): float
{
    global $fonts;
    if ($text === '') return 0;
    $box = imagettfbbox($size * K * 0.75, 0, $fonts[$weight], $text);
    return ($box[2] - $box[0]) / K + $spacing * mb_strlen($text);
}

/** Text with its middle at $cy; $align is 'l', 'c' or 'r'. */
function text(string $text, float $x, float $cy, float $size, string $hex = INK, int $weight = 500, string $align = 'l', float $spacing = 0): void
{
    global $im, $fonts;
    $w = textWidth($text, $size, $weight, $spacing);
    $x -= $align === 'c' ? $w / 2 : ($align === 'r' ? $w : 0);
    $color = ink($hex);
    $base = ($cy + 0.36 * $size) * K;
    foreach ($spacing ? mb_str_split($text) : [$text] as $piece) {
        imagettftext($im, $size * K * 0.75, 0, (int) round($x * K), (int) round($base), $color, $fonts[$weight], $piece);
        $x += textWidth($piece, $size, $weight, $spacing);
    }
}

function disc(float $cx, float $cy, float $r, int $color): void
{
    global $im;
    imagefilledellipse($im, (int) round($cx * K), (int) round($cy * K), (int) round(2 * $r * K), (int) round(2 * $r * K), $color);
}

function polygon(array $points, int $color): void
{
    global $im;
    imagefilledpolygon($im, array_map(fn ($v) => (int) round($v * K), $points), $color);
}

function box(float $x, float $y, float $w, float $h, float $r, int $color): void
{
    global $im;
    imagefilledrectangle($im, (int) (($x + $r) * K), (int) ($y * K), (int) (($x + $w - $r) * K), (int) (($y + $h) * K), $color);
    imagefilledrectangle($im, (int) ($x * K), (int) (($y + $r) * K), (int) (($x + $w) * K), (int) (($y + $h - $r) * K), $color);
    foreach ([[$x + $r, $y + $r], [$x + $w - $r, $y + $r], [$x + $r, $y + $h - $r], [$x + $w - $r, $y + $h - $r]] as [$cx, $cy]) disc($cx, $cy, $r, $color);
}

/** A suit symbol in a square of $size around its centre. */
function suit(string $suit, float $cx, float $cy, float $size, float $opacity = 1): void
{
    $c = ink(SUIT_COLOR[$suit], $opacity);
    $p = fn (float ...$u) => array_map(fn ($v, $i) => ($i % 2 ? $cy : $cx) + ($v - 0.5) * $size, $u, array_keys($u));
    $dot = fn (float $x, float $y, float $r) => disc($cx + ($x - 0.5) * $size, $cy + ($y - 0.5) * $size, $r * $size, $c);
    switch ($suit) {
        case 'D':
            polygon($p(0.5, 0.02, 0.87, 0.5, 0.5, 0.98, 0.13, 0.5), $c);
            break;
        case 'H':
            $dot(0.27, 0.3, 0.25);
            $dot(0.73, 0.3, 0.25);
            polygon($p(0.045, 0.39, 0.955, 0.39, 0.5, 0.97), $c);
            break;
        case 'S':
            $dot(0.27, 0.58, 0.25);
            $dot(0.73, 0.58, 0.25);
            polygon($p(0.5, 0.02, 0.045, 0.5, 0.955, 0.5), $c);
            polygon($p(0.5, 0.5, 0.34, 0.98, 0.66, 0.98), $c);
            break;
        case 'C':
            $dot(0.5, 0.25, 0.23);
            $dot(0.25, 0.6, 0.23);
            $dot(0.75, 0.6, 0.23);
            $dot(0.5, 0.5, 0.14);
            polygon($p(0.5, 0.5, 0.35, 0.98, 0.65, 0.98), $c);
            break;
    }
}

/** Pieces of a line: plain text and suit symbols. */
function runs(string $line): array
{
    $suits = ['♠' => 'S', '♥' => 'H', '♦' => 'D', '♣' => 'C'];
    $out = [];
    foreach (preg_split('/([♠♥♦♣])/u', $line, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY) as $piece) {
        $out[] = isset($suits[$piece]) ? ['suit' => $suits[$piece]] : ['text' => $piece];
    }
    return $out;
}

function runsWidth(array $runs, float $size, int $weight): float
{
    return array_sum(array_map(fn ($r) => isset($r['suit']) ? 0.82 * $size : textWidth($r['text'], $size, $weight), $runs));
}

function drawRuns(array $runs, float $x, float $cy, float $size, string $hex = INK, int $weight = 500, string $align = 'l'): void
{
    $w = runsWidth($runs, $size, $weight);
    $x -= $align === 'c' ? $w / 2 : ($align === 'r' ? $w : 0);
    foreach ($runs as $r) {
        if (isset($r['suit'])) {
            suit($r['suit'], $x + 0.41 * $size, $cy, 0.72 * $size);
            $x += 0.82 * $size;
        } else {
            text($r['text'], $x, $cy, $size, $hex, $weight);
            $x += textWidth($r['text'], $size, $weight);
        }
    }
}

function wrap(string $line, float $size, int $weight, float $width, int $max): array
{
    $lines = [''];
    foreach (preg_split('/\s+/', $line, -1, PREG_SPLIT_NO_EMPTY) as $word) {
        $try = trim(end($lines) . ' ' . $word);
        if (end($lines) !== '' && runsWidth(runs($try), $size, $weight) > $width) $lines[] = $word;
        else $lines[count($lines) - 1] = $try;
    }
    if (count($lines) > $max) {
        $lines = array_slice($lines, 0, $max);
        $lines[$max - 1] .= '…';
    }
    return $lines;
}

$handSize = fn (array $hand) => strlen(implode('', $hand));
$cards = fn (array $hand, string $s) => $hand[$s] !== '' ? $hand[$s] : ($handSize($hand) ? '—' : '');

$rows = $calls || $poll ? auctionRows($calls, $dealer, $poll && !$played && !isComplete($calls)) : [];
$rows = array_values(array_filter($rows));
$panel = $rows || $poll;
$area = $panel ? [50, 640] : [50, 1150];

$F = 32.0;
$measure = function (float $F) use ($hands, $cards) {
    $w = [];
    foreach (SEATS as $seat) {
        $w[$seat] = 1.3 * $F + max(array_map(fn ($s) => textWidth($cards($hands[$seat], $s), $F, 500, 0.06 * $F), SUITS));
    }
    $left = max($w['W'], 5.5 * $F);
    $mid = max(5.4 * $F, $w['N'], $w['S']);
    $right = max($w['E'], 5.5 * $F);
    return [$w, $left, $mid, $right, $left + $mid + $right + 2 * 0.5 * $F];
};
[, , , , $total] = $measure($F);
if ($total > $area[1] - $area[0]) $F *= ($area[1] - $area[0]) / $total;
[$w, $left, $mid, $right, $total] = $measure($F);

$LH = 1.35 * $F;
$rowH = 4 * $LH;
$gap = 0.5 * $F;
$x0 = ($area[0] + $area[1] - $total) / 2;
$y0 = (HEIGHT - 3 * $rowH - 2 * 0.15 * $F) / 2;
$midX = $x0 + $left + $gap;
$rowY = [$y0, $y0 + $rowH + 0.15 * $F, $y0 + 2 * ($rowH + 0.15 * $F)];
$place = [
    'N' => [$midX + ($mid - $w['N']) / 2, $rowY[0]],
    'S' => [$midX + ($mid - $w['S']) / 2, $rowY[2]],
    'W' => [$x0 + $left - $w['W'], $rowY[1]],
    'E' => [$midX + $mid + $gap, $rowY[1]],
];
foreach (SEATS as $seat) {
    [$hx, $hy] = $place[$seat];
    $blank = !$handSize($hands[$seat]);
    foreach (SUITS as $i => $s) {
        $cy = $hy + $i * $LH + $LH / 2;
        suit($s, $hx + $F / 2, $cy, 0.74 * $F, $blank ? 0.3 : 1);
        text($cards($hands[$seat], $s), $hx + 1.3 * $F, $cy, $F, INK, 500, 'l', 0.06 * $F);
    }
}

$size = 5.4 * $F;
$k = $size / 168;
$ox = $midX + ($mid - $size) / 2;
$oy = $rowY[1] + ($rowH - $size) / 2;
foreach ([['N', 84, 42, 0], ['E', 126, 84, 90], ['S', 84, 126, 180], ['W', 42, 84, 270]] as [$seat, $cx, $cy, $angle]) {
    $color = ink(isVul($seat, $vul) ? RED : GREEN);
    disc($ox + $cx * $k, $oy + $cy * $k, 28 * $k, $color);
    if ($seat === $dealer) {
        $rot = function (float $px, float $py) use ($angle, $ox, $oy, $k) {
            $a = deg2rad($angle);
            [$dx, $dy] = [$px - 84, $py - 84];
            return [$ox + (84 + $dx * cos($a) - $dy * sin($a)) * $k, $oy + (84 + $dx * sin($a) + $dy * cos($a)) * $k];
        };
        polygon([...$rot(84, 2.4), ...$rot(103.8, 22.2), ...$rot(64.2, 22.2)], $color);
    }
    text($seat, $ox + $cx * $k, $oy + $cy * $k, 34 * $k, 'ffffff', 700, 'c');
}

$headX = $x0 + $left / 2;
$headY = $rowY[0] + $rowH / 2;
if ($board) text((string) $board, $headX, $headY - 0.35 * $F, 1.6 * $F, INK, 700, 'c');
text("{$t['vulShort'][$vul]} / $dealer", $headX, $headY + ($board ? 0.75 * $F : 0), 0.6 * $F, MUTED, 500, 'c');

if ($panel) {
    $px = 700;
    $pw = 450;
    $rowsH = $rows ? min(40, 340 / count($rows)) : 0;
    $qLines = $poll ? wrap($question, 30, 700, $pw - 48, 3) : [];
    $blocks = [
        'head' => $poll ? 58 : 0,
        'meta' => $poll ? 46 : 0,
        'auction' => $rows ? 50 + count($rows) * $rowsH : 0,
        'contract' => !$poll && $contractText ? 50 : 0,
        'question' => $poll ? 20 + 44 + count($qLines) * 40 : 0,
    ];
    $y = (HEIGHT - array_sum($blocks)) / 2;
    if ($poll) {
        text("{$t['youAre']} " . $t['seats'][$you], $px, $y + 26, 40, INK, 700);
        $y += $blocks['head'];
        drawRuns(runs(wrap(implode(' · ', $meta), 22, 500, $pw, 1)[0]), $px, $y + 16, 22, MUTED);
        $y += $blocks['meta'];
    }
    if ($rows) {
        $col = $pw / 4;
        foreach (AUCTION_SEATS as $i => $seat) {
            box($px + $i * $col + 8, $y + 4, $col - 16, 28, 14, ink(isVul($seat, $vul) ? RED : GREEN));
            text($seat, $px + ($i + 0.5) * $col, $y + 18, 20, 'ffffff', 700, 'c');
        }
        imagefilledrectangle($im, (int) ($px * K), (int) (($y + 41) * K), (int) (($px + $pw) * K), (int) (($y + 42) * K), ink(RULE));
        $y += 50;
        $fs = 0.68 * $rowsH;
        foreach ($rows as $row) {
            foreach ($row as $i => $cell) {
                $cx = $px + ($i + 0.5) * $col;
                $cy = $y + $rowsH / 2;
                if (!$cell) continue;
                if (isset($cell['ask'])) text('?', $cx, $cy, $fs, GREEN, 700, 'c');
                elseif (isset($cell['allpass'])) text($t['allPass'], $px + $i * $col + 0.2 * $col, $cy, $fs, MUTED);
                elseif ($cell['call'] === 'P') text($t['pass'], $cx, $cy, $fs, MUTED, 500, 'c');
                elseif (!isBid($cell['call'])) text($cell['call'], $cx, $cy, $fs, INK, 500, 'c');
                else drawRuns(runs($bidText((int) $cell['call'][0], $cell['call'][1])), $cx, $cy, $fs, INK, 500, 'c');
            }
            $y += $rowsH;
        }
    }
    if ($blocks['contract']) drawRuns(runs($contractText), $px + $pw / 2, $y + 30, 24, MUTED, 500, 'c');
    if ($poll) {
        $y += 20;
        box($px, $y, $pw, 44 + count($qLines) * 40, 18, ink(GREEN, 0.1));
        foreach ($qLines as $i => $line) drawRuns(runs($line), $px + 24, $y + 22 + $i * 40 + 20, 30, INK, 700);
    }
}

$out = imagecreatetruecolor(WIDTH, HEIGHT);
imagecopyresampled($out, $im, 0, 0, 0, 0, WIDTH, HEIGHT, WIDTH * K, HEIGHT * K);
header('Content-Type: image/png');
header('Cache-Control: public, max-age=86400');
imagepng($out);

<?php
/**
 * Tests for com.ghostnode.vrcnexus 1.3.0 – [gnposter] BBCode, box "GhostNode events" (calendar cache), post sidebar marker.
 * Plain PHP, mocks only: no WoltLab installation, no network, no real accounts or keys.
 *
 *   php apps/woltlab-plugin/tests/extras_test.php
 *   WOLTLAB_XSD=<folder with the WoltLab XSDs> php apps/woltlab-plugin/tests/extras_test.php   (also runs xmllint on all XML)
 */

namespace GuzzleHttp\Psr7 { class Request { public function __construct(public string $method, public string $uri, public array $headers = []) {} } }
namespace wcf\util {
    class StringUtil
    {
        public static function trim($s): string { return \trim((string)$s); }
        public static function encodeHTML($s): string { return \htmlspecialchars((string)$s, \ENT_QUOTES, 'UTF-8'); }
        public static function decodeHTML($s): string { return \htmlspecialchars_decode((string)$s, \ENT_QUOTES); }
        public static function getAnchorTag($u, $t): string { return '<a href="' . self::encodeHTML($u) . '">' . self::encodeHTML($t) . '</a>'; }
    }
}
namespace wcf\system\bbcode {
    abstract class AbstractBBCode {}
    class BBCodeParser { public function __construct(public string $type = 'text/html') {} public function getOutputType(): string { return $this->type; } }
}
namespace wcf\system\io { final class HttpFactory { public static function makeClientWithTimeout(float $t): object { throw new \RuntimeException('no network in tests'); } } }
namespace wcf\data\option { final class OptionEditor { public static array $updated = []; public static function updateAll(array $o): void { self::$updated = $o; } } }
namespace wcf\system\cache\builder {
    abstract class AbstractCacheBuilder
    {
        public function build(array $p = []): array { return $this->rebuild($p); }
        abstract protected function rebuild(array $parameters);
    }
}
namespace wcf\system {
    final class WCF
    {
        public static ?\PDO $pdo = null;
        public static function getLanguage(): object { return new class { public function get(string $k): string { return $k === 'wcf.vrcnexus.poster.alt' ? 'VRChat poster: %s' : $k; } }; }
        public static function getDB(): object
        {
            return new class {
                public function prepare(string $sql): object
                {
                    $st = WCF::$pdo->prepare($sql);
                    return new class($st) {
                        public function __construct(private \PDOStatement $st) {}
                        public function execute(array $p = []): void { $this->st->execute($p); }
                        public function fetchArray() { return $this->st->fetch(\PDO::FETCH_ASSOC); }
                        public function fetchSingleColumn() { return $this->st->fetchColumn(); }
                    };
                }
            };
        }
    }
}

namespace {
    use wcf\system\vrcnexus\GhostnodePoster;
    use wcf\system\vrcnexus\VrcNexusCalendar;
    use wcf\system\vrcnexus\VrcNexusMarker;
    use wcf\system\WCF;

    if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
    \define('TIME_NOW', 1800000000);
    \define('WCF_DIR', sys_get_temp_dir() . '/vrcnexus_test_' . bin2hex(random_bytes(4)) . '/');
    \define('SIGNATURE_SECRET', str_repeat('s3cret-', 6));
    mkdir(WCF_DIR . 'cache', 0777, true);
    $pkg = dirname(__DIR__) . '/com.ghostnode.vrcnexus';
    $lib = $pkg . '/files/lib/system';
    require $lib . '/vrcnexus/VrcNexusAccount.class.php';
    require $lib . '/vrcnexus/GhostnodePoster.class.php';
    require $lib . '/vrcnexus/VrcNexusCalendar.class.php';
    require $lib . '/vrcnexus/VrcNexusMarker.class.php';
    require $lib . '/bbcode/GhostnodePosterBBCode.class.php';
    require $lib . '/cache/builder/VrcNexusMarkerCacheBuilder.class.php';

    $fails = 0;
    function t(bool $ok, string $name): void { global $fails; echo ($ok ? "ok   " : "FAIL ") . $name . "\n"; if (!$ok) $fails++; }

    // ================= [gnposter] =================
    t(GhostnodePoster::slug('Mein-Poster_1') === 'mein-poster_1', 'slug: lower-cased like the website, valid');
    t(GhostnodePoster::slug('a') === 'a' && GhostnodePoster::slug(str_repeat('a', 64)) !== null && GhostnodePoster::slug(str_repeat('a', 65)) === null, 'slug: 1..64 characters');
    foreach (['', '-abc', '_abc', 'a b', 'a/b', '../x', 'a.png', 'a"onload="x', '<script>', "a\nb", 'ä', 'http://evil.example/x'] as $bad) {
        t(GhostnodePoster::slug($bad) === null, 'slug: rejects ' . json_encode($bad));
    }
    t(GhostnodePoster::site() === 'https://ghostnode-labs.dev', 'site: fallback without ACP option');
    t(GhostnodePoster::imageUrl('abc-1') === 'https://ghostnode-labs.dev/p.php/abc-1.png' && GhostnodePoster::imageUrl('abc-1', 'jpg') === 'https://ghostnode-labs.dev/p.php/abc-1.jpg', 'URL: <site>/p.php/<slug>.png|jpg');
    t(GhostnodePoster::format('JPG') === 'jpg' && GhostnodePoster::format('gif') === 'png' && GhostnodePoster::format('') === 'png', 'format: jpg or png only');

    $bb = (new \ReflectionClass(\wcf\system\bbcode\GhostnodePosterBBCode::class))->newInstanceWithoutConstructor();
    $p = new \wcf\system\bbcode\BBCodeParser();
    $h = $bb->getParsedTag(['name' => 'gnposter', 'attributes' => []], 'hall-1', [], $p);
    t(str_contains($h, '<img src="https://ghostnode-labs.dev/p.php/hall-1.png"') && str_contains($h, 'loading="lazy"') && str_contains($h, 'alt="VRChat poster: hall-1"')
        && str_contains($h, '<a href="https://ghostnode-labs.dev/p.php/hall-1.png"') && str_contains($h, 'rel="nofollow ugc noopener"'), 'BBCode: lazy image with alt, linked, rel nofollow ugc noopener');
    t(str_contains($bb->getParsedTag(['name' => 'gnposter', 'attributes' => ['jpg']], 'hall-1', [], $p), 'hall-1.jpg"'), 'BBCode: attribute jpg');
    $h = $bb->getParsedTag(['name' => 'gnposter', 'attributes' => ['x" onerror="1']], 'hall-1', [], $p);
    t(str_contains($h, 'hall-1.png"') && !str_contains($h, 'onerror'), 'BBCode: bad attribute falls back to png, never reaches the output');
    $h = $bb->getParsedTag(['name' => 'gnposter', 'attributes' => []], '"><script>alert(1)</script>', [], $p);
    t(!str_contains($h, '<script') && !str_contains($h, '<img') && !str_contains($h, 'href'), 'BBCode: invalid slug is escaped text, no image, no link');
    $h = $bb->getParsedTag(['name' => 'gnposter', 'attributes' => []], '<b>x</b>../../etc', [], $p);
    t(!str_contains($h, '<img') && !str_contains($h, '<b>'), 'BBCode: markup/path in content rejected');
    t(str_contains($bb->getParsedTag(['name' => 'gnposter', 'attributes' => []], 'hall-1', [], new \wcf\system\bbcode\BBCodeParser('text/plain')), '<a href="https://ghostnode-labs.dev/p.php/hall-1.png">') , 'BBCode: non-HTML output = plain anchor');
    $bbx = new \DOMDocument(); $bbx->load($pkg . '/bbcode.xml');
    $found = false;
    foreach ($bbx->getElementsByTagName('bbcode') as $b) if ($b->getAttribute('name') === 'gnposter') {
        $found = $b->getElementsByTagName('wysiwygicon')->length === 1 && $b->getElementsByTagName('buttonlabel')->item(0)->textContent === 'wcf.editor.button.gnposter'
            && str_contains($b->getElementsByTagName('classname')->item(0)->textContent, 'GhostnodePosterBBCode');
    }
    t($found, 'bbcode.xml: gnposter with editor button (icon + label) and class');

    // ================= calendar =================
    $now = TIME_NOW;
    $iso = static fn (int $ts): string => gmdate('Y-m-d\TH:i:sP', $ts);
    $ok = ['items' => [
        ['title' => 'Später', 'start' => $iso($now + 7200), 'end' => $iso($now + 9000), 'all_day' => false, 'kind' => '', 'location' => 'Hall <b>1</b>'],
        ['title' => 'Bald', 'start' => $iso($now + 600), 'end' => $iso($now + 1200), 'all_day' => false, 'kind' => 'event', 'location' => ''],
        ['title' => 'Vorbei', 'start' => $iso($now - 7200), 'end' => $iso($now - 3600), 'all_day' => false, 'kind' => '', 'location' => ''],
        ['title' => 'Läuft', 'start' => $iso($now - 600), 'end' => $iso($now + 600), 'all_day' => false, 'kind' => '', 'location' => ''],
        ['title' => 'Privat', 'start' => $iso($now + 100), 'end' => $iso($now + 200), 'private' => true],
        ['title' => 'Intern', 'start' => $iso($now + 100), 'end' => $iso($now + 200), 'visibility' => 'members'],
        ['title' => 'Nicht öffentlich', 'start' => $iso($now + 100), 'public' => false],
        ['title' => '', 'start' => $iso($now + 100)],
        ['title' => 'Kaputtes Datum', 'start' => 'morgen'],
        ['title' => 'Ohne Start'],
        'not-an-item',
        ['title' => str_repeat('x', 500), 'start' => $iso($now + 5000), 'end' => $iso($now + 100)],
    ]];
    $c = VrcNexusCalendar::clean($ok, $now);
    $titles = array_column($c, 'title');
    t(array_slice($titles, 0, 4) === ['Läuft', 'Bald', str_repeat('x', 120), 'Später'], 'clean: sorted by start, running events kept, long title cut to 120');
    t(count($c) === 4 && !in_array('Vorbei', $titles, true), 'clean: past events dropped');
    t(!in_array('Privat', $titles, true) && !in_array('Intern', $titles, true) && !in_array('Nicht öffentlich', $titles, true), 'clean: private / non-public entries never shown');
    t(!in_array('', $titles, true) && !in_array('Kaputtes Datum', $titles, true) && !in_array('Ohne Start', $titles, true), 'clean: entries without title or valid date dropped');
    $end = array_values(array_filter($c, fn ($i) => $i['title'] === str_repeat('x', 120)))[0];
    t($end['end'] === $end['start'], 'clean: end before start is repaired');
    $allDay = VrcNexusCalendar::clean(['items' => [['title' => 'Heute', 'start' => gmdate('Y-m-d\T00:00:00\Z', $now), 'end' => gmdate('Y-m-d\T00:00:00\Z', $now), 'all_day' => true]]], $now);
    t(count($allDay) === 1 && $allDay[0]['allDay'], 'clean: all-day event of today stays visible all day');
    foreach ([null, 'x', [], ['items' => 'x'], ['items' => null], 5] as $bad) t(VrcNexusCalendar::clean($bad, $now) === null, 'clean: not a calendar response → null (' . json_encode($bad) . ')');
    $many = ['items' => []]; for ($i = 0; $i < 500; $i++) $many['items'][] = ['title' => "E$i", 'start' => $iso($now + 100 + $i)];
    t(count(VrcNexusCalendar::clean($many, $now)) === VrcNexusCalendar::MAX_KEEP, 'clean: at most 20 entries kept (200 scanned)');

    // key at rest
    $plain = 'gnk_' . str_repeat('ab12', 10);
    $enc = VrcNexusCalendar::encrypt($plain);
    t(str_starts_with($enc, 'v1:') && !str_contains($enc, $plain) && VrcNexusCalendar::decrypt($enc) === $plain, 'key: AES-256-GCM round trip, ciphertext has no plain key');
    t(VrcNexusCalendar::encrypt($plain) !== $enc, 'key: fresh IV every time');
    $raw = base64_decode(substr($enc, 3)); $tam = 'v1:' . base64_encode(substr($raw, 0, -1) . chr(ord(substr($raw, -1)) ^ 1));
    t(VrcNexusCalendar::decrypt($tam) === '' && VrcNexusCalendar::decrypt('v1:abc') === '' && VrcNexusCalendar::decrypt($plain) === '' && VrcNexusCalendar::decrypt('') === '', 'key: tampered / short / plain input → empty');
    t(VrcNexusCalendar::apiKey() === '' && !VrcNexusCalendar::isConfigured(), 'key: no option → not configured');

    // refresh with a fake transport (key comes from the option constant)
    define('VRCNEXUS_CALENDAR_KEY', $plain); define('VRCNEXUS_CALENDAR_DAYS', 99); define('VRCNEXUS_CALENDAR_MAX', 3);
    t(VrcNexusCalendar::apiKey() === $plain && VrcNexusCalendar::isConfigured(), 'key: plain gnk_ key accepted until the cronjob encrypts it');
    t(VrcNexusCalendar::days() === 60 && VrcNexusCalendar::maxItems() === 3, 'options: days limited to 60, max entries read');
    $seen = null;
    $good = function (string $url, array $h) use (&$seen, $ok) { $seen = [$url, $h]; return [200, json_encode($ok)]; };
    t(VrcNexusCalendar::refresh($good, $now) === true, 'refresh: ok');
    t($seen[0] === 'https://ghostnode-labs.dev/api.php?r=calendar&public=1&days=60' && $seen[1]['Authorization'] === 'Bearer ' . $plain, 'refresh: GET api.php?r=calendar&days=N with Bearer key, public=1 (website returns only public events)');
    $cached = VrcNexusCalendar::items($now);
    t(count($cached) === 3 && $cached[0]['title'] === 'Läuft', 'items: read from the cache file, limited by the option');
    t(!str_contains((string)file_get_contents(VrcNexusCalendar::cachePath()), $plain) && !str_contains((string)file_get_contents(VrcNexusCalendar::cachePath()), 'Privat'), 'cache file: no key, no private entries');
    $before = file_get_contents(VrcNexusCalendar::cachePath());
    $bads = [
        'timeout' => function () { throw new \RuntimeException('cURL error 28: timeout'); },
        'HTTP 500' => fn () => [500, '{"items":[]}'],
        'HTTP 403' => fn () => [403, '{"error":"no"}'],
        'bad JSON' => fn () => [200, '{"items":[{"title":'],
        'wrong shape' => fn () => [200, '{"foo":1}'],
        'html page' => fn () => [200, '<html>Wartung</html>'],
        'too large' => fn () => [200, str_repeat(' ', VrcNexusCalendar::MAX_BODY + 1)],
    ];
    foreach ($bads as $name => $tr) {
        t(VrcNexusCalendar::refresh($tr, $now) === false && file_get_contents(VrcNexusCalendar::cachePath()) === $before, "refresh: $name → old cache kept");
    }
    file_put_contents(VrcNexusCalendar::cachePath(), '{kaputt');
    t(VrcNexusCalendar::items($now) === [], 'items: damaged cache file → empty box, no error');
    unlink(VrcNexusCalendar::cachePath());
    t(VrcNexusCalendar::items($now) === [], 'items: no cache file → empty');
    t(VrcNexusCalendar::refresh(fn () => [200, '{"items":[]}'], $now) === true && VrcNexusCalendar::items($now) === [], 'refresh: empty calendar is a valid answer');
    $late = $now + 5 * 86400;
    t(VrcNexusCalendar::refresh($good, $now) && VrcNexusCalendar::items($late) === [], 'items: events that are over by the time of the page view disappear');
    t(VrcNexusCalendar::pageUrl() === 'https://ghostnode-labs.dev/calendar.php', 'box link: website calendar page');
    // protectKey writes the encrypted form through the option editor
    WCF::$pdo = new \PDO('sqlite::memory:', null, null, [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
    WCF::$pdo->exec("CREATE TABLE wcf1_option (optionID INTEGER PRIMARY KEY, optionName TEXT)");
    WCF::$pdo->exec("INSERT INTO wcf1_option VALUES (42, 'vrcnexus_calendar_key')");
    VrcNexusCalendar::protectKey();
    $stored = \wcf\data\option\OptionEditor::$updated[42] ?? '';
    t(str_starts_with($stored, 'v1:') && VrcNexusCalendar::decrypt($stored) === $plain, 'protectKey: option value replaced by the encrypted key');

    // box / cronjob / template sources
    $box = (string)file_get_contents($pkg . '/files/lib/system/box/VrcNexusCalendarBoxController.class.php');
    $calSrc = (string)file_get_contents($lib . '/vrcnexus/VrcNexusCalendar.class.php');
    t(!preg_match('~HttpFactory|Request\(|curl|file_get_contents\(\s*[\'"]http~i', $box), 'box controller: no HTTP on page view');
    t(!str_contains($calSrc, 'private=') && !str_contains($calSrc, 'scope='), 'calendar request asks for no private scope');
    $tpl = (string)file_get_contents($pkg . '/templates/boxVrcNexusCalendar.tpl');
    t(!str_contains($tpl, '{@') && !str_contains($tpl, 'unsafe:') && !str_contains($tpl, '|unescaped'), 'box template: no raw output');

    // ================= marker =================
    WCF::$pdo = new \PDO('sqlite::memory:', null, null, [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
    WCF::$pdo->exec("CREATE TABLE wcf1_vrcnexus_link (userID INTEGER PRIMARY KEY, onlineState INTEGER, checkTime INTEGER, isValid INTEGER)");
    $ins = WCF::$pdo->prepare('INSERT INTO wcf1_vrcnexus_link VALUES (?,?,?,?)');
    $ins->execute([1, 1, TIME_NOW - 10, 1]);       // linked, online, fresh
    $ins->execute([2, 0, TIME_NOW - 10, 1]);       // linked, offline
    $ins->execute([3, -1, TIME_NOW - 10, 1]);      // linked, status not released
    $ins->execute([4, 1, TIME_NOW - 99999, 1]);    // stale → no dot
    $ins->execute([5, 1, TIME_NOW, 0]);            // link invalid → no marker
    $builder = (new \ReflectionClass(\wcf\system\cache\builder\VrcNexusMarkerCacheBuilder::class))->newInstanceWithoutConstructor();
    $map = $builder->build();
    t($map === [1 => 1, 2 => 0, 3 => 0, 4 => 0], 'cache builder: valid links only; dot only for released + online + fresh');
    $loads = 0;
    $m = new VrcNexusMarker(function () use (&$loads, $map) { $loads++; return $map; });
    $res = [];
    foreach (range(1, 200) as $i) foreach ([1, 2, 3, 4, 5, 6, 0] as $uid) $res[$uid] = [$m->isLinked($uid), $m->isOnline($uid)];
    t($loads === 1, 'marker: 1400 lookups for 200 posts → one load (no N+1)');
    t($res[1] === [true, true] && $res[2] === [true, false] && $res[3] === [true, false] && $res[4] === [true, false] && $res[5] === [false, false] && $res[6] === [false, false] && $res[0] === [false, false], 'marker: ghost for valid links, dot only when online; guests/unlinked/invalid nothing');
    $lazy = 0; new VrcNexusMarker(function () use (&$lazy) { $lazy++; return []; });
    t($lazy === 0, 'marker: nothing loaded until a post asks');
    t((new VrcNexusMarker(fn () => 'broken'))->isLinked(1) === false, 'marker: broken cache data → no marker, no error');
    $tl = (string)file_get_contents($pkg . '/templateListenerMarker.xml');
    t(str_contains($tl, '<templatename>messageSidebar</templatename>') && str_contains($tl, '<eventname>afterUserTitle</eventname>') && str_contains($tl, '$vrcnexusMarker|isset') && !str_contains($tl, '{@') && !str_contains($tl, 'unsafe:'), 'template listener: messageSidebar/afterUserTitle, guarded, no raw output');
    $el = (string)file_get_contents($pkg . '/eventListenerMarker.xml');
    t(str_contains($el, 'wcf\page\AbstractPage') && str_contains($el, '<inherit>1</inherit>') && str_contains($el, '<eventname>assignVariables</eventname>'), 'event listener: AbstractPage assignVariables with inherit');

    // ================= language, package =================
    $need = ['wcf.vrcnexus.poster.alt', 'wcf.vrcnexus.calendar.all', 'wcf.vrcnexus.calendar.allDay', 'wcf.vrcnexus.marker.title', 'wcf.vrcnexus.marker.label', 'wcf.editor.button.gnposter',
        'wcf.acp.option.category.user.vrcnexus.calendar', 'wcf.acp.option.category.user.vrcnexus.calendar.description', 'wcf.acp.option.vrcnexus_calendar_key', 'wcf.acp.option.vrcnexus_calendar_key.description',
        'wcf.acp.option.vrcnexus_calendar_days', 'wcf.acp.option.vrcnexus_calendar_days.description', 'wcf.acp.option.vrcnexus_calendar_max'];
    foreach (['de', 'en'] as $lg) {
        $d = new \DOMDocument(); $d->load($pkg . "/language/$lg.xml");
        $keys = []; foreach ($d->getElementsByTagName('item') as $i) $keys[] = $i->getAttribute('name');
        t(count(array_diff($need, $keys)) === 0 && count($keys) === count(array_unique($keys)), "language $lg: 1.3.0 strings present, no duplicates");
    }
    $px = new \DOMDocument(); $px->load($pkg . '/package.xml');
    $ver = $px->getElementsByTagName('version')->item(0)->textContent;
    t($ver === '1.3.0', 'package.xml: version 1.3.0');
    $blocks = []; foreach ($px->getElementsByTagName('instructions') as $i) $blocks[$i->getAttribute('type') . ':' . $i->getAttribute('fromversion')] = array_map(fn ($n) => $n->getAttribute('type') . '=' . trim($n->textContent), iterator_to_array($i->getElementsByTagName('instruction')));
    t(isset($blocks['update:1.2.*'], $blocks['update:1.1.*'], $blocks['update:1.0.*'], $blocks['install:']) && !isset($blocks['update:1.2.0']), 'package.xml: update blocks 1.0.*, 1.1.*, 1.2.* (and install)');
    $need13 = ['bbcode=', 'box=', 'objectType=', 'cronjob=', 'option=', 'language=', 'file=', 'template=', 'eventListener=eventListenerMarker.xml', 'templateListener=templateListenerMarker.xml'];
    foreach (['update:1.2.*', 'update:1.1.*', 'update:1.0.*', 'install:'] as $b) t(count(array_diff($need13, $blocks[$b])) === 0, "package.xml: block $b imports everything new in 1.3.0");
    t(in_array('templateListener=templateListenerLogin.xml', $blocks['update:1.2.*'], true), 'package.xml: 1.2.* block also re-imports the 1.2.1 login listener (1.2.0 → 1.3.0)');
    t(in_array('userOption=', $blocks['update:1.1.*'], true) && in_array('eventListener=eventListenerLogin.xml', $blocks['update:1.1.*'], true), 'package.xml: 1.1.* block still brings the 1.2.0 parts (1.1 → 1.3)');
    foreach ($blocks as $b => $list) foreach ($list as $inst) if (preg_match('~=(.+\.xml)$~', $inst, $mm)) t(is_file($pkg . '/' . $mm[1]), "package.xml: $b file exists: {$mm[1]}");
    $bs = (string)file_get_contents(dirname(__DIR__) . '/build.sh');
    t(str_contains($bs, 'templateListenerMarker.xml') && str_contains($bs, 'eventListenerMarker.xml'), 'build.sh: copies the new listener files');
    $opt = new \DOMDocument(); $opt->load($pkg . '/option.xml');
    $pat = null; foreach ($opt->getElementsByTagName('option') as $o) if ($o->getAttribute('name') === 'vrcnexus_calendar_key') $pat = $o->getElementsByTagName('validationpattern')->item(0)->textContent;
    $mk = static fn (string $v): bool => preg_match('~' . $pat . '~', $v) === 1;
    t($pat !== null && $mk('') && $mk($plain) && $mk($enc) && !$mk('gns_' . str_repeat('a', 40)) && !$mk($plain . 'x') && !$mk("$plain\n<x>") && !$mk('gnk_short'), 'option pattern: empty, gnk_ key or v1: value only');

    // ================= xmllint of all XML =================
    $xsd = getenv('WOLTLAB_XSD');
    if ($xsd && is_dir($xsd) && trim((string)shell_exec('command -v xmllint')) !== '') {
        $map = ['package' => 'package', 'bbcode' => 'bbcode', 'option' => 'option', 'userOption' => 'userOption', 'userMenu' => 'userMenu', 'page' => 'page', 'objectType' => 'objectType', 'box' => 'box', 'cronjob' => 'cronjob',
            'templateListenerLogin' => 'templateListener', 'templateListenerMarker' => 'templateListener', 'eventListenerLogin' => 'eventListener', 'eventListenerMarker' => 'eventListener', 'language/de' => 'language', 'language/en' => 'language'];
        foreach ($map as $f => $x) {
            $out = []; exec('xmllint --noout --schema ' . escapeshellarg("$xsd/$x.xsd") . ' ' . escapeshellarg("$pkg/$f.xml") . ' 2>&1', $out, $rc);
            t($rc === 0, "xmllint $f.xml ($x.xsd)" . ($rc ? ': ' . implode(' | ', $out) : ''));
        }
    } else {
        echo "skip xmllint (set WOLTLAB_XSD=<folder with the WoltLab XSDs, types.xsd imported locally>)\n";
    }

    exec('rm -rf ' . escapeshellarg(WCF_DIR));
    echo $fails === 0 ? "\nALL OK\n" : "\n$fails FAILED\n";
    exit($fails === 0 ? 0 : 1);
}

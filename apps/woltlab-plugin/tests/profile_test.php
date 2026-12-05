<?php
/**
 * Tests for the profile cards and BBCode buttons (com.ghostnode.vrcnexus 1.2.0) – plain PHP, mocks only, no WoltLab installation.
 *
 *   php apps/woltlab-plugin/tests/profile_test.php
 *
 * The WoltLab template engine is replaced by a stand-in that records template name and variables and renders a small
 * HTML string through StringUtil::encodeHTML (WoltLab's compiler encodes every {$var} the same way; {@…} would be raw –
 * the templates are checked below for not using it).
 */

namespace wcf\util {
    class StringUtil
    {
        public static function trim($s): string { return \trim((string)$s); }
        public static function encodeHTML($s): string { return \htmlspecialchars((string)$s, \ENT_QUOTES, 'UTF-8'); }
        public static function decodeHTML($s): string { return \htmlspecialchars_decode((string)$s, \ENT_QUOTES); }
        public static function getAnchorTag($u, $t): string { return '<a href="' . self::encodeHTML($u) . '">' . self::encodeHTML($t) . '</a>'; }
    }
}
namespace wcf\data\user { class User { public function __construct(public int $userID) {} } }
namespace wcf\data\user\option { class UserOption {} }
namespace wcf\system\option\user { interface IUserOptionOutput { public function getOutput(\wcf\data\user\User $user, \wcf\data\user\option\UserOption $option, $value); } }
namespace wcf\system\bbcode {
    abstract class AbstractBBCode {}
    class BBCodeParser { public function __construct(public string $type = 'text/html') {} public function getOutputType(): string { return $this->type; } }
}
namespace wcf\system\io { final class HttpFactory { public static function makeClientWithTimeout(float $t): object { throw new \RuntimeException('no network in tests'); } } }
namespace wcf\system {
    final class WCF
    {
        public static ?\PDO $pdo = null;
        public static array $rendered = [];
        public static function getTPL(): object
        {
            return new class {
                public function fetch(string $name, string $app = 'wcf', array $v = [], bool $sandbox = false): string
                {
                    WCF::$rendered[] = [$name, $v];
                    $e = static fn ($x) => \wcf\util\StringUtil::encodeHTML($x);
                    if ($name === 'vrcNexusProfileCard') {
                        return '<div class="vrcNexusProfileCard">VRChat' . ($v['vrcName'] !== '' ? ' · ' . $e($v['vrcName']) : '') . ($v['vrcOnline'] ? ' ●online' : '')
                            . ' ' . $e($v['vrcShortID']) . ' <a href="' . $e($v['vrcURL']) . '" rel="nofollow ugc noopener">open</a></div>';
                    }
                    return '<div class="vrcNexusCard"><a href="' . $e($v['vrcURL']) . '" rel="nofollow ugc noopener">' . $e($v['vrcInfo']['name'] ?? $v['vrcID']) . '</a> ' . $e($v['vrcKind']) . '</div>';
                }
            };
        }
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
                    };
                }
            };
        }
        public static function getLanguage(): object { return new class { public function get(string $k): string { return $k; } }; }
    }
}

namespace {
    use wcf\data\user\option\UserOption;
    use wcf\data\user\User;
    use wcf\system\WCF;

    if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
    \define('TIME_NOW', time());
    \define('WCF_DIR', sys_get_temp_dir() . '/');
    $pkg = dirname(__DIR__) . '/com.ghostnode.vrcnexus';
    $lib = $pkg . '/files/lib';
    require $lib . '/system/vrcnexus/VrcNexusAccount.class.php';
    require $lib . '/system/vrcnexus/VrcNexusInfo.class.php';
    require $lib . '/system/bbcode/VrcNexusBBCode.class.php';
    require $lib . '/system/option/user/VrcNexusVrchatUserOptionOutput.class.php';
    require $lib . '/system/option/user/VrcNexusVrcgroupUserOptionOutput.class.php';

    $fails = 0;
    function t(bool $ok, string $name): void { global $fails; echo ($ok ? "ok   " : "FAIL ") . $name . "\n"; if (!$ok) $fails++; }

    WCF::$pdo = new \PDO('sqlite::memory:', null, null, [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
    WCF::$pdo->exec("CREATE TABLE wcf1_vrcnexus_link (userID INTEGER PRIMARY KEY, siteUserID INTEGER, siteName TEXT DEFAULT '', token TEXT DEFAULT '', onlineState INTEGER DEFAULT -1,
        vrchatName TEXT DEFAULT '', vrchatURL TEXT DEFAULT '', profileURL TEXT DEFAULT '', isValid INTEGER DEFAULT 1, linkTime INTEGER DEFAULT 0, checkTime INTEGER DEFAULT 0)");
    $ins = WCF::$pdo->prepare('INSERT INTO wcf1_vrcnexus_link (userID, siteUserID, vrchatName, onlineState, isValid, checkTime) VALUES (?,?,?,?,?,?)');
    $ins->execute([1, 11, 'Luna <b>VR</b>', 1, 1, TIME_NOW]);      // released, online, fresh
    $ins->execute([2, 12, 'Old', 1, 1, TIME_NOW - 99999]);          // stale cache
    $ins->execute([3, 13, 'Gone', 1, 0, TIME_NOW]);                 // link invalid

    $uid = 'usr_aaaaaaaa-1111-2222-3333-444444444444';
    $gid = 'grp_aaaaaaaa-1111-2222-3333-444444444444';
    $user = new \wcf\system\option\user\VrcNexusVrchatUserOptionOutput();
    $group = new \wcf\system\option\user\VrcNexusVrcgroupUserOptionOutput();
    $opt = new UserOption();

    // ---------- user card ----------
    $h = $user->getOutput(new User(9), $opt, 'https://vrchat.com/home/user/' . strtoupper($uid));
    t(str_contains($h, 'href="https://vrchat.com/home/user/' . $uid . '"') && str_contains($h, 'nofollow ugc noopener'), 'user card: link to vrchat.com, rel nofollow ugc noopener');
    t(str_contains($h, 'usr_aaaaaaaa…4444') && !str_contains($h, $uid . ' '), 'user card: ID shortened');
    t(!str_contains($h, '●online') && !str_contains($h, ' · '), 'user card: no linked account → no name, no online marker');
    $h = $user->getOutput(new User(1), $opt, $uid);
    t(str_contains($h, '●online') && str_contains($h, 'Luna &lt;b&gt;VR&lt;/b&gt;') && !str_contains($h, '<b>'), 'user card: name + online from link cache, HTML escaped');
    t(!str_contains($user->getOutput(new User(2), $opt, $uid), 'Old'), 'user card: stale cache is not shown');
    t(!str_contains($user->getOutput(new User(3), $opt, $uid), 'Gone'), 'user card: invalid link is not shown');
    t($user->getOutput(new User(1), $opt, '"><script>alert(1)</script>') === '' && $user->getOutput(new User(1), $opt, '') === '' && $user->getOutput(new User(1), $opt, 'https://evil.example/usr_x') === '', 'user card: invalid value → no output');
    $h = $user->getOutput(new User(9), $opt, 'https://evil.example/home/user/' . $uid);
    t(str_contains($h, 'href="https://vrchat.com/home/user/' . $uid . '"') && !str_contains($h, 'evil'), 'user card: foreign host in the value never reaches the link');

    // ---------- group card ----------
    $h = $group->getOutput(new User(9), $opt, 'https://vrchat.com/home/group/' . $gid);
    t(str_contains($h, 'href="https://vrchat.com/home/group/' . $gid . '"') && str_contains($h, 'nofollow ugc noopener') && str_contains($h, 'group'), 'group card: link to vrchat.com/home/group/…');
    t($group->getOutput(new User(9), $opt, $gid) !== '' && $group->getOutput(new User(9), $opt, $uid) === '' && $group->getOutput(new User(9), $opt, '<img src=x>') === '' && $group->getOutput(new User(9), $opt, '') === '', 'group card: only grp_ IDs, others → no output');

    // ---------- BBCode ----------
    $bb = (new \ReflectionClass(\wcf\system\bbcode\VrcNexusBBCode::class))->newInstanceWithoutConstructor();
    $p = new \wcf\system\bbcode\BBCodeParser();
    $h = $bb->getParsedTag(['name' => 'vrcgroup', 'attributes' => []], $gid, [], $p);
    t(str_contains($h, 'https://vrchat.com/home/group/' . $gid), 'BBCode [vrcgroup]: card for the ID in the content');
    $h = $bb->getParsedTag(['name' => 'vrcworld', 'attributes' => ['https://evil.example/x?wrld_aaaaaaaa-1111-2222-3333-444444444444']], '', [], $p);
    t(str_contains($h, 'href="https://vrchat.com/home/world/wrld_aaaaaaaa-1111-2222-3333-444444444444"') && !str_contains($h, 'evil'), 'BBCode: link always rebuilt on vrchat.com');
    $h = $bb->getParsedTag(['name' => 'vrcavatar', 'attributes' => []], '<script>alert(1)</script>', [], $p);
    t(!str_contains($h, '<script') && !str_contains($h, 'href'), 'BBCode: invalid content is escaped, no link');
    t(str_contains($bb->getParsedTag(['name' => 'vrcworld', 'attributes' => []], 'wrld_aaaaaaaa-1111-2222-3333-444444444444', [], new \wcf\system\bbcode\BBCodeParser('text/plain')), '<a href="https://vrchat.com/home/world/'), 'BBCode: non-HTML output = plain anchor');

    // ---------- XML patterns ----------
    $uo = new \DOMDocument(); $uo->load($pkg . '/userOption.xml');
    $pat = [];
    foreach ($uo->getElementsByTagName('option') as $o) $pat[$o->getAttribute('name')] = $o->getElementsByTagName('validationpattern')->item(0)->textContent;
    $m = static fn (string $name, string $v): bool => preg_match('~' . $pat[$name] . '~', $v) === 1;
    t(isset($pat['vrcnexusVrcgroup']) && isset($pat['vrcnexusVrchat']), 'userOption.xml: both fields present');
    t($m('vrcnexusVrcgroup', '') && $m('vrcnexusVrcgroup', $gid) && $m('vrcnexusVrcgroup', 'https://vrchat.com/home/group/' . $gid) && $m('vrcnexusVrcgroup', 'https://vrchat.com/home/group/' . $gid . '/'), 'group pattern: accepts empty, ID, vrchat.com link');
    t(!$m('vrcnexusVrcgroup', $uid) && !$m('vrcnexusVrcgroup', 'https://evil.example/home/group/' . $gid) && !$m('vrcnexusVrcgroup', 'http://vrchat.com/home/group/' . $gid)
        && !$m('vrcnexusVrcgroup', 'https://vrchat.com.evil.example/home/group/' . $gid) && !$m('vrcnexusVrcgroup', $gid . '"><script>') && !$m('vrcnexusVrcgroup', "$gid\n<x>") && !$m('vrcnexusVrcgroup', 'javascript:alert(1)'), 'group pattern: rejects other types, foreign hosts, http, trailing junk');
    $bbx = new \DOMDocument(); $bbx->load($pkg . '/bbcode.xml');
    $buttons = 0;
    foreach ($bbx->getElementsByTagName('bbcode') as $b) {
        $icon = $b->getElementsByTagName('wysiwygicon')->item(0); $label = $b->getElementsByTagName('buttonlabel')->item(0);
        if ($icon && $label && !str_contains($icon->textContent, '.') && str_starts_with($label->textContent, 'wcf.editor.button.vrc')) $buttons++;
    }
    t($buttons === 3, 'bbcode.xml: three editor buttons (icon + buttonlabel)');

    // ---------- templates: no raw output, only vrchat.com targets ----------
    foreach (['vrcNexusCard', 'vrcNexusProfileCard'] as $tpl) {
        $src = (string)file_get_contents($pkg . '/templates/' . $tpl . '.tpl');
        t(!str_contains($src, '{@') && !str_contains($src, '|unescaped'), "$tpl.tpl: no raw output ({@…})");
        preg_match_all('~href="([^"]*)"~', $src, $hrefs);
        t(count($hrefs[1]) > 0 && count(array_diff($hrefs[1], ['{$vrcURL}'])) === 0, "$tpl.tpl: every link is the validated {\$vrcURL}");
        preg_match_all('~<a [^>]*>~', $src, $as);
        $okRel = true; foreach ($as[0] as $a) if (!str_contains($a, 'rel="nofollow ugc noopener"')) $okRel = false;
        t($okRel, "$tpl.tpl: every link has rel=\"nofollow ugc noopener\"");
    }

    // ---------- language files ----------
    foreach (['de', 'en'] as $lg) {
        $d = new \DOMDocument(); $d->load($pkg . "/language/$lg.xml");
        $keys = []; foreach ($d->getElementsByTagName('item') as $i) $keys[] = $i->getAttribute('name');
        $need = ['wcf.vrcnexus.profile.open.card', 'wcf.editor.button.vrcworld', 'wcf.editor.button.vrcavatar', 'wcf.editor.button.vrcgroup', 'wcf.user.option.vrcnexusVrcgroup', 'wcf.user.option.vrcnexusVrcgroup.description'];
        t(count(array_diff($need, $keys)) === 0 && count($keys) === count(array_unique($keys)), "language $lg: new strings present, no duplicates");
    }

    // ---------- xmllint of all XML ----------
    $xsd = getenv('WOLTLAB_XSD');
    if ($xsd && is_dir($xsd) && trim((string)shell_exec('command -v xmllint')) !== '') {
        $map = ['package' => 'package', 'bbcode' => 'bbcode', 'option' => 'option', 'userOption' => 'userOption', 'userMenu' => 'userMenu', 'page' => 'page', 'objectType' => 'objectType', 'box' => 'box', 'cronjob' => 'cronjob', 'language/de' => 'language', 'language/en' => 'language'];
        foreach ($map as $f => $x) {
            $out = []; exec('xmllint --noout --schema ' . escapeshellarg("$xsd/$x.xsd") . ' ' . escapeshellarg("$pkg/$f.xml") . ' 2>&1', $out, $rc);
            t($rc === 0, "xmllint $f.xml ($x.xsd)" . ($rc ? ': ' . implode(' | ', $out) : ''));
        }
    } else {
        echo "skip xmllint (set WOLTLAB_XSD=<folder with the WoltLab 6.0 XSDs, types.xsd imported locally>)\n";
    }

    echo $fails === 0 ? "\nAll tests passed.\n" : "\n$fails FAILED\n";
    exit($fails === 0 ? 0 : 1);
}

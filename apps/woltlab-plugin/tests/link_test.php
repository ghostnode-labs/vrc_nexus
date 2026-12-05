<?php
/**
 * Tests for the GhostNode coupling of the WoltLab package (com.ghostnode.vrcnexus 1.1.0/1.2.0; profile cards: see profile_test.php) – mocks only, no real accounts.
 *
 *   php apps/woltlab-plugin/tests/link_test.php                       unit parts (cleaning, token encryption, storage, output)
 *   GHOSTNODE_WEB=/path/to/ghostenode php apps/woltlab-plugin/tests/link_test.php
 *                                                                      + end-to-end against a throw-away copy of the website
 *                                                                        (built-in PHP server, SQLite in a temp folder)
 *
 * WoltLab itself is not loaded: small stand-ins for WCF::getDB(), StringUtil, JSON, HttpFactory (Guzzle) and the language
 * object. What these tests cannot show (real WoltLab installation, PIPs, templates, ACP) is listed as "unsicher" in the README.
 */

namespace GuzzleHttp\Psr7 {
    class Request
    {
        public function __construct(public string $method, public string $uri, public array $headers = [], public string $body = '')
        {
        }
    }
}

namespace wcf\util {
    class StringUtil
    {
        public static function trim($s): string { return \trim((string)$s); }
        public static function encodeHTML($s): string { return \htmlspecialchars((string)$s, \ENT_QUOTES, 'UTF-8'); }
    }
    class JSON
    {
        public static function encode($v): string { return \json_encode($v, \JSON_THROW_ON_ERROR); }
        public static function decode(string $s) { return \json_decode($s, true, 512, \JSON_THROW_ON_ERROR); }
    }
}

namespace wcf\data\user { class User { public function __construct(public int $userID) {} } }
namespace wcf\data\user\option { class UserOption {} }
namespace wcf\system\option\user { interface IUserOptionOutput { public function getOutput(\wcf\data\user\User $user, \wcf\data\user\option\UserOption $option, $value); } }

namespace wcf\system\io {
    /** Guzzle stand-in: sends with cURL; https://ghostnode.test is mapped to the local test server */
    final class HttpFactory
    {
        public static string $map = '';
        public static array $log = [];
        public static function makeClientWithTimeout(float $t): object
        {
            return new class {
                public function send(\GuzzleHttp\Psr7\Request $r, array $o = []): object
                {
                    HttpFactory::$log[] = $r->method . ' ' . $r->uri;
                    $url = HttpFactory::$map !== '' ? \str_replace('https://ghostnode.test', HttpFactory::$map, $r->uri) : $r->uri;
                    $ch = \curl_init($url);
                    $h = []; foreach ($r->headers as $k => $v) $h[] = $k . ': ' . $v;
                    \curl_setopt_array($ch, [\CURLOPT_CUSTOMREQUEST => $r->method, \CURLOPT_RETURNTRANSFER => true, \CURLOPT_HTTPHEADER => $h, \CURLOPT_TIMEOUT => 20]);
                    if ($r->body !== '') \curl_setopt($ch, \CURLOPT_POSTFIELDS, $r->body);
                    $body = (string)\curl_exec($ch); $code = (int)\curl_getinfo($ch, \CURLINFO_HTTP_CODE); \curl_close($ch);
                    if ($code === 0) throw new \RuntimeException('no connection');
                    return new class($code, $body) {
                        public function __construct(private int $c, private string $b) {}
                        public function getStatusCode(): int { return $this->c; }
                        public function getBody(): string { return $this->b; }
                    };
                }
            };
        }
    }
}

namespace wcf\system {
    /** WCF stand-in: SQLite database with the package's table, language returns the key */
    final class WCF
    {
        public static ?\PDO $pdo = null;
        public static function getDB(): object
        {
            return new class {
                public function prepare(string $sql, int $limit = 0): object
                {
                    if ($limit > 0) $sql .= ' LIMIT ' . $limit;
                    $st = WCF::$pdo->prepare($sql);
                    return new class($st) {
                        public function __construct(private \PDOStatement $st) {}
                        public function execute(array $p = []): void { $this->st->execute($p); }
                        public function fetchArray() { return $this->st->fetch(\PDO::FETCH_ASSOC); }
                        public function fetchSingleColumn() { $v = $this->st->fetchColumn(); $this->st->closeCursor(); return $v; }
                        public function fetchList(string $c): array { return \array_column($this->st->fetchAll(\PDO::FETCH_ASSOC), $c); }
                    };
                }
                public function beginTransaction(): void { WCF::$pdo->beginTransaction(); }
                public function commitTransaction(): void { WCF::$pdo->commit(); }
            };
        }
        /** template stand-in: a small HTML string with the same escaping the WoltLab compiler applies to {$var} */
        public static function getTPL(): object
        {
            return new class {
                public function fetch(string $n, string $a = 'wcf', array $v = []): string
                {
                    $e = static fn ($x) => \htmlspecialchars((string)$x, \ENT_QUOTES, 'UTF-8');
                    return '<a href="' . $e($v['vrcURL'] ?? '') . '" rel="nofollow ugc noopener">' . $e($v['vrcName'] ?? '') . '</a>' . (!empty($v['vrcOnline']) ? 'wcf.vrcnexus.online.now' : '');
                }
            };
        }
        public static function getLanguage(): object { return new class { public function get(string $k): string { return $k; } }; }
    }
}

namespace {
    use wcf\system\io\HttpFactory;
    use wcf\system\vrcnexus\VrcNexusAccount;
    use wcf\system\WCF;

    if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
    \define('TIME_NOW', time());
    \define('SIGNATURE_SECRET', bin2hex(random_bytes(20)));   // throw-away test value
    \define('VRCNEXUS_SITE_URL', 'https://ghostnode.test/');
    $root = dirname(__DIR__) . '/com.ghostnode.vrcnexus/files/lib';
    require $root . '/system/vrcnexus/VrcNexusAccount.class.php';
    require $root . '/system/option/user/VrcNexusVrchatUserOptionOutput.class.php';

    $fails = 0; $n = 0;
    function t(bool $ok, string $name): void { global $fails, $n; $n++; echo ($ok ? "ok   " : "FAIL ") . $name . "\n"; if (!$ok) $fails++; }

    WCF::$pdo = new \PDO('sqlite::memory:', null, null, [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
    // same columns as files/acp/database/install_com.ghostnode.vrcnexus.php
    WCF::$pdo->exec("CREATE TABLE wcf1_vrcnexus_link (userID INTEGER PRIMARY KEY, siteUserID INTEGER NOT NULL UNIQUE, siteName VARCHAR(100) NOT NULL DEFAULT '', token TEXT NOT NULL,
        onlineState TINYINT NOT NULL DEFAULT -1, vrchatName VARCHAR(100) NOT NULL DEFAULT '', vrchatURL VARCHAR(255) NOT NULL DEFAULT '', profileURL VARCHAR(255) NOT NULL DEFAULT '',
        isValid TINYINT NOT NULL DEFAULT 1, linkTime INTEGER NOT NULL DEFAULT 0, checkTime INTEGER NOT NULL DEFAULT 0)");
    WCF::$pdo->exec("CREATE TABLE wcf1_user (userID INTEGER PRIMARY KEY, authData VARCHAR(191) NOT NULL DEFAULT '')");   // 1.2.0: saveLink() also checks authData

    // ---------- configuration ----------
    t(VrcNexusAccount::siteUrl() === 'https://ghostnode.test', 'site address: trailing / removed');
    t(!VrcNexusAccount::isConfigured(), 'without client id/secret: not configured');
    \define('VRCNEXUS_CLIENT_ID', 'gnc_' . str_repeat('ab', 12));
    \define('VRCNEXUS_CLIENT_SECRET', 'gns_test');
    t(VrcNexusAccount::isConfigured(), 'with site, client id and secret: configured');

    // ---------- cleaning of website answers ----------
    $c = VrcNexusAccount::clean(['id' => 5, 'name' => " Luna\n<b>x</b> ", 'online' => true, 'vrchat' => ['name' => 'LunaVR', 'url' => 'https://vrchat.com/home/user/usr_aaaaaaaa-1111-2222-3333-444444444444'], 'profile_url' => 'https://ghostnode.test/u/luna', 'email' => 'x@example.org', 'nsfw' => true]);
    t($c['id'] === 5 && $c['online'] === 1 && $c['vrchatName'] === 'LunaVR' && $c['profileURL'] === 'https://ghostnode.test/u/luna', 'clean: known fields kept');
    t(!isset($c['email']) && !isset($c['nsfw']) && count($c) === 6, 'clean: unknown fields (e-mail, 18+) dropped');
    t(VrcNexusAccount::clean(['id' => 5, 'online' => null])['online'] === -1 && VrcNexusAccount::clean(['id' => 5])['online'] === -1, 'clean: online not released → -1');
    t(VrcNexusAccount::clean(['id' => 5, 'online' => false])['online'] === 0, 'clean: offline → 0');
    $bad = VrcNexusAccount::clean(['id' => 5, 'vrchat' => ['url' => 'javascript:alert(1)'], 'profile_url' => 'javascript:alert(1)//u/abc']);
    t($bad['vrchatURL'] === '' && $bad['profileURL'] === '', 'clean: foreign/unsafe links dropped');
    t(VrcNexusAccount::clean(['id' => 5, 'vrchat' => ['url' => 'https://evil.example/home/user/usr_aaaaaaaa-1111-2222-3333-444444444444']])['vrchatURL'] === '', 'clean: VRChat link only to vrchat.com');
    t(VrcNexusAccount::clean(['name' => 'x']) === null && VrcNexusAccount::clean(null) === null && VrcNexusAccount::clean(['id' => 0]) === null, 'clean: without id → null');

    // ---------- token at rest ----------
    $tok = 'gno_' . bin2hex(random_bytes(20));
    $enc = VrcNexusAccount::encrypt($tok);
    t(strpos($enc, $tok) === false && strpos($enc, 'v1:') === 0, 'token stored encrypted, never in plain text');
    t(VrcNexusAccount::decrypt($enc) === $tok, 'token decrypts');
    t(VrcNexusAccount::encrypt($tok) !== $enc, 'new IV per encryption');
    $raw = base64_decode(substr($enc, 3)); $raw[30] = chr(ord($raw[30]) ^ 1);
    t(VrcNexusAccount::decrypt('v1:' . base64_encode($raw)) === '', 'tampered token is rejected (GCM)');
    t(VrcNexusAccount::decrypt($tok) === '' && VrcNexusAccount::decrypt('v1:xx') === '', 'plain/garbage values are not accepted');

    // ---------- profile field ----------
    $out = new \wcf\system\option\user\VrcNexusVrchatUserOptionOutput();
    $html = $out->getOutput(new \wcf\data\user\User(1), new \wcf\data\user\option\UserOption(), 'https://vrchat.com/home/user/USR_AAAAAAAA-1111-2222-3333-444444444444');
    t(strpos($html, 'href="https://vrchat.com/home/user/usr_aaaaaaaa-1111-2222-3333-444444444444"') !== false && strpos($html, 'nofollow') !== false, 'profile field: link to the VRChat profile');
    t($out->getOutput(new \wcf\data\user\User(1), new \wcf\data\user\option\UserOption(), '"><script>alert(1)</script>') === '', 'profile field: invalid value → no output');
    $xml = (string)file_get_contents(dirname(__DIR__) . '/com.ghostnode.vrcnexus/userOption.xml');
    preg_match('~<validationpattern><!\[CDATA\[(.*?)\]\]>~', $xml, $vp);
    t(isset($vp[1]) && preg_match('~' . $vp[1] . '~', 'usr_aaaaaaaa-1111-2222-3333-444444444444') === 1 && preg_match('~' . $vp[1] . '~', 'https://vrchat.com/home/user/usr_aaaaaaaa-1111-2222-3333-444444444444') === 1
        && preg_match('~' . $vp[1] . '~', 'javascript:alert(1)') === 0 && preg_match('~' . $vp[1] . '~', '') === 1, 'userOption.xml: pattern accepts ID/link/empty, rejects other text');

    // ---------- end-to-end with the website (optional) ----------
    $web = (string)getenv('GHOSTNODE_WEB');
    if ($web === '' || !is_file($web . '/api.php')) {
        echo "skip end-to-end: set GHOSTNODE_WEB to a checkout of the website\n";
    } else {
        $tmp = sys_get_temp_dir() . '/gnwolt-' . bin2hex(random_bytes(4));
        mkdir($tmp . '/data', 0700, true);
        $setup = <<<'PHP'
<?php
define('DATA_DIR', $argv[2] . '/data'); $_SERVER['REMOTE_ADDR'] = '127.0.0.1';
require $argv[1] . '/inc/core/pages.php'; require $argv[1] . '/inc/modules/me.php'; require $argv[1] . '/inc/modules/oauth.php'; require $argv[1] . '/inc/modules/vrchat.php';
me_schema(); oa_schema(); oidc_schema(); set_setting('site_url', 'https://ghostnode.test');
site_db()->prepare('INSERT INTO roles (name) VALUES (?)')->execute(['WoltT']); $r = (int)site_db()->lastInsertId();
$a = auth_create('wa', 'Test-Passwort-123!', $r, 'Anna Forum'); $b = auth_create('wb', 'Test-Passwort-123!', $r, 'Bea Forum');
vrc_db()->prepare('INSERT INTO accounts (user_id, vrc_id, display_name, cookies, connected_at) VALUES (?, ?, ?, ?, ?)')->execute([$a, 'usr_aaaaaaaa-1111-2222-3333-444444444444', 'AnnaVR', '', time()]);
vrc_db()->prepare('INSERT INTO client_state (user_id, client_id, updated, state) VALUES (?, 0, ?, ?)')->execute([$a, time(), json_encode(['running' => true, 'world_name' => 'Geheim'])]);
me_profile_save($a, ['public' => 1, 'slug' => 'anna-forum', 'pub' => ['online', 'vrc_name']]);
me_profile_save($b, ['public' => 0, 'pub' => []]);
[$app, $secret] = oa_app_create($a, 'Forum', 'https://forum.example/index.php?vrc-nexus-link/', true);
$tok = function (int $uid) use ($app, $secret) { $c = oa_issue_code($app, $uid, ['presence'], 'https://forum.example/index.php?vrc-nexus-link/', ''); return oa_token(['grant_type' => 'authorization_code', 'code' => $c, 'client_id' => $app['client_id'], 'client_secret' => $secret, 'redirect_uri' => 'https://forum.example/index.php?vrc-nexus-link/'])['access_token']; };
echo json_encode(['a' => $tok($a), 'b' => $tok($b), 'a2' => $tok($a), 'ida' => $a, 'idb' => $b, 'flip' => 'UPDATE client_state SET state = \'{"running":false}\' WHERE user_id = ' . $a]);
PHP;
        file_put_contents($tmp . '/setup.php', $setup);
        $s = json_decode((string)shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($tmp . '/setup.php') . ' ' . escapeshellarg($web) . ' ' . escapeshellarg($tmp)), true);
        t(is_array($s) && isset($s['a']), 'website copy set up (test accounts, OAuth app, tokens with scope "presence")');
        $router = $tmp . '/router.php';
        file_put_contents($router, '<?php define("DATA_DIR", ' . var_export($tmp . '/data', true) . '); chdir(' . var_export($web, true) . '); $f = ltrim(parse_url($_SERVER["REQUEST_URI"], PHP_URL_PATH), "/"); if (!in_array($f, ["api.php", "oauth.php"], true)) { http_response_code(404); exit; } $_SERVER["SCRIPT_NAME"] = "/" . $f; require $f;');
        $sock = stream_socket_server('tcp://127.0.0.1:0'); $port = (int)explode(':', stream_socket_get_name($sock, false))[1]; fclose($sock);
        $proc = proc_open([PHP_BINARY, '-S', '127.0.0.1:' . $port, $router], [1 => ['file', $tmp . '/srv.log', 'a'], 2 => ['file', $tmp . '/srv.log', 'a']], $pipes);
        for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', $port); $i++) usleep(100000);
        HttpFactory::$map = 'http://127.0.0.1:' . $port;
        try {
            $pa = VrcNexusAccount::presence($s['a']);
            t($pa !== null && $pa['id'] === $s['ida'] && $pa['name'] === 'Anna Forum' && $pa['online'] === 1 && $pa['vrchatName'] === 'AnnaVR' && $pa['vrchatURL'] === '', 'presence from the website: only released fields ' . json_encode($pa));
            t(str_ends_with($pa['profileURL'], '/u/anna-forum'), 'presence: profile page address');
            $pb = VrcNexusAccount::presence($s['b']);
            t($pb !== null && $pb['online'] === -1 && $pb['profileURL'] === '' && $pb['vrchatName'] === '', 'presence: nothing released → only name');
            t(VrcNexusAccount::presence('gno_' . str_repeat('0', 40)) === null, 'presence: unknown token → null');
            t(VrcNexusAccount::saveLink(1, $pa, $s['a']), 'link stored for forum user 1');
            t(!VrcNexusAccount::saveLink(2, $pa, $s['a2']), 'same GhostNode account cannot be linked to a second forum user');
            VrcNexusAccount::revoke($s['a2']);
            t(VrcNexusAccount::presence($s['a2']) === null, 'refused second link: its token is revoked on the website');
            t(VrcNexusAccount::saveLink(2, $pb, $s['b']), 'link stored for forum user 2');
            $row = VrcNexusAccount::getLink(1);
            t($row && strpos((string)$row['token'], $s['a']) === false && VrcNexusAccount::decrypt((string)$row['token']) === $s['a'], 'database holds only the encrypted token');
            t(VrcNexusAccount::onlineUserIDs() === [1], 'online box: only user 1 (online released and in VRChat)');
            $out = new \wcf\system\option\user\VrcNexusVrchatUserOptionOutput();
            t(strpos($out->getOutput(new \wcf\data\user\User(1), new \wcf\data\user\option\UserOption(), 'usr_aaaaaaaa-1111-2222-3333-444444444444'), 'wcf.vrcnexus.online.now') !== false, 'profile field shows "in VRChat" for user 1');
            t(strpos($out->getOutput(new \wcf\data\user\User(2), new \wcf\data\user\option\UserOption(), 'usr_bbbbbbbb-1111-2222-3333-444444444444'), 'wcf.vrcnexus.online.now') === false, 'profile field: no marker for user 2');
            // VRChat closed → after the cronjob the box is empty
            shell_exec(escapeshellarg(PHP_BINARY) . ' -r ' . escapeshellarg('define("DATA_DIR", ' . var_export($tmp . '/data', true) . '); $_SERVER["REMOTE_ADDR"]="127.0.0.1"; require ' . var_export($web . '/inc/core/pages.php', true) . '; require ' . var_export($web . '/inc/modules/vrchat.php', true) . '; vrc_db()->exec(' . var_export($s['flip'], true) . ');'));
            HttpFactory::$log = [];
            VrcNexusAccount::refreshAll();
            t(count(array_filter(HttpFactory::$log, fn($l) => str_contains($l, 'presence/batch'))) === 1, 'cronjob: one batch request for all links');
            t(VrcNexusAccount::onlineUserIDs() === [] && (int)VrcNexusAccount::getLink(1)['onlineState'] === 0, 'cronjob: VRChat closed → offline, box empty');
            // person removes the forum on the website → marked invalid, not deleted
            VrcNexusAccount::revoke($s['b']);
            VrcNexusAccount::refreshAll();
            $l2 = VrcNexusAccount::getLink(2);
            t($l2 && (int)$l2['isValid'] === 0 && (int)$l2['onlineState'] === -1, 'cronjob: revoked on the website → link marked invalid ("link again")');
            // remove the link in the forum → token revoked on the website
            VrcNexusAccount::deleteLink(1);
            t(VrcNexusAccount::getLink(1) === null && VrcNexusAccount::presence($s['a']) === null, 'unlink in the forum: row deleted and token revoked on the website');
        } finally {
            proc_terminate($proc);
        }
    }

    echo ($fails ? "\n✖ $fails of $n failed\n" : "\n✔ $n tests passed\n");
    exit($fails ? 1 : 0);
}

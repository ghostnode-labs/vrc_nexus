<?php
/**
 * Tests for "Mit GhostNode anmelden" (com.ghostnode.vrcnexus 1.2.0) – mocks only, no real accounts, no network.
 *
 *   php apps/woltlab-plugin/tests/login_test.php
 *
 * WoltLab itself is not loaded: small stand-ins for WCF (SQLite database, session, user, language), the OAuth base action,
 * LinkHandler, EventHandler, HttpFactory (fake website: JWKS, presence, revoke) and the exceptions. A throw-away RSA key
 * plays the website's id_token key. What this cannot show (real WoltLab installation, PIPs, templates, the real
 * AbstractOauth2Action/RegisterForm) is listed as "unsure" in the README.
 */

namespace GuzzleHttp\Psr7 {
    class Request
    {
        public function __construct(public string $method, public string $uri, public array $headers = [], public string $body = '')
        {
        }
    }
}

namespace Psr\Http\Message { interface ResponseInterface {} }

namespace Laminas\Diactoros\Response {
    final class RedirectResponse implements \Psr\Http\Message\ResponseInterface
    {
        public function __construct(public string $url) {}
        public function getHeaderLine(string $h): string { return \strtolower($h) === 'location' ? $this->url : ''; }
        public function withHeader(string $h, string $v): self { return new self($v); }
    }
}

namespace wcf\util {
    class StringUtil { public static function trim($s): string { return \trim((string)$s); } }
    class JSON
    {
        public static function encode($v): string { return \json_encode($v, \JSON_THROW_ON_ERROR); }
        public static function decode(string $s) { return \json_decode($s, true, 512, \JSON_THROW_ON_ERROR); }
    }
    class UserUtil
    {
        public static function getIpAddress(): string { return '::ffff:7f00:1'; }
        public static function getUserAgent(): string { return 'login_test'; }
    }
}

namespace wcf\system\exception {
    class NamedUserException extends \Exception {}
    class IllegalLinkException extends \Exception {}
}

namespace wcf\system\io {
    /** fake website: answers by URL, records every request */
    final class HttpFactory
    {
        public static array $log = [];
        public static array $revoked = [];
        public static array $jwks = ['keys' => []];
        /** token => presence answer */
        public static array $presence = [];
        public static function makeClientWithTimeout(float $t): object
        {
            return new class {
                public function send(\GuzzleHttp\Psr7\Request $r, array $o = []): object
                {
                    HttpFactory::$log[] = $r->method . ' ' . $r->uri;
                    [$code, $body] = [404, '{}'];
                    if (\str_ends_with($r->uri, '/oauth.php?r=jwks')) {
                        [$code, $body] = [200, \json_encode(HttpFactory::$jwks)];
                    } elseif (\str_ends_with($r->uri, '/api.php?r=presence')) {
                        $tok = \substr($r->headers['Authorization'] ?? '', 7);
                        [$code, $body] = isset(HttpFactory::$presence[$tok]) ? [200, \json_encode(HttpFactory::$presence[$tok])] : [401, '{}'];
                    } elseif (\str_ends_with($r->uri, '/oauth.php?r=revoke')) {
                        \parse_str($r->body, $p);
                        HttpFactory::$revoked[] = $p['token'] ?? '';
                        [$code, $body] = [200, '{"ok":true}'];
                    }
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

namespace wcf\data\user {
    /** User stand-in: loads the row from the test database */
    class User
    {
        public int $userID = 0;
        public int $banned = 0;
        public int $multifactorActive = 0;
        public string $authData = '';
        public function __construct(?int $id)
        {
            if ($id) {
                $st = \wcf\system\WCF::$pdo->prepare('SELECT * FROM wcf1_user WHERE userID = ?');
                $st->execute([$id]);
                if ($row = $st->fetch(\PDO::FETCH_ASSOC)) {
                    $this->userID = (int)$row['userID']; $this->banned = (int)$row['banned'];
                    $this->multifactorActive = (int)$row['multifactorActive']; $this->authData = (string)$row['authData'];
                }
            }
        }
    }
}

namespace wcf\system\user\authentication\oauth {
    /** minimal stand-in for WoltLab's OAuth user (ArrayAccess, __id/__username required) */
    class User implements \ArrayAccess
    {
        public function __construct(private array $d)
        {
            if (empty($d['__id']) || empty($d['__username'])) throw new \InvalidArgumentException('missing __id/__username');
        }
        public function getId(): string { return (string)$this->d['__id']; }
        public function getUsername(): string { return (string)$this->d['__username']; }
        public function offsetExists($o): bool { return isset($this->d[$o]); }
        public function offsetGet($o): mixed { return $this->d[$o] ?? null; }
        public function offsetSet($o, $v): void { $this->d[$o] = $v; }
        public function offsetUnset($o): void { unset($this->d[$o]); }
    }
}

namespace wcf\system\user\authentication\event { class UserLoggedIn { public function __construct(public \wcf\data\user\User $user) {} } }

namespace wcf\system\event {
    final class EventHandler
    {
        public static array $fired = [];
        public static function getInstance(): self { return new self(); }
        public function fire(object $e): void { self::$fired[] = $e; }
    }
}
namespace wcf\system\event\listener { interface IParameterizedEventListener { public function execute($eventObj, $className, $eventName, array &$parameters); } }

namespace wcf\system\request {
    final class LinkHandler
    {
        public static function getInstance(): self { return new self(); }
        public function getControllerLink(string $c, array $p = []): string { return 'link:' . $c . ($p ? '?' . \http_build_query($p) : ''); }
        public function getLink(): string { return 'link:index'; }
    }
}

namespace wcf\action {
    /** stand-in for WoltLab's AbstractOauth2Action: only what VrcNexusAuthAction relies on */
    abstract class AbstractOauth2Action
    {
        public static array $parentToken = [];
        public function readParameters() {}
        protected function initiate(): \Psr\Http\Message\ResponseInterface
        {
            \wcf\system\WCF::getSession()->register(self::class . "\0state_parameter", 'st');
            \wcf\system\WCF::getSession()->register(self::class . "\0pkce", 'verifier');
            return new \Laminas\Diactoros\Response\RedirectResponse($this->getAuthorizeUrl() . '&response_type=code&client_id=' . $this->getClientId() . '&scope=' . \urlencode($this->getScope()) . '&state=st');
        }
        protected function codeToAccessToken(string $code): array { return self::$parentToken; }
        protected function handleError(string $error): \Psr\Http\Message\ResponseInterface { throw new \wcf\system\exception\NamedUserException('wcf.user.3rdparty.login.error.' . $error); }
    }
}

namespace wcf\system {
    /** WCF stand-in: SQLite database, session, current user, language returns the key */
    final class WCF
    {
        public static ?\PDO $pdo = null;
        public static ?object $session = null;
        public static int $userID = 0;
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
            };
        }
        public static function getSession(): object
        {
            return self::$session ??= new class {
                public array $vars = [];
                public ?\wcf\data\user\User $pendingMfa = null;
                public function register(string $k, $v): void { $this->vars[$k] = $v; }
                public function unregister(string $k): void { unset($this->vars[$k]); }
                public function getVar(string $k) { return $this->vars[$k] ?? null; }
                public function update(): void {}
                public function changeUserAfterMultifactorAuthentication(\wcf\data\user\User $u): bool
                {
                    if ($u->multifactorActive) { $this->pendingMfa = $u; return true; }
                    WCF::$userID = $u->userID; $this->vars = [];   // like WoltLab: new session for the new user
                    return false;
                }
            };
        }
        public static function getUser(): object { return (object)['userID' => self::$userID]; }
        public static function getLanguage(): object
        {
            return new class {
                public function get(string $k): string { return $k; }
                public function getDynamicVariable(string $k, array $v = []): string { return $k; }
            };
        }
    }
}

namespace {
    use wcf\action\AbstractOauth2Action;
    use wcf\system\io\HttpFactory;
    use wcf\system\vrcnexus\VrcNexusLogin;
    use wcf\system\vrcnexus\VrcNexusOidc;
    use wcf\system\vrcnexus\VrcNexusOidcException;
    use wcf\system\WCF;

    if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
    $registerDisabled = in_array('--register-disabled', $argv, true);
    \define('TIME_NOW', time());
    \define('SIGNATURE_SECRET', bin2hex(random_bytes(20)));   // throw-away test value
    \define('VRCNEXUS_SITE_URL', 'https://ghostnode.test');
    \define('VRCNEXUS_CLIENT_ID', 'gnc_' . str_repeat('ab', 12));
    \define('VRCNEXUS_CLIENT_SECRET', 'gns_test');
    \define('VRCNEXUS_LOGIN_ENABLED', 1);
    \define('REGISTER_DISABLED', $registerDisabled ? 1 : 0);
    $root = dirname(__DIR__) . '/com.ghostnode.vrcnexus/files/lib';
    foreach (['system/vrcnexus/VrcNexusAccount', 'system/vrcnexus/VrcNexusOidcException', 'system/vrcnexus/VrcNexusOidc', 'system/vrcnexus/VrcNexusLogin',
        'system/event/listener/VrcNexusRegisterListener', 'action/VrcNexusAuthAction'] as $f) require $root . '/' . $f . '.class.php';

    $fails = 0; $n = 0;
    function t(bool $ok, string $name): void { global $fails, $n; $n++; echo ($ok ? "ok   " : "FAIL ") . $name . "\n"; if (!$ok) $fails++; }
    /** reason code of a refused token, or 'ok' */
    function reason(callable $f): string { try { $f(); return 'ok'; } catch (VrcNexusOidcException $e) { return $e->getMessage(); } }
    function named(callable $f): string { try { $f(); return 'none'; } catch (\wcf\system\exception\NamedUserException $e) { return $e->getMessage(); } }
    function b64u(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }

    WCF::$pdo = new \PDO('sqlite::memory:', null, null, [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
    WCF::$pdo->exec("CREATE TABLE wcf1_vrcnexus_link (userID INTEGER PRIMARY KEY, siteUserID INTEGER NOT NULL UNIQUE, siteName VARCHAR(100) NOT NULL DEFAULT '', token TEXT NOT NULL,
        onlineState TINYINT NOT NULL DEFAULT -1, vrchatName VARCHAR(100) NOT NULL DEFAULT '', vrchatURL VARCHAR(255) NOT NULL DEFAULT '', profileURL VARCHAR(255) NOT NULL DEFAULT '',
        isValid TINYINT NOT NULL DEFAULT 1, linkTime INTEGER NOT NULL DEFAULT 0, checkTime INTEGER NOT NULL DEFAULT 0)");
    WCF::$pdo->exec("CREATE TABLE wcf1_user (userID INTEGER PRIMARY KEY, username VARCHAR(100) NOT NULL, email VARCHAR(191) NOT NULL DEFAULT '', authData VARCHAR(191) NOT NULL DEFAULT '',
        banned TINYINT NOT NULL DEFAULT 0, multifactorActive TINYINT NOT NULL DEFAULT 0)");
    WCF::$pdo->exec("CREATE TABLE wcf1_user_authentication_failure (failureID INTEGER PRIMARY KEY AUTOINCREMENT, environment VARCHAR(5) NOT NULL DEFAULT 'user', userID INTEGER,
        username VARCHAR(255) NOT NULL DEFAULT '', time INTEGER NOT NULL DEFAULT 0, ipAddress VARCHAR(39) NOT NULL DEFAULT '', userAgent VARCHAR(255) NOT NULL DEFAULT '', validationError VARCHAR(255) NOT NULL DEFAULT '')");
    $users = [
        [1, 'Anna', 'anna@example.org', '', 0, 0],          // linked via the 1.1 link (siteUserID 101)
        [2, 'Bea', 'bea@example.org', 'ghostnode:102', 0, 0], // registered with GhostNode
        [3, 'Carl', 'carl@example.org', '', 1, 0],          // banned, linked (103)
        [4, 'Dora', 'dora@example.org', '', 0, 1],          // multi-factor, linked (104)
        [5, 'Emil', 'emil@example.org', '', 0, 0],          // not linked – same name/e-mail as GhostNode account 105
    ];
    foreach ($users as $u) WCF::$pdo->prepare('INSERT INTO wcf1_user (userID, username, email, authData, banned, multifactorActive) VALUES (?, ?, ?, ?, ?, ?)')->execute($u);

    // ---------- throw-away website key ----------
    $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
    $d = openssl_pkey_get_details($key);
    $jwk = ['kty' => 'RSA', 'use' => 'sig', 'alg' => 'RS256', 'kid' => 'k1', 'n' => b64u($d['rsa']['n']), 'e' => b64u($d['rsa']['e'])];
    $other = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
    HttpFactory::$jwks = ['keys' => [$jwk]];
    $now = TIME_NOW;
    $sign = function (array $claims, array $head = ['alg' => 'RS256', 'typ' => 'JWT', 'kid' => 'k1'], $k = null) use ($key): string {
        $h = b64u(json_encode($head)); $b = b64u(json_encode($claims, JSON_UNESCAPED_SLASHES));
        openssl_sign($h . '.' . $b, $sig, $k ?? $key, OPENSSL_ALGO_SHA256);
        return $h . '.' . $b . '.' . b64u($sig);
    };
    $claims = fn (array $over = []) => array_merge(['iss' => 'https://ghostnode.test', 'sub' => '101', 'aud' => VRCNEXUS_CLIENT_ID, 'iat' => $now, 'exp' => $now + 600,
        'auth_time' => $now, 'nonce' => str_repeat('a1', 16), 'preferred_username' => 'Anna', 'name' => 'Anna Forum'], $over);
    $verify = fn (string $jwt, ?array $jwks = null, string $nonce = '') => VrcNexusOidc::verifyIdToken($jwt, $jwks ?? HttpFactory::$jwks, 'https://ghostnode.test', VRCNEXUS_CLIENT_ID, $nonce ?: str_repeat('a1', 16), $now);

    if (!$registerDisabled) {
        // ---------- JWK → PEM ----------
        $pem = VrcNexusOidc::jwkToPem($jwk);
        t($pem !== null && openssl_pkey_get_details(openssl_pkey_get_public($pem))['rsa']['n'] === $d['rsa']['n'], 'JWK → PEM: same RSA key');
        t(VrcNexusOidc::jwkToPem(['kty' => 'RSA', 'n' => b64u(random_bytes(128)), 'e' => 'AQAB']) === null, 'JWK → PEM: 1024-bit key refused');
        t(VrcNexusOidc::jwkToPem($jwk + ['x' => 1]) !== null && VrcNexusOidc::jwkToPem(['use' => 'enc'] + $jwk) === null && VrcNexusOidc::jwkToPem(['alg' => 'HS256'] + $jwk) === null
            && VrcNexusOidc::jwkToPem(['kty' => 'EC'] + $jwk) === null, 'JWK → PEM: only RSA signature keys for RS256');

        // ---------- id_token checks ----------
        $c = $verify($sign($claims()));
        t($c['sub'] === '101' && $c['preferred_username'] === 'Anna', 'valid id_token accepted');
        t(reason(fn () => $verify($sign($claims(), ['alg' => 'RS256', 'kid' => 'k1'], $other))) === 'signature', 'bad signature (other key) → refused');
        $parts = explode('.', $sign($claims()));
        $parts[1] = b64u(json_encode($claims(['sub' => '5'])));
        t(reason(fn () => $verify(implode('.', $parts))) === 'signature', 'changed claims (sub swapped) → refused');
        t(reason(fn () => $verify($sign($claims(['aud' => 'gnc_' . str_repeat('cd', 12)])))) === 'aud', 'wrong aud → refused');
        t(reason(fn () => $verify($sign($claims(['aud' => [VRCNEXUS_CLIENT_ID, 'gnc_' . str_repeat('cd', 12)]])))) === 'aud', 'several aud without azp → refused');
        t(reason(fn () => $verify($sign($claims(['aud' => [VRCNEXUS_CLIENT_ID, 'x'], 'azp' => VRCNEXUS_CLIENT_ID])))) === 'ok', 'several aud with our azp → accepted');
        t(reason(fn () => $verify($sign($claims(['iss' => 'https://evil.test'])))) === 'iss', 'wrong iss → refused');
        t(reason(fn () => $verify($sign($claims(['iss' => 'https://ghostnode.test/'])))) === 'iss', 'iss must match exactly');
        t(reason(fn () => $verify($sign($claims(['iat' => $now - 1200, 'exp' => $now - 600])))) === 'exp', 'expired → refused');
        t(reason(fn () => $verify($sign($claims(['iat' => $now - 630, 'exp' => $now - 30])))) === 'ok', 'expired 30 s ago → accepted (60 s leeway)');
        t(reason(fn () => $verify($sign($claims(['exp' => (string)($now + 600)])))) === 'exp', 'exp as string → refused');
        t(reason(fn () => $verify($sign($claims(['iat' => $now + 600, 'exp' => $now + 1200])))) === 'iat', 'issued in the future → refused');
        t(reason(fn () => $verify($sign($claims(['exp' => $now + 86400])))) === 'iat', 'lifetime longer than 1 h → refused');
        t(reason(fn () => $verify($sign($claims(['nonce' => str_repeat('b2', 16)])))) === 'nonce', 'nonce mismatch → refused');
        t(reason(fn () => $verify($sign(array_diff_key($claims(), ['nonce' => 1])))) === 'nonce', 'missing nonce → refused');
        t(reason(fn () => VrcNexusOidc::verifyIdToken($sign($claims()), HttpFactory::$jwks, 'https://ghostnode.test', VRCNEXUS_CLIENT_ID, '', $now)) === 'config', 'no expected nonce → refused');
        t(reason(fn () => $verify($sign($claims(['sub' => 'admin'])))) === 'sub' && reason(fn () => $verify($sign($claims(['sub' => 101])))) === 'sub', 'sub must be a positive account number (string)');
        t(reason(fn () => $verify($sign($claims(), ['alg' => 'HS256', 'kid' => 'k1']))) === 'alg', 'alg HS256 → refused');
        $h = b64u(json_encode(['alg' => 'none'])); $b = b64u(json_encode($claims()));
        t(reason(fn () => $verify($h . '.' . $b . '.')) === 'format' && reason(fn () => $verify($h . '.' . $b . '.AA')) === 'alg', 'alg none / empty signature → refused');
        t(reason(fn () => $verify($sign($claims(), ['alg' => 'RS256', 'kid' => 'k1', 'crit' => ['x']]))) === 'alg', 'crit header → refused');
        t(reason(fn () => $verify($sign($claims(), ['alg' => 'RS256', 'kid' => 'unknown']))) === 'key', 'unknown kid → refused');
        $od = openssl_pkey_get_details($other);
        $jwkOther = ['kty' => 'RSA', 'kid' => 'k2', 'n' => b64u($od['rsa']['n']), 'e' => b64u($od['rsa']['e'])];
        t(reason(fn () => $verify($sign($claims(), ['alg' => 'RS256'], $other), ['keys' => [$jwk, $jwkOther]])) === 'key', 'no kid and several keys → refused (no guessing)');
        t(reason(fn () => $verify($sign($claims(), ['alg' => 'RS256', 'kid' => 'k1', 'jwk' => $jwkOther, 'jku' => 'https://evil.test/jwks'], $other))) === 'signature', 'keys named in the token (jwk/jku) are ignored');
        t(reason(fn () => $verify('a.b')) === 'format' && reason(fn () => $verify(str_repeat('a', 9000) . '.b.c')) === 'format' && reason(fn () => $verify('')) === 'format', 'malformed tokens → refused');
        t(reason(fn () => $verify($sign($claims()), ['keys' => []])) === 'key', 'empty JWKS → refused');

        // ---------- nonce / pending records ----------
        $nonce = VrcNexusOidc::newNonce();
        t(preg_match('/^[0-9a-f]{32}$/', $nonce) === 1 && $nonce !== VrcNexusOidc::newNonce(), 'nonce: 128 bit random, new each time');
        t(VrcNexusLogin::nonceFromRecord(VrcNexusLogin::nonceRecord($nonce, $now), $now + 30) === $nonce, 'nonce record: fresh → nonce');
        t(VrcNexusLogin::nonceFromRecord(VrcNexusLogin::nonceRecord($nonce, $now - 700), $now) === '' && VrcNexusLogin::nonceFromRecord(null, $now) === ''
            && VrcNexusLogin::nonceFromRecord('x', $now) === '', 'nonce record: expired/missing/garbage → empty (refused)');
        $p = VrcNexusLogin::pendingRecord('105', ['id' => 105], 'gno_' . str_repeat('e', 40), $now);
        t(strpos(json_encode($p), str_repeat('e', 40)) === false, 'pending registration keeps the token only encrypted');
        t(VrcNexusLogin::pendingValid($p, $now + 60, '105') && !VrcNexusLogin::pendingValid($p, $now + 1900, '105') && !VrcNexusLogin::pendingValid($p, $now, '106')
            && !VrcNexusLogin::pendingValid(null, $now, '105'), 'pending registration: 30 min, bound to the same GhostNode account');

        // ---------- decisions ----------
        t(VrcNexusLogin::decide(0, 7, false) === 'login' && VrcNexusLogin::decide(0, null, false) === 'register' && VrcNexusLogin::decide(0, null, true) === 'registerDisabled'
            && VrcNexusLogin::decide(7, null, false) === 'link' && VrcNexusLogin::decide(7, 7, false) === 'refresh' && VrcNexusLogin::decide(7, 8, true) === 'taken', 'decide(): all six outcomes');
        t(VrcNexusLogin::usernameSuggestion(['preferred_username' => " Lu\x07na "]) === 'Luna' && VrcNexusLogin::usernameSuggestion(['name' => 'N', 'sub' => '9']) === 'N'
            && VrcNexusLogin::usernameSuggestion(['sub' => '9']) === 'GhostNode9', 'username suggestion: cleaned, with fallbacks');
    }

    // ---------- mapping (link table + authData) ----------
    \wcf\system\vrcnexus\VrcNexusAccount::saveLink(1, ['id' => 101, 'name' => 'Anna', 'online' => 1, 'vrchatName' => '', 'vrchatURL' => '', 'profileURL' => ''], 'gno_' . str_repeat('1', 40));
    \wcf\system\vrcnexus\VrcNexusAccount::saveLink(3, ['id' => 103, 'name' => 'Carl', 'online' => -1, 'vrchatName' => '', 'vrchatURL' => '', 'profileURL' => ''], 'gno_' . str_repeat('3', 40));
    \wcf\system\vrcnexus\VrcNexusAccount::saveLink(4, ['id' => 104, 'name' => 'Dora', 'online' => -1, 'vrchatName' => '', 'vrchatURL' => '', 'profileURL' => ''], 'gno_' . str_repeat('4', 40));
    if (!$registerDisabled) {
        t(VrcNexusLogin::findUserID('101') === 1 && VrcNexusLogin::findUserID('102') === 2 && VrcNexusLogin::findUserID('105') === null, 'mapping: link table and authData "ghostnode:<id>"');
        t(!\wcf\system\vrcnexus\VrcNexusAccount::saveLink(5, ['id' => 102, 'name' => 'x', 'online' => -1, 'vrchatName' => '', 'vrchatURL' => '', 'profileURL' => ''], 'gno_' . str_repeat('9', 40)),
            'saveLink: GhostNode account registered by another forum account cannot be linked again');
        WCF::$pdo->exec("UPDATE wcf1_user SET authData = 'ghostnode:101' WHERE userID = 5");
        t(reason(fn () => VrcNexusLogin::findUserID('101')) === 'ambiguous', 'mapping: link and authData point to different accounts → refused');
        WCF::$pdo->exec("UPDATE wcf1_user SET authData = '' WHERE userID = 5");
        t(VrcNexusLogin::loginRefusal(new \wcf\data\user\User(3)) === 'wcf.vrcnexus.login.error.banned' && VrcNexusLogin::loginRefusal(new \wcf\data\user\User(1)) === null, 'banned account → refusal');
    }

    // ---------- the action, end to end with the fake website ----------
    $action = new \wcf\action\VrcNexusAuthAction();
    $call = function (string $m, ...$a) use ($action) { $r = new \ReflectionMethod($action, $m); $r->setAccessible(true); return $r->invoke($action, ...$a); };
    $reset = function (int $userID = 0) { WCF::$session = null; WCF::$userID = $userID; HttpFactory::$revoked = []; \wcf\system\event\EventHandler::$fired = []; };
    /** full round trip: initiate (nonce in session), then the callback with a token response for $sub */
    $login = function (string $sub, array $over = [], ?string $token = null, bool $presence = true) use ($call, $sign, $claims): \Psr\Http\Message\ResponseInterface {
        $start = $call('initiate');
        parse_str((string)parse_url($start->getHeaderLine('Location'), PHP_URL_QUERY), $q);
        $token ??= 'gno_' . bin2hex(random_bytes(20));
        if ($presence) HttpFactory::$presence[$token] = ['id' => (int)$sub, 'name' => 'GN ' . $sub, 'online' => true, 'vrchat' => null, 'profile_url' => null];
        AbstractOauth2Action::$parentToken = ['access_token' => $token, 'token_type' => 'Bearer', 'scope' => 'openid profile presence',
            'id_token' => $sign($claims($over + ['sub' => $sub, 'nonce' => $q['nonce'] ?? '', 'preferred_username' => 'GN' . $sub]))];
        $tok = $call('codeToAccessToken', 'code');
        return $call('processUser', $call('getUser', $tok));
    };

    if ($registerDisabled) {
        $reset();
        t(named(fn () => $login('105')) === 'wcf.vrcnexus.login.error.registerDisabled' && count(HttpFactory::$revoked) === 1, 'registration disabled → clear message, token revoked');
        $reset();
        t($login('101')->getHeaderLine('Location') === 'link:index' && WCF::$userID === 1, 'registration disabled: linked accounts still log in');
    } else {
        $reset();
        $start = $call('initiate');
        parse_str((string)parse_url($start->getHeaderLine('Location'), PHP_URL_QUERY), $q);
        t(($q['scope'] ?? '') === 'openid profile presence' && preg_match('/^[0-9a-f]{32}$/', $q['nonce'] ?? '') === 1 && !str_contains($start->getHeaderLine('Location'), 'email'),
            'authorize request: scope openid profile presence (no e-mail), nonce added');
        t(WCF::getSession()->getVar(VrcNexusLogin::SESSION_NONCE)['nonce'] === $q['nonce'], 'nonce stored in this session');
        $call('codeToAccessToken', 'c');
        t(WCF::getSession()->getVar(AbstractOauth2Action::class . "\0pkce") === null, 'PKCE verifier removed after the token request');

        // linked (1.1 link table) → login, link refreshed with the new token, old one revoked
        $reset();
        $r = $login('101', [], 'gno_' . str_repeat('a', 40));
        t($r->getHeaderLine('Location') === 'link:index' && WCF::$userID === 1 && count(\wcf\system\event\EventHandler::$fired) === 1, 'linked account → logged in, UserLoggedIn fired');
        t(\wcf\system\vrcnexus\VrcNexusAccount::decrypt((string)\wcf\system\vrcnexus\VrcNexusAccount::getLink(1)['token']) === 'gno_' . str_repeat('a', 40)
            && HttpFactory::$revoked === ['gno_' . str_repeat('1', 40)], 'login refreshes the existing link (old token revoked)');
        t(WCF::getSession()->getVar(VrcNexusLogin::SESSION_NONCE) === null, 'nonce removed after use');

        // nonce is single use: replaying the same callback fails
        $reset();
        $call('initiate');
        $n0 = WCF::getSession()->getVar(VrcNexusLogin::SESSION_NONCE)['nonce'];
        AbstractOauth2Action::$parentToken = ['access_token' => 'gno_' . str_repeat('b', 40), 'scope' => 'openid profile presence', 'id_token' => $sign($claims(['nonce' => $n0]))];
        $call('getUser', AbstractOauth2Action::$parentToken);
        t(named(fn () => $call('getUser', AbstractOauth2Action::$parentToken)) === 'wcf.vrcnexus.login.error.failed', 'replayed id_token (nonce already used) → refused');

        // id_token from another session (nonce of a different browser) → refused, failure recorded, token revoked
        $reset();
        WCF::$pdo->exec('DELETE FROM wcf1_user_authentication_failure');
        t(named(fn () => $login('101', ['nonce' => str_repeat('c3', 16)], 'gno_' . str_repeat('c', 40))) === 'wcf.vrcnexus.login.error.failed' && WCF::$userID === 0, 'nonce mismatch → refused, not logged in');
        t(in_array('gno_' . str_repeat('c', 40), HttpFactory::$revoked, true), 'refused login: received token revoked on the website');
        $f = WCF::$pdo->query('SELECT username, validationError, ipAddress FROM wcf1_user_authentication_failure')->fetchAll(\PDO::FETCH_ASSOC);
        t(count($f) === 1 && $f[0]['username'] === 'GhostNode: nonce' && $f[0]['validationError'] === VrcNexusLogin::FAILURE_MARK && !str_contains(json_encode($f), 'gno_'), 'failure recorded with reason code only (no token)');
        $reset();
        t(named(fn () => $login('101', ['aud' => 'gnc_' . str_repeat('cd', 12)])) === 'wcf.vrcnexus.login.error.failed', 'wrong audience → refused');
        $reset();
        t(named(fn () => $login('101', ['iss' => 'https://evil.test'])) === 'wcf.vrcnexus.login.error.failed', 'wrong issuer → refused');

        // presence token of another account than the id_token → refused
        $reset();
        $tokX = 'gno_' . str_repeat('d', 40);
        HttpFactory::$presence[$tokX] = ['id' => 999, 'name' => 'Other'];
        t(named(fn () => $login('101', [], $tokX, false)) === 'wcf.vrcnexus.login.error.failed' && WCF::$userID === 0, 'access token of another account than the id_token → refused');

        // rate limit
        for ($i = 0; $i < VrcNexusLogin::FAILURE_LIMIT; $i++) VrcNexusLogin::recordFailure('::ffff:7f00:1', 'x', 'signature', TIME_NOW);
        $_GET['code'] = 'x';
        t(named(fn () => $action->readParameters()) === 'wcf.vrcnexus.login.error.blocked', 'too many failures from this IP → blocked before the token request');
        t(!VrcNexusLogin::tooManyFailures('::ffff:7f00:2', TIME_NOW) && !VrcNexusLogin::tooManyFailures('::ffff:7f00:1', TIME_NOW + 3600), 'rate limit per IP and only for 30 minutes');
        unset($_GET['code']);
        WCF::$pdo->exec('DELETE FROM wcf1_user_authentication_failure');

        // registered with GhostNode (authData) → login, no link created
        $reset();
        t($login('102')->getHeaderLine('Location') === 'link:index' && WCF::$userID === 2 && \wcf\system\vrcnexus\VrcNexusAccount::getLink(2) === null && count(HttpFactory::$revoked) === 1,
            'authData account → logged in; no link created, unused token revoked');

        // banned
        $reset();
        t(named(fn () => $login('103')) === 'wcf.vrcnexus.login.error.banned' && WCF::$userID === 0 && count(HttpFactory::$revoked) === 1, 'banned account → refused, token revoked');

        // multi-factor
        $reset();
        $r = $login('104');
        t(WCF::$userID === 0 && WCF::getSession()->pendingMfa?->userID === 4 && str_starts_with($r->getHeaderLine('Location'), 'link:wcf\form\MultifactorAuthenticationForm')
            && \wcf\system\event\EventHandler::$fired === [], 'multi-factor account → second factor required first (not logged in yet)');

        // not linked: same username/e-mail as an existing forum account – never merged, registration instead
        $reset();
        $r = $login('105', ['preferred_username' => 'Emil', 'email' => 'emil@example.org']);
        $s = WCF::getSession();
        t($r->getHeaderLine('Location') === 'link:wcf\form\RegisterForm' && WCF::$userID === 0, 'unlinked account with an existing name/e-mail → NOT logged in, registration form');
        t($s->getVar('__3rdPartyProvider') === 'ghostnode' && $s->getVar('__username') === 'Emil' && $s->getVar('__email') === null
            && $s->getVar('__oauthUser')->getId() === '105' && $s->getVar('__oauthUser')['token'] === null, 'registration prefilled: provider, username; no e-mail, no token in __oauthUser');
        t(VrcNexusLogin::findUserID('105') === null && \wcf\system\vrcnexus\VrcNexusAccount::getLink(5) === null, 'existing account "Emil" stays unlinked');

        // registration listener: authData before creation, link after
        $form = new class { public array $additionalFields = []; };
        $listener = new \wcf\system\event\listener\VrcNexusRegisterListener();
        $params = [];
        $listener->execute($form, 'wcf\form\RegisterForm', 'registerVia3rdParty', $params);
        t(($form->additionalFields['authData'] ?? '') === 'ghostnode:105', 'registration: authData "ghostnode:105" set before the account is created');
        WCF::$pdo->exec("INSERT INTO wcf1_user (userID, username, authData) VALUES (6, 'GN105', 'ghostnode:105')");
        WCF::$session->vars = [];   // WoltLab starts a new session in changeUser()
        WCF::$userID = 6;
        $listener->execute($form, 'wcf\form\RegisterForm', 'saved', $params);
        $l = \wcf\system\vrcnexus\VrcNexusAccount::getLink(6);
        t($l && (int)$l['siteUserID'] === 105 && VrcNexusLogin::findUserID('105') === 6, 'registration: account linked afterwards (presence token stored encrypted)');

        // expired registration → stopped before the account is created (it would have no password and no authData)
        $reset();
        $login('107');
        $pending = WCF::getSession()->getVar(VrcNexusLogin::SESSION_PENDING);
        $pending['time'] -= 3600;
        WCF::getSession()->register(VrcNexusLogin::SESSION_PENDING, $pending);
        $form = new class { public array $additionalFields = []; };
        t(named(fn () => $listener->execute($form, 'wcf\form\RegisterForm', 'registerVia3rdParty', $params)) === 'wcf.vrcnexus.login.error.expired'
            && !isset($form->additionalFields['authData']) && WCF::getSession()->getVar('__3rdPartyProvider') === null && count(HttpFactory::$revoked) === 1,
            'expired registration → stopped, session cleaned, token revoked');
        // a normal registration (no GhostNode) is not touched
        $form = new class { public array $additionalFields = []; };
        $listener->execute($form, 'wcf\form\RegisterForm', 'registerVia3rdParty', $params);
        t($form->additionalFields === [], 'normal registration: listener does nothing');

        // logged in: link (like 1.1), and refusal if the GhostNode account belongs to someone else
        $reset(5);
        t($login('108')->getHeaderLine('Location') === 'link:wcf\page\VrcNexusAccountPage?linked=1' && (int)\wcf\system\vrcnexus\VrcNexusAccount::getLink(5)['siteUserID'] === 108, 'logged in + unlinked GhostNode account → linked');
        $reset(5);
        t(named(fn () => $login('101')) === 'wcf.vrcnexus.link.error.taken' && WCF::$userID === 5 && count(HttpFactory::$revoked) === 1, 'logged in + GhostNode account of another member → refused, no account switch');

        // access_denied on the website → back to the login page, nonce dropped
        $reset();
        $call('initiate');
        t($call('handleError', 'access_denied')->getHeaderLine('Location') === 'link:wcf\form\LoginForm' && WCF::getSession()->getVar(VrcNexusLogin::SESSION_NONCE) === null, '"Ablehnen" on the website → back to the login page');

        // ---------- optional: id_token from the real website code (throw-away copy, SQLite in a temp folder) ----------
        $web = (string)getenv('GHOSTNODE_WEB');
        if ($web === '' || !is_file($web . '/inc/modules/oidc.php')) {
            echo "skip website check: set GHOSTNODE_WEB to a checkout of the website\n";
        } else {
            $tmp = sys_get_temp_dir() . '/gnwoltoidc-' . bin2hex(random_bytes(4));
            mkdir($tmp . '/data', 0700, true);
            $nonceW = VrcNexusOidc::newNonce();
            $verifier = bin2hex(random_bytes(32));
            $authorize = ['response_type' => 'code', 'client_id' => '', 'scope' => VrcNexusOidc::SCOPE, 'redirect_uri' => 'https://forum.example/index.php?vrc-nexus-auth/',
                'state' => 'st', 'code_challenge' => b64u(hash('sha256', $verifier, true)), 'code_challenge_method' => 'S256', 'nonce' => $nonceW];
            $setup = <<<'PHP'
<?php
define('DATA_DIR', $argv[2] . '/data'); $_SERVER['REMOTE_ADDR'] = '127.0.0.1'; $_SERVER['HTTPS'] = 'on'; $_SERVER['HTTP_HOST'] = 'ghostnode.test'; $_SERVER['SCRIPT_NAME'] = '/oauth.php';
require $argv[1] . '/inc/core/pages.php'; require $argv[1] . '/inc/modules/oauth.php';
oa_schema(); oidc_schema(); set_setting('site_url', 'https://ghostnode.test');
site_db()->prepare('INSERT INTO roles (name) VALUES (?)')->execute(['WoltOidc']); $r = (int)site_db()->lastInsertId();
$u = auth_create('wo', 'Test-Passwort-123!', $r, 'Wolt Oidc');
[$app, $secret] = oa_app_create($u, 'Forum', 'https://forum.example/index.php?vrc-nexus-auth/', true);
$q = json_decode($argv[3], true); $q['client_id'] = $app['client_id'];
[$a, $scopes, $red, $state, $ch, $oidc] = oa_check_request($q);
$code = oa_issue_code($a, $u, $scopes, $red, $ch, $oidc);
$tok = oa_token(['grant_type' => 'authorization_code', 'code' => $code, 'client_id' => $app['client_id'], 'client_secret' => $secret, 'redirect_uri' => $red, 'code_verifier' => $argv[4]]);
echo json_encode(['token' => $tok, 'jwks' => oidc_jwks(), 'client' => $app['client_id'], 'uid' => $u, 'iss' => oidc_base()]);
PHP;
            file_put_contents($tmp . '/setup.php', $setup);
            $w = json_decode((string)shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($tmp . '/setup.php') . ' ' . escapeshellarg($web) . ' ' . escapeshellarg($tmp)
                . ' ' . escapeshellarg(json_encode($authorize)) . ' ' . escapeshellarg($verifier) . ' 2>&1'), true);
            t(is_array($w) && isset($w['token']['id_token']), 'website copy: authorize request accepted, code → token response with id_token');
            if (is_array($w) && isset($w['token']['id_token'])) {
                t(preg_match('/^gno_[0-9a-f]{40}$/', $w['token']['access_token']) === 1 && in_array('presence', explode(' ', $w['token']['scope']), true), 'website: access token with scope "presence" for the forum link');
                t($w['iss'] === 'https://ghostnode.test', 'website: issuer = website address (as configured in the forum)');
                $cw = VrcNexusOidc::verifyIdToken($w['token']['id_token'], $w['jwks'], 'https://ghostnode.test', $w['client'], $nonceW, time());
                t($cw['sub'] === (string)$w['uid'] && $cw['preferred_username'] === 'wo' && $cw['name'] === 'Wolt Oidc', 'website id_token verified (RS256 via JWKS, iss, aud, nonce, sub)');
                t(!isset($cw['email']), 'website id_token: no e-mail (scope "email" never requested)');
                t(reason(fn () => VrcNexusOidc::verifyIdToken($w['token']['id_token'], $w['jwks'], 'https://ghostnode.test', $w['client'], VrcNexusOidc::newNonce(), time())) === 'nonce', 'website id_token with another nonce → refused');
            }
            $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($tmp, \FilesystemIterator::SKIP_DOTS), \RecursiveIteratorIterator::CHILD_FIRST);
            foreach ($it as $f) { $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname()); }
            rmdir($tmp);   // throw-away copy removed (test keys, test database)
        }

        // registration disabled: separate process (REGISTER_DISABLED is a constant)
        $out = []; $code = 0;
        exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__FILE__) . ' --register-disabled', $out, $code);
        echo implode("\n", array_filter($out, fn ($l) => str_starts_with($l, 'ok') || str_starts_with($l, 'FAIL'))) . "\n";
        t($code === 0, 'registration-disabled run passed');
    }

    echo ($fails ? "\n✖ $fails of $n failed\n" : "\n✔ $n tests passed\n");
    exit($fails ? 1 : 0);
}

<?php

namespace wcf\system\vrcnexus;

use GuzzleHttp\Psr7\Request;
use wcf\system\io\HttpFactory;
use wcf\system\WCF;
use wcf\util\JSON;
use wcf\util\StringUtil;

/**
 * Coupling of forum accounts with GhostNode accounts (website ghostnode-labs.dev or a self-hosted copy).
 *
 * Flow: OAuth 2.0 authorization code + PKCE (VrcNexusLinkAction) with the website's own app system and the narrow scope
 * "presence". The forum keeps only the revocable access token (encrypted with SIGNATURE_SECRET, AES-256-GCM) and a cache
 * of the fields the person released on the website (online yes/no, VRChat name/profile link, profile page) – never a
 * password, never e-mail, never 18+ data. The person can revoke the link here (VrcNexusUnlinkAction) or on the website.
 *
 * Website endpoints used:
 *   <site>/oauth.php?r=authorize|token|revoke
 *   <site>/api.php?r=presence          (Bearer token)       → {"id","name","profile_url","online","vrchat"}
 *   <site>/api.php?r=presence/batch    {"tokens":[…]}       → {"items":[… | null]}   (cronjob, at most 100 per call)
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
final class VrcNexusAccount
{
    public const SCOPE = 'presence';

    private const BATCH = 100;

    /** cached status counts as current for 15 minutes (cronjob runs every 5) */
    public const FRESH = 900;

    public static function siteUrl(): string
    {
        $url = \rtrim(StringUtil::trim(\defined('VRCNEXUS_SITE_URL') ? (string)VRCNEXUS_SITE_URL : ''), '/');

        return \preg_match('~^https://[a-z0-9.-]+(:\d+)?(/[\w./-]*)?$~i', $url) ? $url : '';
    }

    public static function clientId(): string
    {
        $id = StringUtil::trim(\defined('VRCNEXUS_CLIENT_ID') ? (string)VRCNEXUS_CLIENT_ID : '');

        return \preg_match('/^gnc_[0-9a-f]{24}$/', $id) ? $id : '';
    }

    public static function clientSecret(): string
    {
        return StringUtil::trim(\defined('VRCNEXUS_CLIENT_SECRET') ? (string)VRCNEXUS_CLIENT_SECRET : '');
    }

    public static function isConfigured(): bool
    {
        return self::siteUrl() !== '' && self::clientId() !== '' && self::clientSecret() !== '';
    }

    // ---------- token at rest ----------

    private static function key(): string
    {
        $secret = \defined('SIGNATURE_SECRET') ? (string)SIGNATURE_SECRET : '';
        if (\mb_strlen($secret, '8bit') < 15) {
            throw new \RuntimeException('SIGNATURE_SECRET is missing or too short.');
        }

        return \hash_hmac('sha256', 'com.ghostnode.vrcnexus|token', $secret, true);
    }

    public static function encrypt(string $token): string
    {
        $iv = \random_bytes(12);
        $tag = '';
        $cipher = \openssl_encrypt($token, 'aes-256-gcm', self::key(), \OPENSSL_RAW_DATA, $iv, $tag, 'vrcnexus');
        if ($cipher === false) {
            throw new \RuntimeException('Encryption failed.');
        }

        return 'v1:' . \base64_encode($iv . $tag . $cipher);
    }

    public static function decrypt(string $stored): string
    {
        if (!\str_starts_with($stored, 'v1:')) {
            return '';
        }
        $raw = (string)\base64_decode(\substr($stored, 3), true);
        if (\strlen($raw) < 29) {
            return '';
        }
        $plain = \openssl_decrypt(\substr($raw, 28), 'aes-256-gcm', self::key(), \OPENSSL_RAW_DATA, \substr($raw, 0, 12), \substr($raw, 12, 16), 'vrcnexus');

        return \is_string($plain) && \preg_match('/^gno_[0-9a-f]{40}$/', $plain) ? $plain : '';
    }

    // ---------- website calls ----------

    private static function http()
    {
        return HttpFactory::makeClientWithTimeout(8);
    }

    /**
     * Released fields of the linked account, cleaned. Throws on network errors; returns null if the token is invalid.
     *
     * @return array{id:int,name:string,online:int,vrchatName:string,vrchatURL:string,profileURL:string}|null
     */
    public static function presence(string $token): ?array
    {
        $response = self::http()->send(new Request('GET', self::siteUrl() . '/api.php?r=presence', [
            'Accept' => 'application/json',
            'Authorization' => 'Bearer ' . $token,
        ]), ['http_errors' => false]);
        if ($response->getStatusCode() === 401 || $response->getStatusCode() === 403) {
            return null;
        }
        if ($response->getStatusCode() !== 200) {
            throw new \RuntimeException('GhostNode presence: HTTP ' . $response->getStatusCode());
        }

        return self::clean(JSON::decode((string)$response->getBody()));
    }

    /**
     * Only what the forum needs, with strict formats (the website already filters by the person's releases).
     *
     * @param mixed $p
     */
    public static function clean($p): ?array
    {
        if (!\is_array($p) || !isset($p['id']) || (int)$p['id'] <= 0) {
            return null;
        }
        $text = static fn ($v, int $max): string => \mb_substr(StringUtil::trim(\preg_replace('/\s+/u', ' ', \is_scalar($v) ? (string)$v : '') ?? ''), 0, $max);
        $vrc = \is_array($p['vrchat'] ?? null) ? $p['vrchat'] : [];
        $vrcUrl = \is_string($vrc['url'] ?? null) && \preg_match('~^https://vrchat\.com/home/user/(usr_[0-9a-f-]{36}|[0-9a-zA-Z]{10})$~', $vrc['url']) ? $vrc['url'] : '';
        $profile = \is_string($p['profile_url'] ?? null) && \strlen($p['profile_url']) <= 250
            && \preg_match('~^https://[a-z0-9.-]+(:\d+)?(/[\w.-]+)*/u/[a-z0-9][a-z0-9_-]{2,23}$~i', $p['profile_url']) ? $p['profile_url'] : '';

        return [
            'id' => (int)$p['id'],
            'name' => $text($p['name'] ?? '', 100),
            'online' => \array_key_exists('online', $p) && $p['online'] !== null ? ($p['online'] ? 1 : 0) : -1,
            'vrchatName' => $text($vrc['name'] ?? '', 100),
            'vrchatURL' => $vrcUrl,
            'profileURL' => $profile,
        ];
    }

    public static function revoke(string $token): void
    {
        if ($token === '' || self::siteUrl() === '') {
            return;
        }
        try {
            self::http()->send(new Request('POST', self::siteUrl() . '/oauth.php?r=revoke', [
                'Content-Type' => 'application/x-www-form-urlencoded',
            ], \http_build_query(['token' => $token])), ['http_errors' => false]);
        } catch (\Throwable $e) {
            // website not reachable: the link is removed here anyway; the person can also revoke it on the website
        }
    }

    /** 1.3.0: forget the cached marker map of the post sidebar (no-op where the cache builder is not loaded, e.g. in tests). */
    public static function resetMarkers(): void
    {
        $builder = '\\wcf\\system\\cache\\builder\\VrcNexusMarkerCacheBuilder';
        if (\class_exists($builder)) {
            $builder::getInstance()->reset();
        }
    }

    // ---------- storage ----------

    public static function getLink(int $userID): ?array
    {
        $statement = WCF::getDB()->prepare('SELECT * FROM wcf1_vrcnexus_link WHERE userID = ?');
        $statement->execute([$userID]);
        $row = $statement->fetchArray();

        return $row ?: null;
    }

    /**
     * Stores a new link. One GhostNode account belongs to at most one forum account.
     *
     * @return bool false if the GhostNode account is already linked to another forum account
     */
    public static function saveLink(int $userID, array $presence, string $token): bool
    {
        $statement = WCF::getDB()->prepare('SELECT userID FROM wcf1_vrcnexus_link WHERE siteUserID = ? AND userID <> ?');
        $statement->execute([$presence['id'], $userID]);
        if ($statement->fetchSingleColumn()) {
            return false;
        }
        // 1.2.0: also not if another forum account was registered with this GhostNode account ("Mit GhostNode anmelden")
        $statement = WCF::getDB()->prepare('SELECT userID FROM wcf1_user WHERE authData = ? AND userID <> ?');
        $statement->execute(['ghostnode:' . (int)$presence['id'], $userID]);
        if ($statement->fetchSingleColumn()) {
            return false;
        }
        $old = self::getLink($userID);
        if ($old) {
            self::revoke(self::decrypt((string)$old['token']));
        }
        $statement = WCF::getDB()->prepare('DELETE FROM wcf1_vrcnexus_link WHERE userID = ?');
        $statement->execute([$userID]);
        $statement = WCF::getDB()->prepare('INSERT INTO wcf1_vrcnexus_link
                (userID, siteUserID, siteName, token, onlineState, vrchatName, vrchatURL, profileURL, isValid, linkTime, checkTime)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)');
        $statement->execute([
            $userID, $presence['id'], $presence['name'], self::encrypt($token), $presence['online'],
            $presence['vrchatName'], $presence['vrchatURL'], $presence['profileURL'], TIME_NOW, TIME_NOW,
        ]);
        self::resetMarkers();

        return true;
    }

    public static function deleteLink(int $userID): void
    {
        $old = self::getLink($userID);
        if (!$old) {
            return;
        }
        self::revoke(self::decrypt((string)$old['token']));
        $statement = WCF::getDB()->prepare('DELETE FROM wcf1_vrcnexus_link WHERE userID = ?');
        $statement->execute([$userID]);
        self::resetMarkers();
    }

    /**
     * Cronjob: refresh all valid links in batches. Invalid/revoked tokens are marked (the person sees "link again").
     */
    public static function refreshAll(): void
    {
        if (!self::isConfigured()) {
            return;
        }
        $statement = WCF::getDB()->prepare('SELECT userID, token FROM wcf1_vrcnexus_link WHERE isValid = 1 ORDER BY checkTime');
        $statement->execute();
        $rows = [];
        while ($row = $statement->fetchArray()) {
            $rows[] = $row;
        }
        foreach (\array_chunk($rows, self::BATCH) as $chunk) {
            $tokens = \array_map(static fn (array $r): string => self::decrypt((string)$r['token']), $chunk);
            $response = self::http()->send(new Request('POST', self::siteUrl() . '/api.php?r=presence/batch', [
                'Accept' => 'application/json',
                'Content-Type' => 'application/json',
            ], JSON::encode(['tokens' => $tokens])), ['http_errors' => false]);
            if ($response->getStatusCode() !== 200) {
                return;   // try again on the next run (e.g. 429)
            }
            $items = JSON::decode((string)$response->getBody())['items'] ?? [];
            WCF::getDB()->beginTransaction();
            $ok = WCF::getDB()->prepare('UPDATE wcf1_vrcnexus_link SET siteName = ?, onlineState = ?, vrchatName = ?, vrchatURL = ?, profileURL = ?, checkTime = ? WHERE userID = ?');
            $bad = WCF::getDB()->prepare('UPDATE wcf1_vrcnexus_link SET isValid = 0, onlineState = -1, checkTime = ? WHERE userID = ?');
            foreach ($chunk as $i => $row) {
                $p = $tokens[$i] === '' ? null : self::clean($items[$i] ?? null);
                if ($p === null) {
                    $bad->execute([TIME_NOW, $row['userID']]);
                } else {
                    $ok->execute([$p['name'], $p['online'], $p['vrchatName'], $p['vrchatURL'], $p['profileURL'], TIME_NOW, $row['userID']]);
                }
            }
            WCF::getDB()->commitTransaction();
        }
        self::resetMarkers();
    }

    /**
     * Forum users who are in VRChat right now and released their online status on the website.
     *
     * @return int[]
     */
    public static function onlineUserIDs(int $limit = 30): array
    {
        $statement = WCF::getDB()->prepare('SELECT userID FROM wcf1_vrcnexus_link WHERE isValid = 1 AND onlineState = 1 AND checkTime > ? ORDER BY checkTime DESC', \max(1, $limit));
        $statement->execute([TIME_NOW - self::FRESH]);

        return \array_map('intval', $statement->fetchList('userID'));
    }
}

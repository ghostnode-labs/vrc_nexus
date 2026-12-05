<?php

namespace wcf\system\vrcnexus;

use GuzzleHttp\Psr7\Request;
use wcf\system\io\HttpFactory;
use wcf\util\JSON;

/**
 * id_token check for "Mit GhostNode anmelden" (OpenID Connect against the GhostNode website, own implementation).
 *
 * Written from the specifications only: OpenID Connect Core 1.0 (sections 2, 3.1.3.7 "ID Token Validation"),
 * RFC 7515 (JWS), RFC 7517 (JWK), RFC 7518 section 6.3 (RSA key parameters) and RFC 8017 / X.690 (DER encoding of the
 * RSA public key). WoltLab Suite 6.0 ships no JWT helper (checked: no JWT/JOSE library under lib/system/api), so the
 * RS256 check uses PHP's openssl extension directly. Website side studied (read only): ghostenode inc/modules/oidc.php.
 *
 * What is checked, all of it required:
 *   header   alg = RS256 only (no "none", no HMAC), no "crit"; keys only from the website's own JWKS (jku/x5u/jwk ignored)
 *   key      RSA, >= 2048 bit, use=sig / alg=RS256 if given, kid must match when the token names one
 *   claims   iss = configured website address, aud = our client ID (azp too if present), exp/iat/nbf with 60 s leeway,
 *            nonce = the single-use nonce of this browser session, sub = positive integer (GhostNode account ID)
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.2.0
 */
final class VrcNexusOidc
{
    /** allowed clock difference between forum and website */
    public const LEEWAY = 60;

    /** the website issues tokens valid for 10 minutes; anything longer than one hour is refused */
    public const MAX_LIFETIME = 3600;

    /** upper bound for the whole token (the website's tokens are ~1–2 KB) */
    public const MAX_TOKEN_LENGTH = 8192;

    /** scopes for the login: identity (openid, profile) + the forum link (presence). Never "email", never 18+ data. */
    public const SCOPE = 'openid profile presence';

    public static function newNonce(): string
    {
        return \bin2hex(\random_bytes(16));
    }

    public static function b64uDecode(string $s): ?string
    {
        if ($s === '' || !\preg_match('/^[A-Za-z0-9_-]+$/', $s)) {
            return null;
        }
        $raw = \base64_decode(\strtr($s, '-_', '+/') . \str_repeat('=', (4 - \strlen($s) % 4) % 4), true);

        return $raw === false ? null : $raw;
    }

    private static function derLength(int $n): string
    {
        if ($n < 0x80) {
            return \chr($n);
        }
        $bytes = \ltrim(\pack('N', $n), "\0");

        return \chr(0x80 | \strlen($bytes)) . $bytes;
    }

    private static function derInteger(string $unsigned): string
    {
        $unsigned = \ltrim($unsigned, "\0");
        if ($unsigned === '') {
            $unsigned = "\0";
        }
        if (\ord($unsigned[0]) > 0x7f) {
            $unsigned = "\0" . $unsigned;   // keep the number positive
        }

        return "\x02" . self::derLength(\strlen($unsigned)) . $unsigned;
    }

    /**
     * RSA JWK → PEM "PUBLIC KEY" (SubjectPublicKeyInfo), or null if the key is not usable for RS256.
     */
    public static function jwkToPem(array $jwk): ?string
    {
        if (($jwk['kty'] ?? '') !== 'RSA' || !\is_string($jwk['n'] ?? null) || !\is_string($jwk['e'] ?? null)) {
            return null;
        }
        if (isset($jwk['use']) && $jwk['use'] !== 'sig') {
            return null;
        }
        if (isset($jwk['alg']) && $jwk['alg'] !== 'RS256') {
            return null;
        }
        $n = self::b64uDecode($jwk['n']);
        $e = self::b64uDecode($jwk['e']);
        if ($n === null || $e === null) {
            return null;
        }
        $n = \ltrim($n, "\0");
        $e = \ltrim($e, "\0");
        if (\strlen($n) < 256 || \strlen($n) > 1024 || $e === '' || \strlen($e) > 8) {
            return null;   // at least 2048 bit
        }
        $rsaKey = self::derInteger($n) . self::derInteger($e);
        $rsaKey = "\x30" . self::derLength(\strlen($rsaKey)) . $rsaKey;
        $bitString = "\x03" . self::derLength(\strlen($rsaKey) + 1) . "\0" . $rsaKey;
        $algorithm = "\x30\x0d\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01\x05\x00";   // rsaEncryption, NULL
        $spki = $algorithm . $bitString;
        $spki = "\x30" . self::derLength(\strlen($spki)) . $spki;

        return "-----BEGIN PUBLIC KEY-----\n" . \chunk_split(\base64_encode($spki), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    /**
     * @param mixed $value
     */
    private static function jsonObject($value): ?array
    {
        if (!\is_string($value)) {
            return null;
        }
        try {
            $data = \json_decode($value, true, 16, \JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            return null;
        }

        return \is_array($data) && !\array_is_list($data) ? $data : null;
    }

    /**
     * Verifies the id_token and returns its claims. Throws VrcNexusOidcException(<reason>) on every problem.
     *
     * @param array $jwks the website's key set {"keys":[…]}
     */
    public static function verifyIdToken(string $jwt, array $jwks, string $issuer, string $clientId, string $expectedNonce, int $now): array
    {
        if ($issuer === '' || $clientId === '' || $expectedNonce === '') {
            throw new VrcNexusOidcException('config');
        }
        if (\strlen($jwt) > self::MAX_TOKEN_LENGTH || \substr_count($jwt, '.') !== 2) {
            throw new VrcNexusOidcException('format');
        }
        [$h, $b, $s] = \explode('.', $jwt);
        $header = self::jsonObject(self::b64uDecode($h));
        $claims = self::jsonObject(self::b64uDecode($b));
        $signature = self::b64uDecode($s);
        if ($header === null || $claims === null || $signature === null) {
            throw new VrcNexusOidcException('format');
        }

        // ---- header: RS256 only ----
        if (($header['alg'] ?? null) !== 'RS256' || isset($header['crit'])) {
            throw new VrcNexusOidcException('alg');
        }
        if (isset($header['typ']) && $header['typ'] !== 'JWT') {
            throw new VrcNexusOidcException('alg');
        }
        $kid = $header['kid'] ?? null;
        if ($kid !== null && !\is_string($kid)) {
            throw new VrcNexusOidcException('key');
        }

        // ---- key from the website's JWKS ----
        $candidates = [];
        foreach ((\is_array($jwks['keys'] ?? null) ? $jwks['keys'] : []) as $jwk) {
            if (!\is_array($jwk)) {
                continue;
            }
            if ($kid !== null && ($jwk['kid'] ?? null) !== $kid) {
                continue;
            }
            $pem = self::jwkToPem($jwk);
            if ($pem !== null) {
                $candidates[] = $pem;
            }
        }
        if (\count($candidates) !== 1) {
            throw new VrcNexusOidcException('key');   // none, or ambiguous without kid
        }
        $key = \openssl_pkey_get_public($candidates[0]);
        if ($key === false) {
            throw new VrcNexusOidcException('key');
        }
        if (\openssl_verify($h . '.' . $b, $signature, $key, \OPENSSL_ALGO_SHA256) !== 1) {
            throw new VrcNexusOidcException('signature');
        }

        // ---- claims ----
        if (!\is_string($claims['iss'] ?? null) || !\hash_equals($issuer, $claims['iss'])) {
            throw new VrcNexusOidcException('iss');
        }
        $aud = $claims['aud'] ?? null;
        if (\is_string($aud)) {
            $aud = [$aud];
        }
        if (!\is_array($aud) || !\in_array($clientId, $aud, true)) {
            throw new VrcNexusOidcException('aud');
        }
        if ((\count($aud) > 1 || isset($claims['azp'])) && ($claims['azp'] ?? null) !== $clientId) {
            throw new VrcNexusOidcException('aud');
        }
        $exp = $claims['exp'] ?? null;
        $iat = $claims['iat'] ?? null;
        if (!\is_int($exp) || !\is_int($iat)) {
            throw new VrcNexusOidcException('exp');
        }
        if ($now >= $exp + self::LEEWAY) {
            throw new VrcNexusOidcException('exp');
        }
        if ($iat > $now + self::LEEWAY || $exp - $iat > self::MAX_LIFETIME || $exp < $iat) {
            throw new VrcNexusOidcException('iat');
        }
        if (isset($claims['nbf']) && (!\is_int($claims['nbf']) || $claims['nbf'] > $now + self::LEEWAY)) {
            throw new VrcNexusOidcException('iat');
        }
        if (!\is_string($claims['nonce'] ?? null) || !\hash_equals($expectedNonce, $claims['nonce'])) {
            throw new VrcNexusOidcException('nonce');
        }
        if (!\is_string($claims['sub'] ?? null) || !\preg_match('/^[1-9][0-9]{0,9}$/', $claims['sub'])) {
            throw new VrcNexusOidcException('sub');
        }

        return $claims;
    }

    /**
     * The website's public keys (<site>/oauth.php?r=jwks – works without URL rewriting). TLS verification stays on
     * (WoltLab's HttpFactory default), short timeout, size limit. Throws on any problem.
     */
    public static function fetchJwks(): array
    {
        $site = VrcNexusAccount::siteUrl();
        if ($site === '') {
            throw new VrcNexusOidcException('config');
        }
        $response = HttpFactory::makeClientWithTimeout(5)->send(new Request('GET', $site . '/oauth.php?r=jwks', [
            'Accept' => 'application/json',
        ]), ['http_errors' => false]);
        $body = (string)$response->getBody();
        if ($response->getStatusCode() !== 200 || \strlen($body) > 65536) {
            throw new VrcNexusOidcException('jwks');
        }
        $jwks = JSON::decode($body);
        if (!\is_array($jwks) || !\is_array($jwks['keys'] ?? null)) {
            throw new VrcNexusOidcException('jwks');
        }

        return $jwks;
    }
}

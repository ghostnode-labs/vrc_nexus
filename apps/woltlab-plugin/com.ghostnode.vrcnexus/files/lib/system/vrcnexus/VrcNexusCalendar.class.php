<?php

namespace wcf\system\vrcnexus;

use GuzzleHttp\Psr7\Request;
use wcf\data\option\OptionEditor;
use wcf\system\io\HttpFactory;
use wcf\system\WCF;
use wcf\util\StringUtil;

/**
 * Box "GhostNode events" (since 1.3.0): the next public events of the GhostNode website.
 *
 * The cronjob calls <site>/api.php?r=calendar&days=N with a read-only API key (gnk_…, Bearer) and writes a small
 * cache file; the box only reads that file – no HTTP on page views. The website decides what the key may see; the forum
 * never asks for private scopes and additionally drops every entry that is flagged private or not public. Everything
 * from the response is re-validated (types, lengths, dates) before it is cached and again when it is read.
 *
 * Website response (inc/modules/webapi.php "GET calendar"): {"items":[{"title","start","end","all_day","kind","location"}]}
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.3.0
 */
final class VrcNexusCalendar
{
    public const CACHE_FILE = 'cache/vrcnexus_calendar.json';

    /** hard limits independent of the options */
    public const MAX_BODY = 524288;
    public const MAX_SCAN = 200;
    public const MAX_KEEP = 20;

    private const KEY_PLAIN = '/^gnk_[0-9a-f]{40}$/';
    private const DATE = '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/';

    // ---------- options ----------

    public static function days(): int
    {
        return \max(1, \min(60, \defined('VRCNEXUS_CALENDAR_DAYS') ? (int)VRCNEXUS_CALENDAR_DAYS : 14));
    }

    public static function maxItems(): int
    {
        return \max(1, \min(self::MAX_KEEP, \defined('VRCNEXUS_CALENDAR_MAX') ? (int)VRCNEXUS_CALENDAR_MAX : 5));
    }

    private static function storedKey(): string
    {
        return StringUtil::trim(\defined('VRCNEXUS_CALENDAR_KEY') ? (string)VRCNEXUS_CALENDAR_KEY : '');
    }

    /** The usable API key (plain "gnk_…" or decrypted "v1:…"), otherwise ''. */
    public static function apiKey(): string
    {
        $stored = self::storedKey();
        if (\preg_match(self::KEY_PLAIN, $stored) === 1) {
            return $stored;
        }

        return self::decrypt($stored);
    }

    public static function isConfigured(): bool
    {
        return GhostnodePoster::site() !== '' && self::apiKey() !== '';
    }

    // ---------- key at rest (same scheme as the link token, own key label) ----------

    private static function secretKey(): string
    {
        $secret = \defined('SIGNATURE_SECRET') ? (string)SIGNATURE_SECRET : '';
        if (\mb_strlen($secret, '8bit') < 15) {
            throw new \RuntimeException('SIGNATURE_SECRET is missing or too short.');
        }

        return \hash_hmac('sha256', 'com.ghostnode.vrcnexus|calendarkey', $secret, true);
    }

    public static function encrypt(string $key): string
    {
        $iv = \random_bytes(12);
        $tag = '';
        $cipher = \openssl_encrypt($key, 'aes-256-gcm', self::secretKey(), \OPENSSL_RAW_DATA, $iv, $tag, 'vrcnexus-cal');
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
        try {
            $plain = \openssl_decrypt(\substr($raw, 28), 'aes-256-gcm', self::secretKey(), \OPENSSL_RAW_DATA, \substr($raw, 0, 12), \substr($raw, 12, 16), 'vrcnexus-cal');
        } catch (\RuntimeException $e) {
            return '';
        }

        return \is_string($plain) && \preg_match(self::KEY_PLAIN, $plain) === 1 ? $plain : '';
    }

    /** Cronjob: replaces a plain key in the option by its encrypted form. */
    public static function protectKey(): void
    {
        $stored = self::storedKey();
        if (\preg_match(self::KEY_PLAIN, $stored) !== 1) {
            return;
        }
        $statement = WCF::getDB()->prepare('SELECT optionID FROM wcf1_option WHERE optionName = ?');
        $statement->execute(['vrcnexus_calendar_key']);
        $id = (int)$statement->fetchSingleColumn();
        if ($id > 0) {
            OptionEditor::updateAll([$id => self::encrypt($stored)]);
        }
    }

    // ---------- parsing (also used for the cache file) ----------

    /**
     * @param mixed $data decoded JSON
     * @return array<int, array{title:string,start:int,end:int,allDay:bool,kind:string,location:string}>|null null = not a calendar response
     */
    public static function clean($data, int $now): ?array
    {
        if (!\is_array($data) || !isset($data['items']) || !\is_array($data['items'])) {
            return null;
        }
        $text = static fn ($v, int $max): string => \mb_substr(StringUtil::trim(\preg_replace('/[\x00-\x1f\x7f\s]+/u', ' ', \is_scalar($v) ? (string)$v : '') ?? ''), 0, $max);
        $time = static function ($v): ?int {
            if (!\is_string($v) || \preg_match(self::DATE, $v) !== 1) {
                return null;
            }
            try {
                return (new \DateTimeImmutable($v))->getTimestamp();
            } catch (\Exception $e) {
                return null;
            }
        };
        $out = [];
        foreach (\array_slice(\array_values($data['items']), 0, self::MAX_SCAN) as $it) {
            if (!\is_array($it)) {
                continue;
            }
            // only public events: skip anything flagged otherwise (the website decides; this is a second lock)
            if (!empty($it['private']) || (isset($it['visibility']) && $it['visibility'] !== 'public') || (\array_key_exists('public', $it) && !$it['public'])) {
                continue;
            }
            $title = $text($it['title'] ?? '', 120);
            $start = $time($it['start'] ?? null);
            if ($title === '' || $start === null) {
                continue;
            }
            $end = $time($it['end'] ?? null) ?? $start;
            $allDay = !empty($it['all_day']) || !empty($it['allDay']);
            if ($end < $start) {
                $end = $start;
            }
            if (($allDay ? $end + 86400 : $end) < $now) {
                continue;   // already over
            }
            $out[] = ['title' => $title, 'start' => $start, 'end' => $end, 'allDay' => $allDay, 'kind' => $text($it['kind'] ?? '', 30), 'location' => $text($it['location'] ?? '', 80)];
        }
        \usort($out, static fn (array $a, array $b): int => $a['start'] <=> $b['start']);

        return \array_slice($out, 0, self::MAX_KEEP);
    }

    // ---------- cache ----------

    public static function cachePath(): string
    {
        return (\defined('WCF_DIR') ? WCF_DIR : '') . self::CACHE_FILE;
    }

    /** Events from the cache file (still running or upcoming), at most the configured number. Never does HTTP. */
    public static function items(?int $now = null, ?int $max = null): array
    {
        $now ??= \defined('TIME_NOW') ? TIME_NOW : \time();
        $file = self::cachePath();
        if (!\is_file($file) || \filesize($file) > self::MAX_BODY) {
            return [];
        }
        $data = \json_decode((string)\file_get_contents($file), true);
        $items = self::clean(\is_array($data) ? ['items' => $data['items'] ?? null] : null, $now);

        return \array_slice($items ?? [], 0, $max ?? self::maxItems());
    }

    /**
     * Cronjob: fetches the calendar and replaces the cache. Any error (network, timeout, HTTP status, bad JSON) keeps
     * the old cache. Returns true if the cache was renewed.
     *
     * @param callable|null $transport fn(string $url, array $headers): array{0:int,1:string} (status, body); tests only
     */
    public static function refresh(?callable $transport = null, ?int $now = null): bool
    {
        $now ??= \defined('TIME_NOW') ? TIME_NOW : \time();
        $key = self::apiKey();
        if ($key === '') {
            @\unlink(self::cachePath());   // box switched off: do not keep old events around

            return false;
        }
        $url = GhostnodePoster::site() . '/api.php?r=calendar&public=1&days=' . self::days();   // public=1: die Webseite liefert nur öffentliche Termine, egal was der Schlüssel dürfte
        $headers = ['Accept' => 'application/json', 'Authorization' => 'Bearer ' . $key];
        try {
            if ($transport !== null) {
                [$status, $body] = $transport($url, $headers);
            } else {
                $response = HttpFactory::makeClientWithTimeout(8)->send(new Request('GET', $url, $headers), ['http_errors' => false]);
                $status = $response->getStatusCode();
                $body = (string)$response->getBody();
            }
        } catch (\Throwable $e) {
            return false;
        }
        if ($status !== 200 || \strlen($body) > self::MAX_BODY) {
            return false;
        }
        try {
            $data = \json_decode($body, true, 16, \JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            return false;
        }
        $items = self::clean($data, $now);
        if ($items === null) {
            return false;
        }
        $file = self::cachePath();
        $tmp = $file . '.' . \bin2hex(\random_bytes(4)) . '.tmp';
        $json = \json_encode(['fetched' => $now, 'items' => \array_map(static fn (array $i): array => [
            'title' => $i['title'], 'start' => \gmdate('Y-m-d\TH:i:s\Z', $i['start']), 'end' => \gmdate('Y-m-d\TH:i:s\Z', $i['end']),
            'all_day' => $i['allDay'], 'kind' => $i['kind'], 'location' => $i['location'],
        ], $items)], \JSON_UNESCAPED_UNICODE | \JSON_UNESCAPED_SLASHES);
        if (!\is_string($json) || @\file_put_contents($tmp, $json) === false) {
            return false;
        }
        if (!@\rename($tmp, $file)) {
            @\unlink($tmp);

            return false;
        }

        return true;
    }

    public static function pageUrl(): string
    {
        return GhostnodePoster::site() . '/calendar.php';
    }
}

<?php

namespace wcf\system\vrcnexus;

/**
 * Poster addresses of the GhostNode website for [gnposter] (since 1.3.0).
 *
 * Public image form on the website: <site>/p.php/<slug>.png (or .jpg), read in the website's p.php / ps_public_url().
 * The slug is validated strictly here (lower case letters, digits, "_" and "-"); the base address is the ACP option
 * "Address of the GhostNode website" with the public website as fallback.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.3.0
 */
final class GhostnodePoster
{
    public const FALLBACK_SITE = 'https://ghostnode-labs.dev';

    public const SLUG_PATTERN = '/^[a-z0-9][a-z0-9_-]{0,63}$/';

    /** Valid slug (lower-cased like the website does) or null. */
    public static function slug(string $raw): ?string
    {
        $slug = \strtolower(\trim($raw));

        return \preg_match(self::SLUG_PATTERN, $slug) === 1 ? $slug : null;
    }

    public static function format(string $attribute): string
    {
        return \strtolower(\trim($attribute)) === 'jpg' ? 'jpg' : 'png';
    }

    public static function site(): string
    {
        return VrcNexusAccount::siteUrl() ?: self::FALLBACK_SITE;
    }

    public static function imageUrl(string $slug, string $format = 'png'): string
    {
        return self::site() . '/p.php/' . \rawurlencode($slug) . '.' . ($format === 'jpg' ? 'jpg' : 'png');
    }
}

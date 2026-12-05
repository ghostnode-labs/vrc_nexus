<?php

namespace wcf\system\vrcnexus;

use wcf\system\cache\builder\VrcNexusMarkerCacheBuilder;

/**
 * Lazy lookup for the GhostNode marker in the post sidebar (since 1.3.0). Assigned once per page as {$vrcnexusMarker};
 * the first call loads the whole (small) map from the cache builder – one cache read per request, no query per post, no HTTP.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
final class VrcNexusMarker
{
    private static ?self $instance = null;

    private ?array $map = null;

    /** @param (callable(): array)|null $loader tests only */
    public function __construct(private $loader = null)
    {
    }

    public static function instance(): self
    {
        return self::$instance ??= new self();
    }

    private function map(): array
    {
        if ($this->map === null) {
            $map = $this->loader !== null ? ($this->loader)() : VrcNexusMarkerCacheBuilder::getInstance()->getData();
            $this->map = \is_array($map) ? $map : [];
        }

        return $this->map;
    }

    public function isLinked(int $userID): bool
    {
        return $userID > 0 && isset($this->map()[$userID]);
    }

    /** In VRChat right now (released on the website, fresh status). */
    public function isOnline(int $userID): bool
    {
        return $userID > 0 && ($this->map()[$userID] ?? 0) === 1;
    }
}

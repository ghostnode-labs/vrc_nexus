<?php

namespace wcf\system\cache\builder;

use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\WCF;

/**
 * Forum users with a valid GhostNode link: userID => 1 (in VRChat now and released) or 0 (since 1.3.0).
 * One query per rebuild; the presence cronjob and link/unlink reset it. Used for the post sidebar marker.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusMarkerCacheBuilder extends AbstractCacheBuilder
{
    /**
     * @inheritDoc
     */
    protected $maxLifetime = 300;

    /**
     * @inheritDoc
     */
    protected function rebuild(array $parameters)
    {
        $statement = WCF::getDB()->prepare('SELECT userID, onlineState, checkTime FROM wcf1_vrcnexus_link WHERE isValid = 1');
        $statement->execute();
        $map = [];
        while ($row = $statement->fetchArray()) {
            $map[(int)$row['userID']] = ((int)$row['onlineState'] === 1 && (int)$row['checkTime'] > TIME_NOW - VrcNexusAccount::FRESH) ? 1 : 0;
        }

        return $map;
    }
}

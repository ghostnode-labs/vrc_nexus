<?php

namespace wcf\system\cronjob;

use wcf\data\cronjob\Cronjob;
use wcf\system\vrcnexus\VrcNexusCalendar;

/**
 * Refreshes the cache of the box "GhostNode events" (since 1.3.0) and encrypts a freshly entered API key.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusCalendarCronjob extends AbstractCronjob
{
    /**
     * @inheritDoc
     */
    public function execute(Cronjob $cronjob)
    {
        parent::execute($cronjob);

        try {
            VrcNexusCalendar::refresh();
            VrcNexusCalendar::protectKey();
        } catch (\Throwable $e) {
            // keep the old cache; the next run tries again
        }
    }
}

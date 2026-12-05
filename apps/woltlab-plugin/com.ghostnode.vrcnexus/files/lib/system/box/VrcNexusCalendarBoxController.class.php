<?php

namespace wcf\system\box;

use wcf\system\vrcnexus\VrcNexusCalendar;
use wcf\system\WCF;

/**
 * Box "GhostNode events" (since 1.3.0): next public events from the cache file written by the cronjob – no HTTP here.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusCalendarBoxController extends AbstractBoxController
{
    /**
     * @inheritDoc
     */
    protected static $supportedPositions = ['sidebarLeft', 'sidebarRight', 'contentTop', 'contentBottom', 'footerBoxes'];

    /**
     * @inheritDoc
     */
    protected function loadContent()
    {
        $items = VrcNexusCalendar::items();
        if ($items === []) {
            return;
        }
        $this->content = WCF::getTPL()->fetch('boxVrcNexusCalendar', 'wcf', [
            'vrcCalendarItems' => \array_map(static fn (array $i): object => (object)$i, $items),
            'vrcCalendarUrl' => VrcNexusCalendar::pageUrl(),
            'box' => $this->box,
        ], true);
    }
}

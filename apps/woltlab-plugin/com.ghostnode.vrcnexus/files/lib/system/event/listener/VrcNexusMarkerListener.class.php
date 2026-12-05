<?php

namespace wcf\system\event\listener;

use wcf\system\vrcnexus\VrcNexusMarker;
use wcf\system\WCF;

/**
 * Hands the lazy marker lookup to the templates (since 1.3.0). Nothing is loaded until a post sidebar asks.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
final class VrcNexusMarkerListener implements IParameterizedEventListener
{
    /**
     * @inheritDoc
     */
    public function execute($eventObj, $className, $eventName, array &$parameters)
    {
        WCF::getTPL()->assign('vrcnexusMarker', VrcNexusMarker::instance());
    }
}

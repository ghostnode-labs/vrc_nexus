<?php

namespace wcf\system\cronjob;

use wcf\data\cronjob\Cronjob;
use wcf\system\vrcnexus\VrcNexusAccount;

/**
 * Refreshes the cached GhostNode status of all linked forum accounts (one request per 100 links).
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusPresenceCronjob extends AbstractCronjob
{
    /**
     * @inheritDoc
     */
    public function execute(Cronjob $cronjob)
    {
        parent::execute($cronjob);

        VrcNexusAccount::refreshAll();
    }
}

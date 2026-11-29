<?php

namespace wcf\action;

use Laminas\Diactoros\Response\RedirectResponse;
use wcf\page\VrcNexusAccountPage;
use wcf\system\request\LinkHandler;
use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\WCF;

/**
 * Removes the link of the signed-in forum account and revokes the token on the website (POST with security token).
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
final class VrcNexusUnlinkAction extends AbstractSecureAction
{
    /**
     * @inheritDoc
     */
    public $loginRequired = true;

    public function execute()
    {
        parent::execute();

        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
            VrcNexusAccount::deleteLink((int)WCF::getUser()->userID);
        }

        $this->executed();

        return new RedirectResponse(LinkHandler::getInstance()->getControllerLink(VrcNexusAccountPage::class, ['unlinked' => 1]));
    }
}

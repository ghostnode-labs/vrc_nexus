<?php

namespace wcf\action;

use Laminas\Diactoros\Response\RedirectResponse;
use wcf\system\exception\IllegalLinkException;
use wcf\system\request\LinkHandler;
use wcf\system\vrcnexus\VrcNexusLogin;

/**
 * Alias for "Mit GhostNode anmelden" (since 1.2.0). WoltLab builds the controller name "<Provider>Auth" from authData
 * for accounts registered with a third-party login (checked in WoltLab/WCF 6.0 lib/form/LostPasswordForm.class.php:
 * "Forgot password" redirects such accounts to ucfirst(provider) . 'Auth'). For authData "ghostnode:<id>" that is
 * "GhostnodeAuth" – this action forwards to wcf\action\VrcNexusAuthAction, which does all the work and all checks.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.2.0
 */
final class GhostnodeAuthAction extends AbstractAction
{
    public function execute()
    {
        parent::execute();

        if (!VrcNexusLogin::isEnabled()) {
            throw new IllegalLinkException();
        }

        return new RedirectResponse(LinkHandler::getInstance()->getControllerLink(VrcNexusAuthAction::class));
    }
}

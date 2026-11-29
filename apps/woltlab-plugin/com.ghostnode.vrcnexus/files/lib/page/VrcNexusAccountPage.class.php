<?php

namespace wcf\page;

use wcf\system\menu\user\UserMenu;
use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\WCF;

/**
 * Account management → "GhostNode / VRC Nexus": shows the link state and the buttons to link or unlink.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusAccountPage extends AbstractPage
{
    /**
     * @inheritDoc
     */
    public $loginRequired = true;

    /**
     * @var array|null
     */
    public $link;

    /**
     * @inheritDoc
     */
    public function readData()
    {
        parent::readData();

        $this->link = VrcNexusAccount::getLink((int)WCF::getUser()->userID);
    }

    /**
     * @inheritDoc
     */
    public function assignVariables()
    {
        parent::assignVariables();

        WCF::getTPL()->assign([
            'vrcLink' => $this->link,
            'vrcConfigured' => VrcNexusAccount::isConfigured(),
            'vrcSiteUrl' => VrcNexusAccount::siteUrl(),
            'vrcJustLinked' => !empty($_GET['linked']),
            'vrcJustUnlinked' => !empty($_GET['unlinked']),
        ]);
    }

    /**
     * @inheritDoc
     */
    public function show()
    {
        UserMenu::getInstance()->setActiveMenuItem('wcf.user.menu.profile.vrcnexus');

        parent::show();
    }
}

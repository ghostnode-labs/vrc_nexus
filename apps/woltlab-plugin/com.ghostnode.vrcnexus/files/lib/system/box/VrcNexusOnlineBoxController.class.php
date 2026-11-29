<?php

namespace wcf\system\box;

use wcf\system\cache\runtime\UserProfileRuntimeCache;
use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\WCF;

/**
 * Box "In VRChat right now": linked forum members who released their online status on the website and are in VRChat
 * (reported by the VRC Nexus desktop app). Only yes/no – never world, instance or friends. Data from the cronjob cache.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusOnlineBoxController extends AbstractBoxController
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
        if (!VrcNexusAccount::isConfigured()) {
            return;
        }
        $ids = VrcNexusAccount::onlineUserIDs(30);
        $users = [];
        foreach (UserProfileRuntimeCache::getInstance()->getObjects($ids) as $profile) {
            if ($profile !== null && !$profile->banned) {
                $users[] = $profile;
            }
        }
        if ($users === []) {
            return;
        }
        $this->content = WCF::getTPL()->fetch('boxVrcNexusOnline', 'wcf', [
            'vrcOnlineUsers' => $users,
            'box' => $this->box,
        ], true);
    }
}

<?php

namespace wcf\system\option\user;

use wcf\data\user\option\UserOption;
use wcf\data\user\User;
use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\WCF;
use wcf\util\StringUtil;

/**
 * Profile field "VRChat": the VRChat user ID or vrchat.com profile link the member entered → link to the VRChat profile.
 * If the member linked a GhostNode account and released the online status there, a small "in VRChat" marker is added.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusVrchatUserOptionOutput implements IUserOptionOutput
{
    public const PATTERN = '~(usr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})~i';

    /**
     * @inheritDoc
     */
    public function getOutput(User $user, UserOption $option, $value)
    {
        if (\preg_match(self::PATTERN, StringUtil::trim((string)$value), $match) !== 1) {
            return '';
        }
        $id = \strtolower($match[1]);
        $url = 'https://vrchat.com/home/user/' . $id;
        $html = '<a href="' . StringUtil::encodeHTML($url) . '" class="externalURL" target="_blank" rel="nofollow noopener noreferrer ugc">'
            . StringUtil::encodeHTML(WCF::getLanguage()->get('wcf.vrcnexus.profile.open')) . '</a>';

        $link = VrcNexusAccount::getLink((int)$user->userID);
        if ($link && (int)$link['isValid'] === 1 && (int)$link['onlineState'] === 1 && (int)$link['checkTime'] > TIME_NOW - VrcNexusAccount::FRESH) {
            $html .= ' <span class="badge green">' . StringUtil::encodeHTML(WCF::getLanguage()->get('wcf.vrcnexus.online.now')) . '</span>';
        }

        return $html;
    }
}

<?php

namespace wcf\system\option\user;

use wcf\data\user\option\UserOption;
use wcf\data\user\User;
use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\WCF;
use wcf\util\StringUtil;

/**
 * Profile field "VRChat": the VRChat user ID or vrchat.com profile link the member entered → compact VRChat card
 * (icon, "VRChat", shortened ID, button to the profile). If the member linked a GhostNode account and released it,
 * the VRChat name and an "in VRChat right now" marker come from the local cache table wcf1_vrcnexus_link.
 * No request to VRChat is made.
 *
 * Studied for the interface: wcf\system\option\user\IUserOptionOutput and MessageUserOptionOutput (WoltLab/WCF 6.0);
 * the template is rendered with TemplateEngine::fetch().
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusVrchatUserOptionOutput implements IUserOptionOutput
{
    public const PATTERN = '~(usr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})~i';

    /**
     * "usr_abcdef12-…-123456789abc" → "usr_abcdef12…9abc"
     */
    public static function shortenID(string $id): string
    {
        return \substr($id, 0, 12) . '…' . \substr($id, -4);
    }

    /**
     * @inheritDoc
     */
    public function getOutput(User $user, UserOption $option, $value)
    {
        if (\preg_match(self::PATTERN, StringUtil::trim((string)$value), $match) !== 1) {
            return '';
        }
        $id = \strtolower($match[1]);

        $name = '';
        $online = false;
        $link = VrcNexusAccount::getLink((int)$user->userID);
        if ($link && (int)$link['isValid'] === 1 && (int)$link['checkTime'] > TIME_NOW - VrcNexusAccount::FRESH) {
            $name = (string)$link['vrchatName'];
            $online = (int)$link['onlineState'] === 1;
        }

        return WCF::getTPL()->fetch('vrcNexusProfileCard', 'wcf', [
            'vrcID' => $id,
            'vrcShortID' => self::shortenID($id),
            'vrcURL' => 'https://vrchat.com/home/user/' . $id,
            'vrcName' => $name,
            'vrcOnline' => $online,
        ]);
    }
}

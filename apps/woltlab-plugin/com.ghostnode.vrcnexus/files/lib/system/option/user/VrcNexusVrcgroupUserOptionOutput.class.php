<?php

namespace wcf\system\option\user;

use wcf\data\user\option\UserOption;
use wcf\data\user\User;
use wcf\system\vrcnexus\VrcNexusInfo;
use wcf\util\StringUtil;

/**
 * Profile field "VRChat group": a grp_… ID or vrchat.com group link entered by the member → group card.
 * Name and image come from the info source configured in the ACP (cached, see VrcNexusInfo); without one the card
 * shows the ID and the link. No request to VRChat is made.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
class VrcNexusVrcgroupUserOptionOutput implements IUserOptionOutput
{
    public const PATTERN = '~(grp_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})~i';

    /**
     * @inheritDoc
     */
    public function getOutput(User $user, UserOption $option, $value)
    {
        if (\preg_match(self::PATTERN, StringUtil::trim((string)$value), $match) !== 1) {
            return '';
        }

        return VrcNexusInfo::renderCard('group', \strtolower($match[1]));
    }
}

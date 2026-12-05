<?php

namespace wcf\system\bbcode;

use wcf\system\vrcnexus\GhostnodePoster;
use wcf\system\WCF;
use wcf\util\StringUtil;

/**
 * Parses [gnposter]slug[/gnposter] (optional attribute png|jpg): the VRChat poster image of the GhostNode website,
 * lazy loaded, linked to the full image. Invalid slugs are shown as escaped text; nothing is requested by the forum itself.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.3.0
 */
final class GhostnodePosterBBCode extends AbstractBBCode
{
    /**
     * @inheritDoc
     */
    public function getParsedTag(array $openingTag, $content, array $closingTag, BBCodeParser $parser): string
    {
        $raw = StringUtil::decodeHTML(\trim(\strip_tags((string)$content)));
        $slug = GhostnodePoster::slug($raw);
        if ($slug === null) {
            return StringUtil::encodeHTML($raw);
        }
        $url = GhostnodePoster::imageUrl($slug, GhostnodePoster::format((string)($openingTag['attributes'][0] ?? '')));

        if ($parser->getOutputType() !== 'text/html') {
            return StringUtil::getAnchorTag($url, $slug);
        }
        $alt = \str_replace('%s', $slug, (string)WCF::getLanguage()->get('wcf.vrcnexus.poster.alt'));

        return '<a href="' . StringUtil::encodeHTML($url) . '" class="gnPosterLink" target="_blank" rel="nofollow ugc noopener">'
            . '<img src="' . StringUtil::encodeHTML($url) . '" alt="' . StringUtil::encodeHTML($alt) . '" loading="lazy" class="gnPosterImage" style="max-width:100%;height:auto"></a>';
    }
}

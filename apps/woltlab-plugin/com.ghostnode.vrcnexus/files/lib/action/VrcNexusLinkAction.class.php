<?php

namespace wcf\action;

use GuzzleHttp\Psr7\Request;
use Laminas\Diactoros\Response\RedirectResponse;
use Psr\Http\Message\ResponseInterface;
use wcf\page\VrcNexusAccountPage;
use wcf\system\exception\IllegalLinkException;
use wcf\system\exception\NamedUserException;
use wcf\system\request\LinkHandler;
use wcf\system\user\authentication\oauth\User as OauthUser;
use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\WCF;
use wcf\util\JSON;

/**
 * Links the signed-in forum account with a GhostNode account: OAuth 2.0 authorization code with PKCE and state
 * (WoltLab's AbstractOauth2Action), scope "presence" only. The callback address of this action must be registered as the
 * redirect address of the app on the website (Developer portal → OAuth apps), e.g. https://forum.example/index.php?vrc-nexus-link/
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 */
final class VrcNexusLinkAction extends AbstractOauth2Action
{
    /**
     * @inheritDoc
     */
    public $loginRequired = true;

    public function readParameters()
    {
        parent::readParameters();

        if (!VrcNexusAccount::isConfigured()) {
            throw new IllegalLinkException();
        }
    }

    protected function getTokenEndpoint(): string
    {
        return VrcNexusAccount::siteUrl() . '/oauth.php?r=token';
    }

    protected function getClientId(): string
    {
        return VrcNexusAccount::clientId();
    }

    protected function getClientSecret(): string
    {
        return VrcNexusAccount::clientSecret();
    }

    protected function getScope(): string
    {
        return VrcNexusAccount::SCOPE;
    }

    protected function getAuthorizeUrl(): string
    {
        return VrcNexusAccount::siteUrl() . '/oauth.php?r=authorize';
    }

    protected function getCallbackUrl(): string
    {
        return LinkHandler::getInstance()->getControllerLink(self::class);
    }

    protected function supportsState(): bool
    {
        return true;
    }

    protected function usePkce(): bool
    {
        return true;
    }

    protected function getUser(array $accessToken): OauthUser
    {
        $token = (string)($accessToken['access_token'] ?? '');
        $scopes = \preg_split('/[\s,]+/', (string)($accessToken['scope'] ?? ''));
        if (!\preg_match('/^gno_[0-9a-f]{40}$/', $token) || !\in_array(VrcNexusAccount::SCOPE, $scopes, true)) {
            throw new NamedUserException(WCF::getLanguage()->get('wcf.vrcnexus.link.error.scope'));
        }
        $presence = VrcNexusAccount::presence($token);
        if ($presence === null) {
            throw new NamedUserException(WCF::getLanguage()->get('wcf.vrcnexus.link.error.scope'));
        }

        return new OauthUser([
            '__id' => (string)$presence['id'],
            '__username' => $presence['name'] !== '' ? $presence['name'] : ('#' . $presence['id']),
            'presence' => $presence,
            'token' => $token,
        ]);
    }

    protected function processUser(OauthUser $oauthUser): ResponseInterface
    {
        $ok = VrcNexusAccount::saveLink((int)WCF::getUser()->userID, $oauthUser['presence'], $oauthUser['token']);
        if (!$ok) {
            VrcNexusAccount::revoke($oauthUser['token']);   // never keep a token we do not store

            throw new NamedUserException(WCF::getLanguage()->get('wcf.vrcnexus.link.error.taken'));
        }

        return new RedirectResponse(LinkHandler::getInstance()->getControllerLink(VrcNexusAccountPage::class, ['linked' => 1]));
    }

    protected function handleError(string $error): ResponseInterface
    {
        // "access_denied" = the person clicked "Ablehnen" on the website: back to the account page, no error page
        if ($error === 'access_denied') {
            return new RedirectResponse(LinkHandler::getInstance()->getControllerLink(VrcNexusAccountPage::class));
        }

        return parent::handleError($error);
    }
}

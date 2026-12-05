<?php

namespace wcf\action;

use Laminas\Diactoros\Response\RedirectResponse;
use Psr\Http\Message\ResponseInterface;
use wcf\data\user\User;
use wcf\form\LoginForm;
use wcf\form\MultifactorAuthenticationForm;
use wcf\form\RegisterForm;
use wcf\page\VrcNexusAccountPage;
use wcf\system\event\EventHandler;
use wcf\system\exception\IllegalLinkException;
use wcf\system\exception\NamedUserException;
use wcf\system\request\LinkHandler;
use wcf\system\user\authentication\event\UserLoggedIn;
use wcf\system\user\authentication\oauth\User as OauthUser;
use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\vrcnexus\VrcNexusLogin;
use wcf\system\vrcnexus\VrcNexusOidc;
use wcf\system\vrcnexus\VrcNexusOidcException;
use wcf\system\WCF;
use wcf\util\UserUtil;

/**
 * "Mit GhostNode anmelden": login and registration with the GhostNode website's OpenID Connect provider (since 1.2.0).
 *
 * OAuth 2.0 authorization code + PKCE + state (WoltLab's AbstractOauth2Action) plus an OIDC nonce; the id_token is
 * verified with the website's RS256 key (wcf\system\vrcnexus\VrcNexusOidc). Same app (website address, client ID,
 * client secret) as the account link; register this action's address as a second redirect address of the app:
 * https://<forum>/index.php?vrc-nexus-auth/
 *
 * Flows (decisions in wcf\system\vrcnexus\VrcNexusLogin::decide()):
 *   guest, GhostNode account bound to a forum account → login (banned refused, multi-factor required if enabled)
 *   guest, not bound → WoltLab registration with prefilled username, no password (like WoltLab's GitHub login);
 *                      after registering the account is bound (authData + link). Registration disabled → message.
 *   logged in → links the account (same as VrcNexusLinkAction); bound to someone else → refused.
 * Never matches existing forum accounts by e-mail or username.
 *
 * Flow studied (read only): WoltLab/WCF 6.0 lib/action/GithubAuthAction.class.php, lib/action/AbstractOauth2Action.class.php,
 * lib/form/LoginForm.class.php. Own implementation.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.2.0
 */
final class VrcNexusAuthAction extends AbstractOauth2Action
{
    /** key of AbstractOauth2Action's PKCE verifier in the session (private there) – removed after use, see codeToAccessToken() */
    private const PARENT_PKCE_KEY = AbstractOauth2Action::class . "\0pkce";

    public function readParameters()
    {
        parent::readParameters();

        if (!VrcNexusLogin::isEnabled()) {
            throw new IllegalLinkException();
        }

        // too many failed GhostNode logins from this address: wait (WoltLab's own failure table, also visible in the ACP)
        if (isset($_GET['code']) && VrcNexusLogin::tooManyFailures(UserUtil::getIpAddress(), TIME_NOW)) {
            throw new NamedUserException(WCF::getLanguage()->getDynamicVariable('wcf.vrcnexus.login.error.blocked'));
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
        return VrcNexusOidc::SCOPE;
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

    /**
     * Adds the single-use OIDC nonce (bound to this browser session) to the authorize request.
     */
    protected function initiate(): ResponseInterface
    {
        $nonce = VrcNexusOidc::newNonce();
        WCF::getSession()->register(VrcNexusLogin::SESSION_NONCE, VrcNexusLogin::nonceRecord($nonce, TIME_NOW));

        $response = parent::initiate();
        $location = $response->getHeaderLine('Location');

        return $response->withHeader('Location', $location . '&' . \http_build_query(['nonce' => $nonce], '', '&'));
    }

    protected function codeToAccessToken(string $code): array
    {
        try {
            return parent::codeToAccessToken($code);
        } finally {
            WCF::getSession()->unregister(self::PARENT_PKCE_KEY);   // PKCE verifier is single use as well
        }
    }

    protected function getUser(array $accessToken): OauthUser
    {
        $session = WCF::getSession();
        $nonce = VrcNexusLogin::nonceFromRecord($session->getVar(VrcNexusLogin::SESSION_NONCE), TIME_NOW);
        $session->unregister(VrcNexusLogin::SESSION_NONCE);

        $token = (string)($accessToken['access_token'] ?? '');
        try {
            if ($nonce === '') {
                throw new VrcNexusOidcException('nonce');
            }
            $claims = VrcNexusOidc::verifyIdToken(
                (string)($accessToken['id_token'] ?? ''),
                VrcNexusOidc::fetchJwks(),
                VrcNexusAccount::siteUrl(),
                VrcNexusAccount::clientId(),
                $nonce,
                TIME_NOW
            );
        } catch (VrcNexusOidcException $e) {
            $this->fail($token, $e->getMessage());
        } catch (\Throwable $e) {
            // website not reachable (JWKS): revoke what we got, WoltLab's generic "httpError" page follows
            if (\preg_match('/^gno_[0-9a-f]{40}$/', $token)) {
                VrcNexusAccount::revoke($token);
            }

            throw $e;
        }

        // forum link data (scope "presence"); optional for the login itself – the identity comes from the id_token
        $presence = null;
        $rawToken = \preg_match('/^gno_[0-9a-f]{40}$/', $token) ? $token : '';
        $scopes = \preg_split('/[\s,]+/', (string)($accessToken['scope'] ?? '')) ?: [];
        if (\preg_match('/^gno_[0-9a-f]{40}$/', $token) && \in_array(VrcNexusAccount::SCOPE, $scopes, true)) {
            try {
                $presence = VrcNexusAccount::presence($token);
            } catch (\Throwable $e) {
                $presence = null;   // website briefly unreachable: login still works, link is not refreshed
            }
            if ($presence !== null && (string)$presence['id'] !== $claims['sub']) {
                $this->fail($token, 'sub');   // token and id_token from different accounts – never accept
            }
        } else {
            $token = '';
        }

        return new OauthUser([
            '__id' => $claims['sub'],
            '__username' => VrcNexusLogin::usernameSuggestion($claims),
            'presence' => $presence,
            'token' => $presence !== null ? $token : '',
            'rawToken' => $rawToken,   // revoked whenever it is not stored
        ]);
    }

    /**
     * Refuses the login: revokes the token we got, records the failure (reason code only) and shows a neutral message.
     */
    private function fail(string $token, string $reason): never
    {
        if (\preg_match('/^gno_[0-9a-f]{40}$/', $token)) {
            VrcNexusAccount::revoke($token);
        }
        VrcNexusLogin::recordFailure(UserUtil::getIpAddress(), UserUtil::getUserAgent(), $reason, TIME_NOW);

        throw new NamedUserException(WCF::getLanguage()->getDynamicVariable('wcf.vrcnexus.login.error.failed'));
    }

    protected function processUser(OauthUser $oauthUser): ResponseInterface
    {
        $sub = $oauthUser->getId();
        $token = (string)$oauthUser['token'];
        $unused = static function () use ($oauthUser): void {
            if ((string)$oauthUser['rawToken'] !== '') {
                VrcNexusAccount::revoke((string)$oauthUser['rawToken']);   // never keep a token we do not store
            }
        };

        try {
            $mapped = VrcNexusLogin::findUserID($sub);
        } catch (VrcNexusOidcException $e) {
            $unused();

            throw new NamedUserException(WCF::getLanguage()->getDynamicVariable('wcf.vrcnexus.login.error.ambiguous'));
        }
        $current = (int)WCF::getUser()->userID;

        switch (VrcNexusLogin::decide($current, $mapped, (bool)REGISTER_DISABLED)) {
            case 'taken':
                $unused();

                throw new NamedUserException(WCF::getLanguage()->get('wcf.vrcnexus.link.error.taken'));

            case 'link':
            case 'refresh':
                if ($oauthUser['presence'] === null || $token === '') {
                    $unused();

                    throw new NamedUserException(WCF::getLanguage()->get('wcf.vrcnexus.link.error.scope'));
                }
                if (!VrcNexusAccount::saveLink($current, $oauthUser['presence'], $token)) {
                    $unused();

                    throw new NamedUserException(WCF::getLanguage()->get('wcf.vrcnexus.link.error.taken'));
                }

                return new RedirectResponse(LinkHandler::getInstance()->getControllerLink(VrcNexusAccountPage::class, ['linked' => 1]));

            case 'login':
                $user = new User($mapped);
                if (($refusal = VrcNexusLogin::loginRefusal($user)) !== null) {
                    $unused();

                    throw new NamedUserException(WCF::getLanguage()->getDynamicVariable($refusal));
                }
                // refresh an existing link with the new token (old one is revoked); never create a link the person removed
                if ($oauthUser['presence'] !== null && $token !== '' && VrcNexusAccount::getLink($user->userID)) {
                    if (!VrcNexusAccount::saveLink($user->userID, $oauthUser['presence'], $token)) {
                        $unused();
                    }
                } else {
                    $unused();
                }

                $needsMultifactor = WCF::getSession()->changeUserAfterMultifactorAuthentication($user);
                if ($needsMultifactor) {
                    return new RedirectResponse(LinkHandler::getInstance()->getControllerLink(MultifactorAuthenticationForm::class, [
                        'url' => LinkHandler::getInstance()->getLink(),
                    ]));
                }
                EventHandler::getInstance()->fire(new UserLoggedIn($user));

                return new RedirectResponse(LinkHandler::getInstance()->getLink());

            case 'registerDisabled':
                $unused();

                throw new NamedUserException(WCF::getLanguage()->getDynamicVariable('wcf.vrcnexus.login.error.registerDisabled'));

            case 'register':
            default:
                $session = WCF::getSession();
                VrcNexusLogin::discardPending($session->getVar(VrcNexusLogin::SESSION_PENDING));   // an older, unfinished attempt
                $session->register('__3rdPartyProvider', VrcNexusLogin::PROVIDER);
                // stored without the token: the token is kept encrypted in our own pending record
                $session->register('__oauthUser', new OauthUser(['__id' => $sub, '__username' => $oauthUser->getUsername()]));
                $session->register('__username', $oauthUser->getUsername());
                $session->unregister('__email');   // GhostNode never sends an e-mail address; WoltLab's e-mail check stays
                $session->register(
                    VrcNexusLogin::SESSION_PENDING,
                    VrcNexusLogin::pendingRecord($sub, $oauthUser['presence'], $token, TIME_NOW)
                );
                if ($oauthUser['presence'] === null) {
                    $unused();
                }
                $session->update();

                return new RedirectResponse(LinkHandler::getInstance()->getControllerLink(RegisterForm::class));
        }
    }

    protected function handleError(string $error): ResponseInterface
    {
        WCF::getSession()->unregister(VrcNexusLogin::SESSION_NONCE);

        // "access_denied" = the person clicked "Ablehnen" on the website: back where they came from, no error page
        if ($error === 'access_denied') {
            return new RedirectResponse(WCF::getUser()->userID
                ? LinkHandler::getInstance()->getControllerLink(VrcNexusAccountPage::class)
                : LinkHandler::getInstance()->getControllerLink(LoginForm::class));
        }

        return parent::handleError($error);
    }
}

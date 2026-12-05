<?php

namespace wcf\system\event\listener;

use wcf\form\RegisterForm;
use wcf\system\exception\NamedUserException;
use wcf\system\vrcnexus\VrcNexusAccount;
use wcf\system\vrcnexus\VrcNexusLogin;
use wcf\system\vrcnexus\VrcNexusOidcException;
use wcf\system\WCF;

/**
 * Finishes a registration started with "Mit GhostNode anmelden" (since 1.2.0).
 *
 *   RegisterForm "registerVia3rdParty" (before the account is created): checks that the GhostNode data in the session is
 *     fresh and still unbound, then sets authData = "ghostnode:<id>". Otherwise the registration is stopped – WoltLab has
 *     already dropped the password for this "external" registration, so an account without authData could never log in.
 *   RegisterForm "saved" (after the account is created): stores the forum link (presence token, encrypted).
 *
 * WoltLab's RegisterForm only sets authData itself for its own providers (github, google, facebook, twitter) – checked in
 * WoltLab/WCF 6.0 lib/form/RegisterForm.class.php::save(). SessionHandler::changeUser() starts a new session during
 * save(), so the session data is read in the first event and kept in this object until "saved".
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.2.0
 */
final class VrcNexusRegisterListener implements IParameterizedEventListener
{
    /** pending GhostNode data of the registration running in this request */
    private static ?array $pending = null;

    /**
     * @param RegisterForm $eventObj
     */
    public function execute($eventObj, $className, $eventName, array &$parameters)
    {
        if ($eventName === 'registerVia3rdParty') {
            $this->beforeCreate($eventObj);
        } elseif ($eventName === 'saved') {
            $this->afterCreate();
        }
    }

    private function clearSession(): void
    {
        $session = WCF::getSession();
        foreach (['__3rdPartyProvider', '__oauthUser', '__username', VrcNexusLogin::SESSION_PENDING] as $key) {
            $session->unregister($key);
        }
    }

    /**
     * @param RegisterForm $form
     */
    private function beforeCreate($form): void
    {
        self::$pending = null;
        $session = WCF::getSession();
        if ($session->getVar('__3rdPartyProvider') !== VrcNexusLogin::PROVIDER) {
            return;
        }
        $pending = $session->getVar(VrcNexusLogin::SESSION_PENDING);
        $oauthUser = $session->getVar('__oauthUser');
        $sub = \is_object($oauthUser) && \method_exists($oauthUser, 'getId') ? (string)$oauthUser->getId() : '';

        if (!VrcNexusLogin::isEnabled() || !VrcNexusLogin::pendingValid($pending, TIME_NOW, $sub)) {
            VrcNexusLogin::discardPending($pending);
            $this->clearSession();

            throw new NamedUserException(WCF::getLanguage()->getDynamicVariable('wcf.vrcnexus.login.error.expired'));
        }
        try {
            $taken = VrcNexusLogin::findUserID($sub) !== null;
        } catch (VrcNexusOidcException $e) {
            $taken = true;
        }
        if ($taken) {
            VrcNexusLogin::discardPending($pending);
            $this->clearSession();

            throw new NamedUserException(WCF::getLanguage()->get('wcf.vrcnexus.link.error.taken'));
        }

        $form->additionalFields['authData'] = VrcNexusLogin::authData($sub);
        self::$pending = $pending;
    }

    private function afterCreate(): void
    {
        $pending = self::$pending;
        self::$pending = null;
        if ($pending === null) {
            return;
        }
        $this->clearSession();

        $userID = (int)WCF::getUser()->userID;
        $token = \is_string($pending['token'] ?? null) ? VrcNexusAccount::decrypt($pending['token']) : '';
        if ($userID && \is_array($pending['presence'] ?? null) && $token !== '') {
            if (!VrcNexusAccount::saveLink($userID, $pending['presence'], $token)) {
                VrcNexusAccount::revoke($token);
            }
        } elseif ($token !== '') {
            VrcNexusAccount::revoke($token);
        }
    }
}

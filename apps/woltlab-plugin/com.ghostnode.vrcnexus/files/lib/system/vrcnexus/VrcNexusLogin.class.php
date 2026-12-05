<?php

namespace wcf\system\vrcnexus;

use wcf\system\WCF;
use wcf\util\StringUtil;

/**
 * Decisions and storage for "Mit GhostNode anmelden" (since 1.2.0). The action (wcf\action\VrcNexusAuthAction) and the
 * registration listener only glue these pieces to WoltLab.
 *
 * Which forum account belongs to a GhostNode account (sub = GhostNode account ID):
 *   1. wcf1_vrcnexus_link.siteUserID = sub   (link made from inside the forum account, 1.1 flow, or after registering)
 *   2. wcf1_user.authData = "ghostnode:<sub>" (account registered with GhostNode – it has no password, like WoltLab's
 *      own GitHub/Google registrations)
 * Both pointing at different forum accounts → refused (never guess). There is NO matching by e-mail or username:
 * an existing forum account is only ever bound from inside that account (account takeover protection).
 *
 * Why the 1.1 link flow does not set authData: WoltLab's AccountManagementForm skips the current-password check for every
 * account with a non-empty authData, and authData holds only one provider (it would replace a GitHub/Google login).
 * The link table is therefore the mapping for accounts that already have a password.
 *
 * Studied (read only, WoltLab/WCF branch 6.0): lib/action/GithubAuthAction.class.php (flow for linked / logged-in /
 * new accounts), lib/form/RegisterForm.class.php (__3rdPartyProvider, __oauthUser, __username, event
 * "registerVia3rdParty"), lib/form/AccountManagementForm.class.php (authData semantics), lib/form/LoginForm.class.php +
 * lib/acp/form/LoginForm.class.php (changeUserAfterMultifactorAuthentication), lib/http/middleware/CheckUserBan.class.php,
 * lib/data/user/authentication/failure/UserAuthenticationFailure.class.php (failure table).
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.2.0
 */
final class VrcNexusLogin
{
    /** value of WoltLab's session variable "__3rdPartyProvider" and prefix of wcf1_user.authData */
    public const PROVIDER = 'ghostnode';

    /** session variables of this feature (all single use) */
    public const SESSION_NONCE = 'com.ghostnode.vrcnexus.oidc.nonce';

    public const SESSION_PENDING = 'com.ghostnode.vrcnexus.oidc.pending';

    /** nonce valid for 10 minutes (the website's codes live 5 minutes) */
    public const NONCE_TTL = 600;

    /** registration with GhostNode data must be finished within 30 minutes */
    public const PENDING_TTL = 1800;

    /** failed GhostNode logins per IP address within FAILURE_WINDOW before the IP has to wait */
    public const FAILURE_LIMIT = 10;

    public const FAILURE_WINDOW = 1800;

    /** marker in wcf1_user_authentication_failure.validationError */
    public const FAILURE_MARK = 'vrcnexus_oidc';

    public static function isEnabled(): bool
    {
        return \defined('VRCNEXUS_LOGIN_ENABLED') && VRCNEXUS_LOGIN_ENABLED && VrcNexusAccount::isConfigured();
    }

    public static function authData(string $sub): string
    {
        return self::PROVIDER . ':' . $sub;
    }

    // ---------- nonce ----------

    public static function nonceRecord(string $nonce, int $now): array
    {
        return ['nonce' => $nonce, 'time' => $now];
    }

    /**
     * The expected nonce from the session record, or '' if missing/expired. The caller removes the record before
     * calling this (single use).
     *
     * @param mixed $record
     */
    public static function nonceFromRecord($record, int $now): string
    {
        if (!\is_array($record) || !\is_string($record['nonce'] ?? null) || !\is_int($record['time'] ?? null)) {
            return '';
        }
        if ($record['time'] > $now + VrcNexusOidc::LEEWAY || $now - $record['time'] > self::NONCE_TTL) {
            return '';
        }

        return \preg_match('/^[0-9a-f]{32}$/', $record['nonce']) ? $record['nonce'] : '';
    }

    // ---------- mapping ----------

    /**
     * Forum account for a GhostNode account, or null. Throws VrcNexusOidcException('ambiguous') if the link table and
     * authData disagree or authData is used twice.
     */
    public static function findUserID(string $sub): ?int
    {
        if (!\preg_match('/^[1-9][0-9]{0,9}$/', $sub)) {
            throw new VrcNexusOidcException('sub');
        }
        $statement = WCF::getDB()->prepare('SELECT userID FROM wcf1_vrcnexus_link WHERE siteUserID = ?');
        $statement->execute([(int)$sub]);
        $linked = $statement->fetchSingleColumn();
        $linked = $linked ? (int)$linked : null;

        $statement = WCF::getDB()->prepare('SELECT userID FROM wcf1_user WHERE authData = ?', 2);
        $statement->execute([self::authData($sub)]);
        $byAuth = \array_map('intval', $statement->fetchList('userID'));
        if (\count($byAuth) > 1) {
            throw new VrcNexusOidcException('ambiguous');
        }
        $byAuth = $byAuth[0] ?? null;

        if ($linked !== null && $byAuth !== null && $linked !== $byAuth) {
            throw new VrcNexusOidcException('ambiguous');
        }

        return $linked ?? $byAuth;
    }

    /**
     * What to do after a valid id_token.
     *
     * @return string login | register | registerDisabled | link | refresh | taken
     */
    public static function decide(int $currentUserID, ?int $mappedUserID, bool $registerDisabled): string
    {
        if ($currentUserID > 0) {
            if ($mappedUserID === null) {
                return 'link';
            }

            return $mappedUserID === $currentUserID ? 'refresh' : 'taken';
        }
        if ($mappedUserID !== null) {
            return 'login';
        }

        return $registerDisabled ? 'registerDisabled' : 'register';
    }

    /**
     * Language key of the reason why this forum account must not be logged in, or null.
     * Banned accounts are refused right here (WoltLab's CheckUserBan would end the session on the next request anyway).
     *
     * @param object $user wcf\data\user\User (or any object with userID/banned)
     */
    public static function loginRefusal(object $user): ?string
    {
        if (!(int)($user->userID ?? 0)) {
            return 'wcf.vrcnexus.login.error.failed';
        }
        if ((int)($user->banned ?? 0)) {
            return 'wcf.vrcnexus.login.error.banned';
        }

        return null;
    }

    // ---------- registration ----------

    /**
     * Username suggestion for the registration form (WoltLab's RegisterForm validates it again: allowed characters,
     * length, not taken). Never used to find an existing account.
     */
    public static function usernameSuggestion(array $claims): string
    {
        foreach (['preferred_username', 'name'] as $key) {
            $value = \is_string($claims[$key] ?? null) ? $claims[$key] : '';
            $value = StringUtil::trim(\preg_replace('/[\x00-\x1f\x7f]+/u', '', $value) ?? '');
            if ($value !== '') {
                return \mb_substr($value, 0, 100);
            }
        }

        return 'GhostNode' . ($claims['sub'] ?? '');
    }

    /**
     * Data kept in the session until the registration form is sent. The access token is stored encrypted.
     */
    public static function pendingRecord(string $sub, ?array $presence, string $token, int $now): array
    {
        return [
            'sub' => $sub,
            'presence' => $presence,
            'token' => ($presence !== null && $token !== '') ? VrcNexusAccount::encrypt($token) : '',
            'time' => $now,
        ];
    }

    /**
     * @param mixed $pending
     */
    public static function pendingValid($pending, int $now, string $oauthSub): bool
    {
        return \is_array($pending)
            && \is_string($pending['sub'] ?? null)
            && \preg_match('/^[1-9][0-9]{0,9}$/', $pending['sub'])
            && \hash_equals($pending['sub'], $oauthSub)
            && \is_int($pending['time'] ?? null)
            && $pending['time'] <= $now + VrcNexusOidc::LEEWAY
            && $now - $pending['time'] <= self::PENDING_TTL;
    }

    /**
     * Revokes the token of an unfinished registration (abandoned, expired or replaced by a new attempt).
     *
     * @param mixed $pending
     */
    public static function discardPending($pending): void
    {
        if (\is_array($pending) && \is_string($pending['token'] ?? null) && $pending['token'] !== '') {
            VrcNexusAccount::revoke(VrcNexusAccount::decrypt($pending['token']));
        }
    }

    // ---------- failures / rate limit ----------

    public static function tooManyFailures(string $ip, int $now): bool
    {
        $statement = WCF::getDB()->prepare('SELECT COUNT(*) FROM wcf1_user_authentication_failure WHERE ipAddress = ? AND validationError = ? AND time > ?');
        $statement->execute([$ip, self::FAILURE_MARK, $now - self::FAILURE_WINDOW]);

        return (int)$statement->fetchSingleColumn() >= self::FAILURE_LIMIT;
    }

    /**
     * Records a failed GhostNode login in WoltLab's failure table (shown in the ACP, cleaned up by WoltLab's cronjob).
     * Stores only a reason code – never tokens or claims.
     */
    public static function recordFailure(string $ip, string $userAgent, string $reason, int $now): void
    {
        $statement = WCF::getDB()->prepare('INSERT INTO wcf1_user_authentication_failure (environment, userID, username, time, ipAddress, userAgent, validationError) VALUES (?, ?, ?, ?, ?, ?, ?)');
        $statement->execute([
            'user',
            null,
            'GhostNode: ' . (\preg_match('/^[a-z]{1,20}$/', $reason) ? $reason : 'error'),
            $now,
            \mb_substr($ip, 0, 39),
            \mb_substr($userAgent, 0, 255),
            self::FAILURE_MARK,
        ]);
    }
}

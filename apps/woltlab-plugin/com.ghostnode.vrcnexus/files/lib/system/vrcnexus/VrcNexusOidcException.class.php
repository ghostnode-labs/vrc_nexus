<?php

namespace wcf\system\vrcnexus;

/**
 * Refused id_token or login step of "Mit GhostNode anmelden". The message is a short reason code (e.g. "signature",
 * "nonce") for the failure log – never a token, never a claim value.
 *
 * @author  GhostNode Labs
 * @license GNU Lesser General Public License <http://opensource.org/licenses/lgpl-license.php>
 * @since   1.2.0
 */
final class VrcNexusOidcException extends \RuntimeException
{
}

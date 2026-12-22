// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/*
 * Geräte-Zertifikat des Chats (GhostCommunity E5 5.3): Ed25519-Signatur eines schon bestätigten Geräts DESSELBEN Kontos über
 *   "nexus-devcert-v1" ‖ 0x00 ‖ u8(Länge uid) ‖ uid (klein) ‖ ik_sig Aussteller(32) ‖ ik_sig neu(32) ‖ ik_dh neu(32) ‖ at (u64 BE, ms)
 * Drahtform { by: Geräte-ID des Ausstellers, sig, at }. Gleich wie assets/js/gchat-trust.js der Webseite und inc/modules/nexuschat_core.php.
 * Nur Bausteine, die auch der Android-Krypto-Ersatz kennt.
 */
const crypto = require('crypto');
const { weakPoint } = require('./e2ee');

const RAW_E = Buffer.from('302a300506032b6570032100', 'hex');
const key32 = s => { const b = Buffer.from(String(s || ''), 'base64'); return b.length === 32 && b.toString('base64') === s ? b : null; };

function certData(uid, issuerSig, newSig, newDh, at) {
    const u = Buffer.from(String(uid || '').toLowerCase(), 'utf8'), a = key32(issuerSig), b = key32(newSig), c = key32(newDh);
    if (!u.length || u.length > 255 || !a || !b || !c || !Number.isSafeInteger(at) || at <= 0) throw new Error('Geräte-Zertifikat ungültig.');
    const t = Buffer.alloc(8);
    t.writeUInt32BE(Math.floor(at / 0x100000000), 0);   // ohne BigInt: der Android-Puffer kennt writeBigUInt64BE nicht überall
    t.writeUInt32BE(at % 0x100000000, 4);
    return Buffer.concat([Buffer.from('nexus-devcert-v1\0', 'latin1'), Buffer.from([u.length]), u, a, b, c, t]);
}
/** privPkcs8 (Base64) = Signaturschlüssel des ausstellenden Geräts; device = { ik_sig, ik_dh } des bestätigten */
function make(privPkcs8, by, uid, issuerSig, device, at) {
    const key = crypto.createPrivateKey({ key: Buffer.from(privPkcs8, 'base64'), format: 'der', type: 'pkcs8' });
    return { by, sig: Buffer.from(crypto.sign(null, certData(uid, issuerSig, device.ik_sig, device.ik_dh, at), key)).toString('base64'), at };
}
function verify(uid, issuerSig, device, cert) {
    try {
        if (!cert || typeof cert !== 'object' || typeof cert.sig !== 'string') return false;
        const pub = key32(issuerSig), sig = Buffer.from(cert.sig, 'base64');
        if (!pub || sig.length !== 64 || weakPoint(pub) || weakPoint(sig)) return false;
        const data = certData(uid, issuerSig, device.ik_sig, device.ik_dh, cert.at);
        return crypto.verify(null, data, crypto.createPublicKey({ key: Buffer.concat([RAW_E, pub]), format: 'der', type: 'spki' }), sig);
    } catch (e) { return false; }
}

module.exports = { certData, make, verify };

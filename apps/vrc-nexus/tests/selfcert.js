'use strict';
/* Tests: selbstsigniertes X.509-Zertifikat (ECDSA P-256) zur Testzeit erzeugen – nur mit Node-`crypto` und einem kleinen
 * DER-Bauer, ohne das openssl-Programm (läuft so auch auf Windows). Schlüssel und Zertifikat liegen nur im Speicher. */
const crypto = require('crypto');

const len = n => n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]);
const tlv = (tag, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(b.length), b]); };
const seq = (...p) => tlv(0x30, ...p);
const set = (...p) => tlv(0x31, ...p);
const oid = s => {
    const a = s.split('.').map(Number), out = [a[0] * 40 + a[1]];
    for (const v of a.slice(2)) { const t = []; let x = v; do { t.unshift(x & 0x7f); x >>= 7; } while (x); for (let i = 0; i < t.length - 1; i++) t[i] |= 0x80; out.push(...t); }
    return tlv(0x06, Buffer.from(out));
};
const int = buf => { if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0]), buf]); return tlv(0x02, buf); };
const utc = d => tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
const name = cn => seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(cn)))));

/** liefert { key, cert } als PEM-Strings sowie fingerprint256 (wie tls.getPeerCertificate) */
function selfSigned(cn = 'localhost', days = 1) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const sigAlg = seq(oid('1.2.840.10045.4.3.2'));   // ecdsa-with-SHA256
    const now = Date.now();
    const san = seq(tlv(0x82, Buffer.from(cn)), tlv(0x87, Buffer.from([127, 0, 0, 1])));
    const exts = tlv(0xa3, seq(
        seq(oid('2.5.29.19'), tlv(0x01, Buffer.from([0xff])), tlv(0x04, seq(tlv(0x01, Buffer.from([0xff]))))),   // basicConstraints CA:TRUE (kritisch)
        seq(oid('2.5.29.17'), tlv(0x04, san)),
    ));
    const serial = crypto.randomBytes(12); serial[0] = (serial[0] & 0x7f) | 0x40;   // positiv und ohne führende 0x00 (sonst ungültiges DER, ~1 von 512 Läufen)
    const tbs = seq(
        tlv(0xa0, int(Buffer.from([2]))),
        int(serial), sigAlg, name(cn),
        seq(utc(new Date(now - 60000)), utc(new Date(now + days * 86400000))),
        name(cn), publicKey.export({ type: 'spki', format: 'der' }), exts,
    );
    const sig = crypto.sign('sha256', tbs, privateKey);
    const der = seq(tbs, sigAlg, tlv(0x03, Buffer.concat([Buffer.from([0]), sig])));
    const cert = '-----BEGIN CERTIFICATE-----\n' + der.toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END CERTIFICATE-----\n';
    const fp = crypto.createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g).join(':');
    return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert, fingerprint256: fp };
}

module.exports = { selfSigned };

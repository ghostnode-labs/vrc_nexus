'use strict';
/*
 * 9.4: Sichere Verbindung im Heimnetz („NXL1“) – Uhr, Handy, zweiter PC (watch.js als Gegenstelle) und die Spielzeug-Kopplung im LAN.
 * Eigene Umsetzung mit Node-crypto (in der Handy-App über den Krypto-Shim, auf der Uhr in LanCrypto.java – gleiche Testvektoren).
 *
 * Kopplung (einmalig, mit dem Code vom PC):
 *   Gerät → PC  {v:2, epub, proof = HMAC(code, "nxl1-pair|" + epub), …}      epub = P-256-Punkt (65 Byte, base64)
 *   PC → Gerät  {v:2, epub, id, box = seal(K, "pair|" + id, …)}
 *   K = HKDF-SHA256(ECDH(P-256), salt = SHA-256("nxl1|" + code), info = "nxl1-key|" + epubGerät + "|" + epubPC)
 *   → wer nur mithört, bekommt weder den Code noch K (ECDH); der Code bindet die Kopplung an den PC, der ihn anzeigt.
 * Danach jede Anfrage:
 *   Köpfe X-Nexus-Dev, X-Nexus-Ts (ms), X-Nexus-Nonce (32 hex), X-Nexus-Sig = HMAC(Kmac, "nxl1|" + Methode + "|" + Pfad + "|" + ts + "|" + nonce + "|" + id + "|" + SHA-256(Rumpf))
 *   Rumpf und Antwort mit AES-256-GCM versiegelt (Kenc, AAD „req|nonce“ bzw. „res|nonce“) – im WLAN liest niemand mit, Wiederholen geht nicht (Nonce, ±120 s).
 *   Kenc / Kmac = HKDF-SHA256(K, salt = 32 Nullbytes, info = "nxl1-enc" / "nxl1-mac").
 * Die UDP-Suche ist nur ein Hinweis: wer sich dort meldet, muss erst mit K antworten können.
 */
const crypto = require('crypto');

const WINDOW = 120000;          // erlaubte Uhr-Abweichung je Richtung
const ZERO = Buffer.alloc(32);
const b64 = b => Buffer.from(b).toString('base64');
const sha256 = b => crypto.createHash('sha256').update(b).digest();
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const hkdf = (ikm, salt, info, n = 32) => Buffer.from(crypto.hkdfSync('sha256', Buffer.from(ikm), Buffer.from(salt), Buffer.from(info, 'utf8'), n));
const eq = (a, b) => { a = Buffer.from(a); b = Buffer.from(b); return a.length === b.length && crypto.timingSafeEqual(a, b); };

/** Schlüsselpaar P-256 (öffentlicher Teil unkomprimiert, 65 Byte) */
function ecdh() {
    const e = crypto.createECDH('prime256v1');
    e.generateKeys();
    return { pub: b64(e.getPublicKey()), secret: peer => { const p = Buffer.from(String(peer || ''), 'base64'); if (p.length !== 65 || p[0] !== 4) throw new Error('Ungültiger Schlüssel.'); return Buffer.from(e.computeSecret(p)); } };
}
const proofOf = (code, label, epub) => hmac(Buffer.from(String(code), 'utf8'), label + epub).toString('hex');
const pairKey = (shared, code, prefix, info) => hkdf(shared, sha256(Buffer.from(prefix + '|' + code, 'utf8')), info);
const subKeys = K => ({ enc: hkdf(K, ZERO, 'nxl1-enc'), mac: hkdf(K, ZERO, 'nxl1-mac') });

/** AES-256-GCM: base64(iv12 | Chiffretext | Tag16) */
function seal(key, aad, data, iv) {
    iv = iv || crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(aad, 'utf8'));
    const ct = Buffer.concat([c.update(Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8')), c.final()]);
    return b64(Buffer.concat([iv, ct, c.getAuthTag()]));
}
function open(key, aad, s) {
    const b = Buffer.from(String(s || ''), 'base64');
    if (b.length < 28) throw new Error('Antwort nicht lesbar.');
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    d.setAAD(Buffer.from(aad, 'utf8'));
    d.setAuthTag(b.subarray(b.length - 16));
    return Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]);
}

// ---------- Kopplung ----------
/** Gerät: Anfrage bauen → { body, finish(resp) → { key, id, info } } */
function pairStart(code, extra) {
    const e = ecdh();
    const body = Object.assign({}, extra || {}, { v: 2, epub: e.pub, proof: proofOf(code, 'nxl1-pair|', e.pub) });
    return {
        body,
        finish(r) {
            if (!r || r.v !== 2 || !r.epub || !r.box) throw new Error('Gegenstelle zu alt – dort VRC Nexus aktualisieren.');
            const key = pairKey(e.secret(r.epub), code, 'nxl1', 'nxl1-key|' + e.pub + '|' + r.epub);
            let info;
            try { info = JSON.parse(open(subKeys(key).enc, 'pair|' + String(r.id || ''), r.box).toString('utf8')); } catch (x) { throw new Error('Kopplung nicht bestätigt – Code prüfen und neu versuchen.'); }
            return { key, id: String(r.id || ''), info };
        },
    };
}
/** PC: Code prüfen (true/false) */
const pairProofOk = (code, b) => !!(b && typeof b.epub === 'string' && typeof b.proof === 'string' && /^[0-9a-f]{64}$/.test(b.proof) && eq(b.proof, proofOf(code, 'nxl1-pair|', b.epub)));
/** PC: Antwort + Schlüssel (nach erfolgreicher Code-Prüfung) */
function pairAccept(code, b, id, info) {
    const e = ecdh();
    const key = pairKey(e.secret(b.epub), code, 'nxl1', 'nxl1-key|' + b.epub + '|' + e.pub);
    return { key, resp: { v: 2, epub: e.pub, id, box: seal(subKeys(key).enc, 'pair|' + id, JSON.stringify(info || {})) } };
}

// ---------- Anfragen ----------
const sigBase = (method, path, ts, nonce, id, raw) => 'nxl1|' + method + '|' + path + '|' + ts + '|' + nonce + '|' + id + '|' + sha256(Buffer.from(raw || '', 'utf8')).toString('hex');
/** Gerät: Köpfe + versiegelter Rumpf; open(text) liest die Antwort */
function signRequest(key, id, method, path, body, opts) {
    const o = opts || {}, k = subKeys(key), ts = String(o.ts || Date.now()), nonce = o.nonce || crypto.randomBytes(16).toString('hex');
    const raw = body === null || body === undefined ? '' : seal(k.enc, 'req|' + nonce, JSON.stringify(body), o.iv);
    const headers = { 'X-Nexus-Dev': id, 'X-Nexus-Ts': ts, 'X-Nexus-Nonce': nonce, 'X-Nexus-Sig': hmac(k.mac, sigBase(method, path, ts, nonce, id, raw)).toString('hex') };
    if (raw) headers['Content-Type'] = 'text/plain';
    return { headers, raw, nonce, open: s => open(k.enc, 'res|' + nonce, s) };
}
/** PC: Prüfer mit eigener Nonce-Liste. verify(headers, method, path, raw, keyOf(id)) → { id, nonce, k, body } oder wirft (code 401) */
function verifier() {
    const seen = new Map();
    const fail = msg => { const e = new Error(msg); e.status = 401; return e; };
    return function verify(h, method, path, raw, keyOf) {
        const id = String(h['x-nexus-dev'] || ''), ts = String(h['x-nexus-ts'] || ''), nonce = String(h['x-nexus-nonce'] || ''), sig = String(h['x-nexus-sig'] || '');
        if (!/^[\w-]{1,40}$/.test(id) || !/^\d{10,16}$/.test(ts) || !/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) throw fail('Nicht gekoppelt.');
        const key = keyOf(id);
        if (!key) throw fail('Nicht gekoppelt.');
        const k = subKeys(key);
        if (!eq(Buffer.from(sig, 'hex'), hmac(k.mac, sigBase(method, path, ts, nonce, id, raw)))) throw fail('Anfrage nicht echt.');
        if (Math.abs(Date.now() - Number(ts)) > WINDOW) throw fail('Uhrzeit weicht zu stark ab – Uhrzeit von Gerät und PC prüfen.');
        if (seen.has(nonce)) throw fail('Anfrage doppelt.');
        seen.set(nonce, Date.now());
        if (seen.size > 5000) for (const [n, t] of seen) if (Date.now() - t > 2 * WINDOW) seen.delete(n);
        let body = null;
        if (raw) { try { body = JSON.parse(open(k.enc, 'req|' + nonce, raw).toString('utf8')); } catch (e) { throw fail('Anfrage nicht lesbar.'); } }
        return { id, nonce, k, body, sealRes: data => seal(k.enc, 'res|' + nonce, Buffer.isBuffer(data) ? data : JSON.stringify(data)) };
    };
}

/** Gerät: Anfrage an den PC (fetch) – Antwort versiegelt, sonst Klartext-Fehler. Wirft mit status. */
async function request(base, key, id, method, path, body, timeout) {
    const s = signRequest(key, id, method, path, body);
    let r;
    try { r = await fetch(base + path, { method, headers: s.headers, body: s.raw || undefined, signal: AbortSignal.timeout(timeout || 10000) }); }
    catch (e) { const x = new Error('nicht erreichbar'); x.net = true; throw x; }
    const txt = await r.text();
    let j;
    if (r.headers.get('x-nexus-sealed') === '1') {
        try { j = JSON.parse(s.open(txt).toString('utf8')); } catch (e) { const x = new Error('Antwort nicht echt – ist das wirklich dein PC?'); x.status = 495; throw x; }
    } else { try { j = JSON.parse(txt || '{}'); } catch (e) { j = {}; } if (r.ok) { const x = new Error('Antwort nicht echt – ist das wirklich dein PC?'); x.status = 495; throw x; } }
    if (!r.ok) { const x = new Error(String(j.error || 'Fehler ' + r.status)); x.status = r.status; x.data = j; throw x; }
    return j;
}

module.exports = { ecdh, seal, open, subKeys, pairStart, pairProofOk, pairAccept, proofOf, pairKey, signRequest, verifier, request, sigBase, hkdf, WINDOW };

'use strict';
/*
 * 9.4: Update-Signaturen (eigene Umsetzung für GhostNode Labs, nur Node-Bordmittel: crypto/fs).
 *
 * Jede Release-Datei („VRC-Nexus-9.4.0-Setup.exe“ …) bekommt beim Bauen eine Begleitdatei „<Datei>.sig“ (JSON).
 * Darin steht die SHA-256-Prüfsumme der Datei und eine Ed25519-Signatur über
 *     ghostnode-update-v1 \n <App> \n <Version> \n <Dateiname> \n <Größe in Bytes> \n <SHA-256 hex>
 * Signiert wird nur in CI (scripts/update-sign.js, privater Schlüssel aus dem GitHub-Secret UPDATE_SIGNING_KEY).
 * Die App kennt nur den öffentlichen Schlüssel (UPDATE_PUBKEY unten) und installiert ein Update nur, wenn
 * Prüfsumme, Größe, Version, Dateiname und Signatur stimmen – sonst wird die Datei gelöscht und das Update abgelehnt.
 * Anleitung für den Schlüssel: docs/release-signing.md (im Repository-Stamm).
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const APP = 'vrc-nexus';
const MAGIC = 'ghostnode-update-v1';
const PLACEHOLDER = 'GHOSTNODE_UPDATE_PUBKEY_PLACEHOLDER';
// TODO(Besitzer): hier den öffentlichen Schlüssel eintragen – die mittlere Zeile von
//   openssl pkey -in update-signing.pem -pubout   (beginnt mit „MCowBQYDK2VwAyEA“, 60 Zeichen)
// oder die Ausgabe von  node apps/vrc-nexus/scripts/update-sign.js --pub update-signing.pem
// Solange hier der Platzhalter steht, schlägt der Release-Build in CI fehl und die App installiert keine Updates selbst.
const UPDATE_PUBKEY = 'MCowBQYDK2VwAyEAZz6/mQzDyA8cGmgXO0PpdjxWTB4nDPNaZhIj3gUsu9A=';   // öffentlicher Update-Schlüssel GhostNode (29.11.2026)
const SIG_MAX = 4096;   // eine .sig-Datei ist ~400 Bytes

class UpdateSigError extends Error {}

const SPKI_RE = /^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/;
/** ist ein echter öffentlicher Schlüssel eingebaut? */
function pinned(pub = UPDATE_PUBKEY) { return pub !== PLACEHOLDER && SPKI_RE.test(String(pub || '')); }

function publicKey(b64) {
    if (!pinned(b64)) throw new UpdateSigError('Dieser Build kann Updates nicht prüfen (kein Prüfschlüssel eingebaut) – bitte das Update selbst von der Release-Seite laden.');
    const k = crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
    if (k.asymmetricKeyType !== 'ed25519') throw new UpdateSigError('Der eingebaute Prüfschlüssel ist kein Ed25519-Schlüssel.');
    return k;
}
/** öffentlichen Schlüssel (SPKI, Base64) aus einem privaten Schlüssel ableiten (PEM oder Base64-DER/PKCS8) */
function publicOf(privateKey) {
    const pub = crypto.createPublicKey(privateKeyObject(privateKey));
    return pub.export({ format: 'der', type: 'spki' }).toString('base64');
}
function privateKeyObject(k) {
    if (k && typeof k === 'object' && k.type === 'private') return k;
    const s = String(k || '').trim();
    if (!s) throw new UpdateSigError('Kein privater Signaturschlüssel angegeben.');
    const key = s.includes('-----BEGIN') ? crypto.createPrivateKey(s) : crypto.createPrivateKey({ key: Buffer.from(s, 'base64'), format: 'der', type: 'pkcs8' });
    if (key.asymmetricKeyType !== 'ed25519') throw new UpdateSigError('Der Signaturschlüssel ist kein Ed25519-Schlüssel.');
    return key;
}

/** Felder prüfen und den signierten Text bauen */
function message(f) {
    const app = String(f.app || ''), version = String(f.version || ''), file = String(f.file || ''), sha256 = String(f.sha256 || '');
    const size = Number(f.size);
    if (!/^[a-z0-9-]{1,40}$/.test(app)) throw new UpdateSigError('Ungültige App-Kennung in der Signatur.');
    if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)) throw new UpdateSigError('Ungültige Version in der Signatur.');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(file)) throw new UpdateSigError('Ungültiger Dateiname in der Signatur.');
    if (!Number.isSafeInteger(size) || size <= 0) throw new UpdateSigError('Ungültige Dateigröße in der Signatur.');
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new UpdateSigError('Ungültige Prüfsumme in der Signatur.');
    return Buffer.from([MAGIC, app, version, file, String(size), sha256].join('\n'), 'utf8');
}

/** Signatur-Datei (Objekt) erzeugen – nur für CI/Tests */
function sign(privateKey, f) {
    const sig = crypto.sign(null, message(f), privateKeyObject(privateKey));
    return { v: 1, alg: 'ed25519', app: f.app, version: f.version, file: f.file, size: Number(f.size), sha256: f.sha256, sig: sig.toString('base64') };
}

/**
 * Signatur-Datei prüfen. expected = { app, version, file, size, sha256 } (was die App gerade heruntergeladen hat).
 * Wirft UpdateSigError mit deutscher Meldung; gibt true zurück, wenn alles stimmt.
 */
function verify(sigText, expected, pub = UPDATE_PUBKEY) {
    const key = publicKey(pub);
    let s;
    try { s = typeof sigText === 'string' ? JSON.parse(sigText) : sigText; } catch (e) { s = null; }
    if (!s || typeof s !== 'object' || s.v !== 1 || s.alg !== 'ed25519' || typeof s.sig !== 'string') throw new UpdateSigError('Update abgelehnt: Die Signatur-Datei ist ungültig.');
    for (const k of ['app', 'version', 'file', 'size', 'sha256']) {
        if (String(s[k]) !== String(expected[k])) throw new UpdateSigError('Update abgelehnt: Die Signatur passt nicht zur heruntergeladenen Datei (' + k + ').');
    }
    const raw = Buffer.from(s.sig, 'base64');
    let ok = false;
    try { ok = raw.length === 64 && crypto.verify(null, message(expected), key, raw); } catch (e) { ok = false; }
    if (!ok) throw new UpdateSigError('Update abgelehnt: Die Signatur ist ungültig – die Datei stammt nicht aus einem offiziellen Release.');
    return true;
}

/** Text mit Größenlimit lesen */
async function readSmall(res, max) {
    const parts = []; let n = 0;
    for await (const c of res.body) { n += c.length; if (n > max) throw new UpdateSigError('Update abgelehnt: Die Signatur-Datei ist zu groß.'); parts.push(Buffer.from(c)); }
    return Buffer.concat(parts).toString('utf8');
}

/**
 * Update-Datei herunterladen und prüfen. Erst die .sig (klein), dann die Datei selbst (Prüfsumme beim Laden).
 * o = { asset: { name, url, size, sig }, version, dir, fetch?, progress?(got,total), app?, publicKey? (nur Tests) }
 * → Pfad der geprüften Datei. Bei jedem Fehler wird die Datei gelöscht.
 */
async function download(o) {
    const a = o.asset || {}, f = o.fetch || globalThis.fetch;
    const app = o.app || APP, pub = o.publicKey || UPDATE_PUBKEY;
    publicKey(pub);   // ohne eingebauten Schlüssel gar nicht erst laden
    const name = String(a.name || '');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(name)) throw new UpdateSigError('Ungültiger Dateiname im Release.');
    const https = u => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);
    if (!https(a.url)) throw new UpdateSigError('Update abgelehnt: Die Download-Adresse ist nicht https.');
    if (!https(a.sig)) throw new UpdateSigError('Update abgelehnt: Zu diesem Release gibt es keine Signatur („' + name + '.sig“) – bitte später erneut versuchen oder selbst von der Release-Seite laden.');
    const sres = await f(a.sig, { redirect: 'follow' });
    if (!sres.ok || !sres.body) throw new UpdateSigError('Signatur konnte nicht geladen werden (HTTP ' + sres.status + ').');
    const sigText = await readSmall(sres, SIG_MAX);
    const res = await f(a.url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error('Download fehlgeschlagen (HTTP ' + res.status + ').');
    const file = path.join(o.dir, name);
    const out = fs.createWriteStream(file);
    let werr = null; out.on('error', e => { werr = e; });
    const hash = crypto.createHash('sha256');
    const total = Number(a.size) || Number(res.headers && res.headers.get && res.headers.get('content-length')) || 0;
    let got = 0;
    const drop = () => { try { fs.unlinkSync(file); } catch (e) { /* schon weg */ } };
    try {
        for await (const chunk of res.body) {
            got += chunk.length;
            hash.update(chunk);
            if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
            if (o.progress) o.progress(got, total);
        }
        if (werr) throw werr;
        await new Promise((r, j) => out.end(e => (e || werr ? j(e || werr) : r())));
    } catch (e) { out.destroy(); drop(); throw e; }
    try {
        if (a.size && got !== Number(a.size)) throw new Error('Download unvollständig – bitte erneut versuchen.');
        verify(sigText, { app, version: o.version, file: name, size: got, sha256: hash.digest('hex') }, pub);
    } catch (e) { drop(); throw e; }
    return file;
}

module.exports = { APP, MAGIC, PLACEHOLDER, UPDATE_PUBKEY, SIG_MAX, UpdateSigError, pinned, publicKey, publicOf, privateKeyObject, message, sign, verify, download };

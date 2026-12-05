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
 *
 * 9.6: EINE signierte Prüfsummenliste je Release statt vieler .sig-Dateien – „VRC-Nexus-<Version>-signaturen.json“:
 *     { v: 2, alg: 'ed25519', app, version, files: { <Dateiname>: { size, sha256 } }, signed_at, sig }
 * Signiert wird (ein Mal, gleicher Schlüssel UPDATE_PUBKEY) dieser Text, Zeilen mit \n getrennt, ohne \n am Ende:
 *     ghostnode-update-list-v2
 *     <App>
 *     <Version>
 *     <signed_at, UTC „JJJJ-MM-TTThh:mm:ssZ“>
 *     <Anzahl Dateien>
 *     <Dateiname> \t <Größe> \t <SHA-256 hex>      – eine Zeile je Datei, nach Dateiname sortiert (Bytefolge, nur ASCII erlaubt)
 * Dateinamen dürfen weder \t noch \n enthalten (Regex unten), damit ist die Darstellung eindeutig.
 * Übergang: 9.6 und 9.7 veröffentlichen zusätzlich die alten „<Datei>.sig“ (Apps ≤ 9.5.x kennen nur die),
 * ab 9.7 nur noch die Liste – Schalter LEGACY_SIG_UNTIL unten (scripts/update-sign.js wertet ihn aus).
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
const LIST_MAGIC = 'ghostnode-update-list-v2';
const LIST_MAX = 65536;   // Liste mit ~20 Dateien ist ~3 KB
const LIST_FILES_MAX = 500;
/** 9.6 Übergang: bis einschließlich dieser Version (Major.Minor) zusätzlich die alten .sig-Dateien veröffentlichen; ab 9.8 nur die Liste */
const LEGACY_SIG_UNTIL = '9.6';   // Owner 2026-12-05: ab 9.7 keine einzelnen .sig mehr – Apps ≤ 9.5 holen sich 9.6 (letzte Version mit .sig, kennt die Liste)
/** Name der Signaturliste eines Releases */
const listName = version => 'VRC-Nexus-' + version + '-signaturen.json';
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const VER_RE = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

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

/** 9.6: legt diese Version noch die alten „<Datei>.sig“ dazu? (Major.Minor ≤ LEGACY_SIG_UNTIL; Datums-Versionen ab „10“ nie) */
function legacyWanted(version, until = LEGACY_SIG_UNTIL) {
    const [a, b] = String(version || '').split('.').map(n => parseInt(n, 10));
    const [ua, ub] = String(until).split('.').map(n => parseInt(n, 10));
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    return a < ua || (a === ua && b <= ub);
}

/** 9.6: Kopf + Dateien der Liste prüfen und den signierten Text bauen (siehe Kopfkommentar) */
function listMessage(l) {
    const app = String(l.app || ''), version = String(l.version || ''), at = String(l.signed_at || '');
    if (!/^[a-z0-9-]{1,40}$/.test(app)) throw new UpdateSigError('Ungültige App-Kennung in der Signaturliste.');
    if (!VER_RE.test(version)) throw new UpdateSigError('Ungültige Version in der Signaturliste.');
    if (!AT_RE.test(at)) throw new UpdateSigError('Ungültiger Zeitstempel in der Signaturliste.');
    const files = l.files;
    if (!files || typeof files !== 'object' || Array.isArray(files)) throw new UpdateSigError('Die Signaturliste enthält keine Dateien.');
    const names = Object.keys(files).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    if (!names.length || names.length > LIST_FILES_MAX) throw new UpdateSigError('Die Signaturliste hat eine ungültige Anzahl Dateien.');
    const lines = [LIST_MAGIC, app, version, at, String(names.length)];
    for (const n of names) {
        const e = files[n] || {}, size = e.size, sha256 = String(e.sha256 || '');
        if (!FILE_RE.test(n)) throw new UpdateSigError('Ungültiger Dateiname in der Signaturliste.');
        if (!Number.isSafeInteger(size) || size <= 0) throw new UpdateSigError('Ungültige Dateigröße in der Signaturliste (' + n + ').');
        if (!/^[0-9a-f]{64}$/.test(sha256)) throw new UpdateSigError('Ungültige Prüfsumme in der Signaturliste (' + n + ').');
        lines.push(n + '\t' + size + '\t' + sha256);
    }
    return Buffer.from(lines.join('\n'), 'utf8');
}

/** 9.6: Signaturliste erzeugen – nur für CI/Tests. l = { app?, version, files: { name: { size, sha256 } }, signed_at? } */
function signList(privateKey, l) {
    const files = {};
    for (const n of Object.keys(l.files || {}).sort()) files[n] = { size: Number(l.files[n].size), sha256: String(l.files[n].sha256) };
    const out = { v: 2, alg: 'ed25519', app: l.app || APP, version: String(l.version), files, signed_at: l.signed_at || new Date().toISOString().replace(/\.\d+Z$/, 'Z') };
    out.sig = crypto.sign(null, listMessage(out), privateKeyObject(privateKey)).toString('base64');
    return out;
}

/**
 * 9.6: Signaturliste prüfen. expected = { app, version } (fehlende Felder werden nicht verglichen).
 * Gibt die geprüfte Liste zurück (nur die signierten Felder). Wirft UpdateSigError mit deutscher Meldung.
 */
function verifyList(listText, expected, pub = UPDATE_PUBKEY) {
    const key = publicKey(pub);
    let l;
    try { l = typeof listText === 'string' ? JSON.parse(listText) : listText; } catch (e) { l = null; }
    if (!l || typeof l !== 'object' || l.v !== 2 || l.alg !== 'ed25519' || typeof l.sig !== 'string') throw new UpdateSigError('Update abgelehnt: Die Signaturliste ist ungültig.');
    for (const k of ['app', 'version']) {
        if (expected && expected[k] !== undefined && String(l[k]) !== String(expected[k])) throw new UpdateSigError('Update abgelehnt: Die Signaturliste gehört nicht zu diesem Update (' + k + ').');
    }
    const msg = listMessage(l);
    const raw = Buffer.from(l.sig, 'base64');
    let ok = false;
    try { ok = raw.length === 64 && crypto.verify(null, msg, key, raw); } catch (e) { ok = false; }
    if (!ok) throw new UpdateSigError('Update abgelehnt: Die Signaturliste ist ungültig signiert – sie stammt nicht aus einem offiziellen Release.');
    const files = {};
    for (const n of Object.keys(l.files)) files[n] = { size: l.files[n].size, sha256: l.files[n].sha256 };
    return { v: 2, app: l.app, version: l.version, signed_at: l.signed_at, files };
}

/** 9.6: Eintrag einer Datei aus einer geprüften Liste (oder null) */
function listEntry(list, name) {
    return list && list.files && Object.prototype.hasOwnProperty.call(list.files, name) ? list.files[name] : null;
}

/** Text mit Größenlimit lesen */
async function readSmall(res, max, what = 'Die Signatur-Datei') {
    const parts = []; let n = 0;
    for await (const c of res.body) { n += c.length; if (n > max) throw new UpdateSigError('Update abgelehnt: ' + what + ' ist zu groß.'); parts.push(Buffer.from(c)); }
    return Buffer.concat(parts).toString('utf8');
}

/** 9.6: Signaturliste laden und prüfen → geprüfte Liste. o = { url, app?, version, fetch?, publicKey? } */
async function fetchList(o) {
    const f = o.fetch || globalThis.fetch, pub = o.publicKey || UPDATE_PUBKEY;
    if (typeof o.url !== 'string' || !/^https:\/\/[^\s]+$/.test(o.url)) throw new UpdateSigError('Update abgelehnt: Die Adresse der Signaturliste ist nicht https.');
    publicKey(pub);
    const res = await f(o.url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new UpdateSigError('Signaturliste konnte nicht geladen werden (HTTP ' + res.status + ').');
    return verifyList(await readSmall(res, LIST_MAX, 'Die Signaturliste'), { app: o.app || APP, version: o.version }, pub);
}

/**
 * Update-Datei herunterladen und prüfen.
 * 9.6: bevorzugt über die signierte Liste (asset.list); fehlt die Datei darin, gilt ersatzweise die alte „<Datei>.sig“ (asset.sig).
 * Eine ungültige oder falsch signierte Liste lehnt das Update immer ab (kein Ausweichen auf .sig).
 * Erst die kleine Liste/.sig, dann die Datei selbst (Prüfsumme beim Laden).
 * o = { asset: { name, url, size, sig?, list? }, version, dir, fetch?, progress?(got,total), app?, publicKey? (nur Tests) }
 * → Pfad der geprüften Datei. Bei jedem Fehler wird die Datei gelöscht.
 */
async function download(o) {
    const a = o.asset || {}, f = o.fetch || globalThis.fetch;
    const app = o.app || APP, pub = o.publicKey || UPDATE_PUBKEY;
    publicKey(pub);   // ohne eingebauten Schlüssel gar nicht erst laden
    const name = String(a.name || '');
    if (!FILE_RE.test(name)) throw new UpdateSigError('Ungültiger Dateiname im Release.');
    const https = u => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);
    if (!https(a.url)) throw new UpdateSigError('Update abgelehnt: Die Download-Adresse ist nicht https.');
    let entry = null;
    if (a.list) {
        const list = await fetchList({ url: a.list, app, version: o.version, fetch: f, publicKey: pub });
        entry = listEntry(list, name);
        if (!entry && !https(a.sig)) throw new UpdateSigError('Update abgelehnt: „' + name + '“ steht (noch) nicht in der Signaturliste dieses Releases – bitte später erneut versuchen.');
    }
    let sigText = null;
    if (!entry) {
        if (!https(a.sig)) throw new UpdateSigError('Update abgelehnt: Zu diesem Release gibt es keine Signatur („' + listName(o.version) + '“ bzw. „' + name + '.sig“) – bitte später erneut versuchen oder selbst von der Release-Seite laden.');
        const sres = await f(a.sig, { redirect: 'follow' });
        if (!sres.ok || !sres.body) throw new UpdateSigError('Signatur konnte nicht geladen werden (HTTP ' + sres.status + ').');
        sigText = await readSmall(sres, SIG_MAX);
    }
    const res = await f(a.url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error('Download fehlgeschlagen (HTTP ' + res.status + ').');
    const file = path.join(o.dir, name);
    const out = fs.createWriteStream(file);
    let werr = null; out.on('error', e => { werr = e; });
    const hash = crypto.createHash('sha256');
    const total = Number(a.size) || (entry && entry.size) || Number(res.headers && res.headers.get && res.headers.get('content-length')) || 0;
    const limit = entry ? entry.size : 0;
    let got = 0;
    const drop = () => { try { fs.unlinkSync(file); } catch (e) { /* schon weg */ } };
    try {
        for await (const chunk of res.body) {
            got += chunk.length;
            if (limit && got > limit) throw new UpdateSigError('Update abgelehnt: Die Datei ist größer als in der Signaturliste angegeben.');
            hash.update(chunk);
            if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
            if (o.progress) o.progress(got, total);
        }
        if (werr) throw werr;
        await new Promise((r, j) => out.end(e => (e || werr ? j(e || werr) : r())));
    } catch (e) { out.destroy(); await new Promise(r => { if (out.closed) r(); else out.once('close', r); }); drop(); throw e; }
    try {
        if (a.size && got !== Number(a.size)) throw new Error('Download unvollständig – bitte erneut versuchen.');
        const digest = hash.digest('hex');
        if (entry) {
            if (got !== entry.size) throw new UpdateSigError('Update abgelehnt: Die Größe passt nicht zur Signaturliste.');
            if (digest !== entry.sha256) throw new UpdateSigError('Update abgelehnt: Die Prüfsumme passt nicht zur Signaturliste – die Datei wurde verändert.');
        } else verify(sigText, { app, version: o.version, file: name, size: got, sha256: digest }, pub);
    } catch (e) { drop(); throw e; }
    return file;
}

module.exports = { APP, MAGIC, PLACEHOLDER, UPDATE_PUBKEY, SIG_MAX, LIST_MAGIC, LIST_MAX, LEGACY_SIG_UNTIL, UpdateSigError, pinned, publicKey, publicOf, privateKeyObject, message, sign, verify,
    listName, legacyWanted, listMessage, signList, verifyList, listEntry, fetchList, download };

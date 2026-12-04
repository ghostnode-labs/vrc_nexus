#!/usr/bin/env node
'use strict';
/*
 * 9.4: Release-Dateien signieren (nur CI) – siehe docs/release-signing.md und backend/updsig.js.
 *
 *   node scripts/update-sign.js --check
 *       bricht ab (Exit 1), solange in backend/updsig.js noch der Platzhalter statt des öffentlichen Schlüssels steht
 *   node scripts/update-sign.js --pub [schluessel.pem]
 *       zeigt den öffentlichen Schlüssel (für UPDATE_PUBKEY) – aus der Datei oder aus der Umgebungsvariable UPDATE_SIGNING_KEY
 *   UPDATE_SIGNING_KEY=… node scripts/update-sign.js --version 9.4.0 [--legacy-auto] dist/a.exe dist/b.exe …
 *       alt (v1): schreibt zu jeder Datei „<Datei>.sig“; bricht ab, wenn der Schlüssel fehlt oder nicht zum eingebauten öffentlichen passt.
 *       9.6: mit --legacy-auto nur, solange die Version ≤ LEGACY_SIG_UNTIL (backend/updsig.js, „9.7“) ist – ab 9.8 tut der Schritt nichts.
 *       Umgebungsvariable LEGACY_SIG=1 / 0 erzwingt bzw. unterdrückt die alten .sig unabhängig von der Version.
 *
 * 9.6 – eine signierte Liste je Release („VRC-Nexus-<Version>-signaturen.json“, Format in backend/updsig.js):
 *   node scripts/update-sign.js --piece teil.json dist/a.exe dist/b.exe …
 *       schreibt Größe + SHA-256 der Dateien in eine (unsignierte) Teil-Liste – je Build-Job eine, braucht keinen Schlüssel
 *   UPDATE_SIGNING_KEY=… node scripts/update-sign.js --list --version 9.6.0 --out liste.json [--merge alte-liste.json] teil1.json teil2.json …
 *       führt die Teile zusammen (eine vorhandene Liste wird nur übernommen, wenn ihre Signatur mit dem eingebauten Schlüssel
 *       stimmt und sie zur selben Version gehört; Teile überschreiben ältere Einträge), signiert einmal und prüft sich selbst
 *   node scripts/update-sign.js --list-has liste.json --version 9.6.0 teil1.json …
 *       Exit 0, wenn die Liste gültig signiert ist und jeden Eintrag der Teile genau so enthält (Nachkontrolle nach dem Hochladen)
 *
 * Der private Schlüssel wird nie ausgegeben oder auf die Platte geschrieben.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const S = require('../backend/updsig');

function fail(msg) { console.error('✖ ' + msg); process.exit(1); }
const args = process.argv.slice(2);
const opt = n => { const i = args.indexOf(n); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = n => { const i = args.indexOf(n); if (i < 0) return false; args.splice(i, 1); return true; };
const hashFile = f => {
    const buf = fs.readFileSync(f);
    return { file: path.basename(f), size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
};
/** privaten Schlüssel aus UPDATE_SIGNING_KEY laden und gegen den eingebauten öffentlichen prüfen */
function signingKey() {
    const key = process.env.UPDATE_SIGNING_KEY;
    if (!key) fail('Secret UPDATE_SIGNING_KEY fehlt – ohne Signatur installieren die Apps das Update nicht (docs/release-signing.md).');
    if (!S.pinned()) fail('backend/updsig.js: UPDATE_PUBKEY ist noch der Platzhalter.');
    let priv;
    try { priv = S.privateKeyObject(key); } catch (e) { fail('UPDATE_SIGNING_KEY ist kein gültiger Ed25519-Schlüssel (' + e.message + ').'); }
    if (S.publicOf(priv) !== S.UPDATE_PUBKEY) fail('UPDATE_SIGNING_KEY passt nicht zum öffentlichen Schlüssel in backend/updsig.js.');
    return priv;
}
/** Teil-Liste lesen → { name: { size, sha256 } } (Form wird hier geprüft, Inhalt stammt aus diesem Build) */
function readPiece(f) {
    let j;
    try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { fail('Teil-Liste ' + f + ' ist kein JSON.'); }
    const files = j && j.files;
    if (!files || typeof files !== 'object') fail('Teil-Liste ' + f + ' enthält keine Dateien.');
    for (const [n, e] of Object.entries(files)) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(n) || !Number.isSafeInteger(e && e.size) || e.size <= 0 || !/^[0-9a-f]{64}$/.test(String(e && e.sha256))) fail('Teil-Liste ' + f + ': ungültiger Eintrag „' + n + '“.');
    }
    return files;
}

if (args[0] === '--check') {
    if (!S.pinned()) fail('backend/updsig.js: UPDATE_PUBKEY ist noch der Platzhalter – öffentlichen Schlüssel eintragen (docs/release-signing.md).');
    console.log('✔ Öffentlicher Update-Schlüssel ist eingetragen.');
    process.exit(0);
}
if (args[0] === '--pub') {
    const src = args[1] ? fs.readFileSync(args[1], 'utf8') : process.env.UPDATE_SIGNING_KEY;
    if (!src) fail('Kein Schlüssel: Datei angeben oder UPDATE_SIGNING_KEY setzen.');
    console.log(S.publicOf(src));
    process.exit(0);
}

// 9.6: Teil-Liste (kein Schlüssel nötig)
const pieceOut = opt('--piece');
if (pieceOut) {
    const files = args.filter(a => !a.startsWith('--'));
    if (!files.length) fail('Keine Dateien für die Teil-Liste angegeben.');
    const out = {};
    for (const f of files) { const h = hashFile(f); if (out[h.file]) fail('Dateiname doppelt: ' + h.file); out[h.file] = { size: h.size, sha256: h.sha256 }; }
    fs.writeFileSync(pieceOut, JSON.stringify({ files: out }, null, 1) + '\n');
    for (const [n, e] of Object.entries(out)) console.log('✔ ' + n + '  (' + e.size + ' Bytes, sha256 ' + e.sha256.slice(0, 16) + '…)');
    process.exit(0);
}

const version = opt('--version') || require('../package.json').version;
const app = opt('--app') || S.APP;

// 9.6: Nachkontrolle – steht alles aus den Teilen genau so in der (hochgeladenen) Liste?
const hasList = opt('--list-has');
if (hasList) {
    let list;
    try { list = S.verifyList(fs.readFileSync(hasList, 'utf8'), { app, version }); } catch (e) { fail(e.message); }
    let missing = 0;
    for (const p of args.filter(a => !a.startsWith('--'))) {
        for (const [n, e] of Object.entries(readPiece(p))) {
            const got = S.listEntry(list, n);
            if (!got || got.size !== e.size || got.sha256 !== e.sha256) { console.error('✖ fehlt/abweichend: ' + n); missing++; }
        }
    }
    if (missing) process.exit(1);
    console.log('✔ Signaturliste enthält alle ' + Object.keys(list.files).length + ' erwarteten Einträge.');
    process.exit(0);
}

// 9.6: Liste zusammenführen und signieren
if (flag('--list')) {
    const out = opt('--out') || S.listName(version);
    const merge = opt('--merge');
    const pieces = args.filter(a => !a.startsWith('--'));
    if (!pieces.length) fail('Keine Teil-Listen angegeben.');
    const priv = signingKey();
    const files = {};
    if (merge && fs.existsSync(merge)) {
        let old = null;
        try { old = S.verifyList(fs.readFileSync(merge, 'utf8'), { app }); } catch (e) { fail('Vorhandene Signaturliste wird NICHT übernommen: ' + e.message); }
        if (old.version === version) Object.assign(files, old.files);
        else console.log('ℹ Vorhandene Liste gehört zu ' + old.version + ' – beginne neu.');
    }
    for (const p of pieces) Object.assign(files, readPiece(p));
    const list = S.signList(priv, { app, version, files });
    S.verifyList(JSON.stringify(list), { app, version });   // Selbstprobe mit dem eingebauten öffentlichen Schlüssel
    fs.writeFileSync(out, JSON.stringify(list, null, 1) + '\n');
    console.log('✔ ' + path.basename(out) + ': ' + Object.keys(files).length + ' Dateien, einmal signiert');
    process.exit(0);
}

// alt (v1): „<Datei>.sig“ je Datei
const legacyAuto = flag('--legacy-auto');
const files = args.filter(a => !a.startsWith('--'));
if (!files.length) fail('Keine Dateien zum Signieren angegeben.');
if (legacyAuto) {
    const env = process.env.LEGACY_SIG;
    const want = env === '1' ? true : env === '0' ? false : S.legacyWanted(version);
    if (!want) { console.log('ℹ ' + version + ' > ' + S.LEGACY_SIG_UNTIL + ': keine alten .sig-Dateien mehr (nur die Signaturliste).'); process.exit(0); }
}
const priv = signingKey();
for (const f of files) {
    const h = hashFile(f);
    const fields = { app, version, file: h.file, size: h.size, sha256: h.sha256 };
    const sig = S.sign(priv, fields);
    S.verify(JSON.stringify(sig), fields);   // Selbstprobe mit dem eingebauten öffentlichen Schlüssel
    fs.writeFileSync(f + '.sig', JSON.stringify(sig) + '\n');
    console.log('✔ ' + fields.file + '.sig  (' + fields.size + ' Bytes, sha256 ' + fields.sha256.slice(0, 16) + '…)');
}

#!/usr/bin/env node
'use strict';
/*
 * 9.4: Release-Dateien signieren (nur CI) – siehe docs/release-signing.md und backend/updsig.js.
 *
 *   node scripts/update-sign.js --check
 *       bricht ab (Exit 1), solange in backend/updsig.js noch der Platzhalter statt des öffentlichen Schlüssels steht
 *   node scripts/update-sign.js --pub [schluessel.pem]
 *       zeigt den öffentlichen Schlüssel (für UPDATE_PUBKEY) – aus der Datei oder aus der Umgebungsvariable UPDATE_SIGNING_KEY
 *   UPDATE_SIGNING_KEY=… node scripts/update-sign.js --version 9.4.0 dist/a.exe dist/b.exe …
 *       schreibt zu jeder Datei „<Datei>.sig“; bricht ab, wenn der Schlüssel fehlt oder nicht zum eingebauten öffentlichen passt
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

const version = opt('--version') || require('../package.json').version;
const app = opt('--app') || S.APP;
const files = args.filter(a => !a.startsWith('--'));
if (!files.length) fail('Keine Dateien zum Signieren angegeben.');
const key = process.env.UPDATE_SIGNING_KEY;
if (!key) fail('Secret UPDATE_SIGNING_KEY fehlt – ohne Signatur installieren die Apps das Update nicht (docs/release-signing.md).');
if (!S.pinned()) fail('backend/updsig.js: UPDATE_PUBKEY ist noch der Platzhalter.');
let priv;
try { priv = S.privateKeyObject(key); } catch (e) { fail('UPDATE_SIGNING_KEY ist kein gültiger Ed25519-Schlüssel (' + e.message + ').'); }
if (S.publicOf(priv) !== S.UPDATE_PUBKEY) fail('UPDATE_SIGNING_KEY passt nicht zum öffentlichen Schlüssel in backend/updsig.js.');

for (const f of files) {
    const buf = fs.readFileSync(f);
    const fields = { app, version, file: path.basename(f), size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
    const sig = S.sign(priv, fields);
    S.verify(JSON.stringify(sig), fields);   // Selbstprobe mit dem eingebauten öffentlichen Schlüssel
    fs.writeFileSync(f + '.sig', JSON.stringify(sig) + '\n');
    console.log('✔ ' + fields.file + '.sig  (' + fields.size + ' Bytes, sha256 ' + fields.sha256.slice(0, 16) + '…)');
}

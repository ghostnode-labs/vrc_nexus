'use strict';
/* GhostCommunity E5-B1: Testvektoren für den 1:1-Chat „nexus-v1“ (tests/tools/e2e-vectors.js). Der Erzeuger läuft als eigener Prozess (er
 * ersetzt Zufall und Zeit) und prüft dabei selbst jeden Schritt gegen die App-Module. Hier: die abgelegte Datei ist wiederholbar erzeugbar
 * und unverändert. Ändert sich die Prüfsumme, die Datei neu erzeugen und im Webseiten-Repo (tools/tests/fixtures/chat-e2e/vectors.json)
 * ersetzen. Nur Testdaten, kein Netz. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const EXPECTED = 'c2df571b017a1b4286bb8a12f4d8d0499af7bbf3eb0b2e50c0008f4de6f2f481';

module.exports = test => {
    test('E5-B1: Chat-Vektoren sind wiederholbar erzeugbar und unverändert', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2evec-'));
        try {
            const file = path.join(dir, 'vectors.json');
            execFileSync(process.execPath, [path.join(__dirname, 'tools', 'e2e-vectors.js'), file], { stdio: ['ignore', 'ignore', 'inherit'] });
            const made = fs.readFileSync(file), kept = fs.readFileSync(path.join(__dirname, 'fixtures', 'chat-e2e-vectors.json'));
            assert.strictEqual(crypto.createHash('sha256').update(kept).digest('hex'), EXPECTED);
            assert.ok(made.equals(kept), 'neu erzeugt weicht von der abgelegten Datei ab');
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
};

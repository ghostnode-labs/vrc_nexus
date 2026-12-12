'use strict';
/* 🐾 Fluffogotchi auf der Uhr (apps/vrc-nexus-watch: Pet.java, PetSync.java, Json.java): dieselben Testfälle wie die Webseite
 * (ghostnode-labs/ghostenode tools/tests/fixtures/watchpet_merge.json + fluffo_rules.json, Kopien in apps/vrc-nexus-watch/tools/fixtures).
 * Spielregeln = Web-Spiel furhub-tama.js, Abgleich „was neuer ist, gewinnt“ = PHP/JS. Läuft nur, wenn javac vorhanden ist; nur lokal, ohne Netz. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

module.exports = test => {
    test('Fluffogotchi-Uhr: Spielregeln und Abgleich (Java) = Webseite (PHP/JS), gleiche Testfälle', () => {
        const w = path.join(__dirname, '..', '..', 'vrc-nexus-watch');
        const src = path.join(w, 'app/src/main/java/dev/ghostnode/nexuswatch');
        if (!fs.existsSync(path.join(src, 'Pet.java'))) { console.log('   (Uhr-Quellen fehlen – übersprungen)'); return; }   // Windows-Build hat nur den App-Ordner
        const fx = path.join(w, 'tools/fixtures');
        const merge = JSON.parse(fs.readFileSync(path.join(fx, 'watchpet_merge.json'), 'utf8')), rules = JSON.parse(fs.readFileSync(path.join(fx, 'fluffo_rules.json'), 'utf8'));
        assert.ok(merge.merge.length >= 12 && merge.shift.length === 2 && rules.cases.length >= 20, 'Testfälle vollständig');
        // Quelltext-Regeln: Token nur verschlüsselt (Keystore AES-GCM), nur HTTPS zur eigenen Domain, kein DNS-Ausweichweg auf der Uhr
        const store = fs.readFileSync(path.join(src, 'PetStore.java'), 'utf8'), netj = fs.readFileSync(path.join(src, 'PetNet.java'), 'utf8');
        assert.ok(store.includes('"AndroidKeyStore"') && store.includes('AES/GCM/NoPadding') && store.includes('AtomicFile'), 'Token im Keystore verschlüsselt, Spielstand atomar');
        assert.ok(/BASE = "https:\/\/ghostnode-labs\.dev\/furhub\.php\?api="/.test(netj) && !/dnsfallback|resolve|InetAddress/.test(netj), 'nur HTTPS zu ghostnode-labs.dev, kein Ausweich-DNS');
        assert.ok(!/Log\.|printStackTrace/.test(store + netj), 'Token/Antworten werden nie geloggt');
        const nsc = fs.readFileSync(path.join(w, 'app/src/main/res/xml/network_security_config.xml'), 'utf8'), man = fs.readFileSync(path.join(w, 'app/src/main/AndroidManifest.xml'), 'utf8');
        assert.ok(/<domain-config cleartextTrafficPermitted="false">\s*<domain includeSubdomains="true">ghostnode-labs\.dev<\/domain>/.test(nsc) && man.includes('android:networkSecurityConfig="@xml/network_security_config"'), 'kein Klartext zu ghostnode-labs.dev (inkl. Subdomains), LAN weiter erlaubt');
        assert.ok(fs.readFileSync(path.join(src, 'PetSync.java'), 'utf8').includes('"__proto__", "constructor", "prototype"'), 'Prototyp-Namen als Slot-ID ignoriert');
        const javac = spawnSync('javac', ['-version'], { encoding: 'utf8' });
        if (javac.status !== 0) { console.log('   (javac fehlt – Java-Vergleich übersprungen)'); return; }
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-petjava-'));
        try {
            const c = spawnSync('javac', ['-d', dir, ...['Json', 'PetSync', 'Pet'].map(n => path.join(src, n + '.java')), path.join(w, 'tools/PetCheck.java')], { encoding: 'utf8' });
            assert.strictEqual(c.status, 0, 'Pet.java übersetzt ohne Android: ' + c.stderr);
            const r = spawnSync('java', ['-cp', dir, 'dev.ghostnode.nexuswatch.PetCheck', fx], { encoding: 'utf8' });
            const fails = String(r.stdout).split('\n').filter(l => l.startsWith('FAIL'));
            assert.deepStrictEqual(fails, [], 'Java weicht ab');
            assert.strictEqual(r.status, 0, r.stderr);
            assert.match(r.stdout, /pass=(\d+) fail=0/);
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
};

'use strict';
/* 9.9 Cloud-Sicherung mit Plugin-Daten (NXC1 im verschlüsselten NXB1-Umschlag): Rundreise NXB1/NXC1, Manipulation, Pfad-Angriffe im ZIP,
 * ältere Apps lehnen NXC1 sauber ab, Restore beim Start nur zusammen mit der DB und mit Ersatzkopie. Nur Mocks (temp-Ordner, keine Konten).
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

module.exports = test => {
    const { CloudBackup } = require('../backend/cloudbackup');
    const pack = require('../backend/cloudpack');
    const { writeZip } = require('../backend/nxp');
    const { openDatabase } = require('../backend/db');

    const PASS = 'Sicherung-99!';
    /** Plugins-Attrappe: base/installed/<id>/.manifest.json + base/data/<id>/…, Stand im „DB“-Objekt */
    function mockPlugins(ids, state) {
        const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-cp99-'));
        for (const id of ids) {
            fs.mkdirSync(path.join(base, 'installed', id), { recursive: true });
            fs.writeFileSync(path.join(base, 'installed', id, '.manifest.json'), JSON.stringify({ id, version: '1.0.0', name: id }));
            fs.mkdirSync(path.join(base, 'data', id), { recursive: true });
        }
        const st = state || Object.fromEntries(ids.map(id => [id, { enabled: true, perms: ['storage'] }]));
        return {
            base, state: () => st, dataDir: id => path.join(base, 'data', id), version: () => '9.9.0',
            manifest: id => { try { return JSON.parse(fs.readFileSync(path.join(base, 'installed', id, '.manifest.json'), 'utf8')); } catch (e) { return null; } },
        };
    }
    const fakeDb = (fill = 'a') => Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(4000, fill)]);
    const zipOf = (files, head) => writeZip(Object.assign({ 'backup.json': JSON.stringify(head || { kind: 'nexus-plugin-backup', format: 1, plugins: [] }) }, files));
    /** so prüfte die App bis 9.8 nach dem Entschlüsseln (cloudbackup.js restore) */
    const oldAppAccepts = plain => plain.subarray(0, 15).toString('latin1') === 'SQLite format 3';

    test('9.9 Cloud-Sicherung: NXB1 ohne Plugin-Daten bleibt reine DB, NXC1 mit Plugin-Daten – Rundreise', () => {
        const pl = mockPlugins(['zaehler', 'leer']);
        fs.writeFileSync(path.join(pl.dataDir('zaehler'), 'storage.json'), JSON.stringify({ n: 42 }));
        fs.writeFileSync(path.join(pl.dataDir('zaehler'), 'settings.json'), JSON.stringify({ farbe: 'rot' }));
        fs.mkdirSync(path.join(pl.dataDir('zaehler'), 'sub'));
        fs.writeFileSync(path.join(pl.dataDir('zaehler'), 'sub', 'notiz.txt'), 'hallo');
        fs.writeFileSync(path.join(pl.dataDir('zaehler'), 'secrets.enc'), 'GEHEIM-DIESES-RECHNERS');
        fs.writeFileSync(path.join(pl.dataDir('zaehler'), 'halb.tmp'), 'x');
        try { fs.symlinkSync('/etc/passwd', path.join(pl.dataDir('zaehler'), 'link.txt')); } catch (e) { /* ohne Links-Recht */ }

        // ohne Plugin-Daten → Klartext ist exakt die DB (kompatibel zu allen Apps)
        const db = fakeDb();
        assert.ok(pack.pack(db, null).equals(db));
        assert.ok(pack.pack(db, pack.collect(mockPlugins(['nix'])).zip).equals(db), 'leere Datenordner → kein NXC1');
        const r0 = pack.unpack(CloudBackup.open(CloudBackup.seal(pack.pack(db, null), PASS), PASS));
        assert.strictEqual(r0.kind, 'NXB1'); assert.ok(r0.db.equals(db)); assert.strictEqual(r0.zip, null);

        // mit Plugin-Daten → NXC1
        const c = pack.collect(pl);
        assert.deepStrictEqual(c.plugins.map(p => p.id), ['zaehler']);
        const plain = pack.pack(db, c.zip);
        assert.strictEqual(plain.subarray(0, 4).toString(), 'NXC1');
        const blob = CloudBackup.seal(plain, PASS);
        assert.strictEqual(blob.subarray(0, 4).toString(), 'NXB1', 'Umschlag/Krypto unverändert');
        assert.ok(!blob.includes(Buffer.from('"n":42')) && !blob.includes(Buffer.from('zaehler')), 'nichts im Klartext');
        const r = pack.unpack(CloudBackup.open(blob, PASS));
        assert.strictEqual(r.kind, 'NXC1'); assert.ok(r.db.equals(db));
        const { groups } = pack.parseZip(r.zip);
        assert.deepStrictEqual(Object.keys(groups.zaehler).sort(), ['settings.json', 'storage.json', 'sub/notiz.txt']);
        assert.ok(!r.zip.includes(Buffer.from('GEHEIM-DIESES-RECHNERS')), 'secrets.enc nie in der Sicherung');
        // ältere Apps lehnen NXC1 nach dem Entschlüsseln sauber ab (keine DB-Signatur) – und nehmen NXB1 weiter an
        assert.strictEqual(oldAppAccepts(CloudBackup.open(blob, PASS)), false);
        assert.strictEqual(oldAppAccepts(CloudBackup.open(CloudBackup.seal(pack.pack(db, null), PASS), PASS)), true);
    });

    test('9.9 Cloud-Sicherung: Manipulation und kaputte NXC1-Container werden abgelehnt', () => {
        const db = fakeDb();
        const zip = zipOf({ 'data/zaehler/storage.json': '{"n":1}' });
        const plain = pack.pack(db, zip);
        // Bit im Chiffrat gekippt → GCM lehnt ab
        const blob = CloudBackup.seal(plain, PASS);
        blob[blob.length - 10] ^= 1;
        assert.throws(() => CloudBackup.open(blob, PASS), /Falsches/);
        assert.throws(() => CloudBackup.open(CloudBackup.seal(plain, PASS), 'anderes-pw'), /Falsches/);
        // Längenfelder falsch / angehängte Bytes / abgeschnitten
        const bad1 = Buffer.from(plain); bad1.writeUInt32BE(db.length + 1, 4);
        assert.throws(() => pack.unpack(bad1), /beschädigt/);
        assert.throws(() => pack.unpack(Buffer.concat([plain, Buffer.from('x')])), /beschädigt/);
        assert.throws(() => pack.unpack(plain.subarray(0, plain.length - 5)), /beschädigt/);
        // keine DB im Container, unbekannter Inhalt
        const noDb = Buffer.from(plain); noDb.write('XQLite', 12);
        assert.throws(() => pack.unpack(noDb), /keine gültige Datenbank/);
        assert.throws(() => pack.unpack(Buffer.from('irgendwas, keine Sicherung')), /keine gültige Datenbank/);
        // ZIP mit falschem Kopf
        assert.throws(() => pack.unpack(pack.pack(db, zipOf({ 'data/a1/x': '1' }, { kind: 'anderes', format: 1 }))), /unbekanntes Format/);
        assert.throws(() => pack.unpack(pack.pack(db, zipOf({ 'data/a1/x': '1' }, { kind: 'nexus-plugin-backup', format: 2 }))), /unbekanntes Format/);
        // kaputtes ZIP (CRC)
        const z2 = Buffer.from(zip); const i = z2.indexOf(Buffer.from('storage.json')) + 12 + 2; z2[i] ^= 0xff;
        assert.throws(() => pack.unpack(pack.pack(db, z2)), /ungültig/);
    });

    test('9.9 Cloud-Sicherung: Pfad-Angriffe im Plugin-ZIP werden abgelehnt', () => {
        const db = fakeDb();
        const evil = [
            { 'data/zaehler/../../../evil.txt': 'x' },
            { 'data/../installed/zaehler/main.js': 'x' },
            { '/etc/evil': 'x' },
            { 'data/zaehler/C:\\evil': 'x' },
            { 'data/Zaehler/x': 'x' },            // ungültige Plugin-ID
            { 'data/zaehler/secrets.enc': 'x' },  // Zugangsdaten nie einspielen
            { 'irgendwo/x.txt': 'x' },            // außerhalb von data/
            { 'data/zaehler//x': 'x' },
            { 'data/zaehler/CON': 'x' },          // Windows-Gerätename
            { 'data/zaehler/sub/nul.txt': 'x' },
            { 'data/zaehler/x.json.': 'x' },      // Punkt am Ende (Windows schneidet ihn ab)
        ];
        for (const f of evil) assert.throws(() => pack.unpack(pack.pack(db, zipOf(f))), /Unerlaubt|ungültig|Zugangsdaten/, JSON.stringify(Object.keys(f)));
        // Link-Eintrag im ZIP (Unix-Modus 0120000)
        const z = zipOf({ 'data/zaehler/link': '/etc/passwd' });
        const cd = z.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
        z.writeUInt32LE((0o120777 << 16) >>> 0, cd + 38);
        assert.throws(() => pack.unpack(pack.pack(db, z)), /Link|ungültig/);
        // Zip-Bombe: Datei größer als das Limit
        const big = zipOf({ 'data/zaehler/gross.bin': Buffer.alloc(pack.LIMITS.file + 1) });
        assert.throws(() => pack.unpack(pack.pack(db, big)), /ungültig/);
        assert.ok(zlib);
    });

    test('9.9 Cloud-Sicherung: Einspielen beim Start – nur installierte Plugins, Ersatzkopie, secrets.enc bleibt, nur mit DB', async () => {
        const pl = mockPlugins(['zaehler', 'andere'], { zaehler: { enabled: true }, andere: { enabled: true } });
        const d = pl.dataDir('zaehler');
        fs.writeFileSync(path.join(d, 'storage.json'), JSON.stringify({ n: 1 }));
        fs.writeFileSync(path.join(d, 'secrets.enc'), 'RECHNER-SCHLUESSEL');
        fs.writeFileSync(path.join(d, 'alt.txt'), 'alt');
        const zip = zipOf({ 'data/zaehler/storage.json': JSON.stringify({ n: 99 }), 'data/zaehler/neu/x.txt': 'neu', 'data/fremd/storage.json': '{}', 'data/andere/storage.json': '[1,2]' });
        const r = pack.apply(pl, zip, 1700000001111);
        assert.deepStrictEqual(r.applied, ['zaehler']);
        assert.deepStrictEqual(r.skipped.map(x => x.id).sort(), ['andere', 'fremd']);   // fremd: nicht installiert, andere: kein JSON-Objekt
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(d, 'storage.json'), 'utf8')).n, 99);
        assert.strictEqual(fs.readFileSync(path.join(d, 'neu', 'x.txt'), 'utf8'), 'neu');
        assert.strictEqual(fs.readFileSync(path.join(d, 'secrets.enc'), 'utf8'), 'RECHNER-SCHLUESSEL', 'Zugangsdaten dieses Rechners bleiben');
        assert.ok(!fs.existsSync(path.join(d, 'alt.txt')));
        const spare = path.join(pl.base, 'spare', 'zaehler-1700000001111-cloud');
        assert.strictEqual(fs.readFileSync(path.join(spare, 'alt.txt'), 'utf8'), 'alt', 'alter Datenordner bleibt als Ersatzkopie');
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(spare, 'storage.json'), 'utf8')).n, 1);
        assert.ok(!fs.existsSync(path.join(pl.base, 'data', 'fremd')), 'nichts für nicht installierte Plugins');
        assert.ok(!fs.readdirSync(path.join(pl.base, 'data')).some(n => n.startsWith('.')), 'keine Reste');
        // Ersatzkopien: nur die letzten 3 bleiben
        for (const t of [1700000002222, 1700000003333, 1700000004444]) pack.apply(pl, zip, t);
        assert.deepStrictEqual(fs.readdirSync(path.join(pl.base, 'spare')).sort(), ['zaehler-1700000002222-cloud', 'zaehler-1700000003333-cloud', 'zaehler-1700000004444-cloud']);
        // installiert, aber NICHT im Plugin-Stand der Datenbank → übersprungen
        const pl2 = mockPlugins(['zaehler'], {});
        assert.deepStrictEqual(pack.apply(pl2, zip, 1).applied, []);

        // Ablauf über db.js: Plugin-Daten nur freigeben, wenn die DB wirklich eingespielt wurde
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-cp99db-'));
        const file = path.join(dir, 'nexus.sqlite');
        const db0 = await openDatabase(file); db0.setSetting('x', 'alt'); db0.save();
        const good = Buffer.from(db0.raw.export());
        fs.writeFileSync(file + '.restore-plugins', zip);
        fs.writeFileSync(file + '.restore', Buffer.from('kaputt – keine DB'));
        const db1 = await openDatabase(file);
        assert.strictEqual(db1.restored, false);
        assert.ok(!fs.existsSync(file + '.restore-plugins') && !fs.existsSync(file + '.restore-plugins.ok'), 'ohne gültige DB keine Plugin-Daten');
        fs.writeFileSync(file + '.restore-plugins', zip);
        fs.writeFileSync(file + '.restore', good);
        const db2 = await openDatabase(file);
        assert.strictEqual(db2.restored, true);
        assert.ok(fs.existsSync(file + '.vor-wiederherstellung'), 'alte DB bleibt als Ersatzkopie');
        assert.ok(fs.existsSync(file + '.restore-plugins.ok') && !fs.existsSync(file + '.restore-plugins'));
        // Plugins.start() spielt die freigegebene Datei vor dem Start ein und löscht sie
        const { Plugins } = require('../backend/plugins');
        const P = new Plugins({ db: db2, tools: { userData: path.dirname(pl.base) } });
        Object.defineProperty(P, 'base', { get: () => pl.base });
        P.state = pl.state; P.manifest = pl.manifest; P.dataDir = pl.dataDir;
        const res = P.applyCloudRestore();
        assert.deepStrictEqual(res.applied, ['zaehler']);
        assert.ok(!fs.existsSync(file + '.restore-plugins.ok'), 'nur einmal');
        assert.strictEqual(P.applyCloudRestore(), null);
        // übrig gebliebene Plugin-Datei ohne .restore wird beim Start verworfen
        fs.writeFileSync(file + '.restore-plugins', zip);
        await openDatabase(file);
        assert.ok(!fs.existsSync(file + '.restore-plugins'));
    });

    test('9.9 Cloud-Sicherung (Prüfung): Ersatzkopien je Plugin getrennt, 🔞-Plugins nie, Dateinamen ohne Groß/Klein', () => {
        // M1: „foo“ räumt nie die Ersatzkopien von „foo-bar“ weg (und umgekehrt)
        const pl = mockPlugins(['foo', 'foo-bar']);
        fs.writeFileSync(path.join(pl.dataDir('foo'), 'alt.txt'), 'FOO');
        fs.writeFileSync(path.join(pl.dataDir('foo-bar'), 'alt.txt'), 'BAR');
        const z = zipOf({ 'data/foo/neu.txt': '1', 'data/foo-bar/neu.txt': '2' });
        pack.apply(pl, z, 1700000000001);
        for (const t of [1700000000002, 1700000000003, 1700000000004]) pack.apply(pl, zipOf({ 'data/foo-bar/neu.txt': String(t) }), t);
        const sp = fs.readdirSync(path.join(pl.base, 'spare')).sort();
        assert.ok(sp.includes('foo-1700000000001-cloud'), 'Ersatzkopie von foo bleibt: ' + sp.join(','));
        assert.strictEqual(fs.readFileSync(path.join(pl.base, 'spare', 'foo-1700000000001-cloud', 'alt.txt'), 'utf8'), 'FOO');
        assert.deepStrictEqual(sp.filter(n => n.startsWith('foo-bar-')), ['foo-bar-1700000000002-cloud', 'foo-bar-1700000000003-cloud', 'foo-bar-1700000000004-cloud']);
        // M2: 🔞-Plugins (Recht im Manifest, erteilt oder nach Panik entzogen) nie sichern, nie einspielen
        const pa = mockPlugins(['normal', 'adult-man', 'adult-perm', 'adult-rev'], { normal: {}, 'adult-man': {}, 'adult-perm': { perms: ['adult'] }, 'adult-rev': { perms: [], adultRevoked: 1 } });
        fs.writeFileSync(path.join(pa.base, 'installed', 'adult-man', '.manifest.json'), JSON.stringify({ id: 'adult-man', version: '1', permissions: ['adult'] }));
        for (const id of ['normal', 'adult-man', 'adult-perm', 'adult-rev']) fs.writeFileSync(path.join(pa.dataDir(id), 'storage.json'), JSON.stringify({ geheim: id }));
        const c = pack.collect(pa);
        assert.deepStrictEqual(c.plugins.map(p => p.id), ['normal']);
        assert.ok(!c.zip.includes(Buffer.from('adult-')), 'keine 🔞-Plugin-Daten in der Sicherung');
        const r = pack.apply(pa, zipOf({ 'data/adult-man/storage.json': '{"x":1}', 'data/adult-perm/storage.json': '{"x":1}', 'data/normal/storage.json': '{"x":1}' }), 1);
        assert.deepStrictEqual(r.applied, ['normal']);
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(pa.dataDir('adult-man'), 'storage.json'), 'utf8')).geheim, 'adult-man', '🔞-Daten unverändert');
        // N5: Groß/Klein – STORAGE.JSON wird geprüft, SECRETS.ENC abgelehnt, doppelte Pfade abgelehnt, beim Sichern übersprungen
        const db = fakeDb();
        assert.strictEqual(pack.apply(pl, zipOf({ 'data/foo/STORAGE.JSON': 'kein json' }), 9).applied.length, 0);
        assert.throws(() => pack.unpack(pack.pack(db, zipOf({ 'data/foo/Secrets.ENC': 'x' }))), /Zugangsdaten/);
        assert.throws(() => pack.unpack(pack.pack(db, zipOf({ 'data/foo/a.txt': '1', 'data/foo/A.TXT': '2' }))), /Doppelter Pfad/);
        fs.writeFileSync(path.join(pl.dataDir('foo'), 'SECRETS.ENC'), 'GEHEIM');
        assert.ok(!pack.collect(pl).zip.includes(Buffer.from('GEHEIM')));
    });

    test('9.9 Cloud-Sicherung: restore() lädt NXC1, merkt DB + Plugin-Daten vor; NXB1 löscht alte Plugin-Vormerkung', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-cp99r-'));
        const file = path.join(dir, 'nexus.sqlite');
        const db = await openDatabase(file);
        const crypt = { encrypt: s => 'x' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.slice(1), 'base64').toString() };
        let blob = null;
        const app = { db, mobile: false, plugins: null, link: { base: () => 'x', token: () => 't', req: async (m, a) => {
            if (/^backup_get/.test(a)) { const off = +/offset=(\d+)/.exec(a)[1]; return { data: blob.subarray(off, off + 1048576).toString('base64'), size: blob.length }; }
            throw new Error('nicht im Test');
        } } };
        const cb = new CloudBackup(app, crypt);
        cb.setPass(PASS);
        const dbBytes = Buffer.from(db.raw.export());
        blob = CloudBackup.seal(pack.pack(dbBytes, zipOf({ 'data/zaehler/storage.json': '{"n":5}' })), PASS);
        const r = await cb.restore('b1');
        assert.ok(r.plugins && r.restart);
        assert.ok(fs.readFileSync(file + '.restore').equals(dbBytes));
        assert.ok(fs.existsSync(file + '.restore-plugins'));
        blob = CloudBackup.seal(pack.pack(dbBytes, null), PASS);
        const r2 = await cb.restore('b2');
        assert.strictEqual(r2.plugins, false);
        assert.ok(!fs.existsSync(file + '.restore-plugins'), 'alte Plugin-Vormerkung entfernt');
        // manipulierte NXC1-Sicherung → nichts vorgemerkt
        fs.unlinkSync(file + '.restore');
        const bad = pack.pack(dbBytes, zipOf({ 'data/zaehler/../../x': '1' }));
        blob = CloudBackup.seal(bad, PASS);
        await assert.rejects(cb.restore('b3'), /Unerlaubt|ungültig/);
        assert.ok(!fs.existsSync(file + '.restore') && !fs.existsSync(file + '.restore-plugins'));
        // Einstellung „Plugin-Daten mitsichern“ ist standardmäßig an und lässt sich abschalten
        assert.strictEqual(cb.cfg().plugins, true);
        await cb.action('backup_cfg', { auto: '', keep: 5, plugins: '0' });
        assert.strictEqual(cb.cfg().plugins, false);
        await cb.action('backup_cfg', { auto: '', keep: 5 });
        assert.strictEqual(cb.cfg().plugins, false, 'ältere Oberfläche ohne Feld ändert nichts');
    });
};

'use strict';
/* 9.9 Plugins: Sicherung der Plugin-Daten (.nxpbak, strenge Prüfung), Marktplatz (Kategorien, Bewertung nur lesen, Bilder nur von der
 * Marktplatz-Adresse), SDK (Vorlagen, Pack-Befehl, Test-Modus aus lokalem Ordner). Nur Mocks, keine echten Konten. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const wait = ms => new Promise(r => setTimeout(r, ms));
function mockApp(extra = {}) {
    const settings = {}, sent = [];
    const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-pl99-'));
    const app = Object.assign({ db: { setting: (k, d) => (k in settings ? settings[k] : d), setSetting: (k, v) => { settings[k] = v; } }, tools: { userData: ud, host: {} },
        vrc: { crypt: { encrypt: s => 'E' + s, decrypt: s => s.slice(1) } },
        game: { oscSend: async (k, p) => { sent.push([k, p]); }, osc: { params: {} }, state: {}, isPrivate: () => false } }, extra);
    return { app, sent, ud, settings };
}
const pkg = (manifest, files = {}) => {
    const { writeZip } = require('../backend/nxp');
    return writeZip(Object.assign({ 'plugin.json': JSON.stringify(manifest), 'main.js': 'nexus.on("start", () => {});' }, files));
};
const v2 = o => Object.assign({ format: 2, id: 'bak-one', name: 'Bak', version: '1.0.0', main: 'main.js' }, o);
const SETTINGS = [{ id: 'name', type: 'text', label: 'Name', default: 'x', maxLength: 10 }, { id: 'on', type: 'toggle', label: 'An', default: false }];

module.exports = test => {
    test('9.9 Plugin-Sicherung: Export ohne Zugangsdaten/Rechte, Vorschau, Wiederherstellen mit Kopie des alten Standes', async () => {
        const { Plugins } = require('../backend/plugins');
        const { readZip, writeZip } = require('../backend/nxp');
        const { app, ud } = mockApp();
        const P = app.plugins = new Plugins(app);
        try {
            for (const id of ['bak-one', 'bak-two']) {
                const r = await P.action('plug_inspect', {}, { file: { buffer: pkg(v2({ id, settings: SETTINGS, permissions: ['notify'] })) } });
                await P.action('plug_install', { token: r.token, perms: '' }, {});
            }
            assert.deepStrictEqual(P.state()['bak-one'].perms, [], 'Rechte bewusst keine');
            const d1 = P.dataDir('bak-one');
            fs.writeFileSync(path.join(d1, 'settings.json'), JSON.stringify({ name: 'Alt', on: true }));
            fs.writeFileSync(path.join(d1, 'storage.json'), JSON.stringify({ zaehler: 7 }));
            fs.mkdirSync(path.join(d1, 'notes'), { recursive: true });
            fs.writeFileSync(path.join(d1, 'notes', 'a.txt'), 'hallo');
            fs.writeFileSync(path.join(d1, 'secrets.enc'), 'GEHEIM');
            fs.writeFileSync(path.join(d1, 'x.tmp'), 'temp');
            // Export eines Plugins
            const e = await P.action('plug_bak_export', { id: 'bak-one' }, {});
            assert.match(e.file, /^nexus-plugins-bak-one-\d{4}-\d\d-\d\d\.nxpbak$/);
            const z = readZip(Buffer.from(e.b64, 'base64'), { limits: { files: 1000 } });
            assert.deepStrictEqual(Object.keys(z).sort(), ['backup.json', 'data/bak-one/notes/a.txt', 'data/bak-one/settings.json', 'data/bak-one/storage.json']);
            assert.ok(!JSON.stringify(Object.values(z).map(String)).includes('GEHEIM'), 'secrets.enc nie in der Datei');
            assert.ok(!/perm/i.test(z['backup.json'].toString()), 'keine Rechte in der Datei');
            // alle
            const all = await P.action('plug_bak_export', {}, {});
            assert.deepStrictEqual(all.plugins.map(p => p.id), ['bak-one', 'bak-two']);
            assert.throws(() => P.bak().exportFile(['../etc']), /Unbekanntes Plugin/);
            // Daten ändern, dann Vorschau + Einspielen
            fs.writeFileSync(path.join(d1, 'settings.json'), JSON.stringify({ name: 'Neu', on: false }));
            fs.writeFileSync(path.join(d1, 'storage.json'), JSON.stringify({ zaehler: 99 }));
            fs.rmSync(path.join(d1, 'notes'), { recursive: true });
            const pv = await P.action('plug_bak_inspect', {}, { file: { buffer: Buffer.from(e.b64, 'base64') } });
            assert.deepStrictEqual(pv.plugins.map(p => [p.id, p.ok, p.installed, p.files, p.settings, p.storage]), [['bak-one', true, true, 3, true, true]]);
            assert.strictEqual(JSON.parse(fs.readFileSync(path.join(d1, 'storage.json'), 'utf8')).zaehler, 99, 'Vorschau schreibt nichts');
            const permsBefore = JSON.stringify(P.state()['bak-one'].perms);
            const ap = await P.action('plug_bak_apply', { token: pv.token, ids: 'bak-one' }, {});
            assert.deepStrictEqual(ap.done, ['bak-one']);
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(d1, 'storage.json'), 'utf8')), { zaehler: 7 });
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(d1, 'settings.json'), 'utf8')), { name: 'Alt', on: true });
            assert.strictEqual(fs.readFileSync(path.join(d1, 'notes', 'a.txt'), 'utf8'), 'hallo');
            assert.strictEqual(fs.readFileSync(path.join(d1, 'secrets.enc'), 'utf8'), 'GEHEIM', 'eigene Zugangsdaten bleiben');
            assert.strictEqual(JSON.stringify(P.state()['bak-one'].perms), permsBefore, 'Rechte unverändert');
            const spare = fs.readdirSync(path.join(P.base, 'spare')).filter(n => n.startsWith('bak-one-'));
            assert.strictEqual(spare.length, 1, 'Kopie des alten Standes');
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(P.base, 'spare', spare[0], 'storage.json'), 'utf8')), { zaehler: 99 });
            // Token nur einmal
            await assert.rejects(P.action('plug_bak_apply', { token: pv.token, ids: 'bak-one' }, {}), /abgelaufen/);
            // nur angehakte
            const pv2 = await P.action('plug_bak_inspect', {}, { file: { buffer: Buffer.from(all.b64, 'base64') } });
            await assert.rejects(P.action('plug_bak_apply', { token: pv2.token, ids: 'unbekannt' }, {}), /Nichts eingespielt/);
        } finally { P.stop(); await wait(300); }
    });

    test('9.9 Plugin-Sicherung: strenge Prüfung beim Einspielen (Pfade, fremde Plugins, Zugangsdaten, Schema, kaputte Dateien)', async () => {
        const { Plugins } = require('../backend/plugins');
        const { writeZip } = require('../backend/nxp');
        const { app } = mockApp();
        const P = app.plugins = new Plugins(app);
        const head = (ids, extra = {}) => JSON.stringify(Object.assign({ kind: 'nexus-plugin-backup', format: 1, created: '2026-12-12T00:00:00Z', plugins: ids.map(id => ({ id, version: '1.0.0' })) }, extra));
        try {
            const r = await P.action('plug_inspect', {}, { file: { buffer: pkg(v2({ id: 'bak-one', settings: SETTINGS })) } });
            await P.action('plug_install', { token: r.token }, {});
            const d1 = P.dataDir('bak-one'); fs.writeFileSync(path.join(d1, 'secrets.enc'), 'MEIN');
            const mk = files => writeZip(files);
            // kein ZIP / falsche Art / neues Format
            assert.throws(() => P.bak().inspect(Buffer.from('kein zip')), /Sicherung|gültig/);
            assert.throws(() => P.bak().inspect(mk({ 'backup.json': head(['bak-one'], { kind: 'x' }) })), /keine Plugin-Sicherung/);
            assert.throws(() => P.bak().inspect(mk({ 'backup.json': head(['bak-one'], { format: 2 }) })), /keine Plugin-Sicherung/);
            assert.throws(() => P.bak().inspect(mk({ 'data/bak-one/storage.json': '{}' })), /keine Plugin-Sicherung/);
            assert.throws(() => P.bak().inspect(mk({ 'backup.json': head([]) })), /keine Plugin-Daten/);
            // Pfade: Ausbruch, absolute Pfade, fremde Wurzel
            for (const bad of ['data/bak-one/../../evil.txt', '/etc/passwd', 'data/bak-one//x', 'evil.txt']) assert.throws(() => P.bak().inspect(mk({ 'backup.json': head(['bak-one']), [bad]: 'x' })), /Pfad|Unerwartet|Unerlaubt/, bad);
            assert.ok(!fs.existsSync(path.join(P.base, 'evil.txt')));
            // nicht installiertes Plugin: sichtbar, aber nicht auswählbar, nie eingespielt
            let pv = P.bak().inspect(mk({ 'backup.json': head(['fremd-plugin']), 'data/fremd-plugin/storage.json': '{}' }));
            assert.deepStrictEqual(pv.plugins.map(p => [p.id, p.ok]), [['fremd-plugin', false]]);
            await assert.rejects(P.bak().apply(pv.token, ['fremd-plugin']), /Nichts eingespielt/);
            assert.ok(!fs.existsSync(P.dataDir('fremd-plugin')));
            // Zugangsdaten in der Datei, kaputtes/ungültiges JSON, falscher Typ
            for (const [name, content, re] of [['secrets.enc', 'X', /Zugangsdaten/], ['storage.json', '{kaputt', /kein gültiges JSON/], ['storage.json', '[1,2]', /JSON-Objekt/],
                ['settings.json', '"text"', /JSON-Objekt/], ['storage.json', JSON.stringify({ a: 'x'.repeat(600 * 1024) }), /Speicherlimit/]]) {
                pv = P.bak().inspect(mk({ 'backup.json': head(['bak-one']), ['data/bak-one/' + name]: content }));
                assert.strictEqual(pv.plugins[0].ok, false, name); assert.match(pv.plugins[0].why, re, name);
                await assert.rejects(P.bak().apply(pv.token, ['bak-one']), /Nichts eingespielt/);
            }
            assert.strictEqual(fs.readFileSync(path.join(d1, 'secrets.enc'), 'utf8'), 'MEIN', 'nichts wurde überschrieben');
            // Einstellungen laufen erneut durchs Schema: ungültige Werte fallen auf den Standard zurück, Fremdes entfällt
            pv = P.bak().inspect(mk({ 'backup.json': head(['bak-one']), 'data/bak-one/settings.json': JSON.stringify({ name: 'viel zu langer Name', on: 'ja', evil: '<script>' }) }));
            assert.strictEqual(pv.plugins[0].ok, true);
            await P.bak().apply(pv.token, ['bak-one']);
            const st = JSON.parse(fs.readFileSync(path.join(d1, 'settings.json'), 'utf8'));
            assert.deepStrictEqual(Object.keys(st).sort(), ['name', 'on']);
            assert.ok(!('evil' in st) && st.on === false && st.name.length <= 10, JSON.stringify(st));
            // nichts ausserhalb des Datenordners
            assert.deepStrictEqual(fs.readdirSync(path.join(P.base, 'data')).sort(), ['bak-one']);
        } finally { P.stop(); await wait(300); }
    });

    test('9.9 Plugin-Marktplatz: Kategorien, Bewertung nur lesen, Bilder nur von der Marktplatz-Adresse, Link zur Webseite', async () => {
        const { Market, base } = require('../backend/market');
        const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
        const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
        const b = base();
        const index = JSON.stringify({ format: 1, generated: 1, plugins: [
            { id: 'a-plug', name: 'A', version: '1.0.0', category: 'osc', rating: 4.26, votes: 3, downloads: 10, updated: 5, screenshots: [b + '/img/a.png', 'https://evil.example/x.png', b + '/x.html', 'http://' + b.replace(/^https?:\/\//, '') + '/a.png', b + '/b.jpg'] },
            { id: 'b-plug', name: 'B', version: '1.0.0', category: 'gibt-es-nicht', rating: 9, votes: 0, downloads: 50, updated: 9 },
            { id: 'c-plug', name: 'C', version: '1.0.0', category: 'osc' }] });
        const sig = crypto.sign(null, Buffer.from(index), privateKey).toString('base64');
        const { app } = mockApp();
        app.plugins = { manifest: () => null, adultGate: () => ({ open: false }) };
        const M = new Market(app);
        M.fetch = async () => ({ ok: true, json: async () => ({ index, sig, key: raw }) });
        const l = await M.list(true), by = Object.fromEntries(l.items.map(i => [i.id, i]));
        assert.deepStrictEqual(l.cats, { osc: 2, other: 1 });
        assert.deepStrictEqual([by['a-plug'].cat, by['a-plug'].rating, by['a-plug'].votes], ['osc', 4.3, 3]);
        assert.deepStrictEqual([by['b-plug'].cat, by['b-plug'].rating, by['b-plug'].votes], ['other', 0, 0], 'Bewertung ohne Stimmen zählt nicht');
        assert.deepStrictEqual([by['c-plug'].rating, by['c-plug'].votes, by['c-plug'].screenshots], [0, 0, []]);
        assert.deepStrictEqual(by['a-plug'].screenshots, [b + '/img/a.png', b + '/b.jpg'], 'nur https von der Marktplatz-Adresse, nur Bilder');
        assert.strictEqual(by['a-plug'].page, b + '/market.php#a-plug');
        // Oberfläche: nur lesen + Link (keine Bewertungs-Abgabe in der App), Bilder escaped, Sortierung/Kategorie
        const ui = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-plugins.js'), 'utf8');
        assert.ok(/data-plmkcat/.test(ui) && /data-plmksort/.test(ui) && /Bewerten auf der Webseite/.test(ui) && !/plug_market_rate/.test(ui));
        assert.ok(/esc\(u\)/.test(ui) && /referrerpolicy="no-referrer"/.test(ui));
        // der vorhandene Weg zum Installieren bleibt: Paket-Adresse, Größe und SHA-256 werden weiter geprüft
        const src = fs.readFileSync(path.join(__dirname, '../backend/market.js'), 'utf8');
        assert.ok(/Prüfsumme stimmt nicht/.test(src) && /Paket-Adresse nicht erlaubt/.test(src) && /redirect: 'error'/.test(src));
    });
};

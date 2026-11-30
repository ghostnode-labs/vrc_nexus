'use strict';
/* 9.4 Plugins 2.0 – Manifest v2, Einstellungs-Schema (Prüfung), abgeschottetes Panel (CSP/Brücke), Wächter (Herzschlag, Drosselung),
 * Ausbruchsversuche (Mock-Plugins in echten Kindprozessen mit Node-Rechtemodell), 🔞-Tor mit Panik/Stopp, Format-1-Kompatibilität,
 * Marktplatz-Felder. Nur Mocks, keine echten Konten. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await wait(50); } return fn(); };

function mockApp(extra = {}) {
    const settings = {}, sent = [];
    const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-pl2-'));
    const app = Object.assign({ db: { setting: (k, d) => (k in settings ? settings[k] : d), setSetting: (k, v) => { settings[k] = v; } }, tools: { userData: ud, host: {} },
        vrc: { crypt: { encrypt: s => 'E' + s, decrypt: s => s.slice(1) } },
        game: { oscSend: async (k, p) => { sent.push([k, p]); }, osc: { params: {} }, state: {}, isPrivate: () => false } }, extra);
    return { app, sent, ud, settings };
}
const pkg = (manifest, files = {}) => {
    const { writeZip } = require('../backend/nxp');
    return writeZip(Object.assign({ 'plugin.json': JSON.stringify(manifest), 'main.js': 'module.exports = () => {};' }, files));
};
const v2 = o => Object.assign({ format: 2, id: 'v2-test', name: 'V2', version: '1.0.0', main: 'main.js' }, o);

module.exports = test => {
    test('9.4 Plugins 2.0: Manifest v2 und Format-1-Kompatibilität', () => {
        const { checkManifest } = require('../backend/plugins');
        const F = (m, extra = {}) => Object.assign({ 'plugin.json': Buffer.from(JSON.stringify(m)), 'main.js': Buffer.from('') }, Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, Buffer.from(v)])));
        // Format 1: unverändert, neue Felder werden ignoriert, 🔞 gibt es dort nicht
        const m1 = checkManifest(F({ format: 1, id: 'old-one', permissions: ['chatbox'], settings: [{ id: 'x', type: 'toggle' }], panel: { file: 'p.html' } }), '9.4.0');
        assert.deepStrictEqual([m1.format, m1.settings, m1.panel, m1.permissions], [1, [], null, ['chatbox']]);
        assert.throws(() => checkManifest(F({ format: 1, id: 'old-one', permissions: ['adult'] }), '9.4.0'), /erst ab Plugin-Format 2/);
        assert.throws(() => checkManifest(F({ format: 3, id: 'new-one' }), '9.4.0'), /Unbekanntes Plugin-Format/);
        // Beispiel-Plugin (Quelle im Repo) ist ein gültiges v2-Paket
        const src = path.join(__dirname, '..', 'plugins', 'src', 'counter-v2'), files = {};
        for (const f of fs.readdirSync(src)) files[f] = fs.readFileSync(path.join(src, f));
        const ex = checkManifest(files, '9.4.0');
        assert.strictEqual(ex.format, 2);
        assert.deepStrictEqual(ex.settings.map(f => f.type), ['toggle', 'number', 'text', 'select', 'color', 'list']);
        assert.deepStrictEqual(ex.panel, { file: 'panel.html', title: 'Zähler', height: 220 });
        // Panel: nur eine HTML-Datei aus dem Paket
        assert.throws(() => checkManifest(F(v2({ panel: { file: 'fehlt.html' } })), '9.4.0'), /panel.*fehlt/);
        assert.throws(() => checkManifest(F(v2({ panel: { file: '../x.html' } }), { '../x.html': '' }), '9.4.0'), /panel/);
        assert.throws(() => checkManifest(F(v2({ panel: { file: 'p.js' } }), { 'p.js': '' }), '9.4.0'), /panel/);
        assert.strictEqual(checkManifest(F(v2({ panel: { file: 'p.html', height: 99999 } }), { 'p.html': '<p>' }), '9.4.0').panel.height, 1200);
        // Rechte: 🔞 nur in v2
        assert.deepStrictEqual(checkManifest(F(v2({ permissions: ['adult', 'notify'] })), '9.4.0').permissions, ['adult', 'notify']);
    });

    test('9.4 Plugins 2.0: Einstellungs-Schema prüfen und Eingaben validieren', () => {
        const PS = require('../backend/pluginsettings');
        const bad = [
            [{ id: 'X', type: 'toggle' }, /ungültige "id"/], [[{ id: 'a', type: 'toggle' }, { id: 'a', type: 'toggle' }], /doppelte/], [{ id: 'a', type: 'script' }, /unbekannter Typ/],
            [{ id: 'a', type: 'number', min: 5, max: 1 }, /größer als/], [{ id: 'a', type: 'number', min: 0, max: 10, default: 11 }, /höchstens 10/], [{ id: 'a', type: 'number', step: 0 }, /step/],
            [{ id: 'a', type: 'select', options: [] }, /options/], [{ id: 'a', type: 'select', options: ['x'], default: 'y' }, /keine erlaubte/], [{ id: 'a', type: 'select', options: ['x', 'x'] }, /doppelte/],
            [{ id: 'a', type: 'color', default: 'red' }, /#rrggbb/], [{ id: 'a', type: 'list', maxItems: 1000 }, /maxItems/], [{ id: 'a', type: 'text', maxLength: 0 }, /maxLength/],
            [{ id: 'a', type: 'list', maxItems: 1, default: ['a', 'b'] }, /höchstens 1/],
        ];
        for (const [s, re] of bad) assert.throws(() => PS.cleanSchema(Array.isArray(s) ? s : [s]), re, JSON.stringify(s));
        assert.throws(() => PS.cleanSchema({}), /Liste/);
        assert.throws(() => PS.cleanSchema(Array.from({ length: 41 }, (_, i) => ({ id: 'f' + i, type: 'toggle' }))), /höchstens 40/);
        const schema = PS.cleanSchema([
            { id: 'on', type: 'toggle', label: 'An', default: true }, { id: 'n', type: 'number', label: 'Zahl', min: 0, max: 10, step: 2, default: 4 },
            { id: 't', type: 'text', label: 'Text', maxLength: 5 }, { id: 'm', type: 'text', label: 'Mehr', multiline: true, maxLength: 50 },
            { id: 's', type: 'select', label: 'Wahl', options: [['a', 'A'], { value: 'b', label: 'B' }, 'c'] }, { id: 'c', type: 'color', label: 'Farbe', default: '#AABBCC' },
            { id: 'l', type: 'list', label: 'Liste', maxItems: 2, maxLength: 4 }]);
        assert.deepStrictEqual(PS.defaults(schema), { on: true, n: 4, t: '', m: '', s: 'a', c: '#aabbcc', l: [] });
        const ok = PS.validate(schema, { on: false, n: '8', t: 'ab\ncd', m: 'a\r\nb', s: 'b', c: '#00FF00', l: 'x\n\n y \n' }, {});
        assert.deepStrictEqual([ok.errors, ok.values], [{}, { on: false, n: 8, t: 'ab cd', m: 'a\nb', s: 'b', c: '#00ff00', l: ['x', 'y'] }]);
        const no = PS.validate(schema, { on: 'vielleicht', n: 11, t: 'zu lang', s: 'z', c: 'javascript:1', l: ['1', '2', '3'], m: 'a\u0000b' }, {});
        assert.deepStrictEqual(Object.keys(no.errors).sort(), ['c', 'l', 'm', 'n', 'on', 's', 't']);
        assert.ok(/höchstens 10/.test(no.errors.n) && /höchstens 5 Zeichen/.test(no.errors.t) && /Steuerzeichen/.test(no.errors.m));
        assert.ok(/Schritten von 2/.test(PS.validate(schema, { n: 3 }).errors.n), 'step wird geprüft');
        assert.strictEqual(PS.validate(schema, { n: { toString: () => '4' } }).errors.n !== undefined, true, 'keine Objekte als Zahl');
        // gespeicherte Werte (z. B. von Hand veränderte Datei) → nur bekannte, gültige Werte
        assert.deepStrictEqual(PS.sanitize(schema, { n: 999, s: 'b', evil: '<script>', __proto__: { x: 1 }, l: 'nicht-liste' }), { on: true, n: 4, t: '', m: '', s: 'b', c: '#aabbcc', l: [] });
        assert.deepStrictEqual(PS.sanitize(schema, { l: 'ab\ncd' }).l, ['ab', 'cd']);
        assert.deepStrictEqual(PS.sanitize(schema, 'kaputt'), PS.defaults(schema));
    });

    test('9.4 Plugins 2.0: Installation mit gewählten Rechten, Einstellungen, abgeschottetes Panel + Brücke', async () => {
        const { Plugins, PERMS } = require('../backend/plugins');
        const { app, sent } = mockApp();
        const P = new Plugins(app);
        P.version = () => '9.4.0';
        const src = path.join(__dirname, '..', 'plugins', 'src', 'counter-v2'), files = {};
        for (const f of fs.readdirSync(src)) files[f] = fs.readFileSync(path.join(src, f));
        const { writeZip } = require('../backend/nxp');
        try {
            let r = await P.action('plug_inspect', {}, { file: { buffer: writeZip(files) } });
            assert.ok(r.v2 && r.settings === 6 && r.panel && r.perms[0].id === 'chatbox' && r.perms[0].suggest === true);
            await P.action('plug_install', { token: r.token, perms: '' }, {});   // Haken bei „Chatbox“ entfernt
            assert.deepStrictEqual(P.state()['counter-v2'].perms, [], 'nur die angehakten Rechte');
            let it = await until(() => { const x = P.list().find(p => p.id === 'counter-v2'); return x && x.status === 'running' && x; });
            assert.ok(it && it.v2 && it.settings.length === 6 && it.panel.file === 'panel.html', it && it.error);
            assert.deepStrictEqual(it.rights.map(x => [x.id, x.on]), [['chatbox', false]], 'abgewähltes Recht bleibt später einschaltbar');
            // Panel-Seite: eigene CSP, abgeschottet, kein Netz, kein App-Schlüssel
            const pg = P.panelPage('counter-v2');
            assert.strictEqual(pg.status, 200);
            const csp = pg.headers['Content-Security-Policy'];
            for (const x of ['sandbox allow-scripts', "default-src 'none'", "connect-src 'none'", "form-action 'none'", "frame-src 'none'", "base-uri 'none'"]) assert.ok(csp.includes(x), x);
            assert.ok(!/allow-same-origin|allow-top-navigation|allow-popups|allow-forms/.test(csp), 'keine Lockerung der Abschottung');
            assert.ok(!String(pg.body).includes('nexus-key'), 'Panel bekommt nie den Seiten-Schlüssel');
            for (const bad of ['../counter-v2', 'counter-v2/../../x', 'counter-v2/main.js', 'counter-v2/plugin.json', 'NOPE', '', 'text-plugin', 'counter-v2%2f..']) assert.strictEqual(P.panelPage(bad).status, 404, bad);
            // Brücke: Panel → Plugin → Panel
            await P.action('plug_panel_in', { id: 'counter-v2', data: JSON.stringify({ op: 'add' }) }, {});
            const got = await until(async () => { const o = await P.action('plug_panel_out', { id: 'counter-v2' }, {}); return o.items.find(x => x.count === 1); });
            assert.ok(got && got.prefix === 'Zähler:', JSON.stringify(got));
            await assert.rejects(P.action('plug_panel_in', { id: 'counter-v2', data: 'x'.repeat(40000) }, {}), /zu groß/);
            await assert.rejects(P.action('plug_panel_in', { id: 'counter-v2', data: '{kein json' }, {}), /JSON/);
            await assert.rejects(P.action('plug_panel_in', { id: 'nicht-da', data: '{}' }, {}), /nicht gefunden/);
            // Einstellungen: ungültig → Fehler je Feld, nichts gespeichert; gültig → Plugin bekommt „settings“
            let s = await P.action('plug_settings_save', { id: 'counter-v2', values: JSON.stringify({ step: 99, color: 'rot' }) }, {});
            assert.ok(!s.ok && s.errors.step && s.errors.color && s.values.step === 1);
            s = await P.action('plug_settings_save', { id: 'counter-v2', values: JSON.stringify({ step: 3, prefix: 'Klicks:', announce: true }) }, {});
            assert.ok(s.ok && s.values.step === 3 && s.values.prefix === 'Klicks:');
            await P.action('plug_panel_in', { id: 'counter-v2', data: JSON.stringify({ op: 'add' }) }, {});
            const got2 = await until(async () => { const o = await P.action('plug_panel_out', { id: 'counter-v2' }, {}); return o.items.find(x => x.count === 4); });
            assert.ok(got2 && got2.prefix === 'Klicks:', 'Plugin nutzt die neuen Werte (Schritt 3)');
            assert.strictEqual(sent.length, 0, 'ohne Recht „Chatbox“ keine Chatbox, auch wenn die Einstellung an ist');
            // von Hand veränderte Datei → nur gültige Werte
            fs.writeFileSync(P.settingsFile('counter-v2'), JSON.stringify({ step: -5, prefix: 'ok', evil: 1 }));
            assert.deepStrictEqual((await P.action('plug_settings', { id: 'counter-v2' }, {})).values.step, 1);
            assert.ok(!('evil' in P.settingsOf('counter-v2')));
            const rs = await P.action('plug_settings_reset', { id: 'counter-v2' }, {});
            assert.ok(rs.ok && rs.values.prefix === 'Zähler:');
            // Recht nachträglich erlauben
            await P.action('plug_perm', { id: 'counter-v2', perm: 'chatbox', on: '1' }, {});
            assert.deepStrictEqual(P.state()['counter-v2'].perms, ['chatbox']);
            // aus → Panel nicht mehr erreichbar
            await P.action('plug_toggle', { id: 'counter-v2', on: '0' }, {});
            assert.strictEqual(P.panelPage('counter-v2').status, 404);
            assert.ok(PERMS.adult && /18\+/.test(PERMS.adult[1]));
        } finally { P.stop(); await wait(300); }
    });

    test('9.4 Plugins 2.0: Ausbruchsversuche, Drosselung und Herzschlag (Mock-Plugins im echten Kindprozess)', async () => {
        const { Plugins, LIMITS } = require('../backend/plugins');
        const { app, sent } = mockApp();
        const P = new Plugins(app);
        P.version = () => '9.4.0';
        const saved = Object.assign({}, LIMITS);
        try {
            const evil = pkg(v2({ id: 'escape', permissions: ['notify'] }), { 'main.js': `
                nexus.on('start', async () => {
                    const res = {};
                    const tryIt = async (k, f) => { try { const v = f(); if (v && v.then) await v; res[k] = 'offen'; } catch (e) { res[k] = 'zu'; } };
                    await tryIt('kill', () => process.kill(process.ppid, 0));
                    await tryIt('kill2', () => process._kill(process.ppid, 0));
                    await tryIt('chdir', () => process.chdir('/'));
                    await tryIt('fs', () => require('fs'));
                    await tryIt('cp', () => require('child_process'));
                    await tryIt('worker', () => require('worker_threads'));
                    await tryIt('fetch', () => fetch('https://example.invalid'));
                    await tryIt('eval', () => eval('1'));
                    // gefälschte Aufrufe direkt über den IPC-Kanal (an der nexus-Schnittstelle vorbei)
                    const raw = api => new Promise(res2 => { const id = 900000 + Math.floor(Math.random() * 1000); const h = m => { if (m && m.t === 'res' && m.id === id) { process.off('message', h); res2(m.error ? 'zu' : 'offen'); } }; process.on('message', h); process.send({ t: 'call', id, api, args: [0.5, 500] }); });
                    res.rawToy = await raw('adult.toy');
                    res.rawChat = await raw('chatbox.send');
                    res.rawSecret = await raw('vrchat');
                    res.adult = JSON.stringify(await nexus.adult.status());
                    // Flut: 200 Aufrufe auf einmal → gedrosselt, Plugin läuft weiter
                    const r = await Promise.allSettled(Array.from({ length: 200 }, () => nexus.storage.get('x')));
                    res.flood = r.filter(x => x.status === 'rejected' && /Zu viele Aufrufe/.test(x.reason.message)).length > 0 ? 'gedrosselt' : 'offen';
                    try { await nexus.storage.set('big', 'x'.repeat(300 * 1024)); res.big = 'offen'; } catch (e) { res.big = /zu groß/.test(e.message) ? 'zu' : e.message; }
                    await new Promise(r2 => setTimeout(r2, 1100));
                    await nexus.storage.set('res', res);
                });` });
            let r = await P.action('plug_inspect', {}, { file: { buffer: evil } });
            await P.action('plug_install', { token: r.token }, {});
            const res = await until(() => P.store('escape').res, 10000);
            assert.deepStrictEqual(res, { kill: 'zu', kill2: 'zu', chdir: 'zu', fs: 'zu', cp: 'zu', worker: 'zu', fetch: 'zu', eval: 'zu', rawToy: 'zu', rawChat: 'zu', rawSecret: 'zu',
                adult: '{"allowed":false}', flood: 'gedrosselt', big: 'zu' });
            assert.strictEqual(sent.length, 0);
            assert.strictEqual(P.list().find(p => p.id === 'escape').status, 'running', 'gedrosselt, aber nicht beendet');
            // Herzschlag: Endlosschleife → beendet
            Object.assign(LIMITS, { pingMs: 100, hangMs: 700 });
            const hang = pkg(v2({ id: 'hang' }), { 'main.js': "nexus.on('start', () => setTimeout(() => { for (;;) {} }, 300));" });
            r = await P.action('plug_inspect', {}, { file: { buffer: hang } });
            await P.action('plug_install', { token: r.token }, {});
            const h = await until(() => { const x = P.list().find(p => p.id === 'hang'); return x && /nicht mehr reagiert/.test(x.error) && x; }, 8000);
            assert.ok(h, JSON.stringify(P.list().find(p => p.id === 'hang')));
            assert.ok((P.run.hang.logs || []).some(l => /Keine Antwort/.test(l.text)));
            await P.action('plug_toggle', { id: 'hang', on: '0' }, {});
            // Überflutung weit über der Grenze → beendet
            Object.assign(LIMITS, saved, { killPerSec: 150 });
            const flood = pkg(v2({ id: 'flood' }), { 'main.js': "nexus.on('start', () => { for (let i = 0; i < 2000; i++) process.send({ t: 'call', id: i, api: 'storage.all', args: [] }); });" });
            r = await P.action('plug_inspect', {}, { file: { buffer: flood } });
            await P.action('plug_install', { token: r.token }, {});
            assert.ok(await until(() => { const x = P.list().find(p => p.id === 'flood'); return x && /überflutet/.test(x.error); }, 6000), JSON.stringify(P.list().find(p => p.id === 'flood')));
            await P.action('plug_toggle', { id: 'flood', on: '0' }, {});
        } finally { Object.assign(LIMITS, saved); P.stop(); await wait(300); }
    });

    test('9.4 Plugins 2.0: 🔞 nur mit Recht + Verified 18+ + Freischaltung, Panik entzieht sofort, Stopp hält an', async () => {
        const { Plugins } = require('../backend/plugins');
        let access = { unlocked: false, reason: 'Kein gültiger „Verified 18+“-Status', features: [] }, panic = false;
        const toyCalls = [];
        const nsfw = { access: () => Object.assign({}, access, { features: access.features.slice() }), panicActive: () => panic };
        const toys = { action: async (act, input) => { if (!nsfw.access().features.includes('toys')) throw new Error('Nicht freigeschaltet.'); toyCalls.push([act, input.level]); return {}; } };
        const { app } = mockApp({ nsfw, toys });
        const P = new Plugins(app);
        P.version = () => '9.4.0';
        P.start = () => {};
        P.startOne = async () => {};   // nur die App-Seite prüfen (kein Prozess nötig)
        const r = await P.action('plug_inspect', {}, { file: { buffer: pkg(v2({ id: 'adult-pl', permissions: ['adult', 'notify'] })) } });
        assert.deepStrictEqual(r.perms.map(x => [x.id, x.suggest]), [['adult', false], ['notify', true]], '🔞 ist nie vorausgewählt');
        assert.ok(/Verified 18\+/.test(r.perms[0].gate));
        await P.action('plug_install', { token: r.token, perms: 'notify' }, {});
        const run = P.run['adult-pl'] = { logs: [], restarts: [] };
        const call = (n, ...a) => P.api('adult-pl', run, n, a);
        // ohne Recht: nichts, auch kein Grund
        assert.deepStrictEqual(await call('adult.status'), { allowed: false });
        await assert.rejects(call('adult.toy', 0.5, 500), /Recht „adult“ fehlt/);
        // Recht erteilt, aber Tor zu (kein Verified 18+)
        await P.action('plug_perm', { id: 'adult-pl', perm: 'adult', on: '1' }, {});
        assert.deepStrictEqual(await call('adult.status'), { allowed: false });
        await assert.rejects(call('adult.toy', 0.5, 500), /Nicht freigeschaltet/);
        // Tor offen → erlaubt (kurzer Impuls, endet von selbst)
        access = { unlocked: true, reason: '', features: ['toys'] };
        assert.deepStrictEqual(await call('adult.status'), { allowed: true });
        await call('adult.toy', 7, 120);
        assert.deepStrictEqual(toyCalls[0], ['toys_set', '1'], 'Stärke auf 0–1 begrenzt');
        await wait(250);
        assert.deepStrictEqual(toyCalls[toyCalls.length - 1], ['toys_set', '0'], 'Impuls endet von selbst');
        // Panik aktiv → zu; Panik-Haken entzieht das Recht dauerhaft
        panic = true;
        await assert.rejects(call('adult.toy', 0.5, 500), /Nicht freigeschaltet/);
        panic = false;
        assert.strictEqual(P.onPanic(), 1);
        assert.ok(!P.state()['adult-pl'].perms.includes('adult') && P.state()['adult-pl'].perms.includes('notify'));
        await assert.rejects(call('adult.toy', 0.5, 500), /fehlt/);
        assert.strictEqual(P.list().find(p => p.id === 'adult-pl').adult.granted, false);
        // neu erlauben → geht wieder; „Stopp“ hält an, bis neu erlaubt
        await P.action('plug_perm', { id: 'adult-pl', perm: 'adult', on: '1' }, {});
        P.run['adult-pl'] = run;
        await wait(300);   // Plugin-Bremse: höchstens ein Impuls je 250 ms (langsame CI)
        await call('adult.toy', 0.2, 200);
        P.onToysStop();
        await wait(300);
        await assert.rejects(call('adult.toy', 0.2, 200), /angehalten/);
        assert.strictEqual(P.list().find(p => p.id === 'adult-pl').adult.held, true);
        await call('adult.stop');   // Stoppen geht immer
        await P.action('plug_perm', { id: 'adult-pl', perm: 'adult', on: '0' }, {});
        await P.action('plug_perm', { id: 'adult-pl', perm: 'adult', on: '1' }, {});
        await wait(300);
        await call('adult.toy', 0.2, 200);
        // NSFW aus (Panik voll) → Tor zu, auch mit Recht
        access = { unlocked: false, reason: 'NSFW ist ausgeschaltet.', features: [] };
        await wait(300);
        await assert.rejects(call('adult.toy', 0.2, 200), /Nicht freigeschaltet/);
        // keine Schnittstelle für Tokens/Passwörter/Chat-Schlüssel
        for (const n of ['vrchat.token', 'account.token', 'chat.keys', 'e2ee.key', 'auth.cookie', 'secrets.all']) await assert.rejects(call(n), /Unbekannte Funktion/, n);
        clearTimeout(run.toyT);
    });

    test('9.4 Plugins 2.0: Panik-Haken in nsfw.panic und Stopp-Haken in toys.stopAll', () => {
        const nsfw = fs.readFileSync(path.join(__dirname, '../backend/nsfw.js'), 'utf8'), toys = fs.readFileSync(path.join(__dirname, '../backend/toys.js'), 'utf8');
        const panicBody = nsfw.slice(nsfw.indexOf('async panic(opts = {}) {'), nsfw.indexOf('async panicFull()'));
        assert.ok(/this\.app\.plugins\.onPanic\(\)/.test(panicBody), 'Panik entzieht Plugins das Recht 🔞');
        const stopBody = toys.slice(toys.indexOf('async stopAll() {'), toys.indexOf('async stopAll() {') + 1500);
        assert.ok(/this\.app\.plugins\.onToysStop\(\)/.test(stopBody), 'Stopp beendet Plugin-Impulse');
        // Hauptfenster: Panels nur unter app://nexus/plugin-panel/, Skripte der App bleiben 'self'
        const C = require('../backend/appcsp'), dir = Object.fromEntries(C.csp().split(';').map(x => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
        assert.ok(dir['frame-src'].includes('app://nexus/plugin-panel/') && !dir['frame-src'].includes("'self'") && !dir['frame-src'].includes('*'));
        assert.deepStrictEqual(dir['script-src'], ["'self'"]);
        const main = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
        assert.ok(/pathname\.startsWith\('\/plugin-panel\/'\)[\s\S]{0,300}panelPage/.test(main), 'main.js liefert das Panel mit eigener CSP aus (ohne Seiten-Schlüssel)');
        // Rahmen im Client: sandbox nur allow-scripts, Nachrichten nur vom eigenen Rahmen
        const ui = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-plugins.js'), 'utf8');
        assert.ok(/setAttribute\('sandbox', 'allow-scripts'\)/.test(ui) && !/allow-same-origin/.test(ui.replace(/\/\/.*$/gm, '')));
        assert.ok(/e\.source !== frame\.contentWindow \|\| e\.origin !== 'null'/.test(ui));
    });

    test('9.4 Plugins 2.0: Marktplatz zeigt Format, Einstellungs-Seite, Panel; 🔞-Plugins nur mit offenem Tor', async () => {
        const { Market } = require('../backend/market');
        const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
        const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
        const index = JSON.stringify({ format: 1, generated: 1, plugins: [
            { id: 'old-one', name: 'Alt', version: '1.0.0', permissions: ['chatbox'] },
            { id: 'new-one', name: 'Neu', version: '1.0.0', permissions: ['notify'], format: 2, settings: 3, panel: true },
            { id: 'adult-one', name: 'X', version: '1.0.0', permissions: ['adult'], format: 2 }] });
        const sig = crypto.sign(null, Buffer.from(index), privateKey).toString('base64');
        let open = false;
        const { app } = mockApp();
        app.plugins = { manifest: () => null, adultGate: () => ({ open }) };
        const M = new Market(app);
        M.fetch = async () => ({ ok: true, json: async () => ({ index, sig, key: raw }) });
        let l = await M.list(true);
        assert.deepStrictEqual(l.items.map(i => [i.id, i.format, i.settings, i.panel]), [['old-one', 1, 0, false], ['new-one', 2, 3, true]]);
        open = true;
        l = await M.list(true);
        assert.ok(l.items.some(i => i.id === 'adult-one'));
    });
};

'use strict';
/* 9.3 – Creator-Studio (backend/creator.js): reine Logik (Budget, Prüfung, Menü-Grenzen, Vergleich, Export/Import) und Live-Test gegen ein Mock-VRChat (UDP).
 * Eingebunden über tests/backend.test.js. Nur Mocks. */
const assert = require('assert');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const U = require('../backend/util');
const { oscDecode } = require('../backend/gamelog');
const C = require('../backend/creator');

const A = 'avtr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
const codes = (l, lv) => l.filter(x => !lv || x.level === lv).map(x => x.code);

function samplePlan() {
    return C.normPlan({ name: 'Fuchs', params: [
        { name: 'Hat', type: 'bool', synced: true, def: 0, saved: true }, { name: 'Outfit', type: 'int', synced: true, def: 1, saved: true },
        { name: 'Hue', type: 'float', synced: true, def: 0.5 }, { name: 'LocalOnly', type: 'float', synced: false }, { name: 'Wave', type: 'bool' }],
    menu: [{ name: 'Hut', type: 'toggle', icon: '🎩', param: 'Hat', value: 1 }, { name: 'Kleidung', type: 'submenu', menu: [{ name: 'Outfit 2', type: 'toggle', param: 'Outfit', value: 2 }, { name: 'Farbe', type: 'radial', params: ['Hue'] }] },
        { name: 'Winken', type: 'button', param: 'Wave', value: 1 }, { name: 'Pad', type: 'twoaxis', params: ['Hue', 'LocalOnly'] }] });
}

async function setup(params, opts = {}) {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-cs-')) } });
    const o = app.game.osc;
    o.stopListen();
    const vr = dgram.createSocket('udp4'), got = [], silent = new Set(opts.silent || []);
    vr.on('message', m => {
        for (const [a, args] of oscDecode(m)) {
            const k = a.replace('/avatar/parameters/', '');
            got.push([k, args[0]]);
            if (!silent.has(k)) o.receive(m);   // „VRChat“ meldet den Wert zurück
        }
    });
    await new Promise(r => vr.bind(0, '127.0.0.1', r));
    o.configure('127.0.0.1', vr.address().port);
    o.lastPacket = Date.now();
    app.params.list = () => ({ current: A, avatar: { id: A, name: 'Fuchs' }, live: true, file: true, params });
    app.params.current = () => ({ id: A, name: 'Fuchs', src: 'osc' });
    o.params = {}; for (const p of params) if (p.value !== null && p.value !== undefined) o.params[p.name] = p.value;
    app.creator.sleep = () => U.sleep(30); app.creator.readDelay = 30;
    return { app, o, got, close: () => vr.close() };
}
const until = async (f, ms = 3000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await U.sleep(10); assert.ok(f(), 'Zeitüberschreitung'); };

module.exports = test => {
    test('9.3: Creator-Studio – Sync-Budget (256 Bit, bool 1 / int+float 8, lokale zählen nicht)', () => {
        const p = samplePlan(), b = C.budget(p);
        assert.strictEqual(b.used, 1 + 8 + 8 + 1); assert.strictEqual(b.local, 1); assert.strictEqual(b.synced, 4); assert.strictEqual(b.free, 256 - 18);
        assert.deepStrictEqual(b.bits, { bool: 2, int: 8, float: 8 });
        // 32 Floats = 256 → genau voll; einer mehr → über dem Limit
        const full = C.normPlan({ params: Array.from({ length: 32 }, (_, i) => ({ name: 'F' + i, type: 'float' })) });
        assert.strictEqual(C.budget(full).used, 256); assert.strictEqual(C.budget(full).over, false);
        assert.ok(!codes(C.validate(full), 'error').includes('budget_over')); assert.ok(codes(C.validate(full)).includes('budget_near'));
        full.params.push({ name: 'X', type: 'bool', synced: true, def: 0, saved: false });
        assert.strictEqual(C.budget(full).over, true); assert.ok(codes(C.validate(full), 'error').includes('budget_over'));
        // Doppelte zählen nur einmal
        assert.strictEqual(C.budget(C.normPlan({ params: [{ name: 'A', type: 'int' }, { name: 'A', type: 'int' }] })).used, 8);
    });

    test('9.3: Creator-Studio – Namensprüfung, Wertebereiche, VRChat-eigene Namen, 18+ ohne Freischaltung', () => {
        const p = C.normPlan({ params: [{ name: '' }, { name: 'Bad Name' }, { name: 'Viseme', type: 'int' }, { name: 'Dup' }, { name: 'Dup' }, { name: 'dup' }, { name: 'Ok/Sub' }, { name: '/Lead' },
            { name: 'Big', type: 'int', def: 300 }, { name: 'Fl', type: 'float', def: 2 }, { name: 'Umlaut_ä' }, { name: 'x'.repeat(70) }, { name: 'OGB/Enabled' }, { name: ' Trail' }] });
        const v = C.validate(p), e = codes(v, 'error'), w = codes(v, 'warn');
        for (const c of ['name_empty', 'name_chars', 'name_builtin', 'name_dup', 'name_slash', 'def_int', 'def_float', 'name_space']) assert.ok(e.includes(c), c);
        for (const c of ['name_case', 'name_ascii', 'name_long', 'adult_locked']) assert.ok(w.includes(c), c);
        assert.ok(!v.some(x => x.name === 'Ok/Sub' && x.level === 'error'), 'Schrägstrich als Gruppierung erlaubt');
        assert.ok(!codes(C.validate(p, { adultOk: true })).includes('adult_locked'));
        assert.deepStrictEqual(codes(C.validate(samplePlan()), 'error'), []);
    });

    test('9.3: Creator-Studio – Menü-Grenzen (8 Einträge), Verweise, Puppet-Typen, Zähler', () => {
        const p = samplePlan();
        assert.deepStrictEqual(C.menuStats(p), { controls: 6, menus: 2, depth: 1 });
        p.menu[1].menu = Array.from({ length: 9 }, (_, i) => ({ name: 'T' + i, type: 'toggle', param: 'Hat', value: 1, icon: '' }));
        p.menu.push({ name: 'Weg', type: 'toggle', param: 'Gibtsnicht', value: 1, icon: '' }, { name: 'Rad', type: 'radial', params: ['Outfit'], icon: '' },
            { name: '', type: 'submenu', menu: [], icon: '' }, { name: 'Zahl', type: 'toggle', param: 'Outfit', value: 300, icon: '' }, { name: 'Leer', type: 'button', param: '', value: 1, icon: '' });
        const v = C.validate(C.normPlan(p)), e = codes(v, 'error');
        assert.ok(v.some(x => x.code === 'menu_full' && x.path === '1' && x.n === 9), 'Untermenü mit 9 Einträgen');
        assert.ok(v.some(x => x.code === 'menu_full' && x.path === '' && x.n === 9), 'Hauptmenü mit 9 Einträgen');
        for (const c of ['ctrl_unknown', 'ctrl_type_float', 'ctrl_value_int', 'ctrl_noparam']) assert.ok(e.includes(c), c);
        assert.ok(codes(v, 'warn').includes('menu_empty') && codes(v, 'warn').includes('ctrl_noname'));
        // Normalisieren: unbekannte Typen → toggle, Puppets mit fester Zahl Unter-Parameter, Verschachtelung gedeckelt
        const n = C.normPlan({ menu: [{ type: 'quatsch' }, { type: 'fouraxis', params: ['a'] }, { type: 'twoaxis', params: ['a', 'b', 'c'] }] });
        assert.strictEqual(n.menu[0].type, 'toggle'); assert.deepStrictEqual(n.menu[1].params, ['a', '', '', '']); assert.deepStrictEqual(n.menu[2].params, ['a', 'b']);
        let deep = { type: 'submenu', menu: [] }; const root = deep; for (let i = 0; i < 20; i++) { const s = { type: 'submenu', menu: [] }; deep.menu.push(s); deep = s; }
        assert.ok(C.menuStats(C.normPlan({ menu: [root] })).depth <= 7);
    });

    test('9.3: Creator-Studio – Plan ↔ Avatar vergleichen (fehlend, zusätzlich, Typ), VRChat-eigene ignoriert', () => {
        const d = C.diff(samplePlan(), [{ name: 'Hat', type: 'bool', value: true }, { name: 'Outfit', type: 'float', value: 0 }, { name: 'Extra', type: 'int', value: 3 }, { name: 'Viseme', type: 'int', builtin: true }, { name: 'Hue', type: 'float' }]);
        assert.deepStrictEqual(d.match.map(x => x.name), ['Hat', 'Hue']);
        assert.deepStrictEqual(d.missing.map(x => x.name), ['LocalOnly', 'Wave']);
        assert.deepStrictEqual(d.extra.map(x => x.name), ['Extra']);
        assert.deepStrictEqual(d.type, [{ name: 'Outfit', plan: 'int', avatar: 'float', value: 0 }]);
        assert.strictEqual(d.ok, false);
        const p = C.fromAvatar({ current: A, avatar: { name: 'Fuchs' }, params: [{ name: 'Hat', type: 'bool', input: true }, { name: 'Viseme', type: 'int', builtin: true, input: true }, { name: 'OGB/Enabled', type: 'bool', input: true }, { name: 'Out', type: 'float', input: false }] }, false);
        assert.deepStrictEqual(p.params.map(x => x.name), ['Hat']); assert.strictEqual(p.avatar, A); assert.strictEqual(p.name, 'Fuchs');
        assert.ok(C.diff(p, [{ name: 'Hat', type: 'bool' }]).ok);
    });

    test('9.3: Creator-Studio – Export/Import verlustfrei, Unity-Schnipsel (SDK-Feldnamen, ohne 18+), Rückweg, kaputte Dateien', () => {
        const p = samplePlan(), back = C.importJson(C.exportJson(p));
        assert.deepStrictEqual(back, Object.assign({}, p, { id: '' }));
        p.params.push({ name: 'OGB/Enabled', type: 'bool', synced: true, def: 0, saved: false });
        const u = C.unitySnippet(p);
        assert.strictEqual(u.format, 'ghostnode-unity-plan'); assert.strictEqual(u.v, 1);
        assert.deepStrictEqual(u.parameters[1], { name: 'Outfit', valueType: 'Int', defaultValue: 1, saved: true, networkSynced: true });
        assert.ok(!u.parameters.some(x => x.name === 'OGB/Enabled')); assert.deepStrictEqual(u.skipped, ['OGB/Enabled']);
        assert.strictEqual(u.menu.controls[1].type, 'SubMenu'); assert.strictEqual(u.menu.controls[1].subMenu.controls[1].type, 'RadialPuppet');
        assert.deepStrictEqual(u.menu.controls[1].subMenu.controls[1].subParameters, ['Hue']); assert.strictEqual(u.budget.used, 18);
        assert.ok(C.unitySnippet(p, { adultOk: true }).parameters.some(x => x.name === 'OGB/Enabled'));
        const r = C.importJson(JSON.stringify(u));   // Unity-Schnipsel lässt sich wieder öffnen
        assert.deepStrictEqual(r.params, samplePlan().params); assert.deepStrictEqual(r.menu, samplePlan().menu);
        assert.throws(() => C.importJson('{kaputt'), /kein gültiges JSON/);
        assert.throws(() => C.importJson('{"format":"x"}'), /Unbekanntes Format/);
        assert.throws(() => C.importJson(JSON.stringify({ format: C.FORMAT, v: 2 })), /neueren Version/);
        assert.throws(() => C.importJson('x'.repeat(600 * 1024)), /zu groß/);
        const evil = C.importJson(JSON.stringify({ format: C.FORMAT, v: 1, id: 'cp0123456789', name: '<b>x</b>', extra: 'weg', params: [{ name: 'A', type: 'quatsch', def: 'x', __proto__: { y: 1 } }] }));
        assert.strictEqual(evil.id, ''); assert.strictEqual(evil.extra, undefined); assert.strictEqual(evil.params[0].type, 'bool'); assert.strictEqual(evil.params[0].def, 0);
    });

    test('9.3: Creator-Studio – Pläne speichern, auflisten, löschen (über app.post)', async () => {
        const t = await setup([]);
        try {
            const { app } = t;
            let r = await app.post({ act: 'cs_save', plan: JSON.stringify(samplePlan()) }, {});
            assert.ok(/^cp[0-9a-f]{10}$/.test(r.plan.id)); assert.strictEqual(r.plans.length, 1); assert.deepStrictEqual(codes(r.check.issues, 'error'), []);
            const id = r.plan.id;
            r = await app.post({ act: 'cs_save', plan: JSON.stringify(Object.assign({}, r.plan, { name: 'Neu' })) }, {});
            assert.strictEqual(r.plan.id, id); assert.strictEqual(r.plans.length, 1); assert.strictEqual(r.plans[0].name, 'Neu'); assert.strictEqual(r.plans[0].controls, 6);
            r = await app.post({ act: 'cs_get', id }, {}); assert.strictEqual(r.plan.params.length, 5);
            r = await app.post({ act: 'cs_check', plan: JSON.stringify({ params: [{ name: 'Viseme' }] }) }, {}); assert.ok(codes(r.issues).includes('name_builtin'));
            r = await app.post({ act: 'cs_export', plan: JSON.stringify(samplePlan()) }, {}); assert.strictEqual(JSON.parse(r.unity).format, 'ghostnode-unity-plan'); assert.strictEqual(JSON.parse(r.json).format, C.FORMAT);
            r = await app.post({ act: 'cs_import', json: r.json }, {}); assert.strictEqual(r.plan.params.length, 5);
            r = await app.post({ act: 'cs_delete', id }, {}); assert.strictEqual(r.plans.length, 0);
            await assert.rejects(app.post({ act: 'cs_get', id }, {}), /gibt es nicht/);
            await assert.rejects(app.post({ act: 'cs_check', plan: '{kaputt' }, {}), /beschädigt/);
        } finally { t.close(); }
    });

    test('9.3: Creator-Studio – Live-Test: senden + zurücklesen, Vergleich, Menü drücken, Sperren (Panik, VRChat-eigene, 18+)', async () => {
        const t = await setup([{ name: 'Hat', type: 'bool', input: true, value: false }, { name: 'Outfit', type: 'int', input: true, value: 0 }, { name: 'Hue', type: 'float', input: true, value: 0 },
            { name: 'Extra', type: 'int', input: true, value: 0 }, { name: 'OGB/Enabled', type: 'bool', input: true, value: false }, { name: 'Viseme', type: 'int', input: true, builtin: true, value: 0 }], { silent: ['Wave'] });
        try {
            const { app, got } = t, plan = samplePlan();
            plan.params.push({ name: 'OGB/Enabled', type: 'bool', synced: true, def: 0, saved: false });
            const P = JSON.stringify(plan);
            let r = await app.post({ act: 'cs_live', plan: P }, {});
            assert.strictEqual(r.osc, true); assert.strictEqual(r.avatar.id, A);
            assert.deepStrictEqual(r.diff.extra.map(x => x.name), ['Extra'], '18+ ohne Freischaltung nicht im Vergleich, VRChat-eigene nie');
            assert.deepStrictEqual(r.diff.missing.map(x => x.name).sort(), ['LocalOnly', 'OGB/Enabled', 'Wave']);
            // senden + Rücklesen
            r = await app.post({ act: 'cs_send', plan: P, name: 'Outfit', value: '2' }, {});
            assert.deepStrictEqual([r.sent, r.back, r.ok], [2, 2, true]);
            r = await app.post({ act: 'cs_send', plan: P, name: 'Hue', value: '5' }, {}); assert.strictEqual(r.sent, 1, 'Float auf -1…1 begrenzt');
            await assert.rejects(app.post({ act: 'cs_send', plan: P, name: 'Gibtsnicht', value: '1' }, {}), /nicht im Plan/);
            await assert.rejects(app.post({ act: 'cs_send', plan: JSON.stringify({ params: [{ name: 'Viseme', type: 'int' }] }), name: 'Viseme', value: '1' }, {}), /VRChat-eigene/);
            await assert.rejects(app.post({ act: 'cs_send', plan: P, name: 'OGB/Enabled', value: '1' }, {}), /18\+/);
            assert.ok(!got.some(x => x[0] === 'OGB/Enabled' || x[0] === 'Viseme'));
            // Schalter wechselt (aus → an → aus)
            r = await app.post({ act: 'cs_press', plan: P, path: '0' }, {}); assert.strictEqual(r.sent, true); assert.strictEqual(r.ok, true);
            r = await app.post({ act: 'cs_press', plan: P, path: '0' }, {}); assert.strictEqual(r.sent, false);
            // Knopf federt zurück; „stummer“ Parameter → ok:null/false
            r = await app.post({ act: 'cs_press', plan: P, path: '2' }, {});
            assert.strictEqual(r.reset, true);
            await until(() => got.filter(x => x[0] === 'Wave').length >= 2);
            assert.deepStrictEqual(got.filter(x => x[0] === 'Wave').map(x => x[1]), [true, false]);
            // Radial im Untermenü, Zwei-Achsen
            r = await app.post({ act: 'cs_press', plan: P, path: '1/1', values: '0.75' }, {}); assert.strictEqual(r.results[0].sent, 0.75); assert.strictEqual(r.ok, true);
            r = await app.post({ act: 'cs_press', plan: P, path: '3', values: '-0.5,2' }, {}); assert.deepStrictEqual(r.results.map(x => x.sent), [-0.5, 1]);
            await assert.rejects(app.post({ act: 'cs_press', plan: P, path: '1' }, {}), /Untermenü/);
            await assert.rejects(app.post({ act: 'cs_press', plan: P, path: '9' }, {}), /gibt es nicht/);
            // 18+ mit Freischaltung
            app.nsfwVisible = () => true;
            r = await app.post({ act: 'cs_live', plan: P }, {}); assert.ok(r.diff.match.some(x => x.name === 'OGB/Enabled'));
            r = await app.post({ act: 'cs_send', plan: P, name: 'OGB/Enabled', value: '1' }, {}); assert.strictEqual(r.ok, true);
            // Panik sperrt jedes Senden
            const n0 = got.length;
            app.nsfw.panicAt = Date.now();
            r = await app.post({ act: 'cs_live', plan: P }, {}); assert.strictEqual(r.blocked, true);
            await assert.rejects(app.post({ act: 'cs_send', plan: P, name: 'Hat', value: '1' }, {}), /Panik/);
            await assert.rejects(app.post({ act: 'cs_press', plan: P, path: '0' }, {}), /Panik/);
            assert.strictEqual(got.length, n0);
            app.nsfw.panicAt = 0;
            // ohne OSC
            t.o.lastPacket = 0;
            await assert.rejects(app.post({ act: 'cs_send', plan: P, name: 'Hat', value: '1' }, {}), /kein OSC/);
        } finally { t.close(); }
    });
};

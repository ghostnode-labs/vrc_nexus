'use strict';
/* 9.8 – VR-Bewegung: neue Aktionen, echte Belegung anzeigen, Belegung in der App ändern.
 * Nur Attrappen (kein SteamVR, kein Electron, keine echten Konten). Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const B = require('../backend/vrbind');
const { SCHEMES, VrSpace } = require('../backend/vrspace');
const { openDatabase } = require('../backend/db');

const SRC = path.join(__dirname, '..', 'overlay', 'input');
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const NEW_ACTIONS = ['snap_left', 'snap_right', 'height_up', 'height_down', 'boost', 'move_pause', 'mark_save', 'mark_go'];

module.exports = test => {
    test('9.8 VR-Bewegung: feste Tabelle (SCHEMES) stimmt mit den bindings_*.json überein', () => {
        const L = { a: 'A', x: 'X', y: 'Y', grip: 'Grip', thumbstick: 'Stick-Klick', joystick: 'Stick-Klick', trackpad: 'Trackpad-Klick' };
        const HAND = { left: 'links', right: 'rechts' };
        for (const c of B.CTRLS) {
            const f = B.parseBinding(readJson(path.join(SRC, 'bindings_' + c + '.json'))), s = SCHEMES.standard[c];
            assert.ok(s, c + ' fehlt in SCHEMES');
            // Greifen: links und rechts, Auslöser „Klick“, Beschriftung = linke/rechte Taste
            assert.ok(f.fly_left && f.fly_right && f.fly_left[2] === 'click' && f.fly_right[2] === 'click', c + ': fly');
            assert.strictEqual(s.fly[0], f.fly_left[1] === f.fly_right[1] ? L[f.fly_left[1]] : (L[f.fly_left[1]] + ' / ' + L[f.fly_right[1]]), c + ': fly-Taste');
            assert.strictEqual(s.fly[1], 'beide');
            for (const [what, id] of [['reset', 'space_reset'], ['gravity', 'gravity']]) {
                const b = f[id]; assert.ok(b && b[2] === 'double', c + ': ' + id);
                assert.strictEqual(s[what][0], L[b[1]], c + ': ' + id + ' Taste');
                assert.ok(s[what][1].includes('doppelt'), c + ': ' + id + ' doppelt');
                const hm = /links|rechts/.exec(s[what][1]); if (hm) assert.strictEqual(hm[0], HAND[b[0]], c + ': ' + id + ' Hand');
            }
            assert.deepStrictEqual([s.turn[0], s.turn[1]], [L[f.turn_left[1]], HAND[f.turn_left[0]]], c + ': turn'); assert.ok(!f.turn_right, c + ': turn_right ist unbelegt');
            assert.deepStrictEqual([s.walk[0], s.walk[1]], [L[f.walk_right[1]], HAND[f.walk_right[0]]], c + ': walk'); assert.ok(!f.walk_left, c + ': walk_left ist unbelegt');
        }
    });

    test('9.8 VR-Bewegung: actions.json hat alle Aktionen mit de/en-Namen, neue Aktionen sind in den Standard-Belegungen frei', () => {
        const m = readJson(path.join(SRC, 'actions.json'));
        const names = m.actions.map(a => a.name);
        for (const [id] of B.ACTIONS) {
            const a = m.actions.find(x => x.name === '/actions/nexus/in/' + id);
            assert.ok(a && a.type === 'boolean' && a.requirement === 'optional', id);
            for (const tag of ['de_DE', 'en_US']) assert.ok(m.localization.find(l => l.language_tag === tag)['/actions/nexus/in/' + id], tag + ' ' + id);
        }
        assert.strictEqual(new Set(names).size, names.length, 'keine doppelten Aktionen');
        for (const n of NEW_ACTIONS) assert.ok(names.includes('/actions/nexus/in/' + n), n);
        for (const e of m.default_bindings) {
            const f = B.parseBinding(readJson(path.join(SRC, e.binding_url)));
            for (const n of NEW_ACTIONS) assert.ok(!f[n], e.controller_type + ': ' + n + ' darf im Standard nicht belegt sein');
            // jede Standard-Belegung besteht die eigene Prüfung (Positivliste, Modus, Auslöser)
            assert.strictEqual(Object.keys(B.clean(e.controller_type, f).map).length, Object.keys(f).length, e.controller_type + ': Standard besteht die Prüfung');
        }
    });

    test('9.8 VR-Bewegung: Belegung prüfen – gute und böse Eingaben', () => {
        const ok = { fly_left: ['left', 'a', 'click'], snap_left: ['right', 'b', 'double'], turn_left: ['left', 'thumbstick', 'click'], boost: ['right', 'trigger', 'click'] };
        const r = B.clean('knuckles', JSON.stringify(ok));
        assert.deepStrictEqual(r.map, ok); assert.deepStrictEqual(JSON.parse(r.json), ok);
        assert.strictEqual(B.clean('knuckles', '').json, ''); assert.strictEqual(B.clean('knuckles', undefined).map, null);
        assert.strictEqual(B.clean('knuckles', '{}').json, '{}', '„alles nicht belegt“ ist eine gültige eigene Belegung');
        assert.deepStrictEqual(B.clean('knuckles', { fly_left: null, gravity: ['left', 'a', 'long'] }).map, { gravity: ['left', 'a', 'long'] });
        const bad = (ctrl, v, re) => assert.throws(() => B.clean(ctrl, v), re || /./, JSON.stringify(v).slice(0, 80));
        bad('knuckles', '{kaputt');
        bad('knuckles', '[]'); bad('knuckles', '"x"'); bad('knuckles', '5');
        bad('knuckles', { unbekannt: ['left', 'a', 'click'] }, /Unbekannte Aktion/);
        bad('knuckles', { __proto__x: 1, constructor: ['left', 'a', 'click'] }, /Unbekannte Aktion/);
        bad('knuckles', { fly_left: ['left', 'system', 'click'] }, /nicht erlaubt|nicht/);          // System-Taste ist nie dabei
        bad('knuckles', { fly_left: ['left', '/user/hand/right/input/a', 'click'] });              // fremde Pfade
        bad('knuckles', { fly_left: ['left', '../a', 'click'] });
        bad('knuckles', { fly_left: ['left', '__proto__', 'click'] });
        bad('knuckles', { fly_left: ['left', 'constructor', 'click'] });
        bad('knuckles', { fly_left: ['links', 'a', 'click'] }, /Hand/);
        bad('knuckles', { fly_left: ['left', 'a', 'drag'] }, /Auslöser/);
        bad('knuckles', { fly_left: ['left', 'thumbstick', 'double'] }, /Auslöser/);                // Stick nur „Klick“
        bad('knuckles', { fly_left: ['left', 'a'] }); bad('knuckles', { fly_left: 'a' }); bad('knuckles', { fly_left: ['left', 'a', 'click', 'x'] });
        bad('knuckles', { fly_left: ['left', 5, 'click'] });
        bad('oculus_touch', { fly_left: ['right', 'x', 'click'] }, /Hand nicht/);                   // X gibt es nur links
        bad('oculus_touch', { fly_left: ['left', 'thumbstick', 'click'] });                         // falscher Name für diesen Controller
        bad('vive_controller', { fly_left: ['left', 'joystick', 'click'] });
        bad('quest_pro', {}, /Controllertyp/); bad('__proto__', {}, /Controllertyp/);
        bad('knuckles', { fly_left: ['left', 'a', 'click'], fly_right: ['left', 'a', 'click'] }, /Doppelt belegt/);
        bad('knuckles', 'x'.repeat(B.MAX_JSON + 1), /zu groß/i);
        // zu viele Einträge
        const many = {}; for (let i = 0; i < 40; i++) many['k' + i] = ['left', 'a', 'click'];
        bad('knuckles', many, /Zu viele/);
        // gleiche Taste, anderer Auslöser ist erlaubt
        assert.ok(B.clean('knuckles', { fly_left: ['left', 'a', 'click'], space_reset: ['left', 'a', 'double'] }).map.space_reset);
        assert.deepStrictEqual(B.conflicts({ fly_left: ['left', 'a', 'click'], fly_right: ['left', 'a', 'click'], gravity: ['right', 'a', 'click'] }), [['fly_left', 'fly_right', 'left/a/click']]);
        // jede Eingabe aller Controller besteht die Prüfung mit jedem erlaubten Auslöser
        for (const c of B.CTRLS) for (const [id, def] of Object.entries(B.INPUTS[c])) for (const h of def.hands) for (const sl of B.SLOTS[def.mode]) assert.ok(B.clean(c, { toggle: [h, id, sl] }).map.toggle, c + '/' + id);
    });

    test('9.8 VR-Bewegung: erzeugte Binding-Datei (Struktur, Gruppierung, Modus) und Einlesen', () => {
        const map = { fly_left: ['left', 'a', 'click'], space_reset: ['left', 'a', 'double'], fly_right: ['right', 'a', 'click'], turn_left: ['left', 'thumbstick', 'click'], boost: ['right', 'trigger', 'click'], snap_right: ['right', 'b', 'long'] };
        const f = B.buildBinding('knuckles', B.clean('knuckles', map).map);
        assert.strictEqual(f.controller_type, 'knuckles'); assert.strictEqual(f.name, 'VRC Nexus');
        const src = f.bindings['/actions/nexus'].sources;
        assert.strictEqual(src.length, 5, 'Quellen nach Pfad gruppiert');
        const a = src.find(s => s.path === '/user/hand/left/input/a');
        assert.deepStrictEqual(a, { path: '/user/hand/left/input/a', mode: 'button', inputs: { click: { output: '/actions/nexus/in/fly_left' }, double: { output: '/actions/nexus/in/space_reset' } } });
        assert.strictEqual(src.find(s => s.path === '/user/hand/left/input/thumbstick').mode, 'joystick');
        assert.strictEqual(src.find(s => s.path === '/user/hand/right/input/trigger').mode, 'trigger');
        assert.deepStrictEqual(B.parseBinding(f), map, 'Hin und zurück');
        // gleiche Form wie die mitgelieferten Dateien
        const orig = readJson(path.join(SRC, 'bindings_knuckles.json'));
        assert.deepStrictEqual(Object.keys(f).sort(), Object.keys(orig).sort());
        assert.deepStrictEqual(Object.keys(f.bindings), Object.keys(orig.bindings));
        for (const o of src) assert.deepStrictEqual(Object.keys(o).sort(), ['inputs', 'mode', 'path']);
        // Touch: Modus der Eingaben
        const t = B.buildBinding('oculus_touch', B.clean('oculus_touch', { fly_left: ['left', 'x', 'click'], turn_left: ['left', 'joystick', 'click'] }).map).bindings['/actions/nexus'].sources;
        assert.deepStrictEqual(t.map(s => [s.path.split('/').pop(), s.mode]), [['x', 'button'], ['joystick', 'joystick']]);
        // leere Belegung → Datei ohne Quellen
        assert.deepStrictEqual(B.buildBinding('knuckles', {}).bindings['/actions/nexus'].sources, []);
    });

    test('9.8 VR-Bewegung: SteamVR-Dateien im Datenordner – Manifest-Kopie, eigene Belegung, nur bekannte Dateien, atomar', () => {
        const dir = tmp('nx-vrbind-');
        const custom = { fly_left: ['left', 'b', 'click'] };
        const r = B.writeManifest(dir, SRC, { 'vr.bind_knuckles': JSON.stringify(custom), 'vr.bind_vive_controller': '{"fly_left":["left","evil","click"]}', 'vr.bind_oculus_touch': '' });
        assert.strictEqual(r.path, path.join(dir, 'steamvr-input', 'actions.json')); assert.ok(B.manifestOk(r.path));
        assert.deepStrictEqual(r.custom, ['knuckles']); assert.deepStrictEqual(r.skipped, ['vive_controller'], 'ungültige Belegung → Standard-Datei');
        const man = readJson(r.path), orig = readJson(path.join(SRC, 'actions.json'));
        assert.deepStrictEqual(man.actions, orig.actions); assert.deepStrictEqual(man.localization, orig.localization); assert.deepStrictEqual(man.action_sets, orig.action_sets);
        assert.deepStrictEqual(man.default_bindings, orig.default_bindings, 'Bindings liegen mit gleichem Namen daneben');
        assert.deepStrictEqual(B.parseBinding(readJson(path.join(dir, 'steamvr-input', 'bindings_knuckles.json'))), custom);
        for (const c of ['oculus_touch', 'vive_controller', 'holographic_controller']) assert.strictEqual(fs.readFileSync(path.join(dir, 'steamvr-input', 'bindings_' + c + '.json'), 'utf8'), fs.readFileSync(path.join(SRC, 'bindings_' + c + '.json'), 'utf8'), c + ' = Original');
        assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'steamvr-input')).filter(x => /tmp$/.test(x)), [], 'keine Reste');
        // Zurücksetzen: Original wird wieder kopiert
        B.writeManifest(dir, SRC, {});
        assert.strictEqual(fs.readFileSync(path.join(dir, 'steamvr-input', 'bindings_knuckles.json'), 'utf8'), fs.readFileSync(path.join(SRC, 'bindings_knuckles.json'), 'utf8'));
        // fremde Dateinamen/Pfade in der Quell-actions.json werden nie angefasst
        const evil = tmp('nx-vrbind-evil-');
        fs.copyFileSync(path.join(SRC, 'actions.json'), path.join(evil, 'actions.json'));
        for (const c of B.CTRLS) fs.copyFileSync(path.join(SRC, 'bindings_' + c + '.json'), path.join(evil, 'bindings_' + c + '.json'));
        const em = readJson(path.join(evil, 'actions.json')); em.default_bindings.push({ controller_type: 'knuckles', binding_url: '../../evil.json' }, { controller_type: '../x', binding_url: 'bindings_../x.json' });
        fs.writeFileSync(path.join(evil, 'actions.json'), JSON.stringify(em));
        const out = tmp('nx-vrbind-out-');
        B.writeManifest(out, evil, {});
        assert.strictEqual(readJson(path.join(out, 'steamvr-input', 'actions.json')).default_bindings.length, 4);
        assert.deepStrictEqual(fs.readdirSync(path.join(out, 'steamvr-input')).sort(), ['actions.json', 'bindings_holographic_controller.json', 'bindings_knuckles.json', 'bindings_oculus_touch.json', 'bindings_vive_controller.json']);
        // Pfadprüfung für den Helfer
        assert.ok(!B.manifestOk('actions.json') && !B.manifestOk('/tmp/evil.json') && !B.manifestOk('/tmp/actions.json\n') && !B.manifestOk(5));
        assert.throws(() => B.writeManifest('', SRC, {}), /Datenordner/);
    });

    test('9.8 VR-Bewegung: neue Einstellungen und Befehl an den Helfer (Grenzen), Belegung nur geprüft speicherbar', async () => {
        const { NexusApp } = require('../backend/app');
        const dir = tmp('nx-vrbind-app-');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: dir } });
        app.game.osc.stopListen();
        let c = VrSpace.command(app.settings.all());
        assert.deepStrictEqual([c.tsnap, c.hspd, c.boost], [45, 0.5, 3], 'Standardwerte');
        let r = await app.post({ act: 'space_save', 'vr.turn_snap': '90', 'vr.height_speed': '5000', 'vr.fly_boost': '9999', quiet: '1' }, {});
        assert.strictEqual(r.cfg['vr.turn_snap'], '90'); assert.strictEqual(r.cfg['vr.height_speed'], 200); assert.strictEqual(r.cfg['vr.fly_boost'], 500);
        c = VrSpace.command(app.settings.all()); assert.deepStrictEqual([c.tsnap, c.hspd, c.boost], [90, 2, 5]);
        await app.post({ act: 'space_save', 'vr.turn_snap': '50', 'vr.height_speed': '1', 'vr.fly_boost': '1', quiet: '1' }, {});
        c = VrSpace.command(app.settings.all()); assert.deepStrictEqual([c.tsnap, c.hspd, c.boost], [45, 0.1, 1.5], 'ungültig/zu klein → Standard bzw. Untergrenze');
        // Belegung: direkt über die Einstellungen nur geprüft
        assert.throws(() => app.settings.save({ 'vr.bind_knuckles': '{"fly_left":["left","system","click"]}' }), /nicht/);
        assert.throws(() => app.settings.save({ 'vr.bind_knuckles': 'x'.repeat(4000) }), /zu groß|JSON/i);
        assert.strictEqual(app.settings.get('vr.bind_knuckles'), '');
        app.settings.save({ 'vr.bind_knuckles': { fly_left: ['left', 'b', 'click'] } });
        assert.strictEqual(app.settings.get('vr.bind_knuckles'), '{"fly_left":["left","b","click"]}');
        app.settings.save({ 'vr.bind_knuckles': '' });
        // space_save nimmt vr.bind_* nicht an
        await app.post({ act: 'space_save', 'vr.bind_knuckles': '{"fly_left":["left","a","click"]}', quiet: '1' }, {});
        assert.strictEqual(app.settings.get('vr.bind_knuckles'), '');
        assert.ok(!Object.keys((await app.post({ act: 'space_get' }, {})).cfg).some(k => k.startsWith('vr.bind_')));

        // space_get: Belegungsdaten + keine Live-Daten ohne Helfer
        const g = await app.post({ act: 'space_get' }, {});
        assert.strictEqual(g.live, null); assert.strictEqual(g.bind.actions.length, B.ACTIONS.length);
        assert.deepStrictEqual(g.bind.defaults.knuckles.fly_left, ['left', 'a', 'click']); assert.strictEqual(g.bind.mine.knuckles, null);
        assert.ok(g.bind.inputs.oculus_touch.find(i => i.id === 'x').hands.length === 1);
        // Speichern / Zurücksetzen mit Attrappe für die Übergabe an SteamVR
        const given = [];
        app.tools.host.inputManifest = force => { const m = B.writeManifest(dir, SRC, app.settings.all()); given.push([force, m.custom]); return m; };
        await assert.rejects(app.post({ act: 'space_bind_save', ctrl: 'knuckles', map: '{"nope":1}' }, {}), /Unbekannte Aktion/);
        await assert.rejects(app.post({ act: 'space_bind_save', ctrl: 'quest_pro', map: '{}' }, {}), /Controllertyp/);
        await assert.rejects(app.post({ act: 'space_bind_save', ctrl: 'knuckles', map: '{"fly_left":["left","a","click"],"fly_right":["left","a","click"]}' }, {}), /Doppelt/);
        assert.strictEqual(given.length, 0, 'bei Fehlern wird nichts geschrieben');
        r = await app.post({ act: 'space_bind_save', ctrl: 'knuckles', map: JSON.stringify({ fly_left: ['left', 'b', 'click'], snap_left: ['right', 'a', 'double'] }) }, {});
        assert.ok(/Belegung gespeichert/.test(r.msg)); assert.deepStrictEqual(r.bind.mine.knuckles, { fly_left: ['left', 'b', 'click'], snap_left: ['right', 'a', 'double'] });
        assert.deepStrictEqual(given[0], [true, ['knuckles']]);
        assert.deepStrictEqual(B.parseBinding(readJson(path.join(dir, 'steamvr-input', 'bindings_knuckles.json'))), r.bind.mine.knuckles);
        r = await app.post({ act: 'space_bind_reset', ctrl: 'knuckles' }, {});
        assert.strictEqual(r.bind.mine.knuckles, null); assert.strictEqual(app.settings.get('vr.bind_knuckles'), '');
        assert.strictEqual(fs.readFileSync(path.join(dir, 'steamvr-input', 'bindings_knuckles.json'), 'utf8'), fs.readFileSync(path.join(SRC, 'bindings_knuckles.json'), 'utf8'));
        // Pause/Marke/SteamVR-Dialog brauchen den Helfer
        for (const a of ['space_pause', 'space_mark_save', 'space_mark_go', 'space_bind_ui']) await assert.rejects(app.post({ act: a }, {}), /Windows-App|Helfer/, a);
        // … und mit Attrappe: Befehle kommen an
        const sent = []; let st = { available: true, running: true, on: true, mark: false, status: 'läuft' };
        app.tools.host.overlayState = () => ({ space: st, bindings: null, bindMsg: 'Test' }); app.tools.host.spaceCmd = op => sent.push(op);
        await app.post({ act: 'space_pause' }, {}); await app.post({ act: 'space_mark_save' }, {});
        await assert.rejects(app.post({ act: 'space_mark_go' }, {}), /noch keine Position/);
        st = Object.assign({}, st, { mark: true }); r = await app.post({ act: 'space_mark_go' }, {}); await app.post({ act: 'space_bind_ui' }, {});
        assert.deepStrictEqual(sent, ['pause', 'mark_save', 'mark_go', 'binding_ui']); assert.strictEqual(r.bindMsg, 'Test');
        st = Object.assign({}, st, { on: false }); await assert.rejects(app.post({ act: 'space_pause' }, {}), /nicht verbunden/);
        app.tools.stop && app.tools.stop();
    });

    test('9.8 VR-Bewegung: Helfer (gemockt) – echte Belegung, Pause/Marke, eigene Belegung, Neustart mit --manifest', async () => {
        const Module = require('module'), cp = require('child_process'), { EventEmitter } = require('events');
        const realLoad = Module._load;
        Module._load = function (req, ...a) { if (req === 'electron') return { BrowserWindow: function () { this.webContents = { setFrameRate() {}, on() {}, invalidate() {} }; this.loadURL = () => {}; this.destroy = () => {}; } }; return realLoad.call(this, req, ...a); };
        const realSpawn = cp.spawn, procs = [];
        cp.spawn = (exe, args) => { const p = new EventEmitter(); p.args = args; p.frames = []; p.stdout = new EventEmitter(); p.stdout.setEncoding = () => {};
            p.stdin = { on() {}, end() {}, writableLength: 0, write(b) { if (b[0] === 2) p.frames.push(JSON.parse(b.slice(5).toString('utf8'))); } }; p.kill = () => {}; procs.push(p); return p; };
        delete require.cache[require.resolve('../vroverlay')];
        try {
            const { VrOverlay } = require('../vroverlay');
            const dir = tmp('nx-vrbind-ov-'), exe = path.join(dir, 'NexusOverlay-test.exe'); fs.writeFileSync(exe, '');
            const vo = new VrOverlay({ exe, icon: 'i.png', url: 'x', userData: dir, saveSetting: () => {} });
            vo.steamVrRunning = async () => true; vo.vrchatRunning = async () => false;
            const flush = () => new Promise(res => setTimeout(res, 20));
            const say = (p, o) => p.stdout.emit('data', JSON.stringify(o) + '\n');
            const base = { 'vr.space': true, 'vr.overlay': false, 'vr.tools': true };
            // ohne eigene Belegung wird dem Helfer nichts untergeschoben
            vo.apply(Object.assign({}, base)); await flush();
            say(procs[0], { ev: 'ready' });
            assert.ok(!procs[0].frames.some(f => f.cmd === 'input_manifest'));
            assert.strictEqual(vo.state().bindings, null);
            // echte Belegung: nur bekannte Aktionen, Texte gekürzt, Controllertyp nur sichere Zeichen
            say(procs[0], { ev: 'bindings', ctrl: 'knuckles', l: 'knuckles', r: 'x y', list: [
                { a: 'fly_left', b: [{ dev: '/user/hand/left', in: '/input/a', mode: 'button', slot: 'click', name: 'Linker Controller A' }] },
                { a: 'evil', b: [] }, { a: 'gravity', b: [{ dev: 'd'.repeat(500), in: '/input/b', mode: 'm', slot: 'double', name: 'n'.repeat(500) }] }, null] });
            let b = vo.state().bindings;
            assert.strictEqual(b.ctrl, 'knuckles'); assert.strictEqual(b.r, ''); assert.deepStrictEqual(b.list.map(x => x.a), ['fly_left', 'gravity']);
            assert.strictEqual(b.list[1].b[0].dev.length, 60); assert.strictEqual(b.list[1].b[0].name.length, 120);
            const sp = new VrSpace({ settings: { all: () => base }, tools: { host: { overlayState: () => vo.state() } } });
            assert.strictEqual(sp.get().live.ctrl, 'knuckles'); assert.strictEqual(sp.get().live.bindings[0].a, 'fly_left'); assert.ok(sp.get().live.at > 0);
            // Pause und Marke
            say(procs[0], { ev: 'space_pause', v: true }); say(procs[0], { ev: 'space_mark', have: true });
            assert.ok(vo.state().space.pause && vo.state().space.mark);
            vo.spaceCmd('pause'); vo.spaceCmd('mark_save'); vo.spaceCmd('mark_go'); vo.spaceCmd('binding_ui');
            assert.deepStrictEqual(procs[0].frames.slice(-4).map(f => f.cmd), ['space_pause', 'space_mark_save', 'space_mark_go', 'binding_ui']);
            assert.throws(() => vo.spaceCmd('quatsch'), /Unbekannt/);
            // eigene Belegung → Manifest-Datei + Befehl mit Pfad
            const cfg = Object.assign({}, base, { 'vr.bind_knuckles': JSON.stringify({ fly_left: ['left', 'b', 'click'] }) });
            const r = vo.sendManifest(cfg);
            assert.deepStrictEqual(r.custom, ['knuckles']);
            const cmd = procs[0].frames.filter(f => f.cmd === 'input_manifest').pop();
            assert.strictEqual(cmd.path, path.join(dir, 'steamvr-input', 'actions.json')); assert.ok(fs.existsSync(cmd.path));
            say(procs[0], { ev: 'input_manifest', ok: true }); assert.strictEqual(vo.state().bindMsg, '');
            // SteamVR nimmt das neue Manifest nicht an → Helfer startet mit --manifest neu
            vo.restartDelay = 5;
            say(procs[0], { ev: 'input_manifest', ok: false, msg: 'MismatchedActionManifest' });
            assert.ok(/Mismatched/.test(vo.state().bindMsg));
            await new Promise(res => setTimeout(res, 60));
            assert.strictEqual(procs.length, 2); const i = procs[1].args.indexOf('--manifest');
            assert.ok(i > 0 && procs[1].args[i + 1] === cmd.path, 'Neustart mit Manifest-Pfad');
            // Zurücksetzen: Standard-Dateien, Helfer bekommt den Pfad der Kopien
            say(procs[1], { ev: 'ready' });
            const back = vo.sendManifest(base, true);
            assert.deepStrictEqual(back.custom, []); assert.strictEqual(vo.manifestPath, '');
            // Helfer beendet → keine veralteten Live-Daten, Pause/Marke weg
            say(procs[1], { ev: 'bindings', ctrl: 'knuckles', list: [] });
            procs[1].emit('exit', 0);
            assert.strictEqual(vo.state().bindings, null); assert.strictEqual(vo.state().space.pause, false);
            vo.stop(); clearInterval(vo.watch);
        } finally { Module._load = realLoad; cp.spawn = realSpawn; delete require.cache[require.resolve('../vroverlay')]; }
    });

    test('9.8 VR-Bewegung: Oberfläche – Taste aus dem Eingabepfad, echte Belegung statt Tabelle, Editor, Übersetzungen', async () => {
        const R = path.join(__dirname, '..', 'renderer');
        const js = fs.readFileSync(path.join(R, 'js', 'nexus-space.js'), 'utf8');
        const { NexusApp } = require('../backend/app');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: tmp('nx-vrbind-ui-') } });
        app.game.osc.stopListen();
        let live = null;
        app.tools.host.overlayState = () => ({ space: { available: true, running: true, on: true, status: 'läuft', mark: true, pause: true }, bindings: live, bindMsg: '' });
        app.tools.host.inputManifest = () => null; app.tools.host.spaceCmd = () => {}; app.tools.host.overlayInputDir = () => SRC;
        // minimale Seite: nur was die Datei anfasst
        const mk = () => ({ innerHTML: '', hidden: false, firstChild: null, contains: () => false, querySelector() { return null; }, addEventListener() {}, matches: () => false });
        const main = mk(), ed = mk(), box = Object.assign(mk(), { offsetParent: {}, querySelector: s => (s === '.sp-main' ? main : s === '.sp-edit' ? ed : null) });
        Object.defineProperty(ed, 'innerHTML', { get() { return this._h || ''; }, set(v) { this._h = v; this.firstChild = v ? {} : null; } });
        const toasts = [];
        const win = { NexusUI: { esc: s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), toast: m => toasts.push(m), api: (a, d) => app.post(Object.assign({ act: a }, d || {}), {}) } };
        const ctx = vm.createContext({ window: win, document: { activeElement: null }, setTimeout: () => 0, clearTimeout() {}, console });
        vm.runInContext(js, ctx);
        const S = win.NexusSpace;
        // 1) Taste aus dem Eingabepfad
        const k = { '/input/a': 'a', a: 'a', x: 'a', X: 'a', '/input/b': 'b', y: 'b', grip: 'grip', '/input/grip': 'grip', trigger: 'trigger', thumbstick: 'stick', joystick: 'stick', trackpad: 'stick', '/input/trackpad': 'stick', system: 'menu', application_menu: 'menu', menu: 'menu', unbekannt: '', '': '' };
        for (const [i, key] of Object.entries(k)) assert.strictEqual(S.keyOf(i), key, i);
        assert.strictEqual(S.keyOf(null), ''); assert.strictEqual(S.keyOf(undefined), '');
        const tick = () => new Promise(res => setTimeout(res, 30));
        // 2) ohne SteamVR: Standard-Tabelle mit Hinweis, Editor sichtbar
        S.open(box); await tick();
        assert.ok(main.innerHTML.includes('Standard – SteamVR nicht verbunden') && !main.innerHTML.includes('aktiv in SteamVR'));
        assert.ok(main.innerHTML.includes('nicht belegt'), 'unbelegte Aktionen sichtbar');
        assert.ok(/<small>A · links · Klick/.test(main.innerHTML), 'Standard: Greifen mit A (links)');
        assert.ok(main.innerHTML.includes('data-mk="space_mark_go"') && main.innerHTML.includes('Fortsetzen') && main.innerHTML.includes('pausiert'));
        assert.strictEqual(ed.hidden, false); assert.ok(ed.innerHTML.includes('data-ed="hand"') && ed.innerHTML.includes('Belegung übernehmen') && ed.innerHTML.includes('wirken zusätzlich in VRChat'));
        // 3) mit echten Daten von SteamVR (Quest-Controller, Greifen auf B statt X): „aktiv in SteamVR“ + Hinweis, dass SteamVR etwas anderes nutzt
        live = { ctrl: 'oculus_touch', l: 'oculus_touch', r: 'oculus_touch', at: Date.now(), list: [
            { a: 'fly_left', b: [{ dev: '/user/hand/left', in: '/input/y', mode: 'button', slot: 'click', name: 'Linker Controller Y' }] },
            { a: 'fly_right', b: [{ dev: '/user/hand/right', in: '/input/a', mode: 'button', slot: 'click', name: '' }] }, { a: 'turn_left', b: [] }] };
        S.open(box); await tick();
        assert.ok(main.innerHTML.includes('aktiv in SteamVR') && main.innerHTML.includes('andere Belegung'), 'echte Belegung + Hinweis');
        assert.ok(main.innerHTML.includes('Y · links · Klick'), 'zeigt die echte Taste (Y)');
        assert.ok(main.innerHTML.includes('<small>nicht belegt</small>'), 'in SteamVR nicht belegte Aktion');
        assert.ok(main.innerHTML.includes('disabled') && main.innerHTML.includes('Quest / Rift (Touch)'), 'Controller automatisch gewählt');
        assert.ok(ed.innerHTML.includes('Quest / Rift (Touch)'));
        // 4) Alle Übersetzungen vorhanden, keine Inline-Handler
        const src = fs.readFileSync(path.join(R, 'js', 'i18n-dict.js'), 'utf8');
        const dict = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
        const need = new Set();
        for (const m of js.matchAll(/\bT\('((?:[^'\\]|\\.)*)'\)/g)) need.add(m[1].replace(/\\'/g, "'"));
        for (const m of js.matchAll(/(?:map\('[^']*', \[[^\]]*\]|tog\('[^']*'|slider\('[^']*'|sel\('[^']*'), '((?:[^'\\]|\\.)*)'/g)) need.add(m[1]);
        for (const a of B.ACTIONS) need.add(a[1]);
        for (const c of Object.values(B.INPUTS)) for (const i of Object.values(c)) if (i.name.length > 1) need.add(i.name);
        for (const s of ['Klick', 'Doppelklick', 'Halten', 'Lang', 'links', 'rechts', 'nicht belegt']) need.add(s);
        for (const key of need) for (const l of ['en', 'fr', 'ja']) assert.ok(dict[l][key], l + ': ' + key);
        assert.ok(!/\son[a-z]+\s*=|<script>(?!<)/.test(js.replace(/'[^']*'/g, '')), 'keine Inline-Handler');
        app.tools.stop && app.tools.stop();
    });
};

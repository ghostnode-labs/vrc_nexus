'use strict';
/* 9.3 – Avatar-Test-Bank und Ausdrucks-Rekorder (backend/avatartest.js). Mock-VRChat = UDP-Empfänger, der Werte per OSC zurückmeldet (außer bei „stummen“ Parametern).
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const U = require('../backend/util');
const { oscEncode, oscDecode } = require('../backend/gamelog');

const A = 'avtr_' + 'd'.repeat(8) + '-1111-2222-3333-444444444444';

async function setup(opts = {}) {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-atest-')) } });
    const o = app.game.osc;
    o.stopListen();
    const vr = dgram.createSocket('udp4'), got = [], silent = new Set(opts.silent || []);
    vr.on('message', m => {
        for (const [a, args] of oscDecode(m)) {
            got.push([a.replace('/avatar/parameters/', ''), args[0]]);
            const k = a.replace('/avatar/parameters/', '');
            if (!silent.has(k) && a.startsWith('/avatar/parameters/')) { o.receive(m); }   // „VRChat“ meldet den Wert (mit Typ) zurück
        }
    });
    await new Promise(r => vr.bind(0, '127.0.0.1', r));
    o.configure('127.0.0.1', vr.address().port);
    o.lastPacket = Date.now();
    app.params.list = () => ({ current: A, avatar: { id: A, name: 'Fuchs' }, live: true, params: opts.params });
    app.params.current = () => ({ id: A, name: 'Fuchs', src: 'osc' });
    o.params = {}; for (const p of opts.params) if (p.value !== null) o.params[p.name] = p.value;
    return { app, o, vr, got, close: () => { vr.close(); } };
}
const until = async (f, ms = 3000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await U.sleep(10); assert.ok(f(), 'Zeitüberschreitung ' + f.toString().slice(0, 80)); };

module.exports = test => {
    const PARAMS = () => [
        { name: 'Mood', type: 'bool', input: true, value: false }, { name: 'Outfit', type: 'int', input: true, value: 1 }, { name: 'Hue', type: 'float', input: true, value: 0.5 },
        { name: 'Dead', type: 'bool', input: true, value: false }, { name: 'Viseme', type: 'int', input: true, value: 0, builtin: true }, { name: 'OGB/Enabled', type: 'bool', input: true, value: true },
        { name: 'NurAusgabe', type: 'float', input: false, value: 0 }];

    test('9.3: Test-Bank – Parameter durchspielen, Rücklesen findet stumme Parameter, VRChat-eigene und 18+ bleiben unberührt, Ausgangswerte kommen zurück', async () => {
        const t = await setup({ params: PARAMS(), silent: ['Dead'] });
        try {
            const { app, got } = t;
            app.avatartest.sleep = () => U.sleep(30);
            let st = await app.post({ act: 'atest_status' }, {});
            assert.strictEqual(st.run, null); assert.strictEqual(st.candidates, 4);   // Mood, Outfit, Hue, Dead
            st = await app.post({ act: 'atest_start' }, {});
            assert.strictEqual(st.run.status, 'running'); assert.ok(st.run.total >= 10);
            await assert.rejects(app.post({ act: 'atest_start' }, {}), /läuft schon/);
            await until(() => app.avatartest.run.status === 'done');
            st = await app.post({ act: 'atest_status' }, {});
            const names = st.run.results.map(r => r.name).sort();
            assert.deepStrictEqual(names, ['Dead', 'Hue', 'Mood', 'Outfit']);
            assert.strictEqual(st.run.results.find(r => r.name === 'Dead').state, 'silent');
            assert.ok(['Mood', 'Outfit', 'Hue'].every(n => st.run.results.find(r => r.name === n).state === 'ok'));
            assert.strictEqual(st.run.silent, 1); assert.strictEqual(st.run.done, st.run.total);
            assert.ok(!got.some(x => x[0] === 'Viseme' || x[0] === 'OGB/Enabled' || x[0] === 'NurAusgabe'), 'eigene/18+/Ausgabe-Parameter nicht angefasst');
            // Float-Sweep 0 → 1 und Ausgangswerte am Ende
            const hue = got.filter(x => x[0] === 'Hue').map(x => x[1]);
            assert.deepStrictEqual(hue.slice(0, 5).map(x => Math.round(x * 100) / 100), [0, 0.25, 0.5, 0.75, 1]);
            assert.strictEqual(st.run.restored, 4);
            const last = n => got.filter(x => x[0] === n).pop()[1];
            assert.strictEqual(last('Mood'), false); assert.strictEqual(last('Outfit'), 1); assert.strictEqual(last('Hue'), 0.5);
        } finally { t.close(); }
    });

    test('9.3: Test-Bank – Stopp wirkt sofort und stellt zurück, Panik stoppt, 18+ nur mit Freigabe und Auswahl, Presets werden mitgetestet', async () => {
        const t = await setup({ params: PARAMS(), silent: [] });
        try {
            const { app, got, o } = t;
            // Stopp
            app.avatartest.sleep = ms => U.sleep(40);
            await app.post({ act: 'atest_start' }, {});
            await until(() => app.avatartest.run.done >= 1);
            const r = await app.post({ act: 'atest_stop' }, {});
            await until(() => app.avatartest.run.status === 'stopped');
            const total = app.avatartest.run.total;
            assert.ok(app.avatartest.run.done < total, 'vorzeitig beendet');
            assert.strictEqual(app.avatartest.run.stopped_by, 'user');
            assert.ok(app.avatartest.run.restored >= 1, 'Ausgangswerte zurück');
            // Panik
            await app.post({ act: 'atest_start' }, {});
            await until(() => app.avatartest.run.done >= 1);
            await app.nsfw.panic().catch(() => {});
            await until(() => app.avatartest.run.status === 'stopped');
            assert.strictEqual(app.avatartest.run.stopped_by, 'panic');
            await until(() => o.params.Outfit === 1 && o.params.Mood === false && o.params.Dead === false);   // Rückmeldungen der Wiederherstellung abwarten
            // 18+: ohne Freigabe auch mit adult=1 nicht
            assert.ok(!app.avatartest.candidates(true).params.some(p => p.name === 'OGB/Enabled'));
            app.nsfwVisible = () => true;
            assert.ok(app.avatartest.candidates(true).params.some(p => p.name === 'OGB/Enabled'));
            assert.ok(!app.avatartest.candidates(false).params.some(p => p.name === 'OGB/Enabled'));
            app.nsfwVisible = () => false;
            // Presets
            app.presets.saveAll({ [A]: [{ id: 'p1', name: 'Party', at: 1, values: { Mood: { v: true, t: 'bool' }, Outfit: { v: 2, t: 'int' }, 'OGB/Enabled': { v: true, t: 'bool' } } }] });
            app.avatartest.sleep = () => U.sleep(1);
            await app.post({ act: 'atest_cfg', delay: 100, presets: '1', params: '' }, {});
            got.length = 0;
            await app.post({ act: 'atest_start' }, {});
            await until(() => app.avatartest.run.status === 'done');
            const rs = app.avatartest.run.results;
            assert.strictEqual(rs.length, 1); assert.strictEqual(rs[0].kind, 'preset'); assert.strictEqual(rs[0].state, 'ok');
            assert.ok(!got.some(x => x[0] === 'OGB/Enabled'));
            await until(() => o.params.Outfit === 1);   // Ausgangswert nach dem Preset wieder da
            // ohne OSC: Fehlermeldung
            o.lastPacket = 0;
            await assert.rejects(app.post({ act: 'atest_start' }, {}), /kein OSC/);
        } finally { t.close(); }
    });

    test('9.3: Ausdrucks-Rekorder – Momentaufnahme, Live-Aufnahme, Abspielen (einmal/Schleife/Stopp), nie 18+, Schnellknopf, Makro-Name', async () => {
        const t = await setup({ params: PARAMS().concat([{ name: 'EyeSmile', type: 'float', input: true, value: 0.2 }, { name: 'Blush', type: 'bool', input: true, value: false }]) });
        try {
            const { app, got, o } = t;
            const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
            let r = await post('expr_list');
            assert.ok(r.candidates.find(c => c.name === 'EyeSmile').suggest && !r.candidates.some(c => c.name === 'OGB/Enabled' || c.name === 'Viseme'));
            await assert.rejects(post('expr_snapshot', { name: 'X', params: '[]' }), /mindestens einen/);
            await assert.rejects(post('expr_snapshot', { name: 'X', params: JSON.stringify(['OGB/Enabled', 'Viseme']) }), /mindestens einen/);
            r = await post('expr_snapshot', { name: 'Lächeln', params: JSON.stringify(['EyeSmile', 'Blush', 'OGB/Enabled']) });
            assert.strictEqual(r.presets[0].n, 2); assert.ok(/gespeichert/.test(r.msg));
            // Live-Aufnahme
            await post('expr_rec_start', { name: 'Zwinkern', params: JSON.stringify(['EyeSmile', 'Blush']), seconds: 5 });
            await assert.rejects(post('expr_rec_start', { name: 'x', params: JSON.stringify(['Blush']) }), /läuft schon/);
            o.receive(oscEncode('/avatar/parameters/EyeSmile', 0.9));
            await U.sleep(60);
            o.receive(oscEncode('/avatar/parameters/Blush', true));
            o.receive(oscEncode('/avatar/parameters/Mood', true));            // nicht gewählt
            o.receive(oscEncode('/avatar/parameters/OGB/Enabled', true));      // 18+: nie
            await U.sleep(40);
            r = await post('expr_rec_stop');
            const rec = r.presets.find(p => p.name === 'Zwinkern');
            assert.ok(rec && rec.frames >= 4 && rec.dur > 0, JSON.stringify(rec));
            const stored = app.exprec.all()[A].find(p => p.name === 'Zwinkern');
            assert.ok(stored.frames.every(f => ['EyeSmile', 'Blush'].includes(f[1])));
            // Abspielen einmal (mit Timing)
            got.length = 0;
            const t0 = Date.now(), pr = await app.exprec.play('Zwinkern');
            await pr.done;
            assert.ok(Date.now() - t0 >= 50, 'Timing eingehalten');
            await until(() => got.some(x => x[0] === 'EyeSmile') && got.some(x => x[0] === 'Blush' && x[1] === true));
            assert.strictEqual(app.exprec.playing, null);
            // Schleife und Stopp
            got.length = 0;
            await post('expr_play', { name: 'Zwinkern', loop: '1', gap: '0' });
            assert.ok((await post('expr_list')).playing.loop);
            await until(() => got.filter(x => x[0] === 'Blush').length >= 2, 4000);
            await post('expr_stop');
            const n = got.length; await U.sleep(300); assert.strictEqual(got.length, n, 'nach Stopp kommt nichts mehr');
            // Panik beendet Wiedergabe
            await post('expr_play', { name: 'Zwinkern', loop: '1' });
            await app.nsfw.panic().catch(() => {});
            assert.strictEqual(app.exprec.playing, null);
            // Schnellknopf (Art expr) und Makro „preset Name“
            r = await post('expr_quick', { id: stored.id, label: 'Zwinkern' });
            const q = r.presets.find(x => x.kind === 'expr'); assert.ok(q && q.payload.name === 'Zwinkern');
            got.length = 0;
            await post('client_osc', { kind: 'expr', name: 'Lächeln' });
            await until(() => got.some(x => x[0] === 'EyeSmile'));
            got.length = 0;
            await app.macros.run('preset Lächeln');
            await until(() => got.some(x => x[0] === 'Blush'));
            await assert.rejects(post('expr_play', { name: 'Gibtsnicht' }), /gibt es für diesen Avatar nicht/);
            r = await post('expr_loop', { id: stored.id, on: '1' }); assert.ok(r.presets.find(p => p.id === stored.id).loop);
            r = await post('expr_rename', { id: stored.id, name: 'Wink' }); assert.ok(r.presets.some(p => p.name === 'Wink'));
            r = await post('expr_delete', { id: stored.id }); assert.ok(!r.presets.some(p => p.name === 'Wink'));
        } finally { t.close(); }
    });
};

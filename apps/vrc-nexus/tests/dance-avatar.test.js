'use strict';
/* 9.5.1 💃 Tanz-Studio – Modus „Avatar-Tanz (ganzer Körper)“ (backend/dance.js): Start setzt /avatar/parameters/NexusDance
 * auf die Tanz-Nummer (Versatz, ohne SteamVR), Stopp/Panik/Spielzeug-Stopp/Handmenü/Pause/Ende senden sofort 0.
 * Nur Attrappen (Uhr, Taktgeber, OSC-Sender). Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const D = require('../backend/dance');
const { oscEncode, oscDecode } = require('../backend/gamelog');

function rig(cfg, opts = {}) {
    const clk = { t: 5000, timers: [], seq: 0 };
    clk.now = () => clk.t;
    clk.setTimer = (fn, ms) => { const h = { fn, due: clk.t + Math.max(0, ms), id: ++clk.seq }; clk.timers.push(h); return h; };
    clk.clearTimer = h => { clk.timers = clk.timers.filter(x => x !== h); };
    clk.run = until => { for (let g = 0; g < 100000; g++) { clk.timers.sort((a, b) => a.due - b.due || a.id - b.id); const h = clk.timers[0]; if (!h || h.due > until) break; clk.timers.shift(); clk.t = Math.max(clk.t, h.due); h.fn(); } clk.t = Math.max(clk.t, until); };
    const sent = [];
    const app = { db: { s: {}, setting(k, d) { return this.s[k] === undefined ? d : this.s[k]; }, setSetting(k, v) { this.s[k] = v; } } };
    const sampler = opts.duration ? { duration: opts.duration, fps: 30, boneNames: ['センター'], bonesAt: () => new Map(), morphsAt: () => new Map(), cameraAt: () => null } : undefined;
    const d = new D.Dance(app, { now: clk.now, setTimer: clk.setTimer, clearTimer: clk.clearTimer, vrActive: () => false, sampler,
        send: (addr, ...args) => { oscDecode(oscEncode(addr, ...args)); sent.push([addr, args, clk.t]); return Promise.resolve(); } });
    if (cfg) d.saveCfg(cfg);
    return { d, clk, sent, app };
}
const av = sent => sent.filter(s => s[0] === D.AVATAR_PARAM).map(s => s[1][0]);

module.exports = test => {
    test('9.5.1 Tanz: Avatar-Tanz – Start sendet NexusDance = Nummer (ohne VR, ohne Datei), Stopp sendet sofort 0', async () => {
        const { d, sent, clk } = rig({ mode: 'avatar', avatar_index: 3 });
        assert.strictEqual(d.cfg().mode, 'avatar');
        const s = await d.handle('dance_play');
        assert.strictEqual(s.playing, true); assert.deepStrictEqual(av(sent), [3], 'Nummer gesendet');
        assert.ok(Number.isInteger(sent[0][1][0]), 'als Int');
        assert.ok(!sent.some(x => x[0].startsWith('/tracking/')), 'keine Tracker');
        assert.strictEqual(s.avatar.sent, 3); assert.ok(s.hints.some(h => /Nexus-Tanz-Ebene/.test(h)));
        clk.run(clk.t + 5000);
        assert.ok(!sent.some(x => x[0].startsWith('/tracking/')), 'auch später keine Tracker');
        const st = await d.handle('dance_stop');
        assert.strictEqual(st.playing, false); assert.deepStrictEqual(av(sent), [3, 0]);
        assert.ok(!sent.some(x => x[0].startsWith('/tracking/')), 'Stopp schickt im Avatar-Modus keine Tracker-Ruhelage');
        // Modus Tracker bleibt wie bisher (braucht VR)
        const t = rig({ mode: 'trackers' });
        await assert.rejects(t.d.handle('dance_play'), /Tanz-Datei|SteamVR/);
        assert.deepStrictEqual(av(t.sent), []);
        assert.strictEqual(D.cleanCfg({ mode: 'quatsch' }).mode, 'trackers');
        assert.strictEqual(D.cleanCfg({ avatar_index: '999' }).avatar_index, 255);
        assert.strictEqual(D.cleanCfg({ avatar_index: '0' }).avatar_index, 1);
        assert.strictEqual(D.cleanCfg({ avatar_offset_ms: '-5000' }).avatar_offset_ms, -1000);
    });
    test('9.5.1 Tanz: Avatar-Tanz – Versatz, Panik/Spielzeug-Stopp/Handmenü/Pause/Ende senden 0', async () => {
        // Versatz > 0: Parameter erst nach der Zeit; Stopp vorher → nie die Nummer, nur 0
        let r = rig({ mode: 'avatar', avatar_index: 2, avatar_offset_ms: 300 });
        await r.d.handle('dance_play');
        assert.deepStrictEqual(av(r.sent), []);
        r.clk.run(r.clk.t + 299); assert.deepStrictEqual(av(r.sent), []);
        r.clk.run(r.clk.t + 2); assert.deepStrictEqual(av(r.sent), [2]);
        r = rig({ mode: 'avatar', avatar_index: 2, avatar_offset_ms: 300 });
        await r.d.handle('dance_play'); r.d.stop('panic'); r.clk.run(r.clk.t + 1000);
        assert.deepStrictEqual(av(r.sent), [0], 'verzögerter Start nach Panik verworfen');
        // Versatz < 0: Oberfläche startet die Musik später
        r = rig({ mode: 'avatar', avatar_offset_ms: -250 });
        assert.strictEqual((await r.d.handle('dance_state')).avatar.music_delay_ms, 250);
        for (const why of ['panic', 'toys', 'handmenu', 'quit']) {
            const x = rig({ mode: 'avatar', avatar_index: 4 });
            await x.d.handle('dance_play');
            assert.strictEqual(x.d.stop(why), true, why);
            assert.deepStrictEqual(av(x.sent), [4, 0], why);
        }
        // Panik im Leerlauf mit gewähltem Avatar-Modus: trotzdem 0 (nie etwas offen lassen)
        const idle = rig({ mode: 'avatar' }); idle.d.stop('panic'); assert.deepStrictEqual(av(idle.sent), [0]);
        // Pause = Stopp
        const p = rig({ mode: 'avatar', avatar_index: 5 });
        await p.d.handle('dance_play'); const ps = await p.d.handle('dance_pause');
        assert.strictEqual(ps.playing, false); assert.deepStrictEqual(av(p.sent), [5, 0]);
        // Ende der Datei → 0
        const e = rig({ mode: 'avatar', avatar_index: 1 }, { duration: 2 });
        await e.d.handle('dance_play'); e.clk.run(e.clk.t + 2500);
        assert.strictEqual(e.d.mode, 'idle'); assert.deepStrictEqual(av(e.sent), [1, 0]);
        // Modus wechseln während des Tanzes → Stopp mit 0
        const m = rig({ mode: 'avatar', avatar_index: 7 });
        await m.d.handle('dance_play'); await m.d.handle('dance_cfg', { mode: 'trackers' });
        assert.strictEqual(m.d.mode, 'idle'); assert.deepStrictEqual(av(m.sent), [7, 0]);
        // Tracker-Modus ohne Avatar-Start: Panik sendet kein NexusDance
        const t = rig({ mode: 'trackers' }); t.d.stop('panic'); assert.deepStrictEqual(av(t.sent), []);
    });
};

'use strict';
/* 9.5.1 💃 Tanz-Studio (backend/dance.js): Skelett, Vorwärts-Kinematik, Bein-IK, Spiegeln/Drehen, OSC-Tracker-Format,
 * Taktgeber, Stopp/Panik. Nur Attrappen (Uhr, Taktgeber, OSC-Sender, SteamVR-Status, Sampler) – kein VRChat, kein Konto.
 * Mit der Tanz-Datei der Besitzerin (nur wenn vorhanden, wird nie eingecheckt): ganzer Tanz mit 60 Hz – Füße nicht unter
 * dem Boden, keine Sprünge > 15 cm. Pfad über NEXUS_DANCE_VMD oder den Upload-Ordner der Sitzung. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const D = require('../backend/dance');
const { oscEncode, oscDecode } = require('../backend/gamelog');
const { openDatabase } = require('../backend/db');

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || '') + ' erwartet ' + b + ' ± ' + eps + ', ist ' + a);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const I = n => D.SKEL.idx.get(n);
const OWNER_VMD = process.env.NEXUS_DANCE_VMD || '/root/.claude/uploads/ef5f5ac9-9da6-5208-b3b0-11de163803d4/620ae2e4-motion.vmd';

/** Attrappe: Uhr + Taktgeber, die man von Hand vorspult */
function fakeClock(start = 1000000) {
    const c = { t: start, timers: [], seq: 0 };
    c.now = () => c.t;
    c.setTimer = (fn, ms) => { const h = { fn, due: c.t + Math.max(0, ms), id: ++c.seq }; c.timers.push(h); return h; };
    c.clearTimer = h => { c.timers = c.timers.filter(x => x !== h); };
    /** bis Zeitpunkt t laufen lassen; late = jeder Taktgeber kommt so viele ms zu spät */
    c.run = (until, late = 0) => {
        for (let guard = 0; guard < 100000; guard++) {
            c.timers.sort((a, b) => a.due - b.due || a.id - b.id);
            const h = c.timers[0];
            if (!h || h.due + late > until) break;
            c.timers.shift(); c.t = Math.max(c.t, h.due + late); h.fn();
        }
        c.t = Math.max(c.t, until);
    };
    return c;
}
/** Attrappe: Sampler mit fester Pose-Funktion */
const sampler = (fn, duration = 10) => ({ duration, fps: 30, boneNames: ['センター', '左足ＩＫ', '右足ＩＫ'], bonesAt: t => new Map(Object.entries(fn(t) || {})), morphsAt: () => new Map(), cameraAt: () => null });
function rig(opts = {}) {
    const clk = fakeClock(), sent = [];
    const vr = { on: opts.vr !== false };
    const app = opts.app || { db: { s: {}, setting(k, d) { return this.s[k] === undefined ? d : this.s[k]; }, setSetting(k, v) { this.s[k] = v; } } };
    const d = new D.Dance(app, { now: clk.now, setTimer: clk.setTimer, clearTimer: clk.clearTimer, send: (addr, ...args) => { sent.push([addr, args, clk.t]); return Promise.resolve(); },
        vrActive: () => vr.on, sampler: opts.sampler || sampler(t => ({ センター: { pos: [0, 0, Math.sin(t) * 2], rot: [0, 0, 0, 1] } })) });
    if (opts.cfg) d.saveCfg(opts.cfg);
    return { d, clk, sent, vr, app };
}

module.exports = test => {
    test('9.5.1 Tanz: Ruhelage-Skelett – Gelenkhöhen als Anteil der Körpergröße, Seiten und Blickrichtung (Unity-Achsen)', () => {
        for (const h of [150, 170, 190]) {
            const H = h / 100, J = D.jointsOf(D.solvePose(new Map()), D.calib(D.cleanCfg({ height_cm: h })));
            near(J.hips.p[1] / H, 0.53, 0.015, 'Hüfte');
            near(J.l_knee.p[1] / H, 0.285, 0.015, 'Knie');
            near(J.l_ankle.p[1] / H, 0.045, 0.015, 'Knöchel');
            near(J.l_shoulder.p[1] / H, 0.80, 0.02, 'Schulter');
            near(J.chest.p[1] / H, 0.73, 0.03, 'Brust');
            near(J.head.p[1] / H, 0.93, 0.03, 'Kopf-Mitte');
            near(J.l_toe.p[1], 0, 1e-3, 'Zehen auf dem Boden');
            assert.ok(J.l_shoulder.p[0] < 0 && J.r_shoulder.p[0] > 0, 'links = −X in Unity');
            assert.ok(J.l_toe.p[2] > J.l_ankle.p[2] + 0.05, 'Zehen zeigen nach vorne (+Z)');
            assert.ok(J.l_wrist.p[1] < J.l_shoulder.p[1], 'A-Haltung: Hände unter den Schultern');
            near(J.hips.p[1], 0.53 * H, 0.015 * H);
        }
        assert.strictEqual(D.cleanCfg({ height_cm: 999 }).height_cm, 230); assert.strictEqual(D.cleanCfg({ height_cm: 'x' }).height_cm, 170);
    });

    test('9.5.1 Tanz: Bein-IK – erreichbare Ziele werden getroffen, Knie beugt nach vorne, unerreichbare werden geklemmt', () => {
        // Fuß 3 Einheiten hoch und 2 nach vorne (MMD vorne = −Z)
        let G = D.solvePose(new Map([['左足ＩＫ', { pos: [0, 3, -2], rot: [0, 0, 0, 1] }]]));
        const T = D.fk(new Map([['左足ＩＫ', { pos: [0, 3, -2], rot: [0, 0, 0, 1] }]])).P[I('左足ＩＫ')];
        assert.ok(dist(G.P[I('左足首')], T) < 1e-3, 'Knöchel auf dem Ziel');
        assert.ok(G.ik['左'].reached && G.ik['左'].iterations <= 8);
        const hip = G.P[I('左足')], knee = G.P[I('左ひざ')], ank = G.P[I('左足首')];
        const mid = [(hip[0] + ank[0]) / 2, (hip[1] + ank[1]) / 2, (hip[2] + ank[2]) / 2];
        assert.ok(knee[2] < mid[2] - 0.5, 'Knie liegt vor der Linie Hüfte–Knöchel (vorne = −Z)');
        assert.ok(G.ik['左'].knee <= D.KNEE_MAX && G.ik['左'].knee >= D.KNEE_MIN);
        near(dist(hip, knee), dist(D.SKEL.bones[I('左足')].pos, D.SKEL.bones[I('左ひざ')].pos), 1e-6, 'Oberschenkel-Länge bleibt');
        // rechte Seite unberührt in Ruhe
        assert.ok(dist(G.P[I('右足首')], D.SKEL.bones[I('右足首')].pos) < 0.01);
        // unerreichbar: Ziel 6 Einheiten unter dem Boden → gestreckt (Knie-Grenze) in Zielrichtung
        G = D.solvePose(new Map([['右足ＩＫ', { pos: [0, -6, 0], rot: [0, 0, 0, 1] }]]));
        const Tu = D.fk(new Map([['右足ＩＫ', { pos: [0, -6, 0], rot: [0, 0, 0, 1] }]])).P[I('右足ＩＫ')];
        const h2 = G.P[I('右足')], a2 = G.P[I('右足首')];
        near(G.ik['右'].knee, D.KNEE_MAX, 1e-9, 'Knie an der Streck-Grenze');
        assert.ok(!G.ik['右'].reached);
        const dir = [Tu[0] - h2[0], Tu[1] - h2[1], Tu[2] - h2[2]], dl = Math.hypot(...dir), ad = [a2[0] - h2[0], a2[1] - h2[1], a2[2] - h2[2]];
        near((dir[0] * ad[0] + dir[1] * ad[1] + dir[2] * ad[2]) / (dl * Math.hypot(...ad)), 1, 1e-6, 'Bein zeigt zum Ziel');
        // Ziel genau auf der Hüfte (Hocke, ganz gefaltet): bleibt endlich, Knie nicht unter dem Boden, kein Fehler
        G = D.solvePose(new Map([['センター', { pos: [0, -8.6, 0], rot: [0, 0, 0, 1] }], ['左足ＩＫ', { pos: [0, 1.4, -0.15], rot: [0, 0, 0, 1] }]]));
        assert.ok(G.P[I('左ひざ')].every(Number.isFinite) && G.P[I('左ひざ')][1] > 0, 'Knie über dem Boden');
        // つま先ＩＫ: Zehen zeigen zum Ziel
        G = D.solvePose(new Map([['左つま先ＩＫ', { pos: [0, 1, 0], rot: [0, 0, 0, 1] }]]));
        const toeT = D.fk(new Map([['左つま先ＩＫ', { pos: [0, 1, 0], rot: [0, 0, 0, 1] }]])).P[I('左つま先ＩＫ')];
        const ta = G.P[I('左足首')], tt = G.P[I('左つま先')], v1 = [tt[0] - ta[0], tt[1] - ta[1], tt[2] - ta[2]], v2 = [toeT[0] - ta[0], toeT[1] - ta[1], toeT[2] - ta[2]];
        near((v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (Math.hypot(...v1) * Math.hypot(...v2)), 1, 1e-6, 'Zehen-Richtung');
    });

    test('9.5.1 Tanz: Euler Z-X-Y wie Unity/VRChat, Drehung (Yaw), Spiegeln, Kalibrierung', () => {
        for (const e of [[30, 45, 60], [-10, 170, -20], [80, -90, 5], [0, 0, 0]]) {
            const back = D.eulerZXY(D.quatFromEulerZXY(...e));
            const q1 = D.quatFromEulerZXY(...e), q2 = D.quatFromEulerZXY(...back);
            assert.ok(D.qangle(q1, q2) < 1e-6, 'Hin und zurück: ' + e + ' → ' + back);
        }
        assert.deepStrictEqual(D.eulerZXY(D.quatFromEulerZXY(10, 20, 30)).map(x => Math.round(x * 1e6) / 1e6), [10, 20, 30]);
        // Reihenfolge: erst Z, dann X, dann Y (Weltachsen) – Vorwärtsvektor nur durch Y gedreht
        const f = D.qrot(D.quatFromEulerZXY(0, 90, 0), [0, 0, 1]); near(f[0], 1, 1e-9); near(f[2], 0, 1e-9);
        const up = D.qrot(D.quatFromEulerZXY(0, 0, 90), [0, 1, 0]); near(up[0], -1, 1e-9, 'Z dreht +Y nach −X');
        // Yaw 90°: vorne (+Z) wird +X, Position und Drehung zusammen
        const base = D.jointsOf(D.solvePose(new Map()), D.calib(D.cleanCfg({})));
        const J = D.jointsOf(D.solvePose(new Map()), D.calib(D.cleanCfg({ yaw_deg: 90, offset_x: 1, offset_z: -2, floor_y: 0.1 })));
        near(J.l_toe.p[0] - J.l_ankle.p[0], base.l_toe.p[2] - base.l_ankle.p[2], 1e-9, 'Zehen zeigen jetzt nach +X');
        near(J.hips.p[0], 1, 1e-9); near(J.hips.p[2], -2, 1e-9); near(J.hips.p[1], base.hips.p[1] + 0.1, 1e-9, 'Boden versetzt');
        near(D.eulerZXY(J.hips.q)[1], 90, 1e-6, 'Tracker-Drehung enthält den Yaw');
        assert.strictEqual(D.cleanCfg({ yaw_deg: 270 }).yaw_deg, -90);
        // Spiegeln: linker Ellbogen der gespiegelten Pose = Spiegelbild des rechten der Original-Pose
        const pose = new Map([['右腕', { pos: [0, 0, 0], rot: D.qnorm([0.1, 0.3, -0.4, 0.85]) }], ['右ひじ', { pos: [0, 0, 0], rot: D.qnorm([0.2, -0.5, 0.1, 0.8]) }], ['センター', { pos: [1.5, -1, 2], rot: [0, 0, 0, 1] }]]);
        const C = D.calib(D.cleanCfg({})), A = D.jointsOf(D.solvePose(pose), C), M = D.jointsOf(D.solvePose(D.mirrorPose(pose)), C);
        for (const [l, r] of [['l_elbow', 'r_elbow'], ['l_wrist', 'r_wrist'], ['hips', 'hips'], ['l_foot', 'r_foot']]) {
            near(M[l].p[0], -A[r].p[0], 1e-9, l + ' x'); near(M[l].p[1], A[r].p[1], 1e-9, l + ' y'); near(M[l].p[2], A[r].p[2], 1e-9, l + ' z');
        }
        assert.strictEqual(D.swapLR('左足ＩＫ'), '右足ＩＫ');
    });

    test('9.5.1 Tanz: OSC-Format und Reihenfolge, Taktgeber regelt nach (kein Aufholen), Einblenden aus der Kalibrier-Haltung', () => {
        const { d, clk, sent } = rig({ cfg: { rate_hz: 60, trackers: ['hips', 'l_foot', 'r_foot'] } });
        d.play();
        const first = sent.slice();
        assert.deepStrictEqual(first.map(m => m[0]), ['/tracking/trackers/1/position', '/tracking/trackers/1/rotation', '/tracking/trackers/2/position', '/tracking/trackers/2/rotation', '/tracking/trackers/3/position', '/tracking/trackers/3/rotation']);
        for (const [addr, args] of first) {
            assert.strictEqual(args.length, 3);
            const [dec] = oscDecode(oscEncode(addr, ...args));
            assert.strictEqual(String(dec.tags), 'fff', 'immer Float (auch bei ganzen Zahlen)');
        }
        // erstes Bild = Ruhe-Haltung (Einblenden beginnt dort)
        const rest = d.restJoints(['hips']);
        near(first[0][1][1].float, rest.hips.p[1], 1e-6);
        // 1 s bei 60 Hz → ~60 Bilder
        sent.length = 0; clk.run(clk.t + 1000);
        const ticks = sent.length / 6; assert.ok(ticks >= 59 && ticks <= 61, 'Bilder in 1 s: ' + ticks);
        // nach dem Einblenden folgt die Bewegung (z = sin(t)·2 MMD-Einheiten → in Unity −z·s)
        clk.run(clk.t + 500); sent.length = 0; clk.run(clk.t + 17);
        const t = d.curT, s = 1.7 / D.MODEL_H, hz = sent.find(m => m[0] === '/tracking/trackers/1/position')[1][2].float;
        near(hz, -Math.sin(t) * 2 * s, 0.01, 'Hüfte folgt der Bewegung');
        // Taktgeber kommt jedes Mal 40 ms zu spät → kein Schub, Rate bleibt ≤ Soll
        sent.length = 0; clk.run(clk.t + 1000, 40);
        assert.ok(sent.length / 6 <= 61, 'kein Nachholen: ' + sent.length / 6);
        // ein Sprung der Uhr um 500 ms → genau EIN Bild, dann normal weiter
        sent.length = 0; clk.t += 500; clk.run(clk.t); clk.run(clk.t + 1);
        assert.ok(sent.length / 6 <= 2, 'nach Hänger nur ein Bild: ' + sent.length / 6);
        // Senderate 30 Hz
        d.saveCfg({ rate_hz: 30 }); sent.length = 0; clk.run(clk.t + 1000);
        assert.ok(Math.abs(sent.length / 6 - 30) <= 1, '30 Hz: ' + sent.length / 6);
        assert.strictEqual(D.cleanCfg({ rate_hz: 500 }).rate_hz, 90); assert.strictEqual(D.cleanCfg({ rate_hz: 1 }).rate_hz, 30);
        d.stop();
    });

    test('9.5.1 Tanz: Stopp sendet danach nichts mehr, Loslassen in die Ruhe-Haltung, Pause hält, VR weg → Stopp', () => {
        const { d, clk, sent, vr } = rig({ cfg: { trackers: ['hips'] } });
        d.play(); clk.run(clk.t + 300);
        sent.length = 0;
        assert.strictEqual(d.stop('stop'), true);
        assert.strictEqual(clk.timers.length, 0, 'Taktgeber sofort weg (synchron)');
        assert.strictEqual(sent.length, 2, 'genau eine Loslass-Nachricht je Tracker (Position + Drehung)');
        near(sent[0][1][1].float, d.restJoints(['hips']).hips.p[1], 1e-9, 'loslassen = Ruhe-Haltung');
        sent.length = 0; clk.run(clk.t + 5000);
        assert.strictEqual(sent.length, 0, 'nach Stopp keine Nachrichten');
        assert.strictEqual(d.stop('stop'), false, 'zweiter Stopp: nichts zu tun, nichts gesendet'); assert.strictEqual(sent.length, 0);
        // Pause: Zeit steht, gesendet wird weiter (Haltung bleibt)
        d.play(); clk.run(clk.t + 1500); d.pause(); const tp = d.state().t; sent.length = 0; clk.run(clk.t + 1000);
        assert.ok(sent.length > 0); near(d.state().t, tp, 1e-9, 'Pause hält die Zeit');
        d.play(); clk.run(clk.t + 500); assert.ok(d.state().t > tp + 0.4, 'weiter nach Pause');
        // SteamVR geht aus → Stopp innerhalb von ~1 s, danach nichts mehr
        vr.on = false; clk.run(clk.t + 1100);
        assert.strictEqual(d.mode, 'idle'); assert.match(d.state().last_stop, /SteamVR/);
        sent.length = 0; clk.run(clk.t + 2000); assert.strictEqual(sent.length, 0);
        // ohne VR: Start verweigert mit Hinweis, Vorschau geht
        assert.throws(() => d.play(), /SteamVR/);
        const p = d.preview(1); assert.ok(Array.isArray(p.joints.hips) && p.joints.hips.length === 3 && p.joints.l_toe && p.joints.r_wrist);
        assert.strictEqual(sent.length, 0, 'Vorschau sendet nichts');
        assert.deepStrictEqual(d.state().vr, { running: false });
    });

    test('9.5.1 Tanz: Begrenzer verteilt Einzelbild-Sprünge, echte Bewegung bleibt; Schleife/A–B, Tempo, Ende mit Ausblenden', () => {
        // Sprung: センター springt bei t = 2 s um 20 Einheiten (1,7 m) zur Seite
        const { d, clk, sent } = rig({ cfg: { trackers: ['hips'], rate_hz: 60 }, sampler: sampler(t => ({ センター: { pos: [t < 2 ? 0 : 20, 0, 0], rot: [0, 0, 0, 1] } }), 10) });
        d.play(); clk.run(clk.t + 1900); sent.length = 0; clk.run(clk.t + 600);
        const xs = sent.filter(m => m[0].endsWith('/position')).map(m => m[1][0].float);
        let mx = 0; for (let i = 1; i < xs.length; i++) mx = Math.max(mx, Math.abs(xs[i] - xs[i - 1]));
        assert.ok(mx <= 7 / 60 + 1e-6, 'Schritt ≤ 7 m/s · dt: ' + mx);
        assert.ok(d.stats.limited > 0); d.stop();
        // echte Bewegung (1 m/s) wird nicht verändert
        const r2 = rig({ cfg: { trackers: ['hips'] }, sampler: sampler(t => ({ センター: { pos: [t * (1 / (1.7 / D.MODEL_H)), 0, 0], rot: [0, 0, 0, 1] } }), 20) });
        r2.d.play(); r2.clk.run(r2.clk.t + 3000); assert.strictEqual(r2.d.stats.limited, 0, 'nichts begrenzt'); r2.d.stop();
        // A–B-Schleife
        const r3 = rig({ cfg: { loop: '1', a: 2, b: 4, tempo: 100 } });
        r3.d.play(); assert.strictEqual(r3.d.state().t, 2, 'Start bei A');
        r3.clk.run(r3.clk.t + 2500); const t3 = r3.d.state().t; assert.ok(t3 >= 2 && t3 < 4, 'in A–B geblieben: ' + t3); assert.ok(r3.d.stats.wraps >= 1);
        r3.d.stop();
        // Tempo 50 %: in 2 s nur 1 s Bewegung; Faktor ≤ 3 wird als Faktor gelesen
        const r4 = rig({ cfg: { tempo: 50 } }); r4.d.play(); r4.clk.run(r4.clk.t + 2000); near(r4.d.state().t, 1, 0.03); r4.d.stop();
        assert.strictEqual(D.cleanCfg({ tempo: 1.25 }).tempo, 125); assert.strictEqual(D.cleanCfg({ tempo: 300 }).tempo, 150); assert.strictEqual(D.cleanCfg({ tempo: 10 }).tempo, 50);
        // Ende ohne Schleife: 1 s ausblenden zurück zur Ruhe-Haltung, dann Stopp
        const r5 = rig({ cfg: { trackers: ['hips'] }, sampler: sampler(() => ({ センター: { pos: [0, 0, -3], rot: [0, 0, 0, 1] } }), 2) });
        r5.d.play(); r5.clk.run(r5.clk.t + 2100); assert.strictEqual(r5.d.mode, 'fadeout');
        r5.clk.run(r5.clk.t + 1200); assert.strictEqual(r5.d.mode, 'idle'); assert.match(r5.d.state().last_stop, /Ende/);
        r5.sent.length = 0; r5.clk.run(r5.clk.t + 1000); assert.strictEqual(r5.sent.length, 0);
    });

    test('9.5.1 Tanz: Musik-Uhr ist Taktgeber (Hochrechnen zwischen den Meldungen), Sampler-Einspritzung, Einstellungen', async () => {
        const { d, clk } = rig({});
        await d.handle('dance_play', {});
        await d.handle('dance_clock', { t: 5, playing: '1', rate: 1 });
        clk.run(clk.t + 50); near(d.state().t, 5.05, 0.02, 'hochgerechnet');
        await d.handle('dance_clock', { t: 5.1, playing: '', rate: 1 });
        clk.run(clk.t + 300); near(d.state().t, 5.1, 0.02, 'Musik pausiert → Bewegung steht');
        assert.strictEqual(d.state().clock, 'music');
        await d.handle('dance_seek', { t: 8 }); clk.run(clk.t + 20); near(d.state().t, 8, 0.02);
        // eingespritzter Sampler wird benutzt
        const seen = []; const r = rig({ sampler: Object.assign(sampler(() => ({})), { bonesAt: t => { seen.push(t); return new Map(); } }) });
        r.d.preview(3.5); assert.ok(seen.includes(3.5));
        // Einstellungen: Prüfung, Speichern, Liste der Tracker
        const st = await r.d.handle('dance_cfg', { height_cm: '182', mirror: '1', trackers: ['hips', 'quatsch', 'head', 'l_foot', 'hips'], a: '', b: '' });
        assert.deepStrictEqual(st.cfg.trackers, ['hips', 'l_foot'], 'nur erlaubte, ohne Doppelte, nie Kopf/Hände');
        assert.strictEqual(st.cfg.height_cm, 182); assert.strictEqual(st.cfg.mirror, true); assert.strictEqual(st.cfg.a, 0);
        assert.strictEqual(JSON.parse(r.app.db.s.dance_cfg).height_cm, 182, 'gespeichert');
        assert.deepStrictEqual((await r.d.handle('dance_cfg', { 'trackers[]': 'chest,r_knee' })).cfg.trackers, ['chest', 'r_knee']);
        assert.strictEqual(st.available, true); assert.ok('loaded' in st && 'hints' in st && 'osc' in st && typeof st.sending === 'number');
        await assert.rejects(r.d.handle('dance_quatsch', {}), /Unbekannte/);
        // ohne Datei: Start verweigert
        const r6 = rig({}); r6.d.sampler = null; assert.throws(() => r6.d.play(), /Tanz-Datei/);
        // Kalibrier-Haltung sendet Ruhe-Haltung, endet nach 2 Minuten von selbst
        const r7 = rig({ cfg: { trackers: ['hips'] } }); await r7.d.handle('dance_calibrate', {});
        assert.strictEqual(r7.d.mode, 'calib'); r7.clk.run(r7.clk.t + 121000); assert.strictEqual(r7.d.mode, 'idle');
    });

    test('9.5.1 Tanz: Panik, Spielzeug-Stopp, Handmenü und Handy-Version', async () => {
        const { NexusApp } = require('../backend/app');
        const dir = fs.mkdtempSync(require('path').join(os.tmpdir(), 'nexus-dance-'));
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: dir, restart: () => {} }, noTimers: true });
        assert.ok(app.dance, 'Tanz-Studio am PC vorhanden');
        const mk = () => { const r = rig({ app, cfg: { trackers: ['hips'] } }); app.dance = r.d; r.d.play(); r.clk.run(r.clk.t + 200); assert.strictEqual(r.d.mode, 'play'); return r; };
        let r = mk(); await app.nsfw.panic(); assert.strictEqual(r.d.mode, 'idle', 'Panik stoppt den Tanz'); assert.match(r.d.lastStop, /Panik/);
        r.sent.length = 0; r.clk.run(r.clk.t + 1000); assert.strictEqual(r.sent.length, 0);
        r = mk(); await app.toys.stopAll(); assert.strictEqual(r.d.mode, 'idle', 'Spielzeug-Stopp stoppt den Tanz');
        r = mk(); const m = await app.handmenu.run('stop', {}); assert.strictEqual(r.d.mode, 'idle', 'Handmenü-Stopp'); assert.ok(m.ok);
        r = mk(); await app.handmenu.run('panic', {}).catch(() => {}); assert.strictEqual(r.d.mode, 'idle', 'Handmenü-Panik');
        r = mk(); const st = await app.post({ act: 'dance_stop' }, {}); assert.strictEqual(r.d.mode, 'idle'); assert.match(st.msg, /gestoppt/);
        const P = require('../backend/profiles'); assert.ok(!P.NEVER_BLOCK || P.NEVER_BLOCK.test('dance_stop'));
        // Handy: freundliche Meldung, kein Tanz-Objekt
        const mob = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: dir }, mobile: true, noTimers: true });
        assert.strictEqual(mob.dance, null);
        await assert.rejects(mob.post({ act: 'dance_state' }, {}), /nur in der Windows-App/);
    });

    test('9.5.1 Tanz: Tanz-Datei der Besitzerin (falls vorhanden) – 60 Hz, Füße nicht unter dem Boden, keine Sprünge > 15 cm', async () => {
        let V; try { V = require('../backend/vmd'); } catch (e) { V = null; }
        if (!V || !fs.existsSync(OWNER_VMD)) { console.log('   (Tanz-Datei der Besitzerin nicht vorhanden – übersprungen)'); return; }
        const s = V.createSampler(V.parseVmd(fs.readFileSync(OWNER_VMD)));
        const C = D.calib(D.cleanCfg({ height_cm: 170 })), keys = D.TRACKABLE;
        let prev = null, rawJump = 0, rawAt = '', minFoot = Infinity, minAny = Infinity;
        for (let i = 0, n = Math.floor(s.duration * 60); i <= n; i++) {
            const f = D.jointsOf(D.solvePose(s.bonesAt(i / 60)), C, keys);
            minFoot = Math.min(minFoot, f.l_foot.p[1], f.r_foot.p[1]); for (const k of keys) minAny = Math.min(minAny, f[k].p[1]);
            if (prev) for (const k of keys) { const j = dist(f[k].p, prev[k].p); if (j > rawJump) { rawJump = j; rawAt = k + ' @ ' + (i / 60).toFixed(2) + ' s'; } }
            prev = f;
        }
        // derselbe Strom durch den echten Wiedergabe-Motor (60 Hz, Begrenzer, Bodenschutz)
        const r = rig({ cfg: { height_cm: 170, rate_hz: 60 }, sampler: s });
        r.d.play();
        const pos = new Map(); let outJump = 0, outMin = Infinity;
        const orig = r.d.sendFn;
        r.d.sendFn = (addr, ...a) => { if (addr.endsWith('/position')) { const p = a.map(x => x.float); const q = pos.get(addr); if (q) outJump = Math.max(outJump, dist(p, q)); pos.set(addr, p); outMin = Math.min(outMin, p[1]); } return orig(addr, ...a); };
        r.clk.run(r.clk.t + (s.duration + 2.5) * 1000);
        assert.strictEqual(r.d.mode, 'idle', 'nach dem Ende ausgeblendet und gestoppt');
        console.log('   Besitzerin-Tanz: ' + s.duration.toFixed(1) + ' s · Füße min ' + (minFoot * 100).toFixed(1) + ' cm · alle Tracker min ' + (minAny * 100).toFixed(1) + ' cm · größter Roh-Sprung '
            + (rawJump * 100).toFixed(1) + ' cm (' + rawAt + ') · gesendet: größter Sprung ' + (outJump * 100).toFixed(1) + ' cm, tiefster Punkt ' + (outMin * 100).toFixed(1) + ' cm');
        assert.ok(minFoot > -0.03, 'Fuß unter dem Boden: ' + minFoot);
        assert.ok(rawJump <= 0.15, 'Roh-Sprung ' + rawJump + ' bei ' + rawAt);
        assert.ok(outJump <= 0.15 && outMin >= -1e-9);
    });
};

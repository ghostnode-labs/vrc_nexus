'use strict';
/* 9.3 – 📸 Foto-Studio: reine Rechnung (renderer/js/nexus-photocore.js) und die Gegenstelle im Hauptprogramm (backend/photostudio.js)
 * mit Attrappen für OSC, Uhr und Foto-Ordner. Kein VRChat, kein echtes Konto. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const C = require('../renderer/js/nexus-photocore');
const { openDatabase } = require('../backend/db');

const near = (a, b, eps = 1e-3, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || '') + ' erwartet ' + b + ', ist ' + a);
/** kleines, gültiges PNG mit Text-, EXIF- und Zeit-Block */
function chunk(type, data) {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(C.crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
}
function png(extra) {
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 6;
    const raw = Buffer.from([0, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255]);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), ...(extra || []), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const GPS_PNG = () => png([chunk('tEXt', Buffer.from('GPS\0' + '52.52,13.40', 'latin1')), chunk('eXIf', Buffer.from('MM\0*GPSINFO')), chunk('tIME', Buffer.alloc(7, 1)),
    chunk('iTXt', Buffer.concat([Buffer.from('Description\0\0\0\0\0', 'latin1'), Buffer.from('{"world":{"name":"Geheim"}}')])), chunk('sRGB', Buffer.from([0]))]);
/** JPEG-Gerüst: SOI, APP0 JFIF, APP1 EXIF (GPS), APP2 ICC, APP2 MPF, APP13 IPTC, COM, DQT, SOS + Daten, EOI */
function jpeg() {
    const seg = (m, body) => { const b = Buffer.from(body, 'latin1'); const h = Buffer.from([0xff, m, (b.length + 2) >> 8, (b.length + 2) & 255]); return Buffer.concat([h, b]); };
    return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, 'JFIF\0\x01\x01'), seg(0xe1, 'Exif\0\0GPS 52.52N'), seg(0xe2, 'ICC_PROFILE\0\x01\x01data'), seg(0xe2, 'MPF\0thumb'),
        seg(0xed, 'Photoshop 3.0 IPTC Name'), seg(0xfe, 'Kommentar mit Name'), seg(0xee, 'Adobe\0'), seg(0xdb, '\0' + 'q'.repeat(64)), Buffer.from([0xff, 0xda, 0, 4, 1, 2, 0x11, 0x22, 0xff, 0x00, 0x33, 0xff, 0xd9])]);
}
const has = (buf, s) => Buffer.from(buf).includes(Buffer.from(s, 'latin1'));

module.exports = test => {
    // ---------------------------------------------------------------- Kamera-Fahrten
    test('9.3 Foto-Studio: Fahrt säubern (Sortierung, Grenzen, ungültige Punkte, gleiche Zeiten)', () => {
        const p = C.cleanPath({ name: ' Fahrt\n1 ', ease: 'quatsch', rate: 99, keys: [
            { t: 5, pose: '1 2 3 0 90 0', zoom: 999 }, { t: 0, pose: [0, 0, 0, 0, 0, 0], shot: '1' }, { t: 5, pose: [1, 1, 1, 0, 0, 0] }, { t: 2, pose: [1, 2] }, { t: 2, pose: 'a b c d e f' }, null] });
        assert.strictEqual(p.name, 'Fahrt1'); assert.strictEqual(p.ease, 'ease'); assert.strictEqual(p.rate, C.MAX_HZ);
        assert.deepStrictEqual(p.keys.map(k => k.t), [0, 5, 5.1], 'sortiert, doppelte Zeit auseinandergezogen, ungültige Posen raus');
        assert.strictEqual(p.keys[1].zoom, 150, 'Zoom auf VRChat-Grenze'); assert.strictEqual(p.keys[0].shot, true);
        assert.strictEqual(C.cleanPath({ keys: Array.from({ length: 99 }, (_, i) => ({ t: i, pose: [0, 0, 0, 0, 0, 0] })) }).keys.length, C.MAX_KEYS);
        assert.strictEqual(C.cleanPath({ keys: [{ t: 9999, pose: [0, 0, 0, 0, 0, 0] }] }).keys[0].t, 600);
        assert.strictEqual(C.cleanPose([0, 0, 0, 0, 540, -190])[4], 180); assert.strictEqual(C.cleanPose([0, 0, 0, 0, 540, -190])[5], 170);
    });
    test('9.3 Foto-Studio: Interpolation linear / ease / glatt, Winkel auf kürzestem Weg, Zusatzwerte', () => {
        const keys = [{ t: 0, pose: [0, 0, 0, 0, 170, 0], zoom: 40 }, { t: 2, pose: [10, 2, -4, 0, -170, 0], zoom: 80, focus: 3 }, { t: 4, pose: [10, 2, 6, 0, -150, 0] }];
        const lin = C.prepare({ ease: 'linear', keys });
        assert.strictEqual(lin.duration, 4);
        let s = C.sampleAt(lin, 1);
        assert.deepStrictEqual(s.pose.slice(0, 3), [5, 1, -2]); near(Math.abs(s.pose[4]), 180, 1e-6, 'über 180° statt zurück über 0°');
        assert.strictEqual(s.zoom, 60); assert.strictEqual(s.focus, undefined, 'Fokus nur am Ende → noch nicht gesetzt');
        s = C.sampleAt(lin, 3); assert.strictEqual(s.zoom, 80, 'nur ein Ende hat Zoom → halten'); near(s.pose[4], -160);
        assert.deepStrictEqual(C.sampleAt(lin, -5).pose, keys[0].pose); assert.deepStrictEqual(C.sampleAt(lin, 99).pose, keys[2].pose);
        const ez = C.prepare({ ease: 'ease', keys });
        near(C.sampleAt(ez, 1).pose[0], 5, 1e-9, 'ease: Mitte gleich'); assert.ok(C.sampleAt(ez, 0.5).pose[0] < C.sampleAt(lin, 0.5).pose[0], 'ease: sanfter Anfang');
        near(C.easeFn('ease', 0), 0); near(C.easeFn('ease', 1), 1);
        const sm = C.prepare({ ease: 'smooth', keys });
        near(C.sampleAt(sm, 2).pose[0], 10, 1e-9, 'glatt: geht durch die Punkte'); near(C.sampleAt(sm, 2).pose[2], -4, 1e-9);
        const sa = C.samples(lin, 10); assert.strictEqual(sa.length, 41); assert.strictEqual(sa[40].t, 4);
        assert.strictEqual(C.samples(lin, 30, 50).length, 51, 'Vorschau begrenzt');
        const sc = C.scaleDuration(C.cleanPath({ keys }), 8); assert.deepStrictEqual(sc.keys.map(k => k.t), [0, 4, 8]);
    });
    test('9.3 Foto-Studio: Richtung, Umkreisen und Blick zum Motiv (Unity-Achsen)', () => {
        const f = C.forward(0, 90); near(f[0], 1); near(f[2], 0);
        const d = C.forward(90, 0); near(d[1], -1, 1e-9, 'Neigen +90° schaut nach unten');
        const [x, z] = C.rotY(0, -1, 90); near(x, -1); near(z, 0);
        assert.deepStrictEqual(C.lookAt([0, 0, 0], [1, 0, 1]), [0, 45]);
    });
    // ---------------------------------------------------------------- Serienbilder
    test('9.3 Foto-Studio: Serien-Muster (gleichmäßig, schneller, langsamer, Gruppen, Liste) und Grenzen', () => {
        assert.deepStrictEqual(C.burstGaps(C.cleanBurst({ count: 4, interval: 2 })), [2, 2, 2]);
        const fa = C.burstGaps(C.cleanBurst({ count: 5, interval: 2, pattern: 'faster' })); assert.strictEqual(fa[0], 2); near(fa[3], 0.6); assert.ok(fa[1] > fa[2]);
        const sl = C.burstGaps(C.cleanBurst({ count: 5, interval: 2, pattern: 'slower' })); near(sl[0], 0.6); assert.strictEqual(sl[3], 2);
        assert.deepStrictEqual(C.burstGaps(C.cleanBurst({ count: 7, interval: 0.5, pattern: 'groups', group: 3, pause: 4 })), [0.5, 0.5, 4, 0.5, 0.5, 4]);
        assert.deepStrictEqual(C.burstGaps(C.cleanBurst({ count: 5, pattern: 'list', list: '1, 0.1; x 3' })), [1, 0.3, 3, 1], 'Liste wiederholt, Mindestabstand 0,3 s');
        const b = C.cleanBurst({ count: 999, interval: 0, degrees: 5000 }); assert.strictEqual(b.count, 100); assert.strictEqual(b.interval, 0.3); assert.strictEqual(b.degrees, 720);
    });
    test('9.3 Foto-Studio: Serie mit Kamera-Bewegung (Umkreisen schaut aufs Motiv, Zoom, Heben, Heranfahren)', () => {
        const start = { pose: [0, 1.5, 0, 10, 0, 0], zoom: 40 };
        const o = C.burstPlan({ count: 4, interval: 1, delay: 2, move: 'orbit', radius: 2, degrees: 360 }, start);
        assert.deepStrictEqual(o.shots.map(s => s.at), [2, 3, 4, 5]); assert.strictEqual(o.total, 5);
        // Motiv liegt 2 m vor der Kamera (0, 1.5, 2); jede Pose bleibt 2 m entfernt und schaut zum Motiv
        for (const s of o.shots) {
            const [x, y, z, rx, ry] = s.pose; near(Math.hypot(x - 0, z - 2), 2, 1e-3, 'Abstand'); assert.strictEqual(y, 1.5); assert.strictEqual(rx, 10);
            near(C.wrap180(C.lookAt([x, y, z], [0, y, 2])[1] - ry), 0, 1e-2, 'Blickrichtung');
        }
        assert.deepStrictEqual(o.shots[2].pose.slice(0, 3).map(v => Math.round(v * 1000) / 1000 + 0), [0, 1.5, 4], 'halbe Runde = gegenüber');
        assert.ok(Math.abs(o.shots[3].pose[4] - 270) % 360 < 1e-3 || Math.abs(o.shots[3].pose[4] + 90) < 1e-3, 'volle Runde ohne doppeltes Foto am Start');
        const z = C.burstPlan({ count: 3, move: 'zoom', zoom_to: 80 }, start); assert.deepStrictEqual(z.shots.map(s => s.zoom), [40, 60, 80]); assert.strictEqual(z.shots[0].pose, undefined);
        const r = C.burstPlan({ count: 3, move: 'rise', rise: 2 }, start); assert.deepStrictEqual(r.shots.map(s => s.pose[1]), [1.5, 2.5, 3.5]);
        const d = C.burstPlan({ count: 2, move: 'dolly', dolly: 1 }, { pose: [0, 0, 0, 0, 90, 0] }); near(d.shots[1].pose[0], 1);
        assert.strictEqual(C.burstPlan({ count: 3, move: 'orbit' }, {}).needs_pose, true, 'ohne Pose keine Bewegung');
        assert.strictEqual(C.burstPlan({ count: 3, move: 'none' }, {}).needs_pose, false);
    });
    // ---------------------------------------------------------------- Bearbeitung
    test('9.3 Foto-Studio: Zuschnitt (Instagram 4:5, 1:1, 9:16), Grenzen und Drehen', () => {
        assert.deepStrictEqual(C.fitCrop(1920, 1080, '4:5'), { x: 528, y: 0, w: 864, h: 1080 });
        assert.deepStrictEqual(C.fitCrop(1920, 1080, '1:1'), { x: 420, y: 0, w: 1080, h: 1080 });
        assert.deepStrictEqual(C.fitCrop(1080, 1920, '9:16'), { x: 0, y: 0, w: 1080, h: 1920 });
        assert.deepStrictEqual(C.fitCrop(1000, 500, 'free'), { x: 0, y: 0, w: 1000, h: 500 });
        assert.deepStrictEqual(C.clampCrop({ x: 1900, y: -5, w: 500, h: 10 }, 1920, 1080, '1:1'), { x: 1420, y: 0, w: 500, h: 500 }, 'im Bild, Seitenverhältnis erzwungen');
        assert.deepStrictEqual(C.clampCrop({ x: 0, y: 0, w: 3, h: 3 }, 100, 100, 'free'), { x: 0, y: 0, w: 16, h: 16 }, 'Mindestgröße');
        assert.deepStrictEqual(C.cropPixels({ x: 0.5, y: 0.5, w: 1, h: 1 }, 100, 50), { x: 50, y: 25, w: 50, h: 25 });
        assert.deepStrictEqual(C.rotatedSize(1920, 1080, 90), [1080, 1920]); assert.deepStrictEqual(C.rotatedSize(1920, 1080, -180), [1920, 1080]);
        near(C.fitScale(4000, 3000, 1600), 0.4); assert.strictEqual(C.fitScale(800, 600, 1600), 1, 'nie vergrößern');
        // Zeichen-Plan: Ecken der Quelle (4×2) landen richtig
        const full = c => ({ x: 0, y: 0, w: c[0], h: c[1] });
        let pl = C.drawPlan(4, 2, 90, false, full([2, 4]), 1); assert.deepStrictEqual(pl.out, [2, 4]);
        assert.deepStrictEqual(C.applyPlan(pl.ops, 0, 0), [2, 0], '90° im Uhrzeigersinn: oben links → oben rechts');
        assert.deepStrictEqual(C.applyPlan(pl.ops, 4, 2), [0, 4]);
        pl = C.drawPlan(4, 2, 180, false, full([4, 2]), 1); assert.deepStrictEqual(C.applyPlan(pl.ops, 0, 0), [4, 2]);
        pl = C.drawPlan(4, 2, 270, false, full([2, 4]), 1); assert.deepStrictEqual(C.applyPlan(pl.ops, 0, 0), [0, 4]);
        pl = C.drawPlan(4, 2, 0, true, full([4, 2]), 1); assert.deepStrictEqual(C.applyPlan(pl.ops, 0, 0), [4, 0], 'gespiegelt');
        pl = C.drawPlan(4, 2, 0, false, { x: 1, y: 1, w: 2, h: 1 }, 0.5); assert.deepStrictEqual(pl.out, [1, 1]); assert.deepStrictEqual(C.applyPlan(pl.ops, 1, 1), [0, 0], 'Ausschnitt + Verkleinerung');
        const e = C.cleanEdit({ rot: 450, aspect: 'xx', crop: { x: -1, w: 5 }, overlays: Array(30).fill({ text: 'Hi' }) });
        assert.strictEqual(e.rot, 90); assert.strictEqual(e.aspect, 'free'); assert.strictEqual(e.crop.x, 0); assert.strictEqual(e.crop.w, 1); assert.strictEqual(e.overlays.length, 20);
    });
    test('9.3 Foto-Studio: Farb-Rechnung auf kleinen Puffern (Belichtung, Kontrast, Sättigung, Temperatur, Vignette)', () => {
        const px = (...rgb) => new Uint8ClampedArray([...rgb, 255]);
        assert.deepStrictEqual([...C.applyAdjust(px(10, 20, 30), 1, 1, {})], [10, 20, 30, 255], 'neutral = unverändert');
        assert.deepStrictEqual([...C.applyAdjust(px(50, 100, 200), 1, 1, { exposure: 1 })], [100, 200, 255, 255], '+1 Blende = doppelt, begrenzt');
        const c = C.applyAdjust(px(100, 128, 160), 1, 1, { contrast: 50 }); assert.ok(c[0] < 100 && c[2] > 160); assert.strictEqual(c[1], 128, 'Mitte bleibt');
        assert.deepStrictEqual([...C.applyAdjust(px(200, 100, 50), 1, 1, { saturation: -100 })].slice(0, 3).map(v => Math.abs(v - 118) <= 1), [true, true, true], 'Graustufe = Luminanz');
        const w = C.applyAdjust(px(100, 100, 100), 1, 1, { temperature: 100 }); assert.ok(w[0] > 100 && w[2] < 100, 'wärmer = mehr Rot, weniger Blau');
        const img = new Uint8ClampedArray(9 * 9 * 4).fill(200); C.applyAdjust(img, 9, 9, { vignette: 100 });
        assert.strictEqual(img[(4 * 9 + 4) * 4], 200, 'Mitte unverändert'); assert.ok(img[0] < 100, 'Ecke dunkler'); assert.strictEqual(img[3], 200, 'Alpha unangetastet');
        assert.strictEqual(C.cleanAdjust({ exposure: 9, vignette: -3 }).exposure, 2); assert.strictEqual(C.cleanAdjust({ vignette: -3 }).vignette, 0);
        const ov = C.cleanOverlay({ kind: 'sticker', text: '✨✨✨✨✨✨', color: 'red', x: 3 }); assert.strictEqual(ov.color, '#ffffff'); assert.strictEqual(ov.x, 1); assert.ok(ov.text.length <= 8);
        assert.deepStrictEqual(C.overlayBox({ x: 0.5, y: 0.25, size: 10 }, 400, 200), { x: 200, y: 50, px: 20 });
    });
    // ---------------------------------------------------------------- Metadaten
    test('9.3 Foto-Studio: Metadaten entfernen (PNG-Text/EXIF/Zeit, JPEG-EXIF/GPS/XMP/IPTC/Kommentar), eigener Block nur auf Wunsch', () => {
        const p = GPS_PNG();
        assert.strictEqual(C.imageKind(p), 'png'); assert.ok(has(p, '52.52'));
        const s = C.stripPng(p);
        for (const bad of ['tEXt', 'eXIf', 'tIME', 'iTXt', '52.52', 'Geheim']) assert.ok(!has(s, bad), bad + ' entfernt');
        for (const ok of ['IHDR', 'IDAT', 'IEND', 'sRGB']) assert.ok(has(s, ok), ok + ' bleibt');
        assert.strictEqual(C.stripPng(p.subarray(0, p.length - 6)), null, 'abgeschnittenes PNG abgelehnt');
        const j = jpeg(), js = Buffer.from(C.stripJpeg(j));
        for (const bad of ['Exif', 'GPS', 'MPF', 'Photoshop', 'Kommentar']) assert.ok(!has(js, bad), bad + ' entfernt');
        for (const ok of ['JFIF', 'ICC_PROFILE', 'Adobe']) assert.ok(has(js, ok), ok + ' bleibt');
        assert.ok(js.subarray(js.length - 2).equals(Buffer.from([0xff, 0xd9])) && has(js, '\x11\x22\xff\x00\x33'), 'Bilddaten unverändert');
        assert.strictEqual(C.stripMeta(Buffer.from('GIF89a......')), null);
        const w = Buffer.from(C.pngAddText(s, 'Description', '{"world":"Ä"}'));
        assert.ok(has(w, 'iTXt') && w.includes(Buffer.from('{"world":"Ä"}')) && w.subarray(w.length - 8, w.length - 4).toString() === 'IEND');
        assert.strictEqual(C.pngAddText(s, 'bad\nkey', 'x'), null);
        const nm = C.exportName('2026-11\\VRChat 2026-11-29 <x>.png', new Date(2026, 10, 29, 9, 5, 7), 'jpeg', 2);
        assert.strictEqual(nm, 'VRChat 2026-11-29 _x_-studio-20261129-090507-2.jpg');
        assert.strictEqual(C.exportName('a/b-studio-20261129-090507-1.png', new Date(2026, 10, 29, 9, 5, 8), 'png'), 'b-studio-20261129-090508.png', 'Kopie einer Kopie: kein doppeltes -studio-');
    });
    // ---------------------------------------------------------------- Gegenstelle
    test('9.3 Foto-Studio: Fahrt abspielen (Posen + Zoom per OSC, Fotos an Punkten), speichern/laden, Panik stoppt sofort', async () => {
        const { NexusApp } = require('../backend/app');
        const { PhotoStudio } = require('../backend/photostudio');
        const db = await openDatabase(null), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ps-'));
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: dir } });
        app.game.osc.stopListen();
        const sent = []; app.game.osc.send = (addr, ...args) => { sent.push([addr, args.map(a => (a && typeof a === 'object' ? a.float : a))]); return Promise.resolve(); };
        let clock = 1e6; const waits = [];
        const ps = new PhotoStudio(app, { now: () => clock, sleep: async ms => { waits.push(ms); clock += ms; } }); app.photo = ps;
        const post = (act, o, files) => app.post(Object.assign({ act }, o || {}), files || {});
        const path1 = { name: 'Runde', ease: 'linear', rate: 10, keys: [{ t: 0, pose: [0, 1, 0, 0, 0, 0], zoom: 40 }, { t: 1, pose: [2, 1, 0, 0, 90, 0], zoom: 60, shot: true }] };
        await assert.rejects(post('ps_path_save', { path: JSON.stringify({ name: '', keys: path1.keys }) }), /Namen/);
        await assert.rejects(post('ps_path_save', { path: JSON.stringify({ name: 'x', keys: [path1.keys[0]] }) }), /zwei Punkte/);
        let s = await post('ps_path_save', { path: JSON.stringify(path1) }); assert.deepStrictEqual(s.paths.map(p => p.name), ['Runde']);
        s = await post('ps_play', { name: 'Runde' }); assert.ok(/gestartet/.test(s.msg)); assert.strictEqual(s.run.kind, 'path');
        await assert.rejects(post('ps_play', { name: 'Runde' }), /läuft schon/);
        await ps.run.promise;
        const poses = sent.filter(x => x[0] === '/usercamera/Pose');
        assert.strictEqual(poses.length, 11, '10 Hz über 1 s = 11 Posen'); assert.deepStrictEqual(poses[5][1], [1, 1, 0, 0, 45, 0]); assert.deepStrictEqual(poses[10][1], [2, 1, 0, 0, 90, 0]);
        assert.ok(waits.every(w => w === 100));
        assert.strictEqual(sent.filter(x => x[0] === '/usercamera/Zoom').length, 11, 'Zoom nur bei Änderung'); assert.deepStrictEqual(sent.filter(x => x[0] === '/usercamera/Capture').length, 1, 'Foto am Punkt');
        assert.strictEqual(ps.run, null); assert.deepStrictEqual(app.game.osc.cam.Pose, [2, 1, 0, 0, 90, 0], 'Kamera-Zustand gemerkt');
        // Panik mitten in der Fahrt
        sent.length = 0; let hits = 0;
        ps.sleep = async ms => { clock += ms; if (++hits === 3) await app.nsfw.panic(); };
        await post('ps_play', { path: JSON.stringify(Object.assign({}, path1, { loop: true })) });
        await ps.run.promise;
        assert.ok(sent.filter(x => x[0] === '/usercamera/Pose').length <= 4, 'nach der Panik keine weiteren Posen'); assert.strictEqual(ps.run, null); assert.strictEqual(ps.lastStop, 'Panik');
        await app.nsfw.allClear();
        // Privat-Modus stoppt ebenfalls
        hits = 0; ps.sleep = async ms => { clock += ms; if (++hits === 2) app.nsfwsafe.setPrivate(true); };
        await post('ps_play', { name: 'Runde' }); await ps.run.promise; assert.strictEqual(ps.lastStop, 'Privat-Modus'); app.nsfwsafe.setPrivate(false);
        s = await post('ps_path_delete', { name: 'Runde' }); assert.deepStrictEqual(s.paths, []);
        await assert.rejects(post('ps_play', { name: 'Runde' }), /nicht gefunden/);
        app.tools.stop();
    });
    test('9.3 Foto-Studio: Serie mit Umkreisen (Pose vor jedem Foto, Wartezeit), ohne Pose abgelehnt, Stopp', async () => {
        const { NexusApp } = require('../backend/app');
        const { PhotoStudio } = require('../backend/photostudio');
        const db = await openDatabase(null), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ps2-'));
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: dir } });
        app.game.osc.stopListen();
        const sent = []; app.game.osc.send = (addr, ...args) => { sent.push(addr); return Promise.resolve(); };
        let clock = 0; const ps = new PhotoStudio(app, { now: () => clock, sleep: async ms => { clock += ms; } }); app.photo = ps;
        const post = (act, o) => app.post(Object.assign({ act }, o || {}), {});
        await assert.rejects(post('ps_burst', { count: 4, move: 'orbit' }), /Pose/);
        app.game.osc.cam = { Pose: [0, 1, 0, 0, 0, 0], Zoom: 45 };
        await post('ps_burst', { count: 4, interval: 1, move: 'orbit', degrees: 90, settle: 200 }); await ps.run.promise;
        assert.deepStrictEqual(sent, ['/usercamera/Pose', '/usercamera/Capture', '/usercamera/Pose', '/usercamera/Capture', '/usercamera/Pose', '/usercamera/Capture', '/usercamera/Pose', '/usercamera/Capture']);
        sent.length = 0; await post('ps_burst', { count: 3, interval: 2 }); await ps.run.promise; assert.deepStrictEqual(sent, ['/usercamera/Capture', '/usercamera/Capture', '/usercamera/Capture'], 'ohne Bewegung nur Fotos');
        sent.length = 0; ps.sleep = async ms => { clock += ms; await post('ps_stop'); };
        await post('ps_burst', { count: 5, interval: 1, delay: 1 }); await ps.run.promise; assert.deepStrictEqual(sent, [], 'Stopp vor dem ersten Foto');
        app.tools.stop();
    });
    test('9.3 Foto-Studio: Speichern als neue Datei, Metadaten weg, Welt-Infos nur auf Wunsch, Original bleibt', async () => {
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ps3-')), photos = path.join(dir, 'Fotos');
        fs.mkdirSync(path.join(photos, '2026-11'), { recursive: true });
        const orig = png([chunk('iTXt', Buffer.concat([Buffer.from('Description\0\0\0\0\0', 'latin1'), Buffer.from(JSON.stringify({ application: 'VRChat', world: { id: 'wrld_1', name: 'Testwelt' }, players: [{ id: 'usr_1', displayName: 'Mitspieler' }] }))]))]);
        fs.writeFileSync(path.join(photos, '2026-11', 'VRChat_a.png'), orig);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: dir } });
        app.game.osc.stopListen(); app.settings.save({ 'media.photo_dir': photos });
        const post = (act, o, files) => app.post(Object.assign({ act }, o || {}), files || {});
        const src = path.join('2026-11', 'VRChat_a.png');
        await assert.rejects(post('ps_export', { src }, {}), /Kein Bild/);
        await assert.rejects(post('ps_export', { src }, { file: { buffer: Buffer.from('GIF89a-------') } }), /PNG oder JPEG/);
        await assert.rejects(post('ps_export', { src }, { file: { buffer: GPS_PNG().subarray(0, 60) } }), /beschädigt/);
        const a = await post('ps_export', { src }, { file: { buffer: GPS_PNG() } }), b = await post('ps_export', { src }, { file: { buffer: GPS_PNG() } });
        assert.notStrictEqual(a.file, b.file, 'nie überschreiben'); assert.ok(/^VRChat_a-studio-\d{8}-\d{6}(-1)?\.png$/.test(a.file));
        const fa = fs.readFileSync(path.join(photos, 'VRC Nexus Studio', a.file)); assert.ok(!has(fa, '52.52') && !has(fa, 'Geheim') && !has(fa, 'tEXt')); assert.strictEqual(a.meta, false);
        assert.ok(fs.readFileSync(path.join(photos, src)).equals(orig), 'Original unverändert');
        const m = await post('ps_export', { src, meta: '1' }, { file: { buffer: GPS_PNG() } }); assert.strictEqual(m.meta, true);
        const fm = fs.readFileSync(path.join(photos, 'VRC Nexus Studio', m.file)); assert.ok(has(fm, 'Testwelt') && has(fm, 'Mitspieler') && !has(fm, '52.52'), 'nur die gewünschten Welt-Infos');
        assert.strictEqual(app.tools.shotMeta(path.join(photos, 'VRC Nexus Studio', m.file)).world, 'Testwelt', 'vom Screenshot-Manager lesbar');
        const jj = await post('ps_export', { src, meta: '1' }, { file: { buffer: jpeg() } }); assert.ok(/\.jpg$/.test(jj.file)); assert.strictEqual(jj.meta, false, 'JPEG: keine Infos');
        assert.ok(!has(fs.readFileSync(path.join(photos, 'VRC Nexus Studio', jj.file)), 'GPS'));
        assert.ok((await post('tools_shots')).shots.some(x => x.name === a.file), 'erscheint im Screenshot-Manager');
        app.tools.stop();
    });
    test('9.3 Foto-Studio: Mobil ohne Foto-Studio, freundliche Meldung', async () => {
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, mobile: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-psm-')) } });
        app.game.osc.stopListen(); assert.strictEqual(app.photo, null);
        await assert.rejects(app.post({ act: 'ps_state' }, {}), /Windows-App/); app.tools.stop();
    });
};

'use strict';
/* 9.5.2 💃 Tanz-Studio Weg 2 (backend/dancebake.js): Austausch-Datei *.nexusdance.json – Aufbau/Einheiten, Ruhelage → Identität,
 * eingebackene Bein-IK (Füße am Boden, keine Sprünge), Morph-Zuordnung (begrenzen, Doppelte), Kamera- und Requisiten-Block,
 * Kamerafahrt fürs Foto-Studio, Größen-Grenze. Nur erzeugte Daten und Attrappen; die Beispiel-Dateien der Besitzerin werden nur
 * geprüft, wenn sie vorhanden sind (nie eingecheckt; Ordner per NEXUS_VMD_SAMPLES). Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const B = require('../backend/dancebake');
const D = require('../backend/dance');
const V = require('../backend/vmd');
const PC = require('../renderer/js/nexus-photocore');

const SAMPLES = process.env.NEXUS_VMD_SAMPLES || '/root/.claude/uploads/ef5f5ac9-9da6-5208-b3b0-11de163803d4';
const sample = f => { const p = path.join(SAMPLES, f); return fs.existsSync(p) ? V.parseVmd(fs.readFileSync(p)) : null; };
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, (m || '') + ' erwartet ' + b + ' ± ' + e + ', ist ' + a);
const qAng = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])));
const qx = a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
/** geparste VMD als Objekt (ohne Binär-Umweg) */
const vmd = (bones, extra = {}) => Object.assign({ model: 'Test', bones: bones.map(b => Object.assign({ pos: [0, 0, 0], rot: [0, 0, 0, 1], interp: new Uint8Array(64).fill(20) }, b)), morphs: [], cameras: [], props: [], kind: 'motion', warnings: [] }, extra);
/** Vorwärts-Kinematik aus der Austausch-Datei (so, wie das Unity-Werkzeug es rechnet) → Weltlage je Knochen */
function rebuild(doc, f) {
    const rest = new Map(doc.skeleton.bones.map(b => [b.name, b])), W = new Map(), P = new Map();
    for (const b of doc.skeleton.bones) {
        const q = doc.motion.rot[b.name][f];
        if (!b.parent) { W.set(b.name, q); P.set(b.name, doc.motion.hips_pos[f]); continue; }
        const pw = W.get(b.parent), pp = P.get(b.parent), off = b.rest.map((v, i) => v - rest.get(b.parent).rest[i]);
        W.set(b.name, D.qmul(pw, q)); P.set(b.name, D.qrot(pw, off).map((v, i) => v + pp[i]));
    }
    return { W, P };
}
const DANCE_BONES = ['センター', '上半身', '首', '頭', '左腕', '右腕', '左足ＩＫ', '右足ＩＫ'];

module.exports = test => {
    test('9.5.2 Export: Aufbau, Einheiten und Ruhelage → Identität (Unity-Namen inkl. Finger)', () => {
        const v = vmd(DANCE_BONES.map(name => ({ name, frame: 0 })).concat(DANCE_BONES.map(name => ({ name, frame: 60 }))));
        const { doc } = B.bake({ motion: v, motion_name: 'Tanz.vmd', credits: { motion: 'Autorin X', music: '<b>Lied</b>' } });
        for (const k of ['format', 'version', 'app', 'fps', 'frames', 'duration', 'source', 'credits', 'skeleton', 'motion', 'morphs', 'camera', 'prop', 'options']) assert.ok(k in doc, 'Feld ' + k);
        assert.strictEqual(doc.format, 'nexusdance'); assert.strictEqual(doc.version, 1); assert.strictEqual(doc.fps, 30);
        assert.strictEqual(doc.frames, 61); near(doc.duration, 2, 1e-9, 'Dauer'); assert.strictEqual(doc.camera, null); assert.strictEqual(doc.prop, null);
        assert.deepStrictEqual(Object.keys(doc.credits), ['motion', 'camera', 'music', 'stage', 'note']);
        assert.strictEqual(doc.source.motion, 'Tanz.vmd'); assert.strictEqual(doc.source.camera, null);
        assert.deepStrictEqual(doc.options, { write_defaults: true, drop_eye_jaw: true, no_gesture_control: true, morph_lang: 'jp' });
        const names = doc.skeleton.bones.map(b => b.name);
        for (const n of ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'LeftUpperArm', 'RightLowerArm', 'LeftHand', 'LeftUpperLeg', 'RightFoot', 'LeftToes', 'LeftThumbProximal', 'LeftThumbDistal', 'RightIndexIntermediate', 'LeftLittleDistal', 'RightRingProximal', 'LeftMiddleDistal'])
            assert.ok(names.includes(n), 'Knochen ' + n);
        assert.ok(!names.includes('LeftEye') && !names.includes('UpperChest') && !names.includes('Jaw'), 'Augen weggelassen (Standard), kein UpperChest/Jaw');
        assert.strictEqual(names.length, 51);
        names.forEach((n, i) => { const p = doc.skeleton.bones[i].parent; assert.ok(p === null || names.indexOf(p) < i, 'Eltern vor Kind: ' + n); });
        assert.strictEqual(doc.skeleton.height, 1.0);
        const rest = n => doc.skeleton.bones.find(b => b.name === n).rest;
        near(rest('Hips')[1], 0.53, 0.01, 'Hüfte'); near(rest('Head')[1], 0.87, 0.01, 'Kopf'); near(rest('LeftToes')[1], 0, 1e-6, 'Zehen am Boden');
        assert.ok(rest('LeftUpperArm')[0] < 0 && rest('RightUpperArm')[0] > 0, 'links = −X (Unity)');
        assert.ok(rest('LeftToes')[2] > rest('LeftFoot')[2], 'Zehen nach vorne (+Z)');
        assert.ok(rest('LeftIndexProximal')[1] < rest('LeftHand')[1], 'A-Haltung: Finger unter dem Handgelenk');
        // Ruhe → Identität; die Beine mit aktiver IK bis auf die Knie-Mindestbeugung des Lösers (0,5°, KNEE_MAX)
        for (const n of names) for (const q of doc.motion.rot[n]) assert.ok(qAng(q, [0, 0, 0, 1]) < (/Leg|Foot|Toes/.test(n) ? 0.02 : 1e-6), 'Ruhe → Identität bei ' + n);
        near(doc.skeleton.height_m, 1.6, 1e-9, 'Normgröße'); near(doc.skeleton.eye_height_m, 0.915 * 1.6, 1e-4, 'Augenhöhe');
        assert.strictEqual(doc.motion.hips_pos.length, 61); near(doc.motion.hips_pos[0][1], 0.53, 0.01, 'Hüft-Höhe normiert');
        // Augen nur, wenn gewünscht – 両目 wirkt auf beide
        const e = B.bake({ motion: vmd([{ name: '両目', frame: 0, rot: qx(0.3) }, { name: '頭', frame: 0 }]), options: { drop_eye_jaw: false } }).doc;
        assert.ok(e.motion.rot.LeftEye && e.motion.rot.RightEye, 'Augen dabei');
        near(qAng(e.motion.rot.LeftEye[0], [0, 0, 0, 1]), 0.3, 1e-4, 'Auge folgt 両目');
        assert.strictEqual(e.options.drop_eye_jaw, false);
        // Zahlen gerundet (höchstens 5 Nachkommastellen), kein -0
        const txt = B.serialize(doc).text;
        assert.ok(!/\d\.\d{6,}/.test(txt), 'auf 5 Stellen gerundet'); assert.ok(!/-0[,\]]/.test(txt), 'kein -0');
        assert.ok(B.exportName('Mein Tanz.vmd') === 'Mein Tanz.nexusdance.json' && B.exportName('../../x') === '_x.nexusdance.json' || B.exportName('../../x').endsWith('.nexusdance.json'));
        assert.ok(!/[\\/]/.test(B.exportName('a/b\\c.vmd')), 'kein Pfad im Dateinamen');
    });

    test('9.5.2 Export: Achsen und lokale Drehungen (Ellbogen, Twist in Unterarm, Hüfte bewegt sich mit センター)', () => {
        const v = vmd([{ name: 'センター', frame: 0, pos: [2, 0, 4] }, { name: '左ひじ', frame: 0, rot: qx(0.5) }, { name: '左腕捩', frame: 0, rot: [0, 0, Math.sin(0.1), Math.cos(0.1)] }, { name: '左親指１', frame: 0, rot: qx(0.2) }]);
        const { doc } = B.bake({ motion: v });
        near(doc.motion.hips_pos[0][0], -2 / 20, 1e-5, 'x gespiegelt'); near(doc.motion.hips_pos[0][2], -4 / 20, 1e-5, 'z gespiegelt');
        const la = doc.motion.rot.LeftLowerArm[0];
        assert.ok(qAng(la, [0, 0, 0, 1]) > 0.45, 'Ellbogen + Twist im Unterarm');
        const expect = D.qmul([0, 0, -Math.sin(0.1), Math.cos(0.1)], [-Math.sin(0.25), 0, 0, Math.cos(0.25)]);   // (−x, y, −z, w) beider Drehungen
        assert.ok(qAng(la, expect) < 0.005, 'Unity-Achsen: ' + la);   // 5 Nachkommastellen → Winkel-Rauschen ~0,003 rad
        assert.ok(qAng(doc.motion.rot.LeftUpperArm[0], [0, 0, 0, 1]) < 1e-6, 'Oberarm bleibt');
        // alte Modelle ohne 親指０: 親指１ ist das erste Daumenglied
        assert.ok(qAng(doc.motion.rot.LeftThumbProximal[0], [0, 0, 0, 1]) > 0.19, 'Daumen-Grundglied aus 親指１');
        assert.ok(qAng(doc.motion.rot.LeftThumbDistal[0], [0, 0, 0, 1]) < 1e-6);
    });

    test('9.5.2 Export: Bein-IK eingebacken – Fuß trifft das IK-Ziel, Neuaufbau aus der Datei = Löser', () => {
        const keys = [];
        for (let f = 0; f <= 30; f += 10) keys.push({ name: '左足ＩＫ', frame: f, pos: [0, 3 * Math.sin(f / 10), -2 * f / 30] }, { name: '右足ＩＫ', frame: f, pos: [0, 0, 0] }, { name: 'センター', frame: f, pos: [0, -2 * f / 30, 0] });
        const v = vmd(keys), { doc } = B.bake({ motion: v });
        const s = V.createSampler(v);
        for (let f = 0; f < doc.frames; f++) {
            const G = D.solvePose(s.bonesAt(f / 30), { skel: D.SKEL_FULL });
            const want = G.P[D.SKEL_FULL.idx.get('左足首')].map((x, i) => (i === 1 ? x : -x) / 20);
            const got = rebuild(doc, f).P.get('LeftFoot');
            for (let i = 0; i < 3; i++) near(got[i], want[i], 2e-4, 'Knöchel Bild ' + f);
            if (G.ik['左'].reached) { const ik = G.P[D.SKEL_FULL.idx.get('左足ＩＫ')]; near(got[1], ik[1] / 20, 2e-4, 'IK-Ziel getroffen'); }
        }
        // IK-Schalter aus der VMD: aus → Bein aus den Drehungen (gestreckt), Fuß nicht mehr am Ziel
        const off = vmd([{ name: '左足ＩＫ', frame: 0, pos: [0, 4, -3] }], { props: [{ frame: 0, show: true, ik: [{ name: '左足ＩＫ', on: false }] }] });
        const d2 = B.bake({ motion: off }).doc;
        assert.ok(qAng(d2.motion.rot.LeftUpperLeg[0], [0, 0, 0, 1]) < 1e-6, 'IK aus → Ruhe');
    });

    test('9.5.2 Export: Morphs begrenzt (0–1), Zuordnung JP/EN/VRChat, Doppelte gemeldet, Überschreibungen', () => {
        const morphs = [{ name: 'あ', frame: 0, weight: 0 }, { name: 'あ', frame: 10, weight: 1.6 }, { name: 'あ', frame: 20, weight: -0.2 }, { name: 'a', frame: 0, weight: 0.5 },
            { name: 'まばたき', frame: 0, weight: 0 }, { name: 'まばたき', frame: 5, weight: 1 }, { name: 'ｷﾘｯ', frame: 0, weight: 0.3 }, { name: 'ツインテon', frame: 0, weight: 0 }, { name: 'Blink', frame: 3, weight: 0.4 }];
        const v = vmd([{ name: 'センター', frame: 0 }, { name: '頭', frame: 0 }], { morphs });
        const r = B.bake({ motion: v });
        const m = r.doc.morphs;
        assert.ok(m['あ'] && !m.a, 'nur eine Sprache je Ausdruck (die Spur mit mehr Schlüsseln)');
        assert.strictEqual(m['あ'].target, 'あ');
        for (const x of Object.values(m)) for (const val of x.values) assert.ok(val >= 0 && val <= 1, 'begrenzt: ' + val);
        assert.strictEqual(m['あ'].values[10], 1, 'über 1 → 1'); assert.strictEqual(m['あ'].values[20], 0, 'unter 0 → 0'); near(m['あ'].values[5], 0.8, 1e-4, 'linear dazwischen');
        assert.ok(!m['ツインテon'], 'unbenutzte Morphs (nur 0) fallen weg');
        assert.strictEqual(m['ｷﾘｯ'].target, 'キリッ', 'Halbbreite Katakana erkannt');
        assert.ok(r.warnings.some(w => /über 1,0/.test(w)), 'Warnung über 1');
        assert.ok(r.warnings.some(w => /mehreren Sprachen/.test(w) && /あ/.test(w)), 'Warnung Doppelte');
        assert.ok(!m.Blink && m['まばたき'], 'Blink (EN) ist doppelt zu まばたき');
        // Sprache VRChat + Ziel-Mesh: Mesh hat den Ausdruck in zwei Sprachen → Warnung, gewählte Sprache gewinnt
        const r2 = B.resolveMorphs(v, { lang: 'vrc', blendshapes: ['あ', 'vrc.v_aa', 'まばたき'] });
        const aa = r2.list.find(x => x.name === 'あ');
        assert.strictEqual(aa.target, 'vrc.v_aa'); assert.ok(r2.warnings.some(w => /Ziel-Mesh/.test(w)));
        assert.strictEqual(r2.list.find(x => x.name === 'ｷﾘｯ').target, '', 'nicht im Mesh → kein Ziel');
        // Überschreibung: '' = weglassen, Name = Ziel; zwei Spuren auf dasselbe Ziel → Warnung, nur eine bleibt
        const r3 = B.bake({ motion: v, morph_overrides: { 'まばたき': '', 'ｷﾘｯ': 'あ' } });
        assert.ok(!r3.doc.morphs['まばたき']); assert.ok(r3.doc.morphs['ｷﾘｯ'] && r3.doc.morphs['ｷﾘｯ'].target === 'あ' && !r3.doc.morphs['あ'], 'Überschreibung gewinnt');
        assert.ok(r3.warnings.some(w => /zeigen auf/.test(w)));
        // eigene Tabelle: kein Name zwei Ausdrücken zugeordnet
        const seen = new Map();
        for (const e of B.morphTable().expressions) for (const l of ['jp', 'en', 'vrc']) for (const n of e[l] || []) { const k = B.normMorph(n); assert.ok(!seen.has(k) || seen.get(k) === e.id, 'doppelt in der Tabelle: ' + n); seen.set(k, e.id); }
        assert.ok(B.morphTable().expressions.length >= 50);
    });

    test('9.5.2 Export: Kamera-Block (Ziel, Abstand, Blickwinkel, Unity-Achsen) und Requisiten-Block', () => {
        const cam = vmd([], { kind: 'camera', cameras: [{ frame: 0, distance: -45, pos: [0, 10, 0], rot: [0, 0, 0], fov: 30, interp: new Uint8Array(24).fill(20) }, { frame: 30, distance: -20, pos: [5, 10, 0], rot: [-0.3, 0.5, 0], fov: 40, interp: new Uint8Array(24).fill(20) }] });
        const prop = vmd([{ name: '全ての親', frame: 0, pos: [0, 0, 10] }, { name: '全ての親', frame: 30, pos: [10, 0, 10], rot: [0, Math.sin(0.5), 0, Math.cos(0.5)] }], { kind: 'prop', model: 'Stuhl' });
        const { doc } = B.bake({ motion: vmd([{ name: 'センター', frame: 0 }, { name: '頭', frame: 0 }]), camera: cam, camera_name: 'cam.vmd', prop, prop_name: 'stuhl.vmd' });
        assert.strictEqual(doc.frames, 31, 'Länge = längste Spur');
        const c = doc.camera;
        assert.deepStrictEqual(c.target_pos[0], [0, 0.8, 0]); near(c.distance[0], -3.6, 1e-9, '−45 × 0,08 (MMD-Vorzeichen)'); near(c.distance[30], -1.6, 1e-9); assert.strictEqual(c.fov[30], 40);
        assert.deepStrictEqual(c.target_rot[0], [0, 0, 0, 1]);
        near(c.target_pos[30][0], -0.4, 1e-9, 'x gespiegelt');
        // Kamera-Position aus dem Rig: Ziel + Drehung·(0,0,−Abstand) – bei rot.x < 0 (MMD) liegt die Kamera ÜBER dem Ziel
        const camPos = D.qrot(c.target_rot[30], [0, 0, -c.distance[30]]).map((v, i) => v + c.target_pos[30][i]);
        assert.ok(camPos[1] > c.target_pos[30][1], 'Kamera über dem Ziel');
        for (let f = 0; f < doc.frames; f++) assert.ok(Math.abs(Math.hypot(...c.target_rot[f]) - 1) < 1e-4);
        assert.strictEqual(doc.source.camera, 'cam.vmd');
        const p = doc.prop;
        assert.strictEqual(p.name, 'Stuhl'); assert.deepStrictEqual(p.pos[0], [0, 0, -0.8]); assert.deepStrictEqual(p.pos[30], [-0.8, 0, -0.8]);
        near(qAng(p.rot[30], [0, 0, 0, 1]), 1, 1e-4, 'Drehung um Y');
        assert.strictEqual(p.pos.length, 31);
    });

    test('9.5.2 Export: Kamerafahrt fürs Foto-Studio (Format 9.3, höchstens 60 Punkte, Teile, Speichern)', async () => {
        const cams = [];
        for (let f = 0; f <= 300; f += 30) cams.push({ frame: f, distance: -30 - f / 10, pos: [f / 30, 10, 0], rot: [-0.1, f / 300, 0], fov: 25 + f / 30, interp: new Uint8Array(24).fill(20) });
        cams.push({ frame: 301, distance: -80, pos: [0, 12, 0], rot: [0, 0, 0], fov: 30, interp: new Uint8Array(24).fill(20) });   // Schnitt
        const cv = vmd([], { kind: 'camera', cameras: cams });
        const r = B.cameraPath(cv, { name: 'MMD', height_cm: 160, origin_x: 1, origin_y: 0, origin_z: 2 });
        const p = r.path;
        assert.deepStrictEqual(PC.cleanPath(p), p, 'gültige Foto-Studio-Fahrt');
        assert.ok(p.keys.length >= 2 && p.keys.length <= PC.MAX_KEYS); assert.strictEqual(p.ease, 'linear');
        near(PC.duration(p), 301 / 30, 0.01, 'Dauer');
        const s0 = PC.sampleAt(p, 0), u = B.camUnity(cams[0], 0.08);
        near(s0.pose[0], u.cam_pos[0] + 1, 1e-3, 'Ursprung X'); near(s0.pose[2], u.cam_pos[2] + 2, 1e-3, 'Ursprung Z');
        assert.ok(s0.pose[2] - 2 > 0, 'Kamera vor der Tänzerin (+Z)'); near(Math.abs(s0.pose[4]), 180, 1e-3, 'schaut zurück zur Tänzerin');
        assert.strictEqual(s0.zoom, 25, 'Blickwinkel → Zoom');
        assert.ok(r.max_error < 0.05, 'lineare Kamera mit wenigen Punkten genau: ' + r.max_error);
        // Teile: lange Fahrt mit vielen Schnitten
        const many = []; for (let f = 0; f < 3000; f += 10) many.push({ frame: f, distance: -30 - (f % 37), pos: [(f % 50) / 5, 10, 0], rot: [0, (f % 70) / 100, 0], fov: 30, interp: new Uint8Array(24).fill(20) });
        const one = B.cameraPath(vmd([], { kind: 'camera', cameras: many }), {});
        assert.strictEqual(one.keys, 60); assert.ok(one.warnings.some(w => /Teile/.test(w)));
        const sp = B.cameraPath(vmd([], { kind: 'camera', cameras: many }), { split: '1', name: 'Lang' });
        assert.ok(sp.parts.length > 1 && sp.parts.every(x => x.keys.length <= 60 && x.keys[0].t === 0));
        assert.ok(sp.parts[1].offset > 0 && sp.parts[0].name === 'Lang 1');
        // Speichern über die Aktion (Foto-Studio-Attrappe)
        const saved = [];
        const dance = { cfg: () => ({ height_cm: 170 }), app: { photo: { savePath: x => saved.push(x) } } };
        const enc = Buffer.from('x');   // ungültige Datei → verständlicher Fehler
        await assert.rejects(B.action(dance, 'dance_campath', { camera_base64: enc.toString('base64') }), /Kamera-Datei/);
        const real = sample('7b43dd34-camera.vmd');
        if (real) {
            const b64 = fs.readFileSync(path.join(SAMPLES, '7b43dd34-camera.vmd')).toString('base64');
            const res = await B.action(dance, 'dance_campath', { camera_base64: b64, camera_name: 'camera.vmd', path_name: 'Kamera', save: '1', split: '1' });
            assert.ok(res.saved && saved.length === res.parts.length && saved.every(x => x.keys.length <= 60));
            assert.ok(res.max_error < 0.05, 'in Teilen genau: ' + res.max_error);
        } else console.log('   (Kamera-Datei der Besitzerin nicht vorhanden – Teil übersprungen)');
    });

    test('9.5.2 Export: Größen-Grenze (50 MB) und Aktionen dance_export / dance_morphs', async () => {
        // sehr lange „Datei“: 30 Minuten + 1 Bild → abgelehnt, bevor etwas gebaut wird
        await assert.rejects(async () => B.bake({ motion: vmd([{ name: 'センター', frame: 0 }, { name: '頭', frame: 54001 }]) }), /zu lang/);
        await assert.rejects(async () => B.bake({ motion: vmd([{ name: 'センター', frame: 0 }, { name: '頭', frame: 30 * 60 * 25 }]) }), /zu groß/);
        assert.throws(() => B.serialize({ x: 'a'.repeat(B.MAX_BYTES + 10) }), /zu groß/);
        assert.strictEqual(B.serialize({ x: 1 }).big, false);
        // Aktionen über den geladenen Tanz (Attrappe)
        const dance = { vmdData: vmd([{ name: 'センター', frame: 0 }, { name: '頭', frame: 15 }], { morphs: [{ name: 'あ', frame: 0, weight: 1 }, { name: 'a', frame: 0, weight: 1 }] }), file: { name: 'Mein Tanz.vmd' }, cfg: () => ({}) };
        const m = await B.action(dance, 'dance_morphs', { morph_lang: 'en' });
        assert.strictEqual(m.lang, 'en'); assert.ok(m.morphs.length === 2 && m.warnings.length >= 1);
        const e = await B.action(dance, 'dance_export', { credit_motion: 'Autorin', drop_eye_jaw: '', options: '{"write_defaults":false}', morph_overrides: '{"a":""}', music_name: 'Lied.mp3' });
        assert.strictEqual(e.file, 'Mein Tanz.nexusdance.json');
        const doc = JSON.parse(e.text);
        assert.strictEqual(doc.credits.motion, 'Autorin'); assert.strictEqual(doc.options.write_defaults, false); assert.strictEqual(doc.options.drop_eye_jaw, true);
        assert.strictEqual(doc.source.music, 'Lied.mp3'); assert.ok(doc.morphs['あ'] && !doc.morphs.a);
        assert.strictEqual(e.bytes, Buffer.byteLength(e.text));
        await assert.rejects(B.action({ cfg: () => ({}) }, 'dance_export', {}), /Tanz-Datei/);
        // über Dance.handle erreichbar
        const d = new D.Dance({ db: { setting: (k, v) => v, setSetting() {} } }, { vrActive: () => false, send: () => {} });
        await assert.rejects(d.handle('dance_export', {}), /Tanz-Datei/);
    });

    test('9.5.2 Export: Tanz, Kamera und Stuhl der Besitzerin (falls vorhanden) – Füße am Boden, keine Sprünge, plausible Kamera', () => {
        const mv = sample('620ae2e4-motion.vmd'), cv = sample('7b43dd34-camera.vmd'), pv = sample('5730651e-chair.vmd');
        if (!mv) { console.log('   (Tanz-Datei der Besitzerin nicht vorhanden – übersprungen)'); return; }
        const r = B.bake({ motion: mv, motion_name: 'motion.vmd', camera: cv, camera_name: 'camera.vmd', prop: pv, prop_name: 'chair.vmd' });
        const doc = r.doc, out = B.serialize(doc);
        assert.ok(out.bytes < B.WARN_BYTES, 'Größe ' + out.bytes);
        assert.ok(doc.frames > 5000 && Object.keys(doc.morphs).length >= 5);
        let minFoot = 9, maxStep = 0, maxRot = 0, prev = null;
        for (let f = 0; f < doc.frames; f++) {
            const { P } = rebuild(doc, f);
            const feet = ['LeftFoot', 'RightFoot', 'LeftToes', 'RightToes'].map(n => P.get(n));
            for (const p of feet) minFoot = Math.min(minFoot, p[1]);
            if (prev) feet.forEach((p, i) => { maxStep = Math.max(maxStep, Math.hypot(p[0] - prev[i][0], p[1] - prev[i][1], p[2] - prev[i][2])); });
            prev = feet;
            if (f) for (const n of ['Hips', 'LeftUpperLeg', 'RightUpperLeg', 'LeftLowerLeg', 'RightLowerLeg', 'Spine', 'Chest']) maxRot = Math.max(maxRot, qAng(doc.motion.rot[n][f], doc.motion.rot[n][f - 1]));
        }
        assert.ok(minFoot > -0.02, 'Fuß unter dem Boden: ' + minFoot);   // −2 % der Körpergröße (≈ 3 cm)
        assert.ok(maxStep < 0.18, 'Fuß-Sprung je Bild: ' + maxStep);       // < 30 cm je 1/30 s bei 1,70 m (9.5.1: < 15 cm je 1/60 s)
        assert.ok(maxRot < 1.2, 'Dreh-Sprung je Bild (rad): ' + maxRot);
        // Kamera: Abstand 0,5–20 m (MMD-Vorzeichen: negativ = vor dem Ziel), FOV 10–120°, Kamera über dem Boden
        const c = doc.camera;
        for (let f = 0; f < doc.frames; f++) {
            assert.ok(c.distance[f] < -0.5 && c.distance[f] > -20, 'Abstand ' + c.distance[f]);
            assert.ok(c.fov[f] >= 10 && c.fov[f] <= 120);
            const cp = D.qrot(c.target_rot[f], [0, 0, -c.distance[f]]).map((v, i) => v + c.target_pos[f][i]);
            assert.ok(cp[1] > 0, 'Kamera unter dem Boden bei Bild ' + f);
        }
        if (pv) {   // Stuhl: 3 Schlüssel (全ての親 0 + 4560, センター 0)
            near(doc.prop.pos[0][2], -27.9 * 0.08, 1e-3, 'Start'); near(doc.prop.pos[4560][0], 9.55 * 0.08, 1e-3, 'Ziel x'); near(doc.prop.pos[4560][2], -1.6 * 0.08, 1e-3, 'Ziel z');
            assert.deepStrictEqual(doc.prop.pos[doc.frames - 1], doc.prop.pos[4560], 'nach dem letzten Schlüssel halten');
            assert.deepStrictEqual(doc.prop.bones, ['全ての親', 'センター']);
        }
    });
};

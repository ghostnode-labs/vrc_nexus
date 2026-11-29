'use strict';
/* 9.5.1 – VMD-Leser + Bézier-Sampler (backend/vmd.js): erzeugte Dateien (Hin- und Rückweg), kaputte/abgeschnittene Dateien,
 * Bézier (linearer Fall, Kurvenform), Slerp (kürzester Weg), Klemmen an den Enden, Shift-JIS-Namen.
 * Die echten Beispiel-Dateien der Besitzerin (Dritt-Material, nicht im Git) werden nur geprüft, wenn sie vorhanden sind
 * (Ordner per Umgebungsvariable NEXUS_VMD_SAMPLES, sonst der Upload-Ordner). Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseVmd, createSampler, BONES, bezier, slerp } = require('../backend/vmd');

// Shift-JIS-Bytes für Namen (der Test-Schreiber hat keinen Shift-JIS-Encoder)
const SJ = { 'センター': [0x83, 0x5a, 0x83, 0x93, 0x83, 0x5e, 0x81, 0x5b], '頭': [0x93, 0xaa], '左足': [0x8d, 0xb6, 0x91, 0xab] };
const DEF = (n = 64) => { const a = new Uint8Array(n); const p = [20, 20, 107, 107]; for (let r = 0; r < n / 16; r++) for (let i = 0; i < 16; i++) a[r * 16 + i] = p[i >> 2]; return a; };
/** Bézier-Bytes für Knochen: Kanal ch (0..3) bekommt x1,y1,x2,y2 an Position ch*16 + {0,4,8,12} */
const interpOf = (ch, x1, y1, x2, y2) => { const a = DEF(); a[ch * 16] = x1; a[ch * 16 + 4] = y1; a[ch * 16 + 8] = x2; a[ch * 16 + 12] = y2; return a; };

function name(s, len) { const b = Buffer.alloc(len, 0); const raw = SJ[s] ? Buffer.from(SJ[s]) : Buffer.from(s, 'latin1'); raw.copy(b, 0, 0, Math.min(raw.length, len - 1)); return b; }
/** Kleiner VMD-Schreiber für Tests */
function writeVmd(o = {}) {
    const parts = []; const u32 = v => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; }; const f32 = v => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; };
    const head = Buffer.alloc(30, 0); head.write(o.v1 ? 'Vocaloid Motion Data file' : 'Vocaloid Motion Data 0002', 'latin1'); parts.push(head);
    parts.push(name(o.model || 'Test', o.v1 ? 10 : 20));
    const bones = o.bones || []; parts.push(u32(bones.length));
    for (const b of bones) parts.push(name(b.name, 15), u32(b.frame), ...(b.pos || [0, 0, 0]).map(f32), ...(b.rot || [0, 0, 0, 1]).map(f32), Buffer.from(b.interp || DEF()));
    if (o.stopAfterBones) return Buffer.concat(parts);
    const morphs = o.morphs || []; parts.push(u32(morphs.length));
    for (const m of morphs) parts.push(name(m.name, 15), u32(m.frame), f32(m.weight));
    const cams = o.cameras || []; parts.push(u32(cams.length));
    for (const c of cams) parts.push(u32(c.frame), f32(c.distance), ...(c.pos || [0, 10, 0]).map(f32), ...(c.rot || [0, 0, 0]).map(f32), Buffer.from(c.interp || Uint8Array.from([20, 107, 20, 107, 20, 107, 20, 107, 20, 107, 20, 107, 20, 107, 20, 107, 20, 107, 20, 107, 20, 107, 20, 107])), u32(c.fov == null ? 30 : c.fov), Buffer.from([c.ortho ? 1 : 0]));
    if (o.noTail) return Buffer.concat(parts);
    const lights = o.lights || []; parts.push(u32(lights.length));
    for (const l of lights) parts.push(u32(l.frame), ...l.color.map(f32), ...l.pos.map(f32));
    const sh = o.shadows || []; parts.push(u32(sh.length));
    for (const s of sh) parts.push(u32(s.frame), Buffer.from([s.mode]), f32(s.distance));
    const pr = o.props || []; parts.push(u32(pr.length));
    for (const p of pr) { parts.push(u32(p.frame), Buffer.from([p.show ? 1 : 0]), u32((p.ik || []).length)); for (const k of p.ik || []) parts.push(name(k.name, 20), Buffer.from([k.on ? 1 : 0])); }
    return Buffer.concat(parts);
}
const near = (a, b, e = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} ≠ ${b}`);
const qAngle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])));
const qz = ang => [0, 0, Math.sin(ang / 2), Math.cos(ang / 2)];

const SAMPLES = process.env.NEXUS_VMD_SAMPLES || '/root/.claude/uploads/ef5f5ac9-9da6-5208-b3b0-11de163803d4';
const sample = suffix => { try { const f = fs.readdirSync(SAMPLES).find(n => n.endsWith(suffix)); return f ? fs.readFileSync(path.join(SAMPLES, f)) : null; } catch (_) { return null; } };

module.exports = test => {
    test('9.5.1 VMD: erzeugte Datei – Hin- und Rückweg (Knochen, Morphs, Kamera, Licht, Schatten, Eigenschaften), Shift-JIS-Namen', () => {
        const interp = interpOf(0, 10, 20, 30, 40);
        const buf = writeVmd({
            model: 'Tänzerin', bones: [
                { name: 'センター', frame: 0, pos: [1, 2, 3], rot: [0, 0, 0, 1], interp },
                { name: '左足', frame: 30, pos: [0, 0, 0], rot: qz(1) }, { name: '頭', frame: 60, pos: [0.5, 0, 0] }, { name: 'IK', frame: 5 }],
            morphs: [{ name: 'Blink', frame: 10, weight: 0.5 }],
            cameras: [{ frame: 0, distance: -45.5, pos: [1, 2, 3], rot: [0.1, 0.2, 0.3], fov: 40, ortho: true }],
            lights: [{ frame: 0, color: [0.5, 0.5, 0.5], pos: [-0.5, -1, 0.5] }], shadows: [{ frame: 3, mode: 1, distance: 0.25 }],
            props: [{ frame: 0, show: true, ik: [{ name: 'IK', on: false }] }]
        });
        const v = parseVmd(buf);
        assert.strictEqual(v.header.version, 2);
        assert.strictEqual(v.bones.length, 4);
        assert.deepStrictEqual(v.bones.map(b => b.name), ['センター', '左足', '頭', 'IK']);   // Shift-JIS richtig entschlüsselt
        assert.deepStrictEqual(v.bones[0].pos, [1, 2, 3]);
        assert.deepStrictEqual(Array.from(v.bones[0].interp), Array.from(interp));
        assert.strictEqual(v.bones[0].interp.length, 64);
        near(v.bones[1].rot[2], Math.sin(0.5), 1e-6);
        assert.strictEqual(v.bones[1].frame, 30);
        assert.deepStrictEqual(v.morphs, [{ name: 'Blink', frame: 10, weight: 0.5 }]);
        const c = v.cameras[0]; assert.strictEqual(c.distance, -45.5); assert.strictEqual(c.fov, 40); assert.strictEqual(c.ortho, true); assert.strictEqual(c.interp.length, 24);
        near(c.rot[2], 0.3, 1e-6); assert.strictEqual(v.lights.length, 1); assert.deepStrictEqual(v.shadows, [{ frame: 3, mode: 1, distance: 0.25 }]);
        assert.deepStrictEqual(v.props, [{ frame: 0, show: true, ik: [{ name: 'IK', on: false }] }]);
        assert.strictEqual(v.kind, 'motion'); assert.deepStrictEqual(v.warnings, []);
        // Art der Datei
        assert.strictEqual(parseVmd(writeVmd({ cameras: [{ frame: 0, distance: -10 }] })).kind, 'camera');
        assert.strictEqual(parseVmd(writeVmd({ bones: [{ name: 'Stuhl', frame: 0 }, { name: 'Sitz', frame: 0 }] })).kind, 'prop');
        assert.strictEqual(parseVmd(writeVmd({ morphs: [{ name: 'a', frame: 0, weight: 1 }] })).kind, 'motion');
        assert.strictEqual(parseVmd(writeVmd({})).kind, 'empty');
        // Version 1 (Modellname 10 Byte), Datei endet nach den Knochen / Kamera (alte Dateien), Anhang hinter dem Ende wird ignoriert
        const v1 = parseVmd(writeVmd({ v1: true, model: 'Alt', bones: [{ name: 'センター', frame: 2 }] })); assert.strictEqual(v1.header.version, 1); assert.strictEqual(v1.bones[0].name, 'センター'); assert.strictEqual(v1.model, 'Alt');
        assert.strictEqual(parseVmd(writeVmd({ stopAfterBones: true, bones: [{ name: 'A', frame: 1 }] })).bones.length, 1);
        assert.strictEqual(parseVmd(writeVmd({ noTail: true, cameras: [{ frame: 1, distance: -3 }] })).cameras.length, 1);
        assert.strictEqual(parseVmd(Buffer.concat([buf, Buffer.from('Zusatz')])).bones.length, 4);
        // Uint8Array / ArrayBuffer als Eingabe
        assert.strictEqual(parseVmd(new Uint8Array(buf)).bones.length, 4); assert.strictEqual(parseVmd(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)).bones.length, 4);
    });

    test('9.5.1 VMD: kaputte, abgeschnittene und unplausible Dateien werden mit deutscher Meldung abgelehnt', () => {
        const ok = writeVmd({ bones: [{ name: 'センター', frame: 0 }, { name: '頭', frame: 5 }], morphs: [{ name: 'm', frame: 0, weight: 1 }], cameras: [{ frame: 0, distance: -1 }] });
        const bad = (b, re) => assert.throws(() => parseVmd(b), e => e instanceof Error && re.test(e.message), 'erwartet: ' + re);
        bad(null, /Keine VMD-Daten/); bad(Buffer.alloc(0), /zu kurz/); bad(Buffer.alloc(100, 7), /Kennung/);
        bad(Buffer.from('Vocaloid Motion Data 0002'), /zu kurz/);
        bad(ok.subarray(0, 44), /Kopf|unvollständig|Knochen/);                                   // Kopf ok, Zähler fehlt
        bad(ok.subarray(0, 54 + 111 + 50), /abgeschnitten/);                                      // mitten im 2. Knochen
        bad(ok.subarray(0, 54 + 222 + 4 + 10), /abgeschnitten/);                                  // mitten im Morph
        const cutCam = ok.subarray(0, 54 + 222 + 4 + 23 + 4 + 30); bad(cutCam, /abgeschnitten/);   // mitten in der Kamera
        const huge = Buffer.from(ok); huge.writeUInt32LE(0xffffffff, 50); bad(huge, /unplausibel|Anzahl/);   // absurder Zähler
        const big = Buffer.from(ok); big.writeUInt32LE(100000, 50); bad(big, /abgeschnitten/);              // Zähler größer als die Datei
        const nan = Buffer.from(ok); nan.writeFloatLE(NaN, 54 + 19); bad(nan, /ungültige Zahl/);
        bad({ length: 3 }, /Keine VMD-Daten/);
        // zu groß: ohne echte 64 MB zu belegen – gefälschte Länge
        assert.throws(() => parseVmd(new Proxy(Buffer.alloc(64), { get: (t, k) => k === 'length' ? 70 * 1024 * 1024 : t[k] })), /zu groß/);
        // kaputter optionaler Teil (Licht-Anzahl zu groß): Rest bleibt nutzbar, Warnung
        const tail = Buffer.from(writeVmd({ bones: [{ name: 'センター', frame: 0 }] })); tail.writeUInt32LE(9999, tail.length - 12);
        const w = parseVmd(tail); assert.strictEqual(w.bones.length, 1); assert.ok(w.warnings.length >= 1);
    });

    test('9.5.1 VMD: Bézier – Standardkurve (20,20,107,107) = linear, Kurvenform, Randwerte, Steuerwerte außerhalb 0..127 geklemmt', () => {
        const lin = bezier(20, 20, 107, 107);
        for (let i = 0; i <= 20; i++) near(lin(i / 20), i / 20, 1e-9, 'linear');
        const ease = bezier(64, 0, 64, 127);   // MMD-Voreinstellung „sanft“: S-Kurve
        near(ease(0), 0); near(ease(1), 1); near(ease(0.5), 0.5, 0.02);
        assert.ok(ease(0.1) < 0.1 && ease(0.9) > 0.9, 'Anfang langsam, Ende langsam');
        let p = 0; for (let i = 1; i <= 100; i++) { const y = ease(i / 100); assert.ok(y >= p - 1e-9, 'monoton'); p = y; }
        const slow = bezier(127, 0, 127, 0);   // sehr stark: bleibt in 0..1 und endet bei 1
        for (let i = 0; i <= 50; i++) { const y = slow(i / 50); assert.ok(y >= -1e-6 && y <= 1 + 1e-6); }
        near(slow(1), 1); near(bezier(200, 0, 255, 127)(0.5), bezier(127, 0, 127, 127)(0.5), 1e-9);
    });

    test('9.5.1 VMD: Slerp – kürzester Weg, Halbzeit, Endpunkte, Null-Quaternion', () => {
        const a = qz(0.2), b = qz(1.2);
        near(qAngle(slerp(a, b, 0.5), qz(0.7)), 0, 1e-6); near(qAngle(slerp(a, b, 0), a), 0, 1e-6); near(qAngle(slerp(a, b, 1), b), 0, 1e-6);
        // b und −b sind dieselbe Drehung: es darf kein Umweg über die lange Seite genommen werden
        const nb = b.map(x => -x);
        const mid = slerp(a, nb, 0.5); near(qAngle(mid, qz(0.7)), 0, 1e-6);
        // fast gegenüberliegend (kürzester Weg < 180°): 170° statt −190°
        const m2 = slerp(qz(0), qz(Math.PI * 2 - 0.2), 0.5); near(qAngle(m2, qz(-0.1)), 0, 1e-6);
        near(Math.hypot(...slerp(a, b, 0.3)), 1, 1e-9);
        assert.deepStrictEqual(slerp([0, 0, 0, 0], [0, 0, 0, 0], 0.5), [0, 0, 0, 1]);
    });

    test('9.5.1 VMD: Sampler – 30 fps, Klemmen an den Enden, Position/Drehung mit Kurve, Morphs linear, Kamera, doppelte Frames', () => {
        const buf = writeVmd({
            bones: [
                { name: 'センター', frame: 30, pos: [0, 0, 0], rot: [0, 0, 0, 1] },
                { name: 'センター', frame: 60, pos: [3, 6, 9], rot: qz(1), interp: interpOf(0, 64, 0, 64, 127) },   // X mit S-Kurve, Rest linear
                { name: '頭', frame: 0, pos: [1, 1, 1] }, { name: '頭', frame: 90, pos: [1, 1, 1] }, { name: '頭', frame: 90, pos: [2, 2, 2] }],
            morphs: [{ name: 'M', frame: 0, weight: 0 }, { name: 'M', frame: 30, weight: 1 }],
            cameras: [{ frame: 0, distance: -10, pos: [0, 0, 0], fov: 30 }, { frame: 30, distance: -20, pos: [3, 0, 0], rot: [0, 1, 0], fov: 60 }]
        });
        const s = createSampler(parseVmd(buf));
        assert.strictEqual(s.fps, 30); assert.strictEqual(s.duration, 3); assert.deepStrictEqual(s.boneNames.sort(), ['センター', '頭'].sort());
        // vor dem ersten Schlüsselbild halten, nach dem letzten halten (keine Extrapolation)
        assert.deepStrictEqual(s.bonesAt(0).get('センター').pos, [0, 0, 0]); assert.deepStrictEqual(s.bonesAt(-5).get('センター').pos, [0, 0, 0]);
        assert.deepStrictEqual(s.bonesAt(99).get('センター').pos, [3, 6, 9]); near(qAngle(s.bonesAt(99).get('センター').rot, qz(1)), 0, 1e-6);
        // Mitte (Frame 45): X mit S-Kurve = Mitte; Y/Z linear; Drehung halber Winkel
        const m = s.bonesAt(1.5).get('センター'); near(m.pos[0], 1.5, 0.05); near(m.pos[1], 3, 1e-6); near(m.pos[2], 4.5, 1e-6); near(qAngle(m.rot, qz(0.5)), 0, 1e-6);
        // Viertel (Frame 37.5): X hinkt wegen der S-Kurve hinter der linearen Linie her, Y nicht
        const q = s.bonesAt(37.5 / 30).get('センター'); assert.ok(q.pos[0] < 0.75 && q.pos[0] > 0, 'X sanft'); near(q.pos[1], 1.5, 1e-6);
        // doppelter Frame 90: der spätere gilt
        assert.deepStrictEqual(s.bonesAt(3).get('頭').pos, [2, 2, 2]);
        // Morph: linear
        near(s.morphsAt(0.5).get('M'), 0.5, 1e-6); near(s.morphsAt(5).get('M'), 1);
        // Kamera
        const c = s.cameraAt(0.5); near(c.distance, -15, 1e-4); near(c.pos[0], 1.5, 1e-4); near(c.rot[1], 0.5, 1e-6); near(c.fov, 45, 1e-4); assert.strictEqual(c.ortho, false);
        assert.deepStrictEqual(s.cameraAt(9).pos, [3, 0, 0]); assert.strictEqual(createSampler(parseVmd(writeVmd({ bones: [{ name: 'A', frame: 0 }] }))).cameraAt(1), null);
        // leere Datei und unsinnige Zeit
        const e = createSampler(parseVmd(writeVmd({}))); assert.strictEqual(e.duration, 0); assert.strictEqual(e.bonesAt(1).size, 0);
        assert.doesNotThrow(() => { s.bonesAt(NaN); s.bonesAt(Infinity); s.bonesAt(undefined); });
        // Drehung nimmt den kürzesten Weg, auch wenn die Datei das negierte Quaternion enthält
        const sh = createSampler(parseVmd(writeVmd({ bones: [{ name: 'A', frame: 0, rot: qz(0.2) }, { name: 'A', frame: 30, rot: qz(1.2).map(x => -x) }] })));
        near(qAngle(sh.bonesAt(0.5).get('A').rot, qz(0.7)), 0, 1e-6);
    });

    test('9.5.1 VMD: BONES-Liste für die Oberfläche (japanisch + Umschrift + englisch, keine Doppelten)', () => {
        assert.ok(BONES.length >= 40); const names = new Set(BONES.map(b => b.name)); assert.strictEqual(names.size, BONES.length);
        for (const b of BONES) assert.ok(b.name && b.romaji && b.en, b.name);
        for (const n of ['センター', '頭', '左足', '右足', '上半身']) assert.ok(names.has(n) || [...names].some(x => x.includes(n)), n);
    });

    test('9.5.1 VMD: echte Beispiel-Dateien (nur wenn vorhanden) – Zähler, Art, Bézier glatt, Sampler stetig, schnell', () => {
        const motion = sample('motion.vmd'), cam = sample('camera.vmd'), prop = sample('chair.vmd');
        if (!motion && !cam && !prop) return;   // Dritt-Material liegt nicht im Git – ohne Dateien nichts zu prüfen
        const t0 = Date.now();
        if (prop) { const v = parseVmd(prop); assert.strictEqual(v.kind, 'prop'); assert.ok(v.bones.length > 0 && v.props.length > 0); const s = createSampler(v); assert.ok(s.duration > 0); s.bonesAt(1); }
        if (cam) {
            const v = parseVmd(cam); assert.strictEqual(v.kind, 'camera'); assert.ok(v.cameras.length > 0); const s = createSampler(v);
            assert.strictEqual(v.cameras[0].interp.length, 24);
            // Standardkamerakurve (20,107,20,107 je Kanal) = linear: die Mitte zwischen zwei Schlüsselbildern liegt in der Mitte
            const [a, b] = v.cameras.slice().sort((x, y) => x.frame - y.frame); if (b.interp.slice(0, 4).join() === '20,107,20,107' && b.interp.slice(16, 20).join() === '20,107,20,107') {
                const c = s.cameraAt((a.frame + b.frame) / 2 / 30); near(c.distance, (a.distance + b.distance) / 2, 1e-3);
            }
            let prev = null; for (let t = 0; t < s.duration; t += 1 / 60) { const c = s.cameraAt(t); assert.ok(Number.isFinite(c.distance) && c.pos.every(Number.isFinite) && c.rot.every(Number.isFinite)); prev = c; }
        }
        if (motion) {
            const v = parseVmd(motion); assert.strictEqual(v.kind, 'motion'); assert.ok(v.bones.length > 1000 && v.morphs.length > 0);
            assert.ok(v.bones.some(b => b.name === 'センター'), 'Shift-JIS: センター gefunden');
            // Bézier-Bytes: an den gelesenen Stellen (Kanal-Zeilen ab 0/16/32/48, Schritt 4) liegen nur Werte 0..127 – die Reste der versetzten Zeilen dürfen darüber liegen
            let bytes = 0; for (const b of v.bones) for (let ch = 0; ch < 4; ch++) for (let k = 0; k < 16; k += 4) { bytes++; assert.ok(b.interp[ch * 16 + k] <= 127, 'Bézier-Byte außerhalb 0..127'); }
            assert.ok(bytes > 4000);
            const s = createSampler(v); assert.ok(s.duration > 10 && s.boneNames.length > 20);
            // Stetigkeit: in 1/120-s-Schritten keine Sprünge (Position < 3 Einheiten, Drehung < 1 rad) und überall endliche Werte
            let prev = null;
            for (let t = 0; t < Math.min(s.duration, 8); t += 1 / 120) {
                const m = s.bonesAt(t);
                if (prev) for (const [k, a] of m) {
                    const p = prev.get(k); assert.ok(a.pos.every(Number.isFinite) && a.rot.every(Number.isFinite), k);
                    assert.ok(Math.hypot(a.pos[0] - p.pos[0], a.pos[1] - p.pos[1], a.pos[2] - p.pos[2]) < 3, 'Positionssprung ' + k + ' t=' + t);
                    assert.ok(qAngle(a.rot, p.rot) < 1, 'Drehungssprung ' + k + ' t=' + t);
                }
                prev = m;
            }
            // an Schlüsselbildern genau der Schlüsselwert
            const kb = v.bones.find(b => b.name === 'センター' && b.frame > 100); const at = s.bonesAt(kb.frame / 30).get('センター');
            const last = v.bones.filter(b => b.name === 'センター' && b.frame === kb.frame).pop(); near(at.pos[0], last.pos[0], 1e-5); near(at.pos[1], last.pos[1], 1e-5);
            s.morphsAt(5);
        }
        assert.ok(Date.now() - t0 < 2000, 'zu langsam: ' + (Date.now() - t0) + ' ms');
    });
};

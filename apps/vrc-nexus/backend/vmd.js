'use strict';
/**
 * VMD-Leser + Bézier-Sampler (MikuMikuDance-Bewegungsdateien) – 9.5.1 Tanz-Studio.
 *
 * Eigene Umsetzung nach dem öffentlich dokumentierten Dateiaufbau (Binärformat, kleine Endian). Zum Verständnis
 * wurden nur Beschreibungen des Formats und die Funktionsweise von UnityMMDConverter / MMD6UnityTool gelesen,
 * Code wurde nicht übernommen. MMD4Mecanim wird nicht verwendet.
 *
 * Aufbau (alles little-endian):
 *   Kopf 30 Byte ("Vocaloid Motion Data 0002"; Version 1: "Vocaloid Motion Data file"), Modellname 20 Byte (V2) / 10 Byte (V1)
 *   Knochen: Anzahl u32, je 111 Byte  = Name[15] Frame u32 Pos 3×f32 Rot(x,y,z,w) 4×f32 Interpolation[64]
 *   Morphs : Anzahl u32, je 23 Byte   = Name[15] Frame u32 Gewicht f32
 *   Kamera : Anzahl u32, je 61 Byte   = Frame u32 Abstand f32 Pos 3×f32 Rot(Euler) 3×f32 Interpolation[24] Blickwinkel u32 Ortho u8
 *   Licht  : Anzahl u32, je 28 Byte   = Frame u32 Farbe 3×f32 Richtung 3×f32                 (optional)
 *   Schatten: Anzahl u32, je 9 Byte   = Frame u32 Modus u8 Abstand f32                       (optional)
 *   Eigenschaften (Anzeige/IK): Anzahl u32, je Frame u32 Anzeige u8 IK-Anzahl u32 + IK×(Name[20] an u8)  (optional)
 * Namen sind Shift-JIS, mit NUL beendet (oft mit 0xFD aufgefüllt).
 *
 * Bézier-Byte-Reihenfolge (empirisch an echten Dateien geprüft, siehe Test „Bézier-Kurven glatt“):
 *   Knochen (64 Byte): Kanal-Zeilen mit Schrittweite 16: X ab 0, Y ab 16, Z ab 32, Rotation ab 48;
 *   je Kanal x1 = [k+0], y1 = [k+4], x2 = [k+8], y2 = [k+12]. MMD schreibt die 16 Werte der ersten Zeile
 *   um je ein Byte verschoben nochmals in die Zeilen 2–4, und überschreibt in der ersten Zeile die Bytes 2/3
 *   (Z-x1, Rot-x1) teils mit Physik-Kennzeichen – die versetzten Zeilen sind darum die verlässliche Quelle.
 *   Kamera (24 Byte): je Kanal 4 Byte [x1, x2, y1, y2] in der Reihenfolge X, Y, Z, Rotation, Abstand, Blickwinkel.
 * Die Kurve eines Schlüsselbildes beschreibt den Übergang VOM vorherigen ZU diesem Schlüsselbild.
 */

const MAX_FILE = 64 * 1024 * 1024;
const MAX_COUNT = 5000000;
const FPS = 30;

/** Gemeinsame MMD-Knochen (japanisch) mit Beschriftung für die Oberfläche */
const BONES = [
    { name: '全ての親', romaji: 'Subete no Oya', en: 'Parent (root)', group: 'root' },
    { name: 'センター', romaji: 'Center', en: 'Center', group: 'root' },
    { name: 'グルーブ', romaji: 'Groove', en: 'Groove', group: 'root' },
    { name: '腰', romaji: 'Koshi', en: 'Waist', group: 'torso' },
    { name: '下半身', romaji: 'Kahanshin', en: 'Lower body', group: 'torso' },
    { name: '上半身', romaji: 'Jouhanshin', en: 'Upper body', group: 'torso' },
    { name: '上半身2', romaji: 'Jouhanshin 2', en: 'Upper body 2 (chest)', group: 'torso' },
    { name: '首', romaji: 'Kubi', en: 'Neck', group: 'head' },
    { name: '頭', romaji: 'Atama', en: 'Head', group: 'head' },
    { name: '両目', romaji: 'Ryoume', en: 'Both eyes', group: 'head' },
    { name: '左目', romaji: 'Hidari me', en: 'Left eye', group: 'head' },
    { name: '右目', romaji: 'Migi me', en: 'Right eye', group: 'head' },
    { name: '左肩', romaji: 'Hidari kata', en: 'Left shoulder', group: 'arm' },
    { name: '左腕', romaji: 'Hidari ude', en: 'Left upper arm', group: 'arm' },
    { name: '左腕捩', romaji: 'Hidari udenejiri', en: 'Left arm twist', group: 'arm' },
    { name: '左ひじ', romaji: 'Hidari hiji', en: 'Left elbow', group: 'arm' },
    { name: '左手捩', romaji: 'Hidari tenejiri', en: 'Left wrist twist', group: 'arm' },
    { name: '左手首', romaji: 'Hidari tekubi', en: 'Left wrist', group: 'arm' },
    { name: '右肩', romaji: 'Migi kata', en: 'Right shoulder', group: 'arm' },
    { name: '右腕', romaji: 'Migi ude', en: 'Right upper arm', group: 'arm' },
    { name: '右腕捩', romaji: 'Migi udenejiri', en: 'Right arm twist', group: 'arm' },
    { name: '右ひじ', romaji: 'Migi hiji', en: 'Right elbow', group: 'arm' },
    { name: '右手捩', romaji: 'Migi tenejiri', en: 'Right wrist twist', group: 'arm' },
    { name: '右手首', romaji: 'Migi tekubi', en: 'Right wrist', group: 'arm' },
    { name: '左足', romaji: 'Hidari ashi', en: 'Left thigh', group: 'leg' },
    { name: '左ひざ', romaji: 'Hidari hiza', en: 'Left knee', group: 'leg' },
    { name: '左足首', romaji: 'Hidari ashikubi', en: 'Left ankle', group: 'leg' },
    { name: '左つま先', romaji: 'Hidari tsumasaki', en: 'Left toe', group: 'leg' },
    { name: '右足', romaji: 'Migi ashi', en: 'Right thigh', group: 'leg' },
    { name: '右ひざ', romaji: 'Migi hiza', en: 'Right knee', group: 'leg' },
    { name: '右足首', romaji: 'Migi ashikubi', en: 'Right ankle', group: 'leg' },
    { name: '右つま先', romaji: 'Migi tsumasaki', en: 'Right toe', group: 'leg' },
    { name: '左足ＩＫ', romaji: 'Hidari ashi IK', en: 'Left foot IK', group: 'ik' },
    { name: '右足ＩＫ', romaji: 'Migi ashi IK', en: 'Right foot IK', group: 'ik' },
    { name: '左つま先ＩＫ', romaji: 'Hidari tsumasaki IK', en: 'Left toe IK', group: 'ik' },
    { name: '右つま先ＩＫ', romaji: 'Migi tsumasaki IK', en: 'Right toe IK', group: 'ik' },
    { name: '左親指０', romaji: 'Hidari oyayubi 0', en: 'Left thumb 0', group: 'finger' },
    { name: '左人指１', romaji: 'Hidari hitosashi 1', en: 'Left index 1', group: 'finger' },
    { name: '左中指１', romaji: 'Hidari nakayubi 1', en: 'Left middle 1', group: 'finger' },
    { name: '左薬指１', romaji: 'Hidari kusuriyubi 1', en: 'Left ring 1', group: 'finger' },
    { name: '左小指１', romaji: 'Hidari koyubi 1', en: 'Left little 1', group: 'finger' },
    { name: '右親指０', romaji: 'Migi oyayubi 0', en: 'Right thumb 0', group: 'finger' },
    { name: '右人指１', romaji: 'Migi hitosashi 1', en: 'Right index 1', group: 'finger' },
    { name: '右中指１', romaji: 'Migi nakayubi 1', en: 'Right middle 1', group: 'finger' },
    { name: '右薬指１', romaji: 'Migi kusuriyubi 1', en: 'Right ring 1', group: 'finger' },
    { name: '右小指１', romaji: 'Migi koyubi 1', en: 'Right little 1', group: 'finger' }
];
// Knochen, die nur ein Mensch-Modell hat (ohne Wurzel/Center – die haben auch Requisiten)
const HUMANOID = new Set(BONES.filter(b => b.group !== 'root').map(b => b.name));

const fail = m => { throw new Error(m); };

/* ---------- Namen (Shift-JIS) ---------- */
let sjis = null; let sjisTried = false;
function decoder() {
    if (!sjisTried) {
        sjisTried = true;
        try { sjis = new TextDecoder('shift_jis'); } catch (_) { sjis = null; }   // z. B. Android-Build ohne volle ICU-Daten
    }
    return sjis;
}
/** Name aus rohen Bytes: bis zum ersten NUL, Shift-JIS; ohne Decoder als Hex mit Vorsatz „x:“ */
function decodeName(bytes) {
    let n = 0; while (n < bytes.length && bytes[n] !== 0) n++;
    if (!n) return '';
    const raw = bytes.subarray(0, n);
    const d = decoder();
    if (d) return d.decode(raw).replace(/[\u0000-\u001f�]/g, '').trim();
    return 'x:' + Buffer.from(raw).toString('hex');
}
const nameCache = new Map();
function nameAt(buf, off, len) {
    // Schlüssel aus den rohen Bytes bis NUL (viele Schlüsselbilder haben denselben Namen)
    let n = 0; while (n < len && buf[off + n] !== 0) n++;
    const key = buf.latin1Slice(off, off + n);
    let v = nameCache.get(key);
    if (v === undefined) { v = decodeName(buf.subarray(off, off + n)); if (nameCache.size > 5000) nameCache.clear(); nameCache.set(key, v); }
    return v;
}

/* ---------- Leser ---------- */
function parseVmd(input) {
    if (!input) fail('Keine VMD-Daten übergeben.');
    const buf = Buffer.isBuffer(input) ? input : (input instanceof ArrayBuffer ? Buffer.from(input) : (ArrayBuffer.isView(input) ? Buffer.from(input.buffer, input.byteOffset, input.byteLength) : null));
    if (!buf) fail('Keine VMD-Daten übergeben.');
    if (buf.length > MAX_FILE) fail('VMD-Datei zu groß (höchstens 64 MB).');
    if (buf.length < 30 + 10 + 4) fail('Keine gültige VMD-Datei: zu kurz.');
    if (buf.latin1Slice(0, 20) !== 'Vocaloid Motion Data') fail('Keine gültige VMD-Datei: Kennung „Vocaloid Motion Data“ fehlt.');
    const magic = buf.latin1Slice(0, 30).replace(/\u0000.*$/s, '');
    const v1 = /file\s*$/i.test(magic) || !/0002/.test(magic);
    const nameLen = v1 ? 10 : 20;
    let o = 30;
    if (buf.length < o + nameLen + 4) fail('Keine gültige VMD-Datei: Kopf unvollständig.');
    const model = nameAt(buf, o, nameLen); o += nameLen;
    const warnings = [];

    /** Abschnitt: Anzahl lesen und prüfen, dass count×size in die Datei passt */
    const section = (label, size, required) => {
        if (o + 4 > buf.length) { if (required) fail('Beschädigte VMD-Datei: Abschnitt „' + label + '“ fehlt.'); return 0; }
        const n = buf.readUInt32LE(o); o += 4;
        if (n > MAX_COUNT) fail('Beschädigte VMD-Datei: unplausible Anzahl bei „' + label + '“ (' + n + ').');
        if (o + n * size > buf.length) fail('Beschädigte VMD-Datei: Abschnitt „' + label + '“ ist abgeschnitten (' + n + ' Einträge erwartet).');
        return n;
    };
    const f32 = () => { const v = buf.readFloatLE(o); o += 4; return v; };
    const finite = (arr, label) => { for (const x of arr) if (!Number.isFinite(x)) fail('Beschädigte VMD-Datei: ungültige Zahl bei „' + label + '“.'); return arr; };

    const bones = [];
    const nb = section('Knochen', 111, true);
    for (let i = 0; i < nb; i++) {
        const name = nameAt(buf, o, 15);
        const frame = buf.readUInt32LE(o + 15);
        const pos = finite([buf.readFloatLE(o + 19), buf.readFloatLE(o + 23), buf.readFloatLE(o + 27)], 'Knochen-Position');
        const rot = finite([buf.readFloatLE(o + 31), buf.readFloatLE(o + 35), buf.readFloatLE(o + 39), buf.readFloatLE(o + 43)], 'Knochen-Drehung');
        const interp = new Uint8Array(64); interp.set(buf.subarray(o + 47, o + 111));
        bones.push({ name, frame, pos, rot, interp });
        o += 111;
    }

    const morphs = [];
    const nm = section('Morphs', 23, false);
    for (let i = 0; i < nm; i++) {
        const name = nameAt(buf, o, 15);
        const frame = buf.readUInt32LE(o + 15);
        const weight = buf.readFloatLE(o + 19);
        if (!Number.isFinite(weight)) fail('Beschädigte VMD-Datei: ungültiges Morph-Gewicht.');
        morphs.push({ name, frame, weight }); o += 23;
    }

    const cameras = [];
    const nc = section('Kamera', 61, false);
    for (let i = 0; i < nc; i++) {
        const frame = buf.readUInt32LE(o); o += 4;
        const distance = f32();
        const pos = finite([f32(), f32(), f32()], 'Kamera-Position');
        const rot = finite([f32(), f32(), f32()], 'Kamera-Drehung');
        if (!Number.isFinite(distance)) fail('Beschädigte VMD-Datei: ungültiger Kamera-Abstand.');
        const interp = new Uint8Array(24); interp.set(buf.subarray(o, o + 24)); o += 24;
        const fov = buf.readUInt32LE(o); o += 4;
        const ortho = buf[o] !== 0; o += 1;
        cameras.push({ frame, distance, pos, rot, interp, fov, ortho });
    }

    // Licht, Schatten, Anzeige/IK: optional; ist etwas davon kaputt, bleibt der Rest der Datei nutzbar
    const lights = []; const shadows = []; const props = [];
    try {
        const nl = section('Licht', 28, false);
        for (let i = 0; i < nl; i++) { const frame = buf.readUInt32LE(o); o += 4; lights.push({ frame, color: [f32(), f32(), f32()], pos: [f32(), f32(), f32()] }); }
        const ns = section('Selbstschatten', 9, false);
        for (let i = 0; i < ns; i++) { const frame = buf.readUInt32LE(o); const mode = buf[o + 4]; o += 5; shadows.push({ frame, mode, distance: f32() }); }
        const np = section('Eigenschaften', 9, false);
        for (let i = 0; i < np; i++) {
            if (o + 9 > buf.length) fail('abgeschnitten');
            const frame = buf.readUInt32LE(o); const show = buf[o + 4] !== 0; const nik = buf.readUInt32LE(o + 5); o += 9;
            if (nik > 10000 || o + nik * 21 > buf.length) fail('abgeschnitten');
            const ik = [];
            for (let k = 0; k < nik; k++) { ik.push({ name: nameAt(buf, o, 20), on: buf[o + 20] !== 0 }); o += 21; }
            props.push({ frame, show, ik });
        }
    } catch (e) { warnings.push('Optionale Abschnitte (Licht/Schatten/Anzeige) unvollständig: ' + e.message); }

    // Art der Datei: Kamera / Tanz (Knochen eines Menschen oder Morphs) / Requisite (nur Objekt-Knochen)
    let kind = 'empty';
    if (cameras.length && !bones.length) kind = 'camera';
    else if (new Set(bones.map(b => b.name).filter(n => HUMANOID.has(n))).size >= 2 || (morphs.length && !bones.length)) kind = 'motion';
    else if (bones.length) kind = 'prop';
    else if (cameras.length) kind = 'camera';
    else if (morphs.length) kind = 'motion';

    return { header: { magic, version: v1 ? 1 : 2, size: buf.length }, model, bones, morphs, cameras, lights, shadows, props, kind, warnings };
}

/* ---------- Bézier ---------- */
/** Kurve aus zwei Steuerpunkten (0..127) → Funktion x∈[0,1] → y; MMD-Kurve mit P0=(0,0), P3=(1,1) */
function bezier(x1, y1, x2, y2) {
    const c = v => Math.min(127, Math.max(0, v)) / 127;
    const ax = c(x1), ay = c(y1), bx = c(x2), by = c(y2);
    if (ax === ay && bx === by) return x => x;   // gerade Linie (Standard 20,20,107,107 ist exakt linear)
    const cx = 3 * ax, bxx = 3 * (bx - ax) - cx, axx = 1 - cx - bxx;
    const cy = 3 * ay, byy = 3 * (by - ay) - cy, ayy = 1 - cy - byy;
    const X = s => ((axx * s + bxx) * s + cx) * s;
    const Y = s => ((ayy * s + byy) * s + cy) * s;
    const dX = s => (3 * axx * s + 2 * bxx) * s + cx;
    return x => {
        if (x <= 0) return 0; if (x >= 1) return 1;
        let s = x;
        for (let i = 0; i < 8; i++) {   // Newton
            const e = X(s) - x; if (Math.abs(e) < 1e-10) return Y(s);
            const d = dX(s); if (Math.abs(d) < 1e-6) break;
            s -= e / d;
        }
        let lo = 0, hi = 1; s = Math.min(1, Math.max(0, s));
        for (let i = 0; i < 40; i++) {   // Bisektion als Rückfall
            const e = X(s) - x; if (Math.abs(e) < 1e-10) break;
            if (e > 0) hi = s; else lo = s;
            s = (lo + hi) / 2;
        }
        return Y(s);
    };
}
const curveCache = new Map();
function cachedCurve(a, b, c, d) {
    const k = a | (b << 7) | (c << 14) | (d << 21);
    let f = curveCache.get(k);
    if (!f) { f = bezier(a, b, c, d); if (curveCache.size > 20000) curveCache.clear(); curveCache.set(k, f); }
    return f;
}
/** Knochen-Kurve je Kanal (0 X, 1 Y, 2 Z, 3 Drehung) aus den 64 Byte */
function boneCurve(it, ch) { const k = ch * 16; return cachedCurve(it[k] & 127, it[k + 4] & 127, it[k + 8] & 127, it[k + 12] & 127); }
/** Kamera-Kurve je Kanal (0 X, 1 Y, 2 Z, 3 Drehung, 4 Abstand, 5 Blickwinkel) aus den 24 Byte [x1,x2,y1,y2] */
function camCurve(it, ch) { const k = ch * 4; return cachedCurve(it[k] & 127, it[k + 2] & 127, it[k + 1] & 127, it[k + 3] & 127); }

/* ---------- Quaternionen ---------- */
function qnorm(q) {
    const l = Math.hypot(q[0], q[1], q[2], q[3]);
    return l < 1e-9 ? [0, 0, 0, 1] : [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
/** Slerp auf dem kürzesten Weg (bei dot < 0 wird ein Ende negiert) */
function slerp(a, b, t) {
    a = qnorm(a); b = qnorm(b);
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = [-b[0], -b[1], -b[2], -b[3]]; d = -d; }
    let wa, wb;
    if (d > 0.9995) { wa = 1 - t; wb = t; }
    else { const th = Math.acos(Math.min(1, d)), s = Math.sin(th); wa = Math.sin((1 - t) * th) / s; wb = Math.sin(t * th) / s; }
    return qnorm([wa * a[0] + wb * b[0], wa * a[1] + wb * b[1], wa * a[2] + wb * b[2], wa * a[3] + wb * b[3]]);
}

/* ---------- Sampler ---------- */
/** Index des letzten Schlüsselbildes mit frame <= f (oder -1) */
function lastAtOrBefore(keys, f) {
    let lo = 0, hi = keys.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (keys[m].frame <= f) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
}
function tracks(list) {
    const m = new Map();
    for (const k of list) { let a = m.get(k.name); if (!a) m.set(k.name, a = []); a.push(k); }
    for (const a of m.values()) {
        a.sort((x, y) => x.frame - y.frame);
        for (let i = a.length - 1; i > 0; i--) if (a[i].frame === a[i - 1].frame) a.splice(i - 1, 1);   // doppelte Frames: das spätere gilt
    }
    return m;
}
const lerp = (a, b, t) => a + (b - a) * t;

function createSampler(v) {
    if (!v || !Array.isArray(v.bones)) fail('Ungültige VMD-Daten für den Sampler.');
    const bt = tracks(v.bones), mt = tracks(v.morphs || []);
    const cams = (v.cameras || []).slice().sort((a, b) => a.frame - b.frame).filter((c, i, a) => !i || c.frame !== a[i - 1].frame);
    let last = 0;
    for (const a of bt.values()) last = Math.max(last, a[a.length - 1].frame);
    for (const a of mt.values()) last = Math.max(last, a[a.length - 1].frame);
    if (cams.length) last = Math.max(last, cams[cams.length - 1].frame);
    const frameOf = t => { const f = Number(t) * FPS; return Number.isFinite(f) ? Math.max(0, f) : 0; };

    function bonesAt(t) {
        const f = frameOf(t), out = new Map();
        for (const [name, a] of bt) {
            const i = lastAtOrBefore(a, f);
            if (i < 0) { out.set(name, { pos: a[0].pos.slice(), rot: qnorm(a[0].rot) }); continue; }   // vor dem ersten Schlüsselbild: halten
            const k0 = a[i];
            if (i === a.length - 1 || f <= k0.frame) { out.set(name, { pos: k0.pos.slice(), rot: qnorm(k0.rot) }); continue; }   // nach dem letzten: halten
            const k1 = a[i + 1], u = (f - k0.frame) / (k1.frame - k0.frame), it = k1.interp;
            out.set(name, {
                pos: [lerp(k0.pos[0], k1.pos[0], boneCurve(it, 0)(u)), lerp(k0.pos[1], k1.pos[1], boneCurve(it, 1)(u)), lerp(k0.pos[2], k1.pos[2], boneCurve(it, 2)(u))],
                rot: slerp(k0.rot, k1.rot, boneCurve(it, 3)(u))
            });
        }
        return out;
    }
    function morphsAt(t) {
        const f = frameOf(t), out = new Map();
        for (const [name, a] of mt) {
            const i = lastAtOrBefore(a, f);
            if (i < 0) { out.set(name, a[0].weight); continue; }
            const k0 = a[i];
            if (i === a.length - 1 || f <= k0.frame) { out.set(name, k0.weight); continue; }
            const k1 = a[i + 1];
            out.set(name, lerp(k0.weight, k1.weight, (f - k0.frame) / (k1.frame - k0.frame)));   // Morphs: linear (MMD kennt hier keine Kurve)
        }
        return out;
    }
    function cameraAt(t) {
        if (!cams.length) return null;
        const f = frameOf(t), i = lastAtOrBefore(cams, f);
        const pack = c => ({ distance: c.distance, pos: c.pos.slice(), rot: c.rot.slice(), fov: c.fov, ortho: c.ortho });
        if (i < 0) return pack(cams[0]);
        const k0 = cams[i];
        if (i === cams.length - 1 || f <= k0.frame) return pack(k0);
        const k1 = cams[i + 1], u = (f - k0.frame) / (k1.frame - k0.frame), it = k1.interp;
        const e = ch => camCurve(it, ch)(u);
        const r = e(3);
        return {
            distance: lerp(k0.distance, k1.distance, e(4)),
            pos: [lerp(k0.pos[0], k1.pos[0], e(0)), lerp(k0.pos[1], k1.pos[1], e(1)), lerp(k0.pos[2], k1.pos[2], e(2))],
            rot: [lerp(k0.rot[0], k1.rot[0], r), lerp(k0.rot[1], k1.rot[1], r), lerp(k0.rot[2], k1.rot[2], r)],
            fov: lerp(k0.fov, k1.fov, e(5)),
            ortho: k1.ortho
        };
    }
    return { duration: last / FPS, fps: FPS, frames: last, boneNames: [...bt.keys()], morphNames: [...mt.keys()], bonesAt, morphsAt, cameraAt };
}

module.exports = { parseVmd, createSampler, BONES, bezier, slerp, FPS, MAX_FILE };

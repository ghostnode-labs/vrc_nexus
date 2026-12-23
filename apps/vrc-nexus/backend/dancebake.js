'use strict';
/*
 * 9.5.2 💃 Tanz-Studio, Weg 2 – MMD-Tanz (.vmd) → Austausch-Datei „*.nexusdance.json“ für das Unity-Werkzeug
 * (apps/unity-tools) und die MMD-Station. Eigene Umsetzung für GhostNode Labs; Format: docs/nexusdance-format.md.
 *
 *   • Knochen: eigene Zuordnung MMD → Unity HumanBodyBones (Tabelle HUMAN unten) inkl. aller Finger. Twist-Knochen (腕捩/手捩)
 *     wirken über die Kette in Unterarm bzw. Hand mit, 上半身2 → Chest (UpperChest bleibt Ruhe), 両目 wirkt auf beide Augen
 *     (Augen optional, „Augen/Kiefer weglassen“ entfernt sie).
 *   • Bein-IK und Finger werden mit dem Skelett und IK-Löser aus backend/dance.js (SKEL_FULL, solvePose – derselbe Code wie
 *     die Live-Wiedergabe) je Bild eingebacken: Welt-Drehung jedes MMD-Knochens → Unity-Achsen (180° um Y) → lokale Drehung
 *     zum Humanoid-Eltern-Knochen. Ruhelage = MMD-Ruhehaltung (A-Haltung, alle Welt-Drehungen = Identität) → Ruhe gibt
 *     überall [0,0,0,1].
 *   • Hüft-Position normiert auf Körperhöhe 1,0 (MMD-Modell 20 Einheiten = 1,0), 30 Bilder/s über den Sampler aus vmd.js.
 *   • Morphs → Blendshapes über die eigene Tabelle backend/data/mmd-morphs.json (JP/EN/VRChat) + Überschreibungen, Werte
 *     0–1 begrenzt, je Ausdruck nur EINE Spur (Doppelte in mehreren Sprachen werden gemeldet).
 *   • Kamera-VMD → Block „camera“ (Ziel, Drehung, Abstand, Blickwinkel; ×0,08 m), Requisiten-VMD → Block „prop“.
 *   • Kamera-VMD → Kamerafahrt im Format des Foto-Studios (renderer/js/nexus-photocore.js), höchstens 60 Punkte.
 *
 * Studiert (nur zum Verstehen, kein Code übernommen): maoxig/UnityMMDConverter (Maßstab 0,08, Kamera-Kurven),
 * ShiinaRinne/MMD6UnityTool (Kamera-Aufbau Ziel → Abstand → Kamera), Stereoarts/SAFullBodyIK (Bein-IK-Idee, siehe dance.js).
 * Vorzeichen der Kamera-Drehung: an der Kamera-Datei der Besitzerin geprüft (Kamera bleibt über dem Boden).
 * MMD4Mecanim wird nie benutzt.
 */
const path = require('path');
const D = require('./dance');
const V = require('./vmd');
const PC = require('../renderer/js/nexus-photocore');
const { str, UserError } = require('./util');

const FPS = 30;
const MMD_TO_M = 0.08;              // Kamera/Requisite: MMD-Einheit → Meter (Figur 20 Einheiten ≈ 1,60 m)
const MAX_BYTES = 50 * 1024 * 1024; // Austausch-Datei höchstens
const WARN_BYTES = 20 * 1024 * 1024;
const MAX_VMD = 64 * 1024 * 1024;
const MAX_FRAMES = 30 * 60 * 30;    // 30 Minuten
const APP_NAME = 'VRC Nexus 9.5.2';
const ID = [0, 0, 0, 1];

let MORPHS = null;
function morphTable() {
    if (!MORPHS) { try { MORPHS = require('./data/mmd-morphs.json'); } catch (e) { MORPHS = { expressions: [] }; } }
    return MORPHS;
}

// ======================================================================= Knochen-Zuordnung MMD → Unity HumanBodyBones
/*
 * Eigene Tabelle: [Unity-Name, MMD-Knochen (Welt-Drehung), Humanoid-Eltern, Gruppe]. Die Twist-Knochen sind keine eigenen
 * Einträge: 左腕捩 liegt in der Kette zwischen 左腕 und 左ひじ, also steckt seine Drehung in LowerArm; 左手捩 entsprechend in
 * Hand. UpperChest wird nicht geschrieben (Unity lässt es in Ruhe; 上半身2 = Chest). Jaw gibt es in MMD-Tänzen nicht.
 */
const HUMAN = [['Hips', '下半身', null, 'body'], ['Spine', '上半身', 'Hips', 'body'], ['Chest', '上半身2', 'Spine', 'body'], ['Neck', '首', 'Chest', 'body'], ['Head', '頭', 'Neck', 'body']];
const FINGER_MAP = [['Thumb', '親指', ['０', '１', '２']], ['Index', '人指', ['１', '２', '３']], ['Middle', '中指', ['１', '２', '３']], ['Ring', '薬指', ['１', '２', '３']], ['Little', '小指', ['１', '２', '３']]];
const SEG = ['Proximal', 'Intermediate', 'Distal'];
for (const [side, s] of [['Left', '左'], ['Right', '右']]) {
    HUMAN.push([side + 'UpperLeg', s + '足', 'Hips', 'body'], [side + 'LowerLeg', s + 'ひざ', side + 'UpperLeg', 'body'], [side + 'Foot', s + '足首', side + 'LowerLeg', 'body'], [side + 'Toes', s + 'つま先', side + 'Foot', 'body']);
}
for (const [side, s] of [['Left', '左'], ['Right', '右']]) {
    HUMAN.push([side + 'Shoulder', s + '肩', 'Chest', 'body'], [side + 'UpperArm', s + '腕', side + 'Shoulder', 'body'], [side + 'LowerArm', s + 'ひじ', side + 'UpperArm', 'body'], [side + 'Hand', s + '手首', side + 'LowerArm', 'body']);
}
for (const [side, s] of [['Left', '左'], ['Right', '右']]) {
    for (const [f, jp, nums] of FINGER_MAP) {
        nums.forEach((n, i) => HUMAN.push([side + f + SEG[i], s + jp + n, i ? side + f + SEG[i - 1] : side + 'Hand', 'finger']));
    }
}
HUMAN.push(['LeftEye', '左目', 'Head', 'eye'], ['RightEye', '右目', 'Head', 'eye']);
const HUMAN_BY = new Map(HUMAN.map(h => [h[0], h]));
const EYE_Y = D.SKEL_FULL.bones[D.SKEL_FULL.idx.get('左目')].pos[1];   // Augenhöhe der Ruhelage (MMD-Einheiten)
const SK = D.SKEL_FULL;
const IDX = n => SK.idx.get(n);

// ======================================================================= kleine Helfer
const r5 = v => Math.round(v * 1e5) / 1e5 || 0;   // „|| 0“: nie -0
const r4 = v => Math.round(v * 1e4) / 1e4 || 0;
const toU = p => [-p[0], p[1], -p[2]];             // MMD → Unity: 180° um Y
const qU = q => [-q[0], q[1], -q[2], q[3]];
const clean = (v, n = 200) => str(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const truthy = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
function obj(v) {
    if (v && typeof v === 'object') return v;
    if (typeof v === 'string' && v.trim().startsWith('{')) { try { const o = JSON.parse(v); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
    return {};
}
/** VMD-Knochennamen auf die Schreibweise des Skeletts bringen (halbbreite Ziffern / „IK“ → vollbreit), nur wenn es den Namen dann gibt */
const FW = s => s.replace(/[0-9]/g, d => String.fromCharCode(0xff10 + Number(d))).replace(/IK/g, 'ＩＫ');
function normPose(pose) {
    const out = new Map(pose);
    for (const [n, v] of pose) {
        if (SK.idx.has(n)) continue;
        const m = FW(n);
        if (m !== n && SK.idx.has(m) && !out.has(m)) out.set(m, v);
    }
    return out;
}
/** Base64 / Datei-Objekt → Buffer */
function bufOf(spec, label) {
    if (!spec) return null;
    if (Buffer.isBuffer(spec)) return spec;
    if (spec.buffer && Buffer.isBuffer(spec.buffer)) return spec.buffer;
    const b64 = str(spec.base64 !== undefined ? spec.base64 : spec).replace(/^data:[^,]*,/, '');
    if (!b64) return null;
    if (b64.length > Math.ceil(MAX_VMD / 3) * 4 + 8) throw new UserError('Die ' + label + ' ist zu groß (höchstens 64 MB).');
    const b = Buffer.from(b64, 'base64');
    return b.length ? b : null;
}
function parse(buf, label) {
    try { return V.parseVmd(buf); } catch (e) { throw new UserError(label + ': ' + (e.message || 'keine gültige VMD-Datei.')); }
}
const fileName = (n, d) => clean(path.basename(str(n || '')), 120) || d;

// ======================================================================= Morph-Zuordnung
/** Name vergleichbar machen: NFKC (halbbreite Katakana, vollbreite Ziffern), klein, ohne Leerzeichen/Trenner/Klammern */
function normMorph(n) {
    let s = str(n);
    try { s = s.normalize('NFKC'); } catch (e) { /* alte Laufzeit */ }
    return s.toLowerCase().replace(/[\s_\-.・【】()（）[\]「」]/g, '');
}
let MORPH_INDEX = null;
function morphIndex() {
    if (MORPH_INDEX) return MORPH_INDEX;
    const m = new Map();
    for (const e of morphTable().expressions || []) {
        for (const lang of ['jp', 'en', 'vrc']) for (const n of e[lang] || []) { const k = normMorph(n); if (k && !m.has(k)) m.set(k, { e, lang }); }
    }
    return (MORPH_INDEX = m);
}
const LANGS = ['jp', 'en', 'vrc'];
/** Spuren je VMD-Morph: Schlüssel-Anzahl, Höchstwert (vor dem Begrenzen) */
function morphStats(vmd) {
    const st = new Map();
    for (const k of (vmd && vmd.morphs) || []) {
        let s = st.get(k.name); if (!s) st.set(k.name, s = { name: k.name, keys: 0, max: 0, over: false, under: false });
        s.keys++; if (k.weight > s.max) s.max = k.weight;
        if (k.weight > 1 + 1e-6) s.over = true; if (k.weight < -1e-6) s.under = true;
    }
    return [...st.values()];
}
/**
 * Morph-Zuordnung: für jeden VMD-Morph Ausdruck + Ziel-Blendshape.
 * opts: lang ('jp' | 'en' | 'vrc'), overrides { vmdName: ziel | '' }, blendshapes [Namen im Ziel-Mesh] (optional)
 * Ergebnis: { list: [{ name, expr, group, known, target, suggested, used, keys, max, clamped, override, dup_of }], warnings }
 */
function resolveMorphs(vmd, opts = {}) {
    const lang = LANGS.includes(opts.lang) ? opts.lang : 'jp';
    const over = obj(opts.overrides), idx = morphIndex(), warnings = [];
    const mesh = Array.isArray(opts.blendshapes) ? opts.blendshapes.map(x => clean(x, 120)).filter(Boolean).slice(0, 2000) : null;
    const meshByNorm = mesh ? new Map(mesh.map(n => [normMorph(n), n])) : null;
    const list = [];
    const pickTarget = e => {
        if (!e) return '';
        const order = [lang].concat(LANGS.filter(l => l !== lang));
        if (meshByNorm) {
            const found = [];
            for (const l of order) for (const n of e[l] || []) { const hit = meshByNorm.get(normMorph(n)); if (hit && !found.some(f => f.name === hit)) found.push({ name: hit, lang: l }); }
            if (found.length > 1 && new Set(found.map(f => f.lang)).size > 1) warnings.push('Ziel-Mesh hat den Ausdruck „' + (e.jp[0] || e.id) + '“ in mehreren Sprachen (' + found.map(f => f.name).join(', ') + ') – nur „' + found[0].name + '“ wird bewegt.');
            return found.length ? found[0].name : '';
        }
        for (const l of order) if ((e[l] || []).length) return e[l][0];
        return '';
    };
    for (const s of morphStats(vmd)) {
        const hit = idx.get(normMorph(s.name)), e = hit ? hit.e : null;
        const used = s.max > 1e-4;
        let suggested = e ? pickTarget(e) : (meshByNorm ? (meshByNorm.get(normMorph(s.name)) || '') : s.name);
        const item = { name: s.name, expr: e ? e.id : '', group: e ? e.group : '', known: !!e, target: suggested, suggested, used, keys: s.keys, max: r4(s.max), clamped: s.over || s.under, override: false, dup_of: '' };
        if (Object.prototype.hasOwnProperty.call(over, s.name)) { item.target = clean(over[s.name], 120); item.override = true; }
        if (s.over) warnings.push('Morph „' + s.name + '“ hat Werte über 1,0 (bis ' + r4(s.max) + ') – auf 1,0 begrenzt.');
        list.push(item);
    }
    // je Ausdruck nur EINE Spur (z. B. „あ“ und „a“ in derselben Datei) – die Spur mit den meisten Schlüsseln bleibt
    const byExpr = new Map();
    for (const it of list) if (it.expr && it.used && !it.override) { const a = byExpr.get(it.expr) || []; a.push(it); byExpr.set(it.expr, a); }
    for (const a of byExpr.values()) {
        if (a.length < 2) continue;
        a.sort((x, y) => y.keys - x.keys || (idx.get(normMorph(y.name)).lang === lang) - (idx.get(normMorph(x.name)).lang === lang));
        for (const it of a.slice(1)) { it.dup_of = a[0].name; it.target = ''; }
        warnings.push('„' + a.map(x => x.name).join('“, „') + '“ sind derselbe Ausdruck in mehreren Sprachen – nur „' + a[0].name + '“ wird übernommen.');
    }
    // zwei Spuren auf dasselbe Ziel → würde doppelt wirken
    const byTarget = new Map();
    for (const it of list) if (it.target && it.used) { const a = byTarget.get(it.target) || []; a.push(it); byTarget.set(it.target, a); }
    for (const [t, a] of byTarget) {
        if (a.length < 2) continue;
        a.sort((x, y) => (y.override - x.override) || y.keys - x.keys);
        for (const it of a.slice(1)) { it.dup_of = a[0].name; it.target = ''; }
        warnings.push('Mehrere Morphs zeigen auf „' + t + '“ (' + a.map(x => x.name).join(', ') + ') – nur „' + a[0].name + '“ bleibt.');
    }
    return { list, warnings, lang };
}

// ======================================================================= Kamera / Requisite
/** MMD-Kamera-Drehung (Euler, rad) → Quaternion in MMD-Achsen. Vorzeichen: an echten Dateien geprüft (Kamera über dem Boden). */
function camQuatMmd(rot) {
    const qx = D.qaxis([1, 0, 0], -rot[0]), qy = D.qaxis([0, 1, 0], -rot[1]), qz = D.qaxis([0, 0, 1], -rot[2]);
    return D.qnorm(D.qmul(D.qmul(qy, qx), qz));   // erst Rollen (Z), dann Neigen (X), dann Gieren (Y)
}
const RY180 = [0, 1, 0, 0];
/**
 * ein Kamera-Bild in Unity-Achsen: Ziel (m), Drehung des Ziels, Abstand (m, MMD-Vorzeichen: negativ = Kamera vor dem Ziel,
 * wie im Rig Ziel → „Distance“ (lokal z = −Abstand, 180° um Y) → Kamera), FOV (Grad) + daraus die Kamera selbst
 */
function camUnity(c, scale = MMD_TO_M) {
    const tr = qU(camQuatMmd(c.rot)), tp = toU(c.pos).map(v => v * scale), dist = c.distance * scale;
    const pos = D.qrot(tr, [0, 0, -dist]).map((v, i) => v + tp[i]);
    return { target_pos: tp, target_rot: tr, distance: dist, fov: c.fov, cam_pos: pos, cam_rot: D.qmul(tr, RY180) };
}
function frameCount(s) { return s ? Math.max(0, Math.round(s.frames || 0)) + 1 : 0; }
/** Quaternion-Spur stetig halten (q und −q sind gleich, Kurven sollen nicht springen) */
function keepSign(q, prev) { return prev && prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2] + prev[3] * q[3] < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q; }

function cameraBlock(camVmd, frames) {
    const s = V.createSampler(camVmd);
    const out = { target_pos: [], target_rot: [], distance: [], fov: [] };
    let prev = null;
    for (let f = 0; f < frames; f++) {
        const c = s.cameraAt(f / FPS);
        const u = camUnity(c);
        const q = keepSign(u.target_rot, prev); prev = q;
        out.target_pos.push(u.target_pos.map(r5)); out.target_rot.push(q.map(r5)); out.distance.push(r5(u.distance)); out.fov.push(r5(u.fov));
    }
    return out;
}
/** Requisite: Spur des Wurzel-Knochens (全ての親 ∘ センター; sonst der Knochen mit den meisten Schlüsseln), ×0,08 m, Unity-Achsen */
function propBlock(propVmd, frames, name) {
    const s = V.createSampler(propVmd);
    const counts = new Map(); for (const b of propVmd.bones) counts.set(b.name, (counts.get(b.name) || 0) + 1);
    const roots = ['全ての親', 'センター'].filter(n => counts.has(n));
    if (!roots.length) { const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]; if (best) roots.push(best[0]); }
    const out = { name: clean(name, 80), bones: roots.slice(), pos: [], rot: [] };
    let prev = null;
    for (let f = 0; f < frames; f++) {
        const pose = s.bonesAt(f / FPS);
        let P = [0, 0, 0], R = ID;
        for (const n of roots) { const v = pose.get(n); if (!v) continue; P = D.qrot(R, v.pos).map((x, i) => x + P[i]); R = D.qnorm(D.qmul(R, v.rot)); }
        const q = keepSign(qU(R), prev); prev = q;
        out.pos.push(toU(P).map(v => r5(v * MMD_TO_M))); out.rot.push(q.map(r5));
    }
    return out;
}

// ======================================================================= Einbacken
/** IK-Schalter je Bild aus dem Abschnitt „Eigenschaften“ der VMD (fehlt er: immer an) */
function ikSwitch(vmd) {
    const ks = ((vmd && vmd.props) || []).slice().sort((a, b) => a.frame - b.frame);
    if (!ks.length) return () => undefined;
    return f => {
        let k = null; for (const x of ks) { if (x.frame <= f) k = x; else break; }
        if (!k) return undefined;
        const st = {}; for (const e of k.ik || []) { const n = FW(str(e.name)); if (n === '左足ＩＫ') st['左'] = e.on; if (n === '右足ＩＫ') st['右'] = e.on; }
        return st;
    };
}
function cleanOptions(o) {
    o = obj(o);
    const b = (k, d) => (o[k] === undefined || o[k] === '' ? d : truthy(o[k]));
    return { write_defaults: b('write_defaults', true), drop_eye_jaw: b('drop_eye_jaw', true), no_gesture_control: b('no_gesture_control', true), morph_lang: LANGS.includes(o.morph_lang) ? o.morph_lang : 'jp' };
}
function cleanCredits(c) {
    c = obj(c);
    const out = {}; for (const k of ['motion', 'camera', 'music', 'stage', 'note']) out[k] = clean(c[k], k === 'note' ? 1000 : 300);
    return out;
}
/** Humanoid-Knochen, die geschrieben werden (ohne Augen, wenn weggelassen) */
function humanList(opts) { return HUMAN.filter(h => !(h[3] === 'eye' && opts.drop_eye_jaw)); }

/**
 * Hauptfunktion: geparste Motion-VMD (+ optional Kamera-/Requisiten-VMD) → Austausch-Objekt (Format nexusdance v1).
 * spec: { motion, motion_name, camera, camera_name, prop, prop_name, music_name, credits, options, morph_overrides, blendshapes }
 */
function bake(spec) {
    const mv = spec.motion;
    if (!mv || !Array.isArray(mv.bones)) throw new UserError('Bitte zuerst eine Tanz-Datei (.vmd) laden.');
    if (mv.kind === 'camera') throw new UserError('Das ist eine Kamera-Datei – als Tanz bitte die Bewegungs-Datei wählen.');
    if (!mv.bones.length && !(mv.morphs || []).length) throw new UserError('In der Tanz-Datei steckt keine Bewegung.');
    if (spec.camera && !(spec.camera.cameras || []).length) throw new UserError('In der Kamera-Datei stecken keine Kamera-Schlüssel.');
    if (spec.prop && !(spec.prop.bones || []).length) throw new UserError('In der Requisiten-Datei stecken keine Knochen-Schlüssel.');
    const opts = cleanOptions(spec.options), warnings = (mv.warnings || []).slice(0, 5);
    const ms = V.createSampler(mv), cs = spec.camera ? V.createSampler(spec.camera) : null, ps = spec.prop ? V.createSampler(spec.prop) : null;
    const frames = Math.max(frameCount(ms), frameCount(cs), frameCount(ps));
    if (frames > MAX_FRAMES) throw new UserError('Der Tanz ist zu lang (höchstens 30 Minuten).');
    const morphs = resolveMorphs(mv, { lang: opts.morph_lang, overrides: spec.morph_overrides, blendshapes: spec.blendshapes });
    warnings.push(...morphs.warnings);
    const usedMorphs = morphs.list.filter(m => m.used && m.target);
    const bones = humanList(opts);
    // Größe vorab schätzen (≈ 9 Zeichen je Zahl), damit nichts Riesiges gebaut wird
    const per = bones.length * 4 + 3 + usedMorphs.length + (cs ? 9 : 0) + (ps ? 7 : 0);
    const est = frames * per * 9;
    if (est > MAX_BYTES * 1.15) throw new UserError('Die Export-Datei würde zu groß (etwa ' + Math.round(est / 1048576) + ' MB, höchstens 50 MB).');

    // Daumen alter Modelle: ohne 親指０-Spur sind 親指１/２ die ersten beiden Glieder
    const has = new Set(mv.bones.map(b => FW(b.name)));
    const src = new Map(bones.map(h => [h[0], h[1]]));
    for (const [side, s] of [['Left', '左'], ['Right', '右']]) {
        if (!has.has(s + '親指０') && (has.has(s + '親指１') || has.has(s + '親指２'))) {
            src.set(side + 'ThumbProximal', s + '親指１'); src.set(side + 'ThumbIntermediate', s + '親指２'); src.set(side + 'ThumbDistal', null);
        }
    }
    const missing = ['下半身', '上半身', '首', '頭', '左腕', '右腕', '左足', '右足'].filter(n => !has.has(n));
    if (mv.bones.length && missing.length) warnings.push('Diese Tanz-Datei bewegt einige Körper-Knochen nicht (' + missing.join(', ') + ') – sie bleiben in Ruhe.');
    const ik = has.has('左足ＩＫ') || has.has('右足ＩＫ');
    if (mv.bones.length && !ik) warnings.push('Keine Bein-IK (足ＩＫ) in der Datei – die Beine kommen nur aus den Knochen-Drehungen.');

    // Ruhelage (Unity-Achsen, Höhe 1,0)
    const restP = n => toU(SK.bones[IDX(n)].pos).map(v => r5(v / D.MODEL_H));
    const skeleton = { height: 1.0, bones: bones.map(h => ({ name: h[0], parent: h[2], rest: restP(h[1]) })), rest_pose: 'mmd-a-pose', arm_down_deg: 37, units_per_height: D.MODEL_H,
        height_m: 1.6, eye_height_m: r5(EYE_Y / D.MODEL_H * 1.6) };   // Normgröße der MMD-Figur (20 Einheiten × 0,08 m) und Augenhöhe (Station)

    const rot = {}; for (const h of bones) rot[h[0]] = [];
    const hips = [], ikAt = ikSwitch(mv), prev = {};
    const iHip = IDX('下半身');
    for (let f = 0; f < frames; f++) {
        const t = f / FPS;
        const G = D.solvePose(normPose(ms.bonesAt(t)), { skel: SK, ik: ik ? ikAt(f) : false });
        const W = new Map();
        const world = name => { if (!name) return null; let q = W.get(name); if (!q) { q = qU(G.R[IDX(name)]); W.set(name, q); } return q; };
        for (const h of bones) {
            const sn = src.get(h[0]);
            let q;
            if (sn === null) q = ID;   // Daumen-Endglied alter Modelle
            else {
                const wb = world(sn), ph = h[2] ? HUMAN_BY.get(h[2]) : null;
                const wp = ph ? world(src.get(ph[0]) === null ? ph[1] : src.get(ph[0])) : null;
                q = wp ? D.qmul(D.qinv(wp), wb) : wb;
            }
            q = keepSign(D.qnorm(q), prev[h[0]]); prev[h[0]] = q;
            rot[h[0]].push(q.map(r5));
        }
        hips.push(toU(G.P[iHip]).map(v => r5(v / D.MODEL_H)));
    }

    const morphOut = {};
    for (const m of usedMorphs) morphOut[m.name] = { target: m.target, values: [] };
    if (usedMorphs.length) {
        for (let f = 0; f < frames; f++) {
            const mm = ms.morphsAt(f / FPS);
            for (const m of usedMorphs) { const v = mm.get(m.name); morphOut[m.name].values.push(r4(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)))); }
        }
    }

    const doc = {
        format: 'nexusdance', version: 1, app: APP_NAME, fps: FPS, frames, duration: r5((frames - 1) / FPS),
        source: { motion: fileName(spec.motion_name, 'motion.vmd'), model: clean(mv.model, 60), camera: spec.camera ? fileName(spec.camera_name, 'camera.vmd') : null, prop: spec.prop ? fileName(spec.prop_name, 'prop.vmd') : null, music: clean(spec.music_name, 120) || null },
        credits: cleanCredits(spec.credits),
        skeleton,
        motion: { hips_pos: hips, rot },
        morphs: morphOut,
        camera: spec.camera ? cameraBlock(spec.camera, frames) : null,
        prop: spec.prop ? propBlock(spec.prop, frames, clean(spec.prop.model, 60) || fileName(spec.prop_name, 'prop').replace(/\.vmd$/i, '')) : null,
        options: { write_defaults: opts.write_defaults, drop_eye_jaw: opts.drop_eye_jaw, no_gesture_control: opts.no_gesture_control, morph_lang: opts.morph_lang },
        warnings: [],
    };
    doc.warnings = warnings.slice(0, 50);
    return { doc, morphs, warnings: doc.warnings };
}
/** Austausch-Objekt → Text (kompakt), mit Größen-Grenze */
function serialize(doc) {
    const text = JSON.stringify(doc);
    const bytes = Buffer.byteLength(text);
    if (bytes > MAX_BYTES) throw new UserError('Die Export-Datei ist zu groß (' + Math.round(bytes / 1048576) + ' MB, höchstens 50 MB).');
    return { text, bytes, big: bytes > WARN_BYTES };
}
/** Dateiname „<name>.nexusdance.json“ (nur sichere Zeichen) */
function exportName(n) {
    let b = clean(n, 80).replace(/\.(vmd|json)$/i, '').replace(/\.nexusdance$/i, '').replace(/[^\p{L}\p{N} _\-()]+/gu, '_').replace(/\s+/g, ' ').trim();
    if (!b || /^[._ ]+$/.test(b)) b = 'tanz';
    return b + '.nexusdance.json';
}

// ======================================================================= Kamerafahrt fürs Foto-Studio
/**
 * Kamera-VMD → Fahrt im Foto-Studio-Format ({ name, ease, rate, loop, keys:[{ t, pose[6], zoom }] }).
 * Position = Weltposition der Tänzerin (origin, Meter) + Drehung yaw_deg + MMD-Weg × (Körpergröße/20); Drehung als Unity-Euler
 * (Grad, wie /usercamera/Pose), Zoom = Blickwinkel der VMD (20–150). Höchstens 60 Punkte (Grenze des Foto-Studios): aus den
 * 30-fps-Bildern werden die Punkte so gewählt, dass die lineare Fahrt am wenigsten abweicht (größter Fehler zuerst).
 */
function cameraPath(camVmd, o = {}) {
    if (!camVmd || !(camVmd.cameras || []).length) throw new UserError('In der Kamera-Datei stecken keine Kamera-Schlüssel.');
    const s = V.createSampler(camVmd);
    const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
    const height = num(o.height_cm, 160, 100, 230), scale = height / 100 / D.MODEL_H;
    const origin = [num(o.origin_x, 0, -1e5, 1e5), num(o.origin_y, 0, -1e5, 1e5), num(o.origin_z, 0, -1e5, 1e5)];
    const yaw = D.qaxis([0, 1, 0], num(o.yaw_deg, 0, -360, 360) * Math.PI / 180);
    const maxKeys = Math.round(num(o.max_keys, PC.MAX_KEYS, 2, PC.MAX_KEYS));
    const warnings = [];
    let frames = frameCount(s);
    const maxT = 600;
    if ((frames - 1) / FPS > maxT) { frames = maxT * FPS + 1; warnings.push('Die Kamerafahrt ist länger als 10 Minuten – nur die ersten 10 Minuten wurden übernommen.'); }
    // alle Bilder abtasten, Winkel entfalten
    const S = [];
    for (let f = 0; f < frames; f++) {
        const u = camUnity(s.cameraAt(f / FPS), scale);
        const p = D.qrot(yaw, u.cam_pos).map((v, i) => v + origin[i]);
        const e = D.eulerZXY(D.qmul(yaw, u.cam_rot));
        if (S.length) { const pe = S[S.length - 1].e; for (let j = 0; j < 3; j++) e[j] = pe[j] + PC.wrap180(e[j] - pe[j]); }
        S.push({ t: f / FPS, p, e, z: Math.max(20, Math.min(150, u.fov)) });
    }
    if (S.some(x => x.z !== s.cameraAt(x.t).fov)) warnings.push('Der Blickwinkel liegt teils außerhalb 20–150° (VRChat-Kamera) und wurde begrenzt.');
    const name = clean(o.name, 40) || 'MMD-Kamera';
    const mk = (nm, idx, t0) => PC.cleanPath({ name: nm, ease: 'linear', rate: 30, loop: false,
        keys: idx.map(i => ({ t: Math.round((S[i].t - t0) * 100) / 100, pose: S[i].p.concat(S[i].e).map(v => Math.round(v * 10000) / 10000), zoom: Math.round(S[i].z * 100) / 100 })) });
    if (truthy(o.split)) {
        // in Teile zu je höchstens 60 Punkten (Grenze des Foto-Studios); jeder Teil beginnt bei 0 s, Nachbarn teilen sich einen Punkt
        const all = pickKeys(S, 3000, 0.01), parts = [];
        for (let a = 0; a < all.length - 1 && parts.length < 20; a += maxKeys - 1) {
            const idx = all.slice(a, a + maxKeys);
            const nm = clean(name, 32) + ' ' + (parts.length + 1);
            parts.push(Object.assign(mk(nm, idx, S[idx[0]].t), { offset: Math.round(S[idx[0]].t * 100) / 100 }));
        }
        if (parts.length >= 20 && parts[parts.length - 1].keys.length && parts[parts.length - 1].offset + PC.duration(parts[parts.length - 1]) < S[S.length - 1].t - 0.05) warnings.push('Nur die ersten 20 Teile wurden erstellt.');
        return { parts, path: parts[0], warnings, max_error: r4(maxErr(S, all)), frames, keys: parts.reduce((n, x) => n + x.keys.length, 0) };
    }
    const keys = pickKeys(S, maxKeys, 0.005), worst = maxErr(S, keys);
    if (worst > 0.25) warnings.push('Die Kamerafahrt hat viele Schnitte – mit höchstens ' + maxKeys + ' Punkten weicht sie stellenweise ab (Schnitte werden zu kurzen Schwenks). Tipp: „In Teile aufteilen“.');
    const p = mk(name, keys, 0);
    return { path: p, warnings, max_error: r4(worst), frames, keys: p.keys.length };
}
/** Abweichung eines Bildes x von der linearen Fahrt a → b (Meter; Winkel und Zoom: 45° ≙ 1) */
function camErr(a, b, x) {
    const u = (x.t - a.t) / (b.t - a.t || 1), L = (i, k) => a[k][i] + (b[k][i] - a[k][i]) * u;
    let d = Math.hypot(L(0, 'p') - x.p[0], L(1, 'p') - x.p[1], L(2, 'p') - x.p[2]);
    for (let j = 0; j < 3; j++) d = Math.max(d, Math.abs(L(j, 'e') - x.e[j]) / 45);
    return Math.max(d, Math.abs(a.z + (b.z - a.z) * u - x.z) / 45);
}
/** Punkte wählen: Anfang + Ende, dann immer das Bild mit dem größten Fehler dazu, bis maxKeys oder Fehler < thr (je Abschnitt zwischengespeichert) */
function pickKeys(S, maxKeys, thr) {
    if (S.length < 2) return [0];
    const keys = [0, S.length - 1];
    const worstIn = (a, b) => { let best = -1, e0 = thr; for (let i = a + 1; i < b; i++) { const e = camErr(S[a], S[b], S[i]); if (e > e0) { e0 = e; best = i; } } return { i: best, e: e0 }; };
    const seg = new Map([[0, worstIn(0, S.length - 1)]]);   // Start-Index des Abschnitts → schlechtestes Bild
    while (keys.length < maxKeys) {
        let ka = -1, w = null;
        for (const [a, x] of seg) if (x.i >= 0 && (!w || x.e > w.e)) { ka = a; w = x; }
        if (!w) break;
        const k = keys.indexOf(ka), b = keys[k + 1];
        keys.splice(k + 1, 0, w.i);
        seg.set(ka, worstIn(ka, w.i)); seg.set(w.i, worstIn(w.i, b));
    }
    return keys;
}
function maxErr(S, keys) {
    let worst = 0;
    for (let k = 0; k < keys.length - 1; k++) for (let i = keys[k] + 1; i < keys[k + 1]; i++) worst = Math.max(worst, camErr(S[keys[k]], S[keys[k + 1]], S[i]));
    return worst;
}

module.exports = { bake, serialize, exportName, resolveMorphs, morphStats, normMorph, morphTable, cameraBlock, propBlock, cameraPath, camUnity, camQuatMmd,
    HUMAN, MMD_TO_M, MAX_BYTES, WARN_BYTES, FPS, bufOf, parse, fileName, cleanOptions, cleanCredits, obj, clean };

// ======================================================================= Aktionen (über Dance.handle: dance_export, dance_morphs, dance_campath)
/** Datei aus der Anfrage: { <key>: { base64, name } } oder flach <key>_base64 / <key>_name */
function fileFrom(input, key, label) {
    const nested = input[key] && typeof input[key] === 'object' ? input[key] : null;
    const b64 = nested ? nested.base64 : input[key + '_base64'];
    const name = nested ? nested.name : input[key + '_name'];
    const buf = bufOf(b64 === undefined || b64 === null ? null : { base64: b64 }, label);
    return buf ? { vmd: parse(buf, label), name: fileName(name, key + '.vmd') } : null;
}
function motionFrom(dance, input) {
    const own = input.base64 ? { vmd: parse(bufOf({ base64: input.base64 }, 'Tanz-Datei'), 'Tanz-Datei'), name: fileName(input.name, 'motion.vmd') } : fileFrom(input, 'motion', 'Tanz-Datei');
    if (own) return own;
    if (dance && dance.vmdData) return { vmd: dance.vmdData, name: (dance.file && dance.file.name) || 'motion.vmd' };
    throw new UserError('Bitte zuerst eine Tanz-Datei (.vmd) laden.');
}
function blendList(v) {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string' && v.trim()) { const s = v.trim(); if (s.startsWith('[')) { try { const a = JSON.parse(s); return Array.isArray(a) ? a : null; } catch (e) { return null; } } return s.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean); }
    return null;
}
async function action(dance, act, input) {
    input = input || {};
    if (act === 'dance_morphs') {
        const m = motionFrom(dance, input);
        const opts = cleanOptions(Object.assign({}, obj(input.options), input.morph_lang ? { morph_lang: input.morph_lang } : {}));
        const r = resolveMorphs(m.vmd, { lang: opts.morph_lang, overrides: input.morph_overrides, blendshapes: blendList(input.blendshapes) });
        return { ok: true, motion: m.name, lang: r.lang, langs: LANGS, morphs: r.list, warnings: r.warnings, used: r.list.filter(x => x.used && x.target).length };
    }
    if (act === 'dance_export') {
        const m = motionFrom(dance, input), cam = fileFrom(input, 'camera', 'Kamera-Datei'), prop = fileFrom(input, 'prop', 'Requisiten-Datei');
        if (cam && cam.vmd.kind !== 'camera' && !(cam.vmd.cameras || []).length) throw new UserError('Die Kamera-Datei enthält keine Kamera-Fahrt.');
        const opts = Object.assign({}, obj(input.options));
        for (const k of ['write_defaults', 'drop_eye_jaw', 'no_gesture_control', 'morph_lang']) if (input[k] !== undefined) opts[k] = input[k];
        const credits = Object.assign({}, obj(input.credits));
        for (const k of ['motion', 'camera', 'music', 'stage', 'note']) if (input['credit_' + k] !== undefined) credits[k] = input['credit_' + k];
        const r = bake({ motion: m.vmd, motion_name: m.name, camera: cam && cam.vmd, camera_name: cam && cam.name, prop: prop && prop.vmd, prop_name: prop && prop.name,
            music_name: input.music_name, credits, options: opts, morph_overrides: obj(input.morph_overrides), blendshapes: blendList(input.blendshapes) });
        const out = serialize(r.doc);
        const file = exportName(input.export_name || m.name);
        const warnings = r.warnings.slice();
        if (out.big) warnings.push('Die Datei ist groß (' + Math.round(out.bytes / 1048576) + ' MB) – der Import in Unity kann etwas dauern.');
        return { ok: true, file, text: out.text, bytes: out.bytes, frames: r.doc.frames, duration: r.doc.duration, bones: Object.keys(r.doc.motion.rot).length, morphs: Object.keys(r.doc.morphs).length,
            camera: !!r.doc.camera, prop: !!r.doc.prop, warnings, msg: '\uE000 ' + file + ' erstellt (' + Math.max(1, Math.round(out.bytes / 1024)) + ' KB).' };
    }
    if (act === 'dance_campath') {
        const cam = fileFrom(input, 'camera', 'Kamera-Datei');
        if (!cam) throw new UserError('Bitte zuerst eine Kamera-Datei (.vmd) wählen.');
        const cfg = dance && typeof dance.cfg === 'function' ? dance.cfg() : {};
        const r = cameraPath(cam.vmd, { name: input.path_name || (cam.name || '').replace(/\.vmd$/i, ''), height_cm: input.height_cm !== undefined && input.height_cm !== '' ? input.height_cm : cfg.height_cm,
            origin_x: input.origin_x, origin_y: input.origin_y, origin_z: input.origin_z, yaw_deg: input.yaw_deg, max_keys: input.max_keys, split: input.split });
        const res = { ok: true, path: r.path, parts: r.parts ? r.parts.map(p => ({ name: p.name, offset: p.offset, keys: p.keys.length })) : null, keys: r.keys, max_error: r.max_error, warnings: r.warnings };
        if (truthy(input.save)) {
            const ps = dance && dance.app && dance.app.photo;
            if (!ps) throw new UserError('Das Foto-Studio gibt es nur in der Windows-App.');
            const list = r.parts || [r.path];
            for (const p of list) ps.savePath(p);
            res.saved = true; res.parts = list.map(p => ({ name: p.name, offset: p.offset || 0, keys: p.keys.length }));
            res.msg = '\uE046 ' + (list.length > 1 ? list.length + ' Kamerafahrten („' + list[0].name + '“ …)' : 'Kamerafahrt „' + r.path.name + '“') + ' im Foto-Studio gespeichert (' + r.keys + ' Punkte).';
        }
        return res;
    }
    throw new UserError('Unbekannte Tanz-Aktion.');
}
module.exports.action = action;
module.exports.fileFrom = fileFrom;

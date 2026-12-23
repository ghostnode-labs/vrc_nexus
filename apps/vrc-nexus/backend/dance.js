'use strict';
/*
 * 9.5.1 💃 Tanz-Studio, Weg 1 – MMD-Tanz (.vmd) live als OSC-Tracker an VRChat (eigene Umsetzung für GhostNode Labs).
 *
 *   • Eigenes MMD-Standardskelett (Ruhelage in MMD-Einheiten, Modellhöhe 20 = Scheitel), Vorwärts-Kinematik mit den
 *     abgetasteten lokalen Drehungen/Verschiebungen, Bein-IK aus 足ＩＫ/つま先ＩＫ (eigener Löser: Knie als Scharnier, das
 *     nur nach vorne beugt, Hüfte richtet aus; Iterationen begrenzt), Fuß-Ausrichtung aus つま先ＩＫ.
 *   • Umrechnung MMD → Unity/VRChat: 180° um Y (x → −x, z → −z; Quaternion (x,y,z,w) → (−x,y,−z,w)), Maßstab Körpergröße/20
 *     (bei 1,60 m = 0,08 m je MMD-Einheit wie in der Recherche), Kalibrierung: Spiegeln (links/rechts), Drehung (Yaw), Standort,
 *     Bodenhöhe.
 *   • Ausgabe: bis zu 8 Tracker /tracking/trackers/1…8/position und …/rotation – Meter, Euler-Grad in Unitys Reihenfolge
 *     (erst Z, dann X, dann Y; so beschreibt es die VRChat-Doku „OSC Trackers“, siehe docs/research-9.5-tanzstudio.md §5).
 *     Kopf und Hände werden NIE gesendet (bleiben bei der Person).
 *   • Wiedergabe: 30–90 Hz mit einem Taktgeber, der gegen die Uhr nachregelt (kein Aufholen in Schüben), Tempo 50–150 %,
 *     Schleife, Abschnitt A–B, 1 s Einblenden aus der Kalibrier-Haltung und 1 s Ausblenden zurück, Begrenzer gegen
 *     Einzelbild-Sprünge (greift nur oberhalb einer Grenzgeschwindigkeit – echte Bewegung bleibt unverändert).
 *     Taktgeber ist die Musik-Uhr des Fensters (dance_clock, ~10 Hz, dazwischen wird hochgerechnet); ohne Musik die eigene Uhr.
 *   • Sicherheit: stop() ist zuerst synchron (Taktgeber aus, letzte Nachricht = Tracker in die Kalibrier-Haltung „loslassen“)
 *     und hängt an nsfw.panic, toys.stopAll, dem VR-Handmenü (Stopp/Panik) und dem Beenden der App. Gesendet wird nur, wenn
 *     der SteamVR-Helfer läuft (sonst Hinweis, die Vorschau geht trotzdem); am Handy gibt es das Tanz-Studio nicht.
 *   • Modus „Avatar-Tanz (ganzer Körper)“ (cfg.mode = 'avatar'): statt Trackern setzt Start den Avatar-Parameter
 *     /avatar/parameters/NexusDance (Int) auf die Tanz-Nummer – der Avatar braucht dafür die Nexus-Tanz-Ebene aus dem
 *     Unity-Werkzeug (apps/unity-tools, derselbe Tanz exportiert) und tanzt dann mit Kopf und Händen. Geht ohne SteamVR.
 *     Die Musik bleibt der Taktgeber; Versatz avatar_offset_ms (> 0: Parameter später, < 0: Musik später – das macht die
 *     Oberfläche). Stopp, Panik, Spielzeug-Stopp, Handmenü und App-Ende senden sofort NexusDance = 0. Pause = Stopp
 *     (eine Avatar-Animation kann nicht angehalten oder gespult werden).
 *
 * Studiert (nur zum Verstehen, kein Code übernommen): maoxig/UnityMMDConverter (Achsen/Maßstab), Stereoarts/SAFullBodyIK
 * (Idee: Bein-IK mit Knie-Winkelgrenzen). MMD4Mecanim wird nicht benutzt. Die Ruhelage-Werte sind eigene Näherungen an
 * übliche Körperproportionen (Anteile der Körpergröße), keine Werte aus einem fremden Modell.
 */
const fs = require('fs');
const path = require('path');
const { str, UserError } = require('./util');

// ======================================================================= Quaternion-/Vektor-Rechnung (x, y, z, w)
const ID = [0, 0, 0, 1];
const DEG = Math.PI / 180;
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qinv = q => [-q[0], -q[1], -q[2], q[3]];
function qnorm(q) { const n = Math.hypot(q[0], q[1], q[2], q[3]); return n > 1e-12 ? [q[0] / n, q[1] / n, q[2] / n, q[3] / n] : ID.slice(); }
function qrot(q, v) {   // v' = q v q*
    const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
const qaxis = (ax, ang) => { const s = Math.sin(ang / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)]; };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm3 = a => { const l = len(a); return l > 1e-12 ? scl(a, 1 / l) : [0, 0, 0]; };
/** Anteil von a senkrecht zur Einheitsrichtung n */
const perp = (a, n) => sub(a, scl(n, dot(a, n)));
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** kürzeste Drehung, die Richtung u auf Richtung v bringt */
function qfromto(u, v) {
    const lu = len(u), lv = len(v);
    if (lu < 1e-9 || lv < 1e-9) return ID.slice();
    const a = scl(u, 1 / lu), b = scl(v, 1 / lv), d = dot(a, b);
    if (d > 1 - 1e-12) return ID.slice();
    if (d < -1 + 1e-9) { let ax = cross(a, [1, 0, 0]); if (len(ax) < 1e-6) ax = cross(a, [0, 1, 0]); ax = scl(ax, 1 / len(ax)); return [ax[0], ax[1], ax[2], 0]; }
    const c = cross(a, b);
    return qnorm([c[0], c[1], c[2], 1 + d]);
}
/** Drehung, die das Orthonormal-Paar (a1, a2) auf (b1, b2) bringt (dritte Achse = Kreuzprodukt) */
function frameAlign(a1, a2, b1, b2) {
    const a3 = cross(a1, a2), b3 = cross(b1, b2);
    // R = B · Aᵀ (Spalten a1,a2,a3 bzw. b1,b2,b3)
    const m = (i, j) => b1[i] * a1[j] + b2[i] * a2[j] + b3[i] * a3[j];
    const m00 = m(0, 0), m11 = m(1, 1), m22 = m(2, 2), tr = m00 + m11 + m22;
    let q;
    if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; q = [(m(2, 1) - m(1, 2)) / S, (m(0, 2) - m(2, 0)) / S, (m(1, 0) - m(0, 1)) / S, 0.25 * S]; }
    else if (m00 > m11 && m00 > m22) { const S = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * S, (m(0, 1) + m(1, 0)) / S, (m(0, 2) + m(2, 0)) / S, (m(2, 1) - m(1, 2)) / S]; }
    else if (m11 > m22) { const S = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m(0, 1) + m(1, 0)) / S, 0.25 * S, (m(1, 2) + m(2, 1)) / S, (m(0, 2) - m(2, 0)) / S]; }
    else { const S = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m(0, 2) + m(2, 0)) / S, (m(1, 2) + m(2, 1)) / S, 0.25 * S, (m(1, 0) - m(0, 1)) / S]; }
    return qnorm(q);
}
function qslerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], bb = b;
    if (d < 0) { d = -d; bb = [-b[0], -b[1], -b[2], -b[3]]; }
    if (d > 0.9995) return qnorm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]);
    const th = Math.acos(Math.min(1, d)), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
    return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
}
/** Winkel zwischen zwei Drehungen (rad) */
function qangle(a, b) { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)); }
/** Unity-Konvention: Quaternion.Euler(x, y, z) dreht erst um Z, dann X, dann Y (Weltachsen) → q = qY · qX · qZ */
function quatFromEulerZXY(x, y, z) { return qmul(qmul(qaxis([0, 1, 0], y * DEG), qaxis([1, 0, 0], x * DEG)), qaxis([0, 0, 1], z * DEG)); }
/** Gegenstück: Quaternion → [x, y, z] in Grad, so dass q = qY(y)·qX(x)·qZ(z) (VRChat: „Euler, Reihenfolge Z, X, Y“) */
function eulerZXY(q) {
    const [x, y, z, w] = qnorm(q);
    // Drehmatrix-Einträge (Spaltenvektoren), für R = Ry·Rx·Rz gilt: R12 = −sin(ex), R10 = cos(ex)·sin(ez), R11 = cos(ex)·cos(ez), R02 = sin(ey)·cos(ex), R22 = cos(ey)·cos(ex)
    const r12 = 2 * (y * z - x * w), r10 = 2 * (x * y + z * w), r11 = 1 - 2 * (x * x + z * z), r02 = 2 * (x * z + y * w), r22 = 1 - 2 * (x * x + y * y);
    const sx = Math.max(-1, Math.min(1, -r12));
    let ex = Math.asin(sx), ey, ez;
    if (Math.abs(sx) < 0.999999) { ey = Math.atan2(r02, r22); ez = Math.atan2(r10, r11); }
    else {   // Kardan-Sperre: Z = 0, Y aus der übrigen Drehung
        const r00 = 1 - 2 * (y * y + z * z), r20 = 2 * (x * z - y * w);
        ez = 0; ey = Math.atan2(-r20, r00);
    }
    const n = v => { const d = v / DEG; return Math.abs(d) < 1e-9 ? 0 : d; };
    return [n(ex), n(ey), n(ez)];
}

// ======================================================================= Skelett (MMD-Einheiten, Modellhöhe 20 = Scheitel)
/*
 * Eigene Näherung an übliche Körperproportionen (Anteil der Körpergröße H, H = 20 Einheiten):
 *   Scheitel 1,00 · Kopf-Drehpunkt 0,87 · Hals 0,83 · Schultergelenk 0,80 · Brust-Wurzel (上半身2) 0,64 · Hüfte (上半身/下半身) 0,53
 *   · Hüftgelenk 0,51 · Knie 0,285 · Knöchel 0,045 · Zehen 0 · センター 0,40 (MMD-üblich unter der Hüfte).
 *   Oberarm 0,17 H, Unterarm 0,15 H, Arme in A-Haltung 37° unter der Waagerechten (so liegen die meisten MMD-Modelle in
 *   Ruhe; Tänze sind auf diese Ruhelage hin geschrieben). Links = +X, vorne = −Z (MMD-Blickrichtung zur Kamera).
 * Hilfsknochen: 肩C hebt die 肩P-Drehung für den Arm wieder auf, 腰キャンセル die 腰-Drehung für die Beine (wie im
 * „semi-standard“-Aufbau üblich). Haare und D-Knochen werden nicht gebraucht.
 * 9.5.2: buildSkeleton({ full: true }) ergänzt Finger (親指０–２, 人指/中指/薬指/小指 １–３) und Augen (両目, 左目, 右目) für das
 * Einbacken in backend/dancebake.js – eigene Näherung (Finger in Verlängerung der Hand, Hand flach in A-Haltung). Die
 * Live-Wiedergabe (Tracker) nutzt weiter das schlanke Skelett SKEL.
 */
const MODEL_H = 20;
const ARM_DOWN = 37 * DEG, UPPER_ARM = 3.4, FOREARM = 3.0;
const SIDES = [['左', 1], ['右', -1]];
const FINGERS = [['人指', -0.30, 0.95, [0.5, 0.32]], ['中指', -0.10, 1.0, [0.55, 0.36]], ['薬指', 0.10, 0.95, [0.5, 0.33]], ['小指', 0.30, 0.85, [0.4, 0.27]]];
function buildSkeleton(opts = {}) {
    const b = [];
    const B = (name, parent, pos) => b.push({ name, parent, pos });
    B('全ての親', null, [0, 0, 0]);
    B('センター', '全ての親', [0, 8.0, 0]);
    B('グルーブ', 'センター', [0, 8.0, 0]);
    B('腰', 'グルーブ', [0, 10.0, 0.2]);
    B('上半身', '腰', [0, 10.6, 0]);
    B('上半身2', '上半身', [0, 12.8, 0]);
    B('首', '上半身2', [0, 16.6, 0.1]);
    B('頭', '首', [0, 17.4, 0]);
    B('下半身', '腰', [0, 10.6, 0]);
    const dir = [Math.cos(ARM_DOWN), -Math.sin(ARM_DOWN), 0];
    for (const [s, x] of SIDES) {
        const arm = [1.8 * x, 16.0, 0.15], elbow = add(arm, scl([dir[0] * x, dir[1], 0], UPPER_ARM)), wrist = add(elbow, scl([dir[0] * x, dir[1], 0], FOREARM));
        B(s + '肩P', '上半身2', [0.35 * x, 16.1, 0.1]);
        B(s + '肩', s + '肩P', [0.35 * x, 16.1, 0.1]);
        B(s + '肩C', s + '肩', arm);
        B(s + '腕', s + '肩C', arm);
        B(s + '腕捩', s + '腕', lerp3(arm, elbow, 0.6));
        B(s + 'ひじ', s + '腕捩', elbow);
        B(s + '手捩', s + 'ひじ', lerp3(elbow, wrist, 0.5));
        B(s + '手首', s + '手捩', wrist);
        if (opts.full) {
            const d = [dir[0] * x, dir[1], 0], at = (base, k, dz) => add(add(base, scl(d, k)), [0, 0, dz]);
            // Daumen: an der Handwurzel nach vorne (MMD vorne = −Z) und leicht nach unten
            B(s + '親指０', s + '手首', at(wrist, 0.2, -0.25));
            B(s + '親指１', s + '親指０', add(at(wrist, 0.45, -0.55), [0, -0.08, 0]));
            B(s + '親指２', s + '親指１', add(at(wrist, 0.7, -0.75), [0, -0.12, 0]));
            for (const [f, dz, k, seg] of FINGERS) {
                const k1 = at(wrist, k, dz);
                B(s + f + '１', s + '手首', k1);
                B(s + f + '２', s + f + '１', add(k1, scl(d, seg[0])));
                B(s + f + '３', s + f + '２', add(k1, scl(d, seg[0] + seg[1])));
            }
        }
        B('腰キャンセル' + s, '下半身', [1.0 * x, 10.2, 0.1]);
        B(s + '足', '腰キャンセル' + s, [1.0 * x, 10.2, 0.1]);
        B(s + 'ひざ', s + '足', [1.0 * x, 5.7, -0.15]);
        B(s + '足首', s + 'ひざ', [1.0 * x, 0.9, 0.25]);
        B(s + 'つま先', s + '足首', [1.0 * x, 0.0, -1.5]);
        B(s + '足IK親', '全ての親', [1.0 * x, 0, 0.25]);
        B(s + '足ＩＫ', s + '足IK親', [1.0 * x, 0.9, 0.25]);
        B(s + 'つま先ＩＫ', s + '足ＩＫ', [1.0 * x, 0.0, -1.5]);
    }
    if (opts.full) {
        B('両目', '頭', [0, 18.3, -0.6]);
        for (const [s, x] of SIDES) B(s + '目', '頭', [0.35 * x, 18.3, -0.65]);
    }
    const idx = new Map(b.map((x, i) => [x.name, i]));
    for (const x of b) { x.pi = x.parent === null ? -1 : idx.get(x.parent); x.off = x.pi < 0 ? x.pos.slice() : sub(x.pos, b[x.pi].pos); }
    return { bones: b, idx };
}
const SKEL = buildSkeleton();
const SKEL_FULL = buildSkeleton({ full: true });   // 9.5.2: mit Fingern und Augen (Einbacken für Unity)
/** Knochen, deren VMD-Verschiebung gilt (alle anderen sind in MMD reine Drehknochen) */
const MOVABLE = new Set(['全ての親', 'センター', 'グルーブ', '左足IK親', '右足IK親', '左足ＩＫ', '右足ＩＫ', '左つま先ＩＫ', '右つま先ＩＫ']);
/** Knie-Grenzen (Drehung um die eigene X-Achse): negativ = Unterschenkel nach hinten, d. h. das Knie beugt nach vorne */
const KNEE_MIN = -175 * DEG, KNEE_MAX = -0.5 * DEG;
const IK_ITER = 8;
/** Richtung des Oberschenkels bei ganz gefaltetem Bein (Hüft-Raum, MMD: vorne = −Z) */
const THIGH_FOLD = [0, -0.3, -1];
/** Bereich (MMD-Einheiten Hüfte → Ziel), über den die Knöchel-Linie bei gefaltetem Bein von der Ruhe-Richtung zur Ziel-Richtung übergeht (gegen Knie-Sprünge beim Aufstehen aus der Hocke; am Tanz der Besitzerin gemessen) */
const FOLD_LINE = 1.0;

/** Name mit links/rechts getauscht (für Spiegeln) */
function swapLR(n) { return n.replace(/左|右/g, m => (m === '左' ? '右' : '左')); }
/** Pose spiegeln (Ebene x = 0): Seiten tauschen, Position x → −x, Drehung (x, y, z, w) → (x, −y, −z, w) */
function mirrorPose(pose) {
    const out = new Map();
    for (const [n, v] of pose) {
        const p = v && v.pos ? v.pos : [0, 0, 0], r = v && v.rot ? v.rot : ID;
        out.set(swapLR(n), { pos: [-p[0], p[1], p[2]], rot: [r[0], -r[1], -r[2], r[3]] });
    }
    return out;
}
const pick = (pose, n) => (pose && typeof pose.get === 'function' ? pose.get(n) : pose && pose[n]) || null;
function okVec(v, n) { return Array.isArray(v) && v.length === n && v.every(x => typeof x === 'number' && Number.isFinite(x)); }

/** Vorwärts-Kinematik: lokale Pose (Map Name → {pos, rot}) → Welt-Lage jedes Knochens in MMD-Einheiten */
function fk(pose, skel) {
    const bs = (skel || SKEL).bones, P = new Array(bs.length), R = new Array(bs.length), L = new Array(bs.length);
    for (let i = 0; i < bs.length; i++) {
        const b = bs[i], v = pick(pose, b.name);
        let q = v && okVec(v.rot, 4) ? qnorm(v.rot) : ID;
        if (b.name.endsWith('肩C')) { const p = pick(pose, b.name.slice(0, 1) + '肩P'); q = p && okVec(p.rot, 4) ? qinv(qnorm(p.rot)) : ID; }
        else if (b.name.startsWith('腰キャンセル')) { const p = pick(pose, '腰'); q = p && okVec(p.rot, 4) ? qinv(qnorm(p.rot)) : ID; }
        else if (b.name === '左目' || b.name === '右目') { const p = pick(pose, '両目'); if (p && okVec(p.rot, 4)) q = qnorm(qmul(qnorm(p.rot), q)); }   // 両目 wirkt auf beide Augen
        const t = MOVABLE.has(b.name) && v && okVec(v.pos, 3) ? v.pos : null;
        const off = t ? add(b.off, t) : b.off;
        L[i] = q;
        if (b.pi < 0) { P[i] = off; R[i] = q; }
        else { P[i] = add(P[b.pi], qrot(R[b.pi], off)); R[i] = qmul(R[b.pi], q); }
    }
    return { P, R, L, skel: skel || SKEL };
}
const I = n => SKEL.idx.get(n);

/** Abstand Hüfte → Knöchel bei Kniewinkel th (Rest-Versätze o1, o2 im Hüft-Raum) */
function legReach(o1, o2, th) { return len(add(o1, qrot(qaxis([1, 0, 0], th), o2))); }

/**
 * Bein-IK (eigener Löser): Knie als Scharnier um die eigene X-Achse (nur nach vorne, Grenzen KNEE_MIN…KNEE_MAX), der
 * Kniewinkel wird geschlossen aus dem Abstand Hüfte → Ziel bestimmt (Kosinussatz für die schrägen Ruhe-Versätze), danach
 * richtet die Hüfte mit der kürzesten Drehung auf das Ziel aus (CCD-Schritt). Das bleibt bei der Knie-Richtung aus der
 * FK-Pose (keine Verdrehung) und braucht höchstens IK_ITER Durchgänge; unerreichbare Ziele → Bein gestreckt in Zielrichtung.
 * Danach dreht つま先ＩＫ den Knöchel so, dass die Zehen zum Ziel zeigen. Ändert G (P/R) für Bein-Knochen.
 */
function solveLeg(G, s) {
    const sk = G.skel || SKEL, J = n => sk.idx.get(n);
    const iH = J(s + '足'), iK = J(s + 'ひざ'), iA = J(s + '足首'), iT = J(s + 'つま先'), iIK = J(s + '足ＩＫ'), iTIK = J(s + 'つま先ＩＫ');
    const bs = sk.bones, o1 = bs[iK].off, o2 = bs[iA].off, o3 = bs[iT].off;
    const H = G.P[iH], T = G.P[iIK];
    let Wh = G.R[iH];
    // Kniewinkel aus dem gewünschten Abstand: |o1 + Rx(θ)·o2|² = |o1|² + |o2|² + 2·(A + B·cosθ + C·sinθ)
    const A = o1[0] * o2[0], Bc = o1[1] * o2[1] + o1[2] * o2[2], C = o1[2] * o2[1] - o1[1] * o2[2];
    const Rr = Math.hypot(Bc, C), phi = Math.atan2(C, Bc);
    const dMax = legReach(o1, o2, KNEE_MAX), dMin = legReach(o1, o2, KNEE_MIN);
    const D0 = len(sub(T, H)), D = Math.max(dMin, Math.min(dMax, D0));
    const K = (D * D - dot(o1, o1) - dot(o2, o2)) / 2;
    const th = Math.max(KNEE_MIN, Math.min(KNEE_MAX, phi - Math.acos(Math.max(-1, Math.min(1, (K - A) / (Rr || 1))))));
    const local = add(o1, qrot(qaxis([1, 0, 0], th), o2));
    // 1) CCD-Schritt(e) an der Hüfte: kürzeste Drehung, die den Knöchel aufs Ziel bringt – behält die Knie-Richtung der
    //    FK-Pose (keine Verdrehung). Mit dem passenden Kniewinkel trifft meist schon der erste Schritt.
    const Wfk = Wh;
    let it = 0;
    for (; it < IK_ITER; it++) {
        const Ak = add(H, qrot(Wh, local));
        if (len(sub(Ak, T)) < 1e-6 || D0 < 1e-9) break;
        Wh = qnorm(qmul(qfromto(sub(Ak, H), sub(T, H)), Wh));
    }
    // 2) Stark gefaltetes Bein (Hocke, Knien, Sitzen auf den Fersen, Kniewinkel ab −100°, voll ab −150°): die Richtung
    //    Hüfte → Ziel ist dann kurz und unruhig, die kürzeste Drehung kann das Knie nach hinten oder durch den Boden klappen.
    //    Dann zeigt das Knie zur „Pol“-Richtung „Oberschenkel nach vorne, leicht nach unten“ (aus der FK-Hüfte) – der Knöchel
    //    bleibt auf der Linie zum Ziel. Liegt das Ziel nah an der Hüfte (unter dMin/2 + FOLD_LINE), stützt sich auch die Linie
    //    selbst auf die gefaltete Ruhe-Richtung.
    const fold = Math.max(0, Math.min(1, (-th - 100 * DEG) / (50 * DEG)));
    if (fold > 0) {
        const a1 = norm3(local), a2 = norm3(perp(o1, a1));
        const wLine = Math.max(0, Math.min(1, (D0 - 0.5 * dMin) / FOLD_LINE));
        const restDir = qrot(qmul(Wfk, qfromto(o1, THIGH_FOLD)), a1);
        const b1 = norm3(lerp3(restDir, D0 > 1e-9 ? norm3(sub(T, H)) : restDir, wLine));
        const kneeSa = qrot(Wh, a2), kneeFold = qrot(Wfk, norm3(THIGH_FOLD));
        let pole = perp(lerp3(kneeSa, kneeFold, fold), b1);
        if (len(pole) < 1e-4) pole = perp(kneeSa, b1);
        if (len(pole) > 1e-6) Wh = frameAlign(a1, a2, b1, norm3(pole));
    }
    const err = len(sub(add(H, qrot(Wh, local)), T));
    const reached = err < 0.01;   // 0,01 MMD-Einheiten ≈ 1 mm
    const Wk = qmul(Wh, qaxis([1, 0, 0], th));
    G.R[iH] = Wh; G.P[iK] = add(H, qrot(Wh, o1)); G.R[iK] = Wk;
    G.P[iA] = add(G.P[iK], qrot(Wk, o2));
    let Wa = qmul(Wk, G.L[iA]);
    // つま先ＩＫ: Zehen-Richtung auf das Ziel drehen (nur Richtung, Fußlänge bleibt)
    const toeT = G.P[iTIK], cur = qrot(Wa, o3), want = sub(toeT, G.P[iA]);
    if (len(want) > 1e-6) Wa = qnorm(qmul(qfromto(cur, want), Wa));
    G.R[iA] = Wa; G.P[iT] = add(G.P[iA], qrot(Wa, o3)); G.R[iT] = qmul(Wa, G.L[iT]);
    return { knee: th, reached, iterations: it, err };
}

/**
 * komplette Pose: FK, dann Bein-IK beider Seiten. ik=false → reine FK (Beine aus den lokalen Drehungen);
 * 9.5.2: ik = { 左: bool, 右: bool } schaltet je Seite (IK-Schalter aus der VMD), skel = SKEL_FULL für Finger/Augen.
 */
function solvePose(pose, opts = {}) {
    const G = fk(pose, opts.skel);
    if (opts.ik !== false) {
        G.ik = {};
        for (const [s] of SIDES) if (!(opts.ik && typeof opts.ik === 'object' && opts.ik[s] === false)) G.ik[s] = solveLeg(G, s);
    }
    return G;
}

// ======================================================================= Gelenke & Umrechnung nach Unity/VRChat
/** Gelenke für Vorschau/Tracker: Name → [Positions-Knochen (oder Funktion), Dreh-Knochen] */
const JOINTS = {
    hips: ['下半身', '下半身'], chest: [G => lerp3(G.P[I('上半身2')], G.P[I('首')], 0.5), '上半身2'], neck: ['首', '首'],
    head: [G => add(G.P[I('頭')], qrot(G.R[I('頭')], [0, 1.3, 0])), '頭'],
};
for (const [s, k] of [['左', 'l_'], ['右', 'r_']]) {
    Object.assign(JOINTS, { [k + 'shoulder']: [s + '腕', s + '腕'], [k + 'elbow']: [s + 'ひじ', s + 'ひじ'], [k + 'wrist']: [s + '手首', s + '手首'], [k + 'hip']: [s + '足', s + '足'],
        [k + 'knee']: [s + 'ひざ', s + 'ひざ'], [k + 'ankle']: [s + '足首', s + '足首'], [k + 'foot']: [s + '足首', s + '足首'], [k + 'toe']: [s + 'つま先', s + '足首'] });
}
/** Tracker, die VRChat sinnvoll nutzt (Kopf/Hände nie) – Reihenfolge = Standard (= Tracker 1…8) */
const TRACKABLE = ['hips', 'chest', 'l_foot', 'r_foot', 'l_knee', 'r_knee', 'l_elbow', 'r_elbow'];
const TRACK_LABEL = { hips: 'Hüfte', chest: 'Brust', l_foot: 'Linker Fuß', r_foot: 'Rechter Fuß', l_knee: 'Linkes Knie', r_knee: 'Rechtes Knie', l_elbow: 'Linker Ellbogen', r_elbow: 'Rechter Ellbogen' };

/** Kalibrierung → Umrechnungs-Funktion MMD (Einheiten, Welt) → Unity (Meter, Spielbereich) */
function calib(cfg) {
    const s = (cfg.height_cm / 100) / MODEL_H, yaw = qaxis([0, 1, 0], cfg.yaw_deg * DEG);
    return {
        s, yaw,
        pos: p => { const u = qrot(yaw, [-p[0] * s, p[1] * s, -p[2] * s]); return [u[0] + cfg.offset_x, u[1] + cfg.floor_y, u[2] + cfg.offset_z]; },
        rot: q => qnorm(qmul(yaw, [-q[0], q[1], -q[2], q[3]])),
    };
}
function jointsOf(G, C, keys) {
    const out = {};
    for (const k of keys || Object.keys(JOINTS)) {
        const [pb, rb] = JOINTS[k];
        out[k] = { p: C.pos(typeof pb === 'function' ? pb(G) : G.P[I(pb)]), q: C.rot(G.R[I(rb)]) };
    }
    return out;
}

// ======================================================================= Einstellungen
const DEF = { height_cm: 170, mirror: false, yaw_deg: 0, offset_x: 0, offset_z: 0, floor_y: 0, trackers: TRACKABLE.slice(), rate_hz: 60, tempo: 100, loop: false, a: 0, b: 0, vmax: 7,
    mode: 'trackers', avatar_index: 1, avatar_offset_ms: 0 };
const MODES = ['trackers', 'avatar'];
/** Avatar-Parameter für den Avatar-Tanz (Int: 0 = aus, 1…255 = Tanz-Nummer aus dem Unity-Export) */
const AVATAR_PARAM = '/avatar/parameters/NexusDance';
const truthy = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
const num = (v, d, lo, hi) => { const n = typeof v === 'number' ? v : parseFloat(str(v).replace(',', '.')); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
function cleanCfg(input, cur) {
    const c = Object.assign({}, DEF, cur || {}), i = input || {}, has = k => i[k] !== undefined && i[k] !== null && i[k] !== '';
    if (has('height_cm')) c.height_cm = num(i.height_cm, c.height_cm, 100, 230);
    if (i.mirror !== undefined) c.mirror = truthy(i.mirror);
    if (has('yaw_deg')) { let y = num(i.yaw_deg, c.yaw_deg, -1e6, 1e6); y = ((y + 180) % 360 + 360) % 360 - 180; c.yaw_deg = y; }
    if (has('offset_x')) c.offset_x = num(i.offset_x, c.offset_x, -10, 10);
    if (has('offset_z')) c.offset_z = num(i.offset_z, c.offset_z, -10, 10);
    if (has('floor_y')) c.floor_y = num(i.floor_y, c.floor_y, -2, 2);
    if (i.trackers !== undefined || i['trackers[]'] !== undefined) {
        let l = i.trackers !== undefined ? i.trackers : i['trackers[]'];
        if (typeof l === 'string') { try { l = l.trim().startsWith('[') ? JSON.parse(l) : l.split(','); } catch (e) { l = []; } }
        c.trackers = [...new Set((Array.isArray(l) ? l : []).map(x => str(x).trim()).filter(x => TRACKABLE.includes(x)))].slice(0, 8);
    }
    if (has('rate_hz')) c.rate_hz = Math.round(num(i.rate_hz, c.rate_hz, 30, 90));
    if (has('tempo')) { let tp = num(i.tempo, c.tempo, 0, 1000); if (tp > 0 && tp <= 3) tp *= 100; c.tempo = Math.round(Math.max(50, Math.min(150, tp))); }   // Prozent (≤ 3 = Faktor)
    if (i.loop !== undefined) c.loop = truthy(i.loop);
    if (i.a !== undefined) c.a = i.a === '' || i.a === null ? 0 : num(i.a, c.a, 0, 36000);   // leer = Anfang
    if (i.b !== undefined) c.b = i.b === '' || i.b === null ? 0 : num(i.b, c.b, 0, 36000);   // leer/0 = Ende
    if (has('vmax')) c.vmax = num(i.vmax, c.vmax, 2, 20);
    if (has('mode') && MODES.includes(str(i.mode))) c.mode = str(i.mode);
    if (!MODES.includes(c.mode)) c.mode = 'trackers';
    if (has('avatar_index')) c.avatar_index = Math.round(num(i.avatar_index, c.avatar_index, 1, 255));
    if (has('avatar_offset_ms')) c.avatar_offset_ms = Math.round(num(i.avatar_offset_ms, c.avatar_offset_ms, -1000, 1000));
    return c;
}

// ======================================================================= Platzhalter-Sampler (Ruhelage), solange keine Datei geladen ist
const REST_SAMPLER = { duration: 0, fps: 30, boneNames: [], bonesAt: () => new Map(), morphsAt: () => new Map(), cameraAt: () => null };
function loadVmdModule() { try { return require('./vmd'); } catch (e) { return null; } }

const FADE_MS = 1000;
const VR_CHECK_MS = 1000;
const CALIB_MAX_MS = 120000;
const CLOCK_STALE_MS = 1500;
const MAX_FILE = 64 * 1024 * 1024;
const smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

class Dance {
    /** deps (für Tests): now(), setTimer(fn, ms), clearTimer(h), send(addr, ...args), vrActive(), sampler, vmd */
    constructor(app, deps = {}) {
        this.app = app;
        this.now = deps.now || (() => Date.now());
        this.setTimer = deps.setTimer || ((fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; });
        this.clearTimer = deps.clearTimer || (h => clearTimeout(h));
        this.sendFn = deps.send || ((addr, ...args) => this.app.game.osc.send(addr, ...args));
        this.vrFn = deps.vrActive || null;
        this.vmd = deps.vmd !== undefined ? deps.vmd : loadVmdModule();
        this.sampler = deps.sampler || null;
        this.file = deps.sampler ? { name: 'Test', model: '', duration: deps.sampler.duration || 0, bones: (deps.sampler.boneNames || []).length } : null;
        this.cfgCache = null;
        this.mode = 'idle';   // idle | calib | play | paused | fadeout
        this.timer = null;
        this.clock = { t: 0, at: this.now(), rate: 1, playing: false, src: 'own', last: 0 };
        this.last = null;     // letzte gesendete Tracker-Werte (Begrenzer)
        this.lastTick = 0;
        this.stats = { ticks: 0, sent: 0, limited: 0, maxStep: 0, wraps: 0 };
        this.lastStop = '';
        this.vrCheckAt = 0;
        this.avatarSent = 0; this.avatarTimer = null; this.runMode = 'trackers';   // Avatar-Tanz: gesendete Nummer, verzögertes Senden, Modus des laufenden Tanzes
        this.lapSeen = 0; this.fadeInAt = 0; this.fadeOutAt = 0; this.pausedT = 0; this.curT = 0; this.calibAt = 0; this.t0 = 0; this.k = 0;
    }

    // ---------------------------------------------------------------- Einstellungen (Tabelle settings, Schlüssel dance_cfg)
    cfg() {
        if (this.cfgCache) return this.cfgCache;
        let c = {};
        try { c = JSON.parse((this.app && this.app.db && this.app.db.setting('dance_cfg', '{}')) || '{}') || {}; } catch (e) { c = {}; }
        this.cfgCache = cleanCfg(c, DEF);
        return this.cfgCache;
    }
    saveCfg(input) {
        const before = this.cfg(), t = this.mode === 'play' || this.mode === 'paused' ? this.timeNow() : null;
        const c = cleanCfg(input, before);
        this.cfgCache = c;
        try { if (this.app && this.app.db) this.app.db.setSetting('dance_cfg', JSON.stringify(c)); } catch (e) { /* nur Zwischenspeicher */ }
        if (t !== null && this.clock.src === 'own' && c.tempo !== before.tempo) this.clock = Object.assign({}, this.clock, { t, at: this.now(), rate: c.tempo / 100 });   // Tempo ohne Sprung
        if (this.timer && c.rate_hz !== before.rate_hz && this.runMode !== 'avatar') this.resched();
        if (c.mode !== before.mode && this.mode !== 'idle') this.stop('mode');   // Modus nie mitten im Tanz wechseln
        return c;
    }

    // ---------------------------------------------------------------- SteamVR
    vrActive() {
        if (this.vrFn) { try { return !!this.vrFn(); } catch (e) { return false; } }
        const h = this.app && this.app.tools && this.app.tools.host;
        if (!h || typeof h.vrTools !== 'function') return false;
        try { const s = h.vrTools('state', {}); return !!(s && s.running); } catch (e) { return false; }
    }
    vrHint() { return this.vrActive() ? '' : 'SteamVR läuft nicht (oder der SteamVR-Helfer ist aus: Einstellungen → VR → SteamVR-Werkzeuge). Tracker gehen nur in VR raus – die Vorschau funktioniert trotzdem.'; }

    // ---------------------------------------------------------------- Datei
    load(input, files) {
        let buf = null, name = '';
        const f = files && (files.vmd || files.file);
        if (f && f.buffer) { buf = f.buffer; name = str(f.name || input.name); }
        else if (input.base64) {
            const b64 = str(input.base64).replace(/^data:[^,]*,/, '');
            if (b64.length > Math.ceil(MAX_FILE / 3) * 4 + 8) throw new UserError('Die Tanz-Datei ist zu groß (höchstens 64 MB).');
            buf = Buffer.from(b64, 'base64'); name = str(input.name);
        } else if (input.path) {
            const p = str(input.path);
            if (!/\.vmd$/i.test(p)) throw new UserError('Bitte eine MMD-Tanzdatei (.vmd) wählen.');
            let st; try { st = fs.statSync(p); } catch (e) { throw new UserError('Die Datei wurde nicht gefunden.'); }
            if (!st.isFile()) throw new UserError('Das ist keine Datei.');
            if (st.size > MAX_FILE) throw new UserError('Die Tanz-Datei ist zu groß (höchstens 64 MB).');
            buf = fs.readFileSync(p); name = path.basename(p);
        }
        if (!buf || !buf.length) throw new UserError('Keine Tanz-Datei empfangen.');
        if (buf.length > MAX_FILE) throw new UserError('Die Tanz-Datei ist zu groß (höchstens 64 MB).');
        if (!this.vmd) throw new UserError('Der VMD-Leser fehlt in dieser Version.');
        let v;
        try { v = this.vmd.parseVmd(buf); } catch (e) { throw new UserError(e.message || 'Die Datei ist keine gültige VMD-Datei.'); }
        if (v.kind === 'camera') throw new UserError('Das ist eine Kamera-Datei – fürs Tanzen brauchst du die Bewegungs-Datei (Kamera kommt in einer späteren Version).');
        if (v.kind !== 'motion' || !v.bones || !v.bones.length) throw new UserError('In dieser Datei steckt keine Körper-Bewegung (z. B. eine Requisite oder leer).');
        this.stop('load');
        this.sampler = this.vmd.createSampler(v);
        this.vmdData = v;   // 9.5.2: für den Export (backend/dancebake.js)
        const used = new Set(v.bones.map(b => b.name));
        const ours = SKEL.bones.map(b => b.name).filter(n => used.has(n));
        this.file = { kind: 'motion', morphs: (v.morphs || []).length, name: name.replace(/[\r\n]/g, '').slice(0, 120) || 'Tanz.vmd', model: str(v.model).slice(0, 40), duration: this.sampler.duration, keys: v.bones.length, bones: used.size, used: ours.length,
            ik: used.has('左足ＩＫ') || used.has('右足ＩＫ'), warnings: (v.warnings || []).slice(0, 5) };
        this.clock = { t: 0, at: this.now(), rate: this.cfg().tempo / 100, playing: false, src: 'own', last: 0 };
        return this.file;
    }

    // ---------------------------------------------------------------- Pose → Tracker
    sampleAt(t) {
        const sm = this.sampler || REST_SAMPLER;
        let pose = sm.bonesAt(Math.max(0, t));
        if (this.cfg().mirror) pose = mirrorPose(pose);
        return pose;
    }
    jointsAt(t, keys) { const c = this.cfg(); return jointsOf(solvePose(this.sampleAt(t)), calib(c), keys); }
    restJoints(keys) { return jointsOf(solvePose(new Map()), calib(this.cfg()), keys); }
    duration() { return (this.sampler && this.sampler.duration) || 0; }
    section() {
        const c = this.cfg(), d = this.duration();
        let a = Math.min(c.a, d), b = c.b > 0 ? Math.min(c.b, d) : d;
        if (b - a < 0.5) { a = 0; b = d; }
        return { a, b };
    }
    /** Zeit der Bewegung jetzt (Musik-Uhr oder eigene Uhr, hochgerechnet) */
    timeNow(nowMs) {
        const c = this.clock, n = nowMs === undefined ? this.now() : nowMs;
        return c.t + (c.playing ? Math.max(0, n - c.at) / 1000 * c.rate : 0);
    }
    /** Schleife/A–B: Zeit der Uhr → Zeit in der Bewegung */
    wrap(t) {
        const { a, b } = this.section(), c = this.cfg();
        if (!c.loop || b - a <= 0) return { t: Math.min(t, b), end: t >= b, lap: 0 };
        if (t < b) return { t, end: false, lap: 0 };
        const span = b - a, k = Math.floor((t - a) / span);
        return { t: a + (t - a) - k * span, end: false, lap: k };
    }

    // ---------------------------------------------------------------- Senden
    send(addr, ...args) { try { const r = this.sendFn(addr, ...args); if (r && r.catch) r.catch(() => {}); } catch (e) { /* UDP-Fehler dürfen nichts aufhalten */ } this.stats.sent++; }
    emit(frame) {
        const keys = this.cfg().trackers;
        for (let i = 0; i < keys.length; i++) {
            const j = frame[keys[i]]; if (!j) continue;
            const e = eulerZXY(j.q), base = '/tracking/trackers/' + (i + 1);
            this.send(base + '/position', { float: j.p[0] }, { float: j.p[1] }, { float: j.p[2] });
            this.send(base + '/rotation', { float: e[0] }, { float: e[1] }, { float: e[2] });
        }
    }
    /** Begrenzer: höchstens vmax m/s bzw. 1080 °/s je Tracker – echte Bewegung darunter bleibt unverändert, Einzelbild-Sprünge werden verteilt */
    limit(frame, dt) {
        const c = this.cfg(), maxD = c.vmax * dt, maxA = 1080 * DEG * dt, out = {};
        for (const k of Object.keys(frame)) {
            const j = frame[k], l = this.last && this.last[k];
            if (!l) { out[k] = j; continue; }
            let p = j.p, q = j.q;
            const d = len(sub(p, l.p));
            if (d > maxD) { p = add(l.p, scl(sub(p, l.p), maxD / d)); this.stats.limited++; }
            const ang = qangle(l.q, q);
            if (ang > maxA) q = qslerp(l.q, q, maxA / ang);
            this.stats.maxStep = Math.max(this.stats.maxStep, Math.min(d, maxD));
            out[k] = { p, q };
        }
        // nie unter den Boden
        const fy = c.floor_y;
        for (const k of Object.keys(out)) if (out[k].p[1] < fy) out[k] = { p: [out[k].p[0], fy, out[k].p[2]], q: out[k].q };
        return out;
    }
    blend(a, b, w) {
        const out = {};
        for (const k of Object.keys(b)) out[k] = a[k] ? { p: lerp3(a[k].p, b[k].p, w), q: qslerp(a[k].q, b[k].q, w) } : b[k];
        return out;
    }
    /** ein Bild berechnen (ohne Senden) – für tick() und Tests */
    frame(nowMs) {
        const keys = this.cfg().trackers, rest = this.restJoints(keys);
        if (this.mode === 'calib') return rest;
        let t = this.mode === 'paused' ? this.pausedT : this.timeNow(nowMs);
        const w = this.wrap(t);
        if (w.lap > this.lapSeen) { this.stats.wraps += w.lap - this.lapSeen; this.lapSeen = w.lap; }
        t = w.t; this.curT = t;
        if (this.mode === 'play' && w.end) { this.mode = 'fadeout'; this.fadeOutAt = nowMs; this.clock = Object.assign({}, this.clock, { t, at: nowMs, playing: false }); }
        const dance = this.jointsAt(t, keys);
        let k = smooth((nowMs - this.fadeInAt) / FADE_MS);
        if (this.mode === 'fadeout') k = Math.min(k, 1 - smooth((nowMs - this.fadeOutAt) / FADE_MS));
        return k >= 1 ? dance : this.blend(rest, dance, Math.max(0, k));
    }
    tick() {
        this.timer = null;
        if (this.mode === 'idle') return;
        const n = this.now();
        if (this.runMode === 'avatar') {   // Avatar-Tanz: nichts senden, nur das Ende erkennen (Taktgeber 10 Hz)
            const t = this.timeNow(n), d = this.duration();
            this.curT = d > 0 ? Math.min(t, d) : t;
            if (d > 0 && t >= d) { this.stop('end'); return; }
            this.timer = this.setTimer(() => this.tick(), 100);
            return;
        }
        if (n - this.vrCheckAt >= VR_CHECK_MS) { this.vrCheckAt = n; if (!this.vrActive()) { this.stop('vr'); return; } }
        if (this.mode === 'calib' && n - this.calibAt > CALIB_MAX_MS) { this.stop('calib_timeout'); return; }
        let f;
        try { f = this.frame(n); } catch (e) { this.stop('error'); this.lastStop = '\uE01E Tanz gestoppt: ' + e.message; return; }
        const dt = this.lastTick ? Math.min(0.1, Math.max(0.001, (n - this.lastTick) / 1000)) : 1 / this.cfg().rate_hz;
        f = this.limit(f, dt);
        this.last = f; this.lastTick = n; this.stats.ticks++;
        this.emit(f);
        if (this.mode === 'fadeout' && n - this.fadeOutAt >= FADE_MS) { this.stop('end'); return; }
        this.schedule(n);
    }
    /** Taktgeber mit Nachregeln: nächster Termin = Start + k·Periode; hängt er mehr als eine Periode hinterher, wird neu angesetzt (kein Nachholen in Schüben) */
    schedule(n) {
        const per = 1000 / this.cfg().rate_hz;
        this.k++;
        let due = this.t0 + this.k * per;
        if (n - due > per) { this.t0 = n; this.k = 1; due = n + per; }
        this.timer = this.setTimer(() => this.tick(), Math.max(0, due - n));
    }
    resched() { if (this.timer) { this.clearTimer(this.timer); this.timer = null; } const n = this.now(); this.t0 = n; this.k = 0; this.schedule(n); }
    startLoop() {
        const n = this.now();
        if (this.timer) { this.clearTimer(this.timer); this.timer = null; }
        this.t0 = n; this.k = 0; this.vrCheckAt = n;
        this.tick();
    }

    // ---------------------------------------------------------------- Steuerung
    needVr() { if (!this.vrActive()) throw new UserError(this.vrHint()); }
    avatarMode() { return this.cfg().mode === 'avatar'; }
    /** Avatar-Tanz starten: Tanz-Nummer senden (mit Versatz > 0 verzögert) */
    playAvatar() {
        const c = this.cfg(), n = this.now(), idx = c.avatar_index;
        if (this.mode === 'play') return this.state();
        this.mode = 'play'; this.runMode = 'avatar'; this.fadeInAt = n; this.lapSeen = 0; this.curT = 0;
        if (this.clock.src === 'own' || n - this.clock.last > CLOCK_STALE_MS) this.clock = { t: 0, at: n, rate: c.tempo / 100, playing: true, src: 'own', last: 0 };
        const go = () => { this.avatarTimer = null; if (this.mode !== 'play' || this.runMode !== 'avatar') return; this.send(AVATAR_PARAM, idx); this.avatarSent = idx; };
        if (this.avatarTimer) { try { this.clearTimer(this.avatarTimer); } catch (e) { /* egal */ } this.avatarTimer = null; }
        if (c.avatar_offset_ms > 0) this.avatarTimer = this.setTimer(go, c.avatar_offset_ms); else go();
        if (this.timer) { this.clearTimer(this.timer); this.timer = null; }
        this.timer = this.setTimer(() => this.tick(), 100);
        return this.state();
    }
    calibrate(input) {
        if (input && Object.keys(input).some(k => k in DEF)) this.saveCfg(input);
        if (truthy(input && input.off)) { if (this.mode === 'calib') this.stop('calib_off'); return this.state(); }
        this.needVr();
        if (this.mode === 'play' || this.mode === 'fadeout') this.stop('calib');
        const was = this.mode;
        this.mode = 'calib'; this.calibAt = this.now();
        if (was === 'idle') { this.last = null; this.lastTick = 0; }
        this.startLoop();
        return Object.assign(this.state(), { msg: 'Stell dich gerade hin – VRC Nexus hält die Tracker in deiner Ruhe-Haltung. Jetzt in VRChat kalibrieren, dann ▶ Start.' });
    }
    play() {
        if (this.avatarMode()) return this.playAvatar();   // ohne VR, ohne Datei möglich (der Tanz steckt im Avatar)
        if (!this.sampler) throw new UserError('Bitte zuerst eine Tanz-Datei (.vmd) laden.');
        this.needVr();
        if (this.mode === 'paused') {
            this.mode = 'play';
            if (this.clock.src === 'own' || this.now() - this.clock.last > CLOCK_STALE_MS) this.clock = Object.assign({}, this.clock, { t: this.pausedT, at: this.now(), playing: true, src: 'own' });
            if (!this.timer) this.startLoop();
            return this.state();
        }
        if (this.mode === 'play') return this.state();
        const n = this.now(), { a, b } = this.section();
        let t = this.timeNow(n);
        if (t < a || t >= b) t = a;
        const fromIdle = this.mode === 'idle';
        this.mode = 'play'; this.runMode = 'trackers'; this.fadeInAt = n; this.lapSeen = 0;
        if (this.clock.src === 'own' || n - this.clock.last > CLOCK_STALE_MS) this.clock = { t, at: n, rate: this.cfg().tempo / 100, playing: true, src: 'own', last: 0 };
        if (fromIdle) { this.last = null; this.lastTick = 0; this.stats = { ticks: 0, sent: 0, limited: 0, maxStep: 0, wraps: 0 }; }
        this.startLoop();
        return this.state();
    }
    pause() {
        if (this.runMode === 'avatar' && this.mode !== 'idle') { this.stop('stop'); return this.state(); }   // Avatar-Animation kann nicht pausieren
        if (this.mode !== 'play' && this.mode !== 'fadeout') return this.state();
        const n = this.now();
        this.clock = Object.assign({}, this.clock, { t: this.timeNow(n), at: n, playing: false });
        this.pausedT = this.clock.t;
        this.mode = 'paused';   // hält die aktuelle Haltung (Tracker frieren nicht mitten in der Luft ein, weil weiter gesendet wird)
        return this.state();
    }
    seek(t) {
        const d = this.duration(), n = this.now();
        const tt = Math.max(0, Math.min(d, num(t, 0, 0, 36000)));
        this.clock = Object.assign({}, this.clock, { t: tt, at: n });
        this.lapSeen = 0; this.pausedT = tt;
        if (this.mode === 'fadeout') { this.mode = 'play'; this.clock.playing = true; }
        return this.state();
    }
    /** Musik-Uhr aus dem Fenster (~10 Hz): Bewegung folgt der Musik */
    musicClock(input) {
        const n = this.now(), t = num(input.t, 0, 0, 36000), rate = num(input.rate, 1, 0.25, 4);
        this.clock = { t, at: n, rate, playing: truthy(input.playing), src: 'music', last: n };
        return { ok: true, t, mode: this.mode };
    }
    /**
     * Sofort-Stopp (Stopp, Panik, Spielzeug-Stopp, Handmenü, VR weg, App-Ende): zuerst synchron Taktgeber aus und Zustand
     * „idle“, dann EINE letzte Nachricht je Tracker in die Kalibrier-Haltung (loslassen). Danach kommt nichts mehr.
     */
    stop(why) {
        if (this.timer) { try { this.clearTimer(this.timer); } catch (e) { /* weiter */ } this.timer = null; }
        if (this.avatarTimer) { try { this.clearTimer(this.avatarTimer); } catch (e) { /* weiter */ } this.avatarTimer = null; }
        const was = this.mode, wasAvatar = this.runMode === 'avatar';
        this.mode = 'idle'; this.runMode = 'trackers';
        // Avatar-Tanz: sofort NexusDance = 0 (auch ohne laufenden Tanz, wenn der Modus gewählt ist – Panik soll nie etwas offen lassen)
        if (this.avatarSent || wasAvatar || this.cfg().mode === 'avatar') { this.send(AVATAR_PARAM, 0); this.avatarSent = 0; }
        if (this.clock.playing) this.clock = Object.assign({}, this.clock, { t: this.timeNow(), at: this.now(), playing: false });
        if (was !== 'idle') {
            this.lastStop = { mode: '\uE036 Tanz gestoppt (Modus gewechselt).', panic: '\uE01E Tanz durch Panik gestoppt.', vr: '\uE01E SteamVR ist weg – Tanz gestoppt.', end: 'Tanz zu Ende.', toys: '\uE036 Tanz gestoppt.', handmenu: '\uE036 Tanz gestoppt.', quit: '', calib_timeout: 'Kalibrier-Haltung nach 2 Minuten beendet.' }[str(why)] || '\uE036 Tanz gestoppt.';
            if (!wasAvatar) { try { this.emit(this.restJoints(this.cfg().trackers)); } catch (e) { /* Loslassen darf den Stopp nie aufhalten */ } }
            // 9.5.1: Stopp von außen (Panik, Spielzeug-Stopp, Handmenü, VR weg) → Musik und virtuelles Mikro in der Oberfläche sofort aus
            if (str(why) !== 'stop') { try { const h = this.app && this.app.tools && this.app.tools.host; if (h && h.danceCmd) Promise.resolve(h.danceCmd('stop')).catch(() => {}); } catch (e) { /* Fenster zu */ } }
        }
        this.last = null; this.lastTick = 0;
        return was !== 'idle';
    }

    state() {
        const c = this.cfg(), vr = this.vrActive();
        const n = this.now(), stale = this.clock.src === 'music' && n - this.clock.last > CLOCK_STALE_MS;
        const osc = !!(this.app && this.app.game && this.app.game.osc && this.app.game.osc.active);
        const playing = this.mode === 'play' || this.mode === 'fadeout', hints = [];
        if (this.file && !this.file.ik) hints.push('Diese Tanz-Datei hat keine Bein-IK (足ＩＫ) – die Füße bleiben am Platz der Ruhe-Haltung.');
        if (this.mode === 'calib') hints.push('Kalibrier-Haltung aktiv: gerade hinstellen und in VRChat kalibrieren.');
        const av = c.mode === 'avatar';
        if (av) hints.push('Avatar-Tanz: dein Avatar braucht die Nexus-Tanz-Ebene aus dem Unity-Werkzeug (derselbe Tanz exportiert, Parameter „NexusDance“). Kopf und Hände tanzen mit, SteamVR ist nicht nötig.');
        return {
            available: true, mode: this.mode, playing, rate: Math.round((this.clock.src === 'music' && !stale ? this.clock.rate : c.tempo / 100) * 1000) / 1000,
            loaded: this.file, osc, hints, sending: this.mode === 'idle' || this.runMode === 'avatar' ? 0 : c.trackers.length,
            avatar: { on: av, index: c.avatar_index, offset_ms: c.avatar_offset_ms, sent: this.avatarSent, param: AVATAR_PARAM.slice(19), music_delay_ms: av && c.avatar_offset_ms < 0 ? -c.avatar_offset_ms : 0 }, t: Math.round((this.mode === 'idle' || this.mode === 'calib' ? this.wrap(this.timeNow(n)).t : (this.curT || 0)) * 1000) / 1000,
            duration: this.duration(), section: this.section(), file: this.file, cfg: c, vr: { running: vr }, vr_hint: vr ? '' : this.vrHint(), clock: stale ? 'own' : this.clock.src,
            trackers: c.trackers.map((k, i) => ({ n: i + 1, joint: k, label: TRACK_LABEL[k] })), trackable: TRACKABLE.map(k => ({ joint: k, label: TRACK_LABEL[k] })),
            stats: Object.assign({}, this.stats, { maxStep: Math.round(this.stats.maxStep * 1000) / 1000 }), last_stop: this.lastStop,
            note: 'Bitte die Nutzungsbedingungen der Motion-, Kamera- und Musik-Autor:innen beachten (Credits nennen).',
        };
    }
    preview(t) {
        const c = this.cfg(), tt = t === undefined || t === '' ? this.timeNow() : num(t, 0, 0, 36000);
        const G = solvePose(this.sampleAt(this.wrap(tt).t)), C = calib(c), J = jointsOf(G, C);
        const r3 = v => v.map(x => Math.round(x * 10000) / 10000);
        const joints = {}; for (const k of Object.keys(J)) joints[k] = r3(J[k].p);
        return { t: tt, joints, rot: Object.fromEntries(c.trackers.map(k => [k, r3(eulerZXY(J[k].q))])), trackers: c.trackers.map((k, i) => ({ n: i + 1, joint: k, pos: joints[k], rot: r3(eulerZXY(J[k].q)) })),
            ik: G.ik ? { l: { reached: G.ik['左'].reached }, r: { reached: G.ik['右'].reached } } : null, units: 'm', axes: 'unity' };
    }

    async handle(act, input, files) {
        input = input || {};
        switch (act) {
            case 'dance_state': return this.state();
            case 'dance_load': { const f = this.load(input, files); return Object.assign(this.state(), { loaded: f, msg: '\uE039 Tanz geladen.' }); }
            case 'dance_cfg': this.saveCfg(input); return this.state();
            case 'dance_calibrate': return this.calibrate(input);
            case 'dance_play': return this.play();
            case 'dance_pause': return this.pause();
            case 'dance_seek': return this.seek(input.t);
            case 'dance_stop': this.stop('stop'); return Object.assign(this.state(), { msg: '\uE036 Tanz gestoppt.' });
            case 'dance_clock': return this.musicClock(input);
            case 'dance_preview': return this.preview(input.t);
            case 'dance_export': case 'dance_morphs': case 'dance_campath': return require('./dancebake').action(this, act, input);   // 9.5.2
        }
        throw new UserError('Unbekannte Tanz-Aktion.');
    }
}

module.exports = { Dance, AVATAR_PARAM, MODES, SKEL, SKEL_FULL, buildSkeleton, MODEL_H, JOINTS, TRACKABLE, DEF, cleanCfg, fk, solvePose, solveLeg, legReach, mirrorPose, swapLR, calib, jointsOf, eulerZXY, quatFromEulerZXY,
    qmul, qrot, qaxis, qinv, qnorm, qslerp, qfromto, qangle, KNEE_MIN, KNEE_MAX, REST_SAMPLER };

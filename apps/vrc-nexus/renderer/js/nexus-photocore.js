'use strict';
/* VRC Nexus 9.3 – Kern für das 📸 Foto-Studio (eigene Umsetzung, ohne Abhängigkeiten).
 *
 * Reine Rechnung, damit sie ohne VRChat, Kamera oder Bildschirm getestet werden kann (tests/photostudio.test.js):
 *   • Kamera-Fahrten: Punkte (Zeit + Pose + Zoom/Fokus/Blende) säubern, Winkel entfalten, linear / weich (ease) /
 *     glatt (Catmull-Rom) dazwischen rechnen, Abtastung für Vorschau und Wiedergabe.
 *   • Serienbilder: Abstands-Muster (gleichmäßig, schneller, langsamer, Gruppen, eigene Liste) und eine Kamera-Bewegung
 *     je Foto (Umkreisen, Zoom-Fahrt, Heben, Heranfahren).
 *   • Bearbeitung: Zuschnitt (frei, 1:1, 4:5, 9:16 …), Drehen/Spiegeln als Zeichen-Plan, Belichtung/Kontrast/Sättigung/
 *     Temperatur/Vignette auf RGBA-Puffern, Text-/Sticker-Lage.
 *   • Metadaten: PNG-Textblöcke / eXIf / tIME und JPEG-EXIF/XMP/IPTC/Kommentare entfernen (GPS & Co. verlassen nie die App),
 *     optional einen eigenen Beschreibungs-Block (PNG) einsetzen.
 * Wird im Fenster (nexus-photostudio.js, nexus-photoworker.js) und im Hauptprogramm (backend/photostudio.js) benutzt.
 */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m; else root.NexusPhotoCore = m;
})(typeof self !== 'undefined' ? self : this, function () {
    const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const round = (v, d = 3) => { const f = Math.pow(10, d); return Math.round(v * f) / f || 0; };   // „|| 0“: nie -0
    const wrap180 = a => { let x = ((a + 180) % 360 + 360) % 360 - 180; if (x === -180) x = 180; return x; };

    // ================================================================ Kamera-Fahrten
    /** Werte neben der Pose, die VRChat über /usercamera/… annimmt (Grenzen wie backend/camera.js) */
    const EXTRA = [['zoom', 'Zoom', 20, 150], ['focus', 'FocalDistance', 0, 10], ['aperture', 'Aperture', 1.4, 32], ['exposure', 'Exposure', -10, 4]];
    const EASES = ['linear', 'ease', 'smooth'];
    const MAX_KEYS = 60, MAX_T = 600, MIN_HZ = 5, MAX_HZ = 30;

    function cleanPose(p) {
        let a = p;
        if (typeof a === 'string') a = a.replace(/[[\]]/g, ' ').trim().split(/[\s,;]+/);   // auch „[1, 2, …]“
        a = (Array.isArray(a) ? a : []).slice(0, 6).map(Number);
        if (a.length !== 6 || a.some(n => !Number.isFinite(n))) return null;
        return a.map((n, i) => i < 3 ? clamp(n, -100000, 100000) : wrap180(n));
    }
    /** Fahrt säubern: Punkte nach Zeit sortiert, gültige Pose, Grenzen; ungültige Punkte fallen weg */
    function cleanPath(p) {
        p = p && typeof p === 'object' ? p : {};
        const keys = [];
        for (const k of (Array.isArray(p.keys) ? p.keys : []).slice(0, MAX_KEYS)) {
            if (!k || typeof k !== 'object') continue;
            const pose = cleanPose(k.pose);
            if (!pose) continue;
            const o = { t: round(clamp(num(k.t, 0), 0, MAX_T), 2), pose };
            for (const [f, , lo, hi] of EXTRA) if (k[f] !== undefined && k[f] !== null && k[f] !== '' && Number.isFinite(Number(k[f]))) o[f] = clamp(Number(k[f]), lo, hi);
            if (k.shot === true || k.shot === 1 || k.shot === '1' || k.shot === 'true') o.shot = true;
            keys.push(o);
        }
        keys.sort((a, b) => a.t - b.t);
        // gleiche Zeiten auseinanderziehen (sonst Division durch null)
        for (let i = 1; i < keys.length; i++) if (keys[i].t <= keys[i - 1].t) keys[i].t = round(keys[i - 1].t + 0.1, 2);
        return { name: String(p.name == null ? '' : p.name).replace(/[\x00-\x1f]/g, '').trim().slice(0, 40), ease: EASES.includes(p.ease) ? p.ease : 'ease',
            rate: clamp(Math.round(num(p.rate, 20)), MIN_HZ, MAX_HZ), loop: p.loop === true || p.loop === '1' || p.loop === 'true', keys };
    }
    const duration = p => (p.keys.length ? p.keys[p.keys.length - 1].t : 0);
    /** Gesamtdauer ändern: alle Zeiten im gleichen Verhältnis strecken */
    function scaleDuration(p, secs) {
        const d = duration(p), want = clamp(num(secs, d), 0.5, MAX_T);
        if (!d) return p;
        const f = want / d;
        return Object.assign({}, p, { keys: p.keys.map(k => Object.assign({}, k, { t: round(k.t * f, 2) })) });
    }
    /** Drehwinkel entfalten: jeder Winkel höchstens 180° vom vorigen entfernt (kürzester Weg, auch für Catmull-Rom) */
    function unwrapKeys(keys) {
        const out = keys.map(k => Object.assign({}, k, { pose: k.pose.slice() }));
        for (let i = 1; i < out.length; i++) for (let j = 3; j < 6; j++) {
            const prev = out[i - 1].pose[j];
            out[i].pose[j] = prev + wrap180(out[i].pose[j] - prev);
        }
        return out;
    }
    function easeFn(name, u) {
        if (name === 'ease') return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        return u;
    }
    const lerp = (a, b, u) => a + (b - a) * u;
    /** Catmull-Rom (gleichmäßig) zwischen p1 und p2 */
    const cr = (p0, p1, p2, p3, u) => 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);

    /** Zustand der Kamera zur Zeit t (Sekunden) – { pose[6], zoom?, focus?, aperture?, exposure? }; keys = entfaltete Punkte */
    function sampleKeys(keys, ease, t) {
        if (!keys.length) return null;
        if (t <= keys[0].t || keys.length === 1) return finish(keys[0].pose, keys, 0, 0, 0);
        const last = keys.length - 1;
        if (t >= keys[last].t) return finish(keys[last].pose, keys, last, last, 0);
        let i = 0;
        while (i < last - 1 && t > keys[i + 1].t) i++;
        const a = keys[i], b = keys[i + 1], raw = (t - a.t) / (b.t - a.t);
        let pose;
        if (ease === 'smooth') {
            const p0 = keys[Math.max(0, i - 1)], p3 = keys[Math.min(last, i + 2)];
            pose = a.pose.map((v, j) => cr(p0.pose[j], v, b.pose[j], p3.pose[j], raw));
        } else {
            const u = easeFn(ease, raw);
            pose = a.pose.map((v, j) => lerp(v, b.pose[j], u));
        }
        return finish(pose, keys, i, i + 1, ease === 'smooth' ? raw : easeFn(ease, raw));
    }
    function finish(pose, keys, i, j, u) {
        const o = { pose: pose.map((v, k) => round(k < 3 ? v : wrap180(v), 4)) };
        for (const [f] of EXTRA) {
            const a = keys[i][f], b = keys[j][f];
            if (a !== undefined && b !== undefined) o[f] = round(lerp(a, b, u), 3);
            else if (a !== undefined && u < 1) o[f] = a;   // nur ein Ende hat den Wert → halten
            else if (b !== undefined && i === j) o[f] = b;
        }
        return o;
    }
    /** bequeme Hülle: Fahrt säubern + entfalten, dann abtasten */
    function prepare(path) { const p = cleanPath(path); return Object.assign(p, { keys: unwrapKeys(p.keys), duration: duration(p) }); }
    function sampleAt(path, t) { const p = path.duration === undefined ? prepare(path) : path; return sampleKeys(p.keys, p.ease, t); }
    /** gleichmäßige Abtastung (Vorschau: höchstens max Punkte) */
    function samples(path, rate, max) {
        const p = path.duration === undefined ? prepare(path) : path;
        if (!p.keys.length) return [];
        const hz = clamp(num(rate, p.rate), 0.1, MAX_HZ), d = p.duration;
        let n = Math.max(1, Math.ceil(d * hz));
        if (max && n > max) n = max;
        const out = [];
        for (let k = 0; k <= n; k++) { const t = d * k / n; out.push(Object.assign({ t: round(t, 3) }, sampleKeys(p.keys, p.ease, t))); }
        return out;
    }

    // ================================================================ Richtung & Umkreisen (Unity: Y nach oben, Gieren um Y, 0° = +Z)
    const RAD = Math.PI / 180;
    /** Blickrichtung aus Neigen (rx) und Gieren (ry) */
    function forward(rx, ry) { const p = rx * RAD, y = ry * RAD; return [Math.sin(y) * Math.cos(p), -Math.sin(p), Math.cos(y) * Math.cos(p)]; }
    /** Punkt (x, z) um die Y-Achse drehen – passend zu forward(): Gieren um θ */
    function rotY(x, z, deg) { const a = deg * RAD, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, z * c - x * s]; }
    /** Kamera-Drehung, die von pos nach target schaut */
    function lookAt(pos, target) {
        const dx = target[0] - pos[0], dy = target[1] - pos[1], dz = target[2] - pos[2];
        return [round(-Math.atan2(dy, Math.hypot(dx, dz)) / RAD, 4), round(Math.atan2(dx, dz) / RAD, 4)];
    }

    // ================================================================ Serienbilder
    const PATTERNS = ['even', 'faster', 'slower', 'groups', 'list'];
    const MOVES = ['none', 'orbit', 'zoom', 'rise', 'dolly'];
    const MIN_GAP = 0.3, MAX_GAP = 600, MAX_SHOTS = 100;
    function cleanBurst(o) {
        o = o && typeof o === 'object' ? o : {};
        const list = String(o.list == null ? '' : o.list).split(/[\s,;]+/).map(Number).filter(n => Number.isFinite(n) && n > 0).slice(0, 100).map(n => clamp(n, MIN_GAP, MAX_GAP));
        return { count: clamp(Math.round(num(o.count, 5)), 1, MAX_SHOTS), pattern: PATTERNS.includes(o.pattern) ? o.pattern : 'even', interval: clamp(num(o.interval, 2), MIN_GAP, MAX_GAP),
            group: clamp(Math.round(num(o.group, 3)), 1, 50), pause: clamp(num(o.pause, 5), MIN_GAP, MAX_GAP), list: list.length ? list : [1],
            delay: clamp(num(o.delay, 0), 0, 60), move: MOVES.includes(o.move) ? o.move : 'none', radius: clamp(num(o.radius, 2), 0.2, 50), degrees: clamp(num(o.degrees, 360), -720, 720),
            zoom_to: clamp(num(o.zoom_to, 40), 20, 150), rise: clamp(num(o.rise, 1), -20, 20), dolly: clamp(num(o.dolly, 1), -50, 50), settle: clamp(Math.round(num(o.settle, 400)), 0, 5000) };
    }
    /** Abstände (Sekunden) zwischen den Fotos: count - 1 Werte */
    function burstGaps(b) {
        const n = b.count, out = [];
        for (let i = 0; i < n - 1; i++) {
            const f = n > 2 ? i / (n - 2) : 0;
            let g = b.interval;
            if (b.pattern === 'faster') g = b.interval * (1 - 0.7 * f);
            else if (b.pattern === 'slower') g = b.interval * (0.3 + 0.7 * f);
            else if (b.pattern === 'groups') g = (i + 1) % b.group === 0 ? b.pause : b.interval;
            else if (b.pattern === 'list') g = b.list[i % b.list.length];
            out.push(round(clamp(g, MIN_GAP, MAX_GAP), 3));
        }
        return out;
    }
    /** Ablauf: [{ at (s ab Start), pose?, zoom? }] – start = { pose, zoom } (aktuelle Kamera) */
    function burstPlan(opts, start) {
        const b = cleanBurst(opts), gaps = burstGaps(b), pose0 = start && cleanPose(start.pose), zoom0 = clamp(num(start && start.zoom, 45), 20, 150);
        const shots = [];
        let at = b.delay;
        const full = b.move === 'orbit' && (Math.abs(Math.abs(b.degrees) - 360) < 1e-6 || Math.abs(b.degrees) > 360);   // volle Runde: kein doppeltes Foto am Start
        for (let i = 0; i < b.count; i++) {
            const f = b.count > 1 ? i / (full ? b.count : b.count - 1) : 0, s = { at: round(at, 3) };
            if (b.move !== 'none' && pose0) {
                const [x, y, z, rx, ry, rz] = pose0;
                if (b.move === 'orbit') {
                    const fw = forward(0, ry), cx = x + fw[0] * b.radius, cz = z + fw[2] * b.radius, th = b.degrees * f;
                    const [vx, vz] = rotY(x - cx, z - cz, th);
                    s.pose = [round(cx + vx, 4), y, round(cz + vz, 4), rx, round(wrap180(ry + th), 4), rz];
                } else if (b.move === 'rise') s.pose = [x, round(y + b.rise * f, 4), z, rx, ry, rz];
                else if (b.move === 'dolly') { const fw = forward(rx, ry), d = b.dolly * f; s.pose = [round(x + fw[0] * d, 4), round(y + fw[1] * d, 4), round(z + fw[2] * d, 4), rx, ry, rz]; }
                else if (b.move === 'zoom') s.zoom = round(lerp(zoom0, b.zoom_to, b.count > 1 ? i / (b.count - 1) : 0), 2);
            } else if (b.move === 'zoom') s.zoom = round(lerp(zoom0, b.zoom_to, b.count > 1 ? i / (b.count - 1) : 0), 2);
            shots.push(s);
            if (i < gaps.length) at += gaps[i];
        }
        return { opts: b, shots, total: round(at, 3), needs_pose: ['orbit', 'rise', 'dolly'].includes(b.move) && !pose0 };
    }

    // ================================================================ Bearbeitung: Zuschnitt, Drehen
    const ASPECTS = { free: 0, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16, '16:9': 16 / 9, '3:2': 3 / 2, '2:3': 2 / 3 };
    const rotatedSize = (w, h, rot) => (((rot % 360) + 360) % 360 === 90 || ((rot % 360) + 360) % 360 === 270 ? [h, w] : [w, h]);
    /** größter mittiger Ausschnitt mit Seitenverhältnis (Pixel) */
    function fitCrop(w, h, aspect) {
        const a = typeof aspect === 'string' ? ASPECTS[aspect] : num(aspect, 0);
        if (!a) return { x: 0, y: 0, w, h };
        let cw = w, ch = Math.round(w / a);
        if (ch > h) { ch = h; cw = Math.round(h * a); }
        return { x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2), w: cw, h: ch };
    }
    /** Ausschnitt im Bild halten, Mindestgröße, Seitenverhältnis erzwingen (Höhe folgt der Breite) */
    function clampCrop(c, w, h, aspect) {
        const a = typeof aspect === 'string' ? ASPECTS[aspect] : num(aspect, 0), MIN = Math.min(16, w, h);
        let cw = clamp(Math.round(num(c && c.w, w)), MIN, w), ch = clamp(Math.round(num(c && c.h, h)), MIN, h);
        if (a) { ch = Math.round(cw / a); if (ch > h) { ch = h; cw = Math.round(h * a); } if (ch < MIN) { ch = MIN; cw = Math.min(w, Math.round(MIN * a)); } }
        const x = clamp(Math.round(num(c && c.x, 0)), 0, w - cw), y = clamp(Math.round(num(c && c.y, 0)), 0, h - ch);
        return { x, y, w: cw, h: ch };
    }
    /** normierten Ausschnitt (0…1, bezogen auf das gedrehte Bild) in Pixel umrechnen */
    function cropPixels(n, w, h) {
        n = n || { x: 0, y: 0, w: 1, h: 1 };
        const x = clamp(Math.round(num(n.x, 0) * w), 0, w - 1), y = clamp(Math.round(num(n.y, 0) * h), 0, h - 1);
        return { x, y, w: clamp(Math.round(num(n.w, 1) * w), 1, w - x), h: clamp(Math.round(num(n.h, 1) * h), 1, h - y) };
    }
    const normCrop = (c, w, h) => ({ x: c.x / w, y: c.y / h, w: c.w / w, h: c.h / h });
    /** Skalierung, damit die längere Kante höchstens max Pixel hat (nie vergrößern) */
    const fitScale = (w, h, max) => Math.min(1, max / Math.max(w, h, 1));
    /**
     * Zeichen-Plan für ctx.setTransform-freie Umsetzung: Liste von [op, ...args] (scale / translate / rotate),
     * danach drawImage(src, 0, 0). Ausgabe = Ausschnitt (Pixel im gedrehten Bild) × Skalierung s.
     */
    function drawPlan(sw, sh, rot, flip, crop, s) {
        const r = ((Math.round(num(rot, 0) / 90) * 90) % 360 + 360) % 360, [rw, rh] = rotatedSize(sw, sh, r);
        const ops = [['scale', s, s], ['translate', -crop.x, -crop.y]];
        if (flip) ops.push(['translate', rw, 0], ['scale', -1, 1]);
        if (r === 90) ops.push(['translate', rw, 0], ['rotate', Math.PI / 2]);
        else if (r === 180) ops.push(['translate', rw, rh], ['rotate', Math.PI]);
        else if (r === 270) ops.push(['translate', 0, rh], ['rotate', -Math.PI / 2]);
        return { ops, out: [Math.max(1, Math.round(crop.w * s)), Math.max(1, Math.round(crop.h * s))], rotated: [rw, rh], rot: r };
    }
    /** Plan auf einen Punkt der Quelle anwenden (für Tests und Klick-Umrechnung) */
    function applyPlan(ops, x, y) {
        // Canvas-Transformationen wirken von hinten nach vorn auf den Punkt
        for (let i = ops.length - 1; i >= 0; i--) {
            const [op, a, b] = ops[i];
            if (op === 'scale') { x *= a; y *= b; }
            else if (op === 'translate') { x += a; y += b; }
            else if (op === 'rotate') { const c = Math.cos(a), s = Math.sin(a), nx = x * c - y * s, ny = x * s + y * c; x = nx; y = ny; }
        }
        return [round(x, 6), round(y, 6)];
    }

    // ================================================================ Bearbeitung: Farbe (RGBA-Puffer, in place)
    const ADJ = { exposure: [-2, 2, 0], contrast: [-100, 100, 0], saturation: [-100, 100, 0], temperature: [-100, 100, 0], vignette: [0, 100, 0] };
    function cleanAdjust(a) { a = a || {}; const o = {}; for (const [k, [lo, hi, d]] of Object.entries(ADJ)) o[k] = clamp(num(a[k], d), lo, hi); return o; }
    const isNeutral = a => Object.keys(ADJ).every(k => !a[k]);
    /** Tabellen je Kanal: Belichtung (Blendenstufen) × Temperatur-Verstärkung, dann Kontrast um die Mitte */
    function buildLut(a) {
        const exp = Math.pow(2, a.exposure), t = a.temperature / 100;
        const gain = [1 + 0.18 * t, 1 + 0.02 * t, 1 - 0.18 * t];
        const c = a.contrast * 2.55, cf = (259 * (c + 255)) / (255 * (259 - c));
        return gain.map(g => { const l = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) l[v] = Math.round((v * exp * g - 128) * cf + 128); return l; });
    }
    function applyAdjust(data, w, h, adjust) {
        const a = cleanAdjust(adjust);
        if (isNeutral(a)) return data;
        const [lr, lg, lb] = buildLut(a), sat = 1 + a.saturation / 100, vig = a.vignette / 100 * 0.85, cx = w / 2, cy = h / 2;
        for (let y = 0, p = 0; y < h; y++) {
            const dy = (y + 0.5 - cy) / cy;
            for (let x = 0; x < w; x++, p += 4) {
                let r = lr[data[p]], g = lg[data[p + 1]], b = lb[data[p + 2]];
                if (sat !== 1) { const L = 0.2126 * r + 0.7152 * g + 0.0722 * b; r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat; }
                if (vig) {
                    const dx = (x + 0.5 - cx) / cx, d = Math.sqrt((dx * dx + dy * dy) / 2), k = d > 0.35 ? Math.pow((d - 0.35) / 0.65, 2) : 0, f = 1 - vig * Math.min(1, k);
                    r *= f; g *= f; b *= f;
                }
                data[p] = r; data[p + 1] = g; data[p + 2] = b;   // Uint8ClampedArray rundet und begrenzt selbst
            }
        }
        return data;
    }

    // ================================================================ Text & Sticker
    const STICKERS = ['✨', '💖', '⭐', '🌸', '👻', '🔥', '🎉', '😺', '🌙', '💫', '📸', '🎶'];
    function cleanOverlay(o) {
        o = o || {};
        const kind = o.kind === 'sticker' ? 'sticker' : 'text';
        const text = String(o.text == null ? '' : o.text).replace(/[\x00-\x09\x0b-\x1f]/g, '').slice(0, kind === 'sticker' ? 8 : 120);
        return { kind, text, x: clamp(num(o.x, 0.5), 0, 1), y: clamp(num(o.y, 0.85), 0, 1), size: clamp(num(o.size, kind === 'sticker' ? 12 : 6), 2, 40),
            color: /^#[0-9a-f]{6}$/i.test(String(o.color)) ? String(o.color).toLowerCase() : '#ffffff', shadow: o.shadow !== false && o.shadow !== '0' };
    }
    /** Lage in Pixeln: Mitte (x, y) und Schriftgröße (Prozent der Bildhöhe) */
    function overlayBox(o, w, h) { const c = cleanOverlay(o); return { x: Math.round(c.x * w), y: Math.round(c.y * h), px: Math.max(8, Math.round(c.size / 100 * h)) }; }
    /** auf einen 2D-Kontext zeichnen (Fenster und Worker) */
    function drawOverlays(ctx, items, w, h, font) {
        for (const it of items || []) {
            const c = cleanOverlay(it), b = overlayBox(c, w, h);
            if (!c.text) continue;
            ctx.save();
            ctx.font = (c.kind === 'text' ? '600 ' : '') + b.px + 'px ' + (font || 'system-ui, "Segoe UI", sans-serif') + ', "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"';   // Sticker brauchen eine Emoji-Schrift
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = c.color;
            if (c.shadow) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = Math.max(2, b.px / 8); ctx.shadowOffsetY = Math.max(1, b.px / 24); }
            const lines = c.text.split('\n').slice(0, 6);
            lines.forEach((l, i) => ctx.fillText(l, b.x, b.y + (i - (lines.length - 1) / 2) * b.px * 1.15));
            ctx.restore();
        }
    }
    function cleanEdit(e) {
        e = e || {};
        return { rot: ((Math.round(num(e.rot, 0) / 90) * 90) % 360 + 360) % 360, flip: e.flip === true || e.flip === '1', aspect: Object.prototype.hasOwnProperty.call(ASPECTS, e.aspect) ? e.aspect : 'free',
            crop: e.crop && typeof e.crop === 'object' ? { x: clamp(num(e.crop.x, 0), 0, 1), y: clamp(num(e.crop.y, 0), 0, 1), w: clamp(num(e.crop.w, 1), 0.001, 1), h: clamp(num(e.crop.h, 1), 0.001, 1) } : { x: 0, y: 0, w: 1, h: 1 },
            adjust: cleanAdjust(e.adjust), overlays: (Array.isArray(e.overlays) ? e.overlays : []).slice(0, 20).map(cleanOverlay) };
    }
    /**
     * Ganzes Bild rendern: src (Bild/ImageBitmap/Canvas, sw×sh), Bearbeitung, Skalierung s, makeCanvas(w, h) → Canvas.
     * Gibt das Ergebnis-Canvas zurück. Im Fenster für die Vorschau (verkleinert), im Worker für die volle Auflösung.
     */
    function render(src, sw, sh, edit, s, makeCanvas, font) {
        const e = cleanEdit(edit), [rw, rh] = rotatedSize(sw, sh, e.rot), crop = cropPixels(e.crop, rw, rh), plan = drawPlan(sw, sh, e.rot, e.flip, crop, s);
        const cv = makeCanvas(plan.out[0], plan.out[1]), ctx = cv.getContext('2d', { willReadFrequently: !isNeutral(e.adjust) });
        ctx.imageSmoothingQuality = 'high';
        for (const [op, a, b] of plan.ops) { if (op === 'scale') ctx.scale(a, b); else if (op === 'translate') ctx.translate(a, b); else ctx.rotate(a); }
        ctx.drawImage(src, 0, 0, sw, sh);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (!isNeutral(e.adjust)) { const id = ctx.getImageData(0, 0, plan.out[0], plan.out[1]); applyAdjust(id.data, plan.out[0], plan.out[1], e.adjust); ctx.putImageData(id, 0, 0); }
        drawOverlays(ctx, e.overlays, plan.out[0], plan.out[1], font);
        return cv;
    }

    // ================================================================ Metadaten
    const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
    const imageKind = u => (u && u.length > 8 && PNG_SIG.every((b, i) => u[i] === b) ? 'png' : u && u.length > 3 && u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff ? 'jpeg' : '');
    const be32 = (u, p) => ((u[p] << 24) >>> 0) + (u[p + 1] << 16) + (u[p + 2] << 8) + u[p + 3];
    const ascii = (u, p, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(u[p + i]); return s; };
    function concat(parts) { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); let q = 0; for (const p of parts) { o.set(p, q); q += p.length; } return o; }
    /** PNG-Blöcke, die Personen-/Orts-/Zeitdaten tragen können */
    const PNG_DROP = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME', 'dSIG']);
    function pngChunks(u) {
        if (imageKind(u) !== 'png') return null;
        const out = [];
        let p = 8;
        while (p + 12 <= u.length) {
            const len = be32(u, p), type = ascii(u, p + 4, 4);
            if (p + 12 + len > u.length) return null;
            out.push({ type, start: p, end: p + 12 + len });
            p += 12 + len;
            if (type === 'IEND') break;
        }
        return out;
    }
    /** PNG ohne Text-/EXIF-/Zeit-Blöcke; null, wenn es kein (vollständiges) PNG ist */
    function stripPng(u) {
        const ch = pngChunks(u);
        if (!ch || !ch.length || ch[ch.length - 1].type !== 'IEND') return null;
        return concat([u.subarray(0, 8)].concat(ch.filter(c => !PNG_DROP.has(c.type)).map(c => u.subarray(c.start, c.end))));
    }
    /** JPEG ohne APP1 (EXIF/GPS/XMP), APP2 außer ICC (MPF-Vorschaubilder), APP3–APP13 (IPTC …), APP15 und Kommentare; JFIF (APP0), ICC-Profil und Adobe (APP14) bleiben */
    function stripJpeg(u) {
        if (imageKind(u) !== 'jpeg') return null;
        const parts = [u.subarray(0, 2)];
        let p = 2;
        while (p + 4 <= u.length) {
            if (u[p] !== 0xff) return null;
            const m = u[p + 1];
            if (m === 0xff) { p++; continue; }   // Füllbytes
            if (m === 0xda) { parts.push(u.subarray(p)); return concat(parts); }   // Bilddaten bis zum Ende unverändert
            if (m === 0xd9) { parts.push(u.subarray(p, p + 2)); return concat(parts); }
            if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) { parts.push(u.subarray(p, p + 2)); p += 2; continue; }
            const len = (u[p + 2] << 8) + u[p + 3];
            if (len < 2 || p + 2 + len > u.length) return null;
            const drop = m === 0xfe || (m >= 0xe1 && m <= 0xef && m !== 0xee && !(m === 0xe2 && ascii(u, p + 4, 11) === 'ICC_PROFILE'));
            if (!drop) parts.push(u.subarray(p, p + 2 + len));
            p += 2 + len;
        }
        return null;
    }
    function stripMeta(u) { const k = imageKind(u); return k === 'png' ? stripPng(u) : k === 'jpeg' ? stripJpeg(u) : null; }
    const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
    function crc32(u) { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
    const utf8 = s => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s) : Uint8Array.from(Buffer.from(s, 'utf8')));
    /** iTXt-Block (unkomprimiert, UTF-8) vor IEND einsetzen */
    function pngAddText(u, key, value) {
        const ch = pngChunks(u);
        if (!ch || !ch.length || ch[ch.length - 1].type !== 'IEND' || !/^[\x20-\x7e]{1,79}$/.test(key)) return null;
        const data = concat([utf8(key), new Uint8Array([0, 0, 0, 0, 0]), utf8(String(value))]);
        const head = new Uint8Array(8), crc = new Uint8Array(4), len = data.length;
        head.set([len >>> 24 & 255, len >>> 16 & 255, len >>> 8 & 255, len & 255, 105, 84, 88, 116]);   // Länge + "iTXt"
        const c = crc32(concat([head.subarray(4), data]));
        crc.set([c >>> 24 & 255, c >>> 16 & 255, c >>> 8 & 255, c & 255]);
        const iend = ch[ch.length - 1];
        return concat([u.subarray(0, iend.start), head, data, crc, u.subarray(iend.start)]);
    }
    /** Dateiname der Kopie: <Original>-studio-JJJJMMTT-hhmmss[-n].<ext> */
    function exportName(src, d, ext, n) {
        const base = String(src || 'bild').split(/[\\/]/).pop().replace(/\.(png|jpe?g)$/i, '').replace(/-studio-\d{8}-\d{6}(-\d+)?$/, '').replace(/[^\w.\- ]+/g, '_').trim().slice(0, 60) || 'bild';
        const p = x => String(x).padStart(2, '0');
        return base + '-studio-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + (n ? '-' + n : '') + '.' + (ext === 'jpeg' || ext === 'jpg' ? 'jpg' : 'png');
    }

    return { num, clamp, wrap180, EXTRA, EASES, MAX_KEYS, MAX_HZ, MIN_HZ, cleanPose, cleanPath, duration, scaleDuration, unwrapKeys, easeFn, prepare, sampleKeys, sampleAt, samples,
        forward, rotY, lookAt, PATTERNS, MOVES, cleanBurst, burstGaps, burstPlan,
        ASPECTS, rotatedSize, fitCrop, clampCrop, cropPixels, normCrop, fitScale, drawPlan, applyPlan,
        ADJ, cleanAdjust, isNeutral, buildLut, applyAdjust, STICKERS, cleanOverlay, overlayBox, drawOverlays, cleanEdit, render,
        imageKind, stripPng, stripJpeg, stripMeta, pngAddText, crc32, exportName };
});

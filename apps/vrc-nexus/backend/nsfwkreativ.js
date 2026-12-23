'use strict';
/*
 * 9.3 (🔞, nur mit Verified 18+, NSFW-Freigabe und Spielzeug-Recht – nie im Privat-Modus): 🧰 Kreativ-Werkzeuge für Creator.
 *   • Avatar-Check: liest die Parameter des getragenen Avatars (OSC-Datei, OSC, OSCQuery) und ordnet sie nach eigenen
 *     Namens-Heuristiken Kategorien zu (Kontakt, Haptik, Menü, Zustand, Sicherheit, Nexus-Rückkanal) – mit „Nexus kann lesen/setzen“.
 *   • Kompatibilitäts-Liste: neutrale, kuratierte Liste (kreativ-compat.json) + eigene Bewertung und Notiz je Eintrag (lokal, verschlüsselt).
 *   • 🧪 Test-Modus mit virtuellem Spielzeug: zeigt die Stärke nur in der Oberfläche; solange er an ist, bekommen echte Geräte KEINE
 *     Befehle (toys.drive() sendet nichts, Stopps gehen weiter raus). Spielt Muster, Szenen und Editor-Entwürfe ab.
 *   • Kompatibilitäts-Test: geht die 18+-Parameter Schritt für Schritt durch (setzen → zurücklesen bzw. „berühre jetzt …“ → Änderung
 *     abwarten), zeigt jeden Schritt am virtuellen Spielzeug und stellt am Ende die Ausgangswerte wieder her.
 *   • Menü-Vorlagen: Beschreibung (JSON + lesbare Liste) eines 18+-Avatar-Menüs mit den Parametern, die Nexus liest/setzt – zum Nachbauen in Unity.
 *   • Muster- & Szenen-Packs: Export/Import als streng geprüftes JSON (ohne Signatur): nur bekannte Schlüssel, Grenzen, Stärken auf deine
 *     Höchststärke (und die des aktiven Partner-Profils) gedeckelt, Vorschau vor dem Import (Import nur mit dem Prüfwert der Vorschau).
 *   • Melden & blockieren: Packs nach Prüfwert oder Autor lokal sperren; Meldetext zum Weitergeben (ein Online-Meldeweg für 18+-Packs fehlt).
 *   • Profile je Partner (Vertrauensliste): Lust-Kurve und Höchststärke – Grenzen können die Stärke nur SENKEN.
 *   • Aufnahme → Muster: Stärke über die Zeit aufnehmen (Regler, Spielzeug/Fernsteuerung, Puls, Test-Spielzeug), auf ≤ 60 Punkte
 *     vereinfachen und als Zeitleisten-Muster speichern (dann im Toy-Editor nachbearbeiten).
 * Sicherheit: EIN Tor (app.nsfwVisible() + nsfw.need('toys')); Panik, Not-Aus, Safeword und Ampel Rot beenden hier alles sofort (halt()).
 */
const crypto = require('crypto');
const { str, int, cut, arr, UserError } = require('./util');
const H = require('./haptics');
const { BUILTIN } = require('./avatarparams');
const { split: zoneSplit, ZoneModel } = require('./spszone');   // 9.3: dasselbe Zonen-Modell wie toys.track() – Check zeigt, was Nexus wirklich daraus liest

const COMPAT = require('./kreativ-compat.json');
const clamp = x => Math.max(0, Math.min(1, Number(x) || 0));
const yes = v => v === true || v === 1 || ['1', 'true', 'on', 'yes'].includes(str(v));
const parse = v => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (e) { return null; } };
const ID = /^usr_[0-9a-f-]{36}$/;
const PARAM = /^[\w./\-]{1,80}$/;
const STATUS = ['', 'ok', 'part', 'no'];
const TICK_MS = 100;
const REC_MAX_S = 600, REC_HZ = 10;
const PACK_MAX_BYTES = 100 * 1024, PACK_MAX_PATTERNS = 20, PACK_MAX_SCENES = 20, PACK_MAX_STEPS = 30, PACK_MAX_POINTS = 60;
const SHAPES = ['lin', 'step', 'ease'];

/* ---------------- eigene Namens-Heuristiken (nur Kategorien, keine fremden Listen) ---------------- */
const HEUR = [
    ['safety', /(safe[\s_-]?word|safeword|panic|stop[\s_-]?all|red[\s_-]?light)/i],
    ['state', /(arousal|lust|climax|orgasm|horny|heat|excite|stage\d*$|satisf)/i],
    ['haptic', /(haptic|vibe|vibrat|buzz|rumble|toy|intensit|strength|motor)/i],
    ['contact', /(contact|proxim|touch|depth|penetrat|insert|socket|plug|orifice|hole|ring|grab|squeeze)/i],
    ['menu', /(nsfw|lewd|adult|18\+|naked|nude|genital|toggle|enable|clothing|outfit)/i],
];
const CAT_LABEL = { contact: 'Kontakt / Nähe', haptic: 'Haptik / Stärke', menu: 'Menü-Schalter', state: 'Zustand / Lust', safety: 'Sicherheit', nexus: 'Nexus-Rückkanal', system: 'bekanntes System' };
/** Einen Parameter-Namen einordnen → { cat, sys, kind } oder null (nur Namen, nie Werte) */
function classify(name, type) {
    const n = str(name);
    if (/^NX\//.test(n)) return { cat: /Consent|Toy|Lust/.test(n) ? 'nexus' : /Safe/i.test(n) ? 'safety' : 'nexus', sys: 'nexus' };
    const p = H.parse(n);
    if (p) {
        if (p.marker) return { cat: 'menu', sys: p.sys, marker: true };
        if (p.sys === 'pcs') return { cat: /satisf|lust/i.test(p.group) ? 'state' : 'menu', sys: 'pcs', group: p.group };
        if (p.meta) return { cat: 'system', sys: p.sys, meta: true };
        return { cat: 'contact', sys: p.sys, kind: p.kind, key: p.key };
    }
    for (const [cat, re] of HEUR) if (re.test(n)) {
        // ein Haptik-/Kontakt-Name als Bool ist eher ein Schalter
        if ((cat === 'contact' || cat === 'haptic') && type === 'bool') return { cat: 'menu', sys: 'h:menu' };
        return { cat, sys: 'h:' + cat };
    }
    return null;
}

/* ---------------- Aufnahme vereinfachen (eigene Umsetzung: Punkte mit größter Abweichung zuerst) ---------------- */
function simplify(samples, maxPts = 60) {
    const s = arr(samples).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (s.length <= 2) return s.map(p => [p[0], p[1]]);
    const keep = new Set([0, s.length - 1]);
    const err = (i, a, b) => { const [t, v] = s[i], [ta, va] = s[a], [tb, vb] = s[b]; const f = tb === ta ? 0 : (t - ta) / (tb - ta); return Math.abs(v - (va + (vb - va) * f)); };
    while (keep.size < maxPts) {
        const k = [...keep].sort((a, b) => a - b);
        let best = -1, bi = -1;
        for (let j = 0; j < k.length - 1; j++) for (let i = k[j] + 1; i < k[j + 1]; i++) { const e = err(i, k[j], k[j + 1]); if (e > best) { best = e; bi = i; } }
        if (bi < 0 || best < 1.5) break;   // < 1,5 % Abweichung: genau genug
        keep.add(bi);
    }
    return [...keep].sort((a, b) => a - b).map(i => [s[i][0], s[i][1]]);
}

/* ---------------- Packs: strenge Prüfung ---------------- */
const PACK_KEYS = ['format', 'v', 'name', 'author', 'note', 'patterns', 'scenes'];
const PAT_KEYS = ['id', 'name', 'loop', 'points'];
const SCENE_KEYS = ['name', 'rounds', 'ramp', 'steps'];
const STEP_KEYS = ['pattern', 'strength', 'speed', 'seconds', 'pause'];
const POINT_KEYS = ['t', 'v', 's'];
const clean = (s, n) => cut(str(s).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim(), n);
function onlyKeys(o, keys, where) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new UserError(where + ': kein Objekt.');
    const bad = Object.keys(o).filter(k => !keys.includes(k));
    if (bad.length) throw new UserError(where + ': unbekannter Schlüssel „' + cut(bad[0], 30) + '“.');
}
/**
 * Pack-Text prüfen → { pack (bereinigt), warnings, clamped, hash }.
 * cap = Höchststärke in % (Nutzer-Grenze, ggf. Partner-Grenze) – Werte darüber werden gedeckelt (nie angehoben).
 */
function validatePack(text, cap = 100, builtin = []) {
    const raw = typeof text === 'string' ? text : JSON.stringify(text || null);
    if (Buffer.byteLength(raw, 'utf8') > PACK_MAX_BYTES) throw new UserError('Pack zu groß (höchstens 100 KB).');
    let j; try { j = JSON.parse(raw); } catch (e) { throw new UserError('Kein gültiges Pack (JSON).'); }
    onlyKeys(j, PACK_KEYS, 'Pack');
    if (j.format !== 'nexus-pack' || j.v !== 1) throw new UserError('Unbekanntes Format (erwartet „nexus-pack“, Version 1).');
    const pats = j.patterns === undefined ? [] : j.patterns, scenes = j.scenes === undefined ? [] : j.scenes;
    if (!Array.isArray(pats) || !Array.isArray(scenes)) throw new UserError('Pack: „patterns“ und „scenes“ müssen Listen sein.');
    if (pats.length > PACK_MAX_PATTERNS) throw new UserError('Höchstens ' + PACK_MAX_PATTERNS + ' Muster je Pack.');
    if (scenes.length > PACK_MAX_SCENES) throw new UserError('Höchstens ' + PACK_MAX_SCENES + ' Szenen je Pack.');
    if (!pats.length && !scenes.length) throw new UserError('Das Pack ist leer.');
    const lim = Math.max(5, Math.min(100, int(cap) || 100));
    let clamped = 0;
    const warnings = [], ids = new Set();
    const outP = pats.map((p, i) => {
        const w = 'Muster ' + (i + 1);
        onlyKeys(p, PAT_KEYS, w);
        const id = str(p.id);
        if (!/^[a-z0-9]{1,12}$/.test(id)) throw new UserError(w + ': ungültige Kennung.');
        if (ids.has(id)) throw new UserError(w + ': Kennung doppelt.');
        ids.add(id);
        if (!Array.isArray(p.points) || p.points.length < 2 || p.points.length > PACK_MAX_POINTS) throw new UserError(w + ': 2 bis ' + PACK_MAX_POINTS + ' Punkte.');
        const pts = p.points.map((q, k) => {
            let t, v, s;
            if (Array.isArray(q)) { if (q.length < 2 || q.length > 3) throw new UserError(w + ', Punkt ' + (k + 1) + ': [Zeit, Stärke, Übergang].'); [t, v, s] = q; }
            else { onlyKeys(q, POINT_KEYS, w + ', Punkt ' + (k + 1)); ({ t, v, s } = q); }
            if (typeof t !== 'number' || typeof v !== 'number' || !Number.isFinite(t) || !Number.isFinite(v)) throw new UserError(w + ', Punkt ' + (k + 1) + ': Zahlen erwartet.');
            if (s !== undefined && !SHAPES.includes(s)) throw new UserError(w + ', Punkt ' + (k + 1) + ': Übergang lin, step oder ease.');
            if (t < 0 || t > 600) throw new UserError(w + ': Zeit 0–600 s.');
            let vv = Math.round(Math.max(0, Math.min(100, v)));
            if (vv > lim) { vv = lim; clamped++; }
            return { t: Math.round(t * 10) / 10, v: vv, s: s || 'lin' };
        });
        for (let k = 1; k < pts.length; k++) if (pts[k].t <= pts[k - 1].t) throw new UserError(w + ': Zeiten müssen aufsteigen.');
        if (pts[pts.length - 1].t < 0.5) throw new UserError(w + ': zu kurz.');
        return { id, name: clean(p.name, 30) || 'Muster ' + (i + 1), loop: p.loop === undefined ? true : p.loop === true, points: pts };
    });
    const known = new Set(builtin);
    const outS = scenes.map((sc, i) => {
        const w = 'Szene ' + (i + 1);
        onlyKeys(sc, SCENE_KEYS, w);
        if (!Array.isArray(sc.steps) || !sc.steps.length || sc.steps.length > PACK_MAX_STEPS) throw new UserError(w + ': 1 bis ' + PACK_MAX_STEPS + ' Schritte.');
        const steps = sc.steps.map((st, k) => {
            const ws = w + ', Schritt ' + (k + 1);
            onlyKeys(st, STEP_KEYS, ws);
            const seconds = Math.max(5, Math.min(600, int(st.seconds) || 30));
            if (st.pause === true) { if (st.pattern !== undefined || st.strength !== undefined) throw new UserError(ws + ': Pause ohne Muster.'); return { pause: true, seconds }; }
            if (st.pause !== undefined) throw new UserError(ws + ': „pause“ nur als true.');
            const pat = str(st.pattern);
            if (/^p:/.test(pat)) { if (!ids.has(pat.slice(2))) throw new UserError(ws + ': Muster „' + cut(pat, 20) + '“ fehlt im Pack.'); }
            else if (!known.has(pat)) throw new UserError(ws + ': unbekanntes Muster (erlaubt: eingebaute Muster oder p:… aus dem Pack).');
            let strength = Math.max(5, Math.min(100, int(st.strength) || 50));
            if (strength > lim) { strength = lim; clamped++; }
            return { pattern: pat, strength, speed: Math.max(0.25, Math.min(3, Math.round((Number(st.speed) || 1) * 100) / 100)), seconds };
        });
        if (!steps.some(s => !s.pause)) throw new UserError(w + ': nur Pausen.');
        // Steigerung pro Runde darf die Grenze nicht umgehen → auf 0 setzen, wenn eine Runde darüber käme
        const rounds = Math.max(1, Math.min(10, int(sc.rounds) || 1));
        let ramp = Math.max(0, Math.min(30, int(sc.ramp)));
        if (ramp && steps.some(s => !s.pause && s.strength * (1 + ramp * (rounds - 1) / 100) > lim)) { ramp = 0; clamped++; warnings.push(w + ': Steigerung abgeschaltet (sonst über deiner Höchststärke).'); }
        const total = steps.reduce((a, s) => a + s.seconds, 0) * rounds;
        if (total > 240 * 60) throw new UserError(w + ': höchstens 4 Stunden.');
        return { name: clean(sc.name, 40) || 'Szene ' + (i + 1), rounds, ramp, steps };
    });
    if (clamped) warnings.unshift(clamped + ' Wert(e) auf deine Höchststärke von ' + lim + ' % gesenkt.');
    const pack = { format: 'nexus-pack', v: 1, name: clean(j.name, 40) || 'Pack', author: clean(j.author, 40), note: clean(j.note, 300), patterns: outP, scenes: outS };
    return { pack, warnings, clamped, hash: packHash(pack) };
}
function packHash(pack) { return crypto.createHash('sha256').update(JSON.stringify({ p: pack.patterns, s: pack.scenes, n: pack.name, a: pack.author })).digest('hex').slice(0, 16); }

class NsfwKreativ {
    constructor(app, crypt) {
        this.app = app; this.crypt = crypt || { encrypt: s => s, decrypt: s => s }; this.cache = null; this.timer = null;
        this.virt = { on: false, manual: 0, play: null, level: 0, hist: [], src: '' };
        this.rec = null; this.test = null; this.lastTest = null;
    }
    // ---------- das EINE Tor ----------
    visible() { try { return typeof this.app.nsfwVisible === 'function' && !!this.app.nsfwVisible() && !!this.app.nsfw.access().features.includes('toys'); } catch (e) { return false; } }
    need() {
        if (this.app.nsfw) this.app.nsfw.need('toys');
        if (!this.visible()) throw new UserError('\uE05D Privat-Modus ist an – die Kreativ-Werkzeuge sind ausgeblendet.');
    }
    get toys() { return this.app.toys || null; }
    load() {
        if (this.cache) return this.cache;
        let d = null;
        try { const raw = this.app.db.setting('nsfw_kreativ', ''); d = raw ? JSON.parse(this.crypt.decrypt(raw)) : null; } catch (e) { d = null; }
        this.cache = Object.assign({ compat: {}, partners: {}, active: '', blocked: [], reports: [] }, d && typeof d === 'object' ? d : {});
        return this.cache;
    }
    save() { this.app.db.setSetting('nsfw_kreativ', this.crypt.encrypt(JSON.stringify(this.cache))); }

    // ---------- Panik / Stopp / Safeword / Rot: alles hier sofort beenden ----------
    halt(why) {
        const was = this.virt.on || !!this.virt.play || !!this.rec || !!(this.test && this.test.status === 'running');
        if (this.test && this.test.status === 'running') this.finishTest(why || 'stop');
        this.virt = { on: false, manual: 0, play: null, level: 0, hist: [], src: '' };
        this.rec = null;
        if (this.toys) this.toys.testMode = false;
        if (was) this.haltWhy = why || '';   // erster Grund bleibt stehen (Panik ruft danach noch den Not-Aus)
        this.stopTimer();
        return was;
    }
    startTimer() { if (this.timer || this.app.noKreativTimer) return; this.timer = setInterval(() => { try { this.tick(); } catch (e) { /* nie die App stören */ } }, TICK_MS); if (this.timer.unref) this.timer.unref(); }
    stopTimer() { clearInterval(this.timer); this.timer = null; }

    // ---------- 1. Avatar-Check ----------
    avatarCheck() {
        let l = null; try { l = this.app.params.list(); } catch (e) { l = null; }
        const osc = (this.app.game && this.app.game.osc) || {}, oq = this.app.oq;
        const map = new Map();
        for (const p of (l && l.params) || []) map.set(p.name, { name: p.name, type: p.type, input: p.input !== false, value: p.value });
        const kt = k => { const x = (osc.known || {})[k]; return x === 'bool' || x === 'int' || x === 'float' ? x : ''; };   // Typ aus dem OSC-Paket, sonst nach Wert (0/1 als Zahl = Float)
        for (const [k, v] of Object.entries(osc.params || {})) if (!map.has(k)) map.set(k, { name: k, type: kt(k) || (typeof v === 'boolean' ? 'bool' : 'float'), input: true, value: v, live_only: true });
        for (const [k, v] of Object.entries((oq && oq.params) || {})) if (!map.has(k) && v && v.type !== 'other') map.set(k, { name: k, type: v.type, input: true, value: v.value, live_only: true });
        const hits = [], sys = {};
        for (const p of map.values()) {
            if (BUILTIN.has(p.name)) continue;
            const c = classify(p.name, p.type); if (!c) continue;
            const read = c.cat === 'contact' || (c.cat === 'state' && p.type !== 'bool') || (c.cat === 'safety') || (c.cat === 'haptic' && p.type === 'float');
            const drive = p.input && !c.meta && (c.cat === 'nexus' || c.cat === 'menu' || (c.cat === 'haptic' && p.input) || c.marker === true);
            hits.push({ name: p.name, type: p.type, cat: c.cat, cat_label: CAT_LABEL[c.cat] || c.cat, sys: c.sys, read: !!read, drive: !!drive, value: typeof p.value === 'number' ? Math.round(p.value * 100) / 100 : p.value === undefined ? null : p.value });
            sys[c.sys] = (sys[c.sys] || 0) + 1;
        }
        // Zonen wie beim Spielzeug deuten (spszone.js): je Zone Art, Kontakte und die Werte, die Nexus daraus liest (Tiefe, Berührung …)
        const zm = new ZoneModel(), zc = new Map();
        for (const p of map.values()) {
            const z = zoneSplit(p.name); if (!z) continue;
            zm.feed(p.name, typeof p.value === 'number' || typeof p.value === 'boolean' ? p.value : 0);
            const k = z.sys + '|' + z.kind + '|' + z.id + '|' + (z.advanced ? 1 : 0);   // gleicher Schlüssel wie ZoneModel.feed()
            if (!zc.has(k)) zc.set(k, new Set()); zc.get(k).add(z.contact);
        }
        const zones = [...zm.zones.entries()].slice(0, 60).map(([k, z]) => ({ sys: z.sys, kind: z.kind, id: cut(z.id, 40), advanced: !!z.advanced, contacts: [...(zc.get(k) || [])].slice(0, 20),
            reads: Object.keys(z.values()), ignored: zm.ignored(z) }));
        for (const h of hits) { const z = zoneSplit(h.name); if (z && z.sys === 'tps' && zones.some(x => x.sys !== 'tps')) { h.read = false; h.note = 'TPS ignoriert (Avatar hat SPS/OGB)'; } }
        hits.sort((a, b) => a.cat.localeCompare(b.cat) || a.name.localeCompare(b.name));
        const systems = COMPAT.systems.filter(s => s.detect.some(d => sys[d])).map(s => ({ id: s.id, label: s.label, count: s.detect.reduce((n, d) => n + (sys[d] || 0), 0), hint: s.hint }));
        return { avatar: l && l.avatar ? l.avatar : null, src: l ? l.src : '', live: !!(osc.active || (oq && oq.vrchat)), total: map.size, hits: hits.slice(0, 400), systems, zones,
            can_read: hits.filter(h => h.read).length, can_drive: hits.filter(h => h.drive).length, ogb_auto: map.has('OGB/Enabled') };
    }

    // ---------- 2. Kompatibilitäts-Liste ----------
    compat() {
        const d = this.load(), chk = (() => { try { return this.avatarCheck(); } catch (e) { return { systems: [] }; } })();
        const found = new Set(chk.systems.map(s => s.id));
        const types = new Set();
        if (this.toys) for (const dv of this.toys.devices.values()) { for (const m of dv.motors || []) types.add(m.type); if ((dv.rot || []).length) types.add('Rotate'); if ((dv.lin || []).length) types.add('Position'); }
        if (this.virt.on) types.add('Virtual');
        const note = id => Object.assign({ status: '', note: '' }, d.compat[id] || {});
        return { systems: COMPAT.systems.map(s => Object.assign({}, s, { detect: undefined, found: found.has(s.id) }, note(s.id))),
            devices: COMPAT.devices.map(x => Object.assign({}, x, { connected: x.caps.some(c => types.has(c)) }, note(x.id))) };
    }
    setCompat(input) {
        const id = str(input.id);
        if (![...COMPAT.systems, ...COMPAT.devices].some(x => x.id === id)) throw new UserError('Eintrag nicht gefunden.');
        const d = this.load(), st = STATUS.includes(str(input.status)) ? str(input.status) : '';
        const n = cut(str(input.note).replace(/[\r\n]+/g, ' ').trim(), 300);
        if (!st && !n) delete d.compat[id]; else d.compat[id] = { status: st, note: n, at: Date.now() };
        this.save();
        return this.compat();
    }

    // ---------- 3. Test-Modus & virtuelles Spielzeug ----------
    async setTest(on) {
        if (!on) { this.halt('user'); return this.virtState(); }
        if (this.toys && !this.virt.on) await this.toys.stopAll().catch(() => {});   // echte Geräte erst auf 0 – danach sendet drive() nichts mehr
        this.virt.on = true; this.haltWhy = '';
        if (this.toys) this.toys.testMode = true;
        this.startTimer();
        return this.virtState();
    }
    testOn() { return !!this.virt.on; }
    /** Muster-Funktion (eingebaut, eigene, Zeitleisten) oder Entwurf aus dem Editor */
    fnFor(input) {
        if (str(input.kind) === 'points') {
            const { normTimeline, timelineAt } = require('./toylab');
            const tl = normTimeline({ points: parse(input.points), loop: input.loop === undefined ? true : yes(input.loop) }, 0);
            if (!tl) throw new UserError('Mindestens 2 Punkte.');
            return { fn: t => timelineAt(tl, t), name: '\uE002 ' + (cut(str(input.name), 30) || 'Entwurf'), secs: tl.loop ? Math.min(300, tl.points[tl.points.length - 1].t * 3) : tl.points[tl.points.length - 1].t };
        }
        if (!this.toys) throw new UserError('Muster gibt es nur in der Windows-App.');
        const f = this.toys.patternFn(str(input.id));
        if (!f) throw new UserError('Unbekanntes Muster.');
        const p = this.toys.allPatterns().find(x => x.id === str(input.id));
        return { fn: f, name: p ? p.name : str(input.id), secs: 0 };
    }
    scenes() { try { const l = JSON.parse(this.app.db.setting('toys_scenes', '[]')); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
    async play(input) {
        if (!this.virt.on) await this.setTest(true);
        const t = Date.now();
        if (str(input.kind) === 'scene') {
            const s = this.scenes().find(x => x.id === str(input.id)); if (!s) throw new UserError('Szene nicht gefunden.');
            if (this.toys && this.toys.consent === 'red') throw new UserError('Die Ampel steht auf Rot.');
            const dur = s.steps.reduce((a, x) => a + x.seconds, 0) * s.rounds;
            this.virt.play = { kind: 'scene', name: '\uE047 ' + s.name, scene: s, start: t, until: t + dur * 1000, st: {} };
        } else {
            const f = this.fnFor(input), secs = Math.max(0, Math.min(1800, int(input.seconds) || f.secs || 60));
            this.virt.play = { kind: 'pattern', name: f.name, fn: f.fn, strength: Math.max(0.05, Math.min(1, (Number(input.strength) || 100) / 100)), speed: Math.max(0.25, Math.min(3, Number(input.speed) || 1)), start: t, until: t + secs * 1000, st: {} };
        }
        this.startTimer();
        return this.virtState();
    }
    /** Stärke der laufenden Wiedergabe (0…1, vor den Grenzen) */
    playLevel(t) {
        const p = this.virt.play; if (!p) return 0;
        if (t >= p.until) { this.virt.play = null; return 0; }
        const el = (t - p.start) / 1000;
        if (p.kind === 'pattern') return clamp(p.fn(el * p.speed, p.st)) * p.strength;
        const s = p.scene, one = s.steps.reduce((a, x) => a + x.seconds, 0);
        const round = Math.floor(el / one); let x = el - round * one;
        for (const st of s.steps) {
            if (x < st.seconds) {
                if (st.pause) return 0;
                const f = this.toys && this.toys.patternFn(st.pattern); if (!f) return 0;
                p.name2 = st.pattern;
                return clamp(f(x * st.speed, p.st)) * Math.min(100, Math.round(st.strength * (1 + (s.ramp || 0) * round / 100))) / 100;
            }
            x -= st.seconds;
        }
        return 0;
    }
    /** gemeinsame Grenzen: Höchststärke, Ampel, Lust-Stufe, aktives Partner-Profil – nur senken */
    capFactor(x) {
        const T = this.toys; let f = this.partnerFactor();
        if (T) { const c = T.cfg(); f *= (c.max / 100) * T.consentFactor() * T.stageFactor(x); if (T.paused && Date.now() < T.paused.until) f = 0; }
        return Math.max(0, Math.min(1, f));
    }
    /** alle 100 ms, solange etwas läuft: Wiedergabe/Test → virtuelle Stärke, Aufnahme, Schutz */
    tick(t = Date.now()) {
        const active = this.virt.on || this.rec || (this.test && this.test.status === 'running');
        if (!active) { this.stopTimer(); return; }
        if (!this.visible()) { this.halt('locked'); return; }
        if (this.toys && this.toys.consent === 'red') { this.halt('red'); return; }
        if (this.test && this.test.status === 'running') this.testStep(t);
        if (this.virt.on) {
            let x = Math.max(clamp(this.virt.manual), this.playLevel(t), this.test && this.test.status === 'running' ? clamp(this.test.level) : 0);
            x = clamp(x * this.capFactor(x));
            this.virt.level = x;
            this.virt.hist.push(Math.round(x * 100)); if (this.virt.hist.length > 100) this.virt.hist.shift();
        }
        if (this.rec) this.sample(t);
    }
    virtState() {
        const v = this.virt, p = v.play;
        return { on: v.on, level: Math.round(v.level * 100), manual: Math.round(v.manual * 100), hist: v.hist.slice(-100), halted: this.haltWhy || '',
            play: p ? { name: p.name, kind: p.kind, left: Math.max(0, Math.round((p.until - Date.now()) / 1000)) } : null };
    }

    // ---------- 3b. Kompatibilitäts-Test (Schritt für Schritt) ----------
    startTest(input) {
        if (this.test && this.test.status === 'running') throw new UserError('Der Test läuft schon.');
        const osc = this.app.game && this.app.game.osc;
        if (!osc || (!osc.active && !(this.app.oq && this.app.oq.vrchat))) throw new UserError('Von VRChat kommt kein OSC an – in VRChat OSC einschalten.');
        const chk = this.avatarCheck();
        const only = new Set(arr(parse(input.only)).map(str));
        const pick = h => !only.size || only.has(h.name);
        const steps = [];
        for (const h of chk.hits.filter(pick)) {
            if (h.drive && ['bool', 'int', 'float'].includes(h.type)) {
                const vals = h.type === 'bool' ? [!(h.value === true), h.value === true] : h.type === 'int' ? [0, 1, 2] : [0, 0.5, 1];
                steps.push({ kind: 'drive', name: h.name, type: h.type, vals, orig: h.value, label: h.name });
            } else if (h.read && h.cat === 'contact' && h.type === 'float') steps.push({ kind: 'read', name: h.name, type: h.type, label: h.name });
        }
        if (!steps.length) throw new UserError('Keine passenden 18+-Parameter gefunden (erst den Avatar-Check ansehen).');
        const stepMs = Math.max(300, Math.min(3000, int(input.step_ms) || 700)), waitMs = Math.max(2000, Math.min(20000, int(input.wait_ms) || 8000));
        this.test = { status: 'running', steps: steps.slice(0, 60), i: 0, k: 0, at: 0, stepMs, waitMs, results: [], level: 0, touched: new Map(), started: Date.now(), hint: '' };
        return this.test;
    }
    readVal(name) {
        const osc = this.app.game.osc, oq = this.app.oq;
        if (osc.params && Object.prototype.hasOwnProperty.call(osc.params, name)) return osc.params[name];
        if (oq && oq.params && oq.params[name]) return oq.params[name].value;
        return undefined;
    }
    testStep(t) {
        const r = this.test, osc = this.app.game.osc, st = r.steps[r.i];
        if (!st) return this.finishTest('');
        const same = (a, b) => typeof b === 'boolean' ? (a === true || a === 1) === b : Math.abs(Number(a) - Number(b)) < 0.02;
        if (st.kind === 'drive') {
            if (!r.at || t - r.at >= r.stepMs) {
                if (r.at) {   // nur werten, wenn sich der Wert ändern musste (vorher ≠ gesendet) – sonst sagt das Zurücklesen nichts
                    const back = this.readVal(st.name), v = st.vals[r.k - 1], before = st.before;
                    if (back !== undefined && (before === undefined || !same(before, v))) { st.judged = (st.judged || 0) + 1; if (same(back, v)) st.ok = (st.ok || 0) + 1; }
                }
                if (r.k >= st.vals.length) { r.results.push({ name: st.name, kind: 'drive', state: st.ok ? 'ok' : st.judged ? 'silent' : 'unknown' }); r.i++; r.k = 0; r.at = 0; return; }
                if (!r.touched.has(st.name)) r.touched.set(st.name, { v: st.orig, t: st.type });
                st.before = this.readVal(st.name);
                const v = st.vals[r.k++]; r.at = t;
                r.level = typeof v === 'boolean' ? (v ? 1 : 0) : st.type === 'int' ? v / 2 : v;
                r.hint = '\uE03B ' + st.name + ' = ' + String(v);
                osc.sendParam(st.name, v, st.type).catch(() => {});
            }
            return;
        }
        // Lesen: „Berühre jetzt …“ – Änderung innerhalb der Wartezeit?
        const v = Number(this.readVal(st.name));
        if (!r.at) { r.at = t; st.base = Number.isFinite(v) ? v : 0; r.hint = '\uE010 ' + st.name; }
        r.level = Number.isFinite(v) ? clamp(v) : 0;
        if (Number.isFinite(v) && Math.abs(v - st.base) > 0.05) { r.results.push({ name: st.name, kind: 'read', state: 'ok' }); r.i++; r.at = 0; return; }
        if (t - r.at >= r.waitMs) { r.results.push({ name: st.name, kind: 'read', state: Number.isFinite(v) ? 'nothing' : 'unknown' }); r.i++; r.at = 0; }
    }
    /** Ende, Stopp oder Panik: Ausgangswerte zurück (das ist der Zustand vor dem Test, kein neuer Inhalt) */
    finishTest(why) {
        const r = this.test; if (!r) return null;
        const osc = this.app.game && this.app.game.osc;
        for (const [k, o] of r.touched) if (o.v !== null && o.v !== undefined && osc) osc.sendParam(k, o.t === 'float' ? Number(o.v) : o.v, o.t).catch(() => {});
        r.status = why ? 'stopped' : 'done'; r.stopped_by = why || ''; r.level = 0; r.hint = ''; r.finished = Date.now();
        this.lastTest = r; this.test = null;
        return r;
    }
    testState() {
        const r = this.test || this.lastTest;
        if (!r) return null;
        const st = r.steps[r.i];
        return { status: r.status, i: Math.min(r.i, r.steps.length), total: r.steps.length, hint: r.hint, current: st && r.status === 'running' ? { name: st.name, kind: st.kind } : null,
            results: r.results.slice(), ok: r.results.filter(x => x.state === 'ok').length, stopped_by: r.stopped_by || '' };
    }

    // ---------- 4. Menü-Vorlage ----------
    template(input) {
        const want = new Set(arr(parse(input.features)).map(str));
        const all = want.size === 0;
        const has = k => all || want.has(k);
        const T = this.toys, c = T ? T.cfg() : null, sw = this.app.nsfwsafe ? this.app.nsfwsafe.cfg().safeword : {};
        const params = [], menu = [];
        const add = (name, type, def, purpose, dir, control, path, hint) => {
            if (!PARAM.test(name) || params.some(p => p.name === name)) return;
            params.push({ name, type, default: def, saved: false, synced: true, purpose, direction: dir });
            menu.push({ path, control, param: name, hint });
        };
        const root = cut(str(input.root).replace(/[^\p{L}\p{N} ._+/\-]/gu, '').replace(/\s+/g, ' ').trim(), 30) || 'Nexus 18+';
        if (has('consent')) add((c && c.consent.param) || 'NX/Consent', 'int', 0, 'Ampel 0 = grün, 1 = gelb, 2 = rot', 'nexus→avatar', 'Anzeige (z. B. Licht/Symbol je Wert)', root + '/Ampel', 'Nexus setzt den Wert bei jeder Ampel-Änderung.');
        if (has('toy')) add('NX/Toy', 'float', 0, 'aktuelle Spielzeug-Stärke 0–1', 'nexus→avatar', 'Anzeige (z. B. Leuchten, Partikel)', root + '/Stärke', 'Nexus sendet nur, wenn der Avatar den Parameter hat; nie im Privat-Modus.');
        if (has('lust')) add('NX/Lust', 'float', 0, 'Lust-Meter 0–1', 'nexus→avatar', 'Anzeige (z. B. Balken, Erröten)', root + '/Lust', 'Kommt aus dem Lust-Editor (Anstieg/Abfall).');
        if (has('stages')) {
            const st = c && c.lustx && c.lustx.stages && c.lustx.stages.length ? c.lustx.stages : [{ name: 'Stufe 1', param: '' }, { name: 'Stufe 2', param: '' }, { name: 'Stufe 3', param: '' }];
            st.forEach((s, i) => add(s.param || 'NX/Stage' + (i + 1), 'bool', false, 'Lust-Stufe „' + cut(str(s.name), 24) + '“ aktiv', 'nexus→avatar', 'Anzeige / Animation', root + '/Stufen/' + cut(str(s.name), 24), 'An, solange die Stufe gilt.'));
        }
        if (has('climax')) add((c && c.lust.climax_param) || 'NX/Climax', 'bool', false, 'Höhepunkt (3 s an)', 'nexus→avatar', 'Animation / Effekt', root + '/Höhepunkt', 'Nexus schaltet ihn für 3 Sekunden ein.');
        if (has('strength')) add('NX/Strength', 'float', 0, 'Stärke aus dem Avatar-Menü', 'avatar→nexus', 'Radial-Regler (Radial Puppet)', root + '/Stärke einstellen', 'In Nexus unter \uE05C Spielzeug → Eigene Regeln „NX/Strength | all | 0 | 1“ eintragen.');
        if (has('safeword')) add(sw.param || 'NX/Safeword', 'bool', false, 'Safeword-Geste', 'avatar→nexus', 'Knopf (Button)', root + '/\uE024 Safeword', 'In \uE029 Grenzen & Sicherheit als Safeword-Parameter eintragen (Wert ' + (sw.param_value || '1') + ').');
        if (has('haptics')) add('OGB/Enabled', 'bool', false, 'Freigabe der Haptik-Kontakte', 'nexus→avatar', '– (setzt Nexus)', '(kein Menüeintrag)', 'Nur nötig, wenn das Kontakt-System diesen Schalter nutzt; Nexus setzt ihn selbst.');
        if (!params.length) throw new UserError('Mindestens einen Baustein wählen.');
        const bits = params.reduce((n, p) => n + (p.type === 'bool' ? 1 : 8), 0);
        const tpl = { format: 'nexus-menu-template', v: 1, root, params, menu, cost_bits: bits, budget_bits: 256 };
        const text = ['Menü-Vorlage „' + root + '“ – zum Nachbauen in Unity (Expression Parameters + Expressions Menu)', '',
            'Parameter (' + params.length + ', ' + bits + ' von 256 Bit):', ...params.map(p => '• ' + p.name + ' – ' + p.type + ', Standard ' + p.default + ', ' + (p.synced ? 'synchronisiert' : 'lokal') + ', nicht gespeichert · ' + p.purpose + ' (' + (p.direction === 'avatar→nexus' ? 'Avatar → Nexus' : 'Nexus → Avatar') + ')'),
            '', 'Menü:', ...menu.map(m => '• ' + m.path + ' → ' + m.control + ' [' + m.param + '] – ' + m.hint),
            '', 'Hinweis: Vorlage ohne Code – Namen und Typen genau so anlegen. 18+-Inhalte im Avatar nur mit passender Altersfreigabe der Plattform zeigen.'].join('\n');
        return { template: tpl, json: JSON.stringify(tpl, null, 2), text };
    }

    // ---------- 5. Packs ----------
    userCap() { const T = this.toys; const base = T ? T.cfg().max : 100; const p = this.activePartner(); return Math.max(5, Math.min(base, p ? p.max : 100)); }
    builtinIds() { try { return Object.keys(require('./toys').PATTERNS); } catch (e) { return []; } }
    exportPack(input) {
        const T = this.toys; if (!T) throw new UserError('Packs gibt es nur in der Windows-App.');
        const tls = (T.lab ? T.lab.cfg().timelines : []);
        const want = new Set(arr(parse(input.patterns)).map(str)), wantS = new Set(arr(parse(input.scenes)).map(str));
        const scenes = this.scenes().filter(s => wantS.has(s.id));
        for (const s of scenes) for (const st of s.steps) if (!st.pause) {
            if (/^t:/.test(st.pattern)) want.add(st.pattern.slice(2));
            else if (!this.builtinIds().includes(st.pattern)) throw new UserError('Szene „' + s.name + '“ nutzt ein Muster, das sich nicht exportieren lässt (nur eingebaute und \uE055 Zeitleisten-Muster).');
        }
        const pats = tls.filter(x => want.has(x.id));
        if (!pats.length && !scenes.length) throw new UserError('Mindestens ein Muster oder eine Szene wählen.');
        const idMap = new Map(pats.map((p, i) => [p.id, 'p' + (i + 1)]));
        const pack = { format: 'nexus-pack', v: 1, name: cut(str(input.name).trim(), 40) || 'Mein Pack', author: cut(str(input.author).trim(), 40), note: cut(str(input.note).trim(), 300),
            patterns: pats.map(p => ({ id: idMap.get(p.id), name: p.name, loop: p.loop !== false, points: p.points.map(q => [q.t, q.v, q.s || 'lin']) })),
            scenes: scenes.map(s => ({ name: s.name, rounds: s.rounds, ramp: s.ramp, steps: s.steps.map(st => st.pause ? { pause: true, seconds: st.seconds } : { pattern: /^t:/.test(st.pattern) ? 'p:' + idMap.get(st.pattern.slice(2)) : st.pattern, strength: st.strength, speed: st.speed, seconds: st.seconds }) })) };
        const v = validatePack(pack, 100, this.builtinIds());
        return { json: JSON.stringify(pack, null, 1), hash: v.hash, patterns: pack.patterns.length, scenes: pack.scenes.length };
    }
    isBlocked(pack, hash) {
        const d = this.load(), a = str(pack.author).toLowerCase();
        return d.blocked.find(b => (b.h && b.h === hash) || (b.author && a && b.author === a)) || null;
    }
    previewPack(text) {
        const v = validatePack(text, this.userCap(), this.builtinIds());
        const { timelineAt } = require('./toylab');
        const previews = Object.fromEntries(v.pack.patterns.map(p => { const secs = p.points[p.points.length - 1].t; return [p.id, [...Array(48)].map((_, i) => Math.round(timelineAt(p, i * secs / 48) * 100))]; }));
        const b = this.isBlocked(v.pack, v.hash);
        return Object.assign(v, { previews, blocked: b ? { why: b.author ? 'Autor gesperrt' : 'Pack gesperrt', at: b.at } : null, cap: this.userCap() });
    }
    importPack(text, confirm) {
        const T = this.toys; if (!T || !T.lab) throw new UserError('Packs gibt es nur in der Windows-App.');
        const v = this.previewPack(text);
        if (v.blocked) throw new UserError('Dieses Pack ist gesperrt (' + v.blocked.why + ').');
        if (str(confirm) !== v.hash) throw new UserError('Erst die Vorschau ansehen – der Import braucht ihren Prüfwert.');
        const lab = T.lab.cfg();
        if (lab.timelines.length + v.pack.patterns.length > 20) throw new UserError('Zu viele Muster: du hast ' + lab.timelines.length + ' von 20, das Pack bringt ' + v.pack.patterns.length + '.');
        if (this.scenes().length + v.pack.scenes.length > 50) throw new UserError('Zu viele Szenen (höchstens 50).');
        const idMap = new Map(v.pack.patterns.map(p => [p.id, 'k' + crypto.randomBytes(3).toString('hex').slice(0, 5)]));
        const tls = lab.timelines.concat(v.pack.patterns.map(p => ({ id: idMap.get(p.id), name: p.name, loop: p.loop, points: p.points })));
        T.lab.saveCfg({ timelines: JSON.stringify(tls) });
        if (v.pack.scenes.length) {
            if (!T.scenes) { const { Scenes } = require('./scenes'); T.scenes = new Scenes(T); }
            for (const s of v.pack.scenes) T.scenes.save({ name: s.name, rounds: s.rounds, ramp: s.ramp, steps: JSON.stringify(s.steps.map(st => st.pause ? st : Object.assign({}, st, { pattern: /^p:/.test(st.pattern) ? 't:' + idMap.get(st.pattern.slice(2)) : st.pattern }))) });
        }
        return { ok: true, patterns: v.pack.patterns.length, scenes: v.pack.scenes.length, hash: v.hash, msg: '\uE05F „' + v.pack.name + '“ importiert: ' + v.pack.patterns.length + ' Muster, ' + v.pack.scenes.length + ' Szene(n).' };
    }

    // ---------- 8. Melden & blockieren (nur lokal) ----------
    block(input) {
        const d = this.load(), h = /^[0-9a-f]{16}$/.test(str(input.hash)) ? str(input.hash) : '', author = cut(str(input.author).trim().toLowerCase(), 40);
        if (!h && !author) throw new UserError('Prüfwert oder Autor fehlt.');
        if (d.blocked.length >= 300) d.blocked.shift();
        d.blocked = d.blocked.filter(b => !(h && b.h === h) && !(author && !h && b.author === author));
        d.blocked.push({ h, author: h ? '' : author, name: cut(str(input.name).trim(), 40), note: cut(str(input.note).trim(), 200), at: Date.now() });
        this.save();
        return d.blocked.slice().reverse();
    }
    unblock(i) { const d = this.load(), l = d.blocked.slice().reverse(); l.splice(int(i), 1); d.blocked = l.reverse(); this.save(); return d.blocked.slice().reverse(); }
    report(input) {
        const REASONS = { rules: 'verstößt gegen Plattform-Regeln', consent: 'fehlende Zustimmung / Grenzen missachtet', harm: 'unsichere oder schädliche Werte', spam: 'Spam / Täuschung', other: 'Sonstiges' };
        const why = REASONS[str(input.reason)] ? str(input.reason) : 'other';
        const h = /^[0-9a-f]{16}$/.test(str(input.hash)) ? str(input.hash) : '';
        if (!h) throw new UserError('Prüfwert fehlt – erst die Vorschau öffnen.');
        const d = this.load();
        d.reports = d.reports.filter(r => r.h !== h).concat([{ h, name: cut(str(input.name).trim(), 40), reason: why, at: Date.now() }]).slice(-100);
        this.save();
        this.block({ hash: h, name: input.name, note: 'gemeldet: ' + REASONS[why] });
        const text = 'Meldung zu einem geteilten Pack · Prüfwert ' + h + ' · „' + cut(str(input.name).trim(), 40) + '“ · Grund: ' + REASONS[why] + (str(input.note).trim() ? ' · ' + cut(str(input.note).trim(), 200) : '');
        return { ok: true, text, online: false, msg: '\uE04E Lokal gesperrt. Für 18+-Packs gibt es noch keinen Online-Meldeweg – den Meldetext kannst du an die Moderation weitergeben.' };
    }

    // ---------- 10. Profile je Partner ----------
    trust() { try { return this.app.nsfwcare ? this.app.nsfwcare.trustList() : []; } catch (e) { return []; } }
    partners() {
        const d = this.load(), tl = this.trust();
        return tl.map(t => Object.assign({ id: t.id, name: t.name, level: t.level }, { profile: d.partners[t.id] || null, active: d.active === t.id }));
    }
    savePartner(input) {
        const id = str(input.id).toLowerCase();
        if (!ID.test(id) || !this.trust().some(t => t.id === id)) throw new UserError('Nur für Personen auf deiner Vertrauensliste.');
        const d = this.load(), o = d.partners[id] || {};
        const n = (k, lo, hi, def) => input[k] === undefined || input[k] === '' ? (o[k] !== undefined ? o[k] : def) : Math.max(lo, Math.min(hi, int(input[k])));
        d.partners[id] = { max: n('max', 5, 100, 100), rise_s: n('rise_s', 20, 1800, 0), fall_s: n('fall_s', 20, 3600, 0), restart: n('restart', 0, 90, -1), cool_s: n('cool_s', 5, 600, 0),
            note: input.note === undefined ? str(o.note) : cut(str(input.note).trim(), 200), at: Date.now() };
        this.save();
        return this.partners();
    }
    delPartner(id) { const d = this.load(); delete d.partners[str(id).toLowerCase()]; if (d.active === str(id).toLowerCase()) d.active = ''; this.save(); return this.partners(); }
    setActive(id) {
        const d = this.load(), x = str(id).toLowerCase();
        if (x && (!d.partners[x] || !this.trust().some(t => t.id === x))) throw new UserError('Erst ein Profil für diese Person anlegen.');
        d.active = x; this.save();
        return this.partners();
    }
    /** aktives Profil nur mit Freigabe und solange die Person auf der Vertrauensliste steht */
    activePartner() {
        if (!this.visible()) return null;
        const d = this.load(); if (!d.active) return null;
        if (!this.trust().some(t => t.id === d.active)) return null;
        return d.partners[d.active] || null;
    }
    /** von toys.shaped(): Faktor 0…1 (kann nur senken) */
    partnerFactor() { const p = this.activePartner(); return p ? Math.max(0, Math.min(1, p.max / 100)) : 1; }
    /** von toys.tickLust(): Kurve des aktiven Partner-Profils (Stufen und Höchststärken bleiben deine) */
    lustCurve(X) {
        const p = this.activePartner(); if (!p) return X;
        const o = Object.assign({}, X);
        if (p.rise_s) o.rise_s = p.rise_s; if (p.fall_s) o.fall_s = p.fall_s; if (p.cool_s) o.cool_s = p.cool_s; if (p.restart >= 0) o.restart = p.restart;
        return o;
    }

    // ---------- 11. Aufnahme → Muster ----------
    recStart(input) {
        if (this.rec) throw new UserError('Die Aufnahme läuft schon.');
        const src = ['slider', 'toy', 'heart', 'virtual'].includes(str(input.src)) ? str(input.src) : 'slider';
        if (src === 'heart' && !(this.app.heart && this.app.heart.active)) throw new UserError('Kein Puls verbunden.');
        if (src === 'virtual' && !this.virt.on) throw new UserError('Erst den Test-Modus einschalten.');
        this.rec = { src, start: Date.now(), samples: [], manual: 0, max_s: Math.max(5, Math.min(REC_MAX_S, int(input.seconds) || 120)), last: 0 };
        this.startTimer();
        return this.recState();
    }
    recPush(v) { if (this.rec) this.rec.manual = clamp(Number(v) / 100); return { ok: true }; }
    recValue() {
        const r = this.rec, T = this.toys;
        if (r.src === 'slider') return r.manual;
        if (r.src === 'virtual') return this.virt.level;
        if (r.src === 'heart') { const h = this.app.heart, c = T ? T.cfg().heart : { lo: 75, hi: 150 }; const bpm = h && h.active ? Number(h.bpm) : 0; return bpm ? clamp((bpm - c.lo) / Math.max(1, c.hi - c.lo)) : 0; }
        return T ? Math.max(0, ...[...T.level.values()].map(clamp)) : 0;   // Spielzeug: Zielwert aller Quellen (Regler, Fernsteuerung, Muster)
    }
    sample(t) {
        const r = this.rec; if (!r || t - r.last < 1000 / REC_HZ - 5) return;
        r.last = t;
        const s = (t - r.start) / 1000;
        if (s > r.max_s) return;
        r.samples.push([Math.round(s * 10) / 10, Math.round(this.recValue() * 100)]);
    }
    recStop(input) {
        const r = this.rec; this.rec = null;
        if (!r) throw new UserError('Keine Aufnahme aktiv.');
        if (r.samples.length < 10) throw new UserError('Aufnahme zu kurz (mindestens 1 Sekunde).');
        const t0 = r.samples[0][0];
        const pts = simplify(r.samples.map(([t, v]) => [Math.round((t - t0) * 10) / 10, v]), 60);
        const { normTimeline } = require('./toylab');
        const id = 'r' + crypto.randomBytes(3).toString('hex').slice(0, 5);
        const tl = normTimeline({ id, name: cut(str(input.name).trim(), 30) || '\uE037 Aufnahme ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), points: pts, loop: false }, 0);
        if (!tl) throw new UserError('Aufnahme ohne Verlauf.');
        if (this.toys && this.toys.lab && input.save !== '0') {
            const list = this.toys.lab.cfg().timelines;
            if (list.length >= 20) throw new UserError('Schon 20 Zeitleisten-Muster – erst eins löschen.');
            this.toys.lab.saveCfg({ timelines: JSON.stringify(list.concat([tl])) });
        }
        return { timeline: tl, samples: r.samples.length, points: tl.points.length, msg: '\uE037 Aufnahme als Muster „' + tl.name + '“ gespeichert (' + tl.points.length + ' Punkte) – jetzt im Toy-Editor nachbearbeiten.' };
    }
    recState() { const r = this.rec; return r ? { src: r.src, secs: Math.round((Date.now() - r.start) / 1000), n: r.samples.length, max_s: r.max_s, last: r.samples.length ? r.samples[r.samples.length - 1][1] : 0 } : null; }

    // ---------- Oberfläche ----------
    state() {
        const d = this.load();
        let patterns = [], timelines = [];
        if (this.toys) { patterns = this.toys.allPatterns().map(p => ({ id: p.id, name: p.name })); timelines = this.toys.lab ? this.toys.lab.cfg().timelines.map(t => ({ id: t.id, name: t.name })) : []; }
        return { virt: this.virtState(), test: this.testState(), rec: this.recState(), compat: this.compat(), partners: this.partners(), blocked: d.blocked.slice().reverse(), reports: d.reports.length,
            patterns, timelines, scenes: this.scenes().map(s => ({ id: s.id, name: s.name })), cap: this.userCap(), consent: this.toys ? this.toys.consent : 'green', has_toys: !!this.toys };
    }
    live() { return { virt: this.virtState(), test: this.testState(), rec: this.recState() }; }
    async action(act, input) {
        // Stopp geht immer – auch ohne Freigabe
        if (act === 'nsfwk_halt') { this.halt('user'); return { ok: true, msg: '\uE036 ' + 'Test-Modus aus.' }; }
        this.need();
        switch (act) {
            case 'nsfwk_state': return this.state();
            case 'nsfwk_live': return this.live();
            case 'nsfwk_check': return this.avatarCheck();
            case 'nsfwk_compat_note': return { compat: this.setCompat(input), msg: 'Gespeichert.' };
            case 'nsfwk_test_mode': return Object.assign({ virt: await this.setTest(yes(input.on)) }, { msg: yes(input.on) ? '\uE06B Test-Modus an – echte Geräte bekommen keine Befehle.' : 'Test-Modus aus.' });
            case 'nsfwk_virt_set': { if (!this.virt.on) await this.setTest(true); this.virt.manual = clamp(Number(input.level) / 100); return this.live(); }
            case 'nsfwk_virt_play': { const v = await this.play(input); return Object.assign(this.live(), { msg: '▶ ' + (v.play ? v.play.name : '') + ' (Test-Modus)' }); }
            case 'nsfwk_virt_stop': this.virt.play = null; this.virt.manual = 0; return this.live();
            case 'nsfwk_test_start': { if (!this.virt.on) await this.setTest(true); this.startTest(input); this.startTimer(); return Object.assign(this.live(), { msg: '\uE06B Kompatibilitäts-Test gestartet.' }); }
            case 'nsfwk_test_stop': this.finishTest('user'); return Object.assign(this.live(), { msg: 'Test gestoppt – Werte zurückgesetzt.' });
            case 'nsfwk_template': return this.template(input);
            case 'nsfwk_pack_export': return this.exportPack(input);
            case 'nsfwk_pack_preview': return this.previewPack(str(input.text));
            case 'nsfwk_pack_import': return this.importPack(str(input.text), input.confirm);
            case 'nsfwk_block': return { blocked: this.block(input), msg: '\uE024 Gesperrt.' };
            case 'nsfwk_unblock': return { blocked: this.unblock(input.i), msg: 'Sperre aufgehoben.' };
            case 'nsfwk_report': return this.report(input);
            case 'nsfwk_partner_save': return { partners: this.savePartner(input), msg: '\uE02F Profil gespeichert.' };
            case 'nsfwk_partner_del': return { partners: this.delPartner(input.id), msg: 'Profil gelöscht.' };
            case 'nsfwk_partner_active': return { partners: this.setActive(input.id), msg: str(input.id) ? '\uE02F Profil aktiv – seine Grenzen gelten jetzt.' : 'Kein Partner-Profil aktiv.' };
            case 'nsfwk_rec_start': return Object.assign(this.live(), { rec: this.recStart(input), msg: '\uE037 Aufnahme läuft.' });
            case 'nsfwk_rec_push': return this.recPush(input.v);
            case 'nsfwk_rec_stop': return this.recStop(input);
            case 'nsfwk_rec_cancel': this.rec = null; return this.live();
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { NsfwKreativ, classify, simplify, validatePack, packHash, COMPAT, HEUR };

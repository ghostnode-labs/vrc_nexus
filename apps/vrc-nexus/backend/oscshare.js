'use strict';
/*
 * 9.3: OSC-Szenen teilen mit Vorschau (eigene Umsetzung).
 *
 * Teil-Format (Text, als Datei „.nxscene“ oder über die Zwischenablage):
 *     NXSCENE1.<Nutzdaten base64url>.<Ed25519-Signatur base64url, leer = unsigniert>
 * Die Nutzdaten sind JSON und rein beschreibend: Parameternamen, Typen, Werte und Zeitpunkte – nie Code, Makros,
 * Adressen, Webhooks oder Schlüssel. Signiert werden genau die Bytes der Nutzdaten (mit Kontext-Präfix).
 *
 *   { format: "nexus-osc-scene", v: 1, kind: "scene"|"motion", name, note?, created, adult,
 *     params: [{ n: "Ears", t: "bool"|"int"|"float" }, …],
 *     steps:  [[ms, Parameter-Index, Wert], …],            // nach Zeit sortiert
 *     signer?: { name, key: <32 Byte öffentlicher Ed25519-Schlüssel, base64> } }
 *
 * Sicherheit:
 *  - strenge Prüfung (Größe, Anzahl, Wertebereiche, Zeichensatz der Namen, keine unbekannten Felder, keine
 *    Objekt-Schlüssel wie __proto__), Signatur wird geprüft, eine veränderte Datei wird abgelehnt
 *  - Vorschau zeigt genau den Ablauf, der gesendet würde (plan()); „Auf Avatar anwenden“ sendet exakt diesen Plan,
 *    gedrosselt (je Parameter höchstens alle 50 ms, insgesamt höchstens alle 5 ms ein Wert) und mit Start-Sperre
 *  - 🔞-Parameter nur mit ausdrücklicher Kennzeichnung UND Freigabe (Verified 18+); 18+-Dateien werden ohne Freigabe,
 *    im Privat-Modus und nach einer Panik weder geöffnet noch angezeigt; Panik stoppt die Wiedergabe sofort
 *  - eigener Signaturschlüssel je Nutzer, verschlüsselt in den App-Einstellungen (wie die übrigen App-Geheimnisse)
 */
const crypto = require('crypto');
const { str, cut, arr, UserError } = require('./util');
const { BUILTIN } = require('./avatarparams');
const H = require('./haptics');
const servers = require('./servers');

const PREFIX = 'NXSCENE1', FORMAT = 'nexus-osc-scene', VERSION = 1;
const CTX = Buffer.from('NXSCENE1\n', 'utf8');
const LIM = { text: 256 * 1024, params: 128, steps: 2000, dur: 300000, name: 40, note: 200, signer: 40, library: 30, pending: 8 };
const GAP_PARAM = 50, GAP_ALL = 5;            // ms
const START_GAP = 2000, START_MAX = 6;        // „Anwenden“: höchstens alle 2 s, höchstens 6× pro Minute
const NAME_RE = /^[A-Za-z0-9_\-./ ]{1,64}$/;
const RESERVED = new Set(['__proto__', 'prototype', 'constructor']);
const TYPES = ['bool', 'int', 'float'];
const RAW_E = Buffer.from('302a300506032b6570032100', 'hex');
// Steuerzeichen, Richtungs-Umschalter (Spoofing) und Null-Breite-Zeichen sind in Namen und Notizen nicht erlaubt
const BAD_TEXT = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
const clean = (v, max) => cut(str(v).replace(new RegExp(BAD_TEXT.source, 'g'), ' ').replace(/\s+/g, ' ').trim(), max);

const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Buffer.from(s, 'base64'); };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = o => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.getPrototypeOf(o) === Object.prototype;
const bad = m => { throw new UserError('Szenen-Datei abgelehnt: ' + m); };
const fpOf = keyB64 => { const h = crypto.createHash('sha256').update(Buffer.from(String(keyB64), 'base64')).digest('hex').toUpperCase().slice(0, 16); return h.match(/.{4}/g).join('-'); };

function onlyKeys(o, allowed, where) {
    if (!isObj(o)) bad(where + ' ist kein Objekt.');
    for (const k of Object.keys(o)) if (!allowed.includes(k)) bad('unbekanntes Feld „' + cut(k, 30) + '“ in ' + where + '.');
}
function text(v, max, where, required) {
    if (v === undefined && !required) return '';
    if (typeof v !== 'string') bad(where + ' muss Text sein.');
    const t = v.trim();
    if (required && !t) bad(where + ' fehlt.');
    if (Array.from(t).length > max) bad(where + ' ist zu lang (höchstens ' + max + ' Zeichen).');
    if (BAD_TEXT.test(t)) bad(where + ' enthält unerlaubte Steuerzeichen.');
    return t;
}
/** Wert passend zum Typ prüfen (VRChat-Bereiche: Int 0…255, Float −1…1) */
function value(t, v) {
    if (t === 'bool') return typeof v === 'boolean';
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    if (t === 'int') return Number.isInteger(v) && v >= 0 && v <= 255;
    return v >= -1 && v <= 1;
}

/** Nutzdaten (bereits aus JSON gelesen) streng prüfen → saubere Kopie */
function validate(p) {
    onlyKeys(p, ['format', 'v', 'kind', 'name', 'note', 'created', 'adult', 'params', 'steps', 'signer'], 'der Datei');
    if (p.format !== FORMAT) bad('kein VRC-Nexus-Szenenformat.');
    if (typeof p.v !== 'number' || !Number.isInteger(p.v) || p.v < 1) bad('ungültige Formatversion.');
    if (p.v > VERSION) bad('die Datei stammt aus einer neueren VRC-Nexus-Version (Format ' + p.v + ') – bitte die App aktualisieren.');
    if (p.kind !== 'scene' && p.kind !== 'motion') bad('unbekannte Art „' + cut(str(p.kind), 20) + '“.');
    const name = text(p.name, LIM.name, 'Der Name', true), note = text(p.note, LIM.note, 'Die Notiz', false);
    if (typeof p.created !== 'number' || !Number.isInteger(p.created) || p.created < 1.5e12 || p.created > 4e12) bad('ungültiges Datum.');
    if (typeof p.adult !== 'boolean') bad('18+-Kennzeichnung fehlt.');
    if (!Array.isArray(p.params) || !p.params.length) bad('keine Parameter.');
    if (p.params.length > LIM.params) bad('zu viele Parameter (höchstens ' + LIM.params + ').');
    const seen = new Set();
    const params = p.params.map((x, i) => {
        onlyKeys(x, ['n', 't'], 'Parameter ' + (i + 1));
        if (typeof x.n !== 'string' || !NAME_RE.test(x.n) || RESERVED.has(x.n) || x.n.split('/').some(s => RESERVED.has(s))) bad('Parameter ' + (i + 1) + ': ungültiger Name.');
        if (BUILTIN.has(x.n)) bad('„' + x.n + '“ ist ein VRChat-eigener Parameter.');
        if (!TYPES.includes(x.t)) bad('Parameter „' + x.n + '“: unbekannter Typ.');
        if (seen.has(x.n)) bad('Parameter „' + x.n + '“ kommt doppelt vor.');
        seen.add(x.n);
        return { n: x.n, t: x.t };
    });
    const nsfw = params.filter(x => H.isNsfw(x.n));
    if (nsfw.length && !p.adult) bad('enthält 18+-Parameter, ist aber nicht als 18+ gekennzeichnet.');
    if (!Array.isArray(p.steps) || !p.steps.length) bad('keine Schritte.');
    if (p.steps.length > LIM.steps) bad('zu viele Schritte (höchstens ' + LIM.steps + ').');
    let last = 0;
    const used = new Set();
    const steps = p.steps.map((s, i) => {
        if (!Array.isArray(s) || s.length !== 3) bad('Schritt ' + (i + 1) + ' hat das falsche Format.');
        const [at, pi, v] = s;
        if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at > LIM.dur) bad('Schritt ' + (i + 1) + ': Zeit außerhalb von 0 bis ' + LIM.dur / 1000 + ' s.');
        if (at < last) bad('Schritt ' + (i + 1) + ': Schritte sind nicht nach Zeit sortiert.');
        if (typeof pi !== 'number' || !Number.isInteger(pi) || pi < 0 || pi >= params.length) bad('Schritt ' + (i + 1) + ': unbekannter Parameter.');
        if (!value(params[pi].t, v)) bad('Schritt ' + (i + 1) + ': Wert passt nicht zu „' + params[pi].n + '“ (' + params[pi].t + ').');
        if (p.kind === 'scene' && at !== 0) bad('eine Szene setzt alle Werte auf einmal (Zeit 0).');
        if (p.kind === 'scene' && used.has(pi)) bad('Szene setzt „' + params[pi].n + '“ doppelt.');
        last = at; used.add(pi);
        return [at, pi, v];
    });
    if (used.size !== params.length) bad('nicht benutzte Parameter angegeben.');
    let signer = null;
    if (p.signer !== undefined) {
        onlyKeys(p.signer, ['name', 'key'], 'der Signatur-Angabe');
        const sname = text(p.signer.name, LIM.signer, 'Der Name der Signatur', true);
        if (typeof p.signer.key !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(p.signer.key) || Buffer.from(p.signer.key, 'base64').length !== 32) bad('ungültiger Signaturschlüssel.');
        signer = { name: sname, key: p.signer.key };
    }
    const out = { format: FORMAT, v: VERSION, kind: p.kind, name, created: p.created, adult: p.adult, params, steps };
    if (note) out.note = note;
    if (signer) out.signer = signer;
    return out;
}

/** Teil-Text lesen: Größe, Hülle, JSON, Schema, Signatur → { data, signed } */
function decode(input) {
    const s = typeof input === 'string' ? input.trim() : '';
    if (!s) bad('leer.');
    if (s.length > LIM.text) bad('zu groß (höchstens ' + LIM.text / 1024 + ' KB).');
    const m = /^NXSCENE1\.([A-Za-z0-9_-]{4,})\.([A-Za-z0-9_-]*)$/.exec(s);
    if (!m) bad('das ist kein VRC-Nexus-Szenen-Text (beginnt mit „' + PREFIX + '.“).');
    const body = unb64u(m[1]);
    let raw;
    try { raw = JSON.parse(body.toString('utf8')); } catch (e) { bad('beschädigt (kein gültiges JSON).'); }
    const data = validate(raw);
    let signed = false;
    if (m[2]) {
        if (!data.signer) bad('Signatur ohne Absender.');
        const sig = unb64u(m[2]);
        let ok = false;
        try { ok = sig.length === 64 && crypto.verify(null, Buffer.concat([CTX, body]), crypto.createPublicKey({ key: Buffer.concat([RAW_E, Buffer.from(data.signer.key, 'base64')]), format: 'der', type: 'spki' }), sig); } catch (e) { ok = false; }
        if (!ok) bad('die Signatur stimmt nicht – die Datei wurde nach dem Signieren verändert.');
        signed = true;
    } else if (data.signer) bad('Absender angegeben, aber keine Signatur.');
    return { data, signed, text: s };
}

/** Nutzdaten → Teil-Text (mit privatem Schlüssel signiert, sonst unsigniert) */
function encode(data, privDerB64) {
    const body = Buffer.from(JSON.stringify(data), 'utf8');
    const sig = privDerB64 ? crypto.sign(null, Buffer.concat([CTX, body]), crypto.createPrivateKey({ key: Buffer.from(privDerB64, 'base64'), format: 'der', type: 'pkcs8' })) : null;
    return PREFIX + '.' + b64u(body) + '.' + (sig ? b64u(sig) : '');
}

/**
 * Genau der Ablauf, der gesendet wird – Grundlage für Vorschau UND Anwenden.
 * avatar: Map Name → Typ ('' = Typ unbekannt) der steuerbaren Parameter des getragenen Avatars.
 * Fehlende Parameter und Typ-Abweichungen werden übersprungen (und gemeldet).
 * Drosselung in einem Durchlauf: Zeit t = max(geplant, nächster freier Takt, 50 ms nach dem letzten Wert dieses Parameters);
 * Zwischenwerte, die nur wegen der Drosselung warten müssten, entfallen – der letzte Wert je Parameter bleibt immer.
 */
function plan(data, avatar) {
    const missing = [], mismatch = [], usable = new Set();
    data.params.forEach((p, i) => {
        if (!avatar.has(p.n)) missing.push(p.n);
        else if (avatar.get(p.n) && avatar.get(p.n) !== p.t) mismatch.push({ name: p.n, want: p.t, have: avatar.get(p.n) });
        else usable.add(i);
    });
    const lastIdx = new Map();
    data.steps.forEach((s, i) => { if (usable.has(s[1])) lastIdx.set(s[1], i); });
    const out = [], lastAt = new Map();
    let free = 0, dropped = 0;
    data.steps.forEach((s, i) => {
        const [at, pi, v] = s;
        if (!usable.has(pi)) return;
        const minP = lastAt.has(pi) ? lastAt.get(pi) + GAP_PARAM : 0;
        const t = Math.max(at, free, minP);
        if (minP > Math.max(at, free) && lastIdx.get(pi) !== i) { dropped++; return; }
        out.push({ at: t, name: data.params[pi].n, type: data.params[pi].t, value: v });
        lastAt.set(pi, t); free = t + GAP_ALL;
    });
    return { steps: out, missing, mismatch, dropped, dur: out.length ? out[out.length - 1].at : 0 };
}

const oscValue = (type, v) => (type === 'bool' ? !!v : type === 'int' ? v : { float: v });

class OscShare {
    constructor(app, crypt) {
        this.app = app; this.crypt = crypt || { encrypt: s => s, decrypt: s => s };
        this.pending = new Map();    // Token → { text, at }
        this.playing = null;         // { id, name, adult, steps, idx, start, timer, sent }
        this.starts = [];
        this.now = () => Date.now();
        this.fetch = (u, o) => globalThis.fetch(u, o);   // Tests ersetzen das (Mock)
        this.cat = null; this.catAt = 0;                 // Marktplatz-Katalog (Zwischenspeicher)
        this.pubBusy = false; this.pubAt = 0;            // Veröffentlichen: nie doppelt, höchstens alle 5 s
    }
    get db() { return this.app.db; }
    get osc() { return this.app.game.osc; }
    // ---------- 18+ / Panik ----------
    adultOk() { try { return !!this.app.nsfwVisible() && !(this.app.nsfw && this.app.nsfw.panicActive && this.app.nsfw.panicActive()); } catch (e) { return false; } }
    gate(data) { if (data.adult && !this.adultOk()) throw new UserError('Diese Szene ist als 18+ gekennzeichnet und lässt sich nur mit 18+-Freigabe öffnen (nicht im Privat-Modus oder nach einer Panik).'); }

    // ---------- eigener Signaturschlüssel (verschlüsselt gespeichert) ----------
    key(create) {
        let k = null;
        try { const v = this.db.setting('oscshare_key', ''); k = v ? JSON.parse(this.crypt.decrypt(v)) : null; } catch (e) { k = null; }
        if ((!k || !k.priv || !k.pub) && create) {
            const g = crypto.generateKeyPairSync('ed25519');
            k = { priv: Buffer.from(g.privateKey.export({ type: 'pkcs8', format: 'der' })).toString('base64'), pub: Buffer.from(g.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)).toString('base64') };
            this.db.setSetting('oscshare_key', this.crypt.encrypt(JSON.stringify(k)));
        }
        return k && k.priv && k.pub ? k : null;
    }
    myName() {
        let n = '';
        try { const a = this.app.account && this.app.account.current(); n = a && a.account ? str(a.account.name) : ''; } catch (e) { n = ''; }
        if (!n) { try { const a = this.app.vrc.account(); n = a ? str(a.display_name) : ''; } catch (e) { n = ''; } }
        n = clean(n, LIM.signer);
        return n || 'VRC-Nexus-Nutzer';
    }
    known() { try { const k = JSON.parse(this.db.setting('oscshare_known', '{}')); return isObj(k) ? k : {}; } catch (e) { return {}; } }
    /** Absender einordnen: eigene, bekannte, neue Schlüssel – und Warnung, wenn ein bekannter Name mit fremdem Schlüssel kommt */
    trustOf(d) {
        if (!d.signed) return { state: 'unsigned' };
        const fp = fpOf(d.data.signer.key), me = this.key(false), known = this.known(), name = d.data.signer.name;
        if (me && me.pub === d.data.signer.key) return { state: 'own', fp, name };
        const k = own(known, fp) ? known[fp] : null;
        if (k) return { state: k.name === name ? 'known' : 'renamed', fp, name, was: k.name };
        const clash = Object.keys(known).some(f => known[f] && known[f].name && known[f].name.toLowerCase() === name.toLowerCase());
        return { state: clash ? 'impostor' : 'new', fp, name };
    }
    trust(d) {
        if (!d.signed) throw new UserError('Unsignierten Dateien kann man nicht vertrauen.');
        const k = this.known(), fp = fpOf(d.data.signer.key);
        if (Object.keys(k).length >= 200 && !own(k, fp)) throw new UserError('Höchstens 200 bekannte Absender.');
        const out = Object.create(null);
        Object.assign(out, k);
        out[fp] = { name: d.data.signer.name, at: this.now() };
        this.db.setSetting('oscshare_known', JSON.stringify(out));
    }

    // ---------- Avatar ----------
    avatarParams() {
        const m = new Map(), o = this.osc;
        try { for (const p of arr(this.app.params.list().params)) if (p && p.input && !p.builtin && !BUILTIN.has(p.name) && TYPES.includes(p.type)) m.set(p.name, p.type); } catch (e) { /* ohne Avatar-Datei */ }
        for (const k of Object.keys(o.params || {})) if (!BUILTIN.has(k) && !m.has(k)) m.set(k, typeof o.paramType === 'function' ? o.paramType(k) : '');
        return m;
    }

    // ---------- Export ----------
    exportData(input) {
        const tools = this.app.osctools;
        if (!tools) throw new UserError('Nur in der Windows-App.');
        const src = str(input.src), wantAdult = input.adult === true || /^(1|true|on)$/.test(str(input.adult));
        if (wantAdult && !this.adultOk()) throw new UserError('18+-Parameter teilen geht nur mit 18+-Freigabe (nicht im Privat-Modus oder nach einer Panik).');
        const types = {}, o = this.osc;
        const typeFor = (k, vals) => {
            const known = typeof o.paramType === 'function' ? o.paramType(k) : '';
            if (known) return known;
            if (vals.every(v => typeof v === 'boolean')) return 'bool';
            if (vals.every(v => Number.isInteger(v) && v >= 0 && v <= 255) && vals.some(v => v > 1)) return 'int';
            return vals.every(v => typeof v === 'number') && vals.some(v => !Number.isInteger(v)) ? 'float' : vals.every(v => v === 0 || v === 1) ? 'int' : 'float';
        };
        const ok = k => NAME_RE.test(k) && !RESERVED.has(k) && !k.split('/').some(s => RESERVED.has(s)) && !BUILTIN.has(k) && (wantAdult || !H.isNsfw(k));
        let events, kind, name;
        if (src === 'scene') {
            const s = tools.scenes().find(x => x.id === str(input.id));
            if (!s) throw new UserError('Szene nicht gefunden.');
            kind = 'scene'; name = s.name;
            events = Object.entries(s.params || {}).map(([k, p]) => { types[k] = TYPES.includes(p.type) ? p.type : ''; return [0, k, p.type === 'bool' ? !!p.value : Number(p.value)]; });
        } else if (src === 'rec') {
            const r = tools.load('osc_recs', []).find(x => x.id === str(input.id));
            if (!r) throw new UserError('Aufnahme nicht gefunden.');
            kind = 'motion'; name = r.name;
            events = arr(r.events).filter(e => Array.isArray(e) && e.length === 3).map(e => [Math.round(Number(e[0]) || 0), str(e[1]), e[2]]);
        } else throw new UserError('Bitte eine Szene oder Aufnahme wählen.');
        events = events.filter(e => ok(e[1]) && (typeof e[2] === 'boolean' || (typeof e[2] === 'number' && Number.isFinite(e[2]))) && e[0] >= 0 && e[0] <= LIM.dur);
        const byName = new Map();
        for (const e of events) { if (!byName.has(e[1])) byName.set(e[1], []); byName.get(e[1]).push(e[2]); }
        if (!byName.size) throw new UserError(wantAdult ? 'Keine teilbaren Parameter.' : 'Keine teilbaren Parameter (18+-Parameter werden ohne 18+-Kennzeichnung nie geteilt).');
        if (byName.size > LIM.params) throw new UserError('Zu viele Parameter zum Teilen (höchstens ' + LIM.params + ').');
        const params = [...byName.keys()].map(k => ({ n: k, t: types[k] || typeFor(k, byName.get(k)) }));
        const idx = new Map(params.map((p, i) => [p.n, i]));
        const fix = (t, v) => (t === 'bool' ? (typeof v === 'boolean' ? v : v >= 0.5) : t === 'int' ? Math.max(0, Math.min(255, Math.round(Number(v)))) : Math.max(-1, Math.min(1, Math.round(Number(v) * 10000) / 10000)));
        // sortieren, je Parameter auf 50 ms ausdünnen (letzter Wert gewinnt), unveränderte Werte weglassen
        events.sort((a, b) => a[0] - b[0]);
        let steps = [];
        const lastV = new Map(), lastS = new Map();   // Parameter → letzter Wert / letzter Schritt
        for (const [t, k, v0] of events) {
            const pi = idx.get(k), v = fix(params[pi].t, v0);
            if (kind === 'scene') { steps.push([0, pi, v]); continue; }
            if (lastV.has(pi) && lastV.get(pi) === v) continue;
            const ls = lastS.get(pi);
            if (ls && t - ls[0] < GAP_PARAM) { ls[2] = v; lastV.set(pi, v); continue; }
            const st = [t, pi, v];
            steps.push(st); lastV.set(pi, v); lastS.set(pi, st);
        }
        if (kind === 'motion') {   // Ausdünnen kann zwei gleiche Werte hintereinander ergeben – harmlos, aber unnötig
            const prev = new Map();
            steps = steps.filter(s => { const same = prev.has(s[1]) && prev.get(s[1]) === s[2]; prev.set(s[1], s[2]); return !same; });
        }
        if (steps.length > LIM.steps) throw new UserError('Die Aufnahme ist zum Teilen zu lang (' + steps.length + ' Änderungen, höchstens ' + LIM.steps + ').');
        const used = new Set(steps.map(s => s[1]));
        const keep = params.map((p, i) => used.has(i));
        const remap = []; let n = 0; keep.forEach((k, i) => { remap[i] = k ? n++ : -1; });
        const data = { format: FORMAT, v: VERSION, kind, name: clean(input.name, LIM.name) || clean(name, LIM.name) || 'Szene',
            created: this.now(), adult: !!wantAdult, params: params.filter((p, i) => keep[i]), steps: steps.map(s => [s[0], remap[s[1]], s[2]]) };
        const note = clean(input.note, LIM.note);
        if (note) data.note = note;
        const sign = !(input.sign === false || /^(0|false|off)$/.test(str(input.sign)));
        let priv = null;
        if (sign) { const k = this.key(true); data.signer = { name: this.myName(), key: k.pub }; priv = k.priv; }
        validate(JSON.parse(JSON.stringify(data)));   // was wir teilen, muss die eigene Prüfung bestehen
        const textOut = encode(data, priv);
        const file = (data.name.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'szene') + (data.adult ? '.18' : '') + '.nxscene';
        return { text: textOut, file, name: data.name, kind, params: data.params.length, steps: data.steps.length, adult: data.adult, signed: !!priv, fp: priv ? fpOf(data.signer.key) : '' };
    }

    // ---------- Import / Vorschau ----------
    check(textIn) {
        const d = decode(textIn);
        this.gate(d.data);
        return d;
    }
    view(d, extra) {
        const p = plan(d.data, this.avatarParams()), x = d.data;
        return Object.assign({ name: x.name, note: x.note || '', kind: x.kind, adult: x.adult, created: x.created, trust: this.trustOf(d),
            params: x.params.map(q => ({ name: q.n, type: q.t, nsfw: H.isNsfw(q.n), count: x.steps.filter(s => x.params[s[1]] === q).length })),
            steps_total: x.steps.length, plan: p.steps, missing: p.missing, mismatch: p.mismatch, dropped: p.dropped, dur: p.dur, avatar_known: this.avatarParams().size > 0 }, extra || {});
    }
    prune() {
        const t = this.now();
        for (const [k, v] of this.pending) if (t - v.at > 15 * 60000) this.pending.delete(k);
        while (this.pending.size > LIM.pending) this.pending.delete(this.pending.keys().next().value);
    }
    importText(textIn) {
        const d = this.check(textIn);
        this.prune();
        const token = crypto.randomBytes(9).toString('hex');
        this.pending.set(token, { text: d.text, adult: d.data.adult, at: this.now() });
        return this.view(d, { token });
    }
    /** Quelle eines Vorschau-/Anwenden-Aufrufs: Token (frisch importiert) oder ID aus der Sammlung; jedes Mal neu geprüft */
    resolve(input) {
        const tok = str(input.token), id = str(input.id);
        if (tok) { const p = this.pending.get(tok); if (!p) throw new UserError('Die Vorschau ist abgelaufen – Datei bitte noch einmal öffnen.'); return { d: this.check(p.text), token: tok }; }
        const e = this.libraryRaw().find(x => x.id === id);
        if (!e) throw new UserError('Szene nicht gefunden.');
        return { d: this.check(e.text), id };
    }

    // ---------- Sammlung geteilter Szenen ----------
    libraryRaw() { try { const l = JSON.parse(this.db.setting('osc_shared', '[]')); return Array.isArray(l) ? l.filter(e => isObj(e) && typeof e.id === 'string' && typeof e.text === 'string') : []; } catch (e) { return []; } }
    library() {
        const out = [], vis = this.adultOk();
        for (const e of this.libraryRaw()) {
            let d;
            try { d = decode(e.text); } catch (x) { continue; }   // nicht (mehr) gültige Einträge erscheinen nicht
            if (d.data.adult && !vis) continue;                     // 🔞 ohne Freigabe / Privat-Modus / Panik: nicht einmal der Name
            out.push({ id: e.id, name: d.data.name, kind: d.data.kind, adult: d.data.adult, params: d.data.params.length, steps: d.data.steps.length, trust: this.trustOf(d), at: e.at });
        }
        return out;
    }
    keep(token) {
        const p = this.pending.get(str(token));
        if (!p) throw new UserError('Die Vorschau ist abgelaufen – Datei bitte noch einmal öffnen.');
        const d = this.check(p.text), l = this.libraryRaw();
        if (l.some(e => e.text === d.text)) throw new UserError('Diese Szene ist schon in deiner Sammlung.');
        if (l.length >= LIM.library) throw new UserError('Höchstens ' + LIM.library + ' geteilte Szenen – erst eine löschen.');
        const id = 'sh' + crypto.randomBytes(5).toString('hex');
        l.push({ id, text: d.text, at: this.now() });
        this.db.setSetting('osc_shared', JSON.stringify(l));
        return id;
    }
    remove(id) {
        if (this.playing && this.playing.id === str(id)) this.stop('user');
        this.db.setSetting('osc_shared', JSON.stringify(this.libraryRaw().filter(e => e.id !== str(id))));
    }


    // ---------- 9.3: Marktplatz (market.php?api=scenes / client.php?a=scene_submit) ----------
    mk() { return this.app.plugins.mk(); }
    mbase() { return require('./market').base(); }
    /** Katalog der Szenen: signiert (gleicher, gemerkter Schlüssel wie die Plugins), 18+ wird nie angezeigt */
    async catalogue(force) {
        if (!force && this.cat && this.now() - this.catAt < 120000) return this.cat;
        let r;
        try { r = await this.fetch(this.mbase() + '/market.php?api=scenes', { signal: AbortSignal.timeout(10000), cache: 'no-store', redirect: 'error' }); }
        catch (e) { throw new UserError('Szenen-Marktplatz nicht erreichbar – Internetverbindung prüfen und später noch einmal versuchen.'); }
        const j = await servers.readJson(r, 'market.php', this.fetch);
        if (j.error) throw new UserError('Szenen-Marktplatz: ' + str(j.error));
        const idx = this.mk().verify(j, 'scenes');
        const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0; };
        const items = [];
        for (const e of arr(idx.scenes)) {
            if (!isObj(e) || !/^[a-z0-9][a-z0-9-]{1,47}$/.test(str(e.id))) continue;
            const name = clean(e.name, LIM.name), tags = arr(e.tags).map(t => clean(t, 24)).filter(Boolean).slice(0, 8);
            if (!name || e.adult === true || H.isNsfw(name) || tags.some(t => H.isNsfw(t))) continue;   // 🔞 nie auflisten
            const sh = str(e.sha256).toLowerCase();
            items.push({ id: str(e.id), name, note: clean(e.note, LIM.note), kind: e.kind === 'motion' ? 'motion' : 'scene', category: clean(e.category, 20), tags,
                author: clean(isObj(e.sender) ? e.sender.name : '', LIM.signer), fp: clean(isObj(e.sender) ? e.sender.fp : '', 19), params: num(e.params, LIM.params), steps: num(e.steps, LIM.steps), dur: num(e.dur, LIM.dur),
                size: num(e.size, LIM.text), sha256: /^[0-9a-f]{64}$/.test(sh) ? sh : '', downloads: num(e.downloads, 1e9), rating: num(e.rating, 5), votes: num(e.votes, 1e9), updated: num(e.updated, 4e12) });
        }
        this.cat = { items, generated: num(idx.generated, 4e12), key: this.mk().pinned().slice(0, 12) };
        this.catAt = this.now();
        return this.cat;
    }
    async market(input) {
        const c = await this.catalogue(input && input.force === true);
        const q = str(input && input.q).toLowerCase().trim();
        const items = q ? c.items.filter(e => [e.name, e.author, e.note, e.category].concat(e.tags).join(' ').toLowerCase().includes(q)) : c.items;
        return { items: items.slice(0, 200), total: c.items.length, generated: c.generated, key: c.key };
    }
    /** Szene aus dem Marktplatz laden → derselbe Import (Schema, Signatur, Vertrauen, 18+-Sperre) wie bei einer Datei; angewendet wird nichts */
    async marketPreview(input) {
        const id = str(input.id), c = await this.catalogue(false), e = c.items.find(x => x.id === id);
        if (!e) throw new UserError('Szene nicht im Marktplatz gefunden (Liste aktualisieren).');
        let r;
        try { r = await this.fetch(this.mbase() + '/market.php?scene=' + encodeURIComponent(id), { signal: AbortSignal.timeout(15000), redirect: 'error' }); }
        catch (x) { throw new UserError('Szene konnte nicht geladen werden – Marktplatz nicht erreichbar.'); }
        if (!r.ok) { const j = await servers.readJson(r, 'market.php', this.fetch); throw new UserError('Marktplatz: ' + str(j.error || 'HTTP ' + r.status)); }
        const buf = Buffer.from(await r.arrayBuffer());
        if (!buf.length || buf.length > LIM.text) throw new UserError('Marktplatz: Szenen-Größe unzulässig.');
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        const hdr = str(r.headers && typeof r.headers.get === 'function' ? r.headers.get('X-Content-SHA256') : '').toLowerCase();
        if (e.sha256 && sha !== e.sha256) throw new UserError('Marktplatz: Prüfsumme stimmt nicht mit dem Katalog überein – Szene verworfen.');
        if (hdr && hdr !== sha) throw new UserError('Marktplatz: Prüfsumme der Antwort stimmt nicht – Szene verworfen.');
        return this.importText(buf.toString('utf8'));
    }
    /** Eigene, signierte Szene im Marktplatz einreichen (über die Dashboard-Verbindung). 18+ nie. */
    async publish(input) {
        const link = this.app.link;
        if (!link || !link.base() || !link.token()) throw new UserError('Nicht mit dem Dashboard verbunden – erst unter Einstellungen → Dashboard-Verbindung die Adresse und das Geräte-Token eintragen (Dashboard → Nexus → Client → Geräte).');
        if (this.pubBusy) throw new UserError('Es läuft schon eine Veröffentlichung.');
        if (this.now() - this.pubAt < 5000) throw new UserError('Bitte kurz warten – höchstens alle 5 Sekunden veröffentlichen.');
        let textIn;
        if (str(input.src)) textIn = this.exportData({ src: str(input.src), id: str(input.id), name: input.name, sign: true, adult: false }).text;
        else { const e = this.libraryRaw().find(x => x.id === str(input.id)); if (!e) throw new UserError('Szene nicht gefunden.'); textIn = e.text; }
        const d = decode(textIn);
        if (d.data.adult || d.data.params.some(p => H.isNsfw(p.n)) || H.isNsfw(d.data.name)) throw new UserError('18+-Szenen werden nie im Marktplatz veröffentlicht.');
        if (!d.signed) throw new UserError('Nur signierte Szenen lassen sich veröffentlichen.');
        const me = this.key(false);
        if (!me || me.pub !== d.data.signer.key) throw new UserError('Du kannst nur Szenen veröffentlichen, die mit deinem eigenen Schlüssel signiert sind (nicht fremde Szenen weiterreichen).');
        const category = ['emote', 'motion', 'outfit', 'fx', 'tool', 'other'].includes(str(input.category)) ? str(input.category) : 'other';
        const tags = (Array.isArray(input.tags) ? input.tags : str(input.tags).split(',')).map(t => clean(t, 24)).filter(t => t && !H.isNsfw(t)).slice(0, 8);
        this.pubBusy = true; this.pubAt = this.now();
        try {
            const r = await link.req('POST', 'scene_submit', { text: d.text, category, tags });
            return { ok: !!r.ok, id: str(r.id), status: str(r.status), url: /^https:\/\//.test(str(r.url)) ? str(r.url) : '', sha256: str(r.sha256), msg: str(r.msg) || (r.status === 'approved' ? 'Szene ist veröffentlicht.' : 'Szene eingereicht – wartet auf Prüfung.') };
        } finally { this.pubBusy = false; }
    }

    // ---------- Anwenden (gedrosselt, genau der Plan der Vorschau) ----------
    rate() {
        const t = this.now();
        this.starts = this.starts.filter(x => t - x < 60000);
        if (this.starts.length && t - this.starts[this.starts.length - 1] < START_GAP) throw new UserError('Bitte kurz warten – höchstens alle ' + START_GAP / 1000 + ' Sekunden anwenden.');
        if (this.starts.length >= START_MAX) throw new UserError('Zu oft angewendet – höchstens ' + START_MAX + '× pro Minute.');
        this.starts.push(t);
    }
    apply(input) {
        const { d, token, id } = this.resolve(input);
        const p = plan(d.data, this.avatarParams());
        if (!p.steps.length) throw new UserError(p.missing.length || p.mismatch.length ? 'Keiner der Parameter passt zum getragenen Avatar – nichts gesendet.' : 'Kein Avatar erkannt – VRChat mit OSC starten und kurz warten.');
        this.rate();
        this.stop('restart');
        const run = { id: id || 'tok:' + token, name: d.data.name, adult: d.data.adult, steps: p.steps, idx: 0, start: Date.now(), timer: null, sent: [] };
        this.playing = run;
        this.tick(run);
        return { plan: p.steps, missing: p.missing, mismatch: p.mismatch, dur: p.dur };
    }
    tick(run) {
        if (this.playing !== run) return;
        if (run.adult && !this.adultOk()) return this.stop('panic');
        const el = Date.now() - run.start, o = this.osc;
        while (run.idx < run.steps.length && run.steps[run.idx].at <= el) {
            const s = run.steps[run.idx++];
            if (!run.adult && H.isNsfw(s.name)) continue;   // doppelte Sicherung – kommt nach der Prüfung nie vor
            run.sent.push(s);
            o.send('/avatar/parameters/' + s.name, oscValue(s.type, s.value)).catch(() => {});
        }
        if (run.idx >= run.steps.length) { this.lastRun = { name: run.name, sent: run.sent, by: 'done' }; this.playing = null; return; }
        run.timer = setTimeout(() => this.tick(run), Math.max(1, run.steps[run.idx].at - (Date.now() - run.start)));
        if (run.timer.unref) run.timer.unref();
    }
    /** Stopp: sofort, auch aus der Panik (darf nie etwas aufhalten) */
    stop(by) {
        const r = this.playing;
        if (r) { clearTimeout(r.timer); this.playing = null; this.lastRun = { name: r.name, sent: r.sent, by: by || 'user' }; }
        if (by === 'panic') { for (const [k, v] of this.pending) if (v.adult) this.pending.delete(k); }
        return !!r;
    }

    status() {
        const k = this.key(false), tools = this.app.osctools;
        const vis = this.adultOk();
        return { me: { name: this.myName(), fp: k ? fpOf(k.pub) : '' }, adult_ok: vis, library: this.library(),
            sources: tools ? { scenes: tools.scenes().map(s => ({ id: s.id, name: s.name, n: Object.keys(s.params || {}).length })), recs: tools.recs().map(r => ({ id: r.id, name: r.name, n: r.n, dur: r.dur })) } : { scenes: [], recs: [] },
            playing: this.playing && (!this.playing.adult || vis) ? { id: this.playing.id, name: this.playing.name, done: this.playing.idx, total: this.playing.steps.length } : null,
            limits: { params: LIM.params, steps: LIM.steps, dur: LIM.dur / 1000, text: LIM.text } };
    }

    async action(act, input) {
        switch (act) {
            case 'oshare_status': return this.status();
            case 'oshare_export': return this.exportData(input);
            case 'oshare_import': return this.importText(str(input.data));
            case 'oshare_preview': { const r = this.resolve(input); return this.view(r.d, r.token ? { token: r.token } : { id: r.id }); }
            case 'oshare_keep': { const id = this.keep(input.token); this.pending.delete(str(input.token)); return Object.assign(this.status(), { id, msg: 'In deine geteilten Szenen übernommen.' }); }
            case 'oshare_apply': { const r = this.apply(input); return Object.assign(this.status(), { plan: r.plan, missing: r.missing, msg: '▶ ' + r.plan.length + ' Werte werden gesendet' + (r.missing.length + r.mismatch.length ? ' (' + (r.missing.length + r.mismatch.length) + ' Parameter übersprungen)' : '') + '.' }); }
            case 'oshare_stop': this.stop('user'); return Object.assign(this.status(), { msg: 'Wiedergabe gestoppt.' });
            case 'oshare_trust': { const r = this.resolve(input); this.trust(r.d); return this.view(r.d, r.token ? { token: r.token } : { id: r.id }); }
            case 'oshare_market': return await this.market(input);
            case 'oshare_market_preview': return await this.marketPreview(input);
            case 'oshare_publish': return await this.publish(input);
            case 'oshare_del': this.remove(input.id); return this.status();
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { OscShare, validate, decode, encode, plan, fpOf, LIM, PREFIX, GAP_PARAM, GAP_ALL };

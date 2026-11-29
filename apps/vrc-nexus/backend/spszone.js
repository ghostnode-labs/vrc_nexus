'use strict';
/*
 * 9.3: Zonen-Modell für SPS / OGB / TPS / VRCFury-Haptik – eigene Umsetzung.
 * Die Parameter-Namen und die Bedeutung der Kontakte sind öffentliche Konventionen von VRCFury (SPS) und OscGoesBrrr;
 * deren Quelltext (GPL-3.0) wurde mit Erlaubnis der Besitzerin nur gelesen, um die Bedeutung der Werte zu verstehen.
 *
 * Namen:  OGB/<Typ>/<Zone>/<Kontakt…>      Typ: Plug | Socket (neues SPS, Abstand in Metern) · Pen | Orf (altes OGB, Nähe 0…1) · Touch
 *         VFH/Zone/<Typ>/<Zone>/<Kontakt>  (ältere VRCFury-Haptik)
 *         TPS_Internal/<Pen|Orf>/<Zone>/<Kontakt>   (Thry's TPS: RootRoot bzw. Depth_In = Tiefe von anderen)
 * Ergebnis je Zone (alles 0…1):  touchself, touchothers, frotothers, penself (Tiefe eigene), penothers (Tiefe von anderen)
 */
const TYPES = { Pen: ['plugs', false], Orf: ['sockets', false], Plug: ['plugs', true], Socket: ['sockets', true], Touch: ['touch', false] };
const clamp = v => Math.max(0, Math.min(1, v));
const fin = v => typeof v === 'number' && Number.isFinite(v);

/** Namen zerlegen → { sys: 'sps'|'ogb'|'vfh'|'tps', kind, id, contact, advanced } oder null */
function split(name) {
    const p = String(name || '').split('/');
    let sys, type, id, rest;
    if (p[0] === 'OGB' || p[0] === 'TPS_Internal') { [type, id] = [p[1], p[2]]; rest = p.slice(3); sys = p[0] === 'TPS_Internal' ? 'tps' : null; }
    else if (p[0] === 'VFH' && p[1] === 'Zone') { [type, id] = [p[2], p[3]]; rest = p.slice(4); sys = 'vfh'; }
    else if (p[0] === 'VFH') { [type, id] = [p[1], p[2]]; rest = p.slice(3); sys = 'vfh'; }
    else return null;
    const t = TYPES[type];
    if (!t || !id || !rest.length || !rest[0]) return null;
    if (sys === 'tps' && t[0] === 'touch') return null;
    const contact = rest.join('/');
    if (!sys) sys = t[1] ? 'sps' : (t[0] === 'touch' ? 'sps' : 'ogb');
    return { sys, kind: t[0], id, contact, advanced: t[1] };
}

/** Länge eines Plugs aus Root-/Tip-Nähe (altes OGB): Empfänger-Kugeln sind 1 m groß → Differenz = Länge in Metern */
class RootTipLength {
    constructor() { this.samples = []; this.during = undefined; }
    reset() { this.samples = []; this.during = undefined; }
    feed(root, tip) {
        if (!fin(root) || !fin(tip) || root < 0.01 || tip < 0.01) return this.reset();   // niemand in der Nähe → vergessen
        if (root > 0.95) return;                       // Wurzel mitten in der Öffnung – Messung unbrauchbar, alten Wert behalten
        const len = tip - root;
        if (len < 0.02) return;                        // zu kurz / verdreht
        if (tip > 0.99) { if (this.during === undefined || len > this.during) this.during = len; return; }   // steckt gerade: nur als Notlösung
        this.samples.unshift(len); if (this.samples.length > 8) this.samples.length = 8;
    }
    /** stabile Länge: Median der letzten Messungen (einzelne Ausreißer, wenn nur Root oder Tip neu war, fallen raus) */
    get() {
        if (this.samples.length < 3) return this.during;
        const s = [...this.samples].sort((a, b) => a - b);
        return s[Math.floor(s.length / 2)];
    }
}

class Zone {
    constructor(sys, kind, id, advanced) { this.sys = sys; this.kind = kind; this.id = id; this.advanced = advanced; this.v = new Map(); this.len = { self: new RootTipLength(), others: new RootTipLength() }; this.legacyLen = {}; }
    set(contact, value) {
        const x = typeof value === 'boolean' ? (value ? 1 : 0) : Number(value);
        if (!Number.isFinite(x)) return;
        this.v.set(contact, x);
        if (/^Pen(Self|Others)New(Root|Tip)$/.test(contact)) {
            const w = contact.startsWith('PenSelf') ? 'self' : 'others', pre = w === 'self' ? 'PenSelf' : 'PenOthers';
            this.len[w].feed(this.v.get(pre + 'NewRoot'), this.v.get(pre + 'NewTip'));
        }
    }
    n(k) { const x = this.v.get(k); return fin(x) ? x : undefined; }
    /** „Close“-Schalter: wenn der Avatar ihn hat, muss er an sein; ohne ihn zählt der Wert (großzügiger als streng) */
    close(k) { return !this.v.has(k) || this.v.get(k) > 0; }
    /** altes OGB: Tiefe aus Root/Tip, undefined wenn kein Plug in der Nähe */
    rootTip(self) {
        const pre = self ? 'PenSelf' : 'PenOthers', root = this.n(pre + 'NewRoot'), tip = this.n(pre + 'NewTip');
        if (!fin(root) || !fin(tip) || (root <= 0 && tip <= 0)) return undefined;
        const len = this.len[self ? 'self' : 'others'].get();
        if (len && tip > 0.99) return clamp(1 - (1 - root) / len);
        return 0;
    }
    /** neues SPS (Socket): Länge des fremden Plugs – direkt (SPS-Plug meldet seine Länge) oder aus der Geometrie geschätzt */
    socketPlugLength(c) {
        const prox = this.n(c), sep = this.n(c + '_PointSeparation');
        if (!(prox > 0) || !(sep >= 0)) { delete this.legacyLen[c]; return undefined; }
        let native = false;
        for (const [k, x] of this.v) if (k.startsWith(c + '_CollisionTag_SPS/Plug') && x > 0) { native = true; break; }
        if (native) { delete this.legacyLen[c]; const l = this.n(c + '_SenderLossyScaleZ'); return l > 0 ? l : undefined; }
        const cached = this.legacyLen[c];
        if (prox >= 1 && cached !== undefined) return cached;
        const r = this.n('DepthRadius');
        if (!(r > 0)) return cached;
        const est = sep - r * (1 - prox);
        if (est > 0 && est <= 3) { this.legacyLen[c] = est; return est; }
        delete this.legacyLen[c]; return undefined;
    }
    /** neues SPS: Tiefe = 1 − Abstand / Länge */
    advDepth(self) {
        const c = self ? 'DepthSelf' : 'DepthOthers', prox = this.n(c), sep = this.n(c + '_PointSeparation');
        // ältere SPS-Stände ohne Abstands-Wert: dort ist DepthSelf/DepthOthers bereits die Tiefe 0…1
        if (!this.v.has(c + '_PointSeparation')) return clamp(prox || 0);
        if (!(prox > 0) || !(sep >= 0)) return 0;
        const len = this.kind === 'plugs' ? (this.n('LengthMult1') || 0) * (this.n('LengthMult2') || 0) : this.socketPlugLength(c);
        if (!fin(len) || len <= 0) return 0;
        return clamp(1 - sep / len);
    }
    /** einheitliche Werte 0…1 */
    values() {
        const o = {};
        if (this.sys === 'tps') { const d = this.n(this.kind === 'sockets' ? 'Depth_In' : 'RootRoot'); if (d !== undefined) o.penothers = clamp(d); return o; }
        if (this.kind === 'touch') {
            for (const [k, key] of [['Self', 'touchself'], ['Others', 'touchothers'], ['TouchSelf', 'touchself'], ['TouchOthers', 'touchothers']]) { const x = this.n(k); if (x !== undefined) o[key] = Math.max(o[key] || 0, clamp(x)); }
            return o;
        }
        const strict = !this.advanced;
        const touch = (k) => { const x = this.n(k); if (x === undefined) return undefined; return strict && !this.close(k + 'Close') ? 0 : clamp(x); };
        for (const [k, key] of [['TouchSelf', 'touchself'], ['TouchOthers', 'touchothers']]) { const x = touch(k); if (x !== undefined) o[key] = x; }
        const frot = this.kind === 'plugs' ? touch('FrotOthers') : (this.n('FrotOthers') !== undefined ? clamp(this.n('FrotOthers')) : undefined);
        if (frot !== undefined) o.frotothers = frot;
        if (this.advanced) {
            if (this.v.has('DepthSelf')) o.penself = this.advDepth(true);
            if (this.v.has('DepthOthers')) o.penothers = this.advDepth(false);
        } else if (this.kind === 'sockets') {
            const s = this.rootTip(true), oth = this.rootTip(false), ps = this.n('PenSelf'), po = this.close('PenOthersClose') ? this.n('PenOthers') : undefined;
            if (s !== undefined || ps !== undefined) o.penself = clamp(s !== undefined ? s : ps);
            if (oth !== undefined || po !== undefined || this.v.has('PenOthers')) o.penothers = clamp(oth !== undefined ? oth : (po || 0));
        } else {
            const ps = this.n('PenSelf'), po = this.n('PenOthers');
            if (ps !== undefined) o.penself = clamp(ps);
            if (po !== undefined) o.penothers = clamp(po);
        }
        return o;
    }
}

class ZoneModel {
    constructor() { this.zones = new Map(); }
    clear() { this.zones.clear(); }
    /** einen Parameter-Wert aufnehmen → betroffene Zone (oder null) */
    feed(name, value) {
        const s = split(name); if (!s) return null;
        const key = s.sys + '|' + s.kind + '|' + s.id + '|' + (s.advanced ? 1 : 0);
        let z = this.zones.get(key);
        if (!z) { z = new Zone(s.sys, s.kind, s.id, s.advanced); this.zones.set(key, z); }
        z.set(s.contact, value);
        return z;
    }
    /** TPS nur, wenn der Avatar kein OGB/SPS hat (sonst doppelt) */
    list() {
        const all = [...this.zones.values()], ogb = all.some(z => z.sys !== 'tps');
        return all.filter(z => !ogb || z.sys !== 'tps');
    }
    ignored(z) { return z.sys === 'tps' && [...this.zones.values()].some(x => x.sys !== 'tps'); }
}

module.exports = { split, ZoneModel, Zone, RootTipLength };

'use strict';
/*
 * 9.3: Avatar-Test-Bank und Ausdrucks-Rekorder (eigene Umsetzung)
 *  Test-Bank:  geht die steuerbaren Parameter des getragenen Avatars (Bool umschalten, Int in Stufen, Float 0→1) und gespeicherte Presets
 *              nacheinander durch, zeigt den Fortschritt, stellt am Ende die Ausgangswerte wieder her und meldet Parameter ohne Reaktion
 *              (Rücklesen über OSC bzw. OSCQuery). VRChat-eigene Parameter werden nie angefasst, 18+-Parameter nur mit Freigabe und ausdrücklicher Wahl.
 *              Stopp wirkt sofort; Panik stoppt die Test-Bank ebenfalls.
 *  Rekorder:   Gesichtsausdrücke (Parameterwerte) live aufnehmen oder als Momentaufnahme speichern, benannt ablegen, einmal oder in Schleife abspielen,
 *              als Schnellknopf (Art „expr“) / Makro-Schritt „preset Name“ / Stream-Deck-Taste nutzbar.
 */
const { str, int, cut, UserError } = require('./util');
const H = require('./haptics');
const { BUILTIN } = require('./avatarparams');

const newId = () => 'e' + require('crypto').randomBytes(5).toString('hex');
const sleepReal = ms => new Promise(r => setTimeout(r, ms));
const same = (a, b) => (typeof a === 'boolean' || typeof b === 'boolean') ? (a === true || a === 1) === (b === true || b === 1) : Math.abs(Number(a) - Number(b)) < 0.02;
const EXPR_RE = /face|expr|emot|eye|brow|mouth|smile|blink|cheek|tongue|lip|jaw|ear|tail|happy|sad|angry|blush|wink|pupil|mood|gesture|viseme/i;

class AvatarTest {
    constructor(app, opts = {}) {
        this.app = app; this.sleep = opts.sleep || sleepReal;
        this.run = null;       // laufender oder letzter Durchlauf
        this.wake = null;
    }
    get osc() { return this.app.game.osc; }
    cfg() {
        let c = {}; try { c = JSON.parse(this.app.db.setting('atest_cfg', '{}')) || {}; } catch (e) { c = {}; }
        return { delay: Math.max(100, Math.min(5000, int(c.delay) || 400)), float_steps: Math.max(2, Math.min(11, int(c.float_steps) || 5)), int_max: Math.max(1, Math.min(255, int(c.int_max) || 3)),
            presets: c.presets !== false, params: c.params !== false };
    }
    saveCfg(i) {
        const c = { delay: Math.max(100, Math.min(5000, int(i.delay) || 400)), float_steps: Math.max(2, Math.min(11, int(i.float_steps) || 5)), int_max: Math.max(1, Math.min(255, int(i.int_max) || 3)),
            presets: i.presets !== false && i.presets !== '0' && i.presets !== '', params: i.params !== false && i.params !== '0' && i.params !== '' };
        this.app.db.setSetting('atest_cfg', JSON.stringify(c));
        return this.cfg();
    }
    adultOk() { try { return !!this.app.nsfwVisible && this.app.nsfwVisible(); } catch (e) { return false; } }
    /** Parameter, die getestet werden dürfen */
    candidates(adult) {
        const l = this.app.params.list();
        const ok = adult && this.adultOk();
        return { avatar: l.avatar, current: l.current, params: l.params.filter(p => p.input && !p.builtin && !BUILTIN.has(p.name) && (ok || !H.isNsfw(p.name)) && ['bool', 'int', 'float'].includes(p.type)) };
    }
    status() {
        const r = this.run, c = this.cfg();
        return { cfg: c, adult_ok: this.adultOk(), run: r ? { id: r.id, status: r.status, total: r.total, done: r.done, current: r.current, avatar: r.avatar, stopped_by: r.stopped_by || '',
            started: r.started, finished: r.finished || 0, restored: r.restored, results: r.results, silent: r.silent, unknown: r.unknown, readback: r.readback } : null };
    }
    /** Wert zum Rücklesen: zuerst empfangenes OSC, sonst OSCQuery */
    async read(name) {
        const o = this.osc;
        if (o.active && Object.prototype.hasOwnProperty.call(o.params || {}, name)) return o.params[name];
        const oq = this.app.oq;
        if (oq && oq.vrchat && typeof oq.refreshParams === 'function') { try { const t = await oq.refreshParams(); return t[name] ? t[name].value : undefined; } catch (e) { return undefined; } }
        return o.params ? o.params[name] : undefined;
    }
    readbackKind() { const o = this.osc, oq = this.app.oq; return o.active ? 'osc' : (oq && oq.vrchat ? 'oscquery' : ''); }
    stepsFor(p, c) {
        if (p.type === 'bool') { const cur = p.value === true; return [!cur, cur]; }
        if (p.type === 'int') { const out = []; for (let i = 0; i <= Math.min(c.int_max, 255); i++) out.push(i); return out.length > 12 ? out.filter((x, i) => i % Math.ceil(out.length / 12) === 0 || i === out.length - 1) : out; }
        const n = c.float_steps, out = []; for (let i = 0; i < n; i++) out.push(Math.round(i / (n - 1) * 100) / 100); return out;
    }
    start(input = {}) {
        if (this.run && this.run.status === 'running') throw new UserError('Die Test-Bank läuft schon.');
        const c = this.cfg(), cand = this.candidates(truthy(input.adult));
        if (!cand.current) throw new UserError('Kein getragener Avatar erkannt.');
        if (!this.osc.active && !(this.app.oq && this.app.oq.vrchat)) throw new UserError('Von VRChat kommt kein OSC an – in VRChat OSC einschalten.');
        const only = Array.isArray(input.only) && input.only.length ? new Set(input.only.map(str)) : null;
        const items = [];
        if (c.params) for (const p of cand.params) if (!only || only.has(p.name)) items.push({ kind: 'param', name: p.name, type: p.type, orig: p.value, steps: this.stepsFor(p, c) });
        if (c.presets && !only) {
            const all = this.app.presets.all()[cand.current] || [];
            for (const pr of all) {
                const values = Object.entries(pr.values).filter(([k]) => !H.isNsfw(k) && !BUILTIN.has(k));
                if (values.length) items.push({ kind: 'preset', name: pr.name, values, orig: {} });
            }
        }
        if (!items.length) throw new UserError('Nichts zu testen – keine steuerbaren Parameter oder Presets.');
        const total = items.reduce((n, it) => n + (it.kind === 'param' ? it.steps.length : 1), 0);
        const r = this.run = { id: newId(), status: 'running', items, total, done: 0, current: '', avatar: cand.avatar && cand.avatar.name || cand.current, started: Date.now(), results: [], silent: 0, unknown: 0,
            restored: 0, abort: false, touched: new Map(), readback: this.readbackKind() };
        this.loop(r, c).catch(e => { r.status = 'error'; r.error = e.message; });
        return this.status();
    }
    async loop(r, c) {
        const tx = async (name, v, type) => { await this.osc.sendParam(name, v, type).catch(() => {}); };
        const wait = async ms => { await Promise.race([this.sleep(ms), new Promise(res => { this.wake = res; })]); this.wake = null; };
        try {
            for (const it of r.items) {
                if (r.abort) break;
                r.current = it.name;
                if (it.kind === 'param') {
                    const res = { name: it.name, type: it.type, kind: 'param', judged: 0, ok: 0 };
                    if (!r.touched.has(it.name)) r.touched.set(it.name, { v: it.orig, t: it.type });
                    for (const v of it.steps) {
                        if (r.abort) break;
                        const before = await this.read(it.name);
                        await tx(it.name, v, it.type);
                        await wait(c.delay);
                        if (r.abort) { r.done++; break; }
                        const after = await this.read(it.name);
                        if (before !== undefined && after !== undefined && !same(before, v)) { res.judged++; if (same(after, v)) res.ok++; }
                        else if (before === undefined && after !== undefined && same(after, v)) { res.judged++; res.ok++; }
                        else if (after === undefined) res.noread = true;
                        r.done++;
                    }
                    if (!r.abort || res.judged) { res.state = res.ok ? 'ok' : res.judged ? 'silent' : 'unknown'; if (res.state === 'silent') r.silent++; if (res.state === 'unknown') r.unknown++; r.results.push(res); }
                } else {
                    const res = { name: it.name, kind: 'preset', judged: 0, ok: 0, bad: [] };
                    for (const [k, x] of it.values) if (!r.touched.has(k)) r.touched.set(k, { v: this.osc.params ? this.osc.params[k] : undefined, t: x.t });
                    for (const [k, x] of it.values) await tx(k, x.t === 'float' ? Number(x.v) : x.v, x.t);
                    await wait(c.delay);
                    if (!r.abort) {
                        for (const [k, x] of it.values) { const a = await this.read(k); if (a === undefined) continue; res.judged++; if (same(a, x.v)) res.ok++; else res.bad.push(k); }
                        res.state = res.bad.length ? 'silent' : res.judged ? 'ok' : 'unknown';
                        if (res.state === 'silent') r.silent++; if (res.state === 'unknown') r.unknown++;
                        r.results.push(res);
                    }
                    r.done++;
                }
            }
        } finally {
            // Ausgangswerte wiederherstellen (auch nach Stopp und Panik)
            for (const [k, o] of r.touched) { if (o.v === null || o.v === undefined) continue; await tx(k, o.t === 'float' ? Number(o.v) : o.v, o.t); r.restored++; }
            r.status = r.abort ? 'stopped' : 'done'; r.current = ''; r.finished = Date.now();
        }
    }
    /** Sofort anhalten (Knopf, Panik) */
    stop(by) {
        const r = this.run;
        if (!r || r.status !== 'running') return false;
        r.abort = true; r.stopped_by = str(by) || 'user';
        if (this.wake) this.wake();
        return true;
    }
    async action(act, input) {
        switch (act) {
            case 'atest_status': return Object.assign(this.status(), { candidates: this.candidates(false).params.length });
            case 'atest_cfg': this.saveCfg(input); return this.status();
            case 'atest_start': { const o = Object.assign({}, input); if (o.only && typeof o.only === 'string') { try { o.only = JSON.parse(o.only); } catch (e) { o.only = null; } } this.saveCfg(Object.assign(this.cfg(), input.delay !== undefined ? input : {})); return Object.assign(this.start(o), { msg: '\uE06B Test-Bank gestartet.' }); }
            case 'atest_stop': this.stop('user'); return Object.assign(this.status(), { msg: 'Test-Bank gestoppt.' });
        }
        throw new UserError('Unbekannte Aktion.');
    }
}
const truthy = v => v === true || v === '1' || v === 'true' || v === 1;

class ExprRec {
    constructor(app, opts = {}) {
        this.app = app; this.sleep = opts.sleep || sleepReal;
        this.rec = null; this.playing = null; this.tap = null;
    }
    get osc() { return this.app.game.osc; }
    all() { try { return JSON.parse(this.app.db.setting('expr_presets', '{}')) || {}; } catch (e) { return {}; } }
    saveAll(a) { this.app.db.setSetting('expr_presets', JSON.stringify(a)); }
    cur() { return this.app.params.current().id; }
    /** Parameter, die sich für Ausdrücke eignen (steuerbar, nicht VRChat-eigen, nie 18+) */
    candidates() {
        const l = this.app.params.list();
        const ps = l.params.filter(p => p.input && !p.builtin && !BUILTIN.has(p.name) && !H.isNsfw(p.name) && ['bool', 'int', 'float'].includes(p.type));
        return { avatar: l.avatar, params: ps.map(p => ({ name: p.name, type: p.type, value: p.value, suggest: EXPR_RE.test(p.name) || !!p.fav })) };
    }
    list() {
        const id = this.cur(), a = this.all()[id] || [];
        return { avatar: id ? { id } : null, presets: a.map(p => ({ id: p.id, name: p.name, n: p.params.length, dur: p.dur, frames: p.frames.length, loop: !!p.loop, at: p.at })),
            recording: this.rec ? { name: this.rec.name, sec: Math.round((Date.now() - this.rec.start) / 1000), max: this.rec.max, n: this.rec.frames.length } : null,
            playing: this.playing ? { id: this.playing.id, name: this.playing.name, loop: this.playing.loop } : null };
    }
    pick(names) {
        const ok = new Map(this.candidates().params.map(p => [p.name, p]));
        const out = [...new Set((Array.isArray(names) ? names : []).map(str))].filter(n => ok.has(n)).slice(0, 64);
        if (!out.length) throw new UserError('Bitte mindestens einen Ausdrucks-Parameter wählen.');
        return out.map(n => ok.get(n));
    }
    /** Momentaufnahme: aktuelle Werte der gewählten Parameter */
    snapshot(name, names) {
        const ps = this.pick(names).filter(p => p.value !== null && p.value !== undefined);
        if (!ps.length) throw new UserError('Für die gewählten Parameter sind noch keine Werte bekannt – Avatar einmal neu laden.');
        return this.store(name, ps.map(p => p.name), ps.map(p => [0, p.name, p.value, p.type]), 0);
    }
    store(name, params, frames, dur) {
        const nm = cut(str(name).trim(), 40);
        if (!nm) throw new UserError('Bitte einen Namen angeben.');
        const id = this.cur();
        if (!id) throw new UserError('Kein getragener Avatar erkannt.');
        const a = this.all(), l = a[id] = a[id] || [];
        const old = l.find(p => p.name.toLowerCase() === nm.toLowerCase());
        const rec = { id: old ? old.id : newId(), name: nm, params, frames, dur: Math.round(dur / 100) / 10, loop: false, at: Date.now() };
        if (old) Object.assign(old, rec); else { if (l.length >= 30) throw new UserError('Höchstens 30 Ausdrücke pro Avatar.'); l.push(rec); }
        this.saveAll(a);
        return Object.assign(this.list(), { msg: '\uE06E „' + nm + '“ gespeichert (' + params.length + ' Parameter' + (dur ? ', ' + rec.dur + ' s' : '') + ').' });
    }
    recStart(name, names, seconds) {
        if (this.rec) throw new UserError('Aufnahme läuft schon.');
        const ps = this.pick(names), max = Math.max(1, Math.min(60, int(seconds) || 5));
        const set = new Set(ps.map(p => p.name)), start = Date.now(), frames = [];
        for (const p of ps) if (p.value !== null && p.value !== undefined) frames.push([0, p.name, p.value, p.type]);
        const o = this.osc; o.taps = o.taps || new Set();
        const tap = (addr, args) => {
            if (!addr.startsWith('/avatar/parameters/') || !args.length) return;
            const k = addr.slice(19);
            if (!set.has(k) || (typeof args[0] !== 'boolean' && typeof args[0] !== 'number')) return;
            const v = args[0]; frames.push([Date.now() - start, k, v, ps.find(p => p.name === k).type]);
        };
        o.taps.add(tap); this.tap = tap;
        const t = setTimeout(() => { this.recStop(name).catch(() => {}); }, max * 1000); if (t.unref) t.unref();
        this.rec = { name: str(name), start, max, frames, params: [...set], timer: t };
        return this.list();
    }
    async recStop(nameIn) {
        const r = this.rec;
        if (!r) throw new UserError('Es läuft keine Aufnahme.');
        this.rec = null; clearTimeout(r.timer);
        if (this.tap) { this.osc.taps.delete(this.tap); this.tap = null; }
        if (!r.frames.length) throw new UserError('Nichts aufgenommen – es kamen keine Werte der gewählten Parameter.');
        return this.store(str(nameIn) || r.name, r.params, r.frames, Date.now() - r.start);
    }
    find(ref) {
        const l = this.all()[this.cur()] || [], q = str(ref).trim().toLowerCase();
        return l.find(p => p.id === str(ref)) || l.find(p => p.name.toLowerCase() === q) || null;
    }
    /** Abspielen: einmal oder in Schleife (Pause zwischen den Durchläufen), Tempo 0,25–4 */
    async play(ref, opt = {}) {
        const p = this.find(ref);
        if (!p) throw new UserError('Ausdruck „' + str(ref) + '“ gibt es für diesen Avatar nicht.');
        if (this.app.nsfw && this.app.nsfw.panicActive && this.app.nsfw.panicActive() && p.params.some(k => H.isNsfw(k))) throw new UserError('Panik aktiv.');
        this.stopPlay();
        const speed = Math.max(0.25, Math.min(4, Number(opt.speed) || 1)), loop = truthy(opt.loop) || (opt.loop === undefined && !!p.loop), gap = Math.max(0, Math.min(60, Number(opt.gap) || 0)) * 1000;
        const pl = this.playing = { id: p.id, name: p.name, loop, stop: false, timers: new Set() };
        const frames = p.frames.filter(f => !H.isNsfw(f[1]) && !BUILTIN.has(f[1]));
        const wait = ms => new Promise(res => { const t = setTimeout(() => { pl.timers.delete(t); res(); }, ms); pl.timers.add(t); pl.wake = res; });
        const run = async () => {
            do {
                let last = 0;
                for (const [t, k, v, ty] of frames) {
                    if (pl.stop) return;
                    const d = t / speed - last; if (d > 0) await wait(d); last = t / speed;
                    if (pl.stop) return;
                    this.osc.sendParam(k, ty === 'float' ? Number(v) : v, ty).catch(() => {});
                }
                if (!loop || pl.stop) break;
                await wait(Math.max(200, gap));
            } while (loop && !pl.stop);
        };
        const done = run().finally(() => { if (this.playing === pl) this.playing = null; });
        done.catch(() => {});
        return { ok: true, done, msg: '\uE06E „' + p.name + '“ ' + (loop ? 'läuft in Schleife.' : 'abgespielt.') };
    }
    stopPlay() {
        const p = this.playing; if (!p) return false;
        p.stop = true; for (const t of p.timers) clearTimeout(t); p.timers.clear(); if (p.wake) p.wake(); this.playing = null; return true;
    }
    stopAll() { this.stopPlay(); if (this.rec) { clearTimeout(this.rec.timer); if (this.tap) { this.osc.taps.delete(this.tap); this.tap = null; } this.rec = null; } }
    remove(id) {
        const a = this.all(), c = this.cur(); a[c] = (a[c] || []).filter(x => x.id !== str(id)); if (!a[c].length) delete a[c];
        this.saveAll(a); return Object.assign(this.list(), { msg: 'Ausdruck gelöscht.' });
    }
    rename(id, name) {
        const a = this.all(), p = (a[this.cur()] || []).find(x => x.id === str(id));
        if (!p) throw new UserError('Ausdruck nicht gefunden.');
        p.name = cut(str(name).trim(), 40) || p.name; this.saveAll(a); return this.list();
    }
    setLoop(id, on) {
        const a = this.all(), p = (a[this.cur()] || []).find(x => x.id === str(id));
        if (!p) throw new UserError('Ausdruck nicht gefunden.');
        p.loop = truthy(on); this.saveAll(a); return this.list();
    }
    quick(id, label) {
        const p = this.find(id);
        if (!p) throw new UserError('Ausdruck nicht gefunden.');
        this.app.game.presetSave(label || p.name, 'expr', { name: p.name });
        return { presets: this.app.game.presets(), msg: 'Schnellknopf angelegt.' };
    }
    async action(act, input) {
        const names = () => { try { return Array.isArray(input.params) ? input.params : JSON.parse(str(input.params) || '[]'); } catch (e) { return []; } };
        switch (act) {
            case 'expr_list': return Object.assign(this.list(), { candidates: this.candidates().params });
            case 'expr_snapshot': return this.snapshot(input.name, names());
            case 'expr_rec_start': return Object.assign(this.recStart(input.name, names(), input.seconds), { msg: '\uE037 Aufnahme läuft …' });
            case 'expr_rec_stop': return await this.recStop(input.name);
            case 'expr_play': { const r = await this.play(input.id || input.name, input); return Object.assign(this.list(), { msg: r.msg }); }
            case 'expr_stop': this.stopPlay(); return Object.assign(this.list(), { msg: 'Gestoppt.' });
            case 'expr_delete': return this.remove(input.id);
            case 'expr_rename': return this.rename(input.id, input.name);
            case 'expr_loop': return this.setLoop(input.id, input.on);
            case 'expr_quick': return this.quick(input.id, input.label);
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { AvatarTest, ExprRec };

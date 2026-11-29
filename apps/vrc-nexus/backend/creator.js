'use strict';
/*
 * 9.3: Creator-Studio (eigene Umsetzung) – Avatar-Parameter, Expressions-Menü und OSC-Funktionen planen und live testen.
 *  - Plan:      Parameter-Satz (Name, Typ bool/int/float, synchron/lokal, Standardwert, gespeichert) + Menübaum
 *               (Untermenüs, Schalter, Knöpfe, Radial, Zwei-/Vier-Achsen, höchstens 8 Einträge je Menü, Symbol-Platzhalter).
 *  - Prüfung:   Sync-Budget (VRChat: 256 Bit; bool 1 Bit, int/float 8 Bit), Namensregeln, Doppelte, VRChat-eigene Namen,
 *               Wertebereiche, Menü-Grenzen, Verweise auf unbekannte Parameter.
 *  - Live-Test: sendet Werte über die vorhandene OSC-Verbindung (game.osc.sendParam), liest über OSC/OSCQuery zurück
 *               (Rücklesen der Test-Bank, avatartest.read) und vergleicht den Plan mit den Parametern des getragenen Avatars
 *               (avatarparams.list). Gesperrt bei Panik/Privat-Modus; 18+-Parameter nur mit Freischaltung; VRChat-eigene nie.
 *  - Austausch: Plan als JSON (Export/Import, Rundreise verlustfrei) und als Unity-Schnipsel „ghostnode-unity-plan“ v1
 *               (Feldnamen wie VRCExpressionParameters / VRCExpressionsMenu im VRChat-SDK).
 * Die Prüf-Logik sind reine Funktionen (unten exportiert, in tests/creator.test.js getestet).
 */
const { str, cut, UserError } = require('./util');
const H = require('./haptics');
const { BUILTIN } = require('./avatarparams');

const BUDGET = 256;            // VRChat: Bit für synchrone Parameter je Avatar
const MENU_MAX = 8;            // VRChat: Einträge je Expressions-Menü
const MAX_DEPTH = 6;           // Verschachtelung (Schutz gegen unsinnige Dateien)
const MAX_PARAMS = 512, MAX_CONTROLS = 32, MAX_PLANS = 30, MAX_JSON = 512 * 1024;
const TYPES = ['bool', 'int', 'float'];
const CTRL = ['toggle', 'button', 'submenu', 'radial', 'twoaxis', 'fouraxis'];
const SUBS = { radial: 1, twoaxis: 2, fouraxis: 4 };   // Anzahl Unter-Parameter je Puppet
const UNITY_CTRL = { toggle: 'Toggle', button: 'Button', submenu: 'SubMenu', radial: 'RadialPuppet', twoaxis: 'TwoAxisPuppet', fouraxis: 'FourAxisPuppet' };
const UNITY_TYPE = { bool: 'Bool', int: 'Int', float: 'Float' };
const FORMAT = 'nexus-creator-plan', UNITY_FORMAT = 'ghostnode-unity-plan';
const BAD_CHARS = /[\s#*,?[\]{}"\\\u0000-\u001f]/;   // in OSC-Adressen nicht erlaubt bzw. von VRChat nicht nutzbar

const cost = t => (t === 'bool' ? 1 : 8);
const yes = v => v === true || v === 1 || v === '1' || v === 'true';
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const newId = () => 'cp' + require('crypto').randomBytes(5).toString('hex');
const clampDef = (t, v) => t === 'bool' ? (yes(v) || num(v) >= 0.5 ? 1 : 0) : t === 'int' ? Math.round(num(v)) : Math.round(num(v) * 1000) / 1000;

function normParam(p) {
    p = p && typeof p === 'object' ? p : {};
    const type = TYPES.includes(str(p.type).toLowerCase()) ? str(p.type).toLowerCase() : 'bool';
    return { name: cut(str(p.name), 128), type, synced: p.synced === undefined ? true : yes(p.synced), def: clampDef(type, p.def === undefined ? p.defaultValue : p.def), saved: yes(p.saved) };
}
function normControl(c, depth) {
    c = c && typeof c === 'object' ? c : {};
    const type = CTRL.includes(str(c.type).toLowerCase()) ? str(c.type).toLowerCase() : 'toggle';
    const o = { name: cut(str(c.name), 64), type, icon: cut(str(c.icon), 8) };
    if (type === 'toggle' || type === 'button') { o.param = cut(str(c.param), 128); o.value = Math.round(num(c.value, 1) * 1000) / 1000; }
    if (SUBS[type]) { const l = Array.isArray(c.params) ? c.params : []; o.params = []; for (let i = 0; i < SUBS[type]; i++) o.params.push(cut(str(l[i]), 128)); }
    if (type === 'submenu') o.menu = depth < MAX_DEPTH ? normMenu(c.menu, depth + 1) : [];
    return o;
}
function normMenu(m, depth = 0) { return (Array.isArray(m) ? m : []).slice(0, MAX_CONTROLS).map(c => normControl(c, depth)); }
/** Plan säubern (fremde Felder weg, Typen/Grenzen fest) – Eingaben aus Import und Fenster laufen hier durch */
function normPlan(raw) {
    const p = raw && typeof raw === 'object' ? raw : {};
    return { format: FORMAT, v: 1, id: /^cp[0-9a-f]{10}$/.test(str(p.id)) ? str(p.id) : '', name: cut(str(p.name).trim(), 60) || 'Neuer Plan',
        avatar: /^avtr_[0-9a-f-]{36}$/i.test(str(p.avatar)) ? str(p.avatar) : '', updated: Math.max(0, Math.floor(num(p.updated))),
        params: (Array.isArray(p.params) ? p.params : []).slice(0, MAX_PARAMS).map(normParam), menu: normMenu(p.menu) };
}

/** Sync-Budget: nur synchrone Parameter zählen (bool 1 Bit, int/float 8 Bit). Leere Namen und Doppelte zählen einmal. */
function budget(plan) {
    const seen = new Set(), r = { used: 0, limit: BUDGET, free: BUDGET, over: false, synced: 0, local: 0, bits: { bool: 0, int: 0, float: 0 } };
    for (const p of plan.params) {
        if (!p.name || seen.has(p.name)) continue;
        seen.add(p.name);
        if (!p.synced) { r.local++; continue; }
        r.synced++; r.bits[p.type] += cost(p.type); r.used += cost(p.type);
    }
    r.free = BUDGET - r.used; r.over = r.used > BUDGET;
    return r;
}

/** Durch den Menübaum gehen: f(control, path, depth, menu) */
function walk(menu, f, path = [], depth = 0) {
    menu.forEach((c, i) => { const p = path.concat(i); f(c, p, depth, menu); if (c.type === 'submenu') walk(c.menu || [], f, p, depth + 1); });
}
function menuStats(plan) {
    let controls = 0, menus = 1, depth = 0;
    walk(plan.menu, (c, p, d) => { controls++; if (c.type === 'submenu') menus++; depth = Math.max(depth, d + (c.type === 'submenu' ? 1 : 0)); });
    return { controls, menus, depth };
}

/** Prüfen → [{ level: 'error'|'warn'|'info', code, name, path, n }] (Texte baut das Fenster aus code, damit sie übersetzbar bleiben) */
function validate(plan, opts = {}) {
    const out = [], add = (level, code, extra) => out.push(Object.assign({ level, code, name: '', path: '', n: 0 }, extra || {}));
    const byName = new Map(), lower = new Map();
    plan.params.forEach((p, i) => {
        const n = p.name;
        if (!n.trim()) { add('error', 'name_empty', { n: i + 1 }); return; }
        if (n !== n.trim()) add('error', 'name_space', { name: n });
        else if (BAD_CHARS.test(n)) add('error', 'name_chars', { name: n });
        if (/^\/|\/$|\/\//.test(n)) add('error', 'name_slash', { name: n });
        if (BUILTIN.has(n)) add('error', 'name_builtin', { name: n });
        if (Array.from(n).length > 64) add('warn', 'name_long', { name: n });
        if (/[^\x20-\x7e]/.test(n)) add('warn', 'name_ascii', { name: n });
        if (byName.has(n)) add('error', 'name_dup', { name: n });
        else if (lower.has(n.toLowerCase())) add('warn', 'name_case', { name: n });
        byName.set(n, p); lower.set(n.toLowerCase(), p);
        if (p.type === 'int' && (p.def < 0 || p.def > 255)) add('error', 'def_int', { name: n });
        if (p.type === 'float' && (p.def < -1 || p.def > 1)) add('error', 'def_float', { name: n });
        if (H.isNsfw(n) && !opts.adultOk) add('warn', 'adult_locked', { name: n });
    });
    const b = budget(plan);
    if (b.over) add('error', 'budget_over', { n: b.used });
    else if (b.used > BUDGET * 0.9) add('warn', 'budget_near', { n: b.used });
    // Menü
    const used = new Set();
    if (plan.menu.length > MENU_MAX) add('error', 'menu_full', { path: '', n: plan.menu.length });
    walk(plan.menu, (c, path, depth) => {
        const at = path.join('/'), label = c.name || '';
        if (!c.name.trim()) add('warn', 'ctrl_noname', { path: at });
        const ref = (pn, want) => {
            if (!pn) return;
            used.add(pn);
            const p = byName.get(pn);
            if (!p) { add('error', 'ctrl_unknown', { path: at, name: pn }); return; }
            if (want && p.type !== want) add('error', 'ctrl_type_' + want, { path: at, name: pn });
        };
        if (c.type === 'toggle' || c.type === 'button') {
            if (!c.param) add('error', 'ctrl_noparam', { path: at, name: label });
            ref(c.param);
            const p = byName.get(c.param);
            if (p && p.type === 'int' && (c.value < 0 || c.value > 255 || c.value !== Math.round(c.value))) add('error', 'ctrl_value_int', { path: at, name: label });
            if (p && p.type === 'float' && (c.value < -1 || c.value > 1)) add('error', 'ctrl_value_float', { path: at, name: label });
            if (c.type === 'button' && p && p.saved) add('info', 'button_saved', { path: at, name: c.param });
        }
        if (SUBS[c.type]) {
            if (!c.params.some(Boolean)) add('error', 'ctrl_noparam', { path: at, name: label });
            c.params.forEach(pn => ref(pn, 'float'));
        }
        if (c.type === 'submenu') {
            if (!c.menu.length) add('warn', 'menu_empty', { path: at, name: label });
            if (c.menu.length > MENU_MAX) add('error', 'menu_full', { path: at, name: label, n: c.menu.length });
            if (depth + 1 >= MAX_DEPTH) add('warn', 'menu_deep', { path: at, name: label });
        }
    });
    for (const p of plan.params) if (p.name && !used.has(p.name)) add('info', 'param_unused', { name: p.name });
    return out;
}

/** Plan gegen die Parameter des getragenen Avatars (avatarparams.list().params) – VRChat-eigene bleiben außen vor */
function diff(plan, actual) {
    const act = new Map();
    for (const a of actual || []) if (a && a.name && !a.builtin && !BUILTIN.has(a.name)) act.set(a.name, a);
    const r = { match: [], missing: [], extra: [], type: [] };
    const seen = new Set();
    for (const p of plan.params) {
        if (!p.name || seen.has(p.name)) continue;
        seen.add(p.name);
        const a = act.get(p.name);
        if (!a) r.missing.push({ name: p.name, type: p.type });
        else if (a.type !== p.type) r.type.push({ name: p.name, plan: p.type, avatar: a.type, value: a.value === undefined ? null : a.value });
        else r.match.push({ name: p.name, type: p.type, value: a.value === undefined ? null : a.value });
    }
    for (const [n, a] of act) if (!seen.has(n)) r.extra.push({ name: n, type: a.type, value: a.value === undefined ? null : a.value });
    r.ok = !r.missing.length && !r.extra.length && !r.type.length;
    return r;
}

/** Plan aus dem getragenen Avatar (Synchron/Standard/Gespeichert kennt OSC nicht – Annahme: synchron, 0, nicht gespeichert) */
function fromAvatar(list, adultOk) {
    const params = (list.params || []).filter(p => p.input !== false && !p.builtin && !BUILTIN.has(p.name) && (adultOk || !H.isNsfw(p.name)))
        .map(p => normParam({ name: p.name, type: p.type, synced: true, def: 0 }));
    return normPlan({ name: (list.avatar && list.avatar.name) || 'Avatar', avatar: list.current || '', params });
}

function exportJson(plan) { const p = normPlan(plan); return JSON.stringify(p, null, 2); }
function importJson(text) {
    const s = str(text).replace(/^﻿/, '').trim();
    if (!s) throw new UserError('Kein Inhalt zum Importieren.');
    if (s.length > MAX_JSON) throw new UserError('Die Datei ist zu groß.');
    let j;
    try { j = JSON.parse(s); } catch (e) { throw new UserError('Das ist kein gültiges JSON.'); }
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new UserError('Unbekanntes Format.');
    if (j.format === UNITY_FORMAT) return fromUnity(j);
    if (j.format !== FORMAT) throw new UserError('Unbekanntes Format – erwartet wird ein Creator-Studio-Plan.');
    if (Number(j.v) > 1) throw new UserError('Dieser Plan stammt aus einer neueren Version.');
    return normPlan(Object.assign({}, j, { id: '' }));
}

/** Unity-Schnipsel (Format „ghostnode-unity-plan“ v1, Feldnamen wie im VRChat-SDK). 18+-Parameter nur mit Freischaltung. */
function unitySnippet(plan, opts = {}) {
    const skip = new Set(), seen = new Set(), parameters = [];
    for (const p of plan.params) {
        if (!p.name || seen.has(p.name)) continue;
        seen.add(p.name);
        if (H.isNsfw(p.name) && !opts.adultOk) { skip.add(p.name); continue; }
        parameters.push({ name: p.name, valueType: UNITY_TYPE[p.type], defaultValue: p.def, saved: p.saved, networkSynced: p.synced });
    }
    const ctrl = c => {
        const o = { name: c.name, type: UNITY_CTRL[c.type], icon: c.icon || '' };
        if (c.type === 'toggle' || c.type === 'button') { o.parameter = skip.has(c.param) ? '' : c.param; o.value = c.value; }
        if (SUBS[c.type]) o.subParameters = c.params.map(x => (skip.has(x) ? '' : x));
        if (c.type === 'submenu') o.subMenu = { name: c.name, controls: c.menu.map(ctrl) };
        return o;
    };
    const b = budget(Object.assign({}, plan, { params: plan.params.filter(p => !skip.has(p.name)) }));
    return { format: UNITY_FORMAT, v: 1, generator: 'VRC Nexus Creator-Studio', name: plan.name, parameters, menu: { name: plan.name, controls: plan.menu.map(ctrl) },
        budget: { used: b.used, limit: BUDGET }, skipped: [...skip] };
}
/** Rückweg (ein Unity-Schnipsel lässt sich wieder als Plan öffnen) */
function fromUnity(j) {
    const rev = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
    const RT = rev(UNITY_TYPE), RC = rev(UNITY_CTRL);
    const ctrl = c => ({ name: c.name, type: RC[c.type] || 'toggle', icon: c.icon, param: c.parameter, value: c.value, params: c.subParameters, menu: c.subMenu ? (c.subMenu.controls || []).map(ctrl) : [] });
    return normPlan({ name: j.name, params: (Array.isArray(j.parameters) ? j.parameters : []).map(p => ({ name: p.name, type: RT[p.valueType] || 'bool', def: p.defaultValue, saved: p.saved, synced: p.networkSynced })),
        menu: ((j.menu && j.menu.controls) || []).map(ctrl) });
}

const same = (a, b) => (typeof a === 'boolean' || typeof b === 'boolean') ? yes(a) === yes(b) : Math.abs(Number(a) - Number(b)) < 0.02;
const sleepReal = ms => new Promise(r => setTimeout(r, ms));

class CreatorStudio {
    constructor(app, opts = {}) { this.app = app; this.sleep = opts.sleep || sleepReal; this.readDelay = 350; }
    get osc() { return this.app.game.osc; }
    adultOk() { try { return !!this.app.nsfwVisible && this.app.nsfwVisible(); } catch (e) { return false; } }
    blocked() { try { return !!(this.app.nsfw && this.app.nsfw.panicActive()); } catch (e) { return false; } }
    all() { try { const l = JSON.parse(this.app.db.setting('creator_plans', '[]')); return Array.isArray(l) ? l.map(normPlan) : []; } catch (e) { return []; } }
    saveAll(l) { this.app.db.setSetting('creator_plans', JSON.stringify(l)); }
    list() { return this.all().map(p => ({ id: p.id, name: p.name, updated: p.updated, params: p.params.length, controls: menuStats(p).controls })).sort((a, b) => b.updated - a.updated); }
    get(id) { const p = this.all().find(x => x.id === str(id)); if (!p) throw new UserError('Diesen Plan gibt es nicht mehr.'); return p; }
    save(raw) {
        const p = normPlan(raw), l = this.all();
        const i = p.id ? l.findIndex(x => x.id === p.id) : -1;
        if (i < 0) { if (l.length >= MAX_PLANS) throw new UserError('Höchstens ' + MAX_PLANS + ' Pläne – lösche zuerst einen alten.'); p.id = newId(); }
        p.updated = Math.floor(Date.now() / 1000);
        if (i < 0) l.push(p); else l[i] = p;
        if (JSON.stringify(l).length > MAX_JSON * 4) throw new UserError('Zu viele Daten – Plan kürzen.');
        this.saveAll(l);
        return p;
    }
    remove(id) { const l = this.all(), n = l.length, r = l.filter(x => x.id !== str(id)); if (r.length === n) throw new UserError('Diesen Plan gibt es nicht mehr.'); this.saveAll(r); }
    check(plan) {
        const ok = this.adultOk();
        return { budget: budget(plan), issues: validate(plan, { adultOk: ok }), stats: menuStats(plan), adult_ok: ok, limits: { budget: BUDGET, menu: MENU_MAX } };
    }
    parsePlan(input) {
        let raw = input.plan;
        if (typeof raw === 'string') { if (raw.length > MAX_JSON) throw new UserError('Der Plan ist zu groß.'); try { raw = JSON.parse(raw); } catch (e) { throw new UserError('Der Plan ist beschädigt.'); } }
        return normPlan(raw);
    }
    /** Live-Stand: getragener Avatar, Verbindung, Vergleich Plan ↔ Avatar */
    async live(plan) {
        const oq = this.app.oq;
        if (oq && oq.vrchat && typeof oq.refreshParams === 'function') { try { await oq.refreshParams(); } catch (e) { /* alter Stand reicht */ } }
        let l = { avatar: null, current: '', params: [], osc_active: false, live: false };
        try { l = this.app.params.list(); } catch (e) { /* ohne VRChat-Ordner */ }
        const visible = (l.params || []).filter(p => this.adultOk() || !H.isNsfw(p.name));
        return { avatar: l.avatar, osc: !!this.osc.active, oscquery: !!(oq && oq.vrchat), live: !!l.live, file: !!l.file, blocked: this.blocked(), mobile: !!this.app.mobile,
            diff: diff(plan, visible) };
    }
    guard(name) {
        if (this.app.mobile) throw new UserError('Der Live-Test geht nur in der Windows-App mit VRChat.');
        if (this.blocked()) throw new UserError('Gesperrt: Panik oder Privat-Modus – erst nach der Entwarnung wieder senden.');
        if (!name) throw new UserError('Kein Parameter gewählt.');
        if (BUILTIN.has(name)) throw new UserError('VRChat-eigene Parameter werden nicht gesendet.');
        if (H.isNsfw(name) && !this.adultOk()) throw new UserError('18+-Parameter nur mit Freischaltung.');
        if (!this.osc.active && !(this.app.oq && this.app.oq.vrchat)) throw new UserError('Von VRChat kommt kein OSC an – in VRChat OSC einschalten.');
    }
    /** Wert senden und zurücklesen (über die Test-Bank: OSC zuerst, sonst OSCQuery) */
    async send(name, type, value) {
        this.guard(name);
        const v = type === 'bool' ? yes(value) || num(value) >= 0.5 : type === 'int' ? Math.max(0, Math.min(255, Math.round(num(value)))) : Math.max(-1, Math.min(1, num(value)));
        await Promise.resolve(this.osc.sendParam(name, v, type)).catch(() => {});
        await this.sleep(this.readDelay);
        const back = this.app.avatartest ? await this.app.avatartest.read(name) : undefined;
        return { name, type, sent: v, back: back === undefined ? null : back, ok: back === undefined ? null : same(back, v) };
    }
    /** Menü-Eintrag „drücken“ wie im Spiel: Schalter wechselt, Knopf federt zurück, Puppets nehmen die Werte x/y/… */
    async press(plan, pathStr, input) {
        const path = str(pathStr).split('/').filter(x => x !== '').map(Number);
        let menu = plan.menu, c = null;
        for (const i of path) { c = menu[i]; if (!c) break; menu = c.menu || []; }
        if (!c) throw new UserError('Diesen Menü-Eintrag gibt es nicht.');
        const typeOf = n => { const p = plan.params.find(x => x.name === n); if (!p) throw new UserError('„' + n + '“ steht nicht im Plan.'); return p.type; };
        const zero = t => (t === 'bool' ? false : 0);
        if (c.type === 'submenu') throw new UserError('Ein Untermenü sendet nichts – öffne es und teste die Einträge darin.');
        if (c.type === 'toggle' || c.type === 'button') {
            const t = typeOf(c.param), on = t === 'bool' ? true : c.value;
            this.guard(c.param);
            if (c.type === 'button') {
                const r = await this.send(c.param, t, on);
                await this.sleep(Math.max(0, 500 - this.readDelay));
                await Promise.resolve(this.osc.sendParam(c.param, zero(t), t)).catch(() => {});
                return Object.assign(r, { reset: true });
            }
            const cur = this.app.avatartest ? await this.app.avatartest.read(c.param) : undefined;
            return this.send(c.param, t, cur !== undefined && same(cur, on) ? zero(t) : on);
        }
        const vals = Array.isArray(input.values) ? input.values : str(input.values).split(',');
        const out = [];
        for (let i = 0; i < c.params.length; i++) {
            const n = c.params[i]; if (!n) continue;
            const lo = c.type === 'twoaxis' ? -1 : 0;
            out.push(await this.send(n, typeOf(n), Math.max(lo, Math.min(1, num(vals[i])))));
        }
        return { name: c.name, results: out, ok: out.every(r => r.ok !== false) };
    }
    async action(act, input) {
        switch (act) {
            case 'cs_list': return { plans: this.list(), adult_ok: this.adultOk(), limits: { budget: BUDGET, menu: MENU_MAX, plans: MAX_PLANS } };
            case 'cs_get': { const p = this.get(input.id); return { plan: p, check: this.check(p) }; }
            case 'cs_check': { const p = this.parsePlan(input); return this.check(p); }
            case 'cs_save': { const p = this.save(this.parsePlan(input)); return { plan: p, plans: this.list(), check: this.check(p), msg: 'Plan gespeichert.' }; }
            case 'cs_delete': this.remove(input.id); return { plans: this.list(), msg: 'Plan gelöscht.' };
            case 'cs_from_avatar': {
                let l; try { l = this.app.params.list(); } catch (e) { l = null; }
                if (!l || !l.current) throw new UserError('Kein getragener Avatar erkannt.');
                const p = fromAvatar(l, this.adultOk());
                if (!p.params.length) throw new UserError('Für diesen Avatar sind keine eigenen Parameter bekannt.');
                return { plan: p, check: this.check(p), msg: 'Parameter vom Avatar übernommen – Synchron, Standardwert und Gespeichert bitte prüfen.' };
            }
            case 'cs_import': { const p = importJson(input.json); return { plan: p, check: this.check(p), msg: 'Plan importiert – zum Behalten speichern.' }; }
            case 'cs_export': { const p = this.parsePlan(input); return { json: exportJson(p), unity: JSON.stringify(unitySnippet(p, { adultOk: this.adultOk() }), null, 2), name: p.name }; }
            case 'cs_live': return this.live(this.parsePlan(input));
            case 'cs_send': {
                const p = this.parsePlan(input), n = str(input.name), pp = p.params.find(x => x.name === n);
                if (!pp) throw new UserError('„' + n + '“ steht nicht im Plan.');
                return this.send(n, pp.type, input.value);
            }
            case 'cs_press': return this.press(this.parsePlan(input), input.path, input);
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { CreatorStudio, normPlan, budget, validate, diff, fromAvatar, exportJson, importJson, unitySnippet, fromUnity, menuStats, BUDGET, MENU_MAX, FORMAT, UNITY_FORMAT };

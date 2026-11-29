'use strict';
/*
 * 9.4 Smarte Vorschläge (lokal) – einfache, erklärbare Regeln aus dem EIGENEN Verlauf auf diesem Gerät (kein Modell, keine Cloud):
 *   - Status: Welcher Status passte bisher zu dieser Tageszeit (Wochentag/Wochenende, ±1 h) bzw. zu dieser Welt? Erst ab 3 Beobachtungen
 *     und einer klaren Mehrheit (≥ 60 %), nur wenn er vom aktuellen Status abweicht.
 *   - Welten: Welten, in denen du am häufigsten mit deinen meistgetroffenen Freunden warst, die du aber seit einer Woche nicht besucht hast.
 *   - Freunde: Freunde, die du oft getroffen hast (≥ 3×), aber seit über 30 Tagen nicht mehr.
 * Jeder Vorschlag trägt ein „Warum?“ in Klartext, lässt sich 30 Tage ausblenden oder je Art abschalten (Einstellungen → Sozial).
 * Nie 18+: Welten mit 18+-Kennzeichen fallen raus, keine Daten aus dem 18+-Bereich. Eigene Umsetzung.
 */
const { str, int, now, UserError } = require('./util');
const { visitsFrom, adultText } = require('./timeline');
const UID = 1;

const STATUS = { 'join me': 'Komm vorbei (Join Me)', active: 'Online', 'ask me': 'Frag mich (Ask Me)', busy: 'Beschäftigt' };
const LOG_MAX = 400, SNOOZE = 30 * 86400, DAY = 86400;
const KINDS = ['status', 'world', 'friend'];
const weekend = d => d.getDay() === 0 || d.getDay() === 6;
const hourDist = (a, b) => { const x = Math.abs(a - b) % 24; return Math.min(x, 24 - x); };
const ago = (t, s) => Math.max(0, Math.round((t - s) / DAY));
const fmtDay = s => { const d = new Date(s * 1000); return d.getDate() + '.' + (d.getMonth() + 1) + '.' + d.getFullYear(); };
const names = l => (l.length <= 2 ? l.join(' und ') : l.slice(0, 2).join(', ') + ' und ' + (l.length - 2) + ' weiteren');

/**
 * Status-Vorschlag aus dem Status-Verlauf. log: [{ t, s, w }], ctx: { now (s), cur (aktueller Status), world }
 * → null oder { status, why, n, of }
 */
function statusSuggestion(log, ctx = {}) {
    const t = ctx.now || now(), d = new Date(t * 1000), h = d.getHours(), we = weekend(d), cur = str(ctx.cur);
    const recent = (log || []).filter(x => x && STATUS[x.s] && t - x.t < 60 * DAY && t - x.t >= 0);
    const vote = (list) => {
        const c = new Map();
        for (const x of list) c.set(x.s, (c.get(x.s) || 0) + 1);
        let best = null;
        for (const [s, n] of c) if (!best || n > best.n) best = { s, n };
        return best && list.length >= 3 && best.n / list.length >= 0.6 ? { status: best.s, n: best.n, of: list.length } : null;
    };
    if (ctx.world) {
        const inWorld = recent.filter(x => x.w && x.w === ctx.world);
        const v = vote(inWorld);
        if (v && v.status !== cur) return Object.assign(v, { why: 'In dieser Welt hattest du ' + v.n + ' von ' + v.of + ' Mal „' + STATUS[v.status] + '“.' });
    }
    const slot = recent.filter(x => { const e = new Date(x.t * 1000); return weekend(e) === we && hourDist(e.getHours(), h) <= 1; });
    const v = vote(slot);
    if (v && v.status !== cur) {
        const from = (h + 23) % 24, to = (h + 2) % 24;
        return Object.assign(v, { why: (we ? 'Am Wochenende' : 'An Wochentagen') + ' zwischen ' + from + ' und ' + to + ' Uhr hattest du ' + v.n + ' von ' + v.of + ' Mal „' + STATUS[v.status] + '“.' });
    }
    return null;
}

/** Freunde nach Treffen (aus Weltbesuchen): Map(id → { id, name, meets, last }) */
function meetStats(visits) {
    const m = new Map();
    for (const v of visits) for (const f of v.friends) {
        const x = m.get(f.id) || { id: f.id, name: f.name, meets: 0, last: 0 };
        x.meets++; x.last = Math.max(x.last, v.start); x.name = f.name || x.name; m.set(f.id, x);
    }
    return m;
}

/** Welt-Vorschläge: Welten, in denen du oft mit deinen Top-Freunden warst, aber seit ≥ 7 Tagen nicht. → [{ wid, name, n, with, last, why }] */
function worldSuggestions(visits, ctx = {}) {
    const t = ctx.now || now();
    const top = [...meetStats(visits).values()].filter(x => x.meets >= 3).sort((a, b) => b.meets - a.meets).slice(0, 8);
    if (!top.length) return [];
    const topIds = new Set(top.map(x => x.id));
    const w = new Map();
    for (const v of visits) {
        const k = v.world_id || v.world_name;
        if (!k || adultText(v.world_name)) continue;
        const x = w.get(k) || { wid: v.world_id, name: v.world_name, n: 0, with: new Map(), last: 0 };
        x.last = Math.max(x.last, v.start);
        const hit = v.friends.filter(f => topIds.has(f.id));
        if (hit.length) { x.n++; hit.forEach(f => x.with.set(f.id, f.name)); }
        w.set(k, x);
    }
    return [...w.values()].filter(x => x.n >= 2 && t - x.last >= 7 * DAY && /^wrld_/.test(x.wid))
        .sort((a, b) => b.n - a.n || b.last - a.last).slice(0, ctx.limit || 3)
        .map(x => { const who = [...x.with.values()]; return { wid: x.wid, name: x.name, n: x.n, with: who, last: x.last,
            why: 'Hier warst du ' + x.n + '× mit ' + names(who) + ' – zuletzt vor ' + ago(t, x.last) + ' Tagen.' }; });
}

/** Freunde, die du lange nicht getroffen hast (≥ 3 Treffen, letztes > 30 Tage her). → [{ id, name, meets, last, online, why }] */
function friendSuggestions(visits, ctx = {}) {
    const t = ctx.now || now(), friends = ctx.friends || new Map(), online = ctx.online || new Set();
    return [...meetStats(visits).values()].filter(x => x.meets >= 3 && t - x.last > 30 * DAY && friends.has(x.id))
        .sort((a, b) => (online.has(b.id) - online.has(a.id)) || b.meets - a.meets || a.last - b.last).slice(0, ctx.limit || 3)
        .map(x => ({ id: x.id, name: friends.get(x.id) || x.name, meets: x.meets, last: x.last, online: online.has(x.id),
            why: 'Ihr habt euch ' + x.meets + '× getroffen, zuletzt am ' + fmtDay(x.last) + ' (vor ' + ago(t, x.last) + ' Tagen)' + (online.has(x.id) ? ' – gerade online.' : '.') }));
}

class Smart {
    constructor(app) { this.app = app; }
    get db() { return this.app.db; }
    get s() { return this.app.settings; }
    json(k, d) { try { const v = JSON.parse(this.db.setting(k, '')); return v == null ? d : v; } catch (e) { return d; } }
    cfg() { const g = k => this.s.get(k) !== false; return { on: g('smart.on'), status: g('smart.status'), world: g('smart.worlds'), friend: g('smart.friends') }; }
    log() { const l = this.json('smart_status_log', []); return Array.isArray(l) ? l : []; }
    world() { try { return str(this.app.game && this.app.game.state && this.app.game.state.worldId); } catch (e) { return ''; } }
    /** eigenen Status merken (beim Ändern über die App und beim Öffnen der Vorschläge); höchstens alle 30 min derselbe */
    noteStatus(status, t = now(), world) {
        if (!STATUS[status]) return;
        const l = this.log(), last = l[l.length - 1], w = world === undefined ? this.world() : str(world);
        if (last && last.s === status && last.w === w && t - last.t < 1800) return;
        l.push({ t, s: status, w });
        this.db.setSetting('smart_status_log', JSON.stringify(l.slice(-LOG_MAX)));
    }
    curStatus() { try { const a = this.app.vrc.account(); return a && a.me ? str(a.me.status) : ''; } catch (e) { return ''; } }
    dismissed(t = now()) { const d = this.json('smart_dismissed', {}); return d && typeof d === 'object' && !Array.isArray(d) ? Object.fromEntries(Object.entries(d).filter(([, u]) => int(u) > t)) : {}; }
    list(t = now()) {
        const c = this.cfg();
        if (!c.on) return { on: false, cfg: c, items: [] };
        const cur = this.curStatus();
        if (cur && c.status) this.noteStatus(cur, t);
        const friends = new Map(), online = new Set();
        try { for (const r of this.db.prepare('SELECT vrc_id, display_name, state FROM friends WHERE user_id = ?').all(UID)) { friends.set(r.vrc_id, r.display_name); if (r.state === 'online') online.add(r.vrc_id); } } catch (e) { /* egal */ }
        const me = new Set();
        try { const n = this.app.game.state.displayName; if (n) me.add(str(n)); } catch (e) { /* egal */ }
        const rows = this.db.prepare("SELECT ts, kind, world_id, world_name, player_id, player_name FROM game_log WHERE user_id = ? AND ts >= ? AND kind IN ('world_join','world_leave','vrc_quit','vrc_start','player_join') ORDER BY ts, id").all(UID, t - 365 * DAY);
        const visits = visitsFrom(rows, { friends, me, now: t });
        const items = [];
        if (c.status) { const s = statusSuggestion(this.log(), { now: t, cur, world: this.world() }); if (s) items.push({ id: 'status:' + s.status, kind: 'status', title: 'Status auf „' + STATUS[s.status] + '“ setzen?', why: s.why, act: { t: 'status', status: s.status } }); }
        if (c.world) for (const w of worldSuggestions(visits, { now: t })) items.push({ id: 'world:' + w.wid, kind: 'world', title: 'Mal wieder: ' + w.name, why: w.why, act: { t: 'world', id: w.wid } });
        if (c.friend) for (const f of friendSuggestions(visits, { now: t, friends, online })) items.push({ id: 'friend:' + f.id, kind: 'friend', title: 'Lange nicht gesehen: ' + f.name, why: f.why, act: { t: 'user', id: f.id } });
        const dis = this.dismissed(t);
        return { on: true, cfg: c, items: items.filter(x => !dis[x.id]), hidden: Object.keys(dis).length };
    }
    dismiss(id, t = now()) {
        id = str(id);
        if (!/^(status|world|friend):[\w -]{1,80}$/.test(id)) throw new UserError('Unbekannter Vorschlag.');
        const d = this.dismissed(t); d[id] = t + SNOOZE;
        this.db.setSetting('smart_dismissed', JSON.stringify(d));
        return this.list(t);
    }
    off(kind) {
        const key = { all: 'smart.on', status: 'smart.status', world: 'smart.worlds', friend: 'smart.friends' }[str(kind)];
        if (!key) throw new UserError('Unbekannte Art.');
        this.s.save({ [key]: false });
        return Object.assign(this.list(), { msg: 'Ausgeschaltet – wieder an unter Einstellungen → Sozial → Smarte Vorschläge.' });
    }
    async action(act, input) {
        switch (act) {
            case 'smart_list': return this.list();
            case 'smart_dismiss': return this.dismiss(input.id);
            case 'smart_off': return this.off(input.kind);
            case 'smart_reset': this.db.setSetting('smart_dismissed', '{}'); return this.list();
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Smart, statusSuggestion, worldSuggestions, friendSuggestions, meetStats, STATUS, KINDS };

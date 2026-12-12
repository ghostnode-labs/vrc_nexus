'use strict';
/*
 * 9.9 Erinnerungen & Treffen – alles LOKAL aus Spiel-Log, Zeitleiste und Bilder-Ordner auf diesem Gerät (keine Cloud, keine Netzwerk-Aufrufe):
 *   - „Heute vor einem Jahr“: Welten, Freunde, Fotos, neue Freunde und Tagebuch von diesem Kalendertag in früheren Jahren (Karte auf der
 *     Startseite, abschaltbar: Einstellungen → Sozial → memories.on).
 *   - Treffen-Zeitachse: wer, wo, wie lange – je Person die Zeitabschnitte gemeinsam in einer Instanz (player_join/-leave im Spiel-Log),
 *     Ansicht je Tag oder Woche, Personen filterbar. Nichts verlässt das Gerät.
 *   - Treffpunkt-Vorschläge: Welten, in denen deine Freunde gern sind – gewichtet nach gemeinsamer Zeit und Zahl der Freunde (90 Tage),
 *     jeder Vorschlag mit „Warum?“, 30 Tage ausblendbar, abschaltbar (memories.points) – wie die Smarten Vorschläge aus 9.4.
 * Nie 18+: Welten/Einträge mit 18+-Kennzeichen fallen raus (adultText aus timeline.js). Privat-Modus/Panik: keine Foto-Namen/-Vorschauen,
 * keine Tagebuch-Texte (wie in der Zeitleiste). Eigene Umsetzung.
 */
const { str, int, now, UserError } = require('./util');
const { collect, adultText } = require('./timeline');
const UID = 1;
const DAY = 86400, CAP = 12 * 3600, SNOOZE = 30 * DAY;
const pad = n => String(n).padStart(2, '0');
const dayKey = s => { const d = new Date(s * 1000); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const midnight = (y, m, d) => Math.floor(new Date(y, m, d).getTime() / 1000);
const names = l => (l.length <= 2 ? l.join(' und ') : l.slice(0, 2).join(', ') + ' und ' + (l.length - 2) + ' weiteren');
const hours = s => { const h = s / 3600; return h >= 10 ? Math.round(h) + ' Std.' : h >= 1 ? (Math.round(h * 10) / 10).toString().replace('.', ',') + ' Std.' : Math.max(1, Math.round(s / 60)) + ' Min.'; };

/** Anfang (lokale Mitternacht) des Tages „YYYY-MM-DD“ bzw. von heute */
function dayStart(day, t = now()) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(day));
    if (m) return midnight(+m[1], +m[2] - 1, +m[3]);
    const d = new Date(t * 1000); return midnight(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Gemeinsame Zeit je Person aus dem Spiel-Log (sortiert nach ts): [{ key, id, name, s, e, world, wid }]
 * Offene Abschnitte enden beim Weltwechsel, Verlassen/Beenden oder spätestens nach 12 h bzw. „jetzt“. 18+-Welten fallen raus.
 */
function segmentsFrom(rows, ctx = {}) {
    const me = ctx.me || new Set(), t0 = ctx.now || now();
    const out = [], open = new Map();
    let world = '', wid = '';
    const close = (k, ts) => { const o = open.get(k); if (!o) return; open.delete(k); const e = Math.max(o.s, Math.min(ts, o.s + CAP)); if (e > o.s && !adultText(o.world)) out.push(Object.assign(o, { e })); };
    const closeAll = ts => { for (const k of [...open.keys()]) close(k, ts); };
    for (const r of rows) {
        switch (r.kind) {
            case 'world_join': closeAll(r.ts); world = str(r.world_name) || str(r.world_id); wid = str(r.world_id); break;
            case 'world_leave': case 'vrc_quit': case 'vrc_start': closeAll(r.ts); world = ''; wid = ''; break;
            case 'player_join': {
                const name = str(r.player_name);
                if (!world || !name || me.has(name)) break;
                const k = str(r.player_id) || 'n:' + name;
                if (!open.has(k)) open.set(k, { key: k, id: str(r.player_id), name, s: r.ts, e: 0, world, wid });
                break;
            }
            case 'player_leave': close(str(r.player_id) || 'n:' + str(r.player_name), r.ts); break;
        }
    }
    closeAll(t0);
    return out;
}

/** Treffen-Zeitachse im Zeitraum [from, to): Personen mit ihren Abschnitten (abgeschnitten auf den Zeitraum), sortiert nach gemeinsamer Zeit */
function meetline(rows, ctx = {}) {
    const from = int(ctx.from), to = int(ctx.to), friends = ctx.friends || new Map(), only = ctx.only && ctx.only.size ? ctx.only : null;
    const per = new Map();
    for (const g of segmentsFrom(rows, ctx)) {
        const s = Math.max(from, g.s), e = Math.min(to, g.e);
        if (e <= s) continue;
        const friend = !!(g.id && friends.has(g.id));
        if (!ctx.all && !friend) continue;
        if (only && !only.has(g.key)) continue;
        const p = per.get(g.key) || { key: g.key, id: g.id, name: friend ? friends.get(g.id) || g.name : g.name, friend, total: 0, segs: [] };
        p.segs.push({ s, e, world: g.world, wid: g.wid }); p.total += e - s; per.set(g.key, p);
    }
    const persons = [...per.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, ctx.limit || 60);
    for (const p of persons) p.segs.sort((a, b) => a.s - b.s);
    return persons;
}

/** Treffpunkt-Vorschläge: Welten mit viel gemeinsamer Zeit mit Freunden (≥ 2 Treffen oder ≥ 2 Freunde). → [{ wid, name, secs, friends:[…], n, last, why }] */
function meetpoints(rows, ctx = {}) {
    const friends = ctx.friends || new Map(), t = ctx.now || now();
    const w = new Map();
    for (const g of segmentsFrom(rows, ctx)) {
        if (!g.id || !friends.has(g.id) || !/^wrld_/.test(g.wid)) continue;
        const x = w.get(g.wid) || { wid: g.wid, name: g.world, secs: 0, who: new Map(), n: 0, last: 0 };
        const d = g.e - g.s; x.secs += d; x.n++; x.last = Math.max(x.last, g.s);
        x.who.set(g.id, (x.who.get(g.id) || 0) + d); w.set(g.wid, x);
    }
    return [...w.values()].filter(x => x.secs >= 15 * 60 && (x.n >= 2 || x.who.size >= 2))
        .map(x => Object.assign(x, { score: x.secs / 3600 * (1 + 0.5 * (x.who.size - 1)) }))
        .sort((a, b) => b.score - a.score || b.last - a.last).slice(0, ctx.limit || 5)
        .map(x => {
            const top = [...x.who.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => friends.get(id) || id);
            return { wid: x.wid, name: x.name, secs: x.secs, friends: top.slice(0, 8), n: x.who.size, last: x.last,
                why: 'Hier warst du in den letzten 90 Tagen ' + hours(x.secs) + ' mit ' + names(top) + ' – zuletzt vor ' + Math.max(0, Math.round((t - x.last) / DAY)) + ' Tagen.' };
        });
}

class Memories {
    constructor(app) { this.app = app; }
    get db() { return this.app.db; }
    get tl() { return this.app.timeline; }
    cfg() { const g = k => !this.app.settings || this.app.settings.get(k) !== false; return { on: g('memories.on'), points: g('memories.points') }; }
    json(k, d) { try { const v = JSON.parse(this.db.setting(k, '')); return v == null ? d : v; } catch (e) { return d; } }
    rows(from, to) {
        return this.db.prepare("SELECT ts, kind, world_id, world_name, player_id, player_name FROM game_log WHERE user_id = ? AND ts >= ? AND ts < ? AND kind IN ('world_join','world_leave','vrc_quit','vrc_start','player_join','player_leave') ORDER BY ts, id")
            .all(UID, from - CAP, to);
    }
    /** „Heute vor N Jahren“ (1–10): je Jahr mit Einträgen eine Zusammenfassung */
    today(input = {}, t = now()) {
        const c = this.cfg();
        if (!c.on) return { on: false, years: [] };
        const d = new Date((dayStart(input.day, t) + 43200) * 1000), priv = this.tl.priv(), base = this.tl.photoBase();
        const files = input.files === '0' ? [] : this.tl.files(base);
        const friends = this.tl.friends(), me = this.tl.me();
        const years = [];
        for (let n = 1; n <= 10; n++) {
            const y = d.getFullYear() - n;
            if (new Date(y, d.getMonth(), d.getDate()).getMonth() !== d.getMonth()) continue;   // 29. Februar
            const from = midnight(y, d.getMonth(), d.getDate()), to = midnight(y, d.getMonth(), d.getDate() + 1);
            const r = collect(this.db, { from, to, friends, me, photoBase: base, files, priv, highlights: false, now: t });
            const it = r.items.filter(x => ['meet', 'visit', 'photo', 'friend', 'diary', 'event'].includes(x.k));
            if (!it.length) continue;
            const worlds = it.filter(x => x.k === 'meet' || x.k === 'visit').sort((a, b) => a.ts - b.ts)
                .map(x => ({ name: x.title, wid: x.wid || '', from: x.ts, secs: Math.max(0, int(x.end) - x.ts), friends: (x.friends || []).map(f => ({ id: f.id, name: f.name })).slice(0, 12) }));
            const fr = new Map(); for (const w of worlds) for (const f of w.friends) fr.set(f.id, f.name);
            years.push({ ago: n, day: dayKey(from), worlds: worlds.slice(0, 12), friends: [...fr].map(([id, name]) => ({ id, name })).slice(0, 20),
                photos: it.filter(x => x.k === 'photo').sort((a, b) => a.ts - b.ts).slice(0, 12).map(x => ({ title: x.title, rel: x.rel || '', world: x.world || '', ts: x.ts })),
                photo_count: it.filter(x => x.k === 'photo').length, new_friends: it.filter(x => x.k === 'friend').map(x => ({ id: x.uid, name: x.title })).slice(0, 10),
                diary: it.filter(x => x.k === 'diary').map(x => ({ title: x.title, mood: x.mood, star: x.star }))[0] || null, playtime: worlds.reduce((s, w) => s + w.secs, 0) });
        }
        return { on: true, day: dayKey(dayStart(input.day, t)), priv, years };
    }
    /** Treffen-Zeitachse je Tag oder Woche (Woche beginnt Montag) */
    meet(input = {}, t = now()) {
        const span = str(input.span) === 'week' ? 'week' : 'day';
        let from = dayStart(input.day, t);
        if (span === 'week') { const wd = (new Date(from * 1000).getDay() + 6) % 7; const d = new Date(from * 1000); from = midnight(d.getFullYear(), d.getMonth(), d.getDate() - wd); }
        const d0 = new Date(from * 1000), to = midnight(d0.getFullYear(), d0.getMonth(), d0.getDate() + (span === 'week' ? 7 : 1));
        const only = new Set(str(input.persons).split(',').map(x => x.trim()).filter(Boolean).slice(0, 50));
        const persons = meetline(this.rows(from, to), { from, to, friends: this.tl.friends(), me: this.tl.me(), now: Math.min(t, to), only, all: str(input.all) === '1' });
        const prev = midnight(d0.getFullYear(), d0.getMonth(), d0.getDate() - (span === 'week' ? 7 : 1));
        return { span, from, to, day: dayKey(from), prev: dayKey(prev), next: to <= t ? dayKey(to) : '', persons, total: persons.reduce((s, p) => s + p.total, 0) };
    }
    dismissed(t = now()) { const d = this.json('mem_points_dismissed', {}); return d && typeof d === 'object' && !Array.isArray(d) ? Object.fromEntries(Object.entries(d).filter(([, u]) => int(u) > t)) : {}; }
    points(t = now()) {
        const c = this.cfg();
        if (!c.points) return { on: false, items: [] };
        const dis = this.dismissed(t);
        const items = meetpoints(this.rows(t - 90 * DAY, t + 1), { friends: this.tl.friends(), me: this.tl.me(), now: t, limit: 8 }).filter(x => !dis[x.wid]).slice(0, 5);
        return { on: true, items, hidden: Object.keys(dis).length };
    }
    /** Startseite (alle 10 s abgefragt): Erinnerungen + Treffpunkte, 10 Minuten zwischengespeichert (der Bilder-Ordner wird nicht jedes Mal gelesen) */
    homeCard(t = now()) {
        const key = JSON.stringify(this.cfg()) + dayKey(t) + (this.tl.priv() ? 'p' : '');
        if (this.cache && this.cache.key === key && t - this.cache.at < 600) return this.cache.d;
        const d = { today: this.today({}, t), points: this.points(t) };
        this.cache = { key, at: t, d };
        return d;
    }
    async action(act, input = {}) {
        switch (act) {
            case 'mem_today': return this.today(input);
            case 'mem_meet': return this.meet(input);
            case 'mem_points': return this.points();
            case 'mem_points_dismiss': {
                const wid = str(input.wid);
                if (!/^wrld_[0-9a-f-]{36}$/.test(wid)) throw new UserError('Unbekannte Welt.');
                const d = this.dismissed(); d[wid] = now() + SNOOZE; this.db.setSetting('mem_points_dismissed', JSON.stringify(d)); this.cache = null;
                return Object.assign(this.points(), { msg: 'Für 30 Tage ausgeblendet.' });
            }
            case 'mem_points_reset': this.db.setSetting('mem_points_dismissed', '{}'); this.cache = null; return this.points();
            case 'mem_off': {
                const key = { today: 'memories.on', points: 'memories.points' }[str(input.kind)];
                if (!key) throw new UserError('Unbekannte Art.');
                this.app.settings.save({ [key]: false }); this.cache = null;
                return { ok: true, msg: 'Ausgeschaltet – wieder an unter Einstellungen → Sozial → Erinnerungen & Treffen.' };
            }
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Memories, segmentsFrom, meetline, meetpoints, dayStart };

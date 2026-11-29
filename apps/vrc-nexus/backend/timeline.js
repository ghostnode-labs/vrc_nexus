'use strict';
/*
 * 9.4 Zeitleiste über alles – ein Strom aus den LOKALEN Daten: Weltbesuche (mit welchen Freunden), Fotos (Spiel-Log + Dateien im
 * VRChat-Bilder-Ordner, nur Name/Zeit), Chat-Verlauf (nur „N Nachrichten mit X“ je Tag – nie Nachrichtentext; nur was die App ohnehin
 * schon entschlüsselt auf diesem Gerät hält), Gruppen-Events aus dem Kalender, Welt-Planer, neue Freunde, Tagebuch und Jahres-Highlights.
 * Eigene Umsetzung (kein fremder Code). Nie 18+: keine Tabellen aus dem 18+-Bereich, Events/Welten mit 18+-Kennzeichen fallen raus.
 * Privat-Modus/Panik: keine Chat-Einträge, keine Foto-Dateinamen/-Vorschauen, keine Tagebuch-Texte.
 * Nichts verlässt den PC, keine Netzwerk-Aufrufe.
 */
const path = require('path');
const fs = require('fs');
const { str, int, cut, now, UserError } = require('./util');
const { isAdult } = require('./nsfwcol');
const { aggregate } = require('./year');
const UID = 1;

const KINDS = ['meet', 'visit', 'photo', 'chat', 'event', 'plan', 'friend', 'diary', 'highlight'];
const MAX_ITEMS = 30000;
const OPEN_MAX = 12 * 3600;      // Besuch ohne Ende (Absturz) höchstens so lang
const ADULT_RE = /(?:18\s*\+|🔞|\bnsfw\b|\berp\b|\blewd\b|\bhentai\b|\bporn|\bxxx\b|adults?\s+only)/i;
/** 18+-Kennzeichen in einem Namen/Titel (Welten, Events, Pläne) – solche Einträge kommen nie in die Zeitleiste */
const adultText = s => ADULT_RE.test(str(s));
const pad = n => String(n).padStart(2, '0');
const dayKey = sec => { const d = new Date(sec * 1000); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const noonOf = day => { const [y, m, d] = String(day).split('-').map(Number); return Math.floor(new Date(y, m - 1, d, 12).getTime() / 1000); };

/**
 * Weltbesuche aus dem Spiel-Log (sortiert nach ts). → [{ start, end, world_id, world_name, friends:[{id,name}], others, photos:[…] }]
 * ctx.friends: Map(usr_… → Name), ctx.me: Set(eigene Anzeigenamen), ctx.now
 */
function visitsFrom(rows, ctx = {}) {
    const friends = ctx.friends || new Map(), me = ctx.me || new Set(), t0 = ctx.now || now();
    const out = [];
    let cur = null;
    const close = ts => {
        if (!cur) return;
        cur.end = Math.max(cur.start, Math.min(ts, cur.start + OPEN_MAX));
        out.push(cur); cur = null;
    };
    for (const r of rows) {
        switch (r.kind) {
            case 'world_join': close(r.ts); cur = { start: r.ts, end: 0, world_id: str(r.world_id), world_name: str(r.world_name) || str(r.world_id), friends: new Map(), others: new Set(), photos: [] }; break;
            case 'world_leave': case 'vrc_quit': case 'vrc_start': close(r.ts); break;
            case 'player_join': {
                if (!cur || !r.player_name || me.has(r.player_name)) break;
                if (r.player_id && friends.has(r.player_id)) cur.friends.set(r.player_id, friends.get(r.player_id) || r.player_name);
                else cur.others.add(r.player_id || 'n:' + r.player_name);
                break;
            }
            case 'screenshot': if (cur) cur.photos.push(r.ts); break;
        }
    }
    if (cur) close(Math.min(t0, cur.start + OPEN_MAX));
    return out.map(v => Object.assign(v, { friends: [...v.friends].map(([id, name]) => ({ id, name })), others: v.others.size, photos: v.photos.length }));
}

/** Foto-Datei relativ zum Bilder-Ordner (nur dann gibt es eine Vorschau) */
function relOf(base, file) {
    if (!base || !file) return '';
    const f = path.resolve(str(file));
    return f.startsWith(base + path.sep) && /\.(png|jpe?g)$/i.test(f) ? path.relative(base, f).split(path.sep).join('/') : '';   // immer „/“ (Windows liefert „\\“)
}

/**
 * Alle Einträge im Zeitraum [from, to). Reine Funktion auf der Datenbank + Kontext (testbar mit Fixtures).
 * ctx: { from, to, friends: Map, me: Set, photoBase, files: [{ f, ts }], chats: [{ conv, name, group, msgs:[ms…] }], priv, now }
 */
function collect(db, ctx = {}) {
    const from = int(ctx.from), to = int(ctx.to) || now() + 366 * 86400, priv = !!ctx.priv;
    const items = [];
    const push = it => { if (items.length < MAX_ITEMS) items.push(it); };

    // ---------- Weltbesuche & Treffen (Spiel-Log) ----------
    const rows = db.prepare("SELECT ts, kind, world_id, world_name, player_id, player_name, detail FROM game_log WHERE user_id = ? AND ts >= ? AND ts < ? AND kind IN ('world_join','world_leave','vrc_quit','vrc_start','player_join','screenshot') ORDER BY ts, id")
        .all(UID, from - 86400, to);
    const adultWorlds = new Set();
    for (const v of visitsFrom(rows, ctx)) {
        if (v.start < from || v.start >= to) continue;
        if (adultText(v.world_name)) { adultWorlds.add(v.world_id || v.world_name); continue; }
        push({ k: v.friends.length ? 'meet' : 'visit', ts: v.start, end: v.end, title: v.world_name || 'Unbekannte Welt', wid: v.world_id,
            friends: v.friends.slice(0, 40), others: v.others, photos: v.photos });
    }

    // ---------- Fotos (Spiel-Log: mit Welt; dazu Dateien aus dem Bilder-Ordner, die das Log nicht kennt) ----------
    const base = ctx.photoBase ? path.resolve(ctx.photoBase) : '';
    const known = new Set();
    let world = '', wid = '';
    for (const r of rows) {
        if (r.kind === 'world_join') { world = str(r.world_name); wid = str(r.world_id); continue; }
        if (r.kind === 'world_leave' || r.kind === 'vrc_quit') { world = ''; wid = ''; continue; }
        if (r.kind !== 'screenshot' || r.ts < from || r.ts >= to) continue;
        const name = path.basename(str(r.detail).replace(/\\/g, '/'));
        known.add(name.toLowerCase());
        if (adultWorlds.has(wid || world) || adultText(world)) continue;
        push({ k: 'photo', ts: r.ts, title: priv ? 'Foto' : name || 'Foto', world: world, wid, rel: priv ? '' : relOf(base, r.detail) });
    }
    for (const x of ctx.files || []) {
        if (x.ts < from || x.ts >= to) continue;
        const name = path.basename(x.f);
        if (known.has(name.toLowerCase())) continue;
        push({ k: 'photo', ts: x.ts, title: priv ? 'Foto' : name, world: '', wid: '', rel: priv ? '' : relOf(base, x.f), file: true });
    }

    // ---------- Chat-Verlauf: nur Anzahl je Unterhaltung und Tag, nie Text; im Privat-Modus gar nicht ----------
    if (!priv) {
        for (const c of ctx.chats || []) {
            const byDay = new Map();
            for (const ms of c.msgs || []) {
                const s = Math.floor(ms / 1000);
                if (s < from || s >= to) continue;
                const k = dayKey(s), x = byDay.get(k);
                if (x) { x.n++; x.ts = Math.min(x.ts, s); } else byDay.set(k, { n: 1, ts: s });
            }
            for (const x of byDay.values()) push({ k: 'chat', ts: x.ts, title: c.name || 'Unterhaltung', conv: c.conv, group: !!c.group, n: x.n });
        }
    }

    // ---------- Gruppen-Events (Kalender) ----------
    try {
        for (const e of db.prepare('SELECT id, group_name, title, starts, ends, category, tags, interested, following FROM vrc_events WHERE user_id = ? AND starts >= ? AND starts < ?').all(UID, from, to)) {
            const tags = str(e.tags).split(/[\s,]+/).filter(Boolean);
            if (isAdult(tags) || adultText(e.title) || adultText(e.group_name) || adultText(e.category)) continue;
            push({ k: 'event', ts: int(e.starts), end: int(e.ends), title: str(e.title) || 'Event', sub: str(e.group_name), id: str(e.id), mine: !!(int(e.interested) || int(e.following)) });
        }
    } catch (e) { /* ältere Datenbank */ }

    // ---------- Welt-Planer ----------
    try {
        for (const p of db.prepare('SELECT id, world_id, world_name, title, starts, minutes FROM world_plans WHERE starts >= ? AND starts < ?').all(from, to)) {
            if (adultText(p.title) || adultText(p.world_name)) continue;
            push({ k: 'plan', ts: int(p.starts), end: int(p.starts) + int(p.minutes) * 60, title: str(p.title) || str(p.world_name) || 'Treffen', sub: str(p.world_name), wid: str(p.world_id), id: int(p.id) });
        }
    } catch (e) { /* ohne Planer */ }

    // ---------- neue Freunde ----------
    try {
        for (const f of db.prepare("SELECT ts, vrc_id, display_name FROM feed WHERE user_id = ? AND type = 'friend_add' AND ts >= ? AND ts < ?").all(UID, from, to))
            push({ k: 'friend', ts: int(f.ts), title: str(f.display_name) || str(f.vrc_id), uid: str(f.vrc_id) });
    } catch (e) { /* ohne Verlauf */ }

    // ---------- Tagebuch (nur Tage mit Notiz, Stimmung oder Stern) ----------
    try {
        const a = dayKey(Math.max(0, from)), b = dayKey(Math.max(0, to - 1));
        for (const r of db.prepare("SELECT day, note, mood, star FROM diary WHERE user_id = ? AND day >= ? AND day <= ? AND (note <> '' OR mood <> '' OR star = 1)").all(UID, a, b)) {
            const note = str(r.note).replace(/\s+/g, ' ').trim();
            push({ k: 'diary', ts: noonOf(r.day), day: r.day, title: priv ? 'Tagebuch' : (note ? cut(note, 90) + (note.length > 90 ? '…' : '') : 'Tagebuch'), mood: str(r.mood), star: !!r.star });
        }
    } catch (e) { /* Tagebuch noch nie geöffnet */ }

    // ---------- Jahres-Highlights (aus derselben Auswertung wie „Mein VRChat-Jahr“) ----------
    const hStart = Math.max(from, int(ctx.first));
    if (ctx.highlights !== false && hStart > 0) {
        const y0 = new Date(hStart * 1000).getFullYear(), y1 = new Date(Math.min(to, now()) * 1000).getFullYear();
        for (let y = Math.max(2000, y0); y <= y1 && y - y0 < 30; y++) {
            let r;
            try { r = aggregate(db, y, { me: [...(ctx.me || [])], friends: new Set((ctx.friends || new Map()).keys()) }); } catch (e) { continue; }
            const ok = s => s >= from && s < to;
            if (r.longest_session && ok(r.longest_session.start) && !adultText(r.longest_session.world))
                push({ k: 'highlight', ts: r.longest_session.start, title: 'Längste Sitzung ' + y, sub: r.longest_session.world, seconds: r.longest_session.seconds, hl: 'longest' });
            if (r.busiest_days[0] && ok(noonOf(r.busiest_days[0].date)))
                push({ k: 'highlight', ts: noonOf(r.busiest_days[0].date), title: 'Meistgespielter Tag ' + y, seconds: r.busiest_days[0].seconds, hl: 'busiest' });
            if (r.streak.days > 1 && ok(noonOf(r.streak.to)))
                push({ k: 'highlight', ts: noonOf(r.streak.to), title: 'Längste Serie ' + y + ': ' + r.streak.days + ' Tage', sub: r.streak.from + ' – ' + r.streak.to, days: r.streak.days, hl: 'streak' });
        }
    }

    items.sort((a, b) => b.ts - a.ts || KINDS.indexOf(a.k) - KINDS.indexOf(b.k));
    const counts = Object.fromEntries(KINDS.map(k => [k, 0]));
    items.forEach((it, i) => { it.i = i; counts[it.k]++; });
    return { items, counts, truncated: items.length >= MAX_ITEMS };
}

class Timeline {
    constructor(app) { this.app = app; }
    get db() { return this.app.db; }
    priv() { const n = this.app.nsfw; try { return !!(n && (n.private || (n.panicActive && n.panicActive()))); } catch (e) { return true; } }
    friends() {
        const m = new Map();
        try { for (const r of this.db.prepare('SELECT vrc_id, display_name FROM friends WHERE user_id = ?').all(UID)) m.set(r.vrc_id, r.display_name); } catch (e) { /* egal */ }
        return m;
    }
    me() {
        const s = new Set();
        try { const n = this.app.game && this.app.game.state && this.app.game.state.displayName; if (n) s.add(str(n)); } catch (e) { /* egal */ }
        try { const a = this.app.vrc.account(); if (a && a.me && a.me.displayName) s.add(str(a.me.displayName)); } catch (e) { /* egal */ }
        return s;
    }
    photoBase() { try { return this.app.tools ? this.app.tools.photoDir() : ''; } catch (e) { return ''; } }
    /** Dateien im Bilder-Ordner (Name + Änderungszeit, bis 2 Ebenen tief, höchstens 20 000) – Inhalt wird nicht gelesen */
    files(base) {
        const out = [];
        if (!base) return out;
        const walk = (dir, depth) => {
            let ents = [];
            try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
            for (const e of ents) {
                if (out.length >= 20000) return;
                const f = path.join(dir, e.name);
                if (e.isDirectory() && !e.isSymbolicLink() && depth < 2) walk(f, depth + 1);
                else if (e.isFile() && /\.(png|jpe?g)$/i.test(e.name)) { try { out.push({ f, ts: Math.floor(fs.statSync(f).mtimeMs / 1000) }); } catch (x) { /* weg */ } }
            }
        };
        walk(base, 0);
        return out;
    }
    /** Chat: nur Zeitpunkte der Nachrichten (aus dem Speicher, den der Chat ohnehin nutzt) – kein Text, kein Abruf vom Server */
    chats() {
        const c = this.app.chat;
        if (!c) return [];
        let convs, names = {}, groups = {};
        try { convs = c.convs(); } catch (e) { return []; }   // kein Nexus-Konto → kein Chat
        try { names = c.names(); } catch (e) { /* egal */ }
        try { groups = c.groups(); } catch (e) { /* egal */ }
        return Object.entries(convs || {}).map(([conv, list]) => {
            const g = /^g:/.test(conv) ? groups[conv.slice(2)] : null;
            return { conv, group: !!g, name: g ? str(g.name) : str(names[conv]), msgs: (Array.isArray(list) ? list : []).filter(m => m && !m.sys && !m.deleted && m.at).map(m => Number(m.at)) };
        });
    }
    list(input = {}) {
        const days = int(input.days);
        const t = now();
        const first = (() => { try { return int(this.db.prepare('SELECT MIN(ts) FROM game_log WHERE user_id = ?').value(UID)); } catch (e) { return 0; } })();
        const from = days > 0 ? t - Math.min(days, 36500) * 86400 : 0;
        const to = t + 120 * 86400;   // geplante Treffen und Events der nächsten Monate
        const priv = this.priv();
        const base = this.photoBase();
        const r = collect(this.db, { from, to, first, friends: this.friends(), me: this.me(), photoBase: base, files: input.files === '0' ? [] : this.files(base), chats: priv ? [] : this.chats(), priv, now: t });
        return Object.assign(r, { from, to, now: t, first, priv, kinds: KINDS });
    }
    async action(act, input) {
        switch (act) {
            case 'tl_list': return this.list(input);
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { Timeline, collect, visitsFrom, adultText, KINDS };

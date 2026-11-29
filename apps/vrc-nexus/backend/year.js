'use strict';
/*
 * 9.4 „Mein VRChat-Jahr“ – Jahresrückblick nur aus den lokalen Daten (Spiel-Log `game_log`, Freundes-Verlauf `feed`, Freundesliste).
 * Eigene Auswertung (kein fremder Code): Besuche werden aus world_join / world_leave / vrc_quit gebildet, Zeiten auf lokale
 * Tage und Wochentag × Stunde verteilt, Sitzungen = zusammenhängende Besuche (Lücke ≤ 30 min, vrc_start/vrc_quit trennen).
 * Bewusst NUR diese Quellen: nichts aus dem 18+-Bereich, nichts vom Server, nichts verlässt den PC.
 */
const { int, now } = require('./util');
const UID = 1;
const KINDS = "'world_join','world_leave','vrc_quit','vrc_start','player_join','player_leave','avatar','screenshot'";
const GAP = 30 * 60;            // größere Lücke = neue Sitzung
const LOOK = 86400;             // Besuche, die über den Jahreswechsel laufen, brauchen Ereignisse davor/danach
const OPEN_MAX = 12 * 3600;     // Besuch ohne Ende (Absturz, Log abgeschnitten): höchstens so lange zählen
const VISIT_MAX = 24 * 3600;

const yearRange = y => [Math.floor(new Date(y, 0, 1).getTime() / 1000), Math.floor(new Date(y + 1, 0, 1).getTime() / 1000)];
const ymd = (y, idx) => { const d = new Date(y, 0, 1 + idx); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

/**
 * Wertet ein Jahr aus. ctx: { me: ['Anzeigename'], friends: Set<usr_…> }.
 * Liefert nur Zahlen/Namen aus den lokalen Tabellen.
 */
function aggregate(db, year, ctx = {}) {
    const [start, end] = yearRange(year);
    const days = Math.round((end - start) / 86400);
    const me = new Set((ctx.me || []).filter(Boolean));
    const friends = ctx.friends || new Set();
    const inYear = ts => ts >= start && ts < end;
    const clip = (a, b) => { const x = Math.max(a, start), y = Math.min(b, end); return y > x ? [x, y] : null; };

    const rows = db.prepare('SELECT ts, kind, world_id, world_name, player_id, player_name, detail FROM game_log WHERE user_id = ? AND ts >= ? AND ts < ? AND kind IN (' + KINDS + ') ORDER BY ts, id')
        .all(UID, start - LOOK, end + LOOK);

    const byDay = new Array(days).fill(0), heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
    const spread = (a, b) => {
        for (let t = a; t < b;) {
            const d = new Date(t * 1000);
            const next = Math.min(b, t + Math.max(1, 3600 - (d.getMinutes() * 60 + d.getSeconds())));
            const idx = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(year, 0, 1)) / 86400000);
            const len = next - t;
            if (idx >= 0 && idx < days) byDay[idx] += len;
            heat[(d.getDay() + 6) % 7][d.getHours()] += len;
            t = next;
        }
    };

    const visits = [], worlds = new Map(), people = new Map(), avatars = new Map();
    let cur = null, open = null, photos = 0, avatarChanges = 0, breakNext = false, lastEnd = 0;
    const person = (id, name) => {
        const k = id || 'n:' + name;
        let p = people.get(k);
        if (!p) { p = { id: id || '', name, seconds: 0, meets: 0, friend: !!id && friends.has(id) }; people.set(k, p); }
        return p;
    };
    const closePerson = (k, from, to) => { const c = clip(from, Math.min(to, from + VISIT_MAX)); if (c) person(k.id, k.name).seconds += c[1] - c[0]; };
    const closeVisit = (ts, forced) => {
        if (!cur) return;
        let e = ts;
        if (forced) e = Math.min(ts, cur.start + OPEN_MAX);
        e = Math.min(e, cur.start + VISIT_MAX);
        for (const k of open.values()) closePerson(k, k.from, e);
        const c = clip(cur.start, e);
        if (c) {
            spread(c[0], c[1]);
            visits.push({ start: cur.start, end: e, a: c[0], b: c[1], world_id: cur.world_id, name: cur.name, brk: cur.brk });
            lastEnd = e;
        }
        cur = null; open = null;
    };

    for (const r of rows) {
        const ts = r.ts, here = inYear(ts);
        switch (r.kind) {
            case 'vrc_start': closeVisit(ts); breakNext = true; break;
            case 'vrc_quit': case 'world_leave': closeVisit(ts); if (r.kind === 'vrc_quit') breakNext = true; break;
            case 'world_join': closeVisit(ts); cur = { start: ts, world_id: r.world_id, name: r.world_name || r.world_id, brk: breakNext || (lastEnd > 0 && ts - lastEnd > GAP) }; open = new Map(); breakNext = false; break;
            case 'player_join': {
                if (!cur || !r.player_name || me.has(r.player_name)) break;
                const k = r.player_id || 'n:' + r.player_name;
                open.set(k, { id: r.player_id, name: r.player_name, from: ts });
                if (here) person(r.player_id, r.player_name).meets++;
                break;
            }
            case 'player_leave': {
                if (!cur) break;
                const k = r.player_id || 'n:' + r.player_name, o = open.get(k);
                if (o) { closePerson(o, o.from, ts); open.delete(k); }
                break;
            }
            case 'screenshot': if (here) photos++; break;
            case 'avatar': if (here && r.detail) { avatarChanges++; avatars.set(r.detail, (avatars.get(r.detail) || 0) + 1); } break;
        }
    }
    if (cur) closeVisit(Math.min(now(), cur.start + OPEN_MAX), true);

    // Welten
    let visitCount = 0;
    for (const v of visits) {
        if (!inYear(v.start)) continue;
        visitCount++;
        const k = v.world_id || v.name;
        const w = worlds.get(k) || { id: v.world_id, name: v.name, seconds: 0, visits: 0 };
        w.seconds += v.b - v.a; w.visits++; worlds.set(k, w);
    }
    // Sitzungen
    const sessions = [];
    for (const v of visits) {
        const s = sessions[sessions.length - 1];
        if (s && !v.brk) { s.end = Math.max(s.end, v.end); s.seconds += v.b - v.a; }
        else sessions.push({ start: v.start, end: v.end, seconds: v.b - v.a, world: v.name });
    }
    const mine = sessions.filter(s => inYear(s.start));
    const playtime = byDay.reduce((a, b) => a + b, 0);

    // Serien (aufeinanderfolgende Tage mit mind. 1 min Spielzeit)
    let best = { days: 0, from: -1, to: -1 }, run = 0, activeDays = 0;
    for (let i = 0; i < days; i++) {
        if (byDay[i] >= 60) {
            activeDays++; run++;
            if (run > best.days) best = { days: run, from: i - run + 1, to: i };
        } else run = 0;
    }
    const byMonth = new Array(12).fill(0);
    byDay.forEach((s, i) => { byMonth[new Date(year, 0, 1 + i).getMonth()] += s; });
    const byWeekday = heat.map(r => r.reduce((a, b) => a + b, 0));
    const byHour = new Array(24).fill(0);
    heat.forEach(r => r.forEach((s, h) => { byHour[h] += s; }));
    const peak = (arr) => (playtime ? arr.indexOf(Math.max(...arr)) : -1);
    let peakCell = null;
    if (playtime) heat.forEach((r, d) => r.forEach((s, h) => { if (!peakCell || s > peakCell.seconds) peakCell = { weekday: d, hour: h, seconds: s }; }));

    const busiest = byDay.map((s, i) => ({ i, s })).filter(x => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, 5).map(x => ({ date: ymd(year, x.i), seconds: x.s }));
    const peopleAll = [...people.values()].filter(p => p.meets > 0 || p.seconds > 0);
    const byTime = (a, b) => b.seconds - a.seconds || b.meets - a.meets || a.name.localeCompare(b.name);
    const top = n => peopleAll.slice().sort(byTime).slice(0, n);

    let newFriends = [];
    try { newFriends = db.prepare("SELECT display_name AS name, vrc_id AS id, ts FROM feed WHERE user_id = ? AND ts >= ? AND ts < ? AND type = 'friend_add' ORDER BY ts").all(UID, start, end); } catch (e) { newFriends = []; }

    const longest = mine.slice().sort((a, b) => (b.end - b.start) - (a.end - a.start))[0] || null;
    const sess = s => (s ? { start: s.start, end: s.end, seconds: s.seconds, world: s.world } : null);
    return {
        year, days,
        totals: { playtime, sessions: mine.length, visits: visitCount, active_days: activeDays, worlds: worlds.size, people: peopleAll.filter(p => p.meets > 0).length, new_friends: newFriends.length, photos, avatar_changes: avatarChanges, avatars: avatars.size },
        top_worlds: [...worlds.values()].sort((a, b) => b.seconds - a.seconds || b.visits - a.visits).slice(0, 10),
        top_people: top(10),
        top_friends: peopleAll.filter(p => p.friend).sort(byTime).slice(0, 10),
        new_friends: newFriends.slice(0, 30).map(f => ({ id: f.id, name: f.name, ts: int(f.ts) })),
        avatars: [...avatars.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([name, n]) => ({ name, n })),
        by_month: byMonth, by_weekday: byWeekday, by_hour: byHour, heat, peak_weekday: peak(byWeekday), peak_hour: peak(byHour), peak_cell: peakCell,
        busiest_days: busiest,
        streak: best.days ? { days: best.days, from: ymd(year, best.from), to: ymd(year, best.to) } : { days: 0, from: '', to: '' },
        first_session: sess(mine[0]), last_session: sess(mine[mine.length - 1]),
        longest_session: longest ? { start: longest.start, end: longest.end, seconds: longest.end - longest.start, world: longest.world } : null,
    };
}

/** Jahre mit Daten (für die Jahresauswahl); ohne Daten das laufende Jahr */
function yearsWithData(db) {
    const r = db.prepare('SELECT MIN(ts) AS a, MAX(ts) AS b FROM game_log WHERE user_id = ?').get(UID);
    const cur = new Date().getFullYear();
    if (!r || !r.a) return [cur];
    const a = new Date(int(r.a) * 1000).getFullYear(), b = Math.max(cur, new Date(int(r.b) * 1000).getFullYear());
    const out = [];
    for (let y = b; y >= a && out.length < 30; y--) out.push(y);
    return out;
}

function yearReview(db, year, ctx = {}) {
    year = int(year) || new Date().getFullYear();
    if (year < 2000 || year > 2100) year = new Date().getFullYear();
    const r = aggregate(db, year, ctx);
    const p = aggregate(db, year - 1, ctx);
    r.prev = p.totals.playtime > 0 || p.totals.photos > 0 ? { year: year - 1, totals: p.totals } : null;
    r.empty = r.totals.playtime === 0 && r.totals.photos === 0 && r.totals.new_friends === 0;
    r.years = yearsWithData(db);
    return r;
}

module.exports = { yearReview, aggregate, yearsWithData };

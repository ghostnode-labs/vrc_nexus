'use strict';
/*
 * 9.3: Welt-Statistiken für eigene Welten + Welt-Planer (eigene Umsetzung).
 *  1) Statistik: solange die App läuft, wird alle 30 Minuten (frühestens 25 Minuten nach der letzten Messung) die Liste der
 *     eigenen Welten abgefragt (1 Anruf je 100 Welten, mit Pause) und je Welt eine Zeile geschrieben: Besuche, Favoriten, Spieler jetzt,
 *     Beliebtheit, Hitze. Daraus: Summen, Trend je Tag, Spitzenzeiten (Wochentag × Stunde aus den Spieler-Messwerten), Vergleich der Welten.
 *     Lokal in SQLite (Tabellen world_stats / world_stats_meta, werden beim Start angelegt); Messwerte älter als 400 Tage werden gelöscht.
 *  2) Planer: Treffen in eigenen Welten (Zeit, Instanz-Art, Region, Einladungsliste aus den Freunden, Erinnerung vorher).
 *     „Starten“ erstellt die Instanz und lädt die Liste ein; danach zeigt die Auswertung aus dem Spiel-Log, wer kam und wie lange.
 * Uhr, API-Aufruf und Pause sind einsetzbar (Tests ohne Netz).
 */
const U = require('./util');
const { str, int, cut, arr, UserError, VrcAuthError } = U;
const UID = 1;
const SAMPLE_EVERY_MS = 30 * 60e3, MIN_GAP_S = 25 * 60, FIRST_MS = 90e3, KEEP_DAYS = 400, REQ_GAP_MS = 1500, MAX_PAGES = 5;
const MAX_PLANS = 100, MAX_INVITES = 50;
const WID = /^wrld_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UIDRX = /^usr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCESS = ['public', 'friends+', 'friends', 'invite+', 'invite'];
const REGIONS = ['eu', 'us', 'use', 'jp'];
const isLoc = l => /^wrld_[0-9a-f-]{36}:[\w~()\-.:]+$/i.test(str(l));
const dayKey = t => { const d = new Date(t * 1000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
/** Montag = 0 … Sonntag = 6 */
const dow = t => (new Date(t * 1000).getDay() + 6) % 7;

class WorldStats {
    /** @param opts { now(): Sekunden, call(method, path, query, body): Promise, sleep(ms), later(fn, ms), unlater(h) } – alles optional */
    constructor(app, opts = {}) {
        this.app = app;
        this.clock = opts.now || U.now;
        this.sleep = opts.sleep || U.sleep;
        this.later = opts.later || ((fn, ms) => { const h = setInterval(fn, ms); if (h.unref) h.unref(); return h; });
        this.unlater = opts.unlater || (h => clearInterval(h));
        this.callApi = opts.call || ((m, p, q, b) => { const acc = this.app.vrc.account(); if (!acc) throw new VrcAuthError('Kein VRChat-Konto verbunden.'); return this.app.vrc.call(acc, m, p, q || {}, b || null); });
        this.timers = []; this.busy = false; this.first = null;
    }
    get db() { return this.app.db; }

    // ---------- Messen ----------
    /** Eigene Welten abfragen und eine Messzeile je Welt schreiben. force = Knopf „Jetzt messen“ (trotzdem höchstens alle 5 Minuten). */
    async sample(force = false) {
        if (this.busy) return { skipped: 'busy', count: 0 };
        const t = this.clock(), last = int(this.db.setting('ws_last', '0'));
        if (t - last < (force ? 300 : MIN_GAP_S)) return { skipped: 'recent', count: 0, last };
        this.busy = true;
        try {
            let all = [];
            for (let page = 0; page < MAX_PAGES; page++) {
                const list = arr(await this.callApi('GET', '/worlds', { user: 'me', releaseStatus: 'all', n: 100, offset: page * 100, sort: 'updated', order: 'descending' }));
                all = all.concat(list.filter(w => w && typeof w === 'object' && WID.test(str(w.id))));
                if (list.length < 100) break;
                await this.sleep(REQ_GAP_MS);
            }
            this.db.tx(() => {
                for (const w of all) {
                    const id = str(w.id);
                    this.db.prepare('INSERT OR REPLACE INTO world_stats (world_id, ts, visits, favorites, occupants, popularity, heat) VALUES (?, ?, ?, ?, ?, ?, ?)')
                        .run(id, t, Math.max(0, int(w.visits)), Math.max(0, int(w.favorites)), Math.max(0, int(w.occupants)), Math.max(0, int(w.popularity)), Math.max(0, int(w.heat)));
                    const pub = str(w.publicationDate);
                    this.db.prepare('INSERT OR REPLACE INTO world_stats_meta (world_id, name, thumb, status, capacity, published, updated, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
                        .run(id, cut(str(w.name), 120), U.https(str(w.thumbnailImageUrl)), cut(str(w.releaseStatus), 20), int(w.capacity), pub === 'none' ? '' : cut(pub, 40), cut(str(w.updated_at), 40), t);
                }
                this.db.prepare('DELETE FROM world_stats WHERE ts < ?').run(t - KEEP_DAYS * 86400);
            });
            this.db.setSetting('ws_last', String(t));
            return { count: all.length, at: t };
        } finally { this.busy = false; }
    }
    start() {
        if (this.app.mobile || this.timers.length) return;
        const run = () => { if (this.app.energy && this.app.energy.skip && this.app.energy.skip('worldstats', 60000)) return; if (!this.app.vrc.account()) return; this.sample().catch(() => {}); };
        this.timers.push(this.later(run, SAMPLE_EVERY_MS), this.later(() => { try { this.tick(); } catch (e) { /* egal */ } }, 60000));
        this.first = setTimeout(run, FIRST_MS); if (this.first.unref) this.first.unref();
    }
    stop() { for (const h of this.timers) this.unlater(h); this.timers = []; clearTimeout(this.first); }

    // ---------- Auswertung ----------
    /** @param days Zeitraum der Trend-Diagramme (7–365) @param worldId nur diese Welt für Diagramm/Spitzenzeiten ('' = alle) */
    overview(days, worldId) {
        days = Math.max(7, Math.min(365, int(days) || 30));
        worldId = str(worldId);
        const t = this.clock(), since = t - days * 86400;
        const metas = this.db.prepare('SELECT * FROM world_stats_meta ORDER BY name').all();
        const rows = this.db.prepare('SELECT world_id, ts, visits, favorites, occupants, popularity, heat FROM world_stats WHERE ts >= ? ORDER BY ts').all(Math.min(since, t - 31 * 86400) - 86400);
        const by = new Map();
        for (const r of rows) { if (!by.has(r.world_id)) by.set(r.world_id, []); by.get(r.world_id).push(r); }
        const at = (list, ts) => { let v = null; for (const r of list) { if (r.ts <= ts) v = r; else break; } return v; };   // letzte Messung bis ts
        const worlds = [];
        for (const m of metas) {
            const list = by.get(m.world_id) || [];
            const cur = list[list.length - 1];
            if (!cur) continue;
            const d = n => { const o = at(list, t - n * 86400); return o ? { v: cur.visits - o.visits, f: cur.favorites - o.favorites } : null; };
            worlds.push({ id: m.world_id, name: m.name, thumb: m.thumb, status: m.status, capacity: int(m.capacity), published: m.published, updated: m.updated,
                visits: cur.visits, favorites: cur.favorites, occupants: cur.occupants, popularity: cur.popularity, heat: cur.heat, peak_occupants: list.reduce((a, r) => Math.max(a, r.occupants), 0),
                samples: list.length, last: cur.ts, d1: d(1), d7: d(7), d30: d(30), fav_rate: cur.visits ? Math.round(cur.favorites / cur.visits * 1000) / 10 : 0 });
        }
        worlds.sort((a, b) => b.visits - a.visits);
        const sum = k => worlds.reduce((a, w) => a + w[k], 0);
        const sumD = (key, k) => worlds.reduce((a, w) => a + (w[key] ? w[key][k] : 0), 0);
        const totals = { worlds: worlds.length, visits: sum('visits'), favorites: sum('favorites'), occupants: sum('occupants'), v1: sumD('d1', 'v'), f1: sumD('d1', 'f'), v7: sumD('d7', 'v'), f7: sumD('d7', 'f'), v30: sumD('d30', 'v'), f30: sumD('d30', 'f') };
        // Trend je Tag: Zuwachs = letzter Stand des Tages − letzter Stand davor (je Welt), dann addiert
        const sel = worldId ? worlds.filter(w => w.id === worldId) : worlds;
        const trend = [];
        const dayLast = {};
        for (const w of sel) { const m = dayLast[w.id] = {}, occ = {}; for (const r of by.get(w.id) || []) { m[dayKey(r.ts)] = r; occ[dayKey(r.ts)] = Math.max(occ[dayKey(r.ts)] || 0, r.occupants); } m.occ = occ; }
        for (let i = days - 1; i >= 0; i--) {
            const day = dayKey(t - i * 86400);
            let v = 0, f = 0, have = 0, occ = 0;
            for (const w of sel) {
                const m = dayLast[w.id], cur = m[day];
                occ = Math.max(occ, m.occ[day] || 0);
                if (!cur) continue;
                const prev = (by.get(w.id) || []).filter(r => dayKey(r.ts) < day).pop();
                if (prev) { v += Math.max(0, cur.visits - prev.visits); f += cur.favorites - prev.favorites; have++; }
            }
            trend.push({ day, v, f, ok: have > 0, occ });
        }
        // Spitzenzeiten: Durchschnitt der Spieler-Messwerte je Wochentag × Stunde (nur Messungen, solange die App lief)
        const s7 = Array.from({ length: 7 }, () => Array(24).fill(0)), n7 = Array.from({ length: 7 }, () => Array(24).fill(0));
        for (const w of sel) for (const r of by.get(w.id) || []) { if (r.ts < since) continue; const dd = dow(r.ts), hh = new Date(r.ts * 1000).getHours(); s7[dd][hh] += r.occupants; n7[dd][hh]++; }
        const heat = s7.map((row, d) => row.map((s, h) => (n7[d][h] ? Math.round(s / n7[d][h] * 10) / 10 : null)));
        const slots = [];
        heat.forEach((row, d) => row.forEach((v, h) => { if (v !== null && v > 0) slots.push({ day: d, hour: h, avg: v, n: n7[d][h] }); }));
        slots.sort((a, b) => b.avg - a.avg || b.n - a.n);
        return { days, world: worldId, worlds, totals, trend, heat, samples: n7, peaks: slots.slice(0, 3), last: int(this.db.setting('ws_last', '0')), every_min: SAMPLE_EVERY_MS / 60e3,
            since: rows.length ? rows[0].ts : 0, sample_count: rows.length, planned: int(this.db.prepare('SELECT COUNT(*) FROM world_plans WHERE starts + minutes * 60 >= ?').value(t)) };
    }

    // ---------- Planer ----------
    planOut(r) {
        let invites = []; try { invites = arr(JSON.parse(r.invites)); } catch (e) { invites = []; }
        const t = this.clock(), end = int(r.starts) + int(r.minutes) * 60;
        return { id: int(r.id), world_id: r.world_id, world_name: r.world_name, thumb: r.thumb, title: r.title, starts: int(r.starts), minutes: int(r.minutes), access: r.access, region: r.region, note: r.note,
            invites, remind: int(r.remind), location: r.location, invited: int(r.invited), state: t < int(r.starts) ? 'planned' : t < end ? 'running' : 'done' };
    }
    plans() {
        const rows = this.db.prepare('SELECT * FROM world_plans ORDER BY starts').all().map(r => this.planOut(r));
        return { upcoming: rows.filter(p => p.state !== 'done'), past: rows.filter(p => p.state === 'done').reverse().slice(0, 30), now: this.clock() };
    }
    /** Eigene Welten (für die Auswahl): aus den Messungen */
    ownWorlds() { return this.db.prepare('SELECT world_id AS id, name, thumb, status, capacity FROM world_stats_meta ORDER BY name').all(); }
    planSave(input) {
        input = input || {};
        const id = int(input.id);
        const world = str(input.world).trim();
        if (!WID.test(world)) throw new UserError('Bitte eine Welt auswählen.');
        const own = this.db.prepare('SELECT name, thumb FROM world_stats_meta WHERE world_id = ?').get(world);
        if (!own) throw new UserError('Das ist keine deiner Welten (oder noch nicht gemessen – erst „Jetzt messen“).');
        const starts = int(input.starts);
        if (starts < this.clock() - 3600 || starts > this.clock() + 366 * 86400) throw new UserError('Bitte einen Zeitpunkt in der Zukunft (höchstens ein Jahr) wählen.');
        const minutes = Math.max(15, Math.min(720, int(input.minutes) || 60));
        const access = ACCESS.includes(str(input.access)) ? str(input.access) : 'friends+';
        const region = REGIONS.includes(str(input.region)) ? str(input.region) : 'eu';
        const remind = Math.max(0, Math.min(1440, input.remind === undefined || input.remind === '' ? 15 : int(input.remind)));
        const seen = new Set(), invites = [];
        let inv = input.invites;
        if (typeof inv === 'string') { try { inv = JSON.parse(inv); } catch (e) { inv = []; } }
        for (const x of arr(inv)) {
            const uid = str(x && typeof x === 'object' ? x.id : x).trim();
            if (!UIDRX.test(uid) || seen.has(uid)) continue;
            seen.add(uid); invites.push({ id: uid, name: cut(str(x && typeof x === 'object' ? x.name : ''), 60) });
        }
        if (invites.length > MAX_INVITES) throw new UserError('Höchstens ' + MAX_INVITES + ' Einladungen je Treffen.');
        const title = cut(str(input.title).trim(), 80) || own.name, note = cut(str(input.note).trim(), 500);
        if (id) {
            const cur = this.db.prepare('SELECT * FROM world_plans WHERE id = ?').get(id);
            if (!cur) throw new UserError('Treffen nicht gefunden.');
            this.db.prepare('UPDATE world_plans SET world_id = ?, world_name = ?, thumb = ?, title = ?, starts = ?, minutes = ?, access = ?, region = ?, note = ?, invites = ?, remind = ?, reminded = ? WHERE id = ?')
                .run(world, own.name, own.thumb, title, starts, minutes, access, region, note, JSON.stringify(invites), remind, int(cur.starts) === starts ? int(cur.reminded) : 0, id);
            return { msg: 'Treffen gespeichert.', id };
        }
        if (int(this.db.prepare('SELECT COUNT(*) FROM world_plans').value()) >= MAX_PLANS) throw new UserError('Höchstens ' + MAX_PLANS + ' Treffen – bitte alte löschen.');
        const r = this.db.prepare('INSERT INTO world_plans (world_id, world_name, thumb, title, starts, minutes, access, region, note, invites, remind, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(world, own.name, own.thumb, title, starts, minutes, access, region, note, JSON.stringify(invites), remind, this.clock());
        return { msg: 'Treffen geplant.', id: r.lastId };
    }
    planDelete(id) {
        id = int(id);
        if (!this.db.prepare('SELECT 1 FROM world_plans WHERE id = ?').get(id)) throw new UserError('Treffen nicht gefunden.');
        this.db.prepare('DELETE FROM world_plans WHERE id = ?').run(id);
        return { msg: 'Treffen gelöscht.' };
    }
    /** Instanz erstellen (Art wie im Instanz-Dialog), Einladungsliste einladen (mit Pause), dich selbst einladen */
    async planStart(id) {
        const row = this.db.prepare('SELECT * FROM world_plans WHERE id = ?').get(int(id));
        if (!row) throw new UserError('Treffen nicht gefunden.');
        const acc = this.app.vrc.account();
        if (!acc) throw new VrcAuthError('Kein VRChat-Konto verbunden.');
        const me = str(acc.vrc_id);
        const body = { worldId: row.world_id, region: row.region };
        if (row.access === 'public') body.type = 'public';
        else if (row.access === 'friends+') Object.assign(body, { type: 'hidden', ownerId: me });
        else if (row.access === 'friends') Object.assign(body, { type: 'friends', ownerId: me });
        else if (row.access === 'invite+') Object.assign(body, { type: 'private', ownerId: me, canRequestInvite: true });
        else Object.assign(body, { type: 'private', ownerId: me });
        let loc = row.location;
        if (!isLoc(loc)) {
            const i = await this.callApi('POST', '/instances', {}, body);
            loc = str(i.location || i.id);
            if (!loc && i.instanceId) loc = row.world_id + ':' + i.instanceId;
            if (!isLoc(loc)) throw new UserError('VRChat hat keine gültige Instanz zurückgegeben.');
            this.db.prepare('UPDATE world_plans SET location = ? WHERE id = ?').run(loc, row.id);
        }
        let ok = 0; const failed = [];
        const list = this.planOut(row).invites;
        for (let k = 0; k < list.length; k++) {
            try { await this.callApi('POST', '/invite/' + encodeURIComponent(list[k].id), {}, { instanceId: loc, messageSlot: 0 }); ok++; }
            catch (e) { if (e instanceof VrcAuthError) throw e; failed.push(list[k].name || list[k].id); }
            if (k < list.length - 1) await this.sleep(350);
        }
        try { await this.callApi('POST', '/invite/myself/to/' + loc); } catch (e) { if (e instanceof VrcAuthError) throw e; }
        this.db.prepare('UPDATE world_plans SET invited = ? WHERE id = ?').run(int(row.invited) + ok, row.id);
        return { msg: 'Instanz erstellt – ' + ok + ' Einladung(en) verschickt' + (failed.length ? ', ' + failed.length + ' fehlgeschlagen' : '') + '. Du bekommst die Einladung auch selbst.', location: loc, failed };
    }
    /** Erinnerungen: Meldung `remind` Minuten vor dem Start (einmal je Treffen) */
    tick() {
        const t = this.clock();
        for (const r of this.db.prepare('SELECT * FROM world_plans WHERE reminded = 0 AND remind > 0 AND starts > ? AND starts - remind * 60 <= ?').all(t, t)) {
            this.db.prepare('UPDATE world_plans SET reminded = 1 WHERE id = ?').run(r.id);
            if (this.app.tools) this.app.tools.alert('🗓 ' + r.title, 'Treffen in ' + Math.max(1, Math.round((int(r.starts) - t) / 60)) + ' min · ' + r.world_name, 'event');
        }
    }

    /** Nach dem Treffen: wer kam, wie lange (aus dem Spiel-Log; nur Zeiten, in denen du selbst dort warst) */
    planStats(id) {
        const row = this.db.prepare('SELECT * FROM world_plans WHERE id = ?').get(int(id));
        if (!row) throw new UserError('Treffen nicht gefunden.');
        const p = this.planOut(row);
        const t0 = p.starts - 1800, t1 = p.starts + p.minutes * 60 + 7200;
        const inst = p.location && isLoc(p.location) ? p.location.slice(p.location.indexOf(':') + 1) : '';
        const joins = this.db.prepare("SELECT ts, instance FROM game_log WHERE user_id = ? AND kind = 'world_join' AND world_id = ? AND ts >= ? AND ts <= ? ORDER BY ts").all(UID, p.world_id, t0, t1).filter(j => !inst || j.instance === inst);
        const me = str(this.app.game && this.app.game.state && this.app.game.state.displayName);
        const friends = new Set(this.db.prepare('SELECT vrc_id FROM friends WHERE user_id = ?').column(UID));
        const by = new Map(); let mySeconds = 0, peak = 0;
        const nowT = this.clock();
        for (const j of joins) {
            const endRow = this.db.prepare("SELECT MIN(ts) AS t FROM game_log WHERE user_id = ? AND ts > ? AND kind IN ('world_join', 'world_leave', 'vrc_quit')").get(UID, j.ts);
            const end = endRow && endRow.t ? int(endRow.t) : Math.min(nowT, j.ts + 43200);
            mySeconds += end - j.ts;
            const open = {}, here = new Set();
            for (const e of this.db.prepare("SELECT ts, kind, player_id, player_name FROM game_log WHERE user_id = ? AND ts >= ? AND ts <= ? AND kind IN ('player_join', 'player_leave') ORDER BY ts, id").all(UID, j.ts, end)) {
                if (!e.player_name || e.player_name === me) continue;
                const k = e.player_id || 'n:' + e.player_name;
                let a = by.get(k);
                if (!a) { a = { id: e.player_id, name: e.player_name, first: e.ts, last: e.ts, seconds: 0, friend: friends.has(e.player_id) }; by.set(k, a); }
                a.first = Math.min(a.first, e.ts); a.last = Math.max(a.last, e.ts);
                if (e.kind === 'player_join') { open[k] = e.ts; here.add(k); peak = Math.max(peak, here.size); }
                else { if (k in open) { a.seconds += e.ts - open[k]; delete open[k]; } here.delete(k); }
            }
            for (const [k, s] of Object.entries(open)) { const a = by.get(k); a.seconds += Math.max(0, end - s); a.last = Math.max(a.last, end); }
        }
        const people = [...by.values()].map(a => Object.assign(a, { seconds: Math.min(a.seconds, 43200), invited: p.invites.some(i => i.id === a.id) })).sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name));
        const came = new Set(people.map(a => a.id).filter(Boolean));
        const missing = p.invites.filter(i => !came.has(i.id)).map(i => ({ id: i.id, name: i.name }));
        const avg = people.length ? Math.round(people.reduce((a, x) => a + x.seconds, 0) / people.length) : 0;
        return { plan: p, logged: joins.length > 0, my_seconds: mySeconds, people, count: people.length, invited_came: people.filter(a => a.invited).length, missing, avg_seconds: avg, peak: joins.length ? peak + 1 : 0 };
    }

    async action(act, input) {
        input = input || {};
        switch (act) {
            case 'ws_overview': return this.overview(input.days, input.world);
            case 'ws_sample': return await this.sample(true);
            case 'ws_plans': return Object.assign(this.plans(), { worlds: this.ownWorlds() });
            case 'ws_plan_save': return this.planSave(input);
            case 'ws_plan_delete': return this.planDelete(input.id);
            case 'ws_plan_start': return await this.planStart(input.id);
            case 'ws_plan_stats': return this.planStats(input.id);
        }
        throw new UserError('Unbekannte Aktion.');
    }
}

module.exports = { WorldStats };

'use strict';
/* 9.3 – Welt-Statistiken für eigene Welten + Welt-Planer (backend/worldstats.js): Messen mit Mindestabstand, Summen/Trend/Spitzenzeiten,
 * Planer (Prüfung, Erinnerung, Start mit Einladungen), Auswertung aus dem Spiel-Log. Alles gemockt (Uhr, VRChat-API, Spiel-Log). Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const U = require('../backend/util');

const W1 = 'wrld_00000000-0000-4000-8000-0000000a0001', W2 = 'wrld_00000000-0000-4000-8000-0000000a0002';
const F1 = 'usr_00000000-0000-4000-8000-00000000000a', F2 = 'usr_00000000-0000-4000-8000-00000000000b', F3 = 'usr_00000000-0000-4000-8000-00000000000c';
const DAY = 86400;

module.exports = test => {
    test('9.3: Welt-Statistiken – Messen (Mindestabstand), Summen, Trend je Tag, Spitzenzeiten, Vergleich, Aufräumen, Schema bleibt rückwärtskompatibel', async () => {
        const { NexusApp } = require('../backend/app');
        const { WorldStats } = require('../backend/worldstats');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ws-')) } });
        app.game.osc.stopListen(); app.tools.alert = () => {};
        assert.ok(app.worldstats, 'in der App eingebunden');
        // Montag 2026-11-02 12:00 lokal als Startzeit → Wochentag/Stunde sind in jeder Zeitzone bestimmbar
        let t = Math.floor(new Date(2026, 10, 2, 12, 0, 0).getTime() / 1000);
        const calls = []; let visits = 1000, favs = 50, occ = 2, fail = false;
        const mkWorld = (id, name, v, f, o, extra) => Object.assign({ id, name, visits: v, favorites: f, occupants: o, popularity: 5, heat: 2, capacity: 32, releaseStatus: 'public', thumbnailImageUrl: 'https://x.test/a.png', updated_at: '2026-11-01T00:00:00Z', publicationDate: '2026-01-01T00:00:00Z' }, extra || {});
        const api = async (m, p, q) => { calls.push([m, p, q]); if (fail) throw new U.UserError('VRChat down'); return [mkWorld(W1, 'Welt Eins', visits, favs, occ), mkWorld(W2, 'Welt Zwei', visits / 2, favs / 5, 0, { releaseStatus: 'private', publicationDate: 'none', thumbnailImageUrl: 'javascript:x' }), { id: 'evil', name: 'x' }, null]; };
        const ws = new WorldStats(app, { now: () => t, call: api, sleep: async () => {} });
        let r = await ws.sample();
        assert.strictEqual(r.count, 2, 'ungültige Einträge werden ignoriert');
        assert.deepStrictEqual(calls[0], ['GET', '/worlds', { user: 'me', releaseStatus: 'all', n: 100, offset: 0, sort: 'updated', order: 'descending' }]);
        assert.strictEqual((await ws.sample()).skipped, 'recent', 'Mindestabstand 25 Minuten'); assert.strictEqual(calls.length, 1, 'keine zweite Anfrage');
        t += 100; assert.strictEqual((await ws.sample(true)).skipped, 'recent', 'auch der Knopf höchstens alle 5 Minuten');
        t += 600; assert.strictEqual((await ws.sample(true)).count, 2, 'Knopf nach 5 Minuten erlaubt');
        assert.strictEqual(calls.length, 2);
        // 14 Tage lang alle 2 Stunden messen: Besuche +40/Tag, Favoriten +2/Tag, Spieler je nach Stunde (abends 8, sonst 1)
        for (let i = 1; i <= 14 * 12; i++) {
            t = Math.floor(new Date(2026, 10, 2, 12, 0, 0).getTime() / 1000) + i * 7200;
            visits += Math.round(40 / 12); favs += i % 6 === 0 ? 1 : 0; occ = new Date(t * 1000).getHours() >= 19 ? 8 : 1;
            await ws.sample();
        }
        const ov = ws.overview(14);
        assert.strictEqual(ov.totals.worlds, 2);
        assert.strictEqual(ov.worlds[0].id, W1, 'sortiert nach Besuchen'); assert.strictEqual(ov.worlds[0].name, 'Welt Eins');
        assert.strictEqual(ov.worlds[0].visits, visits); assert.strictEqual(ov.totals.visits, visits + Math.floor(visits / 2));
        assert.ok(ov.worlds[0].d7 && ov.worlds[0].d7.v > 0 && ov.worlds[0].d1.v >= 0 && ov.worlds[0].d30 === null, 'Veränderung seit 1/7 Tagen; 30 Tage erst nach 30 Tagen Messwerten');
        assert.strictEqual(ov.trend.length, 14); assert.ok(ov.trend.filter(d => d.ok).length >= 12, 'Trend je Tag'); assert.ok(ov.trend.slice(-5).every(d => d.v >= 0));
        const sumV = ov.trend.reduce((a, d) => a + d.v, 0); assert.ok(sumV > 0 && sumV <= ov.totals.visits);
        // Spitzenzeiten: abends (>= 19 Uhr) am höchsten
        assert.strictEqual(ov.heat.length, 7); assert.strictEqual(ov.heat[0].length, 24);
        assert.ok(ov.peaks.length > 0 && ov.peaks.every(p => p.hour >= 19), 'Spitzen am Abend'); assert.ok(ov.peaks[0].avg >= ov.peaks[ov.peaks.length - 1].avg);
        assert.strictEqual(ov.heat[0][13] === null || ov.heat[0][13] < 3, true, 'mittags ruhig');
        // nur eine Welt: Welt Zwei hat nie Spieler → keine Spitzen
        const o2 = ws.overview(14, W2); assert.strictEqual(o2.world, W2); assert.strictEqual(o2.peaks.length, 0);
        assert.strictEqual(o2.worlds.length, 2, 'Vergleich zeigt immer alle Welten');
        // unsichere Bild-Adresse wird nicht gespeichert
        assert.strictEqual(ov.worlds.find(w => w.id === W2).thumb, ''); assert.strictEqual(ov.worlds.find(w => w.id === W2).status, 'private');
        // Fehler der API → Fehler, nichts Halbes, busy wird freigegeben
        t += DAY; fail = true; await assert.rejects(ws.sample(), /VRChat down/); fail = false;
        const n0 = db.prepare('SELECT COUNT(*) FROM world_stats').value(); t += 3600; await ws.sample(); assert.strictEqual(db.prepare('SELECT COUNT(*) FROM world_stats').value(), n0 + 2);
        // Aufräumen: Messwerte älter als 400 Tage fliegen raus
        db.prepare('INSERT INTO world_stats (world_id, ts, visits) VALUES (?, ?, 1)').run(W1, t - 401 * DAY); t += 3600; await ws.sample();
        assert.strictEqual(db.prepare('SELECT COUNT(*) FROM world_stats WHERE ts < ?').value(t - 400 * DAY), 0);
        // über die App erreichbar, Zeitraum begrenzt
        const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
        assert.strictEqual((await post('ws_overview', { days: 99999 })).days, 365); assert.strictEqual((await post('ws_overview', { days: 1 })).days, 7);
        await assert.rejects(post('ws_nope'), /Unbekannte Aktion/);
        // ohne Messwerte: leer statt Fehler
        const app2 = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ws2-')) } });
        app2.game.osc.stopListen(); const e = app2.worldstats.overview(30); assert.deepStrictEqual([e.totals.worlds, e.worlds.length, e.peaks.length, e.sample_count], [0, 0, 0, 0]);
        app.tools.stop(); app2.tools.stop();
    });

    test('9.3: Welt-Statistiken – Zeitgeber messen nur mit Konto, ohne Konto/auf dem Handy nichts', async () => {
        const { NexusApp } = require('../backend/app');
        const { WorldStats } = require('../backend/worldstats');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ws3-')) } });
        app.game.osc.stopListen();
        const timers = []; let n = 0;
        const ws = new WorldStats(app, { now: () => 5e6, call: async () => { n++; return []; }, sleep: async () => {}, later: (fn, ms) => { const h = { fn, ms }; timers.push(h); return h; }, unlater: h => { h.dead = true; } });
        ws.start(); ws.stop();
        assert.deepStrictEqual(timers.map(x => x.ms), [1800000, 60000], 'alle 30 min messen, jede Minute Erinnerungen prüfen'); assert.ok(timers.every(x => x.dead));
        app.vrc.account = () => null; ws.start(); timers[2].fn(); await new Promise(r => setImmediate(r)); assert.strictEqual(n, 0, 'ohne Konto keine Anfrage'); ws.stop();
        app.vrc.account = () => ({ vrc_id: 'usr_x' }); ws.start(); timers[4].fn(); await new Promise(r => setImmediate(r)); assert.strictEqual(n, 1); ws.stop();
        app.tools.stop();
    });

    test('9.3: Welt-Planer – Prüfung, Speichern/Ändern/Löschen, Erinnerung einmalig, Start erstellt Instanz + lädt ein, Auswertung aus dem Spiel-Log', async () => {
        const { NexusApp } = require('../backend/app');
        const { WorldStats } = require('../backend/worldstats');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-wp-')) } });
        app.game.osc.stopListen();
        const alerts = []; app.tools.alert = (a, b, c) => alerts.push([a, b, c]);
        let t = Math.floor(new Date(2026, 10, 5, 18, 0, 0).getTime() / 1000);
        const calls = []; let failInvite = null;
        const api = async (m, p, q, b) => {
            calls.push([m, p, b]);
            if (p === '/instances') return { location: W1 + ':4711~hidden(usr_x)~region(eu)' };
            if (p.startsWith('/invite/') && failInvite && p.includes(failInvite)) throw new U.UserError('nope');
            if (p === '/worlds') return [{ id: W1, name: 'Welt Eins', visits: 10, favorites: 1, occupants: 0, capacity: 16 }];
            return {};
        };
        app.vrc.account = () => ({ vrc_id: 'usr_me', me: {}, display_name: 'Ich' });
        const ws = new WorldStats(app, { now: () => t, call: api, sleep: async () => {} });
        app.worldstats = ws;
        const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
        const base = { world: W1, starts: t + 7200, minutes: 90, access: 'friends+', region: 'eu', title: 'Spieleabend', remind: 15, invites: JSON.stringify([{ id: F1, name: 'A' }, { id: F2, name: 'B' }, { id: F3, name: 'C' }, { id: F1, name: 'doppelt' }, { id: 'evil', name: 'x' }]) };
        // unbekannte Welt (nicht eigene / nicht gemessen)
        await assert.rejects(post('ws_plan_save', base), /keine deiner Welten/);
        await ws.sample(); // eigene Welten kennenlernen
        await assert.rejects(post('ws_plan_save', Object.assign({}, base, { world: 'evil' })), /Welt auswählen/);
        await assert.rejects(post('ws_plan_save', Object.assign({}, base, { starts: t - 7200 })), /Zukunft/);
        await assert.rejects(post('ws_plan_save', Object.assign({}, base, { starts: t + 400 * DAY })), /Zukunft/);
        await assert.rejects(post('ws_plan_save', Object.assign({}, base, { invites: JSON.stringify(Array.from({ length: 51 }, (_, i) => ({ id: 'usr_00000000-0000-4000-8000-' + String(i).padStart(12, '0') }))) })), /Höchstens 50/);
        const saved = await post('ws_plan_save', base); assert.ok(saved.id > 0);
        let pl = await post('ws_plans'); assert.strictEqual(pl.upcoming.length, 1);
        const p = pl.upcoming[0];
        assert.deepStrictEqual([p.title, p.minutes, p.access, p.region, p.state, p.invites.length, p.world_name], ['Spieleabend', 90, 'friends+', 'eu', 'planned', 3, 'Welt Eins'], 'doppelte und ungültige Einladungen entfernt');
        assert.deepStrictEqual(pl.worlds.map(w => w.id), [W1]);
        // ungültige Werte werden auf Standard gesetzt
        const odd = await post('ws_plan_save', Object.assign({}, base, { access: 'x', region: 'zz', minutes: 5, title: '', note: 'n'.repeat(900) })); const o = (await post('ws_plans')).upcoming.find(x => x.id === odd.id);
        assert.deepStrictEqual([o.access, o.region, o.minutes, o.title, o.note.length], ['friends+', 'eu', 15, 'Welt Eins', 500]);
        await post('ws_plan_delete', { id: odd.id }); await assert.rejects(post('ws_plan_delete', { id: odd.id }), /nicht gefunden/);
        // Erinnerung: genau einmal, erst im Fenster
        ws.tick(); assert.strictEqual(alerts.length, 0, 'noch nicht fällig');
        t += 7200 - 14 * 60; ws.tick(); assert.strictEqual(alerts.length, 1); assert.ok(/Spieleabend/.test(alerts[0][0]) && /14 min|15 min/.test(alerts[0][1]));
        ws.tick(); assert.strictEqual(alerts.length, 1, 'nur einmal');
        // Zeit ändern setzt die Erinnerung zurück; ohne Zeitänderung nicht
        await post('ws_plan_save', Object.assign({}, base, { id: saved.id, starts: p.starts, title: 'Neu' })); ws.tick(); assert.strictEqual(alerts.length, 1);
        await post('ws_plan_save', Object.assign({}, base, { id: saved.id, starts: p.starts + 3600, title: 'Neu' })); t += 3600; ws.tick(); assert.strictEqual(alerts.length, 2);
        // Start: Instanz-Art, Einladungen mit Pause, Fehler einzelner Einladungen zählen, Einladung an dich selbst
        failInvite = F2; calls.length = 0;
        const st = await post('ws_plan_start', { id: saved.id });
        assert.strictEqual(calls[0][1], '/instances'); assert.deepStrictEqual(calls[0][2], { worldId: W1, region: 'eu', type: 'hidden', ownerId: 'usr_me' });
        assert.deepStrictEqual(calls.filter(c => c[1].startsWith('/invite/usr_')).map(c => c[1]), ['/invite/' + F1, '/invite/' + F2, '/invite/' + F3]);
        assert.ok(calls.some(c => c[1].startsWith('/invite/myself/to/' + W1 + ':4711')));
        assert.ok(/2 Einladung/.test(st.msg) && /1 fehlgeschlagen/.test(st.msg) && st.failed.length === 1);
        assert.strictEqual(st.location, W1 + ':4711~hidden(usr_x)~region(eu)');
        calls.length = 0; failInvite = null; await post('ws_plan_start', { id: saved.id }); assert.ok(!calls.some(c => c[1] === '/instances'), 'Instanz wird nicht doppelt erstellt');
        // alle Instanz-Arten
        for (const [acc, exp] of [['public', { type: 'public' }], ['friends', { type: 'friends', ownerId: 'usr_me' }], ['invite+', { type: 'private', ownerId: 'usr_me', canRequestInvite: true }], ['invite', { type: 'private', ownerId: 'usr_me' }]]) {
            const x = await post('ws_plan_save', Object.assign({}, base, { access: acc, invites: '[]', starts: t + 3600 })); calls.length = 0; await post('ws_plan_start', { id: x.id });
            assert.deepStrictEqual(calls[0][2], Object.assign({ worldId: W1, region: 'eu' }, exp), acc);
        }
        // Auswertung aus dem Spiel-Log
        const T0 = (await post('ws_plans')).upcoming.find(x => x.id === saved.id).starts;
        const ins = db.prepare('INSERT INTO game_log (user_id, ts, kind, world_id, instance, world_name, player_id, player_name, detail, hash) VALUES (1, ?, ?, ?, ?, ?, ?, ?, \'\', ?)');
        let h = 0; const ev = (ts, kind, pid, pname, world, inst) => ins.run(ts, kind, world || '', inst === undefined ? '' : inst, 'Welt Eins', pid || '', pname || '', 'h' + (h++));
        const INST = '4711~hidden(usr_x)~region(eu)';
        ev(T0 - 300, 'world_join', '', '', W1, INST);
        ev(T0 + 60, 'player_join', F1, 'A'); ev(T0 + 120, 'player_join', 'usr_zzz', 'Gast'); ev(T0 + 1860, 'player_leave', F1, 'A'); ev(T0 + 3660, 'player_leave', 'usr_zzz', 'Gast');
        ev(T0 + 3700, 'world_leave', '', '', W1, INST);
        // anderer Besuch derselben Welt (andere Instanz) zählt nicht, weil die Instanz bekannt ist
        ev(T0 + 5000, 'world_join', '', '', W1, '999'); ev(T0 + 5010, 'player_join', 'usr_other', 'Fremd'); ev(T0 + 5100, 'world_leave', '', '', W1, '999');
        t = T0 + 99999;
        const s = await post('ws_plan_stats', { id: saved.id });
        assert.strictEqual(s.logged, true); assert.strictEqual(s.count, 2, 'A und Gast'); assert.deepStrictEqual(s.people.map(x => [x.name, x.seconds, x.invited]), [['Gast', 3540, false], ['A', 1800, true]]);
        assert.strictEqual(s.invited_came, 1); assert.deepStrictEqual(s.missing.map(x => x.id), [F2, F3], 'eingeladen, aber nicht gekommen'); assert.strictEqual(s.my_seconds, 4000); assert.strictEqual(s.peak, 3, 'Höchststand inkl. dir'); assert.strictEqual(s.avg_seconds, 2670);
        assert.strictEqual((await post('ws_plans')).past.some(x => x.id === saved.id), true, 'nach dem Ende unter „vergangen“');
        // ohne Log: leer, aber kein Fehler
        const empty = await post('ws_plan_save', Object.assign({}, base, { starts: t + 1000, invites: '[]' })); t += 5000; const se = await post('ws_plan_stats', { id: empty.id }); assert.deepStrictEqual([se.logged, se.count, se.peak], [false, 0, 0]);
        await assert.rejects(post('ws_plan_stats', { id: 99999 }), /nicht gefunden/); await assert.rejects(post('ws_plan_start', { id: 99999 }), /nicht gefunden/);
        // ohne Konto kein Start
        app.vrc.account = () => null; await assert.rejects(post('ws_plan_start', { id: saved.id }), /Kein VRChat-Konto/);
        app.tools.stop();
    });
};

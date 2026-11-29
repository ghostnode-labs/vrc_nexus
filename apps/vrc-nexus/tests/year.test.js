'use strict';
/* 9.4 – „Mein VRChat-Jahr“ (backend/year.js): Zeiten auf Tage/Wochentag×Stunde verteilt, Sitzungen, Serien, Top-Listen, Jahreswechsel,
 * Vorjahres-Vergleich, leeres Jahr, nur lokale Quellen (nichts aus dem 18+-Bereich). Reine Mock-Daten, lokale Zeit. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const { openDatabase } = require('../backend/db');
const { yearReview, aggregate } = require('../backend/year');

const F1 = 'usr_00000000-0000-4000-8000-00000000000a', K1 = 'usr_00000000-0000-4000-8000-00000000000b';
const at = (y, m, d, h, mi = 0) => Math.floor(new Date(y, m - 1, d, h, mi, 0).getTime() / 1000);

module.exports = test => {
    test('9.4: Mein VRChat-Jahr – Spielzeit, Sitzungen, Serie, Top-Listen, Jahreswechsel, Vorjahr', async () => {
        const db = await openDatabase(null);
        const ins = db.prepare('INSERT INTO game_log (user_id, ts, kind, world_id, world_name, player_id, player_name, detail, hash) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)');
        let h = 0; const ev = (ts, kind, o = {}) => ins.run(ts, kind, o.w || '', o.wn || '', o.p || '', o.pn || '', o.d || '', 'h' + (h++));
        // Jahreswechsel 2025 → 2026: Besuch Mi 31.12. 23:00 – Do 1.1. 01:00
        ev(at(2025, 12, 31, 23), 'world_join', { w: 'wrld_d', wn: 'Silvester' }); ev(at(2026, 1, 1, 1), 'vrc_quit');
        // Vorjahr: ein Besuch + ein Foto
        ev(at(2025, 6, 10, 12), 'world_join', { w: 'wrld_a', wn: 'Lofi' }); ev(at(2025, 6, 10, 12, 30), 'screenshot', { d: 'a.png' }); ev(at(2025, 6, 10, 13), 'vrc_quit');
        // Mo 2.11.2026: zwei Besuche mit 10 min Lücke = eine Sitzung (20:00–22:00)
        ev(at(2026, 11, 2, 20), 'vrc_start'); ev(at(2026, 11, 2, 20), 'world_join', { w: 'wrld_a', wn: 'Lofi' });
        ev(at(2026, 11, 2, 20, 5), 'player_join', { p: F1, pn: 'Mira' }); ev(at(2026, 11, 2, 20, 6), 'player_join', { pn: 'Ich' }); ev(at(2026, 11, 2, 20, 35), 'player_leave', { p: F1, pn: 'Mira' });
        ev(at(2026, 11, 2, 20, 40), 'screenshot', { d: 'b.png' }); ev(at(2026, 11, 2, 21), 'world_leave');
        ev(at(2026, 11, 2, 21, 10), 'world_join', { w: 'wrld_b', wn: 'Club' }); ev(at(2026, 11, 2, 21, 15), 'avatar', { d: 'Fox' }); ev(at(2026, 11, 2, 21, 20), 'avatar', { d: 'Fox' }); ev(at(2026, 11, 2, 22), 'vrc_quit');
        // Di 3.11. 23:30 – Mi 4.11. 00:30 (über Mitternacht), Kai bleibt bis zum Ende
        ev(at(2026, 11, 3, 23, 30), 'world_join', { w: 'wrld_a', wn: 'Lofi' }); ev(at(2026, 11, 3, 23, 40), 'player_join', { p: K1, pn: 'Kai' }); ev(at(2026, 11, 4, 0, 30), 'vrc_quit');
        // Sa 14.11. 15:00–15:20, Mira kommt wieder (ohne Gehen-Eintrag)
        ev(at(2026, 11, 14, 15), 'world_join', { w: 'wrld_c', wn: 'Dach' }); ev(at(2026, 11, 14, 15, 5), 'player_join', { p: F1, pn: 'Mira' }); ev(at(2026, 11, 14, 15, 8), 'screenshot', { d: 'c.png' }); ev(at(2026, 11, 14, 15, 9), 'avatar', { d: 'Cat' }); ev(at(2026, 11, 14, 15, 20), 'vrc_quit');
        db.prepare("INSERT INTO feed (user_id, ts, type, vrc_id, display_name) VALUES (1, ?, 'friend_add', ?, 'Kai')").run(at(2026, 10, 5, 12), K1);
        db.prepare("INSERT INTO feed (user_id, ts, type, vrc_id, display_name) VALUES (1, ?, 'friend_add', ?, 'Alt')").run(at(2025, 10, 5, 12), 'usr_x');

        const seen = []; const orig = db.prepare.bind(db); db.prepare = sql => { seen.push(sql); return orig(sql); };
        const r = yearReview(db, 2026, { me: ['Ich'], friends: new Set([F1]) });
        assert.ok(!seen.some(s => /nsfw|toy|adult|lust/i.test(s)), 'nur Spiel-Log und Freundes-Verlauf, nichts aus dem 18+-Bereich');
        assert.ok(!/nsfw|adult/i.test(JSON.stringify(r)), 'Ergebnis ohne 18+-Daten');
        db.prepare = orig;

        const t = r.totals;
        assert.strictEqual(t.playtime, 6600 + 3600 + 3600 + 1200 + 0, 'Spielzeit inkl. Anteil des Jahreswechsel-Besuchs (nur die Stunde im Jahr)');
        assert.strictEqual(t.visits, 4, 'Besuche mit Start im Jahr (der Silvester-Besuch zählt zu 2025)');
        assert.strictEqual(t.sessions, 3, 'Sitzungen: Lücke ≤ 30 min verbindet, Start im Jahr');
        assert.strictEqual(t.active_days, 5);
        assert.strictEqual(t.worlds, 3);
        assert.strictEqual(t.people, 2, 'ich selbst zähle nicht');
        assert.strictEqual(t.photos, 2); assert.strictEqual(t.avatar_changes, 3); assert.strictEqual(t.avatars, 2); assert.strictEqual(t.new_friends, 1);
        assert.deepStrictEqual(r.top_worlds.map(w => [w.name, w.seconds, w.visits]), [['Lofi', 7200, 2], ['Club', 3000, 1], ['Dach', 1200, 1]]);
        assert.deepStrictEqual(r.top_people.map(p => [p.name, p.seconds, p.meets]), [['Kai', 3000, 1], ['Mira', 2700, 2]], 'Offene Besuche enden mit der Instanz');
        assert.deepStrictEqual(r.top_friends.map(p => p.name), ['Mira']);
        assert.deepStrictEqual(r.avatars, [{ name: 'Fox', n: 2 }, { name: 'Cat', n: 1 }]);
        assert.deepStrictEqual(r.streak, { days: 3, from: '2026-11-02', to: '2026-11-04' }, 'Serie über Mitternacht');
        assert.deepStrictEqual(r.by_weekday, [6600, 1800, 1800, 3600, 0, 1200, 0], 'Mitternachts-Besuch auf beide Tage verteilt (Mo=0)');
        assert.strictEqual(r.heat[0][20], 3600); assert.strictEqual(r.heat[1][23], 1800); assert.strictEqual(r.heat[2][0], 1800); assert.strictEqual(r.heat[3][0], 3600);
        assert.strictEqual(r.by_hour[20], 3600);
        assert.strictEqual(r.by_month[10], 6600 + 3600 + 1200); assert.strictEqual(r.by_month[0], 3600);
        assert.deepStrictEqual(r.peak_cell, { weekday: 0, hour: 20, seconds: 3600 });
        assert.strictEqual(r.peak_weekday, 0);
        assert.strictEqual(r.busiest_days[0].date, '2026-11-02'); assert.strictEqual(r.busiest_days[0].seconds, 6600);
        assert.strictEqual(r.first_session.start, at(2026, 11, 2, 20)); assert.strictEqual(r.first_session.world, 'Lofi');
        assert.strictEqual(r.last_session.start, at(2026, 11, 14, 15));
        assert.strictEqual(r.longest_session.seconds, 7200);
        assert.strictEqual(r.heat.flat().reduce((a, b) => a + b, 0), t.playtime, 'Heatmap summiert sich zur Spielzeit');
        assert.strictEqual(r.by_month.reduce((a, b) => a + b, 0), t.playtime);
        assert.strictEqual(r.new_friends[0].name, 'Kai');
        // Vorjahr + Jahre
        assert.strictEqual(r.prev.year, 2025); assert.strictEqual(r.prev.totals.playtime, 3600 + 3600); assert.strictEqual(r.prev.totals.photos, 1); assert.strictEqual(r.prev.totals.sessions, 2);
        assert.ok(r.years.includes(2026) && r.years.includes(2025));
        assert.strictEqual(r.empty, false);
        // Jahr ohne Daten und ungültige Eingaben
        const e = yearReview(db, 2031);
        assert.strictEqual(e.empty, true); assert.strictEqual(e.totals.playtime, 0); assert.strictEqual(e.prev, null); assert.strictEqual(e.streak.days, 0); assert.strictEqual(e.peak_cell, null);
        assert.strictEqual(yearReview(db, 'x').year, new Date().getFullYear(), 'ungültiges Jahr → laufendes Jahr');
        assert.strictEqual(aggregate(db, 2026, {}).totals.people, 3, 'ohne „ich“-Angabe zählt der eigene Name als Person (Aufrufer übergibt ihn)');
        db.close();
    });

    test('9.4: Mein VRChat-Jahr – abgebrochene Besuche und Schalttag', async () => {
        const db = await openDatabase(null);
        const ins = db.prepare('INSERT INTO game_log (user_id, ts, kind, world_id, world_name, player_id, player_name, detail, hash) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)');
        let h = 0; const ev = (ts, kind, o = {}) => ins.run(ts, kind, o.w || '', o.wn || '', '', '', '', 'k' + (h++));
        // Besuch ohne Ende (Absturz): zählt höchstens 12 h, der nächste Beitritt beendet ihn spätestens dort
        ev(at(2024, 2, 29, 10), 'world_join', { w: 'wrld_a', wn: 'Absturz' });
        ev(at(2024, 3, 1, 10), 'world_join', { w: 'wrld_b', wn: 'Danach' }); ev(at(2024, 3, 1, 10, 30), 'vrc_quit');
        const r = yearReview(db, 2024);
        assert.strictEqual(r.days, 366); assert.strictEqual(r.by_weekday.length, 7);
        assert.strictEqual(r.totals.playtime, 24 * 3600 + 1800 - 0, 'ohne Ende bis zum nächsten Beitritt, höchstens 24 h');
        assert.strictEqual(r.totals.sessions, 1, 'nahtlos anschließender Besuch = dieselbe Sitzung');
        db.close();
    });
};

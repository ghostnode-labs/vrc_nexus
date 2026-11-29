'use strict';
/* 9.3 – Testdaten für die Oberflächen-Tests der Welt-Statistik (nur erfundene Werte):
 *   node tests/ui/seed-worldstats.js /tmp/n.sqlite     → schreibt 21 Tage Messwerte, zwei Treffen und ein Spiel-Log in die Datenbank */
const { openDatabase } = require('../../backend/db');
const W = n => 'wrld_00000000-0000-4000-8000-0000000a000' + n;
const F = n => 'usr_00000000-0000-4000-8000-' + String(10 + n).padStart(12, '0');
(async () => {
    const db = await openDatabase(process.argv[2]);
    const now = Math.floor(Date.now() / 1000), t0 = now - 21 * 86400;
    const names = ['Mondlicht-Terrasse', 'Pixel Arcade', 'Nebelwald'];
    db.tx(() => {
        for (let n = 1; n <= 3; n++) {
            let v = [5000, 1700, 280][n - 1], f = [300, 85, 10][n - 1];
            for (let t = t0; t <= now; t += 7200) {
                const h = new Date(t * 1000).getHours(), d = (new Date(t * 1000).getDay() + 6) % 7;
                v += Math.round((2 + n) * (1 + (d >= 5 ? 1 : 0))); if ((t / 7200) % 9 < 1) f += 1;
                const occ = Math.max(0, Math.round((h >= 18 ? 6 - n : h >= 14 ? 2 : 0) * (d >= 5 ? 1.6 : 1) * (1 + Math.sin(t / 5000) * 0.3)));
                db.prepare('INSERT OR REPLACE INTO world_stats (world_id, ts, visits, favorites, occupants, popularity, heat) VALUES (?, ?, ?, ?, ?, ?, ?)').run(W(n), t, v, f, occ, 4 + n, n);
            }
            db.prepare('INSERT OR REPLACE INTO world_stats_meta (world_id, name, thumb, status, capacity, published, updated, seen) VALUES (?, ?, \'\', ?, ?, \'2026-01-01T00:00:00Z\', \'2026-11-01T10:00:00Z\', ?)')
                .run(W(n), names[n - 1], n === 3 ? 'private' : 'public', 16 * n, now);
        }
        db.setSetting('ws_last', String(now));
        // vergangenes Treffen mit Spiel-Log + künftiges Treffen
        const start = now - 3 * 86400;
        const inv = JSON.stringify([{ id: F(0), name: 'Luna Fox' }, { id: F(1), name: 'Wolf Byte' }, { id: F(2), name: 'Pixel Cat' }]);
        db.prepare('INSERT INTO world_plans (world_id, world_name, title, starts, minutes, access, region, note, invites, remind, created) VALUES (?, ?, ?, ?, ?, \'friends+\', \'eu\', \'Bringt Snacks mit\', ?, 15, ?)').run(W(1), names[0], 'Spieleabend', start, 90, inv, now - 5 * 86400);
        db.prepare('INSERT INTO world_plans (world_id, world_name, title, starts, minutes, access, region, note, invites, remind, created) VALUES (?, ?, ?, ?, ?, \'invite\', \'eu\', \'\', ?, 15, ?)').run(W(2), names[1], 'Arcade-Turnier mit sehr langem Titel für den Zeilenumbruch', now + 2 * 86400, 120, inv, now);
        let h = 0;
        const ev = (ts, kind, pid, pname, world) => db.prepare('INSERT INTO game_log (user_id, ts, kind, world_id, instance, world_name, player_id, player_name, detail, hash) VALUES (1, ?, ?, ?, \'1\', ?, ?, ?, \'\', ?)').run(ts, kind, world || '', names[0], pid || '', pname || '', 'seed' + (h++));
        ev(start - 60, 'world_join', '', '', W(1));
        ev(start + 30, 'player_join', F(0), 'Luna Fox'); ev(start + 200, 'player_join', F(1), 'Wolf Byte'); ev(start + 900, 'player_join', 'usr_gast', 'Gast Eins');
        ev(start + 3600, 'player_leave', F(1), 'Wolf Byte'); ev(start + 4500, 'player_leave', F(0), 'Luna Fox'); ev(start + 5000, 'player_leave', 'usr_gast', 'Gast Eins'); ev(start + 5400, 'world_leave', '', '', W(1));
    });
    db.close();
    console.log('✔ Welt-Statistik-Testdaten geschrieben');
})();

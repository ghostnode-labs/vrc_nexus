'use strict';
/* 9.4 – Testdaten für die Oberflächen-Tests von „Mein VRChat-Jahr“ (nur erfundene Werte):
 *   node tests/ui/seed-year.js /tmp/n.sqlite   → schreibt zwei Jahre Spiel-Log (Welten, Leute, Avatare, Fotos) und Freundes-Verlauf */
const { openDatabase } = require('../../backend/db');
const W = n => 'wrld_00000000-0000-4000-8000-0000000b00' + String(n).padStart(2, '0');
const F = n => 'usr_00000000-0000-4000-8000-' + String(10 + n).padStart(12, '0');
const WORLDS = ['Mondlicht-Terrasse', 'Pixel Arcade', 'Nebelwald', 'Sternwarte', 'Club Nacht', 'Lofi Café'];
const PEOPLE = ['Luna Fox', 'Wolf Byte', 'Pixel Cat', 'Nova Star', 'Ember Fae', 'Kito Rune', 'Sable Moth', 'Juniper Owl'];
const AV = ['Fuchs Deluxe', 'Neon Katze', 'Robo Eule'];
(async () => {
    const db = await openDatabase(process.argv[2]);
    const y = new Date().getFullYear();
    let h = 0, rnd = 7;
    const r = n => { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return rnd % n; };
    const ins = db.prepare('INSERT OR IGNORE INTO game_log (user_id, ts, kind, world_id, instance, world_name, player_id, player_name, detail, hash) VALUES (1, ?, ?, ?, \'1\', ?, ?, ?, ?, ?)');
    db.tx(() => {
        for (const year of [y - 1, y]) {
            const last = year === y ? new Date() : new Date(year, 11, 31);
            for (let d = new Date(year, 0, 1); d <= last; d.setDate(d.getDate() + 1)) {
                const wd = (d.getDay() + 6) % 7;
                if (r(10) < (wd >= 5 ? 3 : 6)) continue;      // an manchen Tagen nicht gespielt
                let t = Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate(), wd >= 5 ? 14 + r(6) : 19 + r(3), r(50)).getTime() / 1000);
                const n = 1 + r(3);
                ins.run(t, 'vrc_start', '', '', '', '', '', 'h' + h++);
                for (let i = 0; i < n; i++) {
                    const w = r(WORLDS.length), len = 900 + r(7200);
                    ins.run(t, 'world_join', W(w), WORLDS[w], '', '', '', 'h' + h++);
                    for (let k = 0; k < 1 + r(4); k++) { const p = r(PEOPLE.length); ins.run(t + 30 + k * 60, 'player_join', '', '', F(p), PEOPLE[p], '', 'h' + h++); if (r(3)) ins.run(t + 600 + k * 90, 'player_leave', '', '', F(p), PEOPLE[p], '', 'h' + h++); }
                    if (r(4) === 0) ins.run(t + 120, 'avatar', '', '', '', '', AV[r(AV.length)], 'h' + h++);
                    if (r(5) === 0) ins.run(t + 300, 'screenshot', '', '', '', '', 'C:\\Pics\\VRChat_' + h + '.png', 'h' + h++);
                    ins.run(t + len, 'world_leave', '', '', '', '', '', 'h' + h++);
                    t += len + 120;
                }
                ins.run(t, 'vrc_quit', '', '', '', '', '', 'h' + h++);
            }
        }
        for (let i = 0; i < 6; i++) db.prepare("INSERT INTO feed (user_id, ts, type, vrc_id, display_name) VALUES (1, ?, 'friend_add', ?, ?)").run(Math.floor(new Date(y, i, 3 + i).getTime() / 1000), F(i), PEOPLE[i]);
    });
    db.close();
    console.log('✔ Jahresdaten geschrieben (' + h + ' Ereignisse)');
})();

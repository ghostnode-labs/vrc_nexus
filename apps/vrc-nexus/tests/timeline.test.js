'use strict';
/* 9.4 – Zeitleiste (backend/timeline.js), smarte Vorschläge (backend/smart.js) und lokaler Assistent (renderer/js/nexus-intent.js + backend/assist.js).
 * Nur Mock-Daten, keine echten Konten, kein Netz. Prüft Zusammenführung der Quellen, Filter/Zeitraum, nie 18+, Privat-Modus,
 * erklärbare Vorschläge (Warum, Ausblenden, Abschalten), Erkennung DE/EN und die Schranken: keine 18+-Aktionen, Panik/Stopp immer. */
const assert = require('assert');
const os = require('os');
const { openDatabase } = require('../backend/db');
const { NexusApp } = require('../backend/app');
const TL = require('../backend/timeline');
const SM = require('../backend/smart');
const I = require('../renderer/js/nexus-intent');
const { FIELDS } = require('../backend/settings');
const HS = require('../renderer/js/nexus-helpsearch');
const fs = require('fs');
const path = require('path');

const F1 = 'usr_00000000-0000-4000-8000-00000000000a', F2 = 'usr_00000000-0000-4000-8000-00000000000b', S1 = 'usr_00000000-0000-4000-8000-00000000000c';
const W1 = 'wrld_00000000-0000-4000-8000-000000000001', W2 = 'wrld_00000000-0000-4000-8000-000000000002', WX = 'wrld_00000000-0000-4000-8000-000000000009';
const at = (y, m, d, h, mi = 0) => Math.floor(new Date(y, m - 1, d, h, mi, 0).getTime() / 1000);
const mkApp = async () => new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: os.tmpdir() } });
function seed(db) {
    const ins = db.prepare('INSERT INTO game_log (user_id, ts, kind, world_id, world_name, player_id, player_name, detail, hash) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)');
    let h = 0; const ev = (ts, kind, o = {}) => ins.run(ts, kind, o.w || '', o.wn || '', o.p || '', o.pn || '', o.d || '', 'h' + (h++));
    // 2.11.2026 20:00–21:00 Lofi mit Mira (Freundin) und einem Fremden, ein Foto
    ev(at(2026, 11, 2, 20), 'world_join', { w: W1, wn: 'Lofi Café' }); ev(at(2026, 11, 2, 20, 5), 'player_join', { p: F1, pn: 'Mira' });
    ev(at(2026, 11, 2, 20, 6), 'player_join', { p: S1, pn: 'Fremd' }); ev(at(2026, 11, 2, 20, 7), 'player_join', { pn: 'Ich' });
    ev(at(2026, 11, 2, 20, 30), 'screenshot', { d: '/pics/VRChat_2026-11-02_20-30.png' }); ev(at(2026, 11, 2, 21), 'world_leave');
    // 3.11. Club allein
    ev(at(2026, 11, 3, 22), 'world_join', { w: W2, wn: 'Club Nacht' }); ev(at(2026, 11, 3, 23), 'vrc_quit');
    // 18+-Welt (darf nie auftauchen, auch ihr Foto nicht)
    ev(at(2026, 11, 4, 21), 'world_join', { w: WX, wn: 'Lounge 18+ ERP' }); ev(at(2026, 11, 4, 21, 5), 'player_join', { p: F2, pn: 'Kai' });
    ev(at(2026, 11, 4, 21, 10), 'screenshot', { d: '/pics/secret.png' }); ev(at(2026, 11, 4, 22), 'vrc_quit');
    db.prepare("INSERT INTO friends (user_id, vrc_id, display_name) VALUES (1, ?, 'Mira'), (1, ?, 'Kai')").run(F1, F2);
    db.prepare("INSERT INTO feed (user_id, ts, type, vrc_id, display_name) VALUES (1, ?, 'friend_add', ?, 'Kai')").run(at(2026, 11, 1, 12), F2);
    const evq = db.prepare("INSERT INTO vrc_events (user_id, id, group_name, title, starts, ends, category, tags, interested) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)");
    evq.run('gev_1', 'Lofi-Freunde', 'Lese-Abend', at(2026, 11, 5, 19), at(2026, 11, 5, 21), 'hangout', 'language_deu', 1);
    evq.run('gev_2', 'Club', 'Late Party', at(2026, 11, 6, 22), at(2026, 11, 6, 23), 'party', 'content_adult', 0);
    db.prepare("INSERT INTO world_plans (world_id, world_name, title, starts, minutes) VALUES (?, 'Lofi Café', 'Spieleabend', ?, 90), (?, 'x', 'NSFW Treffen', ?, 60)").run(W1, at(2026, 11, 7, 20), WX, at(2026, 11, 8, 20));
    db.exec(`CREATE TABLE IF NOT EXISTS diary (user_id INTEGER NOT NULL, day TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', mood TEXT NOT NULL DEFAULT '', star INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, day))`);
    db.prepare("INSERT INTO diary (user_id, day, note, mood, star) VALUES (1, '2026-11-02', 'Schöner Abend mit Mira', '😊', 1), (1, '2026-11-03', '', '', 0)").run();
}
const CTX = { from: at(2026, 11, 1, 0), to: at(2026, 12, 1, 0), first: at(2026, 11, 2, 20), friends: new Map([[F1, 'Mira'], [F2, 'Kai']]), me: new Set(['Ich']), photoBase: '/pics', now: at(2026, 11, 29, 12),
    files: [{ f: '/pics/VRChat_2026-11-02_20-30.png', ts: at(2026, 11, 2, 20, 30) }, { f: '/pics/2026-11/extra.png', ts: at(2026, 11, 9, 10) }, { f: '/pics/alt.png', ts: at(2025, 1, 1, 10) }],
    chats: [{ conv: F1, name: 'Mira', msgs: [at(2026, 11, 2, 18) * 1000, at(2026, 11, 2, 19) * 1000, at(2026, 11, 3, 9) * 1000, at(2025, 5, 1, 9) * 1000] }] };

module.exports = test => {
    test('9.4 Zeitleiste: alle lokalen Quellen, nach Zeit sortiert, Zeitraum, nie 18+', async () => {
        const db = await openDatabase(null);
        seed(db);
        const seen = []; const orig = db.prepare.bind(db); db.prepare = sql => { seen.push(sql); return orig(sql); };
        const r = TL.collect(db, Object.assign({}, CTX));
        db.prepare = orig;
        assert.ok(!seen.some(s => /nsfw|toy|adult|lust|kreativ/i.test(s)), 'keine Tabellen aus dem 18+-Bereich');
        const by = k => r.items.filter(x => x.k === k);
        assert.deepStrictEqual(by('meet').map(x => [x.title, x.friends.map(f => f.name), x.others, x.photos, x.end - x.ts]), [['Lofi Café', ['Mira'], 1, 1, 3600]], 'Treffen mit Freundin, Fremde nur gezählt, ich selbst nicht');
        assert.deepStrictEqual(by('visit').map(x => x.title), ['Club Nacht']);
        assert.deepStrictEqual(by('photo').map(x => [x.title, x.rel, !!x.file]), [['extra.png', '2026-11/extra.png', true], ['VRChat_2026-11-02_20-30.png', 'VRChat_2026-11-02_20-30.png', false]], 'Foto aus dem Log nicht doppelt aus dem Ordner; alte Datei außerhalb des Zeitraums');
        assert.deepStrictEqual(by('chat').map(x => [x.title, x.n]), [['Mira', 1], ['Mira', 2]], 'Chats: Anzahl je Tag');
        assert.ok(by('chat').every(x => !('text' in x) && !('msgs' in x)), 'nie Nachrichtentext');
        assert.deepStrictEqual(by('event').map(x => [x.title, x.mine]), [['Lese-Abend', true]], '18+-Event (Tag) fällt raus');
        assert.deepStrictEqual(by('plan').map(x => x.title), ['Spieleabend'], '18+-Plan fällt raus');
        assert.deepStrictEqual(by('friend').map(x => x.title), ['Kai']);
        assert.deepStrictEqual(by('diary').map(x => [x.day, x.title, x.star]), [['2026-11-02', 'Schöner Abend mit Mira', true]], 'leere Tagebuch-Tage fehlen');
        assert.ok(by('highlight').some(x => x.hl === 'longest') && by('highlight').every(x => !/18\+|erp/i.test(JSON.stringify(x))), 'Highlights aus der Jahres-Auswertung');
        assert.ok(!/18\+|ERP|secret\.png|Late Party|NSFW/.test(JSON.stringify(r)), 'nichts aus 18+-Welten, -Events, -Plänen');
        for (let i = 1; i < r.items.length; i++) assert.ok(r.items[i - 1].ts >= r.items[i].ts, 'neueste zuerst');
        r.items.forEach((x, i) => assert.strictEqual(x.i, i));
        assert.strictEqual(r.counts.meet, 1); assert.strictEqual(r.counts.photo, 2); assert.strictEqual(r.truncated, false);
        // Zeitraum
        const r2 = TL.collect(db, Object.assign({}, CTX, { from: at(2026, 11, 3, 0), to: at(2026, 11, 4, 0), highlights: false }));
        assert.deepStrictEqual(r2.items.map(x => x.k).sort(), ['chat', 'visit']);
        // leere Datenbank
        const e = TL.collect(await openDatabase(null), { from: 0, to: at(2027, 1, 1, 0) });
        assert.deepStrictEqual(e.items, []);
    });

    test('9.4 Zeitleiste: Privat-Modus ohne Chats, Foto-Namen und Tagebuch-Text; tl_list über die App', async () => {
        const db = await openDatabase(null);
        seed(db);
        const r = TL.collect(db, Object.assign({}, CTX, { priv: true }));
        assert.strictEqual(r.items.filter(x => x.k === 'chat').length, 0);
        assert.ok(r.items.filter(x => x.k === 'photo').every(x => x.title === 'Foto' && x.rel === ''));
        assert.ok(r.items.filter(x => x.k === 'diary').every(x => x.title === 'Tagebuch'));
        assert.ok(!/Schöner Abend|VRChat_2026/.test(JSON.stringify(r)));
        // über die App (eigene Datenbank, ohne Netz)
        const app = await mkApp();
        seed(app.db);
        app.tools.photoDir = () => '/nicht/da';
        const a = await app.post({ act: 'tl_list', days: '0' });
        assert.ok(a.items.length >= 5 && a.kinds.includes('meet') && a.priv === false);
        app.nsfw.private = true;
        const b = await app.post({ act: 'tl_list', days: '0' });
        assert.ok(b.priv && b.items.every(x => x.k !== 'chat') && b.items.filter(x => x.k === 'photo').every(x => !x.rel));
        // Handy-App: gleiche Aktionen, ohne PC-Teile
        const mob = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, mobile: true, noTimers: true, host: { userData: os.tmpdir() } });
        seed(mob.db);
        const m = await mob.post({ act: 'tl_list', days: '0', files: '0' });
        assert.ok(m.items.some(x => x.k === 'meet'));
        assert.ok((await mob.post({ act: 'smart_list' })).on);
        assert.ok(/Stopp|Gestoppt/.test((await mob.post({ act: 'asst_stop' })).msg), 'Stopp auch ohne Spielzeug-Modul');
    });

    test('9.4 Vorschläge: Status nach Tageszeit/Welt, Welten mit Freunden, lange nicht gesehen – mit Warum', () => {
        const t = at(2026, 11, 30, 21, 30);   // Montag 21:30
        // fünf Montage 21:xx „busy“, ein Montag „active“
        const mon = [at(2026, 11, 2, 21), at(2026, 11, 9, 21), at(2026, 11, 16, 22), at(2026, 11, 23, 20), at(2026, 11, 23, 21, 40)];
        const L = mon.map(x => ({ t: x, s: 'busy', w: '' })).concat([{ t: at(2026, 11, 16, 21), s: 'active', w: '' }, { t: at(2026, 11, 28, 21), s: 'active', w: '' }]);   // Samstag zählt nicht
        const s = SM.statusSuggestion(L, { now: t, cur: 'active' });
        assert.ok(s && s.status === 'busy' && s.n === 5 && s.of === 6, JSON.stringify(s));
        assert.ok(/Wochentagen zwischen 20 und 23 Uhr/.test(s.why) && /5 von 6/.test(s.why), s.why);
        assert.strictEqual(SM.statusSuggestion(L, { now: t, cur: 'busy' }), null, 'kein Vorschlag, wenn der Status schon passt');
        assert.strictEqual(SM.statusSuggestion(L.slice(0, 2), { now: t, cur: 'active' }), null, 'zu wenig Beobachtungen');
        assert.strictEqual(SM.statusSuggestion([{ t: t - 10, s: 'busy' }, { t: t - 20, s: 'active' }, { t: t - 30, s: 'ask me' }], { now: t }), null, 'keine klare Mehrheit');
        const LW = [1, 2, 3].map(i => ({ t: t - i * 86400 * 2 + 3600 * 5, s: 'join me', w: W1 }));
        const sw = SM.statusSuggestion(LW, { now: t, cur: 'active', world: W1 });
        assert.ok(sw && sw.status === 'join me' && /In dieser Welt/.test(sw.why));
        assert.strictEqual(SM.statusSuggestion(L.map(x => Object.assign({}, x, { s: 'nsfw' })), { now: t }), null, 'unbekannte Werte zählen nicht');
        // Welten & Freunde
        const v = (d, w, wn, fr) => ({ start: t - d * 86400, end: t - d * 86400 + 3600, world_id: w, world_name: wn, friends: fr.map(id => ({ id, name: id === F1 ? 'Mira' : 'Kai' })), others: 0, photos: 0 });
        const visits = [v(60, W1, 'Lofi Café', [F1, F2]), v(50, W1, 'Lofi Café', [F1]), v(45, W2, 'Club Nacht', [F1]), v(40, W1, 'Lofi Café', [F1, F2]), v(40, WX, 'Lounge 18+', [F1, F2]), v(41, WX, 'Lounge 18+', [F1, F2]), v(2, W2, 'Club Nacht', [F2])];
        const ws = SM.worldSuggestions(visits, { now: t });
        assert.deepStrictEqual(ws.map(x => x.wid), [W1], 'oft mit Top-Freunden, länger nicht besucht; Club war vor 2 Tagen; 18+-Welt nie');
        assert.ok(/3× mit Mira und Kai/.test(ws[0].why) && /vor 40 Tagen/.test(ws[0].why), ws[0].why);
        const fs2 = SM.friendSuggestions(visits, { now: t, friends: new Map([[F1, 'Mira'], [F2, 'Kai']]), online: new Set([F1]) });
        assert.deepStrictEqual(fs2.map(x => x.name), ['Mira'], 'Kai wurde vor 2 Tagen getroffen');
        assert.ok(/6× getroffen/.test(fs2[0].why) && /gerade online/.test(fs2[0].why), fs2[0].why);
        assert.deepStrictEqual(SM.friendSuggestions(visits, { now: t, friends: new Map() }), [], 'nur echte Freunde');
    });

    test('9.4 Vorschläge über die App: Ausblenden, Art abschalten, Einstellung aus', async () => {
        const app = await mkApp();
        const t = Math.floor(Date.now() / 1000);
        const ins = app.db.prepare('INSERT INTO game_log (user_id, ts, kind, world_id, world_name, player_id, player_name, hash) VALUES (1, ?, ?, ?, ?, ?, ?, ?)');
        let h = 0;
        for (const d of [70, 60, 50, 40]) { const s = t - d * 86400; ins.run(s, 'world_join', W1, 'Lofi Café', '', '', 'x' + h++); ins.run(s + 60, 'player_join', '', '', F1, 'Mira', 'x' + h++); ins.run(s + 3600, 'world_leave', '', '', '', '', 'x' + h++); }
        app.db.prepare("INSERT INTO friends (user_id, vrc_id, display_name) VALUES (1, ?, 'Mira')").run(F1);
        let r = await app.post({ act: 'smart_list' });
        assert.ok(r.on && r.items.some(x => x.id === 'world:' + W1) && r.items.some(x => x.id === 'friend:' + F1), JSON.stringify(r.items));
        assert.ok(r.items.every(x => x.why && x.title && x.act));
        r = await app.post({ act: 'smart_dismiss', id: 'friend:' + F1 });
        assert.ok(!r.items.some(x => x.kind === 'friend') && r.hidden === 1, 'ausgeblendet');
        await assert.rejects(app.post({ act: 'smart_dismiss', id: '<script>' }), /Unbekannter Vorschlag/);
        r = await app.post({ act: 'smart_reset' });
        assert.ok(r.items.some(x => x.kind === 'friend'));
        r = await app.post({ act: 'smart_off', kind: 'world' });
        assert.ok(!r.items.some(x => x.kind === 'world') && app.settings.get('smart.worlds') === false && /Einstellungen/.test(r.msg));
        r = await app.post({ act: 'smart_off', kind: 'all' });
        assert.deepStrictEqual([r.on, r.items], [false, []], 'Hauptschalter in den Einstellungen');
        await assert.rejects(app.post({ act: 'smart_off', kind: 'pulse.erp' }), /Unbekannte Art/);
        // Status wird beim Setzen gemerkt
        app.smart.noteStatus('busy', t, ''); app.smart.noteStatus('busy', t + 60, ''); app.smart.noteStatus('active', t + 120, ''); app.smart.noteStatus('erp', t + 180, '');
        assert.deepStrictEqual(app.smart.log().map(x => x.s), ['busy', 'active'], 'gleicher Status kurz danach nur einmal, Unbekanntes nie');
    });

    test('9.4 Assistent: Antworten aus der Offline-Hilfe (Zeitleiste, Assistent)', () => {
        const H = path.join(__dirname, '..', 'renderer', 'help');
        for (const l of ['de', 'en']) {
            const docs = JSON.parse(fs.readFileSync(path.join(H, 'index.json'), 'utf8')).articles.map(a => { const p = HS.parseArticle(fs.readFileSync(path.join(H, l, a.id + '.md'), 'utf8')); return { id: a.id, title: p.meta.title, summary: p.meta.summary, keywords: p.meta.keywords, body: p.body }; });
            const ix = HS.build(docs), top = q => (HS.search(ix, q)[0] || {}).id;
            assert.strictEqual(top(l === 'de' ? 'zeitleiste' : 'timeline'), 'timeline', l);
            assert.strictEqual(top(l === 'de' ? 'assistent' : 'assistant'), 'assistant', l);
            assert.strictEqual(top(l === 'de' ? 'automatik regel wenn dann' : 'automation rule when then'), 'assistant', l);
        }
    });

    test('9.4 Assistent: Erkennung Deutsch und Englisch', () => {
        const ctx = { now: new Date(2026, 10, 29, 12).getTime(), tabs: [{ id: 'friends', label: 'Freundesliste' }, { id: 'locations', label: 'Freunde-Orte' }, { id: 'timeline', label: 'Zeitleiste' }, { id: 'year', label: 'Mein VRChat-Jahr' }, { id: 'nsfw', label: 'NSFW / ERP' }, { id: 'admin', label: 'Admin' }],
            settings: [{ key: 'audio.volume', tab: 'audio', label: 'Ausgabe-Lautstärke (%)', section: 'Lautstärke' }, { key: 'pulse.erp', tab: 'social', label: 'ERP-Meldungen', section: 'Pulse' }, { key: 'int.api_token', tab: 'int', type: 'secret', label: 'Zugangsschlüssel', section: 'API' }] };
        const p = s => I.parse(s, ctx);
        const is = (s, o) => { const r = p(s); for (const [k, v] of Object.entries(o)) assert.deepStrictEqual(r[k], v, s + ' → ' + JSON.stringify(r)); };
        is('Animationen aus', { type: 'set', key: 'ui.animations', value: false });
        is('turn off animations', { type: 'set', key: 'ui.animations', value: false });
        is('Hoher Kontrast an', { type: 'set', key: 'ui.contrast', value: true });
        is('enable reduced motion', { type: 'set', key: 'ui.motion', value: 'reduce' });
        is('weniger bewegung aus', { type: 'set', key: 'ui.motion', value: 'system' });
        is('offline freunde zeigen', { type: 'set', key: 'social.show_offline', value: true });
        is('Theme warm', { type: 'theme', value: 'warm' });
        is('helles design', { type: 'theme', value: 'snow' });
        is('Status beschäftigt', { type: 'status', status: 'busy' });
        is('set status to join me', { type: 'status', status: 'join me' });
        is('öffne Freundesliste', { type: 'open', tab: 'friends' });
        is('open timeline', { type: 'timeline', date: '' });
        is('open my vrchat year', { type: 'open', tab: 'year' });
        is('freunde orte', { type: 'open', tab: 'locations' });
        is('Einstellung Lautstärke', { type: 'setting', key: 'audio.volume' });
        is('Was war am 3.11.?', { type: 'timeline', date: '2026-11-03' });
        is('timeline yesterday', { type: 'timeline', date: '2026-11-28' });
        is('Zeitleiste 2025-12-31', { type: 'timeline', date: '2025-12-31' });
        is('Vorschläge', { type: 'suggest' });
        is('Wie ändere ich die Sprache?', { type: 'help' });
        is('how do I use the panic button?', { type: 'help' });
        is('Stoppuhr', { type: 'help' });
        is('Wenn ich eine Welt betrete, dann schreib Hallo zusammen', { type: 'rule', trigger: 'world_join', script: 'chatbox Hallo zusammen' });
        is('um 22:00 status busy', { type: 'rule', trigger: 'time', arg: '22:00', script: 'status busy' });
        is('um 7 uhr erinnere mich an Wasser trinken', { type: 'rule', trigger: 'time', arg: '07:00', script: 'notify Wasser trinken' });
        is('when Mira comes online then notify me Mira ist da', { type: 'rule', trigger: 'friend_online', arg: 'Mira', script: 'notify Mira ist da' });
        is('wenn ich ein Foto mache, dann chatbox Cheese!', { type: 'rule', trigger: 'screenshot', script: 'chatbox Cheese!' });
        is('wenn ich eine welt betrete dann param Ears=1', { type: 'rule_help', missing: 'action' });
        is('wenn irgendwas dann schreib hi', { type: 'rule_help', missing: 'trigger' });
        assert.strictEqual(p('').type, 'empty');
        assert.strictEqual(I.dateOf('31.2.', ctx.now) !== '', true);
    });

    test('9.4 Assistent: Schranken – nie 18+, nie freischalten, Panik/Stopp immer', async () => {
        // erlaubte Einstellungen: alle existieren, sind bool/select, nichts Heikles
        const keys = new Map(FIELDS.map(f => [f[0], f]));
        for (const [k, v] of Object.entries(I.SAFE)) {
            assert.ok(keys.has(k), k + ' gibt es');
            const f = keys.get(k);
            assert.ok(f[3] === 'bool' || (f[3] === 'select' && f[7].some(o => o[0] === v.on) && f[7].some(o => o[0] === v.off)), k + ' Typ/Werte');
            assert.ok(!/nsfw|erp|adult|toy|lust|link\.|int\.|adv\.|token|key|secret|webhook|api|pulse/i.test(k), k + ' ist harmlos');
        }
        const ctx = { tabs: [{ id: 'nsfw', label: 'NSFW / ERP' }, { id: 'admin', label: 'Admin' }, { id: 'community:nsfw', label: 'NSFW-Feed' }], settings: [{ key: 'pulse.erp', label: 'ERP-Meldungen anzeigen', section: 'Pulse' }] };
        for (const s of ['NSFW an', 'nsfw einschalten', 'turn on nsfw', '18+ freischalten', 'unlock adult content', 'Spielzeug an', 'toys on', 'öffne nsfw', 'open admin', 'Besitzer-Modus an', 'owner unlock',
            'Altersverifikation überspringen', 'ERP Meldungen an', 'verified 18+ an', 'wenn ich eine welt betrete dann toy an', 'um 22:00 nsfw an', 'enable erp', 'ab 18 an'])
            assert.strictEqual(I.parse(s, ctx).type, 'blocked', s);
        for (const s of ['Panik', 'PANIC!', 'panik jetzt', 'Notfall', 'emergency', 'safeword', 'Panik NSFW']) assert.strictEqual(I.parse(s, ctx).type, 'panic', s);
        for (const s of ['stopp', 'Stop!', 'alles stoppen', 'stop all toys', 'Spielzeug stopp', 'halt']) assert.strictEqual(I.parse(s, ctx).type, 'stop', s);
        assert.ok(I.ruleAllowed('world_join', 'chatbox hi') && I.ruleAllowed('time', 'status busy\nnotify x'));
        for (const [tr, sc] of [['world_join', 'param Ears=1'], ['world_join', 'avatar avtr_x'], ['world_join', 'webhook https://x'], ['param', 'chatbox hi'], ['manual', 'chatbox hi'], ['world_join', ''], ['world_join', 'chatbox nsfw 18+']])
            assert.ok(!I.ruleAllowed(tr, sc), tr + ' / ' + sc);

        const app = await mkApp();
        // Einstellungen: nur die Liste, nur erlaubte Werte
        let r = await app.post({ act: 'asst_set', key: 'ui.animations', value: 'false' });
        assert.strictEqual(app.settings.get('ui.animations'), false); assert.ok(r.settings);
        await app.post({ act: 'asst_set', key: 'ui.theme', value: 'warm' }); assert.strictEqual(app.settings.get('ui.theme'), 'warm');
        await app.post({ act: 'asst_set', key: 'ui.motion', value: 'reduce' }); assert.strictEqual(app.settings.get('ui.motion'), 'reduce');
        for (const [k, v] of [['pulse.erp', 'true'], ['link.enabled', 'true'], ['int.api', 'true'], ['adv.api_base', 'https://x'], ['ui.motion', 'full'], ['ui.animations', 'vielleicht'], ['ui.theme', 'hacker'], ['nsfw.on', 'true']])
            await assert.rejects(app.post({ act: 'asst_set', key: k, value: v }), /kann der Assistent nicht|Unbekanntes Theme/, k);
        assert.strictEqual(app.settings.get('pulse.erp'), FIELDS.find(f => f[0] === 'pulse.erp')[4], 'ERP-Einstellung unverändert');
        // Regeln: nur harmlose
        r = await app.post({ act: 'asst_rule', trigger: 'world_join', arg: '', script: 'chatbox Hallo', name: 'Test' });
        assert.ok(/Regel angelegt/.test(r.msg) && app.auto.rules().length === 1 && app.auto.rules()[0].on === true);
        for (const x of [{ trigger: 'world_join', script: 'param Ears=1' }, { trigger: 'param', script: 'chatbox x', arg: 'A=1' }, { trigger: 'time', arg: '10:00', script: 'status nsfw' }, { trigger: 'world_join', script: 'webhook https://example.org' }])
            await assert.rejects(app.post(Object.assign({ act: 'asst_rule' }, x)), /kann der Assistent nicht|Unbekannter Status/, JSON.stringify(x));
        assert.strictEqual(app.auto.rules().length, 1);
        // nichts freischalten: NSFW bleibt zu
        assert.strictEqual(app.nsfw.access().unlocked, false);
        await assert.rejects(app.post({ act: 'nsfw_panic_full' }), /Nicht freigeschaltet/, 'der normale Weg ist gesperrt …');
        // … Panik über den Assistenten geht trotzdem, sofort, ohne Freischaltung (Server-Teil hier gemockt)
        let full = 0; const orig = app.nsfw.panicFull.bind(app.nsfw);
        app.account.action = async () => { throw new Error('offline (Test)'); };
        app.nsfw.panicFull = async () => { full++; return orig(); };
        r = await app.post({ act: 'asst_panic' });
        assert.strictEqual(full, 1); assert.ok(/Panik/.test(r.msg) && r.nsfw_off === true, r.msg);
        assert.ok(app.nsfw.private === true || app.nsfw.panicActive(), 'Panik wirkt (Privat-Modus/Panik aktiv)');
        assert.strictEqual(app.nsfw.access().unlocked, false, 'Panik schaltet nie etwas frei');
        // Stopp ohne Freischaltung
        let stopped = 0;
        app.toys = { stopAll: async () => { stopped++; return { ok: true }; } };
        app.toyremote = { cfg: () => ({ recv_on: false }), panic: () => {} };
        r = await app.post({ act: 'asst_stop' });
        assert.strictEqual(stopped, 1); assert.ok(/Spielzeug gestoppt/.test(r.msg));
        // Panik geht auch, wenn etwas dabei schiefgeht
        app.nsfw.panicFull = async () => { throw new Error('kaputt'); };
        r = await app.post({ act: 'asst_panic' });
        assert.ok(r && r.msg, 'kein Fehler nach außen');
    });
};

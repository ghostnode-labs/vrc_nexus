'use strict';
/* 9.9.4 – VRChat-Gruppenkalender: Seiten (hasNext), Entdecken (Cursor), Prüfung von Sprachen/Tags/Serie, Bearbeiten nur mit Gruppenrecht,
 * Event ↔ Instanz, Erinnerungen nur für gefolgte Events. Nur Attrappen: VRChat = ersetzte call()-Funktion, kein Netz, keine echten Konten.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const os = require('os');
const U = require('../backend/util');
const { openDatabase } = require('../backend/db');

const G1 = 'grp_' + '1'.repeat(8) + '-1111-4111-8111-111111111111', G2 = 'grp_' + '2'.repeat(8) + '-2222-4222-8222-222222222222';
const R1 = 'grol_' + '3'.repeat(8) + '-3333-4333-8333-333333333333';
const F1 = 'file_' + '4'.repeat(8) + '-4444-4444-8444-444444444444';
const cal = n => 'cal_' + String(n).padStart(8, '0') + '-5555-4555-8555-555555555555';
const err = (code, msg) => Object.assign(new U.UserError(msg || 'Fehler ' + code), { code });

module.exports = test => {
    const Cal = require('../backend/vrccal');
    const future = Math.floor(Date.now() / 1000) + 86400;
    const base = () => ({ title: 'Musikabend', description: 'Lofi', start: new Date(future * 1000).toISOString(), end: new Date((future + 7200) * 1000).toISOString(), category: 'music', access: 'group', platforms: 'standalonewindows,android' });
    const bad = (patch, re, opts) => assert.throws(() => Cal.buildEventBody(Object.assign(base(), patch), opts), re);

    test('9.9.4 Kalender: Eingaben prüfen – Sprachen (0–3), Tags (0–5, 1–100 Zeichen), Bild, Zeiten, Serie (nur wöchentlich mit Wochentagen)', () => {
        const b = Cal.buildEventBody(Object.assign(base(), { languages: 'deu,eng', tags: '#musik, chillen', image: F1, host_early: '60', guest_early: '5', close_after: '5', overflow: '1', draft: '', notify: '1', roles: R1 }));
        assert.deepStrictEqual([b.languages, b.tags, b.imageId, b.hostEarlyJoinMinutes, b.guestEarlyJoinMinutes, b.closeInstanceAfterEndMinutes, b.usesInstanceOverflow, b.isDraft, b.sendCreationNotification, b.roleIds, b.occurrenceKind],
            [['deu', 'eng'], ['musik', 'chillen'], F1, 60, 5, 5, true, false, true, [R1], 'single']);
        assert.deepStrictEqual(Cal.buildEventBody(base()).languages, [], '0 Sprachen sind erlaubt');
        bad({ languages: 'deu,eng,fra,spa' }, /Höchstens 3 Sprachen/);
        bad({ languages: 'de' }, /Ungültiger Sprachcode/);
        bad({ tags: 'a,b,c,d,e,f' }, /Höchstens 5 Tags/);
        bad({ tags: 'x'.repeat(101) }, /höchstens 100 Zeichen/);
        bad({ title: '' }, /Titel/); bad({ title: 'x'.repeat(65) }, /64 Zeichen/);
        bad({ description: '' }, /Beschreibung/);
        bad({ category: 'quatsch' }, /Kategorie/); bad({ access: 'hidden' }, /Sichtbarkeit/); bad({ platforms: 'amiga' }, /Plattform/);
        bad({ image: 'bild.png' }, /Bild-Kennung/); bad({ host_early: '-1' }, /Gastgeber/); bad({ close_after: '2000' }, /Instanz schließen/); bad({ roles: 'admin' }, /Rolle/);
        bad({ start: new Date((Date.now() - 3600e3)).toISOString() }, /Zukunft/);
        bad({ end: new Date((future - 60) * 1000).toISOString() }, /Ende muss nach dem Beginn/);
        // Serie
        const rec = { frequency: 'weekly', interval: 2, timezone: 'Europe/Berlin', daysOfWeek: ['mo', 'FR'], end: { type: 'afterOccurrences', count: 8 } };
        const s = Cal.buildEventBody(Object.assign(base(), { kind: 'series', recurrence: rec }));
        assert.strictEqual(s.occurrenceKind, 'series');
        assert.deepStrictEqual(s.recurrence, { frequency: 'weekly', interval: 2, timezone: 'Europe/Berlin', daysOfWeek: ['MO', 'FR'], end: { type: 'afterOccurrences', count: 8 } });
        const d = Cal.buildRecurrence({ frequency: 'daily', interval: 1, timezone: 'UTC', daysOfWeek: ['MO'], end: { type: 'afterDate', date: '2026-12-31T23:59' } });
        assert.deepStrictEqual(d, { frequency: 'daily', interval: 1, timezone: 'UTC', end: { type: 'afterDate', date: '2026-12-31T23:59:00' } }, 'Wochentage nur bei „weekly“, Datum ohne Zeitzone');
        assert.strictEqual(Cal.buildRecurrence({ frequency: 'monthly', interval: 1, timezone: 'Europe/Berlin', end: { type: 'none' } }).end, undefined, 'ohne Ende = unbegrenzt');
        const rb = r => () => Cal.buildRecurrence(r), ok = { frequency: 'weekly', interval: 1, timezone: 'Europe/Berlin' };
        assert.throws(rb(Object.assign({}, ok, { frequency: 'hourly' })), /Wiederholung/);
        assert.throws(rb(Object.assign({}, ok, { interval: 0 })), /Abstand/);
        assert.throws(rb(Object.assign({}, ok, { timezone: 'Mars/Olympus' })), /Zeitzone/);
        assert.throws(rb(Object.assign({}, ok, { timezone: '' })), /Zeitzone/);
        assert.throws(rb(Object.assign({}, ok, { daysOfWeek: ['XX'] })), /Wochentag/);
        assert.throws(rb(Object.assign({}, ok, { end: { type: 'afterOccurrences', count: 0 } })), /Anzahl/);
        assert.throws(rb(Object.assign({}, ok, { end: { type: 'afterDate', date: 'morgen' } })), /Enddatum/);
        assert.throws(rb(Object.assign({}, ok, { end: { type: 'nie' } })), /Ende-Art/);
        assert.throws(() => Cal.buildEventBody(Object.assign(base(), { kind: 'series' })), /Wiederholung/, 'Serie ohne Wiederholung');
        // flache Formularfelder → Serie
        const f = Cal.buildEventBody(Object.assign(base(), { kind: 'series', rec_freq: 'weekly', rec_interval: '1', rec_tz: 'Europe/Berlin', rec_days: 'MO,WE', rec_end: 'afterDate', rec_end_date: '2027-01-31T20:00' }));
        assert.deepStrictEqual(f.recurrence.daysOfWeek, ['MO', 'WE']); assert.strictEqual(f.recurrence.end.date, '2027-01-31T20:00:00');
        // Bearbeiten: alle Felder optional
        const p = Cal.buildEventBody({ title: 'Neu' }, { partial: true });
        assert.deepStrictEqual(Object.keys(p), ['title'], 'nur gesetzte Felder');
        assert.throws(() => Cal.buildEventBody({ languages: 'a,b,c,d' }, { partial: true }), /3 Sprachen/);
        assert.deepStrictEqual(Cal.buildEventBody({ tags: '' }, { partial: true }).tags, [], 'leer = Tags entfernen');
    });

    test('9.9.4 Kalender: seitenweise laden (hasNext/totalCount) bis zur Obergrenze', async () => {
        const mk = n => Array.from({ length: n }, (_, i) => ({ id: cal(i) }));
        const all = mk(250), seen = [];
        const fn = async q => { seen.push([q.offset, q.n]); const results = all.slice(q.offset, q.offset + q.n); return { results, hasNext: q.offset + q.n < all.length, totalCount: all.length }; };
        let r = await Cal.paged(fn, { date: 'x' });
        assert.deepStrictEqual([r.items.length, r.total, r.truncated], [250, 250, false]);
        assert.deepStrictEqual(seen, [[0, 100], [100, 100], [200, 100]]);
        r = await Cal.paged(fn, {}, 150);
        assert.deepStrictEqual([r.items.length, r.truncated], [150, true], 'Obergrenze');
        // ältere Antwortform: reine Liste
        r = await Cal.paged(async q => q.offset ? [] : mk(40), {});
        assert.strictEqual(r.items.length, 40);
    });

    async function mkApp() {
        const { NexusApp } = require('../backend/app');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir() } });
        app.game.osc.stopListen();
        app.vrc.account = () => ({ vrc_id: 'usr_me', cookie_jar: {} });
        return app;
    }

    test('9.9.4 Kalender: Aktualisieren holt alle Seiten, speichert Zusatzfelder; Anzeige mit Freunden/Instanzen/Besitzer/Serie', async () => {
        const app = await mkApp();
        const t0 = Math.floor(Date.now() / 1000) + 3600, iso = s => new Date(s * 1000).toISOString();
        const ev = i => ({ id: cal(i), ownerId: G1, title: 'E' + i, description: 'd', startsAt: iso(t0 + i * 60), endsAt: iso(t0 + i * 60 + 3600), category: 'music', accessType: 'public', interestedUserCount: 3,
            platforms: ['android'], languages: ['deu'], tags: ['t1'] });
        const monthCalls = [];
        app.vrc.call = async (acc, m, p, q) => {
            if (p === '/users/usr_me/groups') return [{ groupId: G1, name: 'Sylvan' }];
            if (p === '/calendar') { monthCalls.push(q.offset); const off = q.offset || 0; if (!/-01T/.test(q.date)) throw new Error('Monat'); if (!monthCalls.first) monthCalls.first = q.date;
                if (q.date !== monthCalls.first) return { results: [], hasNext: false };
                const rows = Array.from({ length: 230 }, (_, i) => ev(i + 1)).slice(off, off + q.n);
                rows[0] && Object.assign(rows[0], { interestedFriendCount: 4, linkedInstanceCount: 2, ownerName: 'Sylvan Clan', ownerIconUrl: 'https://x.test/i.png', featured: true, occurrenceKind: 'series',
                    recurrence: { frequency: 'weekly', interval: 1, timezone: 'Europe/Berlin', daysOfWeek: ['FR'] }, imageId: F1, roleIds: [R1] });
                return { results: rows, hasNext: off + q.n < 230, totalCount: 230 }; }
            if (p === '/calendar/following') return { results: [], hasNext: false };
            throw new Error('unerwartet ' + p);
        };
        const r = await app.post({ act: 'calendar', refresh: 1 }, {});
        assert.strictEqual(r.events.length, 230, 'mehr als 100 Events');
        const e = r.events.find(x => x.title === 'E1');
        assert.deepStrictEqual([e.friends, e.linked, e.owner, e.owner_icon, e.featured, e.kind, e.image_id, e.roles], [4, 2, 'Sylvan Clan', 'https://x.test/i.png', true, 'series', F1, [R1]]);
        assert.deepStrictEqual([e.rec.frequency, e.rec.days], ['weekly', ['FR']]);
        assert.ok(r.langs.deu, 'Sprachliste für das Formular');
        app.tools.stop();
    });

    test('9.9.4 Kalender: Entdecken – Filter, Cursor-Seiten, Hervorgehobene, Suche, Rückfall bei fehlendem Endpunkt', async () => {
        const app = await mkApp(), calls = [];
        const t0 = Math.floor(Date.now() / 1000) + 600, iso = s => new Date(s * 1000).toISOString();
        const ev = (i, extra) => Object.assign({ id: cal(i), ownerId: G2, ownerName: 'Fremde Gruppe', title: 'D' + i, description: '<b>x</b>', startsAt: iso(t0), endsAt: iso(t0 + 3600), category: 'dance', accessType: 'public', interestedUserCount: 9 }, extra || {});
        let mode = 'ok';
        app.vrc.call = async (acc, m, p, q) => {
            calls.push([p, JSON.stringify(q)]);
            if (mode === '404') throw err(404, 'Nicht gefunden.');
            if (p === '/calendar/discover') return q.nextCursor === 'CUR1' ? { results: [ev(3)] } : { results: [ev(1), ev(2)], nextCursor: 'CUR1' };
            if (p === '/calendar/featured') return { results: [ev(4, { featured: true })], hasNext: false, totalCount: 1 };
            if (p === '/calendar/search') return { results: [ev(5)], hasNext: true, totalCount: 40 };
            throw new Error('unerwartet ' + p);
        };
        let d = await app.post({ act: 'cal_discover', scope: 'live', categories: 'music,dance', tags: '#fair, vrc_x', min_interest: '5', offset_min: '60', n: '2' }, {});
        assert.deepStrictEqual(JSON.parse(calls[0][1]), { scope: 'live', n: 2, categories: 'music,dance', tags: 'fair,vrc_x', minimumInterestCount: 5 }, 'offset nur bei „bald“');
        assert.deepStrictEqual([d.items.length, d.cursor, d.more, d.items[0].owner, d.items[0].group], [2, 'CUR1', true, 'Fremde Gruppe', G2]);
        d = await app.post({ act: 'cal_discover', scope: 'upcoming', offset_min: '60', cursor: 'CUR1' }, {});
        const q = JSON.parse(calls[1][1]);
        assert.deepStrictEqual([q.nextCursor, q.upcomingOffsetMinutes, q.scope], ['CUR1', 60, 'upcoming']);
        assert.deepStrictEqual([d.items.length, d.more, d.cursor], [1, false, ''], 'letzte Seite');
        d = await app.post({ act: 'cal_discover', scope: 'quatsch' }, {});
        assert.strictEqual(JSON.parse(calls[2][1]).scope, 'upcoming', 'unbekannter Zeitraum → bald');
        await assert.rejects(app.post({ act: 'cal_discover', categories: 'nix' }, {}), /Kategorie/);
        await assert.rejects(app.post({ act: 'cal_discover', cursor: 'a b<c>' }, {}), /Seiten-Zeiger/);
        d = await app.post({ act: 'cal_featured', date: '2026-12-15' }, {});
        assert.deepStrictEqual([calls[calls.length - 1][0], JSON.parse(calls[calls.length - 1][1]).date, d.items[0].featured], ['/calendar/featured', '2026-12-01T00:00:00Z', true]);
        await assert.rejects(app.post({ act: 'cal_search', q: 'a' }, {}), /2 Zeichen/);
        d = await app.post({ act: 'cal_search', q: 'game night', offset: '0', n: '10' }, {});
        const sq = JSON.parse(calls[calls.length - 1][1]);
        assert.deepStrictEqual([sq.searchTerm, typeof sq.utcOffset, sq.n, sq.offset, d.more, d.next, d.total], ['game night', 'number', 10, 0, true, 1, 40]);
        mode = '404';
        d = await app.post({ act: 'cal_discover' }, {});
        assert.ok(d.unavailable && d.items.length === 0 && /Gruppen-Events/.test(d.msg), 'Endpunkt fehlt → freundlicher Hinweis, App läuft weiter');
        assert.ok((await app.post({ act: 'cal_search', q: 'abc' }, {})).unavailable);
        app.tools.stop();
    });

    test('9.9.4 Kalender: nächstes Event je Gruppe (404 = keins), Rollen, Event neu laden, ICS-Rückfall', async () => {
        const app = await mkApp();
        const t0 = Math.floor(Date.now() / 1000) + 600, iso = s => new Date(s * 1000).toISOString();
        app.vrc.call = async (acc, m, p, q) => {
            if (p === '/users/usr_me/groups') return [{ groupId: G1, name: 'Eins' }, { groupId: G2, name: 'Zwei' }];
            if (p === '/calendar/' + G1 + '/next') return { id: cal(1), ownerId: G1, title: 'Nächstes', startsAt: iso(t0), endsAt: iso(t0 + 60), description: 'x', category: 'other', accessType: 'group' };
            if (p === '/calendar/' + G2 + '/next') throw err(404);
            if (p === '/groups/' + G1 + '/roles') return [{ id: R1, name: 'Mitglied' }];
            if (p === '/calendar/' + G1 + '/' + cal(1)) return { id: cal(1), ownerId: G1, title: 'Neu geladen', startsAt: iso(t0), endsAt: iso(t0 + 60), description: 'y', category: 'other', accessType: 'group', interestedUserCount: 12 };
            if (p === '/calendar/' + G1 + '/' + cal(2)) throw err(404);
            throw new Error('unerwartet ' + p);
        };
        const n = await app.post({ act: 'cal_next_all' }, {});
        assert.deepStrictEqual(n.items.map(e => [e.title, e.group_name]), [['Nächstes', 'Eins']], 'Gruppe ohne nächstes Event wird übersprungen');
        assert.strictEqual((await app.post({ act: 'cal_next', group: G2 }, {})).event, null);
        assert.strictEqual((await app.post({ act: 'cal_next', group: G1 }, {})).event.title, 'Nächstes');
        assert.deepStrictEqual((await app.post({ act: 'cal_roles', group: G1 }, {})).roles, [{ id: R1, name: 'Mitglied' }]);
        const r = await app.post({ act: 'cal_reload', group: G1, id: cal(1) }, {});
        assert.deepStrictEqual([r.event.title, r.event.interested], ['Neu geladen', 12]);
        assert.strictEqual(app.vrc.calendarList().find(e => e.id === cal(1)).title, 'Neu geladen', 'Zwischenspeicher aktualisiert');
        assert.ok((await app.post({ act: 'cal_reload', group: G1, id: cal(2) }, {})).gone, '404 → Event gibt es nicht mehr');
        // eigener ICS-Export für ein einzelnes Event
        const ics = app.vrc.calendarIcs(cal(1));
        assert.ok(ics.includes('UID:' + cal(1)) && (ics.match(/BEGIN:VEVENT/g) || []).length === 1);
        app.tools.stop();
    });

    test('9.9.4 Kalender: Bearbeiten (PUT …/event) nur mit Gruppenrecht group-calendar-manage; Erstellen mit Serie/Entwurf', async () => {
        const app = await mkApp(), calls = [];
        const t0 = Math.floor(Date.now() / 1000) + 600, iso = s => new Date(s * 1000).toISOString();
        let perms = [];
        app.vrc.call = async (acc, m, p, q, b) => {
            calls.push([m, p, b]);
            if (p === '/users/usr_me/groups') return [{ groupId: G1, name: 'Eins', ownerId: 'usr_other' }];
            if (p === '/users/usr_me/groups/permissions') return { [G1]: perms };
            if (m === 'PUT' && p === '/calendar/' + G1 + '/' + cal(1) + '/event') return {};
            if (m === 'POST' && p === '/calendar/' + G1 + '/event') return { id: cal(9) };
            if (m === 'GET' && p === '/calendar/' + G1 + '/' + cal(1)) return { id: cal(1), ownerId: G1, title: 'Umbenannt', startsAt: iso(t0), endsAt: iso(t0 + 60), description: 'z', category: 'other', accessType: 'group' };
            if (p === '/calendar' || p === '/calendar/following') return { results: [], hasNext: false };
            throw new Error('unerwartet ' + m + ' ' + p);
        };
        const upd = { group: G1, id: cal(1), title: 'Umbenannt', languages: 'deu', tags: 'a,b' };
        await assert.rejects(app.post(Object.assign({ act: 'cal_update' }, upd), {}), /group-calendar-manage/);
        assert.ok(!calls.some(c => c[0] === 'PUT'), 'ohne Recht kein PUT');
        perms = ['group-calendar-manage'];
        const r = await app.post(Object.assign({ act: 'cal_update' }, upd), {});
        const put = calls.find(c => c[0] === 'PUT');
        assert.deepStrictEqual(put[2], { title: 'Umbenannt', languages: ['deu'], tags: ['a', 'b'] }, 'nur gesetzte Felder + Auswahl');
        assert.match(r.msg, /aktualisiert/);
        assert.strictEqual(app.vrc.calendarList().length, 1, 'Zwischenspeicher nach dem Bearbeiten neu geladen');
        perms = ['*']; calls.length = 0;
        await app.post({ act: 'cal_update', group: G1, id: cal(1) }, {}).then(() => assert.fail('leer'), e => assert.match(e.message, /nichts geändert/));
        await assert.rejects(app.post({ act: 'cal_update', group: G1, id: cal(1), languages: 'a,b,c,d' }, {}), /3 Sprachen/, 'Prüfung vor dem Senden');
        assert.ok(!calls.some(c => c[0] === 'PUT'));
        // Erstellen: Serie + Entwurf
        const c = await app.post({ act: 'cal_create', group: G1, title: 'Serie', description: 'wöchentlich', start: iso(t0), end: iso(t0 + 3600), category: 'music', access: 'public', platforms: 'android', draft: '1',
            kind: 'series', rec_freq: 'weekly', rec_interval: '1', rec_tz: 'Europe/Berlin', rec_days: 'FR', rec_end: 'afterOccurrences', rec_count: '6', languages: 'eng', notify: '' }, {});
        const post = calls.find(x => x[0] === 'POST');
        assert.deepStrictEqual([post[2].occurrenceKind, post[2].isDraft, post[2].recurrence, post[2].languages, post[2].sendCreationNotification], ['series', true, { frequency: 'weekly', interval: 1, timezone: 'Europe/Berlin', daysOfWeek: ['FR'], end: { type: 'afterOccurrences', count: 6 } }, ['eng'], false]);
        assert.match(c.msg, /Entwurf/);
        app.tools.stop();
    });

    test('9.9.4 Kalender: Event ↔ Instanz – Instanz mit calendarEntryId erstellen, „Beitreten“ findet verknüpfte Instanzen', async () => {
        const app = await mkApp(), bodies = [];
        const W = 'wrld_' + '6'.repeat(8) + '-6666-4666-8666-666666666666';
        app.vrc.call = async (acc, m, p, q, b) => {
            if (m === 'POST' && p === '/instances') { bodies.push(b); return { location: W + ':12345~group(' + G1 + ')~region(eu)' }; }
            if (p === '/groups/' + G1 + '/instances') return [{ location: W + ':111~group(' + G1 + ')~region(eu)', world: { id: W, name: 'Halle', capacity: 40 }, memberCount: 5, calendarEntryId: cal(1) },
                { location: W + ':222~group(' + G1 + ')~region(eu)', world: { id: W, name: 'Halle', capacity: 40 }, memberCount: 2, calendarEntryId: null }];
            throw new Error('unerwartet ' + p);
        };
        await app.post({ act: 'instance_create', world: W, type: 'group', group: G1, access: 'members', calendar_entry: cal(1) }, {});
        assert.strictEqual(bodies[0].calendarEntryId, cal(1));
        await app.post({ act: 'instance_create', world: W, type: 'group', group: G1, access: 'members', calendar_entry: 'quatsch' }, {});
        assert.ok(!('calendarEntryId' in bodies[1]), 'ungültige Kennung wird nicht gesendet');
        let j = await app.post({ act: 'cal_join', group: G1, id: cal(1) }, {});
        assert.deepStrictEqual([j.linked, j.items.length, j.items[0].users], [true, 1, 5]);
        j = await app.post({ act: 'cal_join', group: G1, id: cal(7) }, {});
        assert.deepStrictEqual([j.linked, j.items.length], [false, 2], 'ohne Verknüpfung: offene Gruppen-Instanzen');
        app.tools.stop();
    });

    test('9.9.4 Kalender: Erinnerungen nur für gefolgte Events (Standard), umschaltbar', () => {
        const { Insights } = require('../backend/insights');
        const now = Math.floor(Date.now() / 1000), alerts = [];
        const set = { 'notify.events': true, 'notify.event_minutes': 15, 'notify.anniversary': false };
        const app = { settings: { get: k => set[k] }, tools: { alert: (t) => alerts.push(t) },
            vrc: { calendarList: () => [{ id: 'a', title: 'Gefolgt', starts: now + 300, ends: now + 900, following: 1 }, { id: 'b', title: 'Nicht gefolgt', starts: now + 300, ends: now + 900, following: 0 }] } };
        let ins = new Insights(app); ins.tick();
        assert.deepStrictEqual(alerts, ['📅 Gefolgt'], 'ohne Einstellung (Standard an): nur gefolgte');
        alerts.length = 0; set['notify.events_followed'] = true; ins = new Insights(app); ins.tick();
        assert.deepStrictEqual(alerts, ['📅 Gefolgt']);
        alerts.length = 0; set['notify.events_followed'] = false; ins = new Insights(app); ins.tick();
        assert.deepStrictEqual(alerts.sort(), ['📅 Gefolgt', '📅 Nicht gefolgt'], 'aus: alle Events im Zwischenspeicher');
    });
};

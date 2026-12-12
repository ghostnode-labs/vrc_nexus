'use strict';
/* 9.9.4 Paket P3 – Instanzen, Welten, Gruppen (backend/instx.js + Aktionen in app.js): erweiterte Instanz-Optionen, Welt-Bewertung, KI-Angaben,
 * Instanz-Infos, Gruppen-Ankündigung, Galerien (18+-Sperre), Audit-Mehrfachfilter, Mitglieder-Suche, Instanz-Moderation. Alles mit Attrappen. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const U = require('../backend/util');
const IX = require('../backend/instx');

const W = 'wrld_00000000-0000-4000-8000-0000000a0001', G = 'grp_00000000-0000-4000-8000-0000000b0001', ME = 'usr_00000000-0000-4000-8000-000000000001', U2 = 'usr_00000000-0000-4000-8000-000000000002';
const CAT = 'icat_00000000-0000-4000-8000-0000000c0001', V1 = 'ivib_00000000-0000-4000-8000-0000000d0001', V2 = 'ivib_00000000-0000-4000-8000-0000000d0002', V3 = 'ivib_00000000-0000-4000-8000-0000000d0003', V4 = 'ivib_00000000-0000-4000-8000-0000000d0004';
const GAL1 = 'ggal_00000000-0000-4000-8000-0000000e0001', GAL2 = 'ggal_00000000-0000-4000-8000-0000000e0002';
const LOC = W + ':12345~group(' + G + ')~groupAccessType(members)~region(eu)';
const OPTS = { available: true, categories: [{ id: CAT, name: 'Hangout' }], vibes: [V1, V2, V3, V4].map(id => ({ id, title: id.slice(-4) })) };

module.exports = test => {
    test('9.9.4 P3: Instanz-Zusatzfelder – prüfen, nie ageGate, Gruppen-Felder nur bei Gruppen', () => {
        const x = IX.createExtras({ category: CAT, vibes: V1 + ',' + V2, display_name: ' Abend ', description: 'Hallo', languages: 'deu,eng', min_perf: 'Medium', queue: '1' }, 'group', OPTS);
        assert.deepStrictEqual(x, { categoryId: CAT, vibeIds: [V1, V2], displayName: 'Abend', description: 'Hallo', languages: ['deu', 'eng'], minimumAvatarPerformance: 'Medium', queueEnabled: true });
        assert.ok(!('ageGate' in x) && !('ageGate' in IX.createExtras({ ageGate: '1', age_gate: '1' }, 'group', OPTS)), 'ageGate wird hier nie gesetzt');
        const p = IX.createExtras({ min_perf: 'Good', queue: '1', display_name: '', description: '' }, 'public', OPTS);
        assert.deepStrictEqual(p, {}, 'Mindest-Leistung und Warteschlange nur bei Gruppen-Instanzen; leerer Name wird nicht gesendet');
        assert.throws(() => IX.createExtras({ vibes: [V1, V2, V3, V4].join(',') }, 'public', OPTS), /Höchstens 3 Stimmungen/);
        assert.throws(() => IX.createExtras({ vibes: 'ivib_00000000-0000-4000-8000-0000000d00ff' }, 'public', OPTS), /Unbekannte Stimmung/, 'nur Stimmungen aus der Liste');
        assert.throws(() => IX.createExtras({ category: 'icat_00000000-0000-4000-8000-0000000c00ff' }, 'public', OPTS), /Unbekannte Kategorie/);
        assert.throws(() => IX.createExtras({ category: 'x' }, 'public', null), /Unbekannte Kategorie/);
        assert.throws(() => IX.createExtras({ languages: 'deu,eng,fra,jpn' }, 'public'), /Höchstens 3 Sprachen/);
        assert.throws(() => IX.createExtras({ languages: 'xx' }, 'public'), /Ungültige Sprache/);
        assert.throws(() => IX.createExtras({ min_perf: 'Super' }, 'group'), /Ungültige Mindest-Leistung/);
        assert.throws(() => IX.createExtras({ display_name: 'x'.repeat(129) }, 'public'), /Name: höchstens 128/);
        assert.throws(() => IX.createExtras({ description: 'x'.repeat(257) }, 'public'), /Beschreibung: höchstens 256/);
        assert.strictEqual(IX.createExtras({ display_name: 'ä'.repeat(128) }, 'public').displayName.length, 128, 'Zeichen zählen, nicht Bytes');
    });

    test('9.9.4 P3: Instanz-Optionen – ein Aufruf, Rückfall auf die Einzel-Listen, fehlen beide → Felder aus; Zwischenspeicher', async () => {
        const calls = [];
        const mk = (handler) => async (m, p) => { calls.push(p); return handler(p); };
        const list = [{ id: CAT, name: 'Hangout', order: 1, deleted: false }, { id: 'icat_00000000-0000-4000-8000-0000000c0002', name: 'Alt', order: 0, deleted: true }, { id: 'kaputt', name: 'x' }];
        let c = {}; const a = await IX.loadOptions(mk(p => (p === '/instanceOptions' ? { categories: list, vibes: [{ id: V1, title: 'Chill' }] } : null)), c);
        assert.deepStrictEqual(a.categories, [{ id: CAT, name: 'Hangout' }]); assert.deepStrictEqual(a.vibes, [{ id: V1, title: 'Chill' }]); assert.ok(a.available);
        await IX.loadOptions(mk(() => { throw new Error('nicht nochmal'); }), c); assert.strictEqual(calls.length, 1, 'Zwischenspeicher');
        calls.length = 0; c = {};
        const b = await IX.loadOptions(mk(p => { if (p === '/instanceOptions') throw new U.UserError('404'); return p === '/instanceCategories' ? list : [{ id: V2, title: 'Ruhig' }]; }), c);
        assert.deepStrictEqual(calls, ['/instanceOptions', '/instanceCategories', '/instanceVibes']); assert.strictEqual(b.categories.length, 1); assert.strictEqual(b.vibes[0].id, V2);
        c = {}; const d = await IX.loadOptions(mk(() => { throw new U.UserError('404'); }), c);
        assert.strictEqual(d.available, false); assert.deepStrictEqual(d.categories, []); assert.ok(d.languages.includes('deu'), 'Sprachen gehen auch ohne Liste');
        c = {}; await assert.rejects(IX.loadOptions(async () => { throw new U.VrcAuthError('abgemeldet'); }, c), U.VrcAuthError, 'Anmeldefehler werden nicht verschluckt');
    });

    test('9.9.4 P3: Welt-/Instanz-Infos – KI-Angaben, Plattformen, Freunde hier, Platz, Hype Train, Event', () => {
        const w = IX.worldInfo({ tags: ['author_tag_x', 'ai_code', 'ai_assets'], supportedPlatforms: ['standalonewindows', 'android'], authorIconUrl: 'https://api.vrchat.cloud/api/1/image/file_x/1/256', major_updated_at: '2026-11-01T00:00:00Z' });
        assert.deepStrictEqual(w.ai.kinds.map(k => k.key), ['ai_assets', 'ai_code']); assert.ok(!w.ai.none);
        assert.deepStrictEqual(w.supported, ['PC', 'Quest / Android']); assert.ok(w.author_icon.startsWith('https://')); assert.strictEqual(w.major_updated, '2026-11-01T00:00:00Z');
        assert.ok(IX.worldInfo({ tags: ['ai_none'] }).ai.none, 'ai_none → „keine“');
        assert.ok(!IX.worldInfo({ tags: [] }).ai.known, 'ohne Angabe nichts anzeigen');
        assert.deepStrictEqual(IX.worldInfo({ aiDisclosure: ['ai_code', 'x'] }).ai.kinds.map(k => k.key), ['ai_code']);
        assert.deepStrictEqual(IX.worldInfo({ aiDisclosure: { assets: true, code: false } }).ai.kinds.map(k => k.key), ['ai_assets']);
        assert.strictEqual(IX.worldInfo({ authorIconUrl: 'javascript:x' }).author_icon, '', 'nur https-Bilder');
        const i = IX.instanceInfo({ friendOccupants: [{ id: U2, displayName: 'Mia' }, { id: 'evil' }, U2.replace('2', '3')], hasCapacityForYou: false, hypeTrain: { current: { x: 1 }, history: [{}, {}] }, ownerName: 'Meine Gruppe', dominantLanguage: 'deu',
            calendarEntryId: 'cal_1', minimumAvatarPerformance: 'Poor', categoryId: CAT, vibeIds: [V1, 'x'] }, [{ id: 'cal_1', title: 'Spieleabend' }]);
        assert.deepStrictEqual(i.friend_occupants.map(f => f.id), [U2, U2.replace('2', '3')]); assert.strictEqual(i.friend_occupants[0].name, 'Mia');
        assert.strictEqual(i.has_capacity, false); assert.deepStrictEqual(i.hype, { active: true, trains: 2 }); assert.strictEqual(i.owner_name, 'Meine Gruppe'); assert.strictEqual(i.language, 'deu');
        assert.deepStrictEqual(i.event, { id: 'cal_1', title: 'Spieleabend' }); assert.deepStrictEqual(i.vibe_ids, [V1]); assert.strictEqual(i.category_id, CAT);
        const e = IX.instanceInfo({}, []); assert.strictEqual(e.has_capacity, null); assert.strictEqual(e.hype, null); assert.strictEqual(e.event, null, 'fehlende Felder sind kein Fehler');
    });

    test('9.9.4 P3: Welt bewerten – Pfade/Bodies, Rückfall bei fehlendem Endpunkt', async () => {
        const calls = []; let fail = false, val = null;
        const call = async (m, p, q, b) => { calls.push([m, p, b]); if (fail) throw new U.UserError('404'); if (m === 'PUT') val = b.value; if (m === 'DELETE') val = null; return { value: val }; };
        assert.deepStrictEqual(await IX.worldRating(call, W, 'get'), { supported: true, rating: '' });
        const l = await IX.worldRating(call, W, 'like'); assert.strictEqual(l.rating, 'like'); assert.deepStrictEqual(calls[1], ['PUT', '/worlds/' + W + '/rating', { value: 'like' }]);
        const d = await IX.worldRating(call, W, 'dislike'); assert.strictEqual(d.rating, 'dislike'); assert.ok(/privat/.test(d.msg), 'Hinweis: Dislikes sind privat');
        assert.strictEqual((await IX.worldRating(call, W, 'clear')).rating, ''); assert.strictEqual(calls[3][0], 'DELETE');
        await assert.rejects(IX.worldRating(call, W, 'love'), /Unbekannte Bewertung/);
        fail = true; assert.deepStrictEqual(await IX.worldRating(call, W, 'get'), { supported: false, rating: '' }, 'Rückfall: Knöpfe bleiben weg');
        await assert.rejects(IX.worldRating(call, W, 'like'), /404/);
    });

    test('9.9.4 P3: Gruppen-Ankündigung und Instanz-Moderation – Recht, Bestätigung, nur Gruppen-Instanz, keine Wiederholung', async () => {
        const calls = []; const call = async (m, p, q, b) => { calls.push([m, p, b]); return {}; };
        const perms = ['group-instance-announcement-create'];
        const st = {}; let clock = 1000000;
        await assert.rejects(IX.announce(call, st, {}, LOC, { message: 'Hi' }, perms, () => clock), /ausdrücklich bestätigen/);
        await assert.rejects(IX.announce(call, st, {}, LOC, { message: 'Hi', confirm: '1' }, [], () => clock), /Recht/);
        await assert.rejects(IX.announce(call, st, {}, W + ':1~private(' + ME + ')', { message: 'Hi', confirm: '1' }, ['*'], () => clock), /Gruppen-Instanzen/);
        await assert.rejects(IX.announce(call, st, {}, LOC, { message: '  ', confirm: '1' }, perms, () => clock), /Text eingeben/);
        await assert.rejects(IX.announce(call, st, {}, LOC, { message: 'x'.repeat(501), confirm: '1' }, perms, () => clock), /höchstens 500/);
        assert.strictEqual(calls.length, 0, 'abgelehnte Eingaben erreichen VRChat nicht');
        const r = await IX.announce(call, st, {}, LOC, { message: ' Hallo zusammen ', confirm: '1' }, perms, () => clock);
        assert.ok(/gesendet/.test(r.msg));
        assert.deepStrictEqual(calls[0], ['POST', '/instances/' + W + ':' + encodeURIComponent(LOC.slice(W.length + 1)) + '/announce', { title: 'Instance Announcement', message: 'Hallo zusammen' }]);
        clock += 5000; await assert.rejects(IX.announce(call, st, {}, LOC, { message: 'Nochmal', confirm: '1' }, perms, () => clock), /alle 30 Sekunden/, 'keine Wiederholung im Schnelltakt');
        clock += 31000; await IX.announce(call, st, {}, LOC, { message: 'Später', confirm: '1' }, ['*'], () => clock); assert.strictEqual(calls.length, 2);
        // Moderation
        calls.length = 0;
        await assert.rejects(IX.moderate(call, LOC, U2, { kind: 'ban', reason: 'x', confirm: '1' }, ['*']), /Unbekannte Moderation/);
        await assert.rejects(IX.moderate(call, LOC, U2, { kind: 'kick', reason: 'x' }, ['*']), /bestätigen/);
        await assert.rejects(IX.moderate(call, LOC, U2, { kind: 'kick', reason: 'x', confirm: '1' }, ['group-members-manage']), /Instanz moderieren/);
        await assert.rejects(IX.moderate(call, LOC, U2, { kind: 'kick', reason: '', confirm: '1' }, ['*']), /Grund/);
        await assert.rejects(IX.moderate(call, W + ':1', U2, { kind: 'kick', reason: 'x', confirm: '1' }, ['*']), /Gruppen-Instanzen/);
        assert.strictEqual(calls.length, 0);
        assert.ok(/gekickt/.test((await IX.moderate(call, LOC, U2, { kind: 'kick', reason: 'Störung', confirm: '1' }, ['group-instance-moderate'])).msg));
        assert.deepStrictEqual(calls[0], ['POST', '/user/' + U2 + '/moderations', { type: 'kick', reason: 'Störung', worldId: W, instanceId: LOC.slice(W.length + 1) }]);
        assert.ok(/Verwarnung/.test((await IX.moderate(call, LOC, U2, { kind: 'warn', reason: 'Laut', confirm: '1' }, ['*'])).msg)); assert.strictEqual(calls[1][2].type, 'warn');
    });

    test('9.9.4 P3: Gruppen-Galerien – 18+ markiert/verdächtig bleibt gesperrt (Panik/gesperrt), Bilder nur über https', async () => {
        const grp = { id: G, name: 'Spielgruppe', galleries: [{ id: GAL1, name: 'Screenshots', description: 'Bilder vom Treffen', membersOnly: true }, { id: GAL2, name: 'After Dark 18+', description: '' }, { id: 'kaputt', name: 'x' },
            { id: GAL1.replace('1', '3'), name: 'Fotos', ageGated: true }] };
        const off = IX.galleryList(grp, false);
        assert.deepStrictEqual(off.map(g => [g.name, g.locked]), [['Screenshots', false], ['After Dark 18+', true], ['Fotos', true]]);
        assert.ok(IX.galleryList(grp, true).every(g => !g.locked), 'mit freigeschaltetem 18+-Bereich sichtbar');
        assert.ok(IX.galleryList({ id: G, name: 'NSFW Treffpunkt', galleries: [{ id: GAL1, name: 'Bilder' }] }, false)[0].locked, 'Gruppe selbst als 18+ → alle Galerien gesperrt');
        const calls = [];
        const call = async (m, p, q) => { calls.push([m, p, q]); return { totalCount: 2, results: [{ id: 'ggim_1', imageUrl: 'https://api.vrchat.cloud/api/1/file/file_00000000-0000-4000-8000-000000000001/1/file', approved: true, submittedByUserId: U2 },
            { id: 'ggim_2', imageUrl: 'javascript:x', approved: true }, { id: 'ggim_3', imageUrl: 'https://x.test/a.png', approved: false }] }; };
        const r = await IX.galleryImages(call, G, grp, GAL1, 0, false);
        assert.deepStrictEqual(r.items.map(i => i.id), ['ggim_1']); assert.strictEqual(r.total, 2);
        assert.deepStrictEqual(calls[0], ['GET', '/groups/' + G + '/galleries/' + GAL1, { n: 30, offset: 0, v: 2, approved: 'true' }]);
        await assert.rejects(IX.galleryImages(call, G, grp, GAL2, 0, false), /18\+ markiert/); assert.strictEqual(calls.length, 1, 'gesperrte Galerie: keine Anfrage');
        await assert.rejects(IX.galleryImages(call, G, grp, 'ggal_00000000-0000-4000-8000-0000000e00ff', 0, true), /nicht gefunden/, 'nur Galerien aus dem Gruppenobjekt');
        await assert.rejects(IX.galleryImages(call, G, grp, '../x', 0, true), /Ungültige Kennung/);
    });

    test('9.9.4 P3: Audit-Log mit mehreren Typen, Mitglieder-Suche mit Rückfall', async () => {
        assert.deepStrictEqual(IX.auditTypes('group.role.update, group.member.remove,group.role.update'), ['group.role.update', 'group.member.remove']);
        assert.deepStrictEqual(IX.auditTypes(['group.update']), ['group.update']); assert.deepStrictEqual(IX.auditTypes(''), []);
        assert.throws(() => IX.auditTypes('group.update,../x'), /Ungültiger Ereignis-Typ/);
        assert.throws(() => IX.auditTypes(Array.from({ length: 13 }, (_, i) => 'group.t' + i).join(',')), /Höchstens 12/);
        const calls = [];
        await assert.rejects(IX.memberSearch(async () => ({}), G, 'ab', 0), /mindestens 3 Zeichen/);
        const ok = await IX.memberSearch(async (m, p, q) => { calls.push([m, p, q]); return { results: [{ userId: U2, user: { displayName: 'Mia' }, joinedAt: '2026-01-01T00:00:00Z', roleIds: ['grol_x'] }], total: 1 }; }, G, ' Mia ', 0);
        assert.deepStrictEqual(calls[0], ['GET', '/groups/' + G + '/members/search', { query: 'Mia', n: 50, offset: 0 }]); assert.strictEqual(ok.items[0].name, 'Mia'); assert.strictEqual(ok.fallback, false);
        assert.deepStrictEqual(await IX.memberSearch(async () => { throw new U.UserError('404'); }, G, 'Mia', 0), { fallback: true, items: [] });
        await assert.rejects(IX.memberSearch(async () => { throw new U.VrcAuthError('x'); }, G, 'Mia', 0), U.VrcAuthError);
    });

    test('9.9.4 P3: über die App – Instanz erstellen mit Zusatzfeldern, Welt/Instanz/Gruppe liefern die neuen Felder, Galerien sperren 18+ (gemockt)', async () => {
        const { NexusApp } = require('../backend/app');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-p3-')) } });
        app.game.osc.stopListen();
        app.vrc.account = () => ({ vrc_id: ME, cookie_jar: {}, display_name: 'Ich', me: { location: LOC } });
        const calls = []; let perms = { [G]: ['group-instance-announcement-create', 'group-instance-moderate'] }, optsFail = false;
        app.vrc.call = async (acc, m, p, q, b) => {
            calls.push([m, p, q, b]);
            if (p === '/instanceOptions') { if (optsFail) throw new U.UserError('404'); return { categories: [{ id: CAT, name: 'Hangout', order: 0 }], vibes: [{ id: V1, title: 'Chill' }, { id: V2, title: 'Ruhig' }] }; }
            if (p === '/instances' && m === 'POST') return { location: W + ':777~hidden(' + ME + ')' };
            if (p === '/users/' + ME + '/groups/permissions') return perms;
            if (p === '/worlds/' + W) return { id: W, name: 'Welt', authorName: 'Autor', authorId: ME, tags: ['ai_code'], supportedPlatforms: ['android'], major_updated_at: '2026-10-10T00:00:00Z', unityPackages: [], instances: [] };
            if (p.startsWith('/instances/' + W + ':') && m === 'GET') return { location: LOC, userCount: 3, capacity: 16, platforms: {}, hasCapacityForYou: true, friendOccupants: [{ id: U2, displayName: 'Mia' }], ownerName: 'Spielgruppe', dominantLanguage: 'deu' };
            if (p.endsWith('/announce') || p === '/user/' + U2 + '/moderations') return {};
            if (p === '/groups/' + G) return { id: G, name: 'Spielgruppe', description: '', memberCount: 5, onlineMemberCount: 2, galleries: [{ id: GAL1, name: 'Fotos' }, { id: GAL2, name: 'NSFW' }], myMember: { permissions: [] } };
            if (p === '/groups/' + G + '/galleries/' + GAL1) return [{ id: 'ggim_1', imageUrl: 'https://api.vrchat.cloud/api/1/file/file_00000000-0000-4000-8000-000000000001/1/file', approved: true }];
            if (p === '/groups/' + G + '/auditLogs') return { results: [{ created_at: '2026-12-01T00:00:00Z', actorDisplayName: 'A', eventType: 'group.update', description: 'x' }] };
            if (p === '/groups/' + G + '/auditLogTypes') return ['group.update', 'group.role.create', 'evil/../x'];
            throw new U.UserError('unerwartet ' + m + ' ' + p);
        };
        try {
            // Optionen
            const o = await app.post({ act: 'instance_options' }, {}); assert.ok(o.available); assert.strictEqual(o.categories[0].name, 'Hangout');
            // Erstellen: Zusatzfelder kommen im Body an, ageGate nie (auch nicht mit age_gate=1 für Nicht-Gruppen)
            let r = await app.post({ act: 'instance_create', world: W, type: 'friends+', region: 'eu', category: CAT, vibes: V1 + ',' + V2, display_name: 'Abend', description: 'Gemütlich', languages: 'deu', min_perf: 'Good', queue: '1' }, {});
            assert.ok(/Instanz erstellt/.test(r.msg));
            const post = calls.filter(c => c[0] === 'POST' && c[1] === '/instances').pop()[3];
            assert.deepStrictEqual(post, { worldId: W, region: 'eu', type: 'hidden', ownerId: ME, categoryId: CAT, vibeIds: [V1, V2], displayName: 'Abend', description: 'Gemütlich', languages: ['deu'] });
            await assert.rejects(app.post({ act: 'instance_create', world: W, type: 'public', category: 'icat_00000000-0000-4000-8000-0000000c00ff' }, {}), /Unbekannte Kategorie/);
            const n = calls.filter(c => c[1] === '/instances').length;
            await assert.rejects(app.post({ act: 'instance_create', world: W, type: 'public', vibes: [V1, V2, V3, V4].join(',') }, {}), /Höchstens 3/);
            assert.strictEqual(calls.filter(c => c[1] === '/instances').length, n, 'ungültige Eingaben erreichen VRChat nicht');
            r = await app.post({ act: 'instance_create', world: W, type: 'group', group: G, access: 'members', min_perf: 'Poor', queue: '1' }, {});
            const gp = calls.filter(c => c[1] === '/instances').pop()[3]; assert.strictEqual(gp.minimumAvatarPerformance, 'Poor'); assert.strictEqual(gp.queueEnabled, true); assert.ok(!('ageGate' in gp));
            // Welt + Instanz + Gruppe
            const w = await app.post({ act: 'world', id: W }, {}); assert.deepStrictEqual(w.info.ai.kinds.map(k => k.key), ['ai_code']); assert.deepStrictEqual(w.info.supported, ['Quest / Android']);
            const inst = await app.post({ act: 'instance', location: LOC }, {}); assert.strictEqual(inst.instance.x.has_capacity, true); assert.strictEqual(inst.instance.x.friend_occupants[0].name, 'Mia'); assert.strictEqual(inst.instance.group_id, G);
            const g = await app.post({ act: 'group', id: G }, {}); assert.strictEqual(g.group.online, 2); assert.strictEqual(g.group.galleries, 2);
            // Ankündigung / Moderation über die App (Recht aus den Gruppenrechten)
            calls.length = 0;
            await assert.rejects(app.post({ act: 'instance_announce', location: LOC, message: 'Hi' }, {}), /bestätigen/);
            assert.ok(/gesendet/.test((await app.post({ act: 'instance_announce', location: LOC, message: 'Hi', confirm: '1' }, {})).msg));
            await assert.rejects(app.post({ act: 'instance_announce', location: LOC, message: 'Nochmal', confirm: '1' }, {}), /alle 30 Sekunden/);
            assert.ok(/gekickt/.test((await app.post({ act: 'instance_mod', location: LOC, user: U2, kind: 'kick', reason: 'x', confirm: '1' }, {})).msg));
            perms = { [G]: [] };
            await assert.rejects(app.post({ act: 'instance_mod', location: LOC, user: U2, kind: 'warn', reason: 'x', confirm: '1' }, {}), /Instanz moderieren/);
            await assert.rejects(app.post({ act: 'instance_mod', location: LOC, user: 'kaputt', kind: 'warn', reason: 'x', confirm: '1' }, {}), /Ungültige Kennung/);
            // Galerien: gesperrt, solange der 18+-Bereich nicht freigeschaltet ist
            app.nsfwVisible = () => false;
            const gl = await app.post({ act: 'group_galleries', id: G }, {}); assert.deepStrictEqual(gl.galleries.map(x => [x.name, x.locked]), [['Fotos', false], ['NSFW', true]]);
            const gi = await app.post({ act: 'group_gallery', id: G, gallery: GAL1 }, {}); assert.strictEqual(gi.items.length, 1);
            await assert.rejects(app.post({ act: 'group_gallery', id: G, gallery: GAL2 }, {}), /18\+ markiert/);
            app.nsfwVisible = () => true; assert.ok((await app.post({ act: 'group_galleries', id: G }, {})).galleries.every(x => !x.locked));
            // Audit: mehrere Typen als Komma-Liste
            calls.length = 0;
            await app.post({ act: 'group_audit', id: G, types: 'group.update,group.role.create' }, {});
            assert.deepStrictEqual(calls[0].slice(0, 3), ['GET', '/groups/' + G + '/auditLogs', { n: 60, eventTypes: 'group.update,group.role.create' }]);
            await assert.rejects(app.post({ act: 'group_audit', id: G, types: 'x' }, {}), /Ungültiger Ereignis-Typ/);
            assert.deepStrictEqual((await app.post({ act: 'group_audit_types', id: G }, {})).types, ['group.role.create', 'group.update'], 'ungültige Typnamen fallen weg');
            // Rückfall: Optionen fehlen → Felder aus, Erstellen geht trotzdem
            optsFail = true; app.ixOptions = null;
            assert.strictEqual((await app.post({ act: 'instance_options' }, {})).available, false);
            assert.ok(/Instanz erstellt/.test((await app.post({ act: 'instance_create', world: W, type: 'public', display_name: 'Offen' }, {})).msg));
        } finally { app.tools.stop(); }
    });

    test('9.9.4 P3: Oberfläche – Skript eingebunden, ohne Inline-Handler, Übersetzungen vorhanden, Raster/HIG-Datei', () => {
        const root = path.join(__dirname, '..', 'renderer');
        const html = fs.readFileSync(path.join(root, 'page.html'), 'utf8');
        assert.ok(html.includes('js/nexus-instx.js') && html.includes('css/instx994.css'));
        const js = fs.readFileSync(path.join(root, 'js', 'nexus-instx.js'), 'utf8');
        assert.ok(!/<script|\son(click|change|input)=|eval\(/.test(js), 'keine Inline-Skripte/-Handler');
        new Function(js);
        const css = fs.readFileSync(path.join(root, 'css', 'instx994.css'), 'utf8');
        assert.ok(!/font-size:\s*(?:[0-9]|1[01])px/.test(css) && /min-height:\s*28px/.test(css) && /focus-visible/.test(css) && /prefers-reduced-motion/.test(css));
        const main = fs.readFileSync(path.join(root, 'js', 'nexus.js'), 'utf8');
        assert.ok(/NexusInstX\.formExtras/.test(main) && /NexusInstX\.pane\(name/.test(main) && /NexusInstX\.instance\(i\)/.test(main));
        const dict = fs.readFileSync(path.join(root, 'js', 'i18n-dict.js'), 'utf8');
        for (const s of ['Dislikes sind privat – nur du siehst deine Bewertung.', 'Bilder laden', 'Ankündigung senden', 'Weitere Optionen']) assert.ok(dict.includes(JSON.stringify(s).slice(1, -1)), s);
        // instx.js liest Galerie-Markierungen, setzt aber nirgends ageGate
        assert.ok(!/ageGate\s*:|\.ageGate\s*=|ageGate\s*=/.test(fs.readFileSync(path.join(__dirname, '..', 'backend', 'instx.js'), 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), 'instx.js setzt ageGate nicht');
    });
};

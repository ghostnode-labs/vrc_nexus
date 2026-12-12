'use strict';
/* 9.9.4 P4 – 403/401-Zuordnung, Abzeichen, Tag-Chips, Boop (nur Klick, Abklingzeit), Chatbox-Leaky-Bucket, Augenhöhe, Konto-Status, Textprüfung. Nur Mocks. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const U = require('../backend/util');
const P4 = require('../backend/p4');

const ME = 'usr_00000000-0000-4000-8000-000000000001', FR = 'usr_00000000-0000-4000-8000-000000000002', ST = 'usr_00000000-0000-4000-8000-000000000003';

module.exports = test => {
    const mkApp = async () => {
        const { NexusApp } = require('../backend/app');
        const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-p4-')) } });
        app.game.osc.stopListen();
        app.db.prepare("INSERT OR REPLACE INTO accounts (user_id, vrc_id, display_name, cookies, me_json, connected_at) VALUES (1, ?, 'Ich', '{}', '{}', 1)").run(ME);
        return app;
    };

    test('9.9.4 A: 403 (und 401 bei gültiger Sitzung) meldet nie ab; Profil-Reiter fremder Nutzer sind „nur eigene“', async () => {
        const app = await mkApp(), v = app.vrc;
        const seen = [];
        v.http = async (jar, m, p) => { seen.push(m + ' ' + p); if (p === '/auth/user') return [200, { id: ME }];
            if (p === '/favorites') return [403, { error: { message: "You can't see another user's favorites", status_code: 403 } }];
            if (p === '/avatars') return [401, { error: { message: 'You can only browse your own avatars', status_code: 401 } }]; return [200, {}]; };
        await assert.rejects(v.call(v.account(), 'GET', '/favorites'), e => e instanceof U.UserError && !(e instanceof U.VrcAuthError) && e.status === 403 && !/Nicht \(mehr\) angemeldet/.test(e.message));
        await assert.rejects(v.call(v.account(), 'GET', '/avatars'), e => e.status === 401 && !/Nicht \(mehr\) angemeldet/.test(e.message) && /verweigert/.test(e.message));
        assert.ok(v.account(), 'weiter angemeldet');
        assert.ok(!/Nicht \(mehr\)/.test(v.errorText(403, {})), '403-Text');
        // echte Abmeldung bleibt: 401 auch bei /auth/user
        assert.ok(/Nicht \(mehr\) angemeldet/.test(v.errorText(401, {})), '401 ohne gültige Sitzung');
        // Reiter fremder Profile: gar kein Aufruf, ruhiger Hinweis
        seen.length = 0;
        for (const tab of ['favworlds', 'avatars']) assert.deepStrictEqual(await app.tools.userTab(FR, tab), { restricted: true });
        assert.ok(!seen.some(x => /favorites|avatars/.test(x)), 'kein VRChat-Aufruf: ' + seen);
        // eigenes Profil, VRChat verweigert trotzdem → restricted statt Fehler
        v.http = async (jar, m, p) => (p === '/auth/user' ? [200, { id: ME }] : [403, { error: { message: 'nope' } }]);
        assert.deepStrictEqual(await app.tools.userTab(ME, 'favworlds'), { restricted: true });
        assert.ok(v.account(), 'weiter angemeldet');
    });

    test('9.9.4 B: Abzeichen – showcased zuerst, neueste zuerst, versteckte/ohne https nie', () => {
        const l = P4.badgeList({ badges: [
            { badgeId: 'bdg_1', badgeName: 'Alt', badgeImageUrl: 'https://x/1.png', showcased: false, assignedAt: '2024-01-01T00:00:00Z' },
            { badgeId: 'bdg_2', badgeName: 'Neu', badgeImageUrl: 'https://x/2.png', showcased: false, assignedAt: '2026-01-01T00:00:00Z' },
            { badgeId: 'bdg_3', badgeName: 'Gezeigt', badgeDescription: 'd', badgeImageUrl: 'https://x/3.png', showcased: true, assignedAt: '2023-01-01T00:00:00Z' },
            { badgeId: 'bdg_4', badgeName: 'Versteckt', badgeImageUrl: 'https://x/4.png', hidden: true },
            { badgeId: 'bdg_5', badgeName: 'http', badgeImageUrl: 'http://x/5.png' }] });
        assert.deepStrictEqual(l.map(b => b.id), ['bdg_3', 'bdg_2', 'bdg_1']);
        assert.deepStrictEqual(P4.badgeList(null), []);
    });

    test('9.9.4 B: Tag-Chips deutsch, Störenfried-Tags nie, Moderator vor Team, Gruppen-Rollen', () => {
        const labels = (t, d) => P4.tagChips(t, d).map(c => c.label);
        assert.deepStrictEqual(labels(['admin_moderator', 'admin_scripting_access']), ['VRChat-Moderator']);
        assert.deepStrictEqual(labels(['admin_scripting_access']), ['VRChat-Team']);
        assert.deepStrictEqual(labels(['system_early_adopter', 'system_avatar_access', 'system_world_access', 'system_supporter']), ['Früh dabei', 'darf Avatare hochladen', 'darf Welten hochladen', 'VRChat Plus']);
        assert.deepStrictEqual(labels(['system_troll', 'system_probable_troll', 'language_deu']), [], 'nie öffentlich, Sprachen stehen woanders');
        assert.deepStrictEqual(labels(['system_trust_veteran']), [], 'Trust steht in der Hauptpille');
        assert.deepStrictEqual(P4.tagChips(['system_trust_veteran'], '', true).map(c => c.label), ['Trusted User']);
        assert.deepStrictEqual(labels([], 'internal'), ['VRChat-Team']);
        assert.deepStrictEqual(P4.groupRoleChips(true, [], ['*']).map(c => c.label), ['Owner']);
        assert.deepStrictEqual(P4.groupRoleChips(false, ['group-bans-manage'], ['group-bans-manage']).map(c => c.label), ['Moderator']);
        assert.deepStrictEqual(P4.groupRoleChips(false, ['x'], ['y']), []);
    });

    test('9.9.4 F: Boop – Abklingzeit je Person und global, nur Freunde, nie über Plugin/Makro/lokale API', async () => {
        let t = 1e6; const g = new P4.BoopGate(() => t);
        g.check(FR); g.mark(FR);
        assert.throws(() => g.check(ST), /warten/, 'global');
        t += P4.BOOP_GLOBAL_MS + 1; g.check(ST);
        assert.throws(() => g.check(FR), /gerade gebooped/, 'je Person');
        t += P4.BOOP_PERSON_MS; g.check(FR);
        assert.deepStrictEqual(P4.boopBody({}), {});
        assert.deepStrictEqual(P4.boopBody({ emojiId: 'file_00000000-0000-4000-8000-000000000009', emojiVersion: '3' }), { emojiId: 'file_00000000-0000-4000-8000-000000000009', emojiVersion: 3 });
        assert.throws(() => P4.boopBody({ emojiId: '../x y' }), /Emoji/);
        // Vrc.call sperrt …/boop (Plugins, Makros, Stream Deck, lokale API laufen alle über call)
        const app = await mkApp(), v = app.vrc, calls = [];
        v.http = async (jar, m, p, q, b) => { calls.push(m + ' ' + p + ' ' + JSON.stringify(b)); return p === '/auth/user' ? [200, { id: ME }] : [200, { success: { message: 'User booped!' } }]; };
        await assert.rejects(v.call(v.account(), 'POST', '/users/' + FR + '/boop', {}, {}), /nur per Klick/);
        assert.strictEqual(calls.length, 0);
        // Freund-Pflicht + Abklingzeit über die Aktion
        v.friendList = () => [{ id: FR }];
        await assert.rejects(app.p4act('p4_boop', { id: ST }), /nur bei Freunden/);
        await assert.rejects(app.p4act('p4_boop', { id: ME }), /selbst/);
        const r = await app.p4act('p4_boop', { id: FR });
        assert.ok(/Boop gesendet/.test(r.msg) && calls[0] === 'POST /users/' + FR + '/boop {}', calls[0]);
        await assert.rejects(app.p4act('p4_boop', { id: FR }), /warten|gebooped/);
        assert.strictEqual(calls.length, 1, 'zweiter Boop nie gesendet');
        // Plugin-Whitelist, Makro-Arten und Quelltext: kein anderer Weg
        const src = f => fs.readFileSync(path.join(__dirname, '..', 'backend', f), 'utf8');
        assert.ok(!/boop/i.test(src('macros.js')) && !/boop/i.test(src('localapi.js')) && !/boop/i.test(src('buttons.js')) && !/boop/i.test(src('watch.js')) && !/boop/i.test(src('remote.js')), 'Boop nirgends in Makros/API/Tasten/Uhr/Fernsteuerung');
        assert.ok(!/['"`]\/users\/[^'"`]*\/boop/.test(src('plugins.js')));
        const plug = src('plugins.js'), m = /function vrcAllowed[\s\S]*?\n}\n/.exec(plug)[0];
        assert.ok(!/boop/.test(m), 'Plugin-Whitelist kennt Boop nicht');
        assert.ok(P4.isBoopPath('/users/' + FR + '/boop') && !P4.isBoopPath('/users/' + FR) && !P4.isBoopPath('/users/' + FR + '/boopx'));
    });

    test('9.9.4 O5: Chatbox-Leaky-Bucket – höchstens 5 je 5 s, Wartezeit, Auslauf', () => {
        let t = 0; const b = new P4.LeakyBucket({ clock: () => t });
        for (let i = 0; i < 5; i++) { assert.strictEqual(b.wait(), 0, 'Nachricht ' + i); b.add(); }
        const w = b.wait(); assert.ok(w > 0 && w <= 5000, 'sechste muss warten: ' + w);
        t += w; assert.strictEqual(b.wait(), 0); for (let i = 0; i < 5; i++) b.add();
        assert.ok(b.wait() > 0);
        t += 5000; assert.strictEqual(b.wait(), 0, 'nach 5 s leer');
        // nie mehr als 5 Nachrichten in einem 5-s-Fenster bei dauerndem Senden
        t = 0; const b2 = new P4.LeakyBucket({ clock: () => t }), sent = [];
        for (let i = 0; i < 30; i++) { const x = b2.wait(); t += x; b2.add(); sent.push(t); }
        for (let i = 5; i < sent.length; i++) assert.ok(sent[i] - sent[i - 5] >= 5000 - 1, 'Fenster ' + i);
    });

    test('9.9.4 O1: Augenhöhe – Grenzen, erlaubt-Flag, Profile und Größe je Welt bereinigt', async () => {
        assert.strictEqual(P4.clampEye('1,5', 0.5, 3, true), 1.5);
        assert.strictEqual(P4.clampEye(0.1, 0.5, 3, true), 0.5);
        assert.strictEqual(P4.clampEye(9, 0.5, 3, true), 3);
        assert.strictEqual(P4.clampEye(2, null, null, null), 2);
        assert.throws(() => P4.clampEye('x', 1, 2, true), /Ungültig/);
        assert.throws(() => P4.clampEye(1, 1, 2, false), /keine Größenänderung/);
        const c = P4.sizeCfg(JSON.stringify({ perWorld: true, profiles: [{ name: 'Klein', value: 0.8 }, { name: '', value: 1 }, { name: 'x', value: 'a' }], worlds: { 'wrld_00000000-0000-4000-8000-0000000a0001': 1.2, bad: 3 } }));
        assert.deepStrictEqual(c.profiles, [{ name: 'Klein', value: 0.8 }]);
        assert.deepStrictEqual(Object.keys(c.worlds), ['wrld_00000000-0000-4000-8000-0000000a0001']);
        assert.deepStrictEqual(P4.sizeCfg('kaputt'), { profiles: [], worlds: {}, perWorld: false });
        // über die App: OSC-Grenzen aus OSCQuery werden benutzt, gesendet wird /avatar/eyeheight
        const app = await mkApp(), sent = [];
        app.game.osc.send = async (a, v) => { sent.push([a, v]); };
        app.oq = { extra: { eye: { eyeheightmin: 0.5, eyeheightmax: 2, eyeheightscalingallowed: true } } };
        assert.strictEqual((await app.p4act('p4_eye_set', { value: 9 })).value, 2);
        assert.deepStrictEqual(sent[0], ['/avatar/eyeheight', { float: 2 }]);
        app.oq.extra.eye.eyeheightscalingallowed = false;
        await assert.rejects(app.p4act('p4_eye_set', { value: 1 }), /keine Größenänderung/);
        app.oq.extra.eye.eyeheightscalingallowed = true;
        await app.p4act('p4_eye_profile', { name: 'Mittel', value: 1.2 });
        await app.p4act('p4_eye_world', { on: '1', world: 'wrld_00000000-0000-4000-8000-0000000a0001', value: 1.1 });
        assert.deepStrictEqual(app.sizeCfg().profiles, [{ name: 'Mittel', value: 1.2 }]);
        assert.strictEqual(app.sizeCfg().worlds['wrld_00000000-0000-4000-8000-0000000a0001'], 1.1);
        assert.strictEqual(app.sizeCfg().perWorld, true);
    });

    test('9.9.4 E/O4: Konto-Status nur eigenes Konto, Impostor nur eigene Avatare, Textprüfung', async () => {
        const s = P4.standingView({ standing: 'good', sanctions: [], issueClearDays: 0 });
        assert.deepStrictEqual([s.standing, s.label, s.sanctions.length], ['good', 'in Ordnung', 0]);
        assert.strictEqual(P4.standingView({ standing: 'warning', sanctions: [{ a: 1 }], issueClearDays: 3 }).clear_days, 3);
        const app = await mkApp(), v = app.vrc, calls = [];
        const AV = 'avtr_00000000-0000-4000-8000-000000000005';
        let author = ME;
        v.http = async (jar, m, p) => { calls.push(m + ' ' + p); if (p === '/auth/user') return [200, { id: ME }]; if (p === '/auth/user/accountStanding') return [200, { standing: 'good', sanctions: [], issueClearDays: 0 }];
            if (p === '/avatars/' + AV) return [200, { id: AV, authorId: author }]; if (p === '/avatars/impostor/queue/stats') return [200, { estimatedServiceDurationSeconds: 42, state: 'queued' }]; return [200, {}]; };
        assert.strictEqual((await app.p4act('p4_standing', {})).standing.label, 'in Ordnung');
        assert.strictEqual((await app.p4act('p4_impostor_stats', {})).stats.eta_s, 42);
        await app.p4act('p4_impostor', { id: AV, op: 'enqueue' });
        assert.ok(calls.includes('POST /avatars/' + AV + '/impostor/enqueue'));
        await app.p4act('p4_impostor', { id: AV, op: 'delete' });
        assert.ok(calls.includes('DELETE /avatars/' + AV + '/impostor'));
        author = ST; calls.length = 0;
        await assert.rejects(app.p4act('p4_impostor', { id: AV, op: 'enqueue' }), /nur für eigene Avatare/);
        assert.ok(!calls.some(c => /impostor/.test(c) && /^(POST|DELETE)/.test(c)));
        // Endpunkt fehlt → still aus
        v.http = async (jar, m, p) => (p === '/auth/user' ? [200, { id: ME }] : [404, {}]);
        assert.strictEqual((await app.p4act('p4_standing', {})).standing, null);
        // Textprüfung
        assert.ok(P4.textRejected(400, 'Your bio contains inappropriate content') && !P4.textRejected(400, 'Bad request') && !P4.textRejected(500, 'inappropriate'));
        v.http = async (jar, m, p) => (p === '/auth/user' ? [200, { id: ME }] : [400, { error: { message: 'Status text violates content policy' } }]);
        await assert.rejects(v.call(v.account(), 'PUT', '/users/' + ME, {}, { status: 'x' }), /VRChat hat den Text abgelehnt \(automatische Textprüfung\)/);
        assert.ok(v.account(), 'bleibt angemeldet');
    });
};

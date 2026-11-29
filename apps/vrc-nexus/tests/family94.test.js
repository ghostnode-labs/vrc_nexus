'use strict';
/* 9.4 – Familien-/Gruppen-Freigaben (backend/profiles.js) und Nexus-Begleiter in VR (backend/handmenu.js).
 * Nur Mocks: Wegwerf-Datenordner, Datenbank im Speicher, VRChat-/Nexus-Konto und Spielzeug als Attrappen. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');

const UID = 'usr_00000000-0000-4000-8000-0000000000f1';
const grant18 = (app, on = true) => app.account.store({ token: 'a'.repeat(64), at: Date.now(), account: { vrc_id: UID, name: 'Test', verified18: true, age_status: '18+', age_until: Math.floor(Date.now() / 1000) + 86400, nsfw_on: on } });

async function mkApp(dir) {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: dir, restart: () => {} }, noTimers: true });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: UID, display_name: 'Mira', avatar: '' });
    app.account.action = async () => { throw new Error('offline (Test)'); };   // nie echte Server
    return app;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nx-fam-'));
const readJ = dir => JSON.parse(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8'));
const writeJ = (dir, j) => fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify(j));

module.exports = test => {
    test('9.4 Familie: Umstellung alter profiles.json – Kopie vorher, erstes Profil wird Verwalter, Daten unberührt', async () => {
        const P = require('../backend/profiles');
        const dir = tmp();
        const v1 = { current: 'pabc12345', list: [{ id: 'main', file: 'nexus.sqlite', name: 'Haupt', image: '', vrc_id: 'usr_a' }, { id: 'pabc12345', file: 'nexus-pabc12345.sqlite', name: 'Zweit', image: '', vrc_id: 'usr_b' }], keys: ['k1'] };
        const raw = JSON.stringify(v1);
        fs.writeFileSync(path.join(dir, 'profiles.json'), raw);
        fs.writeFileSync(path.join(dir, 'nexus.sqlite'), 'DATEN-1'); fs.writeFileSync(path.join(dir, 'nexus-pabc12345.sqlite'), 'DATEN-2');
        assert.ok(P.migrate(dir), 'umgestellt');
        assert.strictEqual(fs.readFileSync(path.join(dir, 'profiles.json.v1.bak'), 'utf8'), raw, 'alte Datei unverändert gesichert');
        const j = readJ(dir);
        assert.strictEqual(j.v, 2); assert.strictEqual(j.current, 'pabc12345');
        assert.deepStrictEqual(j.list.map(p => [p.id, p.role, p.kids, p.name]), [['main', 'owner', false, 'Haupt'], ['pabc12345', 'member', false, 'Zweit']]);
        assert.deepStrictEqual(j.keys, ['k1'], 'geteilte Schlüssel bleiben');
        assert.strictEqual(fs.readFileSync(path.join(dir, 'nexus.sqlite'), 'utf8'), 'DATEN-1'); assert.strictEqual(fs.readFileSync(path.join(dir, 'nexus-pabc12345.sqlite'), 'utf8'), 'DATEN-2');
        assert.ok(!P.migrate(dir), 'nur einmal');
        fs.writeFileSync(path.join(dir, 'profiles.json.v1.bak'), 'ALT');
        P.save(dir, P.load(dir));
        assert.strictEqual(fs.readFileSync(path.join(dir, 'profiles.json.v1.bak'), 'utf8'), 'ALT', 'Sicherung wird nie überschrieben');
        // ohne profiles.json: nichts schreiben, erstes Profil ist Verwalter
        const d2 = tmp();
        assert.ok(!P.migrate(d2)); assert.ok(!fs.existsSync(path.join(d2, 'profiles.json')));
        assert.strictEqual(P.load(d2).list[0].role, 'owner');
        // manipulierte Einträge werden bereinigt (Verwalter nie eingeschränkt, unbekannte Gruppen weg, kaputte PIN weg)
        writeJ(d2, { v: 2, current: 'main', list: [{ id: 'main', file: 'nexus.sqlite', role: 'owner', kids: true, hide: ['chat', 'böse'], pin: { s: 'x', h: 'y' } }] });
        const m = P.load(d2).list[0];
        assert.ok(m.role === 'owner' && !m.kids, 'einziges Profil bleibt Verwalter und ist dann nie eingeschränkt');
        assert.deepStrictEqual(m.hide, ['chat']); assert.ok(!m.pin);
    });

    test('9.4 Familie: PIN – nur scrypt-Hash mit Salz, Prüfung, Sperre beim Start, Wartezeit nach Fehlversuchen', async () => {
        const P = require('../backend/profiles');
        const r1 = await P.hashPin('4711'), r2 = await P.hashPin('4711');
        assert.ok(/^[0-9a-f]{32}$/.test(r1.s) && /^[0-9a-f]{64}$/.test(r1.h)); assert.notStrictEqual(r1.h, r2.h, 'eigenes Salz je PIN');
        assert.ok(await P.checkPin(r1, '4711')); assert.ok(!(await P.checkPin(r1, '4712'))); assert.ok(!(await P.checkPin(r1, 'abc')));
        await assert.rejects(P.hashPin('12'), /4 bis 12 Ziffern/); await assert.rejects(P.hashPin('12ab'), /4 bis 12 Ziffern/);
        assert.strictEqual(P.backoff(4), 0); assert.strictEqual(P.backoff(5), 30000); assert.strictEqual(P.backoff(6), 60000); assert.strictEqual(P.backoff(40), 15 * 60000);

        const dir = tmp();
        let app = await mkApp(dir);
        await app.post({ act: 'prof_pin_set', pin: '4711' }, {});
        const file = fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8');
        assert.ok(!file.includes('4711'), 'PIN nie im Klartext');
        await assert.rejects(app.post({ act: 'prof_pin_set', pin: '1234', old: '0000' }, {}), /bisherige PIN/);
        app.tools.stop();
        // neuer Start: gesperrt
        app = await mkApp(dir);
        assert.ok(app.profiles.locked());
        await assert.rejects(app.post({ act: 'home_data' }, {}), /PIN geschützt/);
        await assert.rejects(app.post({ act: 'hm_state' }, {}), /PIN geschützt/);
        const g = await app.handle({ method: 'GET', query: new URLSearchParams('export=friends') });
        assert.strictEqual(g.status, 403, 'auch keine Exporte/Bilder');
        assert.ok(/"locked":true/.test(app.page()), 'Seite meldet den Sperr-Bildschirm');
        for (const a of ['nsfw_panic_full', 'nsfw_panic', 'nsfwx_safeword', 'toys_stop', 'hm_panic', 'hm_stop']) assert.strictEqual(app.profiles.gate(a), '', a + ' bleibt immer erlaubt');
        assert.strictEqual(app.profiles.gate('prof_list'), ''); assert.strictEqual(app.profiles.gate('prof_switch'), '');
        const lst = await app.post({ act: 'prof_list' }, {});
        assert.ok(lst.locked && lst.pin);
        await assert.rejects(app.post({ act: 'prof_unlock', pin: '0000' }, {}), /Falsche PIN/);
        assert.strictEqual(readJ(dir).list[0].fails, 2, 'Fehlversuche gezählt (auch die falsche alte PIN, übersteht Neustart)');
        await app.post({ act: 'prof_unlock', pin: '4711' }, {});
        assert.ok(!app.profiles.locked()); assert.strictEqual(readJ(dir).list[0].fails, 0);
        assert.ok((await app.post({ act: 'home_data' }, {})).ts);
        await app.post({ act: 'prof_lock' }, {});
        assert.ok(app.profiles.locked());
        for (let i = 0; i < 5; i++) await assert.rejects(app.post({ act: 'prof_unlock', pin: '9999' }, {}), /Falsche PIN/);
        await assert.rejects(app.post({ act: 'prof_unlock', pin: '4711' }, {}), /warten/, 'nach 5 Fehlversuchen Wartezeit – auch mit richtiger PIN');
        const j = readJ(dir); j.list[0].until = 0; writeJ(dir, j);
        await app.post({ act: 'prof_unlock', pin: '4711' }, {});
        await app.post({ act: 'prof_pin_clear', old: '4711' }, {});
        assert.ok(!readJ(dir).list[0].pin);
        app.tools.stop();
    });

    test('9.4 Familie: Kinder-/Jugendprofil – 18+ unmöglich trotz Verified 18+, Werkzeuge ausgeblendet, Panik geht', async () => {
        const P = require('../backend/profiles');
        const dir = tmp();
        const owner = await mkApp(dir);
        await assert.rejects(owner.post({ act: 'prof_add', kind: 'kids' }, {}), /PIN schützen/, 'ohne Verwalter-PIN keine Einschränkung');
        await owner.post({ act: 'prof_pin_set', pin: '2468' }, {});
        const r = await owner.post({ act: 'prof_add', kind: 'kids', label: 'Lea' }, {});
        const kid = r.items.find(p => p.kids);
        assert.ok(kid && kid.role === 'member' && kid.label === 'Lea'); assert.deepStrictEqual(kid.hide, P.KIDS_HIDE);
        owner.tools.stop();
        const app = await mkApp(dir);   // Neustart im Kinderprofil
        assert.ok(app.profiles.restricted() && !app.profiles.locked());
        grant18(app);
        assert.ok(app.account.age().verified, 'Attrappe: Verified 18+ gesetzt');
        const acc = app.nsfw.access();
        assert.ok(!acc.unlocked && acc.features.length === 0 && /Kinder/.test(acc.reason), '18+ trotz Verified 18+ aus');
        for (const a of ['nsfw_avatar', 'nsfwc_list', 'nsfwk_state', 'toys_state', 'tremote_state', 'sdadult_state']) await assert.rejects(app.post({ act: a }, {}), /Kinder-\/Jugendprofil/, a);
        await assert.rejects(app.post({ act: 'acct_nsfw', on: '1' }, {}), /Kinder-\/Jugendprofil/);
        assert.strictEqual(app.profiles.gate('acct_nsfw', { on: '0' }), '', 'ausschalten geht');
        await assert.rejects(app.post({ act: 'chat_list' }, {}), /ausgeblendet/);
        await assert.rejects(app.post({ act: 'plug_list' }, {}), /ausgeblendet/);
        assert.strictEqual(app.profiles.gate('nsfw_state'), ''); assert.strictEqual(app.profiles.gate('nsfw_panic_full'), '');
        await assert.rejects(app.post({ act: 'hm_run', id: 'adult_avatar', i: '0' }, {}), /Kinder-\/Jugendprofil/);
        const st = await app.post({ act: 'hm_state' }, {});
        assert.ok(st.kids && !st.adult && !st.actions.includes('adult_avatar'));
        const pan = await app.post({ act: 'hm_run', id: 'panic' }, {});   // Handmenü-/Sperr-Bildschirm-Panik geht immer (auch ohne 18+-Freigabe)
        assert.ok(pan.nsfw_off && !app.account.age().nsfw_on);
        // das Kind kann sich nicht selbst freischalten
        await assert.rejects(app.post({ act: 'prof_set', id: kid.id, kids: '0' }, {}), /Verwalter/);
        await assert.rejects(app.post({ act: 'prof_pin_reset', id: 'main' }, {}), /Verwalter/);
        await assert.rejects(app.post({ act: 'prof_remove', id: 'main' }, {}), /erste Konto|Verwalter/);
        assert.ok(app.nsfw.myToken() === '', 'keine geteilten Schlüssel im Kinderprofil');
        app.tools.stop();
    });

    test('9.4 Familie: Rollen – Verwalter, Mitglied, Gast; Verwalter bleibt immer erhalten', async () => {
        const dir = tmp();
        const app = await mkApp(dir);
        await assert.rejects(app.post({ act: 'prof_set', id: 'main', role: 'member' }, {}), /immer ein Verwalter/);
        await assert.rejects(app.post({ act: 'prof_set', id: 'main', kids: '1' }, {}), /Verwalter-Profil kann nicht eingeschränkt/);
        await app.post({ act: 'prof_pin_set', pin: '13579' }, {});
        const r = await app.post({ act: 'prof_add', kind: 'guest', label: 'Besuch' }, {});
        const guest = r.items.find(p => p.role === 'guest');
        // zurück zum Verwalter (Wechsel braucht keine PIN – das Ziel startet gesperrt)
        const j = readJ(dir); j.current = 'main'; writeJ(dir, j);
        app.profiles.unlocked = true;
        await assert.rejects(app.post({ act: 'prof_set', id: guest.id, role: 'boss' }, {}), /Unbekannte Rolle/);
        let s = await app.post({ act: 'prof_set', id: guest.id, hide: 'stream,plugins,quatsch', label: '<b>Gast</b>' }, {});
        const g2 = s.items.find(p => p.id === guest.id);
        assert.deepStrictEqual(g2.hide, ['stream', 'plugins']); assert.ok(!/[<>]/.test(g2.label));
        s = await app.post({ act: 'prof_set', id: guest.id, role: 'owner' }, {});
        await app.post({ act: 'prof_set', id: 'main', role: 'member' }, {}).catch(() => {});
        // Gast-Rechte (Profil direkt als Gast starten)
        const j2 = readJ(dir); j2.current = guest.id; j2.list.find(p => p.id === guest.id).role = 'guest'; j2.list.find(p => p.id === 'main').role = 'owner'; writeJ(dir, j2);
        const ga = await mkApp(dir);
        for (const a of ['backup_list', 'link_state', 'sync_state', 'prof_add', 'prof_remove', 'prof_set']) await assert.rejects(ga.post({ act: a, id: 'main' }, {}), /Gäste|Gast|Verwalter|ausgeblendet/, a);
        await assert.rejects(ga.post({ act: 'stream_status' }, {}), /ausgeblendet/);
        assert.strictEqual(ga.profiles.gate('nsfw_panic_full'), '');
        ga.tools.stop(); app.tools.stop();
    });

    test('9.4 Handmenü: feste Aktionsliste, Panik stoppt Spielzeug und schaltet NSFW aus, 18+ nur hinter den Sperren', async () => {
        const HM = require('../backend/handmenu');
        const dir = tmp();
        const app = await mkApp(dir);
        let stops = 0, remote = 0;
        app.toys = { stopAll: async () => { stops++; } };
        app.toyremote = { panic: () => { remote++; }, cfg: () => ({ recv_on: false }) };
        const sent = [];
        app.tools.apiAction = async (a, d) => { sent.push([a, d]); return { ok: true, msg: a }; };
        const st = await app.post({ act: 'hm_state' }, {});
        assert.ok(Array.isArray(st.friends) && st.actions.includes('panic') && !st.adult, 'ohne 18+-Freigabe kein 🔞-Bereich');
        await assert.rejects(app.post({ act: 'hm_run', id: 'nsfw_unlock' }, {}), /gibt es im Handmenü nicht/);
        await assert.rejects(app.post({ act: 'hm_run', id: '__proto__' }, {}), /gibt es im Handmenü nicht/);
        await assert.rejects(app.post({ act: 'hm_run', id: 'toString' }, {}), /gibt es im Handmenü nicht/);
        await assert.rejects(app.post({ act: 'hm_run', id: 'status', v: 'offline' }, {}), /Ungültiger Status/);
        await assert.rejects(app.post({ act: 'hm_run', id: 'osc_toggle', name: 'SPS_Secret' }, {}), /Lieblings-Schalter/);
        await assert.rejects(app.post({ act: 'hm_run', id: 'adult_avatar', i: '0' }, {}), /nicht freigeschaltet/);
        await app.post({ act: 'hm_run', id: 'status', v: 'busy' }, {});
        await app.post({ act: 'hm_run', id: 'chatbox', text: 'Hallo\nWelt ' + 'x'.repeat(300) }, {});
        const cb = sent.find(x => x[0] === 'chatbox')[1].text;
        assert.ok(!/\n/.test(cb) && Array.from(cb).length <= 144, 'Chatbox: eine Zeile, höchstens 144 Zeichen');
        await app.post({ act: 'hm_run', id: 'invite', uid: 'usr_x' }, {});
        assert.deepStrictEqual(sent.find(x => x[0] === 'friend')[1], { id: 'usr_x', op: 'invite' });
        // Panik: Spielzeug + Fernsteuerung sofort, NSFW aus (Server offline → lokal aus)
        grant18(app);
        assert.ok(app.account.age().nsfw_on);
        app.nsfw.accessMemo = null;
        const p = await app.post({ act: 'hm_run', id: 'panic' }, {});
        assert.ok(p.nsfw_off && stops >= 1 && remote === 1, 'Spielzeug gestoppt, Fernsteuerung aus');
        assert.ok(!app.account.age().nsfw_on, 'NSFW aus');
        assert.ok(app.nsfw.private, 'Privat-Modus an');
        await app.post({ act: 'hm_run', id: 'stop' }, {});
        assert.ok(stops >= 2);
        // 18+-Bereich nur mit Verified 18+ + Freischaltung und ohne Privat-Modus
        grant18(app); app.nsfw.private = false; app.nsfw.accessMemo = null;
        app.db.setSetting('nsfw_cfg', JSON.stringify({ pairs: [{ name: 'Paar A', sfw: 'avtr_00000000-0000-4000-8000-000000000001', nsfw: 'avtr_00000000-0000-4000-8000-000000000002' }] }));
        const st2 = await app.post({ act: 'hm_state' }, {});
        assert.ok(st2.adult && st2.adult.pairs[0].label === 'Paar A' && st2.actions.includes('adult_avatar'));
        app.nsfw.private = true;
        assert.ok(!(await app.post({ act: 'hm_state' }, {})).adult, 'im Privat-Modus kein 🔞');
        assert.ok(Object.keys(HM.ACTIONS).every(k => /^[a-z_]+$/.test(k)));
        app.tools.stop();
    });

    test('9.4 Handmenü: Seite und Einstellungen vorhanden, Panik zuerst, keine Inline-Skripte', () => {
        const R = path.join(__dirname, '..', 'renderer');
        const html = fs.readFileSync(path.join(R, 'hand.html'), 'utf8');
        assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html) && !/\son[a-z]+=/i.test(html), 'CSP: keine Inline-Skripte/Handler');
        const js = fs.readFileSync(path.join(R, 'js', 'nexus-handmenu.js'), 'utf8');
        assert.ok(js.indexOf("btn('panic'") > 0 && js.indexOf("btn('panic'") < js.indexOf("btn('status'"), 'Panik vor allem anderen');
        const S = require('../backend/settings');
        const keys = (S.FIELDS || []).map(f => f[0]);
        if (keys.length) { assert.ok(keys.includes('vr.handmenu') && keys.includes('vr.handmenu_hand')); }
        const ov = fs.readFileSync(path.join(__dirname, '..', 'vroverlay.js'), 'utf8');
        assert.ok(/handUrl/.test(ov) && /vr\.handmenu/.test(ov));
    });
};

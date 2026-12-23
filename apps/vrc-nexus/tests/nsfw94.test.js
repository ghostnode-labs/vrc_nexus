'use strict';
/* 9.4 – 🔞 18+-Zentrale (backend/nsfwhub.js): Sperren aller 18+-Einstiege, Einverständnis vor der ersten Nutzung, gemeinsame Grenzen,
 * Abgleich nur Ende-zu-Ende und andere Geräte dürfen nur senken, Ein-Klick-Privat breitet sich aus wie die Panik, Panik erreicht alle
 * Empfänger, Export (verschlüsselt) und Löschen, Plugin-Prüfung, Sicherheits-Prüfung. Nur Attrappen: kein Konto, kein Intiface, kein Server.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const H = require('../backend/nsfwhub');

const ME = 'usr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444';
const ALL = Object.keys(H.FEATS);
const crypt = { encrypt: s => 'enc:' + Buffer.from(String(s)).toString('base64'), decrypt: s => (String(s).startsWith('enc:') ? Buffer.from(String(s).slice(4), 'base64').toString() : '{}') };
const grant = (app, on = true) => { app.account.store({ token: 'a'.repeat(64), at: Date.now(), account: { vrc_id: ME, name: 'T', verified18: true, age_status: '18+', age_until: Math.floor(Date.now() / 1000) + 86400, nsfw_on: on } }); app.nsfw.accessMemo = null; };

async function mk() {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-n18-')) } });
    app.game.osc.stopListen(); app.tools.alert = () => {};
    app.vrc.account = () => ({ vrc_id: ME, me: {}, display_name: 'T' });
    app.game.osc.chatbox = async () => {}; app.game.osc.sendParam = async () => {};
    app.account.call = async (a, b) => { if (a === 'nsfw') return { account: Object.assign({}, app.account.current().account, { nsfw_on: !!b.on }) }; if (a === 'private') return { account: Object.assign({}, app.account.current().account, { private: !!b.on }) }; return {}; };
    const t = app.toys, sent = [];
    if (t) { t.ws = { readyState: 1, send() {} }; t.req = async m => { sent.push(m); return {}; }; t.addDevice({ DeviceIndex: 0, DeviceName: 'Testgerät', DeviceMessageTimingGap: 0, DeviceMessages: { ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate' }] } }); }
    const done = () => { try { app.nsfwkreativ.halt('t'); } catch (e) { /* egal */ } if (t) t.stop(); app.tools.stop(); if (app.toyremote) app.toyremote.stop(); app.nsfwhub.stop(); };
    return { app, hub: app.nsfwhub, t, sent, done };
}
/** alle Aktionsnamen eines 18+-Moduls aus dem Quelltext */
const actsOf = (file, rx) => [...new Set([...fs.readFileSync(path.join(__dirname, '../backend', file), 'utf8').matchAll(rx)].map(m => m[1]))];
const lastScalar = sent => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i].ScalarCmd) return sent[i].ScalarCmd.Scalars[0].Scalar; return null; };

module.exports = test => {
    test('9.4 🔞 Zentrale: jeder 18+-Einstieg ohne Freigabe gesperrt, Einverständnis vor der ersten Nutzung, Sicherheit geht immer', async () => {
        const { app, hub, done } = await mk();
        try {
            // gesperrt: n18-Aktionen verraten nichts
            for (const a of ['n18_state', 'n18_limits', 'n18_consent', 'n18_selfcheck', 'n18_compat', 'n18_export', 'n18_plugin', 'n18_privacy', 'n18_pending']) await assert.rejects(app.post({ act: a, feat: 'toys', on: '1', confirm: '1' }, {}), /Nicht freigeschaltet/, a);
            for (const f of ALL) assert.strictEqual(hub.gate(f).why, 'locked', f);
            // freigeschaltet, aber ohne Einverständnis: alle 18+-Aktionen aller Module werden vom Router abgelehnt (außer Sicherheit/Lesen)
            grant(app);
            const acts = [].concat(actsOf('toys.js', /case '(toys3?_[a-z0-9_]+)'/g), actsOf('toyremote.js', /case '(tremote_[a-z_]+)'/g), actsOf('nsfwcol.js', /case '(nsfwc_[a-z_]+)'/g),
                actsOf('nsfwkreativ.js', /case '(nsfwk_[a-z_]+)'/g), actsOf('nsfw.js', /case '(nsfw_[a-z_]+)'/g), actsOf('remote.js', /case '(remote_[a-z_]+)'/g), actsOf('sdadult.js', /case '(sdadult_[a-z_]+)'/g));
            assert.ok(acts.length > 60, 'genug Aktionen gefunden: ' + acts.length);
            let gated = 0;
            for (const act of acts) {
                const safe = H.SAFE.has(act) || /_(state|status|get)$/.test(act) || act.startsWith('nsfw_admin_');
                if (safe) { assert.doesNotThrow(() => hub.guard(act), act); continue; }
                assert.throws(() => hub.guard(act), /Erst einwilligen/, act + ' ohne Einverständnis'); gated++;
            }
            assert.ok(gated > 50, 'gesperrte Aktionen: ' + gated);
            await assert.rejects(app.post({ act: 'toys_set', device: 'all', level: '0.5' }, {}), /Erst einwilligen/);
            // Sicherheits-Aktionen gehen ohne Einverständnis
            assert.ok((await app.post({ act: 'toys_stop' }, {})).msg);
            assert.ok((await app.post({ act: 'nsfwk_halt' }, {})).ok);
            // Einverständnis braucht ausdrückliche Bestätigung
            await assert.rejects(app.post({ act: 'n18_consent', feat: 'basis', on: '1' }, {}), /bestätigen/);
            let st = await app.post({ act: 'n18_consent', feat: 'basis', on: '1', confirm: '1' }, {});
            assert.ok(st.feats.find(f => f.id === 'basis').ok);
            assert.throws(() => hub.guard('toys_set'), /Spielzeug-Steuerung/, 'je Funktion eigenes Einverständnis');
            assert.ok((await app.post({ act: 'nsfw_state' }, {})).hub.consent.basis, 'nsfw_state meldet den Stand für die Einverständnis-Karte');
            st = await app.post({ act: 'n18_consent', feat: 'toys', on: '1', confirm: '1' }, {});
            assert.doesNotThrow(() => hub.guard('toys_set'));
            // Chatbox-Texte brauchen zusätzlich „Chatbox“
            assert.throws(() => hub.guard('nsfw_chat'), /Chatbox/);
            // Uhr / Handy / Stream Deck / Fernsteuerung je eigenes Einverständnis
            for (const f of ['watch', 'phone', 'streamdeck', 'remote', 'voice', 'media', 'kreativ']) assert.strictEqual(hub.gate(f).why, 'consent', f);
            assert.strictEqual(hub.gate('plugins').why, 'limit', 'Plugins sind in den Grenzen standardmäßig aus');
            assert.strictEqual(app.sdadult.gate({ scope: 'all' }).ok, false, 'Stream Deck ohne Einverständnis gesperrt');
            // Oberfläche: Einverständnis-Karte vor der Unterseite, keine Inline-Skripte
            const ns = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-nsfw.js'), 'utf8'), n94 = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-nsfw94.js'), 'utf8');
            assert.ok(ns.indexOf('needConsent(sub, st)') > 0 && ns.indexOf('needConsent(sub, st)') < ns.indexOf("if (sub === 'fun')"), 'Einverständnis vor dem Aufbau der Unterseite');
            assert.ok(!/onclick=|on[a-z]+="/i.test(n94) && /data-n18c/.test(n94) && /disabled>/.test(n94), 'Knopf erst nach dem Haken, keine Inline-Handler');
            assert.ok(/nexus-nsfw94\.js/.test(fs.readFileSync(path.join(__dirname, '../renderer/page.html'), 'utf8')));
        } finally { done(); }
    });

    test('9.4 🔞 Zentrale: gemeinsame Grenzen gelten überall, Widerruf stoppt sofort, gesperrt = 0', async () => {
        const { app, hub, t, sent, done } = await mk();
        try {
            grant(app); hub.consent(ALL, true);
            await app.post({ act: 'toys_set', device: 'all', level: '1' }, {});
            assert.strictEqual(lastScalar(sent), 1, 'ohne Grenze volle Stärke');
            await app.post({ act: 'n18_limits', max_level: '40' }, {});
            await app.post({ act: 'toys_set', device: 'all', level: '1' }, {});
            assert.strictEqual(lastScalar(sent), 0.4, 'Höchst-Stärke greift im Treiber');
            await app.post({ act: 'n18_limits', remote_max: '80' }, {});
            assert.strictEqual(hub.cap('remote'), 0.4, 'Fernsteuerung nie über der Höchst-Stärke');
            await app.post({ act: 'n18_limits', remote_max: '25' }, {});
            assert.strictEqual(hub.cap('remote'), 0.25);
            // Funktion in den Grenzen aus → überall aus (Router, Uhr-Pfad, Stream Deck)
            await app.post({ act: 'n18_limits', allow_streamdeck: '0', allow_watch: '0' }, {});
            assert.strictEqual(hub.gate('streamdeck').why, 'limit'); assert.strictEqual(app.sdadult.gate({ scope: 'all' }).ok, false);
            assert.throws(() => hub.guard('sdadult_cfg'), /ausgeschaltet/);
            // Privat-Modus sperrt Inhalte, nicht die Sicherheit
            app.nsfw.private = true;
            for (const f of H.PRIVATE_BLOCK) assert.strictEqual(hub.gate(f).why, 'private', f);
            app.nsfw.private = false;
            // Widerruf: Spielzeug sofort 0 (auch wenn noch ein Pegel gesetzt ist)
            t.level.set(0, 1);
            await app.post({ act: 'n18_consent', feat: 'toys', on: '0' }, {});
            await t.drive(t.devices.get(0), true);
            assert.strictEqual(lastScalar(sent), 0, 'nach Widerruf geht nichts mehr raus');
            await assert.rejects(app.post({ act: 'toys_set', device: 'all', level: '1' }, {}), /Erst einwilligen/);
            // gesperrt (NSFW aus) → Router lässt die Module selbst ablehnen
            hub.consent(['toys'], true); grant(app, false);
            await assert.rejects(app.post({ act: 'toys_set', device: 'all', level: '1' }, {}), /Nicht freigeschaltet/);
        } finally { done(); }
    });

    test('9.4 🔞 Zentrale: Abgleich nur Ende-zu-Ende, andere Geräte dürfen nur senken, Lockern nur nach Bestätigung hier', async () => {
        const { SettingSync, HUB } = require('../backend/settingsync');
        const A = await mk(), B = await mk();
        const srv = { rev: 0, data: '', device: '' };
        const link = { base: () => 'https://dash.test', token: () => 'gnx_t', req: async (m, a, b) => {
            if (a === 'sync_get') return { ok: true, rev: srv.rev, device: srv.device, data: srv.data };
            if (b.base !== srv.rev) throw new Error('HTTP 409');
            Object.assign(srv, { rev: srv.rev + 1, data: b.data, device: b.device }); return { ok: true, rev: srv.rev };
        } };
        const ss = x => { const s = new SettingSync(x.app, crypt, { key: 'n18t_state', link: () => link }); s.device = () => (x === A ? 'PC-A' : 'Laptop-B'); s.setPass('abgleich-passwort-18'); return s; };
        const sa = ss(A), sb = ss(B);
        try {
            for (const x of [A, B]) { grant(x.app); x.hub.consent(ALL, true); }
            // Standard: nur lokal → nichts 18+ im Abgleich
            assert.strictEqual(A.hub.syncValue(), null);
            assert.ok(!(HUB in sa.local()));
            A.hub.consent(['sync'], false);
            await assert.rejects(A.app.post({ act: 'n18_privacy', sync_on: '1' }, {}), /zustimmen/, 'Abgleich nur mit Einverständnis');
            A.hub.consent(['sync'], true);
            await A.app.post({ act: 'n18_privacy', strict_local: '1' }, {});
            await assert.rejects(A.app.post({ act: 'n18_privacy', sync_on: '1' }, {}), /Streng lokal/);
            for (const x of [A, B]) await x.app.post({ act: 'n18_privacy', strict_local: '0', sync_on: '1' }, {});
            await A.app.post({ act: 'n18_limits', max_level: '50', remote_max: '40' }, {});
            await sa.sync();
            const raw = Buffer.from(srv.data, 'base64').toString('latin1');
            assert.ok(!/max_level|remote_max|nsfw|toys/.test(raw), 'Server sieht nur Chiffretext');
            // B übernimmt die niedrigeren Werte sofort
            await sb.sync();
            assert.deepStrictEqual([B.hub.limits().max_level, B.hub.limits().remote_max], [50, 40], 'senken gilt sofort');
            // A lockert → B bekommt nur einen Vorschlag
            await A.app.post({ act: 'n18_limits', max_level: '90' }, {});
            await sa.sync(); await sb.sync();
            assert.strictEqual(B.hub.limits().max_level, 50, 'lockern gilt nicht ohne Bestätigung');
            let st = await B.app.post({ act: 'n18_state' }, {});
            assert.ok(st.pending.some(p => p.key === 'max_level' && p.value === 90), JSON.stringify(st.pending));
            // Ablehnen: kommt nicht wieder, und der strengere Stand wird zum neuesten
            await B.app.post({ act: 'n18_pending', key: 'max_level', accept: '0' }, {});
            await sb.sync();
            assert.ok(!(await B.app.post({ act: 'n18_state' }, {})).pending.length, 'abgelehnt bleibt abgelehnt');
            await sa.sync();
            assert.strictEqual(A.hub.limits().max_level, 50, 'A übernimmt den strengeren Stand von B');
            // B lockert selbst (hier bestätigt) → A bekommt Vorschlag, Annehmen gilt
            await B.app.post({ act: 'n18_limits', max_level: '70' }, {});
            await sb.sync(); await sa.sync();
            assert.strictEqual(A.hub.limits().max_level, 50);
            await A.app.post({ act: 'n18_pending', key: 'max_level', accept: '1' }, {});
            assert.strictEqual(A.hub.limits().max_level, 70, 'nach Bestätigung hier');
            // Funktion aus / Widerruf wandern sofort mit, Zustimmung nicht
            await A.app.post({ act: 'n18_limits', allow_remote: '0' }, {});
            await A.app.post({ act: 'n18_consent', feat: 'kreativ', on: '0' }, {});
            await sa.sync(); await sb.sync();
            assert.strictEqual(B.hub.limits().allow.remote, false); assert.ok(!B.hub.consentOk('kreativ'), 'Widerruf gilt auf allen Geräten');
            await A.app.post({ act: 'n18_consent', feat: 'kreativ', on: '1', confirm: '1' }, {});
            await sa.sync(); await sb.sync();
            assert.ok(!B.hub.consentOk('kreativ'), 'Zustimmung gibt man an jedem Gerät selbst');
            // Panik-Aktionen: mehr Panik sofort, weniger nur als Vorschlag
            await B.app.post({ act: 'nsfw_cfg', panic_toys: '0' }, {});
            A.app.nsfw.saveCfg({ panic_chat: '0' }); A.hub.changed();
            await sa.sync(); await sb.sync();
            assert.strictEqual(B.app.nsfw.cfg().panic_chat, true, 'Panik-Aktion aus nicht ohne Bestätigung');
            // Konflikt-Anzeige in den (nicht-18+) Einstellungen verrät nichts
            sb.save(Object.assign(sb.state(), { conflicts: [{ key: HUB, mine: { limits: { max_level: 3 } }, theirs: { x: 1 }, won: 'mine', device: 'x', at: 1 }] }));
            const c = sb.status().conflicts[0];
            assert.deepStrictEqual([c.label, c.mine, c.theirs], ['18+ ***', '***', '***']);
            // gesperrtes Gerät nimmt nichts an und löscht nichts
            grant(B.app, false);
            assert.strictEqual(B.hub.applyRemote({ v: 1, limits: { max_level: 1 } }, 'x'), 0);
            assert.ok(sb.local(new Set()) && !(HUB in sb.local()));
            // streng lokal: kein Abgleich, Cloud-Sicherung ohne 18+-Einträge
            await A.app.post({ act: 'n18_privacy', strict_local: '1' }, {});
            assert.strictEqual(A.hub.syncValue(), null);
            A.app.db.setSetting('toys_cfg', '{"max":77}');
            const SQL = A.app.db.raw.constructor, copy = new SQL(A.hub.backupBytes(A.app.db.raw.export()));
            const keys = copy.exec('SELECT key FROM settings')[0].values.map(r => r[0]); copy.close();
            assert.ok(!keys.some(k => H.DATA_KEYS.includes(k)) && keys.length > 0, 'Sicherung ohne 18+-Daten');
            assert.ok(A.app.db.setting('toys_cfg', '') !== '', 'lokal bleibt alles');
            assert.ok(/nsfwhub\.backupBytes/.test(fs.readFileSync(path.join(__dirname, '../backend/cloudbackup.js'), 'utf8')));
        } finally { A.done(); B.done(); }
    });

    test('9.4 🔞 Ein-Klick-Privat breitet sich aus wie die Panik (Heimnetz, Handy → PC, Webseite, Uhr); Panik erreicht alle Empfänger', async () => {
        const { app, hub, done } = await mk();
        try {
            grant(app); hub.consent(ALL, true);
            const calls = [];
            app.lansync.privateOut = async () => { calls.push('lan'); return 'hub'; };
            app.account.setPrivate = async on => { calls.push('web:' + on); return {}; };
            let r = await app.post({ act: 'n18_private_all', on: '1' }, {});
            assert.ok(app.nsfw.private && r.private, 'hier sofort privat');
            assert.deepStrictEqual(calls.sort(), ['lan', 'web:true']);
            assert.ok(app.watch ? app.watch.state({ id: 'x', name: 'Uhr', kind: 'watch' }).private : true, 'Uhr sieht „privat“');
            // Handy (gekoppelt) → PC; der PC schickt nicht zurück
            assert.ok(require('../backend/watch').PHONE_ACTS.has('n18_private_all'));
            calls.length = 0; app.nsfw.private = false;
            await app.post({ act: 'n18_private_all', on: '1', from: 'phone' }, {});
            assert.ok(app.nsfw.private && calls.includes('lan') && calls.includes('web:true'));
            // Uhr: „privat an“ = Ein-Klick-Privat
            assert.ok(/case 'private': r = b\.on === false[^\n]*n18_private_all/.test(fs.readFileSync(path.join(__dirname, '../backend/watch.js'), 'utf8')));
            // Heimnetz: Partner-PC meldet „privat“ → hier übernehmen, nicht zurückschicken
            calls.length = 0; app.nsfw.private = false;
            app.lansync.panicServe({ op: 'private' });
            await new Promise(s => setTimeout(s, 30));
            assert.ok(app.nsfw.private && !calls.includes('lan'), 'vom Heimnetz übernommen');
            // Webseite meldet „privat“ (Konto-Abfrage) → übernehmen, nicht an die Webseite zurück
            calls.length = 0; app.nsfw.private = false;
            hub.fromWeb({ private: true }); await new Promise(s => setTimeout(s, 30));
            assert.ok(app.nsfw.private && !calls.some(c => c.startsWith('web')) && calls.includes('lan'));
            // beenden nur hier (+ Webseite), nie automatisch auf anderen Geräten
            calls.length = 0;
            r = await app.post({ act: 'n18_private_all', on: '0' }, {});
            assert.ok(!app.nsfw.private && !calls.includes('lan') && calls.includes('web:false'));
            // Panik: jeder Empfänger wird erreicht
            const hit = new Set(), spy = (o, k, name) => { const f = o[k]; o[k] = function (...a) { hit.add(name); return f.apply(this, a); }; };
            spy(app.toys, 'stopAll', 'toys'); spy(app.toyremote, 'panic', 'tremote'); spy(app.nsfwkreativ, 'halt', 'kreativ'); spy(app.lansync, 'panicOut', 'lan');
            if (app.voice2) spy(app.voice2, 'onPanic', 'voice'); if (app.studio) spy(app.studio, 'onPanic', 'studio'); if (app.watch) spy(app.watch, 'revokeAdult', 'watch');
            app.toyremote.cfg = () => Object.assign({}, app.toyremote.constructor.prototype.cfg.call(app.toyremote), { recv_on: true });
            if (app.watch) app.watch.hookPanic();
            r = await app.post({ act: 'nsfw_panic_full' }, {});
            await new Promise(s => setTimeout(s, 30));
            const want = ['toys', 'tremote', 'kreativ', 'lan'].concat(app.voice2 ? ['voice'] : [], app.studio ? ['studio'] : [], app.watch ? ['watch'] : []);
            for (const w of want) assert.ok(hit.has(w), 'Panik erreicht ' + w);
            assert.ok(r.nsfw_off && !app.nsfw.access().unlocked, 'NSFW danach aus');
            for (const f of ALL) assert.ok(!hub.allowed(f), 'nach Panik zu: ' + f);
        } finally { done(); }
    });

    test('9.4 🔞 Sicherheits-Prüfung, Kompatibilität, Plugin-Schnittstelle', async () => {
        const { app, hub, done } = await mk();
        try {
            grant(app); hub.consent(ALL, true);
            const st = await app.post({ act: 'n18_selfcheck' }, {});
            assert.ok(st.checks.length >= 8 && st.checks.every(c => c.ok), JSON.stringify(st.checks.filter(c => !c.ok)));
            assert.ok(app.nsfw.access().unlocked && hub.consentOk('toys'), 'Prüfung ändert nichts');
            // Kompatibilität: Gerät ohne Ausgänge und alte Uhr werden gemeldet
            app.toys.server = { name: 'Intiface', version: 2 };
            app.toys.addDevice({ DeviceIndex: 5, DeviceName: 'Altgerät', DeviceMessages: {} });
            const c = (await app.post({ act: 'n18_compat' }, {})).compat;
            assert.ok(c.items.find(i => i.kind === 'server').ok === 'old' && c.items.find(i => i.name === 'Altgerät').ok === 'old' && c.items.find(i => i.name === 'Testgerät').ok === 'ok', JSON.stringify(c.items));
            assert.strictEqual(H.vcmp('9.3.9', '9.4.0') < 0 && H.vcmp('9.10.0', '9.4.0') > 0, true);
            // Plugins: alles muss stimmen
            const pl = app.plugins || (app.plugins = {});
            pl.reviewed = id => id === 'gut.plugin'; pl.has = (id, p) => p === 'nsfw.toys';
            assert.strictEqual(app.nsfw.pluginAllowed('gut.plugin', 'nsfw.toys'), false, 'Grenzen: Plugins standardmäßig aus');
            await app.post({ act: 'n18_limits', allow_plugins: '1' }, {});
            assert.strictEqual(app.nsfw.pluginGate('gut.plugin', 'nsfw.toys').why, 'local', 'je Plugin hier erlauben');
            await app.post({ act: 'n18_plugin', id: 'gut.plugin', perm: 'nsfw.toys', on: '1' }, {});
            assert.strictEqual(app.nsfw.pluginAllowed('gut.plugin', 'nsfw.toys'), true);
            assert.strictEqual(app.nsfw.pluginAllowed('boese.plugin', 'nsfw.toys'), false, 'ungeprüft');
            assert.strictEqual(app.nsfw.pluginAllowed('gut.plugin', 'nsfw.state'), false, 'Recht nicht erteilt');
            assert.strictEqual(app.nsfw.pluginAllowed('gut.plugin', 'nsfw.alles'), false, 'unbekanntes Recht');
            app.nsfw.private = true; assert.strictEqual(app.nsfw.pluginAllowed('gut.plugin', 'nsfw.toys'), false, 'nie im Privat-Modus'); app.nsfw.private = false;
            app.nsfw.panicAt = Date.now(); assert.strictEqual(app.nsfw.pluginGate('gut.plugin', 'nsfw.toys').why, 'panic'); app.nsfw.panicAt = 0;
            hub.consent(['plugins'], false); assert.strictEqual(app.nsfw.pluginAllowed('gut.plugin', 'nsfw.toys'), false, 'Widerruf');
            hub.consent(['plugins'], true); grant(app, false); assert.strictEqual(app.nsfw.pluginAllowed('gut.plugin', 'nsfw.toys'), false, 'gesperrt');
        } finally { done(); }
    });

    test('9.4 🔞 Export (verschlüsselte Datei, gleiches Format wie die Webseite) und Löschen aller 18+-Daten', async () => {
        const { app, hub, done } = await mk();
        try {
            grant(app); hub.consent(ALL, true);
            await app.post({ act: 'nsfw_cfg', yes: 'Kuscheln', no: 'Nichts Hartes' }, {});
            app.db.setSetting('toys_cfg', JSON.stringify({ max: 66 }));
            app.db.setSetting('nsfw_token', 'GEHEIMER-ROLLENSCHLUESSEL');
            await assert.rejects(app.post({ act: 'n18_export', pass: 'kurz' }, {}), /10 Zeichen/);
            const ex = await app.post({ act: 'n18_export', pass: 'export-passwort-1' }, {});
            const bin = Buffer.from(ex.data, 'base64');
            assert.ok(bin.subarray(0, 4).toString() === 'GN18' && /\.gn18$/.test(ex.file));
            assert.ok(!bin.toString('latin1').includes('Kuscheln'), 'Datei verschlüsselt');
            const o = H.open(bin, 'export-passwort-1');
            assert.ok(o.kind === 'vrc-nexus-18plus' && o.data.nsfw_cfg.yes === 'Kuscheln' && o.data.toys_cfg.max === 66 && o.data.nsfw_hub.limits.max_level === 100, JSON.stringify(Object.keys(o.data)));
            assert.ok(!JSON.stringify(o).includes('GEHEIMER'), 'keine Rollen-Schlüssel im Export');
            assert.throws(() => H.open(bin, 'falsches-passwort'), /Falsches Passwort/);
            assert.ok((await app.post({ act: 'n18_export_check', data: ex.data, pass: 'export-passwort-1' }, {})).ok);
            // Handy-crypto kann das Format auch
            const shim = path.join(__dirname, '..', '..', 'vrc-nexus-android', 'src', 'shims', 'crypto.js');
            if (fs.existsSync(path.join(__dirname, '..', '..', 'vrc-nexus-android', 'node_modules'))) {
                const sc = require(shim);
                assert.strictEqual(sc.pbkdf2Sync('passwort-xyz', Buffer.alloc(16, 7), 1000, 32, 'sha256').toString('hex'), require('crypto').pbkdf2Sync('passwort-xyz', Buffer.alloc(16, 7), 1000, 32, 'sha256').toString('hex'));
            }
            // Löschen: Bestätigung, Panik zuerst, danach alles weg, Rollen-Schlüssel bleibt
            await assert.rejects(app.post({ act: 'n18_wipe', confirm: 'ja' }, {}), /LÖSCHEN/);
            let panicked = false; const p0 = app.nsfw.panic; app.nsfw.panic = async (...a) => { panicked = true; return p0.apply(app.nsfw, a); };
            const r = await app.post({ act: 'n18_wipe', confirm: 'löschen' }, {});
            assert.ok(panicked && r.wiped >= 3, JSON.stringify(r));
            for (const k of H.DATA_KEYS) assert.strictEqual(app.db.setting(k, ''), '', 'gelöscht: ' + k);
            assert.strictEqual(app.db.setting('nsfw_token', ''), 'GEHEIMER-ROLLENSCHLUESSEL');
            assert.ok(!hub.consentOk('toys') && hub.limits().max_level === 100, 'Einverständnis und Grenzen zurück auf Anfang');
            // auch gesperrt möglich (eigene Daten löschen geht immer)
            grant(app, false);
            assert.ok((await app.post({ act: 'n18_wipe', confirm: 'LÖSCHEN' }, {})).ok);
            // NSFW-Details nur im 🔞-Changelog
            const cl = fs.readFileSync(path.join(__dirname, '../backend/CHANGELOG-NSFW.md'), 'utf8');
            assert.ok(/### New in 9\.4\.0[\s\S]*18\+ hub/i.test(cl), 'CHANGELOG-NSFW.md beschreibt die Zentrale');
        } finally { done(); }
    });
};

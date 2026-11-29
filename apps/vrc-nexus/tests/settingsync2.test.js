'use strict';
/* 9.2 Öffnung & Föderation – Einstellungs-Abgleich 2.0 (backend/settingsync.js): eigenes Abgleich-Passwort, scrypt + AES-256-GCM
 * mit authentifiziertem Kopf, last-writer-wins je Einstellung, Grabsteine, Konflikte + „Meine behalten“, gerätespezifische Werte
 * und Geheimnisse bleiben lokal. Server = Attrappe von client.php sync_get/sync_put. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = test => {
    test('9.2: Einstellungs-Abgleich 2.0 – eigenes Passwort, nur Chiffretext, je Einstellung neueste Änderung, Konflikte, Grabsteine, keine Geheimnisse', async () => {
        const { NexusApp } = require('../backend/app');
        const { SettingSync } = require('../backend/settingsync');
        const { CloudBackup } = require('../backend/cloudbackup');
        // Server wie client.php sync_get/sync_put (nur ein undurchsichtiger Block mit Revision)
        const srv = { rev: 0, device: '', data: '', puts: 0 };
        const link = { base: () => 'https://dash.test', token: () => 'gnx_test', req: async (m, a, b) => {
            if (a === 'sync_get') return { ok: true, rev: srv.rev, device: srv.device, data: srv.data };
            if (a !== 'sync_put') throw new Error('unerwartet: ' + a);
            if (b.base !== srv.rev) throw new Error('Dashboard antwortet mit HTTP 409.');
            assert.ok(/^[A-Za-z0-9+/=]+$/.test(b.data) && b.data.length <= 700000);
            Object.assign(srv, { rev: srv.rev + 1, device: b.device, data: b.data, puts: srv.puts + 1 }); return { ok: true, rev: srv.rev };
        } };
        // Geräteschlüssel-Attrappe: speichert nie im Klartext
        const crypt = { encrypt: s => 'enc:' + Buffer.from(String(s)).toString('base64'), decrypt: s => (String(s).startsWith('enc:') ? Buffer.from(String(s).slice(4), 'base64').toString() : '') };
        const mk = async () => {
            const a = new NexusApp({ db: await openDatabase(null), crypt, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ss2-')) } });
            a.game.osc.stopListen(); a.tools.alert = () => {}; a.settingsync.linkFn = () => link; return a;
        };
        const A = await mk(), B = await mk();
        const s = a => a.settings.all();
        try {
            // Passwort
            await assert.rejects(A.post({ act: 'sync_now' }, {}), /Abgleich-Passwort/);
            await assert.rejects(A.post({ act: 'sync_pass', pass: 'kurz' }, {}), /mindestens 10/);
            let r = await A.post({ act: 'sync_pass', pass: 'geheimer-abgleich-1' }, {});
            assert.strictEqual(r.pass_source, 'sync');
            assert.ok(!A.db.setting('sync_pass', '').includes('geheimer'), 'Passwort nur verschlüsselt gespeichert');
            await B.post({ act: 'sync_pass', pass: 'geheimer-abgleich-1' }, {});
            // A lädt hoch – Geheimnisse, Webhooks und Geräte-Ordner bleiben auf dem Gerät
            A.ctools.importSettings({ settings: { 'ui.theme': 'snow', 'ui.zoom': 110, 'media.photo_dir': 'C:\\A\\Bilder' } });
            A.settings.save({ 'int.webhook': 'https://discord.com/api/webhooks/123/abc' });
            B.ctools.importSettings({ settings: { 'ui.theme': 'midnight', 'media.photo_dir': 'D:\\B' } });
            r = await A.post({ act: 'sync_now' }, {}); assert.ok(r.pushed && srv.rev === 1, JSON.stringify(r));
            const raw = Buffer.from(srv.data, 'base64');
            assert.strictEqual(raw.subarray(0, 4).toString(), 'NXS2');
            assert.deepStrictEqual([...raw.subarray(4, 7)], [17, 8, 1], 'scrypt N=2^17, r=8, p=1');
            for (const bad of ['snow', 'Bilder', 'webhooks', s(A)['int.api_token']]) assert.ok(!raw.toString('latin1').includes(bad), 'Server sieht nur Chiffretext: ' + bad);
            const doc = (await A.settingsync.open(srv.data, 'geheimer-abgleich-1')).obj;
            assert.strictEqual(doc.v, 2);
            assert.strictEqual(doc.entries['s:ui.theme'].v, 'snow');
            for (const k of ['s:media.photo_dir', 's:int.webhook', 's:int.api_token', 's:adv.api_base', 's:int.api_port']) assert.ok(!(k in doc.entries), 'nicht im Abgleich: ' + k);
            // erster Abgleich von B: der vorhandene Stand gewinnt, B behält seinen Ordner
            r = await B.post({ act: 'sync_now' }, {});
            assert.ok(!r.pushed && r.pulled >= 2, JSON.stringify(r));
            assert.deepStrictEqual([s(B)['ui.theme'], s(B)['ui.zoom'], s(B)['media.photo_dir'], s(B)['int.webhook']], ['snow', 110, 'D:\\B', '']);
            // getrennte Änderungen auf beiden Seiten bleiben beide erhalten
            A.settings.save({ 'ui.zoom': 120 }); B.settings.save({ 'ui.lang': 'en' });
            await A.post({ act: 'sync_now' }, {}); r = await B.post({ act: 'sync_now' }, {});
            assert.ok(r.pushed && !r.new_conflicts && !r.conflicts.length);
            await A.post({ act: 'sync_now' }, {});
            assert.deepStrictEqual([s(A)['ui.zoom'], s(A)['ui.lang'], s(B)['ui.zoom'], s(B)['ui.lang']], [120, 'en', 120, 'en']);
            // Konflikt: B ändert zuerst, A später – A gleicht zuerst ab; B bekommt trotzdem die jüngere Änderung (A) + Konflikt-Hinweis
            B.settings.save({ 'ui.theme': 'midnight' }); await sleep(15); A.settings.save({ 'ui.theme': 'sakura' });
            await A.post({ act: 'sync_now' }, {});
            r = await B.post({ act: 'sync_now' }, {});
            assert.strictEqual(s(B)['ui.theme'], 'sakura', 'jüngere Änderung gewinnt, auch wenn sie zuerst oben war');
            assert.ok(r.new_conflicts === 1 && r.conflicts.length === 1);
            assert.deepStrictEqual([r.conflicts[0].key, r.conflicts[0].mine, r.conflicts[0].theirs, r.conflicts[0].won], ['s:ui.theme', 'midnight', 'sakura', 'theirs']);
            assert.ok(r.conflicts[0].label, 'Name der Einstellung für die Anzeige');
            // umgekehrt: hier später geändert, dort älter → meins gewinnt und wird hochgeladen
            A.settings.save({ 'ui.zoom': 90 }); await sleep(15); B.settings.save({ 'ui.zoom': 95 });
            await A.post({ act: 'sync_now' }, {}); r = await B.post({ act: 'sync_now' }, {});
            assert.ok(r.pushed && s(B)['ui.zoom'] === 95);
            await A.post({ act: 'sync_now' }, {}); assert.strictEqual(s(A)['ui.zoom'], 95);
            // „Meine behalten“
            r = await B.post({ act: 'sync_keep', key: 's:ui.theme' }, {});
            assert.ok(r.pushed && s(B)['ui.theme'] === 'midnight' && !r.conflicts.some(c => c.key === 's:ui.theme'));
            await A.post({ act: 'sync_now' }, {}); assert.strictEqual(s(A)['ui.theme'], 'midnight');
            await assert.rejects(B.post({ act: 'sync_keep', key: 's:gibtsnicht' }, {}), /nicht gefunden/);
            // Grabstein: Komfort-Regeln auf A entfernt → auf B auch weg, und sie kommen nicht zurück
            A.db.setSetting('comfort_cfg', JSON.stringify({ sleep: true, dim: 40 }));
            await A.post({ act: 'sync_now' }, {}); await B.post({ act: 'sync_now' }, {});
            assert.deepStrictEqual(JSON.parse(B.db.setting('comfort_cfg', 'null')), { sleep: true, dim: 40 });
            A.db.setSetting('comfort_cfg', '');
            await A.post({ act: 'sync_now' }, {});
            const tomb = (await A.settingsync.open(srv.data, 'geheimer-abgleich-1')).obj.entries['x:comfort_cfg'];
            assert.ok(tomb && tomb.del === 1 && tomb.t > 0, 'Löschung als Grabstein');
            await B.post({ act: 'sync_now' }, {}); await B.post({ act: 'sync_now' }, {});
            assert.strictEqual(B.db.setting('comfort_cfg', ''), '', 'auf B auch gelöscht');
            await A.post({ act: 'sync_now' }, {}); assert.strictEqual(A.db.setting('comfort_cfg', ''), '', 'kommt nicht zurück');
            // Bereiche: Geheimnisse/Adressen auf oberster Ebene gehen nie mit, eigene bleiben beim Übernehmen erhalten
            B.db.setSetting('smarthome_cfg', JSON.stringify({ on: false, token: 'geheim-B' })); SettingSync.changed(B, 'x:smarthome_cfg');   // wie smarthome.js beim Speichern
            await sleep(15);
            A.db.setSetting('smarthome_cfg', JSON.stringify({ on: true, hr_on: true, token: 'geheim-A', webhook_url: 'https://hook.test/a' })); SettingSync.changed(A, 'x:smarthome_cfg');
            await A.post({ act: 'sync_now' }, {});
            const sh = (await A.settingsync.open(srv.data, 'geheimer-abgleich-1')).obj.entries['x:smarthome_cfg'].v;
            assert.deepStrictEqual(sh, { on: true, hr_on: true }, 'ohne Token/Adresse');
            await B.post({ act: 'sync_now' }, {});
            assert.deepStrictEqual(JSON.parse(B.db.setting('smarthome_cfg', '{}')), { on: true, hr_on: true, token: 'geheim-B' });
            await A.post({ act: 'sync_now' }, {}); await B.post({ act: 'sync_now' }, {});
            // Ruhe: ohne Änderungen wird nichts hochgeladen
            const puts = srv.puts; await A.post({ act: 'sync_now' }, {}); await B.post({ act: 'sync_now' }, {});
            assert.strictEqual(srv.puts, puts, 'nichts geändert → kein Hochladen');
            // falsches Passwort: Fehler, Server unverändert
            const C = await mk(); await C.post({ act: 'sync_pass', pass: 'ein-ganz-anderes-pw' }, {});
            const before = srv.data;
            await assert.rejects(C.post({ act: 'sync_now' }, {}), /Falsches Abgleich-Passwort/);
            assert.strictEqual(srv.data, before); assert.ok(C.settingsync.state().err);
            // manipulierter Kopf (AAD) oder Inhalt → abgelehnt
            const flip = (b64, i) => { const b = Buffer.from(b64, 'base64'); b[i] ^= 1; return b.toString('base64'); };
            await assert.rejects(A.settingsync.open(flip(srv.data, 10), 'geheimer-abgleich-1'), /Falsches/);
            await assert.rejects(A.settingsync.open(flip(srv.data, 60), 'geheimer-abgleich-1'), /Falsches/);
            // schwache Schlüssel-Werte (z. B. von einem manipulierten Server) werden nicht angenommen
            const weak = new SettingSync(A, crypt, { kdf: { logN: 10 }, min: { logN: 10 } });
            const wb = await weak.seal({ v: 2, entries: {} }, 'geheimer-abgleich-1');
            await assert.rejects(A.settingsync.open(wb, 'geheimer-abgleich-1'), /unsicher/);
            await assert.rejects(A.settingsync.open(Buffer.from('XXXX' + 'a'.repeat(80)).toString('base64'), 'x'), /Format/);
            // Format 1 (8.0.2, Sicherungs-Passwort) wird noch gelesen und beim nächsten Hochladen ersetzt
            const D = await mk(); D.backup.setPass('altes-sicherungs-pw');
            assert.strictEqual(D.settingsync.status().pass_source, 'backup');
            const old = { rev: 7, device: 'Alt-PC', data: CloudBackup.seal(Buffer.from(JSON.stringify({ v: 1, at: 1000, device: 'Alt-PC', data: { 's:ui.zoom': 130, 's:ui.theme': 'warm' } })), 'altes-sicherungs-pw').toString('base64') };
            D.settingsync.linkFn = () => ({ base: () => 'x', token: () => 't', req: async (m, a, b) => { if (a === 'sync_get') return Object.assign({ ok: true }, old); assert.strictEqual(b.base, 7); Object.assign(old, { rev: 8, data: b.data }); return { ok: true, rev: 8 }; } });
            r = await D.post({ act: 'sync_now' }, {});
            assert.ok(r.pushed && s(D)['ui.zoom'] === 130 && s(D)['ui.theme'] === 'warm', JSON.stringify(r));
            assert.strictEqual(Buffer.from(old.data, 'base64').subarray(0, 4).toString(), 'NXS2', 'auf Format 2 umgestellt');
            // Intervall
            r = await A.post({ act: 'sync_every', every: '30' }, {}); assert.ok(r.every === 30 && r.every_opts.includes(5));
            await assert.rejects(A.post({ act: 'sync_every', every: '2' }, {}), /Ungültig/);
            r = await A.post({ act: 'sync_conflicts_clear' }, {}); assert.deepStrictEqual(r.conflicts, []);
            assert.ok(SettingSync.syncable('s:ui.theme', 'neon') && !SettingSync.syncable('s:ui.bg_image', 'local:3') && !SettingSync.syncable('s:media.photo_dir', 'x') && !SettingSync.syncable('s:int.webhook', 'x'));
        } finally { for (const a of [A, B]) a.tools.stop && a.tools.stop(); }
    });
};

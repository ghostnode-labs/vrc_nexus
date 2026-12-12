'use strict';
/* 9.9 Lizenzen 2.0 in der App: Geräte-ID, Prüfung mit Gerät, entferntes Gerät legt den Schlüssel weg, Übersicht/Geräte über das
 * Nexus-Konto (nur bereinigte Felder, nie Schlüssel), Eingaben geprüft. Mock-Webseite (127.0.0.1), keine echten Konten.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const http = require('http');

module.exports = test => {
    test('9.9 Lizenzen 2.0 (App): Gerät melden, entferntes Gerät, Übersicht + Geräte über das Nexus-Konto', async () => {
        const { License } = require('../backend/license');
        const calls = [];
        const site = { removed: false, keys: [] };
        const srv = http.createServer((req, res) => {
            let b = ''; req.on('data', d => b += d); req.on('end', () => {
                const j = b ? JSON.parse(b) : {}, a = new URL(req.url, 'http://x').searchParams.get('a');
                calls.push({ a, j });
                res.setHeader('Content-Type', 'application/json');
                if (a === 'revoked') return res.end(JSON.stringify({ ids: [] }));
                if (a === 'mine') return res.end(JSON.stringify({ keys: [] }));
                if (a === 'check') return res.end(JSON.stringify(site.removed ? { valid: false, reason: 'Dieses Gerät wurde für den Schlüssel entfernt.', device_removed: true } : { valid: true, reason: '' }));
                if (a === 'my' || a === 'device') {
                    if (j.token !== 'tokF') { res.statusCode = 401; return res.end(JSON.stringify({ error: 'Nicht angemeldet.' })); }
                    if (a === 'device') site.keys[0].devices[0].removed = !j.on;
                    return res.end(JSON.stringify({ vrc_id: 'usr_x', keys: site.keys, manage_url: 'me.php?tab=lic' }));
                }
                res.statusCode = 400; res.end('{}');
            });
        });
        await new Promise(r => srv.listen(0, '127.0.0.1', r));
        const oldBase = process.env.NEXUS_LIC_BASE;
        process.env.NEXUS_LIC_BASE = 'http://127.0.0.1:' + srv.address().port;
        try {
            const set = {}, alerts = [];
            const TOK = 'NXK1.e30.sig';
            const ns = { myId: () => 'usr_x', isOwner: () => false, myToken: () => (set.nsfw_token ? set.nsfw_token.replace(/^E:/, '') : ''), check: () => ({ error: 'x' }), storeCert: () => {}, accessMemo: 1 };
            const app = { db: { setting: (k, d) => (k in set ? set[k] : d), setSetting: (k, v) => { set[k] = String(v); } }, nsfw: ns, tools: { alert: (t, b) => alerts.push(b) },
                account: { current: () => ({ token: 'tokF' }) } };
            const L = new License(app);
            // Geräte-ID: zufällig, stabil, nur URL-sichere Zeichen
            const id1 = L.deviceId();
            assert.match(id1, /^[A-Za-z0-9_-]{32}$/); assert.strictEqual(L.deviceId(), id1);
            set.lic_device_id = 'kaputt'; assert.notStrictEqual(L.deviceId(), 'kaputt');
            const dev = L.deviceId();
            assert.strictEqual(L.deviceName(), 'PC', 'neutraler Name, nie der Rechnername');
            app.mobile = true; assert.strictEqual(L.deviceName(), 'Android'); delete app.mobile;
            assert.strictEqual(L.setDeviceName('  Mein\u0007 Laptop  '), 'Mein Laptop');
            assert.strictEqual(L.setDeviceName('x'.repeat(80)).length, 40);
            L.setDeviceName('Wohnzimmer');
            // Online prüfen schickt Gerät + Namen mit
            set.nsfw_token = 'E:' + TOK;
            let r = await L.verifyOnline();
            const chk = calls.find(c => c.a === 'check');
            assert.ok(r.valid && chk.j.device === dev && chk.j.token === TOK && chk.j.device_name === 'Wohnzimmer');
            assert.ok(!JSON.stringify(calls).includes(require('os').hostname()) || require('os').hostname() === 'Wohnzimmer', 'Rechnername geht nie raus');
            assert.ok(calls.some(c => c.a === 'mine' && c.j.device === dev), 'a=mine bekommt die Geräte-ID (entfernte Geräte bekommen den Schlüssel nicht wieder)');
            assert.strictEqual(calls.filter(c => c.a === 'check').length, 1, 'keine doppelte Prüfung direkt nach „Online prüfen“');
            // Abgleich ohne Schlüssel oder als Besitzerin: keine Geräte-Prüfung
            calls.length = 0; L.checkedAt = 0;
            const keep = set.nsfw_token; delete set.nsfw_token;
            await L.refresh();
            assert.ok(!calls.some(c => c.a === 'check'));
            set.nsfw_token = keep; ns.isOwner = () => true; L.checkedAt = 0;
            await L.refresh();
            assert.ok(!calls.some(c => c.a === 'check')); ns.isOwner = () => false;
            // Gerät auf der Webseite entfernt → 6-h-Abgleich legt den Schlüssel weg (mit Hinweis)
            site.removed = true; L.checkedAt = 0;
            await L.refresh();
            assert.strictEqual(set.nsfw_token, '', 'Schlüssel weggelegt'); assert.strictEqual(ns.accessMemo, null);
            assert.ok(alerts.some(a => /entfernt/.test(a)));
            assert.ok(JSON.parse(set.lic_online).device_removed);
            // anderer Schlüssel inzwischen eingetragen → nicht wegwerfen
            set.nsfw_token = 'E:NXK1.andere.sig';
            const rr = await L.checkCall(TOK);
            assert.ok(rr.valid === false && !rr.device_removed && set.nsfw_token === 'E:NXK1.andere.sig');
            site.removed = false;
            // Übersicht über das Nexus-Konto: nur bereinigte Felder, nie Schlüssel/fremde Felder
            site.keys = [{ id: 'abc123def456', tags: ['vip'], exp: 2000000000, status: 'valid', days_left: 30, token: 'NXK1.geheim.x', evil: '<script>', devices: [{ id: 7, name: 'PC', version: '9.9.0', last_seen: 1, removed: false, dev: 'hash' }] }];
            const ov = await L.action('lic_my', {});
            assert.strictEqual(ov.keys.length, 1);
            assert.ok(!JSON.stringify(ov).includes('NXK1') && !JSON.stringify(ov).includes('evil') && !('dev' in ov.keys[0].devices[0]));
            assert.match(ov.manage, /me\.php\?tab=lic$/);
            const d1 = await L.action('lic_dev', { kid: 'abc123def456', dev: '7', on: '0' });
            assert.ok(d1.keys[0].devices[0].removed && /entfernt/.test(d1.msg));
            const dc = calls.filter(c => c.a === 'device').pop();
            assert.deepStrictEqual([dc.j.kid, dc.j.device, dc.j.on, dc.j.token], ['abc123def456', 7, 0, 'tokF']);
            const d2 = await L.action('lic_dev', { kid: 'abc123def456', dev: 7, on: '1' });
            assert.ok(!d2.keys[0].devices[0].removed);
            await assert.rejects(L.action('lic_dev', { kid: '../x', dev: 7, on: '0' }), /Ungültiges Gerät/);
            await assert.rejects(L.action('lic_dev', { kid: 'abc123def456', dev: 'x', on: '0' }), /Ungültiges Gerät/);
            app.account.current = () => null;
            await assert.rejects(L.action('lic_my', {}), /Nexus-Konto verbinden/);
        } finally {
            srv.close();
            if (oldBase === undefined) delete process.env.NEXUS_LIC_BASE; else process.env.NEXUS_LIC_BASE = oldBase;
        }
    });
};

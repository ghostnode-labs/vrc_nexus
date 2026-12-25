'use strict';
/* Fernsteuerung: verweigert die Webseite den Zugang (401/403), wird einmal alles angehalten – andere Fehler stoppen nichts zusätzlich (nur Attrappen) */
const assert = require('assert');
const { ToyRemote } = require('../backend/toyremote');

module.exports = test => {
    test('Fernsteuerung: 401/403 der Webseite hält einmal alles an, nach Erfolg zählt es neu, Fehlschlag wird wiederholt', async () => {
        const cfg = { recv_on: true, web: true, web_url: 'https://attrappe.test' }, set = { toyremote_cfg: JSON.stringify(cfg) };
        let stops = 0, scenes = 0, kaputt = false, antwort = [200, { msgs: [] }];
        const app = { db: { setting: (k, d) => (set[k] === undefined ? d : set[k]), setSetting: (k, v) => { set[k] = v; } },
            nsfw: { myId: () => 'usr_11111111-1111-4111-8111-111111111111', access: () => ({ unlocked: true, features: ['toys'] }) },
            toys: { pat: { id: 'welle' }, scenes: { stop: () => { scenes++; } }, stopAll: async () => { if (kaputt) throw new Error('weg'); stops++; } } };
        const R = new ToyRemote(app), alt = global.fetch; clearInterval(R.timer);
        R.apply = () => {}; R.syncKeys = async () => {};
        global.fetch = async () => { if (antwort === 'netz') throw new Error('fetch failed'); return { ok: antwort[0] < 400, status: antwort[0], url: 'https://attrappe.test/', text: async () => JSON.stringify(antwort[1]) }; };
        const poll = async a => { antwort = a; R.lastPollAt = 0; await R.pollWeb(); };
        try {
            await poll([200, { msgs: [] }]); assert.strictEqual(stops, 0);
            await poll([500, { error: 'x' }]); await poll([429, { error: 'x' }]); await poll('netz'); assert.strictEqual(stops, 0, 'Störung ist keine Verweigerung');
            R.remoteLv = 0.5; app.toys.pat = { id: 'welle' };
            await poll([403, { error: 'Freigabe entzogen' }]);
            assert.ok(stops === 1 && scenes === 1 && R.remoteLv === 0 && app.toys.pat === null && R.st.web.ok === false);
            await poll([401, { error: 'x' }]); await poll('netz'); await poll([403, { error: 'x' }]); assert.strictEqual(stops, 1, 'nicht bei jeder Abfrage erneut');
            await poll([200, { msgs: [] }]); await poll([401, { error: 'x' }]); assert.strictEqual(stops, 2, 'nach Erfolg zählt es neu');
            await poll([200, { msgs: [] }]); kaputt = true; await poll([403, { error: 'x' }]); kaputt = false; await poll([403, { error: 'x' }]); assert.strictEqual(stops, 3, 'Anhalten wird wiederholt');
            set.toyremote_cfg = JSON.stringify(Object.assign({}, cfg, { recv_on: false })); await poll([403, { error: 'x' }]); assert.strictEqual(stops, 3, 'ohne Empfang keine Abfrage');
        } finally { global.fetch = alt; if (R.udp) R.udp.close(); }
    });

    const ME = 'usr_11111111-1111-4111-8111-111111111111', P = 'usr_22222222-2222-4222-8222-222222222222', wait = ms => new Promise(r => setTimeout(r, ms));
    const bau = peerMs => {
        const crypto = require('crypto'), log = [], zugang = { ok: true };
        const set = { toyremote_cfg: JSON.stringify({ recv_on: true, lan: true, web: true, web_url: 'https://attrappe.test', allow: [{ uid: P, name: 'P' }] }) };
        const toys = { ws: {}, devices: new Map([[0, {}]]), level: new Map(), pat: null, scenes: { stop() {} }, stopAll: async () => { log.push('STOP'); toys.level.clear(); toys.pat = null; },
            set: async (d, l) => { log.push('set ' + l); toys.level.set(0, l); }, startPattern(x) { log.push('muster'); return toys.pat = { id: x.id }; } };
        const app = { db: { setting: (k, d) => (set[k] === undefined ? d : set[k]), setSetting: (k, v) => { set[k] = v; } }, toys,
            nsfw: { myId: () => ME, access: () => ({ unlocked: zugang.ok, features: ['toys'] }) },
            account: { current: () => null, peer: async () => { await wait(peerMs); return true; }, refresh: async f => { log.push('konto ' + f); zugang.ok = false; } } };
        const R = new ToyRemote(app); clearInterval(R.timer); R.apply = () => {}; R.syncKeys = async () => {}; R.reply = async () => {};
        const key = crypto.randomBytes(32), o = R.keys(); o.host[P] = { k: key.toString('base64') }; R.saveKeys(o);
        const cmd = (c, a) => R.signCmd({ v: 1, from: P, to: ME, ts: Date.now(), n: crypto.randomBytes(10).toString('hex'), c, a }, key);
        const deny = async (text = '{"error":"x"}') => { global.fetch = async () => ({ ok: false, status: 403, url: 'https://attrappe.test/', text: async () => text }); R.lastPollAt = 0; await R.pollWeb(); };
        return { R, app, toys, log, cmd, deny };
    };
    test('Fernsteuerung: nach Verweigerung oder Panik startet kein laufender Befehl mehr, Live-Verbindung zu, Kontostand neu, „Stopp“ geht immer', async () => {
        const alt = global.fetch, altWs = global.WebSocket, altEnv = process.env.NEXUS_NO_LIVE;
        try {
            let t = bau(60), q = t.R.dispatch(t.cmd('pattern', { id: 'welle' }), 'web'); await wait(10); await t.deny(); await q;
            assert.ok(t.log.includes('STOP') && !t.log.includes('muster'), 'laufender Befehl startet nach der Verweigerung nichts');
            assert.ok(t.log.includes('konto true'));
            await t.R.dispatch(t.cmd('set', { lv: 1 }), 'lan'); assert.ok(!t.log.some(x => x.startsWith('set ')), 'ohne Freigabe auch nicht über das Heimnetz');
            t = bau(60); q = t.R.dispatch(t.cmd('pattern', { id: 'welle' }), 'web'); await wait(10); await t.toys.stopAll(); t.R.panic(); await q;
            assert.ok(!t.log.includes('muster'), 'laufender Befehl startet nach Panik nichts');
            t = bau(60); q = t.R.dispatch(t.cmd('stop', {}), 'web'); await wait(10); t.R.epoch++; await q; assert.ok(t.log.includes('set 0'), '„Stopp“ geht immer');
            t = bau(0); await t.R.dispatch(t.cmd('pattern', { id: 'welle' }), 'web'); assert.ok(t.log.includes('muster'), 'normal startet es');
            await t.deny('{"error":"Dieser Briefkasten gehört einer anderen App-Installation."}'); assert.ok(!t.log.includes('STOP') && !t.R.webDenied, 'zweiter PC ist kein Entzug');
            t = bau(0); t.toys.scenes.stop = () => { throw new Error('x'); }; await t.deny(); assert.ok(t.log.includes('STOP'), 'ein Fehler in den Szenen hält den Stopp nicht auf');
            // Live-Dienst: Schluss mit 4003 hält an; Nachrichten einer alten Verbindung zählen nicht mehr
            delete process.env.NEXUS_NO_LIVE; const socks = []; global.WebSocket = class { constructor() { socks.push(this); } send() {} close() { this.zu = true; } };
            t = bau(0); t.app.account.current = () => ({ token: 'tok' }); t.R.liveWanted = () => 'tok'; t.R.liveTick(); const ws = socks[0]; ws.onmessage({ data: '{"t":"ready"}' }); assert.ok(t.R.liveOk);
            await t.deny(); assert.ok(ws.zu && !t.R.liveOk && !t.R.live);
            let kam = 0; t.R.dispatch = async () => { kam++; }; ws.onmessage({ data: JSON.stringify({ t: 'msg', msg: '{}' }) }); assert.strictEqual(kam, 0);
            t = bau(0); t.R.liveWanted = () => 'tok'; t.R.liveTick(); socks[1].onclose({ code: 1006 }); await wait(5); assert.ok(!t.log.includes('STOP'), 'Abbruch der Leitung ist kein Entzug');
            t.R.liveRetryAt = 0; t.R.liveTick(); socks[2].onclose({ code: 4003 }); await wait(5); assert.ok(t.log.includes('STOP'), '4003 hält an');
        } finally { global.fetch = alt; global.WebSocket = altWs; if (altEnv !== undefined) process.env.NEXUS_NO_LIVE = altEnv; }
    });
};

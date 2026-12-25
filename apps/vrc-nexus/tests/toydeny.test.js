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
            t.R.webDenied = true; await t.deny('{"error":"Dieser Briefkasten gehört einer anderen App-Installation."}'); assert.strictEqual(t.R.webDenied, false, 'danach zählt der nächste Entzug wieder');
            t = bau(0); t.toys.scenes.stop = () => { throw new Error('x'); }; await t.deny(); assert.ok(t.log.includes('STOP'), 'ein Fehler in den Szenen hält den Stopp nicht auf');
            // Live-Dienst: Schluss mit 4003 hält an; Nachrichten einer alten Verbindung zählen nicht mehr
            delete process.env.NEXUS_NO_LIVE; const socks = []; global.WebSocket = class { constructor() { socks.push(this); } send() {} close() { this.zu = true; } };
            t = bau(0); t.app.account.current = () => ({ token: 'tok' }); t.R.liveWanted = () => 'tok'; t.R.liveTick(); const ws = socks[0]; ws.onmessage({ data: '{"t":"ready"}' }); assert.ok(t.R.liveOk);
            await t.deny(); assert.ok(ws.zu && !t.R.liveOk && !t.R.live);
            let kam = 0; t.R.dispatch = async () => { kam++; }; ws.onmessage({ data: JSON.stringify({ t: 'msg', msg: '{}' }) }); assert.strictEqual(kam, 0);
            t = bau(0); t.R.liveWanted = () => 'tok'; t.R.liveTick(); socks[1].onclose({ code: 1006 }); await wait(5); assert.ok(!t.log.includes('STOP'), 'Abbruch der Leitung ist kein Entzug');
            t.R.liveRetryAt = 0; t.R.liveTick(); socks[2].onclose({ code: 4003 }); await wait(5); assert.ok(!t.log.includes('STOP'), '4003 vor „ready“ kann auch eine Störung sein');
            t.R.liveRetryAt = 0; t.R.liveTick(); socks[3].onmessage({ data: '{"t":"ready"}' }); socks[3].onclose({ code: 4003 }); await wait(5); assert.ok(t.log.includes('STOP'), '4003 nach „ready“ hält an');
        } finally { global.fetch = alt; global.WebSocket = altWs; if (altEnv !== undefined) process.env.NEXUS_NO_LIVE = altEnv; }
    });

    // echte Toys-Klasse mit nachgebautem Intiface: zwei Geräte, jede Antwort dauert `lat` ms
    const echt = lat => {
        const { Toys } = require('../backend/toys'), b = bau(0), app = b.app, t = new Toys(app); app.toys = t; app.toyremote = b.R; app.nsfw.need = () => {}; app.nsfw.myId = () => ME;
        app.nsfw.access = () => ({ unlocked: true, features: ['toys'], roles: [], tags: [] }); app.account.refresh = async () => {};
        t.ws = { readyState: 1, close() {}, send(s) { for (const m of JSON.parse(s)) { const id = Object.values(m)[0].Id; setTimeout(() => { const w = t.wait.get(id); t.wait.delete(id); if (w) w.res({}); }, lat); } } };
        for (const i of [0, 1]) t.addDevice({ DeviceIndex: i, DeviceName: 'D' + i, DeviceMessages: { ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate' }], StopDeviceCmd: {} } });
        return Object.assign(b, { t, an: () => !!t.pat || [...t.level.values()].some(v => v > 0), zu: () => { for (const k of ['linkTimer', 'driveTimer', 'timer']) if (t[k]) clearInterval(t[k]); } });
    };
    test('Fernsteuerung: ein Stopp mitten im Befehl gilt für alle Geräte und Muster (echte Spielzeug-Klasse, Intiface nachgebaut)', async () => {
        const alt = global.fetch, offen = []; const neu = l => { const x = echt(l); offen.push(x); return x; };
        const lauf = (x, c, a, via = 'lan') => x.R.receive(x.cmd(c, a), via);
        try {
            // (b) Stopp, während set() auf Gerät 1 wartet: Gerät 2 geht nicht mehr an
            for (const wie of ['webDeny', 'stopAll', 'partner', 'null']) {
                const x = neu(30), q = lauf(x, 'set', { lv: 1 }).catch(() => {}); await wait(10); assert.ok(x.an(), wie + ': läuft vorher');
                if (wie === 'webDeny') await x.R.webDeny(); else if (wie === 'stopAll') await x.t.stopAll(); else if (wie === 'partner') await lauf(x, 'stop', {}); else await x.t.set('all', 0);
                await q; await wait(80); assert.ok(!x.an(), wie + ': danach alles aus');
            }
            // (a) nur der Zähler: Zugang gilt weiter, Empfang bleibt an, der wartende Befehl startet trotzdem nicht
            let x = neu(1); x.app.account.peer = async () => { await wait(40); return true; };
            let q = lauf(x, 'pattern', { id: 'welle' }); await wait(5); await x.t.stopAll(); await assert.rejects(q, /Inzwischen gestoppt/); assert.ok(!x.an() && x.R.cfg().recv_on);
            // (e) Partner-Stopp überholt ein wartendes Muster
            q = lauf(x, 'pattern', { id: 'welle' }); await wait(5); assert.ok((await lauf(x, 'stop', {})).ok); await assert.rejects(q, /Inzwischen gestoppt/); assert.ok(!x.an());
            // (d) Stopp geht ohne Webseite: signiert, unsigniert und ohne gespeicherten Schlüssel; andere Befehle nicht
            x = neu(1);
            for (const art of ['signiert', 'unsigniert', 'ohne Schlüssel']) {
                x.app.account.peer = async () => true; const o = x.R.keys(); if (!o.host[P]) { o.host[P] = x.merk; x.R.saveKeys(o); }
                await lauf(x, 'pattern', { id: 'welle' }); assert.ok(x.an()); x.app.account.peer = async () => { throw new Error('nicht erreichbar'); };
                const m = x.cmd('stop', {}); if (art === 'unsigniert') { delete m.h; delete m.p; }
                if (art === 'ohne Schlüssel') { m.c = 'stop'; const k = x.R.keys(); x.merk = k.host[P]; delete k.host[P]; x.R.saveKeys(k); }
                assert.ok((await x.R.receive(m, 'lan')).ok, art); assert.ok(!x.an(), art);
            }
            const k = x.R.keys(); k.host[P] = x.merk; x.R.saveKeys(k); await assert.rejects(lauf(x, 'set', { lv: 1 }), /nicht prüfbar/);
            await assert.rejects(x.R.receive(Object.assign(x.cmd('stop', {}), { from: 'usr_33333333-3333-4333-8333-333333333333' }), 'lan'), /Freigabeliste/);
            // (f) Rauswurf und Zeitlimit beenden auch ein Muster
            x = neu(1); await lauf(x, 'pattern', { id: 'welle' }); await x.R.action('tremote_kick', {}); assert.ok(!x.an() && !x.R.cfg().recv_on);
            x.R.saveCfg({ recv_on: '1', limit_min: 1 }); await lauf(x, 'pattern', { id: 'welle' }); x.R.recvSince = Date.now() - 120000; x.R.liveTick = () => {}; x.R.pollWeb = async () => {}; x.R.tick(); await wait(20);
            assert.ok(!x.an() && !x.R.cfg().recv_on);
            // (c) Befehl, während stopAll() noch auf Intiface wartet: Panik und Assistent-Stopp nehmen nichts mehr an
            const { Nsfw } = require('../backend/nsfw'), { Assist } = require('../backend/assist');
            for (const wie of ['assist', 'panik']) {
                x = neu(40); await lauf(x, 'pattern', { id: 'welle' });
                const lief = wie === 'assist' ? new Assist(x.app).stop() : Nsfw.prototype.panic.call({ app: Object.assign(x.app, { captureBlock() {}, tools: {} }), cfg: () => ({ panic_toys: true }) });
                await wait(10); await assert.rejects(lauf(x, 'pattern', { id: 'welle' }), /aus/, wie); await lief; assert.ok(!x.an() && !x.R.cfg().recv_on, wie);
            }
            // Antippen und Gruppen-Regler schalten nach einem Stopp nichts wieder ein
            x = neu(1); await x.t.set('all', 0.5); await x.t.tap(0); await x.t.stopAll(); await wait(750); assert.ok(!x.an(), 'Antippen');
            for (const wie of ['Partner-Stopp', 'Gerät stoppen']) {   // auch mit nur einem Gerät
                x = neu(1); x.t.devices.delete(1); await x.t.set('all', 0.5); await x.t.tap(0);
                if (wie === 'Partner-Stopp') await lauf(x, 'stop', {}); else await x.t.stopDevice(0);
                await wait(750); assert.ok(!x.an(), wie);
            }
            x = neu(1); await x.t.set('all', 0.5); await x.t.tap(0); await wait(750); assert.strictEqual(x.t.level.get(0), 0.5, 'ohne Stopp kommt der alte Wert zurück');
            x = neu(40); x.t.lab.groupDevices = () => ({ g: { name: 'G' }, devs: [...x.t.devices.values()] });
            q = x.t.lab.action('toys_lab_group_set', { group: 'g', level: 1 }); await wait(10); await x.t.stopAll(); await q; assert.ok(!x.an(), 'Gruppe');
            // Safeword beendet auch den Fernempfang
            const { NsfwSafe } = require('../backend/nsfwsafe');
            x = neu(1); await lauf(x, 'pattern', { id: 'welle' }); if (x.t.scenes) x.t.scenes.stop = () => { throw new Error('x'); }; else x.t.scenes = { stop() { throw new Error('x'); } };
            const r = await NsfwSafe.prototype.safeword.call({ app: x.app, lastSw: 0, log() {}, cfg: () => ({ safeword: { toys: true } }) }, 'Test');
            assert.ok(r.done.includes('Fernsteuerung aus') && !x.R.cfg().recv_on && !x.an()); await assert.rejects(lauf(x, 'pattern', { id: 'welle' }), /aus/);
        } finally { global.fetch = alt; offen.forEach(x => x.zu()); }
    });
};

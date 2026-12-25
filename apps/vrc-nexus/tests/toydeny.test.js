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
};

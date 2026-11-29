'use strict';
/* 9.3 – Testdaten für die Oberflächen-Tests „OSC-Szenen teilen“ (nur erfundene Werte):
 *   node tests/ui/seed-oscshare.js /tmp/n.sqlite [OSC-Empfangsport] [OSC-Sendeport]
 * schreibt zwei Parameter-Szenen, eine Aufnahme und drei geteilte Szenen (fremd signiert mit HTML im Namen, unsigniert, 🔞)
 * sowie eigene OSC-Ports (damit parallele Testläufe sich nicht stören). */
const crypto = require('crypto');
const { openDatabase } = require('../../backend/db');
const S = require('../../backend/oscshare');

(async () => {
    const db = await openDatabase(process.argv[2]);
    const listen = +(process.argv[3] || 0), send = +(process.argv[4] || 0);
    if (listen) db.setSetting('client_cfg', JSON.stringify(Object.assign(JSON.parse(db.setting('client_cfg', '{}') || '{}'), { osc_listen_port: listen, osc_send_port: send || listen + 1, osc_listen: true })));
    db.setSetting('osc_scenes', JSON.stringify([
        { id: 'sc1', name: 'Party-Outfit', avatar: '', params: { Ears: { type: 'bool', value: true }, Hue: { type: 'float', value: 0.4 }, Outfit: { type: 'int', value: 3 } }, at: Date.now() - 86400000 },
        { id: 'sc2', name: 'Ruhig', avatar: '', params: { Ears: { type: 'bool', value: false }, Hue: { type: 'float', value: 0 } }, at: Date.now() - 3600000 }]));
    const ev = [[0, 'Ears', false], [0, 'Hue', 0]];
    for (let i = 1; i <= 40; i++) ev.push([i * 100, 'Hue', Math.round(Math.sin(i / 6) * 100) / 100]);
    ev.push([800, 'Ears', true], [2400, 'Ears', false], [3200, 'Outfit', 2], [3900, 'Ears', true]);
    db.setSetting('osc_recs', JSON.stringify([{ id: 'rc1', name: 'Ohren-Wackeln', dur: 4, events: ev, at: Date.now() - 7200000 }]));
    const k = crypto.generateKeyPairSync('ed25519');
    const priv = Buffer.from(k.privateKey.export({ type: 'pkcs8', format: 'der' })).toString('base64'), pub = Buffer.from(k.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)).toString('base64');
    const params = ['Ears', 'Hue', 'Outfit', 'Tail/Wag', 'Fehlt_am_Avatar'].map((n, i) => ({ n, t: ['bool', 'float', 'int', 'float', 'bool'][i] }));
    const steps = [[0, 0, true], [0, 2, 1], [0, 4, true]];
    for (let i = 0; i < 30; i++) steps.push([150 + i * 200, 1, Math.round(Math.cos(i / 4) * 100) / 100], [160 + i * 200, 3, (i % 5) / 4]);
    steps.push([6200, 0, false], [6300, 2, 4]);
    steps.sort((a, b) => a[0] - b[0]);
    const shared = [
        S.encode({ format: 'nexus-osc-scene', v: 1, kind: 'motion', name: '<img src=x onerror=alert(1)> Fuchs-Show', note: 'Für Fuchs-Avatare <b>mit</b> Schwanz', created: Date.now() - 5000, adult: false, params, steps, signer: { name: 'Luna Fox', key: pub } }, priv),
        S.encode({ format: 'nexus-osc-scene', v: 1, kind: 'scene', name: 'Blau', created: Date.now() - 9000, adult: false, params: [{ n: 'Hue', t: 'float' }, { n: 'Ears', t: 'bool' }], steps: [[0, 0, 0.7], [0, 1, true]] }),
        S.encode({ format: 'nexus-osc-scene', v: 1, kind: 'scene', name: 'Nur 18+ (Test)', created: Date.now() - 9000, adult: true, params: [{ n: 'OGB/Enabled', t: 'bool' }], steps: [[0, 0, true]] })];
    db.setSetting('osc_shared', JSON.stringify(shared.map((text, i) => ({ id: 'shseed' + i, text, at: Date.now() - i * 1000 }))));
    console.log('✔ OSC-Szenen-Testdaten geschrieben');
    if (db.save) db.save();
    setTimeout(() => process.exit(0), 300);
})();

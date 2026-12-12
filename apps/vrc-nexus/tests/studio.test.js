'use strict';
/* 9.3 – Stream-Studio (backend/studio.js): OBS-Szenen, Nexus-Szenen, Overlay-Sichtbarkeit, Alerts, Panik. Mock-OBS = obs-websocket-5-Server, kein echtes Konto.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { openDatabase } = require('../backend/db');
const U = require('../backend/util');

module.exports = test => {
    test('9.3: Stream-Studio – Nexus-Szenen (OBS + Chatbox + Timer + Overlays), Overlays aus/an, Alerts, Panik sperrt und leert alles (Mock-OBS)', async () => {
        const { WebSocketServer } = require('ws');
        const wss = new WebSocketServer({ port: 0 }); await new Promise(r => wss.on('listening', r));
        const reqs = [];
        wss.on('connection', ws => {
            ws.send(JSON.stringify({ op: 0, d: { obsWebSocketVersion: '5.5.0', rpcVersion: 1 } }));
            ws.on('message', m => { const j = JSON.parse(String(m));
                if (j.op === 1) return ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
                if (j.op === 6) { reqs.push([j.d.requestType, j.d.requestData]);
                    const data = j.d.requestType === 'GetSceneList' ? { scenes: [{ sceneName: 'Panik' }, { sceneName: 'Talk' }, { sceneName: 'Spiel' }] } : {};
                    ws.send(JSON.stringify({ op: 7, d: { requestType: j.d.requestType, requestId: j.d.requestId, requestStatus: { result: true, code: 100 }, responseData: data } })); } });
        });
        const { NexusApp } = require('../backend/app');
        const db = await openDatabase(null);
        const app = new NexusApp({ db, crypt: { encrypt: s => 'enc:' + s, decrypt: s => s.replace(/^enc:/, '') }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-93s-')) } });
        app.game.osc.stopListen();
        const sent = []; app.game.oscSend = async (kind, input) => { sent.push([kind, input.text]); return 0; };
        const post = (act, d) => app.post(Object.assign({ act }, d || {}), {});
        await post('obs_cfg', { port: String(wss.address().port), on: '1', panic_scene: 'Panik' });
        for (let i = 0; i < 100 && !app.obs.status().connected; i++) await U.sleep(20);
        assert.ok(app.obs.status().connected);
        app.settings.save({ 'int.api': false, 'int.obs': true, 'int.api_port': 17993 });
        app.tools.api.apply(); await U.sleep(100);
        const tok = app.settings.get('int.api_token');
        const getJ = p => new Promise((res, rej) => http.get({ host: '127.0.0.1', port: 17993, path: p + '?token=' + tok }, r => { let b = ''; r.on('data', c => { b += c; }); r.on('end', () => res(JSON.parse(b))); }).on('error', rej));

        // Überblick: Szenen, drei Overlays mit Adresse, alle sichtbar, Alert-Arten
        let st = await post('studio_get');
        assert.deepStrictEqual(st.obs.scenes.slice().sort(), ['Panik', 'Spiel', 'Talk']);
        assert.strictEqual(st.obs.safe, 'Panik'); assert.ok(st.obs.connected && !st.panic && st.int_obs);
        assert.deepStrictEqual(st.overlays.map(o => o.id), ['obs', 'chat', 'bar', 'subs']);
        assert.ok(st.overlays.every(o => !o.hidden && o.url.startsWith('http://127.0.0.1:17993/') && o.url.includes('token=')));
        assert.ok(st.alerts.some(a => a.kind === 'raid') && st.stream && Array.isArray(st.stream.timers));

        // Nexus-Szene speichern (Prüfung) und ausführen: OBS-Szene, Chatbox, Timer aus, Overlays: Leiste aus, Chat an
        await assert.rejects(post('studio_preset_save', { name: '  ' }), /Name fehlt/);
        st = await post('studio_preset_save', { name: 'Nur Quatschen', obs_scene: 'Talk', chatbox: '🎬 Talk – {welt}', timers: 'off', overlays: JSON.stringify({ bar: false, chat: true, boese: false }) });
        const p = st.presets[0];
        assert.deepStrictEqual(p.overlays, { bar: false, chat: true }, 'unbekannte Overlays fliegen raus');
        await post('stream_timer_save', { id: 't1', text: 'Folg mir!', every: '10', min_msgs: '0', on: '1' });
        assert.ok(app.stream.cfg().timers.some(t => t.on));
        reqs.length = 0;
        let r = await post('studio_preset_apply', { id: p.id });
        assert.match(r.msg, /Nur Quatschen/); assert.ok(r.msg.includes('Talk'));
        assert.deepStrictEqual(reqs.pop(), ['SetCurrentProgramScene', { sceneName: 'Talk' }]);
        assert.deepStrictEqual(sent.pop()[0], 'chatbox');
        assert.ok(app.stream.cfg().timers.every(t => !t.on), 'Timer des Stream-Bots aus');
        assert.strictEqual(r.cur, p.id);
        // gleiche Szene noch einmal (OBS wurde zwischendurch von Hand gewechselt) → wird trotzdem gesendet
        reqs.length = 0; await post('studio_preset_apply', { id: p.id });
        assert.strictEqual(reqs.filter(x => x[0] === 'SetCurrentProgramScene').length, 1);

        // Overlays: Leiste ausgeblendet → /bar.json leer, Chat sichtbar; von Hand wieder an
        assert.strictEqual((await getJ('/bar.json')).hidden, true);
        const barOff = await getJ('/bar.json'); assert.ok(!barOff.world && !barOff.heart && !barOff.goal);
        assert.ok(!(await getJ('/chat.json')).hidden);
        st = await post('studio_overlay', { id: 'bar', on: '1' }); assert.ok(!(await getJ('/bar.json')).hidden);
        await post('studio_overlay', { id: 'obs', on: '0' }); const o = await getJ('/obs.json'); assert.ok(o.hidden && !o.running && !o.chat);
        await assert.rejects(post('studio_overlay', { id: 'x', on: '0' }), /Unbekanntes Overlay/);
        await post('studio_overlay', { id: 'obs', on: '1' });

        // Alerts: Test je Art → Verlauf; unbekannte Art abgelehnt; Chat-Overlay zeigt den Eintrag
        await post('studio_alert_test', { kind: 'raid', menge: '12' }); await post('studio_alert_test', { kind: 'sub' });
        st = await post('studio_get');
        assert.ok(st.history.length >= 2 && /Raid/.test(st.history[1].text) && /Abo/.test(st.history[0].text), JSON.stringify(st.history));
        await assert.rejects(post('studio_alert_test', { kind: 'boese' }), /Unbekannte Alert-Art/);
        assert.ok((await getJ('/chat.json')).items.some(i => i.kind === 'alert'));

        // Stream Deck / Tastenkürzel: apiAction + HOTKEYS, Rechte-Stufe „Avatar“ reicht, „Chatbox“ nicht
        sent.length = 0; r = await app.tools.apiAction('studio_scene', { id: p.id }); assert.ok(r.ok);
        assert.strictEqual(app.tools.apiState().studio[0].id, p.id);
        app.settings.save({ 'keys.studio': 'Ctrl+Alt+F9' });
        assert.ok(app.ctools.hotkeys().some(h => h.key === 'keys.studio' && h.action === 'studio_next'));
        r = await app.ctools.hotkey('keys.studio'); assert.ok(r.ok && r.cur === p.id, 'eine Szene → bleibt dieselbe');
        assert.ok(app.ctools.allowed('avatar', 'studio_scene') && !app.ctools.allowed('chatbox', 'studio_scene'));

        // Panik: Overlays sofort leer, Nexus-Szenen und fremde OBS-Szenen gesperrt, Panik-Szene erlaubt – bis zur Entwarnung
        await post('studio_overlay', { id: 'bar', on: '1' });   // die Szene hat die Leiste wieder ausgeblendet
        reqs.length = 0; sent.length = 0;
        const pr = await app.nsfw.panic();
        assert.ok(/Stream-Overlays leer/.test(pr.msg), pr.msg);
        assert.deepStrictEqual(reqs.filter(x => x[0] === 'SetCurrentProgramScene').pop(), ['SetCurrentProgramScene', { sceneName: 'Panik' }]);
        for (const id of ['obs', 'chat', 'bar']) assert.strictEqual((await getJ('/' + id + '.json')).hidden, true, id + ' leer bei Panik');
        const stp = await post('studio_get'); assert.ok(stp.panic && stp.overlays.every(x => x.hidden && x.on !== undefined));
        { const sj = await getJ('/subs.json'); assert.ok(sj.hidden === true && sj.lines.length === 0, '9.9: Untertitel-Overlay bei Panik leer'); }
        await assert.rejects(post('studio_preset_apply', { id: p.id }), /Gesperrt/);
        await assert.rejects(post('studio_scene', { scene: 'Spiel' }), /Gesperrt/);
        await assert.rejects(app.tools.apiAction('studio_next', {}), /Gesperrt/);
        reqs.length = 0; await post('studio_scene', { scene: 'Panik' }); assert.strictEqual(reqs.length, 1);
        assert.strictEqual(sent.length, 0, 'keine Chatbox-Nachricht bei Panik');
        await app.nsfw.allClear();
        assert.ok(!(await getJ('/bar.json')).hidden && (await post('studio_get')).overlays.every(x => !x.hidden));
        assert.ok(!(await getJ('/subs.json')).hidden, '9.9: Untertitel-Overlay nach Entwarnung wieder da');
        // Privat-Modus allein sperrt ebenfalls
        app.nsfw.private = true; await assert.rejects(post('studio_preset_apply', { id: p.id }), /Gesperrt/); assert.strictEqual((await getJ('/chat.json')).hidden, true); app.nsfw.private = false;

        // Grenzen: höchstens 30 Szenen
        for (let i = 1; i < 30; i++) await post('studio_preset_save', { name: 'S' + i });
        await assert.rejects(post('studio_preset_save', { name: 'zu viel' }), /Höchstens 30/);
        st = await post('studio_preset_delete', { id: p.id }); assert.strictEqual(st.presets.length, 29);
        app.tools.api.stop(); app.obs.stop(); app.stream.stop(); app.tools.stop(); wss.close();
    });
};

'use strict';
/* 9.9 Paket A (Clubs & Events) – nur Attrappen, keine echten Konten/Server. Wird von tests/backend.test.js eingebunden: require('./clubs99a.test')(test)
 * Prüft: Event-Modus (Vorlage, Overlay, automatischer Start/Ende bei zugesagtem Club-Event, Panik beendet und startet nicht neu), Bühne (Zuhörer bleiben
 * stumm, Panik/Taubschaltung werden nie übergangen), Aktionsliste der Club-Schnittstelle, Oberfläche (maskiert, keine Inline-Skripte). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { Together } = require('../backend/together');
const { Voice2 } = require('../backend/voice2');

module.exports = test => {
    test('9.9 Event-Modus: Vorlage, Overlay merken/zurück, automatisch bei Club-Event, Panik beendet', async () => {
        const store = {}, chat = [], status = [], settings = { 'vr.overlay_hud': false }, alerts = [];
        const now = Math.floor(Date.now() / 1000);
        let cal = { items: [] };
        const app = { db: { setting: (k, d) => store[k] ?? d, setSetting: (k, v) => { store[k] = v; } }, vrc: { friendList: () => [] },
            tools: { alert: (t, b) => alerts.push(t), acc: () => ({ me: { status: 'active', statusDescription: 'chillig' } }), setStatus: async (s, d) => { status.push([s, d]); return true; } },
            game: { oscSend: async (k, o) => chat.push(o.text), state: { players: new Map() } },
            settings: { all: () => settings, save: o => { Object.assign(settings, o); return settings; } },
            account: { current: () => ({ token: 't' }) }, comm: { club: async () => cal } };
        const t = new Together(app);
        // Vorlage + Overlay nur auf Wunsch; Beenden stellt Status und Overlay zurück
        let on = await t.eventOn({ title: 'Clubnacht', status: 'busy', chatbox: '1', mute: '1', overlay: '1', tpl: '🎉 {title} im {club} – {place} um {time}', club: 'Mondschein', place: 'Welt X', time: '21:00' });
        assert.strictEqual(chat.pop(), '🎉 Clubnacht im Mondschein – Welt X um 21:00');
        assert.strictEqual(settings['vr.overlay_hud'], true); assert.strictEqual(on.event.prev_hud, false);
        assert.deepStrictEqual(t.hudEvent(), { title: 'Clubnacht', min: 0 });
        await t.eventOff();
        assert.strictEqual(settings['vr.overlay_hud'], false, 'Overlay wie vorher'); assert.deepStrictEqual(status.pop(), ['active', 'chillig']); assert.strictEqual(t.hudEvent(), null);
        await t.eventOn({ title: 'Ohne Overlay', chatbox: '0', mute: '0' }); assert.strictEqual(settings['vr.overlay_hud'], false, 'ohne Wunsch kein Overlay'); await t.eventOff();
        // Vorlage: unbekannte Platzhalter bleiben stehen, Länge begrenzt
        assert.strictEqual(t.tpl('{x} {title}', { title: 'A' }), '{x} A'); assert.ok(t.tpl('a'.repeat(400), {}).length <= 140);
        // automatischer Event-Modus
        assert.strictEqual(t.autoCfg().on, false);
        t.autoSave({ on: '1', status: 'join me', tpl: 'Los: {title}', overlay: '1' });
        t.clubAt = 0;
        cal = { items: [{ id: 7, title: 'Tanzabend', starts: now - 60, ends: now + 3600, mine: 'going', status: 'active', club: { name: 'Tanzclub' }, place: 'Halle' }, { id: 8, title: 'Nur vielleicht', starts: now - 60, ends: now + 3600, mine: 'maybe', status: 'active' }] };
        await t.tick(now);
        assert.ok(t.eventState().on && t.eventState().auto && t.eventState().title === 'Tanzabend', 'startet bei zugesagtem, laufendem Event – nicht bei „vielleicht“');
        assert.strictEqual(chat.pop(), 'Los: Tanzabend'); assert.strictEqual(settings['vr.overlay_hud'], true);
        await t.tick(now + 30); assert.ok(t.eventState().on);
        await t.tick(now + 3700); assert.ok(!t.eventState().on, 'endet mit dem Club-Event'); assert.strictEqual(settings['vr.overlay_hud'], false);
        // Panik beendet und startet dasselbe Event nicht neu
        t.autoDone.clear(); t.clubAt = 0; await t.tick(now + 10); assert.ok(t.eventState().on);
        assert.strictEqual(t.onPanic(), 'Event-Modus beendet');
        await new Promise(r => setTimeout(r, 20));
        assert.ok(!t.eventState().on, 'Panik beendet den Event-Modus'); assert.strictEqual(settings['vr.overlay_hud'], false);
        t.autoDone.clear(); await t.tick(now + 20); assert.ok(!t.eventState().on, 'nach der Panik nicht für dasselbe Event neu starten');
        assert.strictEqual(t.onPanic(), '', 'ohne Event nichts zu tun');
        // aus: nichts passiert
        t.autoSave({ on: '0' }); t.autoDone.clear(); t.save(Object.assign(t.load(), { blocked: [] })); await t.tick(now + 30); assert.ok(!t.eventState().on);
    });

    test('9.9 Bühne: Zuhörer bleiben stumm, Sprechrecht hebt auf – nie gegen Panik/Taubschaltung', () => {
        const st = { panicActive: false };
        const app = { db: { setting: (k, d) => d, setSetting() {} }, nsfw: { access: () => ({ unlocked: false }), panicActive: () => st.panicActive } };
        const v = new Voice2(app, {});
        v.setStage('Bühnenabend');
        assert.ok(v.micBlocked && v.status().stage === 'Bühnenabend', 'Zuhörer: Mikro gesperrt');
        assert.throws(() => v.setMute(false), /Zuhörer auf der Bühne/, 'manuelles Entstummen verweigert');
        v.setStage('');
        assert.ok(!v.micBlocked, 'Sprechrecht: wieder offen (wir hatten gesperrt)');
        // war schon stumm: bleibt stumm
        v.setMute(true); v.setStage('X'); v.setStage('');
        assert.ok(v.micBlocked, 'selbst stumm gestellt bleibt stumm');
        v.setMute(false);
        // Panik während der Bühne: Entsperren hebt die Panik-Sperre nicht auf
        v.setStage('Y'); v.panicLock = true; v.setStage('');
        assert.ok(v.micBlocked, 'Panik-Sperre bleibt');
        v.panicLock = false; v.setMute(false);
        // taub: bleibt stumm
        v.setStage('Z'); v.setDeaf(true); v.setStage(''); assert.ok(v.micBlocked && v.deaf);
    });

    test('9.9 Clubs: Aktionsliste, Oberfläche maskiert und ohne Inline-Skripte', () => {
        const src = fs.readFileSync(path.join(__dirname, '..', 'backend', 'community.js'), 'utf8');
        for (const a of ['task_list', 'task_add', 'task_set', 'task_delete', 'goals', 'goal_save', 'goal_delete', 'attend', 'attend_set', 'chat', 'chat_link', 'stage', 'stage_open', 'stage_hand', 'stage_grant', 'stage_now'])
            assert.ok(src.includes("'" + a + "'"), 'CLUB_ACTS: ' + a);
        assert.ok(!/'event_plan'/.test(src), 'Planungs-Board (Dokumente-Recht) bleibt der Webseite vorbehalten');
        const js = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'nexus-clubs99.js'), 'utf8');
        assert.ok(!/<script|onclick=|onchange=|javascript:/i.test(js), 'keine Inline-Skripte');
        assert.ok(/rel="noopener noreferrer"/.test(js) && /https:\\\/\\\//.test(js), 'Links nur https + noopener');
        const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'page.html'), 'utf8');
        assert.ok(html.includes('js/nexus-clubs99.js'), 'Skript eingebunden');
        const ext = {}; global.window = ext; delete require.cache[require.resolve('../renderer/js/nexus-clubs99.js')]; require('../renderer/js/nexus-clubs99.js');
        const X = ext.NexusClubsExt;
        assert.ok(X.owns('stage99') && !X.owns('feed'));
        assert.deepStrictEqual(X.tabs({ is_member: false }), []);
        assert.strictEqual(X.tabs({ is_member: true }).length, 4); assert.strictEqual(X.tabs({ is_member: true, is_staff: true }).length, 5);
        const h = X.head({ goals: [{ title: '<b>x</b>', url: 'javascript:alert(1)', host: '', current: 5, target: 10, unit: '€', percent: 50 }, { title: 'ok', url: 'https://ko-fi.com/a', host: 'ko-fi.com', current: 0, target: 0, unit: '', percent: 0 }] });
        assert.ok(!h.includes('<b>x</b>') && !h.includes('javascript:') && h.includes('href="https://ko-fi.com/a"') && h.includes('aria-valuenow="50"'), 'maskiert, nur https-Links');
        assert.ok(X.badges({ badges: [{ tag: 'mod', icon: '🛡', title: 'Moderator', color: '#38d5e6' }, { tag: 'x', icon: '<i>', title: '"><img>', color: 'red;x' }] }).indexOf('<img') === -1, 'Abzeichen maskiert');
        delete global.window;
    });
};

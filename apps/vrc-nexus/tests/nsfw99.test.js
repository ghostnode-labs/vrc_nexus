'use strict';
/* 9.9 – 🔞 Grenzen-Vergleich bei Anfragen (nsfwsafe.js), Nachbesprechung nach Szenen (nsfwcare.js), Szenen-Zeitleiste
 * (renderer/js/scene-timeline.js). Prüft für jede neue Funktion: Tor (Verified 18+ + NSFW), Privat-Modus, Panik, Safeword, Stop.
 * Nur Attrappen: kein Konto, kein Intiface, kein Server. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const H = require('../backend/nsfwhub');
const TL = require('../renderer/js/scene-timeline');
const { Scenes } = require('../backend/scenes');

const ME = 'usr_' + 'd'.repeat(8) + '-1111-2222-3333-444444444444';
const PAL = 'usr_' + 'b'.repeat(8) + '-1111-2222-3333-444444444444';
const crypt = { encrypt: s => 'enc:' + Buffer.from(String(s)).toString('base64'), decrypt: s => (String(s).startsWith('enc:') ? Buffer.from(String(s).slice(4), 'base64').toString() : '{}') };
const grant = (app, on = true) => {
    app.account.store({ token: 'a'.repeat(64), at: Date.now(), account: { vrc_id: ME, name: 'T', verified18: true, age_status: '18+', age_until: Math.floor(Date.now() / 1000) + 86400, nsfw_on: on } });
    app.nsfw.accessMemo = null;
    if (on) app.nsfwhub.consent(Object.keys(H.FEATS), true);
};
const NEW_ACTS = ['nsfwx_limits_compare', 'nsfwt_debrief_save', 'nsfwt_debrief_del', 'nsfwt_debrief_text', 'nsfwt_debrief_skip'];

async function mk() {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-n99-')) } });
    app.game.osc.stopListen(); app.tools.alert = () => {};
    app.vrc.account = () => ({ vrc_id: ME, me: {}, display_name: 'T' });
    const chat = []; app.game.osc.chatbox = async t => { chat.push(t); }; app.game.osc.sendParam = async () => {};
    app.account.call = async (a, b) => { if (a === 'nsfw') return { account: Object.assign({}, app.account.current().account, { nsfw_on: !!b.on }) }; return {}; };
    const e2e = []; if (app.chat) app.chat.send = async (to, text) => { e2e.push([to, text]); };   // kein Server: Gruppen-Safeword nur mitschreiben
    const t = app.toys, sent = [];
    t.ws = { readyState: 1, send() {} }; t.req = async m => { sent.push(m); return {}; };
    t.addDevice({ DeviceIndex: 0, DeviceName: 'Testgerät', DeviceMessageTimingGap: 0, DeviceMessages: { ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate' }] } });
    const done = () => { try { app.nsfwkreativ.halt('t'); } catch (e) { /* egal */ } if (t.scenes) t.scenes.stop(true); t.stop(); app.tools.stop(); if (app.toyremote) app.toyremote.stop(); app.nsfwhub.stop(); };
    return { app, t, sent, chat, e2e, done };
}
const PREVIEW = 'Berührung:\n  🟢 Kuscheln – gern lange\n  🔴 Würgen\nSpielzeug:\n  🟡 Fernsteuerung\n  🟢 Muster\nTabus:\n  🔴 Echte Namen\n  🟢 Etwas nur bei ihr';

module.exports = test => {
    test('9.9 🔞 neue Aktionen: ohne Verified 18+ + NSFW gesperrt, nie im Privat-Modus, nach Panik zu – Safeword und Stop gehen immer', async () => {
        const { app, t, done } = await mk();
        try {
            // alle neuen Aktionen stehen wirklich im Quelltext
            const src = fs.readFileSync(path.join(__dirname, '../backend/nsfwcare.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '../backend/nsfwsafe.js'), 'utf8');
            for (const a of NEW_ACTS) assert.ok(src.includes("'" + a + "'"), a);
            for (const a of NEW_ACTS) await assert.rejects(app.post({ act: a, text: PREVIEW, good: 'x', id: 'all' }, {}), /Nicht freigeschaltet/, a + ' ohne Freigabe');
            grant(app, false);
            for (const a of NEW_ACTS) await assert.rejects(app.post({ act: a, text: PREVIEW, good: 'x', id: 'all' }, {}), /Nicht freigeschaltet/, a + ' mit NSFW aus');
            assert.ok(!app.nsfwcare.debriefDue('scene', 'X'), 'gesperrt wird nichts vorgemerkt');
            grant(app);
            await app.post({ act: 'nsfwx_limits_save', list: JSON.stringify([{ cat: 'Berührung', label: 'Kuscheln', level: 'yes' }]) }, {});
            assert.ok((await app.post({ act: 'nsfwx_limits_compare', text: PREVIEW }, {})).match.length === 1, 'freigeschaltet geht es');
            // Privat-Modus: weder Vergleich noch Nachbesprechung, Zustand ohne Einträge
            await app.post({ act: 'nsfwt_debrief_save', scene: 'A', good: 'gut' }, {});
            app.nsfw.private = true;
            for (const a of NEW_ACTS) await assert.rejects(app.post({ act: a, text: PREVIEW, good: 'x', id: 'all' }, {}), /Privat-Modus/, a + ' im Privat-Modus');
            const sp = await app.post({ act: 'nsfwt_state' }, {});
            assert.deepStrictEqual(sp.debriefs, [], 'Privat-Modus: keine Nachbesprechungen in der Antwort');
            // Safeword + Stop gehen auch im Privat-Modus
            assert.ok((await app.post({ act: 'nsfwx_safeword', source: 'Knopf' }, {})).ok, 'Safeword geht immer');
            await app.post({ act: 'toys_stop', device: 'all' }, {});
            app.nsfw.private = false;
            // Panik: NSFW aus → alles wieder gesperrt
            const r = await app.post({ act: 'nsfw_panic_full' }, {});
            assert.ok(r.nsfw_off && !app.nsfw.access().unlocked);
            for (const a of NEW_ACTS) await assert.rejects(app.post({ act: a, text: PREVIEW, good: 'x', id: 'all' }, {}), /Nicht freigeschaltet/, a + ' nach Panik');
            assert.ok(!t.scene, 'keine Szene nach Panik');
        } finally { done(); }
    });

    test('9.9 🔞 Grenzen-Vergleich: nur lokal, Gruppen richtig, nichts gespeichert oder gesendet', async () => {
        const { app, chat, done } = await mk();
        try {
            grant(app);
            await assert.rejects(app.post({ act: 'nsfwx_limits_compare', text: PREVIEW }, {}), /Grenzen-Profil ist noch leer/);
            await app.post({ act: 'nsfwx_limits_save', list: JSON.stringify([
                { cat: 'Berührung', label: 'kuscheln', level: 'yes' }, { cat: 'Berührung', label: 'Würgen', level: 'no' }, { cat: 'Spielzeug', label: 'Fernsteuerung', level: 'yes' },
                { cat: 'Spielzeug', label: 'Muster', level: 'no' }, { cat: 'Tabus', label: 'Nur bei mir', level: 'no' }]) }, {});
            const before = app.db.setting('nsfw_safe', '');
            let calls = 0; const orig = app.account.call; app.account.call = async (...a) => { calls++; return orig(...a); };
            const c = await app.post({ act: 'nsfwx_limits_compare', text: PREVIEW }, {});
            assert.deepStrictEqual(c.match.map(x => x.label), ['kuscheln'], 'Groß-/Kleinschreibung egal, Notiz abgetrennt');
            assert.deepStrictEqual(c.both_no.map(x => x.label), ['Würgen']);
            assert.deepStrictEqual(c.maybe.map(x => x.label), ['Fernsteuerung']);
            assert.deepStrictEqual(c.conflict.map(x => x.label), ['Muster']);
            assert.strictEqual(c.only_mine, 1); assert.strictEqual(c.only_theirs, 2);
            assert.strictEqual(c.score, Math.round((1 + 1 + 0.5) / 4 * 100));
            assert.strictEqual(calls, 0, 'kein Server-Aufruf'); assert.strictEqual(chat.length, 0, 'nichts in die Chatbox');
            assert.strictEqual(app.db.setting('nsfw_safe', ''), before, 'nichts gespeichert');
            await assert.rejects(app.post({ act: 'nsfwx_limits_compare', text: 'nur Text <script>' }, {}), /keine Grenzen/);
            // sehr lange Eingaben werden begrenzt
            const big = await app.post({ act: 'nsfwx_limits_compare', text: '  🟢 kuscheln\n' + 'x'.repeat(10000) }, {});
            assert.strictEqual(big.match.length, 1);
            // Oberfläche: Knopf nur im Grenzen-Vorschau-Block des 18+-Eingangs, Ergebnis maskiert
            const ui = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-community.js'), 'utf8');
            assert.ok(/r\.limits \? '<details class="ad-lim"[\s\S]{0,400}data-l18="lcmp"/.test(ui), 'Knopf in der Grenzen-Vorschau');
            assert.ok(/function limCmpHtml[\s\S]{0,400}esc\(x\.label\)/.test(ui), 'Bezeichnungen maskiert');
            assert.ok(/a === 'lcmp'[^\n]*nsfwx_limits_compare/.test(ui));
        } finally { done(); }
    });

    test('9.9 🔞 Nachbesprechung: nach Szene/Safeword vorgemerkt, verschlüsselt, nur Vertrauensliste, 90 Tage, Text nur auf Wunsch', async () => {
        const { app, t, chat, e2e, done } = await mk();
        try {
            grant(app);
            await app.post({ act: 'nsfwt_trust_save', id: PAL, name: 'Pal', level: 'partner' }, {});
            // Safeword merkt eine Nachbesprechung vor (und stoppt wie immer)
            await app.post({ act: 'nsfwx_safeword', source: 'Knopf' }, {});
            let st = await app.post({ act: 'nsfwt_state' }, {});
            assert.ok(st.debrief_due && st.debrief_due.source === 'safeword', 'nach Safeword vorgemerkt');
            assert.ok(e2e.some(([to, x]) => to === PAL && /SAFEWORD/.test(x)), 'Gruppen-Safeword geht weiterhin raus');
            assert.ok(!e2e.some(([, x]) => /Nachbesprechung/.test(x)), 'Nachbesprechung wird nie automatisch gesendet');
            await app.post({ act: 'nsfwt_debrief_skip' }, {});
            // gebaute Szene läuft zu Ende → vorgemerkt mit Namen
            await app.post({ act: 'toys_consent', light: 'green' }, {});
            const sv = await app.post({ act: 'toys_scenes_save', name: 'Abend', rounds: 1, ramp: 0, steps: JSON.stringify([{ pattern: t.allPatterns()[0].id, strength: 40, seconds: 5 }]) }, {});
            await app.post({ act: 'toys_scenes_play', id: sv.id }, {});
            t.scenes.stop();
            st = await app.post({ act: 'nsfwt_state' }, {});
            assert.strictEqual(st.debrief_due.scene, 'Abend');
            // speichern: leere Einträge abgelehnt, fremde IDs fallen weg
            await assert.rejects(app.post({ act: 'nsfwt_debrief_save', scene: 'Abend' }, {}), /mindestens eine Zeile/);
            const r = await app.post({ act: 'nsfwt_debrief_save', scene: 'Abend', feel: '9', good: 'Ruhig angefangen', change: 'mehr Pausen', limits: 'kein Timer über 30 min', again: '1', with: JSON.stringify([PAL, 'usr_fremd']) }, {});
            assert.deepStrictEqual(r.saved.with, [PAL], 'nur Personen der eigenen Vertrauensliste');
            assert.strictEqual(r.saved.feel, 5, 'Gefühl begrenzt');
            assert.ok(!r.debrief_due, 'Vormerkung erledigt');
            const raw = app.db.setting('nsfw_care', '');
            assert.ok(raw.startsWith('enc:') && !raw.includes('Ruhig angefangen'), 'verschlüsselt abgelegt');
            assert.ok(H.DATA_KEYS ? H.DATA_KEYS.includes('nsfw_care') : /'nsfw_care'/.test(fs.readFileSync(path.join(__dirname, '../backend/nsfwhub.js'), 'utf8')), 'fällt unter 18+-Export/Löschen');
            const txt = await app.post({ act: 'nsfwt_debrief_text', id: r.saved.id }, {});
            assert.ok(/Pal/.test(txt.text) && /mehr Pausen/.test(txt.text) && !/usr_/.test(txt.text), 'Text mit Namen statt IDs');
            assert.strictEqual(chat.filter(x => /Ruhig|Pausen/.test(x)).length, 0, 'nie in die Chatbox');
            // automatisch löschen nach 90 Tagen
            const d = app.nsfwcare.load(); d.debriefs[0].t = Date.now() - 91 * 86400000; app.nsfwcare.save();
            await app.post({ act: 'nsfwt_debrief_save', good: 'neu' }, {});
            assert.strictEqual(app.nsfwcare.load().debriefs.length, 1, 'alter Eintrag gelöscht');
            // auch ohne neuen Eintrag: tick() räumt auf und speichert
            await app.post({ act: 'nsfwt_debrief_save', good: 'später alt' }, {});
            const d2 = app.nsfwcare.load(); d2.debriefs[0].t = Date.now() - 91 * 86400000; app.nsfwcare.save();
            await app.nsfwcare.tick();
            assert.strictEqual(app.nsfwcare.load().debriefs.length, 1, 'tick() löscht den alten Eintrag');
            app.nsfwcare.cache = null;
            assert.strictEqual(app.nsfwcare.load().debriefs.length, 1, 'auch nach dem Neuladen weg');
            app.nsfwcare.load().debriefs[0].t = Date.now() - 91 * 86400000; app.nsfwcare.save();
            const st2 = await app.post({ act: 'nsfwt_state' }, {});
            assert.strictEqual(st2.debriefs.length, 0, 'state() räumt ebenfalls auf');
            app.nsfwcare.cache = null; assert.strictEqual(app.nsfwcare.load().debriefs.length, 0, 'und speichert');
            // Privat-Modus: nichts vormerken
            await app.post({ act: 'nsfwt_debrief_skip' }, {});
            app.nsfw.private = true;
            assert.strictEqual(app.nsfwcare.debriefDue('scene', 'X'), null, 'im Privat-Modus nicht vorgemerkt');
            app.nsfw.private = false;
            assert.ok(!app.nsfwcare.load().debrief_due);
            await app.post({ act: 'nsfwt_debrief_del', id: 'all' }, {});
            assert.strictEqual(app.nsfwcare.load().debriefs.length, 0);
            // Oberfläche: Formular maskiert alles, kein localStorage
            const ui = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-nsfw5.js'), 'utf8');
            assert.ok(/function debriefHtml/.test(ui) && !/localStorage/.test(ui) && /esc\(dEd\.good\)/.test(ui) && /esc\(e\.scene/.test(ui));
        } finally { done(); }
    });

    test('9.9 🔞 Szenen-Zeitleiste: gleiche Stufen wie die laufende Szene, Pausen, Runden, Laufmarke, keine Nutzertexte im SVG', async () => {
        const sc = { name: '<b>x</b>', rounds: 3, ramp: 20, steps: [{ pattern: 'welle', strength: 50, seconds: 60 }, { pause: true, seconds: 20 }, { pattern: 'puls', strength: 90, seconds: 30 }] };
        const tl = TL.segments(sc);
        assert.strictEqual(tl.segs.length, 9); assert.strictEqual(tl.total, 110 * 3);
        for (const s of tl.segs) if (!s.pause) assert.strictEqual(s.level, Scenes.level(sc.steps[s.step], sc.ramp, s.round), 'Stufe wie Scenes.level');
        assert.strictEqual(tl.peak, 100, 'nie über 100 %');
        assert.ok(tl.segs.filter(s => s.pause).every(s => s.level === 0));
        assert.strictEqual(TL.playhead(tl, { round: 2, step: 1, left: 15 }, sc.steps), 110 + 45);
        const svg = TL.svg(sc, { run: { round: 1, step: 3, left: 0 }, label: 'Zeit"leiste<' });
        assert.ok(/^<svg class="stl"/.test(svg) && /stl-head/.test(svg) && (svg.match(/stl-round/g) || []).length === 2);
        assert.ok(!svg.includes('<b>') && !svg.includes('x</b>') && !/"Zeit"/.test(svg), 'kein Name, Beschriftung bereinigt');
        assert.strictEqual(TL.svg({ steps: [] }), '');
        // eingebunden vor dem Baukasten, nur im 18+-Bereich benutzt
        const page = fs.readFileSync(path.join(__dirname, '../renderer/page.html'), 'utf8');
        assert.ok(page.indexOf('js/scene-timeline.js') > 0 && page.indexOf('js/scene-timeline.js') < page.indexOf('js/nexus-nsfw2.js'));
        const n2 = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-nsfw2.js'), 'utf8');
        assert.ok(/tlHtml\(sEd, null\)/.test(n2) && /data-n2a="bdup"/.test(n2) && /data-n2a="bdown"/.test(n2));
        const used = fs.readdirSync(path.join(__dirname, '../renderer/js')).filter(f => f !== 'scene-timeline.js' && /NexusSceneTL/.test(fs.readFileSync(path.join(__dirname, '../renderer/js', f), 'utf8')));
        assert.deepStrictEqual(used, ['nexus-nsfw2.js'], 'nur im 18+-Baukasten');
    });
};

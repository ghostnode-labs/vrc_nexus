'use strict';
/* 9.3 – 🔞 Kreativ-Werkzeuge (backend/nsfwkreativ.js, renderer/js/nexus-kreacore.js). Nur Attrappen: kein Konto, kein Intiface, kein VRChat.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');
const U = require('../backend/util');

const OWNER = 'usr_' + 'c'.repeat(8) + '-1111-2222-3333-444444444444';
const PARTNER = 'usr_' + 'a'.repeat(8) + '-2222-3333-4444-555555555555';
// 9.4: Test-Person hat in der 18+-Zentrale allen 18+-Funktionen zugestimmt (Einverständnis selbst wird in nsfw94.test.js geprüft)
const grant18 = (app, on = true) => { app.account.store({ token: 'a'.repeat(64), at: Date.now(), account: { vrc_id: app.account.myId(), name: 'Test', verified18: true, age_status: '18+', age_until: Math.floor(Date.now() / 1000) + 86400, nsfw_on: on } }); if (app.nsfwhub) app.nsfwhub.consent(Object.keys(require('../backend/nsfwhub').FEATS), true); };

async function setup() {
    const { NexusApp } = require('../backend/app');
    const { hashId } = require('../backend/nsfw');
    process.env.NEXUS_OWNER_HASH = hashId(OWNER);
    const db = await openDatabase(null);
    const enc = { encrypt: s => 'ENC:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(String(s).replace(/^ENC:/, ''), 'base64').toString() };
    const app = new NexusApp({ db, crypt: enc, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-krea-')) } });
    app.game.osc.stopListen(); app.tools.alert = () => {};
    app.vrc.account = () => ({ vrc_id: OWNER, me: {}, display_name: 'X' });
    const osc = app.game.osc, oscSent = [];
    osc.sendParam = async (n, v) => { oscSent.push([n, v]); if (osc.echo && osc.echo.has(n)) osc.params[n] = v; };
    osc.chatbox = async () => {};
    const t = app.toys, sent = [];
    t.ws = { readyState: 1, send() {} }; t.req = async m => { sent.push(m); return {}; };
    t.addDevice({ DeviceIndex: 0, DeviceName: 'Lush', DeviceMessageTimingGap: 0, DeviceMessages: { ScalarCmd: [{ StepCount: 20, ActuatorType: 'Vibrate' }] } });
    const done = () => { app.nsfwkreativ.halt('test'); t.stop(); app.tools.stop(); if (app.toyremote) app.toyremote.stop(); delete process.env.NEXUS_OWNER_HASH; };
    return { app, K: app.nsfwkreativ, t, osc, sent, oscSent, done };
}

module.exports = test => {
    test('9.3: 🔞 Kreativ – nur mit Verified 18+, NSFW und Spielzeug-Recht, nie im Privat-Modus; gesperrt verrät nichts', async () => {
        const { app, K, done } = await setup();
        try {
            const acts = [...fs.readFileSync(path.join(__dirname, '../backend/nsfwkreativ.js'), 'utf8').matchAll(/case '(nsfwk_[a-z_]+)'/g)].map(m => m[1]);
            assert.ok(acts.length >= 20, 'Aktionen gefunden');
            for (const act of acts) await assert.rejects(app.post({ act, text: '{}', id: 'x' }, {}), /Nicht freigeschaltet/, act + ' ist ohne Freigabe gesperrt');
            assert.ok((await app.post({ act: 'nsfwk_halt' }, {})).ok, 'Stopp geht immer');
            const locked = await app.post({ act: 'nsfw_state' }, {});
            assert.ok(!locked.cfg && !locked.toys && !locked.kreativ, 'gesperrter 18+-Zustand ohne Inhalte');
            assert.strictEqual(K.partnerFactor(), 1, 'ohne Freigabe kein Partner-Faktor');
            grant18(app, false); app.nsfw.accessMemo = null;
            await assert.rejects(app.post({ act: 'nsfwk_state' }, {}), /Nicht freigeschaltet/, 'Verified 18+, aber NSFW aus');
            grant18(app); app.nsfw.accessMemo = null;
            const st = await app.post({ act: 'nsfwk_state' }, {});
            assert.ok(st.virt && st.compat && st.compat.systems.length && st.cap === 100, 'freigeschaltet: Zustand da');
            app.nsfw.private = true;
            await assert.rejects(app.post({ act: 'nsfwk_state' }, {}), /Privat-Modus/, 'nie im Privat-Modus');
            await assert.rejects(app.post({ act: 'nsfwk_test_mode', on: '1' }, {}), /Privat-Modus/);
            app.nsfw.private = false;
            // die neutrale Liste nennt keine fremden Produkte
            const raw = fs.readFileSync(path.join(__dirname, '../backend/kreativ-compat.json'), 'utf8');
            assert.ok(!/OscGoesBrrr|VRCFury|Dismay|Thry|Lovense|Kiiroo|We-Vibe|Intiface/i.test(raw), 'nur neutrale Kategorien');
            // Oberfläche: Reiter „Kreativ“ nur mit Spielzeug-Recht, gesperrt zeigt nur die Sperr-Karte
            const ns = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-nsfw.js'), 'utf8');
            assert.ok(/\['crea', [^\]]*has\('toys'\) && t && window\.NexusKreativ\]/.test(ns), 'Reiter hinter has(toys)');
            assert.ok(ns.indexOf("if (!a.unlocked) { box.innerHTML") < ns.indexOf("window.NexusKreativ.html("), 'gesperrt wird vor den 18+-Karten abgebrochen');
            assert.ok(/nexus-kreativ\.js/.test(fs.readFileSync(path.join(__dirname, '../renderer/page.html'), 'utf8')));
        } finally { done(); }
    });

    test('9.3: 🔞 Kreativ – Vorschau ohne Inhalte: gesperrt zeigt nur die Sperr-Karte, Creator-Studio, Toy-Grenzen und Halt verraten nichts', async () => {
        const { app, K, t, osc, done } = await setup();
        try {
            // Oberfläche: im gesperrten Zweig wird keine 18+-Karte gebaut, nur ein neutraler Satz ohne Inhalte
            const ns = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-nsfw.js'), 'utf8');
            const i = ns.indexOf('if (!a.unlocked) { box.innerHTML'), lockBranch = ns.slice(i, ns.indexOf('return; }', i));
            assert.ok(i > 0 && !/window\.Nexus\w+\.html\(|nsfwk_|api\(/.test(lockBranch), 'gesperrt: keine Untermodule, keine 18+-Abfragen');
            assert.ok(/Vorschau ohne Inhalte/.test(lockBranch) && /sz-m/.test(lockBranch), 'neutrale Vorschau, Karte im Raster');
            const kx = fs.readFileSync(path.join(__dirname, '../renderer/js/nexus-kreativ.js'), 'utf8');
            assert.ok(/api\('nsfwk_state'/.test(kx) && !/localStorage\.setItem\([^)]*(pack|partner|compat)/i.test(kx), 'Kreativ-Seite holt alles vom Backend, legt keine 18+-Daten im Browser ab');
            // gesperrt: Avatar mit 18+-Parametern – Creator-Studio zeigt sie nicht, Kreativ-Aktionen verraten nichts
            const A = 'avtr_' + '1'.repeat(8) + '-2222-3333-4444-555555555555';
            app.params.list = () => ({ current: A, avatar: { id: A, name: 'Fuchs' }, live: true, file: true, params: [{ name: 'OGB/Plug/a/TouchOthers', type: 'float', input: true }, { name: 'NX/Lust', type: 'float', input: true }, { name: 'Tail_Wag', type: 'float', input: true }] });
            app.params.current = () => ({ id: A, name: 'Fuchs', src: 'osc' });
            if (app.creator) {
                const r = await app.post({ act: 'cs_from_avatar' }, {});
                const names = JSON.stringify(r);
                assert.ok(!/OGB\/|NX\/Lust/.test(names) && /Tail_Wag/.test(names), 'Creator-Studio ohne Freigabe: 18+-Parameter weggelassen');
            }
            await assert.rejects(app.post({ act: 'nsfwk_check' }, {}), e => /Nicht freigeschaltet/.test(e.message) && !/OGB|Plug|NX\//.test(e.message), 'Fehler ohne Parameter-Namen');
            // ein früher aktives Partner-Profil wirkt gesperrt nicht (und verrät nichts) – aber Halt geht immer
            K.load().partners[PARTNER] = { max: 20 }; K.cache.active = PARTNER;
            assert.strictEqual(K.partnerFactor(), 1); assert.strictEqual(K.userCap(), t.cfg().max);
            const h = await app.post({ act: 'nsfwk_halt' }, {});
            assert.ok(h.ok && !h.virt && !h.test && !h.rec, 'Halt ohne Zustand');
            assert.ok(!osc.params || !Object.keys(osc.params).some(k => /^NX\//.test(k)), 'nichts nach OSC gesendet');
        } finally { done(); }
    });

    test('9.3: 🔞 Kreativ – Avatar-Check (eigene Namens-Heuristik), Kompatibilitäts-Liste mit Notizen, Menü-Vorlage', async () => {
        const { classify } = require('../backend/nsfwkreativ');
        assert.strictEqual(classify('OGB/Plug/a/TouchOthers', 'float').cat, 'contact');
        assert.strictEqual(classify('OGB/Plug/a/LengthMult1', 'float').meta, true, 'Maße zählen nicht als Kontakt');
        assert.strictEqual(classify('NX/Consent', 'int').cat, 'nexus');
        assert.strictEqual(classify('Haptic_Strength', 'float').cat, 'haptic');
        assert.strictEqual(classify('Haptic_On', 'bool').cat, 'menu', 'Bool mit Haptik-Namen ist ein Schalter');
        assert.strictEqual(classify('Safeword', 'bool').cat, 'safety');
        assert.strictEqual(classify('Tail_Wag', 'float'), null, 'harmlose Parameter bleiben außen vor');
        const { app, osc, done } = await setup();
        try {
            grant18(app);
            osc.lastPacket = Date.now();
            osc.params = { 'OGB/Plug/a/TouchOthers': 0.2, 'OGB/Enabled': false, 'NX/Toy': 0.5, 'Tail_Wag': 1, 'Lewd_Toggle': true, 'MyContact_Proximity': 0.1, IsLocal: true };
            const c = await app.post({ act: 'nsfwk_check' }, {});
            const by = n => c.hits.find(h => h.name === n);
            assert.ok(by('OGB/Plug/a/TouchOthers').read && !by('OGB/Plug/a/TouchOthers').drive, 'Kontakt: lesbar');
            assert.ok(by('NX/Toy').drive && by('Lewd_Toggle').drive && by('MyContact_Proximity').read);
            assert.ok(!by('Tail_Wag') && !by('IsLocal'), 'VRChat-eigene und harmlose fehlen');
            assert.ok(c.systems.some(s => s.id === 'contact-pair') && c.systems.some(s => s.id === 'nexus-out'));
            // Zonen über spszone.js (dasselbe Modell wie toys.track): neues SPS mit Abstand, TPS daneben wird ignoriert
            osc.params = Object.assign({}, osc.params, { 'OGB/Socket/b/DepthOthers': 0.3, 'OGB/Socket/b/TouchOthers': 0.4, 'TPS_Internal/Orf/c/Depth_In': 0.5 });
            const z = await app.post({ act: 'nsfwk_check' }, {});
            const zb = z.zones.find(x => x.id === 'b'), zc = z.zones.find(x => x.id === 'c');
            assert.ok(zb && zb.sys === 'sps' && zb.kind === 'sockets' && zb.advanced && zb.reads.includes('penothers') && zb.contacts.includes('DepthOthers'), 'SPS-Buchse: Tiefe aus Abstand');
            assert.ok(zc && zc.ignored && !z.hits.find(h => h.name === 'TPS_Internal/Orf/c/Depth_In').read, 'TPS neben SPS ignoriert');
            assert.ok(z.ogb_auto, 'OGB/Enabled erkannt');
            let r = await app.post({ act: 'nsfwk_compat_note', id: 'contact-pair', status: 'ok', note: 'geht mit Stecker\nund Buchse' }, {});
            const e = r.compat.systems.find(s => s.id === 'contact-pair');
            assert.ok(e.status === 'ok' && e.note === 'geht mit Stecker und Buchse' && e.found && !('detect' in e && e.detect), 'Notiz gespeichert, am Avatar erkannt');
            assert.ok(r.compat.devices.find(d => d.id === 'dev-vibe1').connected, 'verbundenes Vibrations-Gerät erkannt');
            assert.ok(/^ENC:/.test(app.db.setting('nsfw_kreativ', '')), 'lokal verschlüsselt');
            await assert.rejects(app.post({ act: 'nsfwk_compat_note', id: 'nope', status: 'ok' }, {}), /nicht gefunden/);
            r = await app.post({ act: 'nsfwk_template', root: 'Mein <Menü>', features: JSON.stringify(['consent', 'toy', 'safeword']) }, {});
            const tp = JSON.parse(r.json);
            assert.strictEqual(tp.format, 'nexus-menu-template');
            assert.deepStrictEqual(tp.params.map(p => p.name), ['NX/Consent', 'NX/Toy', 'NX/Safeword']);
            assert.strictEqual(tp.cost_bits, 8 + 8 + 1);
            assert.ok(tp.root === 'Mein Menü' && /NX\/Consent – int/.test(r.text) && /Avatar → Nexus/.test(r.text), 'lesbare Liste, Name bereinigt');
            await app.post({ act: 'nsfwx_cfg', part: 'safeword', word: 'Banane', param: 'MySafe', param_value: '1', toys: '1' }, {});
            r = await app.post({ act: 'nsfwk_template', features: JSON.stringify(['safeword']) }, {});
            assert.strictEqual(JSON.parse(r.json).params[0].name, 'MySafe', 'nimmt den eingestellten Safeword-Parameter');
        } finally { done(); }
    });

    test('9.3: 🔞 Kreativ – Test-Modus: echte Geräte bekommen keine Befehle, virtuelles Spielzeug mit Grenzen; Stopp/Panik/Safeword/Rot beenden sofort', async () => {
        const { app, K, t, sent, done } = await setup();
        try {
            grant18(app);
            await app.post({ act: 'toys_cfg', max: '50' }, {});
            let r = await app.post({ act: 'nsfwk_test_mode', on: '1' }, {});
            assert.ok(r.virt.on && t.testMode && sent.some(m => m.StopAllDevices), 'beim Einschalten erst alles auf 0');
            sent.length = 0;
            await app.post({ act: 'toys_set', device: 'all', level: '0.9' }, {});
            t.driveAll(); await U.sleep(10);
            assert.ok(!sent.some(m => m.ScalarCmd || m.LinearCmd || m.RotateCmd), 'im Test-Modus geht kein Befehl an ein echtes Gerät');
            await app.post({ act: 'nsfwk_virt_set', level: '100' }, {});
            K.tick(); assert.strictEqual(K.virt.level, 0.5, 'Höchststärke 50 % gilt auch virtuell');
            await app.post({ act: 'toys_consent', light: 'yellow' }, {});
            K.virt.on = true; t.testMode = true;   // (Ampel-Änderung ohne Rot lässt den Test-Modus an)
            K.tick(); assert.strictEqual(Math.round(K.virt.level * 100), 25, 'Gelb halbiert');
            await app.post({ act: 'toys_consent', light: 'green' }, {});
            // Muster und Editor-Entwurf abspielen
            await app.post({ act: 'nsfwk_test_mode', on: '1' }, {});
            r = await app.post({ act: 'nsfwk_virt_play', kind: 'points', points: JSON.stringify([[0, 100], [10, 100]]), loop: '0' }, {});
            assert.ok(/Test-Modus/.test(r.msg) && r.virt.play);
            K.virt.manual = 0; K.tick(); assert.strictEqual(K.virt.level, 0.5, 'Entwurf 100 % → gedeckelt auf 50 %');
            await assert.rejects(app.post({ act: 'nsfwk_virt_play', kind: 'pattern', id: 'gibtsnicht' }, {}), /Unbekanntes Muster/);
            await app.post({ act: 'nsfwk_virt_play', kind: 'pattern', id: 'welle', strength: '100' }, {});
            K.tick(); assert.ok(K.virt.hist.length >= 2);
            // jeder Stopp gewinnt
            await app.post({ act: 'toys_stop' }, {});
            assert.ok(!K.virt.on && !t.testMode && K.haltWhy === 'stop', 'Not-Aus beendet den Test-Modus');
            await app.post({ act: 'nsfwk_test_mode', on: '1' }, {});
            await app.post({ act: 'toys_consent', light: 'red' }, {});
            assert.ok(!K.virt.on && !t.testMode, 'Ampel Rot');
            await app.post({ act: 'toys_consent', light: 'green' }, {});
            await app.post({ act: 'nsfwk_test_mode', on: '1' }, {});
            await app.post({ act: 'nsfwx_safeword', source: 'Test' }, {});
            assert.ok(!K.virt.on, 'Safeword');
            await app.post({ act: 'toys_consent', light: 'green' }, {});
            await app.post({ act: 'nsfwk_test_mode', on: '1' }, {});
            await app.nsfw.panic();
            assert.ok(!K.virt.on && K.haltWhy === 'panic' && !t.testMode, 'Panik');
            app.nsfw.private = false;   // (Panik schaltet den Privat-Modus an)
            await app.post({ act: 'nsfwk_test_mode', on: '1' }, {});
            app.nsfw.private = true; K.tick();
            assert.ok(!K.virt.on && K.haltWhy === 'locked', 'Privat-Modus beendet beim nächsten Takt');
            app.nsfw.private = false;
            // nach dem Test-Modus gehen echte Befehle wieder
            sent.length = 0; await app.post({ act: 'toys_set', device: 'all', level: '0.4' }, {});
            assert.ok(sent.some(m => m.ScalarCmd), 'ohne Test-Modus wieder normal');
        } finally { done(); }
    });

    test('9.3: 🔞 Kreativ – Kompatibilitäts-Test: setzen → zurücklesen, Kontakt-Berührung abwarten, Ausgangswerte zurück, Stopp', async () => {
        const { app, K, osc, oscSent, done } = await setup();
        try {
            grant18(app);
            await assert.rejects(app.post({ act: 'nsfwk_test_start' }, {}), /kein OSC/);
            osc.lastPacket = Date.now(); osc.echo = new Set(['NX/Toy']);
            osc.params = { 'NX/Toy': 0.25, 'NX/Lust': 0, 'OGB/Socket/b/TouchOthers': 0, 'OGB/Plug/c/TouchOthers': 0 };
            await app.post({ act: 'nsfwk_test_start', step_ms: '300', wait_ms: '2000' }, {});
            assert.ok(K.virt.on, 'Test läuft im Test-Modus');
            let tt = Date.now() + 1000;
            for (let i = 0; i < 40 && K.test; i++) {
                tt += 350;
                if (K.test && K.test.at && K.test.steps[K.test.i] && K.test.steps[K.test.i].name === 'OGB/Plug/c/TouchOthers') osc.params['OGB/Plug/c/TouchOthers'] = 0.7;   // „berührt“
                K.tick(tt);
            }
            const r = K.testState();
            const res = Object.fromEntries(r.results.map(x => [x.name, x.state]));
            assert.strictEqual(r.status, 'done');
            assert.strictEqual(res['NX/Toy'], 'ok', 'reagiert');
            assert.strictEqual(res['NX/Lust'], 'silent', 'Wert kommt nicht zurück');
            assert.strictEqual(res['OGB/Plug/c/TouchOthers'], 'ok', 'Berührung erkannt');
            assert.strictEqual(res['OGB/Socket/b/TouchOthers'], 'nothing', 'keine Berührung');
            assert.ok(oscSent.some(([n, v]) => n === 'NX/Toy' && v === 0.25), 'Ausgangswert wiederhergestellt');
            // Stopp mitten im Test
            oscSent.length = 0;
            await app.post({ act: 'nsfwk_test_start', step_ms: '300', only: JSON.stringify(['NX/Toy']) }, {});
            K.tick(Date.now() + 10);
            assert.ok(oscSent.some(([n, v]) => n === 'NX/Toy' && v === 0), 'nur der gewählte Parameter');
            await app.post({ act: 'nsfwk_test_stop' }, {});
            assert.ok(K.testState().status === 'stopped' && oscSent.some(([n, v]) => n === 'NX/Toy' && v === 0.25), 'Stopp stellt zurück');
            await app.post({ act: 'nsfwk_test_start', step_ms: '300' }, {});
            await app.nsfw.panic();
            assert.ok(!K.test && K.testState().stopped_by === 'panic', 'Panik beendet den Test');
        } finally { done(); }
    });

    test('9.3: 🔞 Kreativ – Packs: strenge Prüfung, Deckel auf deine Höchststärke, Vorschau vor dem Import, sperren & melden', async () => {
        const { validatePack } = require('../backend/nsfwkreativ');
        const ok = { format: 'nexus-pack', v: 1, name: 'Test', author: 'Foxy', patterns: [{ id: 'a', name: 'Welle', points: [[0, 0], [5, 100, 'ease'], [10, 20]] }], scenes: [{ name: 'S', rounds: 2, ramp: 10, steps: [{ pattern: 'p:a', strength: 90, seconds: 30 }, { pause: true, seconds: 10 }, { pattern: 'welle', strength: 40, seconds: 20 }] }] };
        const bad = (mut, re) => { const j = JSON.parse(JSON.stringify(ok)); mut(j); assert.throws(() => validatePack(JSON.stringify(j), 100, ['welle']), re); };
        bad(j => { j.extra = 1; }, /unbekannter Schlüssel „extra“/);
        bad(j => { j.patterns[0].script = 'x'; }, /unbekannter Schlüssel/);
        bad(j => { j.scenes[0].steps[0].pattern = 'u:fremd'; }, /unbekanntes Muster/);
        bad(j => { j.scenes[0].steps[0].pattern = 'p:zz'; }, /fehlt im Pack/);
        bad(j => { j.patterns[0].points = [[0, 0]]; }, /2 bis 60 Punkte/);
        bad(j => { j.patterns[0].points[1][0] = 0; }, /aufsteigen/);
        bad(j => { j.patterns[0].points[1][1] = '100'; }, /Zahlen/);
        bad(j => { j.format = 'x'; }, /Unbekanntes Format/);
        bad(j => { j.patterns.push(...Array(25).fill(0).map((_, i) => ({ id: 'q' + i, points: [[0, 0], [1, 1]] }))); }, /Höchstens 20 Muster/);
        assert.throws(() => validatePack('{"format":"nexus-pack","v":1,"note":"' + 'x'.repeat(110 * 1024) + '"}'), /zu groß/);
        assert.throws(() => validatePack('nicht json'), /JSON/);
        const v = validatePack(JSON.stringify(ok), 60, ['welle']);
        assert.ok(v.pack.patterns[0].points.every(p => p.v <= 60) && v.pack.scenes[0].steps[0].strength === 60, 'auf 60 % gedeckelt, nie angehoben');
        assert.strictEqual(v.pack.scenes[0].steps[2].strength, 40);
        assert.ok(v.pack.scenes[0].ramp === 0 && v.warnings.some(w => /Steigerung/.test(w)), 'Steigerung darf die Grenze nicht umgehen');

        const { app, t, done } = await setup();
        try {
            grant18(app);
            await app.post({ act: 'toys_cfg', max: '70' }, {});
            const text = JSON.stringify(ok);
            const pv = await app.post({ act: 'nsfwk_pack_preview', text }, {});
            assert.ok(pv.cap === 70 && pv.clamped > 0 && pv.previews.a.length === 48 && !pv.blocked);
            await assert.rejects(app.post({ act: 'nsfwk_pack_import', text }, {}), /Vorschau/, 'ohne Prüfwert kein Import');
            let r = await app.post({ act: 'nsfwk_pack_import', text, confirm: pv.hash }, {});
            assert.ok(r.patterns === 1 && r.scenes === 1);
            const tl = t.lab.cfg().timelines.find(x => x.name === 'Welle');
            assert.ok(tl && /^k/.test(tl.id) && tl.points.every(p => p.v <= 70), 'als Zeitleiste mit neuer Kennung');
            const sc = JSON.parse(app.db.setting('toys_scenes', '[]')).find(s => s.name === 'S');
            assert.ok(sc && sc.steps[0].pattern === 't:' + tl.id && sc.steps[0].strength === 70, 'Szene zeigt auf das importierte Muster');
            // Export → wieder gültig
            const ex = await app.post({ act: 'nsfwk_pack_export', patterns: '[]', scenes: JSON.stringify([sc.id]), name: 'Rück', author: 'Ich' }, {});
            const back = JSON.parse(ex.json);
            assert.ok(back.patterns.length === 1 && back.scenes[0].steps[0].pattern === 'p:p1', 'Muster der Szene automatisch dabei');
            assert.ok(validatePack(ex.json, 100, Object.keys(require('../backend/toys').PATTERNS)).pack);
            // sperren & melden
            r = await app.post({ act: 'nsfwk_block', author: 'FOXY' }, {});
            assert.ok((await app.post({ act: 'nsfwk_pack_preview', text }, {})).blocked, 'Autor gesperrt (Groß/klein egal)');
            await assert.rejects(app.post({ act: 'nsfwk_pack_import', text, confirm: pv.hash }, {}), /gesperrt/);
            await app.post({ act: 'nsfwk_unblock', i: '0' }, {});
            r = await app.post({ act: 'nsfwk_report', hash: pv.hash, name: 'Test', reason: 'consent', note: 'bitte prüfen' }, {});
            assert.ok(r.online === false && new RegExp(pv.hash).test(r.text) && /Zustimmung/.test(r.text), 'Meldetext, kein Online-Weg');
            assert.ok((await app.post({ act: 'nsfwk_pack_preview', text }, {})).blocked, 'gemeldet = lokal gesperrt');
        } finally { done(); }
    });

    test('9.3: 🔞 Kreativ – Profile je Partner (nur Vertrauensliste, nur senken) und Aufnahme → Muster', async () => {
        const { app, K, t, done } = await setup();
        try {
            grant18(app);
            await assert.rejects(app.post({ act: 'nsfwk_partner_save', id: PARTNER, max: '40' }, {}), /Vertrauensliste/);
            await app.post({ act: 'nsfwt_trust_save', id: PARTNER, name: 'Mika', level: 'partner' }, {});
            let r = await app.post({ act: 'nsfwk_partner_save', id: PARTNER, max: '400', rise_s: '60', fall_s: '' }, {});
            const p = r.partners.find(x => x.id === PARTNER);
            assert.ok(p.profile.max === 100 && p.profile.rise_s === 60 && p.profile.fall_s === 0, 'Grenzen werden geprüft (max 100)');
            await app.post({ act: 'nsfwk_partner_save', id: PARTNER, max: '40' }, {});
            const d0 = t.devices.get(0);
            t.level.set(0, 1); assert.strictEqual(Math.round(t.shaped(d0) * 100), 100, 'ohne aktives Profil voll');
            await app.post({ act: 'nsfwk_partner_active', id: PARTNER }, {});
            assert.strictEqual(Math.round(t.shaped(d0) * 100), 40, 'aktives Profil senkt auf 40 %');
            assert.strictEqual(K.lustCurve(t.cfg().lustx).rise_s, 60, 'Lust-Kurve des Partners');
            assert.strictEqual(K.lustCurve(t.cfg().lustx).fall_s, t.cfg().lustx.fall_s, 'leer = deine Einstellung');
            assert.strictEqual((await app.post({ act: 'nsfwk_state' }, {})).cap, 40, 'Pack-Deckel folgt dem Profil');
            app.nsfw.private = true;
            assert.strictEqual(Math.round(t.shaped(d0) * 100), 100 * 1, 'Privat-Modus: Profil ruht (es kann nur senken – nie anheben)');
            app.nsfw.private = false;
            app.nsfwcare.delTrust(PARTNER);
            assert.strictEqual(K.partnerFactor(), 1, 'nicht mehr vertraut → Profil gilt nicht');
            // Aufnahme
            await assert.rejects(app.post({ act: 'nsfwk_rec_start', src: 'heart' }, {}), /Kein Puls/);
            await app.post({ act: 'nsfwk_rec_start', src: 'slider', seconds: '30' }, {});
            const t0 = K.rec.start;
            for (let i = 0; i <= 100; i++) { K.recPush(i < 50 ? i * 2 : 200 - i * 2); K.tick(t0 + i * 100); }
            r = await app.post({ act: 'nsfwk_rec_stop', name: 'Bogen' }, {});
            assert.ok(r.points >= 3 && r.points <= 60 && r.samples > 90, 'vereinfacht');
            const tl = t.lab.cfg().timelines.find(x => x.name === 'Bogen');
            assert.ok(tl && tl.points[0].t === 0 && Math.max(...tl.points.map(x => x.v)) >= 95 && tl.loop === false, 'als Zeitleiste gespeichert');
            assert.ok(t.allPatterns().some(x => x.id === 't:' + tl.id), 'läuft überall als Muster');
            await app.post({ act: 'nsfwk_rec_start', src: 'slider' }, {});
            await app.nsfw.panic();
            assert.strictEqual(K.rec, null, 'Panik verwirft die Aufnahme');
            await assert.rejects(app.post({ act: 'nsfwk_rec_stop' }, {}), /Nicht freigeschaltet|Privat-Modus|Keine Aufnahme/);
        } finally { done(); }
    });

    test('9.3: 🎵 Takt-Logik des Toy-Editors (Tippen, Tempo aus Einsätzen, Einrasten) + Vereinfachen der Aufnahme', () => {
        const KC = require('../renderer/js/nexus-kreacore');
        const { simplify } = require('../backend/nsfwkreativ');
        assert.strictEqual(KC.tapBpm([0, 500, 1000, 1500]), 120);
        assert.strictEqual(KC.tapBpm([0, 400, 5000, 5500, 6000]), 120, 'nach > 2 s Pause neue Reihe');
        assert.strictEqual(KC.tapBpm([100]), null);
        for (const bpm of [92, 128, 174]) {
            const on = []; for (let i = 0; i < 40; i++) on.push(0.2 + i * 60 / bpm);
            assert.ok(Math.abs(KC.estimateBpm(on).bpm - bpm) <= 1, bpm + ' BPM erkannt');
        }
        const half = []; for (let i = 0; i < 30; i++) half.push(i * 60 / 64);
        assert.strictEqual(KC.estimateBpm(half).bpm, 128, 'zu langsame Tempi werden verdoppelt');
        const E = []; for (let i = 0; i < 1300; i++) { const t = i * 0.023; E.push((t % (60 / 140)) < 0.05 ? 1 : 0.1 + (i % 7) * 0.005); }
        const C = require('../renderer/js/nexus-capcore');
        assert.ok(Math.abs(KC.estimateBpm(KC.onsetsFromEnergy(E, 0.023, C.BeatDetector)).bpm - 140) <= 1, 'mit dem Takt-Detektor der Musik-Visualisierung');
        assert.ok(Math.abs(KC.beatPhase([0.13, 0.63, 1.13, 1.63], 120) - 0.13) < 0.01);
        assert.strictEqual(KC.snapToBeat(1.23, 120, 0.13, 1), 1.1);
        assert.strictEqual(KC.snapToBeat(1.3, 120, 0.13, 2), 1.4, 'halbe Schläge');
        assert.deepStrictEqual(KC.beatGrid(120, 0, 2, 1), [0, 0.5, 1, 1.5, 2]);
        const s = []; for (let i = 0; i <= 300; i++) s.push([i / 10, Math.round(50 + 50 * Math.sin(i / 20))]);
        const p = simplify(s, 60);
        assert.ok(p.length <= 60 && p[0][0] === 0 && p[p.length - 1][0] === 30, 'Anfang und Ende bleiben');
        assert.deepStrictEqual(simplify([[0, 0], [1, 50], [2, 100]], 60), [[0, 0], [2, 100]], 'gerade Linie → 2 Punkte');
    });
};

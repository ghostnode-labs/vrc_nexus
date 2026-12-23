'use strict';
/* 9.3 – OSC-Szenen teilen (backend/oscshare.js): Schema-Prüfung, Angriffe, 18+-Sperre, Drosselung, Signatur, Vorschau == Senden.
 * Mock-VRChat = UDP-Empfänger; kein echtes Konto. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { openDatabase } = require('../backend/db');
const U = require('../backend/util');
const { oscDecode } = require('../backend/gamelog');
const S = require('../backend/oscshare');

const A = 'avtr_' + 'e'.repeat(8) + '-1111-2222-3333-444444444444';
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const wrap = (obj, sig = '') => 'NXSCENE1.' + b64u(JSON.stringify(obj)) + '.' + sig;
const base = o => Object.assign({ format: 'nexus-osc-scene', v: 1, kind: 'motion', name: 'Ohren', created: 1.8e12, adult: false,
    params: [{ n: 'Ears', t: 'bool' }, { n: 'Hue', t: 'float' }], steps: [[0, 0, true], [100, 1, 0.5], [400, 0, false]] }, o || {});

async function setup(params) {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'enc:' + s, decrypt: s => s.replace(/^enc:/, '') }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-oshare-')) } });
    const o = app.game.osc;
    o.stopListen();
    const vr = dgram.createSocket('udp4'), got = [];
    vr.on('message', m => { for (const [a, args] of oscDecode(m)) if (a.startsWith('/avatar/parameters/')) got.push([a.slice(19), args[0]]); });
    await new Promise(r => vr.bind(0, '127.0.0.1', r));
    o.configure('127.0.0.1', vr.address().port);
    app.params.list = () => ({ current: A, avatar: { id: A, name: 'Fuchs' }, live: true, params });
    o.avatarId = A;
    o.params = {};
    app.nsfwVisible = () => false;
    return { app, o, got, close: () => vr.close() };
}
const PARAMS = [{ name: 'Ears', type: 'bool', input: true, value: false }, { name: 'Hue', type: 'float', input: true, value: 0 }, { name: 'Outfit', type: 'int', input: true, value: 0 },
    { name: 'OGB/Enabled', type: 'bool', input: true, value: false }, { name: 'Viseme', type: 'int', input: true, value: 0, builtin: true }];
const until = async (f, ms = 3000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await U.sleep(10); assert.ok(f(), 'Zeitüberschreitung ' + f.toString().slice(0, 80)); };

module.exports = test => {
    test('9.3: Szenen teilen – Schema streng (Felder, Grenzen, Typen, Zeichensatz, Sortierung, Version)', () => {
        assert.ok(S.decode(wrap(base())).data.steps.length === 3);
        const rej = (o, re) => assert.throws(() => S.decode(typeof o === 'string' ? o : wrap(o)), re, JSON.stringify(o).slice(0, 120));
        rej('', /leer/); rej('hallo', /kein VRC-Nexus-Szenen-Text/); rej('NXSCENE1.%%%%.', /kein VRC-Nexus/);
        rej('NXSCENE1.' + b64u('{kaputt') + '.', /kein gültiges JSON/);
        rej('NXSCENE1.' + 'A'.repeat(S.LIM.text) + '.', /zu groß/);
        rej(base({ extra: 1 }), /unbekanntes Feld/);
        rej(base({ params: [{ n: 'Ears', t: 'bool', x: 1 }, { n: 'Hue', t: 'float' }] }), /unbekanntes Feld/);
        rej(base({ format: 'x' }), /kein VRC-Nexus-Szenenformat/);
        rej(base({ v: 2 }), /neueren VRC-Nexus-Version/); rej(base({ v: 0 }), /Formatversion/); rej(base({ v: '1' }), /Formatversion/);
        rej(base({ kind: 'script' }), /unbekannte Art/);
        rej(base({ name: '' }), /Name fehlt/); rej(base({ name: 'x'.repeat(41) }), /zu lang/); rej(base({ name: 'a\u202eb' }), /Steuerzeichen/); rej(base({ name: 'a\nb' }), /Steuerzeichen/);
        rej(base({ note: 5 }), /Text sein/);
        rej(base({ created: 'gestern' }), /Datum/);
        rej(base({ adult: 'nein' }), /18\+-Kennzeichnung/);
        rej(base({ params: [] }), /keine Parameter/);
        rej(base({ params: Array.from({ length: 129 }, (_, i) => ({ n: 'P' + i, t: 'bool' })) }), /zu viele Parameter/);
        rej(base({ params: [{ n: 'Ears', t: 'bool' }, { n: 'Ears', t: 'float' }] }), /doppelt/);
        rej(base({ params: [{ n: 'Ears', t: 'bool' }, { n: 'Hue', t: 'string' }] }), /unbekannter Typ/);
        rej(base({ params: [{ n: 'Ears', t: 'bool' }, { n: 'Viseme', t: 'int' }] }), /VRChat-eigener/);
        for (const n of ['__proto__', 'constructor', 'a/__proto__', '../x\\y', '<img src=x>', 'a"b', 'x'.repeat(65), 'Ä', '']) rej(base({ params: [{ n: 'Ears', t: 'bool' }, { n, t: 'float' }] }), /ungültiger Name/);
        rej(base({ steps: [] }), /keine Schritte/);
        rej(base({ steps: Array.from({ length: 2001 }, (_, i) => [i, 0, i % 2 === 0]).concat([[2001, 1, 0]]) }), /zu viele Schritte/);
        rej(base({ steps: [[0, 0, true], [100, 1, 0.5], [50, 0, false]] }), /nicht nach Zeit sortiert/);
        rej(base({ steps: [[0, 0, true], [300001, 1, 0.5]] }), /Zeit außerhalb/);
        rej(base({ steps: [[-1, 0, true], [0, 1, 0.5]] }), /Zeit außerhalb/);
        rej(base({ steps: [[0.5, 0, true], [1, 1, 0.5]] }), /Zeit außerhalb/);
        rej(base({ steps: [[0, 0, true], [1, 2, 0.5]] }), /unbekannter Parameter/);
        rej(base({ steps: [[0, 0, true], [1, '1', 0.5]] }), /unbekannter Parameter/);
        rej(base({ steps: [[0, 0, true], [1, 1, 1e308]] }), /Wert passt nicht/);
        rej(base({ steps: [[0, 0, true], [1, 1, 1.0001]] }), /Wert passt nicht/);
        rej(base({ steps: [[0, 0, 1], [1, 1, 0.5]] }), /Wert passt nicht/);
        rej(base({ steps: [[0, 0, true], [1, 1, null]] }), /Wert passt nicht/);
        rej(base({ params: [{ n: 'Ears', t: 'bool' }, { n: 'Outfit', t: 'int' }], steps: [[0, 0, true], [1, 1, 256]] }), /Wert passt nicht/);
        rej(base({ params: [{ n: 'Ears', t: 'bool' }, { n: 'Outfit', t: 'int' }], steps: [[0, 0, true], [1, 1, 2.5]] }), /Wert passt nicht/);
        rej(base({ steps: [[0, 0, true], [1, 1, 0.5, 'x']] }), /falsche Format/);
        rej(base({ steps: [[0, 0, true]] }), /nicht benutzte Parameter/);
        rej(base({ kind: 'scene' }), /Zeit 0/);
        rej(base({ kind: 'scene', steps: [[0, 0, true], [0, 1, 0.5], [0, 0, false]] }), /doppelt/);
        rej(base({ signer: { name: 'X', key: 'abc' } }), /Signaturschlüssel/);
        rej(base({ signer: { name: 'X', key: Buffer.alloc(32).toString('base64') } }), /keine Signatur/);
        rej(base({ steps: { 0: [0, 0, true] } }), /keine Schritte/);
        rej(base({ params: { length: 1 } }), /keine Parameter/);
        // Prototyp-Verschmutzung: __proto__ als JSON-Schlüssel ist ein unbekanntes Feld und verändert nichts
        assert.throws(() => S.decode('NXSCENE1.' + b64u(JSON.stringify(base()).replace('{', '{"__proto__":{"polluted":1},')) + '.'), /unbekanntes Feld/);
        assert.throws(() => S.decode('NXSCENE1.' + b64u(JSON.stringify(base()).replace('"n":"Ears"', '"n":"Ears","constructor":{}')) + '.'), /unbekanntes Feld/);
        assert.strictEqual({}.polluted, undefined);
        // Zufalls-Mutationen: dürfen nie mit einem Programmfehler (statt UserError) enden
        let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
        const junk = [null, true, -1, 1e309, 'x', [], {}, '__proto__', 0.5, 999999, [0, 0, true]];
        for (let i = 0; i < 400; i++) {
            const o = JSON.parse(JSON.stringify(base()));
            const keys = ['format', 'v', 'kind', 'name', 'created', 'adult', 'params', 'steps'], k = keys[Math.floor(rnd() * keys.length)];
            if (k === 'params') o.params[Math.floor(rnd() * 2)][rnd() < 0.5 ? 'n' : 't'] = junk[Math.floor(rnd() * junk.length)];
            else if (k === 'steps') o.steps[Math.floor(rnd() * 3)][Math.floor(rnd() * 3)] = junk[Math.floor(rnd() * junk.length)];
            else o[k] = junk[Math.floor(rnd() * junk.length)];
            try { S.decode(wrap(o)); } catch (e) { assert.ok(e instanceof U.UserError, 'kein UserError: ' + e.stack); }
        }
    });

    test('9.3: Szenen teilen – Signatur prüfen, Manipulation erkennen, Absender einordnen', async () => {
        const t = await setup(PARAMS);
        try {
            const { app } = t, sh = app.oscshare;
            app.osctools.store('osc_scenes', [{ id: 's1', name: 'Party <b>Outfit</b>', avatar: A, params: { Ears: { type: 'bool', value: true }, Hue: { type: 'float', value: 0.25 }, 'OGB/Enabled': { type: 'bool', value: true }, Viseme: { type: 'int', value: 3 } }, at: 1 }]);
            const ex = await app.post({ act: 'oshare_export', src: 'scene', id: 's1' }, {});
            assert.ok(ex.signed && /^NXSCENE1\./.test(ex.text) && /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/.test(ex.fp));
            assert.strictEqual(ex.params, 2, '18+ und VRChat-eigene nie geteilt');
            assert.ok(/\.nxscene$/.test(ex.file) && !/[<>]/.test(ex.file));
            // Schlüssel liegt verschlüsselt in den Einstellungen, nie im Klartext
            const stored = app.db.setting('oscshare_key', '');
            assert.ok(stored.startsWith('enc:'));
            const d = S.decode(ex.text);
            assert.strictEqual(d.signed, true); assert.strictEqual(d.data.name, 'Party <b>Outfit</b>');   // HTML bleibt reiner Text (die Oberfläche maskiert)
            assert.ok(!JSON.stringify(d.data).includes('OGB') && !JSON.stringify(d.data).includes('Viseme'));
            assert.strictEqual(sh.trustOf(d).state, 'own');
            // Manipulation: Wert, Name, Absender → abgelehnt
            const [, body, sig] = ex.text.split('.');
            const raw = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
            const mut = f => { const c = JSON.parse(JSON.stringify(raw)); f(c); return wrap(c, sig); };
            assert.throws(() => S.decode(mut(c => { c.steps[0][2] = !c.steps[0][2]; })), /Signatur stimmt nicht/);
            assert.throws(() => S.decode(mut(c => { c.name = 'Anders'; })), /Signatur stimmt nicht/);
            assert.throws(() => S.decode(mut(c => { c.signer.name = 'GhostNode'; })), /Signatur stimmt nicht/);
            const other = crypto.generateKeyPairSync('ed25519');
            assert.throws(() => S.decode(mut(c => { c.signer.key = Buffer.from(other.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)).toString('base64'); })), /Signatur stimmt nicht/);
            assert.throws(() => S.decode(ex.text.slice(0, -2) + (ex.text.endsWith('AA') ? 'BB' : 'AA')), /Signatur stimmt nicht/);
            assert.throws(() => S.decode(wrap(raw, sig.slice(0, 20))), /Signatur stimmt nicht/);
            // Unsigniert: erlaubt, aber als unsigniert erkannt; Signatur entfernt aber Absender drin → abgelehnt
            assert.throws(() => S.decode(wrap(raw)), /keine Signatur/);
            const un = await app.post({ act: 'oshare_export', src: 'scene', id: 's1', sign: '0' }, {});
            assert.ok(!un.signed && un.text.endsWith('.'));
            assert.strictEqual(sh.trustOf(S.decode(un.text)).state, 'unsigned');
            // fremder Absender: neu → vertrauen → bekannt; gleicher Name mit anderem Schlüssel → Warnung
            const mk = (name) => { const k = crypto.generateKeyPairSync('ed25519'); const priv = Buffer.from(k.privateKey.export({ type: 'pkcs8', format: 'der' })).toString('base64');
                const data = base({ signer: { name, key: Buffer.from(k.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)).toString('base64') } }); return S.encode(data, priv); };
            const fx = mk('Fuchs');
            let v = await app.post({ act: 'oshare_import', data: fx }, {});
            assert.strictEqual(v.trust.state, 'new');
            v = await app.post({ act: 'oshare_trust', token: v.token }, {});
            assert.strictEqual(v.trust.state, 'known');
            v = await app.post({ act: 'oshare_import', data: mk('fuchs') }, {});
            assert.strictEqual(v.trust.state, 'impostor');
        } finally { t.close(); }
    });

    test('9.3: Szenen teilen – 18+ nur mit Kennzeichnung UND Freigabe, gesperrt im Privat-Modus/nach Panik, nie in der Liste', async () => {
        const t = await setup(PARAMS);
        try {
            const { app } = t, sh = app.oscshare;
            app.osctools.store('osc_scenes', [{ id: 's1', name: 'Nacht', avatar: A, params: { Ears: { type: 'bool', value: true }, 'OGB/Enabled': { type: 'bool', value: true } }, at: 1 }]);
            await assert.rejects(app.post({ act: 'oshare_export', src: 'scene', id: 's1', adult: '1' }, {}), /18\+-Freigabe/);
            let ex = await app.post({ act: 'oshare_export', src: 'scene', id: 's1' }, {});
            assert.ok(!ex.adult && ex.params === 1);
            app.nsfwVisible = () => true;
            ex = await app.post({ act: 'oshare_export', src: 'scene', id: 's1', adult: '1' }, {});
            assert.ok(ex.adult && ex.params === 2 && /\.18\.nxscene$/.test(ex.file));
            // 18+-Parameter ohne Kennzeichnung → abgelehnt (auch mit Freigabe)
            assert.throws(() => S.decode(wrap(base({ params: [{ n: 'Ears', t: 'bool' }, { n: 'OGB/Enabled', t: 'bool' }] }))), /nicht als 18\+ gekennzeichnet/);
            let v = await app.post({ act: 'oshare_import', data: ex.text }, {});
            assert.ok(v.adult && v.token);
            await app.post({ act: 'oshare_keep', token: v.token }, {});
            assert.strictEqual((await app.post({ act: 'oshare_status' }, {})).library.length, 1);
            // ohne Freigabe: Import gesperrt, ohne Inhalt; Sammlung zeigt nicht einmal den Namen
            app.nsfwVisible = () => false;
            await assert.rejects(app.post({ act: 'oshare_import', data: ex.text }, {}), e => /18\+/.test(e.message) && !/Nacht|OGB/.test(e.message));
            let st = await app.post({ act: 'oshare_status' }, {});
            assert.strictEqual(st.library.length, 0); assert.ok(!JSON.stringify(st.library).includes('Nacht') && !st.playing);
            const id = sh.libraryRaw()[0].id;
            await assert.rejects(app.post({ act: 'oshare_preview', id }, {}), /18\+/);
            await assert.rejects(app.post({ act: 'oshare_apply', id }, {}), /18\+/);
            // Freigabe da, aber Panik aktiv → gesperrt
            app.nsfwVisible = () => true;
            app.nsfw.panicAt = Date.now();
            await assert.rejects(app.post({ act: 'oshare_import', data: ex.text }, {}), /18\+/);
            assert.strictEqual((await app.post({ act: 'oshare_status' }, {})).library.length, 0);
            app.nsfw.panicAt = 0;
            assert.strictEqual((await app.post({ act: 'oshare_status' }, {})).library.length, 1);
            // offene 18+-Vorschau verfällt mit der Panik
            v = await app.post({ act: 'oshare_import', data: ex.text }, {});
            sh.stop('panic');
            await assert.rejects(app.post({ act: 'oshare_apply', token: v.token }, {}), /abgelaufen/);
        } finally { t.close(); }
    });

    test('9.3: Szenen teilen – Plan gedrosselt, fehlende/andere Typen übersprungen, Vorschau == gesendete Folge, Start-Sperre, Panik stoppt', async () => {
        // reiner Plan
        const data = S.validate(base({ params: [{ n: 'Ears', t: 'bool' }, { n: 'Hue', t: 'float' }, { n: 'Gone', t: 'int' }, { n: 'Outfit', t: 'float' }],
            steps: [[0, 0, true], [0, 1, 0], [0, 2, 3], [0, 3, 0.5], [10, 1, 0.1], [20, 1, 0.2], [30, 1, 0.3], [200, 0, false]] }));
        const av = new Map([['Ears', 'bool'], ['Hue', 'float'], ['Outfit', 'int']]);
        const p = S.plan(data, av);
        assert.deepStrictEqual(p.missing, ['Gone']); assert.deepStrictEqual(p.mismatch.map(m => m.name), ['Outfit']);
        assert.deepStrictEqual(p.steps.map(s => [s.at, s.name, s.value]), [[0, 'Ears', true], [5, 'Hue', 0], [55, 'Hue', 0.3], [200, 'Ears', false]]);
        assert.strictEqual(p.dropped, 2);
        for (let i = 1; i < p.steps.length; i++) assert.ok(p.steps[i].at - p.steps[i - 1].at >= S.GAP_ALL);
        // Last: viele Werte auf einmal → zeitlich gestaffelt, je Parameter ≥ 50 ms, letzter Wert bleibt
        const big = S.validate(base({ params: [{ n: 'Hue', t: 'float' }], steps: Array.from({ length: 300 }, (_, i) => [i, 0, Math.round(i / 3) / 100]) }));
        const pb = S.plan(big, av);
        const ats = pb.steps.map(s => s.at);
        assert.ok(ats.every((a, i) => !i || a - ats[i - 1] >= S.GAP_PARAM));
        assert.strictEqual(pb.steps[pb.steps.length - 1].value, big.steps[299][2]);

        const t = await setup(PARAMS);
        try {
            const { app, got } = t, sh = app.oscshare;
            let clock = 1e12; sh.now = () => clock;
            const txt = S.encode(S.validate(base({ name: 'Wackeln', params: [{ n: 'Ears', t: 'bool' }, { n: 'Hue', t: 'float' }, { n: 'Fehlt', t: 'bool' }],
                steps: [[0, 0, true], [0, 1, 0.5], [0, 2, true], [60, 0, false], [61, 1, 0.75], [120, 0, true], [180, 1, -0.25]] })));
            const v = await app.post({ act: 'oshare_import', data: txt }, {});
            assert.deepStrictEqual(v.missing, ['Fehlt']);
            assert.strictEqual(v.trust.state, 'unsigned');
            const r = await app.post({ act: 'oshare_apply', token: v.token }, {});
            assert.deepStrictEqual(r.plan, v.plan, 'Anwenden nutzt genau den Plan der Vorschau');
            await until(() => got.length >= v.plan.length && !sh.playing);
            await U.sleep(30);
            assert.deepStrictEqual(got, v.plan.map(s => [s.name, s.value]), 'gesendet == Vorschau');
            assert.ok(!got.some(g => g[0] === 'Fehlt'));
            // Start-Sperre: zu schnell und zu oft
            await assert.rejects(app.post({ act: 'oshare_apply', token: v.token }, {}), /kurz warten/);
            for (let i = 0; i < 5; i++) { clock += 2500; await app.post({ act: 'oshare_apply', token: v.token }, {}); }
            clock += 2500;
            await assert.rejects(app.post({ act: 'oshare_apply', token: v.token }, {}), /pro Minute/);
            clock += 61000;
            sh.stop('user');
            // Panik stoppt eine laufende Wiedergabe sofort
            const long = S.encode(S.validate(base({ name: 'Lang', params: [{ n: 'Ears', t: 'bool' }], steps: Array.from({ length: 50 }, (_, i) => [i * 100, 0, i % 2 === 0]) })));
            const lv = await app.post({ act: 'oshare_import', data: long }, {});
            await app.post({ act: 'oshare_keep', token: lv.token }, {});
            const id = sh.libraryRaw()[0].id;
            got.length = 0;
            await app.post({ act: 'oshare_apply', id }, {});
            await until(() => got.length >= 2);
            await app.nsfw.panic().catch(() => {});
            assert.strictEqual(sh.playing, null);
            assert.strictEqual(sh.lastRun.by, 'panic');
            const n = got.length; await U.sleep(250);
            assert.ok(got.length <= n + 1 && got.length < 10, 'nach der Panik kommt nichts mehr');
            // ohne Avatar: nichts gesendet
            app.params.list = () => ({ current: '', avatar: null, live: false, params: [] });
            t.o.params = {};
            clock += 5000;
            await assert.rejects(app.post({ act: 'oshare_apply', id }, {}), /Kein Avatar erkannt|passt zum getragenen Avatar/);
            // Sammlung: löschen, Doppelte, kaputte Einträge erscheinen nicht
            sh.db.setSetting('osc_shared', JSON.stringify(sh.libraryRaw().concat([{ id: 'shbad', text: 'NXSCENE1.' + b64u('{"x":1}') + '.', at: 1 }, { id: 5 }, '__proto__'])));
            assert.strictEqual((await app.post({ act: 'oshare_status' }, {})).library.length, 1);
            const lv2 = await app.post({ act: 'oshare_import', data: long }, {});
            await assert.rejects(app.post({ act: 'oshare_keep', token: lv2.token }, {}), /schon in deiner Sammlung/);
            await app.post({ act: 'oshare_del', id }, {});
            assert.strictEqual((await app.post({ act: 'oshare_status' }, {})).library.length, 0);
        } finally { t.close(); }
    });

    test('9.3: Szenen teilen – Aufnahme exportieren (ausgedünnt, nur deklarativ) und wieder importieren', async () => {
        const t = await setup(PARAMS);
        try {
            const { app } = t;
            const ev = [[0, 'Ears', false], [0, 'Viseme', 4], [0, 'OGB/Enabled', true]];
            for (let i = 1; i <= 100; i++) ev.push([i * 10, 'Hue', Math.min(1, i / 100)]);
            ev.push([1200, 'Ears', true], [1300, 'Ears', true], [1400, 'Outfit', 3], [1500, 'Bad<Name>', 1]);
            app.osctools.store('osc_recs', [{ id: 'r1', name: 'Show', dur: 1.5, events: ev, at: 1 }]);
            const ex = await app.post({ act: 'oshare_export', src: 'rec', id: 'r1', note: 'Für\u202e Fuchs-\u200bAvatare', name: 'S\u0007h\u202eo\u2066w' }, {});
            const d = S.decode(ex.text).data;
            assert.strictEqual(d.kind, 'motion'); assert.strictEqual(d.note, 'Für Fuchs- Avatare'); assert.strictEqual(d.name, 'S h o w', 'Steuerzeichen beim Export entfernt');
            assert.deepStrictEqual(d.params.map(p => p.n).sort(), ['Ears', 'Hue', 'Outfit']);
            const keys = new Set(Object.keys(d)); ['format', 'v', 'kind', 'name', 'created', 'adult', 'params', 'steps', 'note', 'signer'].forEach(k => keys.delete(k));
            assert.strictEqual(keys.size, 0, 'nur bekannte, deklarative Felder');
            const hue = d.steps.filter(s => d.params[s[1]].n === 'Hue').map(s => s[0]);
            assert.ok(hue.every((a, i) => !i || a - hue[i - 1] >= S.GAP_PARAM), 'je Parameter ausgedünnt');
            assert.strictEqual(d.steps.filter(s => d.params[s[1]].n === 'Ears').length, 2, 'unveränderte Werte weggelassen');
            assert.strictEqual(d.params.find(p => p.n === 'Outfit').t, 'int');
            const v = await app.post({ act: 'oshare_import', data: '\n  ' + ex.text + '\n' }, {});
            assert.strictEqual(v.trust.state, 'own'); assert.ok(v.plan.length > 3 && v.dur >= 1400);
            await assert.rejects(app.post({ act: 'oshare_export', src: 'rec', id: 'nope' }, {}), /nicht gefunden/);
            await assert.rejects(app.post({ act: 'oshare_nope' }, {}), /Unbekannte Aktion/);
        } finally { t.close(); }
    });
    // ---------- 9.3: Marktplatz-Anbindung (fetch gemockt) ----------
    const mkSrv = () => {
        const g = crypto.generateKeyPairSync('ed25519');
        return { priv: g.privateKey, pub: Buffer.from(g.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)).toString('base64') };
    };
    const catalogue = (srv, scenes, badSig) => {
        const index = JSON.stringify({ format: 1, kind: 'scenes', generated: 1.8e9, scenes });
        const sig = crypto.sign(null, Buffer.from(badSig ? index + ' ' : index, 'utf8'), srv.priv).toString('base64');
        return { index, sig, key: srv.pub };
    };
    const res = (body, o) => { const buf = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)); const h = Object.assign({}, (o && o.headers) || {}); return { ok: !o || o.status === undefined || o.status < 400, status: (o && o.status) || 200, url: 'https://x.test/', headers: { get: k => h[k] || h[k.toLowerCase()] || null }, arrayBuffer: async () => buf, text: async () => buf.toString('utf8'), json: async () => JSON.parse(buf.toString('utf8')) }; };
    const sha = t => crypto.createHash('sha256').update(t).digest('hex');
    const entry = (id, text, extra) => Object.assign({ id, name: 'Tanz ' + id, note: '', kind: 'motion', category: 'motion', tags: ['fuchs'], sender: { name: 'Fuchs', key: '', fp: '' }, params: 2, steps: 3, dur: 400, size: Buffer.byteLength(text), sha256: sha(text), rev: 1, updated: 1, downloads: 0, rating: 0, votes: 0 }, extra || {});

    test('9.3: Szenen-Marktplatz – Katalog: Signatur, Schlüssel-Pinning, Suche, 18+ nie gelistet', async () => {
        const t = await setup(PARAMS);
        try {
            const { app } = t, sh = app.oscshare, srv = mkSrv();
            const text = S.encode(base(), null);
            let resp = catalogue(srv, [entry('tanz-eins', text), entry('mein-nsfw', text, { name: 'OGB/Show' }), entry('flag-adult', text, { adult: true }), entry('../bad', text)]);
            sh.fetch = async u => { assert.ok(/market\.php\?api=scenes$/.test(u), u); return res(resp); };
            const c = await app.post({ act: 'oshare_market' }, {});
            assert.deepStrictEqual(c.items.map(e => e.id), ['tanz-eins'], '18+ und ungültige IDs nie gelistet');
            assert.ok(app.db.setting('market_key', '') === srv.pub, 'Schlüssel gemerkt');
            assert.strictEqual((await app.post({ act: 'oshare_market', q: 'FUCHS' }, {})).items.length, 1);
            assert.strictEqual((await app.post({ act: 'oshare_market', q: 'zzz' }, {})).items.length, 0);
            // schlechte Signatur
            sh.cat = null; resp = catalogue(srv, [entry('tanz-eins', text)], true);
            await assert.rejects(app.post({ act: 'oshare_market' }, {}), /Signatur ungültig/);
            // fremder Schlüssel (gepinnt)
            sh.cat = null; resp = catalogue(mkSrv(), [entry('tanz-eins', text)]);
            await assert.rejects(app.post({ act: 'oshare_market' }, {}), /Signaturschlüssel hat sich geändert/);
            // Server-Fehlerseite (kein JSON) → verständliche Meldung
            sh.cat = null; sh.fetch = async () => res('<html>oops</html>', { status: 502 });
            await assert.rejects(app.post({ act: 'oshare_market' }, {}), /Serverfehler auf der Webseite/);
            // offline
            sh.fetch = async () => { throw new Error('ENOTFOUND'); };
            await assert.rejects(app.post({ act: 'oshare_market' }, {}), /nicht erreichbar/);
        } finally { t.close(); }
    });

    test('9.3: Szenen-Marktplatz – Vorschau: gleicher Import, Prüfsumme (Katalog + Header), nichts wird angewendet', async () => {
        const t = await setup(PARAMS);
        try {
            const { app, got } = t, sh = app.oscshare, srv = mkSrv();
            const text = S.encode(base(), null) + '\n';
            const good = entry('tanz-eins', text);
            let body = text, hdr = { 'X-Content-SHA256': sha(text) };
            sh.fetch = async u => /api=scenes/.test(u) ? res(catalogue(srv, [good])) : (assert.ok(/market\.php\?scene=tanz-eins$/.test(u), u), res(body, { headers: hdr }));
            const v = await app.post({ act: 'oshare_market_preview', id: 'tanz-eins' }, {});
            assert.ok(v.token && v.plan.length > 0 && v.trust.state === 'unsigned', 'läuft durch den normalen Import (unsigniert → Warnung)');
            assert.strictEqual(got.length, 0, 'nichts gesendet');
            assert.ok(sh.pending.has(v.token));
            // Prüfsumme im Katalog passt nicht
            body = text.replace('NXSCENE1.', 'NXSCENE1.A'); hdr = {};
            await assert.rejects(app.post({ act: 'oshare_market_preview', id: 'tanz-eins' }, {}), /Prüfsumme stimmt nicht mit dem Katalog/);
            // Header passt nicht (Katalog ohne Summe)
            sh.cat = null; sh.fetch = async u => /api=scenes/.test(u) ? res(catalogue(srv, [Object.assign({}, good, { sha256: '' })])) : res(text, { headers: { 'X-Content-SHA256': 'ab'.repeat(32) } });
            await assert.rejects(app.post({ act: 'oshare_market_preview', id: 'tanz-eins' }, {}), /Prüfsumme der Antwort/);
            // gültige Summe, aber ungültiger Inhalt → Import-Prüfung greift
            const junk = 'NXSCENE1.' + b64u('{"x":1}') + '.';
            sh.cat = null; sh.fetch = async u => /api=scenes/.test(u) ? res(catalogue(srv, [entry('tanz-eins', junk)])) : res(junk);
            await assert.rejects(app.post({ act: 'oshare_market_preview', id: 'tanz-eins' }, {}), /Szenen-Datei abgelehnt/);
            // 18+-Szene im Katalog-Download ohne Freigabe: gesperrt
            const adult = S.encode(base({ adult: true, params: [{ n: 'OGB/Enabled', t: 'bool' }], steps: [[0, 0, true]], kind: 'scene' }), null);
            sh.cat = null; sh.fetch = async u => /api=scenes/.test(u) ? res(catalogue(srv, [entry('tanz-eins', adult)])) : res(adult);
            await assert.rejects(app.post({ act: 'oshare_market_preview', id: 'tanz-eins' }, {}), /18\+-Freigabe/);
            await assert.rejects(app.post({ act: 'oshare_market_preview', id: 'gibts-nicht' }, {}), /nicht im Marktplatz/);
        } finally { t.close(); }
    });

    test('9.3: Szenen-Marktplatz – Veröffentlichen: nur eigene signierte, nie 18+, Verbindung, Drossel', async () => {
        const t = await setup(PARAMS);
        try {
            const { app } = t, sh = app.oscshare;
            app.osctools.store('osc_scenes', [{ id: 's1', name: 'Fuchs', params: { Ears: { type: 'bool', value: true }, Hue: { type: 'float', value: 0.5 } } }, { id: 's2', name: 'Adult', params: { 'OGB/Enabled': { type: 'bool', value: true } } }]);
            // nicht verbunden
            await assert.rejects(app.post({ act: 'oshare_publish', src: 'scene', id: 's1' }, {}), /Nicht mit dem Dashboard verbunden/);
            const calls = [];
            app.link = { base: () => 'https://dash.test', token: () => 'gnx_' + 'a'.repeat(40), req: async (m, a, b) => { calls.push([m, a, b]); return { ok: true, id: 'fuchs', status: 'pending', sha256: 'x', url: 'https://dash.test/market.php?scene=fuchs', msg: 'Szene ist eingereicht und wartet auf Prüfung.' }; } };
            // 18+: lokal abgelehnt (Export filtert 🔞 → keine Parameter, nichts hochgeladen)
            await assert.rejects(app.post({ act: 'oshare_publish', src: 'scene', id: 's2' }, {}), /Keine teilbaren Parameter/);
            // 18+-Szene aus der Sammlung (wird mit adult-Flag importiert) → abgelehnt
            const adult = S.encode(base({ adult: true, kind: 'scene', params: [{ n: 'OGB/Enabled', t: 'bool' }], steps: [[0, 0, true]] }), null);
            app.db.setSetting('osc_shared', JSON.stringify([{ id: 'sha', text: adult, at: 1 }, { id: 'shu', text: S.encode(base(), null), at: 1 }]));
            await assert.rejects(app.post({ act: 'oshare_publish', id: 'sha' }, {}), /nie im Marktplatz/);
            await assert.rejects(app.post({ act: 'oshare_publish', id: 'shu' }, {}), /Nur signierte/);
            assert.strictEqual(calls.length, 0, 'nichts hochgeladen');
            // fremd signiert → abgelehnt
            const g = crypto.generateKeyPairSync('ed25519');
            const foreign = S.encode(base({ signer: { name: 'Fremd', key: Buffer.from(g.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)).toString('base64') } }), Buffer.from(g.privateKey.export({ type: 'pkcs8', format: 'der' })).toString('base64'));
            app.db.setSetting('osc_shared', JSON.stringify([{ id: 'shf', text: foreign, at: 1 }]));
            await assert.rejects(app.post({ act: 'oshare_publish', id: 'shf' }, {}), /eigenen Schlüssel/);
            // ok
            const r = await app.post({ act: 'oshare_publish', src: 'scene', id: 's1', category: 'emote', tags: 'Fuchs, Tanz' }, {});
            assert.strictEqual(r.status, 'pending'); assert.strictEqual(r.id, 'fuchs'); assert.ok(r.url.startsWith('https://'));
            assert.strictEqual(calls.length, 1);
            const [m, a, b] = calls[0];
            assert.strictEqual(m, 'POST'); assert.strictEqual(a, 'scene_submit');
            assert.strictEqual(b.category, 'emote'); assert.deepStrictEqual(b.tags, ['Fuchs', 'Tanz']);
            const d = S.decode(b.text); assert.ok(d.signed && !d.data.adult);
            // Doppelklick: gedrosselt
            await assert.rejects(app.post({ act: 'oshare_publish', src: 'scene', id: 's1' }, {}), /kurz warten/);
            // Serverfehler werden durchgereicht, danach wieder frei
            sh.pubAt = 0; app.link.req = async () => { throw new U.UserError('Szene ist zu groß.'); };
            await assert.rejects(app.post({ act: 'oshare_publish', src: 'scene', id: 's1' }, {}), /zu groß/);
            assert.strictEqual(sh.pubBusy, false);
        } finally { t.close(); }
    });
};

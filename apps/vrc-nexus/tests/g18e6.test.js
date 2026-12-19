'use strict';
/* Ghost18 E6 – neues Kink-Format (Umwandlung, Migration, Abgleich) und signierte Fernsteuerung von der Webseite (Signatur, Wiederholung, Grenzen,
   Panik/Stopp/Safeword-Vorrang). Nur Attrappen, keine echten Konten. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');

const ME = 'usr_' + 'e6'.repeat(4) + '-1111-2222-3333-444444444444';
async function mkApp() {
    const { NexusApp } = require('../backend/app');
    const db = await openDatabase(null);
    const app = new NexusApp({ db, crypt: { encrypt: s => 'ENC:' + s, decrypt: s => String(s).replace(/^ENC:/, '') }, noTimers: true, host: { userData: fs.mkdtempSync(path.join(os.tmpdir(), 'nx-g18e6-')) } });
    app.game.osc.stopListen();
    app.vrc.account = () => ({ vrc_id: ME, me: {}, display_name: 'Test' });
    return app;
}
function grant18(app, on = true) {
    app.account.store({ token: 'a'.repeat(64), at: Date.now(), account: { vrc_id: ME, name: 'Test', verified18: true, age_status: '18+', age_until: Math.floor(Date.now() / 1000) + 86400, nsfw_on: on } });
    app.nsfwhub.consent(Object.keys(require('../backend/nsfwhub').FEATS), true);
    app.nsfw.accessMemo = null;
}
/** Schlüsselpaar wie im Browser (ECDSA P-256), öffentlicher Schlüssel als Base64url der 65 Byte */
function keyPair() {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const j = publicKey.export({ format: 'jwk' });
    const raw = Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]);
    return { priv: privateKey, pub: raw.toString('base64url') };
}
/** signierter Befehl wie Signer.sign im Browser */
function signer(G, priv, gid) {
    let last = 0;
    return (c, a, over = {}) => {
        const t = over.ts !== undefined ? over.ts : Date.now();
        const m = { v: 'g18r1', g: gid, ts: t, n: over.n !== undefined ? over.n : Math.max(last + 1, t), c, a: over.raw ? a : G.args(c, a) };
        last = m.n;
        m.s = crypto.sign('sha256', Buffer.from(G.base(m), 'utf8'), { key: priv, dsaEncoding: 'ieee-p1363' }).toString('base64url');
        return m;
    };
}
/** Spielzeug-Attrappe (verbunden, ein Gerät) */
function fakeToys() {
    const t = { ws: {}, devices: new Map([[0, {}]]), pat: null, calls: [],
        set: async (d, lv) => { t.calls.push(['set', d, lv]); }, stopAll: async () => { t.calls.push(['stopAll']); t.pat = null; },
        patternFn: id => (['welle', 'puls'].includes(id) ? () => 0.5 : null), startPattern: x => { t.calls.push(['pattern', x]); t.pat = { id: x.id }; return t.pat; } };
    return t;
}

module.exports = test => {
    test('Ghost18 E6: Kink-Format – alt ↔ neu, Positivliste, Sperrwörter, ausgeblendet statt gelöscht, Abgleich', () => {
        const K = require('../backend/g18kink');
        // alt → neu (wie g18k_from_legacy der Webseite)
        assert.deepStrictEqual(K.fromLegacy([2, 2]), { l: 'liebe', r: 'beides' });
        assert.deepStrictEqual(K.fromLegacy([null, 1]), { l: 'mag', r: 'gebend' });
        assert.deepStrictEqual(K.fromLegacy([0, null]), { l: 'neugierig', r: 'nehmend' });
        assert.deepStrictEqual(K.fromLegacy([-1, 1]), { l: 'mag', r: 'gebend' }, 'höchste Stufe zählt, Rolle aus den Seiten ≥ 0');
        assert.deepStrictEqual(K.fromLegacy([-1, -1]), { l: 'nein', r: 'beides' });
        assert.strictEqual(K.fromLegacy([null, null]), null);
        assert.strictEqual(K.fromLegacy('x'), null);
        // neu → alt → neu bleibt gleich
        for (const l of Object.keys(K.LEVELS)) for (const r of K.ROLES) {
            const back = K.fromLegacy(K.toLegacy({ l, r }));
            assert.deepStrictEqual(back, { l, r: l === 'nein' ? 'beides' : r }, l + '/' + r);
        }
        // gemischte Eingabe: alt + neu, unbekannte/gesperrte Schlüssel ausgeblendet (nicht gelöscht), kaputte Werte fallen weg
        const c = K.clean({ feet: [2, 1], kissing: { l: 'mag', r: 'gebend', v: 'freunde' }, cnc: [2, 2], diapers: [1, 1], virgins: [1, 1], bondage: { l: 'quatsch' }, 'Bad Key': [1, 1], toys: { l: 'nein' } }, 'profil');
        assert.deepStrictEqual(c.items.feet, { l: 'liebe', r: 'beides', v: 'profil' });
        assert.deepStrictEqual(c.items.kissing, { l: 'mag', r: 'gebend', v: 'freunde' });
        assert.deepStrictEqual(c.items.toys, { l: 'nein', r: 'beides', v: 'profil' });
        assert.ok(!c.items.bondage && !c.items.cnc && !c.items.diapers && !c.items.virgins);
        assert.deepStrictEqual(Object.keys(c.hidden).sort(), ['cnc', 'diapers', 'virgins'], 'nicht in der Liste → ausgeblendet, Wert bleibt');
        assert.ok(!('Bad Key' in c.hidden));
        // Sperrwörter: auch verschleiert; Furry-Begriffe nicht
        for (const w of ['rape', 'R 4 P E', 'r\u200Bape', 'ageplay', 'Z00phil', 'Schulmädchen', 'teen']) assert.ok(K.denied(w), w);
        for (const w of ['Fursona', 'Anthro', 'Furry', 'Puppy Gear', 'Leather']) assert.ok(!K.denied(w), w);
        assert.ok(!K.known('cnc') && !K.known('forced_nudity') && K.known('feet'));
        assert.ok(K.isPP('choking') && !K.isPP('feet'));
        assert.ok(!K.catalog(false).some(x => x[2] === '18pp') && K.catalog(true).some(x => x[0] === 'rough'));
        // Hochladen in den alten Steckbrief: nur „profil“ + ausgeblendete Altwerte unverändert
        const up = K.legacyUpload({ items: { feet: { l: 'liebe', r: 'gebend', v: 'profil' }, kissing: { l: 'mag', r: 'beides', v: 'privat' } }, hidden: { cnc: [2, 2] } });
        assert.deepStrictEqual(up, { feet: [null, 2], cnc: [2, 2] });
        // Abgleich: Rollen passen, harte Grenzen als Gegensatz, 18++ nur mit pp, nichts verlassen das Gerät
        const r = K.compare({ feet: { l: 'liebe', r: 'gebend' }, kissing: [1, 1], licking: { l: 'nein' }, choking: { l: 'mag', r: 'beides' }, tickling: { l: 'mag', r: 'gebend' } },
            { feet: [2, null], kissing: { l: 'mag', r: 'nehmend' }, licking: [1, 1], choking: [2, 2], tickling: { l: 'mag', r: 'gebend' } }, false);
        assert.deepStrictEqual(r.match.map(x => x[0]).sort(), ['feet', 'kissing']);
        assert.deepStrictEqual(r.conflict.map(x => [x[0], x[3]]), [['licking', 'ich']]);
        assert.ok(!r.match.some(x => x[0] === 'tickling'), 'gebend + gebend passt nicht');
        assert.ok(!r.match.concat(r.conflict).some(x => x[0] === 'choking'), '18++ ohne pp nicht');
        assert.strictEqual(K.compare({ choking: { l: 'mag' } }, { choking: [1, 1] }, true).match.length, 1);
    });

    test('Ghost18 E6: Kink-Speicher – Migration beim Start (alte Fassung bleibt), Übernahme aus dem Profil, Speichern ohne Datenverlust', async () => {
        const app = await mkApp();
        try {
            grant18(app);
            const { G18Kinks } = require('../backend/g18kink');
            // altes lokales Format → neu; vorherige Fassung bleibt als g18_kinks_v1
            const old = JSON.stringify({ kinks: { feet: [2, 2], diapers: [1, 1] } });
            app.db.setSetting('g18_kinks', old);
            const k = new G18Kinks(app);
            assert.strictEqual(app.db.setting('g18_kinks_v1', ''), 'ENC:' + old, 'alte Fassung als Kopie (verschlüsselt)');
            assert.ok(app.db.setting('g18_kinks', '').startsWith('ENC:'), 'neu verschlüsselt gespeichert');
            let o = k.load();
            assert.deepStrictEqual(o.items.feet, { l: 'liebe', r: 'beides', v: 'profil' });
            assert.deepStrictEqual(o.hidden.diapers, [1, 1]);
            new G18Kinks(app);   // zweiter Start: nichts mehr umzuwandeln, Kopie bleibt
            assert.strictEqual(app.db.setting('g18_kinks_v1', ''), 'ENC:' + old);
            // Übernahme aus dem Profil nur einmal, nie überschreiben
            o = k.seed({ kissing: [1, 1] });
            assert.ok(!o.items.kissing, 'schon übernommen → nichts mehr ergänzt');
            // Profil-Anzeige: eigenes aus dem lokalen Speicher, abgeglichen mit dem Steckbrief (dort maßgeblich für „profil“), fremdes umgewandelt
            o = k.load(); o.items.kissing = { l: 'mag', r: 'beides', v: 'privat' }; o.items.licking = { l: 'mag', r: 'beides', v: 'profil' }; k.save(o);
            const own = k.decorate({ own: true, nsfw_facts: { kinks: { feet: [null, 1], kissing: [2, 2], toys: [1, 1] } } });
            const k2 = own.nsfw_facts.kinks2;
            assert.ok(Array.isArray(own.nsfw_facts.k2cat));
            assert.deepStrictEqual(k2.feet, { l: 'mag', r: 'gebend', v: 'profil' }, 'auf anderem Gerät geändert → übernommen');
            assert.deepStrictEqual(k2.kissing, { l: 'mag', r: 'beides', v: 'privat' }, 'lokal privat bleibt unberührt');
            assert.deepStrictEqual(k2.toys, { l: 'mag', r: 'beides', v: 'profil' }, 'neu im Steckbrief → übernommen');
            assert.deepStrictEqual(k2.licking, { l: 'mag', r: 'beides', v: 'privat' }, 'im Steckbrief entfernt → lokal privat, nicht gelöscht');
            o = k.load(); delete o.items.kissing; delete o.items.licking; delete o.items.toys; o.items.feet = { l: 'liebe', r: 'beides', v: 'profil' }; k.save(o);
            const other = k.decorate({ own: false, nsfw_facts: { kinks: { feet: [null, 1], cnc: [2, 2], kissing: { l: 'liebe', r: 'nehmend' } } } });
            assert.deepStrictEqual(other.nsfw_facts.kinks2, { feet: { l: 'mag', r: 'gebend' }, kissing: { l: 'liebe', r: 'nehmend' } });
            // Speichern: 18++-Einträge ohne 18++ bleiben erhalten, an den Server nur „profil“ + Altwerte
            o = k.load(); o.items.choking = { l: 'mag', r: 'beides', v: 'profil' }; k.save(o);
            const res = k.saveOwn({ feet: { l: 'mag', r: 'gebend', v: 'profil' }, kissing: { l: 'liebe', r: 'beides', v: 'privat' }, spanking: { l: 'liebe', v: 'profil' } });
            assert.ok(res.store.items.choking, '18++ ohne 18++ nicht gelöscht');
            assert.ok(!res.store.items.spanking, '18++ ohne 18++ nicht neu angelegt');
            assert.deepStrictEqual(res.legacy, { feet: [null, 1], choking: [1, 1], diapers: [1, 1] });
            // Community: neues Format geht nie im Klartext an den Server, nur das alte (Attrappe fetch)
            const realFetch = global.fetch; let sent = null;
            global.fetch = async (u, opt) => { sent = JSON.parse(opt.body); return new Response(JSON.stringify({ ok: true, profile: { own: true, nsfw_facts: sent.nsfw_facts } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); };
            try {
                const d = await app.comm.action('comm_profile_save', { nsfw_facts: JSON.stringify({ visibility: '', kinks2: { feet: { l: 'liebe', r: 'nehmend', v: 'profil' }, kissing: { l: 'mag', v: 'match' } } }) });
                assert.ok(!('kinks2' in sent.nsfw_facts) && !('k2cat' in sent.nsfw_facts));
                assert.deepStrictEqual(sent.nsfw_facts.kinks.feet, [2, null]);
                assert.ok(!sent.nsfw_facts.kinks.kissing, '„nur Abgleich“ nicht in den Steckbrief');
                assert.deepStrictEqual(d.profile.nsfw_facts.kinks2.kissing, { l: 'mag', r: 'beides', v: 'match' }, 'lokal mit Sichtbarkeit');
            } finally { global.fetch = realFetch; }
            const cmp = await app.post({ act: 'g18k_compare', theirs: JSON.stringify({ feet: [2, 2], kissing: [-1, -1] }) });
            assert.deepStrictEqual(cmp.match.map(x => x[0]), ['feet']);
            assert.deepStrictEqual(cmp.conflict.map(x => x[0]), ['kissing']);
            // ohne Freigabe kein Abgleich
            grant18(app, false);
            await assert.rejects(app.post({ act: 'g18k_compare', theirs: '{}' }), /nicht freigegeben/);
        } finally { app.tools.stop(); if (app.g18remote) app.g18remote.stop(); }
    });

    test('Ghost18 E6: Fernsteuerung von der Webseite – Signatur, Ablauf, Wiederholung, fremder Schlüssel, Grenzen, Panik/Stopp/Safeword', async () => {
        const G = require('../backend/g18remote');
        const app = await mkApp();
        const R = app.g18remote;
        try {
            const A = keyPair(), X = keyPair();
            const GID = 'ab'.repeat(10), FROM = 'cd'.repeat(32);
            const grants = [{ id: GID, status: 'aktiv', ready: true, pub: A.pub, cap: 50, expires: 0, from: FROM, name: 'Partner' }];
            R.o.fetchGrants = async () => ({ mine: grants, rmax: 80 });
            const sign = signer(G, A.priv, GID), forge = signer(G, X.priv, GID);
            const t = fakeToys(); app.toys = t;

            // ohne Verified 18+ / Opt-in: nichts – auch nicht einschaltbar
            await assert.rejects(app.post({ act: 'g18r_cfg', recv_on: '1' }), /freigeschaltet/i);
            grant18(app);
            await R.refreshGrants();
            let r = await R.handle(sign('set', { lv: 0.5 }), FROM);
            assert.strictEqual(r.ok, false); assert.match(r.why, /Empfang ist aus/, 'Opt-in fehlt');
            // Einwilligung „Partner-Fernsteuerung“ zurückgezogen → nicht einschaltbar
            app.nsfwhub.consent('remote', false);
            await assert.rejects(app.post({ act: 'g18r_cfg', recv_on: '1' }), /einwilligen/i);
            app.nsfwhub.consent('remote', true);
            let st = await app.post({ act: 'g18r_cfg', recv_on: '1', rmax: '40', max_sec: '60' });
            assert.strictEqual(st.cfg.recv_on, true); assert.strictEqual(st.grants.length, 1); assert.strictEqual(st.web_max, 80);

            // gültig: Stärke gekappt auf min(Freigabe 50 %, eigene 40 %, Zentrale, Webseite 80 %)
            const capHub = app.nsfwhub.cap('remote');
            r = await R.handle(sign('set', { lv: 0.9 }), FROM);
            assert.strictEqual(r.ok, true);
            const last = t.calls.filter(c => c[0] === 'set').pop();
            assert.ok(Math.abs(last[2] - Math.min(0.5, 0.4, capHub, 0.8)) < 1e-9, 'gekappt: ' + last[2]);
            assert.ok(R.status().active && R.status().active.name === 'Partner');

            // ungültig: falsche Signatur, fremder Schlüssel, abgelaufen, Zukunft, Wiederholung, falscher Absender, unbekannte Freigabe, Werte außerhalb, unsigniert
            const before = t.calls.length;
            const m1 = sign('set', { lv: 0.2 }); m1.s = m1.s.slice(0, 10) + (m1.s[10] === 'A' ? 'B' : 'A') + m1.s.slice(11);
            assert.match((await R.handle(m1, FROM)).why, /Signatur falsch/);
            assert.match((await R.handle(forge('set', { lv: 0.2 }, { n: Date.now() + 10000000 }), FROM)).why, /Signatur falsch/, 'fremder Schlüssel (Zähler gültig, Signatur nicht)');
            assert.match((await R.handle(sign('set', { lv: 0.2 }, { ts: Date.now() - 20000 }), FROM)).why, /zu alt/);
            assert.match((await R.handle(sign('set', { lv: 0.2 }, { ts: Date.now() + 20000 }), FROM)).why, /zu alt|Uhrzeit/);
            const ok1 = sign('set', { lv: 0.3 });
            assert.strictEqual((await R.handle(ok1, FROM)).ok, true);
            assert.match((await R.handle(JSON.parse(JSON.stringify(ok1)), FROM)).why, /doppelt/, 'Wiederholung');
            assert.match((await R.handle(sign('set', { lv: 0.3 }), 'ef'.repeat(32))).why, /Absender/);
            assert.match((await R.handle(signer(G, A.priv, 'ff'.repeat(10))('set', { lv: 0.3 }), FROM)).why, /Keine gültige Freigabe/);
            assert.match((await R.handle(sign('set', { lv: 1.7 }, { raw: true }), FROM)).why, /außerhalb/);
            const uns = { v: 'g18r1', g: GID, ts: Date.now(), n: Date.now() + 10000000, c: 'set', a: { lv: 0.5 } };
            assert.match((await R.handle(uns, FROM)).why, /Signatur fehlt/);
            assert.match((await R.handle({ c: 'set', lv: 1 }, FROM)).why, /Format/);
            assert.strictEqual(t.calls.length, before + 1, 'nur der eine gültige Befehl wurde ausgeführt');
            // Protokoll ohne Inhalte (keine Stärke, keine Signatur, keine Kennung des Absenders)
            const logTxt = JSON.stringify(R.status().log);
            assert.ok(/verworfen/.test(logTxt) && !logTxt.includes(m1.s) && !logTxt.includes('0.2') && !logTxt.includes(FROM) && !logTxt.includes('lv'), logTxt);
            assert.ok(R.status().rejected >= 9);

            // Muster: Dauer auf eigene Grenze (60 s) gekappt, Stärke gekappt; unbekanntes Muster nicht
            r = await R.handle(sign('pattern', { id: 'welle', speed: 1, strength: 1, seconds: 600 }), FROM);
            assert.strictEqual(r.ok, true); assert.strictEqual(r.seconds, 60);
            const p = t.calls.filter(c => c[0] === 'pattern').pop()[1];
            assert.strictEqual(p.seconds, 60); assert.ok(p.strength <= 40, 'Muster-Stärke gekappt');
            assert.strictEqual((await R.handle(sign('pattern', { id: 'geheim' }), FROM)).ok, false);
            // ohne Dauer → eigene Höchstdauer (nie unbegrenzt)
            await R.handle(sign('pattern', { id: 'puls', seconds: 0 }), FROM);
            assert.strictEqual(t.calls.filter(c => c[0] === 'pattern').pop()[1].seconds, 60);
            // Prüfung E6: Stärke 0 (oder < 5 %) darf nie zur Standard-Stärke von startPattern (60 %) werden; Prozent nie aufgerundet
            const nPat = t.calls.filter(c => c[0] === 'pattern').length;
            r = await R.handle(sign('pattern', { id: 'welle', strength: 0 }), FROM);
            assert.strictEqual(t.calls.filter(c => c[0] === 'pattern').length, nPat, 'Stärke 0 startet kein Muster');
            r = await R.handle(sign('pattern', { id: 'welle', strength: 0.004 }), FROM);
            assert.strictEqual(t.calls.filter(c => c[0] === 'pattern').length, nPat, 'Stärke < 5 % startet kein Muster');
            r = await R.handle(sign('pattern', { id: 'welle', strength: 0.299 }), FROM);
            assert.strictEqual(t.calls.filter(c => c[0] === 'pattern').pop()[1].strength, 29, 'abgerundet');
            // Prüfung E6: kurz leere Liste (Netzfehler) oder Panik/Empfang aus → ein ≤ 10 s alter Befehl lässt sich danach nicht wiederholen
            const rep = sign('set', { lv: 0.1 });
            assert.strictEqual((await R.handle(rep, FROM)).ok, true);
            R.setGrants([]); R.setGrants(grants);
            assert.match((await R.handle(JSON.parse(JSON.stringify(rep)), FROM)).why, /doppelt/, 'Zähler bleibt über eine leere Liste');
            const V2 = new G.Verifier(), s2 = signer(G, A.priv, GID);   // eigener Prüfer: Zähler „last“ leer, nur Startzeit zählt
            V2.setGrants(grants);
            const rep2 = s2('set', { lv: 0.1 }, { n: Date.now() + 5 });
            V2.now = () => Date.now() + 10; V2.clear(); V2.now = () => Date.now(); V2.setGrants(grants);
            assert.match(V2.verify(rep2, FROM).why, /doppelt/, 'nach Vergessen nur neu signierte Befehle');

            // Stopp geht immer (auch unsigniert) und beendet die laufende Fernsteuerung
            t.calls.length = 0;
            r = await R.handle({ c: 'stop' }, 'irgendwer');
            assert.strictEqual(r.ok, true); assert.deepStrictEqual(t.calls, [['stopAll']]); assert.strictEqual(R.status().active, null);

            // Totmann: ohne Lebenszeichen > 5 s → aus
            await R.handle(sign('set', { lv: 0.3 }), FROM);
            R.active.at = Date.now() - 6000; t.calls.length = 0;
            R.tick();
            await new Promise(res => setImmediate(res));
            assert.strictEqual(R.status().active, null); assert.deepStrictEqual(t.calls.pop(), ['set', 'all', 0]);

            // Freigabe gesenkt/entzogen → sofort anhalten
            await R.handle(sign('set', { lv: 0.3 }), FROM);
            R.setGrants([Object.assign({}, grants[0], { cap: 20 })]);
            assert.strictEqual(R.status().active, null, 'gesenkte Obergrenze hält an');
            await R.handle(sign('set', { lv: 0.3 }), FROM);
            R.setGrants([]);
            assert.strictEqual(R.status().active, null);
            assert.match((await R.handle(sign('set', { lv: 0.1 }), FROM)).why, /Keine gültige Freigabe/);
            // Abruf der Liste schlägt fehl → keine Freigaben (fail closed)
            R.o.fetchGrants = async () => { throw new Error('offline'); };
            await R.refreshGrants();
            assert.strictEqual(R.status().grants.length, 0);
            R.o.fetchGrants = async () => ({ mine: grants, rmax: 80 });
            await R.refreshGrants();
            // Ungültige Liste: kaputter Schlüssel, falsches Format, nicht aktiv → nicht übernommen
            R.setGrants([{ id: '11'.repeat(10), status: 'aktiv', ready: true, pub: 'AAAA', cap: 50, from: FROM }, { id: '22'.repeat(10), status: 'offen', ready: true, pub: A.pub, cap: 50, from: FROM }].concat(grants));
            assert.deepStrictEqual(R.status().grants.map(g => g.id), [GID.slice(0, 6)]);

            // Stopp der Nutzerin am Spielzeug (echte toys.stopAll) beendet die Fernsteuerung
            const realToys = new (require('../backend/toys').Toys)(app);
            app.toys = t;
            await R.handle(sign('set', { lv: 0.3 }), FROM);
            assert.ok(R.status().active);
            app.toys = realToys; await realToys.stopAll(); app.toys = t;
            assert.strictEqual(R.status().active, null, 'Stopp hat Vorrang');

            // Safeword: alles aus, Empfang aus, gesperrt bis Grün – auch Einschalten geht erst nach Grün
            await R.handle(sign('set', { lv: 0.3 }), FROM);
            t.calls.length = 0;
            st = await app.post({ act: 'g18r_safeword', });
            assert.strictEqual(st.red, true); assert.strictEqual(st.cfg.recv_on, false); assert.deepStrictEqual(t.calls, [['stopAll']]);
            assert.match((await R.handle(sign('set', { lv: 0.3 }), FROM)).why, /Safeword/);
            await assert.rejects(app.post({ act: 'g18r_cfg', recv_on: '1' }), /Safeword/);
            st = await app.post({ act: 'g18r_green', });
            assert.strictEqual(st.red, false); assert.strictEqual(st.cfg.recv_on, false, 'Grün schaltet den Empfang nicht von selbst ein');
            await app.post({ act: 'g18r_cfg', recv_on: '1' });

            // Panik: Empfang aus, Spielzeug aus, Freigaben vergessen – Befehle danach verworfen
            await R.handle(sign('set', { lv: 0.3 }), FROM);
            t.calls.length = 0;
            const pr = await app.nsfw.panic();
            assert.match(pr.msg, /Ghost18-Fernsteuerung aus/);
            assert.strictEqual(R.cfg().recv_on, false); assert.strictEqual(R.status().grants.length, 0);
            assert.ok(t.calls.some(c => c[0] === 'stopAll'));
            assert.strictEqual((await R.handle(sign('set', { lv: 0.3 }), FROM)).ok, false);

            // NSFW aus → Empfang fällt beim nächsten Takt aus; Stopp/Safeword gehen trotzdem
            await app.post({ act: 'g18r_cfg', recv_on: '1' });
            grant18(app, false);
            R.tick();
            assert.strictEqual(R.cfg().recv_on, false);
            await app.post({ act: 'g18r_stop', });
            await assert.rejects(app.post({ act: 'g18r_cfg', recv_on: '1' }), /freigeschaltet/i);
            // 18+-Daten löschen erfasst die Einstellungen
            assert.ok(require('../backend/nsfwhub').DATA_KEYS.includes('g18remote_cfg') && require('../backend/nsfwhub').DATA_KEYS.includes('g18_kinks'));
        } finally { app.tools.stop(); R.stop(); }
    });

    test('Ghost18 E6: App-Empfang über den Live-Dienst („toyapp“) – nur Empfang, Browser erreicht die App, Stopp/Neu-Prüfen, getrennt von App-Verbindungen', async () => {
        const { createLive, boxOf } = require('../../nexus-live/live.js');
        const G = require('../backend/g18remote');
        const SECRET = 'y'.repeat(40);
        const WA = 'a7'.repeat(32), WB = 'b8'.repeat(32), APPTOK = 'c'.repeat(64);
        let appRecv = true;
        const L = createLive({ secret: SECRET,
            toywebAuth: async t => { if (t === 'b'.repeat(64)) return { box: WB, recv: false, to: [WA] }; throw new Error('abgelehnt'); },
            toyappAuth: async t => { if (t !== APPTOK) throw new Error('abgelehnt'); return { box: WA, recv: appRecv, to: [WB] }; },
            auth: async t => { if (t !== 'd'.repeat(64)) throw new Error('abgelehnt'); const u = 'usr_' + '11'.repeat(4) + '-1111-2222-3333-444444444444'; return { box: boxOf(u), vrc_id: u }; } });
        await new Promise(r => L.server.listen(0, '127.0.0.1', r));
        const port = L.server.address().port, url = 'ws://127.0.0.1:' + port + '/live/ws';
        const open = hello => new Promise((ok, bad) => {
            const ws = new WebSocket(url), got = [];
            const c = { ws, got, next: (f, ms = 2000) => new Promise((y, n) => { const st = Date.now(); const iv = setInterval(() => { const h = got.find(f); if (h) { clearInterval(iv); got.splice(got.indexOf(h), 1); y(h); } else if (Date.now() - st > ms) { clearInterval(iv); n(new Error('Zeitüberschreitung')); } }, 10); }) };
            ws.onmessage = ev => got.push(JSON.parse(ev.data));
            ws.onclose = ev => { c.closed = ev.code; };
            ws.onerror = () => {};
            ws.onopen = () => { if (hello) ws.send(JSON.stringify(hello)); ok(c); };
            setTimeout(() => bad(new Error('keine Verbindung')), 3000);
        });
        const all = [];
        const app = await mkApp();
        const R = app.g18remote;
        try {
            const appc = await open({ t: 'hello', scope: 'toyapp', token: APPTOK });
            const b = await open({ t: 'hello', scope: 'toyweb', token: 'b'.repeat(64), recv: false });
            const nx = await open({ t: 'hello', token: 'd'.repeat(64) });
            all.push(appc, b, nx);
            const ra = await appc.next(m => m.t === 'ready');
            assert.strictEqual(ra.toyapp, true); assert.strictEqual(ra.box, WA); assert.strictEqual(ra.recv, true);
            await b.next(m => m.t === 'ready'); await nx.next(m => m.t === 'ready');
            // Browser B → App (gleiche Browser-Kennung des Kontos): kommt an, „from“ vom Dienst
            b.ws.send(JSON.stringify({ t: 'send', id: 1, to: WA, msg: JSON.stringify({ v: 'g18r1', c: 'ping', from: 'x' }) }));
            const got = await appc.next(m => m.t === 'msg');
            assert.strictEqual(got.from, WB); assert.strictEqual(JSON.parse(got.msg).from, undefined);
            // App darf nichts senden (auch nicht an erlaubte Kennungen), auch nicht an App-Verbindungen
            appc.ws.send(JSON.stringify({ t: 'send', id: 2, to: WB, msg: '{"c":"set"}' }));
            assert.match((await appc.next(m => m.t === 'error')).error, /nur Empfang/);
            appc.ws.send(JSON.stringify({ t: 'send', id: 3, to: boxOf('usr_' + '11'.repeat(4) + '-1111-2222-3333-444444444444'), msg: '{"c":"set"}' }));
            assert.match((await appc.next(m => m.t === 'error')).error, /nur Empfang/);
            // normale App-Verbindung erreicht den App-Empfang nicht (getrennte Namensräume)
            nx.ws.send(JSON.stringify({ t: 'send', id: 4, to: WA, msg: '{"c":"set"}' }));
            await nx.next(m => m.t === 'sent');
            await new Promise(r => setTimeout(r, 200));
            assert.ok(!appc.got.some(m => m.t === 'msg'), 'nichts von App-Verbindungen');
            // Art der Verbindung fest
            appc.ws.send(JSON.stringify({ t: 'hello', scope: 'toyweb', token: 'b'.repeat(64) }));
            await new Promise(r => setTimeout(r, 200));
            assert.strictEqual(appc.closed, 4003);
            // falscher Token → abgelehnt
            const bad = await open({ t: 'hello', scope: 'toyapp', token: 'e'.repeat(64) }); all.push(bad);
            await bad.next(m => m.t === 'error');

            // Ende zu Ende: App (backend/g18remote.js) verbindet sich als „toyapp“, Browser schickt signierten Befehl, App prüft selbst
            grant18(app);
            const A = keyPair(), GID = '9a'.repeat(10);
            R.o.fetchGrants = async () => ({ mine: [{ id: GID, status: 'aktiv', ready: true, pub: A.pub, cap: 100, expires: 0, from: WB, name: 'B' }], rmax: 100 });
            R.o.WebSocket = WebSocket; R.o.liveUrl = url;
            const t = fakeToys(); app.toys = t;
            app.account.store(Object.assign(app.account.load(), { token: APPTOK }));
            await app.post({ act: 'g18r_cfg', recv_on: '1', rmax: '70' });
            R.tick();
            for (let i = 0; i < 100 && R.liveState !== 'bereit'; i++) await new Promise(r => setTimeout(r, 20));
            assert.strictEqual(R.liveState, 'bereit');
            for (let i = 0; i < 50 && !R.status().grants.length; i++) await new Promise(r => setTimeout(r, 20));
            const sign = signer(G, A.priv, GID);
            b.ws.send(JSON.stringify({ t: 'send', id: 5, to: WA, msg: JSON.stringify(sign('set', { lv: 0.9 })) }));
            for (let i = 0; i < 100 && !t.calls.length; i++) await new Promise(r => setTimeout(r, 20));
            const s = t.calls.find(c => c[0] === 'set');
            assert.ok(s && Math.abs(s[2] - Math.min(0.7, app.nsfwhub.cap('remote'))) < 1e-9, JSON.stringify(t.calls));
            // Webseite stupst „stop“ an → App stoppt sofort
            const post = (p, body) => new Promise(res => { const r = require('http').request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GhostNode-Live': SECRET } }, x => { x.resume(); x.on('end', () => res(x.statusCode)); }); r.end(JSON.stringify(body)); });
            t.calls.length = 0;
            assert.strictEqual(await post('/live/toyweb', { box: WA, ev: 'stop' }), 200);
            for (let i = 0; i < 100 && !t.calls.length; i++) await new Promise(r => setTimeout(r, 20));
            assert.deepStrictEqual(t.calls[0], ['stopAll']);
            // Empfang auf der Webseite entzogen → Neu-Prüfen: keine Zustellung mehr
            appRecv = false;
            assert.strictEqual(await post('/live/toyweb', { box: WA, ev: 'refresh' }), 200);
            await new Promise(r => setTimeout(r, 200));
            t.calls.length = 0;
            b.ws.send(JSON.stringify({ t: 'send', id: 6, to: WA, msg: JSON.stringify(sign('set', { lv: 0.5 })) }));
            await new Promise(r => setTimeout(r, 200));
            assert.ok(!t.calls.some(c => c[0] === 'set'), 'ohne Empfang keine Zustellung');
            // Panik schließt die Live-Verbindung
            await R.panic();
            assert.strictEqual(R.ws, null); assert.strictEqual(R.liveState, 'aus');
        } finally {
            R.stop(); app.tools.stop();
            for (const c of all) { try { c.ws.close(); } catch (e) { /* zu */ } }
            await new Promise(r => L.server.close(r));
        }
    });
};

'use strict';
/* 9.9.4 P6 – VRChat-Anmeldung: gespeicherte Konten, Kontowechsel, QR-Anmeldung (Device-Code), E-Mail-Code erneut senden,
 * Passwort speichern nur auf Wunsch (nur mit sicherem Schlüsselspeicher). Nur Attrappen: VRChat-HTTP gemockt, Wegwerf-Datenordner,
 * Datenbank im Speicher, Schlüsselspeicher als AES-Attrappe. Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../backend/db');

const PW = 'Geheim-Passwort-123!';
const A = 'usr_00000000-0000-4000-8000-0000000000a1', B = 'usr_00000000-0000-4000-8000-0000000000b2';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nx-vacc-'));
/** Attrappe für Electron safeStorage (DPAPI): echte Verschlüsselung mit einem Zufallsschlüssel */
function fakeSafeStorage(secure = true) {
    const key = crypto.randomBytes(32);
    return {
        encrypt: s => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); const b = Buffer.concat([c.update(String(s), 'utf8'), c.final()]); return 'dpapi:' + Buffer.concat([iv, c.getAuthTag(), b]).toString('base64'); },
        decrypt: s => { if (!String(s).startsWith('dpapi:')) return '{}'; const x = Buffer.from(String(s).slice(6), 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', key, x.subarray(0, 12)); d.setAuthTag(x.subarray(12, 28)); return Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'); },
        secure: () => secure,
    };
}
async function mkApp(dir, crypt) {
    const { NexusApp } = require('../backend/app');
    const app = new NexusApp({ db: await openDatabase(null), crypt: crypt || fakeSafeStorage(true), host: { userData: dir, restart: () => {} }, noTimers: true });
    app.game.osc.stopListen();
    app.account.action = async () => { throw new Error('offline (Test)'); };   // nie echte Server
    return app;
}
const user = (id, name) => ({ id, displayName: name, username: name.toLowerCase(), currentAvatarThumbnailImageUrl: 'https://assets.vrchat.example/' + name + '.png' });
/** VRChat-Attrappe: Benutzer A (mit/ohne E-Mail-2FA), B; Sitzungen als Cookies „auth=tok_…“ */
function fakeVrc(app, o = {}) {
    const calls = [], valid = new Set(o.valid || []);
    let n = 0;
    app.vrc.http = async (cookies, method, p, query, body, headers = {}) => {
        calls.push({ method, path: p, body, auth: headers.Authorization || '', cookie: Object.assign({}, cookies) });
        if (p === '/auth/user' && headers.Authorization) {
            const [u, pw] = Buffer.from(headers.Authorization.slice(6), 'base64').toString().split(':').map(decodeURIComponent);
            const who = u === 'luna' ? A : u === 'mira' ? B : '';
            if (!who || pw !== (o.pw || PW)) return [401, { error: { message: 'Invalid Username/Email or Password' } }];
            const tok = 'tok_' + who.slice(-2) + '_' + (++n);
            cookies.auth = tok;
            if (o.email2fa && who === A) return [200, { requiresTwoFactorAuth: ['emailOtp'] }];
            valid.add(tok);
            return [200, user(who, who === A ? 'Luna' : 'Mira')];
        }
        if (p === '/auth/user') {
            if (!cookies.auth || !valid.has(cookies.auth)) return [401, { error: { message: 'Missing Credentials' } }];
            return [200, user(cookies.auth.startsWith('tok_a1') ? A : B, cookies.auth.startsWith('tok_a1') ? 'Luna' : 'Mira')];
        }
        if (p === '/auth/twofactorauth/emailotp/verify') { if (body.code !== '123456') return [400, { verified: false }]; valid.add(cookies.auth); return [200, { verified: true }]; }
        if (p === '/logout') { valid.delete(cookies.auth); return [200, { success: { message: 'Ok!' } }]; }
        if (p === '/auth/password') return [200, { success: { message: 'sent' } }];
        if (o.device) return o.device(method, p, body, cookies, valid);
        return [404, { error: { message: 'Not found' } }];
    };
    return calls;
}
const file = dir => path.join(dir, 'vrc-accounts.json');
const writeProfiles = (dir, current) => fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ v: 2, current, list: [
    { id: 'main', file: 'nexus.sqlite', name: '', image: '', vrc_id: '', label: 'Luna', role: 'owner', kids: false, hide: [] },
    { id: 'p2', file: 'nexus-p2.sqlite', name: '', image: '', vrc_id: '', label: 'Mira', role: 'member', kids: false, hide: [] }] }));
const secretsGone = (txt, label) => {
    for (const bad of [PW, Buffer.from(PW).toString('base64'), encodeURIComponent(PW), Buffer.from('luna:' + encodeURIComponent(PW)).toString('base64')]) assert.ok(!String(txt).includes(bad), label + ': Passwort (oder Kodierung) gefunden');
};

module.exports = test => {
    test('9.9.4 Login: QR-Anmeldung (Device-Code) – pending, slow_down, Freigabe, Ablauf, Abbruch, fehlender Endpunkt', async () => {
        const dir = tmp(), app = await mkApp(dir);
        let status = 'pending';
        const calls = fakeVrc(app, { device: (m, p, body, cookies, valid) => {
            if (p === '/auth/device/code') return [200, { deviceCode: 'dev_secret_1', userCode: 'ABCD-1234', interval: 5, expiresIn: 300, verificationUrl: 'https://vrchat.com/device', verificationUrlComplete: 'https://vrchat.com/device?code=ABCD-1234' }];
            if (p === '/auth/device/status') {
                assert.strictEqual(body.deviceCode, 'dev_secret_1');
                if (status === 'pending') return [200, { status: 'pending' }];
                if (status === 'pending400') return [400, { error: { message: 'authorization_pending', status_code: 400 } }];
                if (status === 'slow') return [400, { error: { message: 'slow_down', status_code: 400 } }];
                if (status === 'expired') return [400, { error: { message: 'expired_token', status_code: 400 } }];
                cookies.auth = 'tok_a1_qr'; valid.add('tok_a1_qr');
                return [200, { user: user(A, 'Luna') }];
            }
            return [404, {}];
        } });
        const V = app.vaccounts;
        const s = await app.post({ act: 'vacc_qr_start', remember: '1' });
        assert.ok(Array.isArray(s.rows) && s.rows.length >= 21 && s.rows.every(r => r.length === s.rows.length && /^[01]+$/.test(r)), 'quadratische QR-Matrix');
        assert.strictEqual(s.url, 'https://vrchat.com/device?code=ABCD-1234'); assert.strictEqual(s.user_code, 'ABCD-1234'); assert.strictEqual(s.interval, 5);
        assert.ok(!JSON.stringify(s).includes('dev_secret_1'), 'Gerätecode bleibt im Hauptprozess');
        // zu frühe Abfrage geht nicht an VRChat
        const before = calls.length;
        assert.deepStrictEqual(await app.post({ act: 'vacc_qr_poll' }), { pending: true, interval: 5 });
        assert.strictEqual(calls.length, before, 'kein Aufruf vor Ablauf des Intervalls');
        V.qr.next = 0; assert.ok((await V.qrPoll()).pending);
        status = 'pending400'; V.qr.next = 0; assert.ok((await V.qrPoll()).pending, 'authorization_pending → weiter warten');
        status = 'slow'; V.qr.next = 0; const sl = await V.qrPoll();
        assert.ok(sl.pending && sl.slow && sl.interval === 10, 'slow_down → Intervall +5 s');
        status = 'ok'; V.qr.next = 0;
        const ok = await V.qrPoll();
        assert.ok(ok.ok, JSON.stringify(ok));
        assert.strictEqual(app.vrc.account().vrc_id, A, 'angemeldet');
        assert.ok(calls.some(c => c.path === '/auth/user' && c.cookie.auth === 'tok_a1_qr'), 'danach getCurrentUser mit der neuen Sitzung');
        const l = V.list();
        assert.strictEqual(l.items.length, 1); assert.ok(l.items[0].has_session && !l.items[0].has_pw); assert.strictEqual(l.items[0].username, 'luna');
        // abgelaufen (lokal und laut VRChat), abgebrochen
        await app.post({ act: 'logout' });
        await V.qrStart({}); V.qr.until = Math.floor(Date.now() / 1000) - 1;
        assert.deepStrictEqual(await V.qrPoll(), { expired: true }); assert.strictEqual(V.qr, null);
        await V.qrStart({}); status = 'expired'; V.qr.next = 0;
        assert.deepStrictEqual(await V.qrPoll(), { expired: true });
        await V.qrStart({}); assert.deepStrictEqual(await app.post({ act: 'vacc_qr_cancel' }), { cancelled: true });
        assert.deepStrictEqual(await V.qrPoll(), { cancelled: true });
        // Abbruch während einer laufenden Abfrage: Antwort wird verworfen
        await V.qrStart({}); status = 'ok'; V.qr.next = 0;
        const orig = app.vrc.http; app.vrc.http = async (...a) => { V.qrCancel(); return orig(...a); };
        assert.deepStrictEqual(await V.qrPoll(), { cancelled: true }); app.vrc.http = orig;
        assert.strictEqual(app.vrc.account(), null, 'nach Abbruch nicht angemeldet');
        // Endpunkt fehlt → freundlicher Hinweis
        fakeVrc(app, {});
        await assert.rejects(V.qrStart({}), /QR-Anmeldung ist bei VRChat gerade nicht verfügbar/);
    });

    test('9.9.4 Login: Konto merken, Passwort speichern (nur verschlüsselt), Abmelden/Ablauf, automatisch neu anmelden, falsches Passwort', async () => {
        const dir = tmp(), app = await mkApp(dir);
        const calls = fakeVrc(app);
        const logs = [];
        const keep = { log: console.log, warn: console.warn, error: console.error };
        for (const k of Object.keys(keep)) console[k] = (...a) => logs.push(a.map(String).join(' '));
        try {
            assert.ok(app.vaccounts.list().pw_option, 'mit sicherem Schlüsselspeicher wird die Option angeboten');
            // ohne „Konto merken“: kein Eintrag
            assert.ok((await app.post({ act: 'login', username: 'luna', password: PW })).ok);
            assert.strictEqual(app.vaccounts.list().items.length, 0);
            await app.post({ act: 'logout' });
            // mit „Konto merken“ + „Passwort speichern“
            assert.ok((await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' })).ok);
            const raw = fs.readFileSync(file(dir), 'utf8');
            secretsGone(raw, 'vrc-accounts.json');
            assert.ok(!raw.includes('tok_a1'), 'Sitzung nur verschlüsselt'); assert.ok(!raw.includes('"luna"'), 'Anmeldename nur verschlüsselt');
            assert.ok(/"pw":"dpapi:/.test(raw), 'Passwort verschlüsselt über den Schlüsselspeicher');
            if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file(dir)).mode & 0o077, 0, 'Datei nur für den eigenen Benutzer');
            let it = app.vaccounts.list().items[0];
            assert.ok(it.has_pw && it.has_session && it.here && it.name === 'Luna' && it.image.startsWith('https://'));
            // nie im Renderer-Zustand, nie in der Datenbank (→ lokale Sicherung, Cloud-Sicherung), nie im Einstellungs-Export
            secretsGone(JSON.stringify(await app.post({ act: 'vacc_list' })), 'vacc_list');
            secretsGone(app.page(), 'Seite');
            secretsGone(Buffer.from(app.db.raw.export()).toString('latin1'), 'Datenbank/Cloud-Sicherung');
            secretsGone(JSON.stringify(app.ctools.exportSettings()), 'Einstellungs-Export');
            // Ablauf: Sitzung weg, Passwort bleibt → automatische Neu-Anmeldung angeboten
            app.vrc.expire();
            it = app.vaccounts.list();
            assert.ok(!it.items[0].has_session && it.items[0].has_pw && it.auto === it.items[0].key, 'abgelaufen + Passwort → automatisch');
            const n0 = calls.filter(c => c.auth).length;
            assert.ok((await app.post({ act: 'vacc_use', key: it.auto })).ok, 'mit gespeichertem Passwort neu angemeldet');
            assert.strictEqual(calls.filter(c => c.auth).length, n0 + 1);
            assert.strictEqual(app.vrc.account().vrc_id, A);
            assert.ok(app.vaccounts.list().items[0].has_pw, 'Passwort bleibt gespeichert');
            // Abmelden löscht Sitzung UND Passwort sofort; Eintrag bleibt mit Name
            await app.post({ act: 'logout' });
            it = app.vaccounts.list().items[0];
            assert.ok(it && !it.has_pw && !it.has_session && it.username === 'luna');
            assert.ok(!/"pw":"dpapi:/.test(fs.readFileSync(file(dir), 'utf8')));
            // ohne Sitzung/Passwort: Name vorausfüllen
            assert.deepStrictEqual(await app.post({ act: 'vacc_use', key: it.key }), { prefill: 'luna', msg: '' });
            // Passwort vergessen lassen
            await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
            const f = await app.post({ act: 'vacc_forget_pw', key: it.key });
            assert.ok(!f.items[0].has_pw && f.items[0].has_session);
            // Häkchen „Passwort speichern“ aus → altes Passwort vergessen
            await app.post({ act: 'logout' });
            await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
            await app.post({ act: 'logout' });
            await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '0' });
            assert.ok(!app.vaccounts.list().items[0].has_pw);
            // gespeichertes Passwort stimmt nicht mehr → gelöscht, Name vorausgefüllt
            await app.post({ act: 'logout' });
            await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
            app.vrc.expire();
            fakeVrc(app, { pw: 'neues-pw' });
            const w = await app.post({ act: 'vacc_use', key: it.key });
            assert.strictEqual(w.prefill, 'luna'); assert.match(w.msg, /stimmt nicht mehr/);
            assert.ok(!app.vaccounts.list().items[0].has_pw);
            // Konto entfernen: Sitzung bei VRChat beendet (nicht die aktive), Eintrag + Geheimnisse weg
            const c2 = fakeVrc(app);
            await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
            const jarTok = app.vrc.account().cookie_jar.auth;
            app.vrc.db.prepare('DELETE FROM accounts').run();   // lokal ohne Abmelden (Sitzung bleibt gültig)
            const r = await app.post({ act: 'vacc_remove', key: it.key });
            assert.strictEqual(r.items.length, 0);
            assert.ok(c2.some(c => c.path === '/logout' && c.cookie.auth === jarTok), 'Sitzung bei VRChat beendet');
            assert.ok(!fs.readFileSync(file(dir), 'utf8').includes('dpapi:'), 'nichts Geheimes mehr in der Datei');
        } finally { Object.assign(console, keep); }
        secretsGone(logs.join('\n'), 'Protokoll');
    });

    test('9.9.4 Login: ohne sicheren Schlüsselspeicher (oder am Handy) kein Passwort-Speichern', async () => {
        for (const [crypt, mobile] of [[fakeSafeStorage(false), false], [{ encrypt: s => 'plain:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(String(s).slice(6), 'base64').toString() }, false], [fakeSafeStorage(true), true]]) {
            const dir = tmp(), app = await mkApp(dir, crypt);
            if (mobile) { app.mobile = true; app.vrc.nativeCookies = true; }
            fakeVrc(app);
            assert.strictEqual(app.vaccounts.list().pw_option, false);
            const r = await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
            assert.ok(r.ok); assert.match(r.msg, /nicht gespeichert/);
            const raw = fs.readFileSync(file(dir), 'utf8');
            secretsGone(raw, 'ohne Schlüsselspeicher');
            assert.ok(!app.vaccounts.list().items[0].has_pw);
            assert.throws(() => app.vaccounts.encPw(PW), /Kein sicherer Schlüsselspeicher/);
            if (mobile) assert.ok(!app.vaccounts.list().items[0].has_session, 'Handy: Sitzung liegt im nativen Netz');
        }
    });

    test('9.9.4 Login: Panik löscht alle gespeicherten Passwörter sofort', async () => {
        const dir = tmp(); writeProfiles(dir, 'main');
        const app = await mkApp(dir);
        fakeVrc(app);
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
        assert.ok(app.vaccounts.list().items[0].has_pw);
        const r = await app.nsfw.panic();
        assert.ok(/VRChat-Passwörter gelöscht/.test(r.msg), r.msg);
        assert.ok(!app.vaccounts.list().items[0].has_pw);
        assert.ok(!/"pw":"dpapi:/.test(fs.readFileSync(file(dir), 'utf8')));
        assert.ok(app.vaccounts.list().items[0].has_session, 'Sitzung bleibt (Panik = 18+ aus, kein Abmelden)');
        assert.strictEqual(app.vrc.account().vrc_id, A);
    });

    test('9.9.4 Login: E-Mail-Code erneut senden, Code bestätigen, Passwort danach gespeichert; Passwort vergessen', async () => {
        const dir = tmp(), app = await mkApp(dir);
        const calls = fakeVrc(app, { email2fa: true });
        const r = await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
        assert.deepStrictEqual(r, { need2fa: ['emailOtp'] });
        secretsGone(JSON.stringify(Object.assign({}, app.vrc.pending, { creds: undefined })), 'offene Anmeldung (ohne versiegelte Daten)');
        secretsGone(app.vrc.pending.creds.toString('latin1'), 'versiegelte Anmeldedaten');
        assert.ok(!fs.existsSync(file(dir)), 'vor dem Code wird nichts gespeichert');
        const n0 = calls.filter(c => c.auth).length;
        const s = await app.post({ act: 'login_resend' });
        assert.deepStrictEqual(s.need2fa, ['emailOtp']); assert.match(s.msg, /Neuer Code/);
        assert.strictEqual(calls.filter(c => c.auth).length, n0 + 1, 'neu angemeldet → VRChat schickt neuen Code');
        await assert.rejects(app.post({ act: 'login_resend' }), /warten/);
        await assert.rejects(app.post({ act: 'verify', type: 'emailOtp', code: '000000' }), /Code stimmt nicht/);
        assert.ok((await app.post({ act: 'verify', type: 'emailOtp', code: '123 456' })).ok);
        assert.strictEqual(app.vrc.pending, null);
        const it = app.vaccounts.list().items[0];
        assert.ok(it.has_pw && it.has_session);
        secretsGone(fs.readFileSync(file(dir), 'utf8'), 'nach 2FA');
        // ohne laufende Anmeldung kein erneutes Senden
        await assert.rejects(app.post({ act: 'login_resend' }), /abgelaufen/);
        // Passwort vergessen
        const p1 = await app.post({ act: 'vacc_pw_reset', email: 'luna' });
        assert.strictEqual(p1.link, 'https://vrchat.com/home/password');
        const p2 = await app.post({ act: 'vacc_pw_reset', email: 'luna@example.org' });
        assert.ok(p2.ok); assert.deepStrictEqual(calls.filter(c => c.path === '/auth/password').map(c => [c.method, c.body.email]), [['PUT', 'luna@example.org']]);
    });

    test('9.9.4 Login: mehrere Konten in eigenen Profilen – Wechsel, Übergabe der Sitzung, Entfernen nur im eigenen Profil', async () => {
        const dir = tmp(); writeProfiles(dir, 'p2');
        const app = await mkApp(dir);
        fakeVrc(app);
        // Mira meldet sich in Profil p2 an (gemerkt)
        await app.post({ act: 'login', username: 'mira', password: PW, remember: '1' });
        await app.post({ act: 'logout' });
        // zurück in „main“ (Luna); Luna angemeldet und gemerkt
        writeProfiles(dir, 'main');
        app.vrc.db.setSetting('vrc_last', '');
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1' });
        let l = app.vaccounts.list();
        assert.deepStrictEqual(l.items.map(i => [i.name, i.here]).sort(), [['Luna', true], ['Mira', false]]);
        const mira = l.items.find(i => i.name === 'Mira');
        assert.strictEqual(mira.username, '', 'Anmeldename anderer Profile wird nicht gezeigt'); assert.strictEqual(mira.has_pw, false); assert.strictEqual(mira.profile, 'Mira');
        await assert.rejects(app.post({ act: 'vacc_remove', key: mira.key }), /anderer Profile/);
        // Wechsel zu Mira → Profilwechsel (Neustart), keine Anmeldung in Lunas Datenbank
        let w = await app.post({ act: 'vacc_use', key: mira.key });
        assert.ok(w.restart);
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8')).current, 'p2');
        assert.strictEqual(app.vrc.account().vrc_id, A, 'Lunas Sitzung in ihrer Datenbank bleibt');
        // Mira meldet sich versehentlich in Lunas Profil an → Sitzung wird übergeben, Wechsel ins Profil p2, Lunas Daten unberührt
        writeProfiles(dir, 'main');
        await app.post({ act: 'logout' });
        app.vrc.db.prepare("INSERT INTO friends (user_id, vrc_id, display_name) VALUES (1, 'usr_f', 'Freund')").run();
        w = await app.post({ act: 'login', username: 'mira', password: PW, remember: '1' });
        assert.ok(w.restart, JSON.stringify(w));
        assert.strictEqual(app.vrc.account(), null, 'nicht in Lunas Profil angemeldet');
        assert.strictEqual(app.vrc.db.prepare('SELECT COUNT(*) FROM friends').value(), 1, 'Lunas Freundesliste bleibt');
        // „neuer Start“ in p2: Übergabe wird automatisch übernommen
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8')).current, 'p2');
        const app2 = await mkApp(dir, app.vaccounts.crypt);
        fakeVrc(app2, { valid: [JSON.parse(app.vaccounts.crypt.decrypt(app.vaccounts.load().list.find(e => e.profile === 'p2').session)).auth] });
        l = app2.vaccounts.list();
        assert.ok(l.auto && l.auto.startsWith('p2:'), 'Übergabe → automatisch fortsetzen');
        assert.ok((await app2.post({ act: 'vacc_use', key: l.auto })).ok);
        assert.strictEqual(app2.vrc.account().vrc_id, B);
        assert.strictEqual(app2.vaccounts.list().auto, '');
        // profiles.json kurz unlesbar/ohne p2 → load() räumt NICHT auf (kein Datenverlust), Liste blendet unbekannte Profile aus
        fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ v: 2, current: 'main', list: [{ id: 'main', file: 'nexus.sqlite', name: '', image: '', vrc_id: '', label: '', role: 'owner', kids: false, hide: [] }] }));
        assert.deepStrictEqual(app.vaccounts.list().items.map(i => i.name), ['Luna']);
        assert.ok(fs.readFileSync(file(dir), 'utf8').includes('"p2"'), 'Einträge bleiben in der Datei');
        // Profil wirklich gelöscht (profiles.js remove → dropProfile) → Einträge samt Geheimnissen weg
        writeProfiles(dir, 'main');
        const rm = app.profiles.remove('p2');
        assert.ok(/entfernt/.test(rm.msg));
        assert.ok(!fs.readFileSync(file(dir), 'utf8').includes('"p2"'));
    });

    test('9.9.4 Login (Review): Kinder-/Gastprofil sieht keine fremden Konten; Abmelden löscht das Passwort des Kontos in allen Profilen', async () => {
        const dir = tmp(); writeProfiles(dir, 'p2');
        const app = await mkApp(dir);
        fakeVrc(app);
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });   // Luna auch in p2 gemerkt (mit Passwort)
        await app.post({ act: 'logout' });
        assert.ok(!app.vaccounts.list().items[0].has_pw, 'Abmelden in p2 löscht dort');
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
        writeProfiles(dir, 'main'); app.vrc.db.prepare('DELETE FROM accounts').run(); app.vrc.db.setSetting('vrc_last', '');
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
        const raw0 = fs.readFileSync(file(dir), 'utf8');
        assert.strictEqual((raw0.match(/"pw":"dpapi:/g) || []).length, 2, 'Passwort in beiden Profilen gespeichert');
        await app.post({ act: 'logout' });
        assert.ok(!/"pw":"dpapi:/.test(fs.readFileSync(file(dir), 'utf8')), 'Abmelden löscht das Passwort dieses Kontos in ALLEN Profilen');
        // Kinder-Profil: fremde Einträge unsichtbar und nicht benutzbar
        const j = JSON.parse(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8'));
        j.current = 'p2'; j.list[1].kids = true; fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify(j));
        const l = app.vaccounts.list();
        assert.ok(l.items.every(i => i.here), 'nur eigene Einträge');
        await assert.rejects(app.vaccounts.use('main:' + A), /Profil nicht gefunden/);
    });

    test('9.9.4 Login (Review): Wettlauf – Panik während eines laufenden Aufrufs wird nie rückgängig gemacht', async () => {
        const dir = tmp(), app = await mkApp(dir);
        fakeVrc(app);
        const V = app.vaccounts;
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
        app.vrc.expire();   // Sitzung weg, Passwort bleibt
        const key = V.list().items[0].key;
        // Sitzung im Eintrag „gültig aussehend“ setzen, damit use() bei VRChat nachfragt
        V.patch(key, e => { e.session = V.enc(JSON.stringify({ auth: 'tok_a1_x' })); });
        const real = app.vrc.http;
        let release; const gate = new Promise(r => { release = r; });
        app.vrc.http = async (...a) => { if (a[2] === '/auth/user' && !(a[5] || {}).Authorization) { await gate; return [401, {}]; } return real(...a); };
        const p = V.use(key);
        await new Promise(r => setImmediate(r));
        V.panic(); release();
        const r = await p;
        assert.strictEqual(r.prefill, 'luna', 'nach Panik kein automatisches Anmelden mit Passwort');
        assert.ok(!V.list().items[0].has_pw, 'Passwort bleibt gelöscht');
        // Panik während der Passwort-Anmeldung → kein Passwort gespeichert
        let rel2; const g2 = new Promise(x => { rel2 = x; });
        app.vrc.http = async (...a) => { if ((a[5] || {}).Authorization) await g2; return real(...a); };
        const p2 = app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
        await new Promise(x => setImmediate(x));
        V.panic(); rel2();
        assert.ok((await p2).ok);
        assert.ok(!V.list().items[0].has_pw, 'Anmeldung vor der Panik speichert kein Passwort');
        // remove() während einer Panik: anderer Eintrag bekommt sein Passwort nicht zurück
        app.vrc.http = real;
        await app.post({ act: 'logout' });
        await app.post({ act: 'login', username: 'mira', password: PW, remember: '1', save_pw: '1' });
        app.vrc.db.prepare('DELETE FROM accounts').run();
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1' });
        app.vrc.db.prepare('DELETE FROM accounts').run();
        let rel3; const g3 = new Promise(x => { rel3 = x; });
        app.vrc.http = async (...a) => { if (a[2] === '/logout') await g3; return real(...a); };
        const p3 = V.remove(key);
        await new Promise(x => setImmediate(x));
        V.panic(); rel3();
        const r3 = await p3;
        assert.deepStrictEqual(r3.items.map(i => [i.name, i.has_pw]), [['Mira', false]]);
    });

    test('9.9.4 Login (Review): QR nur mit VRChat-Adresse, Passwort nur in sicherer Form und nur an die offizielle API, Auto-Anmeldung einmal je Start', async () => {
        const dir = tmp(), app = await mkApp(dir);
        for (const bad of ['http://vrchat.com/device?c=1', 'https://evil.example/vrchat.com', 'https://vrchat.com.evil.example/x', 'javascript:alert(1)']) {
            fakeVrc(app, { device: (m, p) => (p === '/auth/device/code' ? [200, { deviceCode: 'd', userCode: 'U', interval: 5, expiresIn: 300, verificationUrl: bad, verificationUrlComplete: bad }] : [404, {}]) });
            await assert.rejects(app.vaccounts.qrStart({}), /nicht verfügbar/, bad);
        }
        fakeVrc(app, { device: (m, p) => (p === '/auth/device/code' ? [200, { deviceCode: 'd', userCode: 'U', interval: 5, expiresIn: 300, verificationUrl: 'x', verificationUrlComplete: 'https://www.vrchat.com/device?code=U' }] : [404, {}]) });
        assert.strictEqual((await app.vaccounts.qrStart({})).url, 'https://www.vrchat.com/device?code=U');
        app.vaccounts.qrCancel();
        // Passwort nicht in sicherer Form (z. B. „plain:“) → nie entschlüsselt, gelöscht
        const calls = fakeVrc(app);
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
        app.vrc.expire();
        const V = app.vaccounts, key = V.list().items[0].key;
        V.patch(key, e => { e.pw = 'plain:' + Buffer.from(PW).toString('base64'); });
        const n0 = calls.filter(c => c.auth).length;
        const r = await V.use(key);
        assert.match(r.msg, /nicht mehr lesbar/); assert.strictEqual(calls.filter(c => c.auth).length, n0, 'kein Basic-Auth');
        assert.ok(!V.list().items[0].has_pw);
        // eigene API-Adresse → Option nicht angeboten, gespeichertes Passwort nicht benutzt
        await app.post({ act: 'login', username: 'luna', password: PW, remember: '1', save_pw: '1' });
        app.vrc.expire();
        app.db.setSetting('vrc_api_base', 'http://127.0.0.1:9/api/1');
        assert.strictEqual(V.list().pw_option, false); assert.strictEqual(V.list().auto, '');
        const n1 = calls.filter(c => c.auth).length;
        assert.match((await V.use(key)).msg, /eigener API-Adresse/);
        assert.strictEqual(calls.filter(c => c.auth).length, n1, 'nie Basic-Auth an eine eigene Adresse');
        app.db.setSetting('vrc_api_base', 'https://api.vrchat.cloud/api/1');
        // Auto-Neuanmeldung höchstens einmal je Programmstart
        const V2 = new (require('../backend/vrcaccounts').VrcAccounts)(app, V.crypt);
        assert.strictEqual(V2.list().auto, key);
        fakeVrc(app, { pw: 'falsch-anders' });   // z. B. 429/Fehler – egal: kein zweiter automatischer Versuch
        app.vaccounts = V2;
        await V2.use(key);
        app.vrc.db.setSetting('vrc_logout_reason', 'expired');
        assert.strictEqual(V2.list().auto, '', 'kein zweiter automatischer Versuch');
    });
};

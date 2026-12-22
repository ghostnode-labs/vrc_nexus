'use strict';
/* 9.4 – Update-Signaturen, Adressen nach draußen, CSP der App-Seiten, Herkunftsschlüssel für nexus.php. Nur Mocks, Wegwerf-Schlüssel. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const S = require('../backend/updsig');
const pair = () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    return { priv: privateKey.export({ format: 'pem', type: 'pkcs8' }), pub: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };
};
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
/** fetch-Attrappe: Adresse → Inhalt (Buffer/String) */
const mockFetch = map => async url => {
    if (!(url in map)) return { ok: false, status: 404, body: null, headers: new Map() };
    const buf = Buffer.from(map[url]);
    return { ok: true, status: 200, headers: { get: () => String(buf.length) }, body: (async function* () { for (let i = 0; i < buf.length; i += 7) yield buf.subarray(i, i + 7); }()) };
};

module.exports = function (test) {
    test('9.4 Update-Signatur: signieren, prüfen, jede Abweichung wird abgelehnt', () => {
        const k = pair(), k2 = pair();
        assert.ok(S.pinned(k.pub) && !S.pinned(S.PLACEHOLDER) && !S.pinned('abc'));
        assert.strictEqual(S.publicOf(k.priv), k.pub);
        const f = { app: 'vrc-nexus', version: '9.4.0', file: 'VRC-Nexus-9.4.0-Setup.exe', size: 1234, sha256: sha('x') };
        const sig = JSON.stringify(S.sign(k.priv, f));
        assert.strictEqual(S.verify(sig, f, k.pub), true);
        for (const [key, val] of [['version', '9.3.9'], ['file', 'VRC-Nexus-9.4.0-portable.exe'], ['size', 1235], ['sha256', sha('y')], ['app', 'd2-nexus']]) {
            assert.throws(() => S.verify(sig, Object.assign({}, f, { [key]: val }), k.pub), /abgelehnt/, key);
        }
        assert.throws(() => S.verify(sig, f, k2.pub), /Signatur ist ungültig/, 'fremder Schlüssel');
        const forged = Object.assign(JSON.parse(sig), { sha256: sha('evil') });
        assert.throws(() => S.verify(JSON.stringify(forged), Object.assign({}, f, { sha256: sha('evil') }), k.pub), /Signatur ist ungültig/, 'Prüfsumme in der .sig geändert');
        assert.throws(() => S.verify('kein json', f, k.pub), /ungültig/);
        assert.throws(() => S.verify(sig, f, S.PLACEHOLDER), /kein Prüfschlüssel/, 'Platzhalter im Build → nie installieren');
        if (S.pinned()) assert.throws(() => S.verify(sig, f), /Signatur ist ungültig/, 'eingebauter Schlüssel lehnt Test-Signaturen ab');
        assert.throws(() => S.message(Object.assign({}, f, { file: '../x.exe' })), /Dateiname/);
    });

    test('9.4 Update-Download: nur mit passender Signatur, sonst Datei gelöscht', async () => {
        const k = pair(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx94u-'));
        const name = 'VRC-Nexus-9.4.0-Setup.exe', body = crypto.randomBytes(5000);
        const url = 'https://github.com/x/releases/download/t/' + name, sigUrl = url + '.sig';
        const sig = JSON.stringify(S.sign(k.priv, { app: 'vrc-nexus', version: '9.4.0', file: name, size: body.length, sha256: sha(body) }));
        const asset = { name, url, size: body.length, sig: sigUrl };
        const prog = [];
        const file = await S.download({ asset, version: '9.4.0', dir, fetch: mockFetch({ [url]: body, [sigUrl]: sig }), publicKey: k.pub, progress: (g, t) => prog.push([g, t]) });
        assert.ok(fs.readFileSync(file).equals(body) && prog.length && prog[prog.length - 1][0] === body.length);
        fs.unlinkSync(file);
        // manipulierte Datei (gleiche Größe)
        const evil = Buffer.from(body); evil[100] ^= 1;
        await assert.rejects(S.download({ asset, version: '9.4.0', dir, fetch: mockFetch({ [url]: evil, [sigUrl]: sig }), publicKey: k.pub }), /Signatur passt nicht/);
        assert.ok(!fs.existsSync(path.join(dir, name)), 'abgelehnte Datei wird gelöscht');
        // Rückstufung: alte signierte Datei als „neue Version“ ausgegeben
        await assert.rejects(S.download({ asset, version: '9.5.0', dir, fetch: mockFetch({ [url]: body, [sigUrl]: sig }), publicKey: k.pub }), /abgelehnt/);
        // fehlende Signatur, http, fremder Schlüssel, Platzhalter
        await assert.rejects(S.download({ asset: Object.assign({}, asset, { sig: '' }), version: '9.4.0', dir, fetch: mockFetch({ [url]: body }), publicKey: k.pub }), /keine Signatur/);
        await assert.rejects(S.download({ asset: Object.assign({}, asset, { url: 'http://example.com/' + name }), version: '9.4.0', dir, fetch: mockFetch({}), publicKey: k.pub }), /nicht https/);
        await assert.rejects(S.download({ asset, version: '9.4.0', dir, fetch: mockFetch({ [url]: body, [sigUrl]: sig }), publicKey: pair().pub }), /Signatur ist ungültig/);
        await assert.rejects(S.download({ asset, version: '9.4.0', dir, fetch: mockFetch({ [url]: body, [sigUrl]: sig }), publicKey: S.PLACEHOLDER }), /kein Prüfschlüssel/);
        await assert.rejects(S.download({ asset, version: '9.4.0', dir, fetch: mockFetch({ [url]: body, [sigUrl]: sig }) }), S.pinned() ? /Signatur ist ungültig/ : /kein Prüfschlüssel/, 'eingebauter Schlüssel: Test-Signatur passt nicht');
        await assert.rejects(S.download({ asset, version: '9.4.0', dir, fetch: mockFetch({ [url]: body, [sigUrl]: 'x'.repeat(S.SIG_MAX + 1) }), publicKey: k.pub }), /zu groß/);
        assert.deepStrictEqual(fs.readdirSync(dir), []);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    test('9.4 Signier-Skript: Platzhalter-Prüfung schlägt fehl, ohne Schlüssel wird nichts signiert', () => {
        const run = (args, env) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'update-sign.js')].concat(args), { env: Object.assign({}, process.env, { UPDATE_SIGNING_KEY: '' }, env || {}), encoding: 'utf8' });
        const c = run(['--check']);
        if (S.pinned()) assert.strictEqual(c.status, 0);
        else assert.ok(c.status === 1 && /Platzhalter/.test(c.stderr), 'CI bricht ab, solange der Platzhalter drinsteht');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx94s-')), f = path.join(dir, 'a.exe');
        fs.writeFileSync(f, 'x');
        const r = run([f]);
        assert.ok(r.status === 1 && /UPDATE_SIGNING_KEY fehlt/.test(r.stderr));
        if (!S.pinned()) { const r2 = run([f], { UPDATE_SIGNING_KEY: pair().priv }); assert.ok(r2.status === 1 && /Platzhalter/.test(r2.stderr)); }
        assert.ok(!fs.existsSync(f + '.sig'));
        const k = pair(), kf = path.join(dir, 'k.pem');
        fs.writeFileSync(kf, k.priv);
        assert.strictEqual(run(['--pub', kf]).stdout.trim(), k.pub, '--pub zeigt den öffentlichen Schlüssel');
        fs.rmSync(dir, { recursive: true, force: true });
    });

    test('9.4 Auto-Update: am PC nur signierte Releases, Signatur-Adresse geht an installUpdate', async () => {
        const http = require('http');
        const { openDatabase } = require('../backend/db');
        const asset = n => ({ name: n, size: 10, browser_download_url: 'https://github.com/x/releases/download/t/' + n });
        const releases = [
            { tag_name: 'vrc-nexus-v2099.5.0', draft: false, prerelease: false, assets: [asset('VRC-Nexus-2099.5.0-Setup.exe')] },   // ohne .sig → am PC ignorieren
            { tag_name: 'vrc-nexus-v2099.4.0', draft: false, prerelease: false, assets: [asset('VRC-Nexus-2099.4.0-Setup.exe'), asset('VRC-Nexus-2099.4.0-Setup.exe.sig')] },
        ];
        const srv = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(req.url.startsWith('/repos/ghostnode-labs/vrc_nexus/releases') ? releases : [])); });
        await new Promise(r => srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_UPDATE_API = 'http://127.0.0.1:' + srv.address().port;
        try {
            const { NexusApp } = require('../backend/app');
            const calls = [];
            const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir(), installUpdate: async (a, p, v) => { calls.push([a.setup.sig, v]); } } });
            app.game.osc.stopListen();
            const st = await app.updater.check();
            assert.strictEqual(st.version, '2099.4.0');
            assert.ok(st.assets.setup.sig.endsWith('VRC-Nexus-2099.4.0-Setup.exe.sig'));
            await app.updater.install();
            assert.deepStrictEqual(calls[0], ['https://github.com/x/releases/download/t/VRC-Nexus-2099.4.0-Setup.exe.sig', '2099.4.0']);
            // alter gespeicherter Stand ohne Signatur → neu suchen, ohne Signatur kein Installieren
            releases.splice(1, 1);
            app.updater.busy = false;
            app.db.setSetting('update_last', JSON.stringify({ version: '2099.5.0', available: true, assets: { setup: { name: 'VRC-Nexus-2099.5.0-Setup.exe', url: 'https://x/y', size: 10 } } }));
            app.updater.last = null;
            await assert.rejects(app.updater.install(), /nicht signiert|neueste Version/);
            assert.strictEqual(calls.length, 1);
            app.tools.stop();
        } finally { srv.close(); delete process.env.NEXUS_UPDATE_API; }
    });

    test('9.4 Adressen nach draußen: nur https, lokales http, vrchat://launch, Steam-VRChat', () => {
        const { external } = require('../backend/extlink');
        for (const u of ['https://vrchat.com/home/user/usr_1', 'http://127.0.0.1:17865/obs?token=a', 'http://localhost:8080/', 'vrchat://launch?ref=vrc-nexus&id=wrld_1:2', 'steam://run/438100//--no-vr/']) assert.ok(external(u), u);
        for (const u of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'http://example.com/', 'https://user:pw@example.com/', 'ms-settings:privacy', 'steam://run/123/', 'vrchat://other',
            '\\\\server\\share\\x.exe', 'https://exa mple.com', '', null, 'smb://host/x', 'https://a.com/\n']) assert.ok(!external(u), String(u));
    });

    test('9.4 CSP der App-Seiten und Schlüssel für nexus.php', () => {
        const C = require('../backend/appcsp');
        const csp = C.csp(), dir = Object.fromEntries(csp.split(';').map(x => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
        assert.deepStrictEqual(dir['script-src'], ["'self'"], 'nur Skript-Dateien');
        assert.ok(!/unsafe-eval/.test(csp) && !dir['script-src'].includes("'unsafe-inline'"));
        for (const k of ['object-src', 'base-uri']) assert.deepStrictEqual(dir[k], ["'none'"]);
        assert.deepStrictEqual(dir['frame-ancestors'], ["'none'"]);
        assert.ok(C.htmlHeaders()['Content-Security-Policy'] === csp && C.htmlHeaders()['X-Content-Type-Options'] === 'nosniff');
        const key = C.newKey();
        assert.ok(/^[0-9a-f]{48}$/.test(key) && key !== C.newKey());
        const h = o => n => o[n.toLowerCase()];
        assert.ok(C.postAllowed(h({ 'x-nexus-key': key }), key));
        assert.ok(!C.postAllowed(h({}), key) && !C.postAllowed(h({ 'x-nexus-key': key.slice(1) + 'a' }), key) && !C.postAllowed(h({ 'x-nexus-key': '' }), ''));
        const html = C.injectKey('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>', key);
        assert.ok(html.includes('<head><meta name="nexus-key" content="' + key + '">'));
        assert.ok(!C.injectKey('<head>', '"><script>').includes('<script>'), 'nur Hex im Schlüssel');
    });

    test('9.4 Oberfläche ohne Inline-Skripte (CSP script-src \'self\')', () => {
        const R = path.join(ROOT, 'renderer');
        for (const f of fs.readdirSync(R).filter(x => x.endsWith('.html'))) {
            const s = fs.readFileSync(path.join(R, f), 'utf8');
            for (const m of s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
                const attrs = m[1];
                assert.ok(/\bsrc=/.test(attrs) || /type="application\/json"/.test(attrs), f + ': Inline-Skript ' + m[0].slice(0, 60));
            }
            assert.ok(!/\son[a-z]{3,}\s*=/i.test(s.replace(/<script[\s\S]*?<\/script>/gi, '')), f + ': on…=-Attribut');
            assert.ok(/nexus-boot\.js/.test(s), f + ': nexus-boot.js fehlt (Schlüssel für nexus.php)');
        }
        for (const f of fs.readdirSync(path.join(R, 'js')).filter(x => x.endsWith('.js') && x !== 'i18n-dict.js' && x !== 'nexus-i18n-tools.js')) {
            const s = fs.readFileSync(path.join(R, 'js', f), 'utf8');
            assert.ok(!/\son(click|input|change|load|error|submit|key\w+|mouse\w+|focus|blur)=["'\\]/.test(s), f + ': Inline-Handler im HTML-Text');
            assert.ok(!/\beval\(|new Function\(|javascript:/.test(s), f + ': eval/javascript:');
            assert.ok(!/addModule\(\s*URL\.createObjectURL|createObjectURL\([^)]*text\/javascript/.test(s), f + ': Skript aus blob:');
        }
        // JSON-Block statt Inline-Skript: die Daten kommen trotzdem an
        const page = fs.readFileSync(path.join(R, 'page.html'), 'utf8');
        assert.ok(/<script type="application\/json" id="vrcxBoot">\{\{VRCX_JSON\}\}<\/script>\s*<script src="js\/nexus-boot\.js"><\/script>/.test(page));
    });
};

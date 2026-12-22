'use strict';
/* 9.6 – EINE signierte Prüfsummenliste je Release („VRC-Nexus-<Version>-signaturen.json“) statt vieler .sig-Dateien.
 * Nur Mocks und Wegwerf-Schlüssel – nie der echte Release-Schlüssel, nie das Netz. */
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
const mockFetch = map => async url => {
    if (!(url in map)) return { ok: false, status: 404, body: null, headers: new Map() };
    const buf = Buffer.from(map[url]);
    return { ok: true, status: 200, headers: { get: () => String(buf.length) }, body: (async function* () { for (let i = 0; i < buf.length; i += 7) yield buf.subarray(i, i + 7); }()) };
};

module.exports = function (test) {
    test('9.6 Signaturliste: Format, kanonischer Text, jede Manipulation wird abgelehnt', () => {
        const k = pair(), k2 = pair();
        const files = { 'VRC-Nexus-9.6.0-Setup.exe': { size: 10, sha256: sha('a') }, 'VRC-Nexus-9.6.0-android.apk': { size: 20, sha256: sha('b') } };
        const l = S.signList(k.priv, { version: '9.6.0', files, signed_at: '2026-12-04T10:00:00Z' });
        assert.deepStrictEqual(Object.keys(l), ['v', 'alg', 'app', 'version', 'files', 'signed_at', 'sig']);
        assert.strictEqual(l.v, 2); assert.strictEqual(l.app, 'vrc-nexus');
        assert.strictEqual(S.listName('9.6.0'), 'VRC-Nexus-9.6.0-signaturen.json');
        // kanonischer Text genau wie dokumentiert (Zeilen \n, Dateien sortiert, Tab-getrennt, kein \n am Ende)
        assert.strictEqual(S.listMessage(l).toString('utf8'), ['ghostnode-update-list-v2', 'vrc-nexus', '9.6.0', '2026-12-04T10:00:00Z', '2',
            'VRC-Nexus-9.6.0-Setup.exe\t10\t' + sha('a'), 'VRC-Nexus-9.6.0-android.apk\t20\t' + sha('b')].join('\n'));
        // Reihenfolge der Schlüssel im JSON ist egal (die Signatur gilt dem kanonischen Text)
        const shuffled = Object.assign({}, l, { files: { 'VRC-Nexus-9.6.0-android.apk': files['VRC-Nexus-9.6.0-android.apk'], 'VRC-Nexus-9.6.0-Setup.exe': files['VRC-Nexus-9.6.0-Setup.exe'] } });
        assert.ok(S.verifyList(JSON.stringify(shuffled), { version: '9.6.0' }, k.pub));
        const ok = S.verifyList(JSON.stringify(l), { app: 'vrc-nexus', version: '9.6.0' }, k.pub);
        assert.deepStrictEqual(S.listEntry(ok, 'VRC-Nexus-9.6.0-Setup.exe'), { size: 10, sha256: sha('a') });
        assert.strictEqual(S.listEntry(ok, 'fehlt.exe'), null);
        assert.strictEqual(S.listEntry(ok, '__proto__'), null);
        // manipulierte Liste
        const t = fn => { const c = JSON.parse(JSON.stringify(l)); fn(c); return JSON.stringify(c); };
        assert.throws(() => S.verifyList(t(c => { c.files['VRC-Nexus-9.6.0-Setup.exe'].sha256 = sha('evil'); }), {}, k.pub), /ungültig signiert/, 'Prüfsumme geändert');
        assert.throws(() => S.verifyList(t(c => { c.files['VRC-Nexus-9.6.0-Setup.exe'].size = 11; }), {}, k.pub), /ungültig signiert/, 'Größe geändert');
        assert.throws(() => S.verifyList(t(c => { c.files['evil.exe'] = { size: 1, sha256: sha('x') }; }), {}, k.pub), /ungültig signiert/, 'Datei hinzugefügt');
        assert.throws(() => S.verifyList(t(c => { delete c.files['VRC-Nexus-9.6.0-android.apk']; }), {}, k.pub), /ungültig signiert/, 'Datei entfernt');
        assert.throws(() => S.verifyList(t(c => { c.signed_at = '2026-12-05T10:00:00Z'; }), {}, k.pub), /ungültig signiert/, 'Zeit geändert');
        assert.throws(() => S.verifyList(t(c => { c.version = '9.7.0'; }), { version: '9.7.0' }, k.pub), /ungültig signiert/, 'Version umgeschrieben');
        assert.throws(() => S.verifyList(t(c => { c.files['a\tb'] = { size: 1, sha256: sha('x') }; }), {}, k.pub), /Dateiname/, 'Tab im Namen');
        assert.throws(() => S.verifyList(t(c => { c.v = 1; }), {}, k.pub), /ungültig/);
        assert.throws(() => S.verifyList('kein json', {}, k.pub), /ungültig/);
        // falscher Schlüssel, falsche Version/App (Rückstufung), Platzhalter
        assert.throws(() => S.verifyList(JSON.stringify(l), {}, k2.pub), /ungültig signiert/, 'fremder Schlüssel');
        assert.throws(() => S.verifyList(JSON.stringify(l), { version: '9.7.0' }, k.pub), /gehört nicht/, 'alte Liste als neue Version');
        assert.throws(() => S.verifyList(JSON.stringify(l), { app: 'd2-nexus' }, k.pub), /gehört nicht/);
        assert.throws(() => S.verifyList(JSON.stringify(l), {}, S.PLACEHOLDER), /kein Prüfschlüssel/);
        if (S.pinned()) assert.throws(() => S.verifyList(JSON.stringify(l), {}), /ungültig signiert/, 'eingebauter Schlüssel lehnt Test-Listen ab');
        // v1-Signatur kann nicht als Liste durchgehen (anderer Vorspann)
        assert.notStrictEqual(S.LIST_MAGIC, S.MAGIC);
    });

    test('9.6 Übergang: alte .sig bis 9.7, ab 9.8 nur die Liste', () => {
        assert.strictEqual(S.LEGACY_SIG_UNTIL, '9.7');
        for (const v of ['9.5.3', '9.6.0', '9.7.0', '9.7.12']) assert.ok(S.legacyWanted(v), v);
        for (const v of ['9.8.0', '9.10.0', '10.0.0', '2026.1204.1', '', 'x']) assert.ok(!S.legacyWanted(v), v);
    });

    test('9.6 Update-Download über die Liste: Datei/Liste manipuliert, fremder Schlüssel, fehlender Eintrag, Ersatz über .sig', async () => {
        const k = pair(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx96u-'));
        const name = 'VRC-Nexus-9.6.0-Setup.exe', body = crypto.randomBytes(6000);
        const base = 'https://github.com/x/releases/download/t/', url = base + name, listUrl = base + S.listName('9.6.0'), sigUrl = url + '.sig';
        const listOf = (files, key = k.priv, version = '9.6.0') => JSON.stringify(S.signList(key, { version, files }));
        const goodList = listOf({ [name]: { size: body.length, sha256: sha(body) }, 'VRC-Nexus-9.6.0-android.apk': { size: 5, sha256: sha('apk') } });
        const asset = { name, url, size: body.length, list: listUrl, sig: '' };
        const dl = (map, extra) => S.download(Object.assign({ asset, version: '9.6.0', dir, fetch: mockFetch(map), publicKey: k.pub }, extra || {}));
        const file = await dl({ [url]: body, [listUrl]: goodList });
        assert.ok(fs.readFileSync(file).equals(body)); fs.unlinkSync(file);
        // manipulierte Datei (gleiche Größe) und zu große Datei
        const evil = Buffer.from(body); evil[42] ^= 1;
        await assert.rejects(dl({ [url]: evil, [listUrl]: goodList }), /Prüfsumme passt nicht/);
        await assert.rejects(dl({ [url]: Buffer.concat([body, Buffer.from('x')]) }, { asset: Object.assign({}, asset, { size: 0 }), fetch: mockFetch({ [url]: Buffer.concat([body, Buffer.from('x')]), [listUrl]: goodList }) }), /größer als/);
        // manipulierte Liste: neue Prüfsumme für die böse Datei eingetragen, Signatur bleibt
        const forged = JSON.parse(goodList); forged.files[name].sha256 = sha(evil);
        await assert.rejects(dl({ [url]: evil, [listUrl]: JSON.stringify(forged) }), /ungültig signiert/);
        // falscher Schlüssel, falsche Version (Rückstufung), zu große Liste
        await assert.rejects(dl({ [url]: body, [listUrl]: listOf({ [name]: { size: body.length, sha256: sha(body) } }, pair().priv) }), /ungültig signiert/);
        await assert.rejects(dl({ [url]: body, [listUrl]: goodList }, { version: '9.7.0' }), /gehört nicht/);
        await assert.rejects(dl({ [url]: body, [listUrl]: 'x'.repeat(S.LIST_MAX + 1) }), /zu groß/);
        // fehlender Eintrag ohne .sig → abgelehnt
        const without = listOf({ 'VRC-Nexus-9.6.0-android.apk': { size: 5, sha256: sha('apk') } });
        await assert.rejects(dl({ [url]: body, [listUrl]: without }), /nicht in der Signaturliste/);
        // fehlender Eintrag, aber alte .sig vorhanden → Ersatzweg v1 (Übergang)
        const sig = JSON.stringify(S.sign(k.priv, { app: 'vrc-nexus', version: '9.6.0', file: name, size: body.length, sha256: sha(body) }));
        const f2 = await dl({ [url]: body, [listUrl]: without, [sigUrl]: sig }, { asset: Object.assign({}, asset, { sig: sigUrl }) });
        assert.ok(fs.readFileSync(f2).equals(body)); fs.unlinkSync(f2);
        // ungültige Liste + gültige .sig → trotzdem abgelehnt (kein Ausweichen bei Manipulation)
        await assert.rejects(dl({ [url]: body, [listUrl]: JSON.stringify(forged), [sigUrl]: sig }, { asset: Object.assign({}, asset, { sig: sigUrl }) }), /ungültig signiert/);
        // nur alte .sig (Release ≤ 9.5) → weiter wie bisher
        const f3 = await dl({ [url]: body, [sigUrl]: sig }, { asset: Object.assign({}, asset, { list: '', sig: sigUrl }) });
        fs.unlinkSync(f3);
        // weder Liste noch .sig
        await assert.rejects(dl({ [url]: body }, { asset: Object.assign({}, asset, { list: '' }) }), /keine Signatur/);
        await assert.rejects(dl({ [url]: body, [listUrl]: goodList }, { asset: Object.assign({}, asset, { list: 'http://x/l.json' }) }), /nicht https/);
        assert.deepStrictEqual(fs.readdirSync(dir), [], 'abgelehnte Dateien werden gelöscht');
        fs.rmSync(dir, { recursive: true, force: true });
    });

    test('9.6 Signier-Skript: Teil-Listen, eine Liste signieren, zusammenführen, Nachkontrolle, Übergangs-Schalter', () => {
        const k = pair(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx96s-'));
        const run = (args, env) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'update-sign.js')].concat(args), { env: Object.assign({}, process.env, { UPDATE_SIGNING_KEY: '', LEGACY_SIG: '' }, env || {}), encoding: 'utf8' });
        const a = path.join(dir, 'VRC-Nexus-9.6.0-Setup.exe'), b = path.join(dir, 'Nexus-Pet-1.2.apk');
        fs.writeFileSync(a, 'setup'); fs.writeFileSync(b, 'pet');
        const p1 = path.join(dir, 'p1.json'), p2 = path.join(dir, 'p2.json'), out = path.join(dir, 'liste.json');
        assert.strictEqual(run(['--piece', p1, a]).status, 0, 'Teil-Liste braucht keinen Schlüssel');
        assert.strictEqual(run(['--piece', p2, b]).status, 0);
        assert.deepStrictEqual(JSON.parse(fs.readFileSync(p1, 'utf8')).files, { 'VRC-Nexus-9.6.0-Setup.exe': { size: 5, sha256: sha('setup') } });
        const r = run(['--list', '--version', '9.6.0', '--out', out, p1]);
        assert.ok(r.status === 1 && /UPDATE_SIGNING_KEY fehlt/.test(r.stderr), 'ohne Schlüssel keine Liste');
        assert.ok(!fs.existsSync(out));
        // fremder Schlüssel passt nicht zum eingebauten → abgelehnt
        const r2 = run(['--list', '--version', '9.6.0', '--out', out, p1], { UPDATE_SIGNING_KEY: k.priv });
        assert.ok(r2.status === 1 && /(passt nicht|Platzhalter)/.test(r2.stderr));
        // --list-has mit fremd signierter Liste → Exit 1 (Nachkontrolle nutzt den eingebauten Schlüssel)
        fs.writeFileSync(out, JSON.stringify(S.signList(k.priv, { version: '9.6.0', files: JSON.parse(fs.readFileSync(p1, 'utf8')).files })));
        const r3 = run(['--list-has', out, '--version', '9.6.0', p1]);
        assert.strictEqual(r3.status, 1);
        // Übergangs-Schalter: --legacy-auto tut ab 9.8 nichts (auch ohne Schlüssel), bis 9.7 verlangt es den Schlüssel
        const r4 = run(['--version', '9.8.0', '--legacy-auto', a]);
        assert.ok(r4.status === 0 && /keine alten \.sig/.test(r4.stdout) && !fs.existsSync(a + '.sig'));
        const r5 = run(['--version', '9.6.0', '--legacy-auto', a]);
        assert.ok(r5.status === 1 && /UPDATE_SIGNING_KEY fehlt/.test(r5.stderr), '9.6 legt noch .sig an');
        const r6 = run(['--version', '9.6.0', '--legacy-auto', a], { LEGACY_SIG: '0' });
        assert.ok(r6.status === 0 && !fs.existsSync(a + '.sig'), 'LEGACY_SIG=0 unterdrückt');
        const r7 = run(['--version', '9.8.0', '--legacy-auto', a], { LEGACY_SIG: '1' });
        assert.ok(r7.status === 1 && /UPDATE_SIGNING_KEY fehlt/.test(r7.stderr), 'LEGACY_SIG=1 erzwingt');
        fs.rmSync(dir, { recursive: true, force: true });
    });

    test('9.6 Signier-Skript mit Test-Schlüssel: Zusammenführen behält alte Einträge, manipulierte alte Liste bricht ab', () => {
        // Das Skript prüft gegen den eingebauten öffentlichen Schlüssel – für diesen Test eine Kopie von backend/updsig.js mit Test-Schlüssel
        const k = pair(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx96m-'));
        fs.mkdirSync(path.join(dir, 'backend')); fs.mkdirSync(path.join(dir, 'scripts'));
        const src = fs.readFileSync(path.join(ROOT, 'backend', 'updsig.js'), 'utf8').replace(/const UPDATE_PUBKEY = '[^']*';/, "const UPDATE_PUBKEY = '" + k.pub + "';");
        assert.ok(src.includes(k.pub));
        fs.writeFileSync(path.join(dir, 'backend', 'updsig.js'), src);
        fs.copyFileSync(path.join(ROOT, 'scripts', 'update-sign.js'), path.join(dir, 'scripts', 'update-sign.js'));
        fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"9.6.0"}');
        const run = args => spawnSync(process.execPath, [path.join(dir, 'scripts', 'update-sign.js')].concat(args), { cwd: dir, env: Object.assign({}, process.env, { UPDATE_SIGNING_KEY: k.priv }), encoding: 'utf8' });
        const f = (n, c) => { const p = path.join(dir, n); fs.writeFileSync(p, c); return p; };
        const exe = f('VRC-Nexus-9.6.0-Setup.exe', 'exe-v1'), apk = f('VRC-Nexus-9.6.0-android.apk', 'apk'), watch = f('VRC-Nexus-Watch-9.6.0-wearos.apk', 'watch');
        const pw = path.join(dir, 'pw.json'), pa = path.join(dir, 'pa.json'), l1 = path.join(dir, 'l1.json'), l2 = path.join(dir, 'l2.json');
        assert.strictEqual(run(['--piece', pw, exe]).status, 0);
        assert.strictEqual(run(['--piece', pa, apk, watch]).status, 0);
        let r = run(['--list', '--version', '9.6.0', '--out', l1, pw]);
        assert.strictEqual(r.status, 0, r.stderr);
        // zweiter Workflow ergänzt seine Dateien, die des ersten bleiben erhalten
        r = run(['--list', '--version', '9.6.0', '--out', l2, '--merge', l1, pa]);
        assert.strictEqual(r.status, 0, r.stderr);
        const S2 = { verifyList: S.verifyList };
        const merged = S2.verifyList(fs.readFileSync(l2, 'utf8'), { version: '9.6.0' }, k.pub);
        assert.deepStrictEqual(Object.keys(merged.files).sort(), ['VRC-Nexus-9.6.0-Setup.exe', 'VRC-Nexus-9.6.0-android.apk', 'VRC-Nexus-Watch-9.6.0-wearos.apk']);
        assert.strictEqual(run(['--list-has', l2, '--version', '9.6.0', pw, pa]).status, 0, 'Nachkontrolle findet alles');
        assert.strictEqual(run(['--list-has', l1, '--version', '9.6.0', pa]).status, 1, 'Nachkontrolle meldet fehlende Einträge');
        // neu gebaute Datei ersetzt den alten Eintrag
        fs.writeFileSync(exe, 'exe-v2-longer'); assert.strictEqual(run(['--piece', pw, exe]).status, 0);
        r = run(['--list', '--version', '9.6.0', '--out', l2, '--merge', l2, pw]);
        assert.strictEqual(r.status, 0, r.stderr);
        assert.strictEqual(S.verifyList(fs.readFileSync(l2, 'utf8'), {}, k.pub).files['VRC-Nexus-9.6.0-Setup.exe'].sha256, sha('exe-v2-longer'));
        // manipulierte vorhandene Liste → Abbruch statt still zu übernehmen
        const bad = JSON.parse(fs.readFileSync(l2, 'utf8')); bad.files['VRC-Nexus-9.6.0-android.apk'].sha256 = sha('evil'); fs.writeFileSync(l1, JSON.stringify(bad));
        r = run(['--list', '--version', '9.6.0', '--out', path.join(dir, 'l3.json'), '--merge', l1, pw]);
        assert.ok(r.status === 1 && /NICHT übernommen/.test(r.stderr));
        // Liste einer anderen Version → neu beginnen
        r = run(['--list', '--version', '9.6.1', '--out', path.join(dir, 'l4.json'), '--merge', l2, pa]);
        assert.strictEqual(r.status, 0, r.stderr);
        assert.deepStrictEqual(Object.keys(S.verifyList(fs.readFileSync(path.join(dir, 'l4.json'), 'utf8'), { version: '9.6.1' }, k.pub).files).length, 2);
        // alte .sig nur bis 9.7
        assert.strictEqual(run(['--version', '9.7.0', '--legacy-auto', apk]).status, 0);
        assert.ok(S.verify(fs.readFileSync(apk + '.sig', 'utf8'), { app: 'vrc-nexus', version: '9.7.0', file: path.basename(apk), size: 3, sha256: sha('apk') }, k.pub));
        fs.rmSync(dir, { recursive: true, force: true });
    });

    test('9.6 Auto-Update: Release nur mit Signaturliste wird gefunden, Liste ohne Setup → älteres Release', async () => {
        const http = require('http');
        const { openDatabase } = require('../backend/db');
        const k = pair();
        const base = 'https://github.com/x/releases/download/';
        const asset = (t, n, size = 10) => ({ name: n, size, browser_download_url: base + t + '/' + n });
        const lists = {
            [base + 'b/' + S.listName('2099.5.0')]: JSON.stringify(S.signList(k.priv, { version: '2099.5.0', files: { 'VRC-Nexus-2099.5.0-android.apk': { size: 10, sha256: sha('a') } } })),   // Setup fehlt noch
            [base + 'a/' + S.listName('2099.4.0')]: JSON.stringify(S.signList(k.priv, { version: '2099.4.0', files: { 'VRC-Nexus-2099.4.0-Setup.exe': { size: 10, sha256: sha('s') } } })),
        };
        const releases = [
            { tag_name: 'vrc-nexus-v2099.5.0', draft: false, prerelease: false, assets: [asset('b', 'VRC-Nexus-2099.5.0-Setup.exe'), asset('b', S.listName('2099.5.0'), 300)] },
            { tag_name: 'vrc-nexus-v2099.4.0', draft: false, prerelease: false, assets: [asset('a', 'VRC-Nexus-2099.4.0-Setup.exe'), asset('a', S.listName('2099.4.0'), 300)] },
        ];
        const srv = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(req.url.startsWith('/repos/ghostnode-labs/vrc_nexus/releases') ? releases : [])); });
        await new Promise(r => srv.listen(0, '127.0.0.1', r));
        process.env.NEXUS_UPDATE_API = 'http://127.0.0.1:' + srv.address().port;
        try {
            const { NexusApp } = require('../backend/app');
            const calls = [];
            const app = new NexusApp({ db: await openDatabase(null), crypt: { encrypt: s => s, decrypt: s => s }, host: { userData: os.tmpdir(), installUpdate: async (a, p, v) => { calls.push([a.setup.list, a.setup.sig, v]); } } });
            app.game.osc.stopListen();
            app.updater.fetchImpl = mockFetch(lists); app.updater.publicKey = k.pub;
            let st = await app.updater.check();
            assert.strictEqual(st.version, '2099.4.0', 'Liste von 2099.5.0 enthält das Setup noch nicht');
            await app.updater.install();
            assert.deepStrictEqual(calls[0], [base + 'a/' + S.listName('2099.4.0'), '', '2099.4.0']);
            // jetzt ist das Setup von 2099.5.0 in der Liste
            lists[base + 'b/' + S.listName('2099.5.0')] = JSON.stringify(S.signList(k.priv, { version: '2099.5.0', files: { 'VRC-Nexus-2099.5.0-Setup.exe': { size: 10, sha256: sha('s') } } }));
            app.updater.busy = false;
            st = await app.updater.check();
            assert.strictEqual(st.version, '2099.5.0');
            // fremd signierte Liste → nicht angeboten
            lists[base + 'b/' + S.listName('2099.5.0')] = JSON.stringify(S.signList(pair().priv, { version: '2099.5.0', files: { 'VRC-Nexus-2099.5.0-Setup.exe': { size: 10, sha256: sha('s') } } }));
            st = await app.updater.check();
            assert.strictEqual(st.version, '2099.4.0');
            app.tools.stop();
        } finally { srv.close(); delete process.env.NEXUS_UPDATE_API; }
    });

    test('9.6 CI-Skript siglist-publish.sh: zwei Workflows ergänzen nacheinander dieselbe Liste (gh als Attrappe)', () => {
        if (process.platform === 'win32') return;   // Bash-Skript läuft in CI nur auf Linux
        const k = pair(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx96p-'));
        for (const d of ['backend', 'scripts', 'bin', 'release']) fs.mkdirSync(path.join(dir, d));
        fs.writeFileSync(path.join(dir, 'backend', 'updsig.js'), fs.readFileSync(path.join(ROOT, 'backend', 'updsig.js'), 'utf8').replace(/const UPDATE_PUBKEY = '[^']*';/, "const UPDATE_PUBKEY = '" + k.pub + "';"));
        for (const f of ['update-sign.js', 'siglist-publish.sh']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
        fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"9.6.0"}');
        // gh-Attrappe: Release = Ordner „release“
        const rel = path.join(dir, 'release');
        fs.writeFileSync(path.join(dir, 'bin', 'gh'), '#!/usr/bin/env bash\nREL="' + rel + '"\n' +
            'case "$1 $2" in\n' +
            '  "release view") ls "$REL" ;;\n' +
            '  "release download") shift 2; P=""; D=""; while [ $# -gt 0 ]; do case "$1" in -p) P="$2"; shift 2;; -D) D="$2"; shift 2;; *) shift;; esac; done; mkdir -p "$D"; cp "$REL/$P" "$D/" ;;\n' +
            '  "release upload") for a in "$@"; do [ -f "$a" ] && cp "$a" "$REL/"; done ;;\n' +
            '  *) exit 9 ;;\nesac\n', { mode: 0o755 });
        const f = (n, c) => { const p = path.join(dir, n); fs.writeFileSync(p, c); return p; };
        const env = Object.assign({}, process.env, { UPDATE_SIGNING_KEY: k.priv, REPO: 'x/y', SIGLIST_WAIT: '0', PATH: path.join(dir, 'bin') + path.delimiter + process.env.PATH });
        const node = args => spawnSync(process.execPath, [path.join(dir, 'scripts', 'update-sign.js')].concat(args), { env, encoding: 'utf8' });
        const pub = args => spawnSync('bash', [path.join(dir, 'scripts', 'siglist-publish.sh'), 'vrc-nexus-v9.6.0', '9.6.0'].concat(args), { env, encoding: 'utf8' });
        const p1 = path.join(dir, 'p1.json'), p2 = path.join(dir, 'p2.json');
        assert.strictEqual(node(['--piece', p1, f('VRC-Nexus-9.6.0-Setup.exe', 'exe'), f('VRC-Nexus.streamDeckPlugin', 'sd')]).status, 0);
        assert.strictEqual(node(['--piece', p2, f('VRC-Nexus-9.6.0-android.apk', 'apk'), f('Nexus-Pet-1.0.apk', 'pet')]).status, 0);
        let r = pub([p1]);
        assert.strictEqual(r.status, 0, r.stdout + r.stderr);
        r = pub([p2, path.join(dir, 'fehlt.json')]);
        assert.strictEqual(r.status, 0, r.stdout + r.stderr);
        const l = S.verifyList(fs.readFileSync(path.join(rel, S.listName('9.6.0')), 'utf8'), { version: '9.6.0' }, k.pub);
        assert.deepStrictEqual(Object.keys(l.files).sort(), ['Nexus-Pet-1.0.apk', 'VRC-Nexus-9.6.0-Setup.exe', 'VRC-Nexus-9.6.0-android.apk', 'VRC-Nexus.streamDeckPlugin']);
        // manipulierte Liste am Release → Abbruch, nichts wird überschrieben
        const bad = JSON.parse(fs.readFileSync(path.join(rel, S.listName('9.6.0')), 'utf8')); bad.files['Nexus-Pet-1.0.apk'].size = 99;
        fs.writeFileSync(path.join(rel, S.listName('9.6.0')), JSON.stringify(bad));
        r = pub([p1]);
        assert.notStrictEqual(r.status, 0);
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(rel, S.listName('9.6.0')), 'utf8')).files['Nexus-Pet-1.0.apk'].size, 99, 'nicht überschrieben');
        // ohne Teil-Listen: nichts tun
        assert.strictEqual(pub([]).status, 0);
        fs.rmSync(dir, { recursive: true, force: true });
    });
};

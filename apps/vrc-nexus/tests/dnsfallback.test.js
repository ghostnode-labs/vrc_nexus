'use strict';
/* 9.7.x – DNS-Ausweichweg (backend/dnsfallback.js): nur Attrappen – DNS wird simuliert, Server laufen lokal auf 127.0.0.1 mit einem
 * zur Testzeit erzeugten Zertifikat für einen Test-Namen (.invalid, nie echt auflösbar). Kein echter GhostNode-Server, kein echtes DNS.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const https = require('https');
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const D = require('../backend/dnsfallback');
const { selfSigned } = require('./selfcert');

const NAME = 'gn-test.invalid';
const S = Symbol.for('undici.globalDispatcher.1');
const nxdomain = h => Object.assign(new Error('getaddrinfo ENOTFOUND ' + h), { code: 'ENOTFOUND', hostname: h });

/** DNS-Attrappe: map Name → Adresse oder Fehlercode; zählt Aufrufe */
function fakeDns(map) {
    const f = (h, opt, cb) => {
        f.calls.push(h);
        const v = map[h];
        process.nextTick(() => {
            if (!v || /^E/.test(v)) return cb(v ? Object.assign(new Error(v), { code: v }) : nxdomain(h));
            if (opt && opt.all) return cb(null, [{ address: v, family: net.isIP(v) }]);
            cb(null, v, net.isIP(v));
        });
    };
    f.calls = [];
    return f;
}
const lk = (inst, h, opt) => new Promise(res => inst.lookup(h, opt || {}, (err, a, fam) => res({ err, a, fam })));

/** HTTPS-Server mit Zertifikat für cn auf 127.0.0.1; antwortet mit Host-Kopfzeile + SNI; kann WebSocket (eine Textnachricht) */
async function tlsServer(cn, bind = '127.0.0.1', port = 0) {
    const c = selfSigned(cn);
    const seen = [];
    const srv = https.createServer({ key: c.key, cert: c.cert }, (req, res) => {
        seen.push({ host: req.headers.host, sni: req.socket.servername });
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, sni: req.socket.servername }));
    });
    srv.on('upgrade', (req, sock) => {
        seen.push({ host: req.headers.host, sni: sock.servername, ws: true });
        const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
        const msg = Buffer.from('hallo');
        sock.write(Buffer.concat([Buffer.from([0x81, msg.length]), msg]));
        sock.on('error', () => {});
    });
    const socks = new Set();
    srv.on('connection', s => { socks.add(s); s.on('close', () => socks.delete(s)); });
    await new Promise((r, j) => { srv.once('error', j); srv.listen(port, bind, r); });
    return { srv, port: srv.address().port, ca: c.cert, seen, close: () => new Promise(r => { for (const s of socks) s.destroy(); srv.close(() => r()); }) };
}
const agentWith = (inst, ca) => new (globalThis[S] || (void globalThis.WebSocket, globalThis[S])).constructor({ connect: { lookup: inst.lookup, ca } });
const wsOpen = (url, opts) => new Promise((res, rej) => {
    const ws = new WebSocket(url, opts);
    const t = setTimeout(() => { try { ws.close(); } catch (e) { /* egal */ } rej(new Error('Zeit')); }, 5000);
    ws.onmessage = ev => { clearTimeout(t); try { ws.close(); } catch (e) { /* egal */ } res(String(ev.data)); };
    ws.onerror = () => { clearTimeout(t); rej(new Error('ws-Fehler')); };
});

module.exports = function (test) {
    test('DNS-Ausweichweg: Positivliste, eingebaute IP, nur echte DNS-Fehler', async () => {
        assert.ok(D.HOSTS.includes('ghostnode-labs.dev') && D.HOSTS.includes('hr.ghostnode-labs.dev'));
        assert.ok(D.IPS.includes('45.93.249.81'));
        assert.ok(D.HOSTS.every(h => !/[*]/.test(h)), 'keine Platzhalter');
        assert.deepStrictEqual(D.parseIps('45.93.249.81, kaputt ;::1  999.1.1.1'), ['45.93.249.81', '::1']);
        const logs = [];
        const dnsF = fakeDns({ 'ok.invalid': '127.0.0.9', [NAME]: 'ENOTFOUND', 'busy.invalid': 'EAI_AGAIN', 'weird.invalid': 'EINVAL' });
        const inst = D.create({ hosts: [NAME, 'ok.invalid', 'busy.invalid', 'weird.invalid'], ips: ['127.0.0.1'], resolve: dnsF, log: m => logs.push(m) });
        // DNS geht → Ergebnis von DNS, keine Umleitung
        let r = await lk(inst, 'ok.invalid');
        assert.strictEqual(r.a, '127.0.0.9'); assert.strictEqual(inst.status().active, false);
        // NXDOMAIN → Ausweich-IP (einzeln und all:true wie bei autoSelectFamily)
        r = await lk(inst, NAME); assert.ifError(r.err); assert.strictEqual(r.a, '127.0.0.1'); assert.strictEqual(r.fam, 4);
        const all = await new Promise(res => inst.lookup(NAME.toUpperCase() + '.', { all: true }, (e, l) => res(l)));
        assert.deepStrictEqual(all, [{ address: '127.0.0.1', family: 4 }]);
        r = await lk(inst, 'busy.invalid'); assert.strictEqual(r.a, '127.0.0.1', 'EAI_AGAIN gilt auch');
        // anderer Fehler → durchreichen
        r = await lk(inst, 'weird.invalid'); assert.strictEqual(r.err.code, 'EINVAL');
        // nur IPv6 gewünscht, aber nur IPv4 eingebaut → DNS-Fehler bleibt
        const inst6 = D.create({ hosts: ['x.invalid'], ips: ['127.0.0.1'], resolve: fakeDns({}) });
        r = await lk(inst6, 'x.invalid', { family: 6 }); assert.strictEqual(r.err.code, 'ENOTFOUND');
        // Name nicht in der Positivliste → nie umleiten
        r = await lk(inst, 'fremd.invalid'); assert.strictEqual(r.err.code, 'ENOTFOUND');
        assert.strictEqual(logs.length, 1, 'Hinweis nur einmal im Log');
        assert.match(logs[0], /DNS-Ausweichweg aktiv \(Server per IP, Zertifikat geprüft\)/);
        const st = inst.status();
        assert.strictEqual(st.active, true); assert.ok(st.hosts.some(h => h.host === NAME && h.code === 'ENOTFOUND'));
        assert.ok(!JSON.stringify(st).includes('127.0.0.1'), 'Diagnose ohne IP nötig');
    });

    test('DNS-Ausweichweg: 5 min merken, danach wieder DNS; Erholung schaltet zurück', async () => {
        let t = 1e12;
        const map = { [NAME]: 'ENOTFOUND' };
        const dnsF = fakeDns(map);
        const inst = D.create({ hosts: [NAME], ips: ['127.0.0.1'], resolve: dnsF, now: () => t, log: () => {} });
        const ch = []; inst.onChange(a => ch.push(a));
        await lk(inst, NAME); assert.strictEqual(dnsF.calls.length, 1);
        await lk(inst, NAME); assert.strictEqual(dnsF.calls.length, 1, 'innerhalb der 5 min kein erneutes Warten auf DNS');
        t += D.HOLD_MS + 1;
        map[NAME] = '127.0.0.7';
        const r = await lk(inst, NAME);
        assert.strictEqual(dnsF.calls.length, 2); assert.strictEqual(r.a, '127.0.0.7', 'nach Erholung normales DNS');
        assert.strictEqual(inst.status().active, false);
        assert.deepStrictEqual(ch, [true, false]);
    });

    test('DNS-Ausweichweg: NEXUS_FALLBACK_IP nur gültige IPs', () => {
        const old = process.env.NEXUS_FALLBACK_IP;
        try {
            process.env.NEXUS_FALLBACK_IP = 'evil.example, 10.0.0.5';
            assert.deepStrictEqual(D.create().ips(), ['10.0.0.5']);
            process.env.NEXUS_FALLBACK_IP = 'nur-unsinn';
            assert.deepStrictEqual(D.create().ips(), D.IPS);
        } finally { if (old === undefined) delete process.env.NEXUS_FALLBACK_IP; else process.env.NEXUS_FALLBACK_IP = old; }
    });

    test('DNS-Ausweichweg: fetch über TLS – Verbindung zur IP, SNI/Host/Zertifikat auf dem Namen; falsches Zertifikat abgelehnt', async () => {
        const good = await tlsServer(NAME);
        const bad = await tlsServer('falsch.invalid');
        try {
            const inst = D.create({ hosts: [NAME], ips: ['127.0.0.1'], resolve: fakeDns({}), log: () => {} });
            const r = await fetch('https://' + NAME + ':' + good.port + '/x', { dispatcher: agentWith(inst, good.ca) });
            assert.strictEqual(r.status, 200);
            const j = await r.json();
            assert.strictEqual(j.sni, NAME, 'SNI = Name, nicht IP');
            assert.strictEqual(good.seen[0].host, NAME + ':' + good.port, 'Host-Kopfzeile = Name');
            // ohne vertrauenswürdige CA → abgelehnt (Prüfung bleibt an)
            await assert.rejects(fetch('https://' + NAME + ':' + good.port + '/x', { dispatcher: agentWith(inst, undefined) }),
                e => /SELF_SIGNED|UNABLE_TO|CERT/i.test(String(e.cause && e.cause.code)));
            // Server unter der IP hat ein Zertifikat für einen anderen Namen → abgelehnt, obwohl dessen CA vertraut wird
            await assert.rejects(fetch('https://' + NAME + ':' + bad.port + '/x', { dispatcher: agentWith(inst, bad.ca) }),
                e => /ALTNAME|CERT/i.test(String(e.cause && e.cause.code)));
            assert.strictEqual(bad.seen.length, 0, 'keine Anfrage über die falsche Verbindung');
            // DNS geht → keine Umleitung (Ausweich-IP 127.0.0.3 hört nicht; DNS zeigt auf 127.0.0.1)
            const ok = D.create({ hosts: [NAME], ips: ['127.0.0.3'], resolve: fakeDns({ [NAME]: '127.0.0.1' }), log: () => {} });
            const r2 = await fetch('https://' + NAME + ':' + good.port + '/y', { dispatcher: agentWith(ok, good.ca) });
            assert.strictEqual(r2.status, 200); assert.strictEqual(ok.status().active, false);
            // Name nicht in der Positivliste → kein Rückfall, DNS-Fehler bleibt
            const other = D.create({ hosts: ['anders.invalid'], ips: ['127.0.0.1'], resolve: fakeDns({}), log: () => {} });
            await assert.rejects(fetch('https://' + NAME + ':' + good.port + '/z', { dispatcher: agentWith(other, good.ca) }),
                e => String(e.cause && e.cause.code) === 'ENOTFOUND');
        } finally { await good.close(); await bad.close(); }
    });

    test('DNS-Ausweichweg: install() stellt globales fetch und WebSocket um (Zertifikat geprüft)', async () => {
        const good = await tlsServer(NAME);
        void globalThis.WebSocket;
        const before = globalThis[S];
        const inst = D.create({ hosts: [NAME], ips: ['127.0.0.1'], resolve: fakeDns({}), log: () => {} });
        try {
            assert.strictEqual(D.install(inst, { ca: good.ca }), true);
            assert.notStrictEqual(globalThis[S], before);
            assert.strictEqual(https.globalAgent.options.lookup, inst.lookup);
            const r = await fetch('https://' + NAME + ':' + good.port + '/g');
            assert.strictEqual(r.status, 200);
            const msg = await wsOpen('wss://' + NAME + ':' + good.port + '/live/ws');
            assert.strictEqual(msg, 'hallo');
            const w = good.seen.find(x => x.ws);
            assert.ok(w && w.sni === NAME && w.host === NAME + ':' + good.port, 'WebSocket: SNI und Host auf dem Namen');
            // WebSocket mit falschem Zertifikat → kein Aufbau
            const bad = await tlsServer('falsch.invalid');
            try { await assert.rejects(wsOpen('wss://' + NAME + ':' + bad.port + '/live/ws')); assert.ok(!bad.seen.some(x => x.ws)); }
            finally { await bad.close(); }
        } finally {
            D._uninstall();
            assert.strictEqual(globalThis[S], before);
            assert.ok(!https.globalAgent.options.lookup);
            await good.close();
        }
    });

    test('DNS-Ausweichweg: Chromium-Tunnel nur für die Positivliste, TLS Ende-zu-Ende', async () => {
        const good = await tlsServer(NAME);
        const inst = D.create({ hosts: [NAME], ips: ['127.0.0.1'], resolve: fakeDns({}), log: () => {} });
        const tun = await D.tunnel(inst, { connect: (port, host) => net.connect({ port: good.port, host, lookup: inst.lookup }) });
        const ask = line => new Promise((res, rej) => {
            const s = net.connect(tun.port, '127.0.0.1');
            let b = '';
            s.on('data', d => { b += d.toString('latin1'); if (b.includes('\r\n\r\n')) res({ s, head: b }); });
            s.on('error', rej); s.on('end', () => res({ s, head: b }));
            s.write(line + '\r\nHost: x\r\n\r\n');
        });
        try {
            const pac = D.pac(tun.port, inst);
            assert.match(pac, /gn-test\.invalid/); assert.match(pac, /"DIRECT"/); assert.match(pac, new RegExp('PROXY 127\\.0\\.0\\.1:' + tun.port));
            for (const l of ['CONNECT fremd.invalid:443 HTTP/1.1', 'CONNECT ' + NAME + ':22 HTTP/1.1', 'GET http://' + NAME + '/ HTTP/1.1']) {
                const { s, head } = await ask(l); s.destroy();
                assert.match(head, /^HTTP\/1\.1 403/, l);
            }
            const { s, head } = await ask('CONNECT ' + NAME + ':443 HTTP/1.1');
            assert.match(head, /^HTTP\/1\.1 200/);
            const body = await new Promise((res, rej) => {
                const t = tls.connect({ socket: s, servername: NAME, ca: good.ca }, () => t.write('GET /t HTTP/1.1\r\nHost: ' + NAME + '\r\nConnection: close\r\n\r\n'));
                let b = ''; t.on('data', d => { b += d; }); t.on('end', () => res(b)); t.on('error', rej);
            });
            assert.match(body, /^HTTP\/1\.1 200/); assert.match(body, /"sni":"gn-test\.invalid"/);
            // gleicher Tunnel, falscher Name im Zertifikat → Client lehnt ab
            const bad = await tlsServer('falsch.invalid');
            const tun2 = await D.tunnel(inst, { connect: (port, host) => net.connect({ port: bad.port, host, lookup: inst.lookup }) });
            try {
                const s2 = await new Promise((res, rej) => { const x = net.connect(tun2.port, '127.0.0.1', () => x.write('CONNECT ' + NAME + ':443 HTTP/1.1\r\n\r\n')); x.once('data', () => res(x)); x.on('error', rej); });
                await assert.rejects(new Promise((res, rej) => { const t = tls.connect({ socket: s2, servername: NAME, ca: bad.ca }, res); t.on('error', rej); }), e => /ALTNAME/.test(e.code));
            } finally { await tun2.close(); await bad.close(); }
        } finally { await tun.close(); await good.close(); }
    });

    test('DNS-Ausweichweg: Login-Weg nimmt zuerst die Login-IP, bei Verbindungsfehler die normale; sonst nie die Login-IP', async () => {
        assert.deepStrictEqual(D.LOGIN_IPS, ['45.81.234.104']);
        assert.ok(!D.IPS.includes('45.81.234.104'), 'normale Verbindungen nie über die Login-IP');
        const old = process.env.NEXUS_FALLBACK_IP; delete process.env.NEXUS_FALLBACK_IP;
        try { assert.deepStrictEqual(D.loginIps(D.create()), ['45.81.234.104', '45.93.249.81']); }
        finally { if (old !== undefined) process.env.NEXUS_FALLBACK_IP = old; }
        const main = D.create({ hosts: ['ghostnode-labs.dev'], resolve: fakeDns({}), log: () => {} });
        const r = await lk(main, 'ghostnode-labs.dev'); assert.strictEqual(r.a, '45.93.249.81');
        const all = await new Promise(res => main.lookup('ghostnode-labs.dev', { all: true }, (e, l) => res(l)));
        assert.ok(!all.some(x => x.address === '45.81.234.104'), 'lookup liefert nie die Login-IP');
        // Login-Tunnel: „Login-IP“ 127.0.0.2, „normale IP“ 127.0.0.1, gleicher Port
        const login = await tlsServer(NAME, '127.0.0.2');
        const normal = await tlsServer(NAME, '127.0.0.1', login.port);
        const inst = D.create({ hosts: [NAME], ips: ['127.0.0.1'], resolve: fakeDns({}), log: () => {} });
        const tun = await D.tunnel(inst, { targets: () => ['127.0.0.2', '127.0.0.1'], dialPort: login.port, connectTimeout: 3000 });
        const get = (ca) => new Promise((res, rej) => {
            const s = net.connect(tun.port, '127.0.0.1', () => s.write('CONNECT ' + NAME + ':443 HTTP/1.1\r\n\r\n'));
            s.on('error', rej);
            s.once('data', d => {
                if (!/^HTTP\/1\.1 200/.test(String(d))) { s.destroy(); return res(String(d)); }
                const t = tls.connect({ socket: s, servername: NAME, ca }, () => t.write('GET /l HTTP/1.1\r\nHost: ' + NAME + '\r\nConnection: close\r\n\r\n'));
                let b = ''; t.on('data', x => { b += x; }); t.on('end', () => res(b)); t.on('error', rej);
            });
        });
        try {
            assert.match(await get(login.ca), /^HTTP\/1\.1 200/);
            assert.strictEqual(login.seen.length, 1, 'zuerst die Login-IP'); assert.strictEqual(normal.seen.length, 0);
            await login.close();   // Login-IP nicht erreichbar → normale IP
            assert.match(await get(normal.ca), /^HTTP\/1\.1 200/);
            assert.strictEqual(normal.seen.length, 1);
            // Zertifikat weiter auf den Namen geprüft: falsche CA → abgelehnt
            await assert.rejects(get(login.ca));
        } finally { await tun.close(); await normal.close(); }
        // keine IP erreichbar → 502
        const tun2 = await D.tunnel(inst, { targets: () => ['127.0.0.2'], dialPort: login.port });
        try {
            const head = await new Promise((res, rej) => { const s = net.connect(tun2.port, '127.0.0.1', () => s.write('CONNECT ' + NAME + ':443 HTTP/1.1\r\n\r\n')); let b = ''; s.on('data', d => { b += d; }); s.on('close', () => res(b)); s.on('error', rej); });
            assert.match(head, /^HTTP\/1\.1 502/);
        } finally { await tun2.close(); }
    });

    test('DNS-Ausweichweg (Prüfbefunde): Ablauf meldet „aus“, Tunnel begrenzt, Proxy-/Paket-Schutz in main.js', async () => {
        // G1: 15 min ohne Nutzung → status()/tick melden „aus“, ohne neue DNS-Anfrage
        let t = 1e12;
        const inst = D.create({ hosts: [NAME], ips: ['127.0.0.1'], resolve: fakeDns({}), now: () => t, log: () => {} });
        const ch = []; inst.onChange(a => ch.push(a));
        await lk(inst, NAME); assert.deepStrictEqual(ch, [true]);
        t += 3 * D.HOLD_MS + 1;
        assert.strictEqual(inst.status().active, false); assert.deepStrictEqual(ch, [true, false], 'Ablauf meldet aus');
        // G4: höchstens 64 Verbindungen
        const tun = await D.tunnel(inst); try { assert.strictEqual(tun.server.maxConnections, 64); } finally { await tun.close(); }
        // G5: Info für die Diagnose
        inst.setInfo({ installed: true, chromium: 'proxy' });
        assert.strictEqual(inst.status().installed, true); assert.strictEqual(inst.status().chromium, 'proxy');
        // M1/G2/G6/G7: Quelltext von main.js (ohne Electron)
        const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8');
        assert.ok(src.indexOf("if (app.isPackaged) delete process.env.NEXUS_FALLBACK_IP") < src.indexOf("require('./backend/dnsfallback')"), 'G6 vor dem Laden');
        assert.match(src, /resolveProxy\('https:\/\/api\.vrchat\.cloud\/'\)/); assert.match(src, /hasSwitch\(k\)/);
        assert.match(src, /'proxy-server', 'proxy-pac-url'/);
        assert.match(src, /dnsChain = dnsChain\.then/);
        assert.match(src, /setInfo\(\{ installed: DNSFB_READY \}\)/);
    });

    test('DNS-Ausweichweg: Diagnose zeigt die Zeile nur, wenn er greift', async () => {
        const { Diag } = require('../backend/diag');
        const app = { settings: { all: () => ({}), get: () => '' }, db: { size: () => 0 } };
        let r = await new Diag(app).run({ net: false });
        assert.ok(!r.checks.some(c => c.k === 'dns_fb'));
        D.default._held.set('ghostnode-labs.dev', { until: Date.now() + 1000, used: Date.now(), code: 'ENOTFOUND' });
        try {
            r = await new Diag(app).run({ net: false });
            const c = r.checks.find(x => x.k === 'dns_fb');
            assert.ok(c, 'Zeile vorhanden');
            assert.strictEqual(c.text, 'DNS-Ausweichweg aktiv (Server per IP, Zertifikat geprüft)');
            assert.match(c.tip, /Zertifikat/);
            assert.ok(!/45\.93/.test(new Diag(app).text(r)), 'keine IP im Bericht');
            D.default.setInfo({ installed: true, chromium: 'proxy' });
            r = await new Diag(app).run({ net: false });
            assert.strictEqual(r.checks.find(x => x.k === 'dns_fb_ready').text, 'DNS-Ausweichweg verfügbar: ja');
            assert.ok(r.checks.some(x => x.k === 'dns_fb_proxy'), 'Proxy vermerkt');
            D.default.setInfo({ installed: false, chromium: '' });
            r = await new Diag(app).run({ net: false });
            assert.strictEqual(r.checks.find(x => x.k === 'dns_fb_ready').text, 'DNS-Ausweichweg verfügbar: nein');
            assert.ok(!r.checks.some(x => x.k === 'dns_fb_proxy'));
        } finally { D.default._held.clear(); D.default.setInfo({ installed: undefined, chromium: '' }); }
    });
};

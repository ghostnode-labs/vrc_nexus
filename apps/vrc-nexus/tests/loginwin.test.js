'use strict';
/* 9.7.x – GhostNode-Anmeldung bei DNS-Ausfall im App-Fenster (backend/loginwin.js): nur Attrappen, kein Electron, kein Server.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const { EventEmitter } = require('events');
const L = require('../backend/loginwin');
const D = require('../backend/dnsfallback');

const AUTH = 'https://ghostnode-labs.dev/oauth.php?r=authorize&response_type=code&client_id=gnc_x&redirect_uri=' + encodeURIComponent('http://127.0.0.1:53111/callback') + '&scope=read&state=abc&code_challenge=x&code_challenge_method=S256';
const fbOf = on => ({ status: () => ({ active: on }), isListed: h => D.HOSTS.includes(String(h).toLowerCase()) });

/** Electron-Attrappe: zeichnet Fenster, Ansichten, Sitzungen und Ereignis-Handler auf */
function fakeElectron() {
    const made = { sessions: {}, views: [], wins: [] };
    class WC extends EventEmitter {
        constructor(p) { super(); this.prefs = p; this.loaded = []; this.stopped = 0; this.session = made.sessions[p && p.partition] || { other: true }; made.onCreate && made.onCreate(this); }
        getType() { return 'window'; }
        setWindowOpenHandler(fn) { this.openHandler = fn; }
        loadURL(u) { this.loaded.push(u); return Promise.resolve(); }
        stop() { this.stopped++; } close() { this.closed = true; }
    }
    class WebContentsView { constructor(o) { this.opts = o; this.webContents = new WC(o.webPreferences); made.views.push(this); } setBounds(b) { this.bounds = b; } }
    class BaseWindow extends EventEmitter {
        constructor(o) { super(); this.opts = o; this.title = o.title; this.children = []; this.contentView = { addChildView: v => this.children.push(v) }; made.wins.push(this); }
        getContentBounds() { return { x: 0, y: 0, width: 500, height: 700 }; } setTitle(t) { this.title = t; } close() { this.emit('closed'); } isDestroyed() { return false; } focus() {}
    }
    const session = { fromPartition: (p, o) => { const s = new EventEmitter(); Object.assign(s, { p, o, setPermissionRequestHandler(f) { s.perm = f; }, setPermissionCheckHandler(f) { s.check = f; }, setDevicePermissionHandler() {}, setSpellCheckerEnabled() {}, setProxy(c) { s.proxy = c; return Promise.resolve(); }, clearStorageData() { s.cleared = true; }, clearCache() {} }); made.sessions[p] = s; return s; } };
    return { E: { BaseWindow, WebContentsView, session }, made };
}

module.exports = function (test) {
    test('Anmeldung bei DNS-Ausfall: System-Browser oder App-Fenster', () => {
        assert.strictEqual(L.decide(AUTH, fbOf(false)), 'browser', 'DNS normal → System-Browser (RFC 8252)');
        assert.strictEqual(L.decide(AUTH, fbOf(true)), 'window', 'Ausweichweg aktiv → App-Fenster');
        assert.strictEqual(L.decide(AUTH, { status: () => ({ active: true, chromium: 'proxy' }), isListed: () => true }), 'browser', 'Proxy eingestellt → nie am Proxy vorbei');
        assert.strictEqual(L.decide('https://evil.example/oauth.php', fbOf(true)), 'browser', 'fremder Host nie im App-Fenster');
        assert.strictEqual(L.decide('http://ghostnode-labs.dev/oauth.php', fbOf(true)), 'browser', 'kein http');
        assert.strictEqual(L.decide('https://ghostnode-labs.dev:8443/x', fbOf(true)), 'browser', 'kein fremder Port');
        assert.strictEqual(L.decide('https://u:p@ghostnode-labs.dev/x', fbOf(true)), 'browser');
        assert.strictEqual(L.decide('kaputt', fbOf(true)), 'browser');
        assert.strictEqual(L.decide(AUTH, { status() { throw new Error('x'); }, isListed: () => true }), 'browser');
        // echte Instanz: nur wenn der Ausweichweg wirklich greift
        assert.strictEqual(L.decide(AUTH, D.default), 'browser');
    });

    test('Anmeldefenster: Navigation nur Positivliste + Loopback-Rücksprung', () => {
        const fb = fbOf(true), r = L.redirectOf(AUTH);
        assert.deepStrictEqual(r, { origin: 'http://127.0.0.1:53111', path: '/callback' });
        assert.strictEqual(L.redirectOf(AUTH.replace(encodeURIComponent('http://127.0.0.1:53111/callback'), encodeURIComponent('http://evil.example:53111/callback'))), null);
        assert.strictEqual(L.redirectOf(AUTH.replace(encodeURIComponent('/callback'), encodeURIComponent('/x'))), null);
        for (const ok of [AUTH, 'https://ghostnode-labs.dev/login.php?next=x', 'https://www.ghostnode-labs.dev/', 'http://127.0.0.1:53111/callback?code=ab&state=s'])
            assert.ok(L.navAllowed(ok, fb, r), ok);
        for (const bad of ['https://evil.example/', 'https://ghostnode-labs.dev.evil.com/', 'http://ghostnode-labs.dev/', 'https://ghostnode-labs.dev:444/', 'http://127.0.0.1:53112/callback',
            'http://127.0.0.1:53111/other', 'http://localhost:53111/callback', 'file:///C:/x', 'javascript:alert(1)', 'data:text/html,x', 'https://a:b@ghostnode-labs.dev/', 'app://nexus/'])
            assert.ok(!L.navAllowed(bad, fb, r), bad);
        assert.ok(!L.navAllowed('http://127.0.0.1:53111/callback', fb, null), 'ohne Rücksprung-Adresse kein Loopback');
    });

    test('Anmeldefenster: gehärtet, Popups blockiert, eigene Sitzung über den Tunnel, Leiste mit echtem Host', async () => {
        const { E, made } = fakeElectron();
        await assert.rejects(L.open(E, AUTH, { fb: fbOf(false), pacScript: async () => 'data:x' }), 'ohne Ausfall kein App-Fenster');
        await assert.rejects(L.open(E, 'https://ghostnode-labs.dev/oauth.php?r=authorize&redirect_uri=' + encodeURIComponent('https://evil.example/cb'), { fb: fbOf(true), pacScript: async () => 'data:x' }));
        const win = await L.open(E, AUTH, { fb: fbOf(true), pacScript: async () => 'data:application/x-ns-proxy-autoconfig;base64,QQ==', lang: 'en', id: 't1' });
        const ses = made.sessions['gnlogin-t1'];
        assert.ok(ses && !/^persist:/.test(ses.p), 'nicht gespeicherte Partition');
        assert.strictEqual(ses.proxy.mode, 'pac_script');
        assert.strictEqual(await new Promise(r => ses.perm(null, 'media', r)), false); assert.strictEqual(ses.check(), false);
        let dl = false; ses.emit('will-download', { preventDefault() { dl = true; } }); assert.ok(dl, 'keine Downloads');
        const [bar, view] = made.views;
        for (const v of made.views) {
            const p = v.webContents.prefs;
            assert.ok(p.contextIsolation && p.sandbox && !p.nodeIntegration && !p.webviewTag && !p.preload && p.webSecurity !== false, 'gehärtet');
        }
        assert.strictEqual(bar.webContents.prefs.javascript, false, 'Leiste ohne Skript');
        assert.strictEqual(view.webContents.prefs.partition, 'gnlogin-t1');
        assert.deepStrictEqual(view.webContents.openHandler({ url: 'https://ghostnode-labs.dev/x' }), { action: 'deny' }, 'Popups blockiert');
        assert.deepStrictEqual(bar.webContents.openHandler({ url: 'x' }), { action: 'deny' });
        const nav = (ev, u) => { let p = false; view.webContents.emit(ev, { preventDefault() { p = true; }, url: u }, u); return p; };
        assert.strictEqual(nav('will-navigate', 'https://evil.example/'), true);
        assert.strictEqual(nav('will-redirect', 'https://evil.example/'), true);
        assert.strictEqual(nav('will-frame-navigate', 'https://evil.example/'), true);
        assert.strictEqual(nav('will-navigate', 'https://ghostnode-labs.dev/login.php'), false);
        assert.strictEqual(nav('will-redirect', 'http://127.0.0.1:53111/callback?code=ab&state=abc'), false);
        let wv = false; view.webContents.emit('will-attach-webview', { preventDefault() { wv = true; } }); assert.ok(wv, 'kein <webview>');
        assert.ok(!view.webContents.listenerCount('certificate-error'), 'Zertifikatsfehler werden nie übergangen');
        assert.deepStrictEqual(view.webContents.loaded, [AUTH]);
        // Leiste + Titel zeigen den echten Host, Hinweistext übersetzt
        assert.match(win.title, /ghostnode-labs\.dev/);
        const html = decodeURIComponent(bar.webContents.loaded[0].replace(/^data:text\/html;charset=utf-8,/, ''));
        assert.match(html, /ghostnode-labs\.dev/);
        assert.match(html, /DNS disrupted – signing in via the built-in server address \(certificate verified\)\./);
        assert.match(html, /default-src 'none'/);
        assert.ok(bar.bounds.height === L.BAR_H && view.bounds.y === L.BAR_H, 'Leiste über der Seite, nicht überdeckbar');
        // Rücksprung angekommen → Fenster schließt sich; Sitzung wird geleert
        win.close(); assert.ok(ses.cleared);
    });

    test('Anmeldefenster (Prüfbefunde): globaler Navigations-Schutz lässt Login-Views in Ruhe, Formular-POST kommt durch', async () => {
        const { E, made } = fakeElectron();
        // Nachbildung von main.js „web-contents-created“: nur app://nexus/ erlaubt – außer webview und Anmeldefenster
        const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8');
        assert.match(src, /if \(wc\.getType\(\) === 'webview' \|\| LOGINWIN\.owns\(wc\)\) return;/);
        const global = wc => {
            if (wc.getType() === 'webview' || L.owns(wc)) return;
            wc.on('will-navigate', (ev, url) => { if (!String(url).startsWith('app://nexus/')) ev.preventDefault(); });
        };
        made.onCreate = global;
        let failed = null;
        const win = await L.open(E, AUTH, { fb: fbOf(true), pacScript: async () => 'data:x', id: 'g1', onFail: (u, c) => { failed = [u, c]; } });
        const [bar, view] = made.views;
        assert.ok(L.owns(view.webContents), 'Login-View gehört zum Anmeldefenster');
        assert.ok(!L.owns(bar.webContents), 'Leiste nicht (bekommt den globalen Schutz)');
        const nav = (wc, u) => { let p = false; wc.emit('will-navigate', { preventDefault() { p = true; }, url: u }, u); return p; };
        assert.strictEqual(nav(view.webContents, 'https://ghostnode-labs.dev/oauth.php?r=authorize'), false, 'Formular-POST auf der Anmeldeseite erlaubt');
        assert.strictEqual(nav(view.webContents, 'https://evil.example/'), true, 'loginwin-Regeln gelten weiter');
        // G1: Adresse aus dem Event (e.url) hat Vorrang
        let p = false; view.webContents.emit('will-navigate', { preventDefault() { p = true; }, url: 'https://evil.example/' }, 'https://ghostnode-labs.dev/'); assert.ok(p);
        // andere WebContents behalten den globalen Schutz
        const other = new EventEmitter(); other.getType = () => 'window'; other.session = {}; global(other);
        assert.strictEqual(nav(other, 'https://ghostnode-labs.dev/'), true);
        assert.ok(!L.owns(null) && !L.owns({}));
        // G4: Hauptframe lädt nicht → Fenster zu + Rückfall; selbst abgebrochen (-3) und Unterrahmen zählen nicht
        let closed = false; win.on('closed', () => { closed = true; });
        view.webContents.emit('did-fail-load', {}, -3, 'ABORTED', AUTH, true); assert.ok(!closed);
        view.webContents.emit('did-fail-load', {}, -105, 'NAME', AUTH, false); assert.ok(!closed);
        view.webContents.emit('did-fail-load', {}, -200, 'CERT_COMMON_NAME_INVALID', AUTH, true);
        assert.ok(closed); assert.deepStrictEqual(failed, [AUTH, -200]);
        assert.strictEqual(win.loginUrl, AUTH);
        // G5: Leeren mit abgelehnten Promises wirft nicht
        const { E: E2, made: m2 } = fakeElectron();
        const w2 = await L.open(E2, AUTH, { fb: fbOf(true), pacScript: async () => 'data:x', id: 'g5' });
        m2.sessions['gnlogin-g5'].clearStorageData = () => Promise.reject(new Error('x')); m2.sessions['gnlogin-g5'].clearCache = () => Promise.reject(new Error('y'));
        w2.close();
        await new Promise(r => setImmediate(r));
        // G2/G3 im Quelltext: Merker vor dem ersten await, anderes Ziel → neu öffnen
        assert.match(src, /loginOpening = openLoginWindowNow\(url\)/);
        assert.match(src, /loginWin\.loginUrl === url/);
    });

    test('Anmeldefenster: Hinweis in allen Sprachen, Leiste entschärft fremde Zeichen', () => {
        assert.strictEqual(L.hint('de'), L.HINT_DE);
        for (const l of ['en', 'fr', 'ja']) { const h = L.hint(l); assert.ok(h && h !== L.HINT_DE, l); }
        assert.ok(L.hint('xx'), 'unbekannte Sprache → Englisch');
        const h = L.barHtml('https://ghostnode-labs.dev/"><script>alert(1)</script>', 'de');
        assert.ok(!/<script>/i.test(h));
        assert.match(h, /Discord/); assert.match(h, /aria-label="Sichere Verbindung"/);
        assert.match(L.barHtml('http://127.0.0.1:5/callback', 'de'), /aria-label="Unsichere Verbindung"[\s\S]*<span/, 'Schloss nur bei https');
        assert.match(L.titleOf('http://127.0.0.1:5/callback'), /^Unsicher:/);
        for (const l of ['en', 'fr', 'ja']) { assert.notStrictEqual(L.hint(l, L.PROVIDER_DE), L.PROVIDER_DE); assert.notStrictEqual(L.hint(l, L.FAIL_DE), L.FAIL_DE); }
    });
};

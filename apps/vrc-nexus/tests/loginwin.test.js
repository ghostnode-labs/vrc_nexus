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
        constructor(p) { super(); this.prefs = p; this.loaded = []; this.stopped = 0; }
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

    test('Anmeldefenster: Hinweis in allen Sprachen, Leiste entschärft fremde Zeichen', () => {
        assert.strictEqual(L.hint('de'), L.HINT_DE);
        for (const l of ['en', 'fr', 'ja']) { const h = L.hint(l); assert.ok(h && h !== L.HINT_DE, l); }
        assert.ok(L.hint('xx'), 'unbekannte Sprache → Englisch');
        const h = L.barHtml('https://ghostnode-labs.dev/"><script>alert(1)</script>', 'de');
        assert.ok(!/<script>/i.test(h));
    });
};

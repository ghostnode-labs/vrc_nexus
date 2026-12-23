'use strict';
/*
 * 9.7.x: GhostNode-Anmeldung während eines DNS-Ausfalls (Ergänzung zu backend/dnsfallback.js).
 * Normal öffnet gnaccount.js die Anmeldung im System-Browser (RFC 8252 – so soll es bleiben). Der System-Browser löst die
 * Domain bei einem DNS-Ausfall aber nicht auf. NUR solange der Ausweichweg aktiv ist, öffnet die App die Anmeldeseite darum
 * in einem eigenen Fenster:
 *  • eigene, nicht gespeicherte Sitzung (Partition ohne „persist:“, pro Fenster neu) – nutzt den lokalen Tunnel/PAC, TLS bleibt
 *    Ende-zu-Ende, Chromium prüft das Zertifikat auf den Namen; Zertifikatsfehler werden nie übergangen
 *  • contextIsolation, sandbox, kein Node, kein Preload, kein <webview>; Popups/neue Fenster blockiert; keine Berechtigungen, keine Downloads
 *  • Navigation nur zu https-Adressen der Positivliste (Port 443) und zur Rücksprung-Adresse des Loopback-Empfängers aus redirect_uri
 *  • oben eine eigene, nicht von der Seite veränderbare Leiste mit dem echten Host und dem Hinweis „DNS gestört …“
 * Die App liest keine Formularinhalte und speichert keine Passwörter (kein Skript in der Anmeldeseite, keine Autofill-Daten).
 * PKCE/state bleiben unverändert in gnaccount.js. Ohne Electron testbar (Electron-Teile werden übergeben).
 */
const fs = require('fs');
const path = require('path');

const HINT_DE = 'DNS gestört – Anmeldung über die eingebaute Server-Adresse (Zertifikat geprüft).';
const PROVIDER_DE = 'Anmeldung über andere Anbieter (z. B. Discord) ist hier nicht möglich – bitte Passwort + 2FA.';
const FAIL_DE = 'Anmeldung über die eingebaute Server-Adresse fehlgeschlagen – die Anmeldung öffnet sich im Browser.';
const BAR_H = 84;
/** Sitzungen der Anmeldefenster – der globale Navigations-Schutz in main.js (web-contents-created) lässt sie den eigenen Regeln hier */
const LOGIN_SESSIONS = new WeakSet();
const owns = wc => { try { return !!(wc && wc.session && LOGIN_SESSIONS.has(wc.session)); } catch (e) { return false; } };

const urlOf = u => { try { return new URL(String(u)); } catch (e) { return null; } };

/** System-Browser oder App-Fenster? fb = dnsfallback-Instanz bzw. { status(), isListed() } */
function decide(url, fb) {
    const u = urlOf(url);
    if (!u || u.protocol !== 'https:' || u.port || u.username || u.password) return 'browser';
    // nicht bei eingestelltem Proxy (status().chromium): dann leitet die App Chromium nie um – System-Browser wie immer
    let on = false; try { const st = fb.status(); on = !!(fb && st.active && !st.chromium && fb.isListed(u.hostname)); } catch (e) { on = false; }
    return on ? 'window' : 'browser';
}

/** Rücksprung-Adresse (Loopback) aus der Anmelde-Adresse – nur http://127.0.0.1:<Port>/callback */
function redirectOf(url) {
    const u = urlOf(url); if (!u) return null;
    const r = urlOf(u.searchParams.get('redirect_uri') || '');
    if (!r || r.protocol !== 'http:' || r.hostname !== '127.0.0.1' || !/^\d{2,5}$/.test(r.port) || r.pathname !== '/callback' || r.username || r.password) return null;
    return { origin: r.origin, path: r.pathname };
}

/** darf das Anmeldefenster diese Adresse laden? */
function navAllowed(url, fb, redirect) {
    const u = urlOf(url); if (!u) return false;
    if (u.username || u.password) return false;
    if (u.protocol === 'https:') return !u.port && !!(fb && fb.isListed(u.hostname));
    if (u.protocol === 'http:') return !!(redirect && u.origin === redirect.origin && u.pathname === redirect.path);
    return false;
}

/** Hinweistext in der Sprache der App – aus den Übersetzungen (renderer/i18n/*.tsv → renderer/js/i18n-dict.js) */
let dictMemo = null;
function hint(lang, de = HINT_DE) {
    const l = String(lang || 'de').slice(0, 2).toLowerCase();
    if (l === 'de') return de;
    if (!dictMemo) {
        try {
            const s = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'i18n-dict.js'), 'utf8');
            const i = s.indexOf('window.NexusDict = ');
            dictMemo = JSON.parse(s.slice(i + 19).replace(/;\s*$/, ''));
        } catch (e) { dictMemo = {}; }
    }
    return (dictMemo[l] && dictMemo[l][de]) || (dictMemo.en && dictMemo.en[de]) || de;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Die Leiste ist eine eigene Seite ohne unsere Schrift → Zeichen als eingebettetes SVG (Motive wie scripts/zeichen/motive.js)
const zeichen = (name, farbe, d) => '<svg role="img" aria-label="' + name + '" width="14" height="14" viewBox="0 0 24 24" style="vertical-align:-2px" fill="' + farbe + '"><path fill-rule="evenodd" d="' + d + '"/></svg>';
const ZEICHEN = {
    schloss: zeichen('Sichere Verbindung', '#38d5e6', 'M6 10V8a6 6 0 0 1 12 0v2h2v12H4V10zM9 10h6V8a3 3 0 0 0-6 0zM11 14v4h2v-4z'),
    warnung: zeichen('Unsichere Verbindung', '#f2c14e', 'M12 2l11 19H1zM10.500 9l.500 6h2l.500-6zM11 17v2h2v-2z'),
};

/** obere Leiste (eigene Seite, ohne Skript): Schloss, https://<echter Host>, Hinweis */
function barHtml(url, lang) {
    const u = urlOf(url);
    const host = u ? u.hostname : '';
    const scheme = u ? u.protocol + '//' : '';
    return '<!DOCTYPE html><html lang="' + esc(String(lang || 'de').slice(0, 2)) + '"><head><meta charset="utf-8">'
        + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
        + '<style>html,body{margin:0;height:100%;background:#0b1118;color:#e6f1f5;font:13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif}'
        + 'body{display:flex;flex-direction:column;justify-content:center;padding:0 14px;border-bottom:1px solid #1f3340;box-sizing:border-box}'
        + '.a{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.s{color:#9fb3c2}.h{color:#38d5e6}'
        + '.n{margin-top:3px;color:#f2c14e;font-size:12.5px}.p{margin-top:2px;color:#c3d2dc;font-size:12px}</style></head><body>'
        + '<div class="a" aria-label="Adresse">' + (u && u.protocol === 'https:' ? ZEICHEN.schloss : ZEICHEN.warnung) + ' <span class="s">' + esc(scheme) + '</span><span class="h">' + esc(host) + '</span></div>'
        + '<div class="n" role="status">' + esc(hint(lang)) + '</div>'
        + '<div class="p">' + esc(hint(lang, PROVIDER_DE)) + '</div></body></html>';
}

/** Fenstertitel mit dem echten Host (die Seite kann ihn nicht ändern) */
const titleOf = url => { const u = urlOf(url); return (u && u.protocol === 'https:' ? '' : 'Unsicher: ') + (u ? u.hostname : '') + ' – GhostNode'; };

/** gehärtete webPreferences für die Anmeldeseite */
function prefs(partition) {
    return { partition, contextIsolation: true, sandbox: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
        webviewTag: false, webSecurity: true, allowRunningInsecureContent: false, spellcheck: false, safeDialogs: true, navigateOnDragDrop: false, devTools: false };
}

/**
 * Anmeldefenster öffnen.
 * @param {object} E   Electron-Teile { BaseWindow, WebContentsView, session }
 * @param {string} url Anmelde-Adresse (https, Name aus der Positivliste)
 * @param {object} o   { fb, pacScript: () => Promise<string>, lang, parent, id }
 * @returns {Promise<object>} das Fenster
 */
async function open(E, url, o) {
    const fb = o.fb, redirect = redirectOf(url);
    if (decide(url, fb) !== 'window' || !redirect || !navAllowed(url, fb, redirect)) throw new Error('Diese Adresse öffnet VRC Nexus nicht im Anmeldefenster.');
    const partition = 'gnlogin-' + (o.id || Date.now().toString(36));   // ohne „persist:“ → nur im Speicher, beim Schließen weg
    const ses = E.session.fromPartition(partition, { cache: false });
    LOGIN_SESSIONS.add(ses);   // vor dem Anlegen der View: web-contents-created sieht sie schon als Anmeldefenster
    ses.setPermissionRequestHandler((wc, perm, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    try { ses.setDevicePermissionHandler(() => false); } catch (e) { /* ältere Version */ }
    ses.on('will-download', e => e.preventDefault());
    try { ses.setSpellCheckerEnabled(false); } catch (e) { /* egal */ }
    await ses.setProxy({ mode: 'pac_script', pacScript: await o.pacScript() });

    const lang = o.lang || 'de';
    const win = new E.BaseWindow({ width: 520, height: 760, minWidth: 380, minHeight: 480, title: titleOf(url), parent: o.parent || undefined, autoHideMenuBar: true, backgroundColor: '#0b1118' });
    const bar = new E.WebContentsView({ webPreferences: Object.assign(prefs('gnloginbar-' + (o.id || '')), { javascript: false }) });   // Leiste ohne Skript
    bar.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    bar.webContents.on('will-navigate', e => e.preventDefault());
    const view = new E.WebContentsView({ webPreferences: prefs(partition) });
    win.contentView.addChildView(bar); win.contentView.addChildView(view);
    const layout = () => { const b = win.getContentBounds(); bar.setBounds({ x: 0, y: 0, width: b.width, height: BAR_H }); view.setBounds({ x: 0, y: BAR_H, width: b.width, height: Math.max(0, b.height - BAR_H) }); };
    layout(); win.on('resize', layout);
    const showBar = u => { win.setTitle(titleOf(u)); bar.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(barHtml(u, lang))).catch(() => {}); };

    const wc = view.webContents;
    const guard = (e, u) => { if (!navAllowed((e && e.url) || u, fb, redirect)) e.preventDefault(); };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', guard);
    wc.on('will-frame-navigate', e => { if (!navAllowed(e.url, fb, redirect)) e.preventDefault(); });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));          // Popups/neue Fenster nie
    wc.on('will-attach-webview', e => e.preventDefault());
    wc.on('did-navigate', (e, u) => {
        u = (e && e.url) || u;
        showBar(u);
        const x = urlOf(u);
        if (x && redirect && x.origin === redirect.origin && x.pathname === redirect.path) setTimeout(() => { try { win.close(); } catch (y) { /* schon zu */ } }, 2500);   // Rücksprung angekommen
    });
    wc.on('did-start-navigation', ev => { if (ev && ev.isMainFrame && !navAllowed(ev.url, fb, redirect)) { try { wc.stop(); } catch (y) { /* egal */ } } });
    // kein 'certificate-error'-Handler und kein setCertificateVerifyProc: Chromium lehnt ungültige Zertifikate ab
    // Hauptframe lädt nicht (Verbindung, Zertifikat …) → Fenster zu, Rückfall auf den System-Browser (o.onFail); -3 = selbst abgebrochen
    let failed = false;
    wc.on('did-fail-load', (e, code, desc, u, isMain) => {
        if (!isMain || code === -3 || failed) return;
        failed = true;
        try { win.close(); } catch (y) { /* schon zu */ }
        if (o.onFail) { try { o.onFail(url, code); } catch (y) { /* egal */ } }
    });
    const quiet = p => { try { Promise.resolve(p).catch(() => {}); } catch (y) { /* egal */ } };
    win.on('closed', () => { quiet(ses.clearStorageData()); quiet(ses.clearCache()); try { bar.webContents.close(); wc.close(); } catch (y) { /* egal */ } });
    win.loginUrl = url;
    showBar(url);
    wc.loadURL(url).catch(() => {});
    return win;
}

module.exports = { HINT_DE, PROVIDER_DE, FAIL_DE, BAR_H, owns, decide, redirectOf, navAllowed, hint, barHtml, titleOf, prefs, open };

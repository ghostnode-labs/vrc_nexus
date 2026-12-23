'use strict';
/*
 * VRC Nexus Desktop – eigenständige Windows-App (ohne Server).
 * Die Oberfläche läuft unter app://nexus/, alle Anfragen an „nexus.php“ beantwortet das eingebaute Backend (backend/app.js).
 * Läuft im Infobereich weiter (Verlauf, Statistik, Spiel-Log & OSC zeichnen dann weiter auf).
 */
const TITLEBAR_H = 34;   // Höhe der eigenen Titelleiste (Windows)
const { app, BrowserWindow, Menu, Tray, Notification, protocol, shell, safeStorage, nativeImage, dialog, globalShortcut, session, desktopCapturer, clipboard, powerMonitor, screen, ipcMain, MessageChannelMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { openDatabase } = require('./backend/db');
const { NexusApp, handleWebRequest } = require('./backend/app');
const Z = require('./backend/zeichen');
const AW = require('./backend/adminweb');   // 9.0: 👑 Admin → 🌐 Webseite (eingebettet, nur Besitzer)
const SERVERS = require('./backend/servers');
const UPDSIG = require('./backend/updsig');   // 9.4: Update-Signaturen
const EXT = require('./backend/extlink');     // 9.4: welche Adressen dürfen nach draußen (Browser/VRChat/Steam)
const CSP = require('./backend/appcsp');      // 9.4: Content-Security-Policy + Herkunftsschlüssel für app://nexus
if (app.isPackaged) delete process.env.NEXUS_FALLBACK_IP;   // 9.7.x: eigene Ausweich-IP nur in der Entwicklung (Tests), nie im fertigen Programm
const DNSFB = require('./backend/dnsfallback');   // 9.7.x: DNS-Ausweichweg für GhostNode (Server per IP, Zertifikat auf dem Namen geprüft)
// vor der ersten Anfrage: globales fetch + WebSocket + https bekommen den Ausweich-lookup (greift nur bei DNS-Fehlern)
const DNSFB_READY = DNSFB.install();
DNSFB.default.setInfo({ installed: DNSFB_READY });
console.log('[VRC Nexus] DNS-Ausweichweg verfügbar: ' + (DNSFB_READY ? 'ja' : 'nein'));

// 5.1.1: Fehler im Hauptprozess nicht als Absturz-Dialog zeigen, sondern protokollieren (userData/crash.log) und einmal kurz melden
let crashNoticeAt = 0;
function logCrash(kind, e) {
    const msg = '[' + new Date().toISOString() + '] ' + kind + ': ' + (e && e.stack || e) + '\n';
    try { fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), msg); } catch (x) { /* egal */ }
    console.error(msg);
    if (Date.now() - crashNoticeAt > 600000 && Notification.isSupported()) {
        crashNoticeAt = Date.now();
        try { new Notification({ title: 'VRC Nexus', body: 'Ein interner Fehler wurde abgefangen – Nexus läuft weiter. Details: crash.log im Datenordner.' }).show(); } catch (x) { /* egal */ }
    }
}
process.on('uncaughtException', e => logCrash('uncaughtException', e));
process.on('unhandledRejection', e => logCrash('unhandledRejection', e));

const RENDERER = path.join(__dirname, 'renderer');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' };

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.setAppUserModelId('de.ghostnode.vrcnexus');
// 8.0.2: Portable vom Stick – liegt neben der portablen .exe ein Ordner „VRC-Nexus-Daten“, landen ALLE Daten dort (nichts auf dem PC)
const PORT_DIR = process.env.PORTABLE_EXECUTABLE_DIR || '';
const STICK_DIR = PORT_DIR ? path.join(PORT_DIR, 'VRC-Nexus-Daten') : '';
const ON_STICK = !!(STICK_DIR && fs.existsSync(STICK_DIR));
if (ON_STICK) { app.setPath('userData', STICK_DIR); app.setPath('sessionData', path.join(STICK_DIR, 'Sitzung')); }

// Einstellungen, die vor dem Start gelten müssen (Spiegel der Datenbank-Einstellungen)
const PREFS_FILE = path.join(app.getPath('userData'), 'prefs.json');
let prefs = {};
try { prefs = JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8')); } catch (e) { prefs = {}; }
if (prefs['sys.hw_accel'] === false) app.disableHardwareAcceleration();

let win = null, tray = null, nexus = null, db = null, quitting = false, vr = null;

/*
 * 9.7.x: DNS-Ausweichweg – einmaliger Hinweis in nexus.log, und für Chromium (Bilder der Webseite, 👑 eingebettete Webseite)
 * NUR während eines Ausfalls ein lokaler CONNECT-Tunnel per PAC, ausschließlich für die GhostNode-Namen der Positivliste.
 * TLS bleibt Ende-zu-Ende: Chromium prüft das Zertifikat auf den Namen. Nach der Erholung wieder Systemeinstellung (mode: system).
 * Grenze: solange der Tunnel aktiv ist, gehen andere Adressen in diesen Sitzungen DIRECT (ohne System-Proxy).
 */
DNSFB.default.setLog(m => {
    console.warn('[VRC Nexus] ' + m);
    try { fs.appendFileSync(path.join(app.getPath('userData'), 'nexus.log'), new Date().toISOString() + ' [dns] ' + m + '\n'); } catch (e) { /* egal */ }
});
let dnsTunnel = null, dnsProxyOn = false;
let dnsLoginTunnel = null;   // eigener Tunnel nur für das Anmeldefenster: erst die Login-IP (DNSFB.LOGIN_IPS), bei Verbindungsfehler die normale
const pacUrl = port => 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(DNSFB.pac(port)).toString('base64');
/** PAC-Skript für den lokalen Tunnel (Tunnel bei Bedarf starten) */
async function dnsPacScript() {
    if (!dnsTunnel) dnsTunnel = await DNSFB.tunnel();
    return pacUrl(dnsTunnel.port);
}
/** PAC-Skript für das Anmeldefenster (Login-Weg) */
async function dnsLoginPacScript() {
    if (!dnsLoginTunnel) dnsLoginTunnel = await DNSFB.tunnel(DNSFB.default, { targets: () => DNSFB.loginIps(), connectTimeout: 6000 });
    return pacUrl(dnsLoginTunnel.port);
}
/**
 * Darf Chromium umgeleitet werden? Nie an einem eingestellten Proxy vorbei: Start mit --proxy-server/--proxy-pac-url oder ein
 * System-/Firmen-Proxy (resolveProxy ≠ DIRECT) → kein Tunnel, nur der Node-Ausweichweg; Grund steht in der Diagnose.
 */
async function chromiumBlocked() {
    if (['proxy-server', 'proxy-pac-url', 'proxy-auto-detect'].some(k => app.commandLine.hasSwitch(k))) return 'switch';
    try { const p = String(await session.defaultSession.resolveProxy('https://api.vrchat.cloud/')).trim(); return /^DIRECT;?$/i.test(p) ? '' : 'proxy'; }
    catch (e) { return 'proxy'; }   // unklar → lieber nicht umleiten
}
async function applyDnsProxyNow(on) {
    if (!app.isReady() || on === dnsProxyOn) return;
    const sessions = [session.defaultSession, session.fromPartition(AW.PARTITION)];
    if (on) {
        const why = await chromiumBlocked();
        DNSFB.default.setInfo({ chromium: why });
        if (why) return;
        dnsProxyOn = true;
        try {
            const pacScript = await dnsPacScript();
            for (const ses of sessions) { await ses.setProxy({ mode: 'pac_script', pacScript }); ses.closeAllConnections().catch(() => {}); }
        } catch (e) { console.warn('[VRC Nexus] DNS-Ausweichweg (Chromium): ' + (e && e.message || e)); }
    } else {
        dnsProxyOn = false;
        DNSFB.default.setInfo({ chromium: '' });
        try { for (const ses of sessions) { await ses.setProxy({ mode: 'system' }); ses.clearHostResolverCache().catch(() => {}); } }
        catch (e) { console.warn('[VRC Nexus] DNS-Ausweichweg (Chromium): ' + (e && e.message || e)); }
        finally {
            if (dnsTunnel) dnsTunnel.close().catch(() => {});
            dnsTunnel = null;
            if (!loginWin && dnsLoginTunnel) { dnsLoginTunnel.close().catch(() => {}); dnsLoginTunnel = null; }   // offenes Anmeldefenster behält seinen Tunnel
        }
    }
}
let dnsChain = Promise.resolve();   // Umschalten der Reihe nach (kein Überholen bei schnellem an/aus)
function applyDnsProxy(on) { dnsChain = dnsChain.then(() => applyDnsProxyNow(on)).catch(() => {}); return dnsChain; }
DNSFB.onChange(on => { app.whenReady().then(() => applyDnsProxy(on)).catch(() => {}); });
/*
 * 9.7.x: GhostNode-Anmeldung während eines DNS-Ausfalls im eigenen, gehärteten App-Fenster (backend/loginwin.js) statt im
 * System-Browser (der die Domain dann nicht auflöst). Nur wenn der Ausweichweg aktiv ist; sonst bleibt es beim System-Browser.
 */
const LOGINWIN = require('./backend/loginwin');
let loginWin = null;
let loginOpening = null;   // gegen doppeltes Öffnen (vor dem ersten await gesetzt)
function openLoginWindow(url) {
    if (loginOpening) return loginOpening;
    loginOpening = openLoginWindowNow(url).finally(() => { loginOpening = null; });
    return loginOpening;
}
async function openLoginWindowNow(url) {
    if (loginWin && !loginWin.isDestroyed()) {
        if (loginWin.loginUrl === url) { loginWin.focus(); return; }
        loginWin.close(); loginWin = null;   // neue Anmeldung (anderer Rücksprung-Port) → altes Fenster weg, neues auf
    }
    const why = await chromiumBlocked();   // nie an einem eingestellten Proxy vorbei → dann System-Browser
    if (why) { DNSFB.default.setInfo({ chromium: why }); throw new Error('Proxy eingestellt – Anmeldung im Browser.'); }
    const { BaseWindow, WebContentsView } = require('electron');
    let lang = 'de'; try { lang = String((nexus && nexus.settings.get('ui.lang')) || 'auto'); } catch (e) { lang = 'de'; }
    if (lang === 'auto') lang = String(app.getLocale() || 'en').slice(0, 2);
    loginWin = await LOGINWIN.open({ BaseWindow, WebContentsView, session }, url, {
        onFail: u => { host.openExternal(u).catch(() => {}); notify('VRC Nexus', LOGINWIN.hint(lang, LOGINWIN.FAIL_DE)); },
        fb: DNSFB.default, pacScript: dnsLoginPacScript, lang, parent: win && !win.isDestroyed() ? win : null, id: require('crypto').randomBytes(6).toString('hex'),
    });
    const lw = loginWin;
    lw.on('closed', () => { if (loginWin !== lw) return; loginWin = null; if (!dnsProxyOn && dnsLoginTunnel) { dnsLoginTunnel.close().catch(() => {}); dnsLoginTunnel = null; } });
}
let miniWin = null;   // 6.4: Mini-Modus
const { VrOverlay } = require('./vroverlay');

/** Sitzungs-Cookie verschlüsseln: Windows-Schlüsselspeicher (DPAPI) über Electron safeStorage */
const crypt = {
    encrypt: s => (safeStorage.isEncryptionAvailable() ? 'dpapi:' + safeStorage.encryptString(s).toString('base64') : 'plain:' + Buffer.from(s).toString('base64')),
    decrypt: s => {
        if (s.startsWith('dpapi:')) return safeStorage.decryptString(Buffer.from(s.slice(6), 'base64'));
        if (s.startsWith('plain:')) return Buffer.from(s.slice(6), 'base64').toString();
        return '{}';
    },
    /** 9.9.4: echter Schlüsselspeicher des Betriebssystems? (Windows DPAPI; unter Linux nicht der feste „basic_text“-Rückfall) –
     *  nur dann darf backend/vrcaccounts.js ein VRChat-Passwort auf ausdrücklichen Wunsch speichern */
    secure: () => {
        try {
            if (!safeStorage.isEncryptionAvailable()) return false;
            if (process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') return !/^(basic_text|unknown)$/.test(String(safeStorage.getSelectedStorageBackend()));
            return true;
        } catch (e) { return false; }
    },
};

function notify(title, body, silent) {
    if (Notification.isSupported()) new Notification({ title: Z.klar(title), body: Z.klar(body), silent: !!silent, icon: path.join(RENDERER, 'icon.png') }).show();
}

/** Hilfsfunktionen für backend/tools.js */
let capturePending = null;   // 9.3: einmalige Freigabe einer Aufnahmequelle (host.captureArm)
const host = {
    userData: app.getPath('userData'),
    pluginFile: app.isPackaged ? path.join(process.resourcesPath, 'VRC-Nexus.streamDeckPlugin') : path.join(__dirname, 'streamdeck', 'VRC-Nexus.streamDeckPlugin'),
    openPath: p => shell.openPath(p),
    // 9.4: nur https, lokales http, vrchat://launch, Steam-VRChat; abgelehnt → Fehler für wartende Aufrufer, nie „unhandled rejection“
    openExternal: url => { const p = EXT.external(String(url || '')) ? shell.openExternal(String(url)) : Promise.reject(new Error('Diese Adresse öffnet VRC Nexus nicht.')); p.catch(() => {}); return p; },
    // 9.7.x: GhostNode-Anmeldung bei DNS-Ausfall im App-Fenster (Entscheidung in backend/loginwin.js decide – sonst System-Browser)
    openLogin: url => openLoginWindow(String(url || '')),
    // 9.0: eingebettete Webseiten-Admin-Ansicht (<webview>, gehärtet in hardenAdminWeb); 9.4: nur wenn das Hauptfenster
    // für den Besitzer mit <webview> erstellt wurde (sonst „Im Browser öffnen“; nach dem ersten Besitzer-Login einmal neu starten)
    get adminWeb() { return webviewOn; },
    copy: text => { try { return Promise.resolve(clipboard.writeText(Z.klar(String(text || '')))).catch(() => {}); } catch (e) { return Promise.resolve(); } },   // Electron ≥ 44: writeText gibt ein Promise zurück
    vrFps: () => (vr && vr.fps && Date.now() - vr.fps.at < 5000 ? vr.fps : null),
    // 7.3.4: Leistungsmessung – alle Prozesse von VRC Nexus; VRChat zum Vergleich (tasklist, ohne Konsolenfenster)
    appMetrics: () => app.getAppMetrics(),
    onBattery: () => { try { return powerMonitor.isOnBatteryPower(); } catch (e) { return false; } },   // 8.0.1 Energie-Modus
    // 8.0.2: Portable vom Stick
    portable: () => ({ portable: !!PORT_DIR, on_stick: ON_STICK, dir: STICK_DIR }),
    portableMove: async () => {
        if (!PORT_DIR) throw new Error('Nur in der portablen Version (VRC-Nexus-…-portable.exe).');
        if (ON_STICK) return { msg: 'Die Daten liegen schon auf dem Stick.' };
        try { if (nexus && nexus.db) nexus.db.save(); } catch (e) { /* weiter */ }
        fs.cpSync(app.getPath('userData'), STICK_DIR, { recursive: true, filter: s => !/[\\/](Cache|Code Cache|GPUCache|Crashpad|DawnCache|DawnGraphiteCache|DawnWebGPUCache)([\\/]|$)/.test(s) });
        setTimeout(() => { quitting = true; app.relaunch(); app.exit(0); }, 1500);
        return { msg: 'Daten kopiert – VRC Nexus startet gleich neu und nutzt ab jetzt nur noch den Stick. Die alte Kopie auf diesem PC kannst du danach selbst löschen.' };
    },
    execFile: (cmd, args, ms) => new Promise((res, rej) => execFile(cmd, args, { timeout: ms || 3000, windowsHide: true }, (e, out) => (e ? rej(e) : res(out)))),
    setLoginItem: on => { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: ['--minimized'] }); },
    spawn: (exe, args) => spawn(exe, args, { detached: true, stdio: 'ignore', cwd: path.dirname(exe) }).unref(),
    speak: text => { if (win) win.webContents.executeJavaScript('window.speechSynthesis && speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(' + JSON.stringify(String(text).slice(0, 300)) + '), { lang: "de-DE" }))').catch(() => {}); },
    showUser: id => { if (!win) return; win.show(); win.focus(); win.webContents.executeJavaScript('window.NexusUI && NexusUI.openUser(' + JSON.stringify(id) + ')').catch(() => {}); },
    showTab: tab => { if (!win) return; win.show(); win.focus(); if (tab) win.webContents.executeJavaScript('window.NexusUI && NexusUI.tab(' + JSON.stringify(tab) + ')').catch(() => {}); },
    setTray: text => { if (tray) tray.setToolTip(text); },
    /** Farben der Fensterknöpfe ans Theme anpassen (nur Windows) */
    setTitleBar: o => {
        const hex = c => /^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c) : null;
        if (!win || process.platform !== 'win32' || !win.setTitleBarOverlay || !hex(o && o.color)) return;
        try { win.setTitleBarOverlay({ color: hex(o.color), symbolColor: hex(o.symbol) || '#cbd5e1', height: TITLEBAR_H }); } catch (e) { /* ältere Windows-Versionen */ }
    },
    /** gleichmäßig weißen Rand rundherum abschneiden (Prints) */
    trimWhite: async buf => {
        const im = nativeImage.createFromBuffer(buf);
        const { width: w, height: h } = im.getSize();
        if (!w || !h) return null;
        const px = im.toBitmap();   // BGRA
        const white = (x, y) => { const i = (y * w + x) * 4; return px[i] > 235 && px[i + 1] > 235 && px[i + 2] > 235; };
        const rowWhite = y => { for (let x = 0; x < w; x += 2) if (!white(x, y)) return false; return true; };
        const colWhite = (x, y0, y1) => { for (let y = y0; y < y1; y += 2) if (!white(x, y)) return false; return true; };
        let top = 0, bot = h - 1, left = 0, right = w - 1;
        while (top < bot && rowWhite(top)) top++;
        while (bot > top && rowWhite(bot)) bot--;
        while (left < right && colWhite(left, top, bot)) left++;
        while (right > left && colWhite(right, top, bot)) right--;
        if (right - left < w * 0.3 || bot - top < h * 0.3) return null;
        if (!top && !left && bot === h - 1 && right === w - 1) return null;
        return im.crop({ x: left, y: top, width: right - left + 1, height: bot - top + 1 }).toPNG();
    },
    thumbnail: async file => (await nativeImage.createThumbnailFromPath(file, { width: 360, height: 220 })).toJPEG(80),
    /** Update installieren: Installer still ausführen bzw. portable EXE ersetzen, dann neu starten.
     *  9.4: erst nach geprüfter Ed25519-Signatur (backend/updsig.js) – sonst wird die Datei gelöscht und nichts gestartet. */
    installUpdate: async (assets, progress, version) => {
        const portable = process.env.PORTABLE_EXECUTABLE_FILE;
        const a = portable ? assets.portable : assets.setup;
        if (!a) throw new Error('Im Release fehlt die passende Datei (' + (portable ? 'portable' : 'Setup') + ').');
        let file;
        try {
            file = await UPDSIG.download({ asset: a, version, dir: app.getPath('temp'), progress: (got, total) => {
                progress(got, total);
                if (win && total) win.setProgressBar(Math.min(1, got / total));   // Fortschritt auch am Taskleisten-Symbol
            } });
        } catch (e) { if (win) win.setProgressBar(-1); throw e; }
        if (win) win.setProgressBar(2);   // unbestimmt: wird installiert
        if (portable) {
            // die laufende EXE kann sich nicht selbst ersetzen → kleines Skript wartet, kopiert und startet neu
            const cmd = path.join(app.getPath('temp'), 'vrc-nexus-update.cmd');
            fs.writeFileSync(cmd, ['@echo off', 'set n=0', ':retry', 'ping 127.0.0.1 -n 2 > nul', 'copy /y "' + file + '" "' + portable + '" > nul',
                'if errorlevel 1 (set /a n+=1 & if %n% lss 30 goto retry)', 'start "" "' + portable + '"', 'del "' + file + '"'].join('\r\n'));
            spawn('cmd.exe', ['/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        } else {
            spawn(file, ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
        }
        setTimeout(() => { quitting = true; app.quit(); }, 1200);
    },
    /** 5.3: Panik von Uhr/Handy → Oberfläche verlässt NSFW sofort */
    nsfwOffUi: () => { if (win) win.webContents.executeJavaScript('window.NexusNsfw && NexusNsfw.offUi && NexusNsfw.offUi()').catch(() => {}); },
    /** 9.3 Clip-Rückblick / Musik-Visualisierung: welche Fenster und Bildschirme gibt es (nur Name + Kennung, keine Bilder) */
    captureSources: async () => (await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false }))
        .map(s => ({ id: s.id, name: s.name, kind: /^screen:/.test(s.id) ? 'screen' : 'window' })),
    /** 9.3: das Fenster darf EINE Quelle für 20 s aufnehmen (siehe setDisplayMediaRequestHandler unten); { purpose, kind, id, audio } */
    captureArm: spec => { capturePending = { spec: spec || {}, until: Date.now() + 20000 }; },
    /** 9.3: Befehl an den Clip-Rückblick im Fenster ('save', Sekunden | 'discard'); Antwort { ok, msg | error } */
    clipCmd: async (op, secs) => {
        if (!win || win.isDestroyed()) return { ok: false, error: 'Das Fenster ist nicht bereit.' };
        const js = op === 'discard' ? 'window.NexusClips && NexusClips.discard && NexusClips.discard()' : 'window.NexusClips && NexusClips.saveNow ? NexusClips.saveNow(' + (Number(secs) || 60) + ') : ({ ok: false, error: "Der Rückblick läuft nicht." })';
        try { return await win.webContents.executeJavaScript(js); } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 200) }; }
    },
    /** 9.3: Musik-Visualisierung im Fenster beenden (Panik/Privat-Modus) */
    danceCmd: op => { if (win && !win.isDestroyed() && op === 'stop') return win.webContents.executeJavaScript('window.NexusDance && NexusDance.stop && NexusDance.stop("Panik oder Stopp")').catch(() => {}); },   // 9.5.1
    vizCmd: op => { if (win && !win.isDestroyed() && op === 'stop') return win.webContents.executeJavaScript('window.NexusMusicViz && NexusMusicViz.stop && NexusMusicViz.stop("Panik oder Privat-Modus")').catch(() => {}); },
    /** Spracheingabe: Aufnahme in der Oberfläche starten/stoppen */
    speechCmd: op => { if (win) win.webContents.executeJavaScript('window.NexusSpeech && NexusSpeech.cmd(' + JSON.stringify(op) + ')').catch(() => {}); },
    /** globale Taste für die Spracheingabe (auch wenn VRChat im Vordergrund ist) */
    applySpeech: cfg => {
        if (host.speechKey) { try { globalShortcut.unregister(host.speechKey); } catch (e) { /* egal */ } host.speechKey = ''; }
        if (!cfg || !cfg.enabled || !cfg.hotkey) return;
        try { if (globalShortcut.register(cfg.hotkey, () => { try { nexus.speech.ptt('toggle'); } catch (e) { notify('VRC Nexus', e.message); } })) host.speechKey = cfg.hotkey; }
        catch (e) { notify('VRC Nexus', 'Tastenkürzel „' + cfg.hotkey + '“ ungültig: ' + e.message); }
    },
    overlayState: () => (vr ? vr.state() : null),
    /** 3.4 Multiaccount: nach dem Konto-Wechsel neu starten (Datenbank wird beim Beenden gespeichert) */
    restart: () => { quitting = true; app.relaunch(); app.quit(); },
    overlayToggle: async on => { if (!vr) throw new Error('Overlay nicht verfügbar.'); return vr.toggle(on); },
    /** 9.8: eigene Belegung als SteamVR-Eingabedateien schreiben und dem Helfer geben ({ path, custom, skipped } oder null) */
    inputManifest: force => { if (!vr) throw new Error('SteamVR-Helfer nicht verfügbar.'); return vr.sendManifest(nexus.settings.all(), force); },
    overlayInputDir: () => (vr ? vr.inputDir() : ''),
    spaceCmd: op => { if (!vr) throw new Error('SteamVR-Helfer nicht verfügbar.'); return vr.spaceCmd(op); },
    vrTools: (op, input) => { if (!vr) throw new Error('SteamVR-Werkzeuge gibt es nur in der Windows-App.'); return vr.vrTools(op, input || {}); },   // 9.0
    /** 6.3: freie globale Tastenkürzel */
    applyKeys: list => {
        for (const a of host.keyList || []) { try { globalShortcut.unregister(a); } catch (e) { /* egal */ } }
        host.keyList = [];
        for (const h of list || []) {
            try { if (globalShortcut.register(h.accel, () => { nexus.ctools.hotkey(h.key).then(r => { if (r && r.msg) notify('VRC Nexus', r.msg); }).catch(e => notify('VRC Nexus', e.message)); })) host.keyList.push(h.accel); else notify('VRC Nexus', 'Tastenkürzel „' + h.accel + '“ ist schon belegt.'); }
            catch (e) { notify('VRC Nexus', 'Tastenkürzel „' + h.accel + '“ ungültig.'); }
        }
    },
    show: () => { if (win) { win.show(); win.focus(); } },
    /** 6.4: Mini-Modus – kleines, immer sichtbares Fenster mit Puls, Welt und Schnellaktionen */
    miniToggle: on => {
        if (miniWin && !miniWin.isDestroyed()) { if (on === true) { miniWin.show(); return true; } miniWin.close(); miniWin = null; return false; }
        if (on === false) return false;
        const b = prefs.mini_bounds || {};
        miniWin = new BrowserWindow({ width: b.width || 300, height: b.height || 230, x: b.x, y: b.y, minWidth: 220, minHeight: 150, frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: true,
            backgroundColor: '#040609', title: 'VRC Nexus Mini', icon: path.join(RENDERER, 'icon.png'), webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
        miniWin.setAlwaysOnTop(true, 'screen-saver');
        miniWin.loadURL('app://nexus/mini.html');
        miniWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        miniWin.webContents.on('will-navigate', e => e.preventDefault());
        const keep = () => { try { prefs.mini_bounds = miniWin.getBounds(); fs.writeFileSync(PREFS_FILE, JSON.stringify(prefs)); } catch (e) { /* egal */ } };
        miniWin.on('moved', keep); miniWin.on('resized', keep);
        miniWin.on('closed', () => { miniWin = null; });
        return true;
    },
    applySettings: (changed, s) => {
        if (changed.includes('*') || changed.some(k => k.startsWith('keys.'))) host.applyKeys(nexus && nexus.ctools ? nexus.ctools.hotkeys() : []);
        if (vr && (changed.includes('*') || changed.some(k => /^vr\.(overlay|space|fly|turn|walk|height)/.test(k)))) vr.apply(s);   // inkl. vr.overlay_hud* und 3.3 VR-Bewegung
        prefs = { mini_bounds: prefs.mini_bounds, win_layouts: prefs.win_layouts, 'sys.hw_accel': s['sys.hw_accel'], 'sys.close_to_tray': s['sys.close_to_tray'], 'sys.start_minimized': s['sys.start_minimized'], 'adv.devtools': s['adv.devtools'] };
        try { fs.writeFileSync(PREFS_FILE, JSON.stringify(prefs)); } catch (e) { /* egal */ }
        if (tray && changed.includes('sys.autostart')) tray.setContextMenu(trayMenu());
    },
};

/** 8.0.2: Fensterposition je Monitor-Anordnung merken (Laptop allein ≠ Laptop + zwei Monitore) */
function layoutKey() { try { return screen.getAllDisplays().map(d => d.id + ':' + d.bounds.x + ',' + d.bounds.y + ',' + d.bounds.width + 'x' + d.bounds.height).sort().join('|'); } catch (e) { return 'x'; } }
function savedBounds() {
    const b = (prefs.win_layouts || {})[layoutKey()];
    if (!b || !b.width) return null;
    try { const d = screen.getDisplayMatching(b); const w = d.workArea; if (b.x + 80 > w.x + w.width || b.y + 40 > w.y + w.height || b.x + b.width < w.x + 80 || b.y < w.y - 20) return null; } catch (e) { return null; }
    return b;
}
function rememberBounds() {
    if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const l = prefs.win_layouts = prefs.win_layouts || {};
    l[layoutKey()] = Object.assign(win.isMaximized() ? (l[layoutKey()] || win.getNormalBounds()) : win.getBounds(), { max: win.isMaximized() });
    const keys = Object.keys(l); if (keys.length > 8) delete l[keys[0]];
    try { fs.writeFileSync(PREFS_FILE, JSON.stringify(prefs)); } catch (e) { /* egal */ }
}
let webviewOn = false;
function createWindow() {
    webviewOn = isOwner();
    const wb = savedBounds();
    let wa = { width: 1380, height: 900 }; try { wa = screen.getPrimaryDisplay().workAreaSize; } catch (e) { /* vor app.ready nicht möglich */ }
    win = new BrowserWindow({
        ...(wb ? { x: wb.x, y: wb.y } : {}), width: wb ? wb.width : Math.min(1380, wa.width), height: wb ? wb.height : Math.min(900, wa.height), /* 8.0.4: kleine Bildschirme (Steam Deck 1280×800) */ minWidth: Math.min(900, wa.width), minHeight: 600, backgroundColor: '#040609', title: 'VRC Nexus', icon: path.join(RENDERER, 'icon.png'),
        autoHideMenuBar: true, show: !(process.argv.includes('--minimized') && prefs['sys.start_minimized'] !== false),
        // 3.1.3: Titelleiste im App-Design – Windows zeichnet nur noch die Fensterknöpfe (in den Theme-Farben), den Rest macht die Oberfläche
        ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#040609', symbolColor: '#cbd5e1', height: TITLEBAR_H } } : {}),
        // webviewTag: nur für 👑 Admin → 🌐 Webseite und (9.4) nur, wenn der Besitzer angemeldet ist; jede <webview> wird in hardenAdminWeb geprüft und gehärtet (sonst abgelehnt)
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, webviewTag: webviewOn, preload: path.join(__dirname, 'preload.js') },   // Preload: nur der Voice-2.0-Audio-Port
    });
    hardenAdminWeb(win);
    win.loadURL('app://nexus/');
    if (wb && wb.max) win.maximize();
    let bt = null; const keepB = () => { clearTimeout(bt); bt = setTimeout(rememberBounds, 800); };
    win.on('move', keepB); win.on('resize', keepB); win.on('maximize', keepB); win.on('unmaximize', keepB);
    try { screen.on('display-removed', () => { const b = savedBounds(); if (!b && win && !win.isDestroyed()) win.center(); }); } catch (e) { /* egal */ }
    // Fremde Links im Browser bzw. VRChat öffnen, nie in der App
    win.webContents.setWindowOpenHandler(({ url }) => { if (EXT.external(url)) shell.openExternal(url).catch(() => {}); return { action: 'deny' }; });
    win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://nexus/')) { e.preventDefault(); if (EXT.external(url)) shell.openExternal(url).catch(() => {}); } });
    win.on('close', e => { if (!quitting && prefs['sys.close_to_tray'] !== false) { e.preventDefault(); win.hide(); } else { quitting = true; app.quit(); } });
    win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F12' && prefs['adv.devtools']) win.webContents.toggleDevTools(); });
    win.webContents.session.on('will-download', (e, item) => {
        item.setSaveDialogOptions({ title: 'Speichern unter', defaultPath: path.join(app.getPath('downloads'), item.getFilename()) });
    });
}

/**
 * 9.0: 👑 Admin → 🌐 Webseite – Admin-Bereich der GhostNode-Webseite in einer <webview>.
 * Nur der Besitzer, nur die eigene Partition, nur die GhostNode-Adressen (backend/servers.js); kein Node, kein Preload,
 * keine Berechtigungen; fremde Adressen und neue Fenster → externer Browser; Downloads nur für Admin-Exporte (mit Speichern-Dialog).
 * Passwörter speichert oder füllt die App nie aus – angemeldet wird auf der Webseite selbst (mit deren 2FA).
 */
const adminAllow = () => AW.origins(SERVERS.LISTS.nexus, SERVERS.nexus());
const isOwner = () => { try { return !!(nexus && nexus.nsfw && nexus.nsfw.isOwner()); } catch (e) { return false; } };
let adminSesReady = false;
function adminSession() {
    const ses = session.fromPartition(AW.PARTITION);
    if (adminSesReady) return ses;
    adminSesReady = true;
    ses.setPermissionRequestHandler((wc, perm, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    try { ses.setDevicePermissionHandler(() => false); } catch (e) { /* ältere Electron-Version */ }
    try { ses.setDisplayMediaRequestHandler((req, cb) => cb({})); } catch (e) { /* ältere Electron-Version */ }
    try { ses.setSpellCheckerEnabled(false); } catch (e) { /* egal */ }
    ses.on('will-download', (e, item) => {
        if (!isOwner() || !AW.downloadAllowed(item.getURL(), adminAllow())) { e.preventDefault(); return; }
        // kein savePath → Electron fragt immer, wohin gespeichert wird
        item.setSaveDialogOptions({ title: 'Export speichern unter', defaultPath: path.join(app.getPath('downloads'), path.basename(item.getFilename() || 'export')) });
    });
    return ses;
}
function openOutside(url) { if (AW.decide(url, adminAllow()) !== 'block' && EXT.external(url)) shell.openExternal(url).catch(() => {}); }
function hardenAdminWeb(w) {
    w.webContents.on('will-attach-webview', (e, wp, params) => {
        if (!AW.attachOk({ owner: isOwner(), partition: params.partition, src: params.src }, adminAllow())) { e.preventDefault(); return; }
        adminSession();
        AW.hardenPrefs(wp);
        delete params.preload;   // allowpopups bleibt: neue Fenster landen im setWindowOpenHandler (immer „deny“)
    });
    w.webContents.on('did-attach-webview', (e, wc) => {
        const guard = (ev, url) => { if (AW.decide(url, adminAllow()) !== 'allow') { ev.preventDefault(); openOutside(url); } };
        wc.on('will-navigate', guard);
        wc.on('will-redirect', guard);
        // auch Navigationen, die nicht über will-navigate laufen (z. B. loadURL aus der Oberfläche): fremde Hauptseite sofort abbrechen
        wc.on('did-start-navigation', ev => { if (ev.isMainFrame && !/^about:blank$/.test(ev.url) && AW.decide(ev.url, adminAllow()) !== 'allow') { try { wc.stop(); } catch (x) { /* egal */ } } });
        wc.on('will-frame-navigate', ev => { if (!ev.isMainFrame && AW.decide(ev.url, adminAllow()) === 'block') ev.preventDefault(); });
        wc.setWindowOpenHandler(({ url }) => {
            if (AW.decide(url, adminAllow()) === 'allow') wc.loadURL(url).catch(() => {});   // gleiche Webseite: in der Ansicht bleiben
            else openOutside(url);
            return { action: 'deny' };
        });
        wc.on('will-attach-webview', ev => ev.preventDefault());   // keine verschachtelten <webview>
    });
}

/**
 * Voice 2.0: schneller Kanal für Sprachrahmen zwischen Oberfläche (renderer/js/nexus-voice2-audio.js) und backend/voice2.js –
 * ein MessagePort statt des normalen „nexus.php“-Wegs. Nur das Hauptfenster (Hauptframe unter app://nexus/) bekommt einen Port;
 * ein neuer Port ersetzt den alten (z. B. nach Neuladen der Seite).
 */
ipcMain.on('nexus-v2-port', e => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents || !nexus || !nexus.voice2) return;
    if (!e.senderFrame || e.senderFrame !== win.webContents.mainFrame || !String(e.senderFrame.url).startsWith('app://nexus/')) return;
    const { port1, port2 } = new MessageChannelMain();
    nexus.voice2.attachPort(port1);
    e.sender.postMessage('nexus-v2-port', null, [port2]);
});

function createTray() {
    tray = new Tray(nativeImage.createFromPath(path.join(RENDERER, 'icon.png')).resize({ width: 16, height: 16 }));
    tray.setToolTip('VRC Nexus');
    tray.setContextMenu(trayMenu());
    tray.on('click', () => { if (win.isVisible()) win.focus(); else win.show(); });
}

function trayMenu() {
    return Menu.buildFromTemplate([
        { label: 'VRC Nexus öffnen', click: () => { win.show(); win.focus(); } },
        { type: 'separator' },
        { label: 'Mini-Modus', click: () => host.miniToggle() },
        { label: 'Spielerliste', click: () => host.showTab('players') },
        { label: 'Werkzeuge', click: () => host.showTab('tools') },
        { label: '▶ VRChat starten', click: () => nexus && nexus.tools.launch('').catch(e => notify('VRC Nexus', e.message)) },
        { label: 'Nach Updates suchen', click: () => nexus && nexus.updater.check().then(st => notify('VRC Nexus', st.available ? 'Version ' + st.version + ' ist verfügbar – Einstellungen → System → Jetzt aktualisieren.' : 'Du hast die neueste Version (' + st.current + ').')).catch(e => notify('VRC Nexus', e.message)) },
        { type: 'separator' },
        { label: 'Mit Windows starten', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin,
          click: m => { nexus.settings.save({ 'sys.autostart': m.checked }); } },
        { label: 'Datenordner öffnen', click: () => shell.openPath(app.getPath('userData')) },
        { type: 'separator' },
        { label: 'Beenden', click: () => { quitting = true; app.quit(); } },
    ]);
}

// 9.4: Grundschutz für JEDES Fenster der App (auch Mini-Modus und SteamVR-Overlays): keine fremden Seiten, keine neuen Fenster,
// keine <webview> – das Hauptfenster setzt danach seine eigenen (gleich strengen) Regeln, die Admin-<webview> hat hardenAdminWeb.
app.on('web-contents-created', (e, wc) => {
    if (wc.getType() === 'webview' || LOGINWIN.owns(wc)) return;   // 9.7.x: Anmeldefenster hat eigene Regeln (backend/loginwin.js)
    wc.setWindowOpenHandler(({ url }) => { if (EXT.external(url)) shell.openExternal(url).catch(() => {}); return { action: 'deny' }; });
    wc.on('will-navigate', (ev, url) => { if (!String(url).startsWith('app://nexus/')) ev.preventDefault(); });
    wc.on('will-attach-webview', ev => { if (!win || wc !== win.webContents) ev.preventDefault(); });
});

app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });

app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    // Übersetzer „VRChat → Text“: getDisplayMedia liefert den Windows-Systemton (Loopback) – das Bild wird in der Seite sofort verworfen
    try {
        session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
            // 9.3: gezielte Freigabe (Clip-Rückblick / Musik-Visualisierung) – gilt einmal, 20 s, nur für die App-Seite; sonst wie bisher
            const p = capturePending; capturePending = null;
            if (p && Date.now() < p.until && req.frame && /^app:\/\/nexus\//.test(String(req.frame.url || ''))) {
                desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false }).then(src => {
                    const sp = p.spec || {};
                    const screens = src.filter(x => /^screen:/.test(x.id));
                    const pick = sp.purpose === 'audio' ? screens[0]
                        : sp.id ? src.find(x => x.id === sp.id)
                        : sp.kind === 'screen' ? screens[0] : src.find(x => /^screen:/.test(x.id) ? false : /^VRChat$/i.test(String(x.name).trim()));
                    cb(pick ? Object.assign({ video: pick }, sp.audio ? { audio: sp.audio } : {}) : {});
                }).catch(() => cb({}));
                return;
            }
            // Übersetzer „VRChat → Text“: getDisplayMedia liefert den Windows-Systemton (Loopback) – das Bild wird in der Seite sofort verworfen
            desktopCapturer.getSources({ types: ['screen'] }).then(src => cb(src[0] ? { video: src[0], audio: 'loopback' } : {})).catch(() => cb({}));
        });
    } catch (e) { /* ältere Electron-Version */ }
    try {
        // 3.4 Multiaccount: jedes VRChat-Konto hat seine eigene Datenbank (profiles.json im Datenordner)
        const prof = require('./backend/profiles');
        db = await openDatabase(prof.currentFile(app.getPath('userData')).file);
        prof.applySeed(app.getPath('userData'), db);
    } catch (e) {
        dialog.showErrorBox('VRC Nexus', 'Die Datenbank konnte nicht geöffnet werden:\n' + e.message);
        app.exit(1);
        return;
    }
    nexus = new NexusApp({ db, crypt, notify, host, oscquery: true, licenseTimer: true });
    nexus.game.start(Number(nexus.settings.get('sys.log_poll_ms')) || 1000);
    nexus.tools.start();
    nexus.link.start();
    nexus.updater.start();
    host.applySpeech(nexus.speech.cfg());
    if (db.restored) setTimeout(() => notify('VRC Nexus', '☁ Cloud-Sicherung wurde eingespielt. Die vorherigen Daten liegen als „nexus.sqlite.vor-wiederherstellung“ im Datenordner.'), 3000);
    // SteamVR-Overlay: Vorschaubild muss als echte Datei vorliegen (nicht im asar-Archiv)
    const ovIcon = path.join(app.getPath('userData'), 'overlay-icon.png');
    try { fs.writeFileSync(ovIcon, fs.readFileSync(path.join(RENDERER, 'icon.png'))); } catch (e) { /* egal */ }
    vr = new VrOverlay({ exe: app.isPackaged ? path.join(process.resourcesPath, 'overlay', 'NexusOverlay.exe') : path.join(__dirname, 'overlay', 'bin', 'Release', 'net48', 'NexusOverlay.exe'),
        icon: ovIcon, userData: app.getPath('userData'), url: 'app://nexus/overlay.html', hudUrl: 'app://nexus/hud.html', handUrl: 'app://nexus/hand.html', notify,
        saveSetting: (k, v) => { try { nexus.settings.save({ [k]: v }); } catch (e) { /* egal */ } } });
    vr.apply(nexus.settings.all());
    // 9.4: jede HTML-Seite bekommt eine strenge CSP (backend/appcsp.js); POST an nexus.php nur mit dem Schlüssel der App-Seiten
    const PAGE_KEY = CSP.newKey();   // Schlüssel pro Programmstart – steckt in jeder ausgelieferten Seite (nexus-boot.js schickt ihn mit)
    const isHtml = type => /^text\/html/i.test(String(type || ''));
    const withCsp = (headers, type) => (isHtml(type) ? Object.assign({}, headers, CSP.htmlHeaders()) : headers);
    protocol.handle('app', async request => {
        const url = new URL(request.url);
        if (url.host !== 'nexus') return new Response('Nicht gefunden', { status: 404 });
        if (url.pathname === '/' || url.pathname === '/nexus.php' || url.pathname === '/index.html') {
            if (request.method === 'POST' && !CSP.postAllowed(n => request.headers.get(n), PAGE_KEY)) return new Response(JSON.stringify({ error: 'Nicht erlaubt.' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
            const r = await handleWebRequest(nexus, request);
            const h = r.headers || {}, type = h['Content-Type'] || h['content-type'];
            return new Response(isHtml(type) && typeof r.body === 'string' ? CSP.injectKey(r.body, PAGE_KEY) : r.body, { status: r.status, headers: withCsp(h, type) });
        }
        if (url.pathname.startsWith('/plugin-panel/')) {   // 9.4 Plugins 2.0: Panel eines Plugins – eigene, abgeschottete CSP, kein Seiten-Schlüssel
            if (request.method !== 'GET' || !nexus.plugins) return new Response('Nicht gefunden', { status: 404 });
            const r = nexus.plugins.panelPage(url.pathname.slice('/plugin-panel/'.length));
            return new Response(r.body, { status: r.status, headers: r.headers });
        }
        const file = path.normalize(path.join(RENDERER, decodeURIComponent(url.pathname)));
        if (!file.startsWith(RENDERER + path.sep) || !fs.existsSync(file) || path.basename(file) === 'page.html') return new Response('Nicht gefunden', { status: 404 });
        const type = MIME[path.extname(file)] || 'application/octet-stream';
        const body = isHtml(type) ? CSP.injectKey(fs.readFileSync(file, 'utf8'), PAGE_KEY) : fs.readFileSync(file);
        return new Response(body, { headers: withCsp({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' }, type) });
    });
    createWindow();
    createTray();
    // Weltweite Spielerzahl alle 15 min messen (öffentlich, ohne Anmeldung)
    const sample = () => { if (nexus.settings.get('sys.global_sample')) nexus.x.visitsSample().catch(() => {}); };
    sample();
    setInterval(sample, 15 * 60 * 1000);
});

app.on('before-quit', () => { quitting = true; try { if (nexus && nexus.dance) nexus.dance.stop('quit'); } catch (e) { /* egal */ } try { if (vr) vr.stop(); if (nexus) { nexus.game.stop(); nexus.tools.stop(); } if (db) db.close(); } catch (e) { /* egal */ } });
app.on('window-all-closed', () => { /* läuft im Infobereich weiter */ });

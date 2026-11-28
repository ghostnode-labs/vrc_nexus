'use strict';
/*
 * 9.0: 👑 Admin → 🌐 Webseite – der Admin-Bereich der GhostNode-Webseite eingebettet (Electron-<webview>, nur Besitzer).
 * Reine Hilfsfunktionen (ohne Electron), damit main.js, das Backend und die Tests dieselben Regeln nutzen:
 *  - erlaubte Ursprünge = die konfigurierten GhostNode-Adressen (backend/servers.js), nur https, ohne Zugangsdaten in der Adresse
 *  - alles andere öffnet main.js im externen Browser, nie in der App
 *  - Downloads nur für die Exporte des Admin-Bereichs (admin.php, backup.php)
 */
const PARTITION = 'persist:gnadmin';
const ADMIN_PATH = '/admin.php';
const DOWNLOAD_PATHS = ['/admin.php', '/backup.php'];

/** Adresse sicher zerlegen – null, wenn ungültig */
function parse(u) {
    if (typeof u !== 'string' || !u || u.length > 4096 || /[\s\u0000-\u001f\\]/.test(u)) return null;
    try { return new URL(u); } catch (e) { return null; }
}

/** Ursprung (https://host[:port]) einer Basisadresse – nur https, ohne Benutzer/Passwort */
function originOf(base) {
    const p = parse(String(base || '').replace(/\/+$/, ''));
    if (!p || p.protocol !== 'https:' || p.username || p.password || !p.hostname) return '';
    return p.origin.toLowerCase();
}

/** Liste der erlaubten Ursprünge aus der Server-Liste (servers.LISTS.nexus) plus der aktuell aktiven Adresse */
function origins(list, active) {
    const out = [];
    for (const b of [active].concat(list || [])) { const o = originOf(b); if (o && !out.includes(o)) out.push(o); }
    return out;
}

/** gehört die Adresse zu einem erlaubten Ursprung? (exakter Vergleich, keine Subdomains, kein http) */
function allowed(u, allow) {
    const p = parse(u);
    if (!p || p.protocol !== 'https:' || p.username || p.password) return false;
    return (allow || []).includes(p.origin.toLowerCase());
}

/** Download nur von den Export-Seiten des Admin-Bereichs */
function downloadAllowed(u, allow) {
    if (!allowed(u, allow)) return false;
    return DOWNLOAD_PATHS.includes(parse(u).pathname);
}

/** Startadresse des Admin-Bereichs; optional ein Bereich (?tab=…) – nur einfache Kennungen wie „nx_warn“ */
function adminUrl(base, tab) {
    const o = originOf(base);
    if (!o) return '';
    const t = String(tab || '');
    return o + ADMIN_PATH + (/^[a-z][a-z0-9_]{0,31}$/.test(t) ? '?tab=' + t : '');
}

/** Was tun mit einer Navigation in der eingebetteten Ansicht? 'allow' | 'external' (https/http im Browser) | 'block' */
function decide(u, allow) {
    if (allowed(u, allow)) return 'allow';
    const p = parse(u);
    if (p && (p.protocol === 'https:' || p.protocol === 'http:') && !p.username && !p.password) return 'external';
    return 'block';
}

/** Festgelegte, sichere Einstellungen für die Gast-Seite (will-attach-webview überschreibt alles damit) */
const GUEST_PREFS = Object.freeze({
    nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false, contextIsolation: true, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false, plugins: false, experimentalFeatures: false, webviewTag: false,
    navigateOnDragDrop: false, safeDialogs: true, spellcheck: false, javascript: true, enableBlinkFeatures: '', disableBlinkFeatures: '',
});

/** webPreferences einer Gast-Seite härten (Preload entfernen, feste Werte setzen) – verändert das Objekt und gibt es zurück */
function hardenPrefs(wp) {
    wp = wp || {};
    for (const k of ['preload', 'preloadURL', 'additionalArguments']) delete wp[k];
    return Object.assign(wp, GUEST_PREFS);
}

/** Darf diese <webview> angehängt werden? Nur Besitzer, nur unsere Partition, nur eine erlaubte Startadresse */
function attachOk({ owner, partition, src }, allow) {
    return !!owner && partition === PARTITION && allowed(src, allow);
}

module.exports = { PARTITION, ADMIN_PATH, DOWNLOAD_PATHS, GUEST_PREFS, parse, originOf, origins, allowed, downloadAllowed, adminUrl, decide, hardenPrefs, attachOk };

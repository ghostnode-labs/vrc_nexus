'use strict';
/*
 * 9.4: Content-Security-Policy für alle Seiten unter app://nexus/ (Hauptfenster, Mini-Modus, SteamVR-Overlays)
 * und die Herkunftsprüfung für POST an „nexus.php“. Eigene Regeln für GhostNode Labs, ohne Electron (testbar).
 *
 * - script-src 'self': nur Skript-Dateien aus renderer/js – kein Inline-Skript, keine on…=-Attribute, kein eval.
 * - style-src 'unsafe-inline': die Oberfläche setzt viele style="…"-Attribute und element.style (Masonry, Themes);
 *   CSS kann kein Skript ausführen, darum bleibt das erlaubt (bewusste Ausnahme).
 * - img/media https:, data:, blob:: Bilder von VRChat und Webseiten, Vorschauen und Aufnahmen.
 * - connect-src https:: Avatar-Datenbanken werden direkt aus der Oberfläche gefragt (nexus.js avDbBrowser).
 * - frame-src: nur die lokalen OBS-Quellen (Stream-Studio-Vorschau) und (9.4) die Panels von Plugins unter app://nexus/plugin-panel/
 *   – die laufen mit eigener CSP „sandbox allow-scripts“ (undurchsichtige Herkunft, kein Netz, siehe plugins.js panelCsp). Die Admin-<webview> zählt nicht als Rahmen (geprüft mit
 *   Electron 45: frame-src greift dort nicht) – sie wird in main.js über will-attach-webview auf Besitzer, eigene Partition,
 *   GhostNode-Adressen, kein Node und kein Preload beschränkt.
 */
function csp() {
    return [
        "default-src 'self'",
        "script-src 'self'",
        "worker-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' https: data: blob:",
        "media-src 'self' https: data: blob: mediastream:",
        "font-src 'self' data:",
        "connect-src 'self' https:",
        'frame-src http://127.0.0.1:* app://nexus/plugin-panel/',
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');
}

/** Zusatz-Kopfzeilen für HTML-Antworten */
function htmlHeaders() {
    return { 'Content-Security-Policy': csp(), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
}

/*
 * Herkunftsprüfung für POST an nexus.php: Electron reicht bei app:// weder „Origin“ noch „Sec-Fetch-*“ durch.
 * Darum bekommt jede Seite der App beim Ausliefern einen Schlüssel pro Programmstart (<meta name="nexus-key">),
 * renderer/js/nexus-boot.js schickt ihn als Kopfzeile „X-Nexus-Key“ mit. Fremde Ursprünge (z. B. eine Seite von
 * http://127.0.0.1 in einem Rahmen) können die Seite nicht lesen und keine eigene Kopfzeile ohne CORS setzen.
 */
const KEY_HEADER = 'x-nexus-key';
const crypto = require('crypto');

function newKey() { return crypto.randomBytes(24).toString('hex'); }

/** Schlüssel in eine HTML-Seite einsetzen (direkt nach <head>) */
function injectKey(html, key) {
    const meta = '<meta name="nexus-key" content="' + String(key).replace(/[^0-9a-f]/g, '') + '">';
    const s = String(html);
    return /<head[^>]*>/i.test(s) ? s.replace(/<head[^>]*>/i, m => m + meta) : meta + s;
}

/** Darf ein POST an nexus.php ausgeführt werden? get(name) liest eine Kopfzeile (Headers.get). Vergleich zeitkonstant. */
function postAllowed(get, key) {
    const got = Buffer.from(String(get(KEY_HEADER) || ''));
    const want = Buffer.from(String(key || ''));
    return want.length >= 32 && got.length === want.length && crypto.timingSafeEqual(got, want);
}

module.exports = { csp, htmlHeaders, postAllowed, injectKey, newKey, KEY_HEADER };

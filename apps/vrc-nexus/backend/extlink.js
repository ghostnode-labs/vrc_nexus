'use strict';
/*
 * 9.4: Welche Adressen darf die App an das Betriebssystem weitergeben (shell.openExternal)?
 * Eigene Regel für GhostNode Labs, ohne Electron (testbar):
 *  - https: jede Webseite (ohne Benutzer/Passwort in der Adresse)
 *  - http:  nur der eigene Rechner (127.0.0.1 / localhost – OBS-Browserquellen der App)
 *  - vrchat://launch?… (Instanz beitreten) und steam://run/438100/… (VRChat über Steam starten)
 * Alles andere (file:, javascript:, ms-…:, Programme, UNC-Pfade …) wird nie geöffnet.
 */
const STEAM_VRCHAT = /^steam:\/\/run\/438100\/\//i;

function parse(u) {
    if (typeof u !== 'string' || !u || u.length > 4096 || /[\s\u0000-\u001f\u007f\\]/.test(u)) return null;
    try { return new URL(u); } catch (e) { return null; }
}

/** darf diese Adresse nach draußen? */
function external(u) {
    const p = parse(u);
    if (!p || p.username || p.password) return false;
    switch (p.protocol) {
        case 'https:': return !!p.hostname;
        case 'http:': return ['127.0.0.1', 'localhost', '[::1]'].includes(p.hostname.toLowerCase());
        case 'vrchat:': return /^vrchat:\/\/launch\?/i.test(u);
        case 'steam:': return STEAM_VRCHAT.test(u);
        default: return false;
    }
}

module.exports = { external, parse };

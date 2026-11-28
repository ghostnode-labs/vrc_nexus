'use strict';
/*
 * 9.0: Controller- und Tracker-Akkus für die Uhr (Gegenstelle: Bat.java / „Akkus“-Seite der Wear-OS-App).
 * Reine Funktionen ohne Seiteneffekte – die Zeit wird hineingereicht, damit sie sich testen lässt.
 * Quelle: Geräteliste des SteamVR-Helfers (vroverlay.js onDevices): { i, cls, role, model, serial, on, bat (-1 = keiner), chg }.
 */
const KINDS = ['hmd', 'left', 'right', 'tracker'];
const MAX_DEV = 12, MAX_AGE = 5 * 60000, REFRESH = 60000;
const cut = (s, n) => String(s == null ? '' : s).slice(0, n);

/** Kurzname fürs kleine Display */
function devName(d, kind) {
    if (kind === 'hmd') return 'Headset';
    if (kind === 'left') return 'Controller links';
    if (kind === 'right') return 'Controller rechts';
    return d.cls === 'controller' ? 'Controller' : 'Tracker' + (d.model ? ' ' + cut(d.model, 16) : '');
}
/** Geräteliste → kompakte Liste { id, kind, name, pct, chg }. Nur verbundene Geräte mit Akku-Anzeige; Basisstationen entfallen. */
function buildList(list) {
    const out = [];
    for (const d of Array.isArray(list) ? list : []) {
        if (!d || !d.on || !(Number(d.bat) >= 0)) continue;
        const kind = d.cls === 'hmd' ? 'hmd' : d.cls === 'controller' ? (d.role === 'left' ? 'left' : d.role === 'right' ? 'right' : 'tracker') : d.cls === 'tracker' ? 'tracker' : '';
        if (!kind) continue;
        out.push({ id: cut(d.serial || 'i' + d.i, 40), kind, name: devName(d, kind), pct: Math.max(0, Math.min(100, Math.round(Number(d.bat)))), chg: !!d.chg });
        if (out.length >= MAX_DEV) break;
    }
    out.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return out;
}
const warnOf = w => Math.max(5, Math.min(60, Math.round(Number(w)) || 20));
/** unverändert? (Prozent weniger als 1 % Unterschied, gleicher Aufbau, Laden und Schwelle) */
function same(a, b) {
    if (!a || !b || a.warn !== b.warn || a.list.length !== b.list.length) return false;
    return a.list.every((x, i) => { const y = b.list[i]; return x.id === y.id && x.kind === y.kind && x.name === y.name && x.chg === y.chg && Math.abs(x.pct - y.pct) < 1; });
}
/**
 * Drosselung: liefert die zuletzt gebildete Nutzlast, solange sich nichts um ≥ 1 % geändert hat – neu gebildet wird bei Änderung
 * oder spätestens nach 60 s. null, wenn die SteamVR-Werkzeuge aus sind, keine Geräte da sind oder die Daten älter als 5 min sind.
 * @param now () => Millisekunden (Zeit eingespeist)
 * @returns f({ enabled, devices: { list, at }, warn }) → { t, warn, list } | null
 */
function makeBat(now) {
    let last = null, lastAt = 0;
    return function bat(src) {
        const t = now();
        if (!src || !src.enabled || !src.devices || !Array.isArray(src.devices.list) || t - (Number(src.devices.at) || 0) > MAX_AGE) { last = null; return null; }
        const list = buildList(src.devices.list);
        if (!list.length) { last = null; return null; }
        const cur = { warn: warnOf(src.warn), list };
        if (last && same(last, cur) && t - lastAt < REFRESH) return last.out;
        cur.out = { t, warn: cur.warn, list }; last = cur; lastAt = t;
        return cur.out;
    };
}
module.exports = { buildList, makeBat, warnOf, REFRESH };

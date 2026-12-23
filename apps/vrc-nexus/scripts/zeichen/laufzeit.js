// SPDX-License-Identifier: AGPL-3.0-only
// Eigene Bedien-Zeichen zur Laufzeit. Die Zeichen sind Buchstaben unserer Schrift „GN Zeichen“ (U+E000–E1FF); alles, was diese Schrift
// nicht hat (Tooltips, Auswahllisten, Benachrichtigungen, Zwischenablage, Sprachausgabe, VRChat/Discord …), bekommt reinen Text.
(function (global) {
    'use strict';
    const D = /*DATEN*/null;
    const PUA = /[\uE000-\uE1FF]/;
    const ALLE = /[\uE000-\uE1FF]/g;
    const NUR = /^[\uE000-\uE1FF\s]+$/;
    const AMPEL = /([\uE100-\uE107]) ?(?=(weiter|langsamer|stopp|Stopp|Ja\b|Nein\b|Vielleicht\b))/g;
    const WORT = {};
    for (const [zeichen, wort] of Object.values(D.dots)) WORT[zeichen] = wort;
    const NAMEN = { speichern: 'Speichern', loeschen: 'Löschen', bearbeiten: 'Bearbeiten', suchen: 'Suchen', kopieren: 'Kopieren', herunterladen: 'Herunterladen', hochladen: 'Hochladen',
        senden: 'Senden', plus: 'Hinzufügen', minus: 'Entfernen', kreuz: 'Entfernen', haken: 'Bestätigen', 'neu-laden': 'Neu laden', zurueck: 'Zurück', weiter: 'Weiter', hoch: 'Nach oben', runter: 'Nach unten',
        extern: 'Öffnen', link: 'Link', anheften: 'Anheften', lesezeichen: 'Merken', mehr: 'Mehr', menue: 'Menü', warnung: 'Warnung', info: 'Info', frage: 'Hilfe', stopp: 'Stopp', verboten: 'Blockieren',
        schloss: 'Sperren', offen: 'Entsperren', schild: 'Schutz', stern: 'Favorit', herz: 'Herz', glocke: 'Benachrichtigungen', 'glocke-aus': 'Stumm', auge: 'Anzeigen', 'auge-zu': 'Ausblenden',
        play: 'Abspielen', pause: 'Pause', halt: 'Stoppen', aufnahme: 'Aufnahme', ueberspringen: 'Weiter', anfang: 'Zurück', person: 'Profil', personen: 'Personen', zahnrad: 'Einstellungen', chat: 'Chat',
        brief: 'Nachricht', telefon: 'Anrufen', bild: 'Bild', kamera: 'Foto', video: 'Video', ton: 'Ton', stumm: 'Stumm', mikrofon: 'Mikrofon', kalender: 'Kalender', ort: 'Ort' };
    const name = {};
    for (const [n, cp] of Object.entries(D.code)) name[String.fromCharCode(cp)] = NAMEN[n] || n.charAt(0).toUpperCase() + n.slice(1);
    for (const z of Object.keys(WORT)) name[z] = WORT[z];

    /** Zeichen aus Text nehmen: reiner Text für alles, was unsere Schrift nicht hat */
    function klar(s) {
        if (typeof s !== 'string' || !PUA.test(s)) return s;
        const t = s.replace(AMPEL, (m, z) => WORT[z] + ' = ');
        const out = t.replace(/ ?[(（][\uE000-\uE1FF\s]+[)）]/g, '').replace(/[\uE000-\uE1FF] ?/g, '');   // „(Zeichen)“ verschwindet samt Klammern
        return out.trim() ? out.replace(/ +$/, '') : '';
    }
    // Zeichen → festes Haupt-Emoji (motive.js HAUPT): Ein Wert, der NUR aus einem Zeichen besteht, ist eine gespeicherte Angabe
    // (Symbol eines Knopfs, Arbeitsbereichs …). Sie bleibt als Emoji erhalten – angezeigt wird sie über sym() wieder als Zeichen.
    const rueck = {};
    for (const [n, e] of Object.entries(D.haupt)) if (Object.hasOwn(D.code, n)) rueck[String.fromCharCode(D.code[n])] = e;
    for (const [e, [z]] of Object.entries(D.dots)) rueck[z] = e;
    const wert = s => [...s.trim()].map(z => rueck[z] || '').join('');
    /** Parameter aus der Oberfläche: nur-Zeichen-Werte (auch in JSON) zurück zum Emoji, Zeichen in Sätzen entfernen */
    function eingabe(s) {
        if (!PUA.test(s)) return s;
        if (NUR.test(s)) return wert(s);
        return klar(s.replace(/"([\uE000-\uE1FF]+)"/g, (m, z) => JSON.stringify(wert(z))));
    }
    /** wie eingabe(), für ganze Datensätze */
    function klarAlles(v, tiefe = 0) {
        if (typeof v === 'string') return eingabe(v);
        if (!v || typeof v !== 'object' || tiefe > 12) return v;
        if (Array.isArray(v)) return v.map(x => klarAlles(x, tiefe + 1));
        if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) return v;
        const o = {};
        for (const k of Object.keys(v)) o[k] = klarAlles(v[k], tiefe + 1);
        return o;
    }
    const bare = e => String(e || '').replace(/\uFE0F|[\u{1F3FB}-\u{1F3FF}]/gu, '');
    const zeichen = n => (Object.hasOwn(D.code, n) ? String.fromCharCode(D.code[n]) : '');
    /** Zeichen eines Listeneintrags aus Daten (auch alte, gespeicherte Vorgaben): bekanntes Emoji → eigenes Zeichen, sonst unverändert */
    function sym(v) {
        const k = bare(v);
        if (Object.hasOwn(D.dots, k)) return D.dots[k][0];
        if (Object.hasOwn(D.map, k)) return zeichen(D.map[k]) || String(v);
        return String(v || '');
    }
    /** Emojis aus eigenen, mitgelieferten Texten nehmen (Versionshinweise) – nie auf Texte von Menschen anwenden */
    function ohne(s) {
        return String(s || '').replace(/\u{1F51E}\uFE0F? ?(?=18)/gu, '').replace(/\u{1F51E}\uFE0F?/gu, '18+')
            .replace(/(?:(?![©®™‼⁉↔↕↖↗↘↙↩↪▪▫▶◀◻◼◽◾✓✕✗★☆])\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}])(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}]|\u20E3|\u200D\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}])* ?/gu, '');
    }
    // Eingabefelder für gespeicherte Symbole zeigen das Zeichen, merken sich aber das Original (data-orig). Nur wenn das Feld
    // wirklich geändert wurde, gilt der neue Inhalt – ein Emoji, das jemand selbst gewählt hat, wird beim Speichern nie ausgetauscht.
    const feld = el => (el.dataset && el.dataset.orig !== undefined && el.value === sym(el.dataset.orig) ? el.dataset.orig : el.value);
    const api = { klar, klarAlles, eingabe, ohne, feld, sym, zeichen, name: z => name[z] || '' };
    // Als Modul geladen (Hauptprozess, Tests, Android-Bündel) nur die Funktionen: Auf der Seite arbeitet allein js/gn-zeichen.js –
    // sonst würden dieselben Elemente zweimal beobachtet und die Grenzen nach außen zweimal umgesetzt.
    if (typeof module === 'object' && module.exports) { module.exports = api; return; }
    global.GN_Z = api;
    const doc = global.document;
    if (!doc || !global.MutationObserver) return;

    // ---------- Oberfläche ----------
    const ATTR = ['title', 'placeholder', 'aria-label', 'alt', 'data-tip', 'label'];
    const labelAus = t => [...t.replace(/\s+/g, '')].map(z => name[z] || '').filter(Boolean).join(', ');
    function attrs(el) {
        for (const a of ATTR) {
            const v = el.getAttribute(a);
            if (v && PUA.test(v)) el.setAttribute(a, klar(v) || labelAus(v));
        }
    }
    function text(n) {
        const v = n.nodeValue, p = n.parentElement;
        if (!p || !PUA.test(v)) return;
        if (p.tagName === 'OPTION' || p.tagName === 'TITLE') { const k = klar(v) || labelAus(v); if (k !== v) n.nodeValue = k; return; }
        // Zeichen ganz allein: Screenreader bekommen ein Wort (Zustände immer, Knöpfe/Links nur ohne eigenen Namen)
        if (!NUR.test(p.textContent)) return;
        const knopf = p.closest('button, a[href], [role=button], [role=tab], [role=menuitem]');
        if (knopf) {
            if (NUR.test(knopf.textContent) && !knopf.hasAttribute('aria-label') && !knopf.hasAttribute('title')) knopf.setAttribute('aria-label', labelAus(knopf.textContent));
            if (!/[\uE100-\uE1FF]/.test(v)) return;
        }
        if (/[\uE100-\uE1FF]/.test(v) && !p.hasAttribute('aria-label')) { p.setAttribute('role', 'img'); p.setAttribute('aria-label', labelAus(v)); if (!p.title) p.title = labelAus(v); }
    }
    function walk(root) {
        if (root.nodeType === 3) { text(root); return; }
        if (root.nodeType !== 1) return;
        attrs(root);
        const w = doc.createTreeWalker(root, 5);   // Elemente und Text
        let n;
        while ((n = w.nextNode())) { if (n.nodeType === 3) text(n); else attrs(n); }
    }
    const obs = new global.MutationObserver(list => {
        for (const m of list) {
            if (m.type === 'attributes') attrs(m.target);
            else if (m.type === 'characterData') text(m.target);
            else m.addedNodes.forEach(walk);
        }
    });
    const start = () => { walk(doc.documentElement); obs.observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR }); };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();

    // ---------- Grenzen nach außen ----------
    const N = global.Notification;
    if (N) {
        const Klar = function (titel, opts) { return new N(klar(String(titel)), opts && Object.assign({}, opts, opts.body ? { body: klar(String(opts.body)) } : {})); };
        Object.defineProperty(Klar, 'permission', { get: () => N.permission });
        Klar.requestPermission = (...a) => N.requestPermission(...a);
        global.Notification = Klar;
    }
    const cb = global.navigator && global.navigator.clipboard;
    if (cb && cb.writeText) { const w = cb.writeText.bind(cb); try { cb.writeText = t => w(klar(String(t))); } catch (e) { /* schreibgeschützt */ } }
    const U = global.SpeechSynthesisUtterance;
    if (U) global.SpeechSynthesisUtterance = class extends U { constructor(t) { super(t === undefined ? t : klar(String(t))); } };
    for (const f of ['alert', 'confirm', 'prompt']) { const o = global[f]; if (o) global[f] = (t, ...a) => o.call(global, klar(String(t)), ...a); }
})(typeof window === 'object' ? window : globalThis);

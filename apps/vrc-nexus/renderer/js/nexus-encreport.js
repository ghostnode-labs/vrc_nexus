/* SPDX-License-Identifier: AGPL-3.0-only */
/* Meldungen aus 🔒-Kanälen und Foto-Alben: gemeinsame Teile für nexus-rooms.js und nexus-albums.js – Grund abfragen, Kennzeichen „Signatur
 * bestätigt“ / „Nicht bestätigt“, Begründung getrennt vom geprüften Inhalt, Rückmeldungen der Webseite vollständig zeigen.
 * Webseite ohne die neuen Felder (verified, unverified, notice, hidden, image, gone): alles wie bisher. */
(function () {
    'use strict';
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const esc = s => window.NexusUI.esc(s);
    const MINOR = 'Verdacht auf Minderjährige';   // derselbe Wortlaut wie auf der Webseite (NC_MINOR_LABEL), Kennung category 'minor'
    const STAFF = /\s*(Die gemeldete Person gehört selbst zum Team[\s\S]*)$/;
    /** Webseite hat den Inhalt nicht geprüft? (ohne Angabe: ältere Webseite nimmt nur Geprüftes an) */
    const unproven = r => !!r.unverified || r.verified === false;
    /** Hinweis der Webseite steht für ältere Apps zusätzlich im Text – hier nicht doppelt zeigen */
    const strip = (r, text) => { const t = String(text || ''), n = String(r.notice || ''); return n && t.startsWith(n) ? t.slice(n.length).replace(/^[\s·]+/, '') : t; };
    window.NexusReport = {
        unproven, strip,
        pill: (r, photo) => unproven(r) ? '<span class="vx-pill rep">\uE01E ' + esc(T('Nicht bestätigt')) + '</span> <span class="small">' + esc(T(photo ? 'Die Webseite konnte das Bild nicht prüfen – sieh im Album selbst nach.' : 'Der Inhalt stammt von der meldenden Person und kann gefälscht sein.')) + '</span>'
            : '<span class="vx-pill">\uE00C ' + esc(T('Signatur bestätigt')) + '</span>',
        /** die Begründung ist nie geprüft – deshalb eigene Zeile mit eigener Beschriftung */
        reason: (r, text) => '<p class="small rp-why"><b>' + esc(T('Begründung der meldenden Person:')) + '</b> ' + esc(strip(r, text) || '–') + '</p>',
        /** Rückmeldung der Webseite; ein angehängter Zusatzsatz wird einzeln übersetzt und immer mit angezeigt */
        msg(m) { const s = String(m || ''), x = STAFF.exec(s); return x ? T(s.slice(0, x.index)) + ' ' + T(x[1]) : T(s); },
        /** Grund abfragen → { reason, category } oder null */
        async ask(message) {
            const d = await window.NexusUI.ask(message, { maxLength: 260, okLabel: T('Melden'), choice: { label: 'Grund', options: [['', 'Anderer Grund (bitte beschreiben)'], ['minor', MINOR]] } });
            if (!d) return null;
            const text = d.text.trim(), minor = d.choice === 'minor';
            if (!minor && !text) return null;
            return { reason: minor ? MINOR + (text ? ': ' + text : '') : text, category: minor ? 'minor' : '' };
        },
        /** nach einer abgeschickten Meldung mit diesem Grund: deutlich sagen, nichts zu sichern */
        done(category) { if (category === 'minor') return window.NexusUI.notice(T('Bitte nichts herunterladen oder weiterschicken.')); },
        /** „Meldung nicht gefunden.“ (schon erledigt o. Ä.) ist kein Fehler */
        gone: e => /^Meldung nicht gefunden/.test(String(e && e.message)),
    };
}());

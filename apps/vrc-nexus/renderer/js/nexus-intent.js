/* VRC Nexus 9.4 – lokaler Assistent: kleiner eigener Absicht-Erkenner (Regeln + unscharfer Wortvergleich, Deutsch + Englisch).
 * Kein Sprachmodell, kein Download, kein Netz. Erkennt: Panik, Stopp, Seiten öffnen, Einstellungen finden, sichere Einstellungen
 * umschalten (nur die Liste SAFE), Theme, Status, einfache Automatik-Regeln („wenn … dann …“), Zeitleiste zu einem Datum, Vorschläge;
 * alles andere ist eine Frage an die Offline-Hilfe.
 * Sicherheit: 18+-Dinge, Freischaltungen, Besitzer-/Admin-Rechte erkennt er nur, um sie ABZULEHNEN (type 'blocked'); Panik/Stopp gehen immer.
 * Läuft im Fenster (window.NexusIntent) und in Node (module.exports) – Backend (backend/assist.js) und Tests nutzen dieselbe Datei. */
(function (root) {
    'use strict';
    const HS = typeof module !== 'undefined' && module.exports ? require('./nexus-helpsearch') : root.NexusHelpSearch;
    const fold = s => HS.fold(String(s == null ? '' : s));
    const toks = s => HS.tokens(s);

    /**
     * Einstellungen, die der Assistent umschalten darf – nur harmlose Darstellung/Komfort. Nie 18+, nie Konten/Verbindungen/Schlüssel.
     * key → { words: Erkennungswörter (de/en), on/off: Werte (Standard true/false), label }
     */
    const SAFE = {
        'ui.animations': { label: 'Animationen', words: ['animationen', 'animation', 'animations'] },
        'ui.contrast': { label: 'Hoher Kontrast', words: ['kontrast', 'hoher kontrast', 'contrast', 'high contrast'] },
        'ui.caps': { label: 'Überschriften in Großbuchstaben', words: ['grossbuchstaben', 'großbuchstaben', 'caps', 'uppercase', 'versalien'] },
        'ui.spacing': { label: 'Mehr Zeichen- und Wortabstand', words: ['zeichenabstand', 'wortabstand', 'letter spacing', 'spacing'] },
        'ui.underline_links': { label: 'Links unterstreichen', words: ['links unterstreichen', 'unterstreichen', 'underline links', 'underline'] },
        'ui.focus_ring': { label: 'Deutlicher Fokus-Rahmen', words: ['fokus rahmen', 'fokusrahmen', 'fokus', 'focus ring', 'focus'] },
        'ui.compact': { label: 'Kompakte Freundesliste', words: ['kompakt', 'kompakte freundesliste', 'compact', 'compact friends'] },
        'ui.show_images': { label: 'Bilder anzeigen', words: ['bilder', 'images', 'pictures'] },
        'ui.background': { label: 'Hintergrund-Raster & Leuchten', words: ['hintergrund', 'raster', 'leuchten', 'background', 'glow'] },
        'ui.decorations': { label: 'Profil-Dekorationen', words: ['dekorationen', 'profil dekorationen', 'decorations'] },
        'ui.gestures': { label: 'Wischgesten', words: ['wischgesten', 'gesten', 'gestures', 'swipe'] },
        'ui.motion': { label: 'Weniger Bewegung', words: ['weniger bewegung', 'bewegung', 'reduce motion', 'reduced motion', 'motion'], on: 'reduce', off: 'system' },
        'notify.desktop': { label: 'Windows-Benachrichtigungen', words: ['benachrichtigungen', 'desktop benachrichtigungen', 'windows benachrichtigungen', 'notifications'] },
        'notify.tts': { label: 'Benachrichtigungen vorlesen', words: ['vorlesen', 'benachrichtigungen vorlesen', 'read aloud', 'read notifications'] },
        'social.show_offline': { label: 'Offline-Freunde zeigen', words: ['offline freunde', 'offline friends', 'show offline'] },
        'smart.on': { label: 'Smarte Vorschläge', words: ['vorschlaege', 'vorschläge', 'smarte vorschlaege', 'suggestions'] },
        'sys.autostart': { label: 'Mit Windows starten', words: ['autostart', 'mit windows starten', 'start with windows'] },
    };
    const THEMES = { neon: ['neon', 'dunkel', 'dunkles', 'dunklen', 'dark', 'standard', 'default'], midnight: ['mitternacht', 'midnight'], snow: ['schnee', 'snow', 'hell', 'helles', 'hellen', 'light'],
        sakura: ['sakura'], warm: ['warm'], beach: ['beach', 'strand'], auto: ['automatisch', 'auto', 'system'] };
    const STATUS = { 'join me': ['join me', 'joinme', 'komm vorbei', 'blau', 'blue'], active: ['online', 'aktiv', 'active', 'gruen', 'green'],
        'ask me': ['ask me', 'askme', 'frag mich', 'orange'], busy: ['busy', 'beschaeftigt', 'beschäftigt', 'nicht stoeren', 'nicht stören', 'dnd', 'rot', 'red'] };
    /** Auslöser und Schritte, die der Assistent als Regel anlegen darf (Teilmenge von backend/automation.js / macros.js) */
    const RULE_TRIGGERS = ['world_join', 'time', 'friend_online', 'friend_offline', 'vrc_start', 'vrc_quit', 'screenshot', 'afk_on', 'afk_off', 'player_join'];
    const RULE_STEPS = ['chatbox', 'status', 'notify', 'rotator', 'typing', 'wait'];
    /** Seiten, die der Assistent nie öffnet (eigene Schranken) */
    const NO_TABS = /^(nsfw|admin)$/;
    /** 18+, Freischalten, Besitzer: nur ablehnen */
    const BLOCK = ['nsfw', 'erp', 'adult', 'lewd', 'toy', 'toys', 'spielzeug', 'vibe', 'lovense', 'intiface', 'freischalten', 'freischaltung', 'entsperren', 'unlock', 'besitzer', 'owner',
        'admin', 'altersverifikation', 'altersnachweis', 'verified', 'verifizieren', 'age', 'ab18', 'u18'];
    const ADULT_RAW = /18\s*\+|🔞|\bab\s*18\b/i;
    const blocked = (raw, t) => ADULT_RAW.test(raw) || has(t, BLOCK);
    const ON = ['an', 'ein', 'einschalten', 'anschalten', 'aktivieren', 'aktiviere', 'aktiv', 'on', 'enable', 'activate', 'turn on', 'zeigen', 'zeige', 'show'];
    const OFF = ['aus', 'ausschalten', 'abschalten', 'deaktivieren', 'deaktiviere', 'off', 'disable', 'deactivate', 'turn off', 'verstecken', 'verstecke', 'hide', 'ohne'];
    const OPEN = ['oeffne', 'öffne', 'oeffnen', 'öffnen', 'open', 'geh', 'gehe', 'go', 'zu', 'to', 'wechsel', 'wechsle', 'zeig', 'zeige', 'zeigen', 'show', 'navigate', 'springe', 'jump', 'seite', 'page', 'reiter', 'tab'];
    const QUEST = ['wie', 'was', 'wo', 'warum', 'wieso', 'weshalb', 'wann', 'welche', 'welcher', 'welches', 'kann', 'how', 'what', 'where', 'why', 'when', 'which', 'can', 'does', 'is', 'hilfe', 'help', 'erklaer', 'erklär', 'explain'];
    const STOPW = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'mal', 'bitte', 'mir', 'mich', 'ich', 'du', 'mein', 'meine', 'the', 'a', 'an', 'my', 'please', 'me', 'i', 'auf', 'in', 'im', 'von', 'for', 'fuer', 'für', 'mit', 'with', 'und', 'and', 'jetzt', 'now', 'schalte', 'schalt', 'mach', 'mache', 'make', 'turn', 'set', 'setze', 'setz', 'stell', 'stelle']);

    const has = (t, list) => list.some(w => { const f = toks(w); return f.length === 1 ? t.includes(f[0]) : fold(t.join(' ')).includes(f.join(' ')); });
    const strip = (t, ...lists) => { const drop = new Set(lists.flat().map(fold)); return t.filter(x => !drop.has(x) && !STOPW.has(x)); };
    /** Ähnlichkeit zweier Wörter: gleich 1, Präfix (≥ 3 Zeichen) 0.8, ein Tippfehler 0.6 */
    function wsim(a, b) {
        if (a === b) return 1;
        if (a.length >= 3 && b.length >= 3 && (b.startsWith(a) || a.startsWith(b))) return 0.8;
        if (a.length >= 4 && HS.near(a, b)) return 0.6;
        return 0;
    }
    /** wie gut passt die Anfrage (Wörter q) zu einem Namen? Anteil der Namens-Wörter, die gefunden werden (0…1), gewichtet mit Ähnlichkeit */
    function score(q, name) {
        const n = toks(name).filter(x => !STOPW.has(x));
        if (!n.length || !q.length) return 0;
        let s = 0, hit = 0;
        for (const w of n) { let b = 0; for (const x of q) b = Math.max(b, wsim(x, w)); s += b; if (b) hit++; }
        if (!hit) return 0;
        const cover = s / n.length, prec = hit / q.length;
        return Math.min(1, cover * 0.7 + Math.min(1, prec) * 0.3);
    }
    function best(q, cands, min) {
        let top = null;
        for (const c of cands) { const sc = Math.max(...c.names.map(n => score(q, n))); if (sc >= (min || 0.6) && (!top || sc > top.score)) top = { c, score: sc }; }
        return top;
    }
    const isQuestion = (raw, t) => /\?\s*$/.test(raw) || (t.length > 1 && QUEST.map(fold).includes(t[0]));

    /** Datum aus „3.11.“, „3.11.2026“, „2026-11-03“, „heute/gestern/today/yesterday“ → 'JJJJ-MM-TT' oder '' */
    function dateOf(raw, now) {
        const n = now ? new Date(now) : new Date(), pad = x => String(x).padStart(2, '0'), out = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
        const s = fold(raw);
        let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
        if (m) return out(new Date(+m[1], +m[2] - 1, +m[3]));
        m = /\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})?/.exec(s);
        if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) { let y = m[3] ? +m[3] : n.getFullYear(); if (y < 100) y += 2000; return out(new Date(y, +m[2] - 1, +m[1])); }
        if (/\b(heute|today)\b/.test(s)) return out(n);
        if (/\b(gestern|yesterday)\b/.test(s)) return out(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1));
        if (/\b(vorgestern)\b/.test(s)) return out(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 2));
        return '';
    }
    function statusOf(t) { for (const [k, w] of Object.entries(STATUS)) if (has(t, w)) return k; return ''; }

    /** Aktion einer Regel („dann …“) → Makro-Skript (nur erlaubte Schritte) oder '' */
    function ruleAction(raw) {
        const s = String(raw || '').trim().replace(/^(dann|then|do|mach|mache)\s+/i, '');
        let m = /^(?:schreib(?:e)?|sag(?:e)?|say|write|send(?:e)?|poste?)\s+(?:in\s+die\s+chatbox\s+|in\s+chatbox\s+|to\s+(?:the\s+)?chatbox\s+)?["„“]?(.+?)["“”]?(?:\s+in\s+die\s+chatbox)?$/i.exec(s)
            || /^chatbox\s*:?\s*["„“]?(.+?)["“”]?$/i.exec(s);
        if (m && m[1].trim()) return 'chatbox ' + m[1].trim().slice(0, 144).replace(/\n/g, ' ');
        m = /^(?:status|setz(?:e)?\s+(?:den\s+)?status(?:\s+auf)?|set\s+status(?:\s+to)?)\s+(.+)$/i.exec(s);
        if (m) { const st = statusOf(toks(m[1])); if (st) return 'status ' + st.replace(' ', '_'); }
        m = /^(?:erinnere?(?:\s+mich)?(?:\s+an)?|benachrichtige?(?:\s+mich)?|notify(?:\s+me)?|remind(?:\s+me)?(?:\s+to)?|hinweis|meld(?:e|ung))\s*:?\s*(.+)$/i.exec(s);
        if (m && m[1].trim()) return 'notify ' + m[1].trim().slice(0, 140);
        m = /^(?:chatbox[- ]?)?rotator\s+(an|aus|on|off)$/i.exec(s);
        if (m) return 'rotator ' + (/^(an|on)$/i.test(m[1]) ? 'an' : 'aus');
        return '';
    }
    /** Auslöser einer Regel („wenn …“) → { trigger, arg } oder null */
    function ruleTrigger(raw) {
        const s = fold(raw), t = toks(raw);
        const hm = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/.exec(s) || (/\b([01]?\d|2[0-3])\s*uhr\b/.exec(s) ? [0, /\b([01]?\d|2[0-3])\s*uhr\b/.exec(s)[1], '00'] : null);
        if (hm && /\b(um|at|jeden|taglich|every|daily)\b|uhr/.test(s)) return { trigger: 'time', arg: String(+hm[1]).padStart(2, '0') + ':' + hm[2] };
        if (/(welt|world|instanz|instance)/.test(s) && /(betret|beitret|join|enter|komm|wechsel|lade|load)/.test(s)) return { trigger: 'world_join', arg: '' };
        if (/(screenshot|foto|photo|bild)/.test(s)) return { trigger: 'screenshot', arg: '' };
        if (/\bafk\b/.test(s)) return { trigger: /(zuruck|wieder|back|aus|off|vorbei)/.test(s) ? 'afk_off' : 'afk_on', arg: '' };
        if (/vrchat/.test(s) && /(start|offne|open|launch)/.test(s)) return { trigger: 'vrc_start', arg: '' };
        if (/vrchat/.test(s) && /(beend|schliess|quit|close|exit|zu\b)/.test(s)) return { trigger: 'vrc_quit', arg: '' };
        if (/\b(online)\b/.test(s)) {
            const skip = new Set(['wenn', 'when', 'sobald', 'if', 'ein', 'eine', 'freund', 'freundin', 'friend', 'jemand', 'someone', 'kommt', 'comes', 'goes', 'geht', 'ist', 'is', 'online', 'offline', 'a', 'mein', 'meine', 'my']);
            const name = String(raw).replace(/^\s*(wenn|when|sobald|if)\s+/i, '').split(/\s+/).filter(w => !skip.has(fold(w).replace(/[^\p{L}\p{N}]/gu, ''))).join(' ').trim();
            return { trigger: 'friend_online', arg: name.slice(0, 40) };
        }
        if (/\b(offline)\b/.test(s)) return { trigger: 'friend_offline', arg: '' };
        if (/(spieler|player|jemand|someone|leute|people)/.test(s) && /(kommt|join|betritt|enter)/.test(s)) return { trigger: 'player_join', arg: has(t, ['freund', 'freunde', 'friend', 'friends']) ? 'friends' : 'all' };
        return null;
    }
    /** „wenn X, dann Y“ / „when X then Y“ / „um 22:00 Y“ → Regel oder null */
    function parseRule(raw) {
        const s = String(raw).trim();
        let m = /^(?:wenn|when|sobald|if|immer\s+wenn|whenever)\s+(.+?)(?:,\s*|\s+)(?:dann|then)\s+(.+)$/i.exec(s);
        if (!m) m = /^(?:wenn|when|sobald|if|whenever)\s+(.+?),\s*(.+)$/i.exec(s);
        if (!m) { const t = /^((?:um|at|jeden\s+tag\s+um|daily\s+at|every\s+day\s+at)\s+(?:[01]?\d|2[0-3])(?:[:.][0-5]\d)?\s*(?:uhr)?)\s*,?\s+(.+)$/i.exec(s); if (t) m = [t[0], t[1].includes(':') || t[1].includes('.') ? t[1] : t[1].replace(/(\d+)\s*(uhr)?\s*$/i, '$1:00 uhr'), t[2]]; }
        if (!m) return null;
        const trig = ruleTrigger(m[1]);
        const script = ruleAction(m[2]);
        return { trig, script, when: m[1].trim(), then: m[2].trim() };
    }

    /**
     * Hauptfunktion. ctx: { tabs: [{ id, label }], settings: [{ key, label, section, tabName, type }], now }
     * → { type, … } – type: empty | panic | stop | blocked | status | theme | set | setting | open | timeline | suggest | rule | rule_help | help
     */
    function parse(raw, ctx) {
        ctx = ctx || {};
        raw = String(raw == null ? '' : raw).trim().slice(0, 300);
        const t = toks(raw);
        if (!t.length) return { type: 'empty' };
        const q = isQuestion(raw, t);
        // 1) Panik / Stopp: immer erlaubt, sofort (Fragen dazu gehen an die Hilfe)
        if (!q && has(t, ['panik', 'panic', 'notfall', 'emergency', 'notaus', 'sos', 'safeword'])) return { type: 'panic' };
        if (!q && (has(t, ['stopp', 'stop', 'halt', 'anhalten', 'stoppen', 'stopall']) && (t.length <= 3 || has(t, ['alles', 'all', 'everything', 'spielzeug', 'toys', 'toy', 'sofort', 'now'])))) return { type: 'stop' };
        // 2) Regeln („wenn … dann …“) – vor dem Rest, weil dort Einstellungs-/Status-Wörter vorkommen
        const r = parseRule(raw);
        if (r) {
            if (blocked(r.then, toks(r.then)) || blocked(r.when, toks(r.when))) return { type: 'blocked' };
            if (r.trig && r.script) return { type: 'rule', trigger: r.trig.trigger, arg: r.trig.arg, script: r.script, name: ('\uE06E ' + r.when).slice(0, 50), when: r.when, then: r.then };
            return { type: 'rule_help', missing: r.trig ? 'action' : 'trigger', when: r.when, then: r.then };
        }
        // 3) 18+, Freischaltungen, Besitzer/Admin: ablehnen (Fragen dazu → Hilfe)
        if (!q && blocked(raw, t)) return { type: 'blocked' };
        // 4) Vorschläge, Zeitleiste
        if (!q && t.length <= 4 && has(t, ['vorschlaege', 'vorschläge', 'vorschlag', 'suggestions', 'suggest', 'tipps', 'ideen', 'ideas'])) return { type: 'suggest' };
        const day = dateOf(raw, ctx.now);
        if (has(t, ['zeitleiste', 'timeline', 'chronik']) || (day && (/\b(was war|what happened|wo war ich|where was i)\b/.test(fold(raw)) || has(t, ['am', 'on'])))) return { type: 'timeline', date: day };
        // 5) Status
        if (!q && (has(t, ['status']) || /^(ich bin|i am|i'm)\b/i.test(raw))) { const st = statusOf(t); if (st) return { type: 'status', status: st }; }
        // 6) Theme
        if (!q && has(t, ['theme', 'thema', 'design', 'farbschema', 'modus', 'mode', 'look'])) {
            for (const [k, w] of Object.entries(THEMES)) if (has(strip(t, ['theme', 'thema', 'design', 'farbschema', 'modus', 'mode', 'look']), w)) return { type: 'theme', value: k };
        }
        // 7) sichere Einstellung umschalten
        const on = has(t, ON), off = has(t, OFF);
        if (!q && (on || off)) {
            const rest = strip(t, ON, OFF, ['einstellung', 'einstellungen', 'setting', 'settings', 'option']);
            const cand = Object.entries(SAFE).map(([key, v]) => ({ key, v, names: v.words.concat([v.label]) }));
            const b = best(rest, cand, 0.75);
            if (b) { const val = off && !on ? (b.c.v.off !== undefined ? b.c.v.off : false) : (b.c.v.on !== undefined ? b.c.v.on : true); return { type: 'set', key: b.c.key, value: val, label: b.c.v.label, on: !(off && !on), score: b.score }; }
        }
        // 8) Seite öffnen / Einstellung finden
        const wantsOpen = has(t, OPEN), wantsSet = has(t, ['einstellung', 'einstellungen', 'setting', 'settings', 'option', 'optionen']);
        const rest = strip(t, OPEN, ['einstellung', 'einstellungen', 'setting', 'settings', 'option', 'optionen']);
        const tabs = (ctx.tabs || []).filter(x => x && x.id && !NO_TABS.test(x.id)).map(x => ({ id: x.id, label: x.label, names: [x.label, x.id].concat(x.words || []) }));
        const sets = (ctx.settings || []).filter(f => f && f.key && f.type !== 'secret' && f.type !== 'apikey' && !/nsfw|erp|adult|toy|^link\.|api_token/i.test(f.key)).map(f => ({ key: f.key, tab: f.tab, label: f.label, section: f.section, tabName: f.tabName, names: [f.label, f.label + ' ' + f.section] }));
        if (!q && (wantsOpen || t.length <= 3) && rest.length && !wantsSet) {
            const b = best(rest, tabs, wantsOpen ? 0.6 : 0.8);
            if (b) return { type: 'open', tab: b.c.id, label: b.c.label, score: b.score };
        }
        if (rest.length && (wantsSet || !q)) {
            const b = best(rest, sets, wantsSet ? 0.55 : 0.75);
            if (b) return { type: 'setting', key: b.c.key, tab: b.c.tab, label: b.c.label, section: b.c.section, tabName: b.c.tabName, score: b.score };
        }
        if (wantsSet && !rest.length) return { type: 'open', tab: 'settings', label: 'Einstellungen', score: 1 };
        // 9) Frage an die Hilfe
        return { type: 'help', q: raw };
    }

    /** Prüft eine Regel gegen die Erlaubt-Liste (auch im Backend benutzt) */
    function ruleAllowed(trigger, script) {
        if (!RULE_TRIGGERS.includes(String(trigger))) return false;
        const lines = String(script || '').split('\n').map(l => l.trim()).filter(Boolean);
        if (!lines.length || lines.length > 10) return false;
        return lines.every(l => { const k = (/^(\w+)/.exec(l) || [])[1]; return !!k && RULE_STEPS.includes(k.toLowerCase()) && !blocked(l, toks(l)); });
    }
    /** Wert für eine sichere Einstellung erlaubt? */
    function safeValue(key, value) {
        const s = SAFE[key];
        if (!s) return false;
        if (s.on !== undefined) return value === s.on || value === s.off;
        return value === true || value === false;
    }

    const api = { parse, dateOf, parseRule, ruleAction, ruleTrigger, ruleAllowed, safeValue, score, blocked, SAFE, THEMES, STATUS, RULE_TRIGGERS, RULE_STEPS, BLOCK, NO_TABS };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.NexusIntent = api;
})(typeof window !== 'undefined' ? window : this);

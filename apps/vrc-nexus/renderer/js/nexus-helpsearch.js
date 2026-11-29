/* VRC Nexus 9.4 – kleine eigene Volltextsuche für die Offline-Hilfe (keine Bibliothek).
 * Diakritika-unabhängig („uebersetzer“ findet „Übersetzer“), Präfix-Treffer („chatb“ → „Chatbox“), Tippfehler bis 1 Zeichen,
 * Gewichte je Feld (Titel > Stichwörter > Überschriften > Zusammenfassung > Text), Treffer-Ausschnitt mit Markierungen.
 * Läuft im Fenster (window.NexusHelpSearch) und in Node (module.exports) – die Tests nutzen dieselbe Datei. */
(function (root) {
    'use strict';
    const SPECIAL = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ł': 'l', 'ı': 'i' };
    const foldChar = c => { const s = c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); return s.replace(/[ßæœøđłı]/g, m => SPECIAL[m]); };
    /** Faltet Text (klein, ohne Akzente); map[i] = Position des gefalteten Zeichens i im Original (für Markierungen) */
    function foldMap(str) {
        str = String(str == null ? '' : str);
        let f = '';
        const map = [];
        for (let i = 0; i < str.length;) {
            const cp = str.codePointAt(i), ch = String.fromCodePoint(cp), n = ch.length;
            const x = foldChar(ch);
            for (let k = 0; k < x.length; k++) map.push(i);
            f += x; i += n;
        }
        map.push(str.length);
        return { f, map };
    }
    const fold = s => foldMap(s).f;
    const TOKEN = /[\p{L}\p{N}]+/gu;
    function tokens(s) { return fold(s).match(TOKEN) || []; }
    /** Suchbegriffe: mindestens 2 Zeichen (Zahlen ab 1), ohne Doppelte */
    function queryTokens(q) { return [...new Set(tokens(q).filter(t => t.length >= 2 || /^\d$/.test(t)))]; }
    /** deutsche Umschreibung: „ue“ → „u“ usw. – passt zu den gefalteten Indexwörtern („Übersetzer“ → „ubersetzer“) */
    const variants = t => { const v = t.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u'); return v === t ? [t] : [t, v]; };
    /** Abstand ≤ 1 (Einfügen, Löschen, Ersetzen, Vertauschen zweier Nachbarn) */
    function near(a, b) {
        if (a === b) return true;
        const la = a.length, lb = b.length;
        if (Math.abs(la - lb) > 1) return false;
        let i = 0;
        while (i < la && i < lb && a[i] === b[i]) i++;
        if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
        return la > lb ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
    }

    /** Kopf („---“ Schlüssel: Wert „---“) und Text einer Markdown-Datei trennen */
    function parseArticle(md) {
        md = String(md || '').replace(/^﻿/, '').replace(/\r/g, '');
        const meta = {};
        let body = md;
        const m = /^---\n([\s\S]*?)\n---\n?/.exec(md);
        if (m) {
            body = md.slice(m[0].length);
            m[1].split('\n').forEach(l => { const k = /^([a-z][\w-]*):\s*(.*)$/i.exec(l); if (k) meta[k[1].toLowerCase()] = k[2].trim(); });
        }
        return { meta, body: body.trim() };
    }
    /** reiner Text einer Markdown-Zeile (für Ausschnitte) */
    const plain = l => l.replace(/^\s*(#{1,3}|[-*•]|\d{1,3}[.)])\s+/, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`~|]/g, '').replace(/\s+/g, ' ').trim();

    /**
     * Index bauen. docs: [{ id, title, summary, keywords, body, cat }]. Gewichte: Titel 10, Stichwörter 6, Überschriften 5, Zusammenfassung 3, Text 1.
     */
    function build(docs) {
        const post = new Map();   // Wort → Map(Dokument-Nr. → Gewicht)
        const add = (n, text, w) => {
            for (const t of tokens(text)) {
                let m = post.get(t); if (!m) post.set(t, m = new Map());
                m.set(n, Math.min(40, (m.get(n) || 0) + w));
            }
        };
        const lines = [];
        docs.forEach((d, n) => {
            add(n, d.title, 10); add(n, d.keywords, 6); add(n, d.summary, 3);
            const L = [];
            String(d.body || '').split('\n').forEach(raw => {
                const line = raw.trim(); if (!line) return;
                const h = /^#{1,3}\s+(.*)$/.exec(line);
                if (h) add(n, h[1], 5); else add(n, line, 1);
                L.push({ text: plain(line), head: !!h });
            });
            lines.push(L);
        });
        return { docs, post, words: [...post.keys()].sort(), lines };
    }

    /** Wörter des Index, die zu einem Suchbegriff passen: [wort, Faktor] */
    function matches(ix, qt) {
        const out = new Map();
        for (const v of variants(qt)) {
            if (ix.post.has(v)) out.set(v, 1);
            for (const w of ix.words) if (w !== v && w.startsWith(v) && v.length >= 2) out.set(w, Math.max(out.get(w) || 0, 0.6));
        }
        if (!out.size && qt.length >= 4) for (const w of ix.words) if (near(qt, w)) out.set(w, 0.4);
        return out;
    }

    /** Suche. → [{ id, index, score, all, title, summary, snippet: { text, marks:[[von,bis]] } }] (beste zuerst) */
    function search(ix, query, limit) {
        const qts = queryTokens(query);
        if (!qts.length) return [];
        const per = qts.map(qt => matches(ix, qt));
        const hits = new Map();   // Dokument → { score, n }
        per.forEach(m => {
            const best = new Map();   // Dokument → bester Beitrag dieses Suchbegriffs
            for (const [w, f] of m) for (const [n, wt] of ix.post.get(w)) best.set(n, Math.max(best.get(n) || 0, wt * f));
            for (const [n, s] of best) { const h = hits.get(n) || { score: 0, n: 0 }; h.score += s; h.n++; hits.set(n, h); }
        });
        const phrase = fold(query).trim();
        let res = [...hits].map(([n, h]) => {
            const d = ix.docs[n];
            if (phrase.length > 2 && fold(d.title).includes(phrase)) h.score += 20;
            return { id: d.id, index: n, score: h.score, all: h.n === qts.length, matched: h.n, title: d.title, summary: d.summary || '', cat: d.cat };
        });
        const full = res.filter(r => r.all);
        res = (full.length ? full : res).sort((a, b) => (b.matched - a.matched) || (b.score - a.score) || String(a.title).localeCompare(String(b.title)));
        if (limit) res = res.slice(0, limit);
        res.forEach(r => { r.snippet = snippet(ix, r.index, qts); });
        return res;
    }

    /** Ausschnitt: die Zeile mit den meisten Treffern, auf ~160 Zeichen gekürzt, Treffer als [von, bis] markiert */
    function snippet(ix, n, qts) {
        const pats = qts.flatMap(variants);
        let best = null, bestN = 0;
        for (const l of ix.lines[n]) {
            const { f } = foldMap(l.text);
            let c = 0;
            for (const p of pats) if (f.includes(p)) c++;
            if (c > bestN || (c === bestN && c > 0 && best && best.head && !l.head)) { best = l; bestN = c; }
        }
        if (!best) return { text: '', marks: [] };
        const { f, map } = foldMap(best.text);
        const spans = [];
        for (const p of pats) for (let i = f.indexOf(p); i >= 0; i = f.indexOf(p, i + p.length)) {
            // bis zum Wortende erweitern (Präfix-Treffer)
            let e = i + p.length; while (e < f.length && /[\p{L}\p{N}]/u.test(f[e])) e++;
            spans.push([map[i], map[e]]);
        }
        spans.sort((a, b) => a[0] - b[0]);
        const text = best.text, first = spans.length ? spans[0][0] : 0;
        let from = Math.max(0, first - 50), to = Math.min(text.length, from + 170);
        if (from > 0) { const sp = text.indexOf(' ', from); if (sp >= 0 && sp < first) from = sp + 1; }
        const cut = text.slice(from, to);
        const marks = [];
        for (const [s, e] of spans) { const a = Math.max(s, from) - from, b = Math.min(e, to) - from; if (b > a && (!marks.length || a >= marks[marks.length - 1][1])) marks.push([a, b]); }
        return { text: (from > 0 ? '…' : '') + cut + (to < text.length ? '…' : ''), marks: marks.map(([a, b]) => [a + (from > 0 ? 1 : 0), b + (from > 0 ? 1 : 0)]) };
    }

    const api = { fold, foldMap, tokens, queryTokens, parseArticle, plain, build, search, snippet, near };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.NexusHelpSearch = api;
})(typeof window !== 'undefined' ? window : this);

/* VRC Nexus 9.4 – ❓ Hilfe: Offline-Hilfezentrum mit Volltextsuche.
 * Artikel sind Markdown-Dateien im Programmordner (renderer/help/<Sprache>/<id>.md, Verzeichnis in help/index.json) – nichts kommt aus dem Netz,
 * es geht auch ohne Internet und in der Android-App. Fehlt eine Sprache, gilt Englisch, danach Deutsch. Suche: nexus-helpsearch.js (eigene Umsetzung).
 * Die allgemeine Hilfe enthält bewusst nichts aus dem 18+-Bereich (dort gibt es eine eigene Hilfe). Kein Inline-Skript. */
(function () {
    const UI = window.NexusUI, HS = window.NexusHelpSearch;
    const box = document.getElementById('helpBox');
    if (!UI || !HS || !box) return;
    const { esc } = UI;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const MOBILE = document.body.classList.contains('mobile');
    const lang = () => ((window.nxLoc ? window.nxLoc() : 'de-DE').slice(0, 2) || 'de').toLowerCase();

    let data = null, loading = null, ix = null, usedLang = '';
    let q = '', cat = '', cur = '', timer = null;

    const get = (url, json) => fetch(url, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(url + ' – ' + r.status); return json ? r.json() : r.text(); });
    /** Reihenfolge der Sprachen: gewählte (falls vorhanden), Englisch, Deutsch */
    function chain(langs) { const l = lang(); return [...new Set([l, 'en', 'de'])].filter(x => langs.includes(x)); }
    function load() {
        const l = lang();
        if (data && usedLang === l) return Promise.resolve(data);
        if (loading && loading.l === l) return loading.p;
        const p = get('help/index.json', true).then(idx => {
            const order = chain(idx.langs || ['de']);
            return Promise.all(idx.articles.map(a => {
                const one = i => i >= order.length ? Promise.reject(new Error(a.id)) : get('help/' + order[i] + '/' + a.id + '.md').then(t => ({ t, lang: order[i] })).catch(() => one(i + 1));
                return one(0).then(({ t, lang: lg }) => {
                    const pa = HS.parseArticle(t);
                    return Object.assign({}, a, { lang: lg, title: pa.meta.title || a.id, summary: pa.meta.summary || '', keywords: pa.meta.keywords || '', body: pa.body });
                });
            })).then(docs => {
                const cats = idx.categories.map(c => ({ id: c.id, icon: c.icon, title: c.title[l] || c.title.en || c.title.de || c.id }));
                data = { docs, cats }; usedLang = l; ix = HS.build(docs);
                return data;
            });
        });
        loading = { l, p };
        p.catch(() => { loading = null; });
        return p;
    }

    const catOf = id => (data.cats.find(c => c.id === id) || { icon: '', title: '' });
    /** Text mit <mark> an den gefundenen Stellen (alles andere maskiert) */
    function marked(text, marks) {
        let h = '', p = 0;
        for (const [a, b] of marks || []) { h += esc(text.slice(p, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>'; p = b; }
        return h + esc(text.slice(p));
    }
    /** „Öffnen“-Ziele eines Artikels: nur Seiten, die es auf diesem Gerät gibt */
    function targets(a) {
        return (a.open || []).filter(o => !(MOBILE && o.pc) && document.querySelector('#tabs [data-tab="' + o.tab + '"]'));
    }
    function openTarget(a, i) {
        const o = targets(a)[i]; if (!o) return;
        UI.tab(o.tab);
        if (o.tab === 'settings' && o.set) setTimeout(() => { const b = document.querySelector('#setTabs [data-st="' + o.set + '"]'); if (b) b.click(); }, 300);
    }

    function head() {
        return '<section class="panel sz-xl" data-card="hilfe-suche"><h2>\uE022 ' + esc(T('Hilfe')) + '</h2>'
            + '<p class="muted small">' + esc(T('Alles Wichtige zur App, direkt hier gespeichert – funktioniert ohne Internet.')) + '</p>'
            + '<div class="nx-row"><input type="search" id="hlQ" class="hl-q" value="' + esc(q) + '" placeholder="' + esc(T('Hilfe durchsuchen …')) + '" aria-label="' + esc(T('Hilfe durchsuchen')) + '" autocomplete="off" spellcheck="false"></div>'
            + '<div class="chips hl-cats" id="hlCats" role="group" aria-label="' + esc(T('Kategorien')) + '"><button type="button" class="chip' + (cat ? '' : ' on') + '" data-hcat="" aria-pressed="' + !cat + '">' + esc(T('Alle')) + '</button>'
            + data.cats.map(c => '<button type="button" class="chip' + (cat === c.id ? ' on' : '') + '" data-hcat="' + esc(c.id) + '" aria-pressed="' + (cat === c.id) + '">' + esc(c.icon + ' ' + c.title) + '</button>').join('') + '</div></section>';
    }
    function card(a, snip) {
        const t = targets(a);
        return '<section class="panel sz-m hl-card" data-card="hilfe-' + esc(a.id) + '"><h3>' + esc(a.icon) + ' ' + esc(a.title) + '</h3>'
            + '<p class="small">' + esc(a.summary) + '</p>'
            + (snip && snip.text ? '<p class="small hl-snip">' + marked(snip.text, snip.marks) + '</p>' : '')
            + '<p class="muted small">' + esc(catOf(a.cat).icon + ' ' + catOf(a.cat).title) + '</p>'
            + '<div class="nx-row"><button type="button" class="btn btn-sm" data-hl="' + esc(a.id) + '">' + esc(T('Lesen')) + '</button>'
            + t.map((o, i) => '<button type="button" class="btn btn-sm" data-hl-go="' + esc(a.id) + '" data-i="' + i + '">↗ ' + esc(T('Öffnen')) + ': ' + esc(T(o.label)) + '</button>').join('') + '</div></section>';
    }
    function list() {
        let h = '<div class="rc-grid">' + head();
        const docs = data.docs.filter(a => !cat || a.cat === cat);
        if (q.trim()) {
            const found = HS.search(ix, q).filter(r => !cat || r.cat === cat);
            h += '<section class="panel sz-xl" data-card="hilfe-treffer"><p class="small" role="status" aria-live="polite">' + (found.length ? esc(T('Treffer')) + ': ' + found.length + ' · „' + esc(q.trim()) + '“' : esc(T('Nichts gefunden für')) + ' „' + esc(q.trim()) + '“ – ' + esc(T('versuch es mit einem anderen Wort.'))) + '</p></section>';
            h += found.map(r => card(data.docs[r.index], r.snippet)).join('');
        } else {
            h += docs.map(a => card(a)).join('');
        }
        box.innerHTML = h + '</div>';
    }
    function article(id) {
        const a = data.docs.find(x => x.id === id);
        if (!a) { cur = ''; return list(); }
        cur = id;
        const t = targets(a), md = window.NexusMD ? window.NexusMD.render(a.body) : esc(a.body).replace(/\n/g, '<br>');
        const more = data.docs.filter(x => x.cat === a.cat && x.id !== a.id);
        box.innerHTML = '<div class="rc-grid"><section class="panel sz-xl hl-art" data-card="hilfe-artikel"><div class="nx-row"><button type="button" class="btn btn-sm" data-hl-back>← ' + esc(T('Hilfe')) + '</button>'
            + t.map((o, i) => '<button type="button" class="btn btn-sm' + (i ? '' : ' btn-gold') + '" data-hl-go="' + esc(a.id) + '" data-i="' + i + '">↗ ' + esc(T('Öffnen')) + ': ' + esc(T(o.label)) + '</button>').join('') + '</div>'
            + '<h2 id="hlTitle" tabindex="-1">' + esc(a.icon) + ' ' + esc(a.title) + '</h2><p class="muted small">' + esc(catOf(a.cat).icon + ' ' + catOf(a.cat).title) + '</p>'
            + '<div class="md hl-body">' + md + '</div>'
            + (more.length ? '<h3>' + esc(T('Weiter lesen')) + '</h3><div class="nx-row">' + more.map(x => '<button type="button" class="btn btn-sm" data-hl="' + esc(x.id) + '">' + esc(x.icon + ' ' + x.title) + '</button>').join('') + '</div>' : '')
            + '</section></div>';
        const h = box.querySelector('#hlTitle'); if (h) h.focus({ preventScroll: true });
        window.scrollTo(0, 0);
    }
    function render() { if (cur) article(cur); else list(); }
    function show() {
        box.innerHTML = '<div class="vx-loading">…</div>';
        return load().then(render).catch(e => { box.innerHTML = '<div class="vx-error">\uE01E ' + esc(T('Die Hilfe konnte nicht geladen werden.')) + ' ' + esc(e.message || '') + '</div>'; });
    }

    box.addEventListener('click', e => {
        const r = e.target.closest('[data-hl]'); if (r) { article(r.dataset.hl); return; }
        if (e.target.closest('[data-hl-back]')) { cur = ''; list(); return; }
        const g = e.target.closest('[data-hl-go]'); if (g) { const a = data.docs.find(x => x.id === g.dataset.hlGo); if (a) openTarget(a, +g.dataset.i); return; }
        const c = e.target.closest('[data-hcat]'); if (c) { cat = c.dataset.hcat; cur = ''; list(); const f = box.querySelector('#hlCats [aria-pressed="true"]'); if (f) f.focus(); }
    });
    box.addEventListener('input', e => {
        if (e.target.id !== 'hlQ') return;
        q = e.target.value; clearTimeout(timer);
        timer = setTimeout(() => { cur = ''; list(); const i = box.querySelector('#hlQ'); if (i) { i.focus(); const n = i.value.length; try { i.setSelectionRange(n, n); } catch (x) { /* egal */ } } }, 120);
    });
    box.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.id === 'hlQ' && q.trim() && ix) { const r = HS.search(ix, q).filter(x => !cat || x.cat === cat)[0]; if (r) article(r.id); }
        if (e.key === 'Escape' && cur) { cur = ''; list(); }
    });
    // F1 öffnet die Hilfe von überall
    document.addEventListener('keydown', e => { if (e.key === 'F1' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) { e.preventDefault(); window.NexusHelp.open('', true); } });

    /** 9.4: für den Assistenten – Treffer als Liste (Titel, Symbol, Zusammenfassung, Ausschnitt) */
    const hitsOf = (query, n) => (ix ? HS.search(ix, query, n || 4).map(r => { const a = data.docs[r.index]; return { id: a.id, icon: a.icon, title: a.title, summary: a.summary, snippet: r.snippet }; }) : []);
    window.NexusHelp = {
        preload() { if (!data) load().catch(() => {}); },
        find(query, n) { return load().then(() => hitsOf(query, n)).catch(() => []); },
        findSync(query, n) { if (!ix || usedLang !== lang()) { load().catch(() => {}); return ix ? hitsOf(query, n) : []; } return hitsOf(query, n); },
        /** Hilfe öffnen; mit id direkt den Artikel, mit focus das Suchfeld aktivieren */
        open(id, focus) {
            const pane = document.querySelector('[data-pane=help]');
            if (pane && pane.hidden) { cur = id || cur; UI.tab('help'); return; }
            if (id) cur = id;
            show().then(() => { if (focus && !cur) { const i = box.querySelector('#hlQ'); if (i) i.focus(); } });
        },
    };
    const pane = document.querySelector('[data-pane=help]');
    if (pane && !pane.hidden) show();
})();

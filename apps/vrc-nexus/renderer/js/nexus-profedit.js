/* VRC Nexus 9.2 – „Profil bearbeiten“: Dialog im eigenen Profil (Menü „⋯“, Eintrag aus nexus-app.js). Eigenes Design, Masonry-Karten (sz-s|m|l|xl),
 * liegt wie alle Fenster zwischen den Seitenleisten (.pm). Es werden nur geänderte Felder gespeichert (Prüfung auch im Backend: backend/profedit.js). */
(function () {
    'use strict';
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, b) => UI.toast(m, b), T = s => (window.t ? window.t(s) : s);
    const ST = [['join me', '\uE107', 'Join Me'], ['active', '\uE100', 'Online'], ['ask me', '\uE102', 'Ask Me'], ['busy', '\uE103', 'Beschäftigt']];
    const LANG = { eng: 'English', kor: '한국어', rus: 'Русский', spa: 'Español', por: 'Português', zho: '中文', deu: 'Deutsch', jpn: '日本語', fra: 'Français', swe: 'Svenska', nld: 'Nederlands', pol: 'Polski', dan: 'Dansk', nor: 'Norsk', ita: 'Italiano', tha: 'ไทย', fin: 'Suomi', hun: 'Magyar', ces: 'Čeština', tur: 'Türkçe', ara: 'العربية', ron: 'Română', vie: 'Tiếng Việt', ase: 'ASL', bfi: 'BSL', dse: 'NGT', fsl: 'LSF', kvk: '한국수어' };
    const DECO = { iconFrame: 'Icon-Rahmen', nameplateEffect: 'Namensschild-Effekt', profileEffect: 'Profil-Effekt' };
    let root = null, D = null, S = null, gal = null, picking = '';

    const len = s => [...String(s || '')].length;
    function ensure() {
        if (root) return root;
        root = document.createElement('div');
        root.className = 'pm pe-modal'; root.id = 'profEditModal'; root.hidden = true;
        root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'peTitle');
        root.innerHTML = '<div class="pm-box pe-box"><button type="button" class="pm-x" data-pe="cancel" aria-label="' + esc(T('Schließen')) + '">&times;</button><div id="peBody"></div></div>';
        document.body.appendChild(root);
        root.addEventListener('click', e => { if (e.target === root) close(); const b = e.target.closest('[data-pe]'); if (b) act(b.dataset.pe, b); });
        root.addEventListener('input', onInput);
        root.addEventListener('change', onInput);
        window.addEventListener('keydown', e => { if (e.key === 'Escape' && !root.hidden) { e.stopImmediatePropagation(); e.preventDefault(); close(); } }, true);
        return root;
    }
    function close() { if (!root) return; root.hidden = true; document.body.style.overflow = document.getElementById('userModal').hidden ? '' : 'hidden'; }
    const dirtyKeys = () => Object.keys(diff());
    /** nur geänderte Felder (Vergleich mit dem Stand beim Öffnen) */
    function diff() {
        const o = {}, c = D.cur;
        if (S.status !== c.status) o.status = S.status;
        if (S.statusDescription.trim() !== c.statusDescription) o.statusDescription = S.statusDescription.trim();
        if (S.pronouns.trim() !== c.pronouns) o.pronouns = S.pronouns.trim();
        if (S.bio !== c.bio) o.bio = S.bio;
        const links = S.bioLinks.map(l => l.trim()).filter(Boolean);
        if (JSON.stringify(links) !== JSON.stringify(c.bioLinks)) o.bioLinks = links;
        if (JSON.stringify([...S.languages].sort()) !== JSON.stringify([...c.languages].sort())) o.languages = S.languages;
        for (const k of ['userIcon', 'profilePicOverride', 'iconFrame', 'nameplateEffect', 'profileEffect']) if (D.caps[k] && S[k] !== c[k]) o[k] = S[k];
        return o;
    }
    function card(sz, title, body, id) { return '<section class="nc-card sz-' + sz + ' pe-card"' + (id ? ' id="' + id + '"' : '') + '><h4>' + esc(T(title)) + '</h4>' + body + '</section>'; }
    function render() {
        const L = D.limits, c = D.caps;
        const cards = [];
        // Status
        const hist = []; const seen = new Set();
        for (const p of (UI.prefs && UI.prefs.presets) || []) { const k = p.status + '|' + p.desc; if (!seen.has(k)) { seen.add(k); hist.push({ s: p.status, d: p.desc, tpl: true }); } }
        for (const d of D.history) { const k = '|' + d; if (!seen.has(k)) { seen.add(k); hist.push({ s: '', d, tpl: false }); } }
        cards.push(card('m', 'Status',
            '<div class="pe-st" role="radiogroup" aria-label="' + esc(T('Status')) + '">' + ST.map(s => '<label class="pe-radio"><input type="radio" name="peStatus" value="' + s[0] + '"' + (S.status === s[0] ? ' checked' : '') + '> <span>' + s[1] + ' ' + esc(T(s[2])) + '</span></label>').join('') + '</div>'
            + '<label class="field" for="peDesc">' + esc(T('Status-Text')) + ' <small class="pe-cnt" id="peDescN"></small></label><input type="text" id="peDesc" maxlength="' + L.status + '" value="' + esc(S.statusDescription) + '">'
            + '<div class="pe-row"><button type="button" class="btn btn-sm" data-pe="tpl">' + esc(T('Als Vorlage speichern')) + '</button></div>'
            + (hist.length ? '<div class="small muted">' + esc(T('Verlauf & Vorlagen')) + '</div><div class="pe-chips" id="peHist">' + hist.slice(0, 12).map((h, i) => '<button type="button" class="chip" data-pe="hist" data-i="' + i + '" title="' + esc(T(h.tpl ? 'Vorlage' : 'Zuletzt benutzt')) + '">' + esc(h.d || (ST.find(s => s[0] === h.s) || [])[2] || '') + '</button>').join('') + '</div>' : ''), 'peSt'));
        S._hist = hist;
        // Profilbild & Banner
        if (c.userIcon || c.profilePicOverride) {
            const one = (k, label) => c[k] ? '<div class="pe-img"><div class="pe-prev">' + (S[k] ? UI.img(S._img[k] || S[k], 'pe-thumb', T(label)) : '<span class="pe-thumb vx-noimg">–</span>') + '</div><div><b>' + esc(T(label)) + '</b><div class="pe-row">'
                + '<button type="button" class="btn btn-sm" data-pe="pick" data-k="' + k + '">' + esc(T('Aus Galerie wählen')) + '</button>'
                + '<button type="button" class="btn btn-sm btn-danger" data-pe="clear" data-k="' + k + '"' + (S[k] ? '' : ' disabled') + '>' + esc(T('Entfernen')) + '</button></div></div></div>' : '';
            cards.push(card('m', 'Bilder', one('userIcon', 'Profilbild (Icon)') + one('profilePicOverride', 'Banner') + '<div id="pePick"></div><p class="small muted">' + esc(T('Neue Bilder zuerst unter Galerie hochladen.')) + '</p>', 'peImg'));
        }
        // Pronomen
        cards.push(card('s', 'Pronomen', '<label class="field" for="pePron">' + esc(T('Pronomen')) + ' <small class="pe-cnt" id="pePronN"></small></label><input type="text" id="pePron" maxlength="' + L.pronouns + '" value="' + esc(S.pronouns) + '">'));
        // Bio-Links
        cards.push(card('s', 'Bio-Links', '<div id="peLinks"></div><div class="pe-row"><button type="button" class="btn btn-sm" data-pe="addlink" id="peAddLink">＋ ' + esc(T('Link hinzufügen')) + '</button></div>', 'peLinkC'));
        // Sprachen
        cards.push(card('m', 'Sprachen', '<p class="small muted" id="peLangN"></p><div class="pe-chips" id="peLangs">' + D.langs.map(l => '<button type="button" class="chip" data-pe="lang" data-l="' + l + '" aria-pressed="' + (S.languages.includes(l) ? 'true' : 'false') + '">' + esc(LANG[l] || l) + '</button>').join('') + '</div>', 'peLang'));
        // Bio
        cards.push(card('xl', 'Bio', '<label class="field" for="peBio">' + esc(T('Bio')) + ' <small class="pe-cnt" id="peBioN"></small></label><textarea id="peBio" rows="8" maxlength="' + (L.bio + 200) + '">' + esc(S.bio) + '</textarea>', 'peBioC'));
        // VRC+-Dekoration
        const dk = Object.keys(DECO).filter(k => c[k]);
        if (dk.length) cards.push(card('xl', 'Aussehen (VRC+)', '<div class="pe-deco">' + dk.map(k => {
            const opts = (D.options[k] || []);
            return '<div class="pe-dk"><label class="field" for="pe_' + k + '">' + esc(T(DECO[k])) + '</label><div class="pe-row">'
                + (opts.length ? '<select id="pe_' + k + '" data-pe-deco="' + k + '"><option value="">' + esc(T('– keiner –')) + '</option>' + opts.map(o => '<option value="' + esc(o.id) + '"' + (S[k] === o.id ? ' selected' : '') + '>' + esc(o.name) + '</option>').join('') + (S[k] && !opts.some(o => o.id === S[k]) ? '<option value="' + esc(S[k]) + '" selected>' + esc(S[k]) + '</option>' : '') + '</select>'
                    : '<input type="text" id="pe_' + k + '" data-pe-deco="' + k + '" maxlength="120" value="' + esc(S[k]) + '">')
                + '<button type="button" class="btn btn-sm btn-danger" data-pe="clear" data-k="' + k + '"' + (S[k] ? '' : ' disabled') + '>' + esc(T('Entfernen')) + '</button></div></div>';
        }).join('') + '</div><p class="small muted">' + esc(T('Nur sichtbar, wenn dein Konto diese Felder zulässt. VRChat prüft den Besitz beim Speichern.')) + '</p>', 'peDeco'));
        $body().innerHTML = '<h3 id="peTitle" class="pe-title">' + esc(T('Profil bearbeiten')) + (D.name ? ' <small>' + esc(D.name) + '</small>' : '') + '</h3>'
            + '<div class="nc-grid pe-grid">' + cards.join('') + '</div>'
            + '<div class="pe-foot"><span class="small muted" id="peState" aria-live="polite"></span><button type="button" class="btn" data-pe="cancel">' + esc(T('Abbrechen')) + '</button><button type="button" class="btn btn-gold" data-pe="save" id="peSave">' + esc(T('Speichern')) + '</button></div>';
        renderLinks(); counters();
    }
    const $body = () => document.getElementById('peBody');
    const $ = s => root.querySelector(s);
    function renderLinks() {
        const box = $('#peLinks'); if (!box) return;
        box.innerHTML = S.bioLinks.map((l, i) => '<div class="pe-row pe-link"><input type="url" inputmode="url" data-pe-link="' + i + '" maxlength="' + D.limits.linkLen + '" placeholder="https://" aria-label="' + esc(T('Link')) + ' ' + (i + 1) + '" value="' + esc(l) + '"><button type="button" class="btn btn-sm btn-danger" data-pe="rmlink" data-i="' + i + '" aria-label="' + esc(T('Entfernen')) + '">✕</button></div>').join('')
            || '<p class="small muted">' + esc(T('Noch kein Link.')) + '</p>';
        const add = $('#peAddLink'); if (add) add.disabled = S.bioLinks.length >= D.limits.links;
    }
    function counters() {
        const L = D.limits, set = (id, n, max) => { const e = $(id); if (e) { e.textContent = n + ' / ' + max; e.classList.toggle('pe-over', n > max); } };
        set('#peDescN', len(S.statusDescription), L.status); set('#pePronN', len(S.pronouns), L.pronouns); set('#peBioN', len(S.bio), L.bio);
        const ln = $('#peLangN'); if (ln) ln.textContent = S.languages.length + ' / ' + L.langs + ' ' + T('Sprachen gewählt');
        $('#peLangs').querySelectorAll('[data-l]').forEach(b => { const on = S.languages.includes(b.dataset.l); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.classList.toggle('on', on); b.disabled = !on && S.languages.length >= L.langs; });
        const bad = len(S.bio) > L.bio || len(S.statusDescription) > L.status || len(S.pronouns) > L.pronouns;
        const sv = $('#peSave'); if (sv) sv.disabled = bad || !dirtyKeys().length;
        const st = $('#peState'); if (st) st.textContent = dirtyKeys().length ? dirtyKeys().length + ' ' + T('Änderungen') : '';
    }
    function onInput(e) {
        const t = e.target;
        if (t.name === 'peStatus') S.status = t.value;
        else if (t.id === 'peDesc') S.statusDescription = t.value;
        else if (t.id === 'pePron') S.pronouns = t.value;
        else if (t.id === 'peBio') S.bio = t.value;
        else if (t.dataset.peLink !== undefined) S.bioLinks[+t.dataset.peLink] = t.value;
        else if (t.dataset.peDeco) { S[t.dataset.peDeco] = t.value.trim(); const b = root.querySelector('[data-pe=clear][data-k="' + t.dataset.peDeco + '"]'); if (b) b.disabled = !S[t.dataset.peDeco]; }
        else return;
        counters();
    }
    function showPick(k) {
        picking = k;
        const box = $('#pePick'); if (!box) return;
        const list = gal ? (k === 'userIcon' ? (gal.icons || []).concat(gal.photos || []) : (gal.photos || [])) : null;
        if (!Array.isArray(list)) { box.innerHTML = '<p class="small muted">' + esc(T('Galerie wird geladen …')) + '</p>'; return; }
        box.innerHTML = list.length ? '<div class="pe-gal" role="listbox" aria-label="' + esc(T('Galerie')) + '">' + list.slice(0, 120).map(g => '<button type="button" class="pe-gi" role="option" data-pe="setimg" data-v="' + esc(g.id + ':' + g.v) + '" title="' + esc(g.name) + '">' + UI.img(g.img, 'pe-gimg', g.name) + '</button>').join('') + '</div>'
            : '<p class="small muted">' + esc(T('Keine Bilder in der Galerie.')) + '</p>';
    }
    function act(a, b) {
        if (a === 'cancel') return close();
        if (a === 'hist') { const h = S._hist[+b.dataset.i]; if (!h) return; if (h.s) S.status = h.s; S.statusDescription = h.d.slice(0, D.limits.status); $('#peDesc').value = S.statusDescription; const r = root.querySelector('input[name=peStatus][value="' + S.status + '"]'); if (r) r.checked = true; return counters(); }
        if (a === 'tpl') {
            const p = UI.prefs; if (!p) return;
            p.presets = (p.presets || []).filter(x => !(x.status === S.status && x.desc === S.statusDescription)).concat([{ status: S.status, desc: S.statusDescription }]).slice(-8);
            UI.store.set('prefs', p); toast(T('Vorlage gespeichert.')); return render();
        }
        if (a === 'lang') { const l = b.dataset.l, i = S.languages.indexOf(l); if (i >= 0) S.languages.splice(i, 1); else if (S.languages.length < D.limits.langs) S.languages.push(l); return counters(); }
        if (a === 'addlink') { if (S.bioLinks.length < D.limits.links) { S.bioLinks.push(''); renderLinks(); const i = $('#peLinks').querySelector('input:last-of-type'); if (i) i.focus(); counters(); } return; }
        if (a === 'rmlink') { S.bioLinks.splice(+b.dataset.i, 1); renderLinks(); return counters(); }
        if (a === 'clear') { S[b.dataset.k] = ''; const k = b.dataset.k; return keep(() => render(), k); }
        if (a === 'pick') {
            showPick(b.dataset.k);
            if (!gal) api('gallery').then(r => { gal = r.gallery || {}; showPick(picking); }).catch(x => { $('#pePick').innerHTML = '<p class="small">\uE01E ' + esc(x.message) + '</p>'; });
            return;
        }
        if (a === 'setimg') { const k = picking; S[k] = b.dataset.v; S._img[k] = (b.querySelector('img') || {}).getAttribute ? (b.querySelector('img') || { getAttribute: () => '' }).getAttribute('src') : ''; return keep(() => render(), k); }
        if (a === 'save') return save();
    }
    function keep(fn, k) { fn(); const e = root.querySelector('[data-k="' + k + '"], [data-pe-deco="' + k + '"]'); if (e) e.focus(); }
    async function save() {
        const ch = diff();
        if (!Object.keys(ch).length) return close();
        const b = $('#peSave'); b.disabled = true;
        try {
            const r = await api('profedit_save', { data: JSON.stringify(ch) });
            toast(T(r.msg)); close();
            try { UI.load(true, true); } catch (e) { /* egal */ }
            const u = UI.openUser; const id = UI.state && UI.state().me && UI.state().me.id; if (u && id && !document.getElementById('userModal').hidden) u(id);
        } catch (x) { toast('\uE01E ' + x.message, true); b.disabled = false; }
    }
    function toS(cur) {
        return { status: cur.status, statusDescription: cur.statusDescription, pronouns: cur.pronouns, bio: cur.bio, bioLinks: cur.bioLinks.slice(), languages: cur.languages.slice(), userIcon: cur.userIcon, profilePicOverride: cur.profilePicOverride, iconFrame: cur.iconFrame, nameplateEffect: cur.nameplateEffect, profileEffect: cur.profileEffect };
    }
    function open() {
        ensure(); gal = null; picking = '';
        root.hidden = false; document.body.style.overflow = 'hidden';
        $body().innerHTML = '<div class="vx-loading">' + esc(T('lade Profil …')) + '</div>';
        api('profedit_get').then(d => {
            D = d; S = toS(d.cur); S._img = {};
            // Bilder: gewählte Galerie-Datei zeigt die Vorschau (der Dialog speichert „file_…:Version“; die URL steht erst nach dem Speichern fest)
            render(); const first = $('input, textarea'); if (first) first.focus();
        }).catch(x => { $body().innerHTML = '<p class="vx-empty">\uE01E ' + esc(x.message) + '</p><div class="pe-foot"><button type="button" class="btn" data-pe="cancel">' + esc(T('Schließen')) + '</button></div>'; });
    }
    window.NexusProfEdit = { open };
})();

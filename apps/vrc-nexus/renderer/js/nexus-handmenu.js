/* VRC Nexus 9.4 – Nexus-Begleiter in VR: großes Handmenü (eigene Umsetzung).
 * Läuft in renderer/hand.html (SteamVR-Overlay an der Hand, 1024 × 640) und am Desktop als Werkzeug „✋ VR-Handmenü“ (Masonry-Karten).
 * Alle Knöpfe rufen nur hm_run mit einer Kennung aus der festen Liste im Backend (backend/handmenu.js). 🚨 Panik steht immer zuerst und rot. */
(function () {
    'use strict';
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const T = s => (window.t ? window.t(s) : s);
    function api(act, data) {
        if (window.NexusUI && window.NexusUI.api) return window.NexusUI.api(act, data);
        const body = new URLSearchParams();
        body.append('act', act);
        Object.entries(data || {}).forEach(([k, v]) => body.append(k, v ?? ''));
        return fetch('nexus.php', { method: 'POST', body }).then(async r => { const d = await r.json().catch(() => ({ error: 'HTTP ' + r.status })); if (!r.ok || d.error) throw new Error(d.error || 'Fehler'); return d; });
    }
    const ST = [['join me', '\uE107', 'Join Me'], ['active', '\uE100', 'Online'], ['ask me', '\uE102', 'Ask Me'], ['busy', '\uE103', 'Beschäftigt']];
    const EMO = ['\uE039', '\uE06E', '\uE06E', '\uE02F', '\uE00C', '\uE071', '\uE068', '\uE02F'];

    function mount(el, opts) {
        opts = opts || {};
        const vr = !!opts.vr;
        let D = null, busy = false, text = '', timer = null;
        const say = (m, bad) => { if (window.NexusUI && window.NexusUI.toast && !vr) return window.NexusUI.toast(m, bad); const t = document.getElementById('hmToast'); if (!t) return; t.textContent = m; t.hidden = false; t.classList.toggle('bad', !!bad); clearTimeout(t._t); t._t = setTimeout(() => { t.hidden = true; }, 2600); };
        const btn = (id, label, cls, extra, aria) => '<button type="button" class="vh-b ' + (cls || '') + '" data-hm="' + id + '"' + (extra || '') + (aria ? ' aria-label="' + esc(aria) + '"' : '') + '>' + label + '</button>';
        const card = (sz, title, body, cls) => '<section class="nc-card sz-' + sz + ' vh-card' + (cls ? ' ' + cls : '') + '"><h4>' + title + '</h4>' + body + '</section>';
        function render() {
            if (!D) { el.innerHTML = '<div class="vx-loading">' + esc(T('Lade …')) + '</div>'; return; }
            const c = [];
            // 🚨 immer zuerst, rot und groß – Stopp gleich daneben
            c.push(card('xl', '\uE01E ' + esc(T('Notfall')), '<div class="vh-row vh-sos">' + btn('panic', '\uE01E ' + esc(T('PANIK')) + '<small>' + esc(T('Alles stoppen · Privat-Modus')) + '</small>', 'vh-panic')
                + (D.toys ? btn('stop', '\uE036 ' + esc(T('Spielzeug stopp')), 'vh-stop') : '')
                + btn('private', D.priv ? '\uE01F ' + esc(T('Privat aus')) : '\uE05D ' + esc(T('Privat')), D.priv ? 'on' : '')
                + (D.panic_active ? btn('allclear', '\uE100 ' + esc(T('Entwarnung'))) : '') + '</div>', 'vh-sos-card'));
            // Status
            const cur = D.me ? D.me.status : '';
            c.push(card('m', '\uE039 ' + esc(T('Status')) + (D.me ? ' · ' + esc(D.me.name) : ''), '<div class="vh-row">' + ST.map(s => btn('status', s[1] + ' ' + esc(T(s[2])), cur === s[0] ? 'on' : '', ' data-v="' + s[0] + '" aria-pressed="' + (cur === s[0]) + '"')).join('') + '</div>'
                + '<p class="vh-meta">' + (D.world ? '\uE03D ' + esc(D.world) + ' · ' + D.players + ' \uE03A' : esc(T('In keiner Instanz'))) + '</p>'
                + (D.in_instance ? '<div class="vh-row">' + btn('rejoin', '\uE00D ' + esc(T('Neu beitreten'))) + '</div>' : '')));
            // Stimme
            c.push(card('m', '\uE04B ' + esc(T('Stimme & Kamera')), '<div class="vh-row">' + btn('mic', '\uE04B ' + esc(T('Mikro an/aus')))
                + (D.speech ? btn('speech', (D.speech.recording ? '\uE036 ' + esc(T('Stopp')) : '\uE03F ' + esc(T('Sprechen'))), D.speech.recording ? 'on' : '') : '')
                + btn('photo', '\uE046 ' + esc(T('Foto'))) + '</div>'));
            // Freunde online
            c.push(card('l', '\uE100 ' + esc(T('Freunde im Spiel')) + ' · ' + D.online, D.friends.length ? '<div class="vh-list">' + D.friends.map(f => '<div class="vh-fr"><div><b>' + (f.fav ? '\uE02E ' : '') + esc(f.name) + '</b><small>' + esc(f.world || '–') + '</small></div>'
                + btn('join', esc(T('Beitreten')), 'sm', ' data-uid="' + esc(f.id) + '"', T('Beitreten') + ': ' + f.name) + btn('invite', esc(T('Einladen')), 'sm', ' data-uid="' + esc(f.id) + '"', T('Einladen') + ': ' + f.name) + '</div>').join('') + '</div>'
                : '<p class="vh-meta">' + esc(T('Gerade ist kein Freund im Spiel.')) + '</p>'));
            // Chatbox
            c.push(card('s', '\uE03F ' + esc(T('Chatbox')), '<div class="vh-text" aria-live="polite">' + (text ? esc(text) : '<span class="vh-meta">' + esc(T('Sätze und Emojis antippen …')) + '</span>') + '</div>'
                + (vr ? '' : '<input type="text" class="vh-in" id="hmIn" maxlength="144" aria-label="' + esc(T('Chatbox-Text')) + '" value="' + esc(text) + '">')
                + '<div class="vh-row vh-emo">' + EMO.map(e => '<button type="button" class="vh-b sm" data-hmadd="' + e + '" aria-label="' + esc(T('Emoji einfügen')) + ' ' + e + '">' + e + '</button>').join('') + '</div>'
                + (D.phrases.length ? '<div class="vh-row">' + D.phrases.map(p => '<button type="button" class="vh-b sm" data-hmadd="' + esc(p) + ' ">' + esc(p) + '</button>').join('') + '</div>' : '')
                + '<div class="vh-row">' + btn('chatbox', '\uE008 ' + esc(T('Senden')), 'vh-go') + btn('del', '⌫', '', '', T('Letztes Zeichen löschen')) + btn('chat_clear', '\uE001 ' + esc(T('Leeren'))) + '</div>'));
            // OSC-Schalter (Lieblinge des Avatars)
            c.push(card('s', '\uE03B ' + esc(T('OSC-Schalter')), D.params.length ? '<div class="vh-row">' + D.params.map(p => btn('osc_toggle', esc(p.name), p.value ? 'on' : '', ' data-name="' + esc(p.name) + '" aria-pressed="' + p.value + '"')).join('') + '</div>'
                : '<p class="vh-meta">' + esc(T('Lieblings-Parameter in „Spiel & OSC“ mit \uE02E markieren.')) + '</p>'));
            // Presets & Makros
            c.push(card('m', '\uE06E ' + esc(T('Presets & Makros')), (D.presets.length ? '<div class="vh-row">' + D.presets.map(p => btn('preset', '\uE06E ' + esc(p.name), '', ' data-pid="' + esc(p.id) + '"')).join('') + '</div>' : '<p class="vh-meta">' + esc(T('Keine Presets für diesen Avatar.')) + '</p>')
                + (D.macros.length ? '<div class="vh-row">' + D.macros.map(m => btn('macro', '\uE065 ' + esc(m.name), 'gold', ' data-mid="' + esc(m.id) + '"')).join('') + '</div>' : '')));
            // 🔞 nur hinter den bestehenden Sperren (Backend liefert „adult“ nur dann)
            if (D.adult && D.adult.pairs.length) c.push(card('m', '18+ ***', '<div class="vh-row">' + D.adult.pairs.map(p => btn('adult_avatar', '\uE00D ' + esc(p.label), '', ' data-i="' + p.i + '"')).join('') + '</div>'));
            if (vr) c.push(card('s', '\uE024', '<div class="vh-row">' + btn('close', '✕ ' + esc(T('Schließen'))) + '</div>'));
            const f = document.activeElement, keep = f && el.contains(f) ? (f.id || f.dataset.hm) : '';
            el.innerHTML = (D.kids ? '<p class="vh-meta vh-kids">\uE076 ' + esc(T('Kinder-/Jugendprofil')) + '</p>' : '') + '<div class="nc-grid vh-grid">' + c.join('') + '</div>';
            if (keep) { const n = el.querySelector('#' + CSS.escape(keep)) || el.querySelector('[data-hm="' + CSS.escape(keep) + '"]'); if (n) n.focus(); }
        }
        function load() { return api('hm_state').then(d => { D = d; if (!busy) render(); }).catch(e => { el.innerHTML = '<div class="vh-meta">\uE01E ' + esc(e.message) + '</div>'; }); }
        function run(id, extra) {
            return api('hm_run', Object.assign({ id }, extra || {})).then(r => { say(r.msg || '\uE00C'); setTimeout(load, 400); return r; }).catch(e => say('\uE01E ' + e.message, true));
        }
        el.addEventListener('click', e => {
            const add = e.target.closest('[data-hmadd]');
            if (add) { text = Array.from(text + add.dataset.hmadd).slice(0, 144).join(''); render(); return; }
            const b = e.target.closest('[data-hm]'); if (!b) return;
            const id = b.dataset.hm;
            if (id === 'panic') { b.disabled = true; return run('panic').finally(() => { b.disabled = false; }); }   // sofort, ohne Rückfrage
            if (id === 'del') { text = Array.from(text).slice(0, -1).join(''); render(); return; }
            if (id === 'close') { api('overlay_act', { action: 'overlay', on: '0' }).catch(() => {}); return; }
            if (id === 'chatbox') { const t = text.trim(); if (!t) { say(T('Kein Text.'), true); return; } text = ''; render(); return run('chatbox', { text: t }); }
            const x = {};
            if (b.dataset.v) x.v = b.dataset.v;
            if (b.dataset.uid) x.uid = b.dataset.uid;
            if (b.dataset.name) x.name = b.dataset.name;
            if (b.dataset.pid) x.pid = b.dataset.pid;
            if (b.dataset.mid) x.mid = b.dataset.mid;
            if (b.dataset.i !== undefined) x.i = b.dataset.i;
            if (id === 'status' && D && D.me) x.desc = D.me.desc;
            run(id, x);
        });
        el.addEventListener('input', e => { if (e.target.id === 'hmIn') text = e.target.value; });
        el.addEventListener('focusin', e => { if (e.target.id === 'hmIn') busy = true; });
        el.addEventListener('focusout', e => { if (e.target.id === 'hmIn') { busy = false; } });
        el.addEventListener('keydown', e => { if (e.target.id === 'hmIn' && e.key === 'Enter') { e.preventDefault(); const t = text.trim(); if (t) { text = ''; busy = false; run('chatbox', { text: t }); render(); } } });
        render(); load();
        timer = setInterval(() => { if (!el.isConnected || el.closest('[hidden]')) { if (!el.isConnected) clearInterval(timer); return; } load(); }, vr ? 3000 : 6000);
        return { reload: load, stop: () => clearInterval(timer) };
    }
    window.NexusHandMenu = { mount };
    // eigene Seite (hand.html): sofort einhängen, Theme wie in der App
    const root = document.getElementById('hmRoot');
    if (root) {
        api('overlay_cfg').then(c => { const ok = ['neon', 'midnight', 'snow', 'sakura', 'beach', 'warm']; document.documentElement.dataset.theme = ok.includes(c.theme) ? c.theme : 'neon'; }).catch(() => {});
        mount(root, { vr: document.body.dataset.vr === '1' });
    }
})();

/* VRC Nexus 9.5 – 💬 Chaträume (Community → „Chaträume“, Tab-ID bleibt „feed“): Server → Kategorien → Kanäle links, Nachrichten in der Mitte
 * (volle Breite zwischen den Leisten), Mitglieder nach Rollen rechts. 🌐 öffentliche Kanäle zeigt nexus-community.js (gleiche Beiträge, Formatierung,
 * Bilder, Antworten, Reaktionen wie der bisherige Feed), 🔒 verschlüsselte Kanäle zeichnet diese Datei selbst (Entschlüsseln im Backend: roomcrypt.js).
 * Rechte prüft die Webseite; hier wird nur ausgeblendet. Klick auf eine Person → NexusChat.openWith(id) (sonst Profilfenster, Reiter Chat).
 * Keine Inline-Skripte, keine on…=-Handler (CSP) – alle Klicks über data-rm…-Attribute. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const md = t => (window.NexusMD ? window.NexusMD.render(t) : esc(t).replace(/\n/g, '<br>'));
    const store = UI.store || { get: (k, d) => d, set() {} };
    const REACTS = ['❤️', '😂', '👍', '😮', '😢', '🔥', '🦊', '🐾'];
    const NOTIFY = [['all', '\uE030 Alle Nachrichten'], ['mentions', '@ Nur Erwähnungen'], ['none', '\uE031 Stumm']];
    let hooks = null, list = null, srv = store.get('rmSrv', 0), room = store.get('rmRoom', 0), members = null, enc = null, encBusy = false, reply = null, view = '', showMembers = store.get('rmMembers', true), info = null, audit = null, pins = null, timer = null, lastList = 0;
    const can = (c, p) => !!c && (c.perms || []).includes(p);
    const cur = () => (list && list.rooms.find(c => c.id === room)) || null;
    const curSrv = () => (list && list.servers.find(s => s.id === srv)) || (list && list.servers[0]) || null;
    const nameOf = id => { if (members) for (const g of members.groups) for (const m of g.members) if (m.vrc_id === id) return m.name || id.slice(0, 12) + '…'; return id ? id.slice(0, 12) + '…' : ''; };
    const myName = () => { if (members && list) for (const g of members.groups) for (const m of g.members) if (m.vrc_id === list.me) return m.name; return ''; };
    const mentions = text => { const n = myName(); return !!n && n.length >= 2 && new RegExp('(^|[^\\p{L}\\p{N}_])@' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_])', 'iu').test(String(text || '')) || /(^|\s)@(alle|everyone|here)\b/i.test(String(text || '')); };
    const fmtTime = s => UI.ago ? UI.ago(s) : new Date(s * 1000).toLocaleString();

    /** Person anklicken → Privat-Chat (Profilfenster auf dem Reiter 💬 Chat bzw. Gruppenfenster); ohne NexusChat das Profilfenster */
    function person(id) {
        if (!id) return;
        if (window.NexusChat && typeof window.NexusChat.openWith === 'function') return window.NexusChat.openWith(id);
        if (UI.openUser) return UI.openUser(id, 'chat');
    }
    const who = (id, label) => '<a href="#" class="rm-who" data-rmuser="' + esc(id) + '" title="' + esc(T('Privat-Chat öffnen')) + '">' + esc(label || nameOf(id)) + '</a>';

    // ---------- Daten ----------
    function load(quietRender) {
        return api('rooms_list').then(d => {
            list = d; lastList = Date.now();
            if (!list.servers.some(s => s.id === srv)) srv = list.servers[0] ? list.servers[0].id : 0;
            const s = curSrv();
            if (!cur() || cur().server !== srv) { const legacy = list.rooms.find(c => c.legacy); room = s && s.channels.length ? (s.id === 0 && legacy ? legacy.id : s.channels[0].id) : 0; }
            store.set('rmSrv', srv); store.set('rmRoom', room);
            menuDot();
            if (showMembers && (!members || members.room !== room)) loadMembers();
            if (cur() && cur().enc && (!enc || enc.room !== room)) loadEnc();
            if (!quietRender) hooks && hooks.render();
        }).catch(e => { list = { error: e.message, servers: [], rooms: [] }; hooks && hooks.render(); });
    }
    function loadMembers() { const c = cur(); if (!c) return; api('rooms_members', { room: c.id }).then(d => { members = Object.assign(d, { room: c.id }); paint(); }).catch(() => {}); }
    function loadEnc(older) {
        const c = cur(); if (!c || !c.enc || encBusy) return Promise.resolve();
        encBusy = true;
        const before = older && enc && enc.items.length ? enc.items[0].id : 0;
        return api('rooms_enc_history', { room: c.id, before }).then(d => {
            // Neues bleibt sichtbar, solange der Kanal offen ist (die App meldet es nur einmal)
            if (enc) for (const k of ['new_members', 'new_devices']) d[k] = [...new Set([...(enc[k] || []), ...(d[k] || [])])];
            if (before && enc) { const ids = new Set(enc.items.map(x => x.id)); d.items = d.items.filter(x => !ids.has(x.id)).concat(enc.items); }
            enc = Object.assign({ room: c.id }, d);
            const last = enc.items.length ? enc.items[enc.items.length - 1].id : 0;
            if (last) seen(last);
        }).catch(e => { enc = { room: c.id, items: [], error: e.message }; }).finally(() => { encBusy = false; paint(); });
    }
    function seen(id) { const c = cur(); if (!c || !id) return; if (id > (c.seenLocal || 0)) { c.seenLocal = id; c.unread = 0; c.mention = false; api('rooms_seen', { room: c.id, id }).catch(() => {}); menuDot(); } }
    function select(id) {
        room = +id; store.set('rmRoom', room); members = null; enc = null; reply = null; view = ''; pins = null;
        const c = cur(); if (c) { srv = c.server; store.set('rmSrv', srv); }
        loadMembers();
        if (c && c.enc) { paint(); loadEnc(); } else if (hooks) hooks.reload();
    }
    /** Hinweis am Menüpunkt (nicht im Privat-Modus) */
    function menuDot() {
        const b = document.querySelector('#tabs [data-tab="community"][data-msub="feed"]');
        if (b) b.classList.toggle('rm-dot', !!(list && !list.quiet && list.unread));
    }
    // Live (Backend) oder Abfrage: alle 4 s lokal fragen, ob etwas gemeldet wurde; ohne Live alle 12 s den Kanal neu laden
    function startTimer() {
        clearInterval(timer);
        let n = 0;
        timer = setInterval(() => {
            const host = document.getElementById('cmtBox');
            if (!host || !host.offsetParent || !active()) { clearInterval(timer); timer = null; return; }
            if (document.hidden) return;
            const typing = host.contains(document.activeElement) && document.activeElement.matches('textarea, input');
            n++;
            api('rooms_tick', { room }).then(d => {
                const c = cur();
                if (!c) return;
                const due = d.room || (!d.live && n % 3 === 0);
                if (due && !typing) { if (c.enc) loadEnc(); else if (hooks) hooks.refresh(); }
                if ((d.dirty.some(x => x !== room) || Date.now() - lastList > 60000) && !typing) load(true).then(paintSide);
            }).catch(() => {});
        }, 4000);
    }
    const active = () => !!(hooks && hooks.sub() === 'feed');

    // ---------- Zeichnen ----------
    function sideHtml() {
        if (!list) return '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
        const s = curSrv();
        const servers = '<div class="rm-servers" role="tablist" aria-label="' + esc(T('Server')) + '">' + list.servers.map(x => {
            const un = x.channels.reduce((a, c) => a + (c.unread || 0), 0), me = x.channels.some(c => c.mention);
            return '<button type="button" role="tab" class="rm-srv' + (x.id === srv ? ' on' : '') + '" aria-selected="' + (x.id === srv) + '" data-rmsrv="' + x.id + '" title="' + esc(x.name) + '">' + (x.builtin ? '\uE06E' : esc(String(x.name).slice(0, 2).toUpperCase())) + (me ? '<i class="rm-badge at">@</i>' : un ? '<i class="rm-badge">' + Math.min(99, un) + '</i>' : '') + '</button>';
        }).join('') + '<button type="button" class="rm-srv add" data-rmjoin="1" title="' + esc(T('Mit Einladungslink beitreten')) + '">＋</button></div>';
        if (!s) return servers;
        const cats = [{ id: 0, name: '' }].concat(s.categories);
        const chan = c => '<button type="button" class="rm-ch' + (c.id === room ? ' on' : '') + (c.unread ? ' unread' : '') + '" data-rmroom="' + c.id + '" aria-current="' + (c.id === room) + '">'
            + '<span class="rm-ic" title="' + esc(T(c.enc ? 'Ende-zu-Ende-verschlüsselt' : 'öffentlich, nicht Ende-zu-Ende-verschlüsselt')) + '">' + (c.type === 'announce' ? '\uE030' : c.enc ? '\uE026' : '#') + '</span>'
            + '<span class="rm-cn">' + esc(String(c.name).replace(/^#/, '')) + '</span>' + (c.notify === 'none' ? '<span class="rm-mute" title="' + esc(T('stumm')) + '">\uE031</span>' : '')
            + (c.mention ? '<i class="rm-badge at">@</i>' : c.unread ? '<i class="rm-badge">' + Math.min(99, c.unread) + '</i>' : '') + '</button>';
        const body = cats.map(k => { const cs = s.channels.filter(c => (c.category || 0) === k.id).sort((a, b) => a.position - b.position || a.id - b.id); return cs.length ? (k.name ? '<div class="rm-cat">' + esc(k.name) + '</div>' : '') + cs.map(chan).join('') : ''; }).join('');
        const manage = (s.perms || []).some(p => ['manage_channels', 'manage_roles', 'manage_server', 'audit'].includes(p));
        return servers + '<div class="rm-srvname"><b>' + esc(s.name) + '</b>' + (manage ? '<button type="button" class="nc-link" data-rmview="settings" title="' + esc(T('Server-Einstellungen')) + '">\uE03B</button>' : '') + '</div><nav class="rm-chs" aria-label="' + esc(T('Kanäle')) + '">' + body + '</nav>';
    }
    function headHtml(c) {
        if (!c) return '';
        const badge = c.enc ? '<span class="rm-kind enc" title="' + esc(T('Nur die Mitglieder können mitlesen – die Webseite speichert nur verschlüsselte Daten.')) + '">\uE026 ' + esc(T('Verschlüsselt')) + '</span>'
            : '<span class="rm-kind pub" title="' + esc(T('Öffentlicher Community-Chat: über TLS übertragen und von der Moderation lesbar – nicht Ende-zu-Ende-verschlüsselt.')) + '">\uE03D ' + esc(T('Öffentlich')) + '</span>';
        return '<header class="rm-head"><h3>' + esc(c.name) + '</h3>' + badge + (c.type === 'announce' ? '<span class="vx-pill">\uE030 ' + esc(T('Ankündigungen')) + '</span>' : '') + (c.slow ? '<span class="vx-pill" title="' + esc(T('Langsam-Modus')) + '">\uE06D ' + c.slow + ' s</span>' : '')
            + (c.topic ? '<span class="rm-topic small muted">' + esc(c.topic) + '</span>' : '')
            + '<span class="rm-tools">' + (c.pins ? '<button type="button" class="btn btn-sm" data-rmview="pins" title="' + esc(T('Angeheftet')) + '">\uE04E ' + c.pins + '</button>' : '')
            + '<select class="rm-notify" data-rmnotify="1" aria-label="' + esc(T('Benachrichtigung für diesen Kanal')) + '">' + NOTIFY.map(([k, l]) => '<option value="' + k + '"' + (c.notify === k ? ' selected' : '') + '>' + esc(T(l)) + '</option>').join('') + '</select>'
            + (c.mod ? '<button type="button" class="btn btn-sm" data-rmview="mod" title="' + esc(T('Moderation')) + '">\uE029</button>' : '')
            + '<button type="button" class="btn btn-sm" data-rmmembers="1" aria-pressed="' + showMembers + '" title="' + esc(T('Mitglieder')) + '">\uE03A</button></span></header>'
            + (c.enc ? '' : '<p class="rm-note small muted">\uE03D ' + esc(T('Öffentlicher Kanal – nicht Ende-zu-Ende-verschlüsselt. Private Chats mit einer Person bleiben verschlüsselt.')) + '</p>');
    }
    function membersHtml() {
        if (!showMembers) return '';
        if (!members) return '<aside class="rm-members" aria-label="' + esc(T('Mitglieder')) + '"><div class="vx-loading">' + esc(T('Lade …')) + '</div></aside>';
        const c = cur();
        const row = m => '<li><button type="button" class="rm-mem' + (m.online ? ' on' : '') + '" data-rmuser="' + esc(m.vrc_id) + '" title="' + esc(T('Privat-Chat öffnen')) + '"><i class="rm-dotst" aria-hidden="true"></i><span>' + esc(m.name || m.vrc_id.slice(0, 12) + '…') + (m.me ? ' (' + esc(T('du')) + ')' : '') + '</span></button>'
            + (c && (can(c, 'timeout') || can(c, 'kick') || can(c, 'ban') || can(c, 'manage_roles')) && !m.me ? '<button type="button" class="nc-link rm-mm" data-rmmenu="' + esc(m.vrc_id) + '" aria-label="' + esc(T('Moderation')) + '">⋯</button>' : '') + '</li>';
        return '<aside class="rm-members" aria-label="' + esc(T('Mitglieder')) + '">' + (c && c.server === 0 ? '<p class="small muted">' + esc(T('Gerade hier')) + '</p>' : '') + (members.groups.length ? members.groups.map(g => '<h5' + (g.color ? ' style="--rc:' + esc(g.color) + '"' : '') + '>' + esc(g.name) + ' – ' + g.members.length + '</h5><ul>' + g.members.map(row).join('') + '</ul>').join('') : '<p class="small muted">' + esc(T('Gerade niemand online.')) + '</p>') + '</aside>';
    }
    function encMsg(m, c) {
        if (m.deleted) return '<div class="rm-msg sys" data-rmid="' + m.id + '"><i class="muted">\uE001 ' + esc(T('Nachricht gelöscht')) + '</i></div>';
        if (m.pending) return '<div class="rm-msg sys" data-rmid="' + m.id + '"><i class="muted">\uE028 ' + esc(T('Schlüssel fehlt noch – kommt, sobald der Absender online ist.')) + '</i></div>';
        if (m.broken) return '<div class="rm-msg sys bad" data-rmid="' + m.id + '">\uE01E ' + esc(T('Nachricht konnte nicht geprüft werden – nicht angezeigt.')) + '</div>';
        const mine = list && m.author === list.me, rep = m.reply && enc.items.find(x => x.mid === m.reply);
        const reacts = Object.entries(m.reacts || {}).map(([e, w]) => '<button type="button" class="cm-re' + (w.includes(list.me) ? ' on' : '') + '" data-rmreact="' + esc(e) + '" data-mid="' + esc(m.mid) + '">' + esc(e) + ' <b>' + w.length + '</b></button>').join('');
        return '<article class="rm-msg' + (mine ? ' mine' : '') + (mentions(m.text) && !mine ? ' rm-mention' : '') + '" data-rmid="' + m.id + '"><header>' + who(m.author) + ' <span class="muted small">' + esc(fmtTime(m.created)) + (m.edited ? ' · ' + esc(T('bearbeitet')) : '') + '</span>'
            + (m.verified ? '' : ' <span class="vx-pill" title="' + esc(T('Das Absender-Gerät oder seine Signatur ist nicht bestätigt – Vorsicht.')) + '">\uE01E ' + esc(T('nicht bestätigt')) + '</span>') + '</header>'
            + (rep ? '<div class="ch-quote">↩ ' + esc(String(rep.text || '').slice(0, 120)) + '</div>' : '') + '<div class="md">' + md(m.text) + '</div>'
            + '<footer><span class="cm-reacts">' + reacts + '</span><button type="button" class="nc-link" data-rmact="react" data-mid="' + esc(m.mid) + '" title="' + esc(T('Reagieren')) + '">\uE06E</button>'
            + (c.can_write ? '<button type="button" class="nc-link" data-rmact="reply" data-mid="' + esc(m.mid) + '" title="' + esc(T('Antworten')) + '">↩</button>' : '')
            + (mine ? '<button type="button" class="nc-link" data-rmact="edit" data-id="' + m.id + '" title="' + esc(T('Bearbeiten')) + '">✎</button>' : '')
            + (mine || c.mod ? '<button type="button" class="nc-link" data-rmact="del" data-id="' + m.id + '" title="' + esc(T('Löschen')) + '">\uE001</button>' : '')
            + (can(c, 'pin') ? '<button type="button" class="nc-link" data-rmact="pin" data-id="' + m.id + '" title="' + esc(T('Anheften')) + '">\uE04E</button>' : '')
            + (!mine ? '<button type="button" class="nc-link" data-rmact="report" data-id="' + m.id + '" title="' + esc(T('Melden (mit Signatur nachprüfbar)')) + '">⚑</button>' : '') + '</footer></article>';
    }
    function encHtml(c) {
        if (!enc) return '<div class="vx-loading">' + esc(T('Entschlüssele …')) + '</div>';
        const q = (store.get('rmQ', '') || '').toLowerCase();
        const items = q ? enc.items.filter(m => !m.text || m.text.toLowerCase().includes(q)) : enc.items;
        return '<div class="cm-feed chatlike rm-enc"><p class="rm-note small">\uE026 ' + esc(T('Ende-zu-Ende-verschlüsselt: nur die aktuellen Mitglieder lesen mit, der Verlauf beginnt mit deinem Beitritt. Melden schickt nur die gemeldete Nachricht mit der Signatur des Absenders.')) + '</p>'
            + '<div class="nc-row cm-filter"><input type="search" data-rmq="1" placeholder="\uE004 ' + esc(T('Im Kanal suchen …')) + '" value="' + esc(q) + '" style="flex:1"></div>'
            + (enc.error ? '<p class="small bad">\uE01E ' + esc(T(enc.error)) + '</p>' : '')
            + [['new_members', '\uE039', 'Neu dabei:'], ['new_devices', '\uE05B', 'Neues Gerät bei:']].map(([k, i, label]) => enc[k] && enc[k].length ? '<p class="small" role="status">' + i + ' ' + esc(T(label)) + ' ' + esc(enc[k].map(nameOf).join(', ')) + '</p>' : '').join('')
            + '<div class="cm-flow rm-flow">' + (enc.items.length >= 50 ? '<button type="button" class="btn btn-sm cm-older" data-rmolder="1">↑ ' + esc(T('Ältere laden')) + '</button>' : '')
            + (items.length ? items.map(m => encMsg(m, c)).join('') : '<p class="vx-empty">' + esc(T('Noch keine Nachrichten.')) + '</p>') + '</div>'
            + (c.can_write ? '<div class="nc-card cm-dock"><form class="cm-comp rm-comp">' + (reply ? '<div class="ch-quote">↩ ' + esc(String(reply.text || '').slice(0, 120)) + ' <button type="button" class="nc-link" data-rmact="noreply">✕</button></div>' : '')
                + (window.NexusMD ? window.NexusMD.toolbar() : '') + '<textarea name="text" rows="2" maxlength="4000" placeholder="' + esc(T('Verschlüsselte Nachricht …')) + '"></textarea><div class="nc-row"><span class="small muted">' + esc(T('Bilder in \uE026-Kanälen folgen später.')) + '</span><button class="btn btn-sm btn-gold" style="margin-left:auto">' + esc(T('Senden')) + '</button></div></form></div>'
                : '<p class="small muted">' + esc(T('Du kannst hier gerade nicht schreiben.')) + '</p>') + '</div>';
    }
    function viewHtml(c) {
        const back = '<button type="button" class="btn btn-sm" data-rmview="">← ' + esc(T('Zurück zum Kanal')) + '</button>';
        if (view === 'pins') return '<div class="rm-view">' + back + '<h4>\uE04E ' + esc(T('Angeheftet')) + '</h4>' + (!pins ? '<div class="vx-loading">…</div>' : pins.items.length ? pins.items.map(p => '<div class="nc-card">' + (p.author ? who(p.author, p.name) : '') + '<div class="md">' + md(p.text || (enc && (enc.items.find(x => x.id === p.id) || {}).text) || T('(verschlüsselt – im Verlauf lesbar)')) + '</div></div>').join('') : '<p class="muted small">–</p>') + '</div>';
        if (view === 'mod') return '<div class="rm-view">' + back + '<h4>\uE029 ' + esc(T('Moderation')) + ' · ' + esc(c.name) + '</h4><div id="rmModBox"><div class="vx-loading">…</div></div></div>';
        if (view === 'settings') return '<div class="rm-view">' + back + settingsHtml() + '</div>';
        return '';
    }
    function settingsHtml() {
        const s = curSrv(); if (!s) return '';
        if (!info) return '<div class="vx-loading">…</div>';
        const lab = info.labels || {}, perms = Object.keys(lab);
        const has = p => (info.perms || []).includes(p);
        const boxes = (sel, name) => perms.map(p => '<label class="rm-perm"><input type="checkbox" name="' + name + '" value="' + p + '"' + (sel.includes(p) ? ' checked' : '') + '> ' + esc(T(lab[p])) + '</label>').join('');
        const catOpts = '<option value="0">–</option>' + s.categories.map(k => '<option value="' + k.id + '">' + esc(k.name) + '</option>').join('');
        const roleOpts = info.roles.map(r => '<option value="' + r.id + '">' + esc(r.name) + '</option>').join('');
        const memOpts = members ? members.groups.flatMap(g => g.members).map(m => '<option value="' + esc(m.vrc_id) + '">' + esc(m.name || m.vrc_id) + '</option>').join('') : '';
        let h = '<h4>\uE03B ' + esc(s.name) + '</h4><div class="nc-masonry rm-set">';
        if (has('manage_channels')) h += '<div class="nc-card sz-m"><h5>\uE009 ' + esc(T('Kanal anlegen')) + '</h5><form class="rm-form" data-rmform="channel"><input name="name" required maxlength="40" placeholder="' + esc(T('Name')) + '"><input name="topic" maxlength="200" placeholder="' + esc(T('Thema (optional)')) + '">'
            + '<select name="type"><option value="text"># ' + esc(T('Text')) + '</option><option value="announce">\uE030 ' + esc(T('Ankündigungen')) + '</option></select><select name="category">' + catOpts + '</select>'
            + (s.builtin ? '' : '<label><input type="checkbox" name="enc" value="1" checked> \uE026 ' + esc(T('Ende-zu-Ende-verschlüsselt (später nicht änderbar)')) + '</label>') + '<button class="btn btn-sm btn-gold">' + esc(T('Anlegen')) + '</button></form>'
            + '<h5>\uE043 ' + esc(T('Kategorie anlegen')) + '</h5><form class="rm-form" data-rmform="category"><input name="name" required maxlength="40" placeholder="' + esc(T('Name')) + '"><button class="btn btn-sm">' + esc(T('Anlegen')) + '</button></form>'
            + (cur() && !cur().legacy ? '<button type="button" class="btn btn-sm btn-danger" data-rmact="chdel">' + esc(T('Diesen Kanal schließen')) + '</button>' : '') + '</div>';
        if (has('manage_roles')) {
            h += '<div class="nc-card sz-m"><h5>\uE06E ' + esc(T('Rollen')) + '</h5>' + info.roles.map(r => '<details class="rm-role"><summary><span class="rm-rc" style="--rc:' + esc(r.color || '#8696ab') + '"></span>' + esc(r.name) + ' <small class="muted">' + (r.everyone ? '' : '#' + r.position) + '</small></summary><form class="rm-form" data-rmform="role" data-id="' + r.id + '">'
                + (r.everyone ? '' : '<input name="name" value="' + esc(r.name) + '" maxlength="32"><input name="color" type="color" value="' + esc(r.color || '#8696ab') + '" aria-label="' + esc(T('Farbe')) + '"><input name="position" type="number" min="1" max="899" value="' + r.position + '" aria-label="' + esc(T('Position')) + '">')
                + '<div class="rm-perms">' + boxes(r.perm_names || [], 'perms') + '</div><button class="btn btn-sm btn-gold">' + esc(T('Speichern')) + '</button>' + (r.everyone ? '' : '<button type="button" class="btn btn-sm btn-danger" data-rmact="roledel" data-id="' + r.id + '">' + esc(T('Löschen')) + '</button>') + '</form></details>').join('')
                + '<form class="rm-form" data-rmform="role" data-id="0"><input name="name" required maxlength="32" placeholder="' + esc(T('Neue Rolle')) + '"><input name="position" type="number" min="1" max="899" value="10" aria-label="' + esc(T('Position')) + '"><button class="btn btn-sm">' + esc(T('Anlegen')) + '</button></form>'
                + '<h5>\uE039 ' + esc(T('Rolle vergeben')) + '</h5><form class="rm-form" data-rmform="assign"><select name="vrc_id">' + memOpts + '</select><select name="role">' + roleOpts + '</select><select name="on"><option value="1">' + esc(T('vergeben')) + '</option><option value="">' + esc(T('entziehen')) + '</option></select><button class="btn btn-sm">OK</button></form>'
                + '<h5>\uE026 ' + esc(T('Ausnahme für diesen Kanal')) + '</h5><form class="rm-form" data-rmform="overwrite"><select name="target">' + roleOpts + '</select><div class="rm-perms"><b class="small">' + esc(T('Erlauben')) + '</b>' + boxes([], 'allow') + '<b class="small">' + esc(T('Verbieten')) + '</b>' + boxes([], 'deny') + '</div><button class="btn btn-sm">' + esc(T('Speichern')) + '</button></form></div>';
        }
        if (!s.builtin) h += '<div class="nc-card sz-s"><h5>\uE040 ' + esc(T('Einladung')) + '</h5><form class="rm-form" data-rmform="invite"><label>' + esc(T('Nutzungen')) + ' <input name="uses" type="number" min="1" max="100" value="10"></label><label>' + esc(T('Tage gültig')) + ' <input name="days" type="number" min="1" max="30" value="7"></label><button class="btn btn-sm">' + esc(T('Link erstellen')) + '</button></form><div id="rmInvite"></div></div>';
        if (has('audit')) h += '<div class="nc-card sz-m"><h5>\uE044 ' + esc(T('Protokoll')) + '</h5>' + (audit ? '<ul class="rm-audit">' + audit.items.map(a => '<li><span class="muted small">' + esc(fmtTime(a.at)) + '</span> ' + esc(a.actor_name || a.actor.slice(0, 12)) + ': ' + esc(a.action) + (a.target ? ' → ' + esc(a.target_name || a.target.slice(0, 12)) : '') + (a.detail ? ' <span class="muted small">' + esc(a.detail) + '</span>' : '') + '</li>').join('') + '</ul>' : '<button type="button" class="btn btn-sm" data-rmact="audit">' + esc(T('Laden')) + '</button>') + '</div>';
        return h + '</div>';
    }
    /** gesamte Seite: Leiste | Kanal | Mitglieder. inner = fertiger 🌐-Feed aus nexus-community.js */
    function wrap(inner) {
        if (list && list.error) return '<div class="nc-card"><p class="small">\uE01E ' + esc(T(list.error)) + '</p></div>' + inner;
        const c = cur();
        const main = view ? viewHtml(c) : c && c.enc ? encHtml(c) : inner;
        return '<div class="rm-wrap' + (showMembers ? ' with-mem' : '') + '"><aside class="rm-side">' + sideHtml() + '</aside><section class="rm-main" aria-live="polite">' + headHtml(c) + main + '</section>' + membersHtml() + '</div>';
    }
    /** nur Teile neu zeichnen (ohne den Feed zu verlieren) */
    function paintSide() { const s = document.querySelector('#cmtBox .rm-side'); if (s) s.innerHTML = sideHtml(); }
    function paint() {
        if (!active()) return;
        const host = document.getElementById('cmtBox'); if (!host) return;
        const a = document.activeElement;
        if (a && host.contains(a) && a.matches('textarea, input[type=text], input[type=search]') && !view) { paintSide(); const m = host.querySelector('.rm-members'); if (m) m.outerHTML = membersHtml(); return; }
        const c = cur();
        if (c && !c.enc && !view) { hooks.render(); return; }
        const old = host.querySelector('.rm-flow'), atEnd = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 80;
        host.innerHTML = wrap('');
        fit();
        const f = host.querySelector('.rm-flow'); if (f && atEnd) f.scrollTop = f.scrollHeight;
        if (view === 'mod') modLoad();
    }
    function fit() {
        const w = document.querySelector('#cmtBox .rm-wrap'); if (!w || !w.offsetParent) return;
        w.style.height = Math.max(420, window.innerHeight - w.getBoundingClientRect().top - 14) + 'px';
    }
    window.addEventListener('resize', fit);

    // ---------- Moderation ----------
    function modLoad() {
        const REP = window.NexusReport, c = cur(), boxEl = document.getElementById('rmModBox'); if (!c || !boxEl) return;
        api('rooms_mod', { room: c.id, do: 'queue' }).then(d => {
            boxEl.innerHTML = '<div class="nc-masonry"><div class="nc-card sz-m"><h5>⚑ ' + esc(T('Meldungen')) + ' (' + d.reports.length + ')</h5>' + (d.reports.length ? d.reports.map(r => '<div class="rm-rep">' + who(r.author) + (d.encrypted ? '' : ' <span class="muted small">' + esc(r.reason) + '</span>') + '<div class="md">' + md(REP.strip(r, r.plaintext || r.text)) + '</div>'
                + (d.encrypted ? REP.pill(r) + (r.verdict && !/^none/.test(r.verdict) ? ' <span class="vx-pill">\uE06E ' + esc(r.verdict) + '</span>' : '') + REP.reason(r, r.reason) : '')
                + '<div class="nc-row"><button type="button" class="btn btn-sm btn-danger" data-rmmod="delete" data-id="' + (r.enc_id || r.post_id) + '">\uE001 ' + esc(T('Löschen')) + '</button>' + (d.encrypted ? '<button type="button" class="btn btn-sm" data-rmmod="report_done" data-report="' + r.id + '">\uE00C ' + esc(T('Erledigt')) + '</button>' : '') + '</div></div>').join('') : '<p class="small muted">–</p>')
                + (+d.hidden ? '<p class="small" role="status">\uE01E ' + (+d.hidden) + ' ' + esc(T('nicht bestätigte Meldung(en) zeigt diese Fassung nicht an – bitte die App aktualisieren.')) + '</p>' : '') + '</div>'
                + '<div class="nc-card sz-m"><h5>\uE02B ' + esc(T('Zurückgehalten / ausgeblendet')) + ' (' + d.held.length + ')</h5>' + (d.held.length ? d.held.map(p => '<div class="rm-rep">' + who(p.author, p.name) + '<div class="md">' + md(p.text) + '</div><div class="nc-row"><button type="button" class="btn btn-sm btn-gold" data-rmmod="approve" data-id="' + p.id + '">\uE00C ' + esc(T('Freigeben')) + '</button><button title="Löschen" aria-label="Löschen" type="button" class="btn btn-sm btn-danger" data-rmmod="delete" data-id="' + p.id + '">\uE001</button></div></div>').join('') : '<p class="small muted">–</p>') + '</div>'
                + '<div class="nc-card sz-m"><h5>\uE04A ' + esc(T('Auszeiten & Sperren')) + '</h5>' + (d.sanctions.length ? d.sanctions.map(s => '<div class="nc-row">' + who(s.vrc_id, s.name) + '<span class="small">' + (+s.banned ? '\uE024 ' + esc(T('gesperrt')) : '\uE04A ' + esc(T('bis')) + ' ' + esc(new Date(s.mute_until * 1000).toLocaleString())) + '</span><button type="button" class="btn btn-sm" data-rmmod="unban" data-vrc="' + esc(s.vrc_id) + '">' + esc(T('Aufheben')) + '</button></div>').join('') : '<p class="small muted">–</p>')
                + (can(c, 'manage_messages') ? '<h5>\uE06D ' + esc(T('Langsam-Modus')) + '</h5><form class="rm-form" data-rmform="slow"><select name="secs">' + [0, 5, 10, 30, 60, 300, 900, 3600].map(x => '<option value="' + x + '"' + (c.slow === x ? ' selected' : '') + '>' + (x ? x + ' s' : esc(T('aus'))) + '</option>').join('') + '</select><button class="btn btn-sm">OK</button></form>' : '') + '</div></div>';
        }).catch(e => { boxEl.innerHTML = '<p class="small bad">\uE01E ' + esc(e.message) + '</p>'; });
    }
    function memberMenu(btn, id) {
        const c = cur(); if (!c) return;
        const run = (d, extra) => api('rooms_mod', Object.assign({ room: c.id, do: d, vrc_id: id }, extra || {})).then(r => { toast(T(r.msg)); loadMembers(); }).catch(e => toast(e.message, true));
        const items = [{ head: nameOf(id) }, { label: '\uE03F ' + T('Privat-Chat öffnen'), fn: () => person(id) }];
        if (can(c, 'timeout')) items.push('-', { label: '\uE04A ' + T('Auszeit 10 Minuten'), fn: () => run('timeout', { minutes: 10 }) }, { label: '\uE04A ' + T('Auszeit 1 Stunde'), fn: () => run('timeout', { minutes: 60 }) }, { label: '\uE04A ' + T('Auszeit 1 Tag'), fn: () => run('timeout', { minutes: 1440 }) });
        if (can(c, 'kick') && c.server !== 0) items.push({ label: '\uE01C ' + T('Vom Server entfernen'), bad: true, fn: async () => { if ((await UI.confirmAsk(T('Diese Person vom Server entfernen?')))) run('kick'); } });
        if (can(c, 'ban')) items.push({ label: '\uE024 ' + T('Sperren'), bad: true, fn: async () => { if ((await UI.confirmAsk(T('Diese Person auf diesem Server sperren?')))) run('ban'); } });
        UI.popMenu ? UI.popMenu(btn, items) : null;
    }
    /** zusätzliche Knöpfe an 🌐-Beiträgen (nexus-community.js) */
    function postTools(p) {
        const c = cur(); if (!c || !active() || p.parent) return '';
        return (can(c, 'pin') ? '<button type="button" class="nc-link" data-rmact="pin" data-id="' + p.id + '" title="' + esc(T('Anheften')) + '">\uE04E</button>' : '')
            + (c.mod && !p.own ? '<button type="button" class="nc-link" data-rmact="pdel" data-id="' + p.id + '" title="' + esc(T('Löschen (Moderation)')) + '">\uE001</button><button type="button" class="nc-link" data-rmmenu="' + esc(p.author) + '" title="' + esc(T('Moderation')) + '">⋯</button>' : '');
    }

    // ---------- Klicks / Formulare (Delegation, CSP-sicher) ----------
    document.addEventListener('click', async e => {
        const host = document.getElementById('cmtBox');
        if (!host || !host.contains(e.target) || !active()) return;
        const t = e.target;
        const u = t.closest('[data-rmuser]'); if (u) { e.preventDefault(); return person(u.dataset.rmuser); }
        const sv = t.closest('[data-rmsrv]'); if (sv) { srv = +sv.dataset.rmsrv; const s = curSrv(); info = null; audit = null; if (s && s.channels.length) return select((s.channels.find(c => c.legacy) || s.channels[0]).id); room = 0; store.set('rmSrv', srv); return hooks.render(); }
        const ch = t.closest('[data-rmroom]'); if (ch) return select(ch.dataset.rmroom);
        if (t.closest('[data-rmjoin]')) { const code = (await UI.ask(T('Einladungscode oder -link:'))); if (!code) return; const m = String(code).match(/[A-Za-z0-9_-]{8,}$/); return api('rooms_srv', { op: 'join', data: JSON.stringify({ code: m ? m[0] : code.trim() }) }).then(d => { toast(T(d.msg)); srv = d.server; return load(); }).catch(x => toast(x.message, true)); }
        if (t.closest('[data-rmmembers]')) { showMembers = !showMembers; store.set('rmMembers', showMembers); if (showMembers && !members) loadMembers(); return hooks.render(); }
        const vw = t.closest('[data-rmview]');
        if (vw) { view = vw.dataset.rmview; const c = cur(); if (view === 'pins' && c) { pins = null; api('rooms_pins', { room: c.id }).then(d => { pins = d; paint(); }).catch(x => toast(x.message, true)); } if (view === 'settings') { info = null; api('rooms_srv', { op: 'info', data: JSON.stringify({ server: srv }) }).then(d => { info = d; paint(); }).catch(x => toast(x.message, true)); } return view ? paint() : (c && c.enc ? paint() : hooks.render()); }
        const mm = t.closest('[data-rmmenu]'); if (mm) { e.preventDefault(); return memberMenu(mm, mm.dataset.rmmenu); }
        const md2 = t.closest('[data-rmmod]');
        if (md2) { const c = cur(); return api('rooms_mod', { room: c.id, do: md2.dataset.rmmod, id: md2.dataset.id || 0, vrc_id: md2.dataset.vrc || '', report: md2.dataset.report || 0 }).then(r => { toast(T(r.msg)); modLoad(); if (c.enc) loadEnc(); }).catch(x => { const gone = md2.dataset.rmmod === 'report_done' && window.NexusReport.gone(x); toast(T(x.message), !gone); if (gone) modLoad(); }); }
        const rr = t.closest('[data-rmreact]'); if (rr) return encSend({ t: 'react', ref: rr.dataset.mid, emoji: rr.dataset.rmreact });
        if (t.closest('[data-rmolder]')) return loadEnc(true);
        const a = t.closest('[data-rmact]');
        if (!a) return;
        const c = cur(), act = a.dataset.rmact, id = +a.dataset.id || 0;
        if (act === 'react') return UI.popMenu && UI.popMenu(a, REACTS.map(x => ({ label: x, fn: () => encSend({ t: 'react', ref: a.dataset.mid, emoji: x }) })));
        if (act === 'reply') { reply = enc.items.find(x => x.mid === a.dataset.mid) || null; paint(); const ta = document.querySelector('#cmtBox .rm-comp textarea'); if (ta) ta.focus(); return; }
        if (act === 'noreply') { reply = null; return paint(); }
        if (act === 'edit') { const m = enc.items.find(x => x.id === id); const v = (await UI.ask(T('Nachricht bearbeiten'), { value: m ? m.text : '' })); if (v === null || !m) return; return encSend({ t: 'edit', ref: m.mid, text: v }); }
        if (act === 'del') { if (!(await UI.confirmAsk(T('Nachricht löschen?')))) return; return api('rooms_enc_delete', { room: c.id, id }).then(() => loadEnc()).catch(x => toast(x.message, true)); }
        if (act === 'report') { const r = await window.NexusReport.ask(T('Warum meldest du diese Nachricht? (Nur diese eine Nachricht geht – mit der Signatur des Absenders – an das Team.)')); if (!r) return; return api('rooms_enc_report', { room: c.id, id, reason: r.reason, category: r.category }).then(d => { toast(window.NexusReport.msg(d.msg)); return window.NexusReport.done(r.category); }).catch(x => toast(x.message, true)); }
        if (act === 'pin') return api('rooms_mod', { room: c.id, do: 'pin', id }).then(d => { toast(T(d.msg)); c.pins = (c.pins || 0) + 1; hooks.render(); }).catch(x => toast(x.message, true));
        if (act === 'pdel') { if (!(await UI.confirmAsk(T('Beitrag löschen?')))) return; return api('rooms_mod', { room: c.id, do: 'delete', id }).then(() => hooks.reload()).catch(x => toast(x.message, true)); }
        if (act === 'chdel') { if (!(await UI.confirmAsk(T('Diesen Kanal schließen? Die Nachrichten bleiben gespeichert.')))) return; return api('rooms_srv', { op: 'channel', data: JSON.stringify({ id: c.id, delete: 1 }) }).then(d => { toast(T(d.msg)); view = ''; return load(); }).catch(x => toast(x.message, true)); }
        if (act === 'roledel') { if (!(await UI.confirmAsk(T('Rolle löschen?')))) return; return srvOp('role', { server: srv, id, delete: 1 }); }
        if (act === 'audit') return api('rooms_srv', { op: 'audit', data: JSON.stringify({ server: srv }) }).then(d => { audit = d; paint(); }).catch(x => toast(x.message, true));
    });
    document.addEventListener('change', e => {
        const n = e.target.closest && e.target.closest('#cmtBox [data-rmnotify]');
        if (!n) return;
        const c = cur(); if (!c) return;
        api('rooms_notify', { room: c.id, mode: n.value }).then(() => { c.notify = n.value; toast(T(NOTIFY.find(x => x[0] === n.value)[1])); paintSide(); }).catch(x => toast(x.message, true));
    });
    document.addEventListener('input', e => {
        const q = e.target.closest && e.target.closest('#cmtBox [data-rmq]');
        if (!q) return;
        clearTimeout(q._t); q._t = setTimeout(() => { const v = q.value.trim().toLowerCase(); store.set('rmQ', v); document.querySelectorAll('#cmtBox .rm-flow .rm-msg').forEach(m => { m.hidden = !!v && !m.textContent.toLowerCase().includes(v); }); }, 250);   // Suche im Kanal (nur entschlüsselte Texte auf dem Gerät)
    });
    function srvOp(op, data) { return api('rooms_srv', { op, data: JSON.stringify(data) }).then(d => { toast(T(d.msg || 'Gespeichert.')); info = null; return api('rooms_srv', { op: 'info', data: JSON.stringify({ server: srv }) }).then(x => { info = x; return load(true); }).then(() => paint()); }).catch(x => toast(x.message, true)); }
    function encSend(body) {
        const c = cur(); if (!c) return;
        return api('rooms_enc_send', Object.assign({ room: c.id }, body)).then(d => { if ((d.hints || []).length) toast(d.hints.map(x => T(x)).join(' ')); return loadEnc(); }).catch(x => toast(x.message, true));
    }
    document.addEventListener('submit', e => {
        const f = e.target;
        const host = document.getElementById('cmtBox');
        if (!host || !host.contains(f) || !active()) return;
        if (f.matches('.rm-comp')) {
            e.preventDefault(); e.stopPropagation();
            const text = f.text.value; if (!text.trim()) return;
            const body = { t: 'msg', text, reply: reply ? reply.mid : '' };
            f.text.value = ''; reply = null;
            return encSend(body);
        }
        const kind = f.dataset.rmform;
        if (!kind) return;
        e.preventDefault(); e.stopPropagation();
        const fd = new FormData(f), all = n => fd.getAll(n).map(String), c = cur();
        if (kind === 'channel') return srvOp('channel', { server: srv, name: fd.get('name'), topic: fd.get('topic'), type: fd.get('type'), category: +fd.get('category') || 0, enc: fd.get('enc') ? 1 : 0 });
        if (kind === 'category') return srvOp('category', { server: srv, name: fd.get('name') });
        if (kind === 'role') { const id = +f.dataset.id || 0, r = info && info.roles.find(x => x.id === id); return srvOp('role', { server: srv, id, name: fd.get('name') || (r && r.name) || '', color: fd.get('color') || '', position: +fd.get('position') || (r && r.position) || 1, perms: id ? all('perms') : ['view', 'send', 'links', 'react', 'encrypted'] }); }
        if (kind === 'assign') return srvOp('role_assign', { server: srv, role: +fd.get('role'), vrc_id: fd.get('vrc_id'), on: fd.get('on') ? 1 : 0 });
        if (kind === 'overwrite' && c) return srvOp('overwrite', { room: c.id, type: 'role', target: fd.get('target'), allow: all('allow'), deny: all('deny') });
        if (kind === 'slow' && c) return api('rooms_mod', { room: c.id, do: 'slow', secs: +fd.get('secs') || 0 }).then(d => { toast(T(d.msg)); return load(true); }).then(() => paint()).catch(x => toast(x.message, true));
        if (kind === 'invite') return api('rooms_srv', { op: 'invite', data: JSON.stringify({ server: srv, uses: +fd.get('uses'), days: +fd.get('days') }) }).then(d => { const el = document.getElementById('rmInvite'); if (el) el.innerHTML = '<p class="small">' + esc(T('Code')) + ': <code>' + esc(d.code) + '</code> · ' + d.uses + '× · ' + esc(new Date(d.expires * 1000).toLocaleDateString()) + '</p>'; if (UI.copy) UI.copy(d.code); }).catch(x => toast(x.message, true));
    }, true);

    window.NexusRooms = {
        /** Anbindung an nexus-community.js: render() zeichnet die Seite, reload() lädt den 🌐-Feed, refresh() frischt ihn leise auf, sub() = aktuelle Unterseite */
        attach(h) { hooks = h; },
        open() { if (!list) load(); else load(); startTimer(); if (showMembers) loadMembers(); },
        room: () => room, current: cur, enc: () => !!(cur() && cur().enc), wrap, fit, postTools, person, mentions,
        /** 🌐-Feed geladen → gesehen merken */
        seenFeed(items) { if (items && items.length) seen(Math.max(...items.map(x => x.id))); },
        canWrite: () => !cur() || cur().can_write,
        why: () => (cur() && !cur().can_write ? T('Du kannst hier gerade nicht schreiben.') : ''),
        state: () => ({ list, room, srv }),
    };
})();

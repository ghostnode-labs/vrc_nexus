/* VRC Nexus – ❤️ NSFW / ERP (erscheint erst mit gültigem Freischalt-Schlüssel bzw. für den Besitzer):
 * Panik-Knopf, Privat-Modus, SFW/NSFW-Avatarpaare, Grenzen-Karte, 18+-Instanz, Spielzeug (Intiface/Buttplug + OGB),
 * Handy-Fernbedienung, und für den Besitzer: Admin mit Schlüssel-Generator. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    // 8.1.1: Laden mit Zeitlimit – lieber eine Meldung mit „Erneut versuchen“ als endlos „Lade …“
    const apiT = (a, d, ms = 15000) => Promise.race([UI.api(a, d), new Promise((_, rej) => setTimeout(() => rej(new Error('Keine Antwort (Zeitüberschreitung) – bitte erneut versuchen.')), ms))]);
    const T = s => (window.t ? window.t(s) : s);
    let st = null, box = null, lastToken = '', tPoll = null, busy = false;
    const ls = (k, d) => { try { const v = localStorage.getItem('nx_nsfw_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
    const lsSet = (k, v) => { try { localStorage.setItem('nx_nsfw_' + k, JSON.stringify(v)); } catch (e) { /* egal */ } };
    let sub = ls('sub', 'main'), pc = Object.assign({ speed: 1, strength: 60, secs: 0, device: 'all' }, ls('pat', {})), tod = null, dice = null;
    const pick = a => a[Math.floor(Math.random() * a.length)];
    const MOODS = ['🔥 in Stimmung', '🥰 kuschelig drauf', '😈 frech heute', '💤 nur chillen', '🚫 heute nur SFW', '💌 DMs offen', '🙈 schüchtern – sprich mich an', '⏳ gleich weg'];
    const TRUTH = ['Was war dein schönster Moment in VR?', 'Welcher Avatar hier gefällt dir am meisten?', 'Wen würdest du gern mal privat treffen?', 'Was ist dein heimlicher Crush-Typ?', 'Was war das Mutigste, was du in VRChat gemacht hast?',
        'Welches Kompliment hörst du am liebsten?', 'Was macht dich sofort verlegen?', 'Was war dein peinlichster Moment in VR?', 'Welches Detail an Avataren findest du am heißesten?', 'Was würdest du nie öffentlich zugeben?'];
    const DARE = ['Mach jemandem hier ein ehrliches Kompliment.', 'Flüstere der Person links von dir etwas Nettes.', 'Tanz 20 Sekunden lang.', 'Gib jemandem eine Umarmung (wenn er/sie mag).', 'Wechsle für 5 Minuten in einen Avatar, den jemand anderes aussucht.',
        'Sag 30 Sekunden lang nur Flirt-Sprüche.', 'Lass jemanden deinen nächsten Chatbox-Text bestimmen.', 'Setz dich jemandem auf den Schoß (mit Erlaubnis).', 'Mach dein bestes Schnurren.', 'Gib jemandem einen Headpat.'];
    const D_ACT = ['💋 küssen', '🤗 kuscheln', '✋ streicheln', '😬 anknabbern', '🗣 flüstern', '🫂 umarmen', '👃 schnuppern', '🪶 kitzeln'];
    const D_SPOT = ['Hals', 'Ohr', 'Hand', 'Wange', 'Nacken', 'Rücken', 'Stirn', 'Schulter'];
    const btn = () => document.querySelector('#tabs [data-tab="nsfw"]');
    /** 3.3.1: Panik-Knopf oben in der Kopfzeile, solange NSFW an ist – Panik-Aktionen + NSFW wieder aus */
    function headPanic() {
        let p = document.getElementById('hdPanic');
        if (!p) {
            const head = document.querySelector('.vx-head-r');
            if (!head) return null;
            p = document.createElement('button');
            p.type = 'button'; p.id = 'hdPanic'; p.className = 'vx-hbtn vx-hpanic'; p.hidden = true;
            p.title = T('Panik: sicherer Avatar, Chatbox leer, Spielzeug stopp – und NSFW wieder aus');
            p.innerHTML = '<span>\uE01E</span><em>' + esc(T('Panik')) + '</em>';   // gleiche Form wie Direkt-Zugriff / Einstellungen
            head.insertBefore(p, document.getElementById('me'));
            p.addEventListener('click', () => {
                p.disabled = true;
                api('nsfw_panic_full').then(d => toast(d.msg)).catch(x => toast(x.message, true))
                    .finally(() => { p.disabled = false; offUi(); });
            });
        }
        return p;
    }

    /** 5.3: nach einer Panik (auch von Uhr/Handy) – Freischaltung neu lesen, NSFW-Seite verlassen */
    function offUi() {
        try { document.dispatchEvent(new CustomEvent('nexus-nsfw-off')); } catch (e) { /* alt */ }   // 9.1: offene Ansichten (Pulse) entfernen 18+-Inhalte sofort
        refreshAccess(); if (window.NexusAccount) window.NexusAccount.refresh();
        const a = document.querySelector('#tabs .vx-tabbtn.active'); if (a && a.dataset.tab === 'nsfw') UI.tab('home');
    }
    /** Menüpunkt zeigen/verstecken – beim Start und nach dem Freischalten */
    let accErr = '';
    function refreshAccess() {
        return apiT('nsfw_state').then(d => {
            st = d; accErr = '';
            if (window.NexusNsfw2 && d.toys && d.toys.cfg) window.NexusNsfw2.micSync(!!(d.toys.cfg.voice && d.toys.cfg.voice.on) && d.access.unlocked);
            const b = btn();
            if (b) b.hidden = !d.access.unlocked;
            const hp = headPanic(); if (hp) hp.hidden = !d.access.unlocked;
            // 6.7 Privat-Modus 2.0: 18+ in der Oberfläche ausblenden – ein kleiner Knopf bleibt zum Beenden
            const hide = !!(d.private && d.priv_hide && d.access.unlocked);
            document.body.classList.toggle('nx-priv-hide', hide);
            document.body.classList.toggle('nx-priv', !!d.private || !d.access.unlocked);   // 9.3: kein „After Dark“-Kopf im Privat-Modus / ohne Freigabe
            let pv = document.getElementById('nxPrivOff');
            if (hide && !pv) { pv = document.createElement('button'); pv.id = 'nxPrivOff'; pv.type = 'button'; pv.className = 'nx-priv-off'; pv.textContent = '\uE05D'; pv.title = T('Privat-Modus beenden');
                pv.addEventListener('click', () => api('nsfwx_private', { on: '0' }).then(() => refreshAccess()).catch(x => toast(x.message, true))); document.body.appendChild(pv); }
            if (!hide && pv) pv.remove();
            const ad = document.querySelector('#tabs [data-tab="admin"]'); if (ad) ad.hidden = !d.access.owner;
            if (!d.access.owner) { document.querySelectorAll('#tabs [data-tab="admin"], [data-pane="admin"], [data-tab-go="admin"], #adSub, #adminWeb').forEach(x => x.remove()); delete window.NexusAdmin; delete window.NexusAdminWeb; }
            const roleKey = (d.access.owner ? 'o' : '') + (d.access.mod ? 'm' : '');
            document.body.classList.toggle('is-owner', !!d.access.owner);
            document.body.classList.toggle('is-mod', !!d.access.mod && !d.access.owner);
            if (roleKey !== refreshAccess.roles) { refreshAccess.roles = roleKey; if (window.NexusI18n && window.NexusI18n.corner) window.NexusI18n.corner(); }
            if (box && !box.closest('[hidden]')) render();
            return d;
        }).catch(e => { if (!st) { accErr = e.message || 'Fehler'; if (box && !box.closest('[hidden]')) render(); } });
    }
    const sec = (t, html, cls) => '<div class="nc-card ' + (cls || '') + '"><h4>' + t + '</h4>' + html + '</div>';
    const chk = (k, on, label) => '<label class="check small"><input type="checkbox" data-nk="' + k + '"' + (on ? ' checked' : '') + '> ' + label + '</label>';

    let later = null, busyAt = 0;
    function render() {
        if (!box) return;
        if (!st) { if (accErr) box.innerHTML = '<div class="nc-card"><p class="bad">\uE01E ' + esc(accErr) + '</p><button type="button" class="btn btn-sm" data-ns="reload">' + esc(T('Erneut versuchen')) + '</button></div>'; return; }
        if (busy && Date.now() - busyAt > 4000) busy = false;   // 8.1.1: Schieberegler außerhalb losgelassen → nicht mehr ewig blockieren
        if (busy || (window.NexusToys2 && window.NexusToys2.busy()) || (box.contains(document.activeElement) && document.activeElement.matches('input[type=text], textarea, input[type=number], select'))) {
            clearTimeout(later); later = setTimeout(render, 900);   // 8.1.1: nicht verwerfen, sondern gleich nachholen
            return;
        }
        clearTimeout(later);
        // 9.0: beim Neuzeichnen (alle 3 s) Höhe kurz halten – sonst schrumpft die Seite einen Moment und die Ansicht springt nach oben
        if (box.offsetHeight) { box.style.minHeight = box.offsetHeight + 'px'; clearTimeout(render.mh); render.mh = setTimeout(() => { box.style.minHeight = ''; }, 1500); }
        const a = st.access;
        if (!a.unlocked) { box.innerHTML = '<div class="nc-grid"><div class="nc-card sz-m"><h4>18+ NSFW ist gesperrt</h4><p class="small">' + esc(a.reason === 'Nexus-Konto nicht verbunden.' ? T('GhostID nicht verbunden.') : a.reason || '') + '</p><p class="small muted">NSFW gibt es nur mit „Verified 18+“: VRChat-Altersverifizierung (18+) abgeschlossen – Nexus fragt das direkt bei VRChat ab. Danach NSFW bewusst einschalten – jederzeit wieder ausschaltbar.</p><p class="small muted">\uE032 ' + esc(T('Vorschau ohne Inhalte: Nach der Freischaltung findest du hier Spielzeug, Editoren, Kreativ-Werkzeuge für Creator sowie Sicherheit & Fürsorge.')) + '</p><div id="nsAcct"></div></div></div>'; if (window.NexusAccount) window.NexusAccount.render(box.querySelector('#nsAcct')); return; }
        const c = st.cfg || {}, t = st.toys, r = st.remote, has = f => a.features.includes(f);
        let h = '<div class="ns-top"><span class="muted small">\uE01E ' + esc(T('Panik-Knopf: oben in der Kopfzeile')) + '</span>'
            + '<button type="button" class="btn ' + (st.private ? 'btn-gold' : '') + '" data-ns="private">\uE05D Privat-Modus ' + (st.private ? 'AN' : 'aus') + '</button>'
            + '<span class="muted small">' + (a.owner ? '\uE064 Besitzer' : '\uE027 freigeschaltet' + (a.exp ? ' bis ' + esc(new Date(a.exp * 1000).toLocaleDateString(window.nxLoc ? nxLoc() : 'de-DE')) : '')) + '</span></div>';
        const tabs = [['main', '\uE03E Übersicht'], ['toys', '\uE05C Spielzeug', has('toys') && t], ['lust', '\uE066 Lust & PCS', has('toys') && t && window.NexusNsfw2], ['col', '\uE043 Sammlung', has('nsfw') && window.NexusNsfwCol], ['fun', '\uE06F Spielereien'], ['x3', '\uE071 Extras', has('toys') && t && window.NexusNsfw3], ['lab', '\uE06B ' + T('Labor'), has('toys') && t && window.NexusNsfw7], ['edit', '\uE03B ' + T('Editoren'), has('toys') && t && window.NexusNsfw8], ['crea', '\uE03C ' + T('Kreativ'), has('toys') && t && window.NexusKreativ], ['net', '\uE03D Fernsteuerung', has('toys') && st.tremote], ['safe2', '\uE029 ' + T('Grenzen & Sicherheit'), window.NexusNsfw4], ['fantasy', '\uE06E ' + T('Fantasien'), window.NexusNsfw4], ['care', '\uE02F ' + T('Vertrauen & Fürsorge'), window.NexusNsfw5], ['safety', '\uE029 ' + T('Sicherheit'), window.NexusNsfw6], ['couple', '\uE02F ' + T('Paar-Profil'), window.NexusAdult], ['lib', '\uE051 ' + T('Vorlagen'), window.NexusAdult], ['help', '\uE022 ' + T('Hilfe'), window.NexusNsfw4], ['phone', '\uE05B Handy', has('remote') && r], ['hub', '\uE04E ' + T('18+-Zentrale'), window.NexusNsfw94]].filter(x => x.length < 3 || x[2]);
        if (!tabs.some(x => x[0] === sub)) sub = 'main';
        h += '<div class="chips ns-sub">' + tabs.map(([k, n]) => '<button type="button" class="chip' + (sub === k ? ' on' : '') + '" data-nsub="' + k + '">' + n + '</button>').join('') + '</div>';
        h += '<div class="nc-grid">';
        // 9.4: vor der ersten Nutzung einer 18+-Funktion erst Erklärung + Einverständnis (18+-Zentrale), statt der Unterseite
        const need = window.NexusNsfw94 ? window.NexusNsfw94.needConsent(sub, st) : '';
        if (sub === 'hub' && window.NexusNsfw94) h += window.NexusNsfw94.html(render);
        if (need || sub === 'hub') { box.innerHTML = h + (need ? window.NexusNsfw94.consentHtml(need, render) : '') + '</div>'; syncRanges(box); if (UI.subnavRefresh) UI.subnavRefresh(); return; }
        if (sub === 'fun') h += funHtml(t, has('toys')) + (has('toys') && t && window.NexusNsfw2 ? window.NexusNsfw2.funHtml(t) : '');
        if (sub === 'lust' && has('toys') && t && window.NexusNsfw2) h += window.NexusNsfw2.lustHtml(t);
        if (sub === 'col' && window.NexusNsfwCol) h += window.NexusNsfwCol.html();
        if (sub === 'x3' && has('toys') && t && window.NexusNsfw3) h += window.NexusNsfw3.html(t);
        if (sub === 'net' && st.g18r) h += g18rHtml(st.g18r);   // Ghost18 E6
        if (sub === 'net' && st.tremote) h += netHtml(st.tremote, t);
        if (['safe2', 'fantasy', 'help'].includes(sub) && window.NexusNsfw4) h += window.NexusNsfw4.html(sub, render);   // 6.7
        if (sub === 'care' && window.NexusNsfw5) h += window.NexusNsfw5.html(sub, render);   // 7.3
        if (sub === 'safety' && window.NexusNsfw6) h += window.NexusNsfw6.html(sub, render);   // 8.2
        if (sub === 'lab' && has('toys') && t && window.NexusNsfw7) h += window.NexusNsfw7.html(t, render);   // 8.2 Spielzeug-Labor
        if (sub === 'edit' && has('toys') && t && window.NexusNsfw8) h += window.NexusNsfw8.html(t, render);   // 8.6 Toy- & Lust-Editor
        if (sub === 'crea' && has('toys') && t && window.NexusKreativ) h += window.NexusKreativ.html(t, render);   // 9.3 Kreativ-Werkzeuge
        if ((sub === 'couple' || sub === 'lib') && window.NexusAdult) { h += '<div class="nw ns-wide" id="nxAdultBox"></div>'; setTimeout(() => window.NexusAdult.render(document.getElementById('nxAdultBox'), sub), 0); }   // 7.3.2
        if (sub === 'main') {
        // Avatar-Paare
        h += sec('\uE06E SFW ↔ NSFW-Avatar', '<div class="ns-pairs">' + (c.pairs || []).map((p, i) => '<button type="button" class="btn ' + (st.current_avatar === p.nsfw ? 'btn-gold' : '') + '" data-ns="avatar" data-i="' + i + '">'
            + (st.current_avatar === p.nsfw ? '18+ ' : '\uE06E ') + esc(p.name || 'Avatar ' + (i + 1)) + '</button>').join('') + '</div>'
            + '<details class="ns-edit" open><summary class="small">Paare bearbeiten</summary><textarea id="nsPairs" rows="4" placeholder="Name | avtr_… (SFW) | avtr_… (NSFW)  – eine Zeile pro Paar">' + esc((c.pairs || []).map(p => p.name + ' | ' + p.sfw + ' | ' + p.nsfw).join('\n')) + '</textarea>'
            + '<div class="nc-row"><span class="small">Sicherer Avatar (Panik)</span><input type="text" id="nsSafe" value="' + esc(c.safe_avatar) + '" placeholder="avtr_…" style="flex:1"></div><button type="button" class="btn btn-sm btn-gold" data-ns="save_av">\uE000 Speichern</button></details>');
        // Panik-Optionen
        h += sec('\uE01E Panik-Knopf', '<p class="muted small">Auch auf dem Handy und als Stream-Deck-Befehl. Was passiert:</p>' + chk('panic_avatar', c.panic_avatar, 'sicheren Avatar anziehen') + chk('panic_chat', c.panic_chat, 'Chatbox leeren & Module aus')
            + chk('panic_private', c.panic_private, 'Privat-Modus an (kein Discord-Status, keine Chatbox)') + chk('panic_toys', c.panic_toys, 'Spielzeug sofort stoppen')
            + '<div class="nc-row"><span class="small">\uE045 Wallpaper Engine</span><select data-nk="panic_we">' + [['off', 'nicht ändern'], ['profile', 'auf harmloses Profil wechseln'], ['pause', 'anhalten'], ['mute', 'nur Ton aus']].map(([v, l]) => '<option value="' + v + '"' + ((c.panic_we || 'off') === v ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></div>'
            + ((c.panic_we || 'off') === 'profile' ? '<div class="nc-row"><span class="small">Profil bei Panik</span><input type="text" data-nk="panic_we_profile" value="' + esc(c.panic_we_profile || '') + '" placeholder="z. B. Brav" maxlength="60"><span class="small">bei Entwarnung</span><input type="text" data-nk="panic_we_back" value="' + esc(c.panic_we_back || '') + '" placeholder="z. B. Normal" maxlength="60"></div>'
                + '<p class="muted small">Profile legst du in Wallpaper Engine an (Monitore einrichten → Profil speichern).</p>' : '')
            + ((c.panic_we || 'off') !== 'off' ? '<div class="nc-row"><span class="small">Pfad (optional)</span><input type="text" data-nk="panic_we_path" value="' + esc(c.panic_we_path || '') + '" placeholder="leer = automatisch über Steam finden" style="flex:1"></div>' : '')
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-ns="allclear">\uE01F Entwarnung</button><span class="muted small">Privat-Modus aus, Chatbox-Rotation frei, Wallpaper zurück</span></div>');
        // Grenzen-Karte
        h += sec('\uE100\uE101\uE103 Grenzen-Karte', '<div class="ns-bnd"><label><span class="small">\uE100 Ja</span><input type="text" id="nsYes" value="' + esc(c.yes) + '" maxlength="200"></label><label><span class="small">\uE101 Vielleicht</span><input type="text" id="nsMaybe" value="' + esc(c.maybe) + '" maxlength="200"></label>'
            + '<label><span class="small">\uE103 Nein</span><input type="text" id="nsNo" value="' + esc(c.no) + '" maxlength="200"></label></div><div class="nc-row"><button type="button" class="btn btn-sm" data-ns="save_bnd">\uE000 Speichern</button><button type="button" class="btn btn-sm btn-gold" data-ns="boundaries">\uE008 In die Chatbox</button></div>');
        // 18+-Instanz
        h += sec('18+-Instanz', '<p class="muted small">Neue Instanz in deiner aktuellen Welt + Einladung an dich.</p><div class="nc-row"><button type="button" class="btn btn-sm btn-gold" data-ns="inst_invite">\uE026 Invite-Instanz</button><button type="button" class="btn btn-sm" data-ns="inst_group"' + (c.group ? '' : ' disabled') + '>\uE029 18+-Gruppen-Instanz</button></div>'
            + '<div class="nc-row"><span class="small">18+-Gruppe</span><input type="text" id="nsGroup" value="' + esc(c.group) + '" placeholder="grp_… (mit Altersschranke)" style="flex:1"><button title="Speichern" aria-label="Speichern" type="button" class="btn btn-sm" data-ns="save_group">\uE000</button></div>');
        if (a.owner) h += '<div class="nc-card"><h4>\uE064 Admin</h4><p class="small">Schlüssel-Generator & Besitzer-Werkzeuge haben jetzt einen eigenen Menüpunkt.</p><button type="button" class="btn btn-sm" data-tab-go="admin">\uE064 Zum Admin</button></div>';
        }
        // Spielzeug
        if (sub === 'toys' && has('toys') && t && window.NexusToys2) h += window.NexusToys2.html(t, render);   // 8.3: Spielzeug-Reiter neu
        else if (sub === 'toys' && has('toys') && t) {
            const tc = t.cfg;
            h += sec('\uE05C Spielzeug (Intiface / Buttplug.io)', '<p class="small">' + (t.connected ? '\uE00C ' + esc(t.state) : '\uE105 ' + esc(t.state)) + (t.error ? ' <span class="bad">' + esc(t.error) + '</span>' : '') + '</p>'
                + '<div class="nc-row"><input type="text" id="nsUrl" value="' + esc(tc.url) + '" style="flex:1"><button type="button" class="btn btn-sm ' + (t.connected ? '' : 'btn-gold') + '" data-ns="' + (t.connected ? 'tdisc' : 'tconn') + '">' + (t.connected ? 'Trennen' : '\uE065 Verbinden') + '</button><button type="button" class="btn btn-sm" data-ns="tscan"' + (t.connected ? '' : ' disabled') + '>\uE004 Geräte suchen</button></div>'
                + (t.devices.length ? '<div class="ns-devs"><div class="ns-dev"><b>Alle</b><input type="range" min="0" max="100" value="' + Math.max(0, ...t.devices.map(d => d.level)) + '" data-dev="all"><span class="small">' + Math.max(0, ...t.devices.map(d => d.level)) + ' %</span></div>' + t.devices.map(d => '<div class="ns-dev"><b>' + esc(d.name) + '</b><input type="range" min="0" max="100" step="' + (d.step || 1) + '" value="' + d.level + '" data-dev="' + d.index + '"><span class="small">' + d.level + ' %</span></div>').join('') + '</div>' : t.connected ? '<p class="muted small">Keine Geräte – „Geräte suchen“ und das Spielzeug einschalten.</p>' : '<p class="muted small">Intiface Central starten und dort „Start Server“ drücken. Läuft Intiface auf dem <b>Handy</b>: dort Settings → Server → „Listen on all network interfaces“ an, Server neu starten, dann oben <code>ws://&lt;Handy-IP&gt;:12345</code> eintragen.</p>')
                + '<button type="button" class="btn ns-stop" data-ns="tstop">\uE036 Alles stoppen</button>'
                + '<div class="nc-row"><span class="small">Höchststärke</span><input type="range" min="5" max="100" value="' + tc.max + '" data-nk="max"><span class="small">' + tc.max + ' %</span><span class="small">Aus nach</span><input type="number" min="0" max="60" value="' + tc.idle_stop + '" data-nk="idle_stop" style="width:60px"><span class="small">s ohne Signal</span></div>'
                + '<h4 style="margin-top:12px">\uE013 Geräte verknüpfen</h4>' + chk('links_on', tc.links_on, '<b>Verknüpfungen aktiv</b> (Not-Aus und Panik schalten das wieder aus)')
                + '<p class="muted small">Pro Gerät eine oder mehrere Quellen: SPS-Plugs, SPS-Sockets, SPS-Touch-Zonen (OSC-Parameter im OGB-/VRCFury-Format), Konstant oder ein beliebiger Avatar-Parameter. Die stärkste Quelle zählt. OSC in VRChat muss an sein.</p>'
                + '<p class="small"><button type="button" class="btn btn-sm" data-od="1">\uE03C Avatar-Debugger öffnen</button> – zeigt, ob SPS-Werte ankommen und wie die Zonen heißen.</p>'
                + '<div class="tl-box">' + (window.NexusToyLinks ? window.NexusToyLinks.html(t) : '') + '</div>'
                + '<details class="ns-edit"><summary class="small">Einfacher OGB-Modus (alle Geräte gleich)</summary>' + chk('ogb', tc.ogb, 'OGB-/SPS-Parameter steuern alle Geräte (Nähe = Stärke)') + chk('ogb_self', tc.ogb_self, 'auch eigene Berührungen (Self)')
                + (t.ogb_params && t.ogb_params.length ? '<p class="muted small">Gefunden: ' + t.ogb_params.map(p => '<code>' + esc(p) + '</code>').join(' ') + '</p>' : '') + '</details>'
                + '<details class="ns-edit"><summary class="small">Eigene Regeln (beliebiger Parameter → Stärke)</summary>' + chk('auto', tc.auto, 'Regeln aktiv')
                + '<textarea id="nsRules" rows="3" placeholder="Parameter | Gerät (all oder Nummer) | min | max   – z. B. Tail_Wag | all | 0.1 | 0.8">' + esc((tc.rules || []).map(r => r.param + ' | ' + r.device + ' | ' + r.min + ' | ' + r.max).join('\n')) + '</textarea><button type="button" class="btn btn-sm" data-ns="save_rules">\uE000 Speichern</button></details>'
                + '<p class="small" style="margin-top:10px">\uE069 Muster, \uE062 Überraschung & \uE054 Statistik findest du unter <a href="#" data-nsub="fun">\uE06F Spielereien</a>.</p>', 'ns-toys ns-wide');
            if (window.NexusNsfw2) h += sec('\uE05E Geräte im Detail', window.NexusNsfw2.devicesHtml(t), 'ns-wide');
        }
        // Handy
        if (sub === 'phone' && has('remote') && r) {
            h += sec('\uE05B Handy-Fernbedienung', chk('remote_on', r.on, 'an (im Heimnetz über die IP dieses PCs)')
                + (r.on ? (r.running ? '<p class="small">Am Handy öffnen (gleiches WLAN):</p>' + r.urls.map(u => '<div class="nc-row"><code class="ns-url">' + esc(u) + '</code><button type="button" class="vx-copy" data-copy="' + esc(u) + '">⧉</button></div>').join('') : '<p class="small bad">\uE01E ' + esc(r.error || 'startet …') + '</p>') : '')
                + '<div class="nc-row"><span class="small">Port</span><input type="number" id="nsPort" value="' + r.port + '" min="1024" max="65535" style="width:90px"><button title="Speichern" aria-label="Speichern" type="button" class="btn btn-sm" data-ns="save_port">\uE000</button><button type="button" class="btn btn-sm" data-ns="new_token">\uE00D Neuer Schlüssel</button></div>'
                + '<p class="muted small">Panik, Privat-Modus, Avatar-Paare, Grenzen-Karte und Spielzeug-Regler. Der Schlüssel steht nur hinter dem # im Link und wird nie mitgeschickt – jede Anfrage ist signiert. Link nicht teilen; alte Links (vor 9.4) gehen nicht mehr. Windows fragt beim ersten Start evtl. nach der Firewall (privates Netz erlauben).</p>');
        }
        box.innerHTML = h + '</div>';
        syncRanges(box);   // 9.3: Zahl neben jedem Regler = tatsächliche Reglerstellung (Regler rasten auf ihr Raster)
        if (UI.subnavRefresh) UI.subnavRefresh();   // 9.3: Unterpunkte links mitziehen
    }
    const fmtDur = s => s >= 3600 ? Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min' : s >= 60 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : s + ' s';
    // 8.2: Muster-Vorschau als kleine Kurve im Knopf (einmal laden, bei neuen eigenen Mustern nachladen)
    let patPrev = null, patPrevBusy = false;
    const spark = id => { const v = patPrev && patPrev[id]; if (!v || !v.length) return ''; return ' <svg class="ns-spark" width="54" height="14" viewBox="0 0 54 14" aria-hidden="true" style="vertical-align:middle;opacity:.8"><polyline fill="none" stroke="currentColor" stroke-width="1.4" points="' + v.map((y, i) => (i * 54 / (v.length - 1)).toFixed(1) + ',' + (13 - y * 12 / 100).toFixed(1)).join(' ') + '"/></svg>'; };
    function loadPrev(pats) {
        if (patPrevBusy || (patPrev && pats.every(x => patPrev[x.id]))) return;
        patPrevBusy = true;
        api('toys_pattern_preview').then(r => { patPrev = r.previews || {}; document.querySelectorAll('[data-pat]').forEach(b => { if (!b.querySelector('svg')) b.insertAdjacentHTML('beforeend', spark(b.dataset.pat)); }); }).catch(() => {}).finally(() => { patPrevBusy = false; });
    }
    function funHtml(t, toysOk) {
        let h = '';
        const ready = toysOk && t && t.connected && t.devices.length;
        if (toysOk && t) {
            const p = t.pattern;
            loadPrev(t.patterns || []);
            h += sec('\uE069 Muster', (ready ? '' : '<p class="muted small">Erst unter \uE05C Spielzeug mit Intiface verbinden und ein Gerät finden.</p>')
                + '<div class="ns-pats">' + (t.patterns || []).map(x => '<button type="button" class="btn btn-sm' + (p && p.id === x.id && !p.name.includes('\uE062') ? ' btn-gold' : '') + '" data-pat="' + x.id + '"' + (ready ? '' : ' disabled') + '>' + esc(x.name) + spark(x.id) + '</button>').join('') + '</div>'
                + (p ? '<div class="ns-patrun"><b>' + esc(p.name) + '</b> <span class="small">' + (p.left ? 'noch ' + fmtDur(p.left) : 'endlos') + '</span><div class="ns-bar"><i style="width:' + p.level + '%"></i></div><button type="button" class="btn btn-sm" data-ns="pat_stop">\uE035 Muster aus</button></div>' : '')
                + '<div class="ns-patcfg"><label><span class="small">Tempo <b>' + pc.speed + '×</b></span><input type="range" min="0.25" max="3" step="0.25" value="' + pc.speed + '" data-pc="speed"></label>'
                + '<label><span class="small">Stärke <b>' + pc.strength + ' %</b></span><input type="range" min="5" max="100" step="5" value="' + pc.strength + '" data-pc="strength"></label>'
                + '<label><span class="small">Dauer</span><select data-pc="secs">' + [[0, 'endlos'], [30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [600, '10 min'], [1200, '20 min']].map(([v, n]) => '<option value="' + v + '"' + (+pc.secs === v ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>'
                + '<label><span class="small">Gerät</span><select data-pc="device"><option value="all">alle</option>' + (t.devices || []).map(d => '<option value="' + d.index + '"' + (String(pc.device) === String(d.index) ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('') + '</select></label></div>'
                + '<p class="muted small">Läuft im Hintergrund weiter, auch wenn du die Seite wechselst. Panik und \uE036 stoppen sofort. Verknüpfungen laufen parallel – die stärkere Quelle zählt.</p>');
            h += sec('\uE062 Überraschung', '<p class="muted small">Zufälliges Muster, Tempo und Stärke für 20–60 Sekunden – was kommt, verrät die App nicht.</p><button type="button" class="btn btn-gold" data-ns="surprise"' + (ready ? '' : ' disabled') + '>\uE062 Überrasch mich!</button><p class="muted small">Geht auch über die \uE05B Handy-Fernbedienung.</p>');
            const s = t.stats || {};
            h += sec('\uE054 Sitzung', '<div class="ns-stats"><div><b>' + fmtDur(s.active || 0) + '</b><span class="small">aktiv</span></div><div><b>' + (s.peak || 0) + ' %</b><span class="small">Spitze</span></div><div><b>' + (s.patterns || 0) + '</b><span class="small">Muster</span></div></div>'
                + '<p class="muted small">seit ' + esc(new Date(s.since || Date.now()).toLocaleTimeString(window.nxLoc ? nxLoc() : 'de-DE', { hour: '2-digit', minute: '2-digit' })) + ' · nur auf diesem PC, wird nicht gespeichert</p><button type="button" class="btn btn-sm" data-ns="stats_reset">\uE00D Zurücksetzen</button>');
        }
        h += sec('\uE03F Stimmung', '<p class="muted small">Ein Klick → Chatbox.</p><div class="ns-moods">' + MOODS.map((m, i) => '<button type="button" class="btn btn-sm" data-mood="' + i + '">' + esc(m) + '</button>').join('') + '</div>'
            + '<div class="nc-row"><input type="text" id="nsMood" maxlength="144" placeholder="eigener Text …" style="flex:1"><button title="Senden" aria-label="Senden" type="button" class="btn btn-sm" data-ns="mood_own">\uE008</button></div>');
        h += sec('\uE03A Consent-Check', '<p class="muted small">Fragt in der Chatbox nach: „Alles okay für dich? \uE100 weiter · \uE101 langsamer · \uE103 stopp“. Auch auf dem Handy.</p><div class="nc-row"><button type="button" class="btn btn-gold" data-ns="consent">\uE03A Nachfragen</button><button type="button" class="btn btn-sm" data-ns="boundaries">\uE100\uE101\uE103 Grenzen-Karte</button></div>');
        h += sec('\uE070 Wahrheit oder Pflicht', '<div class="nc-row"><button type="button" class="btn btn-sm" data-tod="t">\uE03F Wahrheit</button><button type="button" class="btn btn-sm" data-tod="d">\uE066 Pflicht</button></div>'
            + (tod ? '<p class="ns-card-big">' + esc(tod) + '</p><div class="nc-row"><button type="button" class="btn btn-sm btn-gold" data-ns="tod_send">\uE008 In die Chatbox</button></div>' : '<p class="muted small">Zieh eine Karte – sie wird erst auf Klick in die Chatbox geschickt.</p>'));
        h += sec('\uE06F Flirt-Würfel', '<button type="button" class="btn btn-sm" data-ns="dice">\uE06F Würfeln</button>' + (dice ? '<p class="ns-card-big">' + esc(dice) + '</p><button type="button" class="btn btn-sm btn-gold" data-ns="dice_send">\uE008 In die Chatbox</button>' : '<p class="muted small">Würfelt eine Aktion und eine Stelle.</p>'));
        h += sec('\uE02B Countdown', '<p class="muted small">Zählt in der Chatbox runter.</p><div class="nc-row">' + [3, 5, 10].map(n => '<button type="button" class="btn btn-sm" data-cd="' + n + '">' + n + '</button>').join('') + '<input type="text" id="nsCdEnd" maxlength="40" value="' + esc(ls('cdend', 'Los! 💋')) + '" style="flex:1"></div>');
        return h;
    }
    const ago = ms => { const s = Math.round((Date.now() - ms) / 1000); return s < 60 ? 'vor ' + s + ' s' : 'vor ' + Math.round(s / 60) + ' min'; };
    /** Ghost18 E6: signierte Fernsteuerung von der GhostNode-Webseite (Freigaben legt die Webseite an – hier nur Empfang und eigene Grenzen) */
    function g18rHtml(x) {
        const c = x.cfg, a = x.active;
        const num = (k, v, min, max, label) => '<label class="nc-row small">' + esc(T(label)) + ' <input type="number" min="' + min + '" max="' + max + '" value="' + v + '" data-g18r="' + k + '" style="width:84px"></label>';
        const live = { bereit: '\uE00C ' + T('verbunden'), verbinde: '… ' + T('verbinde'), getrennt: '\uE01E ' + T('getrennt'), aus: '○ ' + T('aus') }[x.live] || x.live;
        return sec('\uE026 ' + esc(T('Ghost18-Fernsteuerung (Webseite)')), (x.red ? '<p class="small bad" role="status">\uE024 ' + esc(T('Safeword aktiv – gesperrt bis Grün.')) + ' <button type="button" class="btn btn-sm" data-ns="g18r_green">\uE100 ' + esc(T('Grün')) + '</button></p>' : '')
            + chk('g18r_recv_on', c.recv_on, '<b>' + esc(T('Signierte Befehle von der Webseite empfangen')) + '</b>')
            + ' <button type="button" class="btn btn-sm ns-stop" data-ns="g18r_safe">\uE024 ' + esc(T('Safeword')) + '</button> <button type="button" class="btn btn-sm ns-stop" data-ns="g18r_stop">\uE036 ' + esc(T('Stopp')) + '</button>'
            + (x.why ? '<p class="small bad">\uE01E ' + esc(T(x.why)) + '</p>' : '')
            + '<div class="nc-row">' + num('rmax', c.rmax, 0, 100, 'Höchststärke von außen (%)') + num('max_sec', c.max_sec, 10, 600, 'Muster höchstens (s)') + num('limit_min', c.limit_min, 0, 480, 'Zeitlimit (min, 0 = ohne)') + '</div>'
            + '<p class="small">' + esc(T('Live-Dienst')) + ': ' + esc(live) + (x.grant_err ? ' · <span class="bad">\uE01E ' + esc(x.grant_err) + '</span>' : '') + ' <button type="button" class="btn btn-sm" data-ns="g18r_refresh">↻ ' + esc(T('Freigaben neu laden')) + '</button></p>'
            + (x.grants.length ? '<ul class="ns-log">' + x.grants.map(g => '<li><b>' + esc(g.name || g.id) + '</b> <span class="small muted">max. ' + g.cap + ' % · ' + esc(T('Schlüssel')) + ' ' + esc(g.kid) + (g.expires ? ' · ' + esc(T('bis')) + ' ' + esc(new Date(g.expires).toLocaleString(window.nxLoc ? nxLoc() : 'de-DE')) : '') + '</span></li>').join('') + '</ul>'
                : '<p class="muted small">' + esc(T('Keine aktiven Freigaben – sie entstehen auf der Webseite (Ghost18 → Fernsteuerung).')) + '</p>')
            + (a ? '<div class="ns-patrun"><b>\uE05C ' + esc(a.name) + '</b> <span class="small">' + esc(T('steuert gerade')) + '</span><div class="ns-bar"><i style="width:' + a.lv + '%"></i></div><button type="button" class="btn btn-sm ns-stop" data-ns="g18r_stop">\uE036 ' + esc(T('Beenden')) + '</button></div>' : '')
            + (x.log.length ? '<details class="ns-edit"><summary class="small">' + esc(T('Verlauf')) + (x.rejected ? ' · ' + x.rejected + ' ' + esc(T('verworfen')) : '') + '</summary><ul class="ns-log">' + x.log.map(l => '<li><span class="muted">' + esc(new Date(l.at).toLocaleTimeString(window.nxLoc ? nxLoc() : 'de-DE')) + '</span> ' + esc(l.t) + '</li>').join('') + '</ul></details>' : '')
            + '<p class="muted small">' + esc(T('Nur Befehle mit gültiger Signatur der freigegebenen Person, höchstens 10 s alt und nur einmal. Stärke nie über deinen Grenzen; ohne Lebenszeichen nach 5 s aus. Stopp, Safeword und Panik gehen immer vor.')) + '</p>');
    }
    function netHtml(x, t) {
        const c = x.cfg, L = x.listen, a = x.active, k = x.ctrl, ack = k.ack;
        const dot = (o, label) => '<span class="small ' + (o.ok ? 'ok' : o.err ? 'bad' : 'muted') + '">' + (o.ok ? '\uE00C ' : o.err ? '\uE01E ' : '○ ') + label + (o.err ? ' – ' + esc(o.err) : '') + '</span>';
        let h = sec('\uE041 Mich steuern lassen', chk('tr_recv_on', c.recv_on, '<b>Fernsteuerung empfangen</b>')
            + ' <button type="button" class="btn btn-sm ns-stop" data-ns="tr_safe" title="Sofort alles aus, Empfang aus">\uE024 Safeword</button>'
            + '<div class="nc-row"><span class="small">\uE02B Zeitlimit (min, 0 = ohne)</span><input type="number" min="0" max="480" value="' + (c.limit_min || 0) + '" data-tr="limit_min" style="width:80px"></div>'
            + (c.recv_on ? '<p class="nc-row">' + dot(L.lan, 'Heimnetz') + dot(L.web, 'Internet (GhostNode)') + '</p>' : '')
            + '<div class="nc-row"><span class="small">Deine User-ID</span><code class="ns-url">' + esc(x.my_uid || '–') + '</code>' + (x.my_uid ? '<button type="button" class="vx-copy" data-copy="' + esc(x.my_uid) + '">⧉</button>' : '') + '</div>'
            + '<p class="muted small">Die gibst du deinem Partner – sonst muss niemand etwas eintragen. Verbindung im selben WLAN direkt, sonst automatisch über deine GhostNode-Seite.</p>'
            + '<label class="small">\uE01F Wer darf dich steuern? (eine Zeile: <code>usr_… | Name</code>)</label><textarea id="trAllow" rows="3" placeholder="usr_xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx | Name">' + esc(c.allow.map(z => z.uid + (z.name ? ' | ' + z.name : '')).join('\n')) + '</textarea>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-ns="tr_allow">\uE000 Speichern</button><span class="small">Höchststärke von außen</span><input type="range" min="5" max="100" step="5" value="' + c.max + '" data-tr="max"><span class="small">' + c.max + ' %</span></div>'
            + (a ? '<div class="ns-patrun"><b>\uE05C ' + esc(a.name) + '</b> <span class="small">steuert gerade (' + (a.via === 'lan' ? '\uE03E Heimnetz' : '\uE03D Internet') + ', ' + ago(a.at) + ')</span><div class="ns-bar"><i style="width:' + x.remote_lv + '%"></i></div><button type="button" class="btn btn-sm ns-stop" data-ns="tr_kick">\uE025 Beenden</button></div>' : '')
            // 9.4: Schlüssel je Partner (über den E2E-Chat oder die Heimnetz-Kopplung)
            + ((x.keys || []).length ? '<ul class="ns-log">' + x.keys.map(z => '<li><b>' + esc(z.name || z.uid) + '</b> <span class="small ' + (z.state === 'none' || z.state === 'pending' ? 'bad' : 'ok') + '">' + ({ sent: '\uE028 Schlüssel übergeben (Chat)', lan: '\uE028 im Heimnetz gekoppelt', pending: '\uE02B Schlüssel noch nicht übergeben', none: '○ noch kein Schlüssel' }[z.state] || '') + (z.err ? ' – ' + esc(z.err) : '') + '</span></li>').join('') + '</ul>' + (x.keys.some(z => z.state === 'pending' || z.state === 'none') ? '<button type="button" class="btn btn-sm" data-ns="tr_keys">\uE028 Schlüssel jetzt senden</button>' : '') : '')
            + (c.recv_on && c.lan ? '<div class="nc-row">' + (x.lan_code ? '<span class="small">Heimnetz-Code für deinen Partner:</span><code class="ns-url">' + esc(x.lan_code.code) + '</code><span class="small muted">noch ' + Math.ceil(x.lan_code.left / 60) + ' min</span>' : '<button type="button" class="btn btn-sm" data-ns="tr_lan_code">\uE03E Heimnetz-Kopplungscode anzeigen</button>') + '</div>' : '')
            + (x.log.length ? '<details class="ns-edit"' + (a ? ' open' : '') + '><summary class="small">Verlauf</summary><ul class="ns-log">' + x.log.map(l => '<li><span class="muted">' + esc(new Date(l.t * 1000).toLocaleTimeString(window.nxLoc ? nxLoc() : 'de-DE')) + '</span> <b>' + esc(l.who) + '</b> ' + esc(l.txt) + '</li>').join('') + '</ul></details>' : '')
            + '<p class="muted small">Geprüft wird: Freigabeliste, Verified 18+ der Person und die Signatur mit eurem gemeinsamen Schlüssel (kommt automatisch über den verschlüsselten Nexus-Chat oder per Heimnetz-Code). Befehle gelten 60 s und nur einmal; ohne Signal geht der Regler nach 15 s auf 0. \uE01E Panik schaltet den Empfang aus.</p>');
        const via = k.via === 'lan' ? '\uE03E Heimnetz' : k.via === 'web' ? '\uE03D Internet' : '';
        h += sec('\uE05C Partner steuern', '<div class="nc-row"><span class="small">User-ID des Partners</span><input type="text" id="trUid" value="' + esc(c.t_uid) + '" placeholder="usr_… oder Profil-Link" style="flex:1">' + (x.my_uid ? '<button type="button" class="btn btn-sm" data-ns="tr_self" title="Eigene ID zum Testen">\uE06B Ich</button>' : '') + '<button type="button" class="btn btn-sm btn-gold" data-ns="tr_ping">\uE057 Verbinden</button></div>'
            + (ack || k.err ? '<p class="small ' + (k.err || (ack && !ack.ok) ? 'bad' : 'ok') + '">' + (k.err ? '\uE01E ' + esc(k.err) : (ack.ok ? '\uE00C ' : '\uE01E ') + esc(ack.msg) + ' <span class="muted">' + ago(ack.at) + (via ? ' · ' + via : '') + '</span>') + '</p>' : '<p class="muted small">Dein Partner muss bei sich „Fernsteuerung empfangen“ anhaben und dich auf seiner Liste haben. \uE06B Zum Testen deine eigene ID eintragen (links „Fernsteuerung empfangen“ an) – dann steuerst du dein eigenes Spielzeug.</p>')
            + (x.t_key === 'none' ? '<p class="small bad">\uE028 Noch kein Schlüssel von dieser Person – sie muss dich auf ihre Freigabeliste setzen (beide ab VRC Nexus 9.4, Nexus-Chat einmal geöffnet). Im selben WLAN geht auch der Heimnetz-Code von ihrem PC:</p><div class="nc-row"><input type="text" id="trLanCode" placeholder="abcd-2345" maxlength="9" style="width:120px" aria-label="Heimnetz-Code"><button type="button" class="btn btn-sm" data-ns="tr_lan_pair">\uE03E Koppeln</button></div>' : x.t_key ? '<p class="small ok">\uE028 ' + (x.t_key === 'lan' ? 'im Heimnetz gekoppelt' : x.t_key === 'self' ? 'Selbsttest' : 'Schlüssel vorhanden') + '</p>' : '')
            + '<div class="ns-dev"><b>Stärke</b><input type="range" min="0" max="100" value="' + k.lv + '" data-trlv="1"><span class="small">' + k.lv + ' %</span></div>'
            + '<div class="ns-pats">' + ((t && t.patterns) || []).map(p => '<button type="button" class="btn btn-sm" data-trpat="' + p.id + '">' + esc(p.name) + '</button>').join('') + '</div>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-ns="tr_surprise">\uE062 Überraschung</button><button type="button" class="btn ns-stop" data-ns="tr_stop">\uE036 Stopp beim Partner</button></div>'
            + '<p class="muted small">Muster laufen beim Partner höchstens 5 min und nie stärker als seine Höchststärke.</p>');
        return h;
    }
    const trSend = (c, extra) => api('tremote_send', Object.assign({ c }, extra || {})).then(d => { st.tremote = d; if (c !== 'set') toast(d.msg); render(); }).catch(x => { toast(x.message, true); refreshAccess(); });
    const trCfg = data => api('tremote_cfg', data).then(d => { st.tremote = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));
    const chat = (text, sound) => api('nsfw_chat', { text, sound: sound === false ? '0' : '1' }).then(d => toast(d.msg)).catch(x => toast(x.message, true));
    let cdRun = false;
    async function countdown(n) {
        if (cdRun) return; cdRun = true;
        const end = $v('#nsCdEnd') || 'Los!'; lsSet('cdend', end);
        try { for (let i = n; i > 0; i--) { await api('nsfw_chat', { text: '\uE02B ' + i + ' …', sound: '0' }); await new Promise(r => setTimeout(r, 1600)); } await api('nsfw_chat', { text: end }); toast('\uE02B Countdown fertig.'); }
        catch (x) { toast(x.message, true); } finally { cdRun = false; }
    }
    const patStart = (id, extra) => toysDo('toys_pattern', Object.assign({ id, speed: pc.speed, strength: pc.strength, seconds: pc.secs, device: pc.device }, extra || {}));
    const save = data => api('nsfw_cfg', data).then(d => { st = Object.assign(st, d); toast(d.msg); render(); }).catch(x => toast(x.message, true));
    const toysDo = (act, data) => api(act, data).then(d => { if (st) st.toys = d; if (d.msg) toast(d.msg); render(); }).catch(x => toast(x.message, true));
    async function onClick(e) {
        if (window.NexusToys2 && window.NexusToys2.onClick(e, toysDo, render)) return;   // 8.3
        if (window.NexusToyLinks && window.NexusToyLinks.onClick(e, render)) return;
        if (window.NexusNsfw2 && window.NexusNsfw2.onClick(e, toysDo, render)) return;
        if (window.NexusNsfw4 && window.NexusNsfw4.onClick(e, render)) return;   // 6.7
        if (window.NexusNsfw5 && window.NexusNsfw5.onClick(e, render)) return;   // 7.3
        if (window.NexusNsfw6 && window.NexusNsfw6.onClick(e, render)) return;   // 8.2
        if (window.NexusNsfw7 && window.NexusNsfw7.onClick(e, render)) return;   // 8.2 Spielzeug-Labor
        if (window.NexusNsfw8 && window.NexusNsfw8.onClick(e, render)) return;   // 8.6
        if (window.NexusKreativ && window.NexusKreativ.onClick(e, render)) return;   // 9.3
        if (window.NexusNsfw94 && window.NexusNsfw94.onClick(e, render)) return;   // 9.4 18+-Zentrale
        const g = e.target.closest('[data-tab-go]'); if (g) return UI.tab(g.dataset.tabGo);
        if (e.target.closest('[data-od]')) { UI.tab('client'); setTimeout(() => { const c = document.querySelector('#ncSub [data-sub="debug"]'); if (c) c.click(); }, 400); return; }
        const sb = e.target.closest('[data-nsub]'); if (sb) { e.preventDefault(); sub = sb.dataset.nsub; lsSet('sub', sub); return render(); }
        const pb = e.target.closest('[data-pat]'); if (pb) return patStart(pb.dataset.pat);
        const mb = e.target.closest('[data-mood]'); if (mb) return chat(MOODS[+mb.dataset.mood]);
        const tb = e.target.closest('[data-tod]'); if (tb) { tod = (tb.dataset.tod === 't' ? '\uE03F Wahrheit: ' : '\uE066 Pflicht: ') + pick(tb.dataset.tod === 't' ? TRUTH : DARE); return render(); }
        const cb = e.target.closest('[data-cd]'); if (cb) return countdown(+cb.dataset.cd);
        const tp = e.target.closest('[data-trpat]'); if (tp) return trSend('pattern', { id: tp.dataset.trpat, speed: pc.speed, strength: pc.strength, seconds: 300 });
        const b = e.target.closest('[data-ns]');
        if (!b) return;
        const a = b.dataset.ns;
        if (a === 'reload') { accErr = ''; box.innerHTML = '<div class="vx-loading">…</div>'; return refreshAccess().then(render); }
        if (b.dataset.tabGo) return UI.tab(b.dataset.tabGo);
        const simple = { panic: 'nsfw_panic_full', allclear: 'nsfw_allclear', private: 'nsfw_private', boundaries: 'nsfw_boundaries' };
        if (simple[a]) return api(simple[a]).then(d => { toast(d.msg); if (d.nsfw_off) offUi(); else refreshAccess(); }).catch(x => toast(x.message, true));
        if (a === 'avatar') return api('nsfw_avatar', { i: b.dataset.i }).then(d => { toast(d.msg); refreshAccess(); }).catch(x => toast(x.message, true));
        if (a === 'tr_allow') return trCfg({ allow: $v('#trAllow') });
        if (/^g18r_(stop|safe|green|refresh)$/.test(a)) return api(a === 'g18r_safe' ? 'g18r_safeword' : a).then(d => { st.g18r = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));   // Ghost18 E6
        if (a === 'tr_safe') return api('tremote_safeword').then(d => { st.tremote = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));
        if (a === 'tr_keys') return api('tremote_keys_sync').then(d => { st.tremote = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));
        if (a === 'tr_lan_code') return api('tremote_lan_code').then(d => { st.tremote = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));
        if (a === 'tr_lan_pair') return api('tremote_cfg', { t_uid: $v('#trUid') }).then(() => api('tremote_lan_pair', { code: $v('#trLanCode') })).then(d => { st.tremote = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));
        if (a === 'tr_kick') return api('tremote_kick').then(d => { st.tremote = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));
        if (a === 'tr_ping') return api('tremote_cfg', { t_uid: $v('#trUid') }).then(() => trSend('ping')).catch(x => toast(x.message, true));
        if (a === 'tr_self') { const i = box.querySelector('#trUid'); if (i && st.tremote) i.value = st.tremote.my_uid; return; }
        if (a === 'tr_surprise') return trSend('surprise');
        if (a === 'tr_stop') return trSend('stop');
        if (a === 'pat_stop') return toysDo('toys_pattern_stop');
        if (a === 'surprise') return toysDo('toys_surprise');
        if (a === 'stats_reset') return toysDo('toys_stats_reset');
        if (a === 'consent') return api('nsfw_consent').then(d => toast(d.msg)).catch(x => toast(x.message, true));
        if (a === 'mood_own') { const v = $v('#nsMood').trim(); if (v) chat(v); return; }
        if (a === 'tod_send' && tod) return chat(tod);
        if (a === 'dice') { dice = '\uE06F ' + pick(D_ACT) + ' · ' + pick(D_SPOT); return render(); }
        if (a === 'dice_send' && dice) return chat(dice);
        if (a === 'save_av') {
            const pairs = $v('#nsPairs').split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p.length >= 3).map(p => ({ name: p[0], sfw: p[1], nsfw: p[2] }));
            return save({ pairs: JSON.stringify(pairs), safe_avatar: $v('#nsSafe') });
        }
        if (a === 'save_bnd') return save({ yes: $v('#nsYes'), maybe: $v('#nsMaybe'), no: $v('#nsNo') });
        if (a === 'save_group') return save({ group: $v('#nsGroup') });
        if (a === 'inst_invite' || a === 'inst_group') return api('nsfw_instance', { kind: a === 'inst_group' ? 'group' : 'invite' }).then(d => toast(d.msg)).catch(x => toast(x.message, true));
        if (a === 'tconn') return api('toys_cfg', { url: $v('#nsUrl') }).then(() => toysDo('toys_connect')).catch(x => toast(x.message, true));
        if (a === 'tdisc') return toysDo('toys_disconnect');
        if (a === 'tscan') { toysDo('toys_scan'); setTimeout(refreshAccess, 4000); setTimeout(refreshAccess, 11000); return; }
        if (a === 'tstop') return toysDo('toys_stop');
        if (a === 'save_rules') {
            const rules = $v('#nsRules').split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]).map(p => ({ param: p[0], device: p[1] || 'all', min: p[2] || 0, max: p[3] || 1 }));
            return toysDo('toys_cfg', { rules: JSON.stringify(rules) });
        }
        if (a === 'save_port') return api('remote_cfg', { port: $v('#nsPort') }).then(d => { st.remote = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));
        if (a === 'new_token') { if (!(await UI.confirmAsk('Neuen Schlüssel erzeugen? Alte Handy-Links gehen dann nicht mehr.'))) return; return api('remote_cfg', { new_token: '1' }).then(d => { st.remote = d; render(); }); }
        if (a === 'keypair') { if (!(await UI.confirmAsk('Schlüsselpaar erzeugen? Den öffentlichen Schlüssel danach an Claude geben, damit er in die App eingebaut wird.'))) return; return api('nsfw_admin_keypair').then(d => { st = d; toast(d.msg); render(); }).catch(x => toast(x.message, true)); }
        if (a === 'revoke') return api('nsfw_admin_revoke', { id: b.dataset.id, on: b.dataset.on }).then(d => { st.issued = d.items; render(); }).catch(x => toast(x.message, true));
    }
    const $v = s => { const el = box.querySelector(s); return el ? el.value : ''; };
    function onChange(e) {
        if (window.NexusToys2 && window.NexusToys2.onChange(e, toysDo, render)) return;   // 8.3
        if (window.NexusToyLinks && window.NexusToyLinks.onChange(e, render)) return;
        if (window.NexusNsfw2 && window.NexusNsfw2.onChange(e, toysDo)) return;
        if (window.NexusNsfw7 && window.NexusNsfw7.onChange(e, render)) return;   // 8.2 Spielzeug-Labor
        if (window.NexusNsfw8 && window.NexusNsfw8.onChange(e, render)) return;   // 8.6
        if (window.NexusKreativ && window.NexusKreativ.onChange(e, render)) return;   // 9.3
        if (window.NexusNsfw94 && window.NexusNsfw94.onChange(e, render)) return;   // 9.4
        const tm = e.target.closest('[data-tr]'); if (tm) return trCfg({ [tm.dataset.tr]: tm.value });
        const gm = e.target.closest('[data-g18r]'); if (gm) return api('g18r_cfg', { [gm.dataset.g18r]: gm.value }).then(d => { st.g18r = d; toast(d.msg); render(); }).catch(x => toast(x.message, true));   // Ghost18 E6
        const pe = e.target.closest('[data-pc]');
        if (pe) {
            pc[pe.dataset.pc] = pe.dataset.pc === 'device' ? pe.value : Number(pe.value); lsSet('pat', pc);
            const p = st && st.toys && st.toys.pattern;
            if (p && !p.name.includes('\uE062') && pe.dataset.pc !== 'secs') patStart(p.id, { seconds: p.left || 0 }); else render();
            return;
        }
        const el = e.target.closest('[data-nk]');
        if (!el) return;
        const k = el.dataset.nk, v = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value;
        if (/^panic_/.test(k)) return save({ [k]: v });
        if (k === 'tr_recv_on') return trCfg({ recv_on: v });
        if (k === 'g18r_recv_on') return api('g18r_cfg', { recv_on: v }).then(d => { st.g18r = d; toast(d.msg); render(); }).catch(x => { toast(x.message, true); el.checked = false; });   // Ghost18 E6
        if (k === 'remote_on') return api('remote_cfg', { on: v }).then(d => { st.remote = d; toast(d.msg); setTimeout(() => refreshAccess(), 600); render(); }).catch(x => toast(x.message, true));
        return toysDo('toys_cfg', { [k]: v });
    }
    let slideT = null, trT = null;
    function onInput(e) {
        if (window.NexusToys2 && window.NexusToys2.onInput(e)) return;   // 8.3
        if (window.NexusToyLinks && window.NexusToyLinks.onInput(e)) return;
        if (window.NexusNsfw2 && window.NexusNsfw2.onInput(e, toysDo)) return;
        if (window.NexusNsfw4 && window.NexusNsfw4.onInput(e)) return;   // 6.7
        if (window.NexusNsfw5 && window.NexusNsfw5.onInput(e)) return;   // 7.3
        if (window.NexusKreativ && window.NexusKreativ.onInput(e)) return;   // 9.3
        if (window.NexusNsfw94 && window.NexusNsfw94.onInput(e)) return;   // 9.4
        if (window.NexusNsfw8 && window.NexusNsfw8.onInput && window.NexusNsfw8.onInput(e)) return;   // 9.3 Takt
        const tl = e.target.closest('input[type=range][data-trlv]');
        if (tl) { const s = tl.parentNode.querySelector('span'); if (s) s.textContent = tl.value + ' %'; clearTimeout(trT); trT = setTimeout(() => trSend('set', { lv: tl.value / 100 }), 350); return; }
        const tr = e.target.closest('input[type=range][data-tr]'); if (tr) { const s = tr.nextElementSibling; if (s) s.textContent = tr.value + ' %'; return; }
        const pe = e.target.closest('input[type=range][data-pc]');
        if (pe) { const b = pe.parentNode.querySelector('b'); if (b) b.textContent = pe.dataset.pc === 'speed' ? pe.value + '×' : pe.value + ' %'; return; }
        const r = e.target.closest('input[type=range][data-dev]');
        if (!r) return;
        const s = r.parentNode.querySelector('span'); if (s) s.textContent = Math.round(+r.value) + ' %';   // 9.3: gerasteter Wert, ohne Nachkommastellen
        clearTimeout(slideT);
        slideT = setTimeout(() => api('toys_set', { device: r.dataset.dev, level: r.value / 100 }).catch(x => toast(x.message, true)), 60);
    }
    /** 9.3: Regler rasten auf ihr Raster ein (step) – gespeicherte Werte dazwischen zeigten sonst eine andere Zahl als die Reglerstellung */
    function syncRanges(root) {
        root.querySelectorAll('input[type=range]').forEach(r => {
            if (r.classList.contains('lo') || r.classList.contains('hi')) return;   // Doppelregler pflegen ihre Anzeige selbst
            const lab = r.nextElementSibling && /^(B|SPAN)$/.test(r.nextElementSibling.tagName) ? r.nextElementSibling : null;
            if (!lab || !/^\s*-?[\d.,]+\s*(%|×|ms|s)?\s*$/.test(lab.textContent)) return;   // nur reine Zahlen-Anzeigen anfassen
            const unit = (lab.textContent.match(/(%|×|ms|s)\s*$/) || ['', ''])[1], v = +r.value;
            lab.textContent = (unit === '%' ? Math.round(v) : v) + (unit ? (unit === '×' ? '×' : ' ' + unit) : '');
        });
    }
    function open() {
        box = document.getElementById('nsfwBox');
        if (!box) return;
        if (!box.dataset.bound) { box.dataset.bound = '1'; box.addEventListener('click', onClick); box.addEventListener('change', onChange); box.addEventListener('input', onInput); box.addEventListener('submit', onSubmit);
            box.addEventListener('pointerdown', e => { if (e.target.matches('input[type=range]')) { busy = true; busyAt = Date.now(); } });
            const unbusy = () => { if (busy) { busy = false; setTimeout(render, 300); } };
            document.addEventListener('pointerup', unbusy); document.addEventListener('pointercancel', unbusy); window.addEventListener('blur', unbusy); }
        refreshAccess().then(render);
        clearInterval(tPoll); tPoll = setInterval(() => { if (box && !box.closest('[hidden]') && !document.hidden) refreshAccess(); }, 3000);
    }
    function onSubmit() { /* Schlüssel werden im 👑 Admin-Bereich erzeugt */ }
    if (window.NexusToyLinks) window.NexusToyLinks.bind(d => { if (st) st.toys = d; });
    window.NexusNsfw = { open, refresh: refreshAccess, offUi };
    setTimeout(refreshAccess, 1500);
})();

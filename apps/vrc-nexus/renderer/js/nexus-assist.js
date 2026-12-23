/* VRC Nexus 9.4 – 💡 lokaler Assistent (ohne Cloud) und 💡 smarte Vorschläge.
 * Assistent: Befehle/Fragen in Deutsch oder Englisch, erkannt von renderer/js/nexus-intent.js (eigene Regeln, kein Modell, kein Netz).
 *   - Antworten aus der Offline-Hilfe (nexus-help.js / nexus-helpsearch.js), springt zu Seiten und Einstellungen,
 *   - schaltet harmlose Einstellungen um und legt einfache Automatik-Regeln an – beides erst nach „Ja“,
 *   - Panik und Stopp: sofort, ohne Rückfrage. 18+-Dinge, Freischaltungen und Besitzer-Rechte lehnt er ab.
 *   Erreichbar über die Befehlspalette (Strg+K) und die Seite „Assistent“.
 * Vorschläge (window.NexusSmart): Karte mit „Warum?“, Ausblenden (30 Tage) und Abschalten je Art; Daten aus smart_list (backend/smart.js).
 * Kein Inline-Skript, Klicks über Delegation. */
(function () {
    const UI = window.NexusUI, I = window.NexusIntent;
    if (!UI || !I) return;
    const { esc } = UI;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const box = document.getElementById('asBox');
    const STATUS = { 'join me': '\uE107 Komm vorbei (Join Me)', active: '\uE100 Online', 'ask me': '\uE102 Frag mich (Ask Me)', busy: '\uE103 Beschäftigt' };
    const THEME = { neon: 'Neon', midnight: 'Mitternacht', snow: 'Schnee', sakura: 'Sakura', warm: 'Warm', beach: 'Neon Beach', auto: 'Automatisch' };
    const TRIG = { world_join: 'Wenn du eine Welt betrittst', time: 'Jeden Tag um', friend_online: 'Wenn ein Freund online kommt', friend_offline: 'Wenn ein Freund offline geht',
        vrc_start: 'Wenn VRChat startet', vrc_quit: 'Wenn VRChat beendet wird', screenshot: 'Bei jedem Screenshot', afk_on: 'Wenn du AFK gehst', afk_off: 'Wenn du von AFK zurück bist', player_join: 'Wenn jemand die Instanz betritt' };
    const EXAMPLES = ['Animationen aus', 'Theme warm', 'Status beschäftigt', 'Öffne Zeitleiste', 'Was war gestern?', 'Wenn ich eine Welt betrete, dann schreib Hallo zusammen', 'Wie ändere ich die Sprache?', 'Vorschläge'];

    // ---------- Kontext für die Erkennung: Seiten (ohne 18+/Admin) und Einstellungen ----------
    let setList = null, setP = null;
    function settings() {
        if (setList) return setList;
        if (!setP) setP = UI.api('tools_settings').then(d => { setList = d.schema.fields.filter(f => f.type !== 'secret' && f.type !== 'apikey' && f.type !== 'hidden').map(f => ({ key: f.key, tab: f.tab, type: f.type, label: f.label, section: f.section, tabName: d.schema.tabs[f.tab] || '' })); return setList; }).catch(() => { setP = null; return []; });
        return [];
    }
    function tabs() {
        const out = [], seen = new Set();
        document.querySelectorAll('#tabs [data-tab]').forEach(b => {
            const id = b.dataset.tab, sub = b.dataset.msub || '';
            if (I.NO_TABS.test(id) || /nsfw|18/.test(sub) || b.matches('.ns-tab, .cm-nsfw-only, .ad-tab, .cm-mod-only')) return;
            if (document.body.classList.contains('mobile') && b.classList.contains('nc-pc-only')) return;
            const key = id + (sub ? ':' + sub : '');
            if (seen.has(key)) return; seen.add(key);
            const label = (b.querySelector('em') || b).textContent.trim();
            out.push({ id: key, label, words: [T(label)] });
        });
        return out;
    }
    const ctx = () => ({ tabs: tabs(), settings: settings() });
    function go(id) { const [t, s] = String(id).split(':'); UI.tab(t, s || ''); }
    function openSetting(i) { UI.tab('settings'); setTimeout(() => { if (window.NexusSettings && window.NexusSettings.open) window.NexusSettings.open(i.tab, i.key); }, 60); }
    const helpFind = (q, n) => (window.NexusHelp && window.NexusHelp.find ? window.NexusHelp.find(q, n) : Promise.resolve([]));
    const helpSync = (q, n) => (window.NexusHelp && window.NexusHelp.findSync ? window.NexusHelp.findSync(q, n) : []);

    // ---------- sofortige Sicherheits-Aktionen ----------
    function panic() {
        return UI.api('asst_panic').then(d => { UI.toast((d && d.msg) || '\uE01E'); if (window.NexusNsfw && window.NexusNsfw.offUi) window.NexusNsfw.offUi(); return d; })
            .catch(e => { UI.toast(e.message, true); return { msg: e.message }; });
    }
    function stop() { return UI.api('asst_stop').then(d => { UI.toast((d && d.msg) || '\uE036'); return d; }).catch(e => { UI.toast(e.message, true); return { msg: e.message }; }); }

    function describe(i) {
        switch (i.type) {
            case 'set': return T(i.on ? 'Einschalten' : 'Ausschalten') + ': ' + T(i.label);
            case 'theme': return T('Theme') + ': ' + T(THEME[i.value] || i.value);
            case 'status': return T('Status') + ': ' + T(STATUS[i.status] || i.status);
            case 'rule': return T('Neue Automatik-Regel') + ': ' + T(TRIG[i.trigger] || i.trigger) + (i.arg ? ' ' + i.arg : '') + ' → ' + i.script;
            default: return '';
        }
    }

    // ---------- Befehlspalette (Strg+K): Einträge des Assistenten ----------
    function palItems(q) {
        if (window.NexusHelp && window.NexusHelp.preload) window.NexusHelp.preload();
        settings();
        if (!q) return [{ ic: '\uE06B', label: T('Assistent öffnen'), sub: T('Fragen, Einstellungen, Automatik – lokal'), run: () => openPage('') }];
        const i = I.parse(q, ctx());
        switch (i.type) {
            case 'panic': return [{ ic: '\uE01E', label: T('Panik auslösen (sofort)'), sub: T('sicherer Avatar, Chatbox leer, Spielzeug stopp – und NSFW wieder aus'), run: panic }];
            case 'stop': return [{ ic: '\uE036', label: T('Alles stoppen (sofort)'), sub: T('alle Spielzeuge sofort aus'), run: stop }];
            case 'blocked': return [{ ic: '\uE026', label: T('Das macht der Assistent nicht'), sub: T('18+, Freischaltungen und Besitzer-Rechte nur im jeweiligen Bereich selbst'), run: () => openPage(q) }];
            case 'set': case 'theme': case 'status': case 'rule': return [{ ic: '\uE06B', label: describe(i), sub: T('mit Bestätigung'), run: () => openPage(q) }];
            case 'rule_help': return [{ ic: '\uE06E', label: T('Automatik-Regel'), sub: T('Beispiele ansehen'), run: () => openPage(q) }];
            case 'open': return [{ ic: '\uE00F', label: T('Öffnen') + ': ' + i.label, run: () => go(i.tab) }];
            case 'setting': return [{ ic: '\uE03B', label: T('Einstellung') + ': ' + i.label, sub: (i.tabName || '') + ' › ' + (i.section || ''), run: () => openSetting(i) }];
            case 'timeline': return [{ ic: '\uE04D', label: T('Zeitleiste') + (i.date ? ': ' + new Date(i.date + 'T12:00:00').toLocaleDateString(window.nxLoc ? window.nxLoc() : 'de-DE') : ''), run: () => window.NexusTimeline && window.NexusTimeline.open(i.date) }];
            case 'suggest': return [{ ic: '\uE06B', label: T('Vorschläge ansehen'), run: () => openPage(q) }];
            default: {
                const hits = helpSync(q, 3).map(h => ({ ic: '\uE022', label: h.title, sub: h.snippet && h.snippet.text ? h.snippet.text.slice(0, 90) : h.summary, run: () => window.NexusHelp.open(h.id) }));
                return hits.concat(q.length >= 3 ? [{ ic: '\uE06B', label: T('Assistent fragen') + ': „' + q + '“', run: () => openPage(q) }] : []);
            }
        }
    }

    // ---------- Seite „Assistent“ ----------
    let pending = null, lastQ = '';
    function page() {
        if (!box) return;
        box.innerHTML = '<div class="rc-grid">'
            + '<section class="panel sz-xl" data-card="assistent-frage"><h2>\uE06B ' + esc(T('Assistent')) + '</h2>'
            + '<p class="muted small">' + esc(T('Läuft nur auf diesem Gerät – ohne Internet und ohne KI aus der Cloud. Strg+K öffnet ihn überall.')) + '</p>'
            + '<form class="nx-row as-form" id="asForm"><input type="search" id="asQ" class="as-q" value="' + esc(lastQ) + '" placeholder="' + esc(T('Frage oder Befehl, z. B. „Animationen aus“')) + '" aria-label="' + esc(T('Frage oder Befehl')) + '" autocomplete="off" spellcheck="false">'
            + '<button type="submit" class="btn">' + esc(T('Fragen')) + '</button></form>'
            + '<div class="chips as-ex" role="group" aria-label="' + esc(T('Beispiele')) + '">' + EXAMPLES.map(x => '<button type="button" class="chip" data-asx="' + esc(x) + '">' + esc(T(x)) + '</button>').join('') + '</div></section>'
            + '<section class="panel sz-xl" data-card="assistent-antwort"><h3>' + esc(T('Antwort')) + '</h3><div id="asOut" role="status" aria-live="polite"><p class="muted">' + esc(T('Stell eine Frage oder gib einen Befehl ein.')) + '</p></div></section>'
            + '<section class="panel sz-m" id="asSmart" data-card="vorschlaege"></section>'
            + '<section class="panel sz-m" data-card="assistent-regeln"><h3>\uE029 ' + esc(T('Was der Assistent darf')) + '</h3><ul class="as-rules">'
            + ['Panik und Stopp sofort auslösen – ohne Rückfrage.', 'Seiten, Einstellungen und Hilfe-Artikel öffnen.', 'Harmlose Einstellungen (Darstellung, Hinweise) umschalten – erst nach „Ja“.',
                'Einfache Automatik-Regeln mit Chatbox, Status oder Hinweis anlegen – erst nach „Ja“.', 'Nie: 18+-Funktionen, Freischaltungen, Besitzer- oder Admin-Rechte, Konten und Schlüssel.']
                .map(x => '<li>' + esc(T(x)) + '</li>').join('') + '</ul></section></div>';
        if (window.NexusSmart) window.NexusSmart.mount(box.querySelector('#asSmart'));
        if (lastQ) ask(lastQ);
    }
    const out = () => box && box.querySelector('#asOut');
    function say(html) { const o = out(); if (o) o.innerHTML = html; }
    function confirmBox(text, kind) {
        return '<p>' + esc(text) + '</p><div class="nx-row"><button type="button" class="btn btn-gold" data-asyes="' + kind + '">' + esc(T('Ja, ausführen')) + '</button><button type="button" class="btn" data-asno>' + esc(T('Abbrechen')) + '</button></div>';
    }
    function ask(q) {
        lastQ = q = String(q || '').trim();
        pending = null;
        const i = I.parse(q, ctx());
        switch (i.type) {
            case 'empty': return say('<p class="muted">' + esc(T('Stell eine Frage oder gib einen Befehl ein.')) + '</p>');
            case 'panic': say('<p>\uE01E ' + esc(T('Panik wird ausgelöst …')) + '</p>'); return panic().then(d => say('<p>' + esc((d && d.msg) || '\uE01E') + '</p>'));
            case 'stop': say('<p>\uE036 ' + esc(T('Wird gestoppt …')) + '</p>'); return stop().then(d => say('<p>' + esc((d && d.msg) || '\uE036') + '</p>'));
            case 'blocked': return say('<p>\uE026 ' + esc(T('Das macht der Assistent nicht: 18+-Funktionen, Freischaltungen, Besitzer- und Admin-Rechte gehen nur im jeweiligen Bereich selbst – mit den dortigen Sicherungen.')) + '</p>');
            case 'set': pending = i; return say(confirmBox(T(i.on ? 'Soll ich das einschalten?' : 'Soll ich das ausschalten?') + ' ' + T(i.label), 'set'));
            case 'theme': pending = i; return say(confirmBox(T('Theme umstellen auf') + ' „' + T(THEME[i.value] || i.value) + '“?', 'theme'));
            case 'status': pending = i; return say(confirmBox(T('VRChat-Status setzen auf') + ' „' + T(STATUS[i.status]) + '“?', 'status'));
            case 'rule': pending = i; return say('<p>' + esc(T('Neue Automatik-Regel')) + ':</p><p class="as-rule"><b>' + esc(T(TRIG[i.trigger] || i.trigger)) + (i.arg ? ' ' + esc(i.arg) : '') + '</b> → <code>' + esc(i.script) + '</code></p>' + confirmBox(T('Regel anlegen und einschalten?'), 'rule'));
            case 'rule_help': return say('<p>\uE06E ' + esc(T(i.missing === 'trigger' ? 'Den Auslöser habe ich nicht verstanden.' : 'Die Aktion habe ich nicht verstanden – erlaubt sind Chatbox, Status, Hinweis und Rotator.')) + '</p><p class="small">' + esc(T('Beispiele')) + ':</p><ul class="small"><li>' + esc(T('Wenn ich eine Welt betrete, dann schreib Hallo zusammen')) + '</li><li>' + esc(T('Um 23:00 Status beschäftigt')) + '</li><li>' + esc(T('Wenn Mira online kommt, dann erinnere mich an Mira ist da')) + '</li></ul>');
            case 'open': go(i.tab); return say('<p>\uE00F ' + esc(T('Geöffnet')) + ': ' + esc(i.label) + '</p>');
            case 'setting': openSetting(i); return say('<p>\uE03B ' + esc(T('Einstellung geöffnet')) + ': ' + esc(i.label) + '</p>');
            case 'timeline': if (window.NexusTimeline) window.NexusTimeline.open(i.date); return say('<p>\uE04D ' + esc(T('Zeitleiste geöffnet')) + '</p>');
            case 'suggest': { say('<div id="asOutSmart"></div>'); const el = out().querySelector('#asOutSmart'); if (window.NexusSmart) window.NexusSmart.mount(el, true); return; }
            default:
                say('<p class="muted">…</p>');
                return helpFind(q, 4).then(hits => {
                    if (lastQ !== q) return;
                    if (!hits.length) return say('<p>' + esc(T('Dazu habe ich in der Hilfe nichts gefunden.')) + ' ' + esc(T('Probier andere Wörter oder einen Befehl wie „Öffne Einstellungen“.')) + '</p>');
                    say('<p>' + esc(T('Das steht in der Hilfe:')) + '</p>' + hits.map(h => '<div class="as-hit"><b>' + esc(h.icon || '\uE022') + ' ' + esc(h.title) + '</b><p class="small">' + esc(h.snippet && h.snippet.text ? h.snippet.text : h.summary) + '</p><button type="button" class="btn btn-sm" data-ashelp="' + esc(h.id) + '">' + esc(T('Lesen')) + '</button></div>').join(''));
                });
        }
    }
    function confirmRun() {
        const i = pending; pending = null;
        if (!i) return;
        const done = m => say('<p>\uE00C ' + esc(m || T('Erledigt.')) + '</p>');
        const fail = e => say('<p>\uE01E ' + esc(e.message) + '</p>');
        if (i.type === 'set' || i.type === 'theme') {
            const key = i.type === 'theme' ? 'ui.theme' : i.key, value = i.type === 'theme' ? i.value : i.value;
            return UI.api('asst_set', { key, value: String(value) }).then(r => {
                window.VRCX.ui = Object.assign(window.VRCX.ui || {}, r.settings);
                if (window.NexusApplyUi) window.NexusApplyUi(r.settings);
                done(T('Gespeichert.'));
            }).catch(fail);
        }
        if (i.type === 'status') { const s = UI.state && UI.state(); return UI.api('status', { status: i.status, desc: (s && s.me && s.me.status_desc) || '' }).then(r => done(r.msg)).catch(fail); }
        if (i.type === 'rule') return UI.api('asst_rule', { trigger: i.trigger, arg: i.arg, script: i.script, name: i.name }).then(r => done(r.msg)).catch(fail);
    }
    function openPage(q) {
        lastQ = q || '';
        const pane = document.querySelector('[data-pane=assist]');
        if (pane && pane.hidden) { UI.tab('assist'); return; }
        page();
        const inp = box && box.querySelector('#asQ'); if (inp) inp.focus();
    }
    if (box) {
        box.addEventListener('submit', e => { if (e.target.id !== 'asForm') return; e.preventDefault(); ask((box.querySelector('#asQ') || {}).value); });
        box.addEventListener('click', e => {
            const x = e.target.closest('[data-asx]'); if (x) { const inp = box.querySelector('#asQ'); if (inp) inp.value = x.dataset.asx; ask(x.dataset.asx); return; }
            if (e.target.closest('[data-asyes]')) { confirmRun(); return; }
            if (e.target.closest('[data-asno]')) { pending = null; say('<p class="muted">' + esc(T('Abgebrochen.')) + '</p>'); return; }
            const h = e.target.closest('[data-ashelp]'); if (h && window.NexusHelp) window.NexusHelp.open(h.dataset.ashelp);
        });
    }

    // ---------- smarte Vorschläge (Karte, auch auf der Zeitleiste) ----------
    const KN = { status: '\uE100', world: '\uE03D', friend: '\uE02F' };
    const ACT = { status: 'Status setzen', world: 'Welt ansehen', user: 'Profil ansehen' };
    function smartHtml(d, inline) {
        const head = inline ? '' : '<h3>\uE06B ' + esc(T('Vorschläge')) + '</h3>';
        if (!d.on) return head + '<p class="muted small">' + esc(T('Vorschläge sind ausgeschaltet.')) + '</p><button type="button" class="btn btn-sm" data-smset>' + esc(T('Einstellungen')) + '</button>';
        const items = d.items || [];
        return head + '<p class="muted small">' + esc(T('Nur aus deinem eigenen Verlauf auf diesem Gerät berechnet.')) + '</p>'
            + (items.length ? items.map(s => '<div class="sm-item" data-smid="' + esc(s.id) + '"><b><span aria-hidden="true">' + (KN[s.kind] || '\uE06B') + '</span> ' + esc(s.title) + '</b>'
                + '<details class="sm-why"><summary>' + esc(T('Warum?')) + '</summary><p class="small">' + esc(s.why) + '</p></details>'
                + '<div class="nx-row"><button type="button" class="btn btn-sm" data-smgo="' + esc(s.id) + '">' + esc(T(ACT[s.act.t] || 'Öffnen')) + '</button>'
                + '<button type="button" class="btn btn-sm" data-smdis="' + esc(s.id) + '" aria-label="' + esc(T('Ausblenden') + ': ' + s.title) + '">' + esc(T('Ausblenden')) + '</button>'
                + '<button type="button" class="btn btn-sm" data-smoff="' + esc(s.kind) + '">' + esc(T('Diese Art aus')) + '</button></div></div>').join('')
                : '<p class="small">' + esc(T('Gerade keine Vorschläge – sie entstehen, wenn VRC Nexus eine Weile mitläuft.')) + '</p>')
            + '<div class="nx-row sm-foot">' + (d.hidden ? '<button type="button" class="btn btn-sm" data-smreset>' + esc(T('Ausgeblendete wieder zeigen')) + ' (' + d.hidden + ')</button>' : '')
            + '<button type="button" class="btn btn-sm" data-smoff="all">' + esc(T('Alle Vorschläge aus')) + '</button></div>';
    }
    const mounts = new Map();   // Element → ohne Überschrift?
    let smartData = null;
    function paintSmart() { for (const [el, inline] of [...mounts]) { if (!el.isConnected) { mounts.delete(el); continue; } el.innerHTML = smartHtml(smartData, inline); } }
    function loadSmart() { return UI.api('smart_list').then(d => { smartData = d; paintSmart(); }).catch(e => { for (const el of mounts.keys()) if (el.isConnected) el.innerHTML = '<p class="muted small">\uE01E ' + esc(e.message) + '</p>'; }); }
    function smartClick(e) {
        const g = e.target.closest('[data-smgo]');
        if (g && smartData) {
            const s = (smartData.items || []).find(x => x.id === g.dataset.smgo); if (!s) return;
            if (s.act.t === 'world') UI.openWorld(s.act.id);
            else if (s.act.t === 'user') UI.openUser(s.act.id);
            else if (s.act.t === 'status') { const st = UI.state && UI.state(); UI.api('status', { status: s.act.status, desc: (st && st.me && st.me.status_desc) || '' }).then(r => UI.toast(r.msg)).catch(x => UI.toast(x.message, true)); }
            return;
        }
        const dis = e.target.closest('[data-smdis]'); if (dis) { UI.api('smart_dismiss', { id: dis.dataset.smdis }).then(d => { smartData = d; paintSmart(); UI.toast(T('Für 30 Tage ausgeblendet.')); }).catch(x => UI.toast(x.message, true)); return; }
        const off = e.target.closest('[data-smoff]'); if (off) { UI.api('smart_off', { kind: off.dataset.smoff }).then(d => { smartData = d; paintSmart(); UI.toast(d.msg); }).catch(x => UI.toast(x.message, true)); return; }
        if (e.target.closest('[data-smreset]')) { UI.api('smart_reset').then(d => { smartData = d; paintSmart(); }).catch(x => UI.toast(x.message, true)); return; }
        if (e.target.closest('[data-smset]')) openSetting({ tab: 'social', key: 'smart.on' });
    }
    window.NexusSmart = {
        mount(el, inline) {
            if (!el) return;
            if (!el.dataset.smBound) { el.dataset.smBound = '1'; el.addEventListener('click', smartClick); }
            for (const m of [...mounts.keys()]) if (!m.isConnected) mounts.delete(m);
            mounts.set(el, !!inline);
            el.innerHTML = (inline ? '' : '<h3>\uE06B ' + esc(T('Vorschläge')) + '</h3>') + '<p class="muted small">…</p>';
            loadSmart();
        },
    };
    window.NexusAssist = { palItems, ask: q => openPage(q), parse: q => I.parse(q, ctx()) };
    const pane = document.querySelector('[data-pane=assist]');
    if (pane && !pane.hidden) page();
    window.NexusAssist.open = () => page();
})();

/* VRC Nexus 9.3 – 🔞 🧰 Kreativ (nur mit Verified 18+, NSFW-Freigabe und Spielzeug-Recht; nie im Privat-Modus – das Backend prüft jede Aktion):
 *   🧪 Test-Modus mit virtuellem Spielzeug · 🔍 Avatar-Check · 🧪 Kompatibilitäts-Test · 📋 Kompatibilitäts-Liste · 🧩 Menü-Vorlage
 *   📦 Muster- & Szenen-Packs (Vorschau vor dem Import) · 🚩 Melden & sperren · 💞 Profile je Partner · ⏺ Aufnahme → Muster · 📜 Hinweise für Creator
 * Sicherheit: Panik, Stopp, Safeword und Ampel Rot beenden hier alles (Backend: halt()); im Test-Modus bekommen echte Geräte keine Befehle.
 */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const fail = e => toast(e.message, true);
    const card = (id, sz, title, inner) => '<div class="nc-card sz-' + sz + ' kx-card" id="' + id + '"><h4>' + title + '</h4>' + inner + '</div>';
    const btn = (a, label, cls, extra) => '<button type="button" class="btn btn-sm' + (cls ? ' ' + cls : '') + '" data-kx="' + a + '"' + (extra || '') + '>' + label + '</button>';
    const opt = (v, l, sel) => '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(l) + '</option>';
    let st = null, at = 0, loading = false, rerender = null, poll = null;
    let check = null, tpl = null, tplSel = { consent: true, toy: true, lust: true, stages: true, climax: false, strength: true, safeword: true, haptics: false }, tplRoot = 'Nexus 18+';
    let packOut = '', packIn = '', prev = null, playSel = '', recSrc = 'slider', recSecs = 60, lastTl = null, exp = { name: '', author: '', note: '' }, expSel = new Set();
    const load = () => { if (loading) return; loading = true; api('nsfwk_state').then(d => { st = d; at = Date.now(); }).catch(e => { st = st || { error: e.message }; }).finally(() => { loading = false; if (rerender) rerender(); }); };
    const done = d => { if (d && d.msg) toast(d.msg); if (d && d.virt && st) { st.virt = d.virt; if (d.test !== undefined) st.test = d.test; if (d.rec !== undefined) st.rec = d.rec; } watch(); };
    const val = id => { const el = document.getElementById(id); return el ? el.value : ''; };

    // ---------------- Live-Anzeige (ohne die Seite neu zu zeichnen) ----------------
    const spark = h => { const v = h && h.length ? h : [0]; return v.map((y, i) => (i * 300 / Math.max(1, v.length - 1)).toFixed(1) + ',' + (39 - y * 38 / 100).toFixed(1)).join(' '); };
    function paint(l) {
        if (!l) return;
        const v = l.virt || {}, bar = document.getElementById('kxBar');
        if (bar) { bar.style.width = (v.level || 0) + '%'; bar.parentNode.setAttribute('aria-valuenow', String(v.level || 0)); }
        const lv = document.getElementById('kxLv'); if (lv) lv.textContent = (v.level || 0) + ' %';
        const sp = document.getElementById('kxSpark'); if (sp) sp.setAttribute('points', spark(v.hist));
        const pl = document.getElementById('kxPlay'); if (pl) pl.textContent = v.play ? '▶ ' + v.play.name + ' · ' + T('noch') + ' ' + v.play.left + ' s' : (v.halted && !v.on ? '\uE036 ' + T('beendet') + ' (' + T(HALT[v.halted] || v.halted) + ')' : '');
        const te = document.getElementById('kxTestNow');
        if (te && l.test) te.textContent = l.test.status === 'running' ? (l.test.i + 1) + '/' + l.test.total + ' · ' + (l.test.current && l.test.current.kind === 'read' ? T('Berühre jetzt') + ': ' : '') + (l.test.hint || '') : '';
        const rc = document.getElementById('kxRecNow'); if (rc) rc.textContent = l.rec ? '\uE037 ' + l.rec.secs + ' / ' + l.rec.max_s + ' s · ' + l.rec.last + ' %' : '';
    }
    const HALT = { panic: 'Panik', stop: 'Stopp', safeword: 'Safeword', red: 'Ampel Rot', locked: 'gesperrt', user: 'von Hand' };
    const stopPoll = () => { clearInterval(poll); poll = null; };
    function watch() {
        stopPoll();
        const busy = () => st && ((st.virt && st.virt.on) || (st.test && st.test.status === 'running') || st.rec);
        if (!busy()) { if (rerender) rerender(); return; }
        poll = setInterval(() => {
            if (!document.getElementById('kxVirt')) { stopPoll(); return; }
            if (document.hidden) return;
            api('nsfwk_live').then(l => {
                const was = JSON.stringify([st.virt.on, !!st.rec, st.test && st.test.status]);
                st.virt = l.virt; st.test = l.test; st.rec = l.rec; paint(l);
                if (JSON.stringify([l.virt.on, !!l.rec, l.test && l.test.status]) !== was) { stopPoll(); if (busy()) watch(); else if (rerender) rerender(); }
            }).catch(() => { stopPoll(); st = null; if (rerender) rerender(); });
        }, 300);
        if (rerender) rerender();
    }

    // ---------------- Karten ----------------
    function virtCard() {
        const v = st.virt || {}, pats = st.patterns || [], scenes = st.scenes || [];
        const sel = playSel || (pats[0] ? 'p|' + pats[0].id : '');
        return card('kxVirt', 'm', '\uE06B ' + esc(T('Test-Modus & Test-Spielzeug')),
            '<p class="small muted">' + esc(T('Das virtuelle Spielzeug zeigt die Stärke nur hier. Solange der Test-Modus an ist, bekommen echte Geräte keine Befehle – Stopp, Panik, Safeword und Ampel Rot beenden ihn sofort.')) + '</p>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm' + (v.on ? ' on' : '') + '" aria-pressed="' + (v.on ? 'true' : 'false') + '" data-kx="mode">' + (v.on ? '\uE06B ' + esc(T('Test-Modus AN')) : '\uE06B ' + esc(T('Test-Modus aus'))) + '</button>'
            + '<b class="kx-lv" id="kxLv">' + (v.level || 0) + ' %</b></div>'
            + '<div class="ns-bar kx-bar" role="meter" aria-label="' + esc(T('Stärke des Test-Spielzeugs')) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + (v.level || 0) + '"><i id="kxBar" style="width:' + (v.level || 0) + '%"></i></div>'
            + '<svg class="kx-spark" viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true"><polyline id="kxSpark" points="' + spark(v.hist) + '"/></svg>'
            + '<label class="kx-lab"><span class="small">' + esc(T('Regler')) + '</span><input type="range" min="0" max="100" step="1" value="' + (v.manual || 0) + '" data-kxr="manual" aria-label="' + esc(T('Stärke von Hand')) + '"></label>'
            + '<div class="nc-row"><select data-kxc="play" aria-label="' + esc(T('Muster oder Szene')) + '">' + (pats.length ? '<optgroup label="' + esc(T('Muster')) + '">' + pats.map(p => opt('p|' + p.id, p.name, sel === 'p|' + p.id)).join('') + '</optgroup>' : '')
            + (scenes.length ? '<optgroup label="' + esc(T('Szenen')) + '">' + scenes.map(s => opt('s|' + s.id, '\uE047 ' + s.name, sel === 's|' + s.id)).join('') + '</optgroup>' : '') + '</select>'
            + btn('play', '▶ ' + esc(T('Im Test-Modus abspielen')), 'btn-gold', pats.length || scenes.length ? '' : ' disabled') + btn('vstop', '\uE036 ' + esc(T('Stopp')), 'ns-stop') + '</div>'
            + '<p class="small" id="kxPlay" aria-live="polite"></p>'
            + '<p class="small muted">' + esc(T('Deine Höchststärke, die Ampel, Lust-Stufen und das aktive Partner-Profil gelten auch hier.')) + ' ' + esc(T('Grenze jetzt')) + ': <b>' + st.cap + ' %</b></p>');
    }
    function checkCard() {
        const c = check;
        let body = '<p class="small muted">' + esc(T('Liest die Parameter des getragenen Avatars (OSC-Datei, OSC, OSCQuery) und ordnet sie nach Namen ein. Werte werden nur angezeigt, nicht gespeichert.')) + '</p>'
            + '<div class="nc-row">' + btn('check', '\uE004 ' + esc(T('Avatar prüfen')), 'btn-gold') + '</div>';
        if (c) {
            body += '<p class="small">' + (c.avatar ? '\uE039 <b>' + esc(c.avatar.name || c.avatar.id) + '</b> · ' : '') + c.total + ' ' + esc(T('Parameter')) + ' · ' + c.hits.length + ' ' + esc(T('passend')) + ' · \uE032 ' + c.can_read + ' ' + esc(T('lesbar')) + ' · \uE002 ' + c.can_drive + ' ' + esc(T('setzbar')) + (c.live ? '' : ' · \uE01E ' + esc(T('gerade kein OSC von VRChat'))) + '</p>';
            if (c.systems.length) body += '<div class="kx-chips">' + c.systems.map(s => '<span class="vx-pill" title="' + esc(T(s.hint)) + '">' + esc(T(s.label)) + ' · ' + s.count + '</span>').join('') + '</div>';
            const ZK = { plugs: 'Stecker', sockets: 'Buchse', touch: 'Berührung' }, ZR = { penself: 'Tiefe (selbst)', penothers: 'Tiefe (andere)', touchself: 'Berührung (selbst)', touchothers: 'Berührung (andere)', frotothers: 'Reiben (andere)' };
            if (c.zones && c.zones.length) body += '<h5>' + esc(T('Zonen (wie das Spielzeug sie deutet)')) + '</h5><ul class="kx-list">' + c.zones.map(z => '<li><b>' + esc(z.id) + '</b> · ' + esc(z.sys.toUpperCase()) + ' · ' + esc(T(ZK[z.kind] || z.kind)) + (z.advanced ? ' · ' + esc(T('Abstand in Metern')) : '')
                + (z.ignored ? ' · <span class="muted">' + esc(T('ignoriert (Avatar hat SPS/OGB)')) + '</span>' : ' · \uE032 ' + (z.reads.length ? z.reads.map(k => esc(T(ZR[k] || k))).join(', ') : esc(T('noch kein Wert')))) + '</li>').join('') + '</ul>'
                + (c.ogb_auto ? '<p class="small muted">' + esc(T('OGB/Enabled vorhanden – Nexus schaltet die Haptik selbst frei.')) + '</p>' : '');
            body += c.hits.length ? '<div class="kx-scroll"><table class="kx-tab"><thead><tr><th>' + esc(T('Parameter')) + '</th><th>' + esc(T('Typ')) + '</th><th>' + esc(T('Kategorie')) + '</th><th>' + esc(T('Nexus')) + '</th><th>' + esc(T('Wert')) + '</th></tr></thead><tbody>'
                + c.hits.map(h => '<tr><td><code>' + esc(h.name) + '</code></td><td>' + esc(h.type) + '</td><td>' + esc(T(h.cat_label)) + '</td><td>' + (h.read ? '\uE032 ' + esc(T('liest')) + ' ' : '') + (h.drive ? '\uE002 ' + esc(T('setzt')) : '') + (!h.read && !h.drive ? '–' : '') + '</td><td>' + esc(h.value === null ? '–' : String(h.value)) + '</td></tr>').join('')
                + '</tbody></table></div>' : '<p class="small muted">' + esc(T('Keine 18+-Systeme an diesem Avatar erkannt.')) + '</p>';
            body += '<p class="small muted">' + esc(T('Erkennung nur nach Namen – der Kompatibilitäts-Test zeigt, ob der Avatar wirklich reagiert.')) + '</p>';
        }
        return card('kxCheck', 'xl', '\uE004 ' + esc(T('Avatar-Check für 18+-Systeme')), body);
    }
    function testCard() {
        const r = st.test, run = r && r.status === 'running';
        const res = r && r.results.length ? '<ul class="kx-list">' + r.results.map(x => '<li>' + ({ ok: '\uE01F', silent: '\uE01E', nothing: '\uE01E', unknown: '\uE022' }[x.state] || '\uE022') + ' <code>' + esc(x.name) + '</code> <span class="small muted">' + esc(T({ ok: 'reagiert', silent: 'keine Reaktion', nothing: 'keine Änderung', unknown: 'nicht lesbar' }[x.state] || x.state)) + '</span></li>').join('') + '</ul>' : '';
        return card('kxTest', 'm', '\uE06B ' + esc(T('Kompatibilitäts-Test')),
            '<p class="small muted">' + esc(T('Geht die 18+-Parameter Schritt für Schritt durch: setzbare werden gesetzt und zurückgelesen, bei Kontakten wartet der Test auf eine Berührung. Das Test-Spielzeug zeigt jeden Schritt; am Ende werden die Ausgangswerte wiederhergestellt.')) + '</p>'
            + '<div class="nc-row"><label class="small">' + esc(T('Pause je Schritt')) + ' <input type="number" id="kxStep" min="300" max="3000" step="100" value="700" style="width:80px"> ms</label>'
            + '<label class="small">' + esc(T('Warten auf Berührung')) + ' <input type="number" id="kxWait" min="2" max="20" value="8" style="width:64px"> s</label></div>'
            + '<div class="nc-row">' + (run ? btn('tstop', '\uE036 ' + esc(T('Test stoppen')), 'ns-stop') : btn('tstart', '▶ ' + esc(T('Test starten')), 'btn-gold')) + '</div>'
            + '<p class="small" id="kxTestNow" aria-live="polite"></p>'
            + (r ? '<p class="small">' + esc(T(run ? 'läuft' : r.status === 'done' ? 'fertig' : 'angehalten')) + ' · ' + r.ok + '/' + r.results.length + ' ' + esc(T('reagiert')) + (r.stopped_by ? ' · ' + esc(T(HALT[r.stopped_by] || r.stopped_by)) : '') + '</p>' : '') + res);
    }
    const STAT = [['', 'ungetestet'], ['ok', '\uE01F geht'], ['part', '\uE101 teilweise'], ['no', '\uE024 geht nicht']];
    function compatCard() {
        const c = st.compat || { systems: [], devices: [] };
        const row = (x, flag) => '<div class="kx-crow"><div class="kx-cname"><b>' + esc(T(x.label)) + '</b>' + (flag ? ' <span class="vx-pill">' + esc(T(flag)) + '</span>' : '') + '<div class="small muted">' + esc(T(x.hint)) + '</div>'
            + (x.reads ? '<div class="small">\uE032 ' + esc(T(x.reads)) + (x.drives && x.drives !== '–' ? ' · \uE002 ' + esc(T(x.drives)) : '') + '</div>' : '') + '</div>'
            + '<select data-kxn="status" data-id="' + esc(x.id) + '" aria-label="' + esc(T('Bewertung')) + '">' + STAT.map(([k, l]) => opt(k, T(l), x.status === k)).join('') + '</select>'
            + '<input type="text" maxlength="300" data-kxn="note" data-id="' + esc(x.id) + '" value="' + esc(x.note || '') + '" placeholder="' + esc(T('eigene Notiz')) + '" aria-label="' + esc(T('eigene Notiz')) + '"></div>';
        return card('kxCompat', 'xl', '\uE005 ' + esc(T('Kompatibilitäts-Liste')),
            '<p class="small muted">' + esc(T('Neutrale Liste von System-Arten und Geräte-Typen. Bewertung und Notiz bleiben verschlüsselt auf diesem Gerät.')) + '</p>'
            + '<h5>' + esc(T('Avatar-Systeme')) + '</h5>' + c.systems.map(x => row(x, x.found ? 'am Avatar' : '')).join('')
            + '<h5>' + esc(T('Geräte')) + '</h5>' + c.devices.map(x => row(x, x.connected ? 'verbunden' : '')).join(''));
    }
    const TPL = [['consent', 'Ampel'], ['toy', 'Spielzeug-Stärke'], ['lust', 'Lust-Meter'], ['stages', 'Lust-Stufen'], ['climax', 'Höhepunkt'], ['strength', 'Stärke-Regler im Menü'], ['safeword', 'Safeword-Knopf'], ['haptics', 'Haptik-Freigabe']];
    function tplCard() {
        return card('kxTpl', 'm', '\uE05E ' + esc(T('Vorlage für ein 18+-Avatar-Menü')),
            '<p class="small muted">' + esc(T('Beschreibt Parameter und Menü zum Nachbauen in Unity – ohne Code, nur Namen, Typen und Steuerelemente.')) + '</p>'
            + '<div class="kx-checks">' + TPL.map(([k, l]) => '<label class="check small"><input type="checkbox" data-kxt="' + k + '"' + (tplSel[k] ? ' checked' : '') + '> ' + esc(T(l)) + '</label>').join('') + '</div>'
            + '<div class="nc-row"><label class="small">' + esc(T('Menü-Name')) + ' <input type="text" id="kxRoot" maxlength="30" value="' + esc(tplRoot) + '"></label>' + btn('tpl', '\uE05E ' + esc(T('Vorlage erzeugen')), 'btn-gold') + '</div>'
            + (tpl ? '<p class="small">' + tpl.template.params.length + ' ' + esc(T('Parameter')) + ' · ' + tpl.template.cost_bits + '/256 Bit</p>'
                + '<textarea class="kx-out" rows="8" readonly aria-label="' + esc(T('Vorlage als Liste')) + '">' + esc(tpl.text) + '</textarea>'
                + '<div class="nc-row">' + btn('copy_txt', '⧉ ' + esc(T('Liste kopieren'))) + btn('copy_json', '⧉ ' + esc(T('JSON kopieren'))) + btn('dl_json', '\uE006 ' + esc(T('JSON speichern'))) + '</div>' : ''));
    }
    function packCard() {
        const tls = st.timelines || [], scenes = st.scenes || [];
        const chk = (k, label) => '<label class="check small"><input type="checkbox" data-kxe="' + esc(k) + '"' + (expSel.has(k) ? ' checked' : '') + '> ' + esc(label) + '</label>';
        let pv = '';
        if (prev) {
            const p = prev.pack;
            pv = '<div class="kx-prev"><b>\uE05F ' + esc(p.name) + '</b>' + (p.author ? ' <span class="small muted">' + esc(T('von')) + ' ' + esc(p.author) + '</span>' : '') + ' <code class="small">' + esc(prev.hash) + '</code>'
                + (p.note ? '<p class="small">' + esc(p.note) + '</p>' : '')
                + (prev.blocked ? '<p class="small bad">\uE024 ' + esc(T(prev.blocked.why)) + '</p>' : '')
                + prev.warnings.map(w => '<p class="small warn">\uE01E ' + esc(w) + '</p>').join('')
                + (p.patterns.length ? '<ul class="kx-list">' + p.patterns.map(x => '<li>\uE055 ' + esc(x.name) + ' <span class="small muted">' + x.points.length + ' ' + esc(T('Punkte')) + '</span> <svg class="kx-mini" viewBox="0 0 96 16" aria-hidden="true"><polyline points="' + (prev.previews[x.id] || []).map((y, i) => (i * 2) + ',' + (15 - y * 14 / 100).toFixed(1)).join(' ') + '"/></svg></li>').join('') + '</ul>' : '')
                + (p.scenes.length ? '<ul class="kx-list">' + p.scenes.map(s => '<li>\uE047 ' + esc(s.name) + ' <span class="small muted">' + s.steps.length + ' ' + esc(T('Schritte')) + ' · ×' + s.rounds + '</span></li>').join('') + '</ul>' : '')
                + '<div class="nc-row">' + btn('imp', '\uE041 ' + esc(T('Importieren')), '', prev.blocked ? ' disabled' : '') + btn('block_pack', '\uE024 ' + esc(T('Pack sperren'))) + (p.author ? btn('block_author', '\uE024 ' + esc(T('Autor sperren'))) : '') + '</div>'
                + '<details class="kx-fold"><summary class="small">\uE04E ' + esc(T('Melden')) + '</summary><div class="nc-row"><select id="kxWhy" aria-label="' + esc(T('Grund')) + '">' + [['rules', 'verstößt gegen Plattform-Regeln'], ['consent', 'fehlende Zustimmung / Grenzen missachtet'], ['harm', 'unsichere oder schädliche Werte'], ['spam', 'Spam / Täuschung'], ['other', 'Sonstiges']].map(([k, l]) => opt(k, T(l))).join('') + '</select>'
                + '<input type="text" id="kxWhyNote" maxlength="200" placeholder="' + esc(T('Notiz (optional)')) + '" aria-label="' + esc(T('Notiz (optional)')) + '">' + btn('report', '\uE04E ' + esc(T('Melden & sperren'))) + '</div>'
                + '<p class="small muted">' + esc(T('Für 18+-Packs gibt es noch keinen Online-Meldeweg: Nexus sperrt das Pack lokal und erzeugt einen Meldetext, den du an die Moderation weitergeben kannst.')) + '</p></details></div>';
        }
        return card('kxPack', 'l', '\uE05F ' + esc(T('Muster- & Szenen-Packs')),
            '<p class="small muted">' + esc(T('Packs sind einfaches JSON ohne Signatur. Beim Import gelten nur bekannte Felder, feste Grenzen und deine Höchststärke – vorher siehst du immer eine Vorschau.')) + '</p>'
            + '<details class="kx-fold"' + (packOut ? ' open' : '') + '><summary>\uE007 ' + esc(T('Exportieren')) + '</summary>'
            + (tls.length || scenes.length ? '<div class="kx-checks">' + tls.map(x => chk('t|' + x.id, '\uE055 ' + x.name)).join('') + scenes.map(x => chk('s|' + x.id, '\uE047 ' + x.name)).join('') + '</div>' : '<p class="small muted">' + esc(T('Noch keine Zeitleisten-Muster oder Szenen.')) + '</p>')
            + '<div class="nc-row"><input type="text" data-kxx="name" maxlength="40" value="' + esc(exp.name) + '" placeholder="' + esc(T('Name des Packs')) + '" aria-label="' + esc(T('Name des Packs')) + '"><input type="text" data-kxx="author" maxlength="40" value="' + esc(exp.author) + '" placeholder="' + esc(T('Autor (optional)')) + '" aria-label="' + esc(T('Autor (optional)')) + '"></div>'
            + '<input type="text" data-kxx="note" maxlength="300" value="' + esc(exp.note) + '" placeholder="' + esc(T('Beschreibung (optional)')) + '" aria-label="' + esc(T('Beschreibung (optional)')) + '" style="width:100%">'
            + '<div class="nc-row">' + btn('exp', '\uE007 ' + esc(T('Pack erzeugen'))) + (packOut ? btn('copy_pack', '⧉ ' + esc(T('Kopieren'))) + btn('dl_pack', '\uE006 ' + esc(T('Speichern'))) : '') + '</div>'
            + (packOut ? '<textarea class="kx-out" rows="5" readonly aria-label="' + esc(T('Pack')) + '">' + esc(packOut) + '</textarea>' : '') + '</details>'
            + '<h5>\uE041 ' + esc(T('Importieren')) + '</h5>'
            + '<textarea class="kx-out" rows="4" data-kxi="1" placeholder="' + esc(T('Pack-JSON hier einfügen …')) + '" aria-label="' + esc(T('Pack-JSON')) + '">' + esc(packIn) + '</textarea>'
            + '<div class="nc-row"><label class="btn btn-sm kx-file">\uE043 ' + esc(T('Datei wählen')) + '<input type="file" accept=".json,application/json" data-kxf="pack" hidden></label>' + btn('prev', '\uE032 ' + esc(T('Vorschau')), 'btn-gold') + '</div>' + pv);
    }
    function blockCard() {
        const l = st.blocked || [];
        return card('kxBlock', 's', '\uE024 ' + esc(T('Gesperrt')),
            (l.length ? '<ul class="kx-list">' + l.map((b, i) => '<li>' + (b.h ? '\uE05F ' + esc(b.name || b.h) : '\uE039 ' + esc(b.author)) + (b.note ? ' <span class="small muted">' + esc(b.note) + '</span>' : '') + ' <button type="button" class="nc-x" data-kx="unblock" data-i="' + i + '" title="' + esc(T('Sperre aufheben')) + '" aria-label="' + esc(T('Sperre aufheben')) + '">✕</button></li>').join('') + '</ul>'
                : '<p class="small muted">' + esc(T('Nichts gesperrt.')) + '</p>') + '<p class="small muted">' + esc(T('Gesperrte Packs und Autoren lassen sich nicht importieren. Nur auf diesem Gerät.')) + '</p>');
    }
    function partnerCard() {
        const l = st.partners || [];
        const num = (p, k, lo, hi, label, unit) => '<label class="small kx-pn">' + esc(T(label)) + ' <input type="number" min="' + lo + '" max="' + hi + '" data-kxp="' + k + '" data-id="' + esc(p.id) + '" value="' + (p.profile && p.profile[k] !== undefined && p.profile[k] >= 0 && (k === 'max' || k === 'restart' || p.profile[k] > 0) ? p.profile[k] : '') + '" placeholder="' + (k === 'max' ? '100' : '–') + '" style="width:72px"> ' + unit + '</label>';
        return card('kxPartner', 'm', '\uE02F ' + esc(T('Profile je Partner')),
            '<p class="small muted">' + esc(T('Je Person auf deiner Vertrauensliste: eigene Lust-Kurve und Höchststärke. Grenzen können die Stärke nur senken; leer = deine Einstellung.')) + '</p>'
            + (l.length ? l.map(p => '<div class="kx-prow' + (p.active ? ' on' : '') + '"><div class="nc-row"><b>' + esc(p.name) + '</b> <span class="small muted">' + esc(T({ partner: 'Partner', trusted: 'Vertraut', known: 'Bekannt' }[p.level] || p.level)) + '</span><span style="flex:1"></span>'
                + (p.profile ? '<button type="button" class="btn btn-sm' + (p.active ? ' on' : '') + '" aria-pressed="' + (p.active ? 'true' : 'false') + '" data-kx="pactive" data-id="' + esc(p.id) + '">' + esc(T(p.active ? 'aktiv' : 'aktivieren')) + '</button>' : '') + '</div>'
                + '<div class="nc-row">' + num(p, 'max', 5, 100, 'Höchststärke', '%') + num(p, 'rise_s', 20, 1800, 'Anstieg', 's') + num(p, 'fall_s', 20, 3600, 'Abklingen', 's') + num(p, 'restart', 0, 90, 'Neustart', '%') + num(p, 'cool_s', 5, 600, 'Pause', 's') + '</div>'
                + '<div class="nc-row">' + btn('psave', '\uE000 ' + esc(T('Speichern')), '', ' data-id="' + esc(p.id) + '"') + (p.profile ? btn('pdel', '\uE001 ' + esc(T('Löschen')), '', ' data-id="' + esc(p.id) + '"') : '') + '</div></div>').join('')
                : '<p class="small">' + esc(T('Noch niemand auf der Vertrauensliste.')) + ' <a href="#" data-nsub="care">\uE02F ' + esc(T('Vertrauen & Fürsorge')) + '</a></p>'));
    }
    function recCard() {
        const r = st.rec;
        return card('kxRec', 'm', '\uE037 ' + esc(T('Muster aus einer Aufnahme')),
            '<p class="small muted">' + esc(T('Nimmt die Stärke über die Zeit auf, vereinfacht sie auf höchstens 60 Punkte und speichert sie als Zeitleisten-Muster – danach im Toy-Editor nachbearbeiten.')) + '</p>'
            + '<div class="nc-row"><label class="small">' + esc(T('Quelle')) + ' <select data-kxc="recsrc"' + (r ? ' disabled' : '') + '>' + [['slider', 'Regler hier'], ['toy', 'Spielzeug & Fernsteuerung'], ['heart', 'Puls-Kopplung'], ['virtual', 'Test-Spielzeug']].map(([k, l]) => opt(k, T(l), recSrc === k)).join('') + '</select></label>'
            + '<label class="small">' + esc(T('höchstens')) + ' <input type="number" id="kxRecS" min="5" max="600" value="' + recSecs + '" style="width:72px"' + (r ? ' disabled' : '') + '> s</label></div>'
            + (recSrc === 'slider' || (r && r.src === 'slider') ? '<label class="kx-lab"><span class="small">' + esc(T('Regler')) + '</span><input type="range" min="0" max="100" value="0" data-kxr="rec" aria-label="' + esc(T('Stärke für die Aufnahme')) + '"></label>' : '')
            + '<div class="nc-row">' + (r ? btn('rstop', '\uE000 ' + esc(T('Stoppen & speichern')), 'btn-gold') + btn('rcancel', '✕ ' + esc(T('Verwerfen'))) : btn('rstart', '\uE037 ' + esc(T('Aufnahme starten')), 'btn-gold'))
            + (lastTl && !r ? btn('redit', '\uE03B ' + esc(T('Im Toy-Editor öffnen'))) : '') + '</div>'
            + '<p class="small" id="kxRecNow" aria-live="polite"></p>');
    }
    function rulesCard() {
        const li = s => '<li>' + esc(T(s)) + '</li>';
        return card('kxRules', 'm', '\uE044 ' + esc(T('Hinweise zu Plattform-Regeln für Creator')),
            '<p class="small muted">' + esc(T('Allgemeine Hinweise, keine Rechtsberatung. Maßgeblich sind immer die aktuellen Regeln der jeweiligen Plattform und das Recht in deinem Land.')) + '</p>'
            + '<ul class="kx-list kx-rules">' + li('Lies die Nutzungsbedingungen und Community-Richtlinien der Plattform – sie ändern sich, also regelmäßig nachsehen.')
            + li('18+-Inhalte nur dort zeigen, wo die Plattform sie erlaubt, und nur für Personen mit Altersfreigabe (z. B. altersbeschränkte Instanzen und Gruppen).')
            + li('Öffentliche und gemischte Orte: 18+-Teile des Avatars standardmäßig aus, ein klarer Schalter zum Ausblenden.')
            + li('Zustimmung zuerst: Kontakte und Haptik nur mit Menschen, die zugestimmt haben – Grenzen, Safeword und Ampel vorher absprechen.')
            + li('Biete eine sichtbare Stopp-Möglichkeit im Menü an (Safeword-Knopf) und respektiere jedes Stopp sofort.')
            + li('Keine Inhalte, die Minderjährige darstellen oder ansprechen könnten – auch nicht andeutungsweise.')
            + li('Beim Teilen von Packs und Vorlagen: eigene Werke, klare Beschreibung, keine fremden Inhalte ohne Erlaubnis.')
            + li('Melde Verstöße über die Meldewege der Plattform; in Nexus kannst du Packs lokal sperren.') + '</ul>');
    }
    function html(t, render) {
        rerender = render;
        if (!st || (!st.error && Date.now() - at > 6000)) load();
        if (!st) return '<p class="muted">' + esc(T('Lädt …')) + '</p>';
        if (st.error) return '<div class="nc-card sz-m"><p class="bad small">\uE01E ' + esc(st.error) + '</p>' + btn('reload', esc(T('Erneut versuchen'))) + '</div>';
        if (!poll && ((st.virt && st.virt.on) || (st.test && st.test.status === 'running') || st.rec)) setTimeout(watch, 0);
        setTimeout(() => paint(st), 0);
        return virtCard() + testCard() + checkCard() + recCard() + partnerCard() + packCard() + blockCard() + tplCard() + rulesCard() + compatCard();
    }

    // ---------------- Bedienung ----------------
    const copy = text => api('clipboard_write', { text }).then(() => toast(T('Kopiert.'))).catch(() => { try { navigator.clipboard.writeText(text).then(() => toast(T('Kopiert.'))); } catch (e) { fail(e); } });
    const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
    function openInEditor(tl) {
        if (!tl) return;
        if (window.NexusNsfw8 && window.NexusNsfw8.open) window.NexusNsfw8.open(tl);
        const b = document.querySelector('#nsfwBox [data-nsub="edit"]'); if (b) b.click();
    }
    function onClick(e, render) {
        const b = e.target.closest('[data-kx]'); if (!b || !b.closest('.kx-card, .nc-card')) return false;
        rerender = render;
        const a = b.dataset.kx, id = b.dataset.id;
        if (a === 'reload') { st = null; load(); return true; }
        if (a === 'mode') { api('nsfwk_test_mode', { on: st.virt && st.virt.on ? '0' : '1' }).then(d => { st.virt = d.virt; done(d); }).catch(fail); return true; }
        if (a === 'play') { const v = playSel || (b.parentNode.querySelector('select') || {}).value || ''; const [k, x] = v.split('|'); if (!x) return true; api('nsfwk_virt_play', k === 's' ? { kind: 'scene', id: x } : { kind: 'pattern', id: x }).then(done).catch(fail); return true; }
        if (a === 'vstop') { api('nsfwk_halt').then(d => { toast(d.msg); st.virt = { on: false, level: 0, hist: [], manual: 0 }; stopPoll(); load(); }).catch(fail); return true; }
        if (a === 'check') { api('nsfwk_check').then(d => { check = d; render(); }).catch(fail); return true; }
        if (a === 'tstart') { api('nsfwk_test_start', { step_ms: val('kxStep'), wait_ms: Number(val('kxWait') || 8) * 1000 }).then(done).catch(fail); return true; }
        if (a === 'tstop') { api('nsfwk_test_stop').then(done).catch(fail); return true; }
        if (a === 'tpl') { tplRoot = val('kxRoot') || tplRoot; api('nsfwk_template', { root: tplRoot, features: JSON.stringify(Object.keys(tplSel).filter(k => tplSel[k])) }).then(d => { tpl = d; render(); }).catch(fail); return true; }
        if (a === 'copy_txt' && tpl) { copy(tpl.text); return true; }
        if (a === 'copy_json' && tpl) { copy(tpl.json); return true; }
        if (a === 'dl_json' && tpl) { download('nexus-menu-template.json', tpl.json); return true; }
        if (a === 'exp') {
            const pats = [...expSel].filter(k => k[0] === 't').map(k => k.slice(2)), scenes = [...expSel].filter(k => k[0] === 's').map(k => k.slice(2));
            api('nsfwk_pack_export', Object.assign({ patterns: JSON.stringify(pats), scenes: JSON.stringify(scenes) }, exp)).then(d => { packOut = d.json; toast('\uE05F ' + d.patterns + ' ' + T('Muster') + ', ' + d.scenes + ' ' + T('Szenen')); render(); }).catch(fail); return true;
        }
        if (a === 'copy_pack' && packOut) { copy(packOut); return true; }
        if (a === 'dl_pack' && packOut) { download('nexus-pack.json', packOut); return true; }
        if (a === 'prev') { if (!packIn.trim()) { toast(T('Erst ein Pack einfügen.'), true); return true; } api('nsfwk_pack_preview', { text: packIn }).then(d => { prev = d; render(); }).catch(e => { prev = null; fail(e); render(); }); return true; }
        if (a === 'imp' && prev) { api('nsfwk_pack_import', { text: packIn, confirm: prev.hash }).then(d => { toast(d.msg); prev = null; packIn = ''; if (window.NexusNsfw8 && window.NexusNsfw8.reload) window.NexusNsfw8.reload(); load(); }).catch(fail); return true; }
        if ((a === 'block_pack' || a === 'block_author') && prev) { api('nsfwk_block', a === 'block_pack' ? { hash: prev.hash, name: prev.pack.name } : { author: prev.pack.author, name: prev.pack.name }).then(d => { toast(d.msg); st.blocked = d.blocked; api('nsfwk_pack_preview', { text: packIn }).then(p => { prev = p; render(); }).catch(() => render()); }).catch(fail); return true; }
        if (a === 'report' && prev) { api('nsfwk_report', { hash: prev.hash, name: prev.pack.name, reason: val('kxWhy'), note: val('kxWhyNote') }).then(d => { toast(d.msg); copy(d.text); api('nsfwk_pack_preview', { text: packIn }).then(p => { prev = p; load(); }).catch(() => load()); }).catch(fail); return true; }
        if (a === 'unblock') { api('nsfwk_unblock', { i: b.dataset.i }).then(d => { st.blocked = d.blocked; toast(d.msg); render(); }).catch(fail); return true; }
        if (a === 'psave') {
            const data = { id }; document.querySelectorAll('#kxPartner [data-kxp][data-id="' + id + '"]').forEach(i => { data[i.dataset.kxp] = i.value; });
            api('nsfwk_partner_save', data).then(d => { st.partners = d.partners; toast(d.msg); render(); }).catch(fail); return true;
        }
        if (a === 'pdel') { (async () => { if (!(await UI.confirmAsk(T('Profil löschen?')))) return true; api('nsfwk_partner_del', { id }).then(d => { st.partners = d.partners; toast(d.msg); render(); }).catch(fail); return true; })(); return true; }
        if (a === 'pactive') { const on = b.getAttribute('aria-pressed') === 'true'; api('nsfwk_partner_active', { id: on ? '' : id }).then(d => { st.partners = d.partners; toast(d.msg); load(); }).catch(fail); return true; }
        if (a === 'rstart') { recSecs = Number(val('kxRecS')) || 60; api('nsfwk_rec_start', { src: recSrc, seconds: recSecs }).then(d => { st.rec = d.rec; done(d); }).catch(fail); return true; }
        if (a === 'rstop') { api('nsfwk_rec_stop', {}).then(d => { toast(d.msg); lastTl = d.timeline; st.rec = null; if (window.NexusNsfw8 && window.NexusNsfw8.reload) window.NexusNsfw8.reload(); load(); }).catch(e => { fail(e); st.rec = null; load(); }); return true; }
        if (a === 'rcancel') { api('nsfwk_rec_cancel').then(() => { st.rec = null; load(); }).catch(fail); return true; }
        if (a === 'redit') { openInEditor(lastTl); return true; }
        return true;
    }
    function onChange(e, render) {
        const el = e.target; rerender = render;
        if (el.dataset.kxc === 'play') { playSel = el.value; return true; }
        if (el.dataset.kxc === 'recsrc') { recSrc = el.value; render(); return true; }
        if (el.dataset.kxt) { tplSel[el.dataset.kxt] = el.checked; return true; }
        if (el.dataset.kxe) { if (el.checked) expSel.add(el.dataset.kxe); else expSel.delete(el.dataset.kxe); return true; }
        if (el.dataset.kxx) { exp[el.dataset.kxx] = el.value; return true; }
        if (el.dataset.kxi) { packIn = el.value; prev = null; return true; }
        if (el.dataset.kxn) {
            const id = el.dataset.id, row = el.closest('.kx-crow');
            const status = row.querySelector('[data-kxn="status"]').value, note = row.querySelector('[data-kxn="note"]').value;
            api('nsfwk_compat_note', { id, status, note }).then(d => { st.compat = d.compat; toast(T('Gespeichert.')); }).catch(fail); return true;
        }
        if (el.dataset.kxf === 'pack' && el.files && el.files[0]) {
            const f = el.files[0]; if (f.size > 100 * 1024) { toast(T('Pack zu groß (höchstens 100 KB).'), true); return true; }
            f.text().then(tx => { packIn = tx; prev = null; render(); }).catch(fail); return true;
        }
        if (el.dataset.kxr) return true;
        return false;
    }
    let rT = 0;
    function onInput(e) {
        const el = e.target;
        if (el.dataset.kxi) { packIn = el.value; return true; }
        if (el.dataset.kxx) { exp[el.dataset.kxx] = el.value; return true; }
        if (el.dataset.kxr === 'manual') { const now = Date.now(); if (now - rT < 80) return true; rT = now; api('nsfwk_virt_set', { level: el.value }).then(l => { if (st) { st.virt = l.virt; paint(l); if (!poll) watch(); } }).catch(fail); return true; }
        if (el.dataset.kxr === 'rec') { const now = Date.now(); if (now - rT < 80) return true; rT = now; api('nsfwk_rec_push', { v: el.value }).catch(() => {}); return true; }
        return false;
    }
    window.NexusKreativ = { html, onClick, onChange, onInput, reload: () => { st = null; check = null; prev = null; } };
})();

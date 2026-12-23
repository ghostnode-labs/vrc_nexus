/* VRC Nexus 9.4 – 🔞 18+-Zentrale (Unterseite „hub“ im 18+-Bereich, Aktionen n18_* in backend/nsfwhub.js):
 * gemeinsame Grenzen, Privatsphäre & Abgleich, Ein-Klick-Privat, Einverständnis je Funktion, Sicherheits-Prüfung,
 * Geräte-Kompatibilität, Export & Löschen, Regeln. Außerdem die Einverständnis-Karte, die der 18+-Bereich vor der
 * ersten Nutzung einer Funktion statt der Unterseite zeigt. Keine Inline-Skripte, Klicks über Delegation (data-n18). */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    let hs = null, loading = false, checks = null, compat = null, lastExport = null;
    /** Unterseite des 18+-Bereichs → Funktion mit eigener Einwilligung (Schutz-Seiten wie Grenzen/Fürsorge/Hilfe brauchen keine) */
    const SUB_FEAT = { main: 'basis', toys: 'toys', lust: 'toys', lab: 'toys', edit: 'toys', x3: 'toys', fun: 'toys', col: 'media', crea: 'kreativ', net: 'remote', phone: 'phone', couple: 'basis', lib: 'basis' };
    const card = (sz, title, inner, id) => '<div class="nc-card sz-' + sz + ' n18-card"' + (id ? ' id="' + id + '"' : '') + '><h4>' + title + '</h4>' + inner + '</div>';
    const when = t => (t ? new Date(t).toLocaleString(window.nxLoc ? window.nxLoc() : 'de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '');

    function load(render) {
        if (loading) return;
        loading = true;
        api('n18_state').then(d => { hs = d; }).catch(x => { hs = { error: x.message }; }).finally(() => { loading = false; if (render) render(); });
    }
    /** Braucht diese Unterseite noch ein Einverständnis? → Funktions-ID oder '' (Stand kommt mit nsfw_state als st.hub) */
    function needConsent(sub, st) {
        const f = SUB_FEAT[sub], c = st && st.hub && st.hub.consent;
        if (!f || !c) return '';
        if (!c.basis) return 'basis';
        return c[f] ? '' : f;
    }
    function featOf(id) { return hs && hs.feats ? hs.feats.find(f => f.id === id) : null; }
    /** Einverständnis-Karte vor der ersten Nutzung (Erklärung + bewusstes Bestätigen) */
    function consentHtml(id, render) {
        const f = featOf(id);
        if (!f) { load(render); return card('m', '18+ ' + esc(T('Einverständnis')), '<p class="small muted">…</p>'); }
        return card('l', f.icon + ' ' + esc(T(f.label)) + ' – ' + esc(T('bevor du startest')),
            '<p>' + esc(T(f.text)) + '</p>'
            + '<ul class="small n18-points"><li>' + esc(T('Nur mit Verified 18+ (auf deinem GhostNode-Profil) und eingeschaltetem NSFW.')) + '</li>'
            + '<li>' + esc(T('Panik, Stopp, Safeword und Ampel Rot gehen immer und sofort.')) + '</li>'
            + '<li>' + esc(T('Deine Grenzen aus der 18+-Zentrale gelten überall – andere Geräte können sie nur senken.')) + '</li>'
            + '<li>' + esc(T('Du kannst dein Einverständnis jederzeit in der 18+-Zentrale widerrufen – die Funktion ist dann sofort aus.')) + '</li></ul>'
            + '<label class="check"><input type="checkbox" data-n18c="' + esc(id) + '"> ' + esc(T('Ich habe das gelesen, bin volljährig und möchte diese Funktion nutzen.')) + '</label>'
            + '<div class="nc-row"><button type="button" class="btn btn-gold" data-n18="consent" data-f="' + esc(id) + '" disabled>\uE01F ' + esc(T('Einverstanden')) + '</button>'
            + '<button type="button" class="btn" data-nsub="hub">\uE04E ' + esc(T('18+-Zentrale öffnen')) + '</button></div>');
    }

    function html(render) {
        if (!hs) { load(render); return card('xl', '\uE04E ' + esc(T('18+-Zentrale')), '<p class="small muted">…</p>'); }
        if (hs.error) return card('xl', '\uE04E ' + esc(T('18+-Zentrale')), '<p class="bad small">\uE01E ' + esc(hs.error) + '</p><button type="button" class="btn btn-sm" data-n18="reload">' + esc(T('Erneut versuchen')) + '</button>');
        const l = hs.limits, h = [];
        // Kopf: eine hervorgehobene Aktion – Ein-Klick-Privat
        h.push(card('xl', '\uE04E ' + esc(T('18+-Zentrale')),
            '<p class="small">' + esc(T('Ein Ort für alles, was alle 18+-Funktionen gemeinsam betrifft: Grenzen, Privatsphäre, Einverständnis, Prüfung und deine Daten – gleich auf PC, Laptop, Uhr, Handy und Webseite.')) + '</p>'
            + '<div class="nc-row"><button type="button" class="btn btn-gold" data-n18="private_all">\uE05D ' + esc(T('Ein-Klick-Privat (alle Geräte)')) + '</button>'
            + (hs.private ? '<span class="small">\uE05D ' + esc(T('Privat-Modus ist an')) + '</span><button type="button" class="btn btn-sm" data-n18="private_off">' + esc(T('Hier beenden')) + '</button>' : '')
            + '<span class="small muted">' + esc(T('Privat-Modus hier, auf gekoppelten PCs, an der Uhr, am Handy und auf der Webseite – beendet wird je Gerät.')) + '</span></div>'));
        // Vorschläge anderer Geräte
        if (hs.pending.length) h.push(card('m', '\uE00D ' + esc(T('Vorschläge deiner anderen Geräte')),
            '<p class="small muted">' + esc(T('Ein anderes Gerät möchte etwas lockern. Das gilt erst, wenn du es hier bestätigst.')) + '</p>'
            + hs.pending.map(p => '<div class="nc-row n18-pend"><span class="small"><b>' + esc(p.label) + '</b> · ' + esc(p.device || '?') + ' · ' + esc(when(p.at)) + '</span>'
                + '<button type="button" class="btn btn-sm" data-n18="pend_yes" data-k="' + esc(p.key) + '">' + esc(T('Übernehmen')) + '</button>'
                + '<button type="button" class="btn btn-sm" data-n18="pend_no" data-k="' + esc(p.key) + '">' + esc(T('Ablehnen')) + '</button></div>').join('')));
        // Gemeinsame Grenzen
        const allowLbl = k => { const f = featOf(k); return f ? f.icon + ' ' + esc(T(f.label)) : esc(k); };
        h.push(card('m', '\uE03B ' + esc(T('Gemeinsame Grenzen')),
            '<label class="n18-range"><span class="small">' + esc(T('Höchst-Stärke für alle Quellen')) + '</span><input type="range" min="0" max="100" step="5" value="' + l.max_level + '" data-n18r="max_level" aria-label="' + esc(T('Höchst-Stärke für alle Quellen')) + '"><b>' + l.max_level + ' %</b></label>'
            + '<label class="n18-range"><span class="small">' + esc(T('Grenze für Fernsteuerung (Partner, Webseite)')) + '</span><input type="range" min="0" max="100" step="5" value="' + l.remote_max + '" data-n18r="remote_max" aria-label="' + esc(T('Grenze für Fernsteuerung (Partner, Webseite)')) + '"><b>' + l.remote_max + ' %</b></label>'
            + '<div class="n18-allow">' + hs.allow_keys.map(k => '<label class="check small"><input type="checkbox" data-n18a="' + esc(k) + '"' + (l.allow[k] ? ' checked' : '') + '> ' + allowLbl(k) + '</label>').join('') + '</div>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-n18="limits">\uE000 ' + esc(T('Grenzen speichern')) + '</button></div>'
            + '<p class="small muted">' + esc(T('Gilt in Spielzeug, Fernsteuerung, Uhr, Handy, Stream Deck, Chatbox, Sammlung, Kreativ, Sprache und Plugins. Was du hier ausschaltest, ist überall aus.')) + '</p>'));
        // Privatsphäre & Abgleich
        const mode = hs.strict_local ? 'strict' : hs.sync_on ? 'sync' : 'local';
        const rb = (v, label, sub) => '<label class="check small n18-mode"><input type="radio" name="n18mode" value="' + v + '" data-n18m="1"' + (mode === v ? ' checked' : '') + '> <span><b>' + esc(T(label)) + '</b><br><span class="muted">' + esc(T(sub)) + '</span></span></label>';
        h.push(card('m', '\uE026 ' + esc(T('Privatsphäre & Abgleich')),
            rb('local', 'Nur lokal (Standard)', 'Alles Intime bleibt verschlüsselt auf diesem Gerät. Die Cloud-Sicherung enthält es nur verschlüsselt.')
            + rb('sync', 'Zwischen meinen Geräten abgleichen', 'Ende-zu-Ende-verschlüsselt über deinen Einstellungs-Abgleich – der Server sieht nur Zufallsdaten. Andere Geräte dürfen nur senken.')
            + rb('strict', 'Streng lokal', 'Nichts verlässt dieses Gerät: kein Abgleich, und die Cloud-Sicherung lässt alle 18+-Daten weg.')
            + (mode === 'sync' && !hs.sync_ready ? '<p class="small bad">\uE01E ' + esc(T('Abgleich braucht die Dashboard-Verbindung und ein Abgleich-Passwort (Einstellungen → Abgleich).')) + '</p>' : '')));
        // Einverständnis
        h.push(card('l', '\uE01F ' + esc(T('Einverständnis je Funktion')),
            '<p class="small muted">' + esc(T('Vor der ersten Nutzung erklärt Nexus jede Funktion. Widerrufen schaltet sie sofort ab; Zustimmen gibt man an jedem Gerät selbst.')) + '</p>'
            + '<div class="n18-feats">' + hs.feats.map(f => '<details class="n18-feat"><summary><span>' + f.icon + ' ' + esc(T(f.label)) + '</span> '
                + (f.ok ? '<span class="small ok">\uE00C ' + esc(T('zugestimmt')) + (f.at ? ' · ' + esc(when(f.at)) : '') + '</span>' : '<span class="small muted">' + esc(f.revoked ? T('widerrufen') + (f.by ? ' (' + f.by + ')' : '') : T('noch offen')) + '</span>') + '</summary>'
                + '<p class="small">' + esc(T(f.text)) + '</p><div class="nc-row">'
                + (f.ok ? '<button type="button" class="btn btn-sm" data-n18="revoke" data-f="' + esc(f.id) + '">↩ ' + esc(T('Widerrufen')) + '</button>'
                    : '<label class="check small"><input type="checkbox" data-n18c="' + esc(f.id) + '"> ' + esc(T('gelesen und einverstanden')) + '</label><button type="button" class="btn btn-sm" data-n18="consent" data-f="' + esc(f.id) + '" disabled>' + esc(T('Zustimmen')) + '</button>')
                + '</div></details>').join('') + '</div>'));
        // Sicherheits-Prüfung
        h.push(card('m', '\uE029 ' + esc(T('Sicherheits-Prüfung')),
            '<p class="small muted">' + esc(T('Prüft, ohne etwas auszulösen: jede 18+-Funktion ist ohne Freigabe zu, der Privat-Modus sperrt Inhalte, und die Panik erreicht alle Empfänger.')) + '</p>'
            + '<button type="button" class="btn btn-sm" data-n18="check">▶ ' + esc(T('Jetzt prüfen')) + '</button>'
            + (checks ? '<ul class="n18-checks">' + checks.map(c => '<li class="small ' + (c.ok ? 'ok' : 'bad') + '">' + (c.ok ? '\uE00C ' : '\uE00B ') + esc(c.text) + '</li>').join('') + '</ul>'
                : hs.check ? '<p class="small ' + (hs.check.ok ? 'ok' : 'bad') + '">' + (hs.check.ok ? '\uE00C ' : '\uE00B ') + esc(T('Letzte Prüfung')) + ': ' + esc(when(hs.check.at)) + '</p>' : '')));
        // Geräte & Kompatibilität
        h.push(card('m', '\uE065 ' + esc(T('Geräte & Kompatibilität')),
            '<p class="small muted">' + esc(T('Prüft Intiface-Protokoll, Spielzeuge, Uhren und Partner-Verbindungen und sagt dir, was zu aktualisieren ist.')) + '</p>'
            + '<button type="button" class="btn btn-sm" data-n18="compat">▶ ' + esc(T('Geräte prüfen')) + '</button>'
            + (compat ? (compat.items.length ? '<ul class="n18-checks">' + compat.items.map(i => '<li class="small ' + (i.ok === 'ok' ? 'ok' : i.ok === 'old' ? 'bad' : 'muted') + '">' + (i.ok === 'ok' ? '\uE00C ' : i.ok === 'old' ? '\uE01E ' : '\uE021 ') + '<b>' + esc(i.name) + '</b> – ' + esc(i.text) + (i.fix ? '<br>→ ' + esc(i.fix) : '') + '</li>').join('') + '</ul>' : '<p class="small muted">' + esc(T('Keine Geräte verbunden.')) + '</p>') : '')));
        // Export & Löschen
        h.push(card('m', '\uE05F ' + esc(T('Export & Löschen')),
            '<p class="small muted">' + esc(T('Alle 18+-Daten dieses Geräts als verschlüsselte Datei – oder alles hier löschen. Webseiten-Daten verwaltest du auf GhostNode.')) + ' (' + hs.data_keys + ' ' + esc(T('Bereiche')) + ')</p>'
            + '<div class="nc-row"><input type="password" id="n18Pass" autocomplete="new-password" minlength="10" placeholder="' + esc(T('Export-Passwort (mind. 10 Zeichen)')) + '" aria-label="' + esc(T('Export-Passwort (mind. 10 Zeichen)')) + '" style="flex:1;min-width:0">'
            + '<button type="button" class="btn btn-sm" data-n18="export">\uE006 ' + esc(T('Exportieren')) + '</button></div>'
            + (lastExport ? '<p class="small ok">\uE00C ' + esc(lastExport) + '</p>' : '')
            + '<details class="n18-wipe"><summary class="small">\uE001 ' + esc(T('Alle 18+-Daten hier löschen')) + '</summary>'
            + '<p class="small">' + esc(T('Löst zuerst die Panik aus, dann werden Grenzen, Einwilligungen, Spielzeug-Einstellungen, Muster, Sammlung, Fürsorge und Partner-Schlüssel auf diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen – vorher exportieren, wenn du etwas behalten willst.')) + '</p>'
            + '<div class="nc-row"><input type="text" id="n18Wipe" autocomplete="off" placeholder="LÖSCHEN" aria-label="' + esc(T('Zum Bestätigen LÖSCHEN eintippen')) + '" style="flex:1;min-width:0"><button type="button" class="btn btn-sm btn-danger" data-n18="wipe">' + esc(T('Endgültig löschen')) + '</button></div>'
            + (hs.web_linked ? '<p class="small"><a href="' + esc(hs.data_url) + '" target="_blank" rel="noopener">\uE03D ' + esc(T('18+-Daten auf der Webseite exportieren oder löschen')) + ' ↗</a></p>' : '') + '</details>'));
        // Regeln
        h.push(card('s', '\uE044 ' + esc(T('Community-Regeln 18+')),
            '<p class="small">' + esc(T('Alle Regeln für 18+ an einem Ort: Einverständnis, Grenzen, Safewords, Melden.')) + '</p>'
            + '<a class="btn btn-sm" href="' + esc(hs.rules_url) + '" target="_blank" rel="noopener">' + esc(T('Regeln lesen')) + ' ↗</a>'));
        // Plugins
        const pl = Object.entries(hs.plugins || {});
        h.push(card('s', '\uE05E ' + esc(T('Plugins mit 18+-Rechten')),
            (pl.length ? '<ul class="n18-checks">' + pl.map(([id, perms]) => '<li class="small"><b>' + esc(id) + '</b>: ' + perms.map(p => esc(p) + ' <button type="button" class="btn btn-sm" data-n18="plug_off" data-id="' + esc(id) + '" data-p="' + esc(p) + '" aria-label="' + esc(T('Recht entziehen')) + '">\uE00B</button>').join(' ') + '</li>').join('') + '</ul>'
                : '<p class="small muted">' + esc(T('Kein Plugin hat 18+-Rechte. Nur geprüfte Plugins können sie anfragen; du erlaubst sie je Plugin.')) + '</p>')));
        // Protokoll
        if (hs.log.length) h.push(card('s', '\uE044 ' + esc(T('Protokoll (nur hier)')), '<ul class="n18-log">' + hs.log.slice(0, 10).map(x => '<li class="small"><span class="muted">' + esc(when(x.at)) + '</span> ' + esc(x.text) + '</li>').join('') + '</ul>'));
        return h.join('');
    }

    const busy = new WeakSet();
    function run(b, act, data, render, after) {
        if (busy.has(b)) return;
        busy.add(b); b.disabled = true;
        return api(act, data || {}).then(d => { if (d && d.feats) hs = d; if (after) after(d); if (d && d.msg) toast(d.msg); if (window.NexusNsfw && window.NexusNsfw.refresh) window.NexusNsfw.refresh(); render(); })
            .catch(x => toast(x.message, true)).finally(() => { busy.delete(b); b.disabled = false; });
    }
    function onClick(e, render) {
        const b = e.target.closest('[data-n18]');
        if (!b || !b.closest('#nsfwBox')) return false;
        const a = b.dataset.n18, box = b.closest('#nsfwBox'), v = s => { const el = box.querySelector(s); return el ? el.value : ''; };
        if (a === 'reload') { hs = null; load(render); return true; }
        if (a === 'consent') { const c = box.querySelector('[data-n18c="' + b.dataset.f + '"]'); if (!c || !c.checked) { toast(T('Bitte zuerst bestätigen, dass du es gelesen hast.'), true); return true; } run(b, 'n18_consent', { feat: b.dataset.f, on: '1', confirm: '1' }, render); return true; }
        if (a === 'revoke') { (async () => { if (!(await UI.confirmAsk(T('Einverständnis widerrufen? Die Funktion wird sofort abgeschaltet.')))) return true; run(b, 'n18_consent', { feat: b.dataset.f, on: '0' }, render); return true; })(); return true; }
        if (a === 'private_all') { run(b, 'n18_private_all', { on: '1' }, render); return true; }
        if (a === 'private_off') { run(b, 'n18_private_all', { on: '0' }, render); return true; }
        if (a === 'pend_yes' || a === 'pend_no') { run(b, 'n18_pending', { key: b.dataset.k, accept: a === 'pend_yes' ? '1' : '0' }, render); return true; }
        if (a === 'limits') {
            const d = {};
            box.querySelectorAll('[data-n18r]').forEach(r => { d[r.dataset.n18r] = r.value; });
            box.querySelectorAll('[data-n18a]').forEach(c => { d['allow_' + c.dataset.n18a] = c.checked ? '1' : '0'; });
            run(b, 'n18_limits', d, render); return true;
        }
        if (a === 'check') { run(b, 'n18_selfcheck', {}, render, d => { checks = d.checks || []; }); return true; }
        if (a === 'compat') { run(b, 'n18_compat', {}, render, d => { compat = d.compat || { items: [] }; }); return true; }
        if (a === 'plug_off') { run(b, 'n18_plugin', { id: b.dataset.id, perm: b.dataset.p, on: '0' }, render); return true; }
        if (a === 'export') {
            const pass = v('#n18Pass');
            if (pass.length < 10) { toast(T('Das Export-Passwort braucht mindestens 10 Zeichen.'), true); return true; }
            run(b, 'n18_export', { pass }, render, d => {
                const bin = atob(d.data), u8 = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
                const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob([u8], { type: 'application/octet-stream' })); l.download = d.file; document.body.append(l); l.click(); l.remove();
                setTimeout(() => URL.revokeObjectURL(l.href), 3000);
                lastExport = d.file + ' (' + Math.round(d.size / 1024) + ' KB)';
                const p = box.querySelector('#n18Pass'); if (p) p.value = '';
            });
            return true;
        }
        if (a === 'wipe') { (async () => {
            if (v('#n18Wipe').trim().toUpperCase() !== 'LÖSCHEN') { toast(T('Zum Bestätigen LÖSCHEN eintippen.'), true); return true; }
            if (!(await UI.confirmAsk(T('Wirklich alle 18+-Daten auf diesem Gerät löschen?')))) return true;
            run(b, 'n18_wipe', { confirm: 'LÖSCHEN' }, render, () => { hs = null; checks = null; compat = null; });
            return true;
        })(); return true; }
        return false;
    }
    function onChange(e, render) {
        const c = e.target.closest('[data-n18c]');
        if (c && c.closest('#nsfwBox')) { const b = c.closest('.nc-card').querySelector('[data-n18="consent"][data-f="' + c.dataset.n18c + '"]'); if (b) b.disabled = !c.checked; return true; }
        const m = e.target.closest('[data-n18m]');
        if (m && m.checked) {
            const d = m.value === 'strict' ? { strict_local: '1', sync_on: '0' } : m.value === 'sync' ? { strict_local: '0', sync_on: '1' } : { strict_local: '0', sync_on: '0' };
            api('n18_privacy', d).then(x => { hs = x; toast(x.msg); render(); }).catch(x => { toast(x.message, true); render(); });
            return true;
        }
        return false;
    }
    function onInput(e) {
        const r = e.target.closest('input[type=range][data-n18r]');
        if (!r) return false;
        const lab = r.nextElementSibling; if (lab) lab.textContent = r.value + ' %';
        return true;
    }
    /** beim Verlassen der Seite / nach Panik Zustand vergessen (nichts 18+ im Speicher halten) */
    document.addEventListener('nexus-nsfw-off', () => { hs = null; checks = null; compat = null; lastExport = null; });
    window.NexusNsfw94 = { html, consentHtml, needConsent, onClick, onChange, onInput, reload: () => { hs = null; } };
})();

/* VRC Nexus – ℹ️ Über VRC Nexus (Mehr → Über): Version, System, Changelog der letzten Versionen, Danksagungen */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc;
    let n = 2, wantThanks = false;
    // kleines Markdown: **fett**, `code`, „- “-Listen, Absätze
    function md(src) {
        const lines = String(src || '').split('\n');
        let html = '', list = false;
        const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
        for (const raw of lines) {
            const l = raw.replace(/\s+$/, '');
            const li = /^\s*[-*] (.*)$/.exec(l);
            if (li) { if (!list) { html += '<ul>'; list = true; } html += '<li>' + inline(li[1]) + '</li>'; continue; }
            if (list && /^\s{2,}\S/.test(l)) { html = html.replace(/<\/li>$/, ' ' + inline(l.trim()) + '</li>'); continue; }
            if (list) { html += '</ul>'; list = false; }
            if (l.trim()) html += '<p>' + inline(l) + '</p>';
        }
        return html + (list ? '</ul>' : '');
    }
    function supHtml(list) {
        if (!(list || []).length) return '<p class="small muted">Noch keine – sei die erste Person auf der Liste!</p>';
        const g = {}; list.forEach(s => (g[s.tier || ''] = g[s.tier || ''] || []).push(s.name));
        return Object.keys(g).map(k => (k ? '<div class="ab-tier">' + esc(k) + '</div>' : '') + '<div class="ab-names">' + g[k].map(n => '<span>' + esc(n) + '</span>').join('') + '</div>').join('');
    }
    /** Unterstützer live nachladen (alle 12 h aktualisiert) */
    function liveSup() { UI.api('about_supporters').then(r => { const el = document.querySelector('#aboutBox .ab-sup-list'); if (el && r && r.live) el.innerHTML = supHtml(r.supporters); }).catch(() => {}); }
    function render(d) {
        const box = document.getElementById('aboutBox');
        if (!box) return;
        const up = d.update;
        box.innerHTML = '<div class="ab-head"><img src="icon.png" alt="" class="ab-logo"><div><h2>VRC Nexus</h2>'
            + '<p class="ab-ver">Version <b>' + esc(UI.ver(d.version)) + '</b> · ' + esc(d.platform) + (d.runtime.electron ? ' · Electron ' + esc(d.runtime.electron) + ' · Chromium ' + esc(d.runtime.chrome.split('.')[0]) : '') + '</p>'
            + '<p class="small">' + (up ? (up.available ? '\uE007 Version <b>' + esc(UI.ver(up.version)) + '</b> ist verfügbar' : '\uE00C Du hast die neueste Version.') + (up.checked ? ' <span class="muted">· zuletzt geprüft ' + esc(UI.ago(up.checked)) + '</span>' : '') : '') + '</p></div>'
            + '<div class="ab-upd" id="updBox"></div></div>'
            + '<div class="nc-grid ab-grid">'
            + '<div class="nc-card ab-log"><h4>\uE002 Was ist neu</h4>' + d.changelog.map((c, i) => '<section class="ab-v"><h3><span class="ab-tag' + (i === 0 ? ' now' : '') + '">' + esc(c.label || c.version) + (c.version === d.version ? ' · installiert' : '') + '</span> ' + esc(window.GN_Z.ohne(c.title)) + '</h3><div class="ab-body fmt" data-no-i18n>' + md(window.GN_Z.ohne(c.body)) + '</div></section>').join('')
            + (d.total > d.changelog.length ? '<button type="button" class="btn btn-sm" data-ab="more">Ältere Versionen anzeigen (' + (d.total - d.changelog.length) + ')</button>' : '')
            + ' <a class="nc-link" href="' + esc(d.repo) + '" target="_blank" rel="noopener">Alle Releases auf GitHub ↗</a>'
            + (d.patreon ? '<div class="ab-patreon"><a href="' + esc(d.patreon) + '" target="_blank" rel="noopener"><img src="img/patreon-banner.jpg" alt="VRC Nexus on Patreon"></a><div class="ab-pt-row"><span class="small">VRC Nexus ist kostenlos. Wenn dir die App gefällt, unterstütze die Entwicklung auf Patreon.</span><a class="btn ab-pt" href="' + esc(d.patreon) + '" target="_blank" rel="noopener">\uE02F Auf Patreon unterstützen</a></div>'
                + '<div class="ab-sup"><h4>\uE02F Unterstützer</h4><div class="ab-sup-list">' + supHtml(d.supporters) + '</div></div></div>' : '')
            + '</div>'
            + '<div class="nc-card"><h4>\uE021 Über die App</h4><p class="small">VRC Nexus ist ein Begleit-Programm für VRChat: Freunde & Orte, Spiel-Log, OSC-Steuerung, Chatbox, Spracheingabe & -ausgabe, Stream-Bot, Stream-Deck und mehr – Teil des GHOST-NODE-Dashboards.</p>'
            + (d.discord ? '<div class="ab-discord ab-discord-card"><a class="btn ab-dc" href="' + esc(d.discord) + '" target="_blank" rel="noopener">\uE03F Discord beitreten</a><span class="small muted">News zu jedem Update, Hilfe & Ideen – <code>' + esc(d.discord.replace(/^https:\/\//, '')) + '</code></span></div>' : '')
            + '<p class="small muted">Nicht offiziell mit VRChat Inc. verbunden. Die App nutzt die inoffizielle VRChat-API sparsam. Das Sitzungs-Cookie liegt verschlüsselt auf deinem Gerät; dein Passwort nur, wenn du „Passwort speichern“ wählst – dann verschlüsselt im Schlüsselspeicher des Systems.</p>'
            + (d.data ? '<p class="small">\uE043 Datenordner: <code>' + esc(d.data) + '</code></p>' : '')
            + '<h4 style="margin-top:12px">\uE02F Danke an</h4><ul class="small ab-credits">'
            + '<li><b>Electron</b>, <b>sql.js</b> – App-Grundlage & Datenbank</li><li><b>whisper.cpp</b> (ggml-org) – Spracherkennung</li><li><b>Piper</b> (rhasspy) – Sprachausgabe offline</li>'
            + '<li><b>Open-Meteo</b> – Wetterdaten</li><li><b>OpenVR</b> (Valve) – SteamVR-Overlay</li><li><b>DeepL</b>, <b>Google</b>, <b>Azure</b>, <b>ElevenLabs</b>, <b>OpenAI</b>, <b>Pulsoid</b>, <b>decapi.me</b> – optionale Dienste</li>'
            + '<li><b>libsignal</b> (Signal Foundation, AGPL-3.0) – Ende-zu-Ende-Verschlüsselung des Privat-Chats am PC</li>'
            + '<li>Ideen aus der Community: MagicChatbox, OscGoesBrrr, HRtoVRChat, TTS Voice Wizard – nur Ideen, eigene Umsetzung (VRCX: siehe unten)</li></ul>'
            + '<h4 style="margin-top:12px" id="abThanks">\uE05E Fremdcode & Lizenzen</h4><ul class="small ab-credits">'
            + '<li><b>VRCX</b> (vrcx-team, MIT, © 2019-2026 pypy and individual contributors) – Live-Verbindung, QR-Anmeldung, Tag-Chips, Profil-Dekorationen; Instanz-/Gruppen-Fenster angelehnt</li>'
            + '<li><b>qrcode-generator 1.4.4</b> (Kazuhiko Arase, MIT) – QR-Code der Anmeldung</li></ul>'
            + '<p class="small"><button type="button" class="btn btn-sm" data-ab="lic">Lizenzen anzeigen</button> <span class="muted">Auf den betroffenen Seiten steht oben rechts ein ⓘ mit der Herkunft.</span></p>'
            + '<h4 style="margin-top:12px">\uE03A Credits</h4><ul class="small ab-credits ab-team">'
            + '<li><b data-no-i18n>xXLoonaXx</b> – <span>Idee, Design & Projektleitung</span> <span class="muted">(GhostNode Labs)</span></li>'
            + '<li><b data-no-i18n>Claude (Anthropic)</b> – <span>Entwicklung & Programmierung</span></li>'
            + '<li><b data-no-i18n>Signal Foundation</b> – <span>libsignal (AGPL-3.0) als verwendete Bibliothek</span></li></ul>'
            + '<h4 style="margin-top:12px">\uE051 Lizenz & Quellcode</h4>'
            + '<p class="small">VRC Nexus ist freie Software unter der GNU Affero General Public License, Version 3 (AGPL-3.0-only). Du darfst die App nutzen, weitergeben und verändern – veränderte Fassungen müssen unter derselben Lizenz mit Quellcode weitergegeben werden.</p>'
            + '<p class="small">Es gibt keinerlei Gewährleistung – Einzelheiten stehen im Lizenztext.</p>'
            + '<p class="small"><a class="nc-link" href="' + esc(d.source || 'https://github.com/ghostnode-labs/vrc_nexus') + '" target="_blank" rel="noopener">Quellcode auf GitHub ↗</a>'
            + (d.sourceTag ? ' · <a class="nc-link" href="' + esc(d.sourceTag) + '" target="_blank" rel="noopener">Quellcode dieser Version ↗</a>' : '')
            + ' · <a class="nc-link" href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener">Lizenztext (AGPL-3.0) ↗</a></p>'
            + '<h4 style="margin-top:12px">\uE06A Design-System</h4><p class="small">Gleiche Farben, Schrift und Bausteine wie die GhostNode-Webseite. <button type="button" class="btn btn-sm" data-ab="design">\uE06A Design-System öffnen</button></p></div>'
            + '</div>';
        if (wantThanks) { wantThanks = false; const t = document.getElementById('abThanks'); if (t) t.scrollIntoView({ block: 'start' }); }
        window.dispatchEvent(new Event('nexus-about'));   // Update-Knopf/-Hinweis rechts im Kopf füllen
        if (d.patreon) liveSup();
    }
    function load() { return UI.api('about', { n }).then(render).catch(e => { const b = document.getElementById('aboutBox'); if (b) b.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message) + '</div>'; }); }
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-ab]');
        if (!b || !b.closest('#aboutBox')) return;
        if (b.dataset.ab === 'lic') return window.NexusCredits && window.NexusCredits.showLicenses();
        if (b.dataset.ab === 'more') { n = 50; return load(); }
        if (b.dataset.ab === 'design') return UI.tab('design');   // 9.4: Entwickler-Seite mit allen Bausteinen
        if (b.dataset.ab === 'check') return UI.api('update_check').then(d => { UI.toast(d.msg || 'Geprüft.'); load(); }).catch(er => UI.toast('\uE01E ' + er.message, true));
        if (b.dataset.ab === 'update') { const u = document.getElementById('updSec'); if (u) u.scrollIntoView({ behavior: 'smooth' }); return; }
    });
    window.NexusAbout = { open() { n = 2; load(); }, thanks() { const t = document.getElementById('abThanks'); if (t) t.scrollIntoView({ block: 'start' }); else wantThanks = true; } };
})();

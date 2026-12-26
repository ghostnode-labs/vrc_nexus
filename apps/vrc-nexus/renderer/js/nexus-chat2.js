/* VRC Nexus 9.5.2 – 💬 Chat-System neu: Unterhaltungen stehen rechts in der Leiste („Zuletzt im Chat“), die offene Unterhaltung ist ein Reiter
 * „💬 Chat“ im Profilfenster (Gruppen-Chats und Werkzeuge in einem eigenen Fenster zwischen den Leisten). Nur die Oberfläche: Verschlüsselung,
 * Schlüssel und alle Aktionen (chat_* in backend/chat.js) bleiben unverändert. Diese Datei enthält die komplette Chat-Oberfläche
 * (vorher in nexus-community.js) – eigene Umsetzung. Alle Klicks laufen über data-Attribute (keine Inline-Handler, CSP).
 * API: NexusChat.openWith(userOrGroupId) · listHtml(opts) · pageHtml() · mountPane(pane, user) · openWindow(kind, uid) · unread() · onChange(fn)
 * 9.9: 🎙 Sprach-Nachrichten (renderer/js/nexus-chatvoice.js) · Personen ohne Nexus: Text wartet verschlüsselt auf diesem Gerät,
 *   Nachrichten-Anfragen (annehmen / ablehnen / blockieren / melden) und Blockliste.
 * Geräteprüfung (backend/chattrust.js): Hinweise mit Entscheidung bei neuen Geräten – eigene („Das bin ich“ / „Entfernen“) und die von Kontakten. */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = (a, d) => UI.api(a, d), toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const ls = { get(k, d) { try { const v = localStorage.getItem('nxc:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('nxc:' + k, JSON.stringify(v)); } catch (e) { /* egal */ } } };
    const md = t => (window.NexusMD ? window.NexusMD.render(t) : esc(t).replace(/\n/g, '<br>'));
    const S = { list: null, setup: null, unread: 0, err: '', uid: '', open: null, view: '', reply: null, editing: null, showSafety: false, showMembers: false,
        favs: null, devs: null, pair: null, pairHist: false, removed: false, prefs: null, host: null, draft: '', busy: false, hidePrev: ls.get('hidePrev', false), lastN: -1, reqs: [], reqErr: '', blocks: null, own: [], own0: 0 };
    const subs = [], probes = [];
    const isGroup = id => /^g:/.test(String(id));
    /** eigene VRChat-ID? Ein Chat mit sich selbst wird nicht angeboten (Klick auf den eigenen Namen in Räumen/Leiste, eigene ID im Feld „Neuer Chat“) */
    const isSelf = id => { const me = UI.state && UI.state() && UI.state().me; return !!(me && me.id && id && String(me.id).toLowerCase() === String(id).toLowerCase()); };
    const friends = () => (UI.state && UI.state() && UI.state().friends) || [];
    const friendOf = id => friends().find(f => f.id === id);
    const nameOf = (id, c) => { const f = friendOf(id); return (c && c.name) || (f && f.name) || String(id).slice(0, 13) + '…'; };
    const emit = () => subs.forEach(fn => { try { fn(); } catch (e) { /* egal */ } });
    const snip = m => m.deleted ? T('gelöscht') : m.img ? '\uE045 ' + (m.text || T('Bild')) : m.voice ? '\uE04B ' + T('Sprach-Nachricht') : m.hr ? '\uE02F ' + m.hr + ' bpm' : String(m.text || '').replace(/\s+/g, ' ').slice(0, 80);
    /** Vorschau nur, wenn nicht ausgeschaltet, kein Privat-Modus (mit Ausblenden) und nichts aus dem 18+-Bereich (🔞 wird nie in Vorschauen gezeigt) */
    const previewOn = () => !S.hidePrev && !document.body.classList.contains('nx-priv-hide');
    const previewOf = c => {
        if (!c.last) return '';
        if (!previewOn()) return '\uE026 ' + T('Vorschau aus');
        if (/🔞/.test(String(c.last.text || ''))) return '\uE026 ' + T('Nachricht');
        return (c.last.me ? T('Du') + ': ' : '') + snip(c.last).slice(0, 60);
    };
    const total = () => S.list ? S.list.reduce((n, c) => n + (c.unread || 0), 0) : S.unread;
    const sideVisible = () => { const b = document.body, s = document.getElementById('friendSide'); return b.classList.contains('fside-on') && !b.classList.contains('fside-mini') && !!(s && s.getClientRects().length); };

    // ---------- Nachrichten ----------
    function msgHtml(m, o, plain) {
        const when = new Date(m.at).toLocaleString(window.nxLoc ? nxLoc() : 'de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        const conv = o ? o.uid : '';
        let body = m.deleted ? '<i class="muted">\uE001 ' + esc(T('Nachricht gelöscht')) + '</i>' : '';
        if (!m.deleted) {
            if (m.unsure) body += '<p class="small bad">' + esc(T('Absender nicht eindeutig: Der Schlüssel dieser Nachricht wurde auch unter einem anderen Namen geschickt.')) + '</p>';
            if (o && o.group && !m.me && !m.sys && m.from) body += '<b class="ch-from">' + esc((o.names || {})[m.from] || nameOf(m.from)) + '</b>';
            if (m.reply) body += '<div class="ch-quote">↩ ' + esc(m.reply.text || T('gelöscht')) + '</div>';
            if (m.img) body += '<a class="ch-img" href="nexus.php?chimg=' + esc(conv + ':' + m.id) + '" target="_blank" rel="noopener"><img src="nexus.php?chimg=' + esc(conv + ':' + m.id) + '" alt="" loading="lazy"></a>';
            if (m.hr) body += '<div class="ch-hr">\uE02F <b>' + m.hr + '</b> bpm</div>';
            if (m.voice && window.NexusChatVoice) body += o ? window.NexusChatVoice.msgHtml(m, conv, o) : '<div class="muted">\uE04B ' + esc(T('Sprach-Nachricht')) + '</div>';
            if (m.text) body += '<div class="md">' + md(m.text) + '</div>' + (window.NexusCards && !plain ? window.NexusCards.html(m.text) : '');
        }
        if (m.sys && (m.kind === 'cert' || m.kind === 'rev' || m.kind === 'hint')) body = '<div class="md">' + esc(m.tpl ? T(m.tpl).replace('{name}', () => m.name || '') : T(m.text)) + '</div>';   // Hinweise „bestätigtes Gerät dazu“ / „Gerät entfernt“
        const reacts = Object.entries(m.reacts || {}).map(([e, who]) => '<button type="button" class="ch-react' + (who.includes('me') ? ' on' : '') + '"' + (o ? ' data-chreact="' + esc(e) + '" data-ref="' + esc(m.id) + '"' : '') + '>' + e + (who.length > 1 ? ' ' + who.length : '') + '</button>').join('');
        const fav = o && (o.favs || []).includes(m.id), pin = o && (o.pins || []).includes(m.id);
        const b = (a, ic, tt, on) => '<button type="button" data-chact="' + a + '" data-ref="' + esc(m.id) + '" title="' + esc(T(tt)) + '"' + (on ? ' class="on"' : '') + '>' + ic + '</button>';
        const acts = !o || m.sys || m.deleted ? '' : '<span class="ch-acts">' + b('react', '\uE06E', 'Reagieren') + b('reply', '↩', 'Antworten') + (m.me && !m.img && !m.hr && !m.voice ? b('edit', '✎', 'Bearbeiten') : '')
            + b('pin', '\uE04E', 'Anheften', pin) + b('fav', '★', 'Merken', fav) + (m.me ? b('del', '\uE001', 'Löschen') : '') + '</span>';
        return '<div class="ch-msg' + (m.me ? ' me' : '') + (m.sys ? ' sys' : '') + (plain ? ' plain' : '') + '" data-mid="' + esc(m.id || '') + '">' + acts + body + (reacts ? '<div class="ch-reacts">' + reacts + '</div>' : '')
            + '<small>' + esc(when) + (m.edited && !m.deleted ? ' · ' + esc(T('bearbeitet')) : '')
            + (m.me && (m.missed || []).length && !m.deleted ? ' · <span class="ch-wfail">' + esc(T('Nicht erreicht:')) + ' ' + esc(m.missed.map(u => ((o || {}).names || {})[u] || nameOf(u)).join(', ')) + '</span>' : '')
            + (m.wait && !m.deleted ? ' · <span class="ch-wait" title="' + esc(T('Bleibt verschlüsselt auf diesem Gerät, bis die Person Nexus nutzt und deine Anfrage annimmt.')) + '">\uE02B ' + esc(T('wartet auf Zustellung')) + '</span>' : '')
            + (m.waitFail && !m.deleted ? ' · <span class="ch-wfail">\uE01E ' + esc(T(m.waitFail === 'cancel' ? 'zurückgezogen' : 'nicht zugestellt')) + '</span>' : '')
            + (m.me && !m.sys && !m.wait && !m.waitFail ? ' <span class="ch-tick' + (m.read ? ' read' : '') + '" title="' + esc(T(m.read ? 'gelesen' : 'gesendet')) + '">' + (m.read ? '✓✓' : '✓') + '</span>' : '') + '</small></div>';
    }

    // ---------- Geräteprüfung ----------
    const devId = d => '<code data-no-i18n>' + esc((String(d).match(/.{1,4}/g) || []).join(' ')) + '</code>';
    const devDate = x => (x ? ' · ' + esc(T('eingerichtet')) + ' ' + esc(new Date(x * 1000).toLocaleDateString(window.nxLoc ? nxLoc() : 'de-DE')) : '');
    const devBtn = (a, id, l, cls) => '<button type="button" class="btn btn-sm' + (cls ? ' ' + cls : '') + '" ' + a + '="' + esc(id) + '">' + l + '</button>';
    const ownBtns = (id, yes) => (yes ? devBtn('data-chdevme', id, '\uE00C ' + esc(T('Das bin ich')), 'btn-gold') : '') + devBtn('data-chdevrm', id, '\uE001 ' + esc(T('Entfernen')), 'btn-danger');
    /** eigene Geräte, die auf eine Entscheidung warten */
    function ownHtml(items) {
        if (!(items || []).length) return '';
        const txt = { new: T('Ein neues Gerät ist für deinen Chat angemeldet. Bist du das? Bis du es bestätigst, bekommt es keine Kopien deiner Nachrichten. Vergleiche die Kennung mit der auf dem anderen Gerät (Chat → Geräte).'),
            back: T('Ein Gerät, das du entfernt hast, hat sich wieder angemeldet. Es bekommt keine Kopien. Warst du das nicht, ändere das Passwort deiner GhostID.'),
            down: T('Dieses Gerät bietet das Signal-Protokoll plötzlich nicht mehr an. Bis du entscheidest, bekommt es keine Kopien.'),
            nokey: T('Für dieses Gerät gibt es gerade keine prüfbaren Schlüssel. Nexus versucht es bei der nächsten Nachricht wieder.'),
            bad: T('Die Schlüssel dieses Geräts passen nicht zusammen. Es bekommt keine Kopien.') };
        const old = T('Dieses Gerät nutzt deinen Chat schon. Eigene Geräte bestätigst du einmal selbst: Gehört es dir? Bis dahin bekommt es keine Kopien deiner Nachrichten. Vergleiche die Kennung mit der auf dem anderen Gerät (Chat → Geräte).');
        return '<div class="nc-card ch-reqs" role="region" aria-label="' + esc(ownTitle(items)) + '"><b>\uE05B ' + esc(ownTitle(items)) + '</b>' + items.map(x => '<div class="ch-req"><p class="small">' + esc(x.old ? old : txt[x.why] || txt.bad) + '</p><span class="small">' + devId(x.device) + devDate(x.created) + '</span><div class="nc-row">'
            + (x.why === 'down' ? devBtn('data-chdevwk', x.device, esc(T('Trotzdem senden'))) : '') + ownBtns(x.device, x.why === 'new' || x.why === 'back') + '</div></div>').join('') + '</div>';
    }
    /** „neu“ steht nur da, wenn wirklich ein Gerät dazugekommen ist */
    const ownTitle = items => T(items.some(x => (x.why === 'new' && !x.old) || x.why === 'back') ? 'Neues eigenes Gerät' : items.some(x => x.why === 'new') ? 'Eigenes Gerät bestätigen' : 'Gerät prüfen');
    /** Geräte des Gegenübers, an die gerade nichts geht */
    function peerHtml(tr) {
        const items = (tr && tr.items) || [];
        if (!items.length) return '';
        const txt = { new: T('Diese Person hat ein neues Gerät. Du hattest sie verifiziert – deshalb geht an dieses Gerät erst etwas, wenn du es annimmst. Frag am besten kurz auf einem anderen Weg nach oder vergleiche die Sicherheitsnummer.'),
            down: T('Ein Gerät dieser Person bietet das Signal-Protokoll plötzlich nicht mehr an. Das kann an einem Update liegen – oder jemand will die Verschlüsselung schwächen. Bis du entscheidest, geht an dieses Gerät nichts.'),
            bad: T('Die Schlüssel dieses Geräts passen nicht zusammen. Zur Sicherheit geht an dieses Gerät nichts. Bleibt das so, soll die Person es unter Chat → Geräte entfernen und den Chat neu einrichten.'),
            nokey: T('Für dieses Gerät gibt es gerade keine prüfbaren Schlüssel. Nexus versucht es bei der nächsten Nachricht wieder.') };
        return '<div class="nc-card ch-reqs" role="region" aria-label="' + esc(T('Gerät prüfen')) + '"><b>\uE01E ' + esc(T('Gerät prüfen')) + '</b>' + items.map(x => '<div class="ch-req"><p class="small">' + esc(txt[x.why] || txt.bad) + '</p><span class="small">' + devId(x.device) + devDate(x.created) + '</span>'
            + (x.why === 'new' ? '<div class="nc-row">' + devBtn('data-chtry', x.device, '\uE00C ' + esc(T('Annehmen')), 'btn-gold') + devBtn('data-chtrn', x.device, esc(T('Nicht annehmen'))) + '</div>' : x.why === 'down' ? '<div class="nc-row">' + devBtn('data-chtrw', x.device, esc(T('Trotzdem senden'))) + '</div>' : '') + '</div>').join('')
            + (tr.held ? '<p class="small muted">' + esc(T('Wartende Nachrichten von diesem Gerät')) + ': ' + tr.held + '</p>' : '') + '</div>';
    }

    /** offene Unterhaltung (Kopf, Hinweise, angeheftet, Verlauf, Eingabe) */
    // ---------- Browser koppeln (backend/chatpair.js) ----------
    /** die App zeigt Code und QR, der Browser zeigt die Zahl, und sie wird HIER eingetippt (ohne Symbole, wie von der Besitzerin gewünscht) */
    const pairLive = p => !!p && ['code', 'connect', 'number', 'sending'].includes(p.step);
    const btn = (attr, label, cls) => '<button type="button" class="btn btn-sm' + (cls ? ' ' + cls : '') + '" ' + attr + '="1">' + esc(T(label)) + '</button>';
    const note = text => '<p class="small ch-pairnote" role="note">' + esc(T(text)) + '</p>';
    function qrSvg(rows) {
        const q = 4, size = rows.length + q * 2;
        let d = '';
        rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] === '1') d += 'M' + (x + q) + ' ' + (y + q) + 'h1v1h-1z'; });
        return '<svg class="ch-qr" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges" role="img" aria-label="' + esc(T('QR-Code zum Koppeln')) + '"><rect width="' + size + '" height="' + size + '" fill="#ffffff"/><path d="' + d + '" fill="#000000"/></svg>';
    }
    const leftText = p => T('Noch gültig') + ': ' + Math.floor(p.expires_in / 60) + ':' + String(p.expires_in % 60).padStart(2, '0');
    function pairHtml() {
        const p = S.pair || { step: 'none' };
        const head = '<h4>' + esc(T('Browser koppeln')) + '</h4>';
        const warn = note('Kopple nur, wenn du gerade selbst im Browser koppelst. Diesen Code bekommt nur dein eigener Browser – niemand vom Team fragt danach.');
        const left = pairLive(p) ? '<p class="small muted" data-chpairleft="1">' + esc(leftText(p)) + '</p>' : '';
        const cancel = '<div class="nc-row ch-pairbtns">' + btn('data-chpaircancel', 'Abbrechen') + '</div>';
        if (p.step === 'code') return head + warn + '<p class="small">' + esc(T('Öffne den Chat im Browser und gib dort diesen Code ein – oder scanne den QR-Code mit dem Handy.')) + '</p>' + qrSvg(p.rows)
            + '<p class="ch-paircode" data-no-i18n>' + esc(p.code) + '</p><p><a class="btn btn-sm btn-gold" href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">' + esc(T('Im Browser öffnen')) + '</a></p>' + left + cancel;
        if (p.step === 'connect') return head + warn + '<p role="status">' + esc(T('Browser verbunden – einen Moment …')) + '</p>' + left + cancel;
        if (p.step === 'number') return head + warn + '<form class="ch-pairform"><label class="small" for="chPairNum">' + esc(T('Tippe die sechsstellige Zahl ein, die dein Browser gerade zeigt.')) + '</label>'
            + '<input type="text" id="chPairNum" name="number" inputmode="numeric" autocomplete="off" maxlength="7" required><div class="nc-row ch-pairbtns"><button class="btn btn-sm btn-gold">' + esc(T('Bestätigen')) + '</button>' + btn('data-chpaircancel', 'Abbrechen') + '</div></form>'
            + (p.error ? '<p class="small bad" role="alert">' + esc(T(p.error)) + '</p>' : '') + left;
        if (p.step === 'sending') return head + '<p role="status">' + esc(T('Wird an den Browser übertragen …')) + '</p>' + note('Bleib in dieser Ansicht, bis der Browser fertig ist. Brichst du ab, wird er wieder abgelehnt.') + left + cancel;
        if (p.step === 'done') return head + '<p role="status">' + esc(T('Fertig. Der Browser ist jetzt ein bestätigtes eigenes Gerät.')) + '</p>'
            + (p.confirmed ? '' : note('Der Browser hat den Abschluss nicht bestätigt. Prüfe dort, ob der Chat eingerichtet ist.'))
            + (p.skipped ? note('Die Vertrauensliste war zu groß: Einige unverglichene Kontakte wurden nicht übertragen.') : '') + '<div class="nc-row ch-pairbtns">' + btn('data-chpairback', 'Zu den Geräten') + '</div>';
        return head + (p.error ? '<p class="small bad" role="alert">' + esc(T(p.error)) + '</p>' : '') + warn
            + '<label class="check small"><input type="checkbox" data-chpairhist="1"' + (S.pairHist ? ' checked' : '') + '> ' + esc(T('Auch den Textverlauf der letzten 30 Tage übertragen (nur auf deinem eigenen Rechner)')) + '</label>'
            + '<div class="nc-row ch-pairbtns">' + btn('data-chpairstart', 'Code anzeigen', 'btn-gold') + btn('data-chpairback', 'Zurück') + '</div>';
    }
    let pairTimer = null;
    function pairShow(d) {
        const before = S.pair || {};
        S.pair = d;
        if (S.view !== 'pair') return;
        // nur bei echtem Wechsel neu zeichnen (sonst ginge das Getippte verloren)
        const el = S.host && S.host.querySelector('[data-chpairleft]');
        if (before.step === d.step && before.error === d.error && before.tries_left === d.tries_left && el) el.textContent = leftText(d);
        else render();
    }
    function pairPoll() {
        clearTimeout(pairTimer);
        pairTimer = setTimeout(async () => {
            if (!pairLive(S.pair)) return;
            // Ansicht verlassen → Kopplung beenden (ein Code ohne Zuschauer soll nicht offen bleiben)
            if (S.view !== 'pair' || !live()) { S.pair = null; api('chat_pair_cancel').catch(() => {}); return; }
            try { pairShow(await api('chat_pair_state')); } catch (e) { /* beim nächsten Mal */ }
            pairPoll();
        }, 2000);
    }
    const pairFail = x => { toast(x.message, true); };

    function convHtml() {
        const o = S.open;
        if (!o) return '<p class="vx-empty">' + (S.err ? '\uE01E ' + esc(S.err) : esc(T('Lade …'))) + '</p>';
        const g = o.group;
        const gname = x => x.me ? T('Du') : (o.names || {})[x.uid] || nameOf(x.uid);
        const head = g
            ? '<div class="nc-row ch-head"><h4 style="margin:0">\uE03A ' + esc(g.name) + '</h4><button type="button" class="nc-link" data-chgmem="1" style="margin-left:auto">\uE03A ' + g.members.length + ' ' + esc(T('Mitglieder')) + '</button></div>'
            : '<div class="nc-row ch-head">' + (o.verified ? '<span class="vx-pill" style="--pc:#51e57e">\uE00C ' + esc(T('verifiziert')) + '</span>' : '')
                + (window.NexusVoice && o.ready ? '<button type="button" class="btn btn-sm" data-chcall="1" title="' + esc(T('Sprachanruf (Ende-zu-Ende-verschlüsselt)')) + '" style="margin-left:auto">\uE042 ' + esc(T('Anrufen')) + '</button>' : '')
                + '<button type="button" class="nc-link" data-chsafety="1"' + (window.NexusVoice && o.ready ? '' : ' style="margin-left:auto"') + '>\uE026 ' + esc(T('Sicherheitsnummer')) + '</button>'
                + '<button type="button" class="nc-link" data-chblock="' + esc(o.uid) + '" title="' + esc(T('Diese Person blockieren – ihre Nachrichten kommen nicht mehr an')) + '">\uE025 ' + esc(T('Blockieren')) + '</button></div>';
        const gmem = !g ? '' : ((g.pending || []).length ? '<p class="small" role="status">\uE01E ' + esc(T('Noch nicht allen mitgeteilt:')) + ' ' + esc(g.pending.join(', ')) + ' – ' + esc(T('Es wird weiter versucht, solange VRC Nexus läuft.')) + '</p>' : '') + (g.left ? '<p class="small bad">' + esc(T('Du bist nicht mehr in dieser Gruppe.')) + ' <button type="button" class="nc-link" data-chgleave="1">' + esc(T('Aus der Liste entfernen')) + '</button></p>' : '')
            + (S.showMembers && !g.left ? '<div class="tts-help ch-gmem">' + g.members.map(x => '<div class="nc-row"><button type="button" class="nc-link" data-chopen="' + esc(x.uid) + '"' + (x.me ? ' disabled' : '') + '>' + esc(gname(x)) + '</button>' + (x.admin ? ' <small class="muted">(' + esc(T('Admin')) + ')</small>' : '')
                + (g.is_admin && !x.me ? '<button type="button" class="nc-x" data-chgrm="' + esc(x.uid) + '" title="' + esc(T('Entfernen')) + '" style="margin-left:auto">✕</button>' : '') + '</div>').join('')
                + (g.is_admin ? '<form class="nc-row ch-gadd"><input type="text" name="add" placeholder="' + esc(T('VRChat-User-ID oder Profil-Link')) + '" style="flex:1"><button class="btn btn-sm">＋</button></form>'
                    + '<form class="nc-row ch-gren"><input type="text" name="name" maxlength="40" value="' + esc(g.name) + '" style="flex:1"><button class="btn btn-sm">' + esc(T('Umbenennen')) + '</button></form>' : '')
                + '<div class="nc-row"><button type="button" class="btn btn-sm btn-danger" data-chgleave="1">\uE01C ' + esc(T('Gruppe verlassen')) + '</button></div></div>' : '');
        const safety = !S.showSafety ? '' : '<div class="tts-help">'
            + ((o.signal || []).length ? '<b>\uE026 ' + esc(T('Signal-Sicherheitsnummer')) + '</b><br>' + o.signal.map(x => '<span class="small muted">' + esc(T('Dieses Gerät ↔ Gerät')) + ' ' + esc(x.device.slice(0, 6)) + (x.active ? ' · ' + esc(T('Signal-Protokoll aktiv')) : '') + '</span><br><code class="ch-sn">' + esc(x.number) + '</code><br>').join('')
                + '<span class="small">' + esc(T('Diese Nummer berechnet die Signal-Bibliothek (libsignal) – die Gegenseite sieht für dieses Gerätepaar dieselbe.')) + '</span><br><br><b>' + esc(T('Alle Geräte')) + '</b><br>' : '<b>' + esc(T('Sicherheitsnummer')) + '</b><br>')
            + '<code class="ch-sn">' + esc(o.safety || '–') + '</code><br>' + (o.safety_wait ? '<span class="small">\uE05B ' + esc(T('Entscheide zuerst über dein eigenes Gerät (oben im Chat) – danach steht hier die Nummer.')) + '</span><br>' : '') + '<span class="small">' + esc(T('Vergleicht die Nummer persönlich (z. B. in VRChat). Stimmt sie überein, liest niemand mit.')) + '</span>'
            + ((o.devices || []).length ? '<br><span class="small muted">' + o.devices.map(x => esc(x.device.slice(0, 6)) + ': ' + esc(x.proto === 'signal-v1' ? T('Signal-Protokoll (libsignal)') : T('Nexus-Protokoll'))).join(' · ') + '</span>' : '')
            + (o.devices || []).filter(x => x.st === 'no').map(x => '<div class="nc-row ch-req"><span class="small">' + esc(T('Abgelehnt')) + ': ' + devId(x.device) + '</span>' + devBtn('data-chtry', x.device, esc(T('Annehmen'))) + '</div>').join('')
            + '<div class="nc-row"><button type="button" class="btn btn-sm btn-gold"' + (o.safety ? '' : ' disabled') + ' data-chverify="1">\uE00C ' + esc(T('Stimmt überein')) + '</button></div></div>';
        const dis = o.ready ? '' : ' disabled', tdis = o.ready || o.can_wait ? '' : ' disabled';
        const vc = window.NexusChatVoice;
        const hint = ownHtml(o.own) + peerHtml(o.trust);
        return head + gmem + (hint ? '<div class="ch-hints" tabindex="0" role="group" aria-label="' + esc(T('Gerät prüfen')) + '">' + hint + '</div>' : '')
            + (o.changed ? '<div class="tts-help">\uE01E ' + esc(T('Die Schlüssel dieser Person haben sich geändert (neues Gerät oder neu eingerichtet). Vergleiche die Sicherheitsnummer, bevor du Vertrauliches schreibst.')) + ' <button type="button" class="btn btn-sm" data-chseen="1">' + esc(T('Verstanden')) + '</button></div>' : '') + safety
            + (!o.ready && !g && !o.can_wait ? '<p class="small bad">' + esc(T('Diese Person hat den Chat noch nicht eingerichtet (muss Community → Chat einmal öffnen).')) + '</p>' : '')
            + (!o.ready && !g && o.can_wait ? '<div class="tts-help ch-waitinfo">\uE02B <b>' + esc(T('Diese Person nutzt Nexus (noch) nicht.')) + '</b> '
                + esc(T('Deine Textnachricht bleibt verschlüsselt auf diesem Gerät. Zugestellt wird sie erst, wenn die Person Nexus nutzt, ihr VRChat-Konto über GhostNode verbindet und deine Anfrage annimmt – sonst verfällt sie nach 30 Tagen. GhostNode erfährt nur, dass du wartest, nie den Inhalt. Über VRChat wird nichts gesendet.'))
                + (o.waiting ? '<div class="nc-row"><span class="small muted">' + esc(T('Wartende Nachrichten')) + ': ' + o.waiting.count + '</span><button type="button" class="btn btn-sm" data-chwaitx="1" style="margin-left:auto">' + esc(T('Zurückziehen')) + '</button></div>' : '') + '</div>' : '')
            + ((o.pins || []).length ? '<div class="ch-pins">' + o.pins.map(id => (o.messages || []).find(m => m.id === id)).filter(Boolean).map(m => '<button type="button" class="ch-pin" data-chjump="' + esc(m.id) + '">\uE04E ' + esc(snip(m)) + '</button>').join('') + '</div>' : '')
            + '<div class="ch-msgs" tabindex="0" aria-label="' + esc(T('Nachrichten')) + '">' + ((o.messages || []).length ? o.messages.map(m => msgHtml(m, o)).join('') : '<p class="vx-empty small">' + esc(T('Noch keine Nachrichten – schreib etwas.')) + '</p>') + '</div>'
            + (S.reply ? '<div class="ch-replying">↩ ' + esc(T('Antwort auf')) + ': <i>' + esc(snip(S.reply)) + '</i><button type="button" class="nc-x" data-chreplyx="1" aria-label="' + esc(T('Abbrechen')) + '">✕</button></div>' : '')
            + (S.editing ? '<div class="ch-replying">✎ ' + esc(T('Nachricht bearbeiten')) + '<button type="button" class="nc-x" data-cheditx="1" aria-label="' + esc(T('Abbrechen')) + '">✕</button></div>' : '')
            + '<form class="ch-comp nc-row">' + (window.NexusMD ? window.NexusMD.toolbar() : '') + '<textarea name="text" rows="2" maxlength="4000" placeholder="' + esc(T('Verschlüsselte Nachricht …')) + '" aria-label="' + esc(T('Verschlüsselte Nachricht …')) + '" style="flex:1"' + tdis + '></textarea>'
            + '<label class="btn btn-sm" title="' + esc(T('Bild oder GIF senden (verschlüsselt)')) + '">\uE045<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" data-chimg="1" hidden' + dis + '></label>'
            + '<button type="button" class="btn btn-sm" data-chhr="1" title="' + esc(T('Aktuellen Puls teilen')) + '"' + dis + '>\uE02F</button>'
            + (vc ? vc.recHtml(o) : '')
            + '<button class="btn btn-sm btn-gold"' + tdis + '>' + esc(T(S.editing ? 'Speichern' : 'Senden')) + '</button></form>'
            + '<p class="small muted ch-e2e">\uE026 ' + esc(T('Ende-zu-Ende-verschlüsselt: Nur du und dein Gegenüber können die Nachrichten lesen – auch die GhostNode-Webseite nicht.')) + '</p>';
    }
    /** Werkzeug-Ansichten (Gemerkt, Neue Gruppe, Geräte, Anrufe) */
    function toolHtml() {
        const v = S.view;
        if (v === 'favs') return '<h4>★ ' + esc(T('Gemerkte Nachrichten')) + '</h4>' + (S.favs ? (S.favs.length ? S.favs.map(f => '<div class="ch-fav"><button type="button" class="nc-link" data-chopen="' + esc(f.conv) + '">' + esc(nameOf(f.conv, f)) + '</button>' + msgHtml(f.msg, null, true) + '</div>').join('') : '<p class="vx-empty">' + esc(T('Noch nichts gemerkt – bei einer Nachricht auf ★ tippen.')) + '</p>') : '<div class="vx-loading">…</div>');
        if (v === 'newgroup') {
            const fl = friends().slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
            return '<h4>\uE03A ' + esc(T('Neue Gruppe')) + '</h4><form class="ch-gnew"><label>' + esc(T('Gruppenname')) + '<input type="text" name="name" maxlength="40" required></label>'
                + '<label>' + esc(T('Mitglieder (VRChat-User-IDs oder Profil-Links, mit Komma getrennt)')) + '<textarea name="members" rows="2"></textarea></label>'
                + (fl.length ? '<div class="ch-gpick">' + fl.map(f => '<label class="check small"><input type="checkbox" name="pick" value="' + esc(f.id) + '"> ' + esc(f.name) + '</label>').join('') + '</div>' : '')
                + '<p class="small muted">\uE026 ' + esc(T('Gruppen sind Ende-zu-Ende-verschlüsselt: Jedes Mitglied bekommt die Schlüssel nur über die verschlüsselten 1:1-Verbindungen. Wird jemand entfernt, entstehen neue Schlüssel – ab dann liest die Person nichts mehr mit. Höchstens 50 Mitglieder.')) + '</p>'
                + '<button class="btn btn-gold">' + esc(T('Gruppe erstellen')) + '</button></form>';
        }
        if (v === 'voice') return '<h4>\uE042 ' + esc(T('Sprachanrufe')) + '</h4><div id="chVoiceSet"><div class="vx-loading">…</div></div>';
        if (v === 'blocks') return '<h4>\uE025 ' + esc(T('Blockiert')) + '</h4><p class="small muted">' + esc(T('Blockierte Personen können dir keine Nachrichten und keine Anfragen schicken. Sie erfahren nicht, dass du sie blockiert hast.')) + '</p>'
            + (S.blocks ? (S.blocks.length ? S.blocks.map(b => '<div class="nc-row ch-dev"><span><b data-no-i18n>' + esc(b.name || nameOf(b.uid)) + '</b>' + (b.reported ? ' <small class="muted">· ' + esc(T('gemeldet')) + '</small>' : '') + '</span><button type="button" class="btn btn-sm" data-chunblock="' + esc(b.uid) + '" style="margin-left:auto">' + esc(T('Aufheben')) + '</button></div>').join('')
                : '<p class="vx-empty">' + esc(T('Niemand blockiert.')) + '</p>') : '<div class="vx-loading">…</div>');
        if (v === 'pair') return pairHtml();
        if (v === 'devices') {
            const dl = x => esc(new Date(x * 1000).toLocaleDateString(window.nxLoc ? nxLoc() : 'de-DE'));
            return '<h4>\uE05B ' + esc(T('Meine Chat-Geräte')) + '</h4><p class="small muted">' + esc(T('Jedes Gerät hat eigene Schlüssel. Nachrichten gehen an alle aktiven Geräte. Entferne Geräte, die du nicht mehr nutzt.')) + '</p>'
                + (S.devs ? ((S.devs.own || []).some(x => x.why === 'new' && !x.old) ? '<div class="tts-help">\uE05B ' + esc(T('Ein neues Gerät ist für deinen Chat angemeldet. Bist du das? Bis du es bestätigst, bekommt es keine Kopien deiner Nachrichten. Vergleiche die Kennung mit der auf dem anderen Gerät (Chat → Geräte).')) + '</div>' : '') + S.devs.items.map(d => '<div class="nc-row ch-dev"><span>' + (d.current ? '\uE05A <b>' + esc(T('Dieses Gerät')) + '</b>' : '\uE05B ' + esc(T('Gerät'))) + ' ' + devId(d.device) + '<small> · ' + esc(T('eingerichtet')) + ' ' + dl(d.created)
                    + (d.last_seen ? ' · ' + esc(T('zuletzt aktiv')) + ' ' + dl(d.last_seen) : '') + (d.by ? ' · ' + esc(T('bestätigt durch Gerät')) + ' ' + devId(d.by.slice(0, 8)) : '') + '</small></span>' + (d.st && d.st !== 'ok' ? '<br><small class="bad">\uE01E ' + esc(T('bekommt keine Kopien')) + '</small>' : '') + (d.current ? '' : '<span class="nc-row" style="margin-left:auto">' + ownBtns(d.device, d.st === 'new' || d.st === 'no') + '</span>') + '</div>').join('') : '<div class="vx-loading">…</div>')
                + '<div class="nc-row ch-pairbtns">' + btn('data-chpair', 'Browser koppeln', 'btn-gold') + '</div>'
                + '<label class="check small" style="margin-top:12px"><input type="checkbox" data-chreceipts="1"' + (!S.prefs || S.prefs.receipts ? ' checked' : '') + '> ' + esc(T('Gelesen-Häkchen senden (die andere Seite sieht ✓✓, wenn du gelesen hast)')) + '</label>';
        }
        return '';
    }

    // ---------- Anzeige im Wirt (Profil-Reiter oder Fenster) ----------
    const live = () => !!(S.host && S.host.isConnected);
    const shown = () => live() && S.host.getClientRects().length > 0;
    function render(keepDraft) {
        if (!live()) return;
        const h = S.host, ta = h.querySelector('.ch-comp textarea');
        if (ta && !keepDraft) S.draft = ta.value;
        const focus = ta && document.activeElement === ta, old = h.querySelector('.ch-msgs');
        const atEnd = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 80, oldTop = old ? old.scrollTop : 0;
        const n = S.open && S.open.messages ? S.open.messages.length : 0;
        h.innerHTML = '<div class="ch-conv-card">' + (S.view ? '<div class="nc-row"><button type="button" class="btn btn-sm" data-chwinback="1">←</button></div>' + toolHtml() : convHtml()) + '</div>';
        const t2 = h.querySelector('.ch-comp textarea');
        if (t2) { t2.value = S.draft || ''; if (focus) { t2.focus(); t2.setSelectionRange(t2.value.length, t2.value.length); } }
        const m = h.querySelector('.ch-msgs');
        if (m) m.scrollTop = atEnd || n !== S.lastN ? m.scrollHeight : oldTop;
        S.lastN = n;
        if (S.view === 'voice' && window.NexusVoice) setTimeout(() => { const el = h.querySelector('#chVoiceSet'); if (el) window.NexusVoice.settings(el); }, 0);
    }
    function reset(uid) { S.uid = uid; S.open = null; S.reply = null; S.editing = null; S.showSafety = false; S.showMembers = false; S.draft = ''; S.err = ''; S.lastN = -1; }
    function loadConv() {
        if (!S.uid) return Promise.resolve();
        const uid = S.uid;
        return api('chat_open', { uid }).then(d => { if (S.uid !== uid) return; S.open = d; S.err = ''; render(); loadList(); }).catch(e => { S.err = e.message; S.open = null; render(); });
    }
    /** Profilfenster: Reiter „💬 Chat“ */
    function mountPane(pane, u) {
        if (isSelf(u.id)) { pane.innerHTML = '<p class="muted">' + esc(T('Das bist du selbst – einen Chat mit dir selbst gibt es nicht.')) + '</p>'; return; }
        if (S.host === pane && S.uid === u.id) { if (shown()) pane.querySelector('.ch-comp textarea') && pane.querySelector('.ch-comp textarea').focus(); return; }
        S.host = pane; S.view = ''; pane.classList.add('ch-host'); reset(u.id);
        pane.innerHTML = '<div class="vx-loading">…</div>';
        loadConv(); schedule();
    }
    /** eigenes Fenster (Gruppen-Chat, Werkzeuge) zwischen den Leisten */
    function openWindow(kind, uid) {
        UI.openModal('<div class="ch-win ch-host" id="chWin"></div>');
        S.host = document.getElementById('chWin'); S.view = kind === 'conv' ? '' : kind; reset(kind === 'conv' ? uid : '');
        if (kind === 'conv') { S.host.innerHTML = '<div class="vx-loading">…</div>'; loadConv(); }
        else toolLoad(kind);
        schedule();
    }
    function toolLoad(kind) {
        S.view = kind; render();
        if (kind === 'favs') api('chat_favs').then(d => { S.favs = d.items; render(); }).catch(x => toast(x.message, true));
        if (kind === 'blocks') api('chat_blocks').then(d => { S.blocks = d.items; render(); }).catch(x => toast(x.message, true));
        if (kind === 'devices') api('chat_devices').then(d => { S.devs = d; return api('chat_prefs'); }).then(d => { S.prefs = d.prefs; render(); }).catch(x => toast(x.message, true));
    }
    /** Eine Unterhaltung öffnen: Person → Profilfenster auf dem Chat-Reiter (auch Nicht-Freunde); Gruppe → Chat-Fenster */
    function openWith(id) {
        id = String(id || '').trim();
        if (!id) return;
        if (isGroup(id)) return openWindow('conv', id.toLowerCase());
        if (isSelf(id)) return UI.openUser ? UI.openUser(id) : undefined;   // eigener Name → nur das Profil, kein Selbst-Chat
        if (UI.openUser) UI.openUser(id, 'chat');
    }

    // ---------- Liste ----------
    function loadList(poll) {
        return api('chat_list', poll ? { poll: '1' } : {}).then(d => { S.list = d.items; S.setup = !d.removed; S.removed = !!d.removed; S.err = d.error || ''; S.reqs = d.requests || []; S.reqErr = d.requests_error || ''; S.own = d.own || []; emit(); }).catch(e => { S.err = e.message; emit(); });
    }
    function loadState() {
        return api('chat_state').then(d => { S.setup = !!d.setup; S.removed = !!d.removed; S.unread = d.unread || 0; if (d.error) S.err = d.error; return d; }).catch(() => ({ setup: false }));
    }
    function row(c) {
        const f = friendOf(c.uid), nm = nameOf(c.uid, c), live = window.NexusVoice && window.NexusVoice.peer && window.NexusVoice.peer() === c.uid;
        const av = c.group ? '<span class="fs-img ch-gav" aria-hidden="true">\uE03A</span>' : UI.img(f && f.image, 'fs-img', nm);
        return '<button type="button" class="fs-row ch-row' + (c.unread ? ' unread' : '') + '" data-chopen="' + esc(c.uid) + '">' + av
            + '<span class="fs-txt"><b data-no-i18n>' + esc(nm) + (c.group ? ' <small class="muted" style="display:inline">· ' + c.members + '</small>' : '') + (c.changed ? ' <span title="' + esc(T('Schlüssel geändert')) + '">\uE01E</span>' : c.verified ? ' <span title="' + esc(T('verifiziert')) + '">\uE00C</span>' : '')
            + (live ? ' <span title="' + esc(T('Anruf läuft')) + '">\uE042</span>' : '') + '</b><small data-no-i18n>' + esc(previewOf(c)) + '</small></span>'
            + (c.unread ? '<span class="vx-badge sm" aria-label="' + esc(T('ungelesen')) + '">' + c.unread + '</span>' : '') + '</button>';
    }
    function toolsHtml() {
        const b = (k, ic, l) => '<button type="button" class="btn btn-sm" data-chtool="' + k + '" title="' + esc(T(l)) + '">' + ic + ' <span>' + esc(T(l)) + '</span></button>';
        return '<div class="ch-tools2">' + b('favs', '★', 'Gemerkt') + b('newgroup', '\uE03A', 'Neue Gruppe') + b('devices', '\uE05B', 'Geräte') + b('blocks', '\uE025', 'Blockiert') + (window.NexusVoice ? b('voice', '\uE042', 'Anrufe') : '')
            + '<button type="button" class="btn btn-sm' + (S.hidePrev ? ' btn-gold' : '') + '" data-chprev="1" aria-pressed="' + (S.hidePrev ? 'true' : 'false') + '" title="' + esc(T('Vorschau der letzten Nachricht ein-/ausblenden')) + '">\uE032 <span>' + esc(T('Vorschau')) + '</span></button></div>';
    }
    function newHtml() {
        return '<form class="ch-new nc-row"><input type="text" name="uid" list="chNames" placeholder="' + esc(T('VRChat-User-ID, Profil-Link oder Name suchen')) + '" aria-label="' + esc(T('Neue Unterhaltung')) + '" autocomplete="off" style="flex:1;min-width:0">'
            + '<button class="btn btn-sm btn-gold" title="' + esc(T('Unterhaltung mit dieser ID starten')) + '">＋ <span>' + esc(T('Neue Unterhaltung')) + '</span></button></form>'
            + '<datalist id="chNames">' + friends().map(f => '<option value="' + esc(f.name) + '">').join('') + '</datalist>';
    }
    /** 9.9 Nachrichten-Anfragen von Personen, die dir geschrieben haben, bevor du Nexus genutzt hast (kein Inhalt sichtbar – der kommt erst nach dem Annehmen) */
    function reqHtml() {
        if (!(S.reqs || []).length) return '';
        const b = (from, a, l, cls) => '<button type="button" class="btn btn-sm' + (cls ? ' ' + cls : '') + '" data-chreq="' + a + '" data-from="' + esc(from) + '">' + esc(T(l)) + '</button>';
        return '<div class="nc-card ch-reqs" role="region" aria-label="' + esc(T('Nachrichten-Anfragen')) + '"><b>\uE008 ' + esc(T('Nachrichten-Anfragen')) + '</b><p class="small muted">' + esc(T('Diese Personen haben dir geschrieben, bevor du Nexus genutzt hast. Erst wenn du annimmst, schicken sie die Nachrichten Ende-zu-Ende-verschlüsselt.')) + '</p>'
            + S.reqs.map(r => '<div class="ch-req"><b data-no-i18n>' + esc(r.name || nameOf(r.from)) + '</b> <small class="muted" data-no-i18n>' + esc(String(r.from).slice(0, 13)) + '…</small>'
                + '<div class="nc-row">' + b(r.from, 'accept', 'Annehmen', 'btn-gold') + b(r.from, 'decline', 'Ablehnen') + b(r.from, 'block', 'Blockieren') + b(r.from, 'report', 'Melden', 'btn-danger') + '</div></div>').join('') + '</div>';
    }
    /** Liste „Zuletzt im Chat“: opts.q Suche, opts.noList nur Werkzeuge */
    function listHtml(opts) {
        opts = opts || {};
        const q = String(opts.q || '').trim().toLowerCase();
        let h = newHtml() + toolsHtml();
        if (opts.noList) return h;
        if (S.removed) return h + '<div class="nc-card" role="alert"><p class="small">' + esc(T('Dieses Gerät wurde aus deinem Chat entfernt. Die Schlüssel sind verworfen, der Verlauf bleibt. Richte den Chat neu ein, wenn du ihn hier wieder nutzen willst.')) + '</p>' + btn('data-chagain', 'Chat neu einrichten', 'btn-gold') + '</div>'
            + (S.list && S.list.length ? '<div class="ch-rows">' + S.list.map(row).join('') + '</div>' : '');
        if (S.setup === false) return h + '<div class="nc-card"><p class="small">' + esc(T('Der Chat ist auf diesem Gerät noch nicht eingerichtet. Beim Einrichten wird ein Geräte-Schlüssel erzeugt – nur du und dein Gegenüber können Nachrichten lesen.')) + '</p><button type="button" class="btn btn-sm btn-gold" data-chsetup="1">\uE026 ' + esc(T('Chat einrichten')) + '</button></div>';
        if (!S.list) return h + '<div class="fs-empty">' + (S.err ? '\uE01E ' + esc(S.err) : esc(T('Lade …'))) + '</div>';
        if ((S.own || []).length) h += '<div class="nc-card ch-reqs" role="region" aria-label="' + esc(ownTitle(S.own)) + '"><b>\uE05B ' + esc(ownTitle(S.own)) + '</b><div class="ch-req"><p class="small">' + esc(T('Bist du das? Bis du es bestätigst, bekommt es keine Kopien deiner Nachrichten.')) + '</p><div class="nc-row"><button type="button" class="btn btn-sm btn-gold" data-chtool="devices">' + esc(T('Gerät prüfen')) + '</button></div></div></div>';
        h += reqHtml();
        const list = S.list.filter(c => !q || nameOf(c.uid, c).toLowerCase().includes(q));
        return h + (list.length ? '<div class="ch-rows">' + list.map(row).join('') + '</div>' : '<p class="fs-empty">' + esc(T(q ? 'Keine Treffer.' : 'Noch keine Unterhaltungen.')) + '</p>')
            + (S.err ? '<p class="small bad">\uE01E ' + esc(S.err) + '</p>' : '');
    }
    /** Seite „Chat“ im linken Menü: bei sichtbarer Leiste nur Hinweis + Werkzeuge, sonst (schmal, Menü oben, Handy) die ganze Liste */
    function pageHtml() {
        const side = sideVisible();
        return '<div class="nc-card ch-page"><h4>\uE03F ' + esc(T('Privat-Chats')) + '</h4>'
            + (side ? '<p>' + esc(T('Deine Chats findest du rechts unter „Zuletzt im Chat“. Ein Klick öffnet das Profilfenster direkt auf dem Reiter „Chat“.')) + '</p><p><button type="button" class="btn btn-sm btn-gold" data-chsidetab="1">\uE03F ' + esc(T('Zuletzt im Chat öffnen')) + '</button></p>' + listHtml({ noList: true })
                : '<p class="small muted">' + esc(T('Ende-zu-Ende-verschlüsselt: Nur du und dein Gegenüber können die Nachrichten lesen – auch die GhostNode-Webseite nicht.')) + '</p>' + listHtml({ q: S.pageQ }))
            + '</div>';
    }

    // ---------- Abfrage im Hintergrund ----------
    let tm = null;
    /** was sich in der Ansicht einer Unterhaltung ändern kann */
    const look = o => (o ? JSON.stringify([o.messages, o.trust, o.own, o.safety, o.changed, o.verified]) : '');
    const listWatched = () => probes.some(p => { try { return p(); } catch (e) { return false; } });
    function schedule() {
        clearTimeout(tm);
        const fast = shown() || listWatched();
        tm = setTimeout(tick, fast ? 4000 : 15000);
    }
    async function tick() {
        try {
            if (!document.hidden) {
                const st = await loadState();
                if (st.voice_blocked && window.NexusChatVoice && window.NexusChatVoice.active()) window.NexusChatVoice.stop();   // 9.9: Panik/Privat von außen
                const watch = listWatched() || shown();
                if (st.setup && (watch || S.list === null || st.unread !== S.unread0 || (st.own_new || 0) !== S.own0)) await loadList(watch);
                S.unread0 = st.unread; S.own0 = st.own_new || 0;
                if (shown() && S.uid && !S.view && st.setup) {
                    const uid = S.uid;
                    await api('chat_open', { uid }).then(d => { if (S.uid !== uid) return; const old = look(S.open); S.open = d; if (look(d) !== old) render(); }).catch(() => {});
                } else if (S.uid && live() === false) { S.uid = ''; S.host = null; api('chat_blur').catch(() => {}); }
                emit();
            }
        } finally { schedule(); }
    }

    // ---------- Klicks ----------
    const after = d => { S.open = d; if (d && d.voice && d.voice.blocked && window.NexusChatVoice) window.NexusChatVoice.stop(); render(); loadList(); };
    async function onClick(e) {
        const t = e.target;
        const co = t.closest('[data-chopen]');
        if (co) { if (co.disabled) return; e.preventDefault(); return openWith(co.dataset.chopen); }
        const tool = t.closest('[data-chtool]');
        if (tool) { e.preventDefault(); return openWindow(tool.dataset.chtool); }
        if (t.closest('[data-chwinback]')) { if (pairLive(S.pair)) api('chat_pair_cancel').catch(() => {}); S.pair = null; S.view = ''; if (S.uid) { render(); return loadConv(); } UI.closeModal(); return; }
        if (t.closest('[data-chsidetab]')) { if (window.NexusSide && window.NexusSide.showChat) window.NexusSide.showChat(); return; }
        if (t.closest('[data-chprev]')) { S.hidePrev = !S.hidePrev; ls.set('hidePrev', S.hidePrev); emit(); return; }
        if (t.closest('[data-chagain]')) return api('chat_setup_again').then(d => { S.list = d.items; S.removed = false; S.setup = true; S.err = ''; toast(T(d.msg)); emit(); if (S.uid && !S.view) loadConv(); }).catch(pairFail);
        if (t.closest('[data-chsetup]')) { return loadList(true).then(() => { toast('\uE026 ' + T('Chat eingerichtet.')); }); }
        const rq = t.closest('[data-chreq]');
        if (rq) {
            const a = rq.dataset.chreq, from = rq.dataset.from;
            let note = '';
            if (a === 'block' && !(await UI.confirmAsk(T('Diese Person blockieren? Sie erfährt es nicht, kann dir aber nichts mehr schicken.')))) return;
            if (a === 'report') { note = await UI.ask(T('Was ist passiert? (optional, geht ans GhostNode-Team; die Person wird auch blockiert)'), { value: '' }); if (note === null) return; }
            return api('chat_request_answer', { from, answer: a, note }).then(d => { S.reqs = d.items || []; toast(T(d.msg || 'Gespeichert.')); emit(); if (a === 'accept') loadList(true); }).catch(x => toast(x.message, true));
        }
        if (!t.closest('.ch-host')) return;
        if (t.closest('[data-chpair]')) { S.view = 'pair'; S.pair = null; S.pairHist = false; render(); return; }
        if (t.closest('[data-chpairstart]')) return api('chat_pair_start', { history: S.pairHist ? '1' : '0' }).then(d => { pairShow(d); pairPoll(); }).catch(pairFail);
        if (t.closest('[data-chpaircancel]')) return api('chat_pair_cancel').then(pairShow).catch(pairFail);
        if (t.closest('[data-chpairback]')) { S.pair = null; return toolLoad('devices'); }
        const rm = t.closest('[data-chdevrm]');
        if (rm) { if (!(await UI.confirmAsk(T('Dieses Gerät aus dem Chat entfernen? Es bekommt dann keine Nachrichten mehr.')))) return; return api('chat_device_remove', { device: rm.dataset.chdevrm }).then(d => { S.devs = d; S.own = d.own || []; toast(T(d.msg)); if (S.uid && !S.view) loadConv(); else render(); emit(); }).catch(x => toast(x.message, true)); }
        const me = t.closest('[data-chdevme]');
        if (me) {
            if (!(await UI.confirmAsk(T('Ist das wirklich dein Gerät? Es bekommt dann Kopien aller neuen Nachrichten.')))) return;
            return api('chat_device_own', { device: me.dataset.chdevme }).then(d => { S.devs = d; S.own = d.own || []; toast(T(d.msg)); if (S.uid && !S.view) loadConv(); else render(); emit(); }).catch(x => toast(x.message, true));
        }
        const dw = t.closest('[data-chdevwk]');
        if (dw) { if (!(await UI.confirmAsk(T('An dieses Gerät mit dem Nexus-Protokoll senden? Die Nachrichten bleiben Ende-zu-Ende-verschlüsselt, nur ohne das Signal-Protokoll.')))) return; return api('chat_device_own', { device: dw.dataset.chdevwk, weak: '1' }).then(d => { S.devs = d; S.own = d.own || []; if (S.uid && !S.view) loadConv(); else render(); emit(); }).catch(x => toast(x.message, true)); }
        if (t.closest('[data-chseen]')) return api('chat_verify', { uid: S.uid, on: 'seen' }).then(after).catch(x => toast(x.message, true));
        const ty = t.closest('[data-chtry]'), tn = t.closest('[data-chtrn]'), tw = t.closest('[data-chtrw]');
        if (ty) return api('chat_trust', { uid: S.uid, device: ty.dataset.chtry, on: '1' }).then(after).catch(x => toast(x.message, true));
        if (tn) return api('chat_trust', { uid: S.uid, device: tn.dataset.chtrn, on: '0' }).then(after).catch(x => toast(x.message, true));
        if (tw) { if (!(await UI.confirmAsk(T('An dieses Gerät mit dem Nexus-Protokoll senden? Die Nachrichten bleiben Ende-zu-Ende-verschlüsselt, nur ohne das Signal-Protokoll.')))) return; return api('chat_trust', { uid: S.uid, device: tw.dataset.chtrw, weak: '1' }).then(after).catch(x => toast(x.message, true)); }
        const cr = t.closest('[data-chreact]'); if (cr) return api('chat_react', { uid: S.uid, ref: cr.dataset.ref, emoji: cr.dataset.chreact }).then(after).catch(x => toast(x.message, true));
        const ca = t.closest('[data-chact]');
        if (ca && S.open) {
            const ref = ca.dataset.ref, a = ca.dataset.chact, m = (S.open.messages || []).find(x => x.id === ref);
            if (a === 'react') return UI.popMenu(ca, (S.open.emoji || ['\uE02F', '\uE00C']).map(em => ({ label: em, fn: () => api('chat_react', { uid: S.uid, ref, emoji: em }).then(after).catch(x => toast(x.message, true)) })));
            if (a === 'reply') { S.reply = m; S.editing = null; render(); const ta = S.host.querySelector('.ch-comp textarea'); if (ta) ta.focus(); return; }
            if (a === 'edit') { S.editing = m; S.reply = null; S.draft = m.text || ''; render(true); const ta = S.host.querySelector('.ch-comp textarea'); if (ta) ta.focus(); return; }
            if (a === 'del') { if (!(await UI.confirmAsk(T('Nachricht für beide löschen?')))) return; return api('chat_delete', { uid: S.uid, ref }).then(after).catch(x => toast(x.message, true)); }
            if (a === 'pin') return api('chat_pin', { uid: S.uid, ref }).then(after).catch(x => toast(x.message, true));
            if (a === 'fav') return api('chat_fav', { uid: S.uid, ref }).then(after).catch(x => toast(x.message, true));
        }
        if (t.closest('[data-chreplyx]')) { S.reply = null; return render(); }
        if (t.closest('[data-cheditx]')) { S.editing = null; S.draft = ''; return render(true); }
        const cj = t.closest('[data-chjump]');
        if (cj) { const el = S.host.querySelector('.ch-msg[data-mid="' + CSS.escape(cj.dataset.chjump) + '"]'); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); } return; }
        if (t.closest('[data-chhr]')) return api('chat_hr', { uid: S.uid }).then(after).catch(x => toast(x.message, true));
        if (t.closest('[data-chgmem]')) { S.showMembers = !S.showMembers; return render(); }
        const grm = t.closest('[data-chgrm]');
        if (grm) { if (!(await UI.confirmAsk(T('Diese Person aus der Gruppe entfernen? Danach gibt es neue Schlüssel.')))) return; return api('chat_group_members', { uid: S.uid, remove: grm.dataset.chgrm }).then(after).catch(x => toast(x.message, true)); }
        if (t.closest('[data-chgleave]')) {
            if (!(await UI.confirmAsk(T('Gruppe verlassen? Der Verlauf wird auf diesem Gerät gelöscht.')))) return;
            return api('chat_group_leave', { uid: S.uid }).then(d => { S.list = d.items; S.uid = ''; S.open = null; toast(T(d.msg)); UI.closeModal(); emit(); }).catch(x => toast(x.message, true));
        }
        if (t.closest('[data-chcall]') && window.NexusVoice && S.open) { const o = S.open; return window.NexusVoice.call(o.uid, (o.names || {})[o.uid] || nameOf(o.uid)); }
        if (t.closest('[data-chsafety]')) { S.showSafety = !S.showSafety; return render(); }
        const bl = t.closest('[data-chblock]');
        if (bl) { if (!(await UI.confirmAsk(T('Diese Person blockieren? Sie erfährt es nicht, kann dir aber nichts mehr schicken.')))) return; return api('chat_block', { uid: bl.dataset.chblock, on: '1' }).then(d => toast(T(d.msg))).catch(x => toast(x.message, true)); }
        const ub = t.closest('[data-chunblock]');
        if (ub) return api('chat_block', { uid: ub.dataset.chunblock, on: '0' }).then(d => { S.blocks = d.items; toast(T(d.msg)); render(); }).catch(x => toast(x.message, true));
        if (t.closest('[data-chwaitx]')) { if (!(await UI.confirmAsk(T('Wartende Nachrichten zurückziehen? Sie werden nicht mehr zugestellt.')))) return; return api('chat_wait_cancel', { uid: S.uid }).then(after).catch(x => toast(x.message, true)); }
        if (t.closest('[data-chverify]')) return api('chat_verify', { uid: S.uid, safety: (S.open && S.open.safety) || '' }).then(d => { S.open = d; S.showSafety = false; render(); loadList(); toast(T('Als verifiziert markiert.')); }).catch(x => toast(x.message, true));
    }
    function onChange(e) {
        if (e.target.closest('[data-chpairhist]')) { S.pairHist = e.target.checked; return; }
        if (e.target.closest('[data-chreceipts]')) return api('chat_prefs', { receipts: e.target.checked ? '1' : '0' }).then(d => { S.prefs = d.prefs; toast(d.msg); }).catch(x => toast(x.message, true));
        if (e.target.closest('[data-chimg]') && e.target.files && e.target.files[0]) {
            const file = e.target.files[0], ta = S.host.querySelector('.ch-comp textarea'), body = new FormData();
            body.append('act', 'chat_img'); body.append('uid', S.uid); body.append('text', ta ? ta.value : ''); body.append('file', file);
            S.busy = true; toast('\uE045 ' + T('Bild wird verschlüsselt und gesendet …'));
            return fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body }).then(r => r.json()).then(d => { if (d.error) throw new Error(d.error); S.open = d; S.draft = ''; })
                .catch(x => toast(x.message, true)).finally(() => { S.busy = false; render(true); loadList(); });
        }
    }
    /** Name / ID / Profil-Link → Unterhaltung öffnen */
    function startWith(v) {
        v = String(v || '').trim();
        const id = v.replace(/^.*\/(usr_[0-9a-f-]{36}).*$/i, '$1');
        if (isSelf(id)) return toast(T('Das bist du selbst – einen Chat mit dir selbst gibt es nicht.'), true);
        if (/^(?:usr_[0-9a-f-]{36}|[0-9a-z]{10})$/i.test(id)) return openWith(id.toLowerCase());
        const q = v.toLowerCase(), hits = q ? friends().filter(f => String(f.name).toLowerCase() === q) : [];
        const part = hits.length ? hits : q ? friends().filter(f => String(f.name).toLowerCase().includes(q)) : [];
        if (part.length === 1) return openWith(part[0].id);
        if (part.length > 1) return UI.popMenu(document.querySelector('.ch-new button') || document.body, [{ head: T('Wen meinst du?') }].concat(part.slice(0, 12).map(f => ({ label: f.name, fn: () => openWith(f.id) }))));
        toast(T('Bitte eine VRChat-User-ID (usr_…), einen Profil-Link oder einen Freund aus der Liste wählen.'), true);
    }
    function onSubmit(e) {
        const f = e.target;
        if (!f.matches) return;
        if (f.matches('.ch-new')) { e.preventDefault(); const v = f.uid.value; f.reset(); return startWith(v); }
        if (!f.closest('.ch-host')) return;
        e.preventDefault();
        if (f.matches('.ch-gnew')) {
            const picks = [...f.querySelectorAll('input[name="pick"]:checked')].map(x => x.value), members = [f.members.value].concat(picks).filter(Boolean).join(',');
            S.busy = true;
            return api('chat_group_create', { name: f.name.value, members }).then(d => { S.view = ''; reset(d.uid); S.open = d; toast(T(d.msg)); loadList(); }).catch(x => toast(x.message, true)).finally(() => { S.busy = false; render(); });
        }
        if (f.matches('.ch-pairform')) return api('chat_pair_number', { number: f.number.value }).then(d => { pairShow(d); if (d.error) toast(T(d.error), true); pairPoll(); }).catch(pairFail);
        if (f.matches('.ch-gadd')) return api('chat_group_members', { uid: S.uid, add: f.add.value }).then(after).catch(x => toast(x.message, true));
        if (f.matches('.ch-gren')) return api('chat_group_members', { uid: S.uid, name: f.name.value }).then(d => { after(d); toast(T('Gespeichert.')); }).catch(x => toast(x.message, true));
        if (f.matches('.ch-comp')) {
            const text = f.text.value; if (!text.trim() || S.busy) return; S.busy = true;
            const ed = S.editing, rp = S.reply;
            const req = ed ? api('chat_edit', { uid: S.uid, ref: ed.id, text }) : rp ? api('chat_reply', { uid: S.uid, ref: rp.id, text }) : api('chat_send', { uid: S.uid, text });
            return req.then(d => { S.open = d; S.reply = null; S.editing = null; S.draft = ''; }).catch(x => { S.draft = text; toast(x.message, true); setTimeout(loadConv, 0); }).finally(() => { S.busy = false; render(true); loadList(); });
        }
    }
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('submit', onSubmit);
    // Strg+Enter sendet
    document.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.matches && e.target.matches('.ch-comp textarea')) { e.preventDefault(); const f = e.target.form; if (f && f.requestSubmit) f.requestSubmit(); } });
    document.addEventListener('input', e => { if (e.target.matches && e.target.matches('.ch-comp textarea')) S.draft = e.target.value; });

    if (window.NexusChatVoice) window.NexusChatVoice.init({ uid: () => S.uid, open: () => S.open, host: () => S.host, after, rerender: () => render(true), refresh: () => { if (S.uid && !S.view) loadConv(); } });
    schedule();
    window.NexusChat = {
        openWith, openWindow, mountPane, listHtml, pageHtml, previewOf,
        unread: total, onChange: fn => { subs.push(fn); }, watch: fn => { probes.push(fn); schedule(); },
        refresh: () => { if (shown() && S.uid && !S.view) loadConv(); }, load: () => loadState().then(st => (st.setup ? loadList(true) : null)),
        pageSearch: q => { S.pageQ = q; },
        state: () => S,
    };
})();

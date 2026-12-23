/* VRC Nexus 9.0 – neue Werkzeuge (eigene Umsetzung):
 *   🥽 SteamVR: Geräte (Headset, Controller, Tracker, Basisstationen) mit Akku/Laden/Verbindung, Controller/Tracker zum
 *      Wiederfinden vibrieren lassen, Render-Auflösung (Supersampling) schnell umstellen, Spielbereich-Größe, VR-FPS.
 *   ⏱ Stoppuhr & Timer: Countdown optional live in der VRChat-Chatbox (z. B. für Spiele/Events), Runden der Stoppuhr.
 *   🔤 Schrift-Generator: Text in Unicode-Schriften (fett, kursiv, Schreibschrift, Kreise …) – kopieren oder in die Chatbox.
 */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    let box = null, timer = null;
    const card = (title, inner, sz) => '<div class="nc-card' + (sz ? ' sz-' + sz : '') + '"><h4>' + title + '</h4>' + inner + '</div>';
    const fail = e => toast(e.message, true);

    // ======================= 🥽 SteamVR =======================
    const CLS = { hmd: ['\uE05D', 'Headset'], controller: ['\uE05C', 'Controller'], tracker: ['\uE04E', 'Tracker'], base: ['\uE057', 'Basisstation'], other: ['\uE022', 'Gerät'] };
    const batIcon = (b, chg) => chg ? '\uE065' : b < 0 ? '' : b <= 10 ? '\uE073' : '\uE073';
    async function vSteamVR() {
        let d;
        try { d = await api('svr_state'); } catch (e) { d = { running: false, status: e.message }; }
        const dv = d.devices, list = (dv && dv.list) || [];
        const devRow = x => {
            const [ic, nm] = CLS[x.cls] || CLS.other, b = Number(x.bat);
            const cls = b >= 0 ? (b <= 10 ? 'bad' : b <= (d.bat_warn || 20) ? 'warn' : 'ok') : '';
            return '<div class="nc-mrow' + (x.on ? '' : ' off') + '"><span class="t9-ic">' + ic + '</span><b>' + esc((x.role === 'left' ? T('Links') + ' · ' : x.role === 'right' ? T('Rechts') + ' · ' : '') + T(nm))
                + '</b><span class="small muted">' + esc([x.maker, x.model].filter(Boolean).join(' ')) + '</span>'
                + (b >= 0 ? '<span class="t9-bat ' + cls + '" title="' + esc(T('Akku')) + '"><i style="width:' + Math.max(3, b) + '%"></i><em>' + batIcon(b, x.chg) + ' ' + b + ' %</em></span>' : '<span class="small muted">' + (x.on ? '' : esc(T('getrennt'))) + '</span>')
                + (x.cls === 'controller' && x.on ? '<button type="button" class="btn btn-sm" data-t9="haptic" data-i="' + x.i + '" title="' + esc(T('Vibrieren lassen, um ihn wiederzufinden')) + '">\uE05B ' + esc(T('Finden')) + '</button>' : '')
                + (x.cls === 'tracker' && x.on ? '<button type="button" class="btn btn-sm" data-t9="find" data-i="' + x.i + '" title="' + esc(T('Blinkenden Ring im Headset über dem Tracker zeigen')) + '">\uE06B ' + esc(T('Finden')) + '</button>' : '') + '</div>';
        };
        const order = ['hmd', 'controller', 'tracker', 'base', 'other'];
        const sorted = list.slice().sort((a, b) => order.indexOf(a.cls) - order.indexOf(b.cls) || String(a.role).localeCompare(String(b.role)));
        const low = list.filter(x => x.on && x.bat >= 0 && x.bat <= (d.bat_warn || 20) && !x.chg);
        const ssPct = dv && dv.ss ? Math.round(dv.ss * 100) : 0;
        let h = card('\uE05D ' + esc(T('SteamVR-Geräte')), (d.running ? '' : '<p class="small warn">\uE01E ' + esc(T('Der SteamVR-Helfer läuft nicht')) + ' (' + esc(d.status || '') + '). ' + esc(T('SteamVR starten – die Werkzeuge verbinden sich automatisch.')) + '</p>')
            + (sorted.length ? '<div class="t9-devs">' + sorted.map(devRow).join('') + '</div>' : '<p class="small muted">' + esc(T('Noch keine Geräte gemeldet.')) + '</p>')
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-t9="refresh">⟳ ' + esc(T('Neu einlesen')) + '</button>' + (dv ? '<span class="small muted">' + esc(T('Stand')) + ' ' + new Date(dv.at).toLocaleTimeString(window.nxLoc ? nxLoc() : 'de-DE') + '</span>' : '') + '</div>', 'l');
        h += card('\uE073 ' + esc(T('Akkus')), low.length ? '<p class="warn">' + low.map(x => esc(T((CLS[x.cls] || CLS.other)[1])) + ' ' + x.bat + ' %').join(' · ') + '</p>' : '<p class="ok">\uE00C ' + esc(T('Alle Akkus in Ordnung.')) + '</p>'
            + '<p class="small muted">' + esc(T('Warnung als Hinweis ab')) + ' ' + (d.bat_warn || 20) + ' % ' + esc(T('und bei 10 % – einstellbar unter Einstellungen → VR.')) + '</p>', 's');
        h += card('\uE05A ' + esc(T('Render-Auflösung')), '<p class="small muted">' + esc(T('Supersampling von SteamVR – höher = schärfer, aber mehr Last. „Automatisch“ lässt SteamVR entscheiden.')) + '</p>'
            + (dv ? '<p><b>' + (dv.ss_manual ? ssPct + ' %' : esc(T('automatisch'))) + '</b>' + (dv.render ? ' <span class="small muted">· ' + dv.render[0] + ' × ' + dv.render[1] + ' ' + esc(T('pro Auge')) + '</span>' : '') + '</p>' : '')
            + '<div class="nc-row t9-ss">' + [50, 75, 100, 125, 150, 200].map(v => '<button type="button" class="chip' + (dv && dv.ss_manual && ssPct === v ? ' on' : '') + '" data-t9="ss" data-v="' + v / 100 + '">' + v + ' %</button>').join('')
            + '<button type="button" class="chip' + (dv && !dv.ss_manual ? ' on' : '') + '" data-t9="ss" data-v="auto">' + esc(T('automatisch')) + '</button></div>' + (d.ss_msg ? '<p class="small warn">' + esc(d.ss_msg) + '</p>' : ''), 'm');
        h += card('\uE002 ' + esc(T('Spielbereich')), dv && dv.area ? '<p><b>' + dv.area[0] + ' × ' + dv.area[1] + ' m</b> <span class="small muted">(' + Math.round(dv.area[0] * dv.area[1] * 10) / 10 + ' m²)</span></p><p class="small muted">' + esc(T('Größe laut SteamVR-Raumeinrichtung.')) + '</p>' : '<p class="small muted">' + esc(T('Kein Spielbereich eingerichtet (z. B. nur Sitzen/Stehen).')) + '</p>', 's');
        set(h);
    }

    // ======================= 📐 Spielbereich-Profile & 🖥 Render-Auflösung je Welt =======================
    const SS_OPTS = [50, 75, 100, 125, 150, 175, 200, 250];
    const ssSel = (id, val, extra) => '<select ' + id + '>' + (extra || '') + SS_OPTS.map(v => '<option value="' + v / 100 + '"' + (Math.round(Number(val) * 100) === v ? ' selected' : '') + '>' + v + ' %</option>').join('') + '</select>';
    let renameId = '';
    const busy = () => { const a = document.activeElement; return !!(box && a && box.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)); };
    async function vProfiles() {
        let d;
        try { d = await api('svr_x_state'); } catch (e) { set(card('\uE01E', '<p class="small">' + esc(e.message) + '</p>')); return; }
        const when = t => new Date(t).toLocaleString(window.nxLoc ? nxLoc() : 'de-DE', { dateStyle: 'short', timeStyle: 'short' });
        const row = p => '<div class="nc-mrow"><span class="t9-ic">\uE002</span>'
            + (renameId === p.id ? '<input type="text" id="t9Ren" maxlength="60" value="' + esc(p.name) + '"><button title="Bestätigen" aria-label="Bestätigen" type="button" class="btn btn-sm btn-gold" data-t9="aren" data-id="' + esc(p.id) + '">\uE00C</button><button type="button" class="btn btn-sm" data-t9="arencancel">✕</button>'
                : '<b>' + esc(p.name) + '</b><span class="small muted">' + (p.size ? esc(p.size[0].toFixed(2)) + ' × ' + esc(p.size[1].toFixed(2)) + ' m · ' : '') + esc(when(p.at)) + '</span>'
                + '<button type="button" class="btn btn-sm btn-gold" data-t9="aapply" data-id="' + esc(p.id) + '" data-n="' + esc(p.name) + '">▶ ' + esc(T('Anwenden')) + '</button>'
                + '<button type="button" class="btn btn-sm" data-t9="arenstart" data-id="' + esc(p.id) + '" title="' + esc(T('Umbenennen')) + '">✎</button>'
                + '<button type="button" class="btn btn-sm" data-t9="adel" data-id="' + esc(p.id) + '" data-n="' + esc(p.name) + '" title="' + esc(T('Löschen')) + '">\uE001</button>') + '</div>';
        let h = card('\uE002 ' + esc(T('Spielbereich-Profile')), '<p class="small muted">' + esc(T('Speichert die aktuelle Raumeinrichtung von SteamVR (Nullpunkt, Größe, Begrenzung) – z. B. für verschiedene Zimmer oder Sitz- und Steh-Platz.')) + '</p>'
            + (d.backup ? '<div class="nc-row t9-undo"><span class="small">↶ ' + esc(T('Vor dem Anwenden gesichert')) + ' (' + esc(when(d.backup.at)) + ', ' + esc(T('danach')) + ' „' + esc(d.backup.name) + '“)</span><button type="button" class="btn btn-sm btn-gold" data-t9="aundo">↶ ' + esc(T('Rückgängig')) + '</button></div>' : '')
            + '<div class="nc-row"><input type="text" id="t9AreaName" maxlength="60" placeholder="' + esc(T('Name, z. B. Wohnzimmer')) + '"><button type="button" class="btn btn-gold" data-t9="asave">\uE000 ' + esc(T('Aktuellen Spielbereich speichern')) + '</button></div>'
            + (d.profiles.length ? '<div class="t9-devs">' + d.profiles.map(row).join('') + '</div>' : '<p class="small muted">' + esc(T('Noch keine Profile gespeichert.')) + '</p>'), 'l');
        h += card('\uE029 ' + esc(T('Sicher anwenden')), '<ul class="small t9-steps"><li>' + esc(T('Vor jedem Anwenden wird der aktuelle Spielbereich gesichert – „Rückgängig“ stellt ihn wieder her.')) + '</li><li>'
            + esc(T('Die Daten werden vor dem Schreiben geprüft; erst danach übernimmt SteamVR sie.')) + '</li><li>' + esc(T('Während die VR-Bewegung verschoben ist, geht weder Speichern noch Anwenden – erst zurücksetzen.')) + '</li><li>'
            + esc(T('Profile passen nur zu denselben Basisstationen bzw. demselben Headset-Tracking.')) + '</li></ul>', 's');
        const ss = d.ss || { on: false, def: 'keep', rules: [] };
        const defSel = '<select id="t9SsDef"><option value="keep"' + (ss.def === 'keep' ? ' selected' : '') + '>' + esc(T('unverändert lassen')) + '</option><option value="auto"' + (ss.def === 'auto' ? ' selected' : '') + '>' + esc(T('automatisch (SteamVR)')) + '</option>'
            + SS_OPTS.map(v => '<option value="' + v / 100 + '"' + (Math.round(Number(ss.def) * 100) === v ? ' selected' : '') + '>' + esc(T('Standard')) + ' ' + v + ' %</option>').join('') + '</select>';
        const rule = r => '<div class="nc-mrow"><span class="t9-ic">\uE03D</span><b>' + esc(r.name || r.world) + '</b><span class="small muted" data-no-i18n>' + esc(r.world.slice(0, 13)) + '…</span>'
            + ssSel('data-t9ch="rule" data-w="' + esc(r.world) + '"', r.value, '<option value="auto"' + (r.value === 0 ? ' selected' : '') + '>' + esc(T('automatisch')) + '</option>')
            + '<button type="button" class="btn btn-sm" data-t9="rdel" data-w="' + esc(r.world) + '" title="' + esc(T('Entfernen')) + '">✕</button></div>';
        h += card('\uE05A ' + esc(T('Render-Auflösung je Welt')), '<label class="check"><input type="checkbox" id="t9SsOn"' + (ss.on ? ' checked' : '') + '> ' + esc(T('Beim Weltwechsel automatisch umstellen')) + '</label>'
            + '<div class="nc-row"><span class="small">' + esc(T('Welten ohne Regel')) + ':</span>' + defSel + '</div>'
            + (d.world ? '<div class="nc-row"><span class="small">' + esc(T('Aktuelle Welt')) + ': <b>' + esc(d.world.name || d.world.id) + '</b></span>' + ssSel('id="t9SsCur"', 1.5) + '<button type="button" class="btn btn-sm btn-gold" data-t9="rcur">＋ ' + esc(T('Aktuelle Welt hinzufügen')) + '</button></div>'
                : '<p class="small muted">' + esc(T('Gerade in keiner Welt – Regel per Welt-ID anlegen:')) + '</p>')
            + '<div class="nc-row"><input type="text" id="t9SsWorld" placeholder="wrld_… / ' + esc(T('Welt-Link')) + '" style="flex:1">' + ssSel('id="t9SsVal"', 1) + '<button type="button" class="btn btn-sm" data-t9="radd">＋</button></div>'
            + (ss.rules.length ? '<div class="t9-devs">' + ss.rules.map(rule).join('') + '</div>' : '<p class="small muted">' + esc(T('Noch keine Regeln.')) + '</p>')
            + (d.ss_last ? '<p class="small muted">' + esc(T('Zuletzt')) + ': ' + esc(d.ss_last.world || '') + ' → ' + (d.ss_last.value === null ? esc(T('unverändert')) : d.ss_last.value ? Math.round(d.ss_last.value * 100) + ' %' : esc(T('automatisch'))) + (d.ss_last.msg ? ' · \uE01E ' + esc(d.ss_last.msg) : '') + '</p>' : ''), 'l');
        h += card('\uE021 ' + esc(T('So funktioniert es')), '<ul class="small t9-steps"><li>' + esc(T('Beim Betreten einer Welt wird ihre Regel gesetzt, sonst der Wert für „Welten ohne Regel“.')) + '</li><li>'
            + esc(T('„Unverändert lassen“ behält die gerade eingestellte Auflösung.')) + '</li><li>' + esc(T('Höhere Werte = schärfer, aber mehr Last für die Grafikkarte.')) + '</li></ul>', 's');
        set(h);
    }

    // ======================= 📍 Tracker & Kalibrier-Hilfe =======================
    const TRK = { ok: ['\uE100', 'erfasst'], range: ['\uE102', 'außer Reichweite'], calib: ['\uE102', 'kalibriert …'], rot: ['\uE102', 'nur Drehung'], init: ['\uE101', 'startet …'], lost: ['\uE103', 'kein Tracking'], none: ['\uE104', 'getrennt'] };
    const STEPS = ['Alle Tracker einschalten und anlegen (Hüfte, Füße …)', 'In SteamVR prüfen: jeder Tracker hat die richtige Rolle (Einstellungen → Controller → Tracker verwalten)', 'Hier warten, bis alle Tracker grün sind',
        'In VRChat: aufrecht hinstellen, geradeaus schauen, Arme seitlich (T-Pose)', 'Im VRChat-Menü „Kalibrieren“ drücken und die Avatar-Hüfte/Füße an die Tracker bringen', 'Beide Trigger drücken – fertig. Bei Versatz einfach neu kalibrieren.'];
    const done = new Set();
    let blink = { i: -1, until: 0 };
    async function vTrackers() {
        let d;
        try { d = await api('svr_x_state'); } catch (e) { set(card('\uE01E', '<p class="small">' + esc(e.message) + '</p>')); return; }
        const t = d.trackers || { list: [], all_ok: false, lost: 0 }, roles = d.roles || [];
        const row = x => {
            const [ic, st] = TRK[x.trk] || TRK.init, b = x.bat;
            return '<div class="nc-mrow' + (x.on ? '' : ' off') + (blink.i === x.i && Date.now() < blink.until ? ' t9-blink' : '') + '"><span class="t9-ic">\uE04E</span>'
                + '<select data-t9ch="label" data-k="' + esc(x.key) + '" title="' + esc(T('Eigene Zuordnung (nur in VRC Nexus)')) + '">' + roles.map(r => '<option value="' + esc(r[0]) + '"' + (x.label === r[0] ? ' selected' : '') + '>' + esc(T(r[1])) + '</option>').join('') + '</select>'
                + '<span class="small muted" data-no-i18n>' + esc(x.serial || '#' + x.i) + '</span>'
                + '<span class="small">' + esc(T('SteamVR')) + ': ' + (x.svr_label ? esc(T(x.svr_label)) : '<span class="muted">' + esc(x.svr_role ? x.svr_role.replace('TrackerRole_', '') : T('keine Rolle')) + '</span>') + '</span>'
                + '<span class="small">' + ic + ' ' + esc(T(st)) + '</span>'
                + (b >= 0 ? '<span class="t9-bat ' + (b <= 10 ? 'bad' : b <= 20 ? 'warn' : 'ok') + '"><i style="width:' + Math.max(3, b) + '%"></i><em>' + batIcon(b, x.chg) + ' ' + b + ' %</em></span>' : '')
                + (x.on ? '<button type="button" class="btn btn-sm" data-t9="find" data-i="' + x.i + '" title="' + esc(T('Blinkenden Ring im Headset über dem Tracker zeigen')) + '">\uE06B ' + esc(T('Finden')) + '</button>' : '') + '</div>';
        };
        let h = card('\uE04E ' + esc(T('Tracker-Übersicht')), (t.list.length ? '<div class="t9-devs">' + t.list.map(row).join('') + '</div>' : '<p class="small muted">' + esc(T('Keine Tracker gemeldet (SteamVR läuft? Tracker eingeschaltet?).')) + '</p>')
            + '<p class="small muted">' + esc(T('Die Zuordnung ist eine Bezeichnung in VRC Nexus – an den SteamVR-Rollen wird nichts geändert.')) + '</p>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-t9="trefresh">⟳ ' + esc(T('Neu einlesen')) + '</button></div>', 'l');
        const ok = t.all_ok, live = '<p class="t9-live ' + (ok ? 'ok' : 'warn') + '">' + (ok ? '\uE00C ' + esc(T('Alle Tracker werden erfasst')) : t.list.length ? '\uE01E ' + t.lost + ' ' + esc(T('Tracker ohne Tracking')) : '\uE01E ' + esc(T('Keine Tracker gemeldet'))) + '</p>';
        h += card('\uE05B ' + esc(T('Tracking')), live + '<p class="small muted">' + t.list.filter(x => x.trk === 'ok').length + ' / ' + t.list.length + ' ' + esc(T('Tracker erfasst')) + ' · ' + esc(T('aktualisiert alle paar Sekunden')) + '</p>', 's');
        h += card('\uE039 ' + esc(T('Kalibrier-Hilfe')), live
            + '<ol class="t9-steps">' + STEPS.map((s, i) => '<li><label class="check small"><input type="checkbox" data-t9ch="step" data-s="' + i + '"' + (done.has(i) ? ' checked' : '') + '> ' + esc(T(s)) + '</label></li>').join('') + '</ol>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-t9="sreset">↺ ' + esc(T('Liste zurücksetzen')) + '</button></div>', 'xl');
        set(h);
    }

    // ======================= ⏱ Stoppuhr & Timer =======================
    const tm = { mode: 'timer', secs: 300, left: 0, running: false, end: 0, start: 0, laps: [], chat: false, label: '\uE02A', lastChat: 0, sw: 0 };
    const fmt = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
    function tick() {
        const el = box && box.querySelector('#t9Big'); const now = Date.now();
        if (tm.mode === 'timer' && tm.running) {
            tm.left = (tm.end - now) / 1000;
            if (tm.left <= 0) { tm.running = false; tm.left = 0; toast('\uE02A ' + T('Zeit ist um!')); if (UI.notify) UI.notify('⏰ ' + T('Zeit ist um!'), tm.label); if (tm.chat) sendChat(tm.label + ' ' + T('Zeit ist um!')); }
            else if (tm.chat && now - tm.lastChat > 5000) { tm.lastChat = now; sendChat(tm.label + ' ' + fmt(tm.left)); }
        }
        if (el) el.textContent = tm.mode === 'timer' ? fmt(tm.running ? tm.left : tm.left || tm.secs) : fmtSw(tm.running ? now - tm.start + tm.sw : tm.sw);
        if (!tm.running) { clearInterval(timer); timer = null; const b = box && box.querySelector('[data-t9="tgo"]'); if (b) b.textContent = '▶ ' + T('Start'); }
    }
    const fmtSw = ms => fmt(Math.floor(ms / 1000)) + '.' + String(Math.floor(ms / 100) % 10);
    const sendChat = text => api('client_osc', { kind: 'chatbox', text, sound: '' }).catch(() => {});
    function vTimer() {
        const big = tm.mode === 'timer' ? fmt(tm.running ? tm.left : tm.left || tm.secs) : fmtSw(tm.sw);
        set(card('\uE02A ' + esc(T('Stoppuhr & Timer')), '<div class="nc-row"><button type="button" class="chip' + (tm.mode === 'timer' ? ' on' : '') + '" data-t9="tmode" data-v="timer">\uE02B ' + esc(T('Timer')) + '</button><button type="button" class="chip' + (tm.mode === 'sw' ? ' on' : '') + '" data-t9="tmode" data-v="sw">\uE02A ' + esc(T('Stoppuhr')) + '</button></div>'
            + '<div class="t9-big" id="t9Big">' + big + '</div>'
            + (tm.mode === 'timer' ? '<div class="nc-row">' + [1, 3, 5, 10, 15, 30, 60].map(m => '<button type="button" class="chip" data-t9="tset" data-v="' + m * 60 + '">' + m + ' min</button>').join('') + '<input type="number" id="t9Min" min="1" max="600" placeholder="min" style="width:80px"><button type="button" class="btn btn-sm" data-t9="tset">' + esc(T('Setzen')) + '</button></div>'
                + '<div class="nc-row"><label class="check small"><input type="checkbox" id="t9Chat"' + (tm.chat ? ' checked' : '') + '> \uE03F ' + esc(T('Countdown in der VRChat-Chatbox zeigen (alle 5 s)')) + '</label><input type="text" id="t9Label" maxlength="40" value="' + esc(tm.label) + '" style="width:140px" title="' + esc(T('Text davor')) + '"></div>' : '')
            + '<div class="nc-row"><button type="button" class="btn btn-gold" data-t9="tgo">' + (tm.running ? '\uE035 ' + esc(T('Pause')) : '▶ ' + esc(T('Start'))) + '</button><button type="button" class="btn" data-t9="treset">↺ ' + esc(T('Zurücksetzen')) + '</button>'
            + (tm.mode === 'sw' ? '<button type="button" class="btn" data-t9="lap">\uE04F ' + esc(T('Runde')) + '</button>' : '') + '</div>'
            + (tm.mode === 'sw' && tm.laps.length ? '<ol class="t9-laps">' + tm.laps.map((l, i) => '<li><b>' + fmtSw(l) + '</b>' + (i ? ' <span class="small muted">+' + fmtSw(l - tm.laps[i - 1]) + '</span>' : '') + '</li>').join('') + '</ol>' : ''), 'm'));
        if (tm.running && !timer) timer = setInterval(tick, 100);
    }

    // ======================= 🔤 Schrift-Generator =======================
    const RANGES = { bold: [0x1D400, 0x1D41A, 0x1D7CE], italic: [0x1D434, 0x1D44E, null], bolditalic: [0x1D468, 0x1D482, null], script: [0x1D4D0, 0x1D4EA, null], fraktur: [0x1D56C, 0x1D586, null],
        double: [0x1D538, 0x1D552, 0x1D7D8], sans: [0x1D5A0, 0x1D5BA, 0x1D7E2], sansbold: [0x1D5D4, 0x1D5EE, 0x1D7EC], mono: [0x1D670, 0x1D68A, 0x1D7F6] };
    const FIX = { italic: { h: 'ℎ' }, double: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' } };
    const NAMES = { bold: '𝐅𝐞𝐭𝐭', italic: '𝐾𝑢𝑟𝑠𝑖𝑣', bolditalic: '𝑭𝒆𝒕𝒕 𝒌𝒖𝒓𝒔𝒊𝒗', script: '𝓢𝓬𝓱𝓻𝓮𝓲𝓫𝓼𝓬𝓱𝓻𝓲𝓯𝓽', fraktur: '𝕱𝖗𝖆𝖐𝖙𝖚𝖗', double: '𝔻𝕠𝕡𝕡𝕖𝕝𝕥', sans: '𝖮𝗁𝗇𝖾 𝖲𝖾𝗋𝗂𝖿𝖾𝗇', sansbold: '𝗙𝗲𝘁𝘁 𝗼𝗵𝗻𝗲 𝗦𝗲𝗿𝗶𝗳𝗲𝗻', mono: '𝙼𝚘𝚗𝚘', circle: 'Ⓚⓡⓔⓘⓢⓔ', wide: 'Ｂｒｅｉｔ', small: 'ᴋʟᴇɪɴᴇ ʙᴜᴄʜsᴛᴀʙᴇɴ', strike: 'D̶u̶r̶c̶h̶', under: 'U̲n̲t̲e̲r̲' };
    const SMALL = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ';
    function convert(text, kind) {
        return [...text].map(ch => {
            const c = ch.codePointAt(0), up = c >= 65 && c <= 90, lo = c >= 97 && c <= 122, dg = c >= 48 && c <= 57;
            if (FIX[kind] && FIX[kind][ch]) return FIX[kind][ch];
            const r = RANGES[kind];
            if (r) { if (up) return String.fromCodePoint(r[0] + c - 65); if (lo) return String.fromCodePoint(r[1] + c - 97); if (dg && r[2]) return String.fromCodePoint(r[2] + c - 48); return ch; }
            if (kind === 'circle') { if (up) return String.fromCodePoint(0x24B6 + c - 65); if (lo) return String.fromCodePoint(0x24D0 + c - 97); if (c >= 49 && c <= 57) return String.fromCodePoint(0x2460 + c - 49); if (c === 48) return '⓪'; return ch; }
            if (kind === 'wide') { if (c >= 33 && c <= 126) return String.fromCodePoint(0xFF01 + c - 33); if (c === 32) return '　'; return ch; }
            if (kind === 'small') { if (lo) return SMALL[c - 97]; if (up) return SMALL[c - 65]; return ch; }
            if (kind === 'strike') return ch === ' ' ? ch : ch + '̶';
            if (kind === 'under') return ch === ' ' ? ch : ch + '̲';
            return ch;
        }).join('');
    }
    let fText = 'VRC Nexus';
    function vFonts() {
        set(card('\uE002 ' + esc(T('Schrift-Generator')), '<p class="small muted">' + esc(T('Text in besonderen Unicode-Schriften – geht in der VRChat-Chatbox, im Status und in Bios. Umlaute und Sonderzeichen bleiben normal.')) + '</p>'
            + '<input type="text" id="t9Text" maxlength="120" value="' + esc(fText) + '" placeholder="' + esc(T('Text eingeben …')) + '">'
            + '<div class="t9-fonts" id="t9Fonts">' + fontRows() + '</div>', 'xl'));
    }
    const fontRows = () => Object.keys(NAMES).map(k => { const o = convert(fText, k); return '<div class="nc-mrow"><span class="small muted t9-fn">' + esc(NAMES[k]) + '</span><b class="t9-fo" data-no-i18n>' + esc(o) + '</b><button type="button" class="btn btn-sm" data-t9="fcopy" data-k="' + k + '">⧉</button><button type="button" class="btn btn-sm" data-t9="fchat" data-k="' + k + '" title="' + esc(T('In die Chatbox senden')) + '">\uE03F</button></div>'; }).join('');

    // ======================= gemeinsam =======================
    const set = h => { if (box) box.innerHTML = '<div class="nc-grid">' + h + '</div>'; };
    let view = '';
    const VIEWS = { steamvr: vSteamVR, vrprofiles: vProfiles, trackers: vTrackers, timer: vTimer, fonts: vFonts };
    function render(v, el) {
        view = v; box = el;
        if (!box.dataset.t9) {
            box.dataset.t9 = '1';
            box.addEventListener('click', onClick);
            box.addEventListener('input', e => { if (e.target.id === 't9Text') { fText = e.target.value; const f = box.querySelector('#t9Fonts'); if (f) f.innerHTML = fontRows(); } if (e.target.id === 't9Label') tm.label = e.target.value; });
            box.addEventListener('change', onChange);
        }
        const f = VIEWS[v]; if (f) Promise.resolve(f()).catch(e => set(card('\uE01E', '<p class="small">' + esc(e.message) + '</p>')));
        // regelmäßig auffrischen (Tracker öfter, für die Live-Anzeige) – nicht, während etwas bearbeitet wird
        const every = { steamvr: [vSteamVR, 10000], trackers: [vTrackers, 3000], vrprofiles: [vProfiles, 15000] }[v];
        clearInterval(box._svr);
        if (every) box._svr = setInterval(() => { if (!box.isConnected || view !== v || box.closest('[hidden]')) { clearInterval(box._svr); return; } if (!busy() && !renameId) every[0](); }, every[1]);
    }
    async function onClick(e) {
        const b = e.target.closest('[data-t9]'); if (!b) return;
        const a = b.dataset.t9;
        if (a === 'refresh') api('svr_refresh').then(d => { toast(d.msg); setTimeout(vSteamVR, 800); }).catch(fail);
        if (a === 'haptic') api('svr_haptic', { index: b.dataset.i, ms: 900 }).then(d => toast(d.msg)).catch(fail);
        if (a === 'ss') api('svr_ss', { value: b.dataset.v }).then(d => { toast(d.msg); setTimeout(vSteamVR, 800); }).catch(fail);
        // ---- 📐 Spielbereich-Profile ----
        const okP = d => { toast(d.msg); vProfiles(); };
        if (a === 'asave') { const n = (box.querySelector('#t9AreaName') || {}).value || ''; if (!n.trim()) { toast(T('Bitte einen Namen eingeben.'), true); return; } b.disabled = true; api('svr_area_save', { name: n }).then(okP).catch(e => { b.disabled = false; fail(e); }); }
        if (a === 'aapply' && (await UI.confirmAsk(T('Spielbereich anwenden?') + ' „' + b.dataset.n + '“\n' + T('Der aktuelle Spielbereich wird vorher gesichert („Rückgängig“).')))) { b.disabled = true; api('svr_area_apply', { id: b.dataset.id }).then(okP).catch(e => { b.disabled = false; fail(e); }); }
        if (a === 'aundo') { b.disabled = true; api('svr_area_undo').then(okP).catch(e => { b.disabled = false; fail(e); }); }
        if (a === 'adel' && (await UI.confirmAsk(T('Profil löschen?') + ' „' + b.dataset.n + '“'))) api('svr_area_delete', { id: b.dataset.id }).then(okP).catch(fail);
        if (a === 'arenstart') { renameId = b.dataset.id; vProfiles().then(() => { const i = box.querySelector('#t9Ren'); if (i) i.focus(); }); }
        if (a === 'arencancel') { renameId = ''; vProfiles(); }
        if (a === 'aren') api('svr_area_rename', { id: b.dataset.id, name: (box.querySelector('#t9Ren') || {}).value || '' }).then(d => { renameId = ''; okP(d); }).catch(fail);
        // ---- 🖥 Render-Auflösung je Welt ----
        if (a === 'rcur') api('svr_ss_rule', { current: '1', value: (box.querySelector('#t9SsCur') || {}).value }).then(okP).catch(fail);
        if (a === 'radd') api('svr_ss_rule', { world: (box.querySelector('#t9SsWorld') || {}).value || '', value: (box.querySelector('#t9SsVal') || {}).value }).then(okP).catch(fail);
        if (a === 'rdel') api('svr_ss_rule_del', { world: b.dataset.w }).then(okP).catch(fail);
        // ---- 📍 Tracker ----
        if (a === 'find') { const i = Number(b.dataset.i); blink = { i, until: Date.now() + 6000 }; api('svr_find', { index: i, ms: 6000 }).then(d => { toast(d.msg); if (view === 'trackers') vTrackers(); }).catch(e => { fail(e); if (view === 'trackers') vTrackers(); }); setTimeout(() => { if (view === 'trackers') vTrackers(); }, 6100); }
        if (a === 'trefresh') api('svr_refresh').then(d => { toast(d.msg); setTimeout(vTrackers, 800); }).catch(fail);
        if (a === 'sreset') { done.clear(); vTrackers(); }
        if (a === 'tmode') { tm.mode = b.dataset.v; tm.running = false; vTimer(); }
        if (a === 'tset') { const v = b.dataset.v ? Number(b.dataset.v) : Number((box.querySelector('#t9Min') || {}).value) * 60; if (v > 0) { tm.secs = v; tm.left = v; tm.running = false; vTimer(); } }
        if (a === 'tgo') {
            if (tm.mode === 'timer') { if (tm.running) { tm.running = false; tm.left = (tm.end - Date.now()) / 1000; } else { const l = tm.left > 0 ? tm.left : tm.secs; tm.end = Date.now() + l * 1000; tm.left = l; tm.running = true; tm.lastChat = 0; } }
            else { if (tm.running) { tm.sw += Date.now() - tm.start; tm.running = false; } else { tm.start = Date.now(); tm.running = true; } }
            vTimer();
        }
        if (a === 'treset') { tm.running = false; tm.left = 0; tm.sw = 0; tm.laps = []; vTimer(); }
        if (a === 'lap' && tm.running) { tm.laps.push(Date.now() - tm.start + tm.sw); vTimer(); }
        if (a === 'fcopy') UI.copy(convert(fText, b.dataset.k));
        if (a === 'fchat') sendChat(convert(fText, b.dataset.k)).then(() => toast(T('In die Chatbox gesendet.')));
    }
    function onChange(e) {
        const el = e.target;
        if (el.id === 't9Chat') tm.chat = el.checked;
        const ch = el.dataset && el.dataset.t9ch;
        const after = d => { toast(d.msg); if (view === 'vrprofiles') vProfiles(); else if (view === 'trackers') vTrackers(); };
        if (el.id === 't9SsOn') api('svr_ss_cfg', { on: el.checked ? '1' : '0' }).then(after).catch(fail);
        if (el.id === 't9SsDef') api('svr_ss_cfg', { def: el.value }).then(after).catch(fail);
        if (ch === 'rule') api('svr_ss_rule', { world: el.dataset.w, value: el.value }).then(after).catch(fail);
        if (ch === 'label') { api('svr_trk_label', { key: el.dataset.k, role: el.value }).then(after).catch(fail); el.blur(); }
        if (ch === 'step') { const i = Number(el.dataset.s); if (el.checked) done.add(i); else done.delete(i); }
    }
    window.NexusTools9 = { render, convert };
})();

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
    const CLS = { hmd: ['🥽', 'Headset'], controller: ['🎮', 'Controller'], tracker: ['📍', 'Tracker'], base: ['📡', 'Basisstation'], other: ['❔', 'Gerät'] };
    const batIcon = (b, chg) => chg ? '⚡' : b < 0 ? '' : b <= 10 ? '🪫' : '🔋';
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
                + ((x.cls === 'controller' || x.cls === 'tracker') && x.on ? '<button type="button" class="btn btn-sm" data-t9="haptic" data-i="' + x.i + '" title="' + esc(T('Vibrieren lassen, um ihn wiederzufinden')) + '">📳 ' + esc(T('Finden')) + '</button>' : '') + '</div>';
        };
        const order = ['hmd', 'controller', 'tracker', 'base', 'other'];
        const sorted = list.slice().sort((a, b) => order.indexOf(a.cls) - order.indexOf(b.cls) || String(a.role).localeCompare(String(b.role)));
        const low = list.filter(x => x.on && x.bat >= 0 && x.bat <= (d.bat_warn || 20) && !x.chg);
        const ssPct = dv && dv.ss ? Math.round(dv.ss * 100) : 0;
        let h = card('🥽 ' + esc(T('SteamVR-Geräte')), (d.running ? '' : '<p class="small warn">⚠ ' + esc(T('Der SteamVR-Helfer läuft nicht')) + ' (' + esc(d.status || '') + '). ' + esc(T('SteamVR starten – die Werkzeuge verbinden sich automatisch.')) + '</p>')
            + (sorted.length ? '<div class="t9-devs">' + sorted.map(devRow).join('') + '</div>' : '<p class="small muted">' + esc(T('Noch keine Geräte gemeldet.')) + '</p>')
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-t9="refresh">⟳ ' + esc(T('Neu einlesen')) + '</button>' + (dv ? '<span class="small muted">' + esc(T('Stand')) + ' ' + new Date(dv.at).toLocaleTimeString(window.nxLoc ? nxLoc() : 'de-DE') + '</span>' : '') + '</div>', 'l');
        h += card('🔋 ' + esc(T('Akkus')), low.length ? '<p class="warn">' + low.map(x => esc(T((CLS[x.cls] || CLS.other)[1])) + ' ' + x.bat + ' %').join(' · ') + '</p>' : '<p class="ok">✔ ' + esc(T('Alle Akkus in Ordnung.')) + '</p>'
            + '<p class="small muted">' + esc(T('Warnung als Hinweis ab')) + ' ' + (d.bat_warn || 20) + ' % ' + esc(T('und bei 10 % – einstellbar unter Einstellungen → VR.')) + '</p>', 's');
        h += card('🖥 ' + esc(T('Render-Auflösung')), '<p class="small muted">' + esc(T('Supersampling von SteamVR – höher = schärfer, aber mehr Last. „Automatisch“ lässt SteamVR entscheiden.')) + '</p>'
            + (dv ? '<p><b>' + (dv.ss_manual ? ssPct + ' %' : esc(T('automatisch'))) + '</b>' + (dv.render ? ' <span class="small muted">· ' + dv.render[0] + ' × ' + dv.render[1] + ' ' + esc(T('pro Auge')) + '</span>' : '') + '</p>' : '')
            + '<div class="nc-row t9-ss">' + [50, 75, 100, 125, 150, 200].map(v => '<button type="button" class="chip' + (dv && dv.ss_manual && ssPct === v ? ' on' : '') + '" data-t9="ss" data-v="' + v / 100 + '">' + v + ' %</button>').join('')
            + '<button type="button" class="chip' + (dv && !dv.ss_manual ? ' on' : '') + '" data-t9="ss" data-v="auto">' + esc(T('automatisch')) + '</button></div>' + (d.ss_msg ? '<p class="small warn">' + esc(d.ss_msg) + '</p>' : ''), 'm');
        h += card('📐 ' + esc(T('Spielbereich')), dv && dv.area ? '<p><b>' + dv.area[0] + ' × ' + dv.area[1] + ' m</b> <span class="small muted">(' + Math.round(dv.area[0] * dv.area[1] * 10) / 10 + ' m²)</span></p><p class="small muted">' + esc(T('Größe laut SteamVR-Raumeinrichtung.')) + '</p>' : '<p class="small muted">' + esc(T('Kein Spielbereich eingerichtet (z. B. nur Sitzen/Stehen).')) + '</p>', 's');
        set(h);
    }

    // ======================= ⏱ Stoppuhr & Timer =======================
    const tm = { mode: 'timer', secs: 300, left: 0, running: false, end: 0, start: 0, laps: [], chat: false, label: '⏱', lastChat: 0, sw: 0 };
    const fmt = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
    function tick() {
        const el = box && box.querySelector('#t9Big'); const now = Date.now();
        if (tm.mode === 'timer' && tm.running) {
            tm.left = (tm.end - now) / 1000;
            if (tm.left <= 0) { tm.running = false; tm.left = 0; toast('⏰ ' + T('Zeit ist um!')); if (UI.notify) UI.notify('⏰ ' + T('Zeit ist um!'), tm.label); if (tm.chat) sendChat(tm.label + ' ' + T('Zeit ist um!')); }
            else if (tm.chat && now - tm.lastChat > 5000) { tm.lastChat = now; sendChat(tm.label + ' ' + fmt(tm.left)); }
        }
        if (el) el.textContent = tm.mode === 'timer' ? fmt(tm.running ? tm.left : tm.left || tm.secs) : fmtSw(tm.running ? now - tm.start + tm.sw : tm.sw);
        if (!tm.running) { clearInterval(timer); timer = null; const b = box && box.querySelector('[data-t9="tgo"]'); if (b) b.textContent = '▶ ' + T('Start'); }
    }
    const fmtSw = ms => fmt(Math.floor(ms / 1000)) + '.' + String(Math.floor(ms / 100) % 10);
    const sendChat = text => api('client_osc', { kind: 'chatbox', text, sound: '' }).catch(() => {});
    function vTimer() {
        const big = tm.mode === 'timer' ? fmt(tm.running ? tm.left : tm.left || tm.secs) : fmtSw(tm.sw);
        set(card('⏱ ' + esc(T('Stoppuhr & Timer')), '<div class="nc-row"><button type="button" class="chip' + (tm.mode === 'timer' ? ' on' : '') + '" data-t9="tmode" data-v="timer">⏳ ' + esc(T('Timer')) + '</button><button type="button" class="chip' + (tm.mode === 'sw' ? ' on' : '') + '" data-t9="tmode" data-v="sw">⏱ ' + esc(T('Stoppuhr')) + '</button></div>'
            + '<div class="t9-big" id="t9Big">' + big + '</div>'
            + (tm.mode === 'timer' ? '<div class="nc-row">' + [1, 3, 5, 10, 15, 30, 60].map(m => '<button type="button" class="chip" data-t9="tset" data-v="' + m * 60 + '">' + m + ' min</button>').join('') + '<input type="number" id="t9Min" min="1" max="600" placeholder="min" style="width:80px"><button type="button" class="btn btn-sm" data-t9="tset">' + esc(T('Setzen')) + '</button></div>'
                + '<div class="nc-row"><label class="check small"><input type="checkbox" id="t9Chat"' + (tm.chat ? ' checked' : '') + '> 💬 ' + esc(T('Countdown in der VRChat-Chatbox zeigen (alle 5 s)')) + '</label><input type="text" id="t9Label" maxlength="40" value="' + esc(tm.label) + '" style="width:140px" title="' + esc(T('Text davor')) + '"></div>' : '')
            + '<div class="nc-row"><button type="button" class="btn btn-gold" data-t9="tgo">' + (tm.running ? '⏸ ' + esc(T('Pause')) : '▶ ' + esc(T('Start'))) + '</button><button type="button" class="btn" data-t9="treset">↺ ' + esc(T('Zurücksetzen')) + '</button>'
            + (tm.mode === 'sw' ? '<button type="button" class="btn" data-t9="lap">🏁 ' + esc(T('Runde')) + '</button>' : '') + '</div>'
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
        set(card('🔤 ' + esc(T('Schrift-Generator')), '<p class="small muted">' + esc(T('Text in besonderen Unicode-Schriften – geht in der VRChat-Chatbox, im Status und in Bios. Umlaute und Sonderzeichen bleiben normal.')) + '</p>'
            + '<input type="text" id="t9Text" maxlength="120" value="' + esc(fText) + '" placeholder="' + esc(T('Text eingeben …')) + '">'
            + '<div class="t9-fonts" id="t9Fonts">' + fontRows() + '</div>', 'xl'));
    }
    const fontRows = () => Object.keys(NAMES).map(k => { const o = convert(fText, k); return '<div class="nc-mrow"><span class="small muted t9-fn">' + esc(NAMES[k]) + '</span><b class="t9-fo" data-no-i18n>' + esc(o) + '</b><button type="button" class="btn btn-sm" data-t9="fcopy" data-k="' + k + '">⧉</button><button type="button" class="btn btn-sm" data-t9="fchat" data-k="' + k + '" title="' + esc(T('In die Chatbox senden')) + '">💬</button></div>'; }).join('');

    // ======================= gemeinsam =======================
    const set = h => { if (box) box.innerHTML = '<div class="nc-grid">' + h + '</div>'; };
    let view = '';
    const VIEWS = { steamvr: vSteamVR, timer: vTimer, fonts: vFonts };
    function render(v, el) {
        view = v; box = el;
        if (!box.dataset.t9) {
            box.dataset.t9 = '1';
            box.addEventListener('click', onClick);
            box.addEventListener('input', e => { if (e.target.id === 't9Text') { fText = e.target.value; const f = box.querySelector('#t9Fonts'); if (f) f.innerHTML = fontRows(); } if (e.target.id === 't9Label') tm.label = e.target.value; });
            box.addEventListener('change', e => { if (e.target.id === 't9Chat') tm.chat = e.target.checked; });
        }
        const f = VIEWS[v]; if (f) Promise.resolve(f()).catch(e => set(card('⚠', '<p class="small">' + esc(e.message) + '</p>')));
        if (v === 'steamvr') { clearInterval(box._svr); box._svr = setInterval(() => { if (!box.isConnected || view !== 'steamvr' || box.closest('[hidden]')) { clearInterval(box._svr); return; } vSteamVR(); }, 10000); }
    }
    function onClick(e) {
        const b = e.target.closest('[data-t9]'); if (!b) return;
        const a = b.dataset.t9;
        if (a === 'refresh') api('svr_refresh').then(d => { toast(d.msg); setTimeout(vSteamVR, 800); }).catch(fail);
        if (a === 'haptic') api('svr_haptic', { index: b.dataset.i, ms: 900 }).then(d => toast(d.msg)).catch(fail);
        if (a === 'ss') api('svr_ss', { value: b.dataset.v }).then(d => { toast(d.msg); setTimeout(vSteamVR, 800); }).catch(fail);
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
    window.NexusTools9 = { render, convert };
})();

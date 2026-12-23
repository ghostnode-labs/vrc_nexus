/* VRC Nexus – Werkzeuge → 📡 Geräte (8.0.8, vorher „Nexus Watch“): Verbindung & Kopplung, gekoppelte Uhren, Puls, Uhr finden, Design (Thema & Hintergrund). */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = UI.api, toast = (m, b) => UI.toast(m, b), T = s => (window.t ? window.t(s) : s);
    let box = null, d = null, hub = null, ai = null, aiv = { pair: '', code: '', conn: '' }, timer = null, prevImg = { rev: '', url: '' };
    const ago = ms => { if (!ms) return T('noch nie verbunden'); const s = Math.round((Date.now() - ms) / 1000); return s < 60 ? T('vor') + ' ' + s + ' s' : s < 3600 ? T('vor') + ' ' + Math.round(s / 60) + ' min' : new Date(ms).toLocaleString(window.nxLoc ? nxLoc() : 'de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };

    /** kleine runde Vorschau der Uhr mit Thema & Hintergrund */
    function preview(look, hasBg) {
        if (look.bg === 'image' && hasBg && prevImg.rev !== look.bg_rev) { prevImg.rev = look.bg_rev; api('watch_bg_get').then(r => { prevImg.url = r.data; render(); }).catch(() => {}); }
        const c = look.colors, bg = look.bg === 'image' && hasBg && prevImg.url ? 'url(' + prevImg.url + ')' : look.bg === 'gradient' ? 'radial-gradient(circle at 50% 20%, ' + c.grad[1] + ', ' + c.grad[0] + ')' : c.bg;
        return '<div class="nw-prev" style="--bg:' + c.bg + ';--ac:' + c.accent + ';--hi:' + c.hi + ';--dg:' + c.danger + ';--mu:' + c.muted + '">'
            + '<div class="nw-face" style="background:' + bg + ' center/cover"><i style="opacity:' + (look.bg === 'none' ? 0 : look.bg_dim / 100) + '"></i>'
            + '<b class="nw-brand">◈ NEXUS</b><b class="nw-bpm">\uE02F 72</b><small>Club · 8 \uE03A</small>'
            + '<div class="nw-tiles"><span>\uE02F</span><span class="dg">18+</span><span>\uE068</span><span class="mu">\uE03B</span></div></div></div>';
    }
    function render() {
        if (!box || !d) return;
        if (box.contains(document.activeElement) && document.activeElement.matches('input[type=number], input[type=text], textarea')) return;
        const c = d.cfg, L = d.look, on = c.on;
        let h = '<div class="nc-grid">';
        // 8.2: Geräte-Hub – alles auf einen Blick, mit Akkustand
        if (hub && hub.devices) h += '<div class="nc-card" style="grid-column:1/-1"><h4>\uE04E ' + esc(T('Alle Geräte')) + (hub.low ? ' <span class="bad small">\uE073 ' + hub.low + ' ' + esc(T('mit wenig Akku')) + '</span>' : '') + '</h4><ul class="nw-devs">'
            + hub.devices.map(x => '<li><span class="nw-dot' + (x.online ? ' on' : '') + '"></span><div><b>' + x.icon + ' ' + esc(T(x.name)) + '</b><small>' + (x.online ? esc(T('verbunden')) : esc(T('nicht verbunden')))
                + (x.detail ? ' · ' + esc(T(x.detail)) : '') + '</small></div>' + (x.battery !== null ? '<span class="small' + (x.low ? ' bad' : '') + '">' + (x.low ? '\uE073' : '\uE073') + ' ' + x.battery + ' %</span>' : '') + '</li>').join('') + '</ul></div>';
        // Verbindung
        h += '<div class="nc-card"><h4>\uE057 ' + esc(T('Verbindung')) + '</h4>'
            + '<label class="check"><input type="checkbox" data-nw="on"' + (on ? ' checked' : '') + '> ' + esc(T('Geräte-Verbindung im Heimnetz erlauben (Uhr, Handy, PC)')) + '</label>'
            + (on ? '<div class="hr-pin"><span class="small">' + esc(T('Kopplungscode')) + '</span><b>' + esc(d.pin.slice(0, 3) + ' ' + d.pin.slice(3)) + '</b><button type="button" class="btn btn-sm" data-nwa="newpin" title="' + esc(T('Neuer Code')) + '">↻</button></div>'
                + '<p class="small muted">' + esc(T('In der Uhr-App „Koppeln“ tippen und den Code eingeben – die Uhr findet den PC von selbst. Sonst Adresse eintragen:')) + ' <code>' + esc((d.addresses[0] || '?') + ':' + c.port) + '</code></p>'
                + '<div class="nc-row"><span class="small">' + esc(T('Port')) + '</span><input type="number" min="1024" max="65535" value="' + c.port + '" data-nwport style="width:100px"></div>'
                + (d.error ? '<p class="small bad">\uE01E ' + esc(T(d.error)) + '</p>' : d.running ? '<p class="small ok">\uE00C ' + esc(T('bereit')) + '</p>' : '')
                : '<p class="small muted">' + esc(T('Puls vom Uhr-Sensor, Panik-Knopf, Consent-Ampel, Spielzeug-Stopp und Schlafmodus direkt am Handgelenk. Die App gibt es bei den Downloads (VRC-Nexus-Watch-…apk).')) + '</p>')
            + '</div>';
        // Uhren
        h += '<div class="nc-card"><h4>\uE02A ' + esc(T('Gekoppelte Geräte')) + '</h4>'
            + (d.devices.length ? '<ul class="nw-devs">' + d.devices.map(x => '<li><span class="nw-dot' + (x.online ? ' on' : '') + '"></span><div><b>' + (x.kind === 'phone' ? '\uE05B ' : x.kind === 'pc' ? '\uE05A ' : '\uE02A ') + esc(x.name) + '</b><small>' + (x.online ? esc(T('verbunden')) : x.last ? esc(T('zuletzt')) + ' ' + esc(ago(x.last)) : esc(ago(0))) + (x.ver ? ' · v' + esc(x.ver) : '') + (x.legacy ? ' · <span class="bad">' + esc(T('Sicherheits-Update: neu koppeln')) + '</span>' : '') + '</small></div>'
                + (x.adult === true ? '<span class="small muted" title="' + esc(T('Freigabe übertragen')) + '">18+\uE00C</span>' : x.adult === false ? '<span class="small muted">' + esc(x.adult_off === 'panic' ? T('18+ nach Panik entzogen') : T('ohne 18+-Freigabe')) + '</span>' : '') + (x.kind !== 'watch' && x.kind ? '' : '<button type="button" class="btn btn-sm" data-nwa="find" data-id="' + esc(x.id) + '" title="' + esc(T('Uhr finden')) + '">\uE030</button>') + (x.adult === null || x.adult === undefined ? '' : '<button type="button" class="btn btn-sm" data-nwa="adult" data-id="' + esc(x.id) + '" data-on="' + (x.adult ? '0' : '1') + '" title="' + esc(x.adult ? T('18+-Freigabe dieser Uhr entziehen') : T('18+-Freigabe des PCs auf diese Uhr übertragen (nur wenn 18+ am PC freigeschaltet ist)')) + '">' + (x.adult ? '\uE027' : '\uE026') + '</button>') + '<button type="button" class="btn btn-sm" data-nwa="nsfw" data-id="' + esc(x.id) + '" data-on="' + (x.nsfw === false ? '1' : '0') + '" title="' + esc(x.nsfw === false ? T('18+ auf diesem Gerät zeigen') : T('18+ auf diesem Gerät ausblenden (Panik & Safeword bleiben)')) + '">' + (x.nsfw === false ? '\uE033' : '18+') + '</button><button type="button" class="btn btn-sm" data-nwa="remove" data-id="' + esc(x.id) + '">✕</button></li>').join('') + '</ul>'
                : '<p class="small muted">' + esc(T('Noch kein Gerät gekoppelt.')) + '</p>') + '<p class="small muted">\uE05B ' + esc(T('Handy: in der VRC-Nexus-App unter \uE05C PC-Fernbedienung Adresse und Code eingeben. Laptop: Einstellungen → System → Heimnetz-Abgleich.')) + '</p>'
            + '<div class="nc-row small" title="' + esc(T('Kräftig schütteln (3× in gut einer Sekunde) – nur solange die Uhr-App offen ist.')) + '">\uE024 ' + esc(T('Uhr schütteln')) + ' <select data-nwshake>' + [['off', T('nichts')], ['stop', T('Spielzeug stoppen')], ['safeword', T('Safeword')]].map(([k, l]) => '<option value="' + k + '"' + ((c.shake || 'off') === k ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></div>'   // 8.2
            + (d.quick ? '<details class="small" style="margin-top:8px"><summary>\uE03F ' + esc(T('Chatbox-Schnelltexte für die Uhr')) + '</summary><p class="muted">' + esc(T('Eine Zeile je Text, höchstens 8. Leer = Standardliste.')) + '</p>'
                + '<textarea data-nwquick rows="5" style="width:100%">' + esc(d.quick.join('\n')) + '</textarea><button type="button" class="btn btn-sm" data-nwa="quick">\uE000 ' + esc(T('Speichern')) + '</button></details>' : '')   // 8.2
            + (d.heart ? '<div class="nw-hr"><span>\uE02F</span><b>' + (d.heart.bpm || '–') + '</b><small>bpm' + (d.heart.from === 'watch' ? ' · \uE02A' : d.heart.bpm ? ' · ' + esc(d.heart.from) : '') + '</small>'
                + (d.heart.source !== 'watch' ? '<button type="button" class="btn btn-sm" data-nwa="usewatch">' + esc(T('Uhr als Puls-Quelle')) + '</button>' : '<span class="small ok">\uE00C ' + esc(T('Puls-Quelle')) + '</span>') + '</div>' : '')
            + '</div>';
        // Design
        h += '<div class="nc-card nw-design"><h4>\uE06A ' + esc(T('Design der Uhr')) + '</h4><div class="nw-design-row">' + preview(L, d.has_bg) + '<div class="nw-opts">'
            + (d.faces ? '<span class="small">\uE02A ' + esc(T('Zifferblatt')) + '</span><div class="nw-themes">' + Object.entries(d.faces).map(([k, v]) => '<button type="button" class="nw-theme' + ((L.face || 'classic') === k ? ' on' : '') + '" data-nwf="' + k + '">' + esc(T(v)) + '</button>').join('') + '</div>' : '')   // 8.0.5
            + '<span class="small">' + esc(T('Thema')) + '</span><div class="nw-themes">' + Object.entries(d.themes).map(([k, v]) => '<button type="button" class="nw-theme' + (L.theme === k ? ' on' : '') + '" data-nwt="' + k + '" title="' + esc(T(v.name)) + '" style="--a:' + v.accent + ';--b:' + v.bg + ';--h:' + v.hi + '"><i></i>' + esc(T(v.name)) + '</button>').join('') + '</div>'
            + '<span class="small">' + esc(T('Hintergrund')) + '</span><div class="chips">' + [['none', 'keiner'], ['gradient', 'Verlauf'], ['image', 'Bild']].map(([k, n]) => '<button type="button" class="chip' + (L.bg === k ? ' on' : '') + '" data-nwbg="' + k + '"' + (k === 'image' && !d.has_bg ? ' disabled' : '') + '>' + esc(T(n)) + '</button>').join('') + '</div>'
            + '<div class="nc-row"><label class="btn btn-sm">\uE045 ' + esc(T('Bild hochladen')) + '<input type="file" accept="image/jpeg,image/png,image/webp" data-nwfile hidden></label>' + (d.has_bg ? '<button type="button" class="btn btn-sm" data-nwa="bgclear">✕ ' + esc(T('Bild entfernen')) + '</button>' : '') + '</div>'
            + (L.bg !== 'none' ? '<div class="nc-row"><span class="small">' + esc(T('Abdunkeln')) + '</span><input type="range" min="0" max="85" step="5" value="' + L.bg_dim + '" data-nwdim><span class="small">' + L.bg_dim + ' %</span></div>' : '')
            + '<p class="small muted">' + esc(T('Wird automatisch auf alle gekoppelten Uhren übertragen. Am besten ein quadratisches Bild (z. B. 450 × 450).')) + '</p>'
            + '</div></div></div>';
        h += adbCard();
        h += '</div>';
        box.innerHTML = h;
    }
    /** 8.0.19: Uhr-App per ADB installieren/aktualisieren (die Uhr installiert nicht mehr selbst) */
    function adbCard() {
        if (!ai) return '';
        const busy = ai.busy ? ' disabled' : '', inp = (k, ph, w) => '<input type="text" data-nwadb="' + k + '" value="' + esc(aiv[k]) + '" placeholder="' + esc(ph) + '" style="width:' + w + 'px"' + busy + '>';
        let h = '<div class="nc-card" style="grid-column:1/-1"><h4>\uE05B ' + esc(T('Uhr-App installieren / aktualisieren')) + '</h4>'
            + '<p class="small muted">' + esc(T('Über das WLAN-Debugging der Uhr (ADB). Die Uhr zeigt nur noch an, dass es ein Update gibt – installiert wird von hier.')) + '</p>';
        if (!ai.adb) return h + '<p class="small">' + esc(T('Dafür braucht der PC das Werkzeug „adb“ aus Googles Android Platform-Tools.')) + '</p>'
            + '<button type="button" class="btn btn-sm" data-nwa="adbget"' + busy + '>\uE006 ' + esc(T('ADB laden (Google, ca. 7 MB)')) + '</button>' + adbLog() + '</div>';
        h += '<ol class="small" style="margin:6px 0 10px;padding-left:18px;line-height:1.6">'
            + '<li>' + esc(T('Uhr: Einstellungen → System → Info → 7× auf „Build-Nummer“ tippen (Entwickleroptionen).')) + '</li>'
            + '<li>' + esc(T('Entwickleroptionen: „ADB-Debugging“ und „Kabelloses Debugging“ einschalten (Uhr und PC im selben WLAN).')) + '</li>'
            + '<li>' + esc(T('Nur beim ersten Mal: „Kabelloses Debugging“ → „Mit Kopplungscode koppeln“ – Adresse und Code hier eintragen:')) + '</li></ol>'
            + '<div class="nc-row">' + inp('pair', '192.168.1.50:37123', 170) + inp('code', '123456', 90) + '<button type="button" class="btn btn-sm" data-nwa="adbpair"' + busy + '>\uE013 ' + esc(T('Koppeln')) + '</button></div>'
            + '<p class="small muted" style="margin:8px 0 4px">' + esc(T('Danach die Adresse oben in „Kabelloses Debugging“ (IP-Adresse und Port):')) + '</p>'
            + '<div class="nc-row">' + inp('conn', '192.168.1.50:41234', 170) + '<button type="button" class="btn btn-sm" data-nwa="adbconn"' + busy + '>\uE057 ' + esc(T('Verbinden')) + '</button></div>';
        h += ai.devices.length ? '<ul class="nw-devs">' + ai.devices.map(x => '<li><span class="nw-dot' + (x.state === 'device' ? ' on' : '') + '"></span><div><b>\uE02A ' + esc(x.model || x.serial) + '</b><small>' + esc(x.serial)
                + (x.state === 'unauthorized' ? ' · ' + esc(T('auf der Uhr „Zulassen“ tippen')) : x.state !== 'device' ? ' · ' + esc(x.state) : '') + '</small></div>'
                + (x.state === 'device' ? '<button type="button" class="btn btn-sm btn-primary" data-nwa="adbinst" data-serial="' + esc(x.serial) + '"' + busy + '>\uE007 ' + esc(T('Neueste Version installieren')) + '</button>'
                    + '<button type="button" class="btn btn-sm" data-nwa="adbtiles" data-serial="' + esc(x.serial) + '" title="' + esc(T('Kacheln „Nexus“ und „Schnellaktionen“ auf der Uhr hinzufügen (die 18+-Kachel fügst du auf der Uhr selbst hinzu)')) + '"' + busy + '>\uE05E ' + esc(T('Kacheln')) + '</button>' : '') + '</li>').join('') + '</ul>'
            : '<p class="small muted">' + esc(T('Noch keine Uhr über ADB verbunden.')) + '</p>';
        return h + (ai.busy ? '<p class="small">\uE02B ' + esc(T(ai.busy)) + ' …</p>' : '') + adbLog() + '</div>';
    }
    const adbLog = () => ai && ai.log && ai.log.length ? '<pre class="small muted" style="white-space:pre-wrap;margin:8px 0 0">' + esc(ai.log.join('\n')) + '</pre>' : '';
    const adbRun = (act, data) => { if (ai) { ai.busy = '…'; render(); } return api(act, data || {}).then(r => { ai = r; render(); if (r.msg) toast(T(r.msg)); }).catch(e => { toast('\uE01E ' + e.message, true); api('watch_adb_status').then(r => { ai = r; render(); }).catch(() => {}); }); };
    function load() {
        if (!ai || !ai.busy) api('watch_adb_status').then(r => { ai = r; render(); }).catch(() => { ai = null; }); api('devhub_list').then(r => { hub = r; }).catch(() => { hub = null; }); return api('watch_get').then(r => { d = r; render(); }).catch(e => { if (box) box.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message) + '</div>'; }); }
    const run = (act, data) => api(act, data || {}).then(r => { d = r; render(); if (r.msg) toast(T(r.msg)); }).catch(e => toast('\uE01E ' + e.message, true));

    /** Bild verkleinern (max. 600 px, JPEG) – spart Übertragung zur Uhr */
    function shrink(file) {
        return new Promise((ok, bad) => {
            const img = new Image(), url = URL.createObjectURL(file);
            img.onload = () => {
                const s = Math.min(1, 600 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
                cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
                cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
                URL.revokeObjectURL(url); ok(cv.toDataURL('image/jpeg', 0.85));
            };
            img.onerror = () => { URL.revokeObjectURL(url); bad(new Error(T('Bild nicht lesbar.'))); };
            img.src = url;
        });
    }
    function bind() {
        box.addEventListener('click', async e => {
            const t = e.target.closest('[data-nwt]'); if (t) return run('watch_cfg', { theme: t.dataset.nwt });
            const fc = e.target.closest('[data-nwf]'); if (fc) return run('watch_cfg', { face: fc.dataset.nwf });   // 8.0.5
            const g = e.target.closest('[data-nwbg]'); if (g && !g.disabled) return run('watch_cfg', { bg: g.dataset.nwbg });
            const a = e.target.closest('[data-nwa]'); if (!a) return;
            const k = a.dataset.nwa;
            if (k === 'newpin') return run('watch_newpin');
            if (k === 'find') return run('watch_find', { id: a.dataset.id });
            if (k === 'nsfw') return run('watch_dev_nsfw', { id: a.dataset.id, on: a.dataset.on });   // 8.2
            if (k === 'adult') { if (a.dataset.on === '1' || (await UI.confirmAsk(T('18+-Freigabe dieser Uhr entziehen?')))) run('watch_dev_adult', { id: a.dataset.id, on: a.dataset.on }); return; }   // 8.2
            if (k === 'quick') { const ta = box.querySelector('[data-nwquick]'); return run('watch_cfg', { quick: ta ? ta.value : '' }); }
            if (k === 'adbtiles') return adbRun('watch_adb_tiles', { serial: a.dataset.serial });
            if (k === 'remove') { if ((await UI.confirmAsk(T('Diese Uhr entfernen? Sie muss danach neu gekoppelt werden.')))) run('watch_remove', { id: a.dataset.id }); return; }
            if (k === 'bgclear') return run('watch_bg_clear');
            if (k === 'adbget') return adbRun('watch_adb_get');
            if (k === 'adbpair') return adbRun('watch_adb_pair', { addr: aiv.pair, code: aiv.code });
            if (k === 'adbconn') return adbRun('watch_adb_connect', { addr: aiv.conn });
            if (k === 'adbinst') { if ((await UI.confirmAsk(T('Neueste Nexus Watch auf diese Uhr installieren?')))) adbRun('watch_adb_install', { serial: a.dataset.serial }); return; }
            if (k === 'usewatch') return api('hr_save', { source: 'watch' }).then(() => load()).catch(er => toast('\uE01E ' + er.message, true));
        });
        box.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.nwadb; if (k) aiv[k] = e.target.value.trim(); });
        box.addEventListener('change', e => {
            const el = e.target;
            if (el.matches('[data-nw=on]')) return run('watch_cfg', { on: el.checked ? '1' : '0' });
            if (el.matches('[data-nwport]')) return run('watch_cfg', { port: el.value });
            if (el.matches('[data-nwshake]')) return run('watch_cfg', { shake: el.value });
            if (el.matches('[data-nwdim]')) return run('watch_cfg', { bg_dim: el.value });
            if (el.matches('[data-nwfile]') && el.files && el.files[0]) {
                const f = el.files[0]; el.value = '';
                if (f.size > 20 * 1024 * 1024) return toast(T('Datei zu groß.'), true);
                shrink(f).then(data => run('watch_bg', { data })).catch(er => toast('\uE01E ' + er.message, true));
            }
        });
    }
    window.NexusWatchUI = {
        render(el) {
            box = el; bind(); load();
            clearInterval(timer);
            timer = setInterval(() => { if (!document.body.contains(box)) { clearInterval(timer); return; } load(); }, 5000);
        },
    };
})();

/* VRC Nexus 9.3 – 📸 Foto-Studio (eigene Umsetzung, Werkzeuge → Foto-Studio):
 *   ps:path  🎬 Kamera-Fahrten – Punkte setzen (auch die aktuelle Kamera-Pose), Übergang, Dauer, Vorschau von oben und von der Seite,
 *            abspielen/stoppen, speichern/laden. Die Fahrt selbst läuft im Hauptprogramm (backend/photostudio.js); Panik stoppt sofort.
 *   ps:burst 🎞 Serienbilder – Abstands-Muster und eine Kamera-Bewegung je Foto (Umkreisen, Zoom, Heben, Heranfahren), mit Vorschau.
 *   ps:edit  🎨 Bearbeitung – Zuschnitt (frei, 1:1, 4:5, 9:16 …), Drehen/Spiegeln, Belichtung, Kontrast, Sättigung, Temperatur, Vignette,
 *            Text und Sticker. Nicht-destruktiv: das Original bleibt; gespeichert wird eine NEUE Datei, ohne Metadaten (GPS & Co.),
 *            Welt-/Spieler-Infos nur auf Wunsch. Vorschau verkleinert, volle Auflösung im Worker (nexus-photoworker.js).
 * Die Rechnung steckt in nexus-photocore.js (getestet).
 */
(function () {
    const UI = window.NexusUI, C = window.NexusPhotoCore;
    if (!UI || !C) return;
    const esc = UI.esc, api = UI.api, toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    const card = (title, inner, sz, extra) => '<div class="nc-card' + (sz ? ' sz-' + sz : '') + '"' + (extra || '') + '><h4>' + title + '</h4>' + inner + '</div>';
    const opt = (list, cur) => list.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
    const fmt = (n, d = 2) => (Number.isFinite(Number(n)) ? String(Math.round(Number(n) * Math.pow(10, d)) / Math.pow(10, d)) : '');
    const poseText = p => (Array.isArray(p) ? p.map(v => fmt(v, 2)).join(' ') : '');
    const store = { get: (k, d) => { try { return UI.store.get(k, d); } catch (e) { return d; } }, set: (k, v) => { try { UI.store.set(k, v); } catch (e) { /* egal */ } } };

    let st = null, box = null, sub = '', pollT = null;
    const load = () => api('ps_state').then(r => { st = r; return r; });
    function poll() {
        clearTimeout(pollT);
        pollT = setTimeout(() => {
            if (!box || !box.isConnected) return;
            load().then(() => { status(); if (sub === 'path') drawPreview(); }).catch(() => {}).finally(() => { if (st && st.run) poll(); else status(); });
        }, 400);
    }
    function status() {
        if (!box) return;
        const el = box.querySelector('[data-ps-status]'); if (!el) return;
        const r = st && st.run;
        el.innerHTML = (r ? '<p class="cv-state on"><span class="cv-dot" aria-hidden="true"></span> <b>' + esc(r.kind === 'path' ? T('Fahrt läuft') : T('Serie läuft')) + '</b> <span class="small">'
            + (r.kind === 'path' ? fmt(r.t, 1) + ' / ' + fmt(r.duration, 1) + ' s' : r.done + ' / ' + r.count) + '</span></p>'
            + '<div class="cv-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct(r) + '" aria-label="' + esc(T('Fortschritt')) + '"><i style="width:' + pct(r) + '%"></i></div>'
            : '<p class="cv-state"><span class="cv-dot" aria-hidden="true"></span> <b>' + esc(T('Bereit')) + '</b></p>' + (st && st.last_stop ? '<p class="small muted">' + esc(T('Zuletzt gestoppt')) + ': ' + esc(T(st.last_stop)) + '</p>' : ''))
            + '<p class="small muted">' + (st && st.osc_active ? '<span class="nc-badge ok">' + esc(T('OSC aktiv')) + '</span>' : esc(T('Noch nichts von VRChat empfangen – OSC einschalten und die Kamera öffnen.'))) + '</p>';
        box.querySelectorAll('[data-ps-run]').forEach(b => { b.hidden = !!r === (b.dataset.psRun === 'start'); });
    }
    const pct = r => Math.round(Math.min(1, r.kind === 'path' ? (r.duration ? r.t / r.duration : 0) : (r.count ? r.done / r.count : 0)) * 100);
    const runBtns = (label) => '<div class="nc-row"><button type="button" class="btn btn-gold" data-ps="play" data-ps-run="start">▶ ' + esc(T(label)) + '</button>'
        + '<button type="button" class="btn" data-ps="stop" data-ps-run="stop" hidden>\uE036 ' + esc(T('Stopp')) + '</button></div>';

    // ================================================================ 🎬 Kamera-Fahrten
    let cur = store.get('psDraft', null) || { name: '', ease: 'ease', rate: 20, loop: false, keys: [] };
    const saveDraft = () => store.set('psDraft', cur);
    function keyRow(k, i) {
        const num = (f, ph, step, lo, hi) => '<input type="number" inputmode="decimal" step="' + step + '" min="' + lo + '" max="' + hi + '" data-pk="' + f + '" data-i="' + i + '" value="' + (k[f] === undefined ? '' : esc(fmt(k[f], 2))) + '" placeholder="' + esc(T(ph)) + '" aria-label="' + esc(T(ph)) + ' #' + (i + 1) + '">';
        return '<div class="ps-key" data-row="' + i + '"><b class="ps-kn">' + (i + 1) + '</b>'
            + '<label class="ps-f ps-t"><span>' + esc(T('Zeit (s)')) + '</span>' + num('t', 'Zeit (s)', 0.1, 0, 600) + '</label>'
            + '<label class="ps-f ps-pose"><span>' + esc(T('Pose (X Y Z, Drehung X Y Z)')) + '</span><input type="text" data-pk="pose" data-i="' + i + '" value="' + esc(poseText(k.pose)) + '" spellcheck="false" aria-label="' + esc(T('Pose')) + ' #' + (i + 1) + '"></label>'
            + '<label class="ps-f"><span>' + esc(T('Zoom')) + '</span>' + num('zoom', 'Zoom', 1, 20, 150) + '</label>'
            + '<label class="ps-f"><span>' + esc(T('Fokus')) + '</span>' + num('focus', 'Fokus', 0.05, 0, 10) + '</label>'
            + '<label class="ps-chk"><input type="checkbox" data-pk="shot" data-i="' + i + '"' + (k.shot ? ' checked' : '') + '> \uE046 ' + esc(T('Foto')) + '</label>'
            + '<span class="ps-kb"><button type="button" class="btn btn-sm" data-ps="kgrab" data-i="' + i + '" title="' + esc(T('Aktuelle Kamera-Pose übernehmen')) + '" aria-label="' + esc(T('Aktuelle Kamera-Pose übernehmen')) + '">◎</button>'
            + '<button type="button" class="btn btn-sm" data-ps="kgo" data-i="' + i + '" title="' + esc(T('Kamera hierhin setzen')) + '" aria-label="' + esc(T('Kamera hierhin setzen')) + '">➜</button>'
            + '<button type="button" class="btn btn-sm" data-ps="kdel" data-i="' + i + '" title="' + esc(T('Punkt entfernen')) + '" aria-label="' + esc(T('Punkt entfernen')) + '">✕</button></span></div>';
    }
    function viewPath() {
        const p = C.cleanPath(cur), d = C.duration(p), list = (st && st.paths) || [];
        const keys = '<p class="small muted">' + esc(T('Jeder Punkt ist eine Kamera-Stellung zu einer Zeit. Am einfachsten: Kamera in VRChat hinstellen und „＋ Aktuelle Kamera-Pose“ drücken. Leere Felder bleiben unverändert.')) + '</p>'
            + '<div class="ps-keys">' + (cur.keys.length ? cur.keys.map(keyRow).join('') : '<div class="nc-empty">' + esc(T('Noch keine Punkte.')) + '</div>') + '</div>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-ps="kadd">＋ ' + esc(T('Aktuelle Kamera-Pose')) + '</button><button type="button" class="btn btn-sm" data-ps="knew">＋ ' + esc(T('Punkt')) + '</button>'
            + '<label class="ps-inline small"><span>' + esc(T('Gesamtdauer (s)')) + '</span><input type="number" min="0.5" max="600" step="0.5" value="' + fmt(d, 1) + '" data-ps-set="dur"></label>'
            + '<button type="button" class="btn btn-sm" data-ps="clear">' + esc(T('Alle Punkte löschen')) + '</button></div>';
        const run = '<div data-ps-status></div>' + runBtns('Fahrt abspielen')
            + '<div class="cv-form ps-one"><label class="small"><span>' + esc(T('Name')) + '</span><input type="text" maxlength="40" value="' + esc(cur.name || '') + '" data-ps-set="name" placeholder="' + esc(T('z. B. Runde um die Bühne')) + '"></label>'
            + '<label class="small"><span>' + esc(T('Übergang')) + '</span><select data-ps-set="ease">' + opt([['linear', T('Linear')], ['ease', T('Weich (langsam an und aus)')], ['smooth', T('Glatte Kurve durch alle Punkte')]], p.ease) + '</select></label>'
            + '<label class="small"><span>' + esc(T('Senderate')) + ': <b data-ps-o="rate">' + p.rate + ' Hz</b></span><input type="range" min="' + C.MIN_HZ + '" max="' + C.MAX_HZ + '" step="1" value="' + p.rate + '" data-ps-set="rate"></label>'
            + '<label class="ps-chk small"><input type="checkbox" data-ps-set="loop"' + (p.loop ? ' checked' : '') + '> ' + esc(T('Endlos wiederholen')) + '</label></div>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm" data-ps="psave">\uE000 ' + esc(T('Fahrt speichern')) + '</button></div>'
            + '<p class="small muted">' + esc(T('Die VRChat-Kamera muss offen sein (Foto- oder Drohnen-Modus). Für weiche Fahrten in VRChat „Weiche Bewegung“ ausschalten. Panik und Privat-Modus stoppen sofort.')) + '</p>';
        const prev = '<div class="ps-plots"><figure><figcaption class="small muted">' + esc(T('Von oben (X/Z)')) + '</figcaption><svg class="ps-plot" data-ps-plot="top" viewBox="0 0 300 200" role="img" aria-label="' + esc(T('Weg von oben')) + '"></svg></figure>'
            + '<figure><figcaption class="small muted">' + esc(T('Von der Seite (X/Y)')) + '</figcaption><svg class="ps-plot" data-ps-plot="side" viewBox="0 0 300 200" role="img" aria-label="' + esc(T('Weg von der Seite')) + '"></svg></figure></div>'
            + '<p class="small muted" data-ps-info></p>';
        const saved = list.length ? '<div class="ps-list">' + list.map(x => '<div class="nc-mrow"><b>' + esc(x.name) + '</b><span class="small muted">' + x.keys.length + ' ' + esc(T('Punkte')) + ' · ' + fmt(C.duration(x), 1) + ' s</span>'
            + '<button type="button" class="btn btn-sm" data-ps="pload" data-n="' + esc(x.name) + '">' + esc(T('Bearbeiten')) + '</button><button type="button" class="btn btn-sm" data-ps="pplay" data-n="' + esc(x.name) + '" aria-label="' + esc(T('Abspielen')) + ': ' + esc(x.name) + '">▶</button>'
            + '<button type="button" class="btn btn-sm" data-ps="pdel" data-n="' + esc(x.name) + '" aria-label="' + esc(T('Löschen')) + ': ' + esc(x.name) + '">✕</button></div>').join('') + '</div>'
            : '<div class="nc-empty">' + esc(T('Noch keine gespeicherten Fahrten.')) + '</div>';
        box.innerHTML = '<div class="nc-grid">' + card('\uE04E ' + esc(T('Punkte')), keys, 'xl') + card('▶ ' + esc(T('Ablauf')), run, 'm') + card('\uE03D ' + esc(T('Vorschau')), prev, 'm') + card('\uE000 ' + esc(T('Gespeicherte Fahrten')), saved, 'xl') + '</div>';
        status(); drawPreview();
    }
    /** SVG-Weg: Abtastung + Punkte, gleicher Maßstab für beide Achsen */
    function plot(svg, pts, keys, ax, ay, dirs, marker) {
        const W = 300, H = 200, P = 26;
        if (!pts.length) { svg.innerHTML = '<text x="150" y="104" text-anchor="middle" class="ps-pt">' + esc(T('Mindestens zwei Punkte')) + '</text>'; return; }
        const xs = pts.map(p => p[ax]), ys = pts.map(p => p[ay]);
        let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const span = Math.max(x1 - x0, y1 - y0, 0.5), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = Math.min((W - 2 * P) / span, (H - 2 * P) / span);
        const X = v => fmt(W / 2 + (v - cx) * k, 1), Y = v => fmt(H / 2 - (v - cy) * k, 1);
        let s = '<rect x="0.5" y="0.5" width="299" height="199" class="ps-frame"/>'
            + '<polyline class="ps-line" points="' + pts.map(p => X(p[ax]) + ',' + Y(p[ay])).join(' ') + '"/>';
        keys.forEach((kk, i) => {
            const px = X(kk.pose[ax]), py = Y(kk.pose[ay]);
            if (dirs) { const f = C.forward(kk.pose[3], kk.pose[4]); s += '<line class="ps-dir" x1="' + px + '" y1="' + py + '" x2="' + fmt(Number(px) + f[ax] * 14, 1) + '" y2="' + fmt(Number(py) - f[ay] * 14, 1) + '"/>'; }
            s += '<circle class="ps-k' + (kk.shot ? ' shot' : '') + '" cx="' + px + '" cy="' + py + '" r="5"/><text class="ps-pt" x="' + fmt(Number(px) + 7, 1) + '" y="' + fmt(Number(py) - 7, 1) + '">' + (i + 1) + '</text>';
        });
        if (marker) s += '<circle class="ps-now" cx="' + X(marker[ax]) + '" cy="' + Y(marker[ay]) + '" r="6"/>';
        s += '<text class="ps-pt" x="' + (W - 6) + '" y="' + (H - 6) + '" text-anchor="end">' + fmt(span, 1) + ' m</text>';
        svg.innerHTML = s;
    }
    function drawPreview() {
        if (!box || sub !== 'path') return;
        const p = C.prepare(cur), top = box.querySelector('[data-ps-plot=top]'), side = box.querySelector('[data-ps-plot=side]'); if (!top) return;
        const pts = p.keys.length >= 2 ? C.samples(p, 10, 400).map(s => s.pose) : [];
        const r = st && st.run && st.run.kind === 'path' ? C.sampleAt(p, st.run.t) : null;
        plot(top, pts, pts.length ? p.keys : [], 0, 2, true, r && r.pose);
        plot(side, pts, pts.length ? p.keys : [], 0, 1, false, r && r.pose);
        const info = box.querySelector('[data-ps-info]');
        if (info) info.textContent = p.keys.length + ' ' + T('Punkte') + ' · ' + fmt(p.duration, 1) + ' s · ' + p.keys.filter(k => k.shot).length + ' ' + T('Fotos');
    }
    function setKey(i, f, v) {
        const k = cur.keys[i]; if (!k) return;
        if (f === 'pose') { const ps = C.cleanPose(v); if (ps) k.pose = ps; else return toast(T('Eine Pose braucht 6 Zahlen (Position X Y Z, Drehung X Y Z).'), true); }
        else if (f === 'shot') k.shot = !!v;
        else if (v === '' || v === null) delete k[f];
        else k[f] = Number(v);
        saveDraft(); drawPreview();
    }
    function needPose() { if (!st || !Array.isArray(st.pose)) { toast(T('Noch keine Kamera-Pose von VRChat – Kamera öffnen und OSC einschalten.'), true); return null; } return st.pose.slice(); }
    async function clickPath(b) {
        const k = b.dataset.ps, i = Number(b.dataset.i);
        if (k === 'kadd') return load().then(() => { const p = needPose(); if (!p) return; const last = cur.keys[cur.keys.length - 1]; cur.keys.push(Object.assign({ t: last ? Number(last.t) + 2 : 0, pose: p }, st.zoom !== null ? { zoom: st.zoom } : {})); saveDraft(); viewPath(); });
        if (k === 'knew') { const last = cur.keys[cur.keys.length - 1]; cur.keys.push(last ? Object.assign({}, last, { t: Number(last.t) + 2, pose: last.pose.slice(), shot: false }) : { t: 0, pose: [0, 1.5, 0, 0, 0, 0] }); saveDraft(); return viewPath(); }
        if (k === 'kdel') { cur.keys.splice(i, 1); saveDraft(); return viewPath(); }
        if (k === 'kgrab') return load().then(() => { const p = needPose(); if (p) { cur.keys[i].pose = p; saveDraft(); viewPath(); } });
        if (k === 'kgo') return api('cam_cmd', { cmd: 'Pose', value: JSON.stringify(cur.keys[i].pose) }).then(r => toast('\uE046 ' + T(r.msg))).catch(e => toast(e.message, true));
        if (k === 'clear') { if (cur.keys.length && (await UI.confirmAsk(T('Alle Punkte dieser Fahrt löschen?')))) { cur.keys = []; saveDraft(); viewPath(); } return; }
        if (k === 'psave') return api('ps_path_save', { path: JSON.stringify(cur) }).then(r => { st = r; toast('\uE000 ' + T(r.msg)); viewPath(); }).catch(e => toast(e.message, true));
        if (k === 'pload') { const x = st.paths.find(p => p.name === b.dataset.n); if (x) { cur = JSON.parse(JSON.stringify(x)); saveDraft(); viewPath(); } return; }
        if (k === 'pdel') { if ((await UI.confirmAsk(T('Fahrt löschen?') + ' ' + b.dataset.n))) api('ps_path_delete', { name: b.dataset.n }).then(r => { st = r; viewPath(); }).catch(e => toast(e.message, true)); return; }
        if (k === 'pplay' || k === 'play') {
            const input = k === 'pplay' ? { name: b.dataset.n } : { path: JSON.stringify(cur) };
            return api('ps_play', input).then(r => { st = r; toast('▶ ' + T(r.msg)); status(); poll(); }).catch(e => toast(e.message, true));
        }
    }

    // ================================================================ 🎞 Serienbilder
    let bo = Object.assign({ count: 8, pattern: 'even', interval: 1.5, group: 3, pause: 5, list: '1 1 2', delay: 3, move: 'orbit', radius: 2, degrees: 360, zoom_to: 60, rise: 1, dolly: 1.5, settle: 400, pose: '' }, store.get('psBurst', {}));
    const field = (k, label, attrs) => '<label class="small"><span>' + esc(T(label)) + '</span><input type="number" inputmode="decimal" data-pb="' + k + '" value="' + esc(String(bo[k])) + '" ' + attrs + '></label>';
    function viewBurst() {
        const b = C.cleanBurst(bo);
        const pat = '<div data-ps-status></div>' + runBtns('Serie starten')
            + '<div class="cv-form">' + field('count', 'Anzahl Fotos', 'min="1" max="100" step="1"')
            + '<label class="small"><span>' + esc(T('Muster')) + '</span><select data-pb="pattern">' + opt([['even', T('Gleichmäßig')], ['faster', T('Immer schneller')], ['slower', T('Immer langsamer')], ['groups', T('Gruppen mit Pause')], ['list', T('Eigene Abstände')]], b.pattern) + '</select></label>'
            + field('interval', 'Abstand (s)', 'min="0.3" max="600" step="0.1"') + field('delay', 'Start nach (s)', 'min="0" max="60" step="1"')
            + (b.pattern === 'groups' ? field('group', 'Fotos je Gruppe', 'min="1" max="50" step="1"') + field('pause', 'Pause zwischen Gruppen (s)', 'min="0.3" max="600" step="0.5"') : '')
            + (b.pattern === 'list' ? '<label class="small cv-wide"><span>' + esc(T('Abstände in Sekunden (werden wiederholt)')) + '</span><input type="text" data-pb="list" value="' + esc(bo.list) + '" placeholder="1 1 2 0.5"></label>' : '')
            + '</div><p class="small muted">' + esc(T('Mindestens 0,3 s zwischen zwei Fotos. Panik und Privat-Modus stoppen die Serie sofort.')) + '</p>';
        const mv = '<div class="cv-form"><label class="small cv-wide"><span>' + esc(T('Bewegung je Foto')) + '</span><select data-pb="move">' + opt([['none', T('Keine')], ['orbit', T('Umkreisen (ums Motiv vor der Kamera)')], ['zoom', T('Zoom-Fahrt')], ['rise', T('Heben / Senken')], ['dolly', T('Heranfahren / Zurückfahren')]], b.move) + '</select></label>'
            + (b.move === 'orbit' ? field('radius', 'Abstand zum Motiv (m)', 'min="0.2" max="50" step="0.1"') + field('degrees', 'Winkel gesamt (°)', 'min="-720" max="720" step="15"') : '')
            + (b.move === 'zoom' ? field('zoom_to', 'Ziel-Zoom', 'min="20" max="150" step="1"') : '')
            + (b.move === 'rise' ? field('rise', 'Höhe gesamt (m)', 'min="-20" max="20" step="0.1"') : '')
            + (b.move === 'dolly' ? field('dolly', 'Strecke gesamt (m)', 'min="-50" max="50" step="0.1"') : '')
            + (b.move !== 'none' ? field('settle', 'Warten nach der Bewegung (ms)', 'min="0" max="5000" step="50"') : '')
            + (['orbit', 'rise', 'dolly'].includes(b.move) ? '<label class="small cv-wide"><span>' + esc(T('Ausgangs-Pose (leer = aktuelle Kamera)')) + '</span><input type="text" data-pb="pose" value="' + esc(bo.pose) + '" placeholder="X Y Z  RX RY RZ" spellcheck="false"></label>' : '')
            + '</div>' + (['orbit', 'rise', 'dolly'].includes(b.move) ? '<p class="small muted">' + esc(T('Aktuelle Kamera-Pose')) + ': <span class="mono">' + esc(st && st.pose ? poseText(st.pose) : '–') + '</span></p>' : '')
            + '<p class="small muted">' + esc(T('Beim Umkreisen liegt das Motiv in der eingestellten Entfernung vor der Kamera; die Kamera dreht sich mit und schaut immer darauf.')) + '</p>';
        const prev = '<div class="ps-plots"><figure><figcaption class="small muted">' + esc(T('Zeitleiste')) + '</figcaption><svg class="ps-plot ps-wide" data-pb-plot="time" viewBox="0 0 300 80" role="img" aria-label="' + esc(T('Zeitleiste der Fotos')) + '"></svg></figure>'
            + '<figure><figcaption class="small muted">' + esc(T('Kamera-Stellungen von oben')) + '</figcaption><svg class="ps-plot" data-pb-plot="top" viewBox="0 0 300 200" role="img" aria-label="' + esc(T('Kamera-Stellungen von oben')) + '"></svg></figure></div><p class="small muted" data-pb-info></p>';
        box.innerHTML = '<div class="nc-grid">' + card('\uE034 ' + esc(T('Muster')), pat, 'm') + card('\uE047 ' + esc(T('Kamera je Foto')), mv, 'm') + card('\uE03D ' + esc(T('Ablauf-Vorschau')), prev, 'xl') + '</div>';
        status(); drawBurst();
    }
    function burstStart() { const p = C.cleanPose(bo.pose); return { pose: p || (st && st.pose) || null, zoom: st && st.zoom !== null ? st.zoom : 45 }; }
    function drawBurst() {
        if (!box || sub !== 'burst') return;
        const s0 = burstStart(), demo = !s0.pose, plan = C.burstPlan(bo, demo ? { pose: [0, 1.5, 0, 0, 0, 0], zoom: s0.zoom } : s0);
        const tl = box.querySelector('[data-pb-plot=time]'), top = box.querySelector('[data-pb-plot=top]'); if (!tl) return;
        const tot = Math.max(plan.total, 0.1);
        tl.innerHTML = '<line class="ps-frame" x1="10" y1="40" x2="290" y2="40"/>' + plan.shots.map((s, i) => '<circle class="ps-k shot" cx="' + fmt(10 + 280 * s.at / tot, 1) + '" cy="40" r="4"><title>' + (i + 1) + ': ' + fmt(s.at, 1) + ' s</title></circle>').join('')
            + '<text class="ps-pt" x="10" y="70">0 s</text><text class="ps-pt" x="290" y="70" text-anchor="end">' + fmt(plan.total, 1) + ' s</text>';
        const poses = plan.shots.map(s => s.pose).filter(Boolean);
        if (poses.length) plot(top, poses, poses.map((p, i) => ({ pose: p, shot: true, i })), 0, 2, true, null);
        else top.innerHTML = '<text x="150" y="104" text-anchor="middle" class="ps-pt">' + esc(plan.opts.move === 'zoom' ? T('Zoom') + ' ' + fmt(plan.shots[0].zoom, 0) + ' → ' + fmt(plan.shots[plan.shots.length - 1].zoom, 0) : T('Kamera bleibt stehen')) + '</text>';
        const info = box.querySelector('[data-pb-info]');
        if (info) info.textContent = plan.shots.length + ' ' + T('Fotos') + ' · ' + fmt(plan.total, 1) + ' s' + (demo && poses.length ? ' · ' + T('Beispiel-Pose (noch keine Kamera-Pose von VRChat)') : '');
    }

    // ================================================================ 🎨 Bearbeitung
    const PREV_MAX = 1400;
    let ed = null;   // { rel, img, w, h, base (verkleinert), scale, edit, sel, cropMode }
    const newEdit = () => ({ rot: 0, flip: false, aspect: 'free', crop: { x: 0, y: 0, w: 1, h: 1 }, adjust: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, vignette: 0 }, overlays: [] });
    let pendingRel = '', shots = null, exportOpts = Object.assign({ fmt: 'png', quality: 92, meta: false }, store.get('psExport', {}));
    exportOpts.meta = false;   // Welt-/Spieler-Infos nie aus einer früheren Sitzung übernehmen – jedes Mal bewusst ankreuzen
    const recipes = () => store.get('psEdits', {}) || {};
    function remember() {
        if (!ed) return;
        const r = recipes(); r[ed.rel] = Object.assign({ at: Date.now() }, ed.edit);
        const keys = Object.keys(r).sort((a, b) => (r[b].at || 0) - (r[a].at || 0)).slice(0, 40), out = {};
        for (const k of keys) out[k] = r[k];
        store.set('psEdits', out);
    }
    const ADJ_LABEL = [['exposure', 'Belichtung', 0.05, ' EV'], ['contrast', 'Kontrast', 1, ''], ['saturation', 'Sättigung', 1, ''], ['temperature', 'Temperatur', 1, ''], ['vignette', 'Vignette', 1, '']];
    function viewEdit() {
        const list = shots ? shots.shots.slice(0, 24) : null;
        const pick = (list ? (list.length ? '<div class="ps-pick">' + list.map(s => '<button type="button" class="ps-thumb' + (ed && ed.rel === s.rel ? ' on' : '') + '" data-ps="pick" data-rel="' + esc(s.rel) + '" aria-label="' + esc(T('Bearbeiten')) + ': ' + esc(s.name) + '"><img loading="lazy" alt="" src="nexus.php?shot=' + encodeURIComponent(s.rel) + '&t=1"></button>').join('') + '</div>'
            : '<div class="nc-empty">' + esc(T('Keine Screenshots gefunden – Foto-Ordner unter Einstellungen → Medien prüfen.')) + '</div>') : '<div class="vx-loading">' + esc(T('Lade …')) + '</div>')
            + '<p class="small muted">' + esc(T('Die neuesten 24 Bilder. Weitere findest du im Screenshot-Manager („\uE06A Bearbeiten“).')) + '</p>';
        if (!ed) { box.innerHTML = '<div class="nc-grid">' + card('\uE045 ' + esc(T('Bild wählen')), pick, 'xl') + '</div>'; return; }
        const e = ed.edit;
        const canvas = '<div class="ps-stage"><canvas class="ps-canvas" data-ps-canvas tabindex="0" aria-label="' + esc(T('Vorschau. Im Zuschnitt-Modus mit den Pfeiltasten verschieben, mit Umschalt + Pfeiltasten die Größe ändern.')) + '"></canvas></div>'
            + '<p class="small muted"><b>' + esc(ed.name) + '</b> · ' + ed.w + '×' + ed.h + ' · ' + esc(T('Ausgabe')) + ': <span data-ps-out></span></p>'
            + '<p class="small muted">' + esc(ed.cropMode ? T('Zuschnitt: Rahmen ziehen zum Verschieben, Ecke unten rechts zum Vergrößern.') : T('Klick ins Bild setzt den gewählten Text oder Sticker an diese Stelle.')) + '</p>';
        const tools = '<div class="cv-form">' + ADJ_LABEL.map(([k, l, step, unit]) => { const [lo, hi] = C.ADJ[k]; return '<label class="small"><span>' + esc(T(l)) + ': <b data-ps-o="' + k + '">' + fmt(e.adjust[k], 2) + unit + '</b></span><input type="range" min="' + lo + '" max="' + hi + '" step="' + step + '" value="' + e.adjust[k] + '" data-pa="' + k + '"></label>'; }).join('')
            + '</div><div class="nc-row"><button type="button" class="btn btn-sm" data-ps="adjreset">' + esc(T('Farben zurücksetzen')) + '</button></div>';
        const crop = '<div class="ps-chips" role="group" aria-label="' + esc(T('Seitenverhältnis')) + '">' + [['free', T('Frei')], ['1:1', '1:1'], ['4:5', '4:5 Instagram'], ['9:16', '9:16 Story'], ['16:9', '16:9'], ['3:2', '3:2']].map(([k, l]) => '<button type="button" class="chip' + (e.aspect === k ? ' on' : '') + '" data-ps="aspect" data-v="' + k + '" aria-pressed="' + (e.aspect === k) + '">' + esc(l) + '</button>').join('') + '</div>'
            + '<div class="nc-row"><button type="button" class="btn btn-sm' + (ed.cropMode ? ' btn-on' : '') + '" data-ps="cropmode" aria-pressed="' + !!ed.cropMode + '">\uE075 ' + esc(ed.cropMode ? T('Zuschnitt fertig') : T('Zuschnitt bearbeiten')) + '</button>'
            + '<button type="button" class="btn btn-sm" data-ps="rotl" aria-label="' + esc(T('Nach links drehen')) + '">⟲ 90°</button><button type="button" class="btn btn-sm" data-ps="rotr" aria-label="' + esc(T('Nach rechts drehen')) + '">⟳ 90°</button>'
            + '<button type="button" class="btn btn-sm" data-ps="flip" aria-pressed="' + e.flip + '">⇋ ' + esc(T('Spiegeln')) + '</button><button type="button" class="btn btn-sm" data-ps="cropreset">' + esc(T('Ganzes Bild')) + '</button></div>';
        const sel = e.overlays[ed.sel];
        const ov = '<div class="nc-row"><button type="button" class="btn btn-sm" data-ps="addtext">＋ ' + esc(T('Text')) + '</button></div>'
            + '<div class="ps-chips" role="group" aria-label="' + esc(T('Sticker')) + '">' + C.STICKERS.map(s => '<button type="button" class="chip ps-st" data-ps="addst" data-v="' + s + '" aria-label="' + esc(T('Sticker')) + ' ' + s + '">' + s + '</button>').join('') + '</div>'
            + (e.overlays.length ? '<div class="ps-chips" role="group" aria-label="' + esc(T('Ebenen')) + '">' + e.overlays.map((o, i) => '<button type="button" class="chip' + (i === ed.sel ? ' on' : '') + '" data-ps="osel" data-i="' + i + '" aria-pressed="' + (i === ed.sel) + '">' + esc((o.kind === 'sticker' ? o.text : '“' + (o.text || '…').slice(0, 14) + '”')) + '</button>').join('') + '</div>' : '')
            + (sel ? '<div class="cv-form">' + (sel.kind === 'text' ? '<label class="small cv-wide"><span>' + esc(T('Text')) + '</span><input type="text" maxlength="120" data-po="text" value="' + esc(sel.text) + '"></label>' : '')
                + '<label class="small"><span>' + esc(T('Größe')) + ': <b data-ps-o="osize">' + fmt(sel.size, 0) + ' %</b></span><input type="range" min="2" max="40" step="1" value="' + sel.size + '" data-po="size"></label>'
                + (sel.kind === 'text' ? '<label class="small"><span>' + esc(T('Farbe')) + '</span><input type="color" value="' + esc(sel.color) + '" data-po="color"></label>' : '')
                + '<label class="small"><span>' + esc(T('Waagerecht')) + '</span><input type="range" min="0" max="1" step="0.01" value="' + sel.x + '" data-po="x"></label>'
                + '<label class="small"><span>' + esc(T('Senkrecht')) + '</span><input type="range" min="0" max="1" step="0.01" value="' + sel.y + '" data-po="y"></label>'
                + '<label class="ps-chk small"><input type="checkbox" data-po="shadow"' + (sel.shadow ? ' checked' : '') + '> ' + esc(T('Schatten')) + '</label>'
                + '<div class="cv-wide"><button type="button" class="btn btn-sm" data-ps="odel">✕ ' + esc(T('Ebene entfernen')) + '</button></div></div>' : '');
        const ex = '<div class="cv-form"><label class="small"><span>' + esc(T('Format')) + '</span><select data-pe="fmt">' + opt([['png', 'PNG'], ['jpeg', 'JPEG']], exportOpts.fmt) + '</select></label>'
            + (exportOpts.fmt === 'jpeg' ? '<label class="small"><span>' + esc(T('Qualität')) + ': <b data-ps-o="quality">' + exportOpts.quality + '</b></span><input type="range" min="60" max="100" step="1" value="' + exportOpts.quality + '" data-pe="quality"></label>' : '')
            + '<label class="ps-chk small cv-wide"><input type="checkbox" data-pe="meta"' + (exportOpts.meta ? ' checked' : '') + (exportOpts.fmt === 'png' ? '' : ' disabled') + '> ' + esc(T('Welt- und Spieler-Infos des Originals übernehmen (nur PNG)')) + '</label></div>'
            + '<div class="nc-row"><button type="button" class="btn btn-gold" data-ps="export">\uE000 ' + esc(T('Als neue Datei speichern')) + '</button><button type="button" class="btn btn-sm" data-ps="reset">' + esc(T('Alles zurücksetzen')) + '</button></div>'
            + '<p class="small muted">' + esc(T('Das Original bleibt unverändert. GPS-, Kamera- und andere Metadaten werden immer entfernt; gespeichert wird im Unterordner „VRC Nexus Studio“ deines Foto-Ordners.')) + '</p><p class="small" data-ps-saved></p>';
        box.innerHTML = '<div class="nc-grid">' + card('\uE045 ' + esc(T('Vorschau')), canvas, 'xl') + card('\uE03B ' + esc(T('Farbe & Licht')), tools, 'm')
            + card('\uE075 ' + esc(T('Zuschnitt & Drehen')), crop, 'm') + card('\uE002 ' + esc(T('Text & Sticker')), ov, 'm') + card('\uE000 ' + esc(T('Speichern')), ex, 'm') + card('\uE045 ' + esc(T('Anderes Bild')), pick, 'xl') + '</div>';
        bindCanvas(); draw();
    }
    function openImage(rel) {
        const img = new Image();
        img.decoding = 'async';
        return new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error(T('Das Bild konnte nicht geladen werden.'))); img.src = 'nexus.php?shot=' + encodeURIComponent(rel); }).then(() => {
            const w = img.naturalWidth, h = img.naturalHeight, s = C.fitScale(w, h, PREV_MAX);
            const base = document.createElement('canvas'); base.width = Math.max(1, Math.round(w * s)); base.height = Math.max(1, Math.round(h * s));
            base.getContext('2d').drawImage(img, 0, 0, base.width, base.height);   // einmal verkleinern – jede Änderung rechnet nur noch auf der kleinen Vorschau
            const saved = recipes()[rel];
            ed = { rel, name: String(rel).split(/[\\/]/).pop(), img, w, h, base, edit: saved ? C.cleanEdit(saved) : newEdit(), sel: -1, cropMode: false };
            viewEdit();
        });
    }
    let raf = 0;
    const draw = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
    function paint() {
        if (!ed || !box) return;
        const cv = box.querySelector('[data-ps-canvas]'); if (!cv) return;
        const e = ed.edit, bw = ed.base.width, bh = ed.base.height;
        const shown = ed.cropMode ? Object.assign({}, e, { crop: { x: 0, y: 0, w: 1, h: 1 }, overlays: [] }) : e;
        const out = C.render(ed.base, bw, bh, shown, 1, (w, h) => { cv.width = w; cv.height = h; return cv; });
        if (ed.cropMode) {
            const ctx = out.getContext('2d'), [rw, rh] = C.rotatedSize(bw, bh, e.rot), c = C.cropPixels(e.crop, rw, rh);
            ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.55)';
            ctx.fillRect(0, 0, rw, c.y); ctx.fillRect(0, c.y + c.h, rw, rh - c.y - c.h); ctx.fillRect(0, c.y, c.x, c.h); ctx.fillRect(c.x + c.w, c.y, rw - c.x - c.w, c.h);
            ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, rw / 600); ctx.strokeRect(c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1);
            ctx.setLineDash([4, 4]); ctx.globalAlpha = 0.6;
            for (const f of [1 / 3, 2 / 3]) { ctx.beginPath(); ctx.moveTo(c.x + c.w * f, c.y); ctx.lineTo(c.x + c.w * f, c.y + c.h); ctx.moveTo(c.x, c.y + c.h * f); ctx.lineTo(c.x + c.w, c.y + c.h * f); ctx.stroke(); }
            ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; const hs = Math.max(10, rw / 50); ctx.fillRect(c.x + c.w - hs, c.y + c.h - hs, hs, hs);
            ctx.restore();
        }
        const [rw, rh] = C.rotatedSize(ed.w, ed.h, e.rot), c = C.cropPixels(e.crop, rw, rh), o = box.querySelector('[data-ps-out]');
        if (o) o.textContent = c.w + '×' + c.h;
    }
    /** Zeiger-Position im (gedrehten) Vorschau-Bild in 0…1 */
    function relPos(cv, ev) { const r = cv.getBoundingClientRect(); return [C.clamp((ev.clientX - r.left) / r.width, 0, 1), C.clamp((ev.clientY - r.top) / r.height, 0, 1)]; }
    function setCropPx(c) {
        const [rw, rh] = C.rotatedSize(ed.w, ed.h, ed.edit.rot), k = C.clampCrop(c, rw, rh, ed.edit.aspect);
        ed.edit.crop = C.normCrop(k, rw, rh); remember(); draw();
    }
    function bindCanvas() {
        const cv = box.querySelector('[data-ps-canvas]'); if (!cv) return;
        let drag = null;
        cv.addEventListener('pointerdown', ev => {
            const [u, v] = relPos(cv, ev), e = ed.edit;
            if (ed.cropMode) {
                const [rw, rh] = C.rotatedSize(ed.w, ed.h, e.rot), c = C.cropPixels(e.crop, rw, rh), px = u * rw, py = v * rh, hs = Math.max(24, rw / 25);
                const corner = px > c.x + c.w - hs && py > c.y + c.h - hs && px <= c.x + c.w + 4 && py <= c.y + c.h + 4, inside = px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h;
                drag = { mode: corner ? 'size' : inside ? 'move' : 'new', sx: px, sy: py, c, rw, rh };
            } else {
                if (ed.sel < 0 || !e.overlays[ed.sel]) return;
                drag = { mode: 'ov' }; e.overlays[ed.sel].x = u; e.overlays[ed.sel].y = v; draw();
            }
            cv.setPointerCapture(ev.pointerId);
        });
        cv.addEventListener('pointermove', ev => {
            if (!drag) return;
            const [u, v] = relPos(cv, ev);
            if (drag.mode === 'ov') { const o = ed.edit.overlays[ed.sel]; o.x = u; o.y = v; return draw(); }
            const px = u * drag.rw, py = v * drag.rh, c = drag.c;
            if (drag.mode === 'move') setCropPx({ x: c.x + px - drag.sx, y: c.y + py - drag.sy, w: c.w, h: c.h });
            else if (drag.mode === 'size') setCropPx({ x: c.x, y: c.y, w: c.w + px - drag.sx, h: c.h + py - drag.sy });
            else setCropPx({ x: Math.min(px, drag.sx), y: Math.min(py, drag.sy), w: Math.abs(px - drag.sx), h: Math.abs(py - drag.sy) });
        });
        const end = () => { if (drag) { drag = null; remember(); if (!ed.cropMode) syncOverlayInputs(); } };
        cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
        cv.addEventListener('keydown', ev => {
            if (!/^Arrow/.test(ev.key)) return;
            const step = ev.altKey ? 1 : 10, dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0, dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
            if (ed.cropMode) {
                const [rw, rh] = C.rotatedSize(ed.w, ed.h, ed.edit.rot), c = C.cropPixels(ed.edit.crop, rw, rh), f = rw / 200;
                setCropPx(ev.shiftKey ? { x: c.x, y: c.y, w: c.w + dx * f, h: c.h + dy * f } : { x: c.x + dx * f, y: c.y + dy * f, w: c.w, h: c.h });
            } else if (ed.edit.overlays[ed.sel]) { const o = ed.edit.overlays[ed.sel]; o.x = C.clamp(o.x + dx / 500, 0, 1); o.y = C.clamp(o.y + dy / 500, 0, 1); draw(); syncOverlayInputs(); remember(); }
            else return;
            ev.preventDefault();
        });
    }
    function syncOverlayInputs() { const o = ed && ed.edit.overlays[ed.sel]; if (!o) return; for (const k of ['x', 'y']) { const i = box.querySelector('[data-po="' + k + '"]'); if (i) i.value = o[k]; } }
    async function clickEdit(b) {
        const k = b.dataset.ps, e = ed && ed.edit;
        if (k === 'pick') { b.disabled = true; return openImage(b.dataset.rel).catch(x => { toast(x.message, true); b.disabled = false; }); }
        if (!e) return;
        if (k === 'aspect') { e.aspect = b.dataset.v; const [rw, rh] = C.rotatedSize(ed.w, ed.h, e.rot); e.crop = C.normCrop(C.fitCrop(rw, rh, e.aspect), rw, rh); ed.cropMode = e.aspect !== 'free' || ed.cropMode; }
        else if (k === 'cropmode') ed.cropMode = !ed.cropMode;
        else if (k === 'rotl' || k === 'rotr') { e.rot = (e.rot + (k === 'rotr' ? 90 : 270)) % 360; const [rw, rh] = C.rotatedSize(ed.w, ed.h, e.rot); e.crop = C.normCrop(C.fitCrop(rw, rh, e.aspect), rw, rh); }
        else if (k === 'flip') e.flip = !e.flip;
        else if (k === 'cropreset') { e.aspect = 'free'; e.crop = { x: 0, y: 0, w: 1, h: 1 }; }
        else if (k === 'adjreset') e.adjust = C.cleanAdjust({});
        else if (k === 'reset') { if (!(await UI.confirmAsk(T('Alle Änderungen an diesem Bild verwerfen?')))) return; ed.edit = newEdit(); ed.sel = -1; ed.cropMode = false; }
        else if (k === 'addtext') { e.overlays.push(C.cleanOverlay({ kind: 'text', text: T('Dein Text'), y: 0.88 })); ed.sel = e.overlays.length - 1; }
        else if (k === 'addst') { e.overlays.push(C.cleanOverlay({ kind: 'sticker', text: b.dataset.v, x: 0.85, y: 0.15 })); ed.sel = e.overlays.length - 1; }
        else if (k === 'osel') ed.sel = Number(b.dataset.i) === ed.sel ? -1 : Number(b.dataset.i);
        else if (k === 'odel') { e.overlays.splice(ed.sel, 1); ed.sel = -1; }
        else if (k === 'export') return doExport(b);
        else return;
        if (e.overlays.length > 20) e.overlays.length = 20;
        remember(); viewEdit();
        const f = box.querySelector('[data-ps="' + k + '"]' + (b.dataset.v ? '[data-v="' + b.dataset.v + '"]' : '') + (b.dataset.i ? '[data-i="' + b.dataset.i + '"]' : ''));
        if (f) f.focus();
    }
    /** volle Auflösung: im Worker (OffscreenCanvas), sonst hier im Fenster */
    function renderFull(type, quality) {
        const e = C.cleanEdit(ed.edit);
        const local = () => new Promise((res, rej) => {
            const cv = C.render(ed.img, ed.w, ed.h, e, 1, (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
            cv.toBlob(b => (b ? res(b) : rej(new Error(T('Das Bild konnte nicht erzeugt werden.')))), type, quality);
        });
        if (!window.Worker || !window.OffscreenCanvas || !window.createImageBitmap) return local();
        return createImageBitmap(ed.img).then(bmp => new Promise((res, rej) => {
            let wk;
            try { wk = new Worker('js/nexus-photoworker.js'); } catch (x) { return rej(x); }
            const done = () => { try { wk.terminate(); } catch (x) { /* egal */ } };
            wk.onmessage = m => { done(); if (m.data && m.data.blob) res(m.data.blob); else rej(new Error((m.data && m.data.error) || 'Worker')); };
            wk.onerror = x => { done(); rej(new Error(x.message || 'Worker')); };
            wk.postMessage({ bmp, w: ed.w, h: ed.h, edit: e, type, quality }, [bmp]);
        })).catch(() => local());
    }
    function doExport(b) {
        b.disabled = true; const old = b.textContent; b.textContent = '\uE02B ' + T('Wird gespeichert …');
        const type = exportOpts.fmt === 'jpeg' ? 'image/jpeg' : 'image/png';
        return renderFull(type, exportOpts.quality / 100).then(blob => {
            const fd = new FormData(); fd.append('act', 'ps_export'); fd.append('src', ed.rel); fd.append('meta', exportOpts.meta && exportOpts.fmt === 'png' ? '1' : ''); fd.append('file', blob, 'studio.' + (exportOpts.fmt === 'jpeg' ? 'jpg' : 'png'));
            return fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body: fd }).then(r => r.json().then(d => { if (!r.ok || d.error) throw new Error(d.error || 'Fehler ' + r.status); return d; }));
        }).then(d => {
            toast('\uE000 ' + T('Gespeichert als neue Datei:') + ' ' + d.file);
            const s = box.querySelector('[data-ps-saved]');
            if (s) { s.innerHTML = '\uE00C ' + esc(d.file) + ' <button type="button" class="btn btn-sm" data-ps-open="' + esc(d.rel) + '">\uE043 ' + esc(T('Im Ordner zeigen')) + '</button>'; }
        }).catch(x => toast(x.message, true)).finally(() => { b.disabled = false; b.textContent = old; });
    }

    // ================================================================ Einstieg
    function render(which, el) {
        box = el; sub = which;
        if (!box.dataset.ps) {
            box.dataset.ps = '1';
            box.addEventListener('click', e => {
                const o = e.target.closest('[data-ps-open]');
                if (o) return api('tools_shot_open', { rel: o.dataset.psOpen, folder: '1' }).catch(x => toast(x.message, true));
                const b = e.target.closest('[data-ps]'); if (!b) return;
                if (b.dataset.ps === 'stop') return api('ps_stop').then(r => { st = r; toast('\uE036 ' + T(r.msg)); status(); }).catch(x => toast(x.message, true));
                if (sub === 'path') return clickPath(b);
                if (sub === 'burst') {
                    if (b.dataset.ps === 'play') { const p = C.cleanPose(bo.pose); return api('ps_burst', Object.assign({}, C.cleanBurst(bo), { list: String(bo.list), pose: p ? JSON.stringify(p) : '' })).then(r => { st = r; toast('\uE034 ' + T(r.msg)); status(); poll(); }).catch(x => toast(x.message, true)); }
                    return;
                }
                if (sub === 'edit') return clickEdit(b);
            });
            box.addEventListener('input', e => {
                const x = e.target;
                if (sub === 'path') {
                    if (x.dataset.pk && x.type !== 'checkbox' && x.dataset.pk !== 'pose') setKey(Number(x.dataset.i), x.dataset.pk, x.value);
                    if (x.dataset.psSet === 'rate') { cur.rate = Number(x.value); const o = box.querySelector('[data-ps-o=rate]'); if (o) o.textContent = x.value + ' Hz'; saveDraft(); }
                    if (x.dataset.psSet === 'name') { cur.name = x.value; saveDraft(); }
                }
                if (sub === 'burst' && x.dataset.pb && x.tagName !== 'SELECT') { bo[x.dataset.pb] = x.type === 'number' ? x.value : x.value; store.set('psBurst', bo); drawBurst(); }
                if (sub === 'edit' && ed) {
                    if (x.dataset.pa) { ed.edit.adjust[x.dataset.pa] = Number(x.value); const o = box.querySelector('[data-ps-o="' + x.dataset.pa + '"]'); if (o) o.textContent = fmt(x.value, 2) + (x.dataset.pa === 'exposure' ? ' EV' : ''); draw(); }
                    if (x.dataset.po && ed.edit.overlays[ed.sel]) { const ov = ed.edit.overlays[ed.sel]; const k = x.dataset.po; ov[k] = k === 'text' || k === 'color' ? x.value : k === 'shadow' ? x.checked : Number(x.value); if (k === 'size') { const o = box.querySelector('[data-ps-o=osize]'); if (o) o.textContent = x.value + ' %'; } draw(); }
                    if (x.dataset.pe === 'quality') { exportOpts.quality = Number(x.value); const o = box.querySelector('[data-ps-o=quality]'); if (o) o.textContent = x.value; }
                }
            });
            box.addEventListener('change', e => {
                const x = e.target;
                if (sub === 'path') {
                    if (x.dataset.pk === 'pose') setKey(Number(x.dataset.i), 'pose', x.value);
                    if (x.dataset.pk === 'shot') setKey(Number(x.dataset.i), 'shot', x.checked);
                    if (x.dataset.pk === 't') { cur = Object.assign(cur, { keys: C.cleanPath(cur).keys }); saveDraft(); viewPath(); }
                    if (x.dataset.psSet === 'ease') { cur.ease = x.value; saveDraft(); drawPreview(); }
                    if (x.dataset.psSet === 'loop') { cur.loop = x.checked; saveDraft(); }
                    if (x.dataset.psSet === 'dur') { cur = Object.assign(cur, C.scaleDuration(C.cleanPath(cur), x.value)); saveDraft(); viewPath(); }
                }
                if (sub === 'burst' && x.dataset.pb && x.tagName === 'SELECT') { bo[x.dataset.pb] = x.value; store.set('psBurst', bo); viewBurst(); }
                if (sub === 'edit' && ed) {
                    if (x.dataset.pa || x.dataset.po) { remember(); if (x.dataset.po === 'text' || x.dataset.po === 'shadow') viewEdit(); }
                    if (x.dataset.pe === 'fmt') { exportOpts.fmt = x.value === 'jpeg' ? 'jpeg' : 'png'; store.set('psExport', { fmt: exportOpts.fmt, quality: exportOpts.quality }); viewEdit(); }
                    if (x.dataset.pe === 'meta') exportOpts.meta = x.checked;
                    if (x.dataset.pe === 'quality') store.set('psExport', { fmt: exportOpts.fmt, quality: exportOpts.quality });
                }
            });
        }
        box.innerHTML = '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
        load().catch(x => { st = { paths: [], run: null, pose: null, zoom: null, osc_active: false }; toast(x.message, true); }).then(() => {
            if (sub === 'path') viewPath();
            else if (sub === 'burst') viewBurst();
            else {
                const want = pendingRel; pendingRel = '';
                viewEdit();
                api('tools_shots', { q: '' }).then(d => {
                    shots = d;
                    const rel = want || (ed ? '' : (d.shots[0] && d.shots[0].rel));   // neuestes Bild vorauswählen
                    if (rel && sub === 'edit') return openImage(rel).catch(x => { toast(x.message, true); viewEdit(); });
                    if (sub === 'edit') viewEdit();
                }).catch(x => { shots = { shots: [] }; toast(x.message, true); viewEdit(); });
            }
            if (st && st.run) poll();
        });
    }
    window.NexusPhotoStudio = { render, edit: rel => { pendingRel = String(rel || ''); if (window.NexusOpenTool) window.NexusOpenTool('ps:edit'); } };
})();

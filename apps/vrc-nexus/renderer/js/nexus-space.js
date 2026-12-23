/* VRC Nexus – 🚀 VR-Bewegung (3.3, Spiel & OSC → VR-Bewegung): Space Flight · Space Turn · Space Walk – eigene Umsetzung.
 * Die Bewegung macht der SteamVR-Helfer (Spielbereich verschieben/drehen), hier Einstellungen, Status und Tastenbelegung mit Controller-Grafik.
 * 9.8: zeigt die Belegung, die SteamVR wirklich benutzt (Helfer meldet sie), und erlaubt, sie hier zu ändern (Positivliste je Controller, Prüfung im Backend). */
(function () {
    const UI = window.NexusUI;
    if (!UI) return;
    const esc = UI.esc, api = (a, d) => UI.api(a, d), toast = (m, bad) => UI.toast(m, bad);
    const T = s => (window.t ? window.t(s) : s);
    let box = null, main = null, ed = null, d = null, timer = null, ctrl = 'knuckles';
    let draft = null, draftCtrl = '', edNote = '', edBusy = false, lastEdSig = '';
    try { ctrl = localStorage.getItem('nx_space_ctrl') || 'knuckles'; } catch (e) { /* egal */ }
    const CTRL = [['knuckles', 'Valve Index'], ['oculus_touch', 'Quest / Rift (Touch)'], ['vive_controller', 'Vive (Zauberstab)'], ['holographic_controller', 'Windows MR']];
    const HAND = { left: 'links', right: 'rechts' };
    const SLOT = { click: 'Klick', double: 'Doppelklick', held: 'Halten', long: 'Lang' };

    /** Taste an der Controller-Grafik aus dem Eingabepfad („/input/a“, „thumbstick“ …): a, b, grip, trigger, stick, menu – sonst '' */
    function keyOf(input) {
        const i = String(input || '').toLowerCase().replace(/^.*\/input\//, '').replace(/^\//, '');
        if (i === 'a' || i === 'x') return 'a';
        if (i === 'b' || i === 'y') return 'b';
        if (/^grip/.test(i)) return 'grip';
        if (/^trigger/.test(i)) return 'trigger';
        if (/^(thumbstick|joystick|trackpad|touchpad)/.test(i)) return 'stick';
        if (/^(system|application_menu|menu)/.test(i)) return 'menu';
        return '';
    }
    const handOf = dev => (/left/i.test(dev || '') ? 'left' : /right/i.test(dev || '') ? 'right' : '');
    const inId = p => String(p || '').replace(/^.*\/input\//, '').replace(/^\//, '').toLowerCase();

    /** schematischer Controller (Draufsicht) – die belegte Taste leuchtet */
    function pad(key, hand) {
        const on = k => key === k ? ' class="on"' : '';
        const m = hand === 'right' ? ' transform="translate(64,0) scale(-1,1)"' : '';
        return '<svg class="sp-ctl" viewBox="0 0 64 96" aria-hidden="true"><g' + m + '>'
            + '<path d="M18 6 h28 a10 10 0 0 1 10 10 v30 a12 12 0 0 1 -6 10 l-4 34 a6 6 0 0 1 -6 5 h-16 a6 6 0 0 1 -6 -5 l-4 -34 a12 12 0 0 1 -6 -10 v-30 a10 10 0 0 1 10 -10 z" class="body"/>'
            + '<rect x="6" y="40" width="6" height="30" rx="3"' + on('grip') + '/>'
            + '<rect x="24" y="0" width="16" height="7" rx="3"' + on('trigger') + '/>'
            + '<circle cx="32" cy="22" r="8"' + on('stick') + '/>'
            + '<circle cx="40" cy="40" r="4.5"' + on('b') + '/>'
            + '<circle cx="28" cy="44" r="4.5"' + on('a') + '/>'
            + '<circle cx="32" cy="58" r="2.5"' + on('menu') + '/>'
            + '</g></svg>';
    }

    // ---------- welche Belegung gilt? ----------
    /** SteamVR hat eine Belegung gemeldet und mindestens ein Controller ist da (sonst wäre „alles nicht belegt“ irreführend) */
    const hasLive = () => !!(d && d.live && d.live.bindings && d.live.ctrl);
    const liveCtrl = () => (hasLive() && CTRL.some(c => c[0] === d.live.ctrl) ? d.live.ctrl : '');
    const curCtrl = () => liveCtrl() || (hasLive() ? d.live.ctrl : ctrl);
    /** 'live' = von SteamVR gemeldet · 'mine' = eigene Belegung der App · 'default' = Standard der App · 'legacy' = feste Tasten */
    function source() {
        if (d.mode === 'legacy') return 'legacy';
        if (hasLive()) return 'live';
        return d.bind && d.bind.mine && d.bind.mine[curCtrl()] ? 'mine' : 'default';
    }
    const fromTriple = v => (v ? [{ hand: v[0], input: v[1], slot: v[2], name: '' }] : []);
    /** alle Belegungen einer Aktion: [{ hand, input, slot, name }] */
    function bindingsOf(id) {
        const src = source(), c = curCtrl();
        if (src === 'live') {
            const a = d.live.bindings.find(x => x.a === id);
            return a ? a.b.map(b => ({ hand: handOf(b.dev), input: inId(b.in), slot: String(b.slot || '').toLowerCase(), name: b.name || '' })) : [];
        }
        if (!d.bind) return [];
        return fromTriple(src === 'mine' ? (d.bind.mine[c] || {})[id] : (d.bind.defaults[c] || {})[id]);
    }
    const inputName = (c, id) => { const l = (d.bind && d.bind.inputs[c]) || [], f = l.find(x => x.id === id); return f ? f.name : (id ? id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' ') : ''); };
    /** SteamVR nutzt etwas anderes als die App erwartet (eigene oder Standard-Belegung)? */
    function mismatch() {
        if (source() !== 'live' || !liveCtrl() || !d.bind) return false;
        const c = liveCtrl(), exp = d.bind.mine[c] || d.bind.defaults[c] || {};
        const sig = l => l.map(b => b.hand + '/' + b.input + '/' + b.slot).sort().join('|');
        return d.bind.actions.some(a => sig(fromTriple(exp[a.id])) !== sig(bindingsOf(a.id)));
    }

    /** eine Zeile: Controller-Grafik + Bezeichnung + Taste · Hand · Auslöser („nicht belegt“, wenn nichts da ist) */
    function row(ids, label) {
        const bs = [].concat(...ids.map(bindingsOf)), c = curCtrl(), f = bs[0];
        const txt = bs.length ? bs.map(b => T(inputName(c, b.input)) + ' · ' + T(HAND[b.hand] || '') + ' · ' + T(SLOT[b.slot] || b.slot)).join('  |  ') : T('nicht belegt');
        return '<div class="sp-map' + (bs.length ? '' : ' none') + '"' + (bs[0] && bs[0].name ? ' title="' + esc(bs.map(b => b.name).filter(Boolean).join(' / ')) + '"' : '') + '>'
            + pad(f ? keyOf(f.input) : '', f ? f.hand : 'left') + '<div><b>' + esc(T(label)) + '</b><small>' + esc(txt) + '</small></div></div>';
    }
    /** feste Tabelle (Legacy-Modus bzw. Rückfall) */
    function scheme(what, label) {
        const leg = d.mode === 'legacy', m = leg ? d.schemes.legacy : (d.schemes.standard[curCtrl()] || d.schemes.standard.knuckles);
        const b = m[what] || ['–', ''];
        let key = d.keys[what];
        if (!leg && (curCtrl() === 'vive_controller' || curCtrl() === 'holographic_controller') && what !== 'turn' && what !== 'walk') key = 'grip';
        const hand = /rechts|right/.test(b[1]) || what === 'walk' || what === 'gravity' ? 'right' : 'left';
        return '<div class="sp-map">' + pad(key, hand) + '<div><b>' + esc(T(label)) + '</b><small>' + esc(b[0]) + ' · ' + esc(T(b[1])) + '</small></div></div>';
    }
    /** Zeilen einer Karte: Standard-Modus = echte/erwartete Belegung, Legacy = feste Tasten (neue Funktionen dort nur über die Knöpfe) */
    const map = (legacyWhat, ids, label) => (d.mode === 'legacy' ? (legacyWhat ? scheme(legacyWhat, label) : '') : row(ids, label));

    const C = k => d.cfg[k];
    const tog = (k, label) => '<label class="sp-tog"><input type="checkbox" data-k="' + k + '"' + (C(k) ? ' checked' : '') + '><span>' + esc(T(label)) + '</span></label>';
    const lock = (k, label) => '<button type="button" class="chip' + (C(k) ? ' on' : '') + '" data-lock="' + k + '">' + (C(k) ? '\uE026 ' : '\uE027 ') + esc(label) + '</button>';
    const mul = v => (v / 100).toFixed(1) + '×';
    /** Anzeige hinter den Reglern (auch beim Ziehen, ohne neu zu zeichnen) */
    const FMT = { 'vr.fly_g': v => (v / 10).toFixed(1) + ' m/s²', 'vr.height_speed': v => v + ' cm/s', 'vr.fly_boost': mul };
    const fmt = (k, v) => (FMT[k] ? FMT[k](v) : /_mul$/.test(k) ? mul(v) : v + ' %');
    const slider = (k, label, min, max) => '<label class="sp-sl"><span>' + esc(T(label)) + '</span><input type="range" min="' + min + '" max="' + max + '" value="' + C(k) + '" data-k="' + k + '"><b>' + fmt(k, C(k)) + '</b></label>';
    const sel = (k, label, opts) => '<label class="sp-sl"><span>' + esc(T(label)) + '</span><select data-k="' + k + '">' + opts.map(([v, l]) => '<option value="' + v + '"' + (String(C(k)) === v ? ' selected' : '') + '>' + esc(T(l)) + '</option>').join('') + '</select></label>';

    function render() {
        if (!box || !d || !main) return;
        if (box.contains(document.activeElement) && document.activeElement.matches('input[type=range]')) return;
        const s = Object.assign({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, d.state || {}), live = !!s.on, src = source(), c = curCtrl();
        const card = (k, ic, title, body) => '<section class="nc-card sp-card sz-m' + (C(k) ? '' : ' off') + '"><header><h4>' + ic + ' ' + esc(title) + '</h4>'
            + '<label class="sp-sw"><input type="checkbox" data-k="' + k + '"' + (C(k) ? ' checked' : '') + ' aria-label="' + esc(title) + '"><i></i></label></header>' + body + '</section>';
        const badge = src === 'live' ? '<span class="sp-badge ok">\uE00C ' + esc(T('aktiv in SteamVR')) + '</span>'
            : src === 'mine' ? '<span class="sp-badge">' + esc(T('Eigene Belegung – SteamVR nicht verbunden')) + '</span>'
            : src === 'default' ? '<span class="sp-badge">' + esc(T('Standard – SteamVR nicht verbunden')) + '</span>' : '';
        const ctrlSel = d.mode === 'standard'
            ? '<label class="sp-sl"><span>' + esc(T('Controller')) + '</span><select data-ctrl="1"' + (liveCtrl() ? ' disabled' : '') + '>'
                + (liveCtrl() || !hasLive() ? '' : '<option value="' + esc(d.live.ctrl) + '" selected>' + esc(d.live.ctrl) + '</option>')
                + CTRL.map(([v, l]) => '<option value="' + v + '"' + (v === c ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>' : '';
        const hint = d.mode === 'standard'
            ? T('Die Tasten lassen sich unten ändern oder in SteamVR: Einstellungen → Controller → Belegung verwalten → VRC Nexus. Sie gelten zusätzlich zu VRChat – doppelt belegte Tasten lösen beides aus.')
            : T('Legacy liest die Tasten direkt vom Controller (ohne SteamVR-Belegung). Grip greift dabei auch in VRChat.');
        main.innerHTML = ''
            + '<section class="nc-card sp-head sz-xl"><div class="sp-st"><span class="sp-dot' + (live ? ' on' : '') + '"></span><div><b>' + esc(T(live ? 'Verbunden' : 'Nicht verbunden')) + '</b><small>' + esc(T(s.status || '')) + (s.auto ? ' · ' + esc(T('automatisch mit VRChat')) : '') + '</small></div>'
            + (d.windows ? '<button type="button" class="btn btn-sm' + (C('vr.space') ? '' : ' btn-gold') + '" data-conn="1">' + esc(T(C('vr.space') ? 'Trennen' : 'Verbinden')) + '</button>' : '') + '</div>'
            + (d.windows ? '' : '<p class="small bad">\uE01E ' + esc(T('VR-Bewegung gibt es nur in der Windows-App mit SteamVR.')) + '</p>')
            + '<div class="sp-row">' + tog('vr.space_autostart', 'Beim Start von VRChat in VR starten')
            + sel('vr.space_input', 'Tastenbelegung', [['standard', 'Standard (SteamVR-Eingabe, änderbar)'], ['legacy', 'Legacy (feste Tasten)']]) + ctrlSel + badge + '</div>'
            + (mismatch() ? '<p class="sp-warn" role="status">\uE01E ' + esc(T('SteamVR nutzt eine andere Belegung – in SteamVR „VRC Nexus“ auswählen.')) + ' <button type="button" class="btn btn-sm" data-bind-ui="1">\uE05C ' + esc(T('In SteamVR öffnen')) + '</button></p>' : '')
            + (d.bindMsg ? '<p class="sp-warn" role="status">\uE01E ' + esc(d.bindMsg) + '</p>' : '')
            + '<div class="sp-pos"><span>X <b>' + s.x.toFixed(2) + '</b></span><span>Y <b>' + s.y.toFixed(2) + '</b></span><span>Z <b>' + s.z.toFixed(2) + '</b> m</span><span>Yaw <b>' + s.yaw + '°</b></span><span>Pitch <b>' + s.pitch + '°</b></span><span>Roll <b>' + s.roll + '°</b></span>'
            + (s.drag ? '<span class="sp-drag">\uE024 ' + esc(T('greift')) + '</span>' : '') + (s.pause ? '<span class="sp-drag">\uE035 ' + esc(T('pausiert')) + '</span>' : '') + (s.mark ? '<span class="sp-mark">\uE04E ' + esc(T('Position gemerkt')) + '</span>' : '')
            + '<button type="button" class="btn btn-sm" data-reset="1">↺ ' + esc(T('Alles zurücksetzen')) + '</button></div>'
            + '<p class="nx-hint">' + esc(hint) + '</p></section>'
            // 🚀 Space Flight
            + card('vr.fly_on', '\uE065', 'Space Flight', '<p class="sp-desc">' + esc(T('Spielbereich verschieben: Taste halten und die Welt greifen – Hand ziehen bewegt dich.')) + '</p>'
                + '<div class="sp-grid">' + sel('vr.fly_hand', 'Greifen mit', [['both', 'beiden Händen'], ['left', 'linker Hand'], ['right', 'rechter Hand']])
                + slider('vr.fly_mul', 'Drag-Multiplikator', 10, 500) + tog('vr.fly_gravity', 'Gravitation') + slider('vr.fly_g', 'Stärke', 10, 300)
                + slider('vr.fly_boost', 'Boost-Multiplikator', 150, 500) + slider('vr.height_speed', 'Boden heben/senken', 10, 200) + '</div>'
                + '<div class="sp-locks"><span>' + esc(T('Achsensperre')) + '</span>' + lock('vr.fly_lock_x', 'X') + lock('vr.fly_lock_y', 'Y') + lock('vr.fly_lock_z', 'Z') + '</div>'
                + '<div class="sp-maps">' + map('reset', ['space_reset'], 'Position zurücksetzen') + map('fly', ['fly_left', 'fly_right'], 'Drag-Steuerung') + map('gravity', ['gravity'], 'Gravitations-Steuerung')
                + map('', ['height_up'], 'Boden heben') + map('', ['height_down'], 'Boden senken') + map('', ['boost'], 'Flug-Boost (halten)') + '</div>')
            // 🔄 Space Turn
            + card('vr.turn_on', '\uE00D', 'Space Turn', '<p class="sp-desc">' + esc(T('Spielbereich drehen: Taste halten und die Hand um dich herum bewegen.')) + '</p>'
                + '<div class="sp-grid">' + slider('vr.turn_mul', 'Turn-Multiplikator', 10, 400) + slider('vr.turn_smooth', 'Glättung', 0, 95)
                + sel('vr.turn_comfort', 'Komfortmodus', [['0', 'fließend'], ['15', 'Stufen 15°'], ['30', 'Stufen 30°'], ['45', 'Stufen 45°']]) + tog('vr.turn_invert', 'Richtung umkehren')
                + sel('vr.turn_snap', 'Sofortdrehung um', [['15', '15°'], ['30', '30°'], ['45', '45°'], ['90', '90°']]) + '</div>'
                + '<div class="sp-maps">' + map('turn', ['turn_left', 'turn_right'], 'Dreh-Steuerung') + map('', ['snap_left'], 'Sofortdrehung links') + map('', ['snap_right'], 'Sofortdrehung rechts') + map('reset', ['space_reset'], 'Drehung zurücksetzen') + '</div>')
            // 🧭 Space Walk
            + card('vr.walk_on', '\uE04E', 'Space Walk', '<p class="sp-desc">' + esc(T('Ausrichtung ändern (Pitch / Roll / Yaw): Taste halten und die Hand drehen – z. B. an Wänden oder Decken laufen.')) + '</p>'
                + '<div class="sp-grid">' + slider('vr.walk_mul', 'Rotations-Multiplikator', 10, 400) + slider('vr.walk_smooth', 'Glättung', 0, 95)
                + tog('vr.walk_momentum', 'Nachrollen') + tog('vr.walk_invert', 'Richtung umkehren') + '</div>'
                + '<div class="sp-locks"><span>' + esc(T('Ausrichtung sperren')) + '</span>' + lock('vr.walk_lock_pitch', 'Pitch') + lock('vr.walk_lock_roll', 'Roll') + lock('vr.walk_lock_yaw', 'Yaw') + '</div>'
                + '<div class="sp-maps">' + map('walk', ['walk_left', 'walk_right'], 'Walk-Steuerung') + map('reset', ['space_reset'], 'Ausrichtung zurücksetzen') + '</div>')
            // 📍 Allgemein: Pause und Marke (auch ohne Controller-Taste per Knopf)
            + '<section class="nc-card sp-card sz-m"><header><h4>\uE034 ' + esc(T('Pause & Marke')) + '</h4></header>'
            + '<p class="sp-desc">' + esc(T('Pause hält alle Bewegungen an (die Position bleibt). Die Marke merkt sich die Lage des Spielbereichs, bis die VR-Bewegung getrennt wird.')) + '</p>'
            + '<div class="sp-btns"><button type="button" class="btn" data-mk="space_pause"' + (live ? '' : ' disabled') + '>' + (s.pause ? '▶ ' + esc(T('Fortsetzen')) : '\uE035 ' + esc(T('Pause'))) + '</button>'
            + '<button type="button" class="btn" data-mk="space_mark_save"' + (live ? '' : ' disabled') + '>\uE04E ' + esc(T('Position merken')) + '</button>'
            + '<button type="button" class="btn" data-mk="space_mark_go"' + (live && s.mark ? '' : ' disabled') + '>↩ ' + esc(T('Zur Marke')) + '</button></div>'
            + (d.mode === 'legacy' ? '<p class="nx-hint">' + esc(T('Im Legacy-Modus gibt es dafür keine Controller-Tasten – bitte diese Knöpfe benutzen.')) + '</p>' : '')
            + '<div class="sp-maps">' + map('', ['move_pause'], 'Bewegung pausieren/fortsetzen') + map('', ['mark_save'], 'Position merken') + map('', ['mark_go'], 'Zur gemerkten Position') + '</div></section>';
        renderEd();
    }

    // ---------- Belegung ändern (nur Standard-Modus in der Windows-App) ----------
    const copy = o => JSON.parse(JSON.stringify(o || {}));
    function startDraft(c) { draft = copy((d.bind.mine && d.bind.mine[c]) || (d.bind.defaults && d.bind.defaults[c])); draftCtrl = c; edNote = ''; }
    /** Doppelbelegungen im Entwurf: [[Aktion, Aktion], …] */
    function conflicts() {
        const seen = {}, out = [];
        for (const a of d.bind.actions) { const v = draft[a.id]; if (!v) continue; const k = v.join('/'); if (seen[k]) out.push([seen[k], a.label]); else seen[k] = a.label; }
        return out;
    }
    const inputsFor = (c, hand) => (d.bind.inputs[c] || []).filter(i => i.hands.includes(hand));
    const slotOk = (c, input, slot) => { const i = (d.bind.inputs[c] || []).find(x => x.id === input); return i && i.slots.includes(slot) ? slot : 'click'; };
    function renderEd() {
        if (!ed || !d) return;
        const show = d.mode === 'standard' && d.windows && !!d.bind;
        ed.hidden = !show;
        if (!show) return;
        const c = curCtrl(), cname = (CTRL.find(x => x[0] === c) || [c, c])[1];
        if (!d.bind.inputs[c]) {
            ed.innerHTML = '<header><h4>\uE05C ' + esc(T('Belegung ändern')) + '</h4></header><p class="sp-desc">' + esc(T('Für diesen Controller gibt es hier noch keine Belegung – bitte in SteamVR ändern.')) + '</p>'
                + '<div class="sp-btns"><button type="button" class="btn" data-bind-ui="1">\uE05C ' + esc(T('In SteamVR öffnen')) + '</button></div>';
            return;
        }
        if (!draft || draftCtrl !== c) startDraft(c);
        const conf = conflicts(), hasMine = !!(d.bind.mine && d.bind.mine[c]);
        const opt = (v, l, cur) => '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(l) + '</option>';
        const rows = d.bind.actions.map(a => {
            const v = draft[a.id], h = v ? v[0] : '', lbl = T(a.label);
            const ins = h ? inputsFor(c, h) : [], cur = v && ins.find(i => i.id === v[1]);
            return '<div class="sp-er" role="row"><span class="sp-erl">' + esc(lbl) + '</span>'
                + '<select data-ed="hand" data-a="' + a.id + '" aria-label="' + esc(lbl + ' – ' + T('Hand')) + '">' + opt('', T('nicht belegt'), h) + opt('left', T('links'), h) + opt('right', T('rechts'), h) + '</select>'
                + '<select data-ed="in" data-a="' + a.id + '" aria-label="' + esc(lbl + ' – ' + T('Taste')) + '"' + (h ? '' : ' disabled') + '>' + (h ? ins.map(i => opt(i.id, T(i.name), v[1])).join('') : '') + '</select>'
                + '<select data-ed="slot" data-a="' + a.id + '" aria-label="' + esc(lbl + ' – ' + T('Auslöser')) + '"' + (h ? '' : ' disabled') + '>' + (cur ? cur.slots.map(sl => opt(sl, T(SLOT[sl] || sl), v[2])).join('') : '') + '</select></div>';
        }).join('');
        const sig = JSON.stringify([c, draft, conf.length, hasMine, edNote, edBusy]);
        if (sig === lastEdSig && ed.firstChild) return;
        lastEdSig = sig;
        const focus = document.activeElement && ed.contains(document.activeElement) ? [document.activeElement.dataset.ed, document.activeElement.dataset.a, document.activeElement.dataset.edAct] : null;
        ed.innerHTML = '<header><h4>\uE05C ' + esc(T('Belegung ändern')) + ' <small>· ' + esc(cname) + '</small></h4></header>'
            + '<p class="sp-desc">' + esc(T('Wähle je Funktion Hand, Taste und Auslöser. Die App schreibt daraus die SteamVR-Belegung „VRC Nexus“. Nicht aufgeführte Tasten (z. B. System) lassen sich nicht belegen.')) + '</p>'
            + '<p class="nx-hint">' + esc(T('Achtung: Die Tasten wirken zusätzlich in VRChat. Ein Doppelklick oder langer Druck gibt nur einen kurzen Impuls, zum Halten (Flug, Drehen) bitte „Klick“ wählen.')) + '</p>'
            + '<div class="sp-ed" role="table"><div class="sp-er sp-eh" role="row"><span>' + esc(T('Funktion')) + '</span><span>' + esc(T('Hand')) + '</span><span>' + esc(T('Taste')) + '</span><span>' + esc(T('Auslöser')) + '</span></div>' + rows + '</div>'
            + (conf.length ? '<p class="sp-warn" role="alert">\uE01E ' + esc(T('Doppelt belegt (gleiche Taste und gleicher Auslöser):')) + ' ' + esc(conf.map(x => T(x[0]) + ' + ' + T(x[1])).join('; ')) + '</p>' : '')
            + (edNote ? '<p class="sp-warn" role="alert">\uE01E ' + esc(edNote) + '</p>' : '')
            + '<div class="sp-btns"><button type="button" class="btn btn-gold" data-ed-act="save"' + (conf.length || edBusy ? ' disabled' : '') + '>\uE000 ' + esc(T('Belegung übernehmen')) + '</button>'
            + '<button type="button" class="btn" data-ed-act="reset"' + (edBusy ? ' disabled' : '') + '>↩ ' + esc(T('Auf Standard zurücksetzen')) + '</button>'
            + '<button type="button" class="btn" data-bind-ui="1">\uE05C ' + esc(T('In SteamVR öffnen')) + '</button></div>';
        if (focus && (focus[0] || focus[2])) {
            const el = focus[2] ? ed.querySelector('[data-ed-act="' + focus[2] + '"]') : ed.querySelector('[data-ed="' + focus[0] + '"][data-a="' + focus[1] + '"]');
            if (el && !el.disabled) el.focus();
        }
    }
    function editChange(el) {
        const c = curCtrl(), a = el.dataset.a, kind = el.dataset.ed, v = draft[a];
        if (kind === 'hand') {
            if (!el.value) delete draft[a];
            else {
                const ins = inputsFor(c, el.value); if (!ins.length) return;
                const inp = v && ins.some(i => i.id === v[1]) ? v[1] : ins[0].id;
                draft[a] = [el.value, inp, slotOk(c, inp, v ? v[2] : 'click')];
            }
        } else if (v && kind === 'in') draft[a] = [v[0], el.value, slotOk(c, el.value, v[2])];
        else if (v && kind === 'slot') draft[a] = [v[0], v[1], el.value];
        edNote = '';
        renderEd();
    }
    function editAct(what) {
        const c = curCtrl();
        edBusy = true; renderEd();
        const done = r => { d = r; edBusy = false; draft = null; edNote = ''; toast(r.msg); render(); };
        const fail = e => { edBusy = false; edNote = e.message; renderEd(); toast('\uE01E ' + e.message, true); };
        if (what === 'save') api('space_bind_save', { ctrl: c, map: JSON.stringify(draft) }).then(done).catch(fail);
        else api('space_bind_reset', { ctrl: c }).then(done).catch(fail);
    }

    const save = (k, v) => api('space_save', { [k]: v, quiet: '1' }).then(r => { d = r; render(); }).catch(e => toast('\uE01E ' + e.message, true));
    const act = (a, data) => api(a, data).then(r => { d = r; toast(r.msg); render(); }).catch(x => toast('\uE01E ' + x.message, true));
    function bind() {
        box.addEventListener('change', e => {
            const el = e.target;
            if (el.dataset.ed) return editChange(el);
            if (el.dataset.ctrl) { ctrl = el.value; draft = null; try { localStorage.setItem('nx_space_ctrl', ctrl); } catch (x) { /* egal */ } return render(); }
            const k = el.dataset.k; if (!k) return;
            save(k, el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value);
        });
        box.addEventListener('input', e => { const el = e.target; if (el.type === 'range' && el.nextElementSibling && el.dataset.k) el.nextElementSibling.textContent = fmt(el.dataset.k, +el.value); });
        box.addEventListener('click', e => {
            const l = e.target.closest('[data-lock]'); if (l) return save(l.dataset.lock, C(l.dataset.lock) ? '0' : '1');
            if (e.target.closest('[data-conn]')) return save('vr.space', C('vr.space') ? '0' : '1');
            if (e.target.closest('[data-reset]')) return api('space_reset').then(r => { d = r; toast(r.msg); render(); }).catch(x => toast('\uE01E ' + x.message, true));
            const mk = e.target.closest('[data-mk]'); if (mk && !mk.disabled) return act(mk.dataset.mk);
            if (e.target.closest('[data-bind-ui]')) return act('space_bind_ui');
            const ea = e.target.closest('[data-ed-act]'); if (ea && !ea.disabled) return editAct(ea.dataset.edAct);
        });
    }
    function poll() {
        clearTimeout(timer);
        if (!box || !box.offsetParent) return;
        timer = setTimeout(() => api('space_get').then(r => { d = r; render(); }).catch(() => {}).finally(poll), 1000);
    }
    window.NexusSpace = {
        keyOf,
        open(el) {
            if (!el) return;
            if (box !== el) {
                box = el; box.innerHTML = '<div class="sp"><div class="sp-main"></div><section class="nc-card sp-card sp-edit sz-xl" hidden></section></div>';
                main = box.querySelector('.sp-main'); ed = box.querySelector('.sp-edit'); bind();
            }
            if (!d) main.innerHTML = '<div class="vx-loading">' + esc(T('Lade …')) + '</div>';
            api('space_get').then(r => { d = r; render(); poll(); }).catch(e => { main.innerHTML = '<div class="vx-error">\uE01E ' + esc(e.message) + '</div>'; });
        },
    };
})();

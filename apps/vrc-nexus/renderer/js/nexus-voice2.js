/* VRC Nexus – Voice 2.0 Etappe 5: Seite „🎙 Sprachräume“ (eigene Umsetzung).
 *   Zeigt nur, was backend/voice2.js im Status liefert (eigene Kanäle; 18+-Kanäle nur bei aktivem NSFW-Modus – nichts davon wird
 *   zwischengespeichert, beim Verlassen der Seite wird die Anzeige geleert). Audio: nexus-voice2-audio.js über die Brücke
 *   nexus-voice2-bridge.js (MessagePort aus main.js); ohne Port (Browser-Test) arbeitet die Seite nur mit dem Status.
 *   Nicht Ende-zu-Ende – die Hinweiskarte sagt das ehrlich. Alle Server-Texte werden escaped (kein innerHTML mit Server-HTML). */
(function () {
    const UI = window.NexusUI;
    const box = document.getElementById('v2Box');
    if (!UI || !box) return;
    const { api, esc } = UI;
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const fail = e => UI.toast('\uE01E ' + (e && e.message || e), true);
    const KIND_ICON = { club: '\uE03E', group: '\uE03A', public: '\uE03D', adult: '18+' };
    const GUEST = 'Sprachräume gibt es nur mit einem GhostNode-Konto. Bitte zuerst in den Einstellungen bei GhostNode anmelden.';
    const MAX_ROWS = 300;   // Anzeigegrenze (Server-Eingaben sind nicht vertrauenswürdig)

    let st = null, timer = null, busy = false, sig = '', capturing = false, loadErr = '';
    let audio = null, bridge = null, portTried = false, audioErr = '';
    const talking = new Set();
    let selfTalking = false;

    // ---------------------------------------------------------------- Hilfen
    /** VAD-Schwelle ↔ Reglerstellung (0–100, Wurzelskala bis 0,5 – gleiche Skala wie der Pegelbalken) */
    const posOf = v => Math.round(Math.min(100, Math.sqrt(Math.max(0, v) / 0.5) * 100));
    const valOf = p => Math.round(((Math.min(100, Math.max(0, p)) / 100) ** 2 * 0.5) * 10000) / 10000;
    const keyName = c => {
        c = String(c || '');
        if (/^Key[A-Z]$/.test(c)) return c.slice(3);
        if (/^Digit\d$/.test(c)) return c.slice(5);
        if (c === 'Space') return T('Leertaste');
        return c || '–';
    };
    const shown = s => {   // Sichtbarkeit: 18+-Kanäle/-Personen nur, wenn das Backend den NSFW-Modus meldet (zusätzliche Absicherung)
        if (!s) return { channels: [], users: [] };
        const adultOk = !!s.adult_allowed;
        const channels = (Array.isArray(s.channels) ? s.channels : []).filter(c => adultOk || !(c.adult || c.kind === 'adult')).slice(0, MAX_ROWS);
        const ids = new Set(channels.map(c => c.id));
        const users = (Array.isArray(s.users) ? s.users : []).filter(u => u.self || ids.has(u.channel_id)).slice(0, MAX_ROWS);
        return { channels, users };
    };
    function ordered(channels) {
        const ids = new Set(channels.map(c => c.id)), kids = new Map(), out = [];
        channels.forEach(c => { const p = ids.has(c.parent) && c.parent !== c.id ? c.parent : -1; (kids.get(p) || kids.set(p, []).get(p)).push(c); });
        const walk = (p, d, seen) => (kids.get(p) || []).sort((a, b) => (a.position - b.position) || String(a.name).localeCompare(String(b.name))).forEach(c => {
            if (seen.has(c.id)) return; seen.add(c.id); out.push({ c, d: Math.min(d, 4) }); walk(c.id, d + 1, seen);
        });
        walk(-1, 0, new Set());
        return out;
    }
    const btn = (cls, attrs, label) => '<button type="button" class="btn btn-sm' + (cls ? ' ' + cls : '') + '" ' + attrs + '>' + label + '</button>';
    const card = (title, inner, sz, extra) => '<div class="nc-card v2-card sz-' + sz + '"' + (extra || '') + '><h4>' + title + '</h4>' + inner + '</div>';
    const stateText = s => ({ idle: 'Nicht verbunden', connecting: 'Verbinde …', authenticating: 'Melde an …', ready: 'Verbunden', reconnecting: 'Verbindung wird neu aufgebaut …', closed: 'Nicht verbunden' }[s] || 'Nicht verbunden');

    // ---------------------------------------------------------------- Karten
    function controlsCard(s) {
        const live = ['connecting', 'authenticating', 'ready', 'reconnecting'].includes(s.state);
        let h = '<p class="v2-state" role="status"><span class="v2-dot' + (s.connected ? ' on' : '') + '" aria-hidden="true"></span>' + esc(T(stateText(s.state))) + (s.connected && s.host ? ' · <span class="v2-host" data-no-i18n>' + esc(s.host) + '</span>' : '') + '</p>';
        if (s.error) h += '<p class="small warn">\uE01E ' + esc(s.error) + '</p>';
        if (loadErr) h += '<p class="small warn">\uE01E ' + esc(loadErr) + '</p>';
        if (audioErr) h += '<p class="small warn">\uE04B ' + esc(audioErr) + '</p>';
        if (s.panic_closed) h += '<p class="small warn">\uE024 ' + esc(T('Voice wurde wegen Panik getrennt. Verbinde dich erst wieder, wenn du bereit bist.')) + '</p>';
        if (!s.account) {
            h += '<p class="small">' + esc(T(GUEST)) + '</p>'
                + '<div class="nc-row">' + btn('btn-gold', 'data-v2a="account"', '◈ ' + esc(T('GhostNode-Konto verbinden'))) + '</div>';
            return card('\uE04B ' + esc(T('Verbindung')), h, 's');
        }
        h += '<div class="nc-row">' + (live ? btn('btn-gold', 'data-v2a="disconnect"', '\uE036 ' + esc(T('Trennen'))) : btn('btn-gold', 'data-v2a="connect"', '\uE04B ' + esc(T('Verbinden')))) + '</div>';
        h += '<div class="nc-row">'
            + btn('', 'data-v2a="mute" aria-pressed="' + !!s.mic_blocked + '"', (s.mic_blocked ? '\uE04A ' + esc(T('Mikro ist aus')) : '\uE04B ' + esc(T('Mikro ist an'))))
            + btn('', 'data-v2a="deaf" aria-pressed="' + !!s.deaf + '"', (s.deaf ? '\uE031 ' + esc(T('Taub: an')) : '\uE030 ' + esc(T('Taub: aus')))) + '</div>';
        if (s.mode === 'ptt' && s.connected) h += '<div class="nc-row">' + btn('v2-hold', 'data-v2a="hold"', '\uE03F ' + esc(T('Zum Sprechen halten'))) + '</div>';
        h += '<p class="v2-self" role="status" data-v2-self>' + selfText(s) + '</p>';
        return card('\uE04B ' + esc(T('Verbindung')), h, 's');
    }
    function selfText(s) {
        if (!s) return '';
        if (selfTalking) return '<b class="v2-tx">\uE04B ' + esc(T('sendet')) + '</b>';
        return '<span class="small muted">' + (s.mic_blocked ? '\uE04A ' + esc(T('stumm')) : '\uE04B ' + esc(T('bereit'))) + '</span>';
    }
    function channelsCard(s, v) {
        let h;
        if (!s.account) h = '<p class="small muted">' + esc(T('Ohne GhostNode-Konto gibt es keine Sprachräume.')) + '</p>';
        else if (!s.connected) h = '<p class="small muted">' + esc(T('Verbinde dich, um deine Sprachräume zu sehen. Es erscheinen nur Kanäle, die für dich bestimmt sind.')) + '</p>';
        else if (!v.channels.length) h = '<p class="small muted">' + esc(T('Für dich gibt es noch keine Kanäle – sie entstehen automatisch für deine Clubs und Gruppen.')) + '</p>';
        else {
            const cnt = {}; v.users.forEach(u => { cnt[u.channel_id] = (cnt[u.channel_id] || 0) + 1; });
            h = '<ul class="v2-list" role="list">' + ordered(v.channels).map(({ c, d }) => {
                const here = s.channel === c.id, n = cnt[c.id] || 0;
                return '<li class="v2-ch' + (here ? ' here' : '') + '" style="--v2-d:' + d + '"><span class="v2-chn"><span aria-hidden="true">' + (KIND_ICON[c.kind] || '\uE03D') + '</span> <b>' + esc(c.name) + '</b> <small class="muted">' + n + (c.max_users ? ' / ' + Number(c.max_users) : '') + '</small></span>'
                    + (here ? '<span class="v2-here">\uE00C ' + esc(T('hier')) + '</span>' : btn('', 'data-v2a="join" data-ch="' + Number(c.id) + '"' + (c.can_enter ? '' : ' disabled title="' + esc(T('Kein Zutritt')) + '"'), esc(T('Beitreten')))) + '</li>';
            }).join('') + '</ul>';
        }
        return card('\uE057 ' + esc(T('Kanäle')), h, 'm');
    }
    function peopleCard(s, v) {
        let h;
        if (!s.connected) h = '<p class="small muted">' + esc(T('Wenn du verbunden bist, siehst du hier, wer in deinen Kanälen ist.')) + '</p>';
        else if (!v.users.length) h = '<p class="small muted">' + esc(T('Niemand in deinen Kanälen.')) + '</p>';
        else {
            const by = new Map(); v.users.forEach(u => { const k = u.channel_id === null || u.channel_id === undefined ? -1 : u.channel_id; (by.get(k) || by.set(k, []).get(k)).push(u); });
            const names = new Map(v.channels.map(c => [c.id, c.name]));
            h = [...by.entries()].filter(([k]) => k !== -1).map(([k, us]) => '<section class="v2-grp" aria-label="' + esc(names.get(k) || '') + '"><h5>' + esc(names.get(k) || '') + '</h5><ul class="v2-list" role="list">' + us.map(userRow).join('') + '</ul></section>').join('');
            if (!h) h = '<p class="small muted">' + esc(T('Niemand in deinen Kanälen.')) + '</p>';
        }
        return card('\uE03A ' + esc(T('Personen')), h, 'm');
    }
    function userRow(u) {
        const icons = (u.self_mute || u.mute ? '<span title="' + esc(T('stumm')) + '" aria-label="' + esc(T('stumm')) + '">\uE04A</span>' : '') + (u.self_deaf || u.deaf ? '<span title="' + esc(T('taub')) + '" aria-label="' + esc(T('taub')) + '">\uE031</span>' : '');
        const nm = esc(u.name);
        let h = '<li class="v2-u" data-sess="' + Number(u.session) + '"><span class="v2-tk' + (talking.has(u.session) ? ' on' : '') + '" aria-hidden="true"></span><span class="v2-un"><b>' + nm + '</b>' + (u.self ? ' <small class="muted">(' + esc(T('du')) + ')</small>' : '') + ' ' + icons + '</span>';
        if (!u.self) {
            const vol = Math.min(200, Math.max(0, Number(u.volume)));
            h += '<span class="v2-vol"><input type="range" min="0" max="200" step="5" value="' + vol + '" data-v2vol="' + Number(u.session) + '" data-uid="' + esc(u.user_id) + '" aria-label="' + esc(T('Lautstärke von')) + ' ' + nm + '"> <output class="small">' + vol + ' %</output></span>'
                + btn('', 'data-v2a="lmute" data-sess="' + Number(u.session) + '" data-uid="' + esc(u.user_id) + '" aria-pressed="' + !!u.muted_local + '" aria-label="' + esc(T('Lokal stumm schalten')) + ': ' + nm + '"', u.muted_local ? '\uE04A' : '\uE049');
        }
        return h + '</li>';
    }
    function settingsCard(s) {
        const modes = [['ptt', 'Push-to-talk'], ['vad', 'Sprachaktivierung'], ['open', 'Immer offen']];
        let h = '<div class="v2-set"><span class="small muted" id="v2ModeL">' + esc(T('Sprechmodus')) + '</span>'
            + '<div class="nc-row" role="group" aria-labelledby="v2ModeL">' + modes.map(([k, l]) => '<button type="button" class="chip' + (s.mode === k ? ' on' : '') + '" data-v2a="mode" data-m="' + k + '" aria-pressed="' + (s.mode === k) + '">' + esc(T(l)) + '</button>').join('') + '</div>'
            + (s.mode === 'open' ? '<p class="small warn">\uE01E ' + esc(T('Offen: Dein Mikrofon sendet dauerhaft, solange du nicht stumm bist.')) + '</p>' : '') + '</div>';
        h += '<div class="v2-set"><span class="small muted" id="v2KeyL">' + esc(T('Push-to-talk-Taste')) + '</span><div class="nc-row" aria-labelledby="v2KeyL">'
            + '<kbd class="v2-key" data-no-i18n>' + esc(capturing ? '…' : keyName(s.ptt_key)) + '</kbd>' + btn('', 'data-v2a="key"', capturing ? esc(T('Taste drücken … (Esc bricht ab)')) : '\uE05A ' + esc(T('Taste ändern'))) + '</div>'
            + '<p class="small muted">' + esc(T('Die Taste gilt, solange Nexus im Vordergrund ist; Uhr und Stream Deck funktionieren auch sonst.')) + '</p></div>';
        h += '<div class="v2-set"><label class="small muted" for="v2Vad">' + esc(T('Schwelle der Sprachaktivierung')) + '</label>'
            + '<div class="v2-meter" role="meter" aria-label="' + esc(T('Mikrofon-Pegel')) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-v2-meter><i data-v2-fill></i><b data-v2-thr style="left:' + posOf(s.vad_threshold) + '%"></b></div>'
            + '<input type="range" id="v2Vad" min="0" max="100" step="1" value="' + posOf(s.vad_threshold) + '" data-v2a="vad">'
            + '<p class="small muted">' + esc(T('Der Balken zeigt deinen Pegel live, die Marke die Schwelle. Wird nur gemessen, solange du verbunden bist.')) + '</p></div>';
        h += '<label class="v2-chk small"><input type="checkbox" data-v2a="udp"' + (s.udp ? ' checked' : '') + '> ' + esc(T('Schnelle Übertragung (UDP) verwenden, wenn möglich')) + '</label>';
        h += '<fieldset class="v2-set v2-panic"><legend class="small muted">' + esc(T('Bei Panik')) + '</legend>'
            + [['mute', 'Bei Panik: Mikro stumm + 18+-Kanäle verlassen'], ['disconnect', 'Bei Panik: zusätzlich Sprachverbindung trennen']].map(([k, l]) => '<label class="small"><input type="radio" name="v2panic" value="' + k + '" data-v2a="panic"' + (s.panic_voice === k ? ' checked' : '') + '> ' + esc(T(l)) + (k === 'mute' ? ' <em class="muted">(' + esc(T('Standard')) + ')</em>' : '') + '</label>').join('')
            + '<p class="small muted">' + esc(T('Panik schaltet das Mikro immer sofort stumm und verlässt 18+-Kanäle – diese Wahl kann nur mehr tun, nie weniger.')) + '</p></fieldset>';
        return card('\uE03B ' + esc(T('Einstellungen')), h, 'm');
    }
    function noticeCard() {
        return card('\uE026 ' + esc(T('Verschlüsselung')), '<p class="small">' + esc(T('Verschlüsselt (TLS + OCB-AES), aber nicht Ende-zu-Ende – der Server könnte mithören. Für private Gespräche: 1:1-Anruf (Ende-zu-Ende).')) + '</p>', 's');
    }

    // ---------------------------------------------------------------- Zeichnen
    function render(force) {
        if (!st) { box.innerHTML = '<div class="nc-grid">' + card('\uE04B ' + esc(T('Sprachräume')), '<p class="small muted">' + esc(loadErr || T('Lade …')) + '</p>', 'm') + '</div>'; return; }
        const v = shown(st);
        const key = JSON.stringify([st.account, st.state, st.connected, st.error, st.adult_allowed, st.panic_voice, st.panic_closed, st.mode, st.ptt_key, st.vad_threshold, st.udp, st.mic_blocked, st.deaf, st.host, st.channel,
            v.channels.map(c => [c.id, c.parent, c.name, c.kind, c.can_enter, c.max_users, c.position]), v.users.map(u => [u.session, u.name, u.user_id, u.channel_id, u.self, u.mute, u.deaf, u.self_mute, u.self_deaf, u.volume, u.muted_local]), capturing, loadErr, audioErr, [...talking].sort().join(',')]);
        if (!force && key === sig) return;
        sig = key;
        const act = document.activeElement, focus = act && box.contains(act) ? (act.dataset.v2a ? 'a:' + act.dataset.v2a + ':' + (act.dataset.ch || act.dataset.sess || act.dataset.m || act.value || '') : act.dataset.v2vol ? 'v:' + act.dataset.v2vol : '') : '';
        box.innerHTML = '<div class="nc-grid">' + channelsCard(st, v) + peopleCard(st, v) + controlsCard(st) + noticeCard() + settingsCard(st) + '</div>';
        if (focus) {
            const f = focus.split(':');
            const el = f[0] === 'v' ? box.querySelector('[data-v2vol="' + f[1] + '"]') : [...box.querySelectorAll('[data-v2a="' + f[1] + '"]')].find(e => (e.dataset.ch || e.dataset.sess || e.dataset.m || e.value || '') === f[2]);
            if (el) try { el.focus({ preventScroll: true }); } catch (e) { /* egal */ }
        }
        meter(audio ? audio.level : 0);
    }
    function meter(rms) {
        const m = box.querySelector('[data-v2-fill]'); if (!m) return;
        const p = posOf(rms); m.style.width = p + '%';
        const t = st ? posOf(st.vad_threshold) : 0; m.classList.toggle('hot', p >= t && p > 0);
    }
    function setTalk(session, on) {
        if (on) talking.add(session); else talking.delete(session);
        const el = box.querySelector('[data-sess="' + session + '"].v2-u .v2-tk'); if (el) el.classList.toggle('on', on);
    }

    // ---------------------------------------------------------------- Status & Audio
    function apply(s) {
        if (!s || typeof s !== 'object') return;
        st = s; loadErr = '';
        if (!s.connected) { talking.clear(); selfTalking = false; }
        render();
    }
    function refresh() {
        const pane = box.closest('.vx-tab');
        if (pane && pane.hidden) { stopPoll(); return Promise.resolve(); }   // Seite verlassen → Anzeige leeren (nichts zwischenspeichern)
        return api('v2_status').then(apply).catch(e => { loadErr = e.message || String(e); render(true); });
    }
    function startPoll() { if (!timer) timer = setInterval(refresh, 1500); }
    function stopPoll() { if (timer) clearInterval(timer); timer = null; box.innerHTML = ''; sig = ''; st = null; }
    let audioStarting = false;
    if (window.NexusAudio) window.NexusAudio.onChange(() => { if (audio) { audio.outVol = window.NexusAudio.volume(); audio.setDeafened(audio.deafened); } });   // Lautstärke live
    function startAudio(s) {
        const A = window.NexusVoice2Audio, NA = window.NexusAudio;
        if (audio || audioStarting || !A || !bridge) return;
        audioStarting = true;
        // Mikrofon, Ausgabegerät, Lautstärke und Mikrofon-Optionen aus Einstellungen → Audio
        Promise.all(NA ? [NA.resolve(NA.mic(''), 'audioinput'), NA.resolve(NA.speaker(''), 'audiooutput')] : ['', '']).catch(() => ['', '']).then(([micId, sinkId]) => {
            audioStarting = false;
            if (audio || !bridge) return;
            const c = NA ? NA.constraints({}) : {};
            startAudioWith(s, A, { micId, sinkId, outputVolume: NA ? NA.volume() : 1, echoCancellation: c.echoCancellation, noiseSuppression: c.noiseSuppression, autoGainControl: c.autoGainControl });
        });
    }
    function startAudioWith(s, A, dev) {
        audio = new A.Voice2Audio(Object.assign({ mode: s.mode, pttKey: s.ptt_key, vadThreshold: s.vad_threshold, muted: !!s.mic_blocked }, dev), { send: f => bridge.send(f), keyTarget: document });
        audio.setDeafened(!!s.deaf);
        audio.on('level', e => meter(e.rms));
        audio.on('talking', e => { if (e.self) { selfTalking = !!e.talking; const el = box.querySelector('[data-v2-self]'); if (el && st) el.innerHTML = selfText(st); } else setTalk(e.session, !!e.talking); });
        audio.on('error', e => { audioErr = e && e.message || ''; render(true); });
        audio.start().then(ok => { if (ok) { if (audioErr) { audioErr = ''; render(true); } } else { audioErr = audio ? audio.error : ''; render(true); } }).catch(() => { });
    }
    function stopAudio() {
        const a = audio; audio = null; selfTalking = false; talking.clear();
        if (a) { try { a.dispose(); } catch (e) { /* egal */ } }
    }
    function initPort() {
        if (portTried) return; portTried = true;
        const B = window.NexusVoice2Bridge;
        if (!B || !window.NexusVoice2Audio || !window.NexusVoice2Host) return;   // Browser-Test / Handy: nur Status, kein Audio
        B.requestPort(window).then(port => {
            if (!port) return;
            bridge = B.attach(port, () => audio, {
                onState: s => { apply(s); if (s && s.connected && !audio) startAudio(s); else if (s && !s.connected && audio) stopAudio(); },
                onStart: m => { if (!audio && st) startAudio(Object.assign({}, st, m)); else if (!audio) startAudio(m); },
                onStop: stopAudio,
            });
        }).catch(() => { });
    }

    // ---------------------------------------------------------------- Aktionen
    function run(act, data, then) {
        if (busy) return Promise.resolve(); busy = true;
        return api(act, data).then(r => { if (then) then(r); }).catch(fail).finally(() => { busy = false; });
    }
    const patch = o => api('v2_settings', o).then(() => { if (st) Object.assign(st, o); if (audio) { if (o.mode) audio.setMode(o.mode); if (o.ptt_key) audio.setPttKey(o.ptt_key); if (o.vad_threshold !== undefined) audio.setVad({ threshold: o.vad_threshold }); } render(true); }).catch(e => { fail(e); refresh(); });
    box.addEventListener('click', e => {
        const b = e.target.closest('[data-v2a]'); if (!b || b.disabled) return;
        const a = b.dataset.v2a;
        if (a === 'connect') { b.disabled = true; run('v2_connect', {}, apply).finally(() => refresh()); }
        else if (a === 'disconnect') run('v2_disconnect', {}, r => { apply(r); stopAudio(); });
        else if (a === 'account') UI.tab('plugins');
        else if (a === 'mute') run('v2_mute', { on: !st.mic_blocked }, apply);
        else if (a === 'deaf') run('v2_deaf', { on: !st.deaf }, apply);
        else if (a === 'join') run('v2_join', { channel: b.dataset.ch }, apply);
        else if (a === 'mode') patch({ mode: b.dataset.m });
        else if (a === 'key') { capturing = !capturing; render(true); }
        else if (a === 'lmute') {
            const u = st.users.find(x => String(x.session) === b.dataset.sess); if (!u) return;
            const muted = !u.muted_local, vol = u.volume;
            api('v2_volume', { user_id: b.dataset.uid, session: b.dataset.sess, volume: vol, muted }).then(() => { u.muted_local = muted; render(true); }).catch(fail);
        }
    });
    box.addEventListener('change', e => {
        const t = e.target;
        if (t.dataset.v2vol !== undefined) {
            const u = st && st.users.find(x => String(x.session) === t.dataset.v2vol); const vol = Number(t.value);
            api('v2_volume', { user_id: t.dataset.uid, session: t.dataset.v2vol, volume: vol, muted: !!(u && u.muted_local) }).then(() => { if (u) u.volume = vol; render(true); }).catch(fail);
        } else if (t.dataset.v2a === 'vad') patch({ vad_threshold: valOf(Number(t.value)) });
        else if (t.dataset.v2a === 'udp') patch({ udp: t.checked });
        else if (t.dataset.v2a === 'panic' && t.checked) patch({ panic_voice: t.value });
    });
    box.addEventListener('input', e => {
        const t = e.target;
        if (t.dataset.v2vol !== undefined) { const o = t.parentNode.querySelector('output'); if (o) o.textContent = t.value + ' %'; }
        else if (t.dataset.v2a === 'vad') { const m = box.querySelector('[data-v2-thr]'); if (m) m.style.left = t.value + '%'; }
    });
    // Zum Sprechen halten (Zeiger + Tastatur: Leertaste/Enter gedrückt halten)
    const ptt = down => api('v2_ptt', { down }).catch(() => { });
    box.addEventListener('pointerdown', e => {
        if (!e.target.closest('[data-v2a="hold"]')) return;
        ptt(true);
        const up = () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); ptt(false); };
        window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
    box.addEventListener('keydown', e => { if (e.target.closest && e.target.closest('[data-v2a="hold"]') && (e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); ptt(true); } });
    box.addEventListener('keyup', e => { if (e.target.closest && e.target.closest('[data-v2a="hold"]') && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); ptt(false); } });
    // PTT-Taste wählen: nächste Taste übernehmen
    document.addEventListener('keydown', e => {
        if (!capturing) return;
        e.preventDefault(); e.stopPropagation();
        capturing = false;
        if (e.code === 'Escape') return render(true);
        if (/^[A-Za-z0-9]{1,32}$/.test(e.code || '')) patch({ ptt_key: e.code }); else render(true);
    }, true);

    window.NexusVoice2 = {
        open() {
            if (!window.NexusUI) return;
            initPort(); render(true); refresh().finally(startPoll);
        },
        /** für Tests */
        _state: () => st,
    };
})();

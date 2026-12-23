/* VRC Nexus – Oberfläche. Alle Daten kommen als JSON von nexus.php; Texte von VRChat werden immer maskiert. */
(function () {
    const $ = (s, r) => (r || document).querySelector(s);
    const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    /* VRChat-Bilder (api.vrchat.cloud/…/file|image/file_…) brauchen das Anmelde-Cookie → über den Bildweg der App (nexus.php?img=…) laden */
    const VRC_PIC = /^https:\/\/api\.vrchat\.cloud\/api\/1\/(file|image)\/(file_[0-9a-f-]{36})\/(\d+)(?:\/(\d+|file))?/i;
    // ---------- Benutzerfarben (Einstellungen → Oberfläche → Benutzerfarben) ----------
    const RANK_KEY = { 'Visitor': 'visitor', 'New User': 'new', 'User': 'user', 'Known User': 'known', 'Trusted User': 'trusted', 'VRChat-Team': 'team', 'Nuisance': 'nuisance' };
    function idColor(id) { let h = 0; for (const ch of String(id || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return 'hsl(' + (h % 360) + ', 70%, ' + (58 + (h >> 9) % 12) + '%)'; }
    /** u = Objekt mit trust [Name, Farbe] und id */
    function tcol(u) {
        const s = (window.VRCX && window.VRCX.ui) || {}, t = (u && u.trust) || [];
        if (s['ui.ucol_id'] && u && u.id && t[0] !== 'VRChat-Team') return idColor(u.id);
        const c = s['ui.ucol_' + RANK_KEY[t[0]]];
        return /^#[0-9a-f]{6}$/i.test(c || '') ? c : (t[1] || 'inherit');
    }
    const pic = u => {
        u = typeof u === 'string' ? u : '';
        const m = VRC_PIC.exec(u);
        if (m) return 'nexus.php?img=' + m[2] + '&v=' + m[3] + (/^\d+$/.test(m[4] || '') ? '&s=' + m[4] : '');
        return /^https:\/\//.test(u) || /^nexus\.php\?img=file_/.test(u) ? u : '';
    };
    const img = (u, cls, alt) => (u = pic(u)) ? '<img class="' + cls + '" src="' + esc(u) + '" alt="' + esc(alt || '') + '" loading="lazy" referrerpolicy="no-referrer">' : '<span class="' + cls + ' vx-noimg">\uE06D</span>';
    // Sicherheitsnetz für alle übrigen Stellen (Hintergrundbilder, andere Module): VRChat-Adressen im DOM umschreiben
    const fixPics = root => {
        if (!root || root.nodeType !== 1) return;
        const list = root.matches && root.matches('img[src*="api.vrchat.cloud"], [style*="api.vrchat.cloud"]') ? [root] : [];
        list.push(...root.querySelectorAll('img[src*="api.vrchat.cloud"], [style*="api.vrchat.cloud"]'));
        for (const el of list) {
            if (el.tagName === 'IMG') { const n = pic(el.getAttribute('src')); if (n && n !== el.getAttribute('src')) el.setAttribute('src', n); }
            const st = el.getAttribute('style');
            if (st && st.includes('api.vrchat.cloud')) {
                const n = st.replace(/https:\/\/api\.vrchat\.cloud\/api\/1\/(?:file|image)\/file_[0-9a-f-]{36}\/\d+(?:\/(?:\d+|file))?/gi, x => pic(x) || x);
                if (n !== st) el.setAttribute('style', n);      // nur bei Änderung – sonst meldet der Beobachter endlos neu
            }
        }
    };
    new MutationObserver(l => { for (const m of l) { if (m.type === 'attributes') fixPics(m.target); else m.addedNodes.forEach(fixPics); } })
        .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'style'] });
    fixPics(document.body);
    const ST = window.VRCX.status;
    const statusDot = s => '<i class="vx-dot" style="--sc:' + (ST[s] || ST.offline).color + '" title="' + esc((ST[s] || ST.offline).label) + '"></i>';
    const now = () => Date.now() / 1000;
    const ago = ts => {
        if (!ts) return '';
        const d = Math.max(0, now() - ts);
        if (d < 60) return 'gerade eben';
        if (d < 3600) return 'vor ' + Math.floor(d / 60) + ' min';
        if (d < 86400) return 'vor ' + Math.floor(d / 3600) + ' Std.';
        return 'vor ' + Math.floor(d / 86400) + ' Tg.';
    };
    const hm = sec => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? h + ' h ' + m + ' min' : m + ' min'; };
    const dur = ts => ts ? hm(now() - ts) : '';
    const clock = ts => new Date(ts * 1000).toLocaleString(nxLoc(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const isoDate = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString(nxLoc()); };
    /** Versions-Anzeige: alt unverändert, ab „10“ Datums-Version 2026.1127.1 → v2026.11.27.1 */
    const ver = v => { const m = /^(20\d\d)\.([1-9]\d{2,3})\.([1-9]\d?)$/.exec(String(v || '')); return m ? 'v' + m[1] + '.' + String(Math.floor(m[2] / 100)).padStart(2, '0') + '.' + String(m[2] % 100).padStart(2, '0') + '.' + m[3] : String(v || ''); };
    const isoDT = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleString(nxLoc(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
    const num = n => Number(n || 0).toLocaleString(nxLoc());
    const launch = loc => 'vrchat://launch?ref=vrc-nexus&id=' + encodeURIComponent(loc);
    const joinable = l => l && l.kind === 'world' && l.access !== 'Invite';

    function api(act, data) {
        const body = new URLSearchParams();
        body.append('act', act);
        Object.entries(data || {}).forEach(([k, v]) => { if (Array.isArray(v)) v.forEach(x => body.append(k + '[]', x)); else body.append(k, v ?? ''); });
        return fetch('nexus.php', { method: 'POST', credentials: 'same-origin', headers: { 'Accept': 'application/json' }, body })
            .then(async r => {
                let d;
                try { d = await r.json(); } catch (e) { throw new Error('Unerwartete Antwort vom Server (HTTP ' + r.status + ').'); }
                if (d.auth && window.VRCX.connected) { location.reload(); throw new Error(d.error); }
                if (!r.ok || d.error) throw new Error(d.error || 'Fehler ' + r.status);
                return d;
            });
    }
    function toast(msg, bad) {
        $$('.vx-toast').forEach(x => x.parentNode.removeChild(x));
        const t = document.createElement('div');
        t.className = 'vx-toast' + (bad ? ' bad' : '');
        t.textContent = msg;
        document.body.append(t);
        const ms = Math.max(bad ? 6000 : 2600, Math.min(12000, String(msg).length * 55));   // 9.0: Fehlermeldungen länger lesbar (weniger zeitgesteuerte Elemente); lange Texte auch
        setTimeout(() => t.classList.add('out'), ms);
        setTimeout(() => t.remove(), ms + 600);
    }
    // Bilder, die nicht laden (z. B. gelöschte Avatare), durch einen Platzhalter ersetzen
    document.addEventListener('error', e => {
        const i = e.target;
        if (i.tagName !== 'IMG' || !/\bvx-/.test(i.className)) return;
        const s = document.createElement('span');
        s.className = i.className + ' vx-noimg';
        s.textContent = '\uE06D';
        i.replaceWith(s);
    }, true);
    function showErr(box, msg) {
        box.hidden = !msg; box.textContent = msg ? '\uE01E ' + msg : '';
        // 3.7.2: bei Anmelde-Problemen immer einen Abmelde-Knopf anbieten (auch wenn die Profil-Box leer bleibt)
        if (msg && box.id === 'globalErr' && /sitzung|abgelaufen|anmeld|session|expired|sign in/i.test(msg)) {
            const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-sm'; b.style.marginLeft = '10px'; b.textContent = '⏻ Abmelden & neu anmelden';
            b.addEventListener('click', () => api('logout').catch(() => {}).finally(() => location.reload()));
            box.appendChild(b);
        }
    }
    const fail = box => x => { box.innerHTML = '<div class="vx-error">\uE01E ' + esc(x.message) + '</div>'; };
    const loading = (box, txt) => { box.innerHTML = '<div class="vx-loading">' + esc(txt || 'Lade …') + '</div>'; };

    // =============== Anmeldung ===============
    // 9.9.4: Konto merken, Passwort speichern (nur auf Wunsch, nur safeStorage – die Oberfläche sieht das Passwort nie), gespeicherte Konten,
    // QR-Anmeldung (Device-Code), E-Mail-Code erneut senden, Passwort vergessen. Ablauf angelehnt an VRCX (MIT), eigene Gestaltung.
    // Adapted from VRCX (src/views/Login/components/QrLogin.vue, f61760d), MIT, (c) 2019-2026 pypy and individual contributors
    if (!window.VRCX.connected) {
        const lf = $('#loginForm'), tf = $('#tfaForm'), err = $('#loginErr'), msgBox = $('#loginMsg'), qb = $('#qrBox');
        const TFA = { totp: ['Authenticator-App', 'Code aus deiner Authenticator-App (6 Ziffern).'], emailOtp: ['E-Mail-Code', 'VRChat hat dir einen Code per E-Mail geschickt.'], otp: ['Wiederherstellungscode', 'Einer deiner Wiederherstellungscodes (z. B. abcd-1234).'] };
        let type = 'totp', types = [], pwOption = false, qrTimer = null, qrRun = 0;
        const info = (m, link) => {
            msgBox.hidden = !m; msgBox.textContent = m || '';
            if (m && link && /^https:\/\//.test(link)) { const a = document.createElement('a'); a.className = 'nc-link'; a.href = link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = ' vrchat.com ↗'; msgBox.appendChild(a); }
        };
        const view = v => { lf.hidden = v !== 'login'; tf.hidden = v !== '2fa'; qb.hidden = v !== 'qr'; };
        /** Antwort einer Anmelde-Aktion auswerten (gleich für Passwort, gespeichertes Konto, QR, Code) */
        function done(d) {
            if (!d) return;
            if (d.restart) { info(d.msg || 'VRC Nexus startet neu …'); return; }
            if (d.need2fa) { if (d.msg) info(d.msg); show2fa(d.need2fa); return; }
            if (d.ok) { location.reload(); return; }
            if (d.prefill !== undefined) { view('login'); lf.username.value = d.prefill || ''; lf.password.value = ''; (d.prefill ? lf.password : lf.username).focus(); }
            if (d.msg) info(d.msg, d.link);
        }
        function show2fa(list0) {
            view('2fa');
            types = list0;
            const list = list0.includes('totp') ? ['totp', 'otp', ...list0.filter(t => t !== 'totp' && t !== 'otp')] : list0;
            type = list[0];
            $('#tfaTypes').innerHTML = list.length > 1 ? list.map(t => '<button type="button" class="chip' + (t === type ? ' on' : '') + '" data-t="' + esc(t) + '">' + esc((TFA[t] || [t])[0]) + '</button>').join('') : '';
            $('#tfaInfo').textContent = (TFA[type] || ['', 'Code eingeben.'])[1];
            $('#tfaResend').hidden = !types.includes('emailOtp') || type !== 'emailOtp';
            $('#vxCode').value = '';
            $('#vxCode').focus();
        }
        $('#tfaTypes').addEventListener('click', e => {
            const b = e.target.closest('[data-t]');
            if (!b) return;
            type = b.dataset.t;
            $$('#tfaTypes .chip').forEach(x => x.classList.toggle('on', x === b));
            $('#tfaInfo').textContent = (TFA[type] || ['', ''])[1];
            $('#tfaResend').hidden = type !== 'emailOtp';
            $('#vxCode').focus();
        });
        if (!tf.hidden) show2fa(tf.dataset.types.split(',').filter(Boolean));
        // 👁 Passwort zeigen/verbergen
        $('#vxEye').addEventListener('click', () => {
            const on = lf.password.type === 'password';
            lf.password.type = on ? 'text' : 'password';
            const b = $('#vxEye'); b.setAttribute('aria-pressed', on ? 'true' : 'false');
            const t = on ? 'Passwort verbergen' : 'Passwort anzeigen'; b.setAttribute('aria-label', t); b.title = t;
        });
        // „Passwort speichern“ nur mit „Konto merken“ und nur, wenn der sichere Schlüsselspeicher da ist (Standard AUS)
        const syncPw = () => {
            const rem = $('#vxRemember').checked;
            $('#vxSavePwRow').hidden = !pwOption;
            $('#vxSavePw').disabled = !rem;
            if (!rem) $('#vxSavePw').checked = false;
            $('#vxPwHint').hidden = !pwOption || !$('#vxSavePw').checked;
        };
        $('#vxRemember').addEventListener('change', syncPw);
        $('#vxSavePw').addEventListener('change', syncPw);
        lf.addEventListener('submit', e => {
            e.preventDefault();
            const btn = lf.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Verbinde …';
            showErr(err, ''); info('');
            const savePw = pwOption && $('#vxRemember').checked && $('#vxSavePw').checked;
            api('login', { username: lf.username.value, password: lf.password.value, remember: $('#vxRemember').checked ? '1' : '0', save_pw: savePw ? '1' : '0' })
                .then(d => { lf.password.value = ''; done(d); })
                .catch(x => showErr(err, x.message))
                .finally(() => { btn.disabled = false; btn.textContent = 'Anmelden'; });
        });
        tf.addEventListener('submit', e => {
            e.preventDefault();
            const btn = tf.querySelector('button[type=submit]'); btn.disabled = true;
            showErr(err, '');
            api('verify', { type, code: $('#vxCode').value }).then(d => { btn.disabled = false; done(d); }).catch(x => { showErr(err, x.message); btn.disabled = false; $('#vxCode').select(); });
        });
        $('#tfaResend').addEventListener('click', () => {
            const b = $('#tfaResend'); b.disabled = true; showErr(err, '');
            api('login_resend').then(d => { if (d.need2fa) { info(d.msg || ''); $('#vxCode').focus(); } else done(d); })
                .catch(x => showErr(err, x.message)).finally(() => { setTimeout(() => { b.disabled = false; }, 30000); });
        });
        $('#tfaCancel').addEventListener('click', () => { api('cancel_login'); view('login'); showErr(err, ''); info(''); });
        // Passwort vergessen: mit E-Mail im Feld → VRChat schickt eine E-Mail; sonst Link zu vrchat.com
        $('#vxForgot').addEventListener('click', () => {
            showErr(err, '');
            api('vacc_pw_reset', { email: lf.username.value }).then(d => info(d.msg, d.link)).catch(x => showErr(err, x.message));
        });
        // ---------- QR-Anmeldung ----------
        function drawQr(rows) {
            const n = rows.length, q = 4, size = n + q * 2, NS = 'http://www.w3.org/2000/svg';
            const svg = document.createElementNS(NS, 'svg');
            svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size); svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('aria-hidden', 'true');
            const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', size); bg.setAttribute('height', size); bg.setAttribute('fill', '#ffffff'); svg.appendChild(bg);
            let d = '';
            rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] === '1') d += 'M' + (x + q) + ' ' + (y + q) + 'h1v1h-1z'; });
            const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', '#000000'); svg.appendChild(p);
            const box = $('#qrImg'); box.textContent = ''; box.appendChild(svg);
        }
        function qrStop(silent) {
            qrRun++; clearTimeout(qrTimer); qrTimer = null;
            if (!silent) api('vacc_qr_cancel').catch(() => {});
        }
        function qrPoll(run, sec) {
            qrTimer = setTimeout(() => {
                if (run !== qrRun) return;
                api('vacc_qr_poll').then(d => {
                    if (run !== qrRun) return;
                    if (d.pending) { if (d.slow) $('#qrState').textContent = 'VRChat bittet um etwas Geduld …'; qrPoll(run, d.interval || sec); return; }
                    if (d.expired) { qrStop(true); view('login'); info('Der QR-Code ist abgelaufen – bitte neu erzeugen.'); return; }
                    if (d.cancelled) { qrStop(true); view('login'); return; }
                    qrStop(true); done(d);
                }).catch(x => { if (run !== qrRun) return; qrStop(true); view('login'); showErr(err, x.message); });
            }, Math.max(1, sec) * 1000);
        }
        $('#vxQrBtn').addEventListener('click', () => {
            const b = $('#vxQrBtn'); b.disabled = true; showErr(err, ''); info('');
            qrStop(true);
            const run = qrRun;
            api('vacc_qr_start', { remember: $('#vxRemember').checked ? '1' : '0' }).then(d => {
                if (run !== qrRun) return;
                drawQr(d.rows || []);
                $('#qrCode').textContent = d.user_code || '';
                const a = $('#qrLink'); a.hidden = !d.url; if (d.url) a.href = d.url;
                $('#qrState').textContent = 'Warte auf Bestätigung …';
                view('qr'); $('#qrCancel').focus();
                qrPoll(run, d.interval || 5);
            }).catch(x => showErr(err, x.message)).finally(() => { b.disabled = false; });
        });
        $('#qrCancel').addEventListener('click', () => { qrStop(false); view('login'); $('#vxQrBtn').focus(); });
        // ---------- Gespeicherte Konten ----------
        function renderSaved(d) {
            pwOption = !!d.pw_option; syncPw();
            const box = $('#vxSaved');
            if (!d.items || !d.items.length) { box.innerHTML = '<p class="small muted">Noch keine gespeicherten Konten. Hake beim Anmelden „Konto merken“ an.</p>'; return; }
            box.innerHTML = d.items.map(a => '<div class="vx-acc" data-key="' + esc(a.key) + '">'
                + '<button type="button" class="vx-acc-main" data-va="use" aria-label="' + esc((a.here ? 'Anmelden als ' : 'Zum Profil wechseln: ') + a.name) + '">'
                + img(a.image, 'vx-acc-img', '') + '<span class="vx-acc-txt"><b>' + esc(a.name || '?') + '</b>'
                + (a.username ? '<small>' + esc(a.username) + '</small>' : '')
                + '<small class="vx-acc-tags">' + (a.here ? (a.has_session ? '\uE100 Sitzung gespeichert' : '\uE105 Anmeldung nötig') + (a.has_pw ? ' · \uE028 Passwort gespeichert' : '') : '\uE03A Profil „' + esc(a.profile) + '“ – Wechsel startet die App neu') + '</small></span></button>'
                + (a.has_pw ? '<button type="button" class="btn btn-sm" data-va="forget" title="Passwort vergessen lassen" aria-label="Passwort vergessen lassen: ' + esc(a.name) + '">\uE028✕</button>' : '')
                + (a.here ? '<button type="button" class="btn btn-sm btn-danger" data-va="remove" title="Konto entfernen" aria-label="Konto entfernen: ' + esc(a.name) + '">\uE001</button>' : '')
                + '</div>').join('');
        }
        const loadSaved = () => api('vacc_list').then(d => { renderSaved(d); return d; });
        $('#vxSaved').addEventListener('click', e => {
            const b = e.target.closest('[data-va]'), row = b && b.closest('[data-key]');
            if (!row) return;
            const key = row.dataset.key, name = (row.querySelector('b') || {}).textContent || '';
            showErr(err, ''); info('');
            if (b.dataset.va === 'use') {
                b.disabled = true;
                api('vacc_use', { key }).then(done).catch(x => showErr(err, x.message)).finally(() => { b.disabled = false; loadSaved().catch(() => {}); });
            } else if (b.dataset.va === 'forget') {
                api('vacc_forget_pw', { key }).then(d => { renderSaved(d); info(d.msg); }).catch(x => showErr(err, x.message));
            } else if (b.dataset.va === 'remove') {
                (window.UI && UI.confirmAsk ? UI.confirmAsk('Gespeichertes Konto „' + name + '“ entfernen? Sitzung und gespeichertes Passwort werden gelöscht.', { danger: true, okLabel: 'Entfernen' }) : Promise.resolve(true))
                    .then(ok => { if (ok) return api('vacc_remove', { key }).then(d => { renderSaved(d); info(d.msg); }); })
                    .catch(x => showErr(err, x.message));
            }
        });
        // automatisch fortsetzen (Sitzung aus anderem Profil übergeben / abgelaufen + gespeichertes Passwort) – einmal pro Seitenaufruf
        loadSaved().then(d => {
            if (d.auto && lf && !lf.hidden) { info('Melde dich automatisch an …'); api('vacc_use', { key: d.auto }).then(done).catch(x => { info(''); showErr(err, x.message); }); }
        }).catch(() => {});
        return;
    }

    // =============== Verbunden ===============
    const store = {
        get(k, d) { try { const v = localStorage.getItem('vrcx-' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
        set(k, v) { try { localStorage.setItem('vrcx-' + k, JSON.stringify(v)); } catch (e) {} },
    };
    const prefs = Object.assign({ notify: 'off', notify_offline: false, notify_gps: false, sound: false, interval: 60, presets: [] }, store.get('prefs', {}));
    let state = null, prevFriends = null, syncTimer = null, feedItems = [], loaded = {}, favFilter = '';
    const friendById = id => (state && state.friends.find(f => f.id === id)) || null;
    const TRUST_ORDER = ['VRChat-Team', 'Trusted User', 'Known User', 'User', 'New User', 'Visitor', 'Nuisance'];

    // ---------- Reiter ----------
    const TABS = [...new Set($$('#tabs [data-tab]').map(b => b.dataset.tab))];
    function tab(name, sub) {
        if (name === 'news' || name === 'reports') { sub = name; name = 'notifs'; }
        if (name === 'about') { store.set('setTab', 'about'); name = 'settings'; }
        if (name === 'account') { name = 'community'; sub = 'profile'; }   // 3.2: „Konto & Status“ ist jetzt Community → Mein Profil   // „Über“ ist jetzt ein Reiter der Einstellungen   // Info-Push & Meldungen sind jetzt Ansichten der Benachrichtigungen
        if (!TABS.includes(name)) name = 'friends';
        sub = sub || '';
        let hit = false;
        $$('#tabs [data-tab]').forEach(b => { const on = b.dataset.tab === name && (b.dataset.msub || '') === sub; hit = hit || on; b.classList.toggle('active', on); });
        if (!hit) {   // kein Menüeintrag für diese Unterseite → den allgemeinen Eintrag (ohne Unterseite) markieren
            const l = $$('#tabs [data-tab="' + name + '"]'), main = l.find(b => !b.dataset.msub) || l[0];
            l.forEach(b => b.classList.toggle('active', b === main));
        }
        $$('#tabs .vx-mgroup').forEach(g => { g.classList.toggle('active', !!g.querySelector('.active:not([hidden])')); g.classList.remove('open'); });
        // 9.3: Seiten aus den Werkzeug-Kacheln (ohne eigenen Menüeintrag) markieren „Werkzeuge“
        if ($('#tabs .vx-tools-sub .active')) { const tb = $('#tabs > [data-tab="tools"]'); if (tb) tb.classList.add('active'); }
        const hs = $('#hdSettings'); if (hs) hs.classList.toggle('active', name === 'settings');
        $$('.vx-tab').forEach(p => { p.hidden = p.dataset.pane !== name; });
        store.set('tab', name);
        // 9.3: im 🔞-Bereich wird der Kopf „After Dark“ (nie im Privat-Modus oder ohne Freigabe – siehe CSS body.nx-priv)
        document.body.classList.toggle('tab-nsfw', name === 'nsfw');
        $$('.vx-head .hud-ad').forEach(x => { x.hidden = name !== 'nsfw'; });
        store.set('tabSub', sub);
        // 3.1: zuletzt benutzten Eintrag je Menügruppe merken (für Strg+1…9)
        const gb = $$('#tabs .vx-mgroup [data-tab="' + name + '"]').find(b => (b.dataset.msub || '') === sub);
        if (gb) store.set('grpLast:' + gb.closest('.vx-mgroup').querySelector('.vx-mtop em').textContent, { tab: name, sub });
        if (name === 'favs' && sub && fv.kind !== sub) { fv.kind = sub; fv.sel = null; loaded.favsDirty = true; }
        if (name === 'feed') { const ft = $('#feedType'); if (sub === 'friendlog') ft.value = 'friend_add,friend_remove'; else if (ft.value === 'friend_add,friend_remove' && store.get('tabSubPrev') === 'friendlog') ft.value = ''; store.set('tabSubPrev', sub); }
        if (name === 'feed') loadFeed(true);
        if (name === 'stats') loadStats();
        if (name === 'worlds' && !loaded.worlds) loadWorlds('mine');   // 3.0.4: „Meine Welten“ = eigene Welten (Favoriten stehen unter ⭐ Favoriten)
        if (name === 'avatars') { avPark(false); if (!loaded.avatars || avatarKind === 'search') loadAvatars('mine'); }   // 3.4: Avatar-Suche wohnt unter 🔍 Suche
        if (name === 'search' && searchKind === 'avatars') avPark(true);
        if (name === 'groups' && !loaded.groups) loadGroups();
        if (name === 'favs' && (!loaded.favs || loaded.favsDirty)) { loaded.favs = true; loaded.favsDirty = false; loadFavs(); }
        if (name === 'notifs') nfSet(NF_EXTRA.includes(sub) ? sub : (NF_EXTRA.includes(nfView) ? 'open' : nfView));
        if (name === 'shop' && !loaded.shop) loadShop();
        if (name === 'global') loadGlobal();
        if (name === 'moderation') loadModeration();
        if (name === 'warn' && window.NexusWarn) window.NexusWarn.open();
        if (name === 'pulse' && window.NexusPulse) window.NexusPulse.open();   // 3.9
        if (name === 'community' && window.NexusCommunity) window.NexusCommunity.open(sub);
        if (window.NexusClubs) window.NexusClubs.open(name, sub);   // 7.0
        if (name === 'together' && window.NexusTogether) window.NexusTogether.open();   // 7.1
        if (name === 'albums' && window.NexusAlbums) window.NexusAlbums.open();   // 9.9 📸 Foto-Alben
        if (name === 'voice2' && window.NexusVoice2) window.NexusVoice2.open();   // 9.2 Sprachräume
        if (name === 'perf' && window.NexusPerf) window.NexusPerf.open();   // 7.3.4
        if (name === 'diary' && window.NexusDiary) window.NexusDiary.open();   // 8.0
        if (name === 'smarthome' && window.NexusSmartHome) window.NexusSmartHome.open();   // 8.0.1
        if (window.NexusWiki) window.NexusWiki.open(name);   // 7.2
        if (name === 'buttons' && window.NexusButtons) window.NexusButtons.open();
        if (name === 'osc' && window.NexusMOsc) window.NexusMOsc.open();
        if (name === 'netgraph' && window.NexusNet) window.NexusNet.open();   // 3.2.3: Gemeinsames Netzwerk
        if (name === 'calendar') loadCalendar(false);
        if (name === 'gallery' && !loaded.gallery) loadGallery(false);
        if (name === 'client' && window.NexusClient) window.NexusClient.open();
        if (name !== 'client' && window.NexusClient) window.NexusClient.close();
        if (window.NexusApp) window.NexusApp.open(name, sub);
        if (name === 'recap' && window.NexusRecap) window.NexusRecap.open();
        if (name === 'year' && window.NexusYear) window.NexusYear.open();   // 9.4 Mein VRChat-Jahr
        if (name === 'help' && window.NexusHelp) window.NexusHelp.open();   // 9.4 Offline-Hilfe
        if (name === 'design' && window.NexusDesign) window.NexusDesign.open();   // 9.4 Design-System (Einstellungen → Über)
        if (name === 'timeline' && window.NexusTimeline) window.NexusTimeline.open();   // 9.4 Zeitleiste
        if (name === 'assist' && window.NexusAssist) window.NexusAssist.open();   // 9.4 lokaler Assistent
        if (name === 'worldstudio' && window.NexusWorldStudio) window.NexusWorldStudio.open();   // 9.3
        if (name === 'mod' && window.NexusMod) window.NexusMod.open();
        if (name === 'stream' && window.NexusStream) window.NexusStream.open();
        if (name === 'studio' && window.NexusStudio) window.NexusStudio.open();   // 9.3
        if (name === 'plugins' && window.NexusPlugins) window.NexusPlugins.open();   // 3.6
        if (name === 'nsfw' && window.NexusNsfw) window.NexusNsfw.open();
        if (name === 'admin' && window.NexusAdmin) window.NexusAdmin.open(sub);
        if (name === 'coll' && window.NexusColl) window.NexusColl.open();
        if (window.NexusHome) { if (name === 'home') window.NexusHome.open(); else window.NexusHome.close(); }
        syncSubNav(name);
    }
    // ---------- Unterpunkte oben (bei Menü links): Gruppen-Einträge oder die eigenen Reiter der Seite ----------
    // ---------- 9.3: Untermenü in der linken Leiste ----------
    let sideSubName = '', sidePeek = false;
    function sideSubBox() {
        const menu = $('#tabs'); if (!menu) return null;
        let box = $('#sideSub');
        if (!box) {
            box = document.createElement('div'); box.id = 'sideSub'; box.className = 'vx-sidesub'; box.hidden = true;
            box.innerHTML = '<button type="button" class="vx-sideback" data-sideback="1">← <em>Hauptmenü</em></button><div class="vx-sidesub-t"></div><div class="vx-sidesub-items"></div>';
            const brand = menu.querySelector('.vx-sidebrand');
            menu.insertBefore(box, brand ? brand.nextSibling : menu.firstChild);
            box.addEventListener('click', e => {
                if (e.target.closest('[data-sideback]')) { e.stopPropagation(); sidePeek = true; document.body.classList.remove('side-sub'); const f = menu.querySelector('.vx-tabbtn.active, .vx-mgroup.active .vx-mtop'); if (f) f.focus(); return; }
                const m = e.target.closest('[data-nsmirror]');
                if (m) { e.stopPropagation(); const c = $('#nsfwBox .ns-sub [data-nsub="' + m.dataset.nsmirror + '"]'); if (c) c.click(); }
            });
        }
        return { box, title: box.querySelector('.vx-sidesub-t'), items: box.querySelector('.vx-sidesub-items') };
    }
    /** Hauptmenü zeigen, ohne die Seite zu wechseln: Klick auf eine Gruppe mit Untermenü öffnet es wieder */
    const NS_SECS = [['', ['main']], ['Spielzeug', ['toys', 'lust', 'lab', 'edit', 'crea', 'x3', 'fun', 'net']], ['Profil & Inhalte', ['col', 'fantasy', 'couple', 'lib']], ['Sicherheit & Fürsorge', ['hub', 'safe2', 'safety', 'care']], ['Mehr', ['phone', 'help']]];
    function nsfwSideHtml(chips) {
        const by = new Map(chips.map(c => [c.dataset.nsub, c])), used = new Set();
        const row = c => { used.add(c.dataset.nsub); return '<button type="button" class="vx-tabbtn vx-subbtn' + (c.classList.contains('on') ? ' active' : '') + '" data-nsmirror="' + esc(c.dataset.nsub) + '">' + c.innerHTML.replace(/^\s*(\S+)\s+/, '<span>$1</span><em>') + '</em></button>'; };
        let h = '';
        for (const [sec, keys] of NS_SECS) {
            const list = keys.map(k => by.get(k)).filter(Boolean); if (!list.length) continue;
            h += (sec ? '<div class="vx-msec" role="separator">' + esc(sec) + '</div>' : '') + list.map(row).join('');
        }
        const rest = chips.filter(c => !used.has(c.dataset.nsub));
        if (rest.length) h += '<div class="vx-msec" role="separator">Weitere</div>' + rest.map(row).join('');
        return h;
    }
    /** 🔞-Seite hat neu gerendert → gespiegelte Unterpunkte nur bei Änderung neu bauen */
    function sideSubRefresh() {
        const ss = sideSubBox();
        if (!ss || sideSubName !== 'nsfw' || ss.box.hidden) return syncSubNav();
        const chips = $$('#nsfwBox .ns-sub [data-nsub]'); if (!chips.length) return;
        const h = nsfwSideHtml(chips); if (h !== ss.sig) { ss.items.innerHTML = h; ss.sig = h; }
    }
    /** 9.6: Höhe der festen Knöpfe unten links (.i18n-btns: Design, Admin, Moderation, Sprache) als --nx-corner-h –
     *  der Fuß der linken Leiste hält genau so viel Platz frei, damit nichts über Menüeinträgen liegt (css/app.css). */
    let cornerObs = null, cornerBox = null;
    function reserveCorner() {
        const box = document.querySelector('.i18n-corner');
        if (box && box !== cornerBox && window.ResizeObserver) {
            if (cornerObs) cornerObs.disconnect();
            cornerBox = box;
            cornerObs = new ResizeObserver(() => reserveCorner());
            cornerObs.observe(box);
        }
        const btns = box && box.querySelector('.i18n-btns');
        const h = btns ? Math.ceil(btns.getBoundingClientRect().height) : 0;
        if (h > 0) document.body.style.setProperty('--nx-corner-h', h + 'px');
    }
    window.addEventListener('resize', () => reserveCorner());
    // 9.9.4: Leiste ein-/ausklappen oder Breite ziehen ändert „breit/schmal“ – Untermenü dann sofort passend neu aufbauen
    // (vorher blieb das breite Untermenü in der 64-px-Leiste stehen: Texte links abgeschnitten, Einträge überlagert)
    let sideKey = '';
    function watchSideWidth() {
        const m = document.getElementById('tabs'), b = document.body;
        const k = [b.classList.contains('nav-side'), b.classList.contains('nav-mini'), m && m.getClientRects().length ? m.getBoundingClientRect().width > 120 : 0].join();
        if (k !== sideKey) { const first = sideKey === ''; sideKey = k; if (!first) syncSubNav(); }
    }
    window.addEventListener('resize', watchSideWidth);
    new MutationObserver(watchSideWidth).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    if (window.ResizeObserver && document.getElementById('tabs')) new ResizeObserver(watchSideWidth).observe(document.getElementById('tabs'));
    const SUBNAV = { client: '#ncSub', notifs: '#nfView', settings: '#setTabs', admin: '#adSub' };   // Seiten mit eigenen Unterreitern
    const subHomes = new Map();                                // verschobenes Element → ursprünglicher Platz
    function syncSubNav(name) {
        const bar = $('#subNav');
        if (!bar) return;
        name = name || store.get('tab') || 'home';
        // Direkt-Zugriff & Einstellungen: bei Menü links unten in die Seitenleiste, sonst oben rechts
        const head = $('.vx-head-r'), menu = $('#tabs');
        let foot = $('#sideFoot');
        if (!foot && menu) { foot = document.createElement('div'); foot.className = 'vx-sidefoot'; foot.id = 'sideFoot'; menu.appendChild(foot); }
        reserveCorner();
        const side = document.body.classList.contains('nav-side');
        const sb = $('#syncBar'), hd = $('.vx-head');
        if (sb && hd && head) {
            if (side && sb.parentNode !== hd) hd.insertBefore(sb, head);
            if (!side && sb.parentNode === hd) { const nav = $('#subNav') || $('#tabs'); nav.parentNode.insertBefore(sb, nav.nextSibling); }
        }
        for (const id of ['directBtn', 'hdSettings']) {
            const el = $('#' + id);
            if (!el || !foot || !head) continue;
            if (side && el.parentNode !== foot) foot.appendChild(el);
            if (!side && el.parentNode === foot) head.insertBefore(el, $('#me'));
        }
        // 9.3: Menü links mit zwei Ebenen – hat die Seite Unterpunkte, wird das Hauptmenü zum Untermenü (← Hauptmenü zurück);
        // der Fuß (Direkt-Zugriff, Einstellungen, Design/Besitzer/Sprache) bleibt immer stehen. Schmale Leiste (nur Symbole): wie bisher oben.
        const ss = sideSubBox();
        for (const [el, h] of subHomes) if (el.parentNode === bar || (ss && el.parentNode === ss.items)) h.parent.insertBefore(el, h.next && h.next.parentNode === h.parent ? h.next : null);
        subHomes.clear();
        bar.innerHTML = '';
        bar.hidden = true;
        if (name !== sideSubName) { sideSubName = name; sidePeek = false; }
        const wide = side && menu && menu.getBoundingClientRect().width > 120;
        const done = (title, ok) => {
            if (!ss) return;
            document.body.classList.toggle('side-sub', !!(ok && wide && !sidePeek));
            ss.box.hidden = !(ok && wide);
            if (ok && wide) ss.title.innerHTML = title;
        };
        if (!ss || !wide) { if (ss) { ss.items.innerHTML = ''; ss.sig = ''; } }
        if (!side) return done('', false);
        const target = wide ? ss.items : bar;
        if (wide) { ss.items.innerHTML = ''; ss.sig = ''; }
        const mainBtn = $$('#tabs > [data-tab="' + name + '"]')[0] || $$('#tabs [data-tab="' + name + '"]').find(b => !b.closest('.vx-sidesub'));
        const titleOf = b => b ? b.innerHTML.replace(/<i>.*?<\/i>/, '') : '';
        // 🔞-Bereich: Unterpunkte als gespiegelte Menüeinträge mit Abschnitten (die Seite baut ihre Reiter oft neu)
        if (name === 'nsfw' && wide) {
            const chips = $$('#nsfwBox .ns-sub [data-nsub]');
            if (chips.length) { ss.items.innerHTML = nsfwSideHtml(chips); ss.sig = ss.items.innerHTML; return done(titleOf(mainBtn), true); }
            return done('', false);
        }
        const own = SUBNAV[name] && $(SUBNAV[name]);
        if (own) { subHomes.set(own, { parent: own.parentNode, next: own.nextSibling }); target.appendChild(own); if (!wide) bar.hidden = false; return done(titleOf(mainBtn), true); }
        const btn = $$('#tabs [data-tab="' + name + '"]').find(b => b.closest('.vx-mgroup'));
        const g = btn && btn.closest('.vx-mgroup');
        if (!g) return done('', false);
        const sub = store.get('tabSub') || '';
        const items = $$('.vx-mdrop .vx-tabbtn', g).filter(b => !b.hidden);
        const isOn = b => b.dataset.tab === name && (b.dataset.msub || '') === sub;
        const subBtn = b => '<button type="button" class="vx-tabbtn vx-subbtn' + (isOn(b) ? ' active' : '') + '" data-tab="' + b.dataset.tab + '"' + (b.dataset.msub ? ' data-msub="' + b.dataset.msub + '"' : '') + '>' + b.innerHTML + '</button>';
        // 9.9.5: Abschnitts-Überschriften der Gruppe (.vx-msec im Untermenü) mitnehmen – nur wenn danach ein sichtbarer Eintrag folgt
        if (wide) {
            let h = '', sec = null;
            for (const k of $$(':scope > .vx-msec, :scope > .vx-tabbtn', g.querySelector('.vx-mdrop'))) {
                if (k.hidden) continue;
                if (k.matches('.vx-msec')) { sec = k; continue; }
                if (sec) { h += '<div class="vx-msec" role="separator">' + esc(sec.textContent) + '</div>'; sec = null; }
                h += subBtn(k);
            }
            target.innerHTML = h;
        }
        else bar.innerHTML = '<span class="vx-subhead">' + titleOf(g.querySelector('.vx-mtop')) + '</span>'
            + items.map(b => '<button type="button" class="chip' + (isOn(b) ? ' on' : '') + '" data-tab="' + b.dataset.tab + '"' + (b.dataset.msub ? ' data-msub="' + b.dataset.msub + '"' : '') + '>' + b.innerHTML + '</button>').join('');
        // Community: NSFW-Schalter in derselben Leiste
        const extra = name === 'community' && $('#cmtSub');
        if (extra) { subHomes.set(extra, { parent: extra.parentNode, next: extra.nextSibling }); target.appendChild(extra); }
        if (!wide) bar.hidden = false;
        done(titleOf(g.querySelector('.vx-mtop')), true);
    }
    $('#subNav') && $('#subNav').addEventListener('click', e => { const b = e.target.closest('.chip[data-tab]'); if (b) tab(b.dataset.tab, b.dataset.msub); });
    $('#tabs').addEventListener('click', e => {
        const top = e.target.closest('.vx-mtop');
        // Menü links: Unterpunkte stehen oben als Reiter → Gruppe direkt öffnen (zuletzt benutzte Unterseite), nicht aufklappen
        if (top && document.body.classList.contains('nav-side')) return groupGo(top.parentNode);
        if (top) { const g = top.parentNode, was = g.classList.contains('open'); $$('#tabs .vx-mgroup').forEach(x => x.classList.remove('open')); g.classList.toggle('open', !was); return; }
        const b = e.target.closest('[data-tab]'); if (b) tab(b.dataset.tab, b.dataset.msub);
    });
    document.addEventListener('click', e => { if (!e.target.closest('#tabs')) $$('#tabs .vx-mgroup.open').forEach(x => x.classList.remove('open')); });
    // ⚙ Einstellungen oben rechts neben der Profilkarte
    if ($('#hdSettings')) $('#hdSettings').addEventListener('click', () => tab('settings'));
    document.addEventListener('keydown', e => {
        if (e.target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey || !$('#userModal').hidden) return;
        if (e.key === '/') { e.preventDefault(); tab('friends'); $('#friendSearch').focus(); }
        if (e.key === 'r' || e.key === 'R') load(true, true);
        if (/^[0-9]$/.test(e.key)) { const i = e.key === '0' ? 9 : +e.key - 1; if (TABS[i]) tab(TABS[i]); }
    });
    // 3.1: Strg+1…9 = n-ter sichtbarer Eintrag der Hauptleiste (Gruppen: zuletzt benutzte Unterseite), auch aus Eingabefeldern
    const topItems = () => [...$('#tabs').children].filter(x => (x.matches('.vx-tabbtn') || x.matches('.vx-mgroup')) && !x.hidden && x.offsetParent !== null
        && (!x.matches('.vx-mgroup') || x.querySelector('.vx-mdrop [data-tab]:not([hidden])')));
    function goTop(n) {
        const x = topItems()[n];
        if (!x) return;
        if (x.matches('.vx-tabbtn')) return tab(x.dataset.tab, x.dataset.msub);
        groupGo(x);
    }
    function groupGo(x) {
        const last = store.get('grpLast:' + x.querySelector('.vx-mtop em').textContent, null);
        const ok = last && x.querySelector('[data-tab="' + last.tab + '"]' + (last.sub ? '[data-msub="' + last.sub + '"]' : ':not([data-msub])') + ':not([hidden])');
        const b = ok || x.querySelector('.vx-mdrop [data-tab]:not([hidden])');
        tab(b.dataset.tab, b.dataset.msub);
    }
    function hintKeys() { topItems().forEach((x, i) => { const t = x.matches('.vx-tabbtn') ? x : x.querySelector('.vx-mtop'); if (i < 9) t.title = (t.querySelector('em') || t).textContent.trim() + ' (' + (window.t ? window.t('Strg') : 'Strg') + '+' + (i + 1) + ')'; }); }
    document.addEventListener('keydown', e => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !/^[1-9]$/.test(e.key) || !$('#userModal').hidden) return;
        e.preventDefault(); goTop(+e.key - 1);
    });
    setTimeout(hintKeys, 1500);

    // ---------- Zustand laden ----------
    function load(refresh, force) {
        $('#refreshBtn').disabled = true;
        return api('state', { refresh: refresh ? 1 : 0, force: force ? 1 : 0 }).then(d => {
            prevFriends = state ? state.friends : null;
            state = d;
            renderMe();
            renderMyLoc();
            fillTrustFilter();
            renderFavChips();
            renderFriends();
            if (window.NexusSide) window.NexusSide.update(d);
            if (window.NexusDeco) window.NexusDeco.reload();   // 3.1: Profil-Dekorationen (höchstens 1×/min)
            notifyChanges();
            showErr($('#globalErr'), d.error || '');
            const s = d.sync || {};
            $('#syncInfo').innerHTML = '<b>' + d.friends.filter(f => f.state === 'online').length + '</b> im Spiel · <b>' + d.friends.filter(f => f.state === 'active').length
                + '</b> online · ' + d.friends.length + ' Freunde · abgeglichen ' + (d.last_sync ? ago(d.last_sync) : 'noch nie')
                + (s.live ? ' · <span class="vx-small" title="Live-Verbindung zu VRChat">\uE065 Live</span>' : refresh && !s.synced && s.wait ? ' <span class="vx-small">(nächster Abgleich in ' + s.wait + ' s möglich)</span>' : '');
            if ($('#connInfo')) $('#connInfo').innerHTML = 'Verbunden als <b>' + esc(d.me.name) + '</b> seit ' + esc(new Date(d.connected_at * 1000).toLocaleString(nxLoc())) + '.<br>Letzter Abgleich: ' + (d.last_sync ? esc(new Date(d.last_sync * 1000).toLocaleTimeString(nxLoc())) : '–');
            fillProfile();
            if (!$('[data-pane=feed]').hidden && refresh) loadFeed(true);
            if (refresh && !loaded.spark) loadSpark();
        }).catch(x => showErr($('#globalErr'), x.message)).finally(() => { $('#refreshBtn').disabled = false; });
    }
    function schedule() {
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            if ($('#autoRefresh').checked && document.visibilityState === 'visible') load(true).finally(schedule); else schedule();
        }, Math.max(60, +prefs.interval || 60, window.VRCX.syncMin + 5) * 1000);
    }
    $('#refreshBtn').addEventListener('click', () => load(true, true));
    // 9.9.4: Live-Verbindung zu VRChat – das Backend zählt Änderungen mit; bei neuen Ereignissen nur aus der lokalen Datenbank neu zeichnen (kein VRChat-Aufruf)
    let liveRev = -1, liveBusy = false;
    setInterval(() => {
        if (liveBusy || !state || document.visibilityState !== 'visible') return;
        liveBusy = true;
        api('vrclive_changes', { since: Math.max(0, liveRev) }).then(r => {
            const first = liveRev < 0;
            liveRev = r.rev;
            if (first || !r.kinds.length) return;
            if (r.kinds.some(k => k === 'friends' || k === 'me')) load(false);
            if (r.kinds.includes('notifs') && loaded.notifs && !$('[data-pane=notifs]').hidden) loadNotifs(true);
            document.dispatchEvent(new CustomEvent('nexus-live', { detail: { kinds: r.kinds } }));
        }).catch(() => {}).finally(() => { liveBusy = false; });
    }, 4000);
    $('#autoRefresh').checked = store.get('auto', true);
    $('#autoRefresh').addEventListener('change', e => store.set('auto', e.target.checked));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state && now() - state.last_sync > 120 && $('#autoRefresh').checked) load(true); });

    // Mini-Diagramm „Freunde im Spiel“ (24 h) in der Leiste
    function loadSpark() {
        loaded.spark = true;
        api('stats').then(s => { loaded.statsData = s; drawSpark(s.history.slice(-24)); }).catch(() => {});
    }
    function drawSpark(h) {
        const svg = $('#spark');
        if (!h || h.length < 2) { svg.innerHTML = ''; return; }
        const max = Math.max(1, ...h.map(x => x.online));
        const pts = h.map((x, i) => (i / (h.length - 1) * 120).toFixed(1) + ',' + (24 - x.online / max * 22).toFixed(1)).join(' ');
        svg.innerHTML = '<title>Freunde im Spiel, letzte 24 h (max. ' + max + ')</title><polyline points="' + pts + '" fill="none" stroke="currentColor" stroke-width="1.5"/>';
    }

    // ---------- 3.4 Multiaccount: Konten wechseln (jedes Konto mit eigener Datenbank) ----------
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-acc]');
        if (!b) return;
        e.preventDefault(); e.stopPropagation();
        api('prof_list').then(d => {
            const go = (act, data) => api(act, data).then(r => { if (r.msg) toast(r.msg); if (r.restart && !(window.VRCX && window.VRCX.app)) setTimeout(() => location.reload(), 600); }).catch(x => toast(x.message, true));
            const items = [{ head: 'Konten' }].concat(d.items.map(p => ({ label: (p.current ? '\uE00C ' : p.kids ? '\uE039 ' : '\uE039 ') + (p.label || p.name || 'Neues Konto (noch nicht angemeldet)') + (p.pin ? ' \uE026' : ''), fn: p.current ? () => {} : () => go('prof_switch', { id: p.id }) })));
            if (d.items.length < d.max && d.role !== 'guest') items.push({ label: '＋ Weiteres VRChat-Konto anmelden', fn: async () => { if ((await UI.confirmAsk('Weiteres Konto hinzufügen? VRC Nexus startet dafür neu und zeigt die Anmeldung. Deine bisherigen Daten bleiben beim jetzigen Konto.'))) go('prof_add'); } });
            const others = d.items.filter(p => !p.current && p.id !== 'main');
            // 9.4 Familien-Profile: verwalten und sofort sperren
            items.push({ label: '\uE03A Familie & Profile verwalten', fn: () => { if (window.NexusOpenTool) window.NexusOpenTool('fam:profiles'); } });
            if (d.pin) items.push({ label: '\uE026 Jetzt sperren', fn: () => api('prof_lock').then(() => location.reload()).catch(x => toast(x.message, true)) });
            if (others.length && d.role === 'owner') { items.push({ head: 'Entfernen' }); others.forEach(p => items.push({ label: '\uE001 ' + (p.name || p.id), fn: async () => { if ((await UI.confirmAsk('Konto „' + (p.name || p.id) + '“ und alle seine Daten auf diesem Gerät entfernen?'))) go('prof_remove', { id: p.id }); } })); }
            popMenu(b, items);
        }).catch(x => toast(x.message, true));
    }, true);
    function renderMe() {
        const m = state.me;
        $('#me').innerHTML = img(m.image, 'vx-me-img', m.name) + '<div><b style="color:' + esc(tcol(m)) + '">' + esc(m.name) + '</b><span>' + statusDot(m.status)
            + esc(m.status_desc || (ST[m.status] || {}).label || '') + '</span></div><button type="button" class="vx-acc" data-acc="1" title="Konto wechseln" aria-label="Konto wechseln">⇄</button><button type="button" class="vx-logout" title="Abmelden" aria-label="Abmelden">⏻</button>';
        const mbox = $('#me');
        if (!mbox.dataset.goProfile) {   // 3.4: Klick auf die Profil-Box (nicht auf Abmelden/Konto-Wechsel) → Community → Mein Profil (ersetzt „Ich“ in der rechten Leiste)
            mbox.dataset.goProfile = '1'; mbox.classList.add('vx-me-go'); mbox.title = 'Mein Profil';
            mbox.addEventListener('click', e => { if (e.target.closest('.vx-logout, [data-acc], .vx-acc-pop')) return; tab('community', 'profile'); });
        }
        const f = $('#statusForm');
        if (f && !f.dataset.touched) {
            const r = f.querySelector('input[value="' + CSS.escape(m.status) + '"]'); if (r) r.checked = true;
            f.desc.value = m.status_desc || '';
            $('#statusHistory').innerHTML = (m.history || []).map(h => '<option value="' + esc(h) + '">').join('');
        }
        renderPresets();
    }
    function renderMyLoc() {
        const l = state.me.loc || {}, box = $('#myLoc');
        if (l.kind !== 'world' && l.kind !== 'private' && l.kind !== 'traveling') { box.hidden = true; return; }
        const here = state.friends.filter(f => f.state === 'online' && f.loc && f.loc.location && f.loc.location === l.location);
        box.hidden = false;
        box.innerHTML = '\uE04E <b>Du bist gerade in:</b> ' + (l.kind === 'world' ? '<a href="#" data-world="' + esc(l.world) + '">' + esc(l.world_name || 'Welt') + '</a> <small>' + esc(l.access) + ' · ' + esc(l.region) + '</small>' : esc(l.label))
            + (here.length ? ' · mit ' + here.map(f => '<a href="#" data-user="' + esc(f.id) + '">' + esc(f.name) + '</a>').join(', ') : '')
            + (l.kind === 'world' ? ' <button type="button" class="btn btn-sm" data-inst="' + esc(l.location) + '">Instanz-Info</button><button type="button" class="btn btn-sm" data-party="' + esc(l.location) + '">\uE03A Freunde einladen</button>'
                + '<button type="button" class="btn btn-sm" data-link="' + esc(l.location) + '">\uE013 Link</button>' + (window.VRCX.discord ? '<button type="button" class="btn btn-sm" data-share="' + esc(l.location) + '">\uE030 Discord</button>' : '') : '');
    }

    // ---------- Benachrichtigungen ----------
    function beep() {
        try {
            const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain();
            o.frequency.value = 880; g.gain.value = 0.06; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.18);
        } catch (e) {}
    }
    function notify(title, body, icon) {
        if (!('Notification' in window) || Notification.permission !== 'granted') return;
        try { new Notification(title, { body, icon: /^https:/.test(icon || '') ? icon : undefined, tag: 'vrcx-' + title }); } catch (e) {}
        if (prefs.sound) beep();
    }
    function notifyChanges() {
        if (!prevFriends || prefs.notify === 'off') return;
        const prev = Object.fromEntries(prevFriends.map(f => [f.id, f]));
        state.friends.forEach(f => {
            const p = prev[f.id];
            if (!p) return;
            if (f.watch && p.state !== 'online' && f.state === 'online') { notify('🔔 ' + f.name + ' ist jetzt im Spiel', f.loc && f.loc.kind === 'world' ? (f.loc.world_name || '') + ' (' + f.loc.access + ')' : '', f.image); return; }
            if (prefs.notify === 'off') return;
            const fav = f.favorite || (prefs.notify === 'vrcfav' && f.fav_group);
            if (prefs.notify !== 'all' && !fav) return;
            const where = f.loc && f.loc.kind === 'world' ? (f.loc.world_name || 'einer Welt') + ' (' + f.loc.access + ')' : (f.loc ? f.loc.label : '');
            if (p.state !== 'online' && f.state === 'online') notify(f.name + ' ist im Spiel', where, f.image);
            else if (prefs.notify_offline && p.state !== 'offline' && f.state === 'offline') notify(f.name + ' ist offline', '', f.image);
            else if (prefs.notify_gps && fav && p.state === 'online' && f.state === 'online' && p.loc.location !== f.loc.location) notify(f.name + ' → ' + (f.loc.world_name || f.loc.label), f.loc.access || '', f.image);
        });
    }

    // ---------- Freunde ----------
    const locLine = l => {
        if (!l || l.kind === 'offline') return '';
        if (l.kind !== 'world') return '<span class="vx-loc muted">' + esc(l.label) + '</span>';
        return '<span class="vx-loc">\uE03D <a href="#" data-world="' + esc(l.world) + '">' + esc(l.world_name || 'Welt wird geladen …') + '</a> <small>' + esc(l.access) + ' · ' + esc(l.region) + '</small></span>';
    };
    const FLAG = { EU: '', US: '', USE: '', USW: '', USX: '', JP: '' };
    const banMode = () => { const m = ((window.VRCX || {}).ui || {})['ui.friend_banner']; return m === 'off' || m === 'soft' ? m : 'strong'; };   // 6.3: Profilbanner
    const banStyle = u => { const p = u && pic(u); return p ? ';--fb:url(\'' + esc(p.replace(/['"()\\\s]/g, encodeURIComponent)) + '\')' : ''; };
    function friendCard(f) {
        const compact = $('#compactView').checked, bm = banMode(), fb = bm !== 'off' && f.banner ? banStyle(f.banner) : '';
        const st = f.state === 'offline' ? 'offline' : f.status, col = (ST[st] || ST.offline).color, l = f.loc || {};
        let where;
        if (f.state === 'online' && l.kind === 'world') where = '<span class="fc-loc"><span class="fc-flag" title="Region ' + esc(l.region) + '">' + (FLAG[l.region] || '\uE03D') + '</span><a href="#" data-world="' + esc(l.world) + '">'
            + esc(l.world_name || 'Welt wird geladen …') + '</a><small>' + esc(l.access) + '</small></span>';
        else if (f.state === 'online') where = '<span class="fc-loc muted"><span class="fc-flag">\uE026</span>' + esc(l.label || 'Private Welt') + '</span>';
        else if (f.state === 'active') where = '<span class="fc-loc muted"><span class="fc-flag">\uE05A</span>' + esc(f.platform || 'Website / App') + '</span>';
        else where = '<span class="fc-loc muted">Offline' + (f.since ? ' · ' + ago(f.since) : '') + '</span>';
        return '<div class="vx-friend fc st-' + f.state + (f.favorite ? ' fav' : '') + (compact ? ' compact' : '') + (fb ? ' fc-ban fb-' + bm : '') + '" data-user="' + esc(f.id) + '" tabindex="0" role="button" style="--sc:' + esc(col) + fb + '">'
            + '<span class="fc-av">' + img(f.image, 'vx-av', f.name) + '</span>'
            + '<span class="vx-f-main"><span class="fc-name"><b style="color:' + esc(tcol(f)) + '">' + esc(f.name) + '</b>' + (f.favorite ? ' \uE02E' : '')
            + (f.fav_group ? ' <span class="vx-vfav" title="VRChat-Favorit: ' + esc((state.fav_groups || {})[f.fav_group] || f.fav_group) + '">\uE02F</span>' : '') + (f.pronouns ? ' <span class="vx-pron" data-nogender>' + esc(f.pronouns) + '</span>' : '') + '</span>'
            + (!compact && f.status_desc ? '<span class="fc-sd"><i>✎</i>' + esc(f.status_desc) + '</span>' : '')
            + where
            + (!compact && f.note ? '<span class="vx-f-note">\uE002 ' + esc(f.note.slice(0, 60)) + '</span>' : '')
            + '</span><i class="fc-dot" title="' + esc((ST[st] || ST.offline).label) + '"></i>'
            + '<span class="vx-f-side"><span class="vx-f-since" title="seit">' + esc(f.state === 'offline' ? '' : dur(f.since)) + '</span>'
            + (f.state === 'online' && joinable(l) ? '<a class="vx-join" href="' + esc(launch(l.location)) + '" title="Beitreten (öffnet VRChat)">▶</a>' : '') + '</span></div>';
    }
    function fillTrustFilter() {
        const sel = $('#friendTrust');
        if (sel.options.length > 1) return;
        TRUST_ORDER.forEach(t => sel.add(new Option(t, t)));
    }
    function renderFavChips() {
        const g = state.fav_groups || {}, box = $('#favChips');
        const used = [...new Set(state.friends.map(f => f.fav_group).filter(Boolean))];
        const lists = [...new Set(state.friends.flatMap(f => f.lists || []))].sort((a, b) => a.localeCompare(b, 'de'));
        const chips = [['', 'Alle'], ['__mine', '\uE02E Meine Favoriten'], ['__watch', '\uE030 Beobachtet'], ...used.map(k => [k, '\uE02F ' + (g[k] || k)]), ...lists.map(l => ['list:' + l, '\uE050 ' + l])];
        const count = k => k === '' ? state.friends.length : k === '__mine' ? state.friends.filter(f => f.favorite).length : k === '__watch' ? state.friends.filter(f => f.watch).length
            : k.startsWith('list:') ? state.friends.filter(f => (f.lists || []).includes(k.slice(5))).length : state.friends.filter(f => f.fav_group === k).length;
        box.innerHTML = chips.filter(([k]) => k === '' || count(k) > 0).length > 1 ? chips.filter(([k]) => k === '' || count(k) > 0).map(([k, n]) => '<button type="button" class="chip' + (favFilter === k ? ' on' : '') + '" data-fav="' + esc(k) + '">' + esc(n) + ' <small>' + count(k) + '</small></button>').join('') : '';
    }
    $('#favChips').addEventListener('click', e => { const b = e.target.closest('[data-fav]'); if (!b) return; favFilter = b.dataset.fav; renderFavChips(); renderFriends(); });
    function renderFriends() {
        if (!state) return;
        const q = $('#friendSearch').value.trim().toLowerCase();
        const sort = $('#friendSort').value, pf = $('#friendPlatform').value, tr = $('#friendTrust').value;
        const off = $('#showOffline').checked || !!favFilter, notes = $('#onlyNotes').checked;
        let list = state.friends.filter(f => (!q || [f.name, f.status_desc, f.note, f.loc && f.loc.world_name, f.platform].join(' ').toLowerCase().includes(q))
            && (!pf || f.pf === pf) && (!tr || f.trust[0] === tr) && (!notes || f.note)
            && (!favFilter || (favFilter === '__mine' ? f.favorite : favFilter === '__watch' ? f.watch : favFilter.startsWith('list:') ? (f.lists || []).includes(favFilter.slice(5)) : f.fav_group === favFilter)));
        const by = {
            name: (a, b) => a.name.localeCompare(b.name, 'de'), since: (a, b) => b.since - a.since, state: (a, b) => a.name.localeCompare(b.name, 'de'),
            trust: (a, b) => TRUST_ORDER.indexOf(a.trust[0]) - TRUST_ORDER.indexOf(b.trust[0]) || a.name.localeCompare(b.name, 'de'),
            world: (a, b) => ((a.loc && a.loc.world_name) || '~').localeCompare((b.loc && b.loc.world_name) || '~', 'de') || a.name.localeCompare(b.name, 'de'),
            friend_since: (a, b) => b.friend_since - a.friend_since,
        };
        list.sort(by[sort] || by.name);
        const groups = [
            ['\uE02E Favoriten', list.filter(f => f.favorite && f.state !== 'offline'), 'favoriten'],
            ['\uE05C Im Spiel', list.filter(f => f.state === 'online' && !f.favorite), 'im-spiel'],
            ['\uE05A Website / App', list.filter(f => f.state === 'active' && !f.favorite), 'website-app'],
        ];
        if (off || q) groups.push(['\uE104 Offline', list.filter(f => f.state === 'offline'), 'offline']);
        const inst = {};
        state.friends.filter(f => f.state === 'online' && f.loc && f.loc.kind === 'world').forEach(f => { (inst[f.loc.location] = inst[f.loc.location] || []).push(f); });
        const together = Object.values(inst).filter(a => a.length > 1).sort((a, b) => b.length - a.length);
        let html = '';
        if (together.length && !q && !favFilter) {
            html += '<div class="vx-sec" data-card="zusammen-unterwegs"><h3>\uE03A Zusammen unterwegs <small>' + together.length + '</small></h3><div class="vx-inst">'
                + together.map(a => '<div class="vx-inst-card">' + img(a[0].loc.world_thumb, 'vx-inst-img', '') + '<div><b><a href="#" data-world="' + esc(a[0].loc.world) + '">' + esc(a[0].loc.world_name || 'Welt') + '</a></b><small>' + esc(a[0].loc.access) + ' · ' + esc(a[0].loc.region) + ' · ' + a.length + ' Freunde</small><span>'
                    + a.map(f => '<a href="#" data-user="' + esc(f.id) + '">' + esc(f.name) + '</a>').join(', ') + '</span><span class="vx-u-btns">'
                    + (joinable(a[0].loc) ? '<a class="btn btn-sm" href="' + esc(launch(a[0].loc.location)) + '">▶ Beitreten</a>' : '') + '<button type="button" class="btn btn-sm" data-inst="' + esc(a[0].loc.location) + '">Info</button></span></div></div>').join('') + '</div></div>';
        }
        groups.forEach(([title, items, key]) => {
            if (!items.length && title.startsWith('\uE02E')) return;
            html += '<div class="vx-sec" data-card="' + key + '"><h3>' + title + ' <small>' + items.length + '</small></h3>'
                + (items.length ? '<div class="vx-grid' + ($('#compactView').checked ? ' compact' : '') + '">' + items.map(friendCard).join('') + '</div>' : '<div class="vx-empty">Niemand.</div>') + '</div>';
        });
        if (!state.friends.length) html = '<div class="vx-empty">' + (document.body.classList.contains('has-gestures') ? 'Noch keine Freunde geladen – zum Aktualisieren nach unten ziehen.' : 'Noch keine Freunde geladen – oben auf „⟳ Aktualisieren“ klicken.') + '</div>';
        $('#friendsBox').innerHTML = html;
    }
    const FILTERS = ['#friendSearch', '#friendSort', '#friendPlatform', '#friendTrust', '#showOffline', '#onlyNotes', '#compactView'];
    FILTERS.forEach(s => {
        const el = $(s);
        const ui = window.VRCX.ui || {}, def = { '#showOffline': !!ui['social.show_offline'], '#compactView': !!ui['ui.compact'], '#friendSort': ui['social.sort'] || el.value }[s];
        if (el.type === 'checkbox') el.checked = store.get('f' + s, def || false); else if (el.tagName === 'SELECT') el.value = store.get('f' + s, def || el.value);
        el.addEventListener('input', () => { if (el.type === 'checkbox' || el.tagName === 'SELECT') store.set('f' + s, el.type === 'checkbox' ? el.checked : el.value); renderFriends(); });
    });

    /** Text kopieren: erst über die App (Electron), dann Browser-Zwischenablage, zuletzt der alte Weg */
    function copyText(t) {
        t = String(t || '');
        const ok = () => toast('\uE005 Kopiert: ' + (t.length > 40 ? t.slice(0, 40) + '…' : t));
        const old = () => { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); let r = false; try { r = document.execCommand('copy'); } catch (e) { /* egal */ } a.remove(); return r; };
        return api('clipboard_write', { text: t }).then(ok)
            .catch(() => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(ok))
            .catch(async () => (old() ? ok() : (await UI.ask('Kopieren:', { value: t }))));
    }
    // ---------- Dialog (Benutzer / Welt / Instanz / Avatar) ----------
    const modal = $('#userModal');
    /** 3.8.4: Detail-Fenster (Profil, Gruppe, Welt …) über die volle Breite zwischen Menü links und Freundesleiste rechts */
    function fitModal() {
        const nav = document.getElementById('tabs'), side = document.querySelector('.vx-fside');
        // 8.6: offsetParent ist bei fest positionierten Leisten (position: fixed) immer null → sichtbar über getClientRects prüfen
        const vis = el => !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
        const nr = vis(nav) ? nav.getBoundingClientRect() : null, sr = vis(side) ? side.getBoundingClientRect() : null;
        const l = nr && nr.left < 40 && nr.height > window.innerHeight * 0.5 ? Math.max(0, nr.right) : 0;   // nur eine Seitenleiste links, nicht das Menü oben
        const r = sr && sr.right > window.innerWidth - 40 ? Math.max(0, window.innerWidth - sr.left) : 0;
        // 8.6 Grundregel: ALLE Fenster/Popups liegen zwischen den Seitenleisten (Seitenleiste | Inhalt | Seitenleiste)
        // 9.1: auch unter 900 px Breite neu berechnen (vorher blieben alte Werte stehen → Leisten lagen über den Seitenleisten oder ließen Lücken)
        document.documentElement.style.setProperty('--side-l', Math.round(l) + 'px'); document.documentElement.style.setProperty('--side-r', Math.round(r) + 'px');
        if (window.innerWidth < 900) { modal.style.removeProperty('--pm-l'); modal.style.removeProperty('--pm-r'); return; }
        modal.style.setProperty('--pm-l', Math.round(l) + 'px'); modal.style.setProperty('--pm-r', Math.round(r) + 'px');
    }
    window.addEventListener('resize', fitModal);
    if ('ResizeObserver' in window) { const ro = new ResizeObserver(() => fitModal()); [document.getElementById('tabs'), document.querySelector('.vx-fside')].forEach(el => { if (el) ro.observe(el); }); }
    new MutationObserver(() => fitModal()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    setTimeout(fitModal, 0);
    function openModal(html) { fitModal(); modal.dataset.kind = ''; modal.hidden = false; document.body.style.overflow = 'hidden'; $('#userBody').classList.remove('u-prof'); $('#userBody').innerHTML = html; }
    function closeModal() { modal.hidden = true; document.body.style.overflow = ''; }
    modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });
    document.addEventListener('click', e => {
        if (e.target.closest('a.vx-join, a.btn[href^="vrchat:"], [data-gact], [data-nact], [data-mact], select, input, textarea, label')) return;
        const w = e.target.closest('[data-world]');
        if (w) { e.preventDefault(); openWorld(w.dataset.world); return; }
        const i = e.target.closest('[data-inst]');
        if (i) { e.preventDefault(); openInstance(i.dataset.inst); return; }
        const t = e.target.closest('[data-user]');
        // 9.5.3: #uMod trägt nur die Nutzer-ID für die Moderation – ein Klick darin (Karte auf-/zuklappen) darf das Profil nicht neu laden
        if (t && t.id !== 'uMod' && !(modal.contains(t) && t.matches('button'))) { e.preventDefault(); openUser(t.dataset.user); }
    });
    document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.vx-friend[data-user]')) openUser(e.target.dataset.user); });

    let pendingUTab = '';
    function openUser(id, tab) {
        pendingUTab = tab || '';   // 9.5.2: z. B. 'chat' → Profilfenster direkt auf dem Reiter „💬 Chat“
        const f = friendById(id);
        openModal('<div class="vx-loading">' + (f ? esc(f.name) + ' – ' : '') + 'lade Profil …</div>'); modal.dataset.kind = 'user';
        api('user', { id }).then(d => { remember('user', d.user.id, d.user.name); renderUser(d.user); }).catch(fail($('#userBody')));
    }
    function renderUser(u) {
        const l = u.loc || {}, w = l.world_info || {}, s = u.stats || {}, myLoc = state.me.location;
        if (window.NexusDeco) window.NexusDeco.set(u.id, u.deco);
        // 3.8.3: Profilkarte links (Banner, rundes Bild, Name, Status, Merkmale, Sprachen, Abzeichen, Avatar, vertretene Gruppe)
        const LANG = { deu: ['', 'Deutsch'], eng: ['', 'English'], fra: ['', 'Français'], spa: ['', 'Español'], ita: ['', 'Italiano'], jpn: ['', '日本語'], kor: ['', '한국어'], zho: ['', '中文'], rus: ['', 'Русский'], por: ['', 'Português'], nld: ['', 'Nederlands'], pol: ['', 'Polski'], tur: ['', 'Türkçe'], swe: ['', 'Svenska'], fin: ['', 'Suomi'], dan: ['', 'Dansk'], nor: ['', 'Norsk'], ukr: ['', 'Українська'], ces: ['', 'Čeština'], ase: ['\uE039', 'ASL'], bfi: ['\uE039', 'BSL'], dse: ['\uE039', 'NGT'], fsl: ['\uE039', 'LSF'], jsl: ['\uE039', 'JSL'], kvk: ['\uE039', 'KSL'], zxx: ['\uE022', 'keine Sprache'] };
        const mineG = new Set((loaded.groupList || []).map(g => g.id)), repG = (u.groups || []).filter(g => g.rep);
        u._gshared = (u.groups || []).filter(g => mineG.has(g.id)).map(g => g.id);
        const ban = u.banner && pic(u.banner);
        let h = '<div class="vx-u-head u-card" data-uid="' + esc(u.id) + '">'
            + '<div class="u-banner"' + (ban ? ' style="background-image:url(\'' + esc(ban.replace(/['"()\\\s]/g, encodeURIComponent)) + '\')"' : '') + '></div>'
            + '<div class="u-avwrap">' + img(u.image, 'vx-u-img', u.name) + '</div>'
            + '<div class="u-idblock"><h2 style="color:' + esc(tcol(u)) + '">' + esc(u.name) + '</h2>'
            + (u.pronouns ? '<div class="u-pron">' + esc(u.pronouns) + '</div>' : '')
            + '<div class="vx-u-sub">' + statusDot(u.status) + esc(u.status_desc || (ST[u.status] || {}).label || '') + '</div>'
            + '<div class="vx-u-tags"><span class="vx-pill" style="--pc:' + esc(tcol(u)) + '">' + esc(u.trust[0]) + '</span>'
            + (u.age18 ? '<span class="vx-pill" style="--pc:#38d5e6" title="Altersverifiziert (VRChat)">\uE039 18+</span>' : '')
            + (u.nexus_admin ? '<span class="vx-pill nx-admin-pill" title="Entwicklerin von VRC Nexus">\uE064 Nexus Admin</span>' : '') + (u.platform ? '<span class="vx-pill">' + esc(u.platform) + '</span>' : '')
            + (u.is_friend ? '<span class="vx-pill" style="--pc:#51e57e">Freund</span>' : '') + (u.chips || []).map(c => '<span class="vx-pill p4-chip p4-' + esc(c.kind) + '">' + esc(c.label) + '</span>').join('') + (window.NexusWarn ? window.NexusWarn.pill(u.warn) : '') + (u.favorite ? '<span class="vx-pill rep">\uE02E Favorit</span>' : '') + '</div>'
            + ((u.languages || []).length ? '<div class="u-langs">' + u.languages.map(c => '<span class="u-lang">' + (LANG[c] ? LANG[c][0] + ' ' + esc(LANG[c][1]) : esc(c)) + ' <small>(' + esc(c) + ')</small></span>').join('') + '</div>' : '')
            + (!(u.badge_list || []).length && (u.badges || []).length ? '<div class="u-badges">' + u.badges.map(b => '<img src="' + esc(pic(b.img) || b.img) + '" alt="' + esc(b.name) + '" title="' + esc(b.name + (b.desc ? ' – ' + b.desc : '')) + '" loading="lazy" referrerpolicy="no-referrer">').join('') + '</div>' : '')
            + (u.clone !== null && u.clone !== undefined ? '<div class="u-kv"><span>Avatar klonen</span><b>' + (u.clone ? 'erlaubt' : 'aus') + '</b></div>' : '')
            + '</div>'
            + (u.avatar_thumb ? '<div class="u-sub"><h5>Avatar</h5><div class="u-avinfo">' + img(u.avatar_thumb, 'u-avthumb', 'Avatar') + '<span class="vx-small">Aktueller Avatar</span></div></div>' : '')
            + ((u.groups || []).length ? '<div class="u-sub"><h5>Vertretene Gruppe</h5>' + (repG.length ? repG.map(g => '<button type="button" class="u-repg" data-opengroup="' + esc(g.id) + '">' + img(g.icon, 'u-gicon', g.name) + '<span><b>' + esc(g.name) + '</b><small>' + g.members + ' Mitglieder' + (mineG.has(g.id) ? ' · \uE03A gemeinsam' : '') + '</small></span></button>').join('') : '<span class="vx-small">Keine Gruppe vertreten.</span>')
                + '<button type="button" class="btn btn-sm u-allg" data-ugroups="1">＋ Alle Gruppen (' + u.groups.length + ' · ' + u.groups.filter(g => mineG.has(g.id)).length + ' gemeinsam)</button></div>' : '')
            + (window.NexusP4 ? window.NexusP4.badgeBlock(u) : '')
            + (u.mine ? '<div class="u-sub" data-p4="standing"></div>' : '')
            + '</div>';
        if (l.kind === 'world') {
            h += '<div class="vx-u-loc">' + img(w.thumb, 'vx-u-world', '') + '<div><b><a href="#" data-world="' + esc(l.world) + '">' + esc((w.name) || 'Unbekannte Welt') + '</a></b><small>' + esc(l.label) + (w.author ? ' · von ' + esc(w.author) : '') + (w.capacity ? ' · max. ' + w.capacity : '') + '</small><span class="vx-u-btns">'
                + (joinable(l) ? '<a class="btn btn-sm btn-gold" href="' + esc(launch(l.location)) + '">▶ Beitreten (Spiel)</a><button type="button" class="btn btn-sm" data-act="invite_self" data-loc="' + esc(l.location) + '">\uE008 Selbst-Einladung</button>' : '')
                + '<button type="button" class="btn btn-sm" data-inst="' + esc(l.location) + '">\uE021 Instanz</button><button type="button" class="btn btn-sm" data-act="request_invite">\uE039 Einladung anfragen</button></span></div></div>';
        } else if (l.kind && l.kind !== 'offline') {
            h += '<div class="vx-u-loc"><div><b>' + esc(l.label) + '</b><span class="vx-u-btns"><button type="button" class="btn btn-sm" data-act="request_invite">\uE039 Einladung anfragen</button></span></div></div>';
        }
        h += '<div class="vx-kpis sm u-kpis"><div><b>' + hm(s.week || 0) + '</b><span>im Spiel (7 Tage)</span></div><div><b>' + hm(s.month || 0) + '</b><span>im Spiel (30 Tage)</span></div>'
            + '<div><b>' + (s.sessions || 0) + '</b><span>Sitzungen (30 Tage)</span></div><div><b>' + (l.kind && l.kind !== 'offline' ? 'jetzt online' : s.last_seen ? esc(ago(s.last_seen)) : '–') + '</b><span>zuletzt gesehen</span></div>'
            + '<div><b>' + (s.friend_since ? esc(new Date(s.friend_since * 1000).toLocaleDateString(nxLoc())) : '–') + '</b><span>Freund seit (aufgezeichnet)</span></div></div>';
        if (s.together) h += '<div class="vx-together">\uE03A <b>Mit dir zusammen:</b> ' + hm(s.together.seconds) + ' in ' + s.together.instances + ' Instanz' + (s.together.instances === 1 ? '' : 'en') + ' (30 Tage) · zuletzt ' + esc(ago(s.together.last)) + ' in <a href="#" data-world="' + esc(s.together.world) + '">' + esc(s.together.world_name) + '</a></div>';
        // 8.6: „Wann ist X online?“ links, „Meine Notiz“ rechts daneben (oben im Info-Reiter)
        let heatH = '';
        if (s.heat && s.heat.flat().some(v => v > 0)) {
            const DN = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
            heatH = '<details class="vx-uheat" open><summary>\uE02A Wann ist ' + esc(u.name) + ' online? <small>(30 Tage)</small></summary>' + heatmap(s.heat, 'min')
                + '<p class="vx-small">\uE02E Beste Zeit: ' + (s.best_days || []).map(d => DN[d]).join(' & ') + (s.best_hours && s.best_hours.length ? ', meist um ' + s.best_hours.slice().sort((a, b) => a - b).map(x => x + ' Uhr').join(', ') : '') + '</p>'
                + (s.buddies && s.buddies.length ? '<p class="vx-small">\uE03A Oft gleichzeitig online mit: ' + s.buddies.map(b => '<a href="#" data-user="' + esc(b.id) + '" title="' + esc(hm(b.seconds)) + ' gleichzeitig">' + esc(b.name) + '</a>').join(', ') + '</p>' : '') + '</details>';
        }
        h += '<!--u-top2-->';
        if (s.last_world && l.kind !== 'world') h += '<p class="vx-small">Zuletzt gesehen in <a href="#" data-world="' + esc(s.last_world.world) + '">' + esc(s.last_world.world_name || 'Welt') + '</a> (' + esc(s.last_world.access) + ', ' + esc(ago(s.last_world.ts)) + ')</p>';
        h += '<div class="vx-u-cols"><div>';
        if (u.bio_html) h += '<h4>Bio</h4><div class="fmt vx-u-bio">' + u.bio_html + '</div>';
        if (u.links && u.links.length) h += '<h4>Links</h4><ul class="vx-u-links">' + u.links.map(x => '<li><a href="' + esc(x) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(x.replace(/^https?:\/\//, '')) + '</a></li>').join('') + '</ul>';
        const mine = new Set((loaded.groupList || []).map(g => g.id));
        // 3.8.1: nur die vertretene Gruppe zeigen; alle weiteren im Popup (gemeinsame Gruppen oben)
        if (u.groups && u.groups.length) {
            const gpill = g => '<button type="button" class="vx-pill' + (g.rep ? ' rep' : '') + (mine.has(g.id) ? ' mutual' : '') + '" data-opengroup="' + esc(g.id) + '" title="' + g.members + ' Mitglieder' + (mine.has(g.id) ? ' · du bist auch Mitglied' : '') + '">' + (g.rep ? '★ ' : '') + (mine.has(g.id) ? '\uE03A ' : '') + esc(g.name) + '</button>';
            const rep = u.groups.filter(g => g.rep), shared = u.groups.filter(g => mine.has(g.id)), rest = u.groups.filter(g => !g.rep);
            void rep; void rest;   // 3.8.3: vertretene Gruppe steht jetzt in der Profilkarte links
            u._gpop = '<div class="u-gpop-box"><div class="u-gpop-head"><b>Gruppen von ' + esc(u.name) + '</b><button type="button" class="nc-x" data-ugclose="1">✕</button></div>'
                + '<input type="search" class="u-gpop-q" placeholder="Gruppe suchen …">'
                + '<h4>\uE03A Gemeinsame Gruppen <small>' + shared.length + '</small></h4><div class="vx-u-groups">' + (shared.length ? shared.sort((a, b) => b.rep - a.rep).map(gpill).join('') : '<span class="vx-small">Keine gemeinsamen Gruppen.</span>') + '</div>'
                + '<h4>Weitere Gruppen <small>' + (u.groups.length - shared.length) + '</small></h4><div class="vx-u-groups">' + u.groups.filter(g => !mine.has(g.id)).sort((a, b) => (b.rep - a.rep) || String(a.name).localeCompare(String(b.name))).map(gpill).join('') + '</div></div>';
        }
        h += '<div id="uModSec"><h4>\uE029 Gruppen-Moderation <span class="vx-umod-n vx-pill"></span> <small>(Gruppen, in denen du mindestens kicken darfst – zum Bearbeiten aufklappen)</small></h4><div id="uMod" class="vx-umods" data-user="' + esc(u.id) + '" data-name="' + esc(u.name) + '"><div class="vx-loading">Prüfe deine Gruppen …</div></div></div>';
        h += '<dl class="vx-u-facts">' + (u.joined ? '<dt>Dabei seit</dt><dd>' + esc(isoDate(u.joined)) + '</dd>' : '') + (u.last_login ? '<dt>Letzter Login</dt><dd>' + esc(isoDT(u.last_login)) + '</dd>' : '')
            + (u.last_activity ? '<dt>Zuletzt aktiv</dt><dd>' + esc(isoDT(u.last_activity)) + '</dd>' : '') + '<dt>VRChat-ID</dt><dd><code class="vx-id">' + esc(u.id) + '</code> <button type="button" class="vx-copy" data-copy="' + esc(u.id) + '" title="Kopieren">⧉</button></dd></dl>';
        const noteH = '<h4>Meine Notiz <small>(nur für dich)</small></h4><form class="vx-note-form"><textarea name="note" rows="5" maxlength="4000" placeholder="z. B. kennengelernt auf der EF, mag Kaffee …">' + esc(u.note) + '</textarea>'
            + '<label class="vx-auto"><input type="checkbox" name="favorite" value="1"' + (u.favorite ? ' checked' : '') + '> \uE02E Favorit (oben in der Liste, eigene Benachrichtigungen)</label>'
            + '<label class="vx-auto"><input type="checkbox" name="watch" value="1"' + (u.watch ? ' checked' : '') + '> \uE030 Benachrichtigen, sobald online (auch wenn Benachrichtigungen sonst aus sind)</label>'
            + '<label class="field">Eigene Listen (mit Komma trennen)</label><input type="text" name="lists" maxlength="200" value="' + esc(u.lists || '') + '" placeholder="z. B. Stammtisch, Discord, EF-Gruppe" list="listNames">'
            + '<datalist id="listNames">' + [...new Set(state.friends.flatMap(f => f.lists || []))].map(n => '<option value="' + esc(n) + '">').join('') + '</datalist>'
            + '<label class="vx-auto"><input type="checkbox" name="remote" value="1"> auch als VRChat-Notiz speichern (max. 256 Zeichen)</label><button class="btn btn-sm btn-gold">Speichern</button></form>';
        h = h.replace('<!--u-top2-->', () => '<div class="u-top2">' + heatH + '<div class="u-note">' + noteH + '</div></div>');   // Funktion: kein $-Ersatz aus Nutzertext
        h += '</div><div><h4>Verlauf</h4><div class="vx-u-feed" id="uFeed">Lade …</div>' + (window.NexusWarn ? '<div id="uWarn"></div>' : '') + '</div></div>';
        h += '<div class="vx-u-actions"><a class="btn btn-sm" href="https://vrchat.com/home/user/' + encodeURIComponent(u.id) + '" target="_blank" rel="noopener noreferrer">↗ vrchat.com</a>'
            + (myLoc && u.is_friend ? '<button type="button" class="btn btn-sm btn-gold" data-act="invite" title="In deine aktuelle Instanz einladen">\uE008 Zu mir einladen</button>' : '')
            + (u.is_friend && !u.mine && window.NexusP4 ? window.NexusP4.boopButton(u) : '')
            + ((u.mine || (state.me && state.me.id && String(state.me.id).toLowerCase() === String(u.id).toLowerCase())) ? '' : ''+ '<button type="button" class="btn btn-sm" data-mod="mute">\uE04A Stummschalten</button><button type="button" class="btn btn-sm" data-mod="hideAvatar">\uE033 Avatar ausblenden</button><button type="button" class="btn btn-sm btn-danger" data-mod="block">\uE024 Blockieren</button>')
            + ((u.mine || (state.me && state.me.id && String(state.me.id).toLowerCase() === String(u.id).toLowerCase())) ? '' : (u.is_friend ? '<button type="button" class="btn btn-sm btn-danger" data-act="unfriend">Freundschaft beenden</button>' : '<button type="button" class="btn btn-sm btn-gold" data-act="friend_request">＋ Freundschaftsanfrage</button>')) + '</div>';
        const body = $('#userBody');
        body.innerHTML = h; body.classList.add('u-prof');
        favPicker('friend', u.id, { name: u.name, image: u.image, sub: u.status_desc || '' }, u.is_friend);
        if (window.NexusWarn && $('#uWarn')) window.NexusWarn.profile($('#uWarn'), u);
        body.querySelector('.vx-note-form').addEventListener('submit', e => {
            e.preventDefault();
            const f = e.target;
            api('note_save', { id: u.id, note: f.note.value, favorite: f.favorite.checked ? 1 : '', remote: f.remote.checked ? 1 : '', lists: f.lists.value, watch: f.watch.checked ? 1 : '' }).then(d => {
                toast(d.msg || 'Notiz gespeichert.');
                const fr = friendById(u.id); if (fr) { fr.note = f.note.value; fr.favorite = f.favorite.checked; fr.watch = f.watch.checked; fr.lists = f.lists.value.split(',').map(x => x.trim()).filter(Boolean); renderFriends(); renderFavChips(); }
            }).catch(x => toast(x.message, true));
        });
        body.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', async () => {
            const act = b.dataset.act;
            if (act === 'unfriend' && !(await UI.confirmAsk('Freundschaft mit „' + u.name + '“ wirklich beenden? Das lässt sich nur mit einer neuen Anfrage rückgängig machen.'))) return;
            b.disabled = true;
            api(act, { id: u.id, location: b.dataset.loc || '' }).then(d => { toast(d.msg || 'Erledigt.'); if (act === 'unfriend') { closeModal(); load(true, true); } })
                .catch(x => toast(x.message, true)).finally(() => { b.disabled = false; });
        }));
        body.querySelectorAll('[data-mod]').forEach(b => b.addEventListener('click', async () => {
            const t = b.dataset.mod, label = { block: 'blockieren', mute: 'stummschalten', hideAvatar: 'den Avatar ausblenden' }[t];
            if (!(await UI.confirmAsk('„' + u.name + '“ in VRChat ' + label + '?' + (t === 'block' ? ' Blockieren beendet auch eine Freundschaft.' : '')))) return;
            api('moderate', { user: u.id, type: t }).then(d => { toast(d.msg || 'Erledigt.'); loaded.mod = false; }).catch(x => toast(x.message, true));
        }));
        // 3.8.1: Popup „Weitere Gruppen“ (gemeinsame oben, mit Suche)
        body._gpop = u._gpop || '';
        if (!body._gpopBound) body._gpopBound = true, body.addEventListener('click', e => {
            if (e.target.closest('[data-ugroups]') && body._gpop) {
                if (body.querySelector('.u-gpop')) return;
                const pop = document.createElement('div'); pop.className = 'u-gpop'; pop.innerHTML = body._gpop; body.appendChild(pop);
                const q = pop.querySelector('.u-gpop-q'); q.focus();
                q.addEventListener('input', () => { const v = q.value.trim().toLowerCase(); pop.querySelectorAll('.vx-pill').forEach(b => { b.hidden = !!v && !b.textContent.toLowerCase().includes(v); }); });
                return;
            }
            const pop = e.target.closest('.u-gpop');
            if (pop && (e.target === pop || e.target.closest('[data-ugclose]'))) pop.remove();
        });
        if (!loaded.groupList) api('groups').then(d => { loaded.groupList = d.groups; }).catch(() => {});
        loadUserMod(u);
        loadUserMutual(u);
        if (window.NexusApp && window.NexusApp.userExtra) window.NexusApp.userExtra(u);
        if (pendingUTab && window.NexusApp && window.NexusApp.uTab) { const pt = pendingUTab; pendingUTab = ''; window.NexusApp.uTab(u, pt); }
        api('feed', { friend: u.id }).then(d => { $('#uFeed').innerHTML = d.items.length ? d.items.slice(0, 30).map(feedRow).join('') : '<div class="vx-empty">Noch nichts aufgezeichnet.</div>'; })
            .catch(() => { $('#uFeed').textContent = '–'; });
    }
    document.addEventListener('click', e => {
        const c = e.target.closest('[data-copy]');
        if (c) { e.preventDefault(); copyText(c.dataset.copy); return; }
        const g = e.target.closest('[data-opengroup]');
        if (g) { closeModal(); tab('groups'); openGroup(g.dataset.opengroup); }
    });

    // ---------- Welten & Instanzen ----------
    const worldCard = w => '<button type="button" class="vx-card" data-world="' + esc(w.id) + '">' + img(w.thumb, 'vx-card-img', w.name) + '<span class="vx-card-body"><b>' + esc(w.name) + '</b><small>'
        + esc(w.author ? 'von ' + w.author : '') + '</small><span class="vx-card-meta">' + (w.friends ? '<span title="Freunde dort">\uE03A ' + w.friends + '</span>' : '') + (w.occupants ? '<span title="Gerade drin">\uE100 ' + num(w.occupants) + '</span>' : '')
        + (w.favorites ? '<span title="Favoriten">\uE02E ' + num(w.favorites) + '</span>' : '') + (w.capacity ? '<span title="Kapazität">\uE039 ' + w.capacity + '</span>' : '') + (w.status && w.status !== 'public' ? '<span>' + esc(w.status) + '</span>' : '') + '</span></span></button>';
    let worldKind = 'mine';
    function loadWorlds(kind, q) {
        if (kind === 'roulette') { roulette(); return; }
        worldKind = kind;
        loaded.worlds = true;
        $$('#worldKinds .chip').forEach(c => c.classList.toggle('on', c.dataset.kind === kind));
        const box = $('#worldsBox');
        const instCard = (loc, name, sub, thumb, extra) => '<div class="vx-inst-card">' + img(thumb, 'vx-inst-img', '') + '<div><b><a href="#" data-inst="' + esc(loc) + '">' + esc(name) + '</a></b><small>' + esc(sub) + '</small><span class="vx-u-btns">'
            + '<a class="btn btn-sm btn-gold" href="' + esc(launch(loc)) + '">▶</a><button type="button" class="btn btn-sm" data-self="' + esc(loc) + '" title="Selbst-Einladung">\uE008</button><button type="button" class="btn btn-sm" data-link="' + esc(loc) + '" title="Link kopieren">\uE013</button>' + (extra || '') + '</span></div></div>';
        if (kind === 'bookmarks') {
            box.innerHTML = bookmarks.length ? '<div class="vx-inst vx-wide">' + bookmarks.map(b => { const l = parseRef(b.location) ? b.location : ''; const wl = (state.friends.find(f => f.loc && f.loc.world === l.split(':')[0]) || {}).loc || {};
                return instCard(b.location, b.name, 'gemerkt ' + ago(b.ts), wl.world_thumb, '<button type="button" class="btn btn-sm btn-danger" data-bm="' + esc(b.location) + '" title="Aus der Merkliste">✕</button>'); }).join('') + '</div>'
                : '<div class="vx-empty">Noch nichts gemerkt – im Instanz-Dialog auf „\uE015 Merken“ klicken.</div>';
            return;
        }
        if (kind === 'recentinst') {
            loading(box, 'Lade deine letzten Instanzen …');
            api('recent_instances').then(d => {
                box.innerHTML = d.items.length ? '<div class="vx-inst vx-wide">' + d.items.map(i => instCard(i.location, i.world_name, i.loc.access + ' · ' + i.loc.region + ' · ' + ago(i.ts) + (i.visits > 1 ? ' · ' + i.visits + '×' : ''), i.thumb,
                    '<button type="button" class="btn btn-sm" data-bm="' + esc(i.location) + '" data-name="' + esc(i.world_name + ' #' + i.loc.name) + '" title="Merken">\uE015</button>')).join('') + '</div>'
                    : '<div class="vx-empty">Noch keine eigenen Orte aufgezeichnet – das passiert, während du im Spiel bist und diese Seite offen ist.</div>';
            }).catch(fail(box));
            return;
        }
        if (kind === 'friends') {
            const m = {};
            state.friends.filter(f => f.state === 'online' && f.loc && f.loc.world).forEach(f => { const w = m[f.loc.world] = m[f.loc.world] || { id: f.loc.world, name: f.loc.world_name || 'Welt', thumb: f.loc.world_thumb, friends: 0 }; w.friends++; });
            const list = Object.values(m).sort((a, b) => b.friends - a.friends);
            box.innerHTML = list.length ? list.map(worldCard).join('') : '<div class="vx-empty">Gerade ist kein Freund in einer öffentlich sichtbaren Welt.</div>';
            return;
        }
        loading(box, 'Lade Welten …');
        api('worlds', { kind, q: q || '' }).then(d => { box.innerHTML = d.worlds.length ? d.worlds.map(worldCard).join('') : '<div class="vx-empty">Keine Welten.</div>'; loaded.worldList = d.worlds; }).catch(fail(box));
    }
    $('#worldKinds').addEventListener('click', e => { const c = e.target.closest('[data-kind]'); if (c) loadWorlds(c.dataset.kind); });
    $('#worldSearch').addEventListener('submit', e => { e.preventDefault(); $$('#worldKinds .chip').forEach(c => c.classList.remove('on')); loadWorlds('search', e.target.q.value); });

    function openWorld(id) {
        openModal('<div class="vx-loading">Lade Welt …</div>'); modal.dataset.kind = 'world';
        api('world', { id }).then(d => { remember('world', d.world.id, d.world.name); renderWorld(d.world); }).catch(fail($('#userBody')));
    }
    function renderWorld(w) {
        const favEntry = (loaded.worldList || []).find(x => x.id === w.id && x.fav_id);
        const friendsHere = state.friends.filter(f => f.state === 'online' && f.loc && f.loc.world === w.id);
        const groups = loaded.groupList || [];
        let h = (pic(w.image) ? '<div class="vx-w-hero" style="background-image:url(\'' + esc(pic(w.image).replace(/['"()\\\s]/g, encodeURIComponent)) + '\')"></div>' : '')
            + '<div class="vx-w-head"><div><h2>' + esc(w.name) + '</h2><div class="vx-u-sub">von <a href="#" data-user="' + esc(w.author_id) + '">' + esc(w.author) + '</a>' + (w.status && w.status !== 'public' ? ' · ' + esc(w.status) : '') + '</div>'
            + '<div class="vx-u-tags">' + w.platforms.map(p => '<span class="vx-pill">' + esc(p) + '</span>').join('') + w.tags.slice(0, 10).map(t => '<span class="vx-pill" style="--pc:#bd93f9">#' + esc(t) + '</span>').join('') + '</div></div>'
            + '<span class="vx-u-btns"><button type="button" class="btn btn-sm ' + (favEntry ? '' : 'btn-gold') + '" id="wFav">' + (favEntry ? '★ Favorit entfernen' : '☆ Favorisieren') + '</button><a class="btn btn-sm" href="https://vrchat.com/home/world/' + encodeURIComponent(w.id) + '" target="_blank" rel="noopener noreferrer">↗ vrchat.com</a></span></div>';
        h += '<div class="vx-kpis sm"><div><b>' + num(w.occupants) + '</b><span>gerade drin (' + num(w.public) + ' öffentl.)</span></div><div><b>' + num(w.visits) + '</b><span>Besuche</span></div><div><b>' + num(w.favorites) + '</b><span>Favoriten</span></div>'
            + '<div><b>' + w.capacity + (w.recommended ? ' / ' + w.recommended : '') + '</b><span>Kapazität / empfohlen</span></div><div><b>' + esc(isoDate(w.updated)) + '</b><span>aktualisiert</span></div></div>';
        const cp = (v, t) => '<code class="vx-id">' + esc(v) + '</code> <button type="button" class="vx-copy" data-copy="' + esc(v) + '" title="' + esc(t || 'Kopieren') + '">⧉</button>';
        const facts = '<h4>Infos</h4><dl class="vx-u-facts">'
            + '<dt>Welt-ID</dt><dd>' + cp(w.id, 'Welt-ID kopieren') + '</dd>'
            + (w.author_id ? '<dt>Autor-ID</dt><dd>' + cp(w.author_id, 'Autor-ID kopieren') + '</dd>' : '')
            + '<dt>Status</dt><dd>' + esc(w.status === 'public' ? 'öffentlich' : w.status === 'private' ? 'privat' : w.status || '–') + (w.labs && !w.published ? ' · in den Community Labs' : '') + '</dd>'
            + (w.created ? '<dt>Erstellt</dt><dd>' + esc(isoDate(w.created)) + '</dd>' : '')
            + (w.labs ? '<dt>Labs seit</dt><dd>' + esc(isoDate(w.labs)) + '</dd>' : '')
            + (w.published ? '<dt>Veröffentlicht</dt><dd>' + esc(isoDate(w.published)) + '</dd>' : '')
            + (w.updated ? '<dt>Aktualisiert</dt><dd>' + esc(isoDT(w.updated)) + (w.version ? ' · Version ' + w.version : '') + '</dd>' : '')
            + '<dt>Beliebtheit</dt><dd>' + num(w.popularity) + ' · Hitze ' + num(w.heat) + '</dd>'
            + (w.unity && w.unity.length ? '<dt>Unity</dt><dd>' + w.unity.map(esc).join(', ') + '</dd>' : '')
            + (w.content && w.content.length ? '<dt>Inhaltshinweise</dt><dd>' + w.content.map(t => '<span class="vx-pill" style="--pc:#ff8a65">' + esc(t) + '</span>').join('') + '</dd>' : '')
            + (w.youtube ? '<dt>Vorschau-Video</dt><dd><a href="https://www.youtube.com/watch?v=' + esc(w.youtube) + '" target="_blank" rel="noopener">▶ YouTube</a></dd>' : '')
            + (w.image_file ? '<dt>Bild-Datei</dt><dd>' + cp(w.image_file, 'Datei-ID kopieren') + '</dd>' : '')
            + '</dl>';
        h += '<div class="vx-u-cols"><div>' + (w.desc_html ? '<h4>Beschreibung</h4><div class="fmt vx-u-bio">' + w.desc_html + '</div>' : '') + facts
            + (friendsHere.length ? '<h4>Freunde hier</h4><div>' + friendsHere.map(f => '<a href="#" class="vx-pill" data-user="' + esc(f.id) + '">' + esc(f.name) + ' · ' + esc(f.loc.access) + '</a>').join('') + '</div>' : '')
            + '<h4>Öffentliche Instanzen</h4>' + (w.instances.length ? '<div class="vx-members">' + w.instances.map(i => '<div class="vx-member"><span>#' + esc(i.loc.name) + '</span><small>' + esc(i.loc.access + ' · ' + i.loc.region) + ' · ' + i.users + ' Personen</small><span class="vx-m-acts">'
                + '<a class="btn btn-sm btn-gold" href="' + esc(launch(i.loc.location)) + '">▶</a><button title="Selbst einladen" aria-label="Selbst einladen" type="button" class="btn btn-sm" data-self="' + esc(i.loc.location) + '">\uE008</button><button title="Instanz ansehen" aria-label="Instanz ansehen" type="button" class="btn btn-sm" data-inst="' + esc(i.loc.location) + '">\uE021</button></span></div>').join('') + '</div>' : '<div class="vx-empty">Keine öffentlichen Instanzen offen.</div>')
            + '</div><div><h4>Neue Instanz erstellen</h4><form class="vx-newinst" id="newInst">'
            + '<label class="field">Art</label><select name="type"><option value="friends+">Friends+</option><option value="friends">Friends</option><option value="invite+">Invite+</option><option value="invite">Invite</option><option value="public">Public</option>' + (groups.length ? '<option value="group">Gruppe</option>' : '') + '</select>'
            + '<div class="vx-ni-group" hidden><label class="field">Gruppe</label><select name="group">' + groups.map(g => '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>').join('') + '</select>'
            + '<label class="field">Zugang</label><select name="access"><option value="members">Nur Mitglieder</option><option value="plus">Group+ (mit Freunden)</option><option value="public">Öffentlich</option></select>'
            + '<label class="field">Mit Event verknüpfen</label><select name="calendar_entry" aria-label="Mit Kalender-Event verknüpfen"><option value="">– kein Event –</option></select></div>'
            + '<label class="field">Region</label><select name="region"><option value="eu">Europa</option><option value="us">USA West</option><option value="use">USA Ost</option><option value="jp">Japan</option></select>'
            + '<label class="vx-auto"><input type="checkbox" name="invite_me" checked> mir sofort eine Einladung schicken</label><button class="btn btn-gold" style="margin-top:10px">＋ Instanz erstellen</button>'
            + (groups.length ? '' : '<p class="vx-small">Für Gruppen-Instanzen einmal den Reiter „Gruppen“ öffnen.</p>') + '</form></div></div>';
        $('#userBody').classList.remove('u-prof'); $('#userBody').innerHTML = h;
        favPicker('world', w.id, { name: w.name, image: w.image, sub: w.author }, true);
        if (window.NexusApp && window.NexusApp.entityTabs) window.NexusApp.entityTabs('world', w.id, w.name);
        if (window.NexusColl) window.NexusColl.decorate(w.id);
        if (window.NexusWorldAuto) window.NexusWorldAuto.decorate(w.id);
        const f = $('#newInst');
        // 9.9.4: Instanz mit einem Kalender-Event der Gruppe verknüpfen (nur eigene, kommende oder laufende Events der gewählten Gruppe)
        const calOpts = () => { const now = Date.now() / 1000, g = f.group ? f.group.value : '';
            f.calendar_entry.innerHTML = '<option value="">– kein Event –</option>' + (calData ? calData.events.filter(e => e.group === g && e.end > now && e.start < now + 2 * 86400).map(e => '<option value="' + esc(e.id) + '">' + esc(e.title + ' · ' + new Date(e.start * 1000).toLocaleString(nxLoc(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })) + '</option>').join('') : ''); };
        f.type.addEventListener('change', () => { $('.vx-ni-group', f).hidden = f.type.value !== 'group'; calOpts(); });
        if (f.group) f.group.addEventListener('change', calOpts);
        if (window.NexusInstX) window.NexusInstX.world(w, f);   // 9.9.4: Bewertung, KI-Angaben, weitere Instanz-Optionen
        if (!calData) api('calendar', {}).then(d => { calData = d; calOpts(); }).catch(() => {});
        f.addEventListener('submit', e => {
            e.preventDefault();
            const b = f.querySelector('button'); b.disabled = true;
            api('instance_create', Object.assign({ world: w.id, type: f.type.value, region: f.region.value, group: f.group ? f.group.value : '', access: f.access ? f.access.value : '', invite_me: f.invite_me.checked ? 1 : '', calendar_entry: f.type.value === 'group' && f.calendar_entry ? f.calendar_entry.value : '' }, window.NexusInstX ? window.NexusInstX.formExtras(f) : {}))
                .then(d => { toast(d.msg); }).catch(x => toast(x.message, true)).finally(() => { b.disabled = false; });
        });
        $('#wFav').addEventListener('click', () => api('world_fav', { id: w.id, on: favEntry ? '' : 1, fav_id: favEntry ? favEntry.fav_id : '' }).then(d => { toast(d.msg); if (worldKind === 'favorites') loadWorlds('favorites'); }).catch(x => toast(x.message, true)));
    }
    // 3.9: wer war (laut eigenem Spiel-Log) in dieser Instanz – auch wenn sie schon geschlossen ist
    function seenList(sn) {
        const t = s => (window.t ? window.t(s) : s);
        if (!sn || !sn.players || !sn.players.length) return '';
        const dur = sec => sec >= 3600 ? Math.floor(sec / 3600) + ' h ' + Math.round(sec % 3600 / 60) + ' min' : Math.max(1, Math.round(sec / 60)) + ' min';
        return '<details class="vx-seen"' + (sn.players.length <= 40 ? ' open' : '') + '><summary><h4>\uE03A ' + esc(t('Wer war hier')) + ' · ' + sn.players.length + '</h4><small>'
            + esc(t('laut deinem Spiel-Log')) + ' · ' + sn.visits + '× ' + esc(t('dort')) + (sn.last ? ' · ' + esc(t('zuletzt')) + ' ' + new Date(sn.last * 1000).toLocaleString() : '') + '</small></summary><div class="vx-seen-list">'
            + sn.players.map(p => '<div class="vx-seen-p' + (p.friend ? ' fr' : '') + '">' + (p.id ? '<a href="#" data-user="' + esc(p.id) + '">' + (p.friend ? '\uE02E ' : '') + esc(p.name) + '</a>' : '<span>' + (p.friend ? '\uE02E ' : '') + esc(p.name) + '</span>')
                + '<small>' + dur(p.seconds) + (p.visits > 1 ? ' · ' + p.visits + '×' : '') + '</small></div>').join('') + '</div></details>';
    }
    function openInstance(loc) {
        openModal('<div class="vx-loading">Lade Instanz …</div>'); modal.dataset.kind = 'instance';
        api('instance', { location: loc }).then(d => {
            const i = d.instance, l = i.loc;
            remember('instance', i.location, (l.access || 'Instanz') + ' #' + (l.name || ''));
            const pct = i.capacity ? Math.min(100, Math.round(i.users / i.capacity * 100)) : 0;
            $('#userBody').classList.remove('u-prof'); $('#userBody').innerHTML = '<h2>Instanz #' + esc(l.name || '') + '</h2><div class="vx-u-sub">' + esc(l.access) + ' · ' + esc(l.region) + (i.name ? ' · ' + esc(i.name) : '') + ' · <a href="#" data-world="' + esc(l.world) + '">Welt ansehen</a></div>'
                + '<div class="vx-kpis sm"><div><b>' + i.users + ' / ' + (i.capacity || '?') + '</b><span>Personen</span></div><div><b>' + i.pc + '</b><span>\uE05A PC</span></div><div><b>' + i.quest + '</b><span>\uE05B Quest</span></div>'
                + (i.ios ? '<div><b>' + i.ios + '</b><span>\uE05B iOS</span></div>' : '') + (i.queue ? '<div><b>' + i.queue + '</b><span>in der Warteschlange</span></div>' : '') + '</div>'
                + '<div class="vx-cap"><div style="width:' + pct + '%"></div></div>' + (i.full ? '<p class="vx-error">Die Instanz ist voll.</p>' : '') + (i.closed ? '<p class="vx-error">Die Instanz wurde geschlossen.</p>' : '')
                + (i.friends.length ? '<h4>Deine Freunde hier</h4><div class="vx-members">' + i.friends.map(f => '<div class="vx-member">' + img(f.image, 'vx-av sm', f.name) + '<a href="#" data-user="' + esc(f.id) + '">' + esc(f.name) + '</a></div>').join('') + '</div>' : '')
                + seenList(i.seen)
                + '<div class="vx-u-actions">' + (joinable(l) ? '<a class="btn btn-sm btn-gold" href="' + esc(launch(i.location)) + '">▶ Beitreten (Spiel)</a><button type="button" class="btn btn-sm" data-self="' + esc(i.location) + '">\uE008 Selbst-Einladung</button>' : '')
                + ((i.full || (i.capacity && i.users >= i.capacity)) && !i.closed && joinable(l) && state.me.location !== i.location ? '<button type="button" class="btn btn-sm" data-iq="' + esc(i.location) + '">\uE02B In Warteschlange</button>' : '')
                + '<button type="button" class="btn btn-sm" data-copy="' + esc(i.location) + '">⧉ Instanz-ID</button><button type="button" class="btn btn-sm" data-link="' + esc(i.location) + '">\uE013 Einladungslink</button>'
                + '<button type="button" class="btn btn-sm" data-bm="' + esc(i.location) + '" data-name="' + esc((i.name || l.access) + ' #' + (l.name || '')) + '">\uE015 Merken</button>'
                + (state.me.location === i.location ? '<button type="button" class="btn btn-sm" data-party="' + esc(i.location) + '">\uE03A Freunde einladen</button>' : '')
                + (window.VRCX.discord ? '<button type="button" class="btn btn-sm" data-share="' + esc(i.location) + '">\uE030 In Discord teilen</button>' : '') + '</div>';
            if (window.NexusInstX) window.NexusInstX.instance(i);   // 9.9.4: Freunde hier, Platz für dich, Hype Train, Ankündigung, Moderation
        }).catch(fail($('#userBody')));
    }
    document.addEventListener('click', e => {
        const s = e.target.closest('[data-self]');
        if (s) { e.preventDefault(); api('invite_self', { location: s.dataset.self }).then(r => toast(r.msg)).catch(x => toast(x.message, true)); }
    });

    // ---------- Avatare ----------
    let avatarList = [], avatarKind = 'mine', avatarGroups = {};
    const PF_ORDER = { 'PC': 0, 'Quest / Android': 1, 'iOS': 2 };
    function loadAvatars(kind) {
        loaded.avatars = true;
        avatarKind = kind;
        api('avgal_get').then(d => { avUser = d.entries || {}; avUserLoaded = true; if (avatarList.length) renderAvatars(); }).catch(() => {});
        $$('#avatarKinds .chip').forEach(c => c.classList.toggle('on', c.dataset.kind === kind));
        $('#avatarSort').querySelector('[value=group]').disabled = kind !== 'favorites';
        if (kind === 'favorites' && !store.get('avSortSet', false)) $('#avatarSort').value = 'group';
        if (kind !== 'favorites' && $('#avatarSort').value === 'group') $('#avatarSort').value = 'updated';
        const box = $('#avatarsBox');
        $('#avDbForm').hidden = kind !== 'search';
        if (kind === 'search') {
            avatarList = [];
            if (['group', 'updated'].includes($('#avatarSort').value)) $('#avatarSort').value = 'vrchat';
            if (!avProviders) api('avatar_providers').then(d => { avProviders = d.providers; avCanEdit = d.can_edit; fillProviders(); }).catch(x => toast(x.message, true));
            box.innerHTML = '<div class="vx-empty">\uE004 Durchsucht öffentliche Avatare über eine Avatar-Datenbank (z. B. avtrdb). Gefundene Avatare kannst du direkt anziehen oder favorisieren.</div>';
            $('#avatarCount').textContent = '';
            $('#avDbForm [name=q]').focus();
            return;
        }
        loading(box, 'Lade Avatare …');
        api('avatars', { kind }).then(d => { avatarList = d.avatars.map((a, i) => Object.assign(a, { _i: i })); avatarGroups = d.fav_groups || {}; renderAvatars(); }).catch(fail(box));
    }
    let avProviders = null, avCanEdit = false;
    function fillProviders() {
        const NAMES = { 'api.avtrdb.com': 'avtrDB', 'paw-api.amelia.fun': 'PAW – Puppy\'s Avatar World', 'vrcavatarsearch.nekosunevr.co.uk': 'NSVR – NekoSune Community', 'vrcx.vrcdb.com': 'VRCDB', 'vrcx.avtr.zip': 'avtr.zip', 'avtr.icu': 'CuteDB', 'avatarwbvrcxsearch.worldbalancer.com': 'VRCWB – World Balancer', 'avtr.fumikoecho.net': 'KitsuneDB', 'aviseek.vrchatlegends.com': 'AviSeek' };
        $('#avDbProv').innerHTML = avProviders.map((u, i) => { let h = u; try { h = new URL(u).hostname; } catch (e) { /* egal */ } return '<option value="' + i + '">' + esc(NAMES[h] || h) + '</option>'; }).join('');
        $('#avDbEdit').hidden = !avCanEdit;
    }
    $('#avDbForm').addEventListener('submit', e => {
        e.preventDefault();
        const f = e.target, box = $('#avatarsBox');
        loading(box, 'Suche bei ' + ($('#avDbProv').selectedOptions[0] || {}).textContent + ' …');
        // Zuerst direkt aus dem Browser (deine eigene Verbindung – manche Datenbanken sperren Webhosting-Server), sonst über den Server
        avDbBrowser(avProviders[f.provider.value], f.q.value).catch(be => api('avatar_db', { q: f.q.value, provider: f.provider.value })
            .catch(se => { throw new Error('Direkt aus dem Browser: ' + (be.message === 'Failed to fetch' ? 'blockiert oder nicht erreichbar' : be.message) + ' · Über den Server: ' + se.message + ' – die Datenbank lässt deinen Webserver offenbar nicht zu; probier es später noch einmal oder trage über \uE03B einen anderen Provider ein.'); })).then(d => {
            avatarList = d.avatars.map((a, i) => Object.assign(a, { _i: i }));
            if (!avatarList.length) { box.innerHTML = '<div class="vx-empty">Nichts gefunden – anderen Suchbegriff versuchen.</div>'; $('#avatarCount').textContent = '0 Treffer'; return; }
            renderAvatars();
            if (/aviseek\.vrchatlegends\.com/i.test(avProviders[f.provider.value] || '')) $('#avatarCount').insertAdjacentHTML('beforeend', ' · Daten von <a href="https://aviseek.vrchatlegends.com" target="_blank" rel="noopener">AviSeek</a>');
        }).catch(fail(box));
    });
    function avDbBrowser(provider, q) {
        q = String(q || '').trim();
        if (!provider || !/^https:\/\//.test(provider) || q.length < 2) return Promise.reject(new Error('ungültig'));
        const m = q.match(/(usr_[0-9a-f-]{36})/i), m2 = q.match(/(avtr_[0-9a-f-]{36})/i);
        const params = new URLSearchParams(m ? { authorId: m[1], n: 500 } : m2 ? { search: m2[1], n: 50 } : { search: q.slice(0, 100), n: 500 });
        // 3.5.1 AviSeek hat eine eigene JSON-API (keine VRCX-Form)
        const avi = /^https:\/\/aviseek\.vrchatlegends\.com(\/|$)/i.test(provider), ab = provider.replace(/\/+$/, '');
        const url = !avi ? provider + '?' + params : m ? ab + '/avatars/creators/' + m[1].toLowerCase() + '?limit=60' : m2 ? ab + '/avatars/' + m2[1].toLowerCase() : ab + '/avatars/search?' + new URLSearchParams({ q: q.slice(0, 100), sort: 'relevance', limit: '60' });
        const PL = { pc: 'PC', quest: 'Quest / Android', ios: 'iOS' };
        const aviList = d => (d && Array.isArray(d.avatars) ? d.avatars : d && d.avatar ? [d.avatar] : []).map(a => ({ id: a.id, name: a.name, authorName: a.authorName, authorId: a.authorId, imageUrl: a.imageUrl, description: a.description, updated_at: a.updatedAt || '', created_at: a.addedAt || '',
            _platforms: [].concat(a.platforms || []).map(x => PL[x]).filter(Boolean), _perf: Object.fromEntries([['PC', (a.performance || {}).pc], ['Quest', (a.performance || {}).quest], ['iOS', (a.performance || {}).ios]].filter(x => x[1])) }));
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 20000);
        return fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal, headers: { Accept: 'application/json' } }).then(r => {
            clearTimeout(timer);
            if (r.status === 404) return [];
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }).then(data => {
            if (avi) data = aviList(data);
            if (!Array.isArray(data)) throw new Error('kein Ergebnis');
            const https = u => typeof u === 'string' && /^https:\/\//.test(u) ? u : '';
            const cur = state && state.me ? state.me.avatar : '';
            const rated = r => r && r !== 'None';
            return { avatars: data.slice(0, 500).filter(a => a && /^avtr_[0-9a-f-]{36}$/i.test(a.id || '')).map(a => {
                const p = a.performance || {};
                return { id: a.id, name: String(a.name || '').slice(0, 120), author: String(a.authorName || '').slice(0, 64), author_id: /^usr_[0-9a-f-]{36}$/i.test(a.authorId || '') ? a.authorId : '',
                         thumb: https(a.thumbnailImageUrl) || https(a.imageUrl), desc: String(a.description || '').slice(0, 300), status: String(a.releaseStatus || ''), updated: String(a.updated_at || ''), created: String(a.created_at || ''),
                         platforms: a._platforms || [rated(p.pc_rating) && 'PC', rated(p.android_rating) && 'Quest / Android', rated(p.ios_rating) && 'iOS'].filter(Boolean),
                         perf: a._perf || Object.fromEntries([['PC', p.pc_rating], ['Quest', p.android_rating], ['iOS', p.ios_rating]].filter(x => x[1])), current: a.id === cur };
            }) };
        });
    }
    $('#avDbEdit').addEventListener('click', async () => {
        const list = (await UI.ask('Avatar-Datenbanken (VRCX-kompatibel), eine https-Adresse pro Zeile bzw. mit Leerzeichen getrennt:', { value: avProviders.join(' ') }));
        if (list === null) return;
        api('avatar_providers', { save: 1, list }).then(d => { avProviders = d.providers; fillProviders(); toast('Provider gespeichert.'); }).catch(x => toast(x.message, true));
    });
    // ---- 9.3 Galerie: eigene Tags/Notizen (nur lokal) und Leistungs-Check (nur Daten, die die VRChat-API liefert) ----
    let avUser = {}, avTagSel = new Set(), avGal = !!store.get('avGal', false);
    const RATE_DE = { Excellent: 'Ausgezeichnet', Good: 'Gut', Medium: 'Mittel', Poor: 'Schlecht', VeryPoor: 'Sehr schlecht' };
    const RATE_TXT = {
        Excellent: 'Sehr leichter Avatar. Läuft auch in vollen Instanzen und auf schwacher Hardware flüssig.',
        Good: 'Unproblematisch. Belastet die Bildrate nur wenig, auch wenn mehrere solcher Avatare im Raum sind.',
        Medium: 'Okay für normale Instanzen. In großen, vollen Welten kann er die Bildrate spürbar drücken.',
        Poor: 'Schwer. Viele Besucher blenden Avatare mit dieser Bewertung über ihren eigenen Leistungsfilter aus – dann sehen sie nur einen Ersatz.',
        VeryPoor: 'Sehr schwer. Wird häufig ausgeblendet und kann schwächere Rechner oder Quest-Brillen stark ausbremsen.',
    };
    const RATES = Object.keys(RATE_DE), PF_KEYS = ['PC', 'Quest', 'iOS'];
    const rateKey = r => { r = String(r || '').replace(/\s+/g, ''); return RATE_DE[r] ? r : ''; };
    const avUserOf = a => avUser[a.id] || { tags: [], note: '' };
    const avPerfOf = a => { const o = {}; Object.entries(a.perf || {}).forEach(([k, v]) => { const r = rateKey(v); if (r) o[/^quest/i.test(k) ? 'Quest' : k] = r; }); return o; };
    const ratePill = (pf, r) => '<span class="avp avp-' + r.toLowerCase() + '" title="' + esc(RATE_TXT[r]) + '"><em>' + esc(pf) + '</em><span>' + esc(RATE_DE[r]) + '</span></span>';
    const tagCls = t => 'avt-' + ([...t].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7) % 3);
    const tagChip = t => '<span class="avt ' + tagCls(t) + '">' + esc(t) + '</span>';
    const avText = a => { const u = avUserOf(a); return (a.name + ' ' + a.author + ' ' + a.desc + ' ' + u.tags.join(' ') + ' ' + u.note).toLowerCase(); };
    const avMatch = (a, q, pf) => (!q || avText(a).includes(q)) && (!pf || (pf === 'cross' ? a.platforms.length > 1 : a.platforms.includes(pf)))
        && [...avTagSel].every(t => avUserOf(a).tags.includes(t));
    const perfRank = a => { const p = avPerfOf(a), v = PF_KEYS.map(k => RATES.indexOf(p[k])).filter(i => i >= 0); return v.length ? Math.min(...v) * 10 + Math.max(...v) / 10 : 99; };
    function renderTagBar() {
        const bar = $('#avTagBar'), cnt = {};
        avatarList.forEach(a => avUserOf(a).tags.forEach(t => { cnt[t] = (cnt[t] || 0) + 1; }));
        avTagSel.forEach(t => { if (!cnt[t]) avTagSel.delete(t); });
        const tags = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b, 'de'));
        bar.hidden = !tags.length;
        bar.innerHTML = tags.length ? '<span class="vx-small">Tags</span>' + tags.map(t => '<button type="button" class="avt ' + tagCls(t) + (avTagSel.has(t) ? ' on' : '') + '" data-avtag="' + esc(t) + '" aria-pressed="' + avTagSel.has(t) + '">' + esc(t) + ' <small>' + cnt[t] + '</small></button>').join('')
            + (avTagSel.size ? '<button type="button" class="btn btn-sm" data-avtag-clear="1">✕ Filter löschen</button>' : '') : '';
    }
    function renderPerf() {
        const box = $('#avPerf');
        const rated = avatarList.map(a => [a, avPerfOf(a)]);
        const any = rated.some(([, p]) => Object.keys(p).length);
        box.hidden = !avatarList.length || avatarKind === 'search' && !any;
        if (box.hidden) return;
        const rows = ['PC', 'Quest'].map(pf => {
            const c = {}; let n = 0;
            rated.forEach(([, p]) => { if (p[pf]) { c[p[pf]] = (c[p[pf]] || 0) + 1; n++; } });
            return '<tr><th scope="row">' + (pf === 'PC' ? '\uE05A PC' : '\uE05B Quest') + '</th>' + RATES.map(r => '<td class="' + (c[r] ? 'has avc-' + r.toLowerCase() : '') + '">' + (c[r] || 0) + '</td>').join('') + '<td>' + n + '</td></tr>';
        }).join('');
        const warn = [];
        const cnt = (pf, ...rs) => rated.filter(([, p]) => rs.includes(p[pf])).length;
        const worst = (pf, ...rs) => rated.filter(([, p]) => rs.includes(p[pf])).slice(0, 4).map(([a]) => '<a href="#" data-avatar-open="' + esc(a.id) + '">' + esc(a.name) + '</a>').join(', ');
        const q1 = cnt('Quest', 'VeryPoor'), q2 = cnt('Quest', 'Poor'), p1 = cnt('PC', 'VeryPoor'), p2 = cnt('PC', 'Poor');
        if (q1) warn.push('<li class="bad"><b>' + q1 + '</b> <span>Avatare sind für Quest „Sehr schlecht“ bewertet – sie werden dort oft gar nicht angezeigt.</span> <small>' + worst('Quest', 'VeryPoor') + '</small></li>');
        if (q2) warn.push('<li class="warn"><b>' + q2 + '</b> <span>Avatare sind für Quest „Schlecht“ bewertet – viele Besucher blenden sie aus.</span> <small>' + worst('Quest', 'Poor') + '</small></li>');
        if (p1) warn.push('<li class="bad"><b>' + p1 + '</b> <span>Avatare sind für PC „Sehr schlecht“ bewertet – in vollen Instanzen wirst du oft ausgeblendet.</span> <small>' + worst('PC', 'VeryPoor') + '</small></li>');
        if (p2) warn.push('<li class="warn"><b>' + p2 + '</b> <span>Avatare sind für PC „Schlecht“ bewertet.</span> <small>' + worst('PC', 'Poor') + '</small></li>');
        const noQ = rated.filter(([a, p]) => a.platforms.includes('PC') && a.platforms.length === 1 && !p.Quest).length;
        if (noQ) warn.push('<li class="info"><b>' + noQ + '</b> <span>Avatare gibt es nur für PC – Quest-Besucher sehen dich dort nur als Ersatz-Avatar.</span></li>');
        const cur = rated.find(([a]) => a.current);
        if (cur && ['Poor', 'VeryPoor'].some(r => Object.values(cur[1]).includes(r))) warn.push('<li class="warn"><span>Dein aktueller Avatar</span> <b class="avname">' + esc(cur[0].name) + '</b> <span>hat eine schlechte Bewertung – wähle für volle Instanzen einen leichteren.</span></li>');
        box.innerHTML = '<h3 id="avPerfH">\uE065 Leistungs-Check</h3><p class="vx-small">Bewertung, die VRChat jedem Avatar je Plattform gibt – gezählt über die angezeigte Liste.</p>'
            + '<div class="avperf-tw"><table class="avperf-t"><thead><tr><th scope="col">Plattform</th>' + RATES.map(r => '<th scope="col">' + esc(RATE_DE[r]) + '</th>').join('') + '<th scope="col">bewertet</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
            + (warn.length ? '<ul class="avperf-w">' + warn.join('') + '</ul>' : '<p class="vx-small avperf-ok">✓ Keine auffälligen Bewertungen in dieser Liste.</p>')
            + '<details class="avperf-d"><summary>Was bedeuten die Stufen?</summary><dl>' + RATES.map(r => '<dt>' + ratePill('', r).replace('<em></em>', '') + '</dt><dd>' + esc(RATE_TXT[r]) + '</dd>').join('')
            + '</dl><p class="vx-small">„Nicht bewertet“ heißt: VRChat hat für diese Plattform keine Stufe geliefert (oft gibt es dort keine Version). Die Stufe errechnet VRChat aus dem Aufbau des Avatars; die einzelnen Zahlen dahinter (z. B. Dreiecke, Materialien) liefert die VRChat-API nicht – sie siehst du nur in Unity oder im Spiel.</p></details>';
    }
    /** Leistungs-Bewertung im Avatar-Fenster: je Plattform Stufe + Erklärung + was die API sonst noch liefert */
    function avPerfDetail(a) {
        const p = avPerfOf(a), d = a.perf_detail || {};
        const rows = PF_KEYS.filter(k => p[k] || d[k]).map(k => '<tr><th scope="row">' + (k === 'PC' ? '\uE05A PC' : k === 'Quest' ? '\uE05B Quest' : '\uE05B iOS') + '</th><td>' + (p[k] ? ratePill('', p[k]).replace('<em></em>', '') : '<span class="vx-small">Nicht bewertet</span>') + '</td><td class="vx-small">'
            + (p[k] ? esc(RATE_TXT[p[k]]) : '') + (d[k] && d[k].unity ? '<br>Unity ' + esc(d[k].unity) + (d[k].updated ? ' · ' + esc(isoDate(d[k].updated)) : '') : '') + '</td></tr>').join('');
        if (!rows) return '<h4>Leistung</h4><p class="vx-small">VRChat liefert für diesen Avatar keine Bewertung (oft bei fremden oder privaten Avataren).</p>';
        const bad = PF_KEYS.filter(k => ['Poor', 'VeryPoor'].includes(p[k]));
        return '<h4>\uE065 Leistungs-Check</h4><table class="avperf-t avperf-1"><tbody>' + rows + '</tbody></table>'
            + (bad.length ? '<p class="avperf-w-1">\uE01E Schlechte Bewertung – viele Besucher blenden solche Avatare aus.</p>' : '')
            + '<p class="vx-small">Mehr als die Stufe liefert die VRChat-API nicht (keine Dreiecks- oder Materialzahlen).</p>';
    }
    let avUserLoaded = false;
    const avUserLoad = () => avUserLoaded ? Promise.resolve() : api('avgal_get').then(d => { avUser = d.entries || {}; avUserLoaded = true; });
    function avEditor(id, name, adult) {
        avUserLoad().catch(() => {}).then(() => avEditorOpen(id, name, adult));
    }
    function avEditorOpen(id, name, adult) {
        const a = avatarList.find(x => x.id === id) || { id, name: name || id, adult: !!adult };
        const u = avUserOf(a);
        openModal('<h2>\uE050 Tags &amp; Notiz</h2><div class="vx-u-sub">' + esc(a.name) + '</div>'
            + '<form class="avedit" id="avEditForm"><label>Tags <small>mit Komma trennen, höchstens 12</small><input name="tags" maxlength="400" value="' + esc(u.tags.join(', ')) + '" list="avTagList" autocomplete="off"></label>'
            + '<datalist id="avTagList">' + [...new Set(Object.values(avUser).flatMap(x => x.tags))].map(t => '<option value="' + esc(t) + '">').join('') + '</datalist>'
            + '<label>Private Notiz <small>bleibt nur auf diesem Gerät</small><textarea name="note" rows="5" maxlength="2000">' + esc(u.note) + '</textarea></label>'
            + '<div class="vx-u-actions"><button class="btn btn-gold">Speichern</button><button type="button" class="btn btn-sm" id="avEditCancel">Abbrechen</button></div></form>');
        $('#avEditCancel').onclick = closeModal;
        $('#avEditForm').addEventListener('submit', e => {
            e.preventDefault();
            const f = e.target, b = f.querySelector('.btn-gold'); b.disabled = true;
            api('avgal_set', { id, tags: f.tags.value, note: f.note.value, adult: a.adult ? 1 : '' }).then(r => {
                if (r.tags.length || r.note) avUser[id] = { tags: r.tags, note: r.note }; else delete avUser[id];
                toast(r.msg); closeModal(); renderAvatars();
            }).catch(x => { toast(x.message, true); b.disabled = false; });
        });
    }
    const groupName = k => avatarGroups[k] || (k ? 'Gruppe ' + k.replace(/\D/g, '') : 'Ohne Gruppe');
    function avatarCard(a) {
        const groups = Object.keys(avatarGroups).length ? Object.keys(avatarGroups) : ['avatars1', 'avatars2', 'avatars3', 'avatars4'];
        const u = avUserOf(a), pf = avPerfOf(a), pfs = PF_KEYS.filter(k => pf[k]);
        const imgSrc = avGal ? (a.image || a.thumb) : a.thumb;
        return '<div class="vx-card' + (a.current ? ' current' : '') + (avGal ? ' avgal-card' : '') + '" data-avatar-open="' + esc(a.id) + '" role="button" tabindex="0">' + img(imgSrc, 'vx-card-img', a.name) + '<span class="vx-card-body"><b>' + esc(a.name) + (a.current ? ' <span class="vx-pill rep">trägst du</span>' : '') + '</b>'
            + '<small>' + esc(a.author ? 'von ' + a.author : '') + (a.status ? ' · ' + esc(a.status) : '') + (a.updated ? ' · ' + esc(isoDate(a.updated)) : '') + '</small><span class="vx-card-meta">' + a.platforms.map(p => '<span>' + esc(p) + '</span>').join('') + '</span>'
            + (pfs.length ? '<span class="vx-card-meta avp-row">' + pfs.map(k => ratePill(k, pf[k])).join('') + '</span>' : '')
            + (u.tags.length ? '<span class="vx-card-meta avt-row">' + u.tags.map(tagChip).join('') + '</span>' : '')
            + (u.note ? '<span class="avnote" title="' + esc(u.note) + '">\uE002 ' + esc(u.note) + '</span>' : '')
            + '<span class="vx-card-acts">' + (a.current ? '' : '<button type="button" class="btn btn-sm btn-gold" data-avatar="' + esc(a.id) + '">Anziehen</button>')
            + '<button type="button" class="btn btn-sm" data-avedit="' + esc(a.id) + '" title="Eigene Tags und private Notiz bearbeiten" aria-label="Tags und Notiz bearbeiten">\uE050</button>'
            + (avatarKind === 'search' ? '<button type="button" class="btn btn-sm" data-avfav="' + esc(a.id) + '" title="Zu den VRChat-Favoriten">\uE02E</button>' + (a.author_id ? '<button type="button" class="btn btn-sm" data-avauthor="' + esc(a.author_id) + '" title="Weitere Avatare dieses Autors suchen">\uE039</button>' : '') : '')
            + (avatarKind === 'favorites' ? '<select class="vx-avgrp" data-avmove="' + esc(a.id) + '" data-favid="' + esc(a.fav_id || '') + '" title="In Favoritengruppe verschieben">' + groups.map(g => '<option value="' + esc(g) + '"' + (g === a.fav_group ? ' selected' : '') + '>' + esc(groupName(g)) + '</option>').join('') + '</select>' : '')
            + '</span></span></div>';
    }
    function renderAvatars() {
        const q = $('#avatarSearch').value.trim().toLowerCase(), sort = $('#avatarSort').value, pf = $('#avatarPf').value;
        let list = avatarList.filter(a => avMatch(a, q, pf));
        const by = {
            updated: (a, b) => String(b.updated).localeCompare(String(a.updated)), name: (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }),
            author: (a, b) => a.author.localeCompare(b.author, 'de') || a.name.localeCompare(b.name, 'de'), created: (a, b) => String(b.created).localeCompare(String(a.created)),
            platform: (a, b) => (b.platforms.length - a.platforms.length) || ((PF_ORDER[a.platforms[0]] ?? 9) - (PF_ORDER[b.platforms[0]] ?? 9)) || a.name.localeCompare(b.name, 'de'),
            perf: (a, b) => perfRank(a) - perfRank(b) || a.name.localeCompare(b.name, 'de'),
            vrchat: (a, b) => a._i - b._i, group: (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }),
        };
        list.sort(by[sort] || by.updated);
        renderTagBar(); renderPerf();
        $('#avGalToggle').setAttribute('aria-pressed', String(avGal));
        const gc = 'vx-cards' + (avGal ? ' avgal' : '');
        if (!list.length) { $('#avatarsBox').innerHTML = '<div class="vx-empty">Keine Avatare.</div>'; $('#avatarCount').textContent = '0 von ' + avatarList.length; return; }
        if (sort === 'group' && avatarKind === 'favorites') {
            const g = {};
            list.forEach(a => { (g[a.fav_group] = g[a.fav_group] || []).push(a); });
            $('#avatarsBox').innerHTML = Object.keys(g).sort().map(k => '<div class="vx-avsec"><h3>\uE02E ' + esc(groupName(k)) + ' <small>' + g[k].length + '</small></h3><div class="' + gc + '">' + g[k].map(avatarCard).join('') + '</div></div>').join('');
        } else $('#avatarsBox').innerHTML = '<div class="' + gc + '">' + list.map(avatarCard).join('') + '</div>';
        $('#avatarCount').textContent = list.length + ' von ' + avatarList.length;
    }
    $('#avatarKinds').addEventListener('click', e => { const c = e.target.closest('[data-kind]'); if (c) loadAvatars(c.dataset.kind); });
    $('#avatarSearch').addEventListener('input', renderAvatars);
    $('#avatarSort').value = store.get('avSort', 'updated');
    $('#avatarSort').addEventListener('change', e => { store.set('avSort', e.target.value); store.set('avSortSet', true); renderAvatars(); });
    $('#avatarPf').addEventListener('change', renderAvatars);
    $('#avGalToggle').addEventListener('click', () => { avGal = !avGal; store.set('avGal', avGal); renderAvatars(); });
    $('#avTagBar').addEventListener('click', e => {
        const t = e.target.closest('[data-avtag]');
        if (t) { const k = t.dataset.avtag; if (avTagSel.has(k)) avTagSel.delete(k); else avTagSel.add(k); renderAvatars(); return; }
        if (e.target.closest('[data-avtag-clear]')) { avTagSel.clear(); renderAvatars(); }
    });
    $('#avPerf').addEventListener('click', e => { const l = e.target.closest('a[data-avatar-open]'); if (l) { e.preventDefault(); openAvatar(l.dataset.avatarOpen); } });
    $('#avatarsBox').addEventListener('change', e => {
        const s = e.target.closest('[data-avmove]');
        if (!s) return;
        api('avatar_fav', { id: s.dataset.avmove, move: 1, group: s.value, fav_id: s.dataset.favid }).then(r => { toast(r.msg); const a = avatarList.find(x => x.id === s.dataset.avmove); if (a) a.fav_group = s.value; renderAvatars(); }).catch(x => toast(x.message, true));
    });
    $('#avatarRandom').addEventListener('click', () => {
        const q = $('#avatarSearch').value.trim().toLowerCase(), pf = $('#avatarPf').value;
        const pool = avatarList.filter(a => !a.current && avMatch(a, q, pf));
        if (!pool.length) { toast('Keine passenden Avatare zum Auswürfeln.', true); return; }
        const a = pool[Math.floor(Math.random() * pool.length)];
        const card = $('[data-avatar-open="' + CSS.escape(a.id) + '"]');
        if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); card.classList.add('vx-pick'); setTimeout(() => card.classList.remove('vx-pick'), 2500); }
        setTimeout(async () => {
            if (!(await UI.confirmAsk('\uE06F Zufalls-Avatar: „' + a.name + '“' + (a.author ? ' von ' + a.author : '') + ' anziehen?'))) return;
            api('avatar_select', { id: a.id }).then(d => { toast(d.msg); avatarList.forEach(x => { x.current = x.id === a.id; }); renderAvatars(); load(false); }).catch(x => toast(x.message, true));
        }, 450);
    });
    $('#avatarsBox').addEventListener('click', e => {
        const ed = e.target.closest('[data-avedit]');
        if (ed) { e.stopImmediatePropagation(); avEditor(ed.dataset.avedit); return; }
        const fv = e.target.closest('[data-avfav]');
        if (fv) { e.stopImmediatePropagation(); fv.disabled = true; api('avatar_fav', { id: fv.dataset.avfav, on: 1 }).then(r => { toast(r.msg); fv.textContent = '★'; }).catch(x => { toast(x.message, true); fv.disabled = false; }); return; }
        const au = e.target.closest('[data-avauthor]');
        if (au) { e.stopImmediatePropagation(); $('#avDbForm [name=q]').value = au.dataset.avauthor; $('#avDbForm').requestSubmit(); return; }
        const b = e.target.closest('[data-avatar]');
        if (!b) return;
        b.disabled = true;
        api('avatar_select', { id: b.dataset.avatar }).then(d => { toast(d.msg); avatarList.forEach(a => { a.current = a.id === b.dataset.avatar; }); renderAvatars(); load(false); })
            .catch(x => { toast(x.message, true); b.disabled = false; });
    });

    // ---------- Verlauf ----------
    const FEED = { online: ['\uE100', 'ist ins Spiel gekommen'], offline: ['\uE104', 'ist offline gegangen'], active: ['\uE05A', 'ist auf Website / App aktiv'], gps: ['\uE03D', 'ist gewechselt nach'],
                   status: ['\uE03F', 'hat den Status geändert'], avatar: ['\uE06E', 'hat den Avatar gewechselt'], name: ['\uE050', 'hat sich umbenannt'], bio: ['\uE044', 'hat die Bio geändert'],
                   friend_add: ['\uE03A', 'ist jetzt dein Freund'], friend_remove: ['\uE02F', 'ist nicht mehr in deiner Freundesliste'], trust: ['\uE029', 'hat eine neue Vertrauensstufe'], self: ['\uE04E', 'warst du in'] };
    const locTxt = l => !l ? '' : l.kind === 'world' ? '<a href="#" data-world="' + esc(l.world) + '"><b>' + esc(l.world_name || 'Welt') + '</b></a> <small>' + esc(l.access) + ' · ' + esc(l.region) + '</small>' : esc(l.label || '');
    function feedRow(it) {
        const [ic, txt] = FEED[it.type] || ['•', it.type];
        let extra = '';
        if (it.type === 'gps' || (it.type === 'online' && it.new_loc)) extra = locTxt(it.new_loc);
        if (it.type === 'offline' && it.old_loc) extra = '<small>zuletzt in ' + locTxt(it.old_loc) + '</small>';
        if (it.type === 'status') { const [os, od] = it.old.split('|'), [ns, nd] = it.new.split('|'); extra = statusDot(os) + esc(od || (ST[os] || {}).label || os) + ' → ' + statusDot(ns) + esc(nd || (ST[ns] || {}).label || ns); }
        if (it.type === 'name' || it.type === 'trust') extra = esc(it.old) + ' → <b>' + esc(it.new) + '</b>';
        if (it.type === 'avatar') extra = img(it.new, 'vx-feed-av', 'neuer Avatar');
        if (it.type === 'bio') extra = '<small>' + esc(it.new.slice(0, 120)) + (it.new.length > 120 ? ' …' : '') + '</small>';
        if (it.type === 'self') extra = it.new_loc ? locTxt(it.new_loc) : esc(it.new === 'offline' ? 'offline' : it.new);
        const who = it.type === 'self' ? '<b>Du</b>' : '<a href="#" data-user="' + esc(it.vrc_id) + '">' + esc(it.name) + '</a>';
        return '<div class="vx-feed-row t-' + esc(it.type) + '"><time title="' + esc(new Date(it.ts * 1000).toLocaleString(nxLoc())) + '">' + esc(clock(it.ts)) + '</time><span class="vx-feed-ic">' + ic + '</span>'
            + '<span class="vx-feed-txt">' + who + ' ' + txt + (extra ? ' <span class="vx-feed-x">' + extra + '</span>' : '') + '</span></div>';
    }
    let feedTimer = null;
    function loadFeed(reset) {
        const params = { q: $('#feedSearch').value, type: $('#feedType').value, favorites: $('#feedFav').checked ? 1 : '' };
        if (!reset && feedItems.length) params.before = feedItems[feedItems.length - 1].id;
        api('feed', params).then(d => {
            feedItems = reset ? d.items : feedItems.concat(d.items);
            let last = '', html = '';
            feedItems.forEach(it => {
                const day = new Date(it.ts * 1000).toLocaleDateString(nxLoc(), { weekday: 'long', day: '2-digit', month: 'long' });
                if (day !== last) { html += '<div class="vx-day">' + esc(day) + '</div>'; last = day; }
                html += feedRow(it);
            });
            $('#feedBox').innerHTML = feedItems.length ? html : '<div class="vx-empty">Noch keine Ereignisse. Der Verlauf füllt sich, solange diese Seite offen ist und abgleicht.</div>';
            $('#feedMore').hidden = d.items.length < 100;
        }).catch(x => showErr($('#globalErr'), x.message));
    }
    $('#feedSearch').addEventListener('input', () => { clearTimeout(feedTimer); feedTimer = setTimeout(() => loadFeed(true), 300); });
    $('#feedType').addEventListener('change', () => loadFeed(true));
    $('#feedFav').addEventListener('change', () => loadFeed(true));
    $('#feedMore').addEventListener('click', () => loadFeed(false));

    // ---------- Statistik ----------
    function bars(list, val, label, color) {
        const max = Math.max(1, ...list.map(val));
        return '<div class="vx-bars">' + list.map(x => '<div class="vx-barrow"><span class="vx-bl">' + label(x) + '</span><span class="vx-bb"><i style="width:' + (val(x) / max * 100).toFixed(1) + '%;' + (color ? 'background:' + color(x) : '') + '"></i></span><span class="vx-bv">' + esc(x._v || val(x)) + '</span></div>').join('') + '</div>';
    }
    function lineChart(h) {
        if (h.length < 2) return '<div class="vx-empty">Noch zu wenige Daten – die Kurve entsteht mit jedem Abgleich.</div>';
        const W = 700, H = 160, max = Math.max(1, ...h.map(x => Math.max(x.online, x.active)));
        const t0 = h[0].ts, t1 = h[h.length - 1].ts || t0 + 1;
        const X = ts => ((ts - t0) / Math.max(1, t1 - t0) * (W - 40) + 30).toFixed(1), Y = v => (H - 20 - v / max * (H - 30)).toFixed(1);
        const line = k => h.map(x => X(x.ts) + ',' + Y(x[k])).join(' ');
        let grid = '';
        for (let i = 0; i <= 4; i++) { const v = Math.round(max * i / 4); grid += '<line x1="30" x2="' + (W - 10) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="g"/><text x="24" y="' + (+Y(v) + 3) + '" text-anchor="end">' + v + '</text>'; }
        let days = '';
        for (let t = Math.ceil(t0 / 86400) * 86400; t < t1; t += 86400) days += '<line x1="' + X(t) + '" x2="' + X(t) + '" y1="10" y2="' + (H - 20) + '" class="g"/><text x="' + X(t) + '" y="' + (H - 6) + '" text-anchor="middle">' + new Date(t * 1000).toLocaleDateString(nxLoc(), { weekday: 'short' }) + '</text>';
        return '<svg class="vx-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Freunde online, letzte 7 Tage">' + grid + days
            + '<polyline points="' + line('active') + '" class="l2"/><polyline points="' + line('online') + '" class="l1"/></svg>'
            + '<div class="vx-legend"><span><i class="l1"></i> im Spiel</span><span><i class="l2"></i> Website / App</span></div>';
    }
    function heatmap(heat, unit) {
        const max = Math.max(1, ...heat.flat()), days = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
        const tip = v => unit === 'min' ? (v >= 60 ? Math.round(v / 6) / 10 + ' Std.' : v + ' Min.') + ' online (30 Tage)' : v + '× online gekommen';
        let h = '<div class="vx-heat"><span></span>' + Array.from({ length: 24 }, (_, i) => '<span class="hh">' + (i % 3 ? '' : i) + '</span>').join('');
        heat.forEach((row, d) => { h += '<span class="hd">' + days[d] + '</span>' + row.map((v, i) => '<span class="hc" style="--a:' + (v / max).toFixed(2) + '" title="' + days[d] + ' ' + i + ' Uhr: ' + tip(v) + '"></span>').join(''); });
        return h + '</div>';
    }
    function inactivePanel() {
        const lim = Date.now() - 30 * 86400000;
        const list = state.friends.filter(f => f.state === 'offline' && f.last_login && new Date(f.last_login).getTime() < lim)
            .sort((a, b) => new Date(a.last_login) - new Date(b.last_login)).slice(0, 25);
        return '<div class="panel" data-card="lange-offline"><div class="panel-title">\uE068 Lange nicht online <small>(über 30 Tage)</small></div>' + (list.length ? '<div class="vx-members">' + list.map(f => '<div class="vx-member">' + img(f.image, 'vx-av sm', f.name)
            + '<a href="#" data-user="' + esc(f.id) + '">' + esc(f.name) + '</a><small>zuletzt ' + esc(isoDate(f.last_login)) + ' · ' + Math.floor((Date.now() - new Date(f.last_login)) / 86400000) + ' Tage</small></div>').join('') + '</div>'
            : '<div class="vx-empty">Alle deine Freunde waren in den letzten 30 Tagen online. \uE071</div>') + '</div>';
    }
    function loadStats() {
        const box = $('#statsBox');
        if (!loaded.statsData) loading(box, 'Lade Statistik …');
        api('stats').then(s => {
            loaded.statsData = s;
            drawSpark(s.history.slice(-24));
            const t = s.types || {};
            box.innerHTML = '<div class="vx-kpis">'
                + '<div><b>' + (s.state.online || 0) + '</b><span>gerade im Spiel</span></div><div><b>' + s.peak + '</b><span>Spitze (7 Tage, Ø/Std.)</span></div>'
                + '<div><b>' + hm(s.total_play) + '</b><span>Spielzeit Top-Freunde (30 T.)</span></div><div><b>' + num(t.online || 0) + '</b><span>Logins (30 T.)</span></div>'
                + '<div><b>' + num(t.gps || 0) + '</b><span>Weltwechsel (30 T.)</span></div><div><b>' + ((t.friend_add || 0) + ' / ' + (t.friend_remove || 0)) + '</b><span>Freunde + / −</span></div>'
                + '<div><b>' + (s.recording_since ? esc(new Date(s.recording_since * 1000).toLocaleDateString(nxLoc())) : '–') + '</b><span>Aufzeichnung seit</span></div></div>'
                + '<div class="vx-cols">'
                + '<div class="panel sz-xl" data-card="online-7-tage"><div class="panel-title">Freunde online – letzte 7 Tage</div>' + lineChart(s.history) + '</div>'
                + '<div class="panel sz-xl" id="tlPanel" data-card="zeitleiste"><div class="panel-title">\uE054 Zeitleiste – wer war wann online? <span class="chips" id="tlDays"><button type="button" class="chip on" data-day="0">Heute</button><button type="button" class="chip" data-day="1">Gestern</button><button type="button" class="chip" data-day="2">Vorgestern</button></span></div><div id="tlBox"><div class="vx-loading">Lade …</div></div></div>'
                + '<div class="panel" data-card="meiste-spielzeit"><div class="panel-title">\uE063 Meiste Spielzeit (30 Tage)</div>' + (s.play.length ? bars(s.play.map(p => Object.assign(p, { _v: hm(p.seconds) })), p => p.seconds, p => '<a href="#" data-user="' + esc(p.id) + '">' + esc(p.name) + '</a>') : '<div class="vx-empty">Noch keine Daten.</div>') + '</div>'
                + '<div class="panel" data-card="beliebteste-welten"><div class="panel-title">\uE03D Beliebteste Welten deiner Freunde</div>' + (s.worlds.length ? bars(s.worlds, w => w.count, w => '<a href="#" data-world="' + esc(w.id) + '">' + esc(w.name) + '</a>') : '<div class="vx-empty">Noch keine Daten.</div>') + '</div>'
                + '<div class="panel" data-card="heatmap"><div class="panel-title">\uE02A Wann kommen deine Freunde online?</div>' + heatmap(s.heat) + '</div>'
                + '<div class="panel" data-card="vertrauensstufen"><div class="panel-title">\uE029 Vertrauensstufen</div>' + bars(s.trust, x => x.count, x => '<span style="color:' + esc(x.color) + '">' + esc(x.name) + '</span>', x => x.color) + '</div>'
                + '<div class="panel" data-card="plattformen"><div class="panel-title">\uE05A Plattformen (zuletzt)</div>' + bars(Object.entries(s.platform).map(([k, v]) => ({ k, v })), x => x.v, x => esc(x.k)) + '</div>'
                + inactivePanel()
                + '<div class="panel" data-card="zusammen-mit"><div class="panel-title">\uE03A Zuletzt zusammen mit <small>(gleiche Instanz, 30 Tage)</small></div><div id="encBox"><div class="vx-loading">Lade …</div></div></div>'
                + anniversaryPanel()
                + '<div class="panel" data-card="meistbesuchte-welten"><div class="panel-title">\uE04E Deine meistbesuchten Welten</div>' + (s.my_worlds.length ? bars(s.my_worlds, w => w.count, w => '<a href="#" data-world="' + esc(w.id) + '">' + esc(w.name) + '</a>') : '<div class="vx-empty">Wird aufgezeichnet, sobald du im Spiel bist und diese Seite offen ist.</div>') + '</div>'
                + '</div>';
            loadTimeline(0); loadEncounters();
        }).catch(fail(box));
    }
    // Zeitleiste: Balken je Freund über 24 Stunden
    function loadTimeline(day) {
        const box = $('#tlBox'); if (!box) return;
        $$('#tlDays .chip').forEach(c => c.classList.toggle('on', +c.dataset.day === day));
        api('timeline', { day }).then(t => {
            if (!t.rows.length) { box.innerHTML = '<div class="vx-empty">Für diesen Tag ist nichts aufgezeichnet.</div>'; return; }
            const span = t.end - t.start, pct = x => ((x - t.start) / span * 100).toFixed(2) + '%';
            const hh = new Intl.DateTimeFormat(nxLoc(), { hour: '2-digit', minute: '2-digit' });
            box.innerHTML = '<div class="vx-tl"><div class="vx-tl-row head"><span></span><div class="vx-tl-track">' + [0, 3, 6, 9, 12, 15, 18, 21].map(h => '<i style="left:' + (h / 24 * 100) + '%">' + h + '</i>').join('') + '</div></div>'
                + t.rows.map(r => '<div class="vx-tl-row"><a href="#" data-user="' + esc(r.id) + '" class="vx-tl-name">' + img(r.image, 'vx-av xs', r.name) + '<span>' + esc(r.name) + '</span></a><div class="vx-tl-track">'
                    + r.seg.map(([a, b]) => '<span class="vx-tl-seg" style="left:' + pct(a) + ';width:' + ((b - a) / span * 100).toFixed(2) + '%" title="' + hh.format(a * 1000) + '–' + hh.format(b * 1000) + ' (' + hm(b - a) + ')"></span>').join('')
                    + (t.now < t.end ? '<span class="vx-tl-now" style="left:' + pct(t.now) + '"></span>' : '') + '</div><small>' + hm(r.total) + '</small></div>').join('') + '</div>';
        }).catch(fail(box));
    }
    document.addEventListener('click', e => { const c = e.target.closest('#tlDays [data-day]'); if (c) loadTimeline(+c.dataset.day); });
    function loadEncounters() {
        const box = $('#encBox'); if (!box) return;
        api('encounters').then(d => {
            box.innerHTML = d.items.length ? '<div class="vx-members">' + d.items.slice(0, 20).map(x => '<div class="vx-member">' + img(x.image, 'vx-av sm', x.name) + '<a href="#" data-user="' + esc(x.id) + '">' + esc(x.name) + '</a><small>'
                + esc(ago(x.last)) + ' in <a href="#" data-world="' + esc(x.world) + '">' + esc(x.world_name) + '</a> · ' + hm(x.seconds) + ' gesamt · ' + x.instances + '×</small></div>').join('') + '</div>'
                : '<div class="vx-empty">Noch keine Begegnungen aufgezeichnet – das passiert, während du im Spiel bist und diese Seite (oder der Cron) läuft.</div>';
        }).catch(fail(box));
    }
    // Freundschafts-Jahrestage & neueste Freunde
    function anniversaryPanel() {
        const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const list = [];
        state.friends.filter(f => f.friend_since > 0).forEach(f => {
            const d = new Date(f.friend_since * 1000);
            let next = new Date(today.getFullYear(), d.getMonth(), d.getDate());
            if (next < today) next = new Date(today.getFullYear() + 1, d.getMonth(), d.getDate());
            const years = next.getFullYear() - d.getFullYear(), days = Math.round((next - today) / 86400000);
            if (years >= 1 && days <= 30) list.push({ f, years, days, next });
        });
        list.sort((a, b) => a.days - b.days);
        const newest = state.friends.filter(f => f.friend_since > 0 && Date.now() / 1000 - f.friend_since < 30 * 86400).sort((a, b) => b.friend_since - a.friend_since).slice(0, 12);
        return '<div class="panel" data-card="jahrestage"><div class="panel-title">\uE062 Freundschafts-Jahrestage <small>(nächste 30 Tage)</small></div>'
            + (list.length ? '<div class="vx-members">' + list.map(x => '<div class="vx-member">' + img(x.f.image, 'vx-av sm', x.f.name) + '<a href="#" data-user="' + esc(x.f.id) + '">' + esc(x.f.name) + '</a><small>' + (x.days === 0 ? '\uE071 <b>heute</b>' : 'in ' + x.days + ' Tag' + (x.days === 1 ? '' : 'en')) + ' · ' + x.years + ' Jahr' + (x.years === 1 ? '' : 'e') + ' befreundet</small></div>').join('') + '</div>'
                : '<div class="vx-empty">Keine Jahrestage in den nächsten 30 Tagen' + (state.friends.some(f => f.friend_since > 0) ? '.' : ' – Freundschaften werden ab Beginn der Aufzeichnung gezählt.') + '</div>')
            + (newest.length ? '<h4 class="vx-sub">\uE071 Neueste Freunde</h4><div class="vx-members">' + newest.map(f => '<div class="vx-member">' + img(f.image, 'vx-av sm', f.name) + '<a href="#" data-user="' + esc(f.id) + '">' + esc(f.name) + '</a><small>seit ' + esc(new Date(f.friend_since * 1000).toLocaleDateString(nxLoc())) + '</small></div>').join('') + '</div>' : '')
            + '</div>';
    }

    // ---------- Favoriten (wie VRCX): VRChat-Gruppen, lokale Gruppen, Verlauf ----------
    const FAVK = { friend: ['\uE03A', 'Freunde'], world: ['\uE03D', 'Welten'], avatar: ['\uE06E', 'Avatare'] };
    const fv = Object.assign({ kind: 'friend', sel: null, cols: 'auto', q: '' }, store.get('favPrefs', {}), { q: '' });
    let favData = null, favEdit = false, favChecked = new Set();
    const favSave = () => store.set('favPrefs', { kind: fv.kind, sel: fv.sel, cols: fv.cols });
    function loadFavs(kind) {
        if (kind) { fv.kind = kind; fv.sel = null; favEdit = false; }
        favSave();
        const main = $('#favMain');
        $('#favSide').innerHTML = '';
        main.innerHTML = '<div class="vx-loading">Lade Favoriten …</div>';
        $$('#favKinds [data-fk]').forEach(b => b.classList.toggle('on', b.dataset.fk === fv.kind));
        api('favs', { kind: fv.kind }).then(d => { favData = d; favChecked.clear(); renderFavSide(); renderFavMain(); }).catch(fail(main));
    }
    const favLists = () => {
        const d = favData;
        return [...d.groups.map(g => ({ key: 'r:' + g.name, title: g.display, count: g.count, max: d.limit, vis: g.visibility, remote: g })),
                ...d.local_groups.map(g => ({ key: 'l:' + g.name, title: g.name, count: d.local.filter(x => x.group === g.name).length, local: g })),
                ...(fv.kind !== 'friend' ? [{ key: 'h', title: 'Lokaler Verlauf', count: d.history.length, max: 100, history: true }] : [])];
    };
    const VIS = { private: 'Privat', friends: 'Freunde', public: 'Öffentlich' };
    function renderFavSide() {
        const lists = favLists();
        if (!lists.some(l => l.key === fv.sel)) fv.sel = lists.length ? lists[0].key : null;
        const card = l => '<button type="button" class="vx-fgcard' + (l.key === fv.sel ? ' on' : '') + (l.remote ? ' remote' : '') + '" data-fsel="' + esc(l.key) + '"><span class="vx-fgtop"><b>' + esc(l.title) + '</b><em>' + l.count + (l.max ? '/' + l.max : '') + '</em></span>'
            + '<span class="vx-fgbot"><small>' + (l.remote ? esc(VIS[l.vis] || l.vis) : l.history ? 'angesehene ' + FAVK[fv.kind][1] : (window.VRCX.app ? 'nur lokal' : 'nur im Dashboard')) + '</small>' + (l.history || l.local || l.remote ? '<i data-fgmenu="' + esc(l.key) + '" title="Optionen">⋯</i>' : '') + '</span></button>';
        $('#favSide').innerHTML = '<div class="vx-fghead"><b>VRChat-Favoriten</b><button type="button" class="vx-icbtn" data-freload title="Neu laden">⟳</button></div>' + lists.filter(l => l.remote).map(card).join('')
            + (lists.some(l => l.remote) ? '' : '<div class="vx-small vx-fgnone">Keine VRChat-Gruppen.</div>')
            + '<div class="vx-fghead"><b>Lokale Favoriten</b></div>' + lists.filter(l => l.local).map(card).join('')
            + '<button type="button" class="vx-fgnew" data-fgnew>＋ Neue Gruppe</button>'
            + (fv.kind !== 'friend' ? '<div class="vx-fghead"><b>Lokaler Verlauf</b></div>' + lists.filter(l => l.history).map(card).join('') : '');
    }
    function favItems() {
        const d = favData, k = fv.sel || '';
        if (k.startsWith('r:')) return d.items.filter(x => x.group === k.slice(2)).map(x => Object.assign({ src: 'remote' }, x));
        if (k.startsWith('l:')) return d.local.filter(x => x.group === k.slice(2)).map(x => Object.assign({ src: 'local' }, x, Object.assign({}, fv.kind === 'friend' ? friendLive(x.id) : {})));
        if (k === 'h') return d.history.map(x => Object.assign({ src: 'history' }, x));
        return [];
    }
    function friendLive(id) {
        const f = friendById(id);
        if (!f) return {};
        const where = f.state === 'offline' ? '' : (f.loc && f.loc.world_name ? f.loc.world_name : f.state === 'active' ? 'Web/App' : '');
        return { name: f.name, image: f.image, sub: f.status_desc || where, state: f.state, status: f.status, color: tcol(f) };
    }
    function renderFavMain() {
        const main = $('#favMain'), l = favLists().find(x => x.key === fv.sel);
        if (!l) { main.innerHTML = '<div class="vx-empty">Keine Liste ausgewählt.</div>'; return; }
        let list = favItems();
        const q = fv.q.toLowerCase();
        if (q) list = list.filter(x => (x.name + ' ' + (x.sub || '')).toLowerCase().includes(q));
        if (fv.kind === 'friend') list.sort((a, b) => ((a.state || 'offline') === 'offline') - ((b.state || 'offline') === 'offline') || String(a.name).localeCompare(String(b.name), 'de'));
        const cols = fv.cols === 'auto' ? '' : ' style="grid-template-columns:repeat(' + (+fv.cols) + ',minmax(0,1fr))"';
        main.innerHTML = '<div class="vx-fmhead"><h3>' + esc(l.title) + ' <small>' + l.count + (l.max ? '/' + l.max : '') + '</small></h3>'
            + '<input type="search" id="favQ" placeholder="Filtern …" value="' + esc(fv.q) + '"><select id="favCols" title="Spalten">' + ['auto', '1', '2', '3', '4', '5'].map(c => '<option value="' + c + '"' + (fv.cols === c ? ' selected' : '') + '>' + (c === 'auto' ? 'Spalten: auto' : c + ' Spalten') + '</option>').join('') + '</select>'
            + (l.history ? '' : '<label class="vx-auto vx-editsw"><input type="checkbox" id="favEditSw"' + (favEdit ? ' checked' : '') + '> Bearbeiten</label>') + '</div>'
            + (favEdit && !l.history ? '<div class="vx-fbulk"><span>' + favChecked.size + ' ausgewählt</span><select id="favBulkTo"><option value="">Verschieben nach …</option>' + moveOptions(l.key) + '</select><button type="button" class="btn btn-sm btn-danger" id="favBulkDel">Entfernen</button><button type="button" class="btn btn-sm" id="favBulkAll">Alle wählen</button></div>' : '')
            + (list.length ? '<div class="vx-fgrid ' + fv.kind + '"' + cols + '>' + list.map((x, i) => favCard(x, i)).join('') + '</div>' : '<div class="vx-empty">' + (q ? 'Nichts gefunden – anderen Suchbegriff versuchen.' : 'Diese Liste ist leer.' + (fv.kind !== 'friend' && l.local ? ' Im ' + (fv.kind === 'world' ? 'Welt' : 'Avatar') + '-Dialog unter „\uE02E Merken in“ hinzufügen.' : '')) + '</div>');
        main._list = list;
        const fq = $('#favQ');
        fq.addEventListener('input', () => { fv.q = fq.value; const p = fq.selectionStart; renderFavMain(); const n = $('#favQ'); n.focus(); n.setSelectionRange(p, p); });
        $('#favCols').addEventListener('change', e => { fv.cols = e.target.value; favSave(); renderFavMain(); });
        if ($('#favEditSw')) $('#favEditSw').addEventListener('change', e => { favEdit = e.target.checked; favChecked.clear(); renderFavMain(); });
        if ($('#favBulkTo')) {
            $('#favBulkTo').addEventListener('change', e => { if (e.target.value) bulk(e.target.value); });
            $('#favBulkDel').addEventListener('click', () => bulk(''));
            $('#favBulkAll').addEventListener('click', () => { list.forEach(x => favChecked.add(x.id)); renderFavMain(); });
        }
    }
    function favCard(x, i) {
        const dot = fv.kind === 'friend' ? '<span class="vx-fdot" style="background:' + esc((ST[x.state === 'offline' || !x.state ? 'offline' : x.status] || ST.offline || {}).color || '#666') + '"></span>' : '';
        return '<div class="vx-fcard' + (fv.kind === 'friend' && (!x.state || x.state === 'offline') ? ' off' : '') + '" data-fi="' + i + '" tabindex="0">'
            + (favEdit ? '<input type="checkbox" class="vx-fchk" data-fchk="' + esc(x.id) + '"' + (favChecked.has(x.id) ? ' checked' : '') + '>' : '')
            + '<span class="vx-fimg">' + img(vrcImg(x.image), fv.kind === 'friend' ? 'vx-av' : 'vx-fthumb', x.name) + dot + '</span>'
            + '<span class="vx-ftxt"><b' + (x.color ? ' style="color:' + esc(x.color) + '"' : '') + '>' + esc(x.name || x.id) + (x.locked ? ' \uE026' : '') + '</b><small>' + esc(x.sub || '') + '</small></span>'
            + '<button type="button" class="vx-fmenu" data-fmenu="' + i + '" title="Optionen">⋯</button></div>';
    }
    const vrcImg = u => u || '';
    function moveOptions(exclude) {
        const d = favData;
        return '<optgroup label="VRChat-Favoriten">' + d.groups.filter(g => 'r:' + g.name !== exclude).map(g => '<option value="remote:' + esc(g.name) + '">\uE02F ' + esc(g.display) + ' (' + g.count + '/' + d.limit + ')</option>').join('') + '</optgroup>'
            + '<optgroup label="Lokal">' + d.local_groups.filter(g => 'l:' + g.name !== exclude).map(g => '<option value="local:' + esc(g.name) + '">\uE04E ' + esc(g.name) + '</option>').join('') + '</optgroup>';
    }
    function favMove(x, target) {
        const from = fv.sel || '';
        const data = { kind: fv.kind, id: x.id, target, name: x.name || '', image: x.image || '', sub: x.sub || '' };
        if (from.startsWith('r:') && target.startsWith('remote:')) data.fav_id = x.fav_id || '';
        if (from.startsWith('l:') && target.startsWith('local:')) data.from_local = from.slice(2);
        return api('fav_set', data).then(r => {
            // Verschieben = an alter Stelle entfernen (VRChat → lokal bzw. lokal → VRChat)
            if (from.startsWith('r:') && target.startsWith('local:')) return api('fav_remove', { kind: fv.kind, id: x.id, fav_id: x.fav_id || '' }).then(() => r);
            if (from.startsWith('l:') && target.startsWith('remote:')) return api('fav_remove', { kind: fv.kind, id: x.id, local: from.slice(2) }).then(() => r);
            return r;
        });
    }
    function favDel(x) {
        const from = fv.sel || '';
        if (from === 'h') return Promise.resolve({ msg: '' });
        return api('fav_remove', from.startsWith('l:') ? { kind: fv.kind, id: x.id, local: from.slice(2) } : { kind: fv.kind, id: x.id, fav_id: x.fav_id || '' });
    }
    async function bulk(target) {
        const list = ($('#favMain')._list || []).filter(x => favChecked.has(x.id));
        if (!list.length) return toast('Nichts ausgewählt.', true);
        if (!target && !(await UI.confirmAsk(list.length + ' Einträge entfernen?'))) return;
        let ok = 0;
        for (const x of list) { try { await (target ? favMove(x, target) : favDel(x)); ok++; } catch (e) { toast(e.message, true); } }
        toast(ok + ' ' + (target ? 'verschoben' : 'entfernt') + '.');
        loadFavs();
    }
    function popMenu(anchor, items) {
        $$('.vx-pop').forEach(p => p.remove());
        const p = document.createElement('div');
        p.className = 'vx-pop';
        p.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : it.head ? '<div class="vx-pophead">' + esc(it.head) + '</div>' : '<button type="button" data-pi="' + i + '"' + (it.bad ? ' class="bad"' : '') + '>' + esc(it.label) + '</button>').join('');
        document.body.append(p);
        const r = anchor.getBoundingClientRect();
        p.style.top = Math.min(window.scrollY + r.bottom + 4, window.scrollY + window.innerHeight - p.offsetHeight - 8) + 'px';
        p.style.left = Math.max(8, Math.min(window.scrollX + r.right - p.offsetWidth, window.scrollX + document.documentElement.clientWidth - p.offsetWidth - 8)) + 'px';
        p.addEventListener('click', e => { const b = e.target.closest('[data-pi]'); if (b) { p.remove(); items[+b.dataset.pi].fn(); } });
        setTimeout(() => document.addEventListener('click', function off(e) { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('click', off); } }), 0);
    }
    const openFavItem = x => fv.kind === 'friend' ? openUser(x.id) : fv.kind === 'world' ? openWorld(x.id) : openAvatar(x.id);
    function favEntryMenu(btn, x) {
        const d = favData, from = fv.sel || '', items = [{ label: '\uE004 Öffnen', fn: () => openFavItem(x) }, { label: '⧉ ID kopieren', fn: () => copy(x.id) }, '-', { head: from === 'h' ? 'Merken in …' : 'Verschieben nach …' }];
        d.groups.filter(g => 'r:' + g.name !== from).forEach(g => items.push({ label: '\uE02F ' + g.display + ' (' + g.count + '/' + d.limit + ')', fn: () => (from === 'h' ? api('fav_set', { kind: fv.kind, id: x.id, target: 'remote:' + g.name }) : favMove(x, 'remote:' + g.name)).then(r => { toast(r.msg); loadFavs(); }).catch(e => toast(e.message, true)) }));
        d.local_groups.filter(g => 'l:' + g.name !== from).forEach(g => items.push({ label: '\uE04E ' + g.name, fn: () => (from === 'h' ? api('fav_set', { kind: fv.kind, id: x.id, target: 'local:' + g.name, name: x.name, image: x.image, sub: x.sub }) : favMove(x, 'local:' + g.name)).then(r => { toast(r.msg); loadFavs(); }).catch(e => toast(e.message, true)) }));
        if (from !== 'h') items.push('-', { label: '\uE001 Entfernen', bad: true, fn: () => favDel(x).then(r => { toast(r.msg); loadFavs(); }).catch(e => toast(e.message, true)) });
        popMenu(btn, items);
    }
    function favGroupMenu(btn, key) {
        const l = favLists().find(x => x.key === key);
        if (!l) return;
        if (l.remote) popMenu(btn, [
            { label: '✎ Umbenennen', fn: async () => { const n = (await UI.ask('Neuer Name (max. 30 Zeichen):', { value: l.title })); if (n) api('fav_group_rename', { kind: fv.kind, group: l.remote.name, name: n }).then(r => { toast(r.msg); loadFavs(); }).catch(e => toast(e.message, true)); } },
            { head: 'Sichtbarkeit' }, ...['private', 'friends', 'public'].map(v => ({ label: (l.vis === v ? '● ' : '○ ') + VIS[v], fn: () => api('fav_group_rename', { kind: fv.kind, group: l.remote.name, visibility: v }).then(r => { toast(r.msg); loadFavs(); }).catch(e => toast(e.message, true)) }))]);
        if (l.local) popMenu(btn, [
            { label: '✎ Umbenennen', fn: async () => { const n = (await UI.ask('Neuer Name:', { value: l.title })); if (n && n !== l.title) api('local_group', { kind: fv.kind, op: 'rename', old: l.title, name: n }).then(r => { toast(r.msg); fv.sel = 'l:' + n; loadFavs(); }).catch(e => toast(e.message, true)); } },
            { label: '\uE001 Gruppe löschen', bad: true, fn: async () => { if ((await UI.confirmAsk('Lokale Gruppe „' + l.title + '“ mit ' + l.count + ' Einträgen löschen?'))) api('local_group', { kind: fv.kind, op: 'delete', old: l.title }).then(r => { toast(r.msg); loadFavs(); }).catch(e => toast(e.message, true)); } }]);
        if (l.history) popMenu(btn, [{ label: '\uE001 Verlauf leeren', bad: true, fn: async () => { if ((await UI.confirmAsk('Verlauf leeren?'))) api('history_clear', { kind: fv.kind }).then(r => { toast(r.msg); loadFavs(); }).catch(e => toast(e.message, true)); } }]);
    }
    const copy = t => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Kopiert.')).catch(async () => (await UI.ask('Kopieren:', { value: t })));
    $('#favKinds').addEventListener('click', e => { const b = e.target.closest('[data-fk]'); if (b) loadFavs(b.dataset.fk); });
    $('#favSide').addEventListener('click', async e => {
        const m = e.target.closest('[data-fgmenu]');
        if (m) { e.stopPropagation(); favGroupMenu(m, m.dataset.fgmenu); return; }
        if (e.target.closest('[data-freload]')) return loadFavs();
        if (e.target.closest('[data-fgnew]')) { const n = (await UI.ask('Name der neuen lokalen Gruppe:')); if (n) api('local_group', { kind: fv.kind, op: 'create', name: n }).then(r => { toast(r.msg); fv.sel = 'l:' + n.trim(); loadFavs(); }).catch(x => toast(x.message, true)); return; }
        const c = e.target.closest('[data-fsel]');
        if (c) { fv.sel = c.dataset.fsel; favSave(); favChecked.clear(); renderFavSide(); renderFavMain(); }
    });
    $('#favMain').addEventListener('click', e => {
        const list = $('#favMain')._list || [];
        const ck = e.target.closest('[data-fchk]');
        if (ck) { e.stopPropagation(); if (ck.checked) favChecked.add(ck.dataset.fchk); else favChecked.delete(ck.dataset.fchk); const s = $('.vx-fbulk span'); if (s) s.textContent = favChecked.size + ' ausgewählt'; return; }
        const m = e.target.closest('[data-fmenu]');
        if (m) { e.stopPropagation(); favEntryMenu(m, list[+m.dataset.fmenu]); return; }
        const c = e.target.closest('[data-fi]');
        if (c && !e.target.closest('select, input')) { if (favEdit) { const x = list[+c.dataset.fi]; if (favChecked.has(x.id)) favChecked.delete(x.id); else favChecked.add(x.id); renderFavMain(); } else openFavItem(list[+c.dataset.fi]); }
    });

    // Auswahl „⭐ Merken in …“ für Profil-, Welt- und Avatar-Dialoge
    function favPicker(kind, id, meta, isFriend) {
        const head = $('#userBody .vx-u-head, #userBody .vx-w-head');
        if (!head) return;
        const box = document.createElement('div');
        box.className = 'vx-favpick';
        box.innerHTML = '<span class="vx-small">\uE02E Lade Favoriten …</span>';
        head.insertAdjacentElement('afterend', box);
        api('fav_status', { kind, id }).then(d => {
            const cur = d.current;
            const remote = kind === 'friend' && !isFriend ? '' : '<label>\uE02F VRChat-Favorit <select data-fpremote><option value="">– keiner –</option>' + d.groups.map(g => '<option value="' + esc(g.name) + '"' + (cur && cur.group === g.name ? ' selected' : '') + '>' + esc(g.display) + '</option>').join('') + '</select></label>';
            box.innerHTML = remote + '<span class="vx-fplocal">\uE04E Lokal: ' + d.local_groups.map(g => '<button type="button" class="vx-fpchip' + (d.local.includes(g.name) ? ' on' : '') + '" data-fplocal="' + esc(g.name) + '">' + (d.local.includes(g.name) ? '✓ ' : '＋ ') + esc(g.name) + '</button>').join('') + '<button type="button" class="vx-fpchip new" data-fpnew>＋ neue Gruppe</button></span>';
            if (window.NexusNsfwCol) window.NexusNsfwCol.picker(kind, id, meta, box.querySelector('.vx-fplocal'));   // NSFW 3.1
            const sel = box.querySelector('[data-fpremote]');
            if (sel) sel.addEventListener('change', () => {
                const p = sel.value ? api('fav_set', { kind, id, target: 'remote:' + sel.value, fav_id: cur ? cur.fav_id : '' }) : api('fav_remove', { kind, id, fav_id: cur ? cur.fav_id : '' });
                p.then(r => { toast(r.msg); if (r.fav_id) d.current = { group: sel.value, fav_id: r.fav_id }; if (loaded.favs) loaded.favsDirty = true; }).catch(x => toast(x.message, true));
            });
            box.addEventListener('click', async e => {
                const b = e.target.closest('[data-fplocal]');
                if (b) {
                    const on = b.classList.contains('on'), g = b.dataset.fplocal;
                    (on ? api('fav_remove', { kind, id, local: g }) : api('fav_set', Object.assign({ kind, id, target: 'local:' + g }, meta))).then(r => { toast(r.msg); b.classList.toggle('on', !on); b.textContent = (!on ? '✓ ' : '＋ ') + g; }).catch(x => toast(x.message, true));
                }
                if (e.target.closest('[data-fpnew]')) { const n = (await UI.ask('Name der neuen lokalen Gruppe:')); if (n) api('fav_set', Object.assign({ kind, id, target: 'local:' + n.trim() }, meta)).then(r => { toast(r.msg); box.remove(); favPicker(kind, id, meta, isFriend); }).catch(x => toast(x.message, true)); }
            });
        }).catch(x => { box.innerHTML = '<span class="vx-small">\uE02E ' + esc(x.message) + '</span>'; });
    }

    // ---------- Gruppen ----------
    const can = (g, p) => g.owner || g.perms.includes('*') || g.perms.includes(p);
    // Gruppenliste: gestapelte, kompakte Zeilen (Moderiert oben), Details öffnen sich im Popup
    const gPrefs = Object.assign({ q: '', sort: 'name', closed: {}, view: 'grid', cols: 'auto' }, store.get('groupPrefs', {}));
    function loadGroups() {
        $('#groupsBox').innerHTML = '<div class="vx-loading">Lade Gruppen …</div>';
        api('groups').then(d => {
            loaded.groups = true;
            loaded.groupList = d.groups;
            renderGroups();
        }).catch(x => { $('#groupsBox').innerHTML = '<div class="vx-error">\uE01E ' + esc(x.message) + '</div>'; });
    }
    function renderGroups() {
        const all = loaded.groupList || [];
        const q = gPrefs.q.toLowerCase();
        const sorter = (a, b) => gPrefs.sort === 'members' ? b.members - a.members : gPrefs.sort === 'short' ? String(a.short).localeCompare(String(b.short), 'de') : a.name.localeCompare(b.name, 'de');
        const list = all.filter(g => !q || (g.name + ' ' + g.short).toLowerCase().includes(q));
        const tile = g => '<button type="button" class="vx-gtile' + (g.mod ? ' mod' : '') + '" data-group="' + esc(g.id) + '">' + (pic(g.banner) ? '<span class="vx-gtile-ban" style="background-image:url(\'' + esc(pic(g.banner).replace(/['"()\\\s]/g, encodeURIComponent)) + '\')"></span>' : '<span class="vx-gtile-ban none"></span>')
            + img(g.icon, 'vx-g-icon', '') + '<b>' + esc(g.name) + '</b><small>' + esc(g.short) + ' · \uE03A ' + Number(g.members).toLocaleString(nxLoc()) + '</small>'
            + '<span class="vx-grow-b">' + (g.owner ? '<span class="vx-pill" style="--pc:#f3c262">\uE064 Besitzer</span>' : g.mod ? '<span class="vx-pill" style="--pc:#50fa7b">\uE029 Mod</span>' : g.staff ? '<span class="vx-pill" style="--pc:#8be9fd" title="Moderationsrechte ohne Kick">\uE03C Teilrechte</span>' : '') + (g.rep ? '<span class="vx-pill rep">★</span>' : '') + '</span></button>';
        const row = g => gPrefs.view === 'grid' ? tile(g) : '<button type="button" class="vx-grow' + (g.mod ? ' mod' : '') + '" data-group="' + esc(g.id) + '">' + img(g.icon, 'vx-g-icon', '')
            + '<span class="vx-grow-n"><b>' + esc(g.name) + '</b><small>' + esc(g.short) + '</small></span>'
            + '<span class="vx-grow-b">' + (g.owner ? '<span class="vx-pill" style="--pc:#f3c262">\uE064 Besitzer</span>' : g.mod ? '<span class="vx-pill" style="--pc:#50fa7b" title="' + esc(g.perms.join(', ')) + '">\uE029 Mod</span>' : g.staff ? '<span class="vx-pill" style="--pc:#8be9fd" title="' + esc(g.perms.join(', ')) + '">\uE03C Teilrechte</span>' : '')
            + (g.rep ? '<span class="vx-pill rep">★</span>' : '') + '</span><span class="vx-grow-m">\uE03A ' + Number(g.members).toLocaleString(nxLoc()) + '</span><span class="vx-grow-c">›</span></button>';
        const sec = (key, title, items) => items.length ? '<div class="vx-gstack' + (gPrefs.closed[key] ? ' closed' : '') + '" data-gsec="' + key + '"><button type="button" class="vx-gstack-h">' + title + ' <small>' + items.length + '</small></button><div class="vx-gstack-b' + (gPrefs.view === 'grid' ? ' grid' : '') + '"' + (gPrefs.view === 'grid' && gPrefs.cols !== 'auto' ? ' style="grid-template-columns:repeat(' + (+gPrefs.cols) + ',minmax(0,1fr))"' : '') + '>' + items.map(row).join('') + '</div></div>' : '';
        const owned = list.filter(g => g.owner).sort(sorter), mod = list.filter(g => g.mod && !g.owner).sort(sorter), rest = list.filter(g => !g.mod).sort(sorter);
        $('#groupsBox').innerHTML = '<div class="vx-tools vx-gtools"><input type="search" id="gFilter" placeholder="Gruppen filtern …" value="' + esc(gPrefs.q) + '" aria-label="Gruppen filtern">'
            + '<span class="vx-seg"><button type="button" data-gview="grid" class="' + (gPrefs.view === 'grid' ? 'on' : '') + '" title="Raster">▦</button><button type="button" data-gview="list" class="' + (gPrefs.view === 'list' ? 'on' : '') + '" title="Liste">☰</button></span>'
            + (gPrefs.view === 'grid' ? '<select id="gCols" aria-label="Spalten">' + ['auto', '2', '3', '4', '5', '6'].map(c => '<option value="' + c + '"' + (gPrefs.cols === c ? ' selected' : '') + '>' + (c === 'auto' ? 'Spalten: auto' : c + ' Spalten') + '</option>').join('') + '</select>' : '')
            + '<select id="gSort" aria-label="Sortierung"><option value="name">Name A–Z</option><option value="members">Meiste Mitglieder</option><option value="short">Kürzel</option></select>'
            + '<span class="vx-small">' + all.length + ' Gruppen · ' + all.filter(g => g.mod).length + ' mit Kick-Rechten</span></div>'
            + (all.length ? sec('own', '\uE064 Eigene Gruppen', owned) + sec('mod', '\uE029 Gruppen, die du moderierst (mit Kick-Rechten)', mod) + sec('rest', '\uE03A Weitere Gruppen', rest) || '<div class="vx-empty">Keine Treffer.</div>' : '<div class="vx-empty">Du bist in keiner Gruppe.</div>');
        $('#gSort').value = gPrefs.sort;
        const f = $('#gFilter');
        f.addEventListener('input', () => { gPrefs.q = f.value; store.set('groupPrefs', gPrefs); const pos = f.selectionStart; renderGroups(); const nf = $('#gFilter'); nf.focus(); nf.setSelectionRange(pos, pos); });
        $('#gSort').addEventListener('change', e => { gPrefs.sort = e.target.value; store.set('groupPrefs', gPrefs); renderGroups(); });
        $$('[data-gview]').forEach(b => b.addEventListener('click', () => { gPrefs.view = b.dataset.gview; store.set('groupPrefs', gPrefs); renderGroups(); }));
        if ($('#gCols')) $('#gCols').addEventListener('change', e => { gPrefs.cols = e.target.value; store.set('groupPrefs', gPrefs); renderGroups(); });
    }
    $('#groupsBox').addEventListener('click', e => {
        const h = e.target.closest('.vx-gstack-h');
        if (h) { const sx = h.parentElement; sx.classList.toggle('closed'); gPrefs.closed[sx.dataset.gsec] = sx.classList.contains('closed'); store.set('groupPrefs', gPrefs); return; }
        const b = e.target.closest('[data-group]');
        if (b) { $$('.vx-grow, .vx-gtile').forEach(x => x.classList.toggle('on', x === b)); openGroup(b.dataset.group); }
    });
    const gModal = $('#groupModal');
    const closeGroup = () => { gModal.hidden = true; if ($('#userModal').hidden) document.body.style.overflow = ''; };
    gModal.addEventListener('click', e => { if (e.target === gModal || e.target.closest('[data-gclose]')) closeGroup(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !gModal.hidden && $('#userModal').hidden) closeGroup(); });
    let group = null;
    function openGroup(id) {
        const box = $('#groupDetail');
        gModal.hidden = false;
        document.body.style.overflow = 'hidden';
        box.innerHTML = '<div class="vx-loading">Lade Gruppe …</div>';
        api('group', { id }).then(d => {
            group = d.group;
            const g = group;
            remember('group', g.id, g.name);
            const tabs = [['info', '\uE021 Info'], ['friends', '\uE03A Freunde'], ['posts', '\uE030 Beiträge'], ['members', '\uE03A Mitglieder'], ['instances', '\uE03D Instanzen']];
            if (g.member && can(g, 'group-invites-manage')) tabs.push(['requests', '\uE041 Anfragen'], ['invite', '\uE040 Einladen']);
            if (g.member && can(g, 'group-bans-manage')) tabs.push(['bans', '\uE025 Banns']);
            if (g.member && can(g, 'group-audit-view')) tabs.push(['audit', '\uE005 Protokoll']);
            if (g.galleries) tabs.push(['galleries', '\uE045 Galerien']);   // 9.9.4
            box.innerHTML = '<div class="panel vx-gd">' + (pic(g.banner) ? '<div class="vx-gd-banner" style="background-image:url(\'' + esc(pic(g.banner).replace(/['"()\\\s]/g, encodeURIComponent)) + '\')"></div>' : '')
                + '<div class="vx-gd-head">' + img(g.icon, 'vx-g-icon lg', '') + '<div><h2>' + esc(g.name) + ((g.chips || []).map(c => ' <span class="vx-pill p4-chip p4-' + esc(c.kind) + '">' + esc(c.label) + '</span>').join('')) + '</h2><small>' + esc(g.short) + ' · ' + g.members + ' Mitglieder' + (g.online ? ' · ' + g.online + ' online' : '') + ' · ' + esc(g.privacy) + ' · Beitritt: ' + esc(g.join_state || '–') + '</small></div>'
                + '<span class="vx-u-btns">' + (g.member ? '<button type="button" class="btn btn-sm" id="gRep">' + (g.rep ? '★ Repräsentation entfernen' : '☆ Repräsentieren') + '</button>' + (g.owner ? '' : '<button type="button" class="btn btn-sm btn-danger" id="gLeave">Verlassen</button>')
                    : '<button type="button" class="btn btn-sm btn-gold" id="gJoin">＋ Beitreten</button>') + '<button type="button" class="btn btn-sm" id="gCopy" title="Link kopieren">⧉</button>' + (window.VRCX.discord ? '<button type="button" class="btn btn-sm" id="gShare" title="In Discord teilen">\uE030</button>' : '')
                    + (g.member ? '<button type="button" class="btn btn-sm" id="gCsv" title="Mitgliederliste als CSV">\uE006 CSV</button>' : '')
                    + '<a class="btn btn-sm" href="https://vrchat.com/home/group/' + encodeURIComponent(g.id) + '" target="_blank" rel="noopener noreferrer" title="Auf vrchat.com öffnen">↗</a></span></div>'
                + '<div class="vx-gd-tabs">' + tabs.map((t, i) => '<button type="button" class="chip' + (i ? '' : ' on') + '" data-gt="' + t[0] + '">' + t[1] + '</button>').join('') + '</div><div id="gPane"></div></div>';
            const act = (b, a, data, reload) => b && b.addEventListener('click', async () => { if (a === 'group_leave' && !(await UI.confirmAsk('Gruppe „' + g.name + '“ wirklich verlassen?'))) return; api(a, Object.assign({ id: g.id }, data)).then(r => { toast(r.msg); openGroup(g.id); if (reload) loadGroups(); }).catch(x => toast(x.message, true)); });
            act($('#gRep'), 'group_represent', { on: g.rep ? '' : 1 }, true);
            act($('#gLeave'), 'group_leave', {}, true);
            act($('#gJoin'), 'group_join', {}, true);
            $('#gCopy').addEventListener('click', () => { const u = 'https://vrchat.com/home/group/' + g.id; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast('Link kopiert.')).catch(async () => (await UI.ask('Link:', { value: u }))); });
            if ($('#gShare')) $('#gShare').addEventListener('click', async () => { const t = (await UI.ask('Text zur Gruppe (optional):', { value: '' })); if (t === null) return; api('group_share', { id: g.id, text: t }).then(r => toast(r.msg)).catch(x => toast(x.message, true)); });
            if ($('#gCsv')) $('#gCsv').addEventListener('click', async e => {
                const b = e.currentTarget; b.disabled = true;
                const rows = [];
                try {
                    for (let off = 0; off < 2000; off += 50) {
                        b.textContent = '\uE02B ' + rows.length;
                        const d = await api('group_members', { id: g.id, offset: off });
                        rows.push(...d.items);
                        if (d.items.length < 50) break;
                    }
                    const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
                    const csv = '\ufeffName;ID;Beigetreten;Rollen\n' + rows.map(m => [m.name, m.id, isoDate(m.joined), (m.roles || []).map(roleName).filter(Boolean).join(', ')].map(q).join(';')).join('\n');
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
                    a.download = 'mitglieder_' + (g.short || 'gruppe').replace(/\W+/g, '_') + '.csv';
                    a.click();
                    toast(rows.length + ' Mitglieder exportiert.');
                } catch (x) { toast(x.message, true); }
                b.disabled = false; b.textContent = '\uE006 CSV';
            });
            box.querySelector('.vx-gd-tabs').addEventListener('click', e => { const b = e.target.closest('[data-gt]'); if (!b) return; $$('.vx-gd-tabs .chip').forEach(x => x.classList.toggle('on', x === b)); groupPane(b.dataset.gt); });
            if (window.NexusInstX) window.NexusInstX.group(g);
            groupPane('info');
            api('group_friends', { id: g.id }).then(d => { group.friendsData = d; const t = $('.vx-gd-tabs [data-gt=friends]'); if (t) t.innerHTML = '\uE03A Freunde <b class="vx-badge sm">' + d.friends.length + '</b>'; }).catch(() => {});
            if (window.NexusApp && window.NexusApp.groupExtra) window.NexusApp.groupExtra(g, () => openGroup(g.id));
            gModal.scrollTop = 0;
        }).catch(x => { box.innerHTML = '<div class="vx-error">\uE01E ' + esc(x.message) + '</div>'; });
    }
    const roleName = id => ((group.roles || []).find(r => r.id === id) || {}).name || '';
    const memberRow = (m, actions) => '<div class="vx-member">' + img(m.image, 'vx-av sm', m.name) + '<a href="#" data-user="' + esc(m.id) + '">' + esc(m.name) + '</a>'
        + (m.rep ? '<span class="vx-pill rep">★</span>' : '') + (m.roles || []).filter(roleName).map(r => '<span class="vx-pill vx-role">' + esc(roleName(r)) + (can(group, 'group-roles-assign') ? '<button type="button" data-gact="unrole" data-role="' + esc(r) + '" data-user="' + esc(m.id) + '" data-name="' + esc(m.name) + '" title="Rolle entziehen">×</button>' : '') + '</span>').join('')
        + '<small>' + esc(isoDate(m.joined || m.banned)) + '</small><span class="vx-m-acts">' + actions(m) + '</span></div>';
    function groupPane(name, offset) {
        const g = group, pane = $('#gPane');
        const btn = (act, label, cls, m, extra) => '<button type="button" class="btn btn-sm ' + (cls || '') + '" data-gact="' + act + '" data-user="' + esc(m.id) + '" data-name="' + esc(m.name) + '"' + (extra || '') + '>' + label + '</button>';
        if (name === 'info') {
            pane.innerHTML = '<div class="vx-cols"><div><h4>Beschreibung</h4><div class="fmt">' + (g.desc_html || '<span class="muted">–</span>') + '</div>'
                + (g.links.length ? '<h4>Links</h4><ul class="vx-u-links">' + g.links.map(x => '<li><a href="' + esc(x) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(x) + '</a></li>').join('') + '</ul>' : '') + '</div>'
                + '<div><h4>Regeln</h4><div class="fmt">' + (g.rules_html || '<span class="muted">–</span>') + '</div>' + (g.roles.length ? '<h4>Rollen</h4><div>' + g.roles.map(r => '<span class="vx-pill">' + esc(r.name) + '</span>').join('') + '</div>' : '')
                + '<h4>Deine Rechte</h4><div class="vx-small">' + (!g.member ? 'Kein Mitglied' : g.owner ? 'Besitzer – alle Rechte' : g.perms.length ? g.perms.map(esc).join(', ') : 'keine besonderen Rechte') + '</div></div></div>';
            return;
        }
        if (name === 'invite') {
            const friends = (state ? state.friends : []).slice().sort((a, b) => a.name.localeCompare(b.name, 'de'));
            pane.innerHTML = '<form class="vx-tools" id="gInvite"><select name="user" required><option value="">Freund auswählen …</option>' + friends.map(f => '<option value="' + esc(f.id) + '">' + esc(f.name) + (f.state !== 'offline' ? ' \uE100' : '') + '</option>').join('')
                + '</select><button class="btn btn-gold">\uE040 Einladen</button></form><p class="vx-small">Die Person bekommt eine Gruppen-Einladung in VRChat.</p>';
            $('#gInvite').addEventListener('submit', e => { e.preventDefault(); api('group_invite', { id: g.id, user: e.target.user.value }).then(r => toast(r.msg)).catch(x => toast(x.message, true)); });
            return;
        }
        if (window.NexusInstX && window.NexusInstX.pane(name, g, pane)) return;   // 9.9.4: Galerien, Protokoll mit Mehrfach-Filter
        loading(pane);
        if (name === 'posts') {
            api('group_posts', { id: g.id }).then(d => {
                const mayPost = g.member && can(g, 'group-announcement-manage');
                pane.innerHTML = (mayPost ? '<form class="vx-post-form" id="gPost"><input type="text" name="title" maxlength="120" placeholder="Titel" required><textarea name="text" rows="4" maxlength="2000" placeholder="Text des Beitrags …" required></textarea>'
                    + '<div class="vx-tools"><select name="visibility"><option value="group">Nur für Mitglieder</option><option value="public">Öffentlich</option></select><label class="vx-auto"><input type="checkbox" name="notify"> Mitglieder benachrichtigen</label><button class="btn btn-gold">\uE030 Veröffentlichen</button></div></form>' : '')
                    + (d.items.length ? d.items.map(p => '<article class="vx-post"><header><b>' + esc(p.title) + '</b><small>' + esc(isoDT(p.created)) + ' · ' + esc(p.visibility) + '</small>'
                        + (mayPost ? '<button type="button" class="btn btn-sm btn-danger" data-gact="post_delete" data-post="' + esc(p.id) + '" data-user="" data-name="' + esc(p.title) + '">Löschen</button>' : '') + '</header>'
                        + (pic(p.image) ? img(p.image, 'vx-post-img', '') : '') + '<div class="fmt">' + p.html + '</div></article>').join('') : '<div class="vx-empty">Noch keine Beiträge.</div>');
                const f = $('#gPost');
                if (f) f.addEventListener('submit', e => { e.preventDefault(); api('group_post', { id: g.id, title: f.title.value, text: f.text.value, visibility: f.visibility.value, notify: f.notify.checked ? 1 : '' }).then(r => { toast(r.msg); groupPane('posts'); }).catch(x => toast(x.message, true)); });
            }).catch(fail(pane));
            return;
        }
        if (name === 'friends') {
            const show = d => {
                const fr = d.friends;
                pane.innerHTML = '<p class="vx-small">' + (d.complete ? 'Alle deine Freunde in dieser Gruppe' : 'Geprüft: ' + d.checked + ' von ' + d.total + ' Freunden (Online & Favoriten zuerst – die Gruppe ist zu groß für eine vollständige Liste)') + '.</p>'
                    + (fr.length ? '<div class="vx-mchips">' + fr.map(m => '<button type="button" class="vx-mchip" data-user="' + esc(m.id) + '">' + img(m.image, 'vx-av xs', m.name) + statusDot(m.state === 'offline' ? 'offline' : m.status) + esc(m.name)
                        + (m.rep ? ' <span class="vx-pill rep">★</span>' : '') + (m.world ? ' <small>\uE03D ' + esc(m.world) + '</small>' : '') + '</button>').join('') + '</div>' : '<div class="vx-empty">Keine deiner Freunde ist in dieser Gruppe.</div>');
            };
            if (g.friendsData) show(g.friendsData);
            else { loading(pane, 'Suche deine Freunde in der Gruppe …'); api('group_friends', { id: g.id }).then(d => { g.friendsData = d; show(d); }).catch(fail(pane)); }
            return;
        }
        if (name === 'instances') {
            api('group_instances', { id: g.id }).then(d => {
                pane.innerHTML = d.items.length ? '<div class="vx-inst">' + d.items.map(i => '<div class="vx-inst-card">' + img(i.thumb, 'vx-inst-img', '') + '<div><b><a href="#" data-world="' + esc(i.loc.world || '') + '">' + esc(i.world) + '</a></b><small>' + esc(i.loc.label || '') + ' · ' + i.users + (i.capacity ? '/' + i.capacity : '') + ' Personen</small>'
                    + '<span class="vx-u-btns"><a class="btn btn-sm btn-gold" href="' + esc(launch(i.loc.location || '')) + '">▶ Beitreten</a><button type="button" class="btn btn-sm" data-self="' + esc(i.loc.location || '') + '">\uE008 Selbst-Einladung</button><button title="Instanz ansehen" aria-label="Instanz ansehen" type="button" class="btn btn-sm" data-inst="' + esc(i.loc.location || '') + '">\uE021</button></span></div></div>').join('') + '</div>'
                    : '<div class="vx-empty">Gerade keine offenen Gruppen-Instanzen.</div>';
            }).catch(fail(pane));
            return;
        }
        if (name === 'audit') {
            api('group_audit', { id: g.id }).then(d => {
                pane.innerHTML = d.items.length ? '<div class="vx-feed">' + d.items.map(l => '<div class="vx-feed-row"><time>' + esc(new Date(l.ts).toLocaleString(nxLoc(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + '</time><span class="vx-feed-ic">\uE005</span><span class="vx-feed-txt"><b>' + esc(l.actor) + '</b> ' + esc(l.desc || l.type) + ' <small class="muted">' + esc(l.type) + '</small></span></div>').join('') + '</div>'
                    : '<div class="vx-empty">Keine Einträge.</div>';
            }).catch(fail(pane));
            return;
        }
        const act = { members: 'group_members', requests: 'group_requests', bans: 'group_bans' }[name];
        api(act, { id: g.id, offset: offset || 0 }).then(d => {
            const roleSel = m => can(g, 'group-roles-assign') && g.roles.length ? '<select class="vx-rolesel" data-user="' + esc(m.id) + '" aria-label="Rolle vergeben"><option value="">＋ Rolle</option>' + g.roles.filter(r => !(m.roles || []).includes(r.id)).map(r => '<option value="' + esc(r.id) + '">' + esc(r.name) + '</option>').join('') + '</select>' : '';
            const actions = m => name === 'requests' ? btn('accept', '✓ Aufnehmen', 'btn-gold', m) + btn('reject', '✕ Ablehnen', '', m) + btn('block', '\uE024 Ablehnen + sperren', 'btn-danger', m)
                : name === 'bans' ? btn('unban', 'Bann aufheben', '', m)
                : roleSel(m) + (g.member && can(g, 'group-members-remove') ? btn('kick', 'Entfernen', '', m) : '') + (g.member && can(g, 'group-bans-manage') ? btn('ban', 'Bannen', 'btn-danger', m) : '');
            let h = d.items.length ? d.items.map(m => memberRow(m, actions)).join('') : '<div class="vx-empty">' + ({ members: 'Keine Mitglieder sichtbar.', requests: 'Keine offenen Beitrittsanfragen.', bans: 'Niemand gebannt.' }[name]) + '</div>';
            if (name === 'members' && (offset || d.items.length === 50)) h += '<div class="vx-pager">' + (offset ? '<button type="button" class="btn btn-sm" data-page="' + (offset - 50) + '">‹ Zurück</button>' : '') + (d.items.length === 50 ? '<button type="button" class="btn btn-sm" data-page="' + ((offset || 0) + 50) + '">Weiter ›</button>' : '') + '</div>';
            pane.innerHTML = (name === 'members' ? '<input type="search" class="vx-msearch" placeholder="Mitglieder auf dieser Seite filtern …" aria-label="Mitglieder filtern">' : '') + '<div class="vx-members">' + h + '</div>';
            $$('[data-page]', pane).forEach(b => b.addEventListener('click', () => groupPane('members', +b.dataset.page)));
            const ms = $('.vx-msearch', pane);
            if (ms) ms.addEventListener('input', () => $$('.vx-member', pane).forEach(r => { r.hidden = !r.textContent.toLowerCase().includes(ms.value.toLowerCase()); }));
            $$('.vx-rolesel', pane).forEach(sel => sel.addEventListener('change', () => {
                if (!sel.value) return;
                api('group_role', { id: g.id, user: sel.dataset.user, role: sel.value, on: 1 }).then(r => { toast(r.msg); groupPane('members', offset); }).catch(x => { toast(x.message, true); sel.value = ''; });
            }));
        }).catch(fail(pane));
    }
    $('#groupDetail').addEventListener('click', async e => {
        const b = e.target.closest('[data-gact]');
        if (!b) return;
        e.preventDefault();
        e.stopPropagation();
        const a = b.dataset.gact, who = b.dataset.name;
        const q = { kick: '„' + who + '“ aus der Gruppe entfernen?', ban: '„' + who + '“ aus der Gruppe bannen?', block: 'Anfrage von „' + who + '“ ablehnen und weitere Anfragen sperren?',
                    post_delete: 'Beitrag „' + who + '“ löschen?', unrole: 'Rolle „' + roleName(b.dataset.role) + '“ von „' + who + '“ entziehen?' }[a];
        if (q && !(await UI.confirmAsk(q))) return;
        const map = { accept: ['group_request', { decision: 'accept' }], reject: ['group_request', { decision: 'reject' }], block: ['group_request', { decision: 'reject', block: 1 }],
                      kick: ['group_kick', {}], ban: ['group_ban', {}], unban: ['group_unban', {}], post_delete: ['group_post_delete', { post: b.dataset.post }], unrole: ['group_role', { role: b.dataset.role, on: '' }] };
        b.disabled = true;
        api(map[a][0], Object.assign({ id: group.id, user: b.dataset.user }, map[a][1])).then(r => {
            toast(r.msg || 'Erledigt.');
            if (a === 'post_delete') b.closest('.vx-post').remove(); else if (a === 'unrole') b.closest('.vx-role').remove(); else b.closest('.vx-member').remove();
        }).catch(x => { toast(x.message, true); b.disabled = false; });
    }, true);

    // ---------- Benachrichtigungen (alte API + V2, mit Verlauf) ----------
    let nfView = store.get('nfView', 'open'), nfLabels = {}, nfTimer = null;
    const fileImg = (id, cls) => /^file_[0-9a-f-]{36}$/i.test(id || '') ? '<img class="' + cls + '" src="nexus.php?img=' + encodeURIComponent(id) + '" alt="" loading="lazy">' : '';
    const ago2 = ts => ts ? new Date(ts * 1000).toLocaleString(nxLoc(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    function loadNotifs(cached) {
        const box = $('#notifBox');
        if (!cached) loading(box, 'Hole Benachrichtigungen von VRChat …');
        api('notifications', { view: nfView, type: $('#nfType').value, q: $('#nfQ').value, cached: cached ? 1 : '' }).then(d => {
            loaded.notifs = true;
            nfLabels = d.labels;
            const sel = $('#nfType'), cur = sel.value;
            sel.innerHTML = '<option value="">Alle Arten</option>' + Object.entries(d.types).map(([t, n]) => '<option value="' + esc(t) + '">' + esc((d.labels[t] || ['•', t]).join(' ')) + ' (' + n + ')</option>').join('');
            sel.value = cur;
            const warn = (d.warn || []).map(w => '<div class="vx-error">\uE01E ' + esc(w) + '</div>').join('');
            box.innerHTML = warn + (d.items.length ? '<div class="nf-table"><div class="nf-row nf-head"><span>Zeit</span><span>Art</span><span>Von</span><span>Gruppe</span><span></span><span>Nachricht</span><span>Aktionen</span></div>'
                + d.items.map(n => {
                    const lab = d.labels[n.type] || ['•', n.type];
                    const acts = [];
                    if (n.active && n.src === 'v1' && n.type === 'friendRequest') acts.push('<button type="button" class="nf-a ok" data-nop="accept" title="Annehmen">✓</button>');
                    if (n.active && n.src === 'v1' && n.type === 'requestInvite' && state && state.me.location) acts.push('<button type="button" class="nf-a ok" data-ninvite="' + esc(n.sender_id) + '" title="Einladen">\uE008</button>');
                    if (n.active) n.responses.forEach(r => { if (r.type !== 'delete') acts.push('<button type="button" class="nf-a' + (r.type === 'accept' ? ' ok' : r.type === 'block' || r.type === 'decline' ? ' bad' : '') + '" data-nop="respond" data-rtype="' + esc(r.type) + '" title="' + esc(r.text || d.resp_labels[r.type]) + '">' + esc((d.resp_labels[r.type] || r.type).split(' ')[0]) + '</button>'); });
                    if (n.active && !n.seen) acts.push('<button type="button" class="nf-a" data-nop="see" title="Als gelesen markieren">\uE032</button>');
                    acts.push(n.active ? '<button type="button" class="nf-a" data-nop="delete" title="Bei VRChat entfernen">\uE001</button>' : '<button type="button" class="nf-a" data-nop="forget" title="Aus dem Verlauf löschen">✕</button>');
                    const msg = (n.title && n.message.indexOf(n.title) < 0 ? '<b>' + esc(n.title) + '</b> ' : '') + esc(n.message);
                    return '<div class="nf-row' + (n.seen ? '' : ' unseen') + (n.active ? '' : ' gone') + '" data-nid="' + esc(n.id) + '">'
                        + '<span class="mono small">' + ago2(n.created) + '</span>'
                        + '<span><span class="nf-type">' + esc(lab[0] + ' ' + lab[1]) + '</span></span>'
                        + '<span>' + (n.sender_id ? '<a href="#" data-user="' + esc(n.sender_id) + '">' + esc(n.sender_name) + '</a>' : esc(n.sender_name)) + '</span>'
                        + '<span>' + (n.group_id ? '<a href="#" data-ngroup="' + esc(n.group_id) + '">' + esc(n.group_name || 'Gruppe') + '</a>' : esc(n.group_name)) + '</span>'
                        + '<span>' + (n.image ? img(n.image, 'nf-img', '') : '') + '</span>'
                        + '<span class="nf-msg" title="' + esc(n.message) + '">' + msg + '</span>'
                        + '<span class="nf-acts">' + acts.join('') + '</span></div>';
                }).join('') + '</div>' : '<div class="vx-empty">' + (nfView === 'open' ? 'Keine offenen Benachrichtigungen. \uE071' : 'Noch nichts im Verlauf.') + '</div>');
            $('[data-tab=notifs]').innerHTML = '<span>\uE030</span><em>Benachrichtigungen</em>' + (d.unseen ? ' <b class="vx-badge">' + d.unseen + '</b>' : '');
        }).catch(fail(box));
    }
    const NF_EXTRA = ['news', 'reports'];
    function nfSet(view, cached) {
        nfView = view;
        if (!NF_EXTRA.includes(view)) store.set('nfView', view);   // 3.1: letzte Ansicht merken
        $$('#nfView .chip').forEach(c => c.classList.toggle('on', c.dataset.view === view));
        const extra = NF_EXTRA.includes(view);
        $('#nfCtl').hidden = extra;
        $('#notifBox').hidden = extra;
        $('#nfNews').hidden = view !== 'news';
        $('#nfReports').hidden = view !== 'reports';
        if (view === 'news') { if (!loaded.news) loadNews(); }
        else if (view === 'reports') { if (!loaded.reports) loadReports(); }
        else loadNotifs(cached);
    }
    $('#nfView').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (!b) return; nfSet(b.dataset.view, true); store.set('tabSub', NF_EXTRA.includes(b.dataset.view) ? b.dataset.view : ''); });
    $('#nfType').addEventListener('change', () => loadNotifs(true));
    $('#nfQ').addEventListener('input', () => { clearTimeout(nfTimer); nfTimer = setTimeout(() => loadNotifs(true), 300); });
    $('#nfReload').addEventListener('click', () => loadNotifs(false));
    $('#nfClear').addEventListener('click', async () => { if ((await UI.confirmAsk('Alle Einträge aus dem Verlauf löschen, die es bei VRChat nicht mehr gibt?'))) api('notif_clear').then(r => { toast(r.msg); loadNotifs(true); }).catch(x => toast(x.message, true)); });
    $('#notifBox').addEventListener('click', async e => {
        const g = e.target.closest('[data-ngroup]');
        if (g) { e.preventDefault(); e.stopPropagation(); tab('groups'); openGroup(g.dataset.ngroup); return; }
        const inv = e.target.closest('[data-ninvite]');
        if (inv) { e.stopPropagation(); inv.disabled = true; api('invite', { id: inv.dataset.ninvite }).then(r => toast(r.msg || 'Eingeladen.')).catch(x => { toast(x.message, true); inv.disabled = false; }); return; }
        const b = e.target.closest('[data-nop]');
        if (!b) return;
        e.stopPropagation();
        const row = b.closest('[data-nid]');
        if (b.dataset.rtype === 'block' && !(await UI.confirmAsk('Wirklich blockieren?'))) return;
        b.disabled = true;
        api('notif_act', { id: row.dataset.nid, op: b.dataset.nop, rtype: b.dataset.rtype || '' }).then(r => {
            toast(r.msg || 'Erledigt.');
            if (b.dataset.nop === 'accept') load(true, true);
            loadNotifs(true);
        }).catch(x => { toast(x.message, true); b.disabled = false; });
    }, true);

    // ---------- Shop ----------
    const credits = n => '<span class="sh-cr">◈ ' + num(n) + '</span>';
    const LT = { subscription: 'Abo', permanent: 'Dauerhaft', instant: 'Sofort', duration: 'Zeitlich' };
    const listingCard = l => '<div class="sh-card' + (l.active ? '' : ' off') + '">' + (l.image ? img(l.image, 'sh-img', '') : fileImg(l.image_id, 'sh-img') || '<span class="sh-img vx-noimg">\uE060</span>')
        + '<div class="sh-body"><b>' + esc(l.name) + '</b>' + (l.subtitle ? '<small>' + esc(l.subtitle) + '</small>' : '')
        + '<div class="sh-meta">' + credits(l.price) + (l.vrcplus_price !== null && l.vrcplus_price !== l.price ? ' <span class="sh-plus" title="Preis mit VRC+">VRC+ ' + num(l.vrcplus_price) + '</span>' : '')
        + ' · ' + esc(LT[l.type] || l.type) + (l.duration ? ' · ' + esc(l.duration + ' ' + l.duration_type) : '') + (l.kinds.length ? ' · ' + esc(l.kinds.join(', ')) : '') + '</div>'
        + '<div class="sh-meta">' + (l.seller_id ? 'von <a href="#" data-user="' + esc(l.seller_id) + '">' + esc(l.seller) + '</a>' : esc(l.seller)) + (l.group ? ' · \uE029 ' + esc(l.group) : '') + (l.sold ? ' · ' + num(l.sold) + '× verkauft' : '') + (l.by_vrc ? ' · VRChat' : '') + '</div>'
        + (l.desc ? '<p class="sh-desc">' + esc(l.desc) + '</p>' : '') + '</div></div>';
    // VRChat-Store-Ansicht: Banner-Regale + Artikelkarten (Kaufen bewusst nur in VRChat / auf der Website)
    const ITEM = { portal: 'Portal', prop: 'Prop', bundle: 'Bundle', accessory: 'Accessoire', accessories: 'Accessoire', loadingscreen: 'Ladebildschirm', loading_screen: 'Ladebildschirm', emoji: 'Emoji', sticker: 'Sticker',
        avatar: 'Avatar', udon: 'Welt-Inhalt', 'welt-inhalt': 'Welt-Inhalt', inventar: 'Inventar', inventory: 'Inventar', begleiter: 'Begleiter', companion: 'Begleiter', drone: 'Drohne', pen: 'Stift', effect: 'Effekt', print: 'Print' };
    const itemLabel = l => (l.items && l.items.length ? l.items : (l.kinds || []).map(k => k.toLowerCase())).map(t => ITEM[t] || t.replace(/[_-]/g, ' ').replace(/^./, c => c.toUpperCase())).join(' · ') || (LT[l.type] || l.type);
    function leftTxt(end) {
        const ms = Date.parse(end) - Date.now();
        if (!end || isNaN(ms) || ms <= 0) return '';
        const d = Math.floor(ms / 86400000);
        return d >= 1 ? 'Noch ' + d + ' Tage' : 'Noch ' + Math.max(1, Math.floor(ms / 3600000)) + ' Std.';
    }
    const STORE_WEB = 'https://vrchat.com/home/marketplace';
    const buyUrl = l => l.seller_id && !l.by_vrc ? 'https://vrchat.com/home/user/' + encodeURIComponent(l.seller_id) : STORE_WEB;
    const cssUrl = u => { try { return new URL(pic(u), location.href).href.replace(/["'()\\\s]/g, ''); } catch (e) { return ''; } };   // absolut, sonst löst CSS den Pfad relativ zur Stylesheet-Datei auf
    let storeIdx = {}, savedData = { items: [], shops: [] };
    const savedIds = { items: new Set(), shops: new Set() };
    function setSaved(d) {
        savedData = { items: d.items || [], shops: d.shops || [] };
        savedIds.items = new Set(savedData.items.map(x => x.id)); savedIds.shops = new Set(savedData.shops.map(x => x.target));
        renderSaved();
    }
    function loadSaved() { return api('shop_saved').then(setSaved).catch(() => {}); }
    function renderSaved() {
        const box = $('#shopSaved');
        if (!box) return;
        const { items, shops } = savedData;
        box.innerHTML = items.length || shops.length ? '<div class="st-head"><h3>★ Gemerkt</h3><span class="vx-small">' + items.length + ' Artikel · ' + shops.length + ' Shops</span></div>'
            + (shops.length ? '<div class="st-shops">' + shops.map(x => '<span class="st-shopchip"><button type="button" class="chip" data-stshop="' + esc(x.target) + '">\uE060 ' + esc(x.title) + '</button><button type="button" class="st-x" data-stunshop="' + esc(x.target) + '" title="Nicht mehr merken">✕</button></span>').join('') + '</div>' : '')
            + (items.length ? '<div class="st-grid">' + items.map(storeCard).join('') + '</div>' : '') : '';
    }
    function openShop(target) {
        openModal('<div class="vx-loading">Lade Angebote …</div>');
        return api('shop_browse', { target }).then(d => {
            const fav = savedIds.shops.has(d.target);
            shopPopup = '<div class="st-pop" data-sttarget="' + esc(d.target || '') + '" data-sttitle="' + esc(d.title) + '"><h2>\uE060 ' + esc(d.title) + (d.seller ? ' <small class="vx-small">von ' + esc(d.seller) + '</small>' : '')
                + (d.target ? ' <button type="button" class="btn btn-sm st-favshop' + (fav ? ' btn-gold' : '') + '" data-stsaveshop>' + (fav ? '★ Gemerkt' : '☆ Shop merken') + '</button>' : '') + '</h2>'
                + (d.shelves.some(s => s.listings.length) ? d.shelves.filter(s => s.listings.length).map(sh => storeShelf(Object.assign({}, sh, { listings: sh.listings.map(l => Object.assign({ shop: d.title }, l)) }))).join('') : '<div class="vx-empty">Keine Angebote gefunden.</div>') + '</div>';
            openModal(shopPopup);
        }).catch(x => openModal('<div class="vx-error">\uE01E ' + esc(x.message) + '</div>'));
    }
    function toggleSave(kind, data, btn) {
        if (btn) btn.disabled = true;
        return api('shop_save', { kind, data: JSON.stringify(data) }).then(d => {
            toast(d.msg); setSaved(d);
            // Knöpfe überall (Store, Gemerkt, Popup) auf den neuen Stand bringen
            $$('[data-stfav]').forEach(b => { const on = savedIds.items.has(b.dataset.stfav); b.classList.toggle('on', on); b.textContent = on ? '★' : '☆'; b.title = on ? 'Nicht mehr merken' : 'Merken'; });
            const pop = document.querySelector('.st-pop');
            if (pop) { const on = savedIds.shops.has(pop.dataset.sttarget), b = pop.querySelector('[data-stsaveshop]'); if (b) { b.classList.toggle('btn-gold', on); b.textContent = on ? '★ Gemerkt' : '☆ Shop merken'; } shopPopup = pop.parentNode ? pop.outerHTML : shopPopup; }
        }).catch(x => toast(x.message, true)).finally(() => { if (btn) btn.disabled = false; });
    }
    const storeCard = l => {
        storeIdx[l.id] = l;
        const left = leftTxt(l.ends), plus = l.vrcplus_price !== null && l.vrcplus_price !== l.price;
        const fav = savedIds.items.has(l.id);
        return '<div class="st-card' + (l.active === false ? ' off' : '') + '"><button type="button" class="st-fav' + (fav ? ' on' : '') + '" data-stfav="' + esc(l.id) + '" title="' + (fav ? 'Nicht mehr merken' : 'Merken') + '">' + (fav ? '★' : '☆') + '</button><button type="button" class="st-pic" data-stl="' + esc(l.id) + '" title="Details">' + (l.image ? img(l.image, 'st-img', '') : fileImg(l.image_id, 'st-img') || '<span class="st-img vx-noimg">\uE060</span>')
            + (left ? '<span class="st-left">\uE02A ' + esc(left) + '</span>' : '') + '</button>'
            + '<div class="st-info"><b data-no-i18n title="' + esc(l.name) + '">' + esc(l.name) + '</b><small>' + esc(itemLabel(l)) + '</small>'
            + '<div class="st-price">' + credits(l.price) + (plus ? ' <span class="st-plus">· ' + num(l.vrcplus_price) + ' mit VRC+</span>' : '') + '</div>'
            + '<a class="btn btn-sm btn-gold st-buy" href="' + esc(buyUrl(l)) + '" target="_blank" rel="noopener noreferrer" title="Kaufen geht nur in VRChat oder auf der VRChat-Website">Kaufen ↗</a></div></div>';
    };
    const storeShelf = s => '<section class="st-shelf">' + (s.title || s.banner ? '<div class="st-banner' + (s.banner ? ' pic' : '') + '"' + (s.banner || (s.listings[0] && s.listings[0].image) ? ' style="--st-bg:url(' + cssUrl(s.banner || s.listings[0].image) + ')"' : '') + '><div><h3>' + esc(s.title || 'Angebote') + '</h3>' + (s.desc ? '<p>' + esc(s.desc) + '</p>' : '') + '</div><span class="st-count">' + s.listings.length + ' Artikel</span></div>' : '')
        + '<div class="st-grid">' + s.listings.map(storeCard).join('') + '</div></section>';
    let storeData = null;
    const ST_SORT = { '': 'Empfohlen', ends: 'Endet bald', cheap: 'Preis aufsteigend', pricey: 'Preis absteigend', name: 'Name A–Z' };
    function loadStore() {
        const box = $('#shopStore');
        if (!box) return;
        loading(box, 'Lade VRChat-Store …');
        api('shop_store').then(d => { storeData = d; renderStore(); }).catch(fail(box));
    }
    function storeFilter(list, q, sort) {
        const ql = q.toLowerCase();
        let l = list.filter(x => !ql || [x.name, x.subtitle, x.seller, itemLabel(x)].join(' ').toLowerCase().includes(ql));
        const end = x => { const t = Date.parse(x.ends); return isNaN(t) || t < Date.now() ? Infinity : t; };
        if (sort === 'ends') l = l.slice().sort((a, b) => end(a) - end(b));
        if (sort === 'cheap') l = l.slice().sort((a, b) => a.price - b.price);
        if (sort === 'pricey') l = l.slice().sort((a, b) => b.price - a.price);
        if (sort === 'name') l = l.slice().sort((a, b) => a.name.localeCompare(b.name));
        return l;
    }
    function renderStore() {
        const box = $('#shopStore'), d = storeData;
        if (!box || !d) return;
        const q = (($('#stQ') || {}).value || '').trim(), sort = ($('#stSort') || {}).value || '';
        const shelves = (d.shelves || []).map(s => Object.assign({}, s, { listings: storeFilter(s.listings, q, sort) })).filter(s => s.listings.length);
        const total = (d.shelves || []).reduce((n, s) => n + s.listings.length, 0);
        const head = $('#stHead');
        if (!head) box.innerHTML = '<div class="st-head" id="stHead"><h3>\uE03E ' + esc(d.found ? d.title || 'VRChat-Store' : 'VRChat-Store') + '</h3><button type="button" class="btn btn-sm" id="storeReload" title="Neu laden">⟳</button>'
            + (total ? '<input type="search" id="stQ" placeholder="Im Store suchen …"><select id="stSort">' + Object.entries(ST_SORT).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select>' : '')
            + '<a class="nc-link" href="' + STORE_WEB + '" target="_blank" rel="noopener noreferrer">Store auf vrchat.com ↗</a></div><div id="stBody"></div>';
        $('#stBody').innerHTML = shelves.length ? shelves.map(storeShelf).join('')
            : '<div class="vx-empty">' + (q ? 'Nichts gefunden – anderen Suchbegriff versuchen.' : d.found ? 'Im Store ist gerade nichts.' : 'Der offizielle Store wurde nicht gefunden. Trage die Store-ID (esto_…) unter Einstellungen → Soziales → Shop ein oder gib sie unten bei „Shop ansehen“ ein.') + '</div>';
    }
    let stTimer = null;
    document.addEventListener('input', e => { if (e.target.id === 'stQ') { clearTimeout(stTimer); stTimer = setTimeout(renderStore, 200); } });
    document.addEventListener('change', e => { if (e.target.id === 'stSort') renderStore(); });
    document.addEventListener('click', e => {
        if (e.target.closest('#storeReload')) return loadStore();
        const fv = e.target.closest('[data-stfav]');
        if (fv) { const l = storeIdx[fv.dataset.stfav] || savedData.items.find(x => x.id === fv.dataset.stfav); if (l) toggleSave('item', Object.assign({ shop: l.shop || (l.by_vrc ? 'VRChat Store' : l.seller) }, l), fv); return; }
        if (e.target.closest('[data-stsaveshop]')) { const pop = e.target.closest('.st-pop'); return toggleSave('shop', { target: pop.dataset.sttarget, title: pop.dataset.sttitle }, e.target.closest('button')); }
        const so = e.target.closest('[data-stshop]');
        if (so) return openShop(so.dataset.stshop);
        const su = e.target.closest('[data-stunshop]');
        if (su) { const x = savedData.shops.find(y => y.target === su.dataset.stunshop); return toggleSave('shop', { target: su.dataset.stunshop, title: x ? x.title : '' }, su); }
        if (e.target.closest('[data-stback]') && shopPopup) return openModal(shopPopup);
        const p = e.target.closest('[data-stl]');
        if (!p) return;
        const l = storeIdx[p.dataset.stl];
        if (!l) return;
        const left = leftTxt(l.ends), fromPop = !!p.closest('.st-pop');
        openModal((fromPop ? '<button type="button" class="btn btn-sm" data-stback>← Zurück zum Shop</button>' : '') + (l.image ? img(l.image, 'vx-zoom', '') : fileImg(l.image_id, 'vx-zoom')) + '<h2>' + esc(l.name) + '</h2>' + (l.subtitle ? '<p class="vx-small">' + esc(l.subtitle) + '</p>' : '')
            + '<p>' + credits(l.price) + (l.vrcplus_price !== null && l.vrcplus_price !== l.price ? ' · <span class="st-plus">' + num(l.vrcplus_price) + ' mit VRC+</span>' : '') + ' · ' + esc(itemLabel(l)) + (left ? ' · \uE02A ' + esc(left) : '') + '</p>'
            + (l.desc ? '<p class="sh-desc" style="max-height:none">' + esc(l.desc) + '</p>' : '')
            + '<p class="vx-small">' + (l.seller ? 'von ' + (l.seller_id ? '<a href="#" data-user="' + esc(l.seller_id) + '">' + esc(l.seller) + '</a>' : esc(l.seller)) : '') + (l.by_vrc ? ' · VRChat' : '') + (l.sold ? ' · ' + num(l.sold) + '× verkauft' : '') + '</p>'
            + '<p><a class="btn btn-sm btn-gold" href="' + esc(buyUrl(l)) + '" target="_blank" rel="noopener noreferrer">Kaufen ↗</a> <span class="vx-small">Kaufen geht bewusst nur in VRChat oder auf der VRChat-Website.</span></p>');
    });
    function loadShop() {
        const box = $('#shopBox');
        loading(box, 'Lade Shop-Konto …');
        api('shop').then(d => {
            loaded.shop = true;
            const active = d.subs.filter(s => s.active);
            box.innerHTML = '<div class="sh-kpis">'
                + '<div class="sh-kpi"><span>◈</span><b>' + (d.balance === null ? '–' : num(d.balance)) + '</b><small>VRChat Credits</small></div>'
                + '<div class="sh-kpi"><span>\uE064</span><b>' + (active.length ? 'aktiv' : 'kein Abo') + '</b><small>' + (active.length ? esc(active.map(s => s.name).join(', ')) + (active[0].expires ? ' · bis ' + esc(isoDate(active[0].expires)) : '') : 'VRC+') + '</small></div>'
                + '<div class="sh-kpi"><span>\uE071</span><b>' + num(d.licenses) + '</b><small>aktive Lizenzen</small></div>'
                + '<div class="sh-kpi"><span>\uE044</span><b>' + num(d.purchases.length) + '</b><small>Käufe</small></div>'
                + '<div class="sh-kpi"><span>\uE050</span><b>' + num(d.listings.length) + '</b><small>eigene Angebote</small></div></div>'
                + (d.errors.length ? '<div class="vx-note small">\uE021 Nicht verfügbar: ' + esc(d.errors.join(' · ')) + '</div>' : '')
                + '<p class="muted small">Kaufen geht bewusst nur im <a href="https://vrchat.com/home/marketplace" target="_blank" rel="noopener noreferrer">VRChat-Marktplatz</a> – hier kannst du alles in Ruhe ansehen.</p>'
                + '<div id="shopSaved"></div><div id="shopStore"></div>'
                + (d.subs.length ? '<div class="vx-sec" data-card="abos"><h3>\uE064 Abos</h3><div class="sh-list">' + d.subs.map(s => '<div class="sh-row"><b>' + esc(s.name) + '</b><span>' + (s.active ? '\uE100 aktiv' : '\uE105 ' + esc(s.status || 'beendet')) + '</span><span class="muted small">'
                    + esc([({ year: 'jährlich', month: 'monatlich' })[s.period] || s.period, s.store, s.gift ? 'Geschenk' : '', s.starts ? 'seit ' + isoDate(s.starts) : '', s.expires ? 'bis ' + isoDate(s.expires) : ''].filter(Boolean).join(' · ')) + '</span></div>').join('') + '</div></div>' : '')
                + '<div class="vx-sec" data-card="kaeufe"><h3>\uE044 Meine Käufe</h3>' + (d.purchases.length ? '<div class="sh-list">' + d.purchases.map(p => '<div class="sh-row">' + (fileImg(p.image_id, 'sh-thumb') || '<span class="sh-thumb vx-noimg">\uE060</span>')
                    + '<b>' + esc(p.name) + (p.subtitle ? ' <small>' + esc(p.subtitle) + '</small>' : '') + '</b><span>' + credits(p.price) + '</span><span class="muted small">' + esc(isoDate(p.date))
                    + (p.seller ? ' · von <a href="#" data-user="' + esc(p.seller_id) + '">' + esc(p.seller) + '</a>' : '') + (p.gift ? ' · \uE062 ' + esc(p.receiver ? 'an ' + p.receiver : 'Geschenk') : '')
                    + (p.end ? ' · bis ' + esc(isoDate(p.end)) : '') + (p.recurs ? ' · verlängert sich' : '') + (p.active ? '' : ' · abgelaufen') + '</span></div>').join('') + '</div>' : '<div class="vx-empty">Noch nichts gekauft.</div>') + '</div>'
                + (d.listings.length ? '<div class="vx-sec" data-card="angebote"><h3>\uE050 Meine Angebote</h3><div class="sh-grid">' + d.listings.map(listingCard).join('') + '</div></div>' : '');
            renderSaved(); loadSaved().then(loadStore);
        }).catch(fail(box));
    }
    let shopPopup = '';   // Inhalt des Shop-Popups (für „← Zurück“ aus der Artikel-Ansicht)
    $('#shopForm').addEventListener('submit', e => {
        e.preventDefault();
        const btn = e.target.querySelector('button');
        btn.disabled = true;
        openShop(e.target.target.value).finally(() => { btn.disabled = false; });
    });

    // ---------- VRChat weltweit ----------
    let gDays = 1, hotHtml = '';
    function sparkPath(series, w, h) {
        if (series.length < 2) return '';
        const t0 = series[0][0], t1 = series[series.length - 1][0], vals = series.map(s => s[1]);
        const lo = Math.min(...vals) * 0.97, hi = Math.max(...vals) * 1.01 || 1;
        return series.map((s, i) => (i ? 'L' : 'M') + ((s[0] - t0) / Math.max(1, t1 - t0) * w).toFixed(1) + ' ' + (h - (s[1] - lo) / Math.max(1, hi - lo) * h).toFixed(1)).join(' ');
    }
    function loadGlobal() {
        const box = $('#globalBox');
        if (!box.innerHTML) loading(box, 'Frage VRChat …');
        api('global_stats', { days: gDays }).then(d => {
            const diff = d.yesterday ? Math.round((d.now - d.yesterday) / d.yesterday * 100) : null;
            const W = 900, H = 160, path = sparkPath(d.series, W, H);
            const days = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
            const hv = d.heat.flat().filter(v => v !== null), hmax = Math.max(1, ...hv), hmin = hv.length ? Math.min(...hv) : 0;
            const fr = d.friends || { n: 0, online: 0 };
            box.innerHTML = '<div class="sh-kpis">'
                + '<div class="sh-kpi big"><span>\uE03D</span><b>' + (d.now === null ? '–' : num(d.now)) + '</b><small>gerade in VRChat' + (diff !== null ? ' · <span class="' + (diff >= 0 ? 'up' : 'down') + '">' + (diff >= 0 ? '▲ +' : '▼ ') + diff + ' % zu gestern</span>' : '') + '</small></div>'
                + '<div class="sh-kpi"><span>\uE055</span><b>' + (d.max === null ? '–' : num(d.max)) + '</b><small>Spitze (' + (gDays === 1 ? '24 Std.' : gDays + ' Tage') + ')</small></div>'
                + '<div class="sh-kpi"><span>\uE055</span><b>' + (d.min === null ? '–' : num(d.min)) + '</b><small>Tiefstwert</small></div>'
                + '<div class="sh-kpi"><span>⌀</span><b>' + (d.avg === null ? '–' : num(d.avg)) + '</b><small>Durchschnitt</small></div>'
                + '<div class="sh-kpi"><span>\uE063</span><b>' + (d.record ? num(d.record.online) : '–') + '</b><small>Rekord' + (d.record ? ' · ' + ago2(d.record.ts) : '') + '</small></div>'
                + '<div class="sh-kpi"><span>\uE03A</span><b>' + num(fr.online) + ' / ' + num(fr.n) + '</b><small>deiner Freund*innen im Spiel</small></div></div>'
                + '<div class="vx-sec" data-card="spieler-online"><h3>Spieler online <span class="chips gl-days">' + [[1, '24 Std.'], [7, '7 Tage'], [30, '30 Tage'], [365, '1 Jahr']].map(([v, l]) => '<button type="button" class="chip' + (v === gDays ? ' on' : '') + '" data-gdays="' + v + '">' + l + '</button>').join('') + '</span></h3>'
                + (path ? '<svg class="gl-chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"><path d="' + path + ' L' + W + ' ' + H + ' L0 ' + H + ' Z" class="gl-area"/><path d="' + path + '" class="gl-line"/></svg>'
                    + '<div class="gl-axis"><span>' + ago2(d.series[0][0]) + '</span><span>' + d.samples + ' Messpunkte</span><span>' + ago2(d.series[d.series.length - 1][0]) + '</span></div>'
                    : '<div class="vx-empty">Noch zu wenige Messpunkte – ' + (window.VRCX.app ? 'VRC Nexus misst alle 15 Minuten, solange die App läuft.' : 'das Dashboard misst alle 10–15 Minuten (Aufgabenplaner „VRChat-Spielerzahl“).') + ' Morgen gibt es hier eine Kurve.</div>')
                + '</div>'
                + (hv.length > 5 ? '<div class="vx-sec" data-card="wochentag-uhrzeit"><h3>⌀ Spieler je Wochentag & Uhrzeit <small>seit ' + new Date(d.since * 1000).toLocaleDateString(nxLoc()) + '</small></h3><div class="gl-heat"><span></span>'
                    + Array.from({ length: 24 }, (_, h) => '<span class="gl-h">' + (h % 3 ? '' : h) + '</span>').join('')
                    + d.heat.map((row, i) => '<span class="gl-d">' + days[i] + '</span>' + row.map((v, h) => '<i title="' + days[i] + ' ' + h + ' Uhr: ' + (v === null ? 'keine Daten' : num(v)) + '" style="opacity:' + (v === null ? 0.06 : (0.15 + 0.85 * (v - hmin) / Math.max(1, hmax - hmin)).toFixed(2)) + '"></i>').join('')).join('')
                    + '</div></div>' : '')
                + '<div class="vx-sec" data-card="beliebte-welten"><h3>\uE066 Gerade beliebte Welten</h3><div id="hotWorlds">' + (hotHtml || '') + '</div></div>';
        }).catch(fail(box));
        if (!loaded.hot) api('hot_worlds').then(d => {
            loaded.hot = true;
            const hw = $('#hotWorlds');
            hotHtml = d.worlds.length ? '<div class="gl-worlds">' + d.worlds.map((w, i) => '<a href="#" class="gl-w" data-world="' + esc(w.id) + '">' + img(w.thumb, 'gl-wimg', '') + '<span class="gl-rank">' + (i + 1) + '</span><b>' + esc(w.name) + '</b><small>\uE03A ' + num(w.occupants) + ' · \uE02E ' + num(w.favorites) + ' · von ' + esc(w.author) + '</small></a>').join('') + '</div>' : '<div class="vx-empty">Keine Daten.</div>';
            if (hw) hw.innerHTML = hotHtml;
        }).catch(fail($('#hotWorlds') || box));
    }
    $('#globalBox').addEventListener('click', e => { const b = e.target.closest('[data-gdays]'); if (b) { gDays = +b.dataset.gdays; loadGlobal(); } });

    // ---------- Moderation ----------
    const MT = { block: '\uE024 Blockiert', mute: '\uE04A Stummgeschaltet', unmute: '\uE049 Immer hören', hideAvatar: '\uE033 Avatar ausgeblendet', showAvatar: '\uE032 Avatar immer zeigen', interactOff: '\uE024 Interaktion aus', interactOn: '\uE03A Interaktion an', muteChat: '\uE03F Chat stumm' };
    function loadModeration() {
        const box = $('#modBox');
        loading(box);
        api('moderations').then(d => {
            const by = {};
            d.items.forEach(m => { (by[m.type] = by[m.type] || []).push(m); });
            box.innerHTML = d.items.length ? Object.entries(by).map(([t, list]) => '<div class="vx-sec" data-card="' + esc(t) + '"><h3>' + esc(MT[t] || t) + ' <small>' + list.length + '</small></h3><div class="vx-members">'
                + list.map(m => '<div class="vx-member"><a href="#" data-user="' + esc(m.user) + '">' + esc(m.name) + '</a><small>' + esc(isoDT(m.created)) + '</small><span class="vx-m-acts"><button type="button" class="btn btn-sm" data-mact="' + esc(t) + '" data-user="' + esc(m.user) + '">Aufheben</button></span></div>').join('')
                + '</div></div>').join('') : '<div class="vx-empty">Keine Moderationen – du hast niemanden blockiert oder stummgeschaltet.</div>';
        }).catch(fail(box));
    }
    $('#modBox').addEventListener('click', e => {
        const b = e.target.closest('[data-mact]');
        if (!b) return;
        e.stopPropagation();
        b.disabled = true;
        api('unmoderate', { user: b.dataset.user, type: b.dataset.mact }).then(r => { toast(r.msg); b.closest('.vx-member').remove(); }).catch(x => { toast(x.message, true); b.disabled = false; });
    }, true);

    // ---------- Suche ----------
    var searchKind = 'users';   // var: tab() kann schon vor dieser Zeile laufen
    /** 3.4: Avatar-Suche unter 🔍 Suche – der vorhandene Avatar-Bereich (Suche, Treffer, Sortierung, Anziehen) wird dorthin umgehängt */
    function avPark(intoSearch) {
        const host = $('#searchAvHost'), pane = $('[data-pane="avatars"]');
        if (!host || !pane) return;
        const from = intoSearch ? pane : host, to = intoSearch ? host : pane;
        [...from.children].forEach(k => to.appendChild(k));
        host.hidden = !intoSearch;
        $('#searchForm').classList.toggle('av-mode', !!intoSearch);
        $('#searchBox').hidden = !!intoSearch;
        if (intoSearch && avatarKind !== 'search') loadAvatars('search');
    }
    $('#searchKinds').addEventListener('click', e => { const c = e.target.closest('[data-kind]'); if (!c) return; searchKind = c.dataset.kind; $$('#searchKinds .chip').forEach(x => x.classList.toggle('on', x === c)); avPark(searchKind === 'avatars'); if (searchKind === 'avatars') { const q = $('#avDbForm [name=q]'); if (q) q.focus(); } else $('#userSearch').focus(); });
    $('#searchForm').addEventListener('submit', e => {
        e.preventDefault();
        const box = $('#searchBox'), q = $('#userSearch').value;
        loading(box, 'Suche …');
        if (searchKind === 'worlds') { api('worlds', { kind: 'search', q }).then(d => { box.innerHTML = d.worlds.length ? '<div class="vx-cards">' + d.worlds.map(worldCard).join('') + '</div>' : '<div class="vx-empty">Keine Welten gefunden.</div>'; }).catch(fail(box)); return; }
        if (searchKind === 'groups') {
            api('group_search', { q }).then(d => { box.innerHTML = d.groups.length ? '<div class="vx-groups">' + d.groups.map(g => '<button type="button" class="vx-group" data-opengroup="' + esc(g.id) + '">' + img(g.icon, 'vx-g-icon', '') + '<span><b>' + esc(g.name) + '</b><small>' + esc(g.short) + ' · ' + g.members + ' Mitglieder</small></span></button>').join('') + '</div>' : '<div class="vx-empty">Keine Gruppen gefunden.</div>'; }).catch(fail(box));
            return;
        }
        api('search', { q }).then(d => {
            box.innerHTML = d.users.length ? '<div class="vx-grid">' + d.users.map(u => '<div class="vx-friend" data-user="' + esc(u.id) + '" tabindex="0" role="button">' + img(u.image, 'vx-av', u.name)
                + '<span class="vx-f-main"><span class="vx-f-name">' + statusDot(u.status) + '<b style="color:' + esc(tcol(u)) + '">' + esc(u.name) + '</b>' + (u.is_friend ? ' \uE03A' : '') + '</span><span class="vx-f-sd">' + esc(u.trust[0]) + (u.status_desc ? ' · ' + esc(u.status_desc) : '') + '</span></span></div>').join('') + '</div>'
                : '<div class="vx-empty">Niemanden gefunden.</div>';
        }).catch(fail(box));
    });

    // ---------- Konto ----------
    $('#statusForm').addEventListener('input', e => { e.currentTarget.dataset.touched = '1'; });
    $('#statusForm').addEventListener('submit', e => {
        e.preventDefault();
        const f = e.target;
        api('status', { status: (f.querySelector('input[name=status]:checked') || {}).value || 'active', desc: f.desc.value })
            .then(r => { toast(r.msg); delete f.dataset.touched; load(true, true); }).catch(x => toast(x.message, true));
    });
    function renderPresets() {
        $('#statusPresets').innerHTML = (prefs.presets || []).map((p, i) => '<span class="chip vx-preset" data-preset="' + i + '">' + statusDot(p.status) + esc(p.desc || (ST[p.status] || {}).label) + ' <button type="button" data-predel="' + i + '" title="Vorlage löschen">×</button></span>').join('');
    }
    $('#presetSave').addEventListener('click', () => {
        const f = $('#statusForm'), s = (f.querySelector('input[name=status]:checked') || {}).value || 'active';
        prefs.presets = (prefs.presets || []).filter(p => !(p.status === s && p.desc === f.desc.value)).concat([{ status: s, desc: f.desc.value }]).slice(-8);
        store.set('prefs', prefs); renderPresets(); toast('Vorlage gespeichert.');
    });
    $('#statusPresets').addEventListener('click', e => {
        const d = e.target.closest('[data-predel]');
        if (d) { prefs.presets.splice(+d.dataset.predel, 1); store.set('prefs', prefs); renderPresets(); return; }
        const p = e.target.closest('[data-preset]');
        if (!p) return;
        const v = prefs.presets[+p.dataset.preset], f = $('#statusForm');
        const r = f.querySelector('input[value="' + CSS.escape(v.status) + '"]'); if (r) r.checked = true;
        f.desc.value = v.desc; f.dataset.touched = '1';
        f.requestSubmit();
    });
    let profFetched = false;
    function fillProfile() {
        const f = $('#profileForm');
        if (f.dataset.touched) return;
        f.pronouns.value = state.me.pronouns || '';
        f.bio.value = state.me.bio || '';
        $$('input[name="links[]"]', f).forEach((i, k) => { i.value = (state.me.links || [])[k] || ''; });
        // Bio & Links fehlen in den Kontodaten von VRChat → einmal aus dem öffentlichen Profil holen
        if (!profFetched && !state.me.bio && !(state.me.links || []).length) {
            profFetched = true;
            api('profile_get').then(p => {
                Object.assign(state.me, { bio: p.bio, links: p.links, pronouns: p.pronouns || state.me.pronouns });
                if (f.dataset.touched) return;
                f.pronouns.value = state.me.pronouns || '';
                f.bio.value = p.bio || '';
                $$('input[name="links[]"]', f).forEach((i, k) => { i.value = p.links[k] || ''; });
            }).catch(() => { profFetched = false; });
        }
    }
    $('#profileForm').addEventListener('input', e => { e.currentTarget.dataset.touched = '1'; });
    $('#profileForm').addEventListener('submit', e => {
        e.preventDefault();
        const f = e.target;
        api('profile_save', { pronouns: f.pronouns.value, bio: f.bio.value, links: $$('input[name="links[]"]', f).map(i => i.value) }).then(r => { toast(r.msg); delete f.dataset.touched; load(false); }).catch(x => toast(x.message, true));
    });
    const pf = $('#prefsForm');
    pf.notify.value = prefs.notify; pf.notify_offline.checked = !!prefs.notify_offline; pf.notify_gps.checked = !!prefs.notify_gps; pf.sound.checked = !!prefs.sound; pf.interval.value = String(prefs.interval || 60); pf.clipwatch.checked = !!prefs.clipwatch;
    if (window.GenderMode) pf.gender.value = window.GenderMode.get(); else setTimeout(() => { if (window.GenderMode) pf.gender.value = window.GenderMode.get(); }, 500);
    pf.gender.addEventListener('change', e => { e.stopPropagation(); if (window.GenderMode) window.GenderMode.set(pf.gender.value); });
    pf.addEventListener('change', () => {
        Object.assign(prefs, { notify: pf.notify.value, notify_offline: pf.notify_offline.checked, notify_gps: pf.notify_gps.checked, sound: pf.sound.checked, interval: +pf.interval.value, clipwatch: pf.clipwatch.checked });
        if (prefs.clipwatch && navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().catch(() => {});
        store.set('prefs', prefs);
        if (prefs.notify !== 'off' && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
        schedule();
        toast('Gespeichert.');
    });
    $('#notifyTest').addEventListener('click', () => {
        if (!('Notification' in window)) return toast('Dieser Browser kann keine Benachrichtigungen.', true);
        Notification.requestPermission().then(p => { if (p === 'granted') notify('VRC Nexus', 'So sehen Benachrichtigungen aus 🐾'); else toast('Benachrichtigungen sind im Browser blockiert.', true); });
    });
    /** 🚪 Abmelden – Knopf im Konto-Bereich und ⏻ am eigenen Profil oben rechts */
    const doLogout = async () => { if ((await UI.confirmAsk('Von VRChat abmelden? Freunde, Verlauf und Notizen bleiben auf diesem Gerät gespeichert.'))) api('logout').then(() => location.reload()).catch(x => toast(x.message, true)); };
    if ($('#logoutBtn')) $('#logoutBtn').addEventListener('click', doLogout);
    document.addEventListener('click', e => { if (e.target.closest('.vx-logout')) { e.preventDefault(); e.stopPropagation(); doLogout(); } }, true);

    // ---------- Gruppen-Moderation im Profil ----------
    const gcan = (g, p) => g.perms.includes('*') || g.perms.includes(p);
    function loadUserMutual(u) {
        const box = $('#uMutual');
        if (!box) return;
        api('user_mutuals', { id: u.id }).then(d => {
            const fr = d.friends || [], gr = d.groups || [];
            const chip = m => '<button type="button" class="vx-mchip" data-user="' + esc(m.id) + '">' + img(m.image, 'vx-av xs', m.name) + statusDot(m.state === 'offline' ? 'offline' : (m.status || 'offline')) + esc(m.name) + '</button>';
            box.innerHTML = '<div class="vx-small">\uE03A <b>' + fr.length + '</b> gemeinsame Freunde' + (d.friends_error ? ' <span class="muted">(' + esc(d.friends_error) + ')</span>' : '') + '</div>'
                + (fr.length ? '<div class="vx-mchips">' + fr.slice(0, 40).map(chip).join('') + (fr.length > 40 ? '<span class="vx-small">… und ' + (fr.length - 40) + ' weitere</span>' : '') + '</div>' : '')
                + '<div class="vx-small" style="margin-top:6px">\uE029 <b>' + gr.length + '</b> gemeinsame Gruppen</div>'
                + (gr.length ? '<div class="vx-mchips">' + gr.map(g => '<button type="button" class="vx-mchip" data-opengroup="' + esc(g.id) + '">' + img(g.icon, 'vx-av xs', g.name) + esc(g.name) + (g.members ? ' <small>' + g.members + '</small>' : '') + '</button>').join('') + '</div>' : '');
        }).catch(x => { box.innerHTML = '<div class="vx-small muted">' + esc(x.message) + '</div>'; });
    }
    function loadUserMod(u) {
        const box = $('#uMod');
        if (!box) return;
        api('user_mod', { id: u.id }).then(d => {
            if (!d.groups.length) { const sec = $('#uModSec'); if (sec) sec.parentNode.removeChild(sec); return; }
            // 8.6: jede Gruppe aufklappbar – zugeklappt nur Bild, Name, Mitglied seit + Rollen-Kurzinfo; Knöpfe erst nach dem Aufklappen
            const open = new Set([...box.querySelectorAll('details.vx-umod[open]')].map(x => x.dataset.g));
            const cnt = $('#uModSec .vx-umod-n'); if (cnt) cnt.textContent = d.groups.length;
            // 9.3: nur EINE Gruppe zeigen (bevorzugt eine, in der die Person Mitglied ist); die anderen über die Auswahl darüber
            const cur = d.groups.some(g => g.id === box.dataset.cur) ? box.dataset.cur : ((d.groups.find(g => g.member) || d.groups[0]).id);
            box.dataset.cur = cur;
            // 9.5.3: EIN Bedienelement – die Karte zeigt die gewählte Gruppe (Bild, Name, Mitglied seit); aufgeklappt stehen oben die anderen Gruppen zur Wahl und darunter die Moderations-Aktionen (kein zusätzliches Auswahlfeld mehr)
            const sw = d.groups.length > 1 ? '<div class="vx-umod-sw" role="group" aria-label="Gruppe wählen">' + d.groups.map(g2 => '<button type="button" class="vx-umod-opt" data-umodsel="' + esc(g2.id) + '" aria-pressed="' + (g2.id === cur ? 'true' : 'false') + '">' + img(g2.icon, 'vx-g-icon xs', '') + '<span>' + esc(g2.name) + '</span>' + (g2.member ? '<i title="Mitglied">\uE01F</i>' : '') + '</button>').join('') + '</div>' : '';
            box.innerHTML = d.groups.map(g => {
                const m = g.member, roleName = id => (g.roles.find(r => r.id === id) || {}).name || '';
                const b = (act, label, cls, extra) => '<button type="button" class="btn btn-sm ' + (cls || '') + '" data-umod="' + act + '" data-g="' + esc(g.id) + '"' + (extra || '') + '>' + label + '</button>';
                const rn = m ? m.roles.map(roleName).filter(Boolean) : [];
                return '<details class="vx-umod" data-g="' + esc(g.id) + '"' + (open.has(g.id) ? ' open' : '') + (g.id === cur ? '' : ' hidden') + '><summary>' + img(g.icon, 'vx-g-icon sm', '') + '<span class="vx-umod-t"><b>' + esc(g.name) + '</b><small>'
                    + (m ? '\uE01F Mitglied seit ' + esc(isoDate(m.joined)) + (m.rep ? ' · ★' : '') : '— kein Mitglied') + (rn.length ? ' · \uE06E ' + esc(rn.slice(0, 3).join(', ')) + (rn.length > 3 ? ' +' + (rn.length - 3) : '') : '') + '</small></span><span class="vx-umod-c" aria-hidden="true">▾</span></summary><div class="vx-umod-b">' + sw
                    + (m && m.roles.length ? '<div>' + m.roles.filter(roleName).map(r => '<span class="vx-pill vx-role">' + esc(roleName(r)) + (gcan(g, 'group-roles-assign') ? '<button type="button" data-umod="unrole" data-g="' + esc(g.id) + '" data-role="' + esc(r) + '" title="Rolle entziehen">×</button>' : '') + '</span>').join('') + '</div>' : '')
                    + '<span class="vx-u-btns">'
                    + (m && gcan(g, 'group-roles-assign') && g.roles.length ? '<select class="vx-rolesel" data-umodrole="' + esc(g.id) + '"><option value="">＋ Rolle</option>' + g.roles.filter(r => !m.roles.includes(r.id)).map(r => '<option value="' + esc(r.id) + '">' + esc(r.name) + '</option>').join('') + '</select>' : '')
                    + (!m && gcan(g, 'group-invites-manage') ? b('invite', '\uE040 Einladen', 'btn-gold') : '')
                    + (m && (gcan(g, 'group-members-remove') || gcan(g, 'group-members-manage')) ? b('kick', '\uE01C Entfernen') : '')
                    + (gcan(g, 'group-bans-manage') ? b('ban', '\uE03C Bannen', 'btn-danger') + b('unban', 'Bann aufheben') : '')
                    + '<button type="button" class="btn btn-sm" data-opengroup="' + esc(g.id) + '">Gruppe öffnen</button></span></div></details>';
            }).join('');
        }).catch(x => { box.innerHTML = '<div class="vx-error">\uE01E ' + esc(x.message) + '</div>'; });
    }
    document.addEventListener('click', e => {
        const o = e.target.closest && e.target.closest('[data-umodsel]'); if (!o) return;
        const box = $('#uMod'); if (!box) return;
        e.preventDefault(); e.stopPropagation();
        box.dataset.cur = o.dataset.umodsel;
        box.querySelectorAll('details.vx-umod').forEach(d => { const on = d.dataset.g === o.dataset.umodsel; d.hidden = !on; if (on) d.open = true; });
        box.querySelectorAll('[data-umodsel]').forEach(x => x.setAttribute('aria-pressed', x.dataset.umodsel === o.dataset.umodsel ? 'true' : 'false'));
    });
    document.addEventListener('click', async e => {
        const b = e.target.closest('[data-umod]');
        if (!b) return;
        e.preventDefault();
        e.stopPropagation();
        const uid = $('#uMod').dataset.user, name = $('#uMod').dataset.name, a = b.dataset.umod;
        const ask = { kick: '„' + name + '“ aus der Gruppe entfernen?', ban: '„' + name + '“ in dieser Gruppe bannen?', unrole: 'Rolle entziehen?' }[a];
        if (ask && !(await UI.confirmAsk(ask))) return;
        const map = { invite: ['group_invite', {}], kick: ['group_kick', {}], ban: ['group_ban', {}], unban: ['group_unban', {}], unrole: ['group_role', { role: b.dataset.role, on: '' }] };
        b.disabled = true;
        api(map[a][0], Object.assign({ id: b.dataset.g, user: uid }, map[a][1])).then(r => { toast(r.msg || 'Erledigt.'); loadUserMod({ id: uid }); }).catch(x => { toast(x.message, true); b.disabled = false; });
    }, true);
    document.addEventListener('change', e => {
        const s = e.target.closest('[data-umodrole]');
        if (!s || !s.value) return;
        const uid = $('#uMod').dataset.user;
        api('group_role', { id: s.dataset.umodrole, user: uid, role: s.value, on: 1 }).then(r => { toast(r.msg); loadUserMod({ id: uid }); }).catch(x => { toast(x.message, true); s.value = ''; });
    });

    // ---------- VRChat-Kalender ----------
    // 9.9.4: Entdecken (discover/featured/search), nächstes Event je Gruppe, Bearbeiten, Serie, Sprachen/Tags/Bild, Event ↔ Instanz.
    // Orientierung an VRCX (Gruppenkalender: Entdecken, Folgen) nur als Idee – kein Code übernommen, eigene Umsetzung.
    const CAT = { hangout: '\uE03F Treffen', gaming: '\uE05C Gaming', music: '\uE048 Musik', dance: '\uE039 Tanz', performance: '\uE06E Auftritt', arts: '\uE06A Kunst', education: '\uE051 Bildung', exploration: '\uE04E Erkunden',
                  film_media: '\uE047 Film & Medien', avatars: '\uE06D Avatare', wellness: '\uE039 Wohlfühlen', roleplaying: '\uE06D Rollenspiel', other: '\uE05F Sonstiges' };
    const CAL_PF = { standalonewindows: 'PC', android: 'Quest', ios: 'iOS' };
    let calData = null, calMode = 'mine', calDisc = { kind: 'discover', items: [], cursor: '', next: 0, more: false, q: '' };
    const calLangName = c => (calData && calData.langs && calData.langs[c]) || c;
    const hhmm = s => new Date(s * 1000).toLocaleTimeString(nxLoc(), { hour: '2-digit', minute: '2-digit' });
    const localInput = s => { const d = new Date(s * 1000), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); };
    const RECF = { daily: 'täglich', weekly: 'wöchentlich', monthly: 'monatlich', yearly: 'jährlich' };
    function recText(e) {
        if (e.kind === 'occurrence') return '\uE00D Teil einer Serie';
        if (e.kind !== 'series') return '';
        const r = e.rec;
        return '\uE00D Serie' + (r ? ' (' + (r.interval > 1 ? 'alle ' + r.interval + ' · ' : '') + (RECF[r.frequency] || r.frequency) + (r.days && r.days.length ? ' ' + r.days.join('/') : '') + ')' : '');
    }
    function calCard(e, o) {
        const now = Date.now() / 1000, live = e.start <= now && e.end > now;
        const pills = (e.featured ? '<span class="vx-pill" style="--pc:#ffd24a">\uE02E hervorgehoben</span>' : '') + (live ? '<span class="vx-pill" style="--pc:#50fa7b">läuft gerade</span>' : '')
            + (e.tags || []).map(t => '<span class="vx-pill">#' + esc(t) + '</span>').join('');
        return '<div class="vx-cal' + (e.following ? ' fav' : '') + (live ? ' live' : '') + '">' + (e.image ? img(e.image, 'vx-cal-img', '') : '<span class="vx-cal-img vx-noimg">\uE04D</span>')
            + '<div class="vx-cal-main"><b>' + esc(e.title) + '</b>' + (pills ? '<span>' + pills + '</span>' : '')
            + '<small>\uE02A ' + esc(hhmm(e.start)) + '–' + esc(hhmm(e.end)) + (o.discover ? ' · ' + esc(new Date(e.start * 1000).toLocaleDateString(nxLoc(), { weekday: 'short', day: '2-digit', month: '2-digit' })) : '')
            + ' · ' + (e.owner_icon ? '<img class="vx-cal-ico" src="' + esc(e.owner_icon) + '" alt="" loading="lazy">' : '') + '<a href="#" data-opengroup="' + esc(e.group) + '">' + esc(e.owner || e.group_name || 'Gruppe') + '</a> · ' + esc(CAT[e.category] || e.category || '')
            + (e.access === 'public' ? ' · \uE03D öffentlich' : ' · \uE026 Gruppe') + '</small>'
            + '<small>\uE02E ' + e.interested + (e.friends ? ' · \uE03A ' + e.friends + ' Freunde' : '') + (e.linked ? ' · \uE013 ' + e.linked + ' Instanz' + (e.linked === 1 ? '' : 'en') : '')
            + (e.platforms.length ? ' · ' + e.platforms.map(p => CAL_PF[p] || p).join('/') : '') + (e.languages.length ? ' · \uE03F ' + e.languages.map(calLangName).map(esc).join(', ') : '')
            + (recText(e) ? ' · ' + esc(recText(e)) : '') + (e.draft ? ' · \uE002 Entwurf' : '') + '</small>'
            + (e.html ? '<details><summary>Beschreibung</summary><div class="fmt">' + e.html + '</div></details>' : '') + '</div>'
            + '<span class="vx-m-acts"><button type="button" class="btn btn-sm' + (e.following ? ' btn-gold' : '') + '" data-calfollow="' + esc(e.id) + '" data-g="' + esc(e.group) + '" data-on="' + (e.following ? '' : '1') + '">' + (e.following ? '★ Interessiert' : '☆ Interessiert') + '</button>'
            + '<button type="button" class="btn btn-sm" data-caljoin="' + esc(e.id) + '" data-g="' + esc(e.group) + '" title="Verknüpfte Instanz oder offene Gruppen-Instanzen anzeigen">' + (e.linked ? '\uE01C Beitreten' : '\uE01C Instanzen') + '</button>'
            + '<a class="btn btn-sm" href="https://vrchat.com/home/group/' + encodeURIComponent(e.group) + '/calendar/' + encodeURIComponent(e.id) + '" target="_blank" rel="noopener noreferrer" title="Auf vrchat.com öffnen">↗</a>'
            + '<a class="btn btn-sm" href="nexus.php?ics_event=' + encodeURIComponent(e.group + '/' + e.id) + '" title="Als .ics-Datei (VRChat)">\uE006 .ics</a>'
            + '<button type="button" class="btn btn-sm" data-calreload="' + esc(e.id) + '" data-g="' + esc(e.group) + '" title="Dieses Event neu laden">⟳</button>'
            + (o.canEdit ? '<button type="button" class="btn btn-sm" data-caledit="' + esc(e.id) + '" title="Event bearbeiten">\uE002</button>' : '')
            + (o.canEdit ? '<button type="button" class="btn btn-sm btn-danger" data-caldel="' + esc(e.id) + '" data-g="' + esc(e.group) + '" title="Event löschen">\uE001</button>' : '') + '</span></div>';
    }
    const calAll = () => (calData ? calData.events : []).concat(calDisc.items);
    function loadCalendar(refresh) {
        const box = $('#calList');
        if (!calData || refresh) loading(box, 'Lade VRChat-Kalender …');
        api('calendar', { refresh: refresh ? 1 : '' }).then(d => {
            calData = d;
            $('#calInfo').innerHTML = (d.error ? '<span class="bad">\uE01E ' + esc(d.error) + '</span> · ' : '') + d.events.length + ' Events · abgerufen ' + (d.refreshed ? esc(ago(d.refreshed)) : 'noch nie');
            const gs = [...new Map(d.events.map(e => [e.group, e.group_name])).entries()];
            const sel = $('#calGroup'), keep = sel.value;
            sel.innerHTML = '<option value="">Alle Gruppen</option>' + gs.map(([id, n]) => '<option value="' + esc(id) + '">' + esc(n || id) + '</option>').join('');
            sel.value = keep;
            if (d.app) $('#calSync').innerHTML = '<p class="vx-small">\uE04D Alle Events als Kalender-Datei für Outlook / Google / Handy:</p><a class="btn btn-sm" href="nexus.php?ics=1">\uE006 Als .ics speichern</a>';
            else {
            $('#calSync').innerHTML = (d.can_link ? '<label class="vx-auto"><input type="checkbox" id="calLink"' + (d.linked ? ' checked' : '') + '> \uE00D Mit dem Dashboard-Kalender synchronisieren (privat, aktualisiert sich automatisch)</label>' : '<p class="vx-small">Für die Kalender-Verbindung fehlt dir das Recht „Kalender bearbeiten“.</p>')
                    + '<p class="vx-small">\uE05B Abo-Link für Handy / Outlook / Google-Kalender:</p><div class="vx-icsrow"><code>' + esc(d.ics) + '</code><button type="button" class="btn btn-sm" data-copy="' + esc(d.ics) + '">⧉</button><button type="button" class="btn btn-sm btn-danger" id="icsReset" title="Neuen geheimen Link erzeugen">↻</button></div>';
                const cl = $('#calLink');
                if (cl) cl.addEventListener('change', () => api('calendar_link', { on: cl.checked ? 1 : '' }).then(r => toast(r.msg)).catch(x => { toast(x.message, true); cl.checked = !cl.checked; }));
                $('#icsReset').addEventListener('click', async () => { if ((await UI.confirmAsk('Neuen Abo-Link erzeugen? Der alte funktioniert dann nicht mehr.'))) api('ics_reset').then(r => { toast(r.msg); loadCalendar(false); }).catch(x => toast(x.message, true)); });
            }
            const f = $('#calCreate');
            f.hidden = !d.can_create.length;
            if (!calFormEditing()) f.group.innerHTML = d.can_create.map(g => '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>').join('');
            if (!$('#calLangs').children.length) $('#calLangs').innerHTML = Object.entries(d.langs || {}).map(([c, n]) => '<label class="chip"><input type="checkbox" name="lang" value="' + esc(c) + '"> ' + esc(n) + '</label>').join('');
            if (!$('#calDiscCats').children.length) $('#calDiscCats').innerHTML = Object.entries(CAT).map(([c, n]) => '<label class="chip"><input type="checkbox" name="dcat" value="' + c + '"> ' + esc(n) + '</label>').join('');
            if (!f.rec_tz.value) { try { f.rec_tz.value = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* egal */ } }
            calRoles(f.group.value, []);
            renderCalendar();
        }).catch(fail(box));
    }
    function renderCalendar() {
        if (!calData) return;
        const g = $('#calGroup').value, onlyFav = $('#calFav').checked, cat = $('#calCat').value;
        const list = calData.events.filter(e => (!g || e.group === g) && (!onlyFav || e.following) && (!cat || e.category === cat));
        const canDel = new Set(calData.can_create.map(x => x.id));
        let last = '', h = '';
        list.forEach(e => {
            const day = new Date(e.start * 1000).toLocaleDateString(nxLoc(), { weekday: 'long', day: '2-digit', month: 'long' });
            if (day !== last) { h += '<div class="vx-day">' + esc(day) + '</div>'; last = day; }
            h += calCard(e, { canEdit: canDel.has(e.group) });
        });
        $('#calList').innerHTML = h || '<div class="vx-empty">Keine kommenden Events in deinen Gruppen.</div>';
    }
    ['#calGroup', '#calFav', '#calCat'].forEach(s => $(s).addEventListener('change', renderCalendar));
    $('#calRefresh').addEventListener('click', () => { if (calMode === 'discover') discoverRun(true); else loadCalendar(true); });

    // --- Entdecken ---
    function setCalMode(m) {
        calMode = m;
        $$('[data-calmode]').forEach(b => b.classList.toggle('on', b.dataset.calmode === m));
        $('#calMine').hidden = m !== 'mine'; $('#calDisc').hidden = m !== 'discover';
        ['#calGroup', '#calCat'].forEach(s => { $(s).hidden = m !== 'mine'; }); $('#calFav').closest('label').hidden = m !== 'mine';
        if (m === 'discover' && !calDisc.items.length && !calDisc.ran) discoverRun(true);
    }
    $('#calMode').addEventListener('click', e => { const b = e.target.closest('[data-calmode]'); if (b) setCalMode(b.dataset.calmode); });
    function discoverArgs(f) {
        return { scope: f.scope.value, min_interest: f.min_interest.value, offset_min: f.offset_min.value, tags: f.tags.value, categories: $$('input[name=dcat]:checked', f).map(c => c.value).join(',') };
    }
    function renderDisc() {
        const box = $('#calDiscList');
        let last = '', h = '';
        calDisc.items.forEach(e => {
            const day = new Date(e.start * 1000).toLocaleDateString(nxLoc(), { weekday: 'long', day: '2-digit', month: 'long' });
            if (day !== last) { h += '<div class="vx-day">' + esc(day) + '</div>'; last = day; }
            h += calCard(e, { discover: true, canEdit: !!(calData && calData.can_create.some(x => x.id === e.group)) });
        });
        box.innerHTML = h || '<div class="vx-empty">' + esc(calDisc.note || 'Keine Events für diese Auswahl.') + '</div>';
        $('#calDiscMore').hidden = !calDisc.more;
    }
    function discoverRun(reset, kind) {
        const f = $('#calDiscForm'), box = $('#calDiscList');
        if (reset) { calDisc = { kind: kind || calDisc.kind || 'discover', items: [], cursor: '', next: 0, more: false, q: calDisc.q, ran: true }; loading(box, 'Lade Events …'); }
        const k = calDisc.kind;
        const args = k === 'discover' ? Object.assign(discoverArgs(f), { cursor: calDisc.cursor }) : k === 'featured' ? { offset: calDisc.next } : { q: calDisc.q, offset: calDisc.next };
        $('#calDiscMore').disabled = true;
        api(k === 'discover' ? 'cal_discover' : k === 'featured' ? 'cal_featured' : 'cal_search', args).then(d => {
            calDisc.items = calDisc.items.concat(d.items || []); calDisc.cursor = d.cursor || ''; calDisc.next = d.next || 0; calDisc.more = !!d.more; calDisc.note = d.unavailable ? d.msg : '';
            renderDisc();
        }).catch(x => { box.innerHTML = '<div class="vx-error">\uE01E ' + esc(x.message) + '</div>'; }).finally(() => { $('#calDiscMore').disabled = false; });
    }
    $('#calDiscForm').addEventListener('submit', e => { e.preventDefault(); discoverRun(true, 'discover'); });
    $('#calFeatured').addEventListener('click', () => discoverRun(true, 'featured'));
    $('#calSearch').addEventListener('click', () => { const q = $('#calDiscForm').q.value.trim(); if (Array.from(q).length < 2) { toast('Bitte mindestens 2 Zeichen suchen.', true); return; } calDisc.q = q; discoverRun(true, 'search'); });
    $('#calDiscMore').addEventListener('click', () => discoverRun(false));

    // --- Nächstes Event je Gruppe ---
    $('#calNextAll').addEventListener('click', e => {
        const b = e.target, box = $('#calNextBox'); b.disabled = true; loading(box, 'Lade …');
        api('cal_next_all').then(d => { box.innerHTML = d.items.length ? d.items.map(x => calCard(x, {})).join('') : '<div class="vx-empty">Keine kommenden Events in deinen Gruppen.</div>'; calDisc.items = calDisc.items.concat(d.items.filter(x => !calDisc.items.some(y => y.id === x.id))); })
            .catch(fail(box)).finally(() => { b.disabled = false; });
    });

    // --- Formular: Erstellen / Bearbeiten ---
    const calForm = () => $('#calCreate');
    const calFormEditing = () => !!calForm().edit_id.value;
    function calRoles(g, sel) {
        const box = $('#calRoles');
        if (!g) { box.innerHTML = '<span class="vx-small">Gruppe wählen …</span>'; return; }
        api('cal_roles', { group: g }).then(d => { box.innerHTML = d.roles.length ? d.roles.map(r => '<label class="chip"><input type="checkbox" name="role" value="' + esc(r.id) + '"' + (sel.includes(r.id) ? ' checked' : '') + '> ' + esc(r.name) + '</label>').join('') : '<span class="vx-small">Keine Rollen sichtbar (alle dürfen teilnehmen).</span>'; })
            .catch(() => { box.innerHTML = '<span class="vx-small">Rollen nicht verfügbar.</span>'; });
    }
    function calImage(id) {
        const f = calForm(); f.image.value = id || '';
        $('#calImgBox').innerHTML = id ? '<img src="nexus.php?img=' + encodeURIComponent(id) + '&v=1&s=256" alt="Vorschau des Event-Bildes">' : '';
        $('#calImgClear').hidden = !id;
    }
    function calRecShow() {
        const f = calForm();
        $('#calRec').hidden = f.kind.value !== 'series';
        $('#calRecDays').hidden = f.rec_freq.value !== 'weekly';
        f.rec_end_date.hidden = f.rec_end.value !== 'afterDate'; f.rec_count.hidden = f.rec_end.value !== 'afterOccurrences';
    }
    function calFormReset() {
        const f = calForm(); f.reset(); f.edit_id.value = ''; f.group.disabled = false; calImage(''); calRecShow();
        $('#calFormTitle').textContent = '＋ Event im VRChat-Kalender'; $('#calFormGo').textContent = 'Event anlegen'; $('#calFormCancel').hidden = true;
        if (calData) { f.group.innerHTML = calData.can_create.map(g => '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>').join(''); calRoles(f.group.value, []); }
    }
    function calEdit(e) {
        const f = calForm();
        f.hidden = false; f.reset();
        if (!$$('option', f.group).some(o => o.value === e.group)) f.group.insertAdjacentHTML('beforeend', '<option value="' + esc(e.group) + '">' + esc(e.group_name || e.group) + '</option>');
        f.edit_id.value = e.id; f.group.value = e.group; f.group.disabled = true;
        f.title.value = e.title; f.description.value = e.desc || ''; f.start.value = localInput(e.start); f.end.value = localInput(e.end);
        f.category.value = e.category || 'other'; f.access.value = e.access === 'public' ? 'public' : 'group';
        $$('input[name=pf]', f).forEach(c => { c.checked = e.platforms.includes(c.value); });
        $$('input[name=lang]', f).forEach(c => { c.checked = e.languages.includes(c.value); });
        f.tags.value = (e.tags || []).join(', ');
        calImage(e.image_id || '');
        f.host_early.value = e.host_early ?? ''; f.guest_early.value = e.guest_early ?? ''; f.close_after.value = e.close_after ?? ''; f.overflow.checked = !!e.overflow; f.draft.checked = !!e.draft;
        f.kind.value = e.kind === 'series' ? 'series' : 'single'; f.kind.disabled = e.kind === 'occurrence';
        if (e.rec) { f.rec_freq.value = e.rec.frequency || 'weekly'; f.rec_interval.value = e.rec.interval || 1; if (e.rec.timezone) f.rec_tz.value = e.rec.timezone; $$('input[name=rd]', f).forEach(c => { c.checked = (e.rec.days || []).includes(c.value); });
            const en = e.rec.end; f.rec_end.value = en && en.type ? en.type : 'none'; if (en && en.date) f.rec_end_date.value = String(en.date).slice(0, 16); if (en && en.count) f.rec_count.value = en.count; }
        calRecShow(); calRoles(e.group, e.roles || []);
        $('#calFormTitle').textContent = '\uE002 Event bearbeiten'; $('#calFormGo').textContent = 'Änderungen speichern'; $('#calFormCancel').hidden = false;
        setCalMode('mine'); f.scrollIntoView({ block: 'nearest' }); f.title.focus();
    }
    calForm().group.addEventListener('change', () => { if (!calFormEditing()) calRoles(calForm().group.value, []); });
    calForm().kind.addEventListener('change', calRecShow); calForm().rec_freq.addEventListener('change', calRecShow); calForm().rec_end.addEventListener('change', calRecShow);
    $('#calFormCancel').addEventListener('click', calFormReset);
    $('#calLangs').addEventListener('change', e => { if ($$('input[name=lang]:checked', calForm()).length > 3) { e.target.checked = false; toast('Höchstens 3 Sprachen auswählen.', true); } });
    $('#calImgFile').addEventListener('change', e => {
        const file = e.target.files[0]; if (!file) return;
        const body = new FormData(); body.append('act', 'file_upload'); body.append('kind', 'photos'); body.append('file', file);
        fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body }).then(r => r.json()).then(d => { if (d.error) throw new Error(d.error); if (!d.id) throw new Error('VRChat hat keine Bild-Kennung geliefert.'); calImage(d.id); toast('Bild hochgeladen.'); })
            .catch(x => toast(x.message, true)).finally(() => { e.target.value = ''; });
    });
    $('#calImgClear').addEventListener('click', () => calImage(''));
    $('#calImgPick').addEventListener('click', () => {
        openModal('<h3>\uE045 Bild aus der Galerie</h3><div id="calPick" class="vx-calpick"></div>');
        loading($('#calPick'), 'Lade Galerie …');
        api('cal_photos').then(d => { $('#calPick').innerHTML = d.items.length ? d.items.map(p => '<button type="button" data-calpick="' + esc(p.id) + '" aria-label="Dieses Bild wählen"><img src="' + esc(p.img) + '" alt="" loading="lazy"></button>').join('') : '<div class="vx-empty">Deine Galerie ist leer.</div>'; }).catch(fail($('#calPick')));
    });
    document.addEventListener('click', e => { const p = e.target.closest('[data-calpick]'); if (p) { calImage(p.dataset.calpick); closeModal(); } });
    calForm().addEventListener('submit', e => {
        e.preventDefault();
        const f = e.target, iso = v => v ? new Date(v).toISOString() : '', edit = f.edit_id.value;
        const body = { group: f.group.value, title: f.title.value, start: iso(f.start.value), end: iso(f.end.value), description: f.description.value, category: f.category.value,
            access: f.access.value, notify: f.notify.checked ? 1 : '', draft: f.draft.checked ? 1 : '', platforms: $$('input[name=pf]:checked', f).map(c => c.value).join(','),
            languages: $$('input[name=lang]:checked', f).map(c => c.value).join(','), tags: f.tags.value, image: f.image.value, roles: $$('input[name=role]:checked', f).map(c => c.value).join(','),
            host_early: f.host_early.value, guest_early: f.guest_early.value, close_after: f.close_after.value, overflow: f.overflow.checked ? 1 : '',
            kind: f.kind.disabled ? '' : f.kind.value };
        if (f.kind.value === 'series' && !f.kind.disabled) Object.assign(body, { rec_freq: f.rec_freq.value, rec_interval: f.rec_interval.value, rec_tz: f.rec_tz.value.trim(), rec_days: $$('input[name=rd]:checked', f).map(c => c.value).join(','),
            rec_end: f.rec_end.value, rec_end_date: f.rec_end.value === 'afterDate' ? f.rec_end_date.value : '', rec_count: f.rec_count.value });
        if (edit) Object.assign(body, { id: edit });
        const b = $('#calFormGo'); b.disabled = true;
        api(edit ? 'cal_update' : 'cal_create', body).then(r => { toast(r.msg); calFormReset(); loadCalendar(false); }).catch(x => toast(x.message, true)).finally(() => { b.disabled = false; });
    });

    // --- Aktionen in den Listen (Meine Gruppen, Entdecken, Nächste Events) ---
    function calInstances(d, e) {
        const rows = d.items.map(i => '<div class="vx-member"><span>' + esc(i.world || i.loc.world_name || 'Instanz') + ' <small>#' + esc(i.loc.name || '') + '</small></span><small>' + i.users + (i.capacity ? '/' + i.capacity : '') + ' Personen</small><span class="vx-m-acts">'
            + '<a class="btn btn-sm btn-gold" href="' + esc(launch(i.loc.location)) + '">▶ Beitreten</a></span></div>').join('');
        openModal('<h3>\uE01C ' + esc(e ? e.title : 'Event') + '</h3>' + (d.linked ? '<p class="vx-small">\uE013 Mit diesem Event verknüpfte Instanz(en):</p>' : '<p class="vx-small">Keine mit dem Event verknüpfte Instanz bekannt – hier die offenen Instanzen der Gruppe:</p>')
            + (rows ? '<div class="vx-members">' + rows + '</div>' : '<div class="vx-empty">Gerade ist keine Instanz der Gruppe offen.</div>'));
    }
    const calClick = async e => {
        const f = e.target.closest('[data-calfollow]'), d = e.target.closest('[data-caldel]'), ed = e.target.closest('[data-caledit]'), j = e.target.closest('[data-caljoin]'), rl = e.target.closest('[data-calreload]');
        const ev = id => calAll().find(x => x.id === id);
        if (f) api('cal_follow', { id: f.dataset.calfollow, group: f.dataset.g, on: f.dataset.on }).then(r => { toast(r.msg); calAll().filter(x => x.id === f.dataset.calfollow).forEach(x => { x.following = !!f.dataset.on; x.interested += f.dataset.on ? 1 : -1; }); renderCalendar(); if (calMode === 'discover') renderDisc(); }).catch(x => toast(x.message, true));
        if (ed) { const x = ev(ed.dataset.caledit); if (x) calEdit(x); }
        if (j) { j.disabled = true; api('cal_join', { id: j.dataset.caljoin, group: j.dataset.g }).then(d => calInstances(d, ev(j.dataset.caljoin))).catch(x => toast(x.message, true)).finally(() => { j.disabled = false; }); }
        if (rl) { rl.disabled = true; api('cal_reload', { id: rl.dataset.calreload, group: rl.dataset.g }).then(d => {
            if (d.gone) { toast(d.msg); loadCalendar(false); return; }
            for (const list of [calData ? calData.events : [], calDisc.items]) { const i = list.findIndex(x => x.id === d.event.id); if (i >= 0) list[i] = d.event; }
            toast('Event neu geladen.'); renderCalendar(); if (calMode === 'discover') renderDisc(); }).catch(x => toast(x.message, true)).finally(() => { rl.disabled = false; }); }
        if (d && (await UI.confirmAsk('Event wirklich im VRChat-Kalender löschen?'))) api('cal_delete', { id: d.dataset.caldel, group: d.dataset.g }).then(r => { toast(r.msg); calDisc.items = calDisc.items.filter(x => x.id !== d.dataset.caldel); loadCalendar(false); if (calMode === 'discover') renderDisc(); }).catch(x => toast(x.message, true));
    };
    ['#calList', '#calDiscList', '#calNextBox'].forEach(s => $(s).addEventListener('click', calClick));

    // ---------- Galerie: Fotos, Icons, Emojis, Sticker, Prints, Inventar ----------
    let galData = null, galKind = 'photos', invItems = [], invTotal = 0;
    const GAL = { photos: '\uE046 Fotos', icons: '\uE06E Icons', emojis: '\uE06D Emojis', stickers: '\uE050 Sticker', prints: '\uE06A Prints', inventory: '\uE05F Inventar' };
    function loadGallery(refresh) {
        loaded.gallery = true;
        if (!galData || refresh) loading($('#galBox'), 'Lade Galerie …');
        api('gallery').then(d => { galData = d; renderGalKinds(); renderGallery(); }).catch(fail($('#galBox')));
    }
    function renderGalKinds() {
        const cnt = k => k === 'inventory' ? (invTotal || '…') : Array.isArray(galData.gallery[k]) ? galData.gallery[k].length + (galData.limits[k] ? '/' + galData.limits[k] : '') : '!';
        $('#galKinds').innerHTML = Object.entries(GAL).map(([k, l]) => '<button type="button" class="chip' + (k === galKind ? ' on' : '') + '" data-gk="' + k + '">' + l + ' <small>' + cnt(k) + '</small></button>').join('');
        $('#galUpload').hidden = !['photos', 'icons', 'emojis', 'stickers', 'prints'].includes(galKind);
        $('#galNote').hidden = galKind !== 'prints';
        $('#galAnim').hidden = galKind !== 'emojis';
    }
    function renderGallery() {
        const box = $('#galBox');
        if (galKind === 'inventory') { if (!invItems.length) loadInventory(false); else renderInventory(); return; }
        const list = galData.gallery[galKind];
        if (!Array.isArray(list)) { box.innerHTML = '<div class="vx-error">\uE01E ' + esc(list && list.error || 'Nicht verfügbar') + '</div>'; return; }
        if (!list.length) { box.innerHTML = '<div class="vx-empty">Hier ist noch nichts.</div>'; return; }
        box.innerHTML = '<div class="vx-gal' + (galKind === 'emojis' || galKind === 'stickers' || galKind === 'icons' ? ' sm' : '') + '">' + list.map(f => galKind === 'prints'
            ? '<figure class="vx-gitem"><img src="' + esc(f.img) + '" alt="" loading="lazy" data-zoom="' + esc(f.img) + '"><figcaption><b>' + esc(f.note || 'Print') + '</b><small>' + (f.world_id ? '<a href="#" data-world="' + esc(f.world_id) + '">' + esc(f.world) + '</a> · ' : esc(f.world) + ' · ') + esc(isoDT(f.created)) + '</small></figcaption>'
                + '<span class="vx-gacts"><button type="button" data-setbg="' + esc(f.img) + '" title="Als App-Hintergrund">\uE045</button><button type="button" class="bad" data-gdel="' + esc(f.id) + '" data-print="1" title="Löschen">\uE001</button></span></figure>'
            : '<figure class="vx-gitem"><img src="' + esc(f.img) + '" alt="" loading="lazy" data-zoom="' + esc(f.img) + '">' + (f.anim ? '<figcaption><small>\uE071 ' + esc(f.anim) + '</small></figcaption>' : '')
                + '<span class="vx-gacts">' + (galKind === 'photos' ? '<button type="button" data-setbg="' + esc(f.img) + '" title="Als App-Hintergrund">\uE045</button>' : '') + (galKind === 'icons' ? '<button type="button" data-seticon="' + esc(f.id) + '" data-v="' + f.v + '" title="Als Profil-Icon verwenden">\uE039</button>' : '')
                + '<button type="button" data-copy="' + esc(f.id) + '" title="Datei-ID kopieren">⧉</button><button type="button" class="bad" data-gdel="' + esc(f.id) + '" title="Löschen">\uE001</button></span></figure>').join('') + '</div>';
    }
    function loadInventory(more) {
        const box = $('#galBox');
        if (!more) loading(box, 'Lade Inventar …');
        api('inventory', { offset: more ? invItems.length : 0 }).then(d => { invItems = more ? invItems.concat(d.items) : d.items; invTotal = d.total; if (galData) renderGalKinds(); renderInventory(); }).catch(fail(box));
    }
    function renderInventory() {
        const types = [...new Set(invItems.map(i => i.type).filter(Boolean))];
        const t = ($('#invType') || {}).value || '';
        const list = invItems.filter(i => !t || i.type === t);
        $('#galBox').innerHTML = '<div class="vx-tools"><select id="invType"><option value="">Alle Arten (' + invItems.length + ')</option>' + types.map(x => '<option value="' + esc(x) + '"' + (x === t ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></div>'
            + (list.length ? '<div class="vx-gal sm">' + list.map(i => '<figure class="vx-gitem' + (i.archived ? ' arch' : '') + '">' + (i.img ? '<img src="' + esc(i.img) + '" alt="" loading="lazy" data-zoom="' + esc(i.img) + '">' : '<span class="vx-noimg vx-ginv">\uE062</span>')
                + '<figcaption><b>' + esc(i.name) + '</b><small>' + esc(i.type) + (i.created ? ' · ' + esc(isoDate(i.created)) : '') + '</small></figcaption></figure>').join('') + '</div>' : '<div class="vx-empty">Inventar ist leer.</div>')
            + (invItems.length < invTotal ? '<button type="button" class="btn btn-sm" id="invMore">Weitere laden (' + (invTotal - invItems.length) + ')</button>' : '');
        $('#invType').addEventListener('change', renderInventory);
        const m = $('#invMore'); if (m) m.addEventListener('click', () => loadInventory(true));
    }
    $('#galKinds').addEventListener('click', e => { const c = e.target.closest('[data-gk]'); if (!c) return; galKind = c.dataset.gk; renderGalKinds(); renderGallery(); });
    $('#galRefresh').addEventListener('click', () => { invItems = []; loadGallery(true); });
    $('#galBox').addEventListener('click', async e => {
        const z = e.target.closest('[data-zoom]'), del = e.target.closest('[data-gdel]'), ic = e.target.closest('[data-seticon]');
        const sb = e.target.closest('[data-setbg]');
        if (sb) { if (window.NexusBg) window.NexusBg.set(sb.dataset.setbg); return; }
        if (z) { openModal('<img class="vx-zoom" src="' + esc(z.dataset.zoom) + '" alt="">'); return; }
        if (del && (await UI.confirmAsk('Wirklich löschen? Das lässt sich nicht rückgängig machen.'))) api(del.dataset.print ? 'print_delete' : 'file_delete', { id: del.dataset.gdel }).then(r => { toast(r.msg); loadGallery(true); }).catch(x => toast(x.message, true));
        if (ic) api('set_icon', { id: ic.dataset.seticon, v: ic.dataset.v }).then(r => toast(r.msg)).catch(x => toast(x.message, true));
    });
    $('#galUpload').addEventListener('submit', e => {
        e.preventDefault();
        const f = e.target, body = new FormData(f);
        body.append('act', 'file_upload'); body.append('kind', galKind);
        const b = f.querySelector('button'); b.disabled = true; b.textContent = 'Lädt hoch …';
        fetch('nexus.php', { method: 'POST', credentials: 'same-origin', body }).then(r => r.json()).then(d => { if (d.error) throw new Error(d.error); toast(d.msg); f.reset(); loadGallery(true); })
            .catch(x => toast(x.message, true)).finally(() => { b.disabled = false; b.textContent = '\uE007 Hochladen'; });
    });

    // ---------- Info-Push (VRChat-Neuigkeiten) – Ansicht in den Benachrichtigungen ----------
    let newsData = [], newsKind = 'help', newsSeen = '', newsTried = [];
    const NEWS = { help: 'Hilfe-Artikel', banner: 'Quick-Menü-Banner', loading: 'Ladebildschirme', other: 'Sonstiges' };
    const dOnly = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString(nxLoc(), { day: '2-digit', month: '2-digit', year: 'numeric' }); };
    function loadNews() {
        loaded.news = true;
        loading($('#newsBox'), 'Lade Neuigkeiten …');
        api('infopush').then(d => {
            newsData = d.items.sort((a, b) => String(b.date).localeCompare(String(a.date)));
            newsTried = d.tried || [];
            if (newsData.length && !newsData.some(i => i.kind === newsKind)) newsKind = newsData[0].kind;
            newsSeen = store.get('newsSeen') || '';
            const top = newsData.reduce((m, i) => String(i.date) > m ? String(i.date) : m, '');
            if (top) store.set('newsSeen', top);   // beim nächsten Öffnen gelten diese als gesehen
            if (newsSeen) { const k = newsData.find(i => String(i.date) > newsSeen); if (k && !newsData.some(i => i.kind === newsKind && String(i.date) > newsSeen)) newsKind = k.kind; }
            renderNews();
        }).catch(fail($('#newsBox')));
    }
    function renderNews() {
        const cnt = k => newsData.filter(i => i.kind === k).length;
        const isNew = i => newsSeen && String(i.date) > newsSeen;
        const fresh = k => newsData.filter(i => i.kind === k && isNew(i)).length;
        $('#newsKinds').innerHTML = Object.entries(NEWS).filter(([k]) => cnt(k) || k !== 'other').map(([k, l]) => '<button type="button" class="' + (k === newsKind ? 'on' : '') + '" data-nk="' + k + '">' + l + ' <small>(' + cnt(k) + ')</small>' + (fresh(k) ? ' <b class="ip-dot" title="neu">' + fresh(k) + '</b>' : '') + '</button>').join('');
        const list = newsData.filter(i => i.kind === newsKind);
        $('#newsBox').innerHTML = list.length ? '<div class="ip-list">' + list.map(i => '<div class="ip-row" data-news="' + esc(i.id) + '"><button type="button" class="ip-head" aria-expanded="false">'
            + '<span class="ip-chev">›</span>' + (i.img ? '<img class="ip-thumb" src="' + esc(pic(i.img)) + '" alt="" loading="lazy">' : '<span class="ip-thumb vx-noimg">\uE044</span>')
            + '<span class="ip-txt"><b>' + (isNew(i) ? '<span class="ip-new">NEU</span> ' : '') + esc(i.title) + '</b><small>' + esc(i.desc) + '</small></span><time>' + esc(dOnly(i.date)) + '</time></button><div class="ip-body" hidden></div></div>').join('') + '</div>'
            : '<div class="vx-empty">Nichts in dieser Kategorie.' + (!newsData.length && newsTried.length ? '<br><small class="mono" data-no-i18n>VRChat: ' + esc(newsTried.map(t => t.q + ' → ' + (t.err ? '\uE01E ' + t.err : t.n)).join(' · ')) + '</small>' : '') + '</div>';
    }
    $('#newsRefresh').addEventListener('click', loadNews);
    $('#newsKinds').addEventListener('click', e => { const c = e.target.closest('[data-nk]'); if (c) { newsKind = c.dataset.nk; renderNews(); } });
    $('#newsBox').addEventListener('click', e => {
        const h = e.target.closest('.ip-head');
        if (!h) return;
        const row = h.parentNode, body = row.querySelector('.ip-body'), i = newsData.find(x => x.id === row.dataset.news);
        const open = body.hidden;
        if (open && !body.innerHTML) body.innerHTML = (i.article_img || i.img ? '<img class="ip-big" src="' + esc(pic(i.article_img || i.img)) + '" alt="">' : '')
            + (i.article ? '<div class="fmt">' + i.article + '</div>' : i.desc ? '<p>' + esc(i.desc) + '</p>' : '')
            + '<p class="vx-small">' + esc(isoDT(i.date)) + '</p>'
            + (i.link ? '<p><a class="btn btn-sm" href="' + esc(i.link) + '" target="_blank" rel="noopener noreferrer">↗ Mehr erfahren</a></p>' : '');
        body.hidden = !open;
        row.classList.toggle('open', open);
        h.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    // ---------- Meine Meldungen – Ansicht in den Benachrichtigungen ----------
    let repData = [];
    const REP_TYPE = { user: 'Nutzer', avatar: 'Avatar', world: 'Welt', group: 'Gruppe', sticker: 'Sticker', emoji: 'Emoji', print: 'Print', prop: 'Prop', image: 'Bild', inventory: 'Inventar', instance: 'Instanz' };
    const REP_WORD = { behavior: 'Verhalten', harassment: 'Belästigung', hateful: 'Hass', hate: 'Hass', inappropriate: 'Unangemessen', sexual: 'Sexuell', violence: 'Gewalt', spam: 'Spam', scam: 'Betrug', impersonation: 'Identitätsdiebstahl',
        cheating: 'Cheaten', malicious: 'Schadhaft', crasher: 'Crasher', security: 'Sicherheit', selfharm: 'Selbstverletzung', underage: 'Minderjährig', other: 'Sonstiges', copyright: 'Urheberrecht', content: 'Inhalt', profile: 'Profil',
        open: 'Offen', closed: 'Geschlossen', resolved: 'Erledigt', pending: 'Wartet' };
    const repWord = w => { const k = String(w || '').replace(/[\s_-]/g, '').toLowerCase(); return REP_WORD[k] || String(w || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ').replace(/^./, c => c.toUpperCase()); };
    function loadReports() {
        loaded.reports = true;
        loading($('#repBox'), 'Lade deine Meldungen …');
        api('tools_reports').then(d => { repData = d.reports; renderReports(); }).catch(fail($('#repBox')));
    }
    function renderReports() {
        repData.sort((a, b) => String(b.created).localeCompare(String(a.created)));
        const sel = $('#repType'), cur = sel.value, types = {};
        repData.forEach(r => { types[r.type] = (types[r.type] || 0) + 1; });
        sel.innerHTML = '<option value="">Alle (' + repData.length + ')</option>' + Object.entries(types).map(([t, n]) => '<option value="' + esc(t) + '">' + esc(REP_TYPE[t] || repWord(t)) + ' (' + n + ')</option>').join('');
        sel.value = types[cur] ? cur : '';
        const list = repData.filter(r => !sel.value || r.type === sel.value);
        $('#repBox').innerHTML = list.length ? '<div class="ip-list">' + list.map(r => {
            const id = r.target_id || '', name = esc(r.target || id || '–');
            const link = id.startsWith('usr_') ? ' data-user="' + esc(id) + '"' : id.startsWith('wrld_') ? ' data-world="' + esc(id) + '"' : id.startsWith('grp_') ? ' data-ngroup="' + esc(id) + '"' : '';
            return '<div class="ip-row rep-row"><div class="ip-head">' + img(r.image, 'ip-thumb', '')
                + '<span class="ip-txt"><span class="rep-name">' + (link ? '<a href="#" data-no-i18n' + link + '>' + name + '</a>' : '<b data-no-i18n>' + name + '</b>') + ' <span class="rep-badge">' + esc(REP_TYPE[r.type] || repWord(r.type)) + '</span></span>'
                + '<small>' + esc([repWord(r.category), repWord(r.reason)].filter(Boolean).join(' · ')) + '</small>'
                + (r.description ? '<span class="rep-desc" data-no-i18n>' + esc(r.description) + '</span>' : '') + '</span>'
                + '<span class="rep-side"><time>' + esc(dOnly(r.created)) + '</time>' + (r.status ? '<span class="vx-small">' + esc(repWord(r.status)) + '</span>' : '')
                + '<button type="button" class="nf-a" data-repdel="' + esc(r.id) + '" title="Meldung zurückziehen">\uE001</button></span></div></div>';
        }).join('') + '</div>' : '<div class="vx-empty">' + (repData.length ? 'Keine Meldungen dieser Art.' : 'Du hast keine Meldungen eingereicht.') + '</div>';
    }
    $('#repType').addEventListener('change', renderReports);
    $('#repRefresh').addEventListener('click', loadReports);
    $('#repBox').addEventListener('click', async e => {
        const g = e.target.closest('[data-ngroup]');
        if (g) { e.preventDefault(); e.stopPropagation(); tab('groups'); openGroup(g.dataset.ngroup); return; }
        const b = e.target.closest('[data-repdel]');
        if (!b || !(await UI.confirmAsk('Meldung zurückziehen/löschen?'))) return;
        b.disabled = true;
        api('tools_report_delete', { id: b.dataset.repdel }).then(d => { toast(d.msg); repData = d.reports; renderReports(); }).catch(x => { b.disabled = false; toast(x.message, true); });
    });

    // =============== Direkt-Zugriff (Zwischenablage, Einfügen, Befehlspalette) ===============
    const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    function parseRef(text) {
        const t = String(text || '').trim();
        if (!t) return null;
        let s = t;
        try { s = decodeURIComponent(t); } catch (e) {}
        let m = s.match(/worldId=(wrld_[0-9a-f-]{36})&(?:amp;)?instanceId=([^&\s"'<>]+)/i);
        if (m) return { type: 'instance', id: m[1] + ':' + m[2], label: 'Instanz' };
        m = s.match(new RegExp('(wrld_' + UUID + '):([\\w~()\\-.:]+)', 'i'));
        if (m) return { type: 'instance', id: m[1] + ':' + m[2], label: 'Instanz' };
        const kinds = [['wrld', 'world', 'Welt'], ['avtr', 'avatar', 'Avatar'], ['usr', 'user', 'Benutzer'], ['grp', 'group', 'Gruppe']];
        for (const [p, type, label] of kinds) { m = s.match(new RegExp('\\b' + p + '_' + UUID, 'i')); if (m) return { type, id: m[0].toLowerCase(), label }; }
        m = s.match(/(?:vrc\.group\/|^)([A-Z0-9]{3,6}\.\d{4})\b/i);
        if (m) return { type: 'groupcode', id: m[1].toUpperCase(), label: 'Gruppen-Kürzel' };
        return null;
    }
    const recent = store.get('recent', []);
    function remember(type, id, name) {
        const i = recent.findIndex(r => r.type === type && r.id === id);
        if (i >= 0) recent.splice(i, 1);
        recent.unshift({ type, id, name: name || id, ts: Math.round(now()) });
        recent.length = Math.min(recent.length, 25);
        store.set('recent', recent);
    }
    function openRef(ref) {
        if (!ref) return false;
        if (ref.type === 'user') openUser(ref.id);
        else if (ref.type === 'world') openWorld(ref.id);
        else if (ref.type === 'avatar') openAvatar(ref.id);
        else if (ref.type === 'instance') openInstance(ref.id);
        else if (ref.type === 'group') { closeModal(); tab('groups'); openGroup(ref.id); }
        else if (ref.type === 'groupcode') {
            api('group_search', { q: ref.id }).then(d => { const g = d.groups.find(x => x.short.toUpperCase() === ref.id) || d.groups[0]; if (g) openRef({ type: 'group', id: g.id }); else toast('Keine Gruppe mit dem Kürzel ' + ref.id + ' gefunden.', true); }).catch(x => toast(x.message, true));
        }
        return true;
    }
    // Strg+V irgendwo auf der Seite (außer in Eingabefeldern) öffnet erkannte IDs sofort
    document.addEventListener('paste', e => {
        if (e.target.closest('input, textarea, [contenteditable]')) return;
        const text = (e.clipboardData || window.clipboardData).getData('text');
        const ref = parseRef(text);
        if (ref) { e.preventDefault(); toast('\uE005 ' + ref.label + ' erkannt – wird geöffnet …'); openRef(ref); }
        else if (text.trim()) openPalette(text.trim());
    });
    // Button „Zwischenablage“
    function readClipboard(silent) {
        if (!navigator.clipboard || !navigator.clipboard.readText) { if (!silent) openPalette(''); return Promise.resolve(); }
        return navigator.clipboard.readText().then(text => {
            const ref = parseRef(text);
            if (ref) { if (silent) offerRef(ref, text); else openRef(ref); }
            else if (!silent) { toast('In der Zwischenablage ist keine VRChat-ID – einfach einfügen oder suchen.'); openPalette(text.trim().slice(0, 80)); }
        }).catch(() => { if (!silent) { toast('Der Browser erlaubt das Lesen der Zwischenablage nicht – einfach Strg+V drücken.'); openPalette(''); } });
    }
    let lastOffered = '';
    function offerRef(ref, raw) {
        if (raw === lastOffered) return;
        lastOffered = raw;
        $$('.vx-offer').forEach(x => x.remove());
        const d = document.createElement('div');
        d.className = 'vx-offer';
        d.innerHTML = '\uE005 In der Zwischenablage: <b>' + esc(ref.label) + '</b> <code>' + esc(ref.id.length > 46 ? ref.id.slice(0, 46) + '…' : ref.id) + '</code> <button type="button" class="btn btn-sm btn-gold">Öffnen</button><button type="button" class="vx-x" aria-label="Schließen">×</button>';
        d.querySelector('.btn').onclick = () => { d.remove(); openRef(ref); };
        d.querySelector('.vx-x').onclick = () => d.remove();
        document.body.append(d);
        setTimeout(() => d.remove(), 15000);
    }
    // Beim Zurückkehren in den Tab automatisch prüfen (nur wenn erlaubt)
    window.addEventListener('focus', () => {
        if (!prefs.clipwatch || !navigator.permissions) return;
        navigator.permissions.query({ name: 'clipboard-read' }).then(p => { if (p.state === 'granted') readClipboard(true); }).catch(() => {});
    });

    // ---------- Befehlspalette (Strg+K) ----------
    const pal = document.createElement('div');
    pal.className = 'pm vx-pal';
    pal.hidden = true;
    pal.innerHTML = '<div class="pm-box"><input type="search" id="palInput" placeholder="ID / Link einfügen, Freund suchen oder Befehl … (Strg+K)" autocomplete="off" aria-label="Befehlspalette"><div id="palList" role="listbox"></div>'
        + '<p class="vx-small">Erkennt <code>usr_…</code>, <code>wrld_…</code>, <code>avtr_…</code>, <code>grp_…</code>, Instanzen, vrchat.com-Links und Gruppen-Kürzel wie <code>FURRY.1234</code>.</p></div>';
    document.body.append(pal);
    let palItems = [], palSel = 0;
    const ACTIONS = [
        ['⟳', 'Jetzt aktualisieren', () => load(true, true)],
        ['\uE06F', 'Welt-Roulette (zufällige Welt)', () => roulette()],
        ['\uE03A', 'Freunde in meine Instanz einladen', () => partyInvite()],
        ['\uE02C', 'Status: Komm vorbei', () => quickStatus('join me')], ['\uE02C', 'Status: Online', () => quickStatus('active')],
        ['\uE02C', 'Status: Frag mich', () => quickStatus('ask me')], ['\uE02C', 'Status: Beschäftigt', () => quickStatus('busy')],
        ['\uE005', 'Zwischenablage prüfen', () => readClipboard(false)],
        // 6.3: Schnellaktionen
        ['\uE068', 'Schlafmodus an/aus', () => palAct('sleep')], ['\uE00D', 'Chatbox-Rotator an/aus', () => palAct('rotator')], ['\uE04A', 'Stummschalten (VRChat)', () => palAct('mute')],
        ['\uE001', 'Chatbox leeren', () => palAct('chatbox_clear')], ['\uE05A', 'Mini-Modus ein/aus', () => palAct('mini')], ['\uE03B', 'Einstellungen öffnen', () => tab('settings')],
        ...TABS.map(t => ['\uE00F', 'Reiter: ' + $('[data-tab=' + t + ']').textContent.trim(), () => tab(t)]),
    ];
    function palAct(k) { api('ctools_hotkey', { key: 'keys.' + k }).then(r => toast((r && r.msg) || '✓')).catch(e => toast(e.message, true)); }
    let palSet = null;   // 6.3: Einstellungen durchsuchen
    const palSettings = () => palSet || (palSet = api('tools_settings').then(d => d.schema.fields.filter(f => f.type !== 'secret').map(f => ({ key: f.key, tab: f.tab, label: f.label, section: f.section, tabName: d.schema.tabs[f.tab] }))).catch(() => { palSet = null; return []; }));
    function openPalette(q) {
        palSettings().then(() => { if (!pal.hidden) renderPalette(); });
        pal.hidden = false;
        document.body.style.overflow = 'hidden';
        const i = $('#palInput');
        i.value = q || '';
        renderPalette();
        setTimeout(() => i.focus(), 0);
    }
    function closePalette() { pal.hidden = true; if (modal.hidden) document.body.style.overflow = ''; }
    function renderPalette() {
        const q = $('#palInput').value.trim(), ql = q.toLowerCase(), ref = parseRef(q);
        palItems = [];
        if (ref) palItems.push({ ic: '\uE005', label: ref.label + ' öffnen', sub: ref.id, run: () => openRef(ref) });
        if (!q) recent.slice(0, 8).forEach(r => palItems.push({ ic: '\uE02A', label: r.name, sub: { user: 'Benutzer', world: 'Welt', avatar: 'Avatar', group: 'Gruppe', instance: 'Instanz' }[r.type] + ' · zuletzt angesehen', run: () => openRef(r) }));
        if (q && !ref) {
            (state ? state.friends : []).filter(f => f.name.toLowerCase().includes(ql)).slice(0, 6)
                .forEach(f => palItems.push({ ic: f.state === 'online' ? '\uE100' : f.state === 'active' ? '\uE05A' : '\uE104', label: f.name, sub: f.state === 'online' && f.loc ? (f.loc.world_name || f.loc.label) : 'Freund', run: () => openUser(f.id) }));
            ACTIONS.filter(a => a[1].toLowerCase().includes(ql)).slice(0, 5).forEach(a => palItems.push({ ic: a[0], label: a[1], run: a[2] }));
            if (palSet && palSet.then && q.length >= 2) palSet.then(l => { const hit = l.filter(f => (f.label + ' ' + f.section).toLowerCase().includes(ql)).slice(0, 6);
                if (!hit.length || pal.hidden || $('#palInput').value.trim().toLowerCase() !== ql || $('#palList').dataset.setq === ql) return;
                $('#palList').dataset.setq = ql;
                hit.forEach(f => palItems.push({ ic: '\uE03B', label: f.label, sub: f.tabName + ' › ' + f.section, run: () => openSetting(f) }));
                $('#palList').insertAdjacentHTML('beforeend', hit.map((f, j) => '<button type="button" class="vx-pal-item" data-i="' + (palItems.length - hit.length + j) + '" role="option"><span>\uE03B</span><b>' + esc(f.label) + '</b><small>' + esc(f.tabName + ' › ' + f.section) + '</small></button>').join(''));
                const em = $('#palList .vx-empty'); if (em) em.remove(); });
            if (q.length >= 2) {
                palItems.push({ ic: '\uE004', label: 'Benutzer suchen: „' + q + '“', run: () => { tab('search'); setSearch('users', q); } });
                palItems.push({ ic: '\uE03D', label: 'Welten suchen: „' + q + '“', run: () => { tab('search'); setSearch('worlds', q); } });
                palItems.push({ ic: '\uE029', label: 'Gruppen suchen: „' + q + '“', run: () => { tab('search'); setSearch('groups', q); } });
            }
        }
        if (!q) ACTIONS.slice(0, 8).forEach(a => palItems.push({ ic: a[0], label: a[1], run: a[2] }));
        if (!ref && window.NexusAssist) { try { palItems.unshift(...window.NexusAssist.palItems(q)); } catch (e) { /* Assistent darf die Palette nie blockieren */ } }   // 9.4 lokaler Assistent
        palSel = 0;
        $('#palList').innerHTML = palItems.map((it, i) => '<button type="button" class="vx-pal-item' + (i ? '' : ' on') + '" data-i="' + i + '" role="option"><span>' + it.ic + '</span><b>' + esc(it.label) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</button>').join('')
            || '<div class="vx-empty">Nichts gefunden – anderen Suchbegriff versuchen.</div>';
    }
    function openSetting(f) { tab('settings'); setTimeout(() => { if (window.NexusSettings && NexusSettings.open) NexusSettings.open(f.tab, f.key); }, 60); }
    function runPal(i) { const it = palItems[i]; if (!it) return; closePalette(); it.run(); }
    $('#palInput').addEventListener('input', () => { delete $('#palList').dataset.setq; renderPalette(); });
    $('#palInput').addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % Math.max(1, palItems.length);
            $$('.vx-pal-item').forEach((b, i) => b.classList.toggle('on', i === palSel));
            const on = $('.vx-pal-item.on'); if (on) on.scrollIntoView({ block: 'nearest' });
        }
        if (e.key === 'Enter') { e.preventDefault(); runPal(palSel); }
        if (e.key === 'Escape') closePalette();
    });
    pal.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) runPal(+b.dataset.i); else if (e.target === pal) closePalette(); });
    document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); pal.hidden ? openPalette('') : closePalette(); } });
    $('#clipBtn').addEventListener('click', () => readClipboard(false));
    $('#palBtn').addEventListener('click', () => openPalette(''));
    function setSearch(kind, q) {
        searchKind = kind;
        $$('#searchKinds .chip').forEach(x => x.classList.toggle('on', x.dataset.kind === kind));
        $('#userSearch').value = q;
        $('#searchForm').requestSubmit();
    }
    function quickStatus(s) { api('status', { status: s, desc: state.me.status_desc || '' }).then(r => { toast(r.msg); load(true, true); }).catch(x => toast(x.message, true)); }

    // ---------- Avatar-Dialog ----------
    function openAvatar(id) {
        openModal('<div class="vx-loading">Lade Avatar …</div>');
        api('avatar', { id }).then(d => {
            const a = d.avatar;
            remember('avatar', a.id, a.name);
            $('#userBody').classList.remove('u-prof'); $('#userBody').innerHTML = (pic(a.image) ? '<div class="vx-w-hero" style="background-image:url(\'' + esc(pic(a.image).replace(/['"()\\\s]/g, encodeURIComponent)) + '\')"></div>' : '')
                + '<div class="vx-w-head"><div><h2>' + esc(a.name) + (a.current ? ' <span class="vx-pill rep">trägst du</span>' : '') + '</h2><div class="vx-u-sub">von <a href="#" data-user="' + esc(a.author_id) + '">' + esc(a.author) + '</a> · ' + esc(a.status) + (a.version ? ' · Version ' + a.version : '') + '</div>'
                + '<div class="vx-u-tags">' + a.platforms.map(p => '<span class="vx-pill">' + esc(p) + '</span>').join('') + a.performance.map(p => '<span class="vx-pill" style="--pc:#ffb86c">' + esc(p) + '</span>').join('') + a.tags.slice(0, 8).map(t => '<span class="vx-pill" style="--pc:#bd93f9">#' + esc(t) + '</span>').join('') + '</div></div>'
                + '<span class="vx-u-btns">' + (a.current ? '' : '<button type="button" class="btn btn-sm btn-gold" id="avSel">\uE06E Anziehen</button>') + '<button type="button" class="btn btn-sm" id="avTagEdit">\uE050 Tags &amp; Notiz</button><button type="button" class="btn btn-sm" id="avFav">☆ Favorisieren</button><button type="button" class="btn btn-sm" id="avUnfav">Favorit entfernen</button>'
                + '<a class="btn btn-sm" href="https://vrchat.com/home/avatar/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener noreferrer">↗ vrchat.com</a></span></div>'
                + avPerfDetail(a)
                + (a.mine ? '<div class="u-sub" data-p4="impostor" data-id="' + esc(a.id) + '"></div>' : '')
                + (a.desc_html ? '<h4>Beschreibung</h4><div class="fmt vx-u-bio">' + a.desc_html + '</div>' : '')
                + '<dl class="vx-u-facts">' + (a.created ? '<dt>Erstellt</dt><dd>' + esc(isoDate(a.created)) + '</dd>' : '') + (a.updated ? '<dt>Aktualisiert</dt><dd>' + esc(isoDate(a.updated)) + '</dd>' : '')
                + '<dt>Avatar-ID</dt><dd><code class="vx-id">' + esc(a.id) + '</code> <button type="button" class="vx-copy" data-copy="' + esc(a.id) + '">⧉</button></dd></dl>'
                + (a.status !== 'public' && !a.current ? '<p class="vx-small">Hinweis: Private Avatare anderer Personen kann VRChat nicht anziehen lassen.</p>' : '');
            favPicker('avatar', a.id, { name: a.name, image: a.image, sub: a.author }, true);
            if (window.NexusApp && window.NexusApp.entityTabs) window.NexusApp.entityTabs('avatar', a.id, a.name);
            if (window.NexusColl) window.NexusColl.decorate(a.id);
            const sel = $('#avSel');
            if (sel) sel.onclick = () => api('avatar_select', { id: a.id }).then(r => { toast(r.msg); load(false); openAvatar(a.id); }).catch(x => toast(x.message, true));
            $('#avTagEdit').onclick = () => avEditor(a.id, a.name, a.adult);
            $('#avFav').onclick = () => api('avatar_fav', { id: a.id, on: 1 }).then(r => toast(r.msg)).catch(x => toast(x.message, true));
            $('#avUnfav').onclick = () => api('avatar_fav', { id: a.id, on: '' }).then(r => toast(r.msg)).catch(x => toast(x.message, true));
        }).catch(fail($('#userBody')));
    }
    $('#avatarsBox').addEventListener('click', e => { const c = e.target.closest('[data-avatar-open]'); if (c && !e.target.closest('[data-avatar]')) openAvatar(c.dataset.avatarOpen); });

    // ---------- Instanzen merken, teilen, Party-Einladung ----------
    const bookmarks = store.get('bookmarks', []);
    function bookmarkToggle(loc, name) {
        const i = bookmarks.findIndex(b => b.location === loc);
        if (i >= 0) bookmarks.splice(i, 1); else bookmarks.unshift({ location: loc, name: name || 'Instanz', ts: Math.round(now()) });
        store.set('bookmarks', bookmarks.slice(0, 40));
        toast(i >= 0 ? 'Aus der Merkliste entfernt.' : '\uE015 Instanz gemerkt – unter Welten → Gemerkt.');
    }
    const launchUrl = loc => { const [w, ...r] = loc.split(':'); return 'https://vrchat.com/home/launch?worldId=' + encodeURIComponent(w) + '&instanceId=' + encodeURIComponent(r.join(':')); };
    document.addEventListener('click', async e => {
        const b = e.target.closest('[data-bm]');
        if (b) { e.preventDefault(); bookmarkToggle(b.dataset.bm, b.dataset.name); if (worldKind === 'bookmarks') loadWorlds('bookmarks'); return; }
        const l = e.target.closest('[data-link]');
        if (l) { e.preventDefault(); const u = launchUrl(l.dataset.link); (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast('\uE013 Einladungslink kopiert – zum Teilen einfügen.')).catch(async () => (await UI.ask('Link kopieren:', { value: u }))); return; }
        const s = e.target.closest('[data-share]');
        if (s) {
            e.preventDefault();
            const text = (await UI.ask('Text zur Einladung in Discord (optional):', { value: 'Kommt vorbei! \uE06D' }));
            if (text === null) return;
            api('discord_share', { location: s.dataset.share, text }).then(r => toast(r.msg)).catch(x => toast(x.message, true));
            return;
        }
        const p = e.target.closest('[data-party]');
        if (p) { e.preventDefault(); partyInvite(p.dataset.party); }
    });
    function partyInvite(loc) {
        loc = loc || state.me.location;
        if (!loc) return toast('Du bist gerade in keiner Instanz – erst ins Spiel gehen.', true);
        const fr = state.friends.filter(f => f.state !== 'offline').sort((a, b) => (b.favorite - a.favorite) || a.name.localeCompare(b.name, 'de'));
        openModal('<h2>\uE03A Freunde einladen</h2><p class="vx-small">Wähle, wer eine Einladung in deine Instanz bekommen soll (max. 25).</p>'
            + '<div class="vx-tools"><button type="button" class="btn btn-sm" id="pAll">Alle online</button><button type="button" class="btn btn-sm" id="pFav">\uE02E Favoriten</button><button type="button" class="btn btn-sm" id="pNone">Keine</button></div>'
            + '<div class="vx-party">' + (fr.length ? fr.map(f => '<label class="vx-party-item"><input type="checkbox" value="' + esc(f.id) + '"' + (f.favorite ? ' data-fav="1"' : '') + '> ' + statusDot(f.status) + esc(f.name)
                + (f.state === 'online' && f.loc && f.loc.kind === 'world' ? ' <small>' + esc(f.loc.world_name || '') + '</small>' : '') + '</label>').join('') : '<div class="vx-empty">Gerade ist niemand online.</div>') + '</div>'
            + '<div class="vx-u-actions"><button type="button" class="btn btn-gold" id="pGo">\uE008 Einladungen senden</button></div>');
        const boxes = () => $$('.vx-party input');
        $('#pAll').onclick = () => boxes().forEach(b => { b.checked = true; });
        $('#pFav').onclick = () => boxes().forEach(b => { b.checked = !!b.dataset.fav; });
        $('#pNone').onclick = () => boxes().forEach(b => { b.checked = false; });
        $('#pGo').onclick = () => {
            const ids = boxes().filter(b => b.checked).map(b => b.value);
            if (!ids.length) return toast('Bitte mindestens eine Person auswählen.', true);
            $('#pGo').disabled = true; $('#pGo').textContent = 'Sende …';
            api('invite_many', { ids, location: loc }).then(r => { toast(r.msg); closeModal(); }).catch(x => { toast(x.message, true); $('#pGo').disabled = false; });
        };
    }
    document.addEventListener('click', e => { if (e.target.closest('.vx-reroll')) roulette(); });
    document.addEventListener('keydown', e => { if ((e.key === 'w' || e.key === 'W') && !e.ctrlKey && !e.altKey && !e.target.closest('input, textarea, select') && roulette.last && !modal.hidden && $('#userBody .vx-reroll')) roulette(); });
    // Alle offenen Benachrichtigungen nacheinander als gelesen markieren
    if ($('#nfSeeAll')) $('#nfSeeAll').addEventListener('click', async e => {
        const btn = e.currentTarget;
        if (!$('#notifBox [data-nop="see"]')) return toast('Nichts Ungelesenes.');
        btn.disabled = true;
        // die Liste wird nach jedem Klick neu aufgebaut → immer den ersten noch offenen nehmen
        let n = 0;
        for (let b; n < 60 && (b = $('#notifBox [data-nop="see"]')); n++) {
            b.click();
            for (let w = 0; w < 30 && b.isConnected; w++) await new Promise(r => setTimeout(r, 100));
            await new Promise(r => setTimeout(r, 150));
        }
        btn.disabled = false;
        toast(n + ' als gelesen markiert.');
    });
    // Zufälliger Freund, der gerade im Spiel ist (bevorzugt in betretbaren Instanzen)
    if ($('#randomFriend')) $('#randomFriend').addEventListener('click', () => {
        const on = state.friends.filter(f => f.state === 'online');
        const open = on.filter(f => joinable(f.loc));
        const pool = open.length ? open : on;
        if (!pool.length) return toast('Gerade ist niemand im Spiel.', true);
        const f = pool[Math.floor(Math.random() * pool.length)];
        toast('\uE06F ' + f.name + (f.loc && f.loc.world_name ? ' in ' + f.loc.world_name : ''));
        openUser(f.id);
    });
    function roulette() {
        tab('worlds');
        loading($('#worldsBox'), '\uE06F Würfle eine Welt …');
        Promise.all([api('worlds', { kind: 'favorites' }).catch(() => ({ worlds: [] })), api('worlds', { kind: 'active' }).catch(() => ({ worlds: [] }))]).then(([a, b]) => {
            const all = a.worlds.concat(b.worlds).filter((w, i, l) => l.findIndex(x => x.id === w.id) === i);
            loadWorlds(['search', 'roulette'].includes(worldKind) ? 'mine' : worldKind);
            if (!all.length) return toast('Keine Welten zum Auswürfeln gefunden.', true);
            let w;
            do { w = all[Math.floor(Math.random() * all.length)]; } while (all.length > 1 && w.id === roulette.last);
            roulette.last = w.id;
            toast('\uE06F ' + w.name);
            openWorld(w.id);
            // Knopf „nochmal würfeln“ ins Welten-Fenster, sobald es geladen ist
            const add = (n = 0) => { const h = $('#userBody .vx-w-head h2'); if (h && !$('#userBody .vx-reroll')) h.insertAdjacentHTML('afterend', '<button type="button" class="btn btn-sm btn-gold vx-reroll" title="Taste W">\uE06F Nochmal würfeln</button>'); else if (!h && n < 30) setTimeout(() => add(n + 1), 200); };
            add();
        });
    }

    // Start
    load(false).then(() => load(true)).finally(schedule);
    window.addEventListener('nexus-colors', () => { try { renderFriends(); } catch (e) { /* noch nicht geladen */ } });
    window.NexusUI = { copy: copyText, ver, tcol, idColor, subnav: () => syncSubNav(), subnavRefresh: () => sideSubRefresh(), statusDot, store, pic, popMenu, renderUser, feedRow, tab, api, toast, esc, img, ago, hm, dur, clock, num, launch, openUser, openWorld, openAvatar, openInstance, openGroup, openModal, closeModal, load, readClipboard,
        state: () => state, statusDot, isoDT, renderFriends, store, prefs };
    if (window.UI) Object.assign(window.NexusUI, { ask: window.UI.ask, confirmAsk: window.UI.confirmAsk, notice: window.UI.notice });   // 9.5.2: Dialoge (nexus-dialog.js) auch über das lokale „UI = window.NexusUI“ der Module
    { const st = (window.VRCX.ui || {})['ui.start_tab']; if (st && st !== 'last') tab(st); else tab(store.get('tab', 'home'), store.get('tabSub', '')); }
    setInterval(() => { if (state && !$('[data-pane=friends]').hidden) renderFriends(); }, 60000);
})();

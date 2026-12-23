/* VRC Nexus 9.9 – 📴 Offline-Modus am PC: Banner „Offline – letzter Stand“, Abgleich beim Wiederverbinden und beim nächsten Start.
 * Gleiche Logik wie auf dem Handy (Backend backend/offline.js, Aktionen offline_status / offline_sync); die Handy-Oberfläche hat ihr eigenes Banner
 * (nexus-mobile.js), deshalb läuft dieses Modul nur ohne body.mobile. Das Banner sitzt im Inhaltsbereich zwischen den Seitenleisten. */
(function () {
    const UI = window.NexusUI;
    if (!UI || document.body.classList.contains('mobile')) return;
    const first = document.querySelector('section.vx-tab');
    if (!first || !first.parentNode) return;   // nicht angemeldet
    const T = s => (typeof window.t === 'function' ? window.t(s) : s);
    const off = document.createElement('button');
    off.type = 'button'; off.className = 'nx-offline'; off.hidden = true;
    off.setAttribute('aria-live', 'polite');
    first.parentNode.insertBefore(off, first);
    let st = null, syncing = false;
    const draw = () => {
        const down = navigator.onLine === false || !!(st && st.offline);
        off.hidden = !down;
        if (!down) return;
        const at = st && st.last_sync ? ' (' + T('Stand') + ' ' + T(UI.ago(st.last_sync)) + ')' : '';
        off.textContent = '\uE05B ' + T('Offline – du siehst die zuletzt gespeicherten Daten.') + at + ' · ' + (syncing ? T('gleiche ab …') : T('Klicken zum erneut Versuchen'));
    };
    const sync = quiet => {
        if (syncing) return Promise.resolve();
        syncing = true; draw();
        return UI.api('offline_sync', {}).then(d => {
            st = d; syncing = false; draw();
            if (d.sync && d.sync.ok) { if (UI.load) UI.load(false); if (!quiet) UI.toast('\uE05B ' + T('Abgeglichen.')); }
            else if (!quiet) UI.toast('\uE05B ' + T('VRChat ist noch nicht erreichbar.'), true);
        }).catch(() => { syncing = false; draw(); });
    };
    const poll = () => UI.api('offline_status', {}).then(d => { const was = st && st.offline; st = d; draw(); if (was && !d.offline) sync(true); }).catch(() => {});
    off.addEventListener('click', () => sync(false));
    window.addEventListener('offline', draw);
    window.addEventListener('online', () => { draw(); UI.toast('\uE05B ' + T('Wieder online – gleiche ab …')); sync(true); });
    UI.api('offline_status', {}).then(d => { st = d; draw(); if (d.enabled && d.pending && navigator.onLine !== false) sync(true); }).catch(() => {});   // Abgleich beim Start, wenn zuletzt offline
    setInterval(() => { if (!document.hidden) poll(); }, 20000);
})();

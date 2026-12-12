/* VRC Nexus 9.9.4 – Herkunftsangaben: je Seite/Fenster die Teile, die aus Fremdprojekten stammen oder daran angelehnt sind.
 * Zentrale Liste für das ⓘ in nexus-credits.js; Pflege zusammen mit THIRD_PARTY_NOTICES.md (Test: tests/credits994.test.js).
 * Schlüssel: Seiten-ID (data-pane), „login“ (Anmeldeseite) oder „modal:user|world|instance|group“ (Fenster).
 * art: 'übernommen' = Logik übernommen und angepasst, 'angelehnt' = Aufbau studiert, eigene Umsetzung.
 * Kein Inline-Skript, keine Abhängigkeit – läuft auch in Node (Test). */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m;
    else root.NexusCreditsMap = m;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const PROJECTS = {
        vrcx: { name: 'VRCX', url: 'https://github.com/vrcx-team/VRCX', copyright: '© 2019-2026 pypy and individual contributors', lizenz: 'MIT' },
        qrcode: { name: 'qrcode-generator 1.4.4', url: 'https://github.com/kazuhikoarase/qrcode-generator', copyright: '© 2009 Kazuhiko Arase', lizenz: 'MIT' },
    };
    const LIVE = { funktion: 'Live-Verbindung zu VRChat', projekt: 'vrcx', quelle: 'src/services/websocket.js', lizenz: 'MIT', art: 'übernommen' };
    const DECO = { funktion: 'Profil-Dekorationen (Rahmen, Effekte)', projekt: 'vrcx', quelle: 'src/components/IconFrame.vue, ProfileEffect.vue', lizenz: 'MIT', art: 'übernommen' };
    const TAGS = { funktion: 'Tag-Chips (Vertrauensstufen, Rollen)', projekt: 'vrcx', quelle: 'src/shared/utils/userTransforms.js', lizenz: 'MIT', art: 'übernommen' };
    const INSTX = { funktion: 'Instanz-Optionen, Ankündigung, Moderation', projekt: 'vrcx', quelle: 'src/stores/instance.js, InstanceAnnouncementDialog.vue, NewInstanceDialog.vue', lizenz: 'MIT', art: 'angelehnt' };
    const GLOG = { funktion: 'Gruppen-Protokoll (Audit-Filter)', projekt: 'vrcx', quelle: 'src/components/dialogs/GroupDialog/useGroupModerationData.js', lizenz: 'MIT', art: 'angelehnt' };
    const MAP = {
        home: [LIVE],
        friends: [LIVE, DECO],
        feed: [LIVE],
        notifs: [LIVE],
        locations: [LIVE, DECO],
        players: [DECO],
        perf: [LIVE],
        groups: [INSTX, GLOG],
        login: [
            { funktion: 'QR-Anmeldung, E-Mail-Code erneut senden', projekt: 'vrcx', quelle: 'src/views/Login/components/QrLogin.vue, src/api/auth.ts, src/stores/auth.js', lizenz: 'MIT', art: 'übernommen' },
            { funktion: 'QR-Code erzeugen', projekt: 'qrcode', quelle: 'qrcode.js', lizenz: 'MIT', art: 'übernommen' },
        ],
        'modal:user': [TAGS, DECO],
        'modal:world': [INSTX],
        'modal:instance': [INSTX, DECO],
        'modal:group': [INSTX, GLOG, DECO],
    };
    const forPage = k => (MAP[k] || []).slice();
    return { PROJECTS, MAP, forPage };
});

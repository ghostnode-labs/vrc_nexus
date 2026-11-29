'use strict';
/*
 * Kleiner VRChat-API-Mock für Oberflächen-Tests (nur Testdaten, kein echtes Konto).
 *   node tests/ui/mock-vrchat.js 8792      → http://127.0.0.1:8792/api/1
 * Anmeldung mit beliebigem Namen und Passwort „test“.
 */
const http = require('http');

const ME = 'usr_00000000-0000-4000-8000-000000000001';
const uid = n => 'usr_00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const WORLD = 'wrld_00000000-0000-4000-8000-000000000101';
const names = ['Luna Fox', 'Wolf Byte', 'Pixel Cat', 'Nova Star', 'Ember Fae', 'Kito Rune', 'Sable Moth', 'Juniper Owl'];
const friends = names.map((name, i) => ({
    id: uid(10 + i), displayName: name, status: ['join me', 'active', 'ask me', 'busy'][i % 4], statusDescription: i % 2 ? 'chillen 🎶' : '',
    location: i < 3 ? WORLD + ':1234~friends(' + ME + ')~region(eu)' : i < 6 ? 'offline' : 'private', platform: 'standalonewindows', last_platform: 'standalonewindows',
    tags: ['system_trust_basic', 'system_trust_known'], currentAvatarThumbnailImageUrl: '', userIcon: '', profilePicOverride: i % 3 === 0 ? 'https://api.vrchat.cloud/api/1/file/file_banner' + i + '/1/file' : '', bio: 'Testprofil', bioLinks: [],
    last_login: new Date().toISOString(), last_activity: new Date().toISOString(), date_joined: '2021-01-01', isFriend: true,
}));
// Profil-Dekorationen (3.1): Katalog-ID, Name oder URL – wie bei VRChat nicht dokumentiert, darum alle drei Fälle
Object.assign(friends[0], { iconFrame: 'invt_00000000-0000-4000-8000-0000000f0001', bannerColor: '3fe0c5' });
Object.assign(friends[1], { iconFrame: 'Neon Ring', nameplateEffect: 'invt_00000000-0000-4000-8000-0000000f0003' });
Object.assign(friends[2], { bannerColor: 'ff4fa3', bannerUrl: 'https://deco.test/banner.svg', nameplateEffect: 'invt_00000000-0000-4000-8000-0000000f0003', iconFrame: 'https://deco.test/frame.svg' });
const COSMETICS = {
    iconFrame: [{ id: 'invt_00000000-0000-4000-8000-0000000f0001', name: 'Sonnenrahmen', imageUrl: 'https://deco.test/frame.svg', metadata: {} },
        { id: 'invt_00000000-0000-4000-8000-0000000f0002', name: 'Neon Ring', imageUrl: '', metadata: { gradientStart: 'ff4fa3', gradientEnd: '3fe0c5' } }],
    nameplateEffect: [{ id: 'invt_00000000-0000-4000-8000-0000000f0003', name: 'Sunset', metadata: { gradientStart: 'ffae5c', gradientEnd: 'ff4fa3' } }],
    profileEffect: [], profileBackground: [],
};
/*
 * 9.1: großer, realistischer Testdatensatz (nur mit MOCK_BIG=1; ohne bleibt alles wie oben, damit die übrigen Tests gültig bleiben):
 * ~400 Freunde (lange Namen, alle Status), 32 Instanzen (öffentlich, Friends, Friends+, Invite+, Gruppe), 75 in privaten Welten,
 * 24 auf der Website/App, 40 Gruppen, 60 Benachrichtigungen; Nexus Pulse: 45 Steam-News + 30 Reddit-Beiträge mit Bildern
 * (Bild-URLs https://img.mock.test/<n>.svg – der Test leitet sie per page.route auf /img/<n>.svg dieses Mocks um).
 */
const BIG = !!process.env.MOCK_BIG;
/* 9.3: eigene Welten (Autor = ich) – Besuche/Favoriten wachsen mit der Zeit, Spieler schwanken nach Tageszeit */
const MY_WORLDS = [1, 2, 3].map(n => ({ id: 'wrld_00000000-0000-4000-8000-0000000a000' + n, name: ['Mondlicht-Terrasse', 'Pixel Arcade', 'Nebelwald'][n - 1], authorName: 'Ich', authorId: ME, capacity: 16 * n, recommendedCapacity: 8 * n,
    releaseStatus: n === 3 ? 'private' : 'public', imageUrl: '', thumbnailImageUrl: '', updated_at: '2026-11-01T10:00:00.000Z', publicationDate: n === 3 ? 'none' : '2026-01-0' + n + 'T10:00:00.000Z', popularity: 4 + n, heat: n, base: [5200, 1800, 300][n - 1], fbase: [310, 90, 12][n - 1] }));
function mySamples(w) {
    const mins = Math.floor((Date.now() - Date.UTC(2026, 10, 1)) / 60000), h = new Date().getHours();
    const { base, fbase, ...rest } = w;
    return Object.assign(rest, { visits: base + Math.floor(mins / 25) * (1 + w.heat), favorites: fbase + Math.floor(mins / 700), occupants: Math.max(0, Math.round(Math.sin((h - 14) / 24 * Math.PI * 2) * 3 + 3) * (w.heat % 2 + 1)) });
}
const WORLDS = [];
const GROUPS = [];
const NOTIFS = [];
const ACTIVE = [];
if (BIG) {
    const A = ['Luna', 'Wolf', 'Pixel', 'Nova', 'Ember', 'Kito', 'Sable', 'Juniper', 'Aurora', 'Vex', 'Mochi', 'Kaida', 'Rook', 'Sora', 'Ziggy', 'Brontë', 'Ælfric', 'Yuki', 'Nyx', 'Orion'];
    const B = ['Fox', 'Byte', 'Cat', 'Star', 'Fae', 'Rune', 'Moth', 'Owl', 'Borealis', 'Shadowpaw', 'Kitsune', 'Nightshade', 'Lightbringer', 'の夜', 'Sternenstaub', 'McFluffington', 'Protogen', 'Dragonheart'];
    const ST = ['join me', 'active', 'ask me', 'busy'];
    const SD = ['', 'chillen 🎶', 'AFK – bin gleich zurück, Essen holen und dann weiter in der Welt', 'Streaming on Twitch 🔴', 'ねむい…', 'Looking for a group for Ghost Hunt (EU, mic on)', 'DND', 'Weltbau 🛠'];
    const REG = ['eu', 'us', 'use', 'jp'];
    for (let w = 0; w < 32; w++) WORLDS.push({ id: 'wrld_00000000-0000-4000-8000-' + String(1000 + w).padStart(12, '0'),
        name: ['The Black Cat', 'Midnight Rooftop Lounge – Chill & Talk (EU)', 'Movie & Chill ✨ Extended Edition', 'Ghost Hunt', 'Furry Hideout', 'Japan Shrine 神社 – 夜桜', 'Udon Karaoke Bar', 'Avatar Testing Chamber v4.2'][w % 8] + (w >= 8 ? ' ' + (w + 1) : ''),
        authorName: 'Creator ' + w, capacity: 32 + (w % 4) * 8, imageUrl: '', thumbnailImageUrl: '' });
    for (let g = 0; g < 40; g++) GROUPS.push({ groupId: 'grp_00000000-0000-4000-8000-' + String(0xb00 + g).padStart(12, '0'), id: 'grp_00000000-0000-4000-8000-' + String(0xb00 + g).padStart(12, '0'),
        name: ['Furry Lounge', 'Night Club Collective', 'Chill Zone', 'Deutschsprachige VRChat-Community', 'Avatar Creators Guild', 'Ghost Hunters International'][g % 6] + ' ' + (g + 1), shortCode: 'GRP' + g, discriminator: String(1000 + g), memberCount: 40 + g * 97, iconUrl: '', bannerUrl: '' });
    let n = 8;
    const mk = (i, loc, extraF) => Object.assign({
        id: uid(100 + i), displayName: A[i % A.length] + ' ' + B[(i * 7) % B.length] + (i % 5 === 0 ? ' the ' + B[(i * 3) % B.length] + ' Supreme Overlord' : '') + (i > 40 ? ' ' + i : ''),
        status: ST[i % 4], statusDescription: SD[i % SD.length], location: loc, platform: i % 3 ? 'standalonewindows' : 'android', last_platform: i % 3 ? 'standalonewindows' : 'android',
        tags: ['system_trust_basic', 'system_trust_known'].concat(i % 4 ? ['system_trust_trusted'] : []), currentAvatarThumbnailImageUrl: '', userIcon: '', profilePicOverride: '', bio: 'Testprofil ' + i, bioLinks: [],
        last_login: new Date().toISOString(), last_activity: new Date().toISOString(), date_joined: '2021-01-01', isFriend: true }, extraF || {});
    let i = 0;
    // 32 Instanzen mit 1–12 Freunden (öffentlich, Friends, Friends+, Invite+, Gruppe öffentlich/Group+/Mitglieder)
    for (let w = 0; w < WORLDS.length; w++) {
        const kind = w % 6, inst = String(10000 + w * 37);
        const owner = uid(100 + i), grp = GROUPS[w % GROUPS.length].groupId;
        const suffix = ['', '~friends(' + owner + ')', '~hidden(' + owner + ')', '~private(' + owner + ')~canRequestInvite', '~group(' + grp + ')~groupAccessType(public)', '~group(' + grp + ')~groupAccessType(plus)'][kind];
        const loc = WORLDS[w].id + ':' + inst + suffix + '~region(' + REG[w % 4] + ')';
        const cnt = 1 + ((w * 5) % 12);
        for (let k = 0; k < cnt; k++) friends.push(mk(i++, loc));
    }
    for (let k = 0; k < 75; k++) friends.push(mk(i++, 'private'));
    for (let k = 0; k < 24; k++) { const f = mk(i++, 'offline', { status: ST[k % 4], platform: 'web', last_platform: 'web' }); friends.push(f); ACTIVE.push(f.id); }
    while (friends.length < 400) friends.push(mk(i++, 'offline', { status: 'offline' }));
    void n;
    const TYPES = ['friendRequest', 'invite', 'requestInvite', 'inviteResponse', 'message'];
    for (let k = 0; k < 60; k++) NOTIFS.push({ id: 'not_00000000-0000-4000-8000-' + String(k).padStart(12, '0'), type: TYPES[k % TYPES.length], senderUserId: friends[k + 8].id, senderUsername: friends[k + 8].displayName,
        message: k % 3 ? 'Kommst du mit in die Welt? Wir starten gleich die nächste Runde 👻' : '', details: k % 5 === 1 ? { worldName: WORLDS[k % WORLDS.length].name, worldId: WORLDS[k % WORLDS.length].id } : {},
        created_at: new Date(Date.now() - k * 3600e3).toISOString(), seen: k % 4 === 0 });
}
const me = { id: ME, displayName: 'Test Nutzerin', username: 'test', status: 'active', statusDescription: 'Testdaten', currentAvatarThumbnailImageUrl: '', userIcon: '', tags: ['system_trust_veteran', 'system_trust_trusted'],
    friends: friends.map(f => f.id), onlineFriends: friends.slice(0, 3).map(f => f.id), activeFriends: [], offlineFriends: friends.slice(3).map(f => f.id), bio: '', bioLinks: [], location: 'offline', presence: {} };

if (process.env.MOCK_PLUS) me.tags.push('system_supporter', 'language_deu');   // 9.2: Konto mit VRC+ (Profil-Dekoration, Bilder)

/** Testzustand: POST /__mock/set {"id","bio","age"} setzt Bio und ageVerificationStatus eines Profils */
if (BIG) {   // Online-Status aus den Orten ableiten (wie VRChat: online = im Spiel, active = Website/App)
    me.onlineFriends = friends.filter(f => f.location !== 'offline').map(f => f.id);
    me.activeFriends = ACTIVE.slice();
    me.offlineFriends = friends.filter(f => f.location === 'offline' && !ACTIVE.includes(f.id)).map(f => f.id);
}

/** 9.3 Avatare mit Leistungsbewertung je Plattform (unityPackages.performanceRating), 18+-Inhalts-Tag und Impostor-Variante – nur Testdaten */
const AVID = n => 'avtr_00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const RATE = ['Excellent', 'Good', 'Medium', 'Poor', 'VeryPoor'];
const AVATARS = Array.from({ length: 14 }, (_, i) => {
    const pk = (platform, rating, extra) => Object.assign({ platform, performanceRating: rating, unityVersion: '2022.3.22f1', variant: 'standard', created_at: '2026-0' + (1 + i % 9) + '-10T10:00:00.000Z' }, extra || {});
    const pkgs = [pk('standalonewindows', RATE[i % 5])];
    if (i % 3 !== 2) pkgs.push(pk('android', RATE[(i * 2 + 1) % 5]));
    if (i % 4 === 0) pkgs.push(pk('standalonewindows', 'Excellent', { variant: 'impostor' }));
    if (i === 5) pkgs.push(pk('ios', 'None'));
    return { id: AVID(i + 1), name: ['Fuchs Alpha', 'Kater Mio', 'Robo Zeta', 'Mondgeist', 'Wolf Byte Remix', 'Nixe Aqua', 'Drache Rot', 'Eulchen', 'Kitsune Neo', 'Panda Bao', 'Cyber Katze', 'Waldelfe', 'Husky Frost', 'Ghost Mini'][i], authorName: 'Test Nutzerin', authorId: ME,
        description: 'Testavatar ' + (i + 1), releaseStatus: i % 4 === 0 ? 'private' : 'public', created_at: '2026-01-0' + (1 + i % 9) + 'T10:00:00.000Z', updated_at: '2026-02-' + String(10 + i) + 'T10:00:00.000Z', imageUrl: 'https://img.mock.test/' + i + '.svg', thumbnailImageUrl: 'https://img.mock.test/' + i + '.svg',
        tags: i === 13 ? ['content_sex', 'author_tag_test'] : ['author_tag_test'], unityPackages: pkgs, version: 1 };
});
const extra = {};
function route(req, url, body) {
    let m0;
    const p = url.pathname.replace(/^\/api\/1/, '');
    if (p === '/__mock/set') { const j = JSON.parse(body || '{}'); extra[j.id] = Object.assign(extra[j.id] || {}, j); return [200, { ok: true }]; }
    if (p === '/auth/user') {
        const auth = req.headers.authorization || '';
        if (auth.startsWith('Basic ')) { const [, pw] = Buffer.from(auth.slice(6), 'base64').toString().split(':'); return pw === 'test' ? [200, me, true] : [401, { error: { message: 'Invalid Username/Email or Password' } }]; }
        return /auth=mock/.test(req.headers.cookie || '') ? [200, me] : [401, { error: { message: 'Missing Credentials' } }];
    }
    // Altersstatus des angemeldeten Kontos (wie VRChat: nur das eigene)
    if (p === '/ageVerification/status') return /auth=mock/.test(req.headers.cookie || '') ? [200, { status: (extra[ME] || {}).age || '' }] : [401, { error: { message: 'Missing Credentials' } }];
    if (p === '/files') {   // Galerie (Testdaten): je Tag zwei Bilder
        const tag = url.searchParams.get('tag') || 'gallery';
        return [200, [1, 2].map(n => ({ id: 'file_00000000-0000-4000-8000-00000000' + (tag === 'icon' ? '1' : '2') + '00' + n, name: tag + ' ' + n, tags: [tag], versions: [{ version: 0 }, { version: 1, status: 'complete', file: { url: 'x' }, created_at: '2026-01-01T00:00:00Z' }] }))];
    }
    if (p === '/__mock/puts') return [200, route.puts || []];
    if ((m0 = /^\/cosmetics\/index\/(\w+)$/.exec(p))) return [200, COSMETICS[m0[1]] || []];
    if (p === '/auth/user/friends') {
        const off = url.searchParams.get('offline') === 'true';
        const l = off ? friends.filter(f => f.location === 'offline' && !ACTIVE.includes(f.id)) : friends.filter(f => f.location !== 'offline' || ACTIVE.includes(f.id));
        if (!BIG) return [200, l];
        const o = +(url.searchParams.get('offset') || 0), nn = +(url.searchParams.get('n') || 100);
        return [200, l.slice(o, o + nn)];
    }
    if (BIG) {
        if (p === '/auth/user/notifications') return [200, NOTIFS];
        if ((m0 = /^\/worlds\/(wrld_[\w-]+)$/.exec(p))) return [200, WORLDS.find(w => w.id === m0[1]) || WORLDS[0]];
        if ((m0 = /^\/users\/(usr_[\w-]+)\/groups$/.exec(p)) && m0[1] === ME) return [200, GROUPS];
        if ((m0 = /^\/groups\/(grp_[\w-]+)$/.exec(p))) return [200, Object.assign({ myMember: { permissions: ['*'] }, roles: [] }, GROUPS.find(g => g.id === m0[1]) || GROUPS[0])];
    }
    if (p === '/avatars' && req.method === 'GET') return [200, AVATARS];
    if (p === '/avatars/favorites') return [200, AVATARS.slice(2, 6)];
    if ((m0 = /^\/avatars\/(avtr_[\w-]+)$/.exec(p)) && req.method === 'GET') return AVATARS.find(a => a.id === m0[1]) ? [200, AVATARS.find(a => a.id === m0[1])] : [404, { error: { message: 'Not found' } }];
    let m;
    if ((m = /^\/users\/(usr_[\w-]+)$/.exec(p))) {
        const u = friends.find(f => f.id === m[1]) || (m[1] === ME ? me : null);
        if (!u) return [404, { error: { message: 'Not found' } }];
        if (req.method === 'PUT') {
            if (u.id !== ME) return [403, { error: { message: 'Forbidden' } }];
            const j = JSON.parse(body || '{}');
            // 9.2 Profil bearbeiten: wie VRChat nur eigene Felder; zu lange Texte werden abgelehnt (nur Testdaten)
            if (typeof j.bio === 'string' && [...j.bio].length > 512) return [400, { error: { message: 'Bio too long' } }];
            if (Array.isArray(j.bioLinks) && j.bioLinks.length > 3) return [400, { error: { message: 'Too many links' } }];
            for (const k of ['bio', 'status', 'statusDescription', 'pronouns', 'bioLinks', 'userIcon', 'profilePicOverride', 'iconFrame', 'nameplateEffect', 'profileEffect']) if (j[k] !== undefined) u[k] = j[k];
            if (Array.isArray(j.tags)) u.tags = (u.tags || []).filter(t => /^(system_|admin_)/.test(t)).concat(j.tags.filter(t => !/^(system_|admin_)/.test(t)));   // VRChat behält system_-Tags
            if (j.bio !== undefined) (extra[u.id] = extra[u.id] || {}).bio = j.bio;
            (route.puts = route.puts || []).push(j);
            return [200, u];
        }
        const x = extra[u.id] || {};
        return [200, Object.assign({}, u, x.bio !== undefined ? { bio: x.bio } : {}, x.age !== undefined ? { ageVerificationStatus: x.age, ageVerified: x.age === '18+' } : {})];
    }
    // Netzwerk-Testdaten (3.2.3): feste gemeinsame Freunde und Gruppen
    if ((m0 = /^\/users\/(usr_[\w-]+)\/mutuals\/friends$/.exec(p))) { const i = friends.findIndex(f => f.id === m0[1]); return [200, i < 0 ? [] : friends.filter((f, j) => j !== i && (Math.abs(i - j) <= 2 || (i + j) % 3 === 0)).map(f => ({ id: f.id, displayName: f.displayName }))]; }
    if ((m0 = /^\/users\/(usr_[\w-]+)\/groups$/.exec(p))) {
        const G = [{ groupId: 'grp_00000000-0000-4000-8000-0000000000a1', name: 'Furry Lounge', memberCount: 120 }, { groupId: 'grp_00000000-0000-4000-8000-0000000000a2', name: 'Night Club', memberCount: 80 }, { groupId: 'grp_00000000-0000-4000-8000-0000000000a3', name: 'Chill Zone', memberCount: 40 }];
        if (m0[1] === ME) return [200, G];
        const i = friends.findIndex(f => f.id === m0[1]); return [200, i < 0 ? [] : G.filter((g, j) => (i + j) % 3 !== 1)];
    }
    if (/^\/users\/[\w-]+\/groups/.test(p)) return [200, []];
    if (p === '/worlds' && url.searchParams.get('user') === 'me') return [200, MY_WORLDS.map(w => Object.assign({}, w, mySamples(w)))];   // 9.3: eigene Welten mit Zählern, die mit der Zeit wachsen
    if (/^\/worlds\/wrld_/.test(p)) return [200, { id: WORLD, name: 'Testwelt', authorName: 'Mock', capacity: 32, imageUrl: '', thumbnailImageUrl: '' }];
    if (p === '/visits') return [200, 1234];
    return [200, []];
}

/* 9.1: Nexus Pulse – Steam-News (NEXUS_STEAMNEWS_BASE=<mock>) und Reddit-Atom (NEXUS_REDDIT_BASE=<mock>) mit Bildern; Bilder als SVG unter /img/<n>.svg */
const LOREM = 'VRChat hat heute ein neues Update veröffentlicht. Neben Fehlerbehebungen gibt es Verbesserungen bei der Leistung, neue Avatar-Funktionen und Änderungen an Gruppen-Instanzen. ';
function steamNews() {
    const T = ['VRChat 2026.4.2 Patch Notes', 'Developer Update – 28 November 2026', 'Security notice: phishing links in group invites', 'Creator Economy: Marketplace now open for everyone', 'Winter Event 2026 announced', 'Open Beta: new menu and avatar scaling'];
    return { appnews: { appid: 438100, newsitems: Array.from({ length: 45 }, (_, i) => ({ gid: String(900000 + i), title: T[i % T.length] + (i >= 6 ? ' #' + (i + 1) : ''), url: 'https://store.steampowered.com/news/app/438100/view/' + (900000 + i),
        author: i % 4 ? 'VRChat Team' : 'tupper', date: Math.floor(Date.now() / 1000) - i * 7200, contents: (i % 5 === 4 ? '' : '[img]https://img.mock.test/' + i + '.svg[/img]') + LOREM.repeat(1 + (i % 4)) })) } };
}
function redditAtom() {
    const e = Array.from({ length: 30 }, (_, i) => '<entry><id>t3_m' + i + '</id><title>' + ['Finally finished my first avatar!', 'Wie findet ihr die neue Welt? Lange Diskussion über Optimierung, Shader und Performance auf Quest', 'PSA: update your OSC apps', 'Screenshot from last night'][i % 4] + ' ' + i + '</title>'
        + '<link href="https://www.reddit.com/r/VRChat/comments/m' + i + 'x/post/"/><author><name>/u/tester' + i + '</name></author><updated>' + new Date(Date.now() - i * 3600e3).toISOString() + '</updated>'
        + '<content type="html">' + (i % 3 === 2 ? '' : '&lt;img src="https://img.mock.test/r' + i + '.svg"/&gt;') + '&lt;p&gt;' + LOREM.slice(0, 60 + (i % 5) * 50) + '&lt;/p&gt;</content></entry>').join('');
    return '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">' + e + '</feed>';
}
function svg(name) {   // unterschiedliche Seitenverhältnisse (quer, hoch, quadratisch), damit späte Bild-Höhen auffallen
    const n = parseInt(String(name).replace(/\D/g, ''), 10) || 0, wh = [[1200, 630], [800, 1000], [600, 600], [1600, 400]][n % 4];
    const hue = (n * 47) % 360;
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + wh[0] + '" height="' + wh[1] + '" viewBox="0 0 ' + wh[0] + ' ' + wh[1] + '"><rect width="100%" height="100%" fill="hsl(' + hue + ',55%,40%)"/><text x="50%" y="50%" fill="#fff" font-size="64" text-anchor="middle">' + n + '</text></svg>';
}
function raw(url) {
    let m;
    if (url.pathname.startsWith('/ISteamNews/')) return ['application/json', JSON.stringify(steamNews())];
    if (/^\/r\/\w+\/(hot|new|top)\//.test(url.pathname)) return ['application/atom+xml', redditAtom()];
    if ((m = /^\/img\/(\w+)\.svg$/.exec(url.pathname))) return ['image/svg+xml', svg(m[1])];
    return null;
}

function start(port) {
    const srv = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://x');
        let body = '';
        req.on('data', c => { body += c; });
        req.on('end', () => {
            const r = raw(url);
            if (r) { res.writeHead(200, { 'Content-Type': r[0] }); return res.end(r[1]); }
            const [code, json, login] = route(req, url, body);
            const h = { 'Content-Type': 'application/json' };
            if (login) h['Set-Cookie'] = 'auth=mock; Path=/; HttpOnly';
            res.writeHead(code, h);
            res.end(JSON.stringify(json));
        });
    });
    return new Promise(r => srv.listen(port || 0, '127.0.0.1', () => r(srv)));
}

if (require.main === module) start(+(process.argv[2] || 8792)).then(s => console.log('VRChat-Mock auf http://127.0.0.1:' + s.address().port + '/api/1'));
module.exports = { start, ME, friends, WORLD, BIG, AVATARS };

# VRC Nexus – Windows app

The complete **VRC Nexus** as a standalone program for Windows – **no server, no web space**.
All data stays on your PC. Screenshots and downloads: see the [main README](../../README.md).

## What’s inside

- 👥 **Friends** with status, location, notes, lists, watching (Windows notification when someone comes online)
- ⭐ **Favourites** (VRChat groups + your own local lists + history)
- 📜 **History** (online/offline, location changes, status, avatar, name, bio, trust) and 📈 **statistics** (playtime, timeline, encounters, heatmaps)
- 🌐 **Worlds & instances** (create, invite, join), 🎭 **avatars** incl. 🔎 **avatar search**
- 🛡️ **Groups** with moderation, posts, roles, 📅 **group calendar** (export as .ics)
- 🖼️ **Gallery** (photos, icons, emojis, stickers, prints, inventory – incl. upload)
- 🔔 **Notifications**, 🛒 **shop**, 🌍 **VRChat worldwide** (player count chart)
- 🚫 Moderation, 📰 info push, 🔍 search, edit profile & status
- 🎮 **Game & OSC** built in:
  - reads the VRChat logs (worlds, who joined/left, avatars, videos, screenshots, invites) → game log, “met”, visits
  - OSC remote: chatbox, typing indicator, avatar parameters, inputs, quick buttons, **chatbox modules & rotator**
  - 🗣 **Voice:** speech input (whisper.cpp), text-to-speech, voice commands, live subtitles & translator
- 🥽 SteamVR overlay, 🎛 Stream Deck plugin, 📺 stream bot
- Keeps running in the **tray** (closing the window minimises), optional **start with Windows**

## Versioning

Versions are **Year.Version.Patch** since the end of the beta (e.g. `2026.1.0`): **Version** for new features, **Patch** for fixes; every new year starts again at `<year>.1.0`. Up to 9.9.9 the scheme was Major.Minor.Patch – updates from there work as usual.

## Changelog

### New in 2026.3.0 – groups in the browser and safer chat
- 👥 **Groups, pictures and voice messages in the browser:** encrypted groups now work together with the browser chat on the website, as soon as it is switched on there. Please update before you use both.
- 🔐 **Groups keep themselves in order:** members who leave, return or get a new device receive exactly the keys they should have. If a message could not reach a device, the chat says so.
- 🗑 **Deleting and editing are more reliable:** a deleted or edited message is no longer delivered later with its old text, and quotes of deleted messages are emptied. If a deletion could not be sent, you see an error and can try again.
- 🚩 **Reporting:** posts and comments can be reported for suspected minors – these reports go to the website team first.
- 🔞 ***

### New in 2026.2.0 – own icons and chat in the browser
- 🎨 **Own icons instead of emojis:** every page has its own picture, and buttons, headings and menus use our own signs – on the PC and on the phone. Your own emojis (statuses, reactions, stickers, chatbox templates, buttons) stay exactly as you chose them.
- 💬 **Chat in the browser:** pair a browser with the app (Chat → Devices) and continue your encrypted chats on the website, as soon as the browser chat is switched on there. Keys never reach the server.
- 📱 **Removed devices stay visible:** if you or a contact removes a device, the chat says so, and other devices learn about it.
- 🌍 **Translations:** more texts are now available in English, French and Japanese.
- 📐 **Small phones:** the app title no longer covers the first button.

### New in 2026.1.0 – safer encrypted chat
- 🔐 **Please update soon:** this release makes the encrypted chat, channels and photo albums stricter and more reliable. For important contacts, compare the safety number once.
- 📱 **New devices are easier to see:** if a contact uses a new device, you decide whether to accept it. Members with several devices of their own confirm them once with “That’s me”.
- 💬 **More reliable delivery:** chats recover on their own after a restored backup, and members who join or get a new device receive the keys they need.
- 🚩 **Reports from encrypted channels and albums** can include a reason; the report shows whether its content could be verified.
- 🖼 **Photos in encrypted albums** keep their correct orientation (JPEG, PNG, WebP).
- 🔢 **New version numbers:** from now on year.version.patch, for example 2026.1.0.

### New in 9.9.9 – 🔞 ***
- 🔞 *** – details in the in-app 18+ changelog (only visible with Verified 18+).
- 🛡 Safer remote features: signed commands are checked strictly; stop, safeword and panic always come first.

### New in 9.9.8 – GhostID
- The app now uses the new names everywhere: your Nexus account is your **GhostID**, the Nexus profile is your **GhostProfile**, the 18+ profile is called 🔞 ***. Older notices about the Nexus account are shown with the new name.

### New in 9.9.7 – no chat with yourself
- 💬 **Own profile:** your own profile no longer offers a chat tab, „Message“, „Call“, friend request, mute, hide avatar or block; clicking your own name opens the profile instead of a chat, and „New chat“ with your own ID shows a hint.
- 🔤 **Chat with older VRChat IDs:** IDs with capital letters are compared correctly – messages from such accounts are no longer dropped, and the app never tries to „wait“ for yourself.

### New in 9.9.6 – tidier menus
- 🎮 **Game & OSC menu in sections:** Live · Avatar & OSC · Voice & translation · Automation & comfort · Stream & posters · History; the voice drop-down became a normal section.
- 🫂 **Community menu in sections:** Me · Friends · Groups & events · Exchange · 🔞 *** · Moderation – instead of one long list; sections without visible entries are hidden. Chat rooms got their own icon.

### New in 9.9.5 – friend cards fix
- 🧭 **Friend cards:** VRC+ and pronoun tags no longer break letter by letter in narrow cards – they move to their own line, names get more room, and world/instance names shorten with „…“ instead of running into the time column.

### New in 9.9.4 – up to date with VRChat
- 🔑 **New login page:** sign-in and **saved accounts** side by side, **sign in with a QR code** from the VRChat app on your phone, switch accounts in one click. Saving the password is **opt-in only** and uses the system key store (Windows DPAPI) – never in backups, exports, sync or logs; panic, sign-out and removing the account delete it.
- 🗓 **VRChat calendar:** discover and featured events, search, create and edit with repeat, languages, tags, image and group roles, instances linked to calendar events, ICS export and reminders for events you follow.
- ⚡ **Live connection to VRChat:** friend, location and notification changes arrive instantly instead of by polling (can be switched off; status in diagnostics).
- 🌍 **Instances, worlds & groups:** new instance options, world ratings, instance announcements, group galleries, group audit log with several filters, kick and warn from the instance view.
- 🪪 **Profiles:** badges block with descriptions, tag chips (e.g. VRChat Team, Early Adopter, Avatar Uploader, VRC+), profile decoration with an animated frame, account standing; favourite worlds/avatars of other people show a clear note instead of an error.
- 👉 **Boop** only by hand (never automatic). Avatar eye height with profiles and per-world values, avatar name editing, impostor info, chatbox sending limited like VRChat itself.
- 🧭 **Layout fixes:** content and profile windows never overlap the sidebars any more; the collapsed left sidebar no longer shows the wide submenu, long labels are shortened instead of overflowing; cards on the VR movement page no longer lie on top of each other; the performance page works again with the live connection.
- 🧩 **Credits:** parts of the login and session flow are adapted from VRCX (MIT) – one ⓘ per page lists the origin, full licence text under About → Thanks and in THIRD_PARTY_NOTICES.md.

### New in 9.9.0 – the big roadmap release
- 🏛 **Clubs & events:** club feed, chat, members and roles in the app; shared task lists, club goals (only links to your own pages like Ko-fi, no payments), opt-in attendance and points; role badges (Mod, Creator, Supporter); **event mode** sets status, chatbox and overlay automatically and resets afterwards (panic ends it); **stage mode** for events with speakers, listeners and „✋ raise hand“ (listeners are muted by the app); event pages with sign-up, reminder and calendar export (ICS).
- 📸 **Photo albums, end-to-end encrypted:** share albums with friends, clubs or events – GhostNode only stores encrypted data. EXIF/GPS/text is removed before encrypting, removed members can't read new photos, reporting works without breaking the encryption.
- 🗓 **Memories & meetups:** local meetup timeline (who, where, how long), „Why?“ meeting-place suggestions and „one year ago today“ – all on your device, switchable off.
- 🎙 **Voice messages, end-to-end encrypted:** push-to-talk (Alt+V), waveform, playback speed and a local transcript. Messages to people **without Nexus** wait on your device and are only delivered after they accept; message requests and a block list.
- 🔗 **Discord × VRChat (GhostNode bot 2.14):** link a Discord server with the GhostNode VRChat group – only people with a GhostNode account that has Discord and VRChat linked, with opt-out; supporter role, `/wer-online`, `/welt`, `/melden`.
- 🧩 **Plugins:** back up and restore plugin data, marketplace categories, ratings and screenshots, plugin SDK with templates and a developer test mode.
- ☁️ **Cloud backup with plugin data** (encrypted like before, restore keeps a spare copy). Backups with plugin data can only be restored with 9.9 or newer; 🔞 *** plugins are never backed up.
- 🔑 **Licences 2.0:** see your keys and devices via your Nexus account. Removing a device in the app is a convenience – to really lock a device out, revoke it on the website.
- 🖼 **Posters in the app:** list, settings, images and schedule via the dashboard connection.
- 💡 **Devices & stream:** Philips Hue as light target, volume dial, offline mode on PC, live subtitle overlay with local translation, template collection; **Android:** quick settings tiles and app shortcuts for Nexus buttons and panic.
- ♿ **Accessibility & languages:** missing field labels added, many new translations, a checking tool for untranslated texts.
- 🔞 ***
- 🌐 **Website (GhostNode):** clubs/events planning, encrypted album storage, licences 2.0, Discord link, template library; roadmap updated.

### New in 9.8.1 – Fluffogotchi on your watch
- 🐾 **Fluffogotchi on the Nexus Watch:** your Furry Hub pet now lives on the watch too – tap to boop, feed (also from the inventory), pet, hug, play and sleep, with bars for food, fun and energy and a „hunger/mood“ complication. Same rules as on the website; works fully offline.
- ⌚ **Connect the watch with GhostNode:** the watch shows a code, you confirm it under Zentrale → Mein Konto → „Uhr verbinden“. The watch only gets a key for the pet – nothing else – stored encrypted in the Android Keystore; you can disconnect it any time in „Meine Geräte“.
- 🔄 **Sync when online:** offline changes are synced as soon as the watch has internet – per pet, the newer state wins (same rule on website, browser and watch); overwritten states are kept as a backup you can restore on the website.
- 🔒 The watch talks to GhostNode only over HTTPS; locking, banning or deleting an account disconnects its watches.
- 🌐 **Website (GhostNode):** ⭐ favourites for avatar products (Jinxxy, Gumroad, Booth – price, description, link, price drops) and a 🧩 community avatar-base database; roadmap updated.

### New in 9.8.0 – VR movement: more actions and your own controller bindings
- 🎮 **Real bindings:** the VR movement page now shows the buttons SteamVR actually uses (read live from SteamVR, controller detected automatically, unbound actions marked) instead of a fixed table.
- ✏️ **Change bindings in the app:** pick hand, button and trigger (click, double click, hold, long press) for every action per controller; the app writes its own SteamVR binding „VRC Nexus“, warns about double bindings, can reset to default and opens the SteamVR binding dialog. If you chose a different binding in SteamVR, the app tells you.
- 🚀 **More actions:** snap turn left/right (15–90°), raise/lower the floor while held, flight boost while held, pause all movement, save a position and jump back to it (also as buttons in the app). New actions start unbound so nothing collides with VRChat.
- 🧪 Tests for binding validation, generated binding files and the helper protocol.

### New in 9.7.1 – keeps working when DNS fails
- 🛟 **DNS fallback:** if the GhostNode domain can't be resolved (e.g. a registrar problem), the app connects to the built-in server address instead – account, chat, live remote, marketplace, HypeRate and voice keep working. The HTTPS certificate is still checked against the real name, so a wrong address can never pretend to be GhostNode. As soon as DNS works again, the app switches back automatically. Settings → Diagnostics shows when the fallback is active.
- 🔑 **Sign-in during a DNS outage:** „Sign in with GhostNode“ then opens in a locked-down app window (only GhostNode addresses, no pop-ups, nothing stored, certificate checked) via a dedicated sign-in address; normally it still opens in your browser. Sign-in via other providers (e.g. Discord) isn't available in that window – use password + 2FA.
- 🧭 If you use a system or company proxy, the app never routes around it.
- 🧪 Tests never contact the real account server.

### New in 9.7.0 – connect with GhostNode
- 🪪 **Nexus account: connect with GhostNode.** The VRChat bio code check is gone. Tap „Connect with GhostNode“, sign in with your GhostNode account in the browser (incl. 2FA) and the app links your Nexus account – the website takes the VRChat account only from the one connected to your GhostNode account. One GhostNode account per VRChat account. Already connected devices stay signed in. On Android you connect on the PC for now (or use Nexus Web).
- 🔐 **Safer sign-in:** the app asks only for read access, sends the token only to its own server and never follows redirects; devices connected this way are signed out when the VRChat account is disconnected, the GhostNode account is locked, or the connection is released.
- 🌐 **Website (GhostNode):** Ko-fi „Tip Us“ button and automatic Supporter role, infrastructure page, own office server (Collabora) with automatic fallback, Nextcloud tools in the admin centre, improved cloud import; 🔞 ***.

### New in 9.6.0 – signed check list, Android release build
- 🔏 **One signed check list per release:** instead of a `.sig` next to every file there is one signed list `VRC-Nexus-<version>-signaturen.json` with size and SHA-256 of every download. Updates are only installed if the list is valid and the file matches; a tampered list or file is always rejected. The old `.sig` files are still published for 9.6 and 9.7.
- 📱 **Android:** the phone app is now a real release build signed with the same GhostNode key as the watch, watch face and pet; the build checks the certificate of every APK.
- 🧭 **Left sidebar:** the buttons at the bottom left (theme, owner, safety, language) no longer cover menu entries – the footer stays at the bottom and reserves exactly the space it needs.
- 🌐 **Website (GhostNode):** one profile picture for your GhostNode account (crop, re-encoded without metadata, moderation) used everywhere – website, Mastodon, game server panel and „Sign in with GhostNode“; Nexus Pulse with freely chosen subreddits and a public RSS feed; mail system with mail programs (IMAP/SMTP with app passwords), webmail and an optional switch to Mailcow (calendar, contacts, admin mailbox); firewall and per-role limits for the game server panel.

### New in 9.5.3 – window fixes
- 🪟 **Profile, group, world and avatar windows** sit strictly between the sidebars and use the full height; the chat history grows with the window, the composer stays at the bottom.
- 🧾 **Info column:** cards (e.g. „Vertretene Gruppe“) grow with their content instead of being cut off.
- 🛡 **Group moderation:** one card instead of a picker plus a card – the groups are chips inside the card; the card can be expanded again (a click inside was treated as "open profile").

### New in 9.5.2 – chat rooms, new chat, dance converter
- 💬 **Chat rooms (formerly Feed):** servers with categories and channels – the built-in GhostNode server (#ankündigungen, #allgemein, #hilfe, #welten, #events, #suche-gruppe) and one server per community space. Roles with colour, rank and 16 permissions, per-channel overrides, @mentions, replies, reactions, pins, slow mode, timeouts/kicks/bans, invites, audit log, search, notifications per channel and a member list by role. The old feed lives on as #allgemein – nothing is lost.
  - 🔒 **Encrypted channels** with our own end-to-end encryption: the website only stores ciphertext, removed members cannot read anything new, reports stay verifiable without breaking the encryption. 🌐 public channels are clearly marked and moderated (automatic moderation only flags or holds – a human decides).
  - Live updates through GhostNode Live, with polling as fallback.
- 🗨 **New private chat:** recent conversations live in the right sidebar („Zuletzt im Chat“) with unread badges and search; a conversation opens right inside the profile window (tab „💬 Chat“), group chats in their own window. Clicking a person jumps straight into the chat.
- 📦 **Dance converter (Weg 2):** the dance studio exports a `.nexusdance.json` (body incl. fingers with baked leg IK, facial morphs mapped to blendshapes, camera rig, props, credits) for the GhostNode Unity tools: **Tanz-Import** records a real humanoid clip for your avatar, the export profile **MMD-Station (Welt)** builds controllers, camera and credits, and our own slim **station** starts everyone in sync via server time, sets and restores eye height and always hands control back. The MMD camera can also be saved as camera paths for the photo studio.
- 🪟 **In-app dialogs:** text input and confirmations now use the app's own dialog (on the desktop some of these did nothing before, e.g. editing or reporting posts). Panic closes any open dialog.

### New in 9.5.1 – dance studio (live)
- 💃 **Dance studio (Tools → VR & extras, PC/VR):** load an MMD dance file (.vmd) and your music – VRC Nexus moves hips, chest, feet, knees and elbows as OSC trackers in VRChat while your head and hands stay yours.
  - Own VMD reader (Shift-JIS names, MMD curves exactly like MMD), own skeleton with leg IK, sized to your height; mirror, rotate, place and calibrate (5-second countdown).
  - Tempo 50–150 %, loop and A–B section, preview as a stick figure (front/side), up to 8 trackers at 30–90 Hz with smoothing.
  - Only sends while SteamVR is running; the preview works without VR.
- 🕺 **Avatar dance (whole body):** head, hands, fingers and body come from a real dance animation on your avatar – VRC Nexus starts it with the music over the avatar parameter `NexusDance` (works in VR and desktop, others see the whole dance). Set it up once in Unity with **Tools ▸ VRC Nexus ▸ Avatar-Tanz einrichten** (from the GhostNode Unity package): pick one or more humanoid dance clips; recommended as a VRCFury prefab (VRCFury installed via the VCC, not bundled) so your avatar stays untouched, or directly with backup copies. Stop, panic and the hand menu always hand control back.
- The tracker mode stays available (moves only hips, chest, legs and elbows – head and hands stay with your headset and controllers).
- 🎶 **Music for everyone:** the music plays on your headphones and, at the same time, on a second device such as a virtual audio cable that you pick as microphone in VRChat – own volume, offset slider (−500…+500 ms) to line up sound and movement, optional own voice mixed in. Note: the VRChat microphone is tuned for speech; music rights are yours.
- 🛑 **Stop and panic** end the dance at once: the trackers go back to a standing pose, music and virtual microphone fall silent (also from the hand menu and toy stop).
- 🧩 **Plugins:** hung plugin processes are now always ended when the app closes.

### New in 9.4.0 – Nexus OS, part 1
- 🧭 **Workspaces:** Play, Stream, Build, Moderate (plus "All") reorder the menu, open their own start page and pin their own widgets; editable, duplicable, Ctrl+Shift+W cycles through them.
- 🧩 **Customisable layout:** hide and resize cards on every grid page, save named layouts, share them as a small file (strictly checked on import, never contains personal data or IDs), preview before applying.
- 🔌 **Plugins 2.0:** choose each permission before installing, plugins can bring their own settings page (drawn and checked by the app) and their own sandboxed panel; a watchdog stops plugins that hang or flood the app. Format 1 plugins keep working.
- 🕰 **Timeline:** visits, meetings with friends, photos, new friends, events, world plans and diary on one page – filters, search, jump to date. Chats only as "N messages with X", never their text.
- 💡 **Smart suggestions (local):** status, worlds and friends you have not met for a while – every suggestion explains "why?" and can be dismissed or turned off.
- 🤖 **Local assistant (Ctrl+K):** finds help articles, opens pages, changes harmless settings and creates simple rules after you confirm – no cloud, no AI model; panic and stop always work.
- 📊 **My VRChat year:** play time, top worlds and people, months, weekday × hour heat map, streaks and a share card (names can be hidden).
- 📚 **Offline help:** 11 articles (German and English) with a search that tolerates typos; F1 opens it from anywhere.
- 👪 **Family profiles:** several local profiles on one PC with their own PIN, guest profiles and kid/teen profiles where 18+ is impossible.
- ✋ **VR hand menu:** big buttons on your wrist in SteamVR (status, friends, chatbox, OSC switches, presets, voice, photo – panic first and red).
- 🎨 **Shared design system:** the website and the app now use the same colours, sizes and building blocks; widget layouts can be moved between the website dashboard and the app.
- 🛡 **Security:**
  - Updates on PC are only installed with a valid GhostNode signature.
  - Electron 45, strict content security policy in the app window.
  - Release builds only run from fixed branches.
  - Remote control commands are signed per partner pair; home network only after pairing with a one-time code.
  - Watch, phone and second PC talk encrypted on the LAN (re-pair once).
  - Linking a Nexus account needs a code in your own VRChat bio.
  - 18+ is confirmed only on your own GhostNode website profile – the app no longer reports an age.
  - Panic works always, even without an unlock.
- 🌐 **Website (GhostNode):** archive of all versions, feedback centre for ideas and bugs, API documentation with a playground, statistics centre for the owner, help wiki in four languages, roadmap voting, community spaces for other groups and clubs, automated moderation with human review, design page, and a large security update (CSRF tokens, security headers, SSRF protection, login throttling, signed server updates, encrypted backups).
- 🔞 ***

### New in 9.3.0 – creative studio
- 🛠 **Creator studio (Tools → Creator):** plan avatar parameters and the Expressions menu, see the sync budget (256 bits) and checks (duplicate names, more than 8 entries, wrong types …), test every entry live on your avatar over OSC, export as JSON or as a Unity snippet.
- 📸 **Photo studio (PC):** camera paths with smooth movement and previews from above and the side, photo series with patterns and camera moves (orbit, zoom, raise), and a non-destructive photo editor (crop incl. 4:5 / 1:1 / 9:16, light and colour, text and stickers). Saved as a new file; metadata is always removed.
- 🎬 **Stream studio:** Nexus scenes that switch OBS, chatbox, timers and overlays together, overlays on/off, alert tests and a live preview; panic locks and clears everything.
- ⏪ **Clip replay & 🎵 music visualisation:** save the last minutes of VRChat as a video at the press of a button (kept in memory only, off until you start it), and turn music into avatar movement over OSC (bass, mids, treble, beat).
- 🧪 **Avatar test bench & expression recorder:** play through presets, expressions and parameters automatically (stop restores everything), record facial expressions as presets.
- 🖼 **Avatar gallery & performance check:** previews, tags and notes for your avatars, performance rating per platform.
- 🌍 **World statistics & world planner:** visits, favourites, trends and peak times for your own worlds, and planned meetings in them.
- 📤 **Share OSC scenes:** export scenes and recordings as signed files, strictly checked import with a timeline preview before anything is sent; publish your own scenes to the GhostNode marketplace and browse the signed scene catalogue.
- 🔊 **Audio settings for everything:** one microphone, output device, volume and mic options (echo, noise, gain) used by speech, subtitles, TTS, calls, voice rooms and the music visualisation – a module's own choice still wins. Level meter and test tone included.
- 🧭 **Two-level left menu:** opening an entry with sub-pages turns the menu into its sub-menu (“← Main menu” goes back); the footer always stays. The four buttons at the bottom have equal width. Tools no longer have a sub-tab bar – former sub-pages are tiles.
- 🕸 **Shared network:** communities are now separate islands (no more overlapping circles), labels stay readable.
- 🪟 **Windows:** profile, world, avatar and group windows use the full height (groups also the full width); the “⋯” button sits next to the avatar; group moderation shows one group with a picker.
- 🧩 **Unity tools 2.0:** Nexus tools window with checklist, avatar parameters and world blocks.
- 🌐 **Server address:** the app now starts with ghostnode-labs.dev and shows a clear message while the website is in maintenance.
- 🌐 **Website (GhostNode):** creator pages with portfolio, waiting list, shop links and statistics, commission board, marketplace 2.0 (plugins, widgets, themes, automations, scenes) and asset collection with licence notes, posters 2.0 and VIP board 2.0, contests and game jams, weekly showcase, tutorials, collaboration search, creator newsletter (opt-in), club moderation dashboard, arrangeable profile cards and new error pages.
- 🔞 ***

### New in 9.2.0 – voice rooms, own profile, Android 2.0
- 🎙 **Voice rooms (Voice 2.0):** Nexus is now its own client for the GhostNode voice server (Mumble protocol, own implementation) – no extra program needed. Sign in with your GhostNode account (guests have no access), see only your own channels (one per club, VRChat group and website role, plus admin channels), push-to-talk or voice activation, mute/deafen, volume per person and a talking indicator. Honest notice: the connection is encrypted (TLS + OCB-AES) but not end-to-end – for private talks use the 1:1 call. Panic always mutes your mic at once; whether it also disconnects voice you choose yourself.
- 👤 **Edit your own profile:** “⋯ → Edit profile” in your own profile – status and status text (with history and templates), profile picture and banner from your gallery, pronouns, bio with counter, bio links, languages (up to 3) and, with VRC+, icon frame and effects. Only changed fields are sent.
- 📱 **Android 2.0:** offline mode (friends, worlds, avatars and groups stay available, with a banner and sync on the next start), notifications without Google services through GhostNode Live (only while the app runs; nothing in private mode or after panic), and 1:1 voice calls on the phone.
- 🔄 **Settings sync 2.0:** sync your settings between your devices (also PC ↔ phone) with your own sync password – end-to-end encrypted (scrypt + AES-256-GCM), newest change per setting wins, conflicts are shown. Server addresses, webhooks, tokens and device paths never sync.
- 🌍 **Community translations:** export the missing texts of a language, translate them and import the file again (strictly checked); your translations stay local and new languages appear in the language menu.
- 🧩 **Layout:** tile sizes no longer depend on whether the menu is on the left or on top (your saved layouts are kept), “Customise” on the home page and the layout mode are one switch, and each card has at most one highlighted button.
- 🌐 **Website (GhostNode):** voice-room administration, optional public profile pages (`/u/<name>`, every field opt-in, hidden from search engines unless you allow it), Fediverse/ActivityPub for public profiles and posts (opt-in, follow requests need your approval), WoltLab forum package 1.1.0 (VRChat profile field, “now in VRChat” box, account linking) and automatic server tuning in `ghostnode update`.
- 🔞 ***

### New in 9.1.0 – layout mode 2.0
- 🧱 **Grid packs itself again after every change:** every card gets an exact place in the 4-column grid with the same small gap all around. After changing a size, expanding a section, loading pictures or fonts the grid packs again at once – free space on the right is filled, nothing overlaps, touches or gets cut off, even with hundreds of friends and long lists.
- ✋ **Drag & drop in layout mode:** move section cards by their ⠿ handle – with the mouse, by long-press on touch, or with the keyboard (arrow keys, with screen-reader announcements). A placeholder shows where the card lands; the order is remembered per page and “Reset” restores it.
- 🔢 **Columns for lists:** lists of similar items (friend locations, Nexus Pulse, the tools overview, stream alerts, clubs, market …) now ask only “how many columns?” (1–4) for the whole list; S/M/L/XL stays on real section cards.
- 📐 **Layout bar between the sidebars:** the “edit layout” bar sits between the menu and the friends list and never covers the last row.
- 🪟 **Header without a box:** title, status and buttons stand freely on the page background; a soft blur only appears while content scrolls underneath.
- 📍 **Friend locations:** “Private world” and “Website / app” use the full width with friends in columns.
- 🖼 **Nexus Pulse with pictures:** news cards show the post's picture in a fixed 16:9 frame (with a placeholder, loaded lazily), so cards no longer jump when pictures arrive.
- 📱 **Narrow windows:** the buttons at the bottom of the left menu (theme, admin, moderation, language) stay inside the menu; the home tabs keep their size.
- ✨ **Easier to read:** better contrast for watch-face preview chips and role labels in light themes, labels for emoji/kaomoji and symbol buttons for screen readers.
- 🛠 **Fixed: red error bar “Cannot set properties of null”.** Refreshing friends and status no longer fails on settings pages without the connection card, and “Game & OSC” and the stream bot no longer get stuck on an error message.
- 🎭 **Avatar per world:** a world change during the short lock is now remembered and applied afterwards instead of being skipped.
- 🔞 ***

### New in 9.0.0 – one grid, one editor, more SteamVR
- 🧱 **4-column grid everywhere:** every card area now uses the same grid with four equal columns (two on narrow windows, one on phones). Each card has one of four sizes – **S** (1 column), **M** (2, default), **L** (3) or **XL** (full width) – and free space on the right is always filled. Cards always grow with their content, so nothing overlaps or spills over a card border any more; the grid re-checks itself after expanding/collapsing sections, loading images and fonts.
- 🪟 **Windows between the sidebars:** profile, world, group and all other pop-up windows now sit between the menu on the left and the friends list on the right – both sidebars stay visible and usable.
- 👤 **Profile window rebuilt:** the left column (profile card, Message / Call / Community profile, and the five stat tiles stacked) stays put, only the right side with the tabs scrolls. “When is X online?” sits on the left of the Info tab with “My note” next to it; the duplicate “Together” section is gone (see the “Mutual friends” tab).
- 🛡️ **Group moderation as a list:** each group is a compact row (picture, name, member since, roles) – roles, kick, ban, unban and “open group” appear after expanding it.
- 💬 **Chatbox editor:** chatbox and chatbox studio are now one card – write and set options on the left, live VRChat-style preview, placeholders, presets and quick texts on the right; scheduled messages and history below. The duplicate “Recent” row is gone.
- 🥽 **SteamVR tools (Tools → SteamVR):** all devices (headset, controllers, trackers, base stations) with battery, charging and connection state, battery warnings (at your threshold and again at 10 %), make a controller or tracker vibrate to find it, switch SteamVR render resolution (50–200 % or automatic) and see your play area size. Runs as a small helper whenever SteamVR is on – no overlay needed (Settings → VR).
- ⏱ **Stopwatch & timer** with an optional live countdown in the VRChat chatbox, and 🔤 **font generator** (bold, script, fraktur, circles, wide, small caps …) to copy or send straight to the chatbox.
- 🧭 **No more jumping while scrolling:** pages and lists that redraw in the background no longer throw you back to the top.
- 🧩 **Choose your own tile sizes:** the new “🧩 Layout” button in the header lets you set every card to S, M, L or XL – on every page made of cards, including settings, tools and sub-tabs; your choice is remembered per page and sub-view (“Reset” restores the defaults).
- ✨ **Cleaner, easier to read:** the whole app follows Apple's design principles now – no text smaller than 12 px, enough contrast in every theme, one clear system font, bigger click targets, a visible keyboard focus ring, one highlighted main button per card, glass effects only on floating bars, and respect for Windows' reduce-motion, transparency and contrast settings. Your themes and the neon look stay.
- 🍂 **New theme “Warm”:** a calm, light theme with warm off-white, orange, blue and green accents (Settings → Appearance).
- 📌 **Header stays put:** title, status, panic button and account stay at the top while you scroll, with no empty space above them any more; menus and sub-tabs stick right below.
- 📐 **Play area profiles (Tools → Spielbereich & Auflösung je Welt):** save your SteamVR play area under a name and switch between them. Before applying, the current area is backed up – one click on “Undo” brings it back. Profiles only fit the same base-station/tracking setup.
- 🖥 **Render resolution per world:** rules “world → resolution” that apply automatically when you join a world; elsewhere the resolution stays unchanged (or automatic / a fixed default).
- 📍 **Tracker overview & calibration help:** all trackers with battery, connection and SteamVR role, your own labels (hip, feet, chest …), “Find” shows a blinking ring above the tracker in VR, and a step-by-step calibration checklist with a live “all trackers tracked” indicator.
- 🔋 **Batteries in the HUD and on the watch:** controller and tracker batteries as a compact line in the VR HUD (Settings → VR) and as a new “Batteries” page on the Nexus Watch, which vibrates once when a device drops below your warning level.
- ⏳ **Instance queue:** when an instance is full, “Queue” in the instance window checks every 45 s (30–300 s) and sends you a self-invite as soon as a slot is free – one queue at a time, longer waits on errors, stops after 60 minutes at the latest.
- 🎭 **Avatar per world:** rules “world → avatar”, optionally switching back when you leave. Panic always wins, and 18+ avatars are never switched to automatically without the unlock.
- 🔔 **World watch list:** bookmark worlds (🔔 in the world window or the Collection); they are checked for updates every 6 hours and marked “updated”.
- 🔞 *** (details in the app)

### New in 8.5.4
- 🎨 **No more empty space above the header:** the top bar (title, status line, panic button, account) now starts right at the top of the window.

### New in 8.5.3
- 🛠 **Fixed: VIP board package showed no menu in Unity.** The scripts were wrapped in a `UDONSHARP` compile switch that VRChat Worlds SDK projects do not set, so Unity compiled them as empty files. The switch is gone; *Tools → GhostNode → VIP-Tafel erstellen* now appears (also for the NexusToyBridge world script).

### New in 8.5.2 – VIP board for VRChat worlds
- 🌟 **GhostNode VIP board (Unity package):** `GhostNode-VIP-Board.unitypackage` is now attached to every release. It adds an UdonSharp board that loads VIP / Ko-fi supporter lists from a GitHub Gist (trusted by VRChat) or the GhostNode website, pages through names, highlights players in the instance, fires events for VIPs and can hand the names to a door/keypad system. *Tools → GhostNode → VIP-Tafel erstellen* builds the neon board and saves it as a prefab. Requires Unity 2022.3.22f1 with the VRChat Worlds SDK (VCC).
- The lists are managed on the GhostNode website (Admin → VIP lists), with an optional Ko-fi webhook and an automatic Gist mirror.

### New in 8.5.1
- **Fixed: expandable sections closed by themselves.** Pages that refresh in the background redrew their collapsible sections and reset them. Now every expandable section on every page (desktop and Android) keeps the state you chose – also after a refresh and after restarting the app.

### New in 8.5.0 – Layout & Stream Deck Neo
- **Masonry layout everywhere:** card grids no longer leave large empty gaps under shorter cards – cards now stack up in every column (e.g. Game & OSC, Charts, Recap, Admin). Content and the community feed/profile now use the full width.
- Stream Deck plugin 1.11: new “Infobar (Neo)” action for the Stream Deck Neo – world, players, heart rate, friends online and notifications (or your own placeholders) in the Neo's info bar. Requires Stream Deck app 7.6 or newer.
- Fixed a test that depended on the time of day.
- 🔞 ***

### New in 8.4.0 – Tags
- **🏷 Assign tags (Admin, owner only):** pick a person from your friends list (picture + name) or by VRChat ID / profile link, toggle tags as chips, choose a duration (unlimited / 30 / 90 / 365 days) and a note. New cosmetic tags **VIP, Partner, Event team, Artist** join Supporter, Moderator, Creator and Beta tester. The list shows every assigned tag with colour chips, expiry and status, with edit (re-issues and replaces the old key), extend and revoke.
- **Automatic delivery:** recipients no longer need to paste a key. The owner's app uploads the signed keys on sync, and the recipient's app fetches its own keys via its Nexus account at start, every 6 hours or with “Fetch tags” – signatures are verified exactly as before. Manual entry still works. Moderator keys are still handed over personally.
- **Tag badges** in “Your licence”, in the community profile and on the web profile. Cosmetic tags are badges only and grant no permissions; “Owner” is not an assignable tag.

### New in 8.3.3
- Small fixes and more consistent safety buttons across PC, phone and watch.
- 🔞 ***

### New in 8.3.2
- ⌚ **Fixed: pairing on the watch** – the keyboard no longer closes while you type the pairing code or PC address (a background update check or refresh rebuilt the screen). What you typed is kept, and the Done key / the "Pair" button closes the keyboard properly.

### New in 8.3.1
- Native dropdowns now open in the dark theme everywhere.
- 🔞 ***

### New in 8.3.0 – Signal encryption, open source
- **Private chat now uses the official Signal library (libsignal)** on desktop: new conversations between two desktop devices are set up with PQXDH (post-quantum, Kyber) and the Signal Double Ratchet from `@signalapp/libsignal-client`. Devices announce which protocols they support; phones and older versions keep using the existing Nexus protocol, existing conversations and history stay readable and keep working.
- **Signal safety number** in the chat (🔐): compare the libsignal fingerprint for each device pair; the all-devices number stays.
- **VRC Nexus is now free software under the GNU AGPL v3.0** (`AGPL-3.0-only`). *More → About* links to the source code of the installed version and shows the new **Credits** section.

### New in 8.2.0 – Watch tiles, everyday tools, Web Nexus
**⌚ Watch**
- **Tiles:** "Nexus – heart rate & status" (heart-rate ring, world, friends online) and "Nexus – quick actions" (sleep mode, chatbox quick texts, macros). The PC can add them via ADB (Tools → 📡 Devices → 🧩 Tiles).
- **Complications** for any watch face: heart rate (watch sensor or the source VRC Nexus uses) and VRChat status (friends online / world · players).
- **Watch face backgrounds:** choose a background (six built-in images or black), a colour theme and whether to show seconds in the watch face editor; ranged-value complications are drawn as rings. Fixed two schema errors in the face XML; CI now validates it against Google's official Watch Face Format schema.
- **More on the wrist:** chatbox quick texts (editable on the PC), PC macros and avatar presets, heart-rate alarm, discreet mode; unpairing on the watch also removes it on the PC.

**🧰 Everyday (Tools, desktop and Android)**
- **Status timer**: set a status and text for a while (or until a time, `{zeit}` inserts the end time) – it switches back automatically afterwards, unless you changed it yourself in the meantime.
- **Online reminder**: "when X comes online, remind me to …" – one-time, then moved to "done".
- **Friends' local time**: assign a time zone to friends and see their local time, the difference to yours and a 🌙 when it is night there.
- **Notepad**: notes with colours, pinning and search; lines starting with `- [ ]` become clickable checkboxes.
- **Birthday calendar**: birthdays (from friend notes) and friendship anniversaries as a list and as a yearly recurring ICS calendar file.
- **Playtime budget**: daily and weekly budget with a friendly early warning (game log on PC, own online history on Android). No blocking.
- **VRChat server status** from status.vrchat.com, optional notification on new outages.
- **Keep in touch**: a daily nudge for people you want to stay in contact with.

**🌐 Web Nexus (ghostnode-labs.dev)**
- New **My Nexus** menu: **Devices & watch** (battery level and charging state reported by the desktop app, low-battery warning, signed-in devices), **heart-rate history** (24 h / 7 / 30 days, zones, CSV, only visible to you, kept 30 days), **weekly recap** and a **world wishlist** that ticks itself off when you visit.
- Profile badges and completeness, push reminders for club events and low battery.
- The desktop app now sends heart rate and devices (with battery) to Web Nexus.

**Fixes**
- The Devices page uses the full width; devices that never connected show "never connected" instead of "last never".
- 🔞 ***

### New in 8.1.2 – Watch face
- ⌚ **VRC Nexus as your watch face:** new watch face "VRC Nexus" for Wear OS 4 and newer (Galaxy Watch 4 and later with current updates, Pixel Watch). It is made in Google's new Watch Face Format, the only format Wear OS still supports. Dark Nexus look: big time, seconds (hidden in always-on mode), date, heart rate, a battery ring and two fields you can fill yourself – by default steps and battery. Pick "App shortcut → Nexus Watch" there to open the watch app with one tap.
- 📲 **Installed together with the watch app:** Tools → 📡 Devices → "Install / update watch app" now also puts the watch face on the watch and tries to set it as the active watch face right away. If your watch does not allow that, long-press the current watch face and choose "VRC Nexus".
- The watch face is also attached to every release as `VRC-Nexus-WatchFace-…-wearos.apk`.

### New in 8.1.1 – Updates arrive again
- 🛠 **Fixed: updates since 8.0.19 never reached Windows, Linux and macOS.** One automatic test only failed on GitHub's build machine (it found the Android tools installed there), so the build stopped before the installer was made. The fixes from 8.0.20, 8.0.21 and 8.1.0 now finally arrive with this version.
- 🔞 ***

### New in 8.1.0 – Shared plugins & GhostNode account
- 🧩 **One plugin system for VRC Nexus and D2 Nexus:** the `.nxp` format is now shared with D2 Nexus (Destiny 2). A plugin with `"apps": ["vrc", "d2"]` in its `plugin.json` runs in both apps; plugins without `apps` stay VRC-only as before. Rights of the other app (`destiny`) are shown but never granted here.
- ◈ **GhostNode account in the Plugins tab:** sign in with your ghostnode-labs.dev account in the browser (normal login including two-factor). No ID to type in – the sign-in stays saved (encrypted) until you sign out. Plugins with the new `ghostnode` right use it.
- 🛡 **GhostNode admin panel as a plugin** (bundled, one click to install): server overview, plugin review (approve/reject), users (lock/unlock), audit log and D2 chat moderation. Works the same in D2 Nexus. The website checks admin rights on every request.
- 🛒 **Shared marketplace with tags and games:** the marketplace shows which game a plugin is for (🥽 VRChat / 💠 Destiny 2) and its tags; click a tag to filter. VRC Nexus only lists plugins made for VRChat.

### New in 8.0.21 – Bug fixes
- 🛠 **Fixed: a tab in the 18+ area could hang on "Lade …" forever.** It now loads normally. If loading ever fails, the tab shows the error with a "Try again" button instead of retrying endlessly in the background.
- 🔞 ***

### New in 8.0.20 – Live service
- ⚡ **Real-time connection to the GhostNode server:** on the new root server, VRC Nexus keeps a live WebSocket connection (`/live/ws`) instead of asking the website for news every second. Messages arrive at once, and both the PC and the server have less to do. The website still checks every connection the same way as before.
- 🔁 **Automatic fallback:** where the live service is not available (for example older hosting) or the connection drops, the app keeps working the previous way and reconnects on its own.
- 🖥 **New server component `apps/nexus-live`** (Node.js, no dependencies), installed by the root server script as its own service with watchdog and admin dashboard.
- 🔞 ***

### New in 8.0.19 – Watch installer
- 📲 **Install and update Nexus Watch from the PC:** under Tools → 📡 Devices there is a new "Install / update watch app" card. It uses the watch's Wi-Fi debugging (ADB). Pair once with the code shown on the watch, then connect and install the latest version with one click. If the PC has no `adb` yet, the app downloads it from Google's Android Platform Tools on request and unpacks only `adb`. Only Wear OS watches are accepted, and only the watch APK from the official release is installed.
- ⌚ **The watch no longer installs updates itself.** Wear OS often blocks installations started in the background, which caused the updater error. The watch now only checks for a new version and shows "Update available – install on PC" (once per version as a notification). A GitHub rate limit shows a clear message instead of an error code.

### New in 8.0.18 – Clearer website errors
- 🛠 **Fixed: "Antwort kein JSON" when connecting the Nexus account.** If the GhostNode website answers with an error page instead of data (server error, host firewall, a page that is being updated), the app now says what happened – with server name and HTTP status – instead of a bare "no JSON". Short hiccups (for example right after a website update) are retried once automatically, and the app re-checks which server address answers correctly. A PHP notice in front of the answer no longer breaks the connection. Applies to account, chat, community, warning list, licence and remote control.
- 🖥 **HypeRate relay for game panels:** the relay now also reads `SERVER_PORT` and an optional `HOST` (e.g. `127.0.0.1` behind a reverse proxy); a ready-made panel egg is included in `apps/hyperate-relay`.

### New in 8.0.17 – Local scene companion
- 🫶 **A local companion for sessions:** short, friendly hints at the right moments (start, regular check-ins, breathing hint at a high heart rate, breaks, end) in three styles. Runs entirely on your PC – no cloud, no AI service, no data leaves your computer.
- 🔞 ***

### New in 8.0.16 – Wearables (experimental)
- 🦺 **bHaptics wearables** (vest, arm bands, mask, gloves, feet) can now be connected through the bHaptics Player app on your PC – no extra software from us, local connection only. Experimental: feedback welcome.
- 🔞 ***

### New in 8.0.15 – Safety center
- 🛡 **Safety center with a personal block list:** a checklist shows what helps in an emergency (emergency contacts, safeword, panic, breaks, stop on watch or phone). People on your block list can never control anything of yours remotely, and you get a silent notice (never in the chatbox) when they join your instance. The list stays encrypted on your device and can be shared end-to-end encrypted with trusted people.
- 🔞 ***

### New in 8.0.14 – Watch gestures, synchronised devices
- 🤚 **Shake the watch** (🧰 Tools → 📡 Devices → *Shake watch*): shaking firmly three times stops everything or triggers your safeword – your choice, off by default. Works while the Nexus Watch app is open, no extra permission.
- ⏱ **Devices in sync:** each connected device can get its own reaction time, so all of them react at the same moment; an extra offset keeps your own devices in step with a remote partner. Stopping always happens instantly.
- 🔞 ***

### New in 8.0.13 – Per-device visibility
- 🙈 **Hide 18+ content per device** (🧰 Tools → 📡 Devices → 🔞 button next to each paired watch or phone): that device then shows and controls no 18+ content at all. Panic, safeword and "stop" keep working on every device, always.
- 🔞 ***

### New in 8.0.12 – Pattern previews
- 〰 Pattern buttons now show a small preview curve, computed locally.
- 🔞 ***

### New in 8.0.11 – Device hub
- 🧭 **All devices at a glance** (🧰 Tools → 📡 Devices): this PC, paired watches, phones and laptops, and the heart rate source, each with connection status and **battery level**. Devices below 20 % are highlighted. The Nexus Watch now reports its battery to the PC (no extra permission needed).
- 🔞 ***

### New in 8.0.10 – Automatic breaks
- ⏸ **Automatic breaks** for long sessions: after a set time in a row, or optionally above a heart rate limit, output goes to zero for a few minutes and then continues where it left off. You can end the break early.
- 🔞 ***

### New in 8.0.9 – Panic on every paired PC
- 🚨 **The panic button now reaches every paired PC.** If you have paired a laptop with your main PC (🧰 Tools → 📡 Devices → home network sync), a panic on the laptop stops the main PC right away, and a panic on the main PC reaches all paired PCs within 10 seconds. It works on your home network only, with no server involved. Panic can only switch things off, never on, and older panics are not replayed after pairing.
- 🔞 ***

### New in 8.0.8 – Phone remote via pairing, "Devices"
- 📱 **PC remote on the phone now uses direct pairing** instead of the dashboard link. Enter the PC address and the 6-digit code once; after that the phone talks straight to the PC on your home network, with no dashboard address or device token needed.
  - Available: chatbox, presets & macros, sleep mode, emergency buttons (18+ only with unlock).
  - New: simple VRChat inputs (jump, mic, quick menu, run, "typing …"). The PC only accepts this fixed list from the phone.
  - "Tools → Connect to PC" on the phone now opens the same page.
- 📡 **"Nexus Watch" is now "Devices"** (🧰 Tools → 📡 Devices): one place to pair the watch, phone and laptop. Paired devices show their type (⌚ / 📱 / 🖥). The "find watch" button only appears for watches.
- 🗺 Roadmap: new "Planned for the future" list – first entry: an Ubuntu Touch version (Android offshoot).

### New in 8.0.7 – Swipe gestures
- 👆 **Swipe gestures in the phone app** (also on touch screens) – the "⟳ Refresh" button is gone:
  - ⬇ **Pull down** at the top of a page = refresh. A spinner follows your finger; pages with their own reload, like the gallery, use theirs.
  - ⬅ ➡ **Swipe sideways** = previous/next page of the bottom bar (Home · Friends · Community · Buttons), with a short slide animation.
  - ➡ **Swipe in from the left edge** = open the menu; ⬅ swipe inside the menu = close it.
  - ⬇ **Swipe down on an open profile** = close it.
- Gestures never fire on text fields, sliders or sideways-scrolling bars, and pull-to-refresh only works when the page is scrolled to the top.
- They can be turned off under Settings → Appearance → Accessibility → "Swipe gestures", which brings the ⟳ button back. On the PC with a mouse, nothing changes: the button and the R key stay.

### New in 8.0.6 – Plugin tabs
- 🧩 **Every plugin gets its own tab**: the plugin page now has a tab bar `⚙ Settings | 🛒 Marketplace | Plugin 1 | Plugin 2 | …`. Each plugin tab shows the plugin's status dot.
  - **Settings**: install (.nxp or example), plugin folder, pause all, and the overview of every plugin with on/off, rights, restart, log and remove.
  - **Marketplace**: now its own tab instead of a toggle button.
  - **Plugin tabs**: the plugin's own interface with its controls.
  - The last open tab is remembered. After an install, the new plugin's tab opens automatically. If a plugin is removed, the page falls back to Settings.

### New in 8.0.5 – Watch app 2.0, health, VR hand menu & themes marketplace
- ⌚ **Nexus Watch 2.0 – watch faces**: Classic, Big time, Analog (hands plus a heart-rate ring that fills from 40 to 200 bpm), Minimal (time and heart rate only, ☰ opens the menu), Health (VR time today, breaks, minutes to the next break, steps) and Friends & world. Choose on the watch (Settings → ⌚ Watch face) or on the PC (🧰 Tools → Nexus Watch).
- 🚶 **Steps from the watch** (opt-in, "Physical activity" permission). The daily step count from the watch's step counter (it survives watch restarts) is sent to the PC with the heart rate, at most once a minute and only when it changed.
- 📈 **Health** (📔 Diary → 📈 Health): activity and break statistics over 7 / 30 / 90 days, built from the break coach, the per-minute heart rate and the watch steps. It shows:
  - average VR time per play day with a trend versus the previous period;
  - breaks per hour of VR and the longest stretch without a break;
  - average steps and the heart-rate range;
  - a day chart and friendly tips (no diagnosis).
  - CSV export; everything stays on the device. The day view of the diary shows the steps, too.
- ✋ **VR overlay 2.0 – hand menu**: a new first tab on the wrist overlay with nine large buttons:
  - 🚨 panic (tap twice so a slipping laser can't trigger it), private mode on/off, 🌿 log a break;
  - 🎙 mic, 📸 photo, 💡 lights off;
  - busy / online, hide.
  - Your first macros appear below.
  - A new SteamVR action **"Open hand menu"** (bind it under SteamVR → Controller bindings) shows the overlay and jumps straight to it.
- 🎨 **Custom themes & themes marketplace** (⚙️ Settings → Appearance):
  - Build your own theme from the current colors with a live preview: 13 colors, dark/light.
  - Share it as an `NXT1.…` code or JSON, import codes, or install themes from the new **themes marketplace** on the GhostNode website (`themes.php`).
  - A theme is **only #rrggbb colors** – no CSS, no code – and is checked identically on the website and in the app, including a minimum text contrast of 4.5 : 1.
  - The catalog is Ed25519-signed with the same key as the plugin marketplace.
  - Submissions are reviewed before they are published.

### New in 8.0.4 – Linux, macOS, Steam Deck & home network sync
- 🐧 **Linux and macOS builds**: every release now also ships the following, built automatically in CI:
  - Linux AppImage and tar.gz (x64, runs on the Steam Deck in desktop mode);
  - macOS .dmg and .zip for Apple Silicon and Intel.
- 🐧 On Linux and the Steam Deck, VRChat runs through Proton. VRC Nexus finds its game log, config.json and OSC folder in the Proton prefix of every Steam library, including an SD card, Flatpak Steam and Snap Steam.
- 🍎 macOS has no VRChat, so the game log and OSC features stay idle there. Friends, clubs, phone, watch and everything web-based work.
- ⚠️ The Linux and macOS files are not signed. On macOS, right-click the app and choose Open the first time.
- 🎮 **Steam Deck & controller companion**:
  - Every page can be operated with a gamepad: the D-pad or left stick moves the focus spatially, A selects, B goes back or closes, LB/RB switch the menu page and Start jumps to the search.
  - **Holding Y for 1 s triggers panic**, so safety stays reachable without mouse or keyboard.
  - On the Steam Deck, **Deck mode** switches on automatically with larger touch targets for 1280×800 (can also be forced on or off).
- 🏠 **Cloud-free home network sync PC ↔ laptop** (⚙️ Settings → System):
  - One PC is the hub, using the existing watch/phone connection. The other PC pairs with its address and the 6-digit code.
  - A paired PC may **only** sync: no actions, no panic, no chat (the server answers 403).
  - Content and merging work as in the dashboard sync, end-to-end encrypted with your backup password. The hub only stores the encrypted block and syncs itself too.

### New in 8.0.3 – Accessibility & local voice commands
- ♿ **Accessibility** (⚙️ Settings → Appearance → Accessibility):
  - Full keyboard control: a "Skip to content" link on the first Tab, arrow keys / Home / End in the main menu, Alt+1 … Alt+9 for the first menu items and Alt+0 for the search.
  - Clickable cards (friends, worlds, avatars, groups) can be reached with Tab and opened with Enter or Space.
  - Dialogs move the focus inside, keep Tab inside, and return the focus when closed.
  - A strong focus outline appears only when you use the keyboard.
  - Text size now goes up to 160 %.
  - New options: underline links, and reduced motion (follows the operating system or can be set by hand).
  - Screen readers: icon-only buttons get their tooltip as their name, page changes and toasts are announced, and the page language is set.
- 🗣 **App voice commands** (🎙 Speech → App voice commands): say the wake word (default "Nexus") followed by a command:
  - panic, private mode on/off, log a break, smart-home light on/off;
  - VRChat status busy / online / join me;
  - switch OBS scene by name, open a page ("Nexus open friends"), press any button from the button builder by name, and "Nexus help".
  - Recognition is the existing local whisper.cpp pipeline (offline, or your own OpenAI key), and command sentences never go to the chatbox.
  - "Panic" also works without the wake word in a short sentence (can be turned off).
  - A test field checks a sentence without triggering anything.
  - The wake word can be changed (one or two words, e.g. "Hey Ghost").

### New in 8.0.2 – Settings sync, portable stick, plugin rights 2.0 & multiple monitors
- 🔄 **Encrypted settings sync** (⚙️ Settings → System): keeps PC, laptop and phone on the same settings over your existing dashboard connection. The server only stores one block encrypted with your backup password (AES-256-GCM, same technique as the cloud backup). Merging works per setting: changes made on only one device are kept on both, and if both changed the same setting the version already on the server wins. Secrets, tokens, device-specific addresses and the energy mode always stay on each device. Comfort, break-coach and smart-home rules are synced too (without devices or tokens). Sync runs automatically every 10 minutes or with a button. Simultaneous changes are detected (HTTP 409) and merged again
- 📦 **Portable from a stick**: the portable Windows version can now keep all data (account, settings, database) in a `VRC-Nexus-Daten` folder next to the .exe. One button in ⚙️ Settings → System copies everything over and restarts, after which nothing is written to the PC. Caches are skipped
- 🧩 **Plugin rights 2.0**: every right a plugin requested now has its own switch, which takes effect immediately and restarts the plugin. Each right also shows how often the plugin used it since start and when it last did. **Pause all plugins** stops every plugin at once, and they stay paused after a restart until you turn it off. Crash restarts respect the pause
- 🖥️ **Multiple monitors**: the window position and size (including maximized) are remembered per monitor arrangement, so "laptop alone" and "laptop + two monitors" each get their own layout. If a monitor is unplugged, the window comes back to the visible screen

### New in 8.0.1 – Smart home & energy mode
- 💡 **Smart home** (🧰 Tools → 💡 Smart home & energy): your lights react to VRChat – 🌐 a color per world (your own color per world, otherwise a fixed color derived from the world name), ❤ heart rate as a blue→green→yellow→red gradient (at most every 10 s, only on change), 🚨 panic light and 😴 dimming in sleep mode. Supports **Home Assistant** (REST, long-lived token stored encrypted and never shown again), **WLED** (JSON API, just enter the IP) and **custom webhooks** (JSON POST) – directly in your home network, no cloud account, no extra packages. In private mode no world name is sent. Errors go to a small log instead of interrupting you; a 💡 test button checks every target
- 🔋 **Energy mode** for laptops and Steam Deck: off / automatically on battery / always. Background tasks without a safety role (automation, dashboard link, insights, OSC tools, together, diary, break coach, stream watch, smart-home heart rate) run 2–6× less often, and the interface skips animations. Toys, panic, safeword, heart rate, OSC input and game-log events are never throttled

### New in 8.0.0 – Diary, VR break coach, diagnostic report
- 📔 **Daily diary** (🧰 Tools → 📔 Diary & breaks): every day summarises itself from the game log – worlds with time spent (same world merged), people you met, photos, avatar changes, videos and play time – plus the day's heart rate (min/avg/max, collected every minute while a heart-rate source runs) and your VR breaks. Add your own note, a mood and ⭐ for special days. Month calendar shows active days at a glance; copy any day as text/Markdown. Everything stays on your device; in private mode no photo file paths are shown
- 🌿 **VR break coach**: friendly reminders while you are in VR – a break after X minutes in a row (with “⏰ later”), optional drink reminder and 20-20-20 eye tip. VR is detected via the SteamVR helper's FPS (or “whenever VRChat runs”). Answers also work on the Nexus Watch; never in the chatbox; silent in sleep and event mode. A real break (headset off for a few minutes) resets the counter and is written to the diary (VR minutes, breaks, longest stretch). While the coach is on, the simple 5.0 break hint stays quiet
- 🩺 **Diagnostic report** (🧰 Tools → 📈 Performance & diagnostics): checks VRChat login, OSC, VRChat running, SteamVR helper, heart rate, database, reachability of VRChat and GhostNode, recent errors and performance – each with ✅ / ⚠ / ❌ and a tip. Copy the report to send it; it never contains keys, tokens, passwords, names or IDs and is never sent automatically. Recent errors are now always remembered in memory for this (the log file still only with debug mode)

### New in 7.3.4 – Performance check
- 📈 **Performance check** (🧰 Tools → 📈 Performance check): live view of everything VRC Nexus uses – all its processes together and per part (main process/backend, window, GPU, helpers), CPU, event-loop delay, VR FPS from the SteamVR helper, system memory/CPU and VRChat's own memory for comparison (Windows), with a 10-minute chart
- ⏺ **Record a measurement** – e.g. a whole VR session (one data point every 5 s, up to 4 h): afterwards you get averages, peaks, 95 % values, memory growth, share of your RAM, VR FPS and a plain-language rating (🟢 fine / 🟡 noticeable / 🔴 high) including whether optimisations or a lean helper (e.g. in Rust) would be worth it
- 📋 The last 10 measurements are kept on your PC (numbers only – no worlds, names or IDs); **copy the report** to send it to us. The live view only runs while the tool is open or a measurement is recording

### New in 7.3.3 – Settings for every Android widget
- ⚙ **Every home-screen widget now has its own settings** – tap the small ⚙ on the widget, or long-press → “Customize widget” on Android 12+ (on older Android the settings open when you add a widget; Back keeps the defaults). Each widget instance keeps its own values, so the same widget can look different on two home screens
- 🎨 **For all widgets:** theme (dark / light / transparent), text size (small / normal / large), show or hide the “as of” time, and which section opens when you tap the widget
- 👥 **Friends online:** number of friends in the list (0–8), status dot, unread-notification count
- ❤ **Heart rate & PC:** show world (never in private mode) and player count, “sleep mode on” note
- 📅 **Next events:** number of events (1–6), only groups you follow ⭐, anniversaries and birthdays on/off
- 🔔 **Notifications:** number of entries (1–6), message text on/off, counter on/off
- ⚡ **Quick access:** choose the four buttons (friends, events, clubs, buttons, community, notifications, PC, home, settings) and show or hide 🛑 panic
- 🐾 **Nexus Pet 1.1:** widget settings as well – theme, text size, name, status line, values as numbers instead of hearts

### New in 7.3.2
- 🔞 *** (details in the app under “About” when NSFW is unlocked)
- 🚪 **Door list for club events:** club staff can tick off people with a confirmed RSVP at the entrance (`🚪 Door list` on each event) – app and Nexus Web
- 🗄 The website was tested against MySQL/MariaDB as well as SQLite for all club, profile, Twitch and new features

### New in 7.3.1 – Android: no more freezing from a large database
- 🩹 **Android: app froze at start after months of use** – on the phone the whole local database lives in memory and is copied completely on every save; once it had grown large (friend history, chart values, profile cache) the app froze at start and every few seconds. Clearing the app data helped, but lost your settings. Now the app cleans up by itself: if the database is larger than 8 MB, or after a start that did not finish, older entries are shortened for the phone (friend history 30 days, chart values 60 days, finished notifications 60 days, profile cache 7 days, recently seen 90 days) and the file is compacted – your settings, favorites and open notifications stay
- 🧹 **Old update files are removed:** every in-app update left a ~6 MB APK in the app cache; they are now deleted after the start
- 🛟 The safe-start report now also contains the database size, so a freeze can be traced faster

### New in 7.3.0
- 🔞 *** (details in the app under “About” when NSFW is unlocked)
- ⌚ Watch notifications can now carry their own answer buttons (used for check-ins)

### New in 7.2.2 – World & avatar profiles, creator profiles, Discord club sync
- 📚 **Profiles for worlds and avatars (Steckbriefe):** anyone with a GhostNode account can create a profile for a world (`wrld_…`) or avatar (`avtr_…`) with image, description and creator; the community rates it with 1–5 stars plus a short review (one per person, can be changed or deleted) and votes on tags (`#chill`, `#mirror` …); search by name, creator, ID or tag, sort by best, most reviews or newest. Safe-for-work only, no content from third-party avatar databases; reviews that hit the word filter wait for a moderator
- 🎨 **Creator profiles:** bio, what you make, and shop/profile links (Booth, Gumroad, Jinxxy, Ko-fi, Patreon … – https only, recognised automatically); profiles with your VRChat ID as creator appear on your page with average rating
- 🌍 **Public pages** `wiki.php` (list, tag search, profile and creator pages) – readable without an account, also in the app and in Nexus Web (📚 Steckbriefe in the Community section)
- 📅 **„Heute in VRChat“ dashboard widget:** today's public club events, new clubs, new profiles and the latest VRC Nexus release on one card
- 🤖 **GhostNode Discord bot 2.3.0:** `/club verbinden` links a public club to a channel – new events, a reminder before the start (5 min – 1 day, optional role ping) and cancellations are posted automatically; members-only events stay private

### New in 7.2.1 – Fix: Android start freeze
- 🩹 **Android: app could freeze right at start since 7.0** – a style rule added for the club forms (`:has(...)`) can stall older Android WebViews when the app draws its many elements at start; it is replaced by a plain class
- 🛟 **Safe start (Android):** if a start doesn't finish (frozen and closed by Android), the next start opens on the home page instead of the last section and shows a notice with a 📋 report (last start step, section, WebView version) you can send us

### New in 7.2.0 – Clubs 2.0
Same in the app and on the GhostNode website (Community → Clubs):
- 🛡 **Moderation 2.0:** word filter per club (also catches “w.o.r.d”, plus the website's own list) – matching posts wait in a queue for the leaders; **bans with expiry** (1 h, 1 day, 1 week, 30 days or permanent) and a reason; banned people can send **one appeal**, the leaders accept or decline it
- 🎫 **Tickets:** members and interested people write to the club leaders; replies as a conversation, open/done
- 🤝 **Partnerships:** request a partnership with another club; once confirmed, partners show on both club pages
- 🔗 **Invite links:** links with expiry and use limit – they let people join directly, even “invite only” or “by application” clubs
- 📊 **Club statistics** for leaders: members, new members, posts, upcoming events, average sign-ups, open tickets and applications, member chart for 12 weeks, most active members
- 🤖 Public event feed per club for the GhostNode Discord bot (no members-only events)

### New in 7.1.1 – Stream bar on top & Twitch panel extension
Stream-Bot → 📺 **Bar & Twitch panel**
- 📺 **Stream bar on top** (OBS browser source `/bar`, 1920 × 260): world, players and session time, a ticker with your latest supporters (subs, gift subs, bits, raids), your own info lines and counters, ❤ heart rate, 🎵 song, 🎯 goal with progress bar and the running poll; `&pos=bottom` puts it at the bottom, `&theme=light` for a light look; private mode shows “🔒 Private” instead of the world
- 🎯 **Goal:** e.g. a subscriber goal that counts subs/gift subs, bits or raids automatically (or by hand)
- 🟣 **Twitch panel extension** (below the stream, via the GhostNode website): viewers see world, heart rate, song, goal, latest supporters, chat commands, rewards and the points leaderboard – and **vote in your stream-bot poll right in the panel** (logged-in viewers, one vote each, counted together with `!stimme`). You choose what's shared; never shown: world in private mode, 18+ content, chat messages, mod/sub-only commands. Setup: `apps/twitch-extension/README.md`; the ready zip is attached to the release

### New in 7.1.0 – Together
Community → 🎉 **Together** – everything stays local in the app.
- 👥 **Friend groups:** fixed crews (e.g. “Friday crew”) with online status – 📨 invite everyone who's in game to your instance with one click
- 🗓 **Plan meetups:** title, time, place, group and note; ⏰ reminder 5 min to 1 day before – on the PC, on the Nexus Watch and in the phone widget “Next events”; copy as text to share
- 🏠 **Club event reminders (new):** events you signed up for in a club (7.0) remind you 15 minutes before
- 📊 **Chatbox polls:** question with 2–6 answers in the chatbox, count the votes in the app, send the result back
- 🎲 **Mini-games for meetups:** dice (e.g. 2d6), coin flip, “Whose turn?” (picks someone in your instance), wheel of fortune, quiz questions (answer only in the app), truth or dare (friendly), VRChat bingo card – optionally straight into the chatbox
- 🎉 **Event mode:** one switch sets your VRChat status with the event title, announces it in the chatbox and mutes notifications (VIPs and your reminders still come through); ending it restores your old status
- 🏅 **Badges:** 15 badges from your real playtime, worlds, people, photos, friends and meetups – with progress

### New in 7.0.1 – More Android widgets
Long-press the home screen → Widgets → VRC Nexus. All widgets use the app language and are refreshed by the app every minute while it runs.
- ❤ **Heart rate & PC** (2×1): heart rate, world and player count from the paired PC (phone ↔ PC); no world in private mode, notice when the PC is unreachable; tap opens the PC connection
- 📅 **Next events** (3×2): next group events with countdown (“in 25 min”, “happening now”), ⭐ for followed events, plus birthdays and friendship anniversaries
- 🔔 **Notifications** (3×2): unread count as a badge and the latest invites/requests
- ⚡ **Quick access & panic** (4×1): Friends, Events, Clubs and Buttons with one tap – and 🛑 **Panic**, which immediately stops toys, scenes and 18+ on the paired PC (only ever in the safe direction)
- 👥 The existing friends widget now opens the friend list directly

### New in 7.0.0 – Clubs & Events
- 🏠 **Clubs** (Community → Clubs, in the app and on the GhostNode website with the same Nexus account): name, address, description, rules, topic, language, colour and banner; joining is *open*, *by application* (with up to 5 entry questions) or *invite only*
- 👑 **Roles:** leaders, moderators and members – accept or decline applications, invite, make moderator, remove, ban and hand over leadership
- 📰 **Club feed** with pinned posts and a 🖼 **gallery** (https image links) – visible to members (open clubs: to everyone)
- 📅 **Events** with place (world/instance), spots, ✅ sign-up, 🤔 maybe and a ⏳ **waitlist that moves up automatically** when someone cancels or spots are added; events can be members-only or cancelled
- 📆 **iCal per club** to subscribe in Google/Apple/Outlook calendars (public events only) and an 🗄 **archive** of past events
- 🗓️ **Event calendar** across all public clubs, filterable by topic, language, time of day and period – also as a public page on the website (`events.php`)

### New in 6.7.0
- 🔞 *** (details in the app under “About” when NSFW is unlocked)
- ⌨ New global shortcut slot for the 🔞 area; Stream Deck / client API action `safeword`

### New in 6.5.0 – Watch & phone
- ⌚ **Notifications on the Nexus Watch with reply buttons:** watched friends coming online, “Join Me”, public instances and other alerts appear as watch notifications – 🚪 *Go there* (invite to yourself), 🙋 *Ask for an invite* or 👍. They also arrive in the background while the watch sends your heart rate; never in private mode. Switch off on the watch: Settings → “Meldungen vom PC”
- ⌚ Watch home screen shows the time and how many friends are in game
- 📴 **Offline mode (Android):** without network the app shows the last saved data with a clear notice and syncs right away when the connection is back

### New in 6.4.0 – Mini mode, chatbox studio, macro blocks, Stream Deck 2.0
- 🪟 **Mini mode:** a small always-on-top window with world, players, time there, heart rate, friends in game and music, plus quick buttons (rotator, sleep, mute, clear chatbox, panic when NSFW is on). Open it from the tray, the command palette or your own shortcut; size and position are remembered
- 🎨 **Chatbox studio** (Game & OSC → Chatbox): live preview as a VRChat speech bubble with character count, all placeholders as tap-to-insert chips, ready-made templates (now playing, world info, clock, AFK, greeting, countdown, status)
- 🧱 **Macro blocks:** build macros from blocks (chatbox, parameter, toggle, wait, input, camera, status, avatar …) – edit, move up/down, duplicate, delete; the text view is still there
- 🎛 **Stream Deck plugin 1.10:** new keys **Multi action** (several Nexus actions in a row with pauses) and **World key** (a different macro depending on the world you are in)
- 🔌 Client API: new actions `multi` and `worldkey` (main key / “everything” level only)

### New in 6.3.2 – Android: app menu
- 📱 **Menu as an app grid:** “Menu” now opens a full-screen grid of square tiles like an app drawer, sorted into sections (quick access, general, friends, community, game & control, content, tools & stats, system) – with a search field
- ⚙ **Settings** is always the first tile in quick access (it was missing before)
- 🎨 Design, 👑 admin, 🛡 moderation and the language button sit in one even row at the bottom instead of narrow stacked boxes

### New in 6.3.1 – Profile banners
- 🖼 **Profile banners on friend cards:** the large VRChat profile picture (VRC+) now fills the background of each friend card – with a darker gradient on the left so name, status and world stay readable. Settings → Interface → Friends: strong, subtle or off. Your own Nexus decoration still takes priority
- 🌐 Nexus Web shows the same banners in the friend list (switch “Profilbanner” next to “kompakt”)

### New in 6.3.0 – Client tools
- 🔑 **App keys with permissions** (Tools → Stream Deck): every script, bot or overlay gets its own key – 📖 read only, 💬 chatbox & status, 🎚 avatar & OSC or 🔓 everything. Only a checksum is stored, each key can be revoked on its own; works for the HTTP API and the WebSocket client API
- ⌨ **Free global keyboard shortcuts** (Settings → System): panic, chatbox rotator, sleep mode, mute, clear chatbox, VR overlay, bring VRC Nexus to front – also while VRChat is in front
- 🔍 **Command palette 2.0** (Ctrl+K): finds every setting and jumps right to it, plus quick actions (sleep, rotator, mute, clear chatbox)
- 💾 **Safer settings backup:** export/import never contains keys, server addresses or webhooks – a foreign backup file can't redirect your data
- 🤖 **Share automation rules** as a file and import them (imported rules start switched off)
- 🔔 **Notification rules:** names that always get through (even in quiet hours) and words/names that are never shown
- 📈 **Performance view** (Settings → Advanced): memory, CPU, lag, database size, API connections, uptime

### New in 6.2.1
- 📱 Fix: the updater in the Android app downloaded the **Wear OS watch APK** instead of the phone app – it now always picks `VRC-Nexus-x.y.z-android.apk` and waits until the phone APK is uploaded

### New in 6.2.0
- 🔞 *** (details in the app under “About” when NSFW is unlocked)

### New in 6.1.0 – Automation 2.0
- 🤖 **New triggers:** heart rate above / below a limit, friend comes online / goes offline (optionally by name), sleep mode on / off, new song, and **🎛 Stream Deck / button** for rules you start yourself (▶ in the rule list)
- 🕒 **Time window** per rule (e.g. `18:00-23:00`, also across midnight) – outside it the rule stays quiet
- ✨ Six new templates (heart rate peak, calm again, friend online, song announcement, good night, hype button) and the `{puls}` placeholder
- 🎛 **Stream Deck plugin 1.9:** new key **Automation rule** – runs a rule or switches it on/off, the key lights up while the rule is on
- 🔌 Client API: action `auto` (`id`, `cmd` = `run` / `toggle`), status now lists the rules
- Fix: rules created in quick succession no longer overwrite each other

### New in 6.0.0 – NSFW major update
- 🔞 *** (details in the app under “About” when NSFW is unlocked)
- 🫂 Community: fixed following people from the app (the VRChat ID was sent as a number)

### New in 5.6.0 – Licences 2.0
- 🔑 **Your licence at a glance** (Settings → Advanced): roles, valid until, days left, status (valid / expires soon / expired / revoked), key ID and an **online check**
- ⏳ **Reminders** 14, 7 and 1 day before a key expires
- ⛔ **Shared revocation list:** revoked keys now stop working in **every** app (checked every 6 hours), not only on the owner's PC; keys can also be revoked in the admin area of the GhostNode website
- New roles 🎨 **Creator** and 🧪 **Beta tester**
- Owner: ⏩ **extend** keys (same key ID, new date), issued and revoked keys are reported to the website automatically (only metadata – the private key never leaves the app)

### New in 5.5.0 – Interface 2.0: fonts & display
- 🔤 **Fonts:** nine fonts to choose from (Segoe UI, Bahnschrift, Verdana, Trebuchet, Cambria/Georgia, Cascadia Mono, Comic Sans, Impact …), a separate font for headings – or load **your own font file** (TTF, OTF, WOFF, WOFF2; stays on this device)
- 📏 **Text size** independent of zoom, **spacing** compact / normal / roomy, **rounded corners** (0–18 px) instead of the cut GhostNode corners
- 🔡 Headings in capitals or normal spelling, more letter and word spacing for easier reading
- ♿ **High contrast** and **colour vision filters** (protanopia, deuteranopia, tritanopia, greyscale) for the whole app
- Everything under Settings → Interface → *Font & display*; the menu and the GhostNode look stay the same

### New in 5.4.1 – New Stream Deck keys
- 🎛 Stream Deck plugin 1.8 with five new keys: ❤️ **Heart rate** (live on the key), 💤 **Sleep mode** (on/off with optional alarm, lights up while you sleep), 👕 **Avatar preset** (load a saved outfit of the worn avatar), ⚠ **Warning list** (lights up red when someone from your list is in the instance), ⌚ **Find watch**
- 🔌 Client API: the same new actions (`sleep`, `avpreset`, `watch_find`), fields of an action can go into `params` (so `id` stays the request number), status now includes sleep mode, avatar presets and the watch

### New in 5.4.0 – Client API over WebSocket
- 🔌 **Client API (WebSocket)** at `ws://127.0.0.1:<port>/ws` (same port and access key as the Stream Deck interface): send every Stream Deck action as a command and subscribe to live events – world & instance, heart rate, friends, your status, media, chatbox, notifications, warning list and avatar parameters
- Own implementation without extra packages; only reachable from your PC, browser pages are rejected, wrong keys close the connection, size and rate limits; nothing from the 🔞 area and nothing in private mode
- Documentation with examples (Node, Python): https://ghostnode-labs.dev/api.php – the GhostNode website also has a new **Web API** with personal API keys

### New in 5.3.0 – Community: follow, save, hashtags, discover
- ⭐ **Follow** people from their community profile – *Following* shows only their posts; profiles show followers and following
- 🔖 **Save** posts to your own list (*Saved*)
- \# **Hashtags** are clickable and filter the feed; 🔍 full-text search right above the feed
- 🔥 **Discover**: replies to your posts (new ones marked), trending hashtags of the week, most noticed posts and active people
- 🌐 The same community, Nexus Pulse and the 18+ area now also work in the browser on the GhostNode website (Nexus Web), in the app's design
- 🔞 ***

### New in 5.2.5 – Reddit works again
- 📰 Nexus Pulse: Reddit now blocks anonymous feed requests (HTTP 403/404). The app still tries the direct way first and otherwise switches automatically to the GhostNode website, which reads r/VRChat (new/hot/top + comments) through the official Reddit API – the API key lives only on the server, responses are cached for 10 minutes. r/VRchatERP via the website only with a signed-in Nexus account (Verified 18+ and NSFW on)

### New in 5.2.4 – Watch background from the watch gallery
- 🖼 Nexus Watch: ⚙ Settings → *Background from gallery* shows the latest photos on the watch – tap one and it becomes the background (cropped square, shrunk on the watch, also sent to the PC so the preview and other watches get it)

### New in 5.2.3 – Watch & phone hub, themes, auto-updater
- 🧰 **Tools → ⌚ Nexus Watch & phone**: everything in one place – connection & pairing code, paired devices with online status and version, live heart rate, 🔔 *find watch* (it vibrates)
- 🎨 **Watch design**: 6 themes (Cyber, Neon, Ocean, Forest, Sunset, AMOLED), background (none, gradient or your own image, automatically shrunk) with dimming and a live round preview – synced to every paired watch, and the theme can also be changed on the watch
- 📱 **Phone ↔ PC**: the Android app pairs with the same code (Tools → *Connect to PC*) and talks directly to the PC on your home network: status & heart rate, chatbox text, avatar presets, macros, sleep mode and 🔞 *** – only a fixed list of actions, one key per device
- ⬆ **Watch auto-updater**: checks about every 12 h while charging on Wi-Fi and installs new versions by itself (Wear OS 4+, after confirming the first update once; Wear OS 3 asks with a notification)

### New in 5.2.2 – Nexus Watch: main menu, settings & updater
- ⌚ **Main menu** made for round screens: heart rate and status on top, round tiles for ♥ Heart rate, 💤 Comfort (sleep mode, sleep with 8 h alarm), ⚙ Settings and 🔞 ***
- ⏱ **Heart rate is sent at a fixed interval** (1, 2, 5 or 10 s) – shows when it was last sent
- ⚙ **Settings on the watch:** interval, start sending heart rate with the app, keep screen on, vibration, confirm with a second tap, automatic update check, PC address
- ⬆ **Updater:** the watch finds new Nexus Watch versions in the releases, downloads and installs them (Android asks once to allow installs from Nexus Watch) – no adb needed any more
- The watch now says why the 🔞 area is locked; longer timeout for slow actions; works on Wear OS 3/4 as well as 5

### New in 5.2.1 – Watch takes over heart rate
- When Nexus Watch sends heart rate and the selected source delivers nothing (e.g. "HypeRate not reachable"), VRC Nexus switches to the watch automatically – no more manual switch needed
- Pairing a watch also selects it as the heart-rate source unless another source is currently delivering

### New in 5.2.0 – Nexus Watch (Wear OS)
- ⌚ **Nexus Watch**, a new app for Wear OS watches (Galaxy Watch 4 and newer, Pixel Watch …) – download `VRC-Nexus-Watch-…-wearos.apk` from the release
- ♥ Heart rate straight from the watch sensor as a new heart-rate source (no HypeRate/Pulsoid account needed), 💤 sleep mode and 🔞 *** from your wrist
- Connects directly to the Windows app on your home network: pairing with a 6-digit code (under 💓 Heart rate), automatic discovery, one key per watch, removable at any time

### New in 5.1.1 – Stability fix
- Fixed a crash in the main process ("JavaScript error … memory") while toys or OSC were active: settings are now kept in memory instead of being read from the database hundreds of times per second (about 1000× fewer database calls), and the database is written to disk at most every 5 seconds
- Errors in background loops no longer crash the app: they are logged to `crash.log` in the data folder, a short notice is shown once and the loop retries

### New in 5.1.0 – 🔞 ***
- 🔞 ***
- World and avatar windows get one more chip next to the local favourites (only visible when the matching area is unlocked)

### New in 5.0.0 – Presets, comfort, OBS & creator tools
- 🎭 **Avatar presets** under OSC: save the current state of the worn avatar (outfit, hair, colours …) and load it with one click – per avatar, up to 30 presets, export/import as JSON, also as a macro step (`preset Name`). VRChat's own and intimate parameters are never stored
- 🌙 **Comfort**: sleep mode with one click (status, chatbox text with rotation paused, toys stopped, optional avatar parameter, alarm), friendly break reminders after long sessions and heart-rate warnings (too high / too low for a while, with cooldown)
- 🎥 **OBS** (Windows): built-in obs-websocket 5 client without extra packages – scene per world, panic scene, live text source with chatbox placeholders; the password is stored encrypted and nothing is sent in private mode
- 🧰 **Unity tools for creators** (`apps/unity-tools`): an editor window that checks the parameter budget and adds the VRC Nexus parameters to an avatar, plus an UdonSharp building block for worlds
- 🔞 ***

### New in 4.4.2 – Safer server switch
- The app only switches to the new domain when the GhostNode services really answer there (signed marketplace catalog, relay health) – a default page or a website still in setup no longer counts

### New in 4.4.1 – New home: ghostnode-labs.dev
- VRC Nexus now uses ghostnode-labs.dev (website, account, chat, community, marketplace) and hr.ghostnode-labs.dev (HypeRate) as soon as they answer – until then, and as a fallback, the previous addresses keep working
- The app checks the right service (not just the domain) at start and every 15 minutes, on Windows and Android

### New in 4.4.0 – Plugin marketplace
- 🛒 **Plugin marketplace** under Plugins: browse reviewed plugins from the GhostNode website, install or update with one click (update badge)
- Every plugin is reviewed before it is published; the catalog is signed (Ed25519) and each package is checked (size, SHA-256) before the usual permission dialog
- Server addresses in one place with automatic fallback – preparation for the move to ghostnode-labs.dev

### New in 4.3.0 – 🔞 Panic button update
- 🔞 *** (only visible in the app when NSFW is unlocked)

### New in 4.2.4 – HypeRate fallback
- If an own (e.g. old) HypeRate key doesn't work, the app automatically uses the VRC Nexus relay instead of showing “HypeRate unreachable”

### New in 4.2.3 – HypeRate without your own API key
- HypeRate now only needs the device ID from the HypeRate app on your watch or phone (e.g. Samsung Galaxy Watch) – the connection runs through the VRC Nexus relay, which holds the project's API key (the key is never inside the app)
- Clear messages for an unknown device ID or an unreachable relay, automatic reconnect
- Developers can still enter their own key

### New in 4.2.2 – “Live only” button
- Parameters page: new “📡 live only” button shows only the parameters whose value VRChat is currently reporting (remembered)

### New in 4.2.1 – OSC receiving fix
- Fix: on Windows, the app re-bound port 9001 right after start, the second bind could fail as "in use", and the app then waited for VRChat via OSCQuery – so no parameters arrived. The receiver now stays open, and a busy port is retried before falling back
- OSCQuery announcement is more robust (all network adapters, repeated announcements, unicast answers)
- Parameters page shows only the avatar you are wearing – detected via OSC, VRChat's OSCQuery tree, the game log or your VRChat account – with its current values right away
- Avatar debugger and OSC status explain what is missing when nothing arrives from VRChat

### New in 4.2.0 – OSC overhaul

- 🔎 **OSCQuery:** VRC Nexus can now announce itself to VRChat via OSCQuery (mDNS) and receive on a free port – so it runs **side by side with other OSC apps** instead of failing with "port 9001 in use". New receive mode under Game & OSC: **Automatic** (9001, falls back to OSCQuery when the port is taken), **OSCQuery only** (leaves 9001 free for other apps) or **Classic**. Nexus also finds VRChat itself and reads its real input port and the worn avatar's parameter list with types.
- 🎯 **Type-correct sending:** avatar parameters are sent with the type the avatar expects (from OSCQuery or VRChat's OSC file). Fixes float parameters with whole values (0/1) being sent as int and ignored by VRChat – e.g. in parameter scenes, recordings and buttons.
- 🚦 **No more flooding:** rapid changes to the same parameter are merged (max. every 50 ms, newest value wins, nothing gets lost).
- 📦 **More OSC types** understood when receiving (double, int64, time tag, char, blob, colour/MIDI, nil/impulse).
- 📊 **OSC status** in the settings: mode, ports, OSCQuery registration, whether VRChat was found, packets per second in/out and merged messages.
- 🔞 *** (only visible in the app when NSFW is unlocked)

### New in 4.1.0 – 🔞 Big NSFW update

- 🔞 *** (only visible in the app when NSFW is unlocked)

### New in 4.0.0 – Home tabs, Pride themes, speaker indicator

- 🏠 **New home page with tabs:** widgets are grouped by topic into **Overview, Media, Shortcuts, Group, System tools, Marketplace and Other**. Each tab keeps its own layout, the active tab is highlighted with a widget counter, and the last opened tab is remembered (can be switched off while customising). Arrow keys switch tabs. Existing layouts are moved to the matching tabs automatically.
- 🧱 **Modernised tiles:** rounded cards with consistent header height, spacing and icons; the grid adapts from four columns down to one on narrow windows and Android, where the tab bar shows icons only.
- 🔗 New widgets: **Shortcuts** (pick any app section plus your own https links), **My groups** (represented group first, owner/moderator marks, quick link to the mod centre), **Marketplace** (credits, saved items and shops) and **Pulse news** (latest VRChat announcements and patch notes).
- 🌈 **Pride profile themes:** pick a flag (Rainbow, Progress, Trans, Bi, Pan, Lesbian, Gay/MLM, Non-binary, Genderfluid, Asexual, Aromantic, Intersex, Agender) in your Nexus community profile – it shows as a colour stripe on your profile, in the "Nexus profile" tab and at the top of the profile window.
- 🗣 **Voice calls show who is speaking:** a live level indicator for you and the other person lights up while someone talks (muted or push-to-talk released counts as silent).
- 📱 **Nexus Pulse on Android** as well.

### New in 3.9.0 – Info cards, Nexus Pulse and instance history

- 🪪 **Info cards for links and IDs:** accounts (`usr_…`), groups (`grp_…`, `vrc.group/…`), worlds, instances, avatars and group events posted in the community feed or chat turn into cards with picture, name and details (max. 3 per post, cached for an hour; invalid IDs show a small error card).
- 📡 **Nexus Pulse – News & Discovery** (new menu item, Windows app): official VRChat announcements from Steam sorted into news, patch notes, developer updates, security notices and creator economy, plus new, popular and top-of-the-week posts from r/VRChat with media previews and comments. ☆ Save posts as favourites (stored locally) and open the original with one click.
  - **Opt-in:** Pulse is off until you turn it on (page button or Settings → Social → Nexus Pulse). It only reads public feeds, without any login, and sends none of your data.
- 👥 **"Who was here"** in the instance window: everyone who was in an instance with you – even after it closed – taken from your own game log, friends first (⭐), with time spent, number of visits and a link to the profile.

### New in 3.8.4 – Modern VR overlay and free HUD placement

- 🥽 **SteamVR overlay redesigned:** glass panels, rounded corners, bigger buttons – and it now follows the app's **theme and accent colour** (Neon, Midnight, Snow, Sakura, Beach). The HUD uses the theme colours too.
- 📐 New overlay tab **"Position":** move, tilt and resize the wrist window, the free window and the HUD right inside VR with +/− buttons; ↺ resets a value.
- 🎯 **HUD in the headset:** when placed "in view" it can be positioned freely – distance, left/right (X), height (Y) and tilt.
- ⌚ Wrist window: adjustable tilt and X/Y/Z offset; the free window gets an adjustable height; the HUD next to the arm gets an adjustable gap.
- 🐞 Fixes: gaze mode no longer flickers when switched off; the overlay no longer breaks when friend or instance data is missing.
- 🪟 Detail windows (profiles, groups, worlds …) use the full width between the menu and the friends bar.
- 🖼 "Open profile picture large" now opens an in-app viewer with save and browser buttons (it did nothing before).

### New in 3.8.3 – New profile layout

- 👤 **Profiles redesigned:** a profile card on the left (banner, round picture, name, pronouns, status, trust/18+/platform, languages with flags, badges, avatar cloning, current avatar, represented group) and the tabs on the right.
- 🫂 New **"Nexus profile"** tab with the person's community profile (bio, languages, interests, links, member since) plus message/call buttons; the 🔞 18+ profile tab stays for unlocked viewers.
- 🛡 **Groups tab** as a grid with pictures, search and sorting – represented and shared groups first.
- 🔞 SFW ↔ NSFW avatar pairs: the editor is open by default.

### New in 3.8.2 – Calmer shared network

- 🕸 **Shared network** settles down instead of wobbling: stronger damping, it cools off and stops, and reloading data no longer stirs the whole picture.
- 🫂 Communities get their own place at the **corners/edges** of the graph; new people appear right at their community.
- ⭕ Profile pictures **no longer overlap** (hard collision).
- 📌 **Drag an account to pin it** – it stays where you put it (pin icon). Right-click → "Unpin" or "Unpin all". Community circles ignore pinned outliers.

### New in 3.8.1 – Profile: community and more actions

- 🫂 **Nexus Community in every profile:** shows whether the person is in the Nexus Community, with buttons for 💬 message, 📞 call and 👤 community profile.
- ⋯ **More actions in the profile menu:** copy user ID, open on vrchat.com, open profile picture, message/call/community profile, invite to me, request invite, edit note, notify when online, activity, mute, hide avatar.
- 🛡 **Groups:** the profile now shows only the represented group plus "＋ More groups (n)" – the popup lists **shared groups first**, then all others, with search.

### New in 3.8.0 – Plugin API for group management

- 🧩 New plugin permission **`vrchat`**: a plugin can manage the VRChat group(s) it names in `plugin.json` (`"groups": ["grp_…"]`) with your account – group info, instances, join requests (accept/decline), posts, members, bans, audit log. Only those groups and only those endpoints; deleting or transferring a group and your own account data are never reachable. The install dialog shows the group IDs.
- 🔒 **Encrypted secret storage** for plugins (`nexus.secrets`) – e.g. Discord/Telegram bot tokens are stored encrypted and never shown in the UI again.
- 🧱 Plugin panels can now use **password fields** and **select lists**; 📂 button to open the plugin folder.

### New in 3.7.3 – Pick friends in the chat

- 💬 Starting a chat: instead of the long list of user IDs, the chat now shows your **online friends** (in game first, then web/app) with picture and status – one click opens the conversation. **Offline friends** appear with a button. Typing filters by name; a direct user ID or profile link still works.

### New in 3.7.2 – Fix: stuck "session expired"

- 🐞 Fixed: after an expired VRChat session the app could stay half signed in ("⚠ Session expired", empty profile box, no logout button). Old leftover errors are now re-checked on start, a VRChat answer without user (2FA required again) also counts as expired, and the error bar always offers "⏻ Sign out & sign in again".

### New in 3.7.1 – Automatic logout for every session

- ⏱ **Nexus account:** if the website no longer accepts your Nexus sign-in (signed out elsewhere, device removed, account blocked), the app now signs you out automatically and shows why – Community, chat and NSFW fall back cleanly instead of failing with errors.
- ⏱ **GhostNode website:** open pages now notice when your login expires (12 h without activity, or 30 days with "stay signed in", or signed out on another device) and send you to the login automatically – with a warning 2 minutes before and a "Stay signed in" button. After signing in again you return to the same page.
- The VRChat session already logs out automatically since 3.6.1.

### New in 3.7.0 – Voice calls 1:1 (PC)

- 📞 **Voice calls** between two VRC Nexus users (Windows app): the 📞 button in a chat conversation. Ringing with accept/decline, call timer, mute, **push-to-talk** (hold button or key, default V), volume, microphone/speaker choice, noise suppression, echo cancellation and automatic gain.
- 🔒 End-to-end encrypted: audio via WebRTC (Opus, DTLS-SRTP); call setup goes through the existing end-to-end encrypted chat, so the server cannot tamper with it. Calls, missed and declined calls appear in the chat history; a second caller gets "busy".
- 🛰 Connections use **only your own STUN/TURN server** (no public servers). The website hands out short-lived TURN credentials; alternatively enter a server under Chat → 📞 Calls. Setup guide: `docs/VOICE-SERVER.md`. Without a server, calls only work within the same network.
- 📱 Calls on Android come later.

### New in 3.6.1 – Automatic logout when the session expires

- ⏱ When the VRChat session expires, VRC Nexus now logs you out automatically instead of staying in a half-connected state. The login page tells you why. A single 401 from another endpoint is double-checked first, so you are not logged out by mistake. (Same on the GhostNode website.)

### New in 3.6.0 – Plugin system (PC)

- 🧩 **Plugins** (Windows app only): VRC Nexus can now load extensions in its own package format **`.nxp`** (a ZIP with `plugin.json`). The app is only the loader – 🧩 Plugins → 📦 Install plugin.
- 🔒 Before installing, the app shows name, author and the requested permissions (chatbox, OSC, notifications, game events, internet). Every plugin runs isolated in its own process: only its own folder, no programs, no `eval`, internet only with the `net` permission. Chatbox/OSC/notifications are rate-limited, private mode blocks the chatbox.
- 🧱 Plugins don't bring their own HTML – they describe their panel (text, buttons, inputs, toggles, stats) and VRC Nexus draws it. Plugin log, on/off, restart and remove per plugin.
- 📝 Bundled example: **Text-Plugin** (send texts to the chatbox, save texts, rotate them). Developer guide: `docs/PLUGINS.md`, packer: `scripts/plugin-pack.js`.

### New in 3.5.2 – Banner fallback, VRC+ badge, avtrDB fixed

- 🎀 People without a profile decoration still get a card banner: VRC+ users their own profile picture, everyone else their current avatar image (a real banner always wins; decorations can still be turned off in Appearance).
- ✨ VRC+ users get a small **VRC+** badge next to their name.
- 🔎 avtrDB works again: avatar databases now receive the app name, version and a contact in the user agent, as avtrDB requires (also on the website's server search).

### New in 3.5.1 – AviSeek avatar search

- 🔎 **AviSeek** is now one of the avatar databases in the avatar search (free, no key): search by name/tag, by creator (user ID or profile link) or by avatar ID, with platform (PC / Quest / iOS) and performance info. Existing provider lists get it added once. Results credit “Data from AviSeek”.

### New in 3.5.0 – Chat on Android and private group chats

- 📱 **Chat on the phone:** the end-to-end encrypted chat now runs in the Android app too, with a phone layout (conversation list or conversation, ← back). Phone and PC talk to each other with the same encryption and the same safety number.
- 🔔 New chat messages show an Android notification while VRC Nexus is open or running in the background (no push when the app is closed yet).
- 👥 **Private group chats** (up to 50 members): every member has its own sender key that is shared only through the encrypted 1:1 connections; every group message is encrypted and signed. When someone is removed or leaves, new keys are created – from then on that person can no longer read along. Keys are also renewed after 100 messages or 7 days.
- 👥 Group admin (the creator) adds/removes members and renames the group; anyone can leave. Reactions, replies, images (only members can download them), heart rate, pins and saved messages work in groups too.

### New in 3.4.2 – Keys only for supporter and moderator

- 🔑 Unlock keys are back to one VRChat account each and only for the supporter and moderator roles – the multiaccount field when creating a key is gone. Switching between several VRChat accounts (⇄) works without any key, as before.

### New in 3.4.1 – Multiaccount without re-entering keys

- 👥 Switching accounts never needed a key. An unlock key entered once also works when the same VRChat account is used in another profile; removing it removes it everywhere.

### New in 3.4.0 – Multiaccount, more chat, cleaner menu

- 👥 **Multiaccount – several VRChat accounts in VRC Nexus:** click ⇄ in your profile box (top right) to switch accounts or sign in another one. Every account has its **own database** (session, friends, history, favourites, notes, chat keys, Nexus account) – nothing mixes. Switching restarts the app with the other account; the first account keeps all your existing data. New accounts take over your look (theme, language, layout). Passwords are never stored.
- 🔑 Key changes are written to a permission log in Admin.
- 💬 **Much more chat** (still end-to-end encrypted – the website only ever sees ciphertext):
  - reactions (❤️ 😂 👍 😮 😢 🔥 🦊 🐾), reply with quote, edit and delete your own messages for both sides
  - **read receipts** ✓ / ✓✓ (can be switched off)
  - **images and GIFs**: encrypted on your device with a fresh key, uploaded only as ciphertext and deleted after 30 days; only you and the recipient can load them
  - 💓 share your current heart rate
  - 📌 pin messages per conversation and ★ save messages (local only)
  - 📱 device overview: see your chat devices and remove old ones
- 🔞 *** (only visible in the app when NSFW is unlocked)
- 🧭 **Menu:** the profile box at the top right opens *My profile* (the "Me" entry in the right sidebar is gone); the game section is now called **"Game & more"**; the *More* group is gone – group calendar, gallery & inventory and shop are now under **Tools**; **avatar search** now lives under **Search** (🎭 Avatars); with the custom title bar the sidebar starts right at the top again.

### New in 3.3.3 – Admin icons between theme and language

- 👑 🛡 The small Admin (owner) and Moderation (owner and moderators) icons now sit between 🎨 theme and the language button; theme and language keep their size and place.

### New in 3.3.2 – Admin as an icon

- 👑 **Admin moved next to theme and language:** the owner gets a 👑 icon there (opens Admin), moderators a 🛡 icon (opens Community moderation). Everyone else sees nothing; the Admin entry is gone from the menu list.

### New in 3.3.1 – HypeRate in the chatbox, cleaner sidebar

- 🔞 *** (only visible in the app when NSFW is unlocked)
- 💓 **Heart rate source right in the chatbox module:** choose Pulsoid, HypeRate (ID + API key) or OSC/smartwatch directly in Chatbox modules → Heart rate; an invalid Pulsoid token now suggests switching to HypeRate.
- 🪟 With the custom title bar, the sidebar no longer shows a second "VRC Nexus" logo.

### New in 3.3.0 – VR movement (Space Flight · Space Turn · Space Walk)

In-game movement for VR, under **Game & OSC → 🚀 VR movement** and in the **SteamVR overlay** (new "🚀 Movement" tab). Own implementation in the existing SteamVR helper: it moves and rotates the playspace (SteamVR standing zero pose) – no extra driver needed.

- 🚀 **Space Flight:** hold the button and grab the world to move yourself; drag multiplier, grab with left/right/both hands, gravity (fall back to the floor, with strength), X/Y/Z axis lock, live X/Y/Z offset.
- 🔄 **Space Turn:** rotate the playspace around you by moving your hand around your head; turn multiplier, smoothing, comfort mode (smooth or 15°/30°/45° steps), invert direction.
- 🧭 **Space Walk:** change pitch/roll/yaw by rotating your hand; rotation multiplier, smoothing, momentum, invert direction, pitch/roll/yaw lock.
- 🎮 **Controls:** status with Connect/Disconnect, "start when VRChat starts in VR", button mapping **Standard** (SteamVR input, rebindable in SteamVR → Controller bindings → VRC Nexus) or **Legacy** (fixed buttons), with a controller graphic of the assigned button for Index, Quest/Rift, Vive and WMR. Reset returns to the original playspace; the original is remembered and restored when the helper quits.
- Works without the SteamVR overlay being enabled (the helper then runs without a dashboard tab).

### New in 3.2.5 – OSC on the phone

- 📡 **Own OSC connection from the phone straight to VRChat** (no PC app needed): enter the PC's IP under Menu → **OSC & parameters**, test the connection, and start VRChat with the launch option shown there (`--osc=9000:<phone IP>:9001`) so it accepts OSC from the network and reports parameter values to the phone. Uses a small built-in Android UDP module (local network addresses only).
- 🎚 **Avatar parameters made for the phone:** every parameter of the current avatar as a big switch, slider or −/+ stepper, with search; ⭐ favourites stay on top and turn into a Nexus button with one tap. Parameters can also be added by name.
- 🎛 **OSC buttons in the Stream Deck:** avatar parameter (toggle/set), parameter step (+/−), OSC input, chatbox text, clear chatbox, "typing…", parameter scene, recording (record/play) and chatbox modules on/off.
- 🎭 **Scenes, recording and chatbox modules on the phone:** save and restore parameter scenes, record and replay parameter movements; chatbox modules without PC data (status, time, weather, Twitch, countdown, friends, marquee, animation).

### New in 3.2.4 – Simpler phone app

- 📱 **Cleaner Android layout:** a fixed bottom bar (Home · Friends · Community · Buttons · Menu), a compact one-line header and sync line, and a slide-in menu with names and the same groups as the PC sidebar instead of the icon grid. Theme and language moved into the menu; the friend list shows just the search plus a "Filter" button.
- 🎛 **Nexus buttons work without a PC:** only actions that run directly over the VRChat API remain – status, switch avatar, friend (self-invite / request invite / invite to my instance), create instance, open an app area, and live counters (friends online, notifications). Old PC buttons are removed automatically.
- 🐛 **Fixes:** avatar and friend buttons no longer overwrite their own button ID; the example buttons keep stable IDs so live counters show up; messages appear above the bottom bar.

### New in 3.2.3 – Shared network, better feed and profile

- 🕸 **Shared network (Community):** an interactive map of your social circle. Friends appear as profile pictures; lines show real mutual friendships (from VRChat's mutual-friends data), coloured rings and clouds show shared communities (VRChat groups you are in yourself). Search, zoom, drag, filters (minimum connections, direct friends only, only connected people, communities, hide people), optional non-friends you met in game several times, and a side panel with your friend list and communities. Blocked users never appear; data is fetched slowly in the background and cached.
- 💬 **Feed as a real chat window:** messages fill the whole area, the input box always stays visible at the bottom.
- 👤 **My profile shows your VRChat profile too:** status, trust rank, pronouns, platform, member since, location, bio, links and groups right next to your Community profile.
- 🧭 **Community menu order:** My profile · Friend list · Groups · Feed · Chat · Shared network · Friend log · Blocked & muted.

### New in 3.2.2 – More avatar search providers

- 🔍 **Avatar search:** NSVR (NekoSune Community) and VRCDB are now built in, with readable provider names. Existing custom provider lists get them added once; providers you remove afterwards stay removed.

### New in 3.2.1 – Formatting toolbar

- ✍ **Formatting toolbar in the feed, replies and private chat:** bold, italic, strikethrough, code, link, list, quote, spoiler and code block with one click (or Ctrl+B / Ctrl+I), plus a 👁 live preview – no need to know Markdown.
- 🌐 **Your texts stay yours:** posts, chat messages, profiles and descriptions are no longer run through the app's automatic interface translation.

### New in 3.2.0 – One Community area, chat-style feed, Markdown

- 🫂 **Community and Social merged:** one menu area with Feed, Chat, My profile, Friend list, Friend log, Groups and Blocked & muted; the NSFW switch sits in the same bar. Warn list and the group mod centre moved to **Tools**.
- 👤 **My profile shows everything:** tabs for your Community profile, **Status & VRChat** (status, VRChat bio/pronouns/links, notifications – formerly "Account & status") and your 18+ profile. "Me" in the friends bar opens it.
- ⚙ **Connection & data** (connected as, sync info, CSV exports, shortcuts) moved to Settings → System; the extra log-out button there is gone (log out via the power button at the top).
- 💬 **Feed as a chat:** oldest at the top, newest at the bottom, input at the bottom, your own posts on the right, refreshes every 10 seconds.
- ✍ **Markdown in feed and chat:** **bold**, *italic*, ~~strike~~, `code`, code blocks, quotes, lists, headings, links and ||spoilers|| – safe, no HTML.
- 🌍 **World window – Community:** share a world in the feed (with a comment), send it to a chat partner or copy the link; shared world links open the world right in the app.
- 🔞 *** (only visible in the app when NSFW is unlocked)
- 🖼 **Profile pictures:** missing pictures are now taken from VRChat's presence data or the last known picture instead of showing the placeholder.
- 🎚 **Slim scrollbars:** thin and subtle everywhere, only a fine line in the side bars; the coloured bar is gone.

### New in 3.1.3 – Title bar in the app design

- 🪟 **Windows title bar in the app design:** the grey Windows title bar is gone – VRC Nexus draws its own (logo, name, current page) in the colours of your theme, and the minimise / maximise / close buttons take on the theme colours too (snap layouts keep working).

### New in 3.1.2 – Community & NSFW overhaul completed

- 🔞 *** (only visible in the app when NSFW is unlocked)

### New in 3.1.1 – Profile facts, tidier menus

- 🪪 **Community profile facts:** gender (several possible plus your own), sexual orientation, relationship status and whether you are looking for a partner – shown on your Community profile.
- 🔞 *** (only visible in the app when NSFW is unlocked)
- 🧭 **Left menu:** groups like Social or Favourites no longer expand in the sidebar – their sub-pages are already shown as tabs at the top; clicking the group opens the page you used last.
- ⚙ **Settings:** the settings tabs (System, Interface, Social …) now sit in the top bar instead of the "More" group.
- 🎀 **Profile decorations fixed:** frames no longer cover the profile picture, "avatar banners" now show the current avatar picture, and name effects stay readable.

### New in 3.1.0 – Profile decorations

- 🎀 **Profile decorations everywhere:** the frame around the profile picture, the banner colour/image and the name effect that people set in VRChat now appear wherever profiles are shown – friend cards, the friends bar, profile window, player list, home, locations and more. Can be switched off under Settings → Appearance.

### New in 3.0.6 – Neon Beach theme

- 🌴 **New theme "Neon Beach":** a retro sunset look – pink, orange and turquoise neon, gradient headings, a hand-drawn sunset with palms, skyline and sea as background (also selectable on its own under Background). Choose it via 🎨 or Settings → Appearance.

### New in 3.0.5 – Community profile fix

- 🫂 **Community:** "My profile" and other people's profiles open again (no more "invalid VRChat user ID").

### New in 3.0.4 – Account fixes and a smarter friends bar

- 🪪 **Nexus account:** older VRChat accounts with a short user ID can now connect (no more "invalid VRChat user ID").
- ✔ **Age check:** the app now reads your own VRChat profile first and also recognises accounts that are verified with the 18+ badge hidden; the status endpoint is only used as a second source.
- ⌨ **Shortcuts:** Ctrl+1…9 jump to the entries of the left menu (groups open the sub-page you used last); Community and Notifications remember their last view.
- 🌐 "Worlds" is now "My worlds": it opens your own uploaded worlds (favourite worlds stay under ⭐ Favourites).
- 👥 **Friends bar:** right-click menu (open profile, join, view instance, request invite, invite to my instance, copy ID), a "Just online" section for friends who came online in the last 10 minutes, sorting (A–Z, recently active, by world), long lists load in steps and stay smooth, and group instances can be joined straight from the list.

### New in 3.0.3 – Every Stream Deck action on your phone

- 🎛 **Nexus buttons (Android):** all Stream Deck plugin actions are now available as buttons – avatar parameter steps, chatbox rotator, launch VRChat, rejoin, open VRC Nexus, camera, macros, switch avatar, friends (join/invite/request), SteamVR overlay, voice input, media, quick texts, parameter scenes, recording, chatbox modules, read aloud and create instance + invite. They run on your PC through the dashboard connection, just like a Stream Deck key.
- 📊 **Display buttons:** friends online, players in the instance, notifications and a free info display (`{world}`, `{players}`, `{friends}`, `{notifs}`, `{avatar}`, `{time}`) show live values; tapping opens the matching section.
- 🔒 Only actions on an allowlist are accepted, and macros must already exist on the PC.
- 🧭 **Tidier sidebar (Windows):** the left menu is now grouped into sections – overview, people, game and content – with matching sizes for all entries.

### New in 3.0.2 – Connect in one click

- 🪪 **Nexus account:** connecting now works directly with your VRChat login – one click, no code and no changes to your VRChat bio.

### New in 3.0.1 – Easier account setup

- 🪪 **Nexus account:** connecting works without extra setup on the website, and your status is now checked directly with VRChat for your own account – no profile settings needed.
- 🔞 *** (only visible in the app when NSFW is unlocked)

### New in 3.0.0 – Community, encrypted chat, heart rate & warning list

- 🪪 **Nexus account:** one account for all online features, tied to your VRChat ID – no extra password. To verify, Nexus briefly writes a code into your VRChat bio and restores it afterwards. Online services are **opt-in**; without an account the app works as before. (Settings → Advanced)
- 🫂 **Community** (new menu item): feed with replies, reactions and images, your own profile (bio, pronouns, languages, interests, links, picture, banner), reporting. Everything is checked on the server.
- 💬 **End-to-end encrypted private chat** (Community → Chat): own implementation of the published Signal protocols (X3DH + Double Ratchet). Only you and the other person can read messages – not even the GhostNode website. Multiple devices, safety numbers and a clear warning when someone’s keys change. Windows app first; Android follows.
- 🛡 **Moderator role:** the owner appoints moderators (unlock key with “🛡 Moderator”). Moderators get a queue for reports and pending posts, can hide, delete, reclassify, mute or ban – everything is logged.
- ⚠ **Shared warning list** for crashers, rippers and trolls (Social → Warning list), stored on the GhostNode website: evidence required, visible only after several independent reports, entries expire, appeals possible. Red badge in profiles, the player list and the friends bar, plus a notice when someone on the list joins your instance – never in the chatbox.
- 💓 **Heart rate:** one source for the whole app – Pulsoid, HypeRate or OSC/smartwatch. Sent as avatar parameters (HR, HRPercent, isHRActive …), placeholders `{puls}` for chatbox, rotator, macros and Stream Deck, SteamVR HUD and a home widget with a live graph. (Game & OSC → Heart rate)
- 🎛 **Nexus buttons (Android):** a local Stream Deck alternative as its own tab – freely arranged buttons on pages with icon, label and colour; chatbox, inputs, avatar parameters on the PC, VRChat status or open an app area. No Stream Deck needed. Idea by Natsu 💡
- 🔑 **Unlock keys** are now only for roles (💖 supporter, 🛡 moderator).
- 🔞 *** (only visible in the app when NSFW is unlocked)
- 🧰 Fixes: the Patreon supporter update works again.

### New in 2.15.3 – New repository location

- 🏠 **New home:** the repository moved to **ghostnode-labs/vrc_nexus**. Updater, links in “About”, the supporters list and Discord images now point there directly (older versions still work via GitHub’s redirect).

### New in 2.15.2 – Log out button

- 🚪 **Log out:** new ⏻ button right on your profile card (next to your name) and a clear “🚪 Log out” button under More → Account. Friends, history and notes stay saved on the device.

### New in 2.15.1 – Voice sub-menu

- 🗣 **Voice menu:** in “Game & OSC” the three voice tabs (speech input, text-to-speech, translator) are now grouped under one “🗣 Voice ▾” entry with a sub-menu; the entry shows which one is open.

### New in 2.15.0 – Audio source for live subtitles

- 🔊 **Audio source for live subtitles:** choose between “System sound” (everything you hear) and any recording device – e.g. a virtual cable (VB-Cable, VoiceMeeter) carrying only VRChat, or a microphone. 🔄 reloads the device list; switching the source while listening restarts automatically.
- 🎨 **Translator settings redesigned:** two clear cards – “🔊 Audio & recognition” and “🌍 Translation & display” – with labels above the fields.

### New in 2.14.3 – Speech history moved up

- 🎙 **Speech page:** the “📜 History” card now fills the free space at the top instead of sitting alone below the voice commands.

### New in 2.14.2 – Live supporters list

- 💖 **Live supporters list:** a GitHub job fetches the active Patreon supporters every 12 hours; the app loads the current list when you open “About” – no app update needed. Offline it falls back to the list shipped with the app.

### New in 2.14.1 – Patreon link updated

- ❤ Patreon link updated to patreon.com/cw/VRCNexusTools.

### New in 2.14.0 – Patreon & supporters

- ❤ **Patreon in “About”:** banner, short note and a “Support on Patreon” button (patreon.com/cw/VRCNexusTools). The link can be changed before each build via the GitHub secret or variable `PATREON_URL`.
- 💖 **Supporters list:** active patrons are shown grouped by tier. The list is fetched from Patreon at build time (GitHub secret `PATREON_TOKEN`, never shipped in the app) – only display name and tier.

### New in 2.13.4 – Translations completed

- 🌍 **Translations:** NSFW section (overview, toys & links, fun stuff, remote control, phone), Admin and “About” are now fully translated into English, French and Japanese (148 new texts).

### New in 2.13.3 – English changelogs

- 🌍 **Changelogs in English:** from now on the changelog (app “About” page, GitHub releases, Discord news) is written in English, including the download table and Discord fields.
- 🧹 Release notes no longer include the commit message.

### New in 2.13.2 – Discord button in “About the app”

- 💬 The Discord button now sits in the “ℹ️ About the app” card instead of next to the version at the top.

### New in 2.13.1 – Discord in About

- 💬 **Discord in “About”:** “Join Discord” button (discord.gg/YaktdxVr2C). The link can be changed before each build via the GitHub secret or variable `DISCORD_INVITE` – no code change needed.
- 📣 Discord news posts now include the invite link.

### New in 2.13.0 – Discord news & separate changelog

- 📣 **News in Discord:** every update automatically posts a message with changelog and download links to the Discord channel (webhook as GitHub secret `DISCORD_WEBHOOK`). An **extra webhook** (`DISCORD_WEBHOOK_NSFW`) receives the 🔞 part in its own channel – only for versions that have one.
- 📝 **Changelog in the GitHub releases** (and therefore in the app’s update notice).
- 🔞 **Separate NSFW changelog:** public places (README, GitHub, Discord news) only show “🔞 ***”; in the app under “About” the NSFW part appears only when NSFW is unlocked.

### Neu in 2.12.1 – 🔞 ***

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.12.0 – 🔞 ***

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.11.0 – 🔞 ***

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.10.3 – Neues Repository

- 📦 **Neues Zuhause:** Das Repository heißt jetzt **xxloonaxx/vrc_nexus** und enthält nur noch die Apps (Windows, Android, Stream Deck). Die Webseite ist in ein eigenes Repository umgezogen.
- 🔄 Der Updater sucht Updates jetzt direkt unter dem neuen Namen (ältere Versionen finden sie über die GitHub-Weiterleitung weiterhin).

### Neu in 2.10.2 – Android-Fix

- 🩹 **Android-Fix:** Die Handy-App blieb seit 2.9.x schwarz mit `{"error":"Nur sha1 verfügbar."}`. Die Handy-App kann jetzt auch SHA-256 (für den Admin-/Owner-Check), sie startet wieder normal.
- Neuer Test prüft, dass die Handy-App jeden Hash kann, den das Backend benutzt.

### Neu in 2.10.1 – Eigene Hintergründe

- ✨ **Eigene Hintergründe:** 5 mitgelieferte Hintergründe (Synthwave, Polarlicht, Sakura-Nacht, Nexus-Raster, Galaxie) im Hintergrund-Auswahlfenster – oben unter „✨ Eigene“, darunter wie gehabt die VRChat-Galerie.
- Funktionieren auch ohne VRChat-Login (Galerie nicht nötig) und in der Android-App.

### Neu in 2.10.0 – 🐞 Avatar-Debugger

- **🐞 Avatar-Debugger** (Spiel & OSC): alle Avatar-Parameter live in zwei Spalten – `true` grün, `false` rot, Zahlen mit Wert; gerade geänderte Werte leuchten kurz auf, SPS-/OGB-Parameter sind rosa markiert.
  - Suche, Filter „nur SPS / OGB“ und „zuletzt geändert“, Anhalten, alles als JSON kopieren.
  - Oben steht, ob OSC von VRChat ankommt und ob der OSC-Port belegt ist (z. B. durch ein anderes OSC-Programm).
  - 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.9.9 – 🔞 ***

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.9.8 – 🔞 ***

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.9.7 – 🔞 ***

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.9.6 – Abzeichen „Nexus Admin“

- **Abzeichen „👑 Nexus Admin“** in Pink im Profil-Fenster der Besitzerin – sichtbar für alle, die ihr Profil in VRC Nexus öffnen (erkannt am Hash der VRChat-ID).

### Neu in 2.9.5 – 🔞 ***

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.9.4 – 🔞 ***

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)

### Neu in 2.9.3 – Freischalt-Schlüssel gelten jetzt überall

- **Öffentlicher Schlüssel des Besitzers eingebaut**: Freischalt-Schlüssel aus dem Admin-Bereich funktionieren jetzt in jeder VRC-Nexus-App (ab dieser Version) – weiterhin nur für das VRChat-Konto, für das sie ausgestellt wurden.

### Neu in 2.9.2 – Admin nur für den Besitzer

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)
- **👑 Admin nur für den Besitzer ausgeliefert**: Meldet sich ein anderes Konto an, sind Admin-Menüpunkt, Admin-Seite und Admin-Skript gar nicht in der App-Seite enthalten (nicht nur versteckt); alle Admin-Befehle verweigert die App sowieso.

### Neu in 2.9.1 – 👑 Admin als eigener Menüpunkt mit Spielereien

- **👑 Admin als eigener Menüpunkt** in der Seitenleiste (nur für den Besitzer sichtbar und nutzbar):
  - **🔑 Freischalt-Schlüssel**: Schlüsselpaar, Schlüssel erzeugen (wird gleich kopiert), Liste mit Sperren/Entsperren.
  - **🧪 Ereignis simulieren**: „Spieler kommt/geht“ und „Video startet“ – testet Benachrichtigungen, Automatik und Discord-Status, ohne dass jemand wirklich kommt.
  - **🖥 System**: Version, Laufzeit, Speicher, Datenbank, Spielstatus, Fehler-Log ein/aus, Log ansehen und leeren.
  - **🔍 API-Konsole**: beliebige VRChat-API-Abfragen (nur lesen, GET) mit Antwort als JSON zum Kopieren.
  - **✨ Spielereien**: in die Chatbox (👑 Admin da, 💖 Herz-Animation, Countdown, Welle, 🎲 Würfeln, 🪙 Münze) und in der App (🎉 Konfetti, 🪩 Theme-Disco, 🟩 Matrix).

### Neu in 2.9.0 – Besitzer & Admin, Freischalt-Schlüssel

- 🔞 *** (nur in der App sichtbar, wenn NSFW freigeschaltet ist)
- **👑 Besitzer & Admin**: Admin- und Dashboard-Funktionen (Dashboard-Verbindung, Cloud-Sicherung) gibt es nur für das Besitzer-Konto (im Code steht nur ein Hash der VRChat-ID). Der Besitzer erzeugt **Freischalt-Schlüssel** – Ed25519-unterschrieben, **fest an eine VRChat-User-ID gebunden** (weitergeben oder umschreiben geht nicht), mit Ablauf, Rechten (NSFW, Spielzeug, Handy) und Sperren-Knopf.

### Neu in 2.8.8 – Discord-Status ohne Einrichtung

- **Discord-Status ohne Einrichtung**: VRC Nexus hat jetzt eine eigene Discord-Anwendung fest eingebaut – unter Einstellungen → Integrationen → Discord Rich Presence einfach einschalten, keine Client-ID mehr nötig.
- Wer eine eigene Discord-Anwendung nutzen will, kann ihre Client-ID weiterhin eintragen (Feld „Eigene Discord Client-ID (optional)“).

### Neu in 2.8.7 – Update-Knopf im Stream-Deck-Plugin

- **Stream-Deck-Plugin aktualisieren per Knopf** (Plugin 1.7): In jeder Taste unter „🔌 Verbindung zu VRC Nexus“ zeigt „Verbindung testen“ jetzt die installierte Plugin-Version und die, die mit VRC Nexus kommt – ist eine neuere da, steht „Update verfügbar!“ dabei.
- **„⬆ Plugin aktualisieren“** installiert die neue Version direkt: VRC Nexus öffnet die mitgelieferte Plugin-Datei, die Stream-Deck-App fragt einmal nach – bestätigen, fertig. Deine Tasten und Einstellungen bleiben erhalten.

### Neu in 2.8.6 – Welt-Infos mit IDs, Reiter Info & JSON

- **Welt-Fenster: neuer Bereich „Infos“** mit Welt-ID und Autor-ID (je mit ⧉ zum Kopieren), Status (öffentlich/privat/Community Labs), Erstellt, Labs seit, Veröffentlicht, Aktualisiert mit Versionsnummer, Beliebtheit/Hitze, Unity-Version, Inhaltshinweise, Vorschau-Video und Bild-Datei-ID.
- **Reiter „Info“ und „JSON“** im Welt- und im Avatar-Fenster: JSON zeigt die kompletten Rohdaten von VRChat als aufklappbaren Baum – mit Neu laden, Herunterladen, Kopieren und „alles aufklappen“.

### Neu in 2.8.5 – Weltbild auf der Instanz-Taste

- **Stream Deck – „Instanz erstellen + einladen“**: Sobald eine **Welt-ID** (oder der vrchat.com-Link der Welt) eingetragen ist, zeigt die Taste das **Bild der Welt** mit der Instanz-Art (z. B. „Invite+“) unten drauf und einem ＋-Abzeichen. Bei „current“ bleibt das normale Symbol.

### Neu in 2.8.4 – Kopieren, Avatarbild & Instanz-Taste fürs Stream Deck, FPS-Modul

- **Kopieren repariert**: Die ⧉-Knöpfe (z. B. Avatar-ID im Avatar-Fenster, Benutzer-ID, Instanz-ID) kopieren jetzt zuverlässig – über die Zwischenablage der App statt der des Browsers, mit Bestätigung „📋 Kopiert: …“.
- **Stream Deck – Avatar wechseln** zeigt das **Vorschaubild des Avatars** auf der Taste statt des Platzhalters. Im Plugin gibt es eine **Auswahlliste** deiner Avatare und Favoriten (nach „Verbindung testen“); Bild abschaltbar.
- **Stream Deck – neue Taste „Instanz erstellen + einladen“**: erstellt per Tastendruck eine neue Instanz (aktuelle Welt oder feste Welt-ID; Friends+, Friends, Invite+, Invite, Öffentlich oder Gruppe; Region) und schickt dir die Einladung ins Spiel.
- **Chatbox-Modul „FPS“**: zeigt die Bildrate von VRChat in VR ({fps}, {fps_min}) – gemessen über SteamVR, braucht das eingeschaltete SteamVR-Overlay. Am Desktop ohne SteamVR gibt es keine Quelle, dann fällt das Modul weg.

### Neu in 2.8.3 – Prints hochladen

- **Prints hochladen**: In Galerie & Inventar → Prints gibt es jetzt den Hochladen-Knopf mit optionaler **Notiz** (max. 32 Zeichen). Bist du gerade in einer Welt, wird sie mitgeschickt. Wie in VRChat selbst braucht das **VRC+**.

### Neu in 2.8.2 – Über-Reiter aufgeräumt

- Einstellungen → ℹ️ Über aufgeräumt: der doppelte Block „Version & Updates“ ist weg. Version, Plattform, „zuletzt geprüft“ und der Status stehen jetzt im Kopf neben dem Logo, **„Nach Updates suchen“** (bzw. „Jetzt aktualisieren“, wenn eins da ist) sitzt rechts daneben.

### Neu in 2.8.1 – SteamVR-HUD mit Infos & Untertiteln

- **SteamVR-HUD (Infos & Untertitel)**: zweites, nicht bedienbares Fenster in SteamVR – wahlweise **neben dem Arm-Fenster** oder **unten im Blickfeld** wie Untertitel (Einstellungen → VR → „SteamVR-HUD“).
  - Zeigt die letzten Untertitel: deine eigene Sprache (Mikro) und den Übersetzer „VRChat → Text“ mit Flagge und „EN → DE“, Original optional klein darunter.
  - Dazu wählbare Infos: Uhrzeit, Welt, Spielerzahl, Spielzeit, Musik, Freunde online, Avatar, Region.
  - Breite und Deckkraft einstellbar; läuft zusammen mit dem SteamVR-Overlay.

### Neu in 2.8.0 – Übersetzer „VRChat → Text“, Sprachbefehle, Sprache automatisch

- **🈯 Übersetzer „VRChat → Text“** (Spiel & OSC → Übersetzer): hört den Spielton mit (Windows-Systemton), erkennt lokal mit whisper.cpp, was andere sagen, und zeigt es **übersetzt als Live-Untertitel** – z. B. Englisch → Deutsch.
  - **Sprache automatisch erkennen** ist Standard: pro Satz neu, auch wenn mehrere Leute verschiedene Sprachen sprechen. Am Untertitel steht Flagge + Kürzel, z. B. „🇬🇧 EN → DE“.
  - Gesprochene Sprache auch fest wählbar (36 Sprachen), Zielsprache frei (alle DeepL/Google-Sprachen, Standard = App-Sprache).
  - Sätze in der Zielsprache werden nicht übersetzt, unsichere Erkennung wird mit „?“ markiert (Mindest-Sicherheit einstellbar), Sprachen lassen sich ignorieren, Original optional klein darunter.
  - Whisper-Modell getrennt wählbar (kleines Modell empfohlen – läuft dauerhaft). Der Ton bleibt auf dem PC, nur der erkannte Text geht zum Übersetzen an DeepL/Google.
- **Spracheingabe → Chatbox**: Sprache jetzt standardmäßig **automatisch erkannt**; schon in der Zielsprache gesprochen → keine Übersetzung. Im Verlauf steht die erkannte Sprache als Flagge.
- **⚡ Sprachbefehle** (Spiel & OSC → Sprache): Satz sagen → Avatar-Parameter (Bool an/aus/umschalten, Int, Float) per OSC. Liste mit Testknopf, Import/Export (JSON), optional Löschen per Doppelklick + „Alle löschen“, einstellbar ob dann nichts in die Chatbox geht.

### Neu in 2.7.2 – Prints, Sticker & Emoji speichern

- **Prints, Sticker und Emoji aus der Instanz als Datei speichern** (Einstellungen → Medien → „Aus der Instanz speichern“), je eigener Schalter. Landen im VRChat-Bilder-Ordner in „Prints“, „Stickers“ bzw. „Emoji“ (nach Monat sortiert, mit Datum, Name und ID im Dateinamen).
- Prints optional **ohne weißen Rand** (gleichmäßig weißer Rand rundherum wird abgeschnitten).
- Erkennung über das VRChat-Log, Download über deine angemeldete Sitzung. Für Prints und Emoji braucht VRChat die Startoption `--enable-sdk-log-levels` (unter Werkzeuge → VRChat starten einstellbar).
- Neue Einträge im Spiel-Log: 🖨️ Print, 🏷️ Sticker, 😀 Emoji.

### Neu in 2.7.1 – Benutzerfarben, Discord-Status, VRChat-Wächter

- **Benutzerfarben** (Einstellungen → Oberfläche → Benutzerfarben): Farbe je Vertrauensstufe selbst wählen (Besucher, Neuer Benutzer, Benutzer, Bekannter, Vertrauter, VRChat-Team, Störenfried) – oder per Schalter **feste Farbe pro Benutzer** aus seiner ID. Gilt in Freundesliste, rechter Leiste, Spielerliste, Profil und Freunde-Orten, sofort ohne Neuladen.
- **Discord-Status** ausgebaut: Welt-Integration („Schaut …“/„Hört …“ mit Titel bei YouTube/SoundCloud/Vimeo aus dem VRChat-Log), Plattform (PC/VR/Quest), Weltbild, Medienbild (Video-Vorschau), Weltname als Aktivität; Details in privaten Instanzen (Invite/Invite+/Gruppe, „Ask Me“) verbergen; Beitreten-Knopf nur öffentlich. Hinweis: nur in einer Instanz aktiv, VRChats eigene Rich Presence ausschalten.
- **VRChat** (Einstellungen → System → VRChat): nach Absturz automatisch neu starten und letzte Instanz wieder betreten (max. 3× in 30 min), VRChat beim Beenden hart schließen, Cache beim Beenden aufräumen (älteste Einträge bis zur Grenze), **Selbst-Einladung statt Instanz öffnen** (alle ▶-Beitreten-Knöpfe und Stream Deck).

### Neu in 2.7.0 – Über in den Einstellungen, App-Sprache automatisch

- **„Über VRC Nexus“ ist jetzt ein Reiter der Einstellungen** (⚙ Einstellungen → ℹ️ Über) statt eines Menüpunkts unter „Mehr“. Alte Wege (Befehlspalette, Links) landen automatisch dort.
- **Version & Updates** (installierte Version, zuletzt geprüft, „Nach Updates suchen“, Aktualisieren) steht jetzt oben im Über-Reiter statt unter System.
- **App-Sprache automatisch**: neue Wahl „🌐 Automatisch (Systemsprache)“ – nimmt die Sprache von Windows/Android (Deutsch, Englisch, Französisch, Japanisch; andere → Englisch). Auch im Flaggen-Menü. Standard für neue Installationen; wer schon eine Sprache gewählt hat, behält sie.

### Neu in 2.6.3 – Logs & OSC wie die anderen Einstellungen

- Einstellungen → VR → „VRChat-Logs & OSC-Verbindung“ ist jetzt in normalen Einstellungszeilen (Name links, Schalter/Feld rechts) statt in Kästen.
- Wie überall in den Einstellungen wird **sofort gespeichert** – kein eigener Speichern-Knopf mehr.

### Neu in 2.6.2 – Chatbox-Rotator als Modul

- Der **Chatbox-Rotator** sieht jetzt aus wie die anderen Chatbox-Module: eigene Zeile unter der Modulliste mit Symbol, Kurzinfo (z. B. „3 Texte · alle 30 s“), **Schalter** (speichert sofort) und **„Anpassen ›“** zum Aufklappen von Texten, Takt, Reihenfolge und Vorschau.

### Neu in 2.6.1 – Aufgeräumt: Abgleich oben, Einstellungen am richtigen Ort

- Die Abgleich-Leiste („… im Spiel · … online · … Freunde“, automatisch, Strg+K, Aktualisieren) sitzt bei Menü links **ohne Rahmen oben im Kopf** neben dem Profil.
- Spiel & OSC: der Unterpunkt **„Einstellungen“ ist weg** – VRChat-Logs und OSC-Verbindung stehen jetzt unter **Einstellungen → VR → „VRChat-Logs & OSC-Verbindung“**.
- Der **Chatbox-Rotator** steht jetzt oben im Reiter **Chatbox-Module**.

### Neu in 2.6.0 – Hintergrundbild

- **Einstellungen → Oberfläche → Hintergrundbild**: eigenes Bild hinter der ganzen App.
- Bild wählen **aus der VRChat-Galerie** (Fotos & Prints), **als Datei vom PC** (PNG/JPG/GIF/WebP, max. 8 MB – bleibt nur lokal in der App-Datenbank) oder per **https-Adresse**.
- Regler für **Deckkraft** (0–100 %) und **Weichzeichnen**, dazu „Anpassen“: Ausfüllen, ganz zeigen, kacheln oder mittig.
- In der Galerie hat jedes Foto/Print einen 🖼-Knopf „Als App-Hintergrund“.
- Funktioniert in der Windows- und der Android-App.

### Neu in 2.5.2 – Info-Push: echte Tag-Abfrage

- VRChat verlangt `require` und `include` als JSON-Liste – die kommagetrennte Variante (Fehler 400) ist raus.
- Abgefragt werden jetzt vier Tag-Gruppen (u. a. `user-all`, `high-priority`, Plattform-Tags, Quick-Menü/Launchpad/Hilfe); Ergebnisse werden zusammengeführt.
- Einträge ohne erkennbaren Tag landen nach Inhalt in der richtigen Kategorie (Artikel → Hilfe, Bild → Banner).
- Bleibt die Liste leer, zeigt die Diagnosezeile pro Gruppe, was VRChat geantwortet hat.

### Neu in 2.5.1 – Leisten einklappen & Breite ziehen
- **Linke Leiste**: « klappt sie zur schmalen Symbolleiste ein, » wieder auf.
- **Rechte Freunde-Leiste**: » klappt sie zu einem schmalen Griff am Rand ein, « Freunde holt sie zurück.
- **Breite ziehen**: am Rand jeder Leiste ziehen (links 170–380 px, rechts 220–520 px), Doppelklick auf den Rand = Standardbreite. Alles wird gemerkt.
- Direkt-Zugriff und Einstellungen sitzen jetzt ganz unten, bündig über 🎨 Theme und Sprache – die beiden sind eckig und stehen direkt nebeneinander.

### Neu in 2.5.0 – Freunde-Leiste rechts, Knöpfe in der Seitenleiste
- **Rechte Leiste** (bei Menü links und breitem Fenster): Reiter **Freunde** (im Spiel / gesamt) mit aufklappbaren Bereichen *Ich*, *Favoriten*, *Im Spiel*, *Online*, *Offline* – je Freund Profilbild, Status und Welt; Klick öffnet das Profil. Reiter **Gruppen**: alle Gruppen, die gerade **offene Instanzen** haben, mit Welt, Spielerzahl und Region – Klick öffnet die Instanz. Suchfeld für beides; wird alle 2 Minuten aufgefrischt.
- **Linke Leiste unten**: 🧭 Direkt-Zugriff und ⚙ Einstellungen (statt oben rechts), darunter 🎨 Theme und die Sprach-Flagge.
- **Volle Fensterbreite** ist jetzt Standard.
- Abschaltbar: *Einstellungen → Oberfläche → Menü → Freunde-Leiste rechts*. Unter 1350 px Fensterbreite wird die rechte Leiste ausgeblendet.

### Neu in 2.4.0 – Menü links, Unterpunkte oben
- **Hauptmenü als Seitenleiste links** (Windows-App): alle Seiten untereinander, Gruppen wie *Favoriten*, *Sozial*, *Diagramme* und *Mehr* klappen als Unterpunkte auf – die aktuelle Gruppe ist automatisch offen.
- **Oben stehen die Unterpunkte der aktuellen Seite**: bei Gruppen deren Einträge (z. B. Sozial → Freundes-Log, Freundesliste, Gruppen, Moderation, Mod-Zentrale), bei *Spiel & OSC* dessen Reiter (Live & OSC, Parameter, OSC-Log, OSC-Werkzeuge, Chatbox-Module …), bei *Benachrichtigungen* die vier Ansichten.
- Umschaltbar unter *Einstellungen → Oberfläche → Menü → Hauptmenü* („links“ oder wie bisher „oben“). Bei schmalem Fenster wird die Seitenleiste zur Symbolleiste; die Android-App bleibt wie sie ist.

### Neu in 2.3.1 – Fix: falsche Grafikkarte im Rechner-Modul
- `{gpu_name}` zeigte „Virtual Desktop Monitor“ (der virtuelle Bildschirm-Treiber der VR-App *Virtual Desktop*). Jetzt zählen nur echte Grafikkarten am PCI-Bus – virtuelle Adapter (Virtual Desktop, Parsec, Remote-Desktop, Spacedesk, Hyper-V …) werden übersprungen, bei mehreren gewinnt die mit dem meisten Grafikspeicher.
- Der Windows-Build prüft die GPU-Abfrage jetzt auf einem echten Windows.

### Neu in 2.3.0 – Sieben neue Stream-Deck-Tasten
- **🎵 Medien**: ⏯ / ⏭ / ⏮ für das, was Windows gerade abspielt (Spotify, Browser/YouTube …) – die Taste zeigt den Titel (oder Künstler) und leuchtet, solange etwas läuft.
- **⚡ Schnelltext**: sendet einen gespeicherten Chatbox-Schnelltext – oder die letzte Nachricht erneut.
- **🎬 Parameter-Szene**: setzt eine gespeicherte Avatar-Parameter-Szene mit einem Druck.
- **⏺ Aufnahme**: Parameter-Aufnahme starten/stoppen (zeigt die Sekunden) oder eine Aufnahme abspielen (½× / 1× / 2×).
- **🧩 Chatbox-Module**: alle Module oder ein einzelnes Modul an/aus – mit Zustandsanzeige.
- **🔊 Vorlesen**: spricht einen Text über die Sprachausgabe, optional zusätzlich in die Chatbox.
- **ℹ️ Info-Anzeige**: zeigt beliebige Platzhalter auf der Taste, z. B. `🕒 {zeit}/n📡 {ping} ms`, `{akku}%`, `{countdown_rest}`, `{musik_titel}` – die Einstellungsseite listet alle verfügbaren.
- Lange Texte (Liedtitel, Namen) werden für die Taste sauber umgebrochen und gekürzt.
- *Werkzeuge → Stream Deck* listet jetzt alle 25 Aktionen.

### Neu in 2.2.0 – Sechs neue Chatbox-Module, GPU für AMD/Intel
- **Neue Chatbox-Module** (Spiel & OSC → Chatbox-Module), jeweils mit eigener Vorlage, Desktop/VR und Reihenfolge:
  - **⏳ Countdown** bis zu einem Termin (Name + Datum/Uhrzeit) – `{countdown_name}` `{countdown_rest}` `{countdown_tage}`.
  - **👥 Freunde**: wie viele gerade im Spiel und online sind – `{freunde_im_spiel}` `{freunde_online_web}` `{freunde_gesamt}`.
  - **📜 Laufschrift**: ein langer Text läuft Stück für Stück durch (Breite einstellbar).
  - **✨ Animation**: jede Nachricht zeigt das nächste „Bild“ (eine Zeile = ein Bild, z. B. Mondphasen 🌑🌒🌓…).
  - **🔋 Akku** des Laptops mit Ladeanzeige (🔌 / 🪫) – fällt am Desktop-PC ohne Akku einfach weg.
  - **📡 Ping** zu den VRChat-Servern alle 30 s.
- **Rechner-Modul**: GPU-Auslastung, Name und VRAM jetzt auch für **AMD- und Intel-Grafikkarten** (Windows-Leistungsdaten) – vorher nur NVIDIA.
- Countdown und Freunde stehen auch als Platzhalter im Rotator, in Makros und in der Automatik bereit.
- Übersetzung: Modulbeschreibungen, die auf „…“.“ enden, wurden nicht übersetzt – behoben; „Wetter“ und die neuen Texte in EN/FR/JA.

### Neu in 2.1.0 – Chatbox-Extras, OSC-Werkzeuge, Profil vorbefüllt
- **💬 Chatbox** (Spiel & OSC → Live & OSC):
  - **⚡ Schnelltexte** mit Platzhaltern – Klick sendet, Umschalt+Klick holt den Text ins Feld.
  - **Live-Vorschau** mit ausgefüllten Platzhaltern und Zähler (über 144 Zeichen wird aufgeteilt; das Feld nimmt jetzt bis zu 400 Zeichen).
  - **🕘 Verlauf** der gesendeten Nachrichten: ✎ ins Feld oder ↻ erneut senden.
  - **⏰ Geplante Nachrichten** zu einer Uhrzeit oder in N Minuten.
  - Neuer Platzhalter `{musik_balken}` (▰▰▰▱▱▱) für Rotator, Module und Automatik.
- **🧰 OSC-Werkzeuge** (neuer Reiter):
  - **Port-Test**: Empfang (Selbsttest), kommt etwas von VRChat, klappt Senden.
  - **Parameter-Szenen**: aktuelle Avatar-Werte (ohne VRChat-eigene) speichern und mit einem Klick wieder setzen.
  - **Aufnahme & Wiedergabe** von Parameter-Änderungen mit Zeitablauf (½×, 1×, 2×).
  - **Weiterleitung** von allem, was VRChat schickt, an weitere OSC-Programme (nur eigenes Netz, Schleifenschutz).
- **Mein Profil**: Bio und Links werden automatisch mit dem vorbefüllt, was bei VRChat steht (VRChat liefert sie nur noch im öffentlichen Profil).
- **Aufräumen** ist jetzt ehrlich: früher löschte der Abgleich fest Verlauf > 180 und Messwerte > 90 Tage – jetzt steuern das nur noch die Einstellungen (Vorgaben: Verlauf 180 Tage, Messwerte 1 Jahr, Spiel-Log & Benachrichtigungen für immer).

### Neu in 2.0.0 – Fix: Updater fand keine 1.10-Versionen
- **Fix Auto-Update:** GitHub liefert die Release-Liste nach Text sortiert (1.9.2 vor 1.10.0) – der Updater las nur die ersten 20 Einträge und sah 1.10.x deshalb nie. Jetzt werden alle Seiten geladen und die höchste Versionsnummer gesucht.
- Deshalb der Sprung auf **2.0.0**: „2.0.0“ steht auch in GitHubs Textsortierung ganz oben – so finden auch ältere Versionen mit dem alten Updater dieses Update von selbst.
- Enthält alles aus 1.10.x (Datenbank aufräumen, Merken im Shop, Spielt gerade über die Windows-Mediensteuerung, Info-Push & Meldungen in den Benachrichtigungen, Shop im Store-Stil …).

### Neu in 1.10.7 – Datenbank aufräumen
- *Einstellungen → System → Aufräumen*: wie lange Freunde-Verlauf, Spiel-Log, Diagramm-Messwerte, Benachrichtigungs-Verlauf und Profil-Zwischenspeicher behalten werden (30 Tage … 2 Jahre oder **für immer**).
- Vorgabe ist **für immer** – es wird nichts gelöscht, solange du keinen Zeitraum wählst. Nur der Profil-Zwischenspeicher (lädt sich bei Bedarf neu) wird nach 30 Tagen geleert. Offene Benachrichtigungen bei VRChat bleiben immer.
- Neuer Bereich **🗄 Datenbank**: Dateigröße, Einträge und ältester Eintrag je Bereich, **🧹 Jetzt aufräumen** (danach wird die Datei verkleinert). Sonst läuft das Aufräumen automatisch einmal am Tag.

### Neu in 1.10.6 – Merken im Shop
- **☆ Merken** an jeder Artikelkarte (VRChat-Store und Creator-Shops) – ★ zeigt, was gemerkt ist; nochmal klicken = nicht mehr merken.
- **☆ Shop merken** im Shop-Popup.
- Neuer Bereich **★ Gemerkt** oben im Shop: gemerkte Shops als Schnellzugriff (Klick öffnet das Popup, ✕ entfernt), gemerkte Artikel als Karten mit Preis, Restzeit und Kaufen-Link.
- Gespeichert wird nur lokal in der App (bis zu 200 Artikel und 50 Shops) – nichts geht an VRChat.

### Neu in 1.10.5 – Shop ansehen als Popup
- **🔎 Shop ansehen** steht jetzt ganz oben im Shop; das Ergebnis (Creator- oder Store-Shop) öffnet sich als **Popup** im Store-Stil.
- Klick auf einen Artikel zeigt die Details – mit **← Zurück zum Shop** geht es zurück ins Popup.

### Neu in 1.10.4 – Fix: Info-Push und Meine Meldungen leer
- **Meine Meldungen:** VRChat liefert die Liste seitenweise (`results`, `hasNext`) statt als einfache Liste – deshalb war sie leer. Jetzt werden bis zu 500 Meldungen geladen.
- **Info-Push:** VRChat gibt nur Einträge zurück, deren Tags in `include` stehen; leer = nichts. Jetzt wird eine breite Tag-Liste in beiden Formaten abgefragt und zusammengeführt; die Ansicht springt zur ersten Kategorie mit Einträgen. Bleibt es leer, steht klein darunter, was VRChat auf jede Abfrage geantwortet hat.
- Chips (z. B. *Ganzer Verlauf*): Überfahren mit der Maus sieht nicht mehr aus wie „ausgewählt“.

### Neu in 1.10.3 – Fix: „Spielt gerade“ erkennt jetzt wirklich, was läuft
- Fix: Die Windows-Mediensteuerung meldete nie, was gerade spielt (nur ⏮ ⏯ ⏭ gingen). Ursache: Windows PowerShell wartete beim Lesen der Befehle blockierend – jetzt kommen Befehle über eine kleine Datei im Temp-Ordner, die Erkennung läuft durchgehend (z. B. YouTube Music in Brave/Chrome/Edge/Firefox, Spotify …).
- Startet die Mediensteuerung noch oder meldet einen Fehler, zeigt die Kachel das jetzt an.
- Der PowerShell-Helfer beendet sich selbst, wenn die App geschlossen wird.
- Der Windows-Build testet das echte Skript jetzt mit.

### Neu in 1.10.2 – „Spielt gerade“ über die Windows-Mediensteuerung
- **🎵 Spielt gerade** nutzt jetzt die **Windows-Mediensteuerung** – erkannt wird alles, was Windows im Medien-Popup zeigt: Spotify, **Browser (YouTube, SoundCloud …)**, Apple Music, TIDAL, Deezer, VLC, Medienwiedergabe … Ältere Player ohne Mediensteuerung werden weiter über den Fenstertitel erkannt.
- Startseiten-Kachel neu: Titel, Künstler, App, Status, **Fortschrittsbalken** mit Zeit und Knöpfe **⏮ ⏯ ⏭**.
- Neue Platzhalter für Rotator, Chatbox-Modul und Automatik: `{musik_titel}` `{musik_kuenstler}` `{musik_app}` `{musik_zeit}` (z. B. 1:18/3:44). Pausiert = „spielt“ nichts.
- Abschaltbar unter *Einstellungen → Medien → Spielt gerade*.
- **🧭 Direkt-Zugriff** sitzt jetzt oben neben ⚙ Einstellungen statt in der Menüleiste.
- Fix: In den Einstellungen leuchtete „Mehr“ fälschlich mit.

### Neu in 1.10.1 – Store durchsuchen, NEU bei Info-Push
- **🛒 Shop:** Suchfeld und Sortierung im VRChat-Store (*Empfohlen, Endet bald, Preis auf-/absteigend, Name A–Z*) – Regale ohne Treffer werden ausgeblendet.
- **📰 Info-Push:** Einträge, die seit deinem letzten Besuch neu sind, tragen ein **NEU**-Kennzeichen; die Reiter zeigen, wie viele neu sind, und springen automatisch zur Kategorie mit Neuem.

### Neu in 1.10.0 – Info-Push & Meldungen in den Benachrichtigungen, Shop im Store-Stil
- **🔔 Benachrichtigungen** haben jetzt vier Ansichten: *Offen bei VRChat*, *Ganzer Verlauf*, **📰 Info-Push** und **🚩 Meine Meldungen** (Info-Push ist aus „Mehr“ hierher umgezogen; alte Links/Kacheln führen automatisch hin).
- **Info-Push** neu: Reiter *Hilfe-Artikel / Quick-Menü-Banner / Ladebildschirme* mit Anzahl, Zeilen mit 16:9-Vorschaubild, Titel, Untertitel und Datum – mit **›** direkt in der Liste aufklappen (Artikel mit Formatierung: Überschriften, **fett**, Links, Listen).
- **Meine Meldungen** neu: Filter nach Art (Nutzer, Avatar, Welt, Gruppe, Sticker …) mit Anzahl, Vorschaubild, Name + Art-Kennzeichen, *Kategorie · Grund*, deine Beschreibung, Datum, Status und 🗑 Zurückziehen.
- **🛒 Shop** im Stil des VRChat-Stores: große **Banner-Regale** und Artikelkarten mit **Restzeit** („Noch 35 Tage“), Art (Portal, Prop, Bundle, Accessoire, Ladebildschirm …), Preis **mit und ohne VRC+** und **Kaufen ↗** – öffnet die VRChat-Website, gekauft wird bewusst nicht in der App. Klick aufs Bild zeigt Details.
- Der offizielle Store wird automatisch über die VRChat-Konfiguration gefunden; sonst Store-ID unter *Einstellungen → Soziales → Shop* eintragen. Auch „Shop ansehen“ (Creator/Store-ID) nutzt die neue Darstellung.
- Übersetzung: „Nutzer (3)“-artige Texte mit Zahl in Klammern werden jetzt übersetzt; neue Texte in EN/FR/JA.

### Neu in 1.9.2
- Spracheingabe: der **📜 Verlauf** steht jetzt rechts oben neben den anderen Karten (statt unten über die ganze Breite) und nutzt die volle Höhe.

### Neu in 1.9.1 – ℹ️ Über-Seite mit Changelog
- Neu unter **Mehr → ℹ️ Über VRC Nexus**: installierte Version, System, Update-Status (mit „Nach Updates suchen“), **Changelog der letzten 2 Versionen** (ältere auf Knopfdruck, alle Releases auf GitHub), Datenordner und Danksagungen.
- Der Changelog kommt aus dieser README (`node scripts/changelog-build.js` → `backend/changelog.json`); ein Test prüft, dass er zur Version passt.

### Neu in 1.9.0 – 🔊 Sprachausgabe (TTS) – in VRChat sprechen
Unter **Spiel & OSC → 🔊 Sprachausgabe**. Die Stimme wird auf einem wählbaren **Ausgabegerät** abgespielt – mit einem virtuellen Audiokabel (z. B. VB-Audio Virtual Cable: hier „CABLE Input“, in VRChat „CABLE Output“ als Mikrofon) hört VRChat sie wie dein Mikrofon. Optional **mithören**.
- **Anbieter:** 🪟 Windows-Stimmen (offline), 🐦 **Piper** (offline, neuronal, Programm + Stimmen per Knopf: Thorsten, Kerstin, Eva, Amy, Alba, Siwis …, eigene .onnx möglich), 🔵 Google Cloud TTS, 🟦 Microsoft Azure, 🎙 ElevenLabs, ⚪ OpenAI – Schlüssel verschlüsselt; Google/OpenAI nutzen auf Wunsch die schon hinterlegten Schlüssel von Übersetzer bzw. Spracheingabe.
- **Wann:** nach der Spracheingabe (Übersetzung, nur Original oder beides – z. B. Deutsch sprechen → Englisch in VRChat hören lassen), bei getippten Chatbox-Nachrichten, per Makro-Schritt `speak Text`, oder direkt über das Textfeld (optional auch in die Chatbox).
- Stimme, Tempo und Lautstärke einstellbar; Stimmenliste kommt live vom Anbieter.

### Neu in 1.8.1 – Spracheingabe: Sprachaktivierung & Verlauf
- **👂 Sprachaktivierung:** Mikro bleibt offen, sobald du sprichst wird aufgenommen (inkl. 0,4 s davor), nach der Pause erkannt und gesendet. Kurze Geräusche (unter „mind. … s Sprache“) werden ignoriert. Optional **nur wenn du in VRChat stumm bist** (ideal als Mute-Spieler) und nur wenn VRChat läuft; jederzeit pausierbar. Umschalten oben in der Karte: „🎙 Taste / Knopf“ ↔ „👂 Sprachaktivierung“.
- **📜 Verlauf:** jede Erkennung mit Uhrzeit, Original und Übersetzung (+ Zielsprache), Modell und Dauer; durchsuchen, Original oder Übersetzung erneut senden, kopieren, löschen (bis 500 Einträge, abschaltbar).
- Fix (Tests unter Windows): GPU-/Netzwerk-Nachbildung für die Chatbox-Module läuft jetzt auch im Windows-Build.

### Neu in 1.8.0 – 🧩 Chatbox-Module
Unter **Spiel & OSC → 🧩 Chatbox-Module** setzt VRC Nexus die Chatbox aus Bausteinen zusammen (eigene Umsetzung, inspiriert von MagicChatbox):
- **💬 Persönlicher Status** (Rotator-Texte, bei AFK „💤 AFK seit …“), **🪟 Fenster-Aktivität** (Vordergrund-Programm, Programme als privat markierbar, in VR „🥽 In VR“), **🎵 Musik**, **🌐 VRChat-Radar**, **🕒 Uhrzeit + Zone**,
  **⛅ Wetter** (Open-Meteo, Ort suchen, ohne Konto), **🖥 Rechner** (CPU, RAM, GPU/VRAM/Temperatur über nvidia-smi), **📶 Netzwerk** (↓/↑, Spitze, Summe), **🟣 Twitch** (Live, Zuschauer, Spiel), **💓 Puls** (Pulsoid-Token verschlüsselt, Puls auch als Avatar-Parameter).
- Jedes Modul: an/aus, eigene Vorlage mit Platzhalter-Knöpfen (zeigen den aktuellen Wert), **Desktop + VR / nur Desktop / nur VR** (SteamVR wird erkannt), Reihenfolge ▲▼.
- **Live-Vorschau** im Chatbox-Stil mit Zeichenzähler; wird es länger als 144 Zeichen, fallen ganze Module am Ende weg (statt mitten im Text abzuschneiden). Module ohne Wert (keine Musik, Twitch offline, keine NVIDIA-Karte) verschwinden automatisch.
- Senden alle N Sekunden (Trennung: neue Zeile, ·, |), optional nur wenn VRChat läuft; der Rotator pausiert solange. Alle Werte gibt es auch als Platzhalter in Rotator, Makros und Automatik (`{temp}`, `{cpu}`, `{puls}`, `{netz_down}`, `{fenster}` …).
- Fix: Beim Öffnen einer Unterseite ohne eigenen Menüeintrag wird im Menü der richtige Bereich markiert.

### Neu in 1.7.9 – Stream Deck: Freund-Taste
- **Kurz drücken:** beitreten – oder, wenn die Instanz privat ist, automatisch eine Einladung anfragen (einstellbar: beitreten, anfragen, zu mir einladen, Selbst-Einladung, Profil öffnen).
- **Gedrückt halten (½ s):** zu mir einladen (ebenfalls einstellbar).
- **Symbol = Profilbild** des Freundes mit Statusring (grün = im Spiel, blau = Website/App, grau = offline, dann auch Bild in Grau) und Status-Punkt (Join Me / Online / Ask Me / Beschäftigt); Titel wählbar (Name + Welt, nur Name, kein Text).

### Neu in 1.7.8
- **Übersetzung vervollständigt:** Welt-, Avatar-, Instanz- und Gruppen-Fenster, Verlauf, Spielerliste, Hinweise und Leer-Meldungen sind jetzt übersetzt (Wörterbuch fast 2.000 Einträge, alle Texte aus dem Quellcode abgeglichen).
- **Fix Update:** „Im Release fehlt die passende Datei (Setup)“ – die App bietet ein Update erst an, wenn die Datei für dein Gerät wirklich hochgeladen ist (Android und Windows werden nacheinander gebaut).

### Neu in 1.7.7
- ⚙ **Einstellungen** sind jetzt ein eigener Knopf oben rechts neben der Profilkarte (statt im Mehr-Menü); leuchtet, solange die Einstellungen offen sind.

### Neu in 1.7.6
- Spracheingabe robuster: Lehnt das Audiosystem 16 kHz ab, wird mit der Standardrate aufgenommen und für whisper.cpp auf 16 kHz umgerechnet (vorher: Aufnahme startete nicht bzw. verzerrte Audio).

### Neu in 1.7.5
- **Fix Spracheingabe (whisper.cpp):** Neuere whisper.cpp-Pakete enthalten ein veraltetes `main.exe`, das nur eine Warnung ausgibt und mit Fehler endet – VRC Nexus nahm es statt `whisper-cli.exe` („Command failed …“). Jetzt wird immer `whisper-cli.exe` genommen (auch wenn in den Einstellungen noch `main.exe` steht), und Fehlermeldungen nennen die eigentliche Ursache (veraltet, fehlende DLL, zu langsam, …).

### Neu in 1.7.4
- Android-Homescreen-Widget zeigt „im Spiel / online / Stand“ in der gewählten App-Sprache.

### Neu in 1.7.3
- Rückmeldungen und Fehlermeldungen (Toasts wie „Gespeichert.“, „Regel gespeichert.“) sind jetzt ebenfalls übersetzt – Wörterbuch über 1.500 Einträge.

### Neu in 1.7.2
- Startseite: Widget „Freunde im Spiel“ zeigt in Größe L/XL Profilbilder.
- Übersetzer ruht bei Deutsch (weniger Arbeit bei jedem Neuzeichnen).

### Neu in 1.7.1
- 🌗 Theme **Automatisch**: hell/dunkel wie Windows bzw. Android, wechselt live mit.
- Daten und Zahlen im Format der gewählten Sprache; SteamVR-Overlay ist mit übersetzt und folgt dem Hauptfenster.
- Wörterbuch erweitert (über 1.400 Einträge), mehrzeilige und mehrsätzige Texte werden erkannt; Test prüft das Wörterbuch.
- Barrierefreiheit: deutlich sichtbarer Tastatur-Fokus, ARIA-Angaben am Sprach-/Theme-Menü, weniger Bewegung bei „Bewegung reduzieren“.

### Neu in 1.7.0 – Sprachen, Themes, Bilder
- **🌐 Sprachen:** Deutsch, English, Français, 日本語 – umschalten über die **Flagge unten rechts** (oder Einstellungen → Oberfläche). Übersetzt die ganze Oberfläche, auch alles, was später nachgeladen wird; Namen, Chats und Bios bleiben unverändert. Wörterbuch: `renderer/i18n/*.tsv` (eine Zeile pro Text, `#` = Zahl), daraus baut `node scripts/i18n-build.js` die Datei `renderer/js/i18n-dict.js`.
- **🎨 Themes:** 🌃 Neon (Standard), 🌌 Mitternacht (dunkel, violett), ❄️ Schnee (hell), 🌸 Sakura (hell) – über 🎨 unten rechts oder in den Einstellungen. Eigene Akzentfarbe geht weiterhin.
- **🖼 Bilder repariert:** Profil-, Avatar- und Weltbilder von VRChat werden jetzt mit deiner Anmeldung über die App geladen (mit Zwischenspeicher) – vorher erschien oft nur der 🦊-Platzhalter. Gleicher Fix im Dashboard.
- Fehler behoben: Die Seite konnte bei ungewöhnlichen Bildadressen einfrieren (z. B. in der Sammlung).

### Neu in 1.6.0 – Startseite: Widget-Raster wie im Dashboard
- **Raster mit 4 Spalten** (passt sich an: 3 / 2 / 1 Spalte je nach Breite, auch auf Android) im Mauerwerk-Stil: Widgets rutschen lückenlos nach oben, gleichmäßige Abstände.
- **✏️ Anpassen:** sichtbares Raster mit Spalten-Hilfslinien, Widgets **per Ziehen** sortieren (oder ◀ ▶), **Größe S / M / L** und bei passenden Widgets **XL (ganze Breite)**; Widgets einklappen (▾); Hinzufügen als Kacheln mit Beschreibung und möglichen Größen.
- Größere Widgets zeigen mehr (z. B. mehr Freunde, Stunden-Diagramm bei „Letzte 7 Tage“ ab L).
- **8 neue Widgets:** 🚀 Schnellstart (VRChat starten, neu beitreten, Selbst-Einladung), 📈 Letzte 7 Tage (Spielzeit je Tag/Uhrzeit), 📅 Gruppen-Events, 🎂 Jahrestage, 🗂 Sammlung, 📺 Stream-Bot (Status, Chat, Punkte-Bestenliste, Umfrage), 📜 OSC-Live, 🤖 Automatik-Regeln an/aus.
- Alte Anordnungen werden übernommen (breit → M).

### Neu in 1.5.0 – Stream-Bot: Befehls-Baukasten & viele neue Funktionen
- **🧱 Befehls-Baukasten:** jeder Befehl kann eine **VRChat-Aktion** ausführen (Avatar-Parameter an/aus oder auf einen Wert, Chatbox, Kamera, Eingaben, Vorlesen, Webhook) – mit Werten aus dem Chat (`!farbe 3` → `param Color = {1}`), Rechten (alle / Abonnenten & Mitglieder / VIPs / Mods / nur ich), Kosten in Punkten, Pause gesamt und pro Person, Aliasen, Hilfetext, an/aus, Nutzungszähler, Vorlagen und „Ausprobieren“.
- **⭐ Ereignisse:** Abo, Abo-Verlängerung, Geschenk-Abos, Raid, Bits (Twitch), Super Chat & neue Mitglieder (YouTube), „Erster im Chat“ – jeweils mit Chat-Antwort und VRChat-Aktion, Mindestmenge, Test-Knopf.
- **⏰ Timer-Nachrichten** (nur wenn der Chat aktiv ist).
- **🎲 Spiele:** `!gamble`, `!münze`, `!slots`, `!duell`/`!annehmen` – Einsätze und Pausen einstellbar.
- **📊 Umfragen** (`!umfrage`, `!stimme`, auch im OBS-Chat-Overlay), **🎁 Verlosungen** (Stichwort, Kosten, Gewinner ziehen), **📝 Zitate**, **🔢 Zähler** (z. B. `!tode`, Mods zählen hoch).
- `!zuschauzeit`, `!uptime`, `!so` (Shoutout), `!addpunkte alle`, `!tts` (Vorlesen am PC gegen Punkte).

### Neu in 1.4.2
- Fehler behoben: Das OBS-Chat-Overlay (`/chat`) konnte leer bleiben, wenn OBS einen Origin-Kopf mitschickt.
- Neue automatische Tests für Stream-Bot (Twitch-Zeilen, Punkte, Mod-Rechte, Belohnungen), Cloud-Sicherung (Verschlüsselung, falsches Passwort, Manipulation) und OBS-Zugriff.

### Neu in 1.4.1
- **☁ Cloud-Sicherung ins eigene Dashboard** (Einstellungen → Dashboard): App-Daten werden gepackt und mit **AES-256 verschlüsselt** (Schlüssel aus deinem Sicherungs-Passwort) und in Stücken hochgeladen – der Server sieht nur unlesbare Daten. Automatisch täglich möglich, die letzten N Sicherungen bleiben. „Wiederherstellen“ prüft die Sicherung und spielt sie beim nächsten Start ein (die alte Datei bleibt als Reserve).

### Neu in 1.4.0 – Stream-Bot für Twitch & YouTube
- **📺 Stream-Bot** (Menü → Stream-Bot): verbindet Twitch-Chat (lesen + schreiben, OAuth-Token) und YouTube-Livechat (lesen, API-Schlüssel) – Schlüssel verschlüsselt gespeichert.
- **🏆 Punkte** pro Nachricht (mit Abklingzeit) und fürs Zuschauen; `!punkte`, `!top`, `!geben`, Mods: `!addpunkte`, `!setpunkte`; Rangliste mit +/−/setzen.
- **⌨️ Befehle:** `!welt`, `!spieler`, `!avatar`, `!song`, `!befehle`, `!belohnungen` + eigene Befehle mit Platzhaltern, Abklingzeit, „nur Mods“.
- **🎁 Belohnungen:** Zuschauer lösen mit Punkten **VRChat-Aktionen** aus – Avatar-Parameter, Chatbox, Kamera, Eingaben, Webhooks (Makro-Schritte), mit Vorlagen.
- Begrüßung neuer Zuschauer, Stream-Chat optional in die VRChat-Chatbox, **OBS-Chat-Overlay** (`/chat`).
- **OBS-Overlay repariert:** läuft jetzt auch ohne Stream-Deck-Schnittstelle und mit dem OBS-Browser; fertige Adressen mit Kopier-Knopf unter Einstellungen → Integrationen.

### Neu in 1.3.9
- **🎤 Mikrofon-Auswahl für die Spracheingabe** (Spiel & OSC → Sprache): alle Mikrofone zur Auswahl (z. B. das vom VR-Headset), Verstärkung, Empfindlichkeit und „🔊 Mikro testen“ mit Pegelbalken. Ist das gewählte Mikro gerade nicht da, wird es am Namen wiedergefunden – sonst das Windows-Standardmikrofon.

### Neu in 1.3.8
- **SteamVR-Overlay blockiert VRChat nicht mehr:** Das Fenster am Handgelenk/im Raum ist nur noch bedienbar, wenn du es **direkt anschaust** – sonst wird es halb durchsichtig und der Laser geht an VRChat (abschaltbar: Einstellungen → VR).
- **Controller-Toggle:** linke obere Taste (Index: B, Quest/Rift: Y, Vive/WMR: Menü) **doppelt drücken** blendet das Overlay ein/aus. Umbelegen in SteamVR → Einstellungen → Controller → Controller-Belegung verwalten → „VRC Nexus“.
- Das Fenster startet jetzt standardmäßig ausgeblendet.

### Neu in 1.3.7
- **Fehler behoben: SteamVR-Overlay ließ sich nicht mit dem Controller bedienen.** Die Laser-Position kam als 0…1 statt in Pixeln an – jeder Klick landete in der Ecke. Zusätzlich zeigt der Overlay-Status jetzt die letzte Laser-Eingabe (Startseite → Widget „SteamVR-Overlay“), damit man sieht, ob Klicks ankommen.

### Neu in 1.3.6
- **📈 Instanz-Verlauf** (Diagramme → Rückblick): Spielerzahl einer Instanz über die Zeit als Diagramm, Höchststand, Schnitt, verschiedene Leute, wer wann kam und ging – für jeden Weltbesuch der letzten 30 Tage.
- **🌍 Meine Welten:** Besuche, Favoriten, Spieler gerade, Heat/Beliebtheit deiner hochgeladenen Welten – mit „seit gestern“, „7 Tage“ und Verlaufslinie (täglich mitgeschrieben, sobald du die Seite öffnest).

### Neu in 1.3.5
- **Update mit Fortschrittsbalken:** Prozent, MB, Geschwindigkeit und Restzeit im Banner oben und unter Einstellungen → System; danach „wird installiert“. Unter Windows zusätzlich am Taskleisten-Symbol.
- **Android lädt Updates selbst** (mit Balken) und öffnet danach direkt die Installation. Beim ersten Mal fragt Android, ob VRC Nexus „unbekannte Apps installieren“ darf. Klappt das nicht, öffnet sich wie bisher der Browser-Download.

### Neu in 1.3.4
- **📜 OSC-Log** (Spiel & OSC → OSC-Log): schreibt **alles** mit, was über OSC von VRChat kommt und an VRChat geht – jede Änderung mit Zeit, Avatar, altem → neuem Wert.
  Kategorien zum An-/Abwählen: Avatarwechsel, Schalter, Zahlen, Regler, Gesten & Stimme, Bewegung & Haltung, Status (AFK, Stumm …), Kamera, Chatbox, Eingaben, Tracking, Sonstiges.
  Live-Ansicht, Zeitraum (Heute / 7 / 30 Tage / alles), Richtung, Avatar, Suche, „Am häufigsten“, CSV-Export. Gespeichert als Tagesdateien im Datenordner (`osc-log`), Aufbewahrung und Drosselung für Dauer-Werte unter Einstellungen → VR → OSC-Log.
- Android-APK mit festem Signierschlüssel: Updates lassen sich über die installierte App installieren (einmalig alte Version deinstallieren).

### Neu in 1.3.2
- **📸 Foto-Verlauf** (Diagramme → Rückblick → Foto-Verlauf): deine Screenshots nach Weltbesuch sortiert, mit wem du dort warst, Vorschaubilder, Klick öffnet das Foto.
- **Beobachtete Freunde:** zusätzlich Meldung, wenn sie „Join Me“ setzen oder in eine öffentliche Instanz gehen (Einstellungen → Benachrichtigungen).

### Neu in 1.3.1
- **🛡 Mod-Zentrale** (Sozial → Mod-Zentrale, für Gruppen mit Kick-Rechten): Beitrittsanfragen-Assistent mit Vertrauensstufe, Kontoalter, 18+, Freund?, schon getroffen?, Warnliste und Vorschlag (annehmen/ablehnen/ansehen); Warnliste mit Notizen; geplante Gruppen-Beiträge; Export von Gruppen-Protokoll + Warnliste als CSV.
- **📚 Sammlungen** (Favoriten → Sammlungen): Welten und Avatare ohne VRChat-Begrenzung, mit Tags, Notiz, Suche und 🎲 Zufall aus einem Tag; Knopf „📚 Sammlung“ in jedem Welt-/Avatar-Fenster; Warnung bei „Very Poor“ auf Quest/Android.
- Datumsanzeige im Rückblick korrigiert.

### Neu in 1.3
- **🏠 Startseite mit Widgets** (Windows + Android): Status, Freunde im Spiel, Instanz, Chatbox, Makros, Benachrichtigungen, Heute, Spielt gerade, Kamera, Lieblings-Parameter, Uhr & Countdown, Notizzettel, Sprache, Overlay, Version – mit „✏️ Anpassen“ ein-/ausblenden, verschieben, breit/schmal.
- **📱 Android-Homescreen-Widget:** Freunde im Spiel/online, ungelesene Benachrichtigungen, die ersten Freunde mit Welt; Tippen öffnet die App. (Aktualisiert sich, solange die App läuft bzw. beim Verlassen der App.)
- **🎚 Parameter-Erkennung:** liest die OSC-Konfiguration jedes Avatars (`LocalLow\VRChat\VRChat\OSC\usr_…\Avatars\avtr_….json`) – Schalter, Regler, Zahlen, Suche, ★ Favoriten, VRChat-eigene ausblendbar.
- **📷 Kamera-Werkzeuge** (VRChat-Kamera per OSC): Modi, Foto, Selbstauslöser, Serienbild, Zoom/Belichtung/Fokus/Blende/Farben, alle Schalter, Pose, Vorlagen.
- **⚡ Makros:** Abläufe aus `chatbox`, `param`, `toggle`, `wait`, `input`, `cam`, `status`, `avatar`, `rotator`, `typing`, `speak`, `notify`, `webhook`.
- **🤖 Automatik / Chat-Widgets:** „Wenn … dann Makro“ – Spieler kommt/geht, Welt, Avatar, AFK an/aus, Parameter = Wert, Uhrzeit, alle N Minuten, VRChat Start/Ende, Screenshot. Vorlagen: Begrüßung, AFK, Spielt gerade, Trinkpause, Gute-Nacht … Neue Platzhalter `{musik}` `{afk}` `{afk_zeit}` `{spieler_neu}`.
- **🎙 Sprache → Chatbox mit Whisper:** lokal mit whisper.cpp (Programm + Modell Tiny/Base/Small/Medium/Large-v3-Turbo werden auf Knopfdruck geladen, läuft offline) oder OpenAI-Whisper mit eigenem Schlüssel (verschlüsselt). Tastenkürzel (Standard Alt+V), Sprechpausen-Erkennung, „tippt …“, Übersetzung.
- **🥽 SteamVR-Overlay:** eigener Reiter im SteamVR-Dashboard und Fenster am Handgelenk oder frei im Raum, Bedienung mit dem Laser: Freunde (beitreten/einladen), Instanz, Hinweise, Chat (Sätze, Emojis, Sprache), Status, Makros, Parameter, Kamera. Einstellungen → VR.
- **🎛 Stream Deck 1.3:** neue Tasten Kamera, Makro, Avatar wechseln, Freund (beitreten/einladen, leuchtet wenn im Spiel), Benachrichtigungs-Zähler, Overlay, Spracheingabe, Drehregler fürs Stream Deck + (Parameter, Zoom, Belichtung).
- **🎁 Rückblick & Freunde-Pflege:** Woche/Monat/Jahr („VRChat Wrapped“), Top-Welten, mit wem am meisten Zeit, Avatare, wann du spielst, AFK-Verdacht; Freundschafts-Jahrestage, Geburtstage (aus der Notiz), lange nicht online, Namensverlauf.
- **📅 Event-Erinnerungen** vor Gruppen-Events, **💛 Jahrestags-Meldungen**, **📺 OBS-Stream-Overlay** (`http://127.0.0.1:17865/obs?token=…`), **🏠 Webhooks** für Home Assistant & Co.

### Neu in 1.2.2 – Auto-Update

- Sucht beim Start und alle 6 Stunden auf GitHub-Releases nach einer neuen Version (Einstellungen → System → Updates; Tray: „Nach Updates suchen“)
- Windows-Installer-Version: lädt das Update, installiert still und startet neu · portable EXE: ersetzt sich selbst und startet neu
- Wahlweise nur Bescheid geben (Banner oben) oder automatisch installieren (nur wenn VRChat gerade nicht läuft)
- Android: Banner „Update verfügbar“ öffnet den Download der neuen APK (installieren muss man selbst bestätigen)

### Neu in 1.2

- 🌐 **Übersetzen mit DeepL oder Google** (eigener API-Schlüssel, verschlüsselt gespeichert): Chatbox-Nachrichten übersetzt senden
  (nur Übersetzung, „Original / Übersetzung“ oder zweizeilig), Text irgendwo markieren → 🌐 bzw. <kbd>Alt</kbd>+<kbd>T</kbd>, auch per Stream-Deck-Taste
- 💬 **Chatbox**: `/n` = neue Zeile, Platzhalter auch in normalen Nachrichten, lange Nachrichten automatisch aufteilen (1/3 …),
  Tipp-Anzeige beim Schreiben, Emoji-/Kaomoji-Leiste, zeitversetzt senden, Chatbox leeren, Verlauf der letzten Nachrichten
- 🔄 **Chatbox-Rotator**: mehrere Texte im Wechsel (der Reihe nach oder zufällig), nur wenn VRChat läuft, Vorschau, neue Platzhalter
  `{freunde}` `{freunde_online}` `{status}` `{statustext}` `{zugang}` `{region}` `{uhr}` `{wochentag}` `{countdown:2026-12-24 18:00}` `{zufall:a|b|c}`
- 🔗 **Verbindung zum Dashboard** (Einstellungen → Dashboard, Geräte-Token aus Nexus → Client): Spiel-Log und Live-Status hochladen,
  Chatbox-/OSC-Befehle aus dem Dashboard ausführen, Memos in beide Richtungen abgleichen
- 📱 **Android → PC**: Die Android-App kann über das Dashboard die Chatbox, Eingaben und Avatar-Parameter am PC steuern („PC-Fernbedienung“)

### Neu in 1.1

- **Menü oben** im Aufbau wie VRCX: Verlauf · Freunde-Orte · Spiel-Log · Spielerliste · Suche · Favoriten ▾ · Sozial ▾ · Benachrichtigungen · Meine Avatare · Welten · Diagramme ▾ · Werkzeuge · Spiel & OSC · Mehr ▾ · Direkt-Zugriff (<kbd>Strg</kbd>+<kbd>D</kbd>)
- 👥 **Spielerliste**: wer gerade in deiner Instanz ist – Zeit, Name, Rang, Status, Symbole (VRChat+, altersverifiziert 18+, Freund, Favorit, Instanz-Besitzer, Early Adopter, VRChat-Team …), Plattform, Sprachen, Bio-Links, VRChat-Notiz und eigenes Memo; dazu, wer gegangen ist
- 📍 **Freunde-Orte**: Freunde nach Instanz gruppiert
- 📊 **Diagramme**: Instanz-Aktivität (Zeitleiste pro Tag), Gemeinsame Freunde (Netz-Grafik), Beliebte Welten, Statistik
- 🧰 **Werkzeuge**: Screenshot-Manager (Welt & Mitspieler im Bild), Ordner-Verknüpfungen (VRChat-Fotos, Steam-Screenshots, Daten, Logs, Absturzberichte),
  Gruppen-Einladungen, blockierte Gruppen, VRChat-`config.json`, Startoptionen (Desktop-Modus, Profil, FPS …), VRChat-Registry-Sicherung, Auto-Status & Einladungen,
  Store & Kaufverlauf, Einladungsnachrichten, eigene Meldungen, Info-Push, Exporte (Discord-Namen, Memos → VRChat-Notizen, Freunde, eigene Avatare)
- ⚙ **Einstellungen** (über 70): System, Oberfläche (Akzentfarbe, Zoom, Schrift, Menü …), Sozial, Benachrichtigungen (Windows, Vorlesen, Nicht-stören),
  VR (XSOverlay, Chatbox), Medien (Screenshot-Infos, Kopien), Integrationen (Stream Deck, Discord-Status, Discord-Webhook), Erweitert
- 🎛 **Stream-Deck-Plugin** (`streamdeck/`): Status setzen, Chatbox-Nachricht/Vorlage, Avatar-Parameter (umschalten/halten/setzen), OSC-Eingaben,
  Chatbox-Rotator, Freunde online & Spieler in der Instanz als Live-Anzeige, VRChat starten, Instanz neu betreten, VRC Nexus öffnen.
  Installation: Werkzeuge → Stream Deck → „Plugin installieren“ (oder `VRC-Nexus.streamDeckPlugin` doppelklicken); dort auch Port und Zugangsschlüssel.

Nicht dabei (braucht das Dashboard): Discord-Teilen und die Kalender-Verbindung zum Dashboard-Kalender.

## Installation

- **VRC-Nexus-…-Setup.exe** – normaler Installer (Startmenü, Deinstallieren), oder
- **VRC-Nexus-…-portable.exe** – ohne Installation, einfach starten.

Beide gibt es unter GitHub → **Releases → „VRC Nexus …“** (neueste Version), zusammen mit der Android-APK und `VRC-Nexus.streamDeckPlugin`.
Jeder Build aktualisiert das Release seiner Version automatisch (zusätzlich liegen die Dateien als Artifacts beim jeweiligen Actions-Lauf).
Windows SmartScreen fragt beim ersten Start nach (die EXE ist nicht signiert): „Weitere Informationen“ → „Trotzdem ausführen“.

## Sicherheit & Daten

- Dein **VRChat-Passwort wird nicht gespeichert** – es geht nur einmal direkt an VRChat (2FA wird unterstützt).
  Gespeichert wird nur das Sitzungs-Cookie, verschlüsselt mit dem Windows-Schlüsselspeicher (DPAPI).
- Datenbank: `%APPDATA%\VRC Nexus\nexus.sqlite` (Tray-Menü → „Datenordner öffnen“). Zum Sichern einfach diese Datei kopieren.
- VRChat wird sparsam abgefragt (Freunde höchstens alle 45 s), die VRChat-API ist inoffiziell.

## Windows-Dateien signieren (gegen die SmartScreen-Warnung)
Ohne Signatur zeigt Windows „Der Computer wurde durch Windows geschützt – Unbekannter Herausgeber“. Der Build signiert automatisch, sobald im Repository unter *Settings → Secrets and variables → Actions* eines davon angelegt ist (Werte nie in den Code schreiben):

**A) Azure Trusted Signing** (ca. 10 $/Monat, Identitätsprüfung bei Microsoft)
1. Im Azure-Portal ein *Trusted Signing Account* anlegen, Identität prüfen lassen, ein *Certificate Profile* („Public Trust“) erstellen.
2. Eine App-Registrierung (Entra ID) mit Client-Secret anlegen und ihr auf dem Account die Rolle *Trusted Signing Certificate Profile Signer* geben.
3. Secrets: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_SIGN_ENDPOINT` (z. B. `https://weu.codesigning.azure.net/`), `AZURE_SIGN_ACCOUNT` (Account-Name), `AZURE_SIGN_PROFILE` (Profil-Name), `AZURE_SIGN_PUBLISHER` (Name genau wie im Zertifikat).

**B) Code-Signing-Zertifikat** (PFX von einer Zertifizierungsstelle)
- Secrets: `WIN_CSC_LINK` = die PFX-Datei als Base64 (`[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx"))`), `WIN_CSC_KEY_PASSWORD` = Passwort.

Der Build prüft danach jede EXE mit `Get-AuthenticodeSignature` und bricht bei ungültiger Signatur ab; die Release-Notizen sagen dann „digital signiert“. Hinweis: Auch signiert verschwindet die SmartScreen-Warnung erst, wenn genug Installationen zusammengekommen sind („Reputation“) – der Herausgeber steht aber sofort mit Namen da.

## Entwickeln

```
npm install          # Abhängigkeiten (Electron, sql.js)
npm start            # App starten
npm test             # Tests (ohne Netzwerk)
npm run dist         # Windows-EXE bauen (portable + Installer) – auf Windows
```

Aufbau: `main.js` (Electron: Fenster, Infobereich, Protokoll `app://`), `backend/` (VRChat-API, Datenbank, Spiel-Log & OSC –
Portierung der PHP-Module des Dashboards nach JavaScript), `renderer/` (Oberfläche, identisch zur Dashboard-Version).
Die Oberfläche spricht weiter „nexus.php“ an – in der App beantwortet das das eingebaute Backend.
`tests/server.js` stellt dieselbe App zum Testen im Browser bereit.
`backend/tools.js` enthält Spielerliste, Werkzeuge, Benachrichtigungen und die lokale Schnittstelle (`backend/localapi.js`, nur 127.0.0.1, mit Zugangsschlüssel),
`backend/settings.js` das Einstellungs-Schema. Das Stream-Deck-Plugin liegt in `streamdeck/` (`npm run streamdeck` packt es, `node tests/streamdeck.test.js <port> <schlüssel>` testet es
gegen eine nachgebaute Stream-Deck-App).

## License

VRC Nexus (desktop and Android) is licensed under the **GNU Affero General Public License v3.0 only** (`AGPL-3.0-only`) – full text in [`LICENSE`](../../LICENSE) at the repository root.
The private chat on desktop uses the official Signal library [`@signalapp/libsignal-client`](https://github.com/signalapp/libsignal) (Signal Foundation, AGPL-3.0-only).
The source code of every release is available at <https://github.com/ghostnode-labs/vrc_nexus> (tag `vrc-nexus-v<version>`); the app links to it under *More → About*.

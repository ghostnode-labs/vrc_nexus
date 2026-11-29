# Chat rooms (VRC Nexus 9.5)

The left-menu entry **Community → "Chaträume"** (tab id stays `community`/`feed`, so old links keep working) replaces the former
community Feed. It is a server/channel chat system with roles and permissions – own design and implementation for GhostNode Labs.
Private 1:1 and group chats ("Privat-Chats", `backend/chat.js`) are unchanged and stay end-to-end encrypted.

Code: website `inc/modules/rooms.php` + `nexuscomm.php` (endpoints) + migration 23 in `inc/modules/vrchat.php`;
app `backend/rooms.js`, `backend/roomcrypt.js`, `renderer/js/nexus-rooms.js`, `renderer/css/rooms.css`; live service `apps/nexus-live/live.js`.
Tests: website `tools/tests/rooms_test.php` (SQLite + MariaDB), app `tests/rooms.test.js`, UI `tests/ui/rooms.js`.

## Model

```
Server ── Category ── Channel (text | announcement, 🌐 public or 🔒 encrypted)
  │
  ├─ Roles (name, colour, position, permission bits) + @everyone
  ├─ Role members, sanctions (timeout / ban), audit log, invites
  └─ Channel overwrites (role or member: allow / deny bits)
```

* **Server 0 "GhostNode"** is built in. Everybody with a Nexus account is a member. It holds the public channels
  `#ankündigungen` (announcement), `#allgemein`, `#hilfe`, `#welten`, `#events`, `#suche-gruppe`.
* **Other servers are the 9.4 community spaces** (`inc/modules/spaces.php`). Membership, owner and team ranks come from there
  (website account with connected VRChat needed). On first open a space gets a category "Text" and an encrypted `#allgemein`.
* **Backward compatibility:** the old Feed *is* `#allgemein` of the GhostNode server. All old posts have `room_id = 0` and are shown there
  unchanged (comments, reactions, images, saves). Apps ≤ 9.5.1 call `feed`/`post` without a channel and keep reading/writing `#allgemein` only.
  The separate 🔞 feed is untouched and never appears in a channel – channels are always SFW.
* Channel types: `text`, `announce` (only roles with an explicit *send* allow or *manage messages* can post). There is no voice channel type
  (the "Sprachräume" stay a separate feature).

## Permissions (enforced by the website only – the app just hides UI)

Bits: view, send, links (links/images), mention_all (@alle/@everyone and role mentions), manage_messages, pin, timeout, kick, ban,
manage_channels, manage_roles, manage_server, audit, encrypted (use 🔒 channels), react, admin.

Calculation (own implementation; idea studied from our own Discord-channel permission check in `ghostnode-labs/node_discord` `server.js`):

1. Not a member, or banned on the server → nothing.
2. Owner of the server (space owner; GhostNode: the site owner) → everything.
3. Base = @everyone ∪ all assigned roles ∪ implicit team rank (space "Moderation" → moderation set, "Verwaltung" → admin set;
   GhostNode: community moderators with the NXK1 `mod` key → moderation set). `admin` → everything.
4. Channel overwrites: @everyone (deny, then allow) → all of the member's roles (combined deny, then combined allow) → the member.
5. Announcement channels: no *send* without an explicit allow or *manage messages*. 🔒 channels need *encrypted*.
6. Timeouts (server or global community mute/ban) remove *send* and *react*.

Hierarchy: a person can only act on people whose highest position is strictly lower, can only create/assign roles below their own
position and only grant bits they have themselves. The server owner and the site owner cannot be touched.
Global community moderators have **no** rights inside community-space servers (data separation, like spaces.php).

## Features (done in this step)

* Categories + channels list per server, unread counters and @-mention badges (server computes from the "last seen" ids the app sends),
  dot at the menu entry.
* Messages in 🌐 channels reuse the Feed: Markdown composer, image upload, replies (threads), reactions, edit/delete, save, report,
  search, hashtags. @Name / @role / @alle mentions (role/all only with *mention_all*), highlighted.
* Pins (up to 50 per channel), slow mode, timeouts, kick (spaces), bans, moderator delete/approve/hide, per-channel moderation queue,
  audit log (also mirrored into the space log), invites (via spaces.php: uses + expiry), join with code.
* Member list grouped by highest role with online state (active in a channel of the server in the last 5 minutes).
  Private mode sends `quiet` – the person is not shown as online and channel topics/previews are hidden in the app.
* Notification setting per channel: all / mentions only / muted (stored on the device).
* Clicking a person (author or member list) calls `NexusChat.openWith(userId)` (profile window on the 💬 Chat tab); fallback `UI.openUser(id, 'chat')`.
* Server settings in the app: create channel (🌐/🔒 – cannot be changed later; never 🔒 in the GhostNode server) and category,
  close channel (messages are kept), roles with colour/position/permissions, assign roles, channel overwrite per role, invites, audit log.
* Automated moderation (`automod.php`, kind `room_msg`): word list incl. the site word filter, links, spam, rate. Only flag/hold –
  a human decides (in the app's channel queue or Admin → Auto-Moderation). Report threshold → hidden until review. Never on 🔒 content
  (the website cannot read it) except the plaintext a member explicitly reports.
* Limits: 2000 characters (🌐), 64 KB ciphertext (🔒), 12 messages/minute and 120/hour per account (moderation exempt), slow mode up to 6 h,
  50 channels / 50 roles / 20 categories per server, 100 members per 🔒 channel.
* Privacy (website `me.php` → Datenschutz): export of own channel messages (🔒: metadata only), delete all own messages
  (placeholders stay so replies do not break; sanctions and the audit log stay as moderation evidence), presence and role memberships removed.
  Deleting a community space deletes its channels' messages, roles and categories.

## Real time

The app opens its own receive-only WebSocket to GhostNode Live: `{"t":"hello","token":…,"scope":"rooms"}`.
Live asks the website (`nexuscomm.php?a=live_rooms`, shared secret `GN_LIVE_SECRET`) which channels the account may read and only allows
`{"t":"sub","room":id}` for those (max 50 per connection; re-checked every 10 minutes and on unknown ids at most every 30 s).
After every change the website posts `{"room","ev","id"}` to `POST /live/room` (127.0.0.1 + secret). Live forwards exactly that to the
subscribers of **this** channel – never content. The app then fetches the content with its own token, so the website stays the source
of truth (held messages, permissions, joined-time filter). Bans/kicks/role changes send `revoke` (the box loses the subscription immediately).
Without Live the app polls the open channel every 12 s and the list every 60 s.

## 🔒 Encrypted channels – protocol (`backend/roomcrypt.js`)

Built on the existing, own group-chat building blocks of `backend/chat.js` (Megolm-like sender sessions, no new crypto library):

* **Sender session** per device and channel: chain key `ck` (32 bytes), index `i`, own Ed25519 session key.
  Message key `mk = HMAC-SHA256(ck, 0x01)`, next `ck = HMAC-SHA256(ck, 0x02)`. AES-256-GCM key + IV from HKDF-SHA256(`mk`, "NexusGroupMsg-v1").
  AAD = `nexus-room|<channel>|<session>|<index>`.
* **Envelope** stored by the website: `{v:1, s:<session id>, i:<index>, c:<base64 ciphertext+tag>, sig:<Ed25519 of AAD‖c by the session key>}`
  plus metadata columns: channel, author, device id, random message id (`mid`), time, size. Nothing else.
* **Plaintext** (inside the ciphertext): `{t:"msg"|"edit"|"react", mid, at, text, reply?, ref?, emoji?, dev, rs}`.
  Edits and reactions are separate encrypted messages referencing `mid`; only the original author's edits are applied.
* **Key distribution:** `{t:"rkey", room, sid, ck, idx, sigPub, epoch, dev}` is sent only over the existing 1:1 end-to-end sessions
  (`chat.sendPayload` – X3DH + Double Ratchet, or signal-v1) to every current member (all their devices; own other devices get it too).
  Members who have never opened the private chat have no device keys and cannot read yet (the sender sees a hint).
* **Epoch:** the website returns `epoch = SHA-256(channel | sorted member ids)` of everyone who currently has *view* + *encrypted*.
  The website rejects a message whose epoch is stale. The client creates a **new sender session** whenever the epoch changes
  (join, leave, kick, ban, role/overwrite change that removes view), after 100 messages or after 7 days, and distributes it only to the
  current members. Removed members never receive the new chain → no access to new messages (forward secrecy for removed members).
* **History from joining:** the website only returns ciphertext created after the member's join time, and a new member only receives chains
  created after joining.
* **Verifiable reports:** every message carries `rs = Ed25519(device identity key, "nexus-room-v1\n<channel>\n<mid>\n<at>\n<sha256(text)>")`
  – the same identity key that is published for the private chat (`chat_devices.ik_sig`). Receivers verify `rs` when decrypting
  (mismatch → "⚠ unbestätigt"). To report, a member sends only that message's plaintext, `at` and `rs`; the website checks the signature
  with libsodium against the author's published device key, the stored `mid` and the time (±24 h). Only then is the plaintext stored in the
  report for the channel moderators (and automod evaluates it, flag only). Forged or altered text is rejected.
* **Moderation without breaking E2E:** moderators delete by id (tombstone: ciphertext removed, id/metadata kept), pin by id, and
  remove/time out/ban members – which changes the epoch and therefore the keys.
* **Storage on the device:** sessions, received chain starts and decrypted messages live in the app database, encrypted at rest with the same
  mechanism as the private-chat keys (`chat.get/put`). For readable history the start of every received chain is kept (like Megolm).
* **Safety numbers:** keys travel over the 1:1 sessions, so the existing safety-number / key-change warnings of the private chat apply.

### Threat model

Protects against: the website / database / backups / Live service reading 🔒 content; removed members reading new messages;
a malicious server swapping ciphertexts between messages (AAD + `mid` binding) or forging reports; network attackers (TLS on top).

Does **not** protect against: members (they can read and copy everything they can see); a member's unlocked or compromised device
(it holds the chain starts for history); the website learning metadata (who posts when, how much, in which channel, membership);
a malicious website lying about membership to add a device it controls – the client distributes keys to the member list the website
returns. Mitigation: keys only go to accounts that have real device keys, the member list is visible in the app and key changes of known
contacts show safety-number warnings; a member-list signed by the space owner is planned. Within one sender session there is no forward
secrecy against a member's device compromise (Megolm property). Images are not yet supported in 🔒 channels.

## 🌐 Public channels – honesty

Public channels are community chat: transported over TLS, stored on the website and readable by moderation. The UI labels them
"🌐 Öffentlich – nicht Ende-zu-Ende-verschlüsselt" and explains that private chats stay encrypted. End-to-end encryption would be meaningless
there because anyone can join.

## Planned (phase 2, not built yet)

* Threads / forum channels, custom emoji, file uploads (and images in 🔒 channels), webhooks and bots (bridge to the node_discord bot),
  stage/events integration, server discovery, private invite-only channels outside spaces, owner-signed member lists for 🔒 channels,
  drag-and-drop ordering of channels/categories, per-role mention toggles.

## Operating notes

* `GN_LIVE_SECRET` must be set for the website and nexus-live (already used by the toy relay); optional `GN_LIVE_URL`
  (default `http://127.0.0.1:18093`). Without it, apps fall back to polling.
* Migration 23 is additive (new columns/tables only); run `ghostnode backup` before the update as usual.

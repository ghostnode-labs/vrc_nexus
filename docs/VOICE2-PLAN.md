# Voice 2.0 – Architektur & Etappenplan (Nexus als eigener Mumble-Client)

Stand: 29.11.2026 · Status: Plan; Etappe 1 (Protokoll-Kern) und Etappe 2 (Sprach-Transport) umgesetzt · Quelle der Entscheidungen: `docs/BACKLOG.md` → „9.2 / Voice 2.0“.

Festgelegt von der Besitzerin: Sprachräume = Kanäle auf dem eigenen Mumble-Server (`voice.<domain>`, Port 64738).
VRC Nexus spricht das offene Mumble-Protokoll **selbst** (eigene Umsetzung, kein Code aus Mumble-Clients/-Bibliotheken;
nur die öffentliche Protokoll-Doku und `Mumble.proto`/`MumbleUDP.proto` (BSD-3) zum Verstehen gelesen).
Anmeldung mit dem GhostNode-Konto, Rechte aus den Webseiten-Rollen. Transport verschlüsselt, **nicht Ende-zu-Ende**.

Markierung **„unsicher“** = nicht geprüft / muss auf dem echten Server oder in der offiziellen Spezifikation nachgesehen werden.

## 0. Entscheidungen der Besitzerin (29.11.2026)

Diese Punkte sind fest und gehen allen anderen Abschnitten vor:

1. **Server:** direkter Dienst (kein Pterodactyl) mit der **neuesten mumble-server-Version → Planung für 1.5.x**
   (Ice-Modul `MumbleServer`, Protobuf-UDP). Hinweis bleibt: genaue Version bei der Installation prüfen
   (`murmurd -version` / `apt-cache policy mumble-server`); 1.4-Server (Altformat UDP) unterstützt der Client trotzdem.
2. **Kontoverknüpfung gibt es:** GhostNode-Konto ↔ VRChat-ID sind verknüpft. Clubs und 18+ laufen über die VRChat-ID,
   Webseiten-Rollen über das GhostNode-Konto. Der Token-Aussteller kann beides auflösen.
3. **Gäste ohne GhostNode-Konto: gar kein Zugang** (auch keine Lobby). Gäste-Modus fällt weg; der Authenticator lehnt
   alles ohne gültiges Token ab (siehe 3 und 5).
4. **Panik je Person einstellbar:** Option A „Mikro stumm + 18+-Kanäle verlassen“ (**Standard**) oder Option B „Voice ganz
   trennen“. Panik tut **nie weniger** als A. Siehe 6.1.
5. **Kanäle automatisch:** je **Club** ein Kanal **und** je **Gruppe** (VRChat-Gruppe bzw. Webseiten-Gruppe/Rolle) ein Kanal,
   plus von Admins angelegte Kanäle.

Zusätzliche Wünsche:

* **Gruppen/Clubs sehen nur ihre eigenen Kanäle** (nicht nur „nicht betreten“) – über ACL (Traverse/Enter verweigert) und
  Ausblenden in Nexus. Was das Protokoll dabei kann und was nicht, steht in 5.1 (teils **unsicher**).
* **NSFW-Kanäle nur im NSFW-Modus** sichtbar/benutzbar (Verified 18+ **und** Freischaltung) und bei Panik **sofort weg**.
* **Admin-Bereich der Webseite:** Admins stellen alles selbst ein – Kanäle, welche Gruppen was sehen, Standardwerte
  (z. B. Panik-Standard für neue Nutzer), Server-Einstellungen (Willkommenstext, Bandbreite, max. Nutzer …). Siehe 2.2.
* „Verschiedene Sogar und alle Channels sichtbar“ – **Auslegung (zu bestätigen):** In der Admin-Ansicht gibt es
  verschiedene Sichten („Ansicht als Rolle X / als Club-Mitglied Y / als normales Mitglied“) bis hin zu „alle Kanäle
  sichtbar“ für Admins. Admins mit Recht `voice.admin` sehen in Nexus immer alle Kanäle (inkl. 18+, aber 18+ nur, wenn
  sie selbst im NSFW-Modus sind – die 18+-Regeln gelten auch für Admins).

---

- **Normale Mumble-Programme (Nachtrag 29.11.2026):** Nur du (Besitzerin) nutzt den normalen Mumble-Client; alle anderen nutzen Nexus. Folge: Dass der Server den ganzen Kanalbaum schickt, betrifft praktisch nur dich. Zusätzlich lässt der Authenticator fremde Clients (Release-/OS-Kennung ≠ Nexus) nur für Konten mit Besitzer-/Admin-Recht zu; alle anderen müssen sich über Nexus anmelden (Kennung ist fälschbar – Schutz vor Versehen, nicht vor Angriffen; die eigentliche Grenze bleiben Token + ACL).

- **Bestätigt (29.11.2026):** Admin-Sichten bis „alle Kanäle sichtbar“ – ja. „Je Gruppe“ = VRChat-Gruppen **und** Webseiten-Rollen (je mit eigenem Schalter). Authenticator-Skript unter **GPL-2.0-or-later** (wegen Ice).

## 1. Überblick

```
 ┌──────────────────────────── VRC Nexus (Electron 38, Windows) ─────────────────────────────┐
 │ Renderer (Chromium)                               │ Hauptprozess / Backend (Node 22)       │
 │  nexus-voice2.js  (Karten-UI, PTT, Pegel)         │  backend/mumble.js   Protobuf + TLS     │
 │  voice2-audio.js                                  │    • Steuerverbindung (TCP 64738, TLS)  │
 │   getUserMedia (Rausch-/Echo-Unterdr.)            │    • Zustandsautomat, Ping, Reconnect   │
 │   → AudioWorklet (VAD/PTT-Gate, 48 kHz, 20 ms)    │  backend/mumble-udp.js                  │
 │   → AudioEncoder (Opus)  ──── IPC frames ───────► │    • OCB2-AES128 (eigene Umsetzung)     │
 │   AudioDecoder je Sprecher ◄── IPC frames ─────── │    • UDP (dgram) + UDPTunnel-Fallback   │
 │   → GainNode je Person → Ausgabe                  │  backend/voice2.js   App-Aktionen v2_*  │
 └───────────────────────────────────────────────────┴───────────────┬───────────────────────┘
                     ① Bearer gno_… (OAuth, gibt es schon)            │ ③ TLS + UDP (OCB2)
                                   ▼                                   ▼
 ┌─────────────── Webseite (PHP, SQLite|MySQL) ──────────┐   ┌──── mumble-server (Debian/Ubuntu) ────┐
 │ api.php?r=voice/token  → kurzlebiges Sprach-Token ②   │   │ murmurd, ACL je Kanal (gn_* Gruppen)  │
 │ voice_channels / voice_tokens / voice_audit           │   │ Ice 127.0.0.1:6502 (icesecretwrite)   │
 │ Admin: Kanäle ↔ Clubs/Rollen                          │   └──────────────▲───────────────────────┘
 └───────────────────────────────▲───────────────────────┘                  │ ④ authenticate(name, pw)
                                 │ ⑤ Kanal-Abgleich (optional, HTTPS lokal) │
                       ┌─────────┴───────────────────────────────────────────┴─────┐
                       │ ghostnode-mumble-auth (Python 3 + python3-zeroc-ice, root-Skript) │
                       │ prüft Token (HMAC, Ablauf, einmalig) → user_id, Name, Gruppen   │
                       └───────────────────────────────────────────────────────────────┘
```

Warum Audio-Codec im Renderer, Netz im Backend: WebCodecs/WebAudio gibt es nur in Chromium (Renderer); UDP (`dgram`)
und TLS mit eigener Zertifikatsprüfung nur in Node (Backend). Über IPC laufen nur kleine Opus-Pakete (≈ 20–80 Byte / 20 ms).

## 2. Komponenten & Dateien

### 2.1 Desktop-App `apps/vrc-nexus`

| Datei | neu/ändern | Inhalt |
|---|---|---|
| `backend/mumble.js` | **neu (Etappe 1)** | eigener Protobuf-Encoder/-Decoder (Schema-Tabelle), TCP-Rahmen (Typ u16 + Länge u32), `MumbleClient` (TLS, Version/Authenticate, Ping, Zustand: Kanäle/Benutzer, Reconnect mit Backoff, Reject/Kick ohne Reconnect), Mumble-Varint (für UDP) |
| `backend/mumble-udp.js` | neu (Etappe 2) | OCB2-AES128 (nur `crypto` AES-128-ECB als Baustein), Nonce-/Replay-Fenster, CryptSetup-Resync, Sprachpaket alt (≤ 1.4) **und** Protobuf-UDP (≥ 1.5), UDP-Ping, automatischer Wechsel UDP ↔ UDPTunnel |
| `backend/voice2.js` | neu (Etappe 4) | App-Aktionen `v2_*` (Status, verbinden, Kanal wechseln, mute/deafen, Lautstärke je Person speichern, Einstellungen), Token-Abruf über `gnaccount`, Panik-Haken |
| `backend/gnaccount.js` | ändern | `ALLOWED` um `voice/token` (und `voice/channels`) erweitern |
| `backend/app.js` | ändern | `this.voice2` (nur PC, wie `voice`), Routing `act.startsWith('v2_')`, Panik → `voice2.onPanic()` |
| `backend/nsfw.js` | ändern (klein) | in `panic()` zusätzlich `app.voice2 && app.voice2.onPanic()` aufrufen (nur ergänzen, nichts abschwächen) |
| `main.js` / Preload | ändern | schneller IPC-Kanal für Audio-Frames (`MessagePort`, nicht der normale `post`-Weg) |
| `renderer/js/voice2-audio.js` | neu (Etappe 3) | Mikro → AudioWorklet (Pegel, Sprachaktivierung mit Hysterese, PTT-Gate) → `AudioEncoder` Opus (48 kHz, mono, 20 ms, ~40 kbit/s, DTX aus); Empfang: `AudioDecoder` je Sitzung, Jitterpuffer (60–120 ms), `GainNode` je Person, Deafen = Ausgabe-Gain 0 + nicht dekodieren |
| `renderer/js/nexus-voice2.js` | neu (Etappe 5) | Seite „🎙 Sprachräume“: Masonry-Karten (`sz-s|m|l|xl`), Kanalbaum, Personen mit Sprech-Anzeige, PTT/VAD, Lautstärke je Person, Hinweis „nicht Ende-zu-Ende“ |
| `renderer/css/…` | ändern | Karten-Stile; HIG-Regeln (≥ 12 px, Kontrast ≥ 4,5 : 1 in allen Themes, Ziele ≥ 28 px, Fokus sichtbar, reduzierte Bewegung) |
| `renderer/i18n/*.tsv` | ändern | neue Texte de/en/fr/ja, dann `node scripts/i18n-build.js` |
| `tests/mumble.test.js` | **neu (Etappe 1)** | Tests (Codec-Goldwerte, Rahmen, Client gegen Mock) |
| `tests/mumble-mock.js` | **neu (Etappe 1)** | Mock-Mumble-Server (TLS, selbstsigniertes Zertifikat, zur Testzeit erzeugt) |
| `tests/selfcert.js` | **neu (Etappe 1)** | erzeugt ein selbstsigniertes X.509 (ECDSA P-256) rein mit `crypto` + eigenem DER-Bauer – kein `openssl`-Programm nötig (Tests laufen auch auf `windows-latest`) |

Die bestehende 1:1-Anruf-Funktion (`backend/voice.js`, WebRTC, E2E-signalisiert) bleibt unverändert; sie ist und bleibt
die **Ende-zu-Ende**-Variante. Voice 2.0 ergänzt Gruppenräume.

### 2.2 Webseite `ghostenode` (nur Plan – dieses Repo ändert sie nicht)

Neues Modul `inc/modules/voice.php` (Migration `voice_migrate`, Eintrag in `DB_MODULES`/`DB_MODULE_FILES`, z. B.
`'voice' => ['file' => 'voice', 'prefix' => 'vo_', …]`). Tabellen in der SQLite-Schreibweise der vorhandenen Migrationen
(die `Db`-Klasse übersetzt `AUTOINCREMENT`/`INSERT OR REPLACE` für MySQL – auf beiden Datenbanken testen):

```sql
CREATE TABLE IF NOT EXISTS voice_channels (      -- Zuordnung Mumble-Kanal ↔ Webseite
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mumble_id INTEGER NOT NULL DEFAULT -1,         -- Kanal-ID am Server (-1 = noch nicht angelegt)
  name TEXT NOT NULL,                            -- Anzeigename (18+-Kanäle am Server neutral benannt, s. 5.1)
  kind TEXT NOT NULL DEFAULT 'public',           -- public | club | vrcgroup | role | adult | manual
  ref TEXT NOT NULL DEFAULT '',                  -- club slug, grp_… bzw. Rollen-Name
  auto INTEGER NOT NULL DEFAULT 0,               -- 1 = automatisch je Club/Gruppe angelegt
  see TEXT NOT NULL DEFAULT '',                  -- JSON: Gruppen (gn_…), die den Kanal sehen/betreten
  speak TEXT NOT NULL DEFAULT '',                -- JSON: Gruppen, die sprechen dürfen (leer = wie see)
  moderate TEXT NOT NULL DEFAULT '',             -- JSON: Gruppen mit Mute/Move/Kick
  adult INTEGER NOT NULL DEFAULT 0,              -- 1 = nur gn_v18 (zusätzlich zu see)
  position INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS voice_settings (      -- Admin-Einstellungen (Schlüssel/Wert)
  k TEXT PRIMARY KEY, v TEXT NOT NULL DEFAULT '');  -- panic_default, auto_club, auto_group, welcome, bandwidth, max_users …
CREATE TABLE IF NOT EXISTS voice_tokens (        -- nur Hash + Ablauf, für Einmal-Nutzung & Widerruf
  jti TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS voice_tokens_exp ON voice_tokens (expires);
CREATE TABLE IF NOT EXISTS voice_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id INTEGER NOT NULL DEFAULT 0,
  action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
```

Endpunkte (über das vorhandene `api.php` mit Bearer `gno_…`):

* `POST api.php?r=voice/token` → `{ host, port, username, password: "gnv1.<payload>.<mac>", expires }`.
  Payload (JSON, base64url): `uid`, `name`, `groups[]`, `exp` (jetzt + 120 s), `jti` (16 Byte zufällig), `aud` = VOICE_HOST.
  MAC = HMAC-SHA256 mit `VOICE_AUTH_SECRET` (nur in `/etc/ghostnode/secrets.env`, nie im Repo). Rate-Limit (z. B. 10/min).
  Nur mit gültigem GhostNode-Konto; gesperrte Konten bekommen keins.
* `GET api.php?r=voice/channels` → Kanäle mit Art/Recht für die Oberfläche (nur Anzeige; durchgesetzt wird am Server per ACL).
* `GET api.php?r=voice/channels` liefert nur die Kanäle, die die Person **sehen** darf (Filter wie die ACL; 18+ nur mit
  `gn_v18`). Für `voice.admin` zusätzlich `?view=all|role:<name>|club:<slug>|member` (Admin-Sichten, s. Abschnitt 0).
* Admin-Karte `inc/admin/voice_card.php` (Recht `voice.admin`, neu): Kanäle anlegen/umbenennen/sortieren/löschen,
  je Kanal „sehen/sprechen/moderieren“ als Gruppen-Auswahl, Schalter „automatisch je Club“ / „je Gruppe“,
  Panik-Standard für neue Nutzer, Server-Einstellungen (Willkommenstext, Bandbreite, max. Nutzer – über Ice `setConf`,
  **unsicher**, welche Schlüssel 1.5 live übernimmt), Admin-Sichten, Audit. Alles wird in `voice_settings`/`voice_channels`
  gespeichert und vom Authenticator-Dienst auf den Server übertragen (Abgleich, s. 2.3 Punkt 10).
* Automatische Kanäle: beim Anlegen/Löschen eines Clubs bzw. einer Gruppe Eintrag in `voice_channels` (`auto=1`);
  Löschen eines Clubs → Kanal wird **archiviert** (nicht sofort gelöscht, Admin entscheidet).
* `cron.php`: abgelaufene `voice_tokens` löschen.

Kontoverknüpfung: GhostNode-Konto ↔ VRChat-ID **ist vorhanden** (Besitzerin, Abschnitt 0). Der Aussteller ermittelt
Webseiten-Rollen über das Konto, Clubs/VRChat-Gruppen/18+ über die verknüpfte VRChat-ID.
**unsicher:** woher die Mitgliedschaft in **VRChat-Gruppen** kommt (VRChat-API über `vrc_call` beim Ausstellen ist zu langsam/
rate-limitiert → zwischengespeicherte Liste, z. B. stündlich, oder Meldung durch die App) – in Etappe 6 klären.

### 2.3 Root-Skript `server/ghostnode-root.sh` (nur Plan)

Heute (`setup_voice`, Zeilen ≈ 1562–1592; `write_credentials` ≈ 2233–2243):

1. **SuperUser-Passwort steht im Klartext** in `/root/ghostnode-zugaenge.txt` (`echo "Mumble: … SuperUser-Passwort $MUMBLE_SUPW …"`,
   ebenso das Serverpasswort). → Ändern: Werte nur in `/etc/ghostnode/secrets.env` (gibt es schon, `chmod 600`, root) bzw.
   eigene Datei `/etc/ghostnode/mumble.env` (600, root:root); in der Zugänge-Datei und in allen `ok`/`echo`-Ausgaben nur der **Pfad**.
2. **`-supw "$MUMBLE_SUPW"` auf der Kommandozeile** → für jeden Prozess über `ps`/`/proc/*/cmdline` sichtbar. → Ändern:
   `printf '%s' "$MUMBLE_SUPW" | runuser -u mumble-server -- "$bin" -ini "$ini" -readsupw` (murmurd kennt `-readsupw`; **unsicher**
   für jede Paketversion → auf dem Server mit `murmurd -help` prüfen, sonst Ice `setSuperuserPassword`).
3. Ausgaben in Cron-/Update-Protokolle: Maskierung (`mask=…supw…`, Zeile ≈ 936) gibt es; zusätzlich keine Passwörter mehr
   in `ok`/`warn`-Texten (die `warn`-Zeile beim Fehlschlag nennt heute nur `<Passwort>` – gut, so lassen).
4. Neu: `ice="tcp -h 127.0.0.1 -p 6502"`, `icesecretwrite=<zufällig 48>` (und `icesecretread` gleich) per `setini`, Secret in
   `secrets.env` (`MUMBLE_ICE_SECRET`); Port 6502 **nicht** in ufw öffnen.
5. Neu: `VOICE_AUTH_SECRET` (rand 48) in `secrets.env`; für die Webseite als Umgebungsvariable/`data/keys/voice.json` (wie TURN).
6. Neu: Dienst `ghostnode-mumble-auth.service` (User `mumble-auth`, `ProtectSystem=strict`, `NoNewPrivileges`, wie die anderen
   Dienste im Skript), Paket `python3-zeroc-ice` (**unsicher**, ob in jeder Ziel-Distribution vorhanden – Debian 12 ja,
   Ubuntu 24.04/Debian 13 prüfen; Alternative: Authenticator in PHP/Node mit einem Ice-Client ist nicht praktikabel).
7. `serverpassword` bei aktivem Authenticator **leer** lassen (sonst brauchen Nutzer beides); Abschottung über ACL (unten).
8. `ghostnode check`: zusätzlich „Authenticator verbunden“ (Ice `getAuthenticator`/Log) prüfen.
9. Pterodactyl-Modus (Egg): Ice ist im Container nicht erreichbar → Voice 2.0-Anmeldung dort **nicht unterstützt**
   (laut Besitzerin läuft der direkte Dienst – betrifft uns nicht).
10. Abgleich Webseite → Server: der Authenticator-Dienst holt alle 60 s (und auf Anstoß) `api.php?r=voice/sync`
    (Server-zu-Server, HMAC mit `VOICE_AUTH_SECRET`, nur von 127.0.0.1 bzw. dem eigenen Host) und legt Kanäle per Ice
    `addChannel`/`setChannelState`/`setACL` an bzw. passt sie an; Server-Einstellungen per `setConf`.
11. „Keine Gäste“ auch bei ausgefallenem Authenticator: zusätzlich ein **zufälliges, niemandem bekanntes `serverpassword`**
    setzen. **unsicher:** ob murmur 1.5 das Serverpasswort bei vom Authenticator angenommenen Nutzern überspringt (dann
    funktioniert das; sonst weglassen und nur auf ACL + `ghostnode check`-Alarm setzen) – in Etappe 7 auf einem Testserver prüfen.

## 3. Anmeldung: Optionen & Empfehlung

| Option | Was der Server kann | Bewertung |
|---|---|---|
| **A. Ice-Authenticator** (murmur ruft `authenticate(name, pw, certs, hash, strong)` bei uns auf) | in mumble-server 1.3, 1.4 und 1.5 eingebaut (Debian/Ubuntu-Pakete mit Ice gebaut). In 1.5 heißt das Slice-Modul `MumbleServer` statt `Murmur` (**unsicher** – beide unterstützen). Rückgabe: `user_id`, neuer Name, **Gruppen** (temporär, in ACLs nutzbar) | ✅ einzige Variante, die Konto **und** Rollen zum Server bringt |
| B. „Passwort = Token“ ohne Authenticator | murmur kennt nur ein globales `serverpassword` oder Passwörter registrierter Benutzer | ❌ allein nicht machbar – kann nicht pro Person ein kurzlebiges Token prüfen |
| C. Client-Zertifikate | murmur erkennt registrierte Benutzer am Zertifikats-Hash, prüft aber keine eigene CA; Registrieren/Rollen bräuchten wieder Ice oder SuperUser; Widerruf & Zertifikatsverwaltung in der App aufwendig | ❌ mehr Aufwand, keine Rollen |
| gRPC | war in 1.3 nur experimentell (in Debian nicht gebaut), in 1.4 entfernt | ❌ |

**Empfehlung: A + B kombiniert** – Ice-Authenticator, der als „Passwort“ ein kurzlebiges, signiertes Einmal-Token der Webseite
bekommt. Das Token wird **offline** geprüft (HMAC, `exp`, `aud`, `jti` einmalig im Speicher bis Ablauf) → Webseite muss beim
Verbinden nicht erreichbar sein, und das Token taugt nach 120 s / nach Benutzung nichts mehr (Mitschnitt im Log nutzlos).
Rollen stecken im Token (beim Ausstellen frisch berechnet). Nachteil: Rollenänderung wirkt erst beim nächsten Verbinden →
Admin-Sperre kickt zusätzlich über Ice (`kickUser`) – Etappe 7.

Rückgaben des Authenticators: gültig → `(1_000_000 + gn_user_id, Anzeigename, groups)` (fester Versatz, damit keine
Kollision mit SuperUser = 0 oder murmur-eigenen Registrierungen); Token kaputt/abgelaufen → `-1` (abgelehnt, Reject
`WrongUserPW`); kein Token-Format → ebenfalls `-1` (**keine Gäste**, Entscheidung 3). Ausnahme nur für den Namen
`SuperUser` → `-2` (murmur prüft das SuperUser-Passwort selbst; für Notfall-Verwaltung).
Andere Callbacks (`nameToId`, `idToName`, `getInfo`, `registerUser` …) → „weiß nicht“ (`-2`/leer), Registrieren abgelehnt.

### 3.1 Ablauf (Sequenz)

```
App(Backend)            Webseite                 mumble-server            Authenticator
   │ POST voice/token ────►│ prüft gno_-Token,      │                         │
   │  (Bearer gno_…)       │ Konto aktiv, Rollen     │                         │
   │◄── {host,port,user,   │ jti speichern          │                         │
   │     pw=gnv1…,exp} ────│                        │                         │
   │ TLS-Handshake (Zertifikat geprüft: Let's Encrypt / Hostname) ──►│        │
   │ Version ─────────────────────────────────────────►│                     │
   │ Authenticate{username, password=gnv1…, opus:true} ►│ authenticate() ────►│ HMAC/exp/aud/jti
   │                                                   │◄── id, name, groups ─│
   │◄─ Version, CryptSetup{key,cn,sn}, CodecVersion, ChannelState×n, UserState×n, ServerSync{session}, ServerConfig
   │ UDP-Ping (OCB2) ───────────────────────────────────►│ (antwortet → UDP aktiv, sonst UDPTunnel über TLS)
   │ Ping (TCP, alle 15 s) ◄──────────────────────────►│  (Timeout 30 s → neu verbinden mit NEUEM Token)
```

Fehlerfälle: `Reject` (falsches Token, Version, Server voll) → **kein** automatischer Neuversuch, klare Meldung;
eigener `UserRemove` (Kick/Bann) → kein Neuversuch; Netzfehler/Timeout → Neuversuch mit Backoff 1 s … 30 s (+ Zufall),
jedes Mal frisches Token (`getCredentials()`).

## 4. Protokoll – benötigte Nachrichten

TCP-Rahmen: `u16 Typ (BE) · u32 Länge (BE) · Protobuf`. Obergrenze in der App: 2 MiB je Rahmen (sonst Verbindung trennen).

| Typ | Nachricht | Richtung | Etappe | Verwendet für |
|---|---|---|---|---|
| 0 | Version | ⇄ | 1 | `version_v1` (u32 major<<16·minor<<8·patch) + `version_v2` (u64 major<<48·minor<<32·patch<<16), release, os |
| 1 | UDPTunnel | ⇄ | 1 (roh) / 2 | Sprachpakete über TLS, wenn UDP gesperrt |
| 2 | Authenticate | → | 1 | username, password (Token), tokens, opus=true, client_type=0 |
| 3 | Ping | ⇄ | 1 | Keepalive, Statistik (good/late/lost/resync, udp/tcp-Pakete, Pings) |
| 4 | Reject | ← | 1 | Grund (WrongUserPW, ServerFull, …) |
| 5 | ServerSync | ← | 1 | eigene Session, max_bandwidth, Willkommenstext, Rechte |
| 6 | ChannelRemove | ← | 1 | Kanal weg |
| 7 | ChannelState | ⇄ | 1 | Kanalbaum (id, parent, name, links, description, position, max_users, is_enter_restricted, can_enter) |
| 8 | UserRemove | ← | 1 | Person weg (Kick/Bann mit Grund) |
| 9 | UserState | ⇄ | 1 | Personen; selbst: channel_id (Wechsel), self_mute, self_deaf |
| 11 | TextMessage | ⇄ | 1 | Kanal-Chat (HTML vom Server → in der UI immer als Text/escaped anzeigen) |
| 12 | PermissionDenied | ← | 1 | z. B. „darf Kanal nicht betreten“ |
| 15 | CryptSetup | ⇄ | 1 (speichern) / 2 | key, client_nonce, server_nonce; Resync anfordern |
| 20 | PermissionQuery | ⇄ | 5 | Rechte je Kanal für die UI (Sprechen/Betreten) |
| 21 | CodecVersion | ← | 1 | opus=true prüfen (ohne Opus: Hinweis, kein Senden) |
| 24 | ServerConfig | ← | 1 | max_bandwidth, message_length, allow_html, max_users |
| 25 | SuggestConfig | ← | 1 | PTT-Empfehlung des Servers anzeigen |
| 19 | VoiceTarget | → | später | Flüstern an Personen/Kanäle (optional) |

Übrige Typen (BanList, ACL, QueryUsers, ContextAction*, UserList, UserStats, RequestBlob, PluginDataTransmission) werden
ignoriert (unbekannte Felder/Typen werden übersprungen, nie ein Absturz).

**UDP** (Etappe 2): bis 1.4 altes Binärformat (Kopf-Byte `Typ<<5 | Ziel`, Typ 4 = Opus, 1 = Ping; Mumble-eigene Varints;
Opus-Länge mit Terminator-Bit 0x2000); ab 1.5 Protobuf-UDP (`MumbleUDP.proto`: Kopf-Byte 0 = Audio, 1 = Ping). Auswahl nach
Server-Version (`version_v2 ≥ 1.5.0` **und** eigene angekündigte Version ≥ 1.5). Verschlüsselung OCB2-AES128 mit 4-Byte-Kopf
(Nonce-Byte + 3 Byte Tag), Replay-/Verlust-Fenster, `CryptSetup` ohne Felder = Resync anfordern.

**Feldnummern:** in `backend/mumble.js` aus meinem Verständnis der öffentlichen `Mumble.proto` eingetragen – **unsicher** im
Detail; vor Etappe 2 einmal Feld für Feld gegen die offizielle `Mumble.proto` (BSD-3, Lesen erlaubt) abgleichen
(Opus-Prüfaufgabe in Etappe 2). Die Tests prüfen das Wire-Format gegen von Hand gebaute Bytes, nicht gegen eine fremde Bibliothek.

### 4.1 Abhängigkeiten – Empfehlung: **keine neue Bibliothek**

* Protobuf: eigener Mini-Codec (≈ 150 Zeilen, Schema-Tabelle für ~20 Nachrichten, Varint/zigzag-frei, fixed32-Float, Bytes,
  wiederholte Felder gepackt+ungepackt lesen, unbekannte Felder überspringen). Gründe: `protobufjs` (BSD-3, kompatibel) bringt
  Laufzeit-Codegen (`new Function`, CSP-/Prüfaufwand) und Abhängigkeiten mit; `google-protobuf` (BSD-3) braucht `protoc`-Codegen
  im Build. Für 20 kleine Nachrichten ist eigener Code kleiner, ohne Lieferkette und voll testbar.
* TLS/UDP/AES: Node `tls`, `dgram`, `crypto` (AES-128-ECB als Baustein für OCB2 – OCB2 gibt es in OpenSSL nicht).
* Opus: Chromium WebCodecs (`AudioEncoder`/`AudioDecoder`, `codec: 'opus'`) – in Electron 38 vorhanden (**unsicher**:
  Opus-*Encoder* ist in Chromium-Builds normalerweise dabei; in Etappe 3 als Erstes `AudioEncoder.isConfigSupported` prüfen;
  Ausweg: `@evan/opus`/`opusscript` (MIT/BSD) nur nach Lizenzprüfung und mit fester Version).
* Rauschunterdrückung: zuerst die eingebaute von Chromium (`noiseSuppression`, `echoCancellation`, `autoGainControl`);
  optional später RNNoise als WASM (BSD-3) – eigene Einbindung, Version fest.

## 5. Rechte: Webseiten-Rollen → Mumble-ACL

Der Authenticator vergibt **Gruppen**, die nur er setzen kann (Präfix `gn_`):

| Gruppe | Wer | ACL-Wirkung |
|---|---|---|
| `gn_user` | jedes gültige GhostNode-Konto | Root: Enter/Speak/Text erlauben (Standard-Kanäle) |
| `gn_admin`, `gn_mod` | Webseiten-Rolle Administrator / Recht `voice.moderate` (neu) | Move/MuteDeafen/Kick in allen Kanälen, Kanäle anlegen nur `gn_admin` |
| `gn_role_<name>` | je Webseiten-Rolle (Name normalisiert `[a-z0-9_]`) | Rollen-Kanäle (`kind=role`) |
| `gn_club_<slug>` / `gn_club_<slug>_mod` | Club-Mitglied / Club owner+mod | Club-Kanal betreten+sprechen / dort moderieren |
| `gn_v18` | Verified 18+ **und** NSFW-Freigabe des Nexus-Kontos | 18+-Kanäle (`kind=adult`); ohne → Enter verweigert |

ACL-Grundsatz **fail-closed**: Root-Kanal `@all` = deny Enter/Traverse/Speak/TextMessage/MakeChannel/MakeTempChannel;
`gn_user` = allow Traverse auf Root (sonst kommt niemand in Unterkanäle) und Enter/Speak nur im allgemeinen Kanal
„GhostNode“. Jeder weitere Kanal: `@all` deny Enter+Traverse, die `see`-Gruppen allow Traverse+Enter, die `speak`-Gruppen
allow Speak/Whisper/TextMessage, die `moderate`-Gruppen allow Move/MuteDeafen/Kick; 18+-Kanäle zusätzlich: wer nicht in
`gn_v18` ist, deny Enter+Traverse+Speak (Deny auf `!gn_v18` – murmur kennt invertierte Gruppen `~`/`!`; **unsicher** in der
genauen Schreibweise → beim ACL-Bau gegen die Server-Doku prüfen). Weil die `gn_*`-Gruppen nur vom Authenticator kommen,
kommt bei ausgefallenem Authenticator niemand hinein. ACLs legt der Abgleich (2.3 Punkt 10) per Ice `setACL` an.

### 5.1 Nur eigene Kanäle sehen

* **Server (murmur):** Soweit ich weiß, schickt murmur **allen** angemeldeten Personen den **ganzen Kanalbaum** (Name,
  Beschreibung) – Traverse/Enter verhindern nur das Betreten (seit 1.4 mit `is_enter_restricted`/`can_enter` als Hinweis
  für die Oberfläche). Ein echtes Verstecken von Kanälen gibt es im Protokoll **nicht** – **unsicher**, in Etappe 7 auf
  dem 1.5-Testserver bestätigen.
* **Daher dreifach:**
  1. **Durchsetzung** über ACL (oben) – fremde Kanäle kann niemand betreten, hören oder beschreiben.
  2. **Ausblenden in Nexus:** Die Kanalliste zeigt nur Kanäle aus `voice/channels` (Webseite filtert nach Rechten) bzw. mit
     `can_enter = true`; Personen in fremden Kanälen werden nicht gezeigt. 18+-Kanäle nur im NSFW-Modus; bei Panik
     sofort aus der Liste.
  3. **Neutrale Namen am Server** für Kanäle, deren Name selbst privat ist: 18+-Kanäle heißen am Server z. B. `R-7`
     (Anzeigename nur in Nexus aus `voice/channels`), Beschreibung leer. Club-/Gruppen-Kanäle mit normalem Namen
     (wer ein anderes Mumble-Programm mit eigenem Token benutzt, sähe sonst nur die Namen – betreten kann er sie nicht).
* Admin-Sicht „alle Kanäle“ zeigt in Nexus alle Einträge (Abschnitt 0, zu bestätigen).

## 6. Sicherheit & ehrliche Anzeige

* **Nicht Ende-zu-Ende.** Karte „Sprachräume“ zeigt dauerhaft: „🔒 Verbindung verschlüsselt (TLS + OCB-AES). Nicht
  Ende-zu-Ende: Der GhostNode-Server könnte mithören. Für private Gespräche: 📞 1:1-Anruf (Ende-zu-Ende).“
* TLS: `rejectUnauthorized: true`, Hostname-Prüfung; eigene Server mit selbstsigniertem Zertifikat nur per bewusst bestätigtem
  Fingerabdruck (SHA-256, angeheftet, Warnung bei Änderung) – nie still akzeptieren. Mindestens TLS 1.2.
* OCB2 hat bekannte theoretische Schwächen (Inoue/Minematsu 2018); Mumble begegnet dem mit einer Prüfung beim Verschlüsseln
  (Klartext-Block-Muster). Unsere Umsetzung muss diese Gegenmaßnahme ebenso enthalten (**unsicher** im Detail → Etappe 2,
  Opus-Prüfung). TLS-Kanal ist davon nicht betroffen.
* Token: 120 s, einmalig, an `aud` (Host) gebunden, nie gespeichert oder geloggt (`MumbleClient` gibt `password` in keinem
  Status/Log/Fehler aus; Tests prüfen das). Das gno_-Token bleibt wie heute verschlüsselt gespeichert.
* Eingaben vom Server sind nicht vertrauenswürdig: Namen/Kanalnamen/Willkommenstext/Text-Nachrichten immer escapen (kein
  `innerHTML` mit Server-HTML), Längen begrenzen, Rahmen > 2 MiB trennen, Zahl der Kanäle/Personen begrenzen (z. B. 5000).
* Mikrofon: sendet nur bei PTT gedrückt bzw. Sprachaktivierung; Anzeige „🎙 sendet“ immer sichtbar; Standard = PTT.
* Lautstärke je Person, Stummschalten lokal je Person (wird nur lokal gespeichert, Schlüssel = Mumble-`user_id`, nicht Session).
* Datenschutz: keine Aufnahme, kein Speichern von Audio; Kanal-Chat nur im Speicher.

### 6.1 Panik / Safeword / Stop (nicht abschwächen, nur ergänzen)

Festgelegt (Entscheidung 4), je Person einstellbar (`voice2.panic_mode`, Standard von der Webseite `panic_default`):
* **A „stumm + 18+ verlassen“ (Standard, Mindestwirkung):** sofort Sender aus + `self_mute`, ein 18+-Kanal wird verlassen
  (Wechsel in den allgemeinen Kanal „GhostNode“, geht das nicht: trennen), 18+-Kanäle verschwinden aus der Liste und bleiben
  gesperrt, bis die Panik aufgehoben ist. Normale Kanäle bleiben verbunden, aber stumm.
* **B „Voice ganz trennen“:** wie A, danach Verbindung schließen (kein automatisches Neuverbinden bis zum nächsten Klick).
* Panik macht **nie weniger als A**: Der Code führt A immer zuerst aus (Sender aus wirkt lokal sofort, auch ohne
  Server-Antwort), B nur zusätzlich. Ein kaputter/unbekannter Einstellungswert gilt als A. Auslöser: App, Uhr, Stream Deck,
  LAN-Partner, Fernsteuerung (alle laufen schon über `nsfw.panic()`).
* Verlässt jemand den NSFW-Modus (Freischaltung aus / 18+ abgelaufen), gilt für 18+-Kanäle dasselbe wie bei A.
* **Stop** (Spielzeug stoppen): keine Wirkung auf Voice.
* **Safeword**: wie Panik (wenn das Safeword die Panik auslöst, folgt Voice automatisch).
* Zusätzlich eigene Taste „Voice-Notaus“ (Mikro aus + Deafen) – optional.

## 7. Teststrategie (nur Mocks)

* `tests/selfcert.js`: zur Testzeit erzeugtes Schlüsselpaar + selbstsigniertes Zertifikat (`CN=localhost`, SAN `localhost`,
  `127.0.0.1`), 1 Tag gültig – nichts davon liegt im Repo.
* `tests/mumble-mock.js`: TLS-Server auf `127.0.0.1:0`, spricht Rahmen + Protobuf, Skript-Steuerung pro Test (Willkommen,
  Kanäle, Benutzer, Reject, Kick, „Ping nicht beantworten“, Verbindung abreißen, übergroßer Rahmen).
* Codec-Tests gegen **von Hand gebaute Bytes** (Goldwerte), Rundlauf, unbekannte Felder, gepackte wiederholte Felder,
  negative int32, u64 > 2^32, Abschneiden/Fehler bei kaputten Daten.
* Client-Tests: Handshake → `ready`; Zustand (Kanäle/Benutzer/Entfernen); Kanalwechsel/Mute senden `UserState`; Ping-Timeout →
  Reconnect mit neuem Passwort; Reject → kein Reconnect; Kick → kein Reconnect; Zertifikat falsch → Fehler; Passwort nie in
  `status()`/Fehlermeldungen.
* Etappe 2: OCB2-Testvektoren (aus der öffentlichen OCB2-Spezifikation; **unsicher**, ob dort AES-128-Vektoren mit 4-Byte-Tag
  stehen → zusätzlich Rundlauf + Manipulations-Tests), UDP-Mock (`dgram`), Tunnel-Fallback.
* Etappe 3: Audio-Logik ohne Gerät: VAD/PTT-Gate als reine Funktion getestet; WebCodecs nur im UI-Test (`tests/ui`, Electron).
* Website-Teil: `tools/tests/voice_test.php` auf SQLite **und** MySQL; Authenticator: Python-Unittest mit gefälschtem Ice-Aufruf.

## 8. Etappen (je eine Hilfs-Agentin; Lead prüft, merged, testet, pusht)

| # | Inhalt | Modell | Abnahme |
|---|---|---|---|
| **1** | Protokoll-Kern: Protobuf-Codec, TCP-Rahmen, `MumbleClient` (TLS, Version/Authenticate, Ping, Zustand, Reconnect/Backoff, Reject/Kick), Mock-Server + selbstsigniertes Test-Zertifikat, Tests in `npm test` | Sonnet (Spezifikation klar, Tests messbar) – hier von Opus erledigt | `npm test` grün inkl. neuer Mumble-Tests; keine echten Verbindungen; kein Passwort in Status/Fehlern |
| **2** | Sprach-Transport: OCB2-AES128 inkl. Gegenmaßnahme, Replay-Fenster, Resync; UDP-Ping, Audio-Paket alt + Protobuf-UDP, UDPTunnel-Fallback; Feldnummern gegen offizielle `.proto` abgleichen | **Opus** (Kryptografie, keine externe Prüfung) | Testvektoren + Manipulation abgelehnt + Rundlauf über Mock-UDP und Tunnel; Abgleich-Liste der Felder im Bericht |
| **3** | Audio im Renderer: Aufnahme, AudioWorklet (Pegel, VAD mit Hysterese, PTT-Gate), Opus-Encoder/-Decoder (WebCodecs), Jitterpuffer, Gain je Person, Deafen; MessagePort-IPC | Sonnet | Reine Funktionen getestet; UI-Test in Electron: Ton-Rundlauf über Mock (Sinus rein → dekodiert raus, Pegel > 0) |
| **4** | `backend/voice2.js` + App-Einbindung: Aktionen `v2_*`, Token über `gnaccount` (`voice/token`), Einstellungen (Server, PTT-Taste, VAD-Schwelle, Lautstärken), Panik-Haken laut 6.1 (Einstellung A/B, Mindestwirkung A), 18+-Kanäle nur im NSFW-Modus | **Opus** (berührt Panik/Sicherheit) | Tests mit gemockter Webseite + Mock-Mumble: Token je Verbindung neu; Panik A → Mikro aus + 18+-Kanal verlassen + ausgeblendet; B → zusätzlich getrennt; ungültiger Wert → A |
| **5** | UI „🎙 Sprachräume“: Masonry-Karten (Kanäle `sz-m`, Personen `sz-m`, Steuerung `sz-s`, Hinweis `sz-s`; schmal 2 / Handy 1 Spalte), zwischen den Sidebars, volle Breite; nur eigene Kanäle (5.1), PTT/VAD, Sprech-Anzeige, Lautstärke je Person; i18n de/en/fr/ja | Sonnet (+ Opus-Designdurchgang) | `tests/ui/layout-sweep.js` + `layout-sizes.js` ohne Lücken/Überlappung; Kontrast ≥ 4,5 : 1 in allen Themes inkl. „Warm“; Ziele ≥ 28 px; Tastatur bedienbar |
| **6** | Webseite: Modul `voice.php`, Tabellen, `api.php?r=voice/token|channels|sync`, automatische Kanäle je Club/Gruppe, Admin-Karte (alles einstellbar, Admin-Sichten), Cron-Aufräumen | **Opus** (Auth, Cross-Repo) | `tools/tests/voice_test.php` grün auf SQLite und MySQL; Token-Format = Spezifikation; Rate-Limit |
| **7** | Server: Authenticator-Dienst (Python + Ice, Modul `MumbleServer`), Abgleich Kanäle/ACL/Einstellungen, Root-Skript-Änderungen (2.3), keine Gäste, Kick bei Sperre; Sichtbarkeit (5.1) auf Testserver prüfen | **Opus** (Sicherheit, System) | Unittest des Authenticators; Skript-Trockenlauf in Container; `grep` zeigt kein Passwort mehr in Ausgaben/Zugänge-Datei; `ps` zeigt kein `-supw` |
| **8** | Ende-zu-Ende-Abnahme auf dem echten Server **durch die Besitzerin** (kein Test mit echten Konten durch Agenten) + Doku/Changelog | Lead | Checkliste: verbinden, Kanal wechseln, PTT, VAD, Lautstärke, Kick, Panik |
| 9 | Android (gleiche `mumble.js`/`mumble-udp.js`; Audio über WebView-WebCodecs – **unsicher** je Android-WebView-Version, sonst nativ MediaCodec) | Opus | später |
| 10 | Uhr: PTT-Knopf (gedrückt halten) über `backend/watch.js` → `v2_ptt down/up`, Sprech-Anzeige, Panik wie 6.1 | Sonnet | später |

Feste Regeln für alle Etappen: nur eigene Worktree, kein Push, keine Versionsnummern, keine öffentlichen Changelogs,
keine echten Konten/Server in Tests, keine Geheimnisse; bei Zweifel „unsicher“ melden.

## 9. Offene Fragen an die Besitzerin

Fragen 1–5 der ersten Fassung sind beantwortet (Abschnitt 0). Offen:

1. Auslegung „Verschiedene Sogar und alle Channels sichtbar“ = Admin-Sichten bis „alle Kanäle sichtbar“ – richtig?
2. Lizenz des Authenticator-Skripts: python3-zeroc-ice ist GPL-2.0 (**unsicher**, ob „only“) – Skript als eigenständiges
   Programm unter GPL-2.0-or-later im Webseiten-Repo ablegen?
3. „Gruppe“ in Entscheidung 5: VRChat-Gruppen (`grp_…`) **und** Webseiten-Rollen, oder nur eines davon? (Plan: beides,
   je Art ein Schalter im Admin-Bereich.)

## 10. Abgleich der Feldnummern (Etappe 2, 29.11.2026)

Gegen die öffentliche `src/Mumble.proto` und `src/MumbleUDP.proto` (Mumble master, BSD-3) **gelesen** und verglichen –
kein Code übernommen. Ergebnis: alle in `backend/mumble.js` eingetragenen Feldnummern und Typen stimmen. Ergänzt:
`Reject.type` 9 = `NoNewConnections`, `ServerConfig.recording_allowed` (7), `UserRemove.ban_certificate` (5) / `ban_ip` (6).
Nicht übernommen (nicht gebraucht): `UserState` 20–23 (temporäre Tokens, Channel-Listener).
`MumbleUDP.Audio`: `target` 1 / `context` 2 (oneof), `sender_session` 3, `frame_number` 4 (u64), `opus_data` 5,
`positional_data` 6 (float, wiederholt), `volume_adjustment` 7, `is_terminator` 16. `MumbleUDP.Ping`: `timestamp` 1,
`request_extended_information` 2, `server_version_v2` 3, `user_count` 4, `max_user_count` 5, `max_bandwidth_per_user` 6.
**unsicher:** das Typ-Byte vor Protobuf-UDP-Paketen (0 = Audio, 1 = Ping) steht nicht in der Doku `voice_data.md` (die
beschreibt nur das Altformat) – aus meinem Protokollverständnis; der Client erkennt beide Formate am ersten Byte und wird
in Etappe 8 am echten Server bestätigt. OCB2 nach der veröffentlichten OCB2-Beschreibung (Rogaway) umgesetzt und mit den
öffentlichen OCB2-AES128-Testvektoren (Schlüssel = Nonce = 00…0f; leer und 40 Byte) geprüft.

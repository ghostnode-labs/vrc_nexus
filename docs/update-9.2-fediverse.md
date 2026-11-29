# 9.2 – Fediverse / ActivityPub: föderierte Profile und Beiträge (Design)

Status: **bereit für einen Website-Agenten** (Repo `ghostenode`). Die App-Seite (VRC Nexus) folgt erst, wenn die Website-Endpunkte stehen (Abschnitt 9).
Aus `docs/BACKLOG.md` 9.2 „Öffnung & Föderation“. Server-seitiges ActivityPub gehört komplett auf die Website – in der App wird **nichts** davon umgesetzt.

## 1. Ziel und Abgrenzung

- Wer will, bekommt eine Fediverse-Adresse `@<adresse>@<domain>` (z. B. `@luna@ghostnode.example`). Leute auf Mastodon, Misskey, Pixelfed usw. können dieser Person **folgen** und sehen ihre **öffentlichen Beiträge**.
- Version 1 ist **nur ausgehend** (wir veröffentlichen, andere folgen). Fremde Beiträge werden nicht in GhostNode angezeigt, Antworten aus dem Fediverse werden nicht übernommen (nur gezählt bzw. verworfen). Das hält Moderation und Missbrauchsfläche klein.
- Die bestehende **GhostNode-Föderation 8.1** (`fed.php`, `inc/modules/federation.php`, Ed25519, TOFU zwischen GhostNode-Servern) bleibt unverändert und unabhängig. ActivityPub ist eine zusätzliche, eigene Schicht.
- Eigene Umsetzung (kein Code aus anderen Projekten übernehmen); Protokoll-Spezifikationen lesen ist erlaubt: W3C ActivityPub, ActivityStreams 2.0, WebFinger (RFC 7033), HTTP Signatures (draft-cavage-12, später RFC 9421), NodeInfo 2.1.

## 2. Grundregeln (nicht verhandelbar)

1. **Opt-in je Person**, standardmäßig aus. Voraussetzung: öffentliche Profilseite (`user_prefs.public = 1`, `slug` gesetzt, `u.php?n=<slug>`) **und** neuer Schalter `ap_on` in `user_prefs.data`.
2. **Nur ausdrücklich Öffentliches**: Profilfelder, die schon auf `u.php` öffentlich sind, und Beiträge, die öffentlich **und** zum Föderieren freigegeben sind.
3. **Nie 18+**: keine Beiträge mit `rating = 'nsfw'`, keine Medien mit `rating = 'nsfw'`, nie `nsfw_bio`, nie der Verified-18+-Status, keine 🔞-Clubs, keine Spielzeug-/NSFW-Daten. Prüfung im Code an **einer** Stelle (`ap_publishable_post()`), mit Test.
4. **Keine VRChat-IDs** (`usr_…`, `wrld_…`, Instanzen, Orte, Freundeslisten) – außer die Person schaltet „VRChat-Profil verlinken“ ausdrücklich ein; dann nur der Link `https://vrchat.com/home/user/usr_…` als Profilfeld, nichts sonst. Keine E-Mail, keine Discord-ID, keine Rollen außer `show_role`.
5. **Privat-Modus / Ausschalten wirkt sofort**: Profil auf privat, `ap_on` aus, Konto gesperrt (`banned`/Sanktion) → WebFinger 404, Actor 410 Gone, ausstehende Zustellungen verwerfen, `Delete`(Actor) an alle Follower-Inboxen. Kein „Nachlaufen“ alter Beiträge.
6. Nur `https`, nur öffentliche Hosts, harte Größen- und Zeitgrenzen bei jedem ausgehenden Abruf (Abschnitt 7).
7. Schlüssel und Geheimnisse nie in Git, nie im Klartext in der Datenbank (Abschnitt 6).

## 3. Adressen

- Handle: `acct:<slug>@<host>` – `<slug>` = `user_prefs.slug` (`^[a-z0-9][a-z0-9_-]{2,23}$`), `<host>` = Host von `mk_base_url()`.
- Neuer Einstiegspunkt `ap.php` (eine Datei, Router über `?r=`), plus Rewrite-Regeln (Apache/Nginx im Server-Skript):

| Pfad (öffentlich) | Ziel | Methode |
|---|---|---|
| `/.well-known/webfinger` | `ap.php?r=webfinger` | GET |
| `/.well-known/nodeinfo` | `ap.php?r=nodeinfo-links` | GET |
| `/ap/nodeinfo/2.1` | `ap.php?r=nodeinfo` | GET |
| `/ap/u/<slug>` | `ap.php?r=actor&n=<slug>` | GET |
| `/ap/u/<slug>/outbox` | `ap.php?r=outbox&n=<slug>[&page=<cursor>]` | GET |
| `/ap/u/<slug>/followers` | `ap.php?r=followers&n=<slug>` | GET |
| `/ap/u/<slug>/following` | `ap.php?r=following&n=<slug>` | GET |
| `/ap/u/<slug>/inbox` | `ap.php?r=inbox&n=<slug>` | POST |
| `/ap/inbox` | `ap.php?r=inbox` (geteilte Inbox) | POST |
| `/ap/p/<id>` | `ap.php?r=note&id=<id>` | GET |
| `/ap/a/<uuid>` | `ap.php?r=activity&id=<uuid>` (eigene Aktivitäten, abrufbar) | GET |

Inhaltsaushandlung: Bei `Accept: application/activity+json` bzw. `application/ld+json; profile="https://www.w3.org/ns/activitystreams"` JSON ausliefern (`Content-Type: application/activity+json; charset=utf-8`), sonst `302` auf `u.php?n=<slug>` bzw. die Beitragsseite. Alle Antworten: `X-Content-Type-Options: nosniff`, `Cache-Control: public, max-age=300` (Actor/Outbox), Inbox `no-store`.

## 4. Endpunkte im Detail

### 4.1 WebFinger `GET /.well-known/webfinger?resource=acct:<slug>@<host>`
- Nur `acct:`-Ressourcen dieses Hosts (Host-Vergleich klein geschrieben). Auch `resource=https://<host>/ap/u/<slug>` erlauben.
- 404, wenn die Person nicht freigegeben ist (keine Unterscheidung „gibt es nicht“ / „nicht freigegeben“ → kein Konten-Erraten).
- Antwort `application/jrd+json`:
```json
{ "subject": "acct:luna@ghostnode.example",
  "aliases": ["https://ghostnode.example/ap/u/luna", "https://ghostnode.example/u.php?n=luna"],
  "links": [
    { "rel": "self", "type": "application/activity+json", "href": "https://ghostnode.example/ap/u/luna" },
    { "rel": "http://webfinger.net/rel/profile-page", "type": "text/html", "href": "https://ghostnode.example/u.php?n=luna" } ] }
```
- `Access-Control-Allow-Origin: *`.

### 4.2 Actor `GET /ap/u/<slug>`
```json
{ "@context": ["https://www.w3.org/ns/activitystreams", "https://w3id.org/security/v1"],
  "id": "https://ghostnode.example/ap/u/luna", "type": "Person",
  "preferredUsername": "luna", "name": "<display_name>", "summary": "<bio als escaptes HTML, <p>/<br> nur von uns>",
  "url": "https://ghostnode.example/u.php?n=luna",
  "inbox": ".../ap/u/luna/inbox", "outbox": ".../ap/u/luna/outbox", "followers": ".../ap/u/luna/followers", "following": ".../ap/u/luna/following",
  "endpoints": { "sharedInbox": "https://ghostnode.example/ap/inbox" },
  "manuallyApprovesFollowers": true, "discoverable": false, "indexable": false,
  "published": "<users.created_at ISO>",
  "icon": { "type": "Image", "mediaType": "image/webp", "url": "<nur öffentliches SFW-Profilbild, sonst weglassen>" },
  "attachment": [ { "type": "PropertyValue", "name": "Link", "value": "<a href=\"https://…\" rel=\"me nofollow noopener\">…</a>" } ],
  "publicKey": { "id": "https://ghostnode.example/ap/u/luna#main-key", "owner": "https://ghostnode.example/ap/u/luna", "publicKeyPem": "-----BEGIN PUBLIC KEY-----…" } }
```
- `manuallyApprovesFollowers` = Schalter der Person (Standard **an**). `discoverable`/`indexable` = Schalter (Standard **aus**).
- Links nur aus `user_prefs.data.links` mit `https://`, max. 4, Text escapt. VRChat-Link nur bei Opt-in (Regel 4).
- `name`/`summary` Länge: 60 bzw. 500 Zeichen.

### 4.3 Outbox `GET /ap/u/<slug>/outbox`
- `OrderedCollection` mit `totalItems` und `first` → `OrderedCollectionPage` (20 je Seite, Cursor = Beitrags-ID, absteigend).
- Inhalt: `Create` mit `Note` je veröffentlichbarem Beitrag (`ap_publishable_post()`):
  - `comm_posts.status = 'visible'`, `rating = 'sfw'`, `parent = 0`, Autor ohne aktive Sanktion,
  - Beitrag nach dem Einschalten von `ap_on` erstellt **oder** einzeln mit „Im Fediverse teilen“ markiert (neue Spalte `comm_posts.ap` 0/1; Standard je Person „neue öffentliche Beiträge teilen“ aus `user_prefs.data.ap_posts`, Standard **aus**),
  - keine Club-Beiträge (`club_posts`) in Version 1.
- `Note`: `id` `/ap/p/<id>`, `attributedTo` Actor, `to: ["https://www.w3.org/ns/activitystreams#Public"]`, `cc: [followers]`, `content` = Text escapt + Zeilenumbrüche als `<br>`, Links als `<a rel="nofollow noopener">`, `published`/`updated`, `sensitive: false`, `attachment` nur Medien mit `comm_media.rating = 'sfw'` und `status = 'ok'` (Bild-URL über die bestehende öffentliche Medien-Auslieferung, ohne Besitzer-ID in der URL). Erwähnungen von VRChat-Namen/IDs werden **nicht** in Links umgewandelt.

### 4.4 Followers / Following
- `followers`: `OrderedCollection` mit `totalItems`; die Einträge selbst nur, wenn die Person „Follower öffentlich zeigen“ einschaltet (Standard **aus** → `orderedItems` fehlt).
- `following`: immer leer (Version 1 folgt niemandem).

### 4.5 Inbox `POST /ap/u/<slug>/inbox` und `POST /ap/inbox`
Annahme-Reihenfolge (jede Stufe bricht mit dem genannten Code ab):
1. Größe ≤ 256 KB (413), `Content-Type` activity/ld+json (415), Ratenbegrenzung (429, Abschnitt 8).
2. **HTTP-Signatur** prüfen (401 bei Fehler):
   - Kopf `Signature` (draft-cavage) mit `keyId`, `algorithm` `rsa-sha256` oder `hs2019`, `headers` muss mindestens `(request-target) host date digest` enthalten.
   - `Date` höchstens 12 h Abweichung (wie verbreitet) **plus** Wiederholungsschutz über die Aktivitäts-`id` (Tabelle `ap_seen`, 7 Tage).
   - `Digest: SHA-256=<base64>` muss zum Body passen (auch `Content-Digest` nach RFC 9530 akzeptieren).
   - Schlüssel über `keyId` holen (sicherer Abruf, Abschnitt 7), 24 h zwischenspeichern; bei Prüf-Fehlschlag einmal frisch holen (Schlüsselwechsel), dann ablehnen.
   - `publicKey.owner` (bzw. Actor des Schlüssels) **muss** gleich `activity.actor` sein, und der Host von `keyId` gleich dem Host von `actor`.
3. Domain- bzw. Actor-Sperre (Abschnitt 8) → 403 ohne Details.
4. Aktivität verarbeiten (immer nur bekannte Typen, unbekannte → 202 und verwerfen):

| Typ | Verhalten |
|---|---|
| `Follow` (Objekt = unser Actor) | Person nicht freigegeben → `Reject`. `manuallyApprovesFollowers` → Status `pending`, Benachrichtigung in „Mein Bereich“ und in der App; sonst sofort `Accept`. Max. 5000 Follower je Person. |
| `Undo` {`Follow`} | Follower entfernen. |
| `Delete` (Actor) | alle Follower-Einträge dieses Actors löschen, Cache leeren. |
| `Update` (Person) | nur Cache des fremden Actors erneuern (Name/Inbox/Schlüssel). |
| `Like`, `Announce` auf unsere Note | nur Zähler (`ap_reactions`, je Actor einmal), keine Anzeige fremder Namen in V1. |
| `Create` {`Note`} als Antwort | verwerfen (V1), nur zählen. Kein Speichern fremder Inhalte. |
| `Flag` (Meldung gegen unsere Inhalte) | als Meldung in die bestehende Moderations-Warteschlange (wie `comm_reports`, Grund gekürzt auf 500 Zeichen, Absender-Domain sichtbar). |
| `Move`, `Block`, sonstige | `Block` → Follower entfernen; Rest verwerfen. |

Antwort `202 Accepted` mit leerem Body. Verarbeitung darf synchron sein (klein); Zustellungen (Accept/Reject) gehen über die Warteschlange.

### 4.6 Zustellung (ausgehend)
- Ereignisse: neuer föderierbarer Beitrag → `Create`; bearbeitet → `Update`; gelöscht/ausgeblendet/von Moderation entfernt/auf 18+ geändert → `Delete` mit `Tombstone`; Profil geändert → `Update`(Person); Ausschalten → `Delete`(Actor); Follow angenommen/abgelehnt → `Accept`/`Reject`.
- Ziel: geteilte Inbox (falls vorhanden) sonst Inbox, pro Ziel einmal (Deduplizierung).
- Tabelle `ap_queue` + Cron-Aufgabe `activitypub` (jede Minute, max. 200 Zustellungen je Lauf, max. 2 gleichzeitig je Ziel-Host), Wiederholung mit Backoff 1 min → 5 min → 30 min → 2 h → 12 h → 24 h, nach 3 Tagen aufgeben; 410 vom Ziel → Follower löschen.
- Signieren: `rsa-sha256` über `(request-target) host date digest content-type`, `keyId` = `…/ap/u/<slug>#main-key`. `User-Agent: GhostNode-ActivityPub/1 (+https://<host>/)` (keine Personendaten im User-Agent).
- Abruf eigener Objekte (Outbox, Note, Actor) braucht **keine** Signatur (öffentlich). „Authorized fetch“ (signierte GET-Anfragen erzwingen) als Admin-Schalter für später vorsehen.

### 4.7 NodeInfo
`/.well-known/nodeinfo` → Link auf `/ap/nodeinfo/2.1`; Inhalt: `software.name = "ghostnode"`, Version, `protocols: ["activitypub"]`, `openRegistrations` wie Website-Einstellung, `usage.users.total` **nur** Zahl freigegebener Profile (keine aktiven-Nutzer-Statistik), `metadata.nodeName`.

## 5. Welche Daten föderiert werden

| Feld | Föderiert? | Bedingung |
|---|---|---|
| Anzeigename, Adresse (slug), Bio, Profil-Links | ja | Profil öffentlich + `ap_on` |
| Rolle | nur wenn `show_role` | wie `u.php` |
| Profilbild | ja | nur ein öffentliches SFW-Bild, sonst weglassen |
| Mitglied seit | ja | Datum (ohne Uhrzeit) |
| Öffentliche Community-Beiträge (sfw, sichtbar, Hauptbeitrag) | ja | `ap_on` + Beitrag freigegeben (`comm_posts.ap = 1`) |
| SFW-Bilder dieser Beiträge | ja | `comm_media.rating = 'sfw'`, `status = 'ok'` |
| VRChat-Profil-Link | nur Opt-in | eigener Schalter `ap_vrchat_link` |
| VRChat-IDs sonst, Welten, Instanzen, Orte, Freunde, Status | **nie** | – |
| 18+: NSFW-Beiträge/-Bilder, `nsfw_bio`, Verified 18+, 🔞-Clubs, Spielzeug | **nie** | – |
| E-Mail, Discord, IP, Geräte, Puls, Statistiken | **nie** | – |
| Club-Beiträge, Kommentare/Antworten | nein (V1) | – |

## 6. Datenmodell (Website, `site_db()`; Migration beim Start, rückwärtskompatibel)

- `user_prefs.data` (JSON): neue Schlüssel `ap_on` (0/1), `ap_posts` (neue öffentliche Beiträge automatisch teilen, 0/1), `ap_approve` (Folgeanfragen bestätigen, Standard 1), `ap_followers_public` (0/1), `ap_discoverable` (0/1), `ap_vrchat_link` (0/1).
- `comm_posts.ap INTEGER NOT NULL DEFAULT 0` (in der Community-Datenbank; `ALTER TABLE` mit Prüfung, ob Spalte existiert).
- `ap_keys (user_id PK, pub_pem TEXT, priv_enc TEXT, created INT)` – RSA-2048 je Person, beim ersten Einschalten erzeugt; privater Schlüssel mit `sodium_crypto_secretbox` und einem Server-Schlüssel aus `data/keys/activitypub.key` (0600, wie `federation.key`; nie in Git, nie in Fremd-Sicherungen) verschlüsselt.
- `ap_followers (user_id, actor TEXT, inbox TEXT, shared_inbox TEXT, name TEXT, handle TEXT, state TEXT 'pending'|'accepted', follow_id TEXT, created INT, PRIMARY KEY (user_id, actor))`.
- `ap_actors (id TEXT PK, inbox, shared_inbox, key_id, key_pem, name, handle, fetched INT, fail INT)` – Cache fremder Actors (Text bereinigt, max. Längen).
- `ap_queue (id PK, user_id, target_inbox, body TEXT, tries INT, next_at INT, created INT, last_error TEXT)`.
- `ap_seen (id TEXT PK, at INT)` – Wiederholungsschutz, 7 Tage.
- `ap_reactions (post_id, actor, kind 'like'|'announce'|'reply', at, PRIMARY KEY (post_id, actor, kind))`.
- `ap_blocks (kind 'domain'|'actor', value TEXT, user_id INT (0 = ganze Instanz), reason TEXT, at INT, PRIMARY KEY (kind, value, user_id))`.
- Löschen eines Website-Kontos → `Delete`(Actor) senden, dann alle `ap_*`-Zeilen dieser Person entfernen (Schlüssel zuletzt).

## 7. Sicherheit bei Abrufen fremder Server
- Nur `https://`, Port 443 (oder ausdrücklich erlaubter Port), Host muss öffentlich auflösen: keine privaten/Loopback/Link-Local/CGNAT-Adressen (auch nach DNS-Auflösung prüfen, gegen DNS-Rebinding die geprüfte IP mit `CURLOPT_RESOLVE` festnageln).
- Zeitlimit 10 s (Verbindung 5 s), höchstens 1 MB Antwort, höchstens 2 Weiterleitungen (jede neu prüfen), `Accept: application/activity+json`.
- Fremde Texte immer als reinen Text behandeln (HTML entfernen, escapen), Längen kappen, keine fremden Bilder einbetten (V1 zeigt nur Name + Handle).
- JSON-LD nicht expandieren; nur bekannte Felder lesen; `@context` ignorieren.

## 8. Moderation, Sperren, Ratenbegrenzung
- **Admin** (Besitzerin, Admin → System → Föderation): ActivityPub global an/aus (`ap_enabled`, Standard aus), Domain-Sperrliste (mit Grund), Liste der Personen mit `ap_on`, Zustell-Warteschlange/Fehler, Schalter „Authorized fetch“.
- **Person** („Mein Bereich“ und App): Folgeanfragen annehmen/ablehnen, Follower entfernen, Actor oder ganze Domain für sich sperren (`ap_blocks` mit `user_id`) → Follower entfernen + künftige `Follow` mit `Reject` beantworten.
- Gesperrte (Community-Sanktion `banned` oder aktive Stummschaltung): keine neuen Zustellungen; bei `banned` → wie Ausschalten (Regel 5).
- Moderation entfernt Beitrag → sofort `Delete`.
- Eingehende `Flag` → Moderations-Warteschlange (Abschnitt 4.5).
- **Ratenbegrenzung** (über das vorhandene `nw_rate_over()`):
  - WebFinger, Actor, Outbox, Note, NodeInfo: 60 Anfragen/Minute je IP,
  - Inbox: 120/Minute je absendendem Host und 30/Minute je Actor; `Follow` max. 20/Stunde je Host je Person,
  - fremde Schlüssel-Abrufe: max. 30/Minute insgesamt,
  - Zustellung: max. 2 parallel je Ziel-Host, max. 200 je Cron-Lauf.

## 9. Was die App (VRC Nexus) braucht – erst nach der Website

Neue Aktionen in der bestehenden App-Schnittstelle der Website (`client.php`, Geräte-Token; alternativ `nexusacct.php` mit dem Nexus-Konto – gleiche Felder):

| Aktion | Methode | Body / Antwort |
|---|---|---|
| `ap_status` | GET | `{ ok, enabled_site, on, handle, profile_public, approve, posts_auto, followers_public, discoverable, vrchat_link, followers: n, pending: n }` |
| `ap_set` | POST | `{ on?, approve?, posts_auto?, followers_public?, discoverable?, vrchat_link? }` → wie `ap_status`; `on: 1` ohne öffentliches Profil → Fehler „Erst die öffentliche Profilseite einschalten“ |
| `ap_followers` | GET `&state=accepted|pending&page=n` | `{ items: [{ actor, handle, name, since, state }], total }` – Texte bereits bereinigt |
| `ap_follower` | POST | `{ actor, do: 'accept'|'reject'|'remove'|'block_actor'|'block_domain' }` |
| `ap_post_share` | POST | `{ post_id, share: 0|1 }` – nur eigene SFW-Beiträge; 18+ → Fehler |

App-Oberfläche (Einstellungen → Nexus-Konto & Community, Masonry-Karte M, zwischen den Sidebars; Texte in `renderer/i18n/*.tsv`):
- Schalter „Profil im Fediverse zeigen (ActivityPub)“ mit ehrlichem Hinweis: „Öffentlich und dauerhaft: Fremde Server können Kopien behalten, auch nach dem Ausschalten.“
- Anzeige der Adresse `@slug@domain` mit Kopieren-Knopf, Zähler Follower/Anfragen.
- Liste der Follower und offenen Anfragen (Annehmen/Ablehnen/Entfernen/Sperren), nur Text, alles escapt.
- Schalter „Folgeanfragen bestätigen“ (Standard an), „Neue öffentliche Beiträge teilen“ (Standard aus), „Follower öffentlich zeigen“, „VRChat-Profil verlinken“ (Standard aus).
- Beim Schreiben eines Community-Beitrags: Häkchen „Im Fediverse teilen“ – bei 🔞-Beiträgen ausgeblendet und gesperrt.
- Panik/Privat-Modus der App ändern nichts an ActivityPub (es wird ohnehin nie 18+ geteilt); „Konto privat“ auf der Website wirkt nach Regel 5.
- Tests in der App nur mit gemockter Website.

## 10. Tests (Website, nur Mocks)
- WebFinger/Actor/Outbox für freigegebene Person; 404/410 für nicht freigegebene, private, gesperrte.
- 18+-Schutz: NSFW-Beitrag, NSFW-Bild, `nsfw_bio` tauchen in keiner Antwort und keiner Zustellung auf (Suche im JSON nach Text und IDs).
- Keine `usr_`/`wrld_`-IDs in Antworten ohne Opt-in.
- Signatur: gültig, falscher Digest, abgelaufenes Datum, `keyId`-Host ≠ Actor-Host, Owner ≠ Actor, Wiederholung derselben Aktivitäts-ID.
- Follow mit/ohne Bestätigung, Undo, Block, Domain-Sperre, Follower-Obergrenze.
- Ausschalten → `Delete`(Actor) in der Warteschlange für alle Follower-Inboxen, danach keine weiteren Zustellungen.
- SSRF: private IP, Weiterleitung auf private IP, http://, zu große Antwort.
- Ratenbegrenzung greift (429).
- Fremder Mock-Server (lokal) für Abruf und Zustellung; keine echten Fediverse-Server in Tests.

## 11. Reihenfolge für den Website-Agenten
1. Schema + Schlüssel (`ap_keys`, Server-Schlüssel-Datei), Admin-Schalter, `user_prefs`-Schalter in „Mein Bereich“.
2. `ap.php`: WebFinger, Actor, Outbox, Note, Followers/Following, NodeInfo (nur lesend) + Rewrite-Regeln im Server-Skript.
3. Inbox mit Signaturprüfung, Follow/Undo/Delete/Update/Flag, Sperren, Ratenbegrenzung.
4. Warteschlange + Cron-Zustellung, Ereignisse aus Community-Beiträgen und Profiländerungen.
5. App-Aktionen (`ap_*` in `client.php`/`nexusacct.php`), dann Meldung an die App-Seite.
6. Datenschutzerklärung (`datenschutz.php`) um ActivityPub ergänzen (was öffentlich wird, dass fremde Server Kopien behalten können).

„Unsicher“ / vor dem Start mit der Besitzerin klären: Standard für `manuallyApprovesFollowers` (hier: an), ob Club-Beiträge öffentlicher Clubs später mitkommen, und ob Antworten aus dem Fediverse in V2 angezeigt werden sollen (bräuchte Moderation fremder Inhalte).

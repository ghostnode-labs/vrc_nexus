# 9.2 – Android 2.0: Push ohne Google, Sprachanrufe, Offline-Modus

Stand: 29.11.2026 · Backlog 9.2 („Android 2.0“). Gilt für `apps/vrc-nexus-android` (gleiches Backend/Renderer wie die
Windows-App, im Capacitor-WebView) und `apps/nexus-live` (Echtzeit-Dienst auf dem GhostNode-Root-Server).

## 1. Push-Benachrichtigungen ohne Google-Zwang

### Grundidee
Kein Firebase/FCM. Die App hält selbst eine WebSocket-Verbindung zum eigenen Dienst **GhostNode Live**
(`wss://<domain>/live/ws`), solange Android sie laufen lässt. Kommt etwas Neues, schickt die Webseite (wie schon heute
für den Chat-Briefkasten) intern `POST /notify {"box","kind"}` an Live, Live leitet `{"t":"notify","kind":…}` an alle
Verbindungen dieses Briefkastens weiter. Die App zeigt daraus eine **lokale** Android-Benachrichtigung
(`@capacitor/local-notifications`, ist schon eingebaut) und holt die Daten sofort ab (z. B. Chat-Briefkasten).

### Anmeldung & Rechte
- Die App meldet sich mit `{"t":"hello","token":<Nexus-Konto-Token>,"scope":"push"}` an.
- Für `scope: "push"` fragt Live die Webseite über einen **eigenen** Prüfweg (`SITE_PUSH_WHO`, Standard
  `/nexusacct.php?a=live_who`, nur mit `LIVE_SECRET`), ob das Token gültig ist, und bekommt den Briefkasten
  (Hash der VRChat-ID). **Kein** Verified 18+ nötig – Push ist kein 18+-Dienst.
- Push-Verbindungen sind **nur Empfänger**: sie dürfen nichts senden (`send` → Fehler) und bekommen **nie**
  Fernsteuerungs-Nachrichten (`t:"msg"`) – die gehen weiterhin nur an Verbindungen mit Verified 18+ + NSFW an
  (bisheriger Prüfweg `toyrelay.php?a=who`). Push- und Fernsteuerungs-Verbindungen liegen in getrennten Tabellen.
- Wie bisher: alle 10 min neu prüfen; Freigabe weg → Verbindung zu.
- **Fehlt auf der Webseite noch:** der Prüfweg `live_who` (eigenes Repo der Webseite). Bis er da ist, lehnt Live
  Push-Anmeldungen ab und die App versucht es mit wachsendem Abstand (bis 10 min) erneut – sonst passiert nichts.

### Was gemeldet wird
- Live überträgt **nur eine Art** (`kind`, `[a-z_]`, max. 30 Zeichen), **nie Inhalte**. Der Text der Benachrichtigung
  entsteht in der App aus einer festen Liste (z. B. `chat` → „Neue Nachricht im Nexus-Chat“, `call` → „Eingehender
  Anruf“, `community` → „Neues in der Community“). Unbekannte Arten lösen nur ein Abholen aus, keine Anzeige.
- **Nie 18+-Inhalte:** Live leitet an Push-Verbindungen keine Arten weiter, die nach 18+/NSFW/Spielzeug aussehen
  (`nsfw`, `toy`, `adult`, `lewd`, `18`); die App hat für solche Arten gar keinen Text.
- **Privat-Modus / Panik:** solange `panicActive()` (Privat-Modus oder Panik in den letzten 30 min) gilt, zeigt die App
  keine Push-Benachrichtigung – die Daten werden beim nächsten Öffnen normal angezeigt.
- Nicht stören, „Nie melden“ und „Benachrichtigungen aus“ gelten wie bei allen anderen Meldungen (`tools.alert`).
- Schalter: Einstellungen → Benachrichtigungen → „Push über GhostNode Live (Handy)“ (Standard an, wirkt nur am Handy
  und nur mit verbundenem Nexus-Konto).

### Akku & Doze – ehrlich
- Stufe 1 (umgesetzt): Die Verbindung lebt im WebView. Android pausiert JavaScript, wenn die App länger im
  Hintergrund ist, und beendet sie irgendwann. **Push kommt also zuverlässig nur, solange die App offen oder gerade erst
  im Hintergrund ist.** Ping alle 30 s (Live), sonst kein Dauer-Polling; nach Verbindungsabbruch wachsender Abstand.
- Stufe 2 (geplant, nicht umgesetzt): nativer Vordergrund-Dienst (`foregroundServiceType="dataSync"`, dauerhafte
  Benachrichtigung „VRC Nexus verbunden“), der den WebSocket selbst hält. Kostet spürbar Akku; Doze unterbricht das Netz
  trotzdem in Wartungsfenstern. Opt-in.
- Stufe 3 (optional, nicht umgesetzt): **UnifiedPush**. Wer einen Verteiler (z. B. ntfy) installiert hat, bekommt
  Push auch bei geschlossener App ohne eigenen Dauer-Dienst. Dafür nötig: native Connector-Bibliothek
  (Gradle-Abhängigkeit im von `npx cap add android` erzeugten Projekt, Lizenz prüfen), ein kleines Capacitor-Plugin für
  Endpunkt-Registrierung, und in Live ein `POST` an den registrierten Endpunkt (Inhalt wieder nur die Art).
  Ohne Android-SDK im Container nicht bau- oder testbar – deshalb nur beschrieben.

## 2. Sprachanrufe auf dem Handy

- Es gibt schon 1:1-Anrufe (3.7): WebRTC in der Oberfläche (`renderer/js/nexus-voice.js`), Signalisierung
  Ende-zu-Ende-verschlüsselt über den Chat (`backend/voice.js`), ICE nur über den eigenen STUN/TURN-Server.
- `backend/voice.js` braucht keine Node-Module → läuft unverändert im Android-Backend. Der Chat (E2E) läuft am Handy
  schon seit 3.5.
- Android-WebView kann `getUserMedia` + `RTCPeerConnection`. Capacitor (`BridgeWebChromeClient.onPermissionRequest`)
  fragt beim ersten Mikrofon-Zugriff die Laufzeit-Berechtigung `RECORD_AUDIO` ab – dafür muss sie im Manifest stehen.
  `native/install.sh` trägt `RECORD_AUDIO` und `MODIFY_AUDIO_SETTINGS` ein.
- Freigeschaltet: `voice` im Backend auch mit `mobile`, Anruf-Leiste im Renderer auch am Handy (Push-to-Talk-Taste
  entfällt am Handy, Mikro-Knopf bleibt).
- Einschränkungen: Anrufe nur, solange die App offen ist (kein CallKit/ConnectionService, kein Klingeln bei
  geschlossener App – das käme mit Stufe 2/3 oben). Lautsprecher/Hörmuschel-Umschaltung macht Android selbst.
- Sprachräume (Voice 2.0, Mumble) bleiben PC-only (TCP/UDP-Sockets gibt es im WebView nicht).

## 3. Offline-Modus mit Abgleich beim nächsten Start

### Was schon lokal liegt
Freunde, Verlauf, Statistik, Welten-Namen, Benachrichtigungen, Kalender, Notizen liegen ohnehin in der
SQLite-Datenbank der App (sql.js in IndexedDB). `state` liefert bei einem Fehler schon heute die gespeicherten Freunde.

### Neu (`backend/offline.js`, nur am Handy aktiv)
- **Erkennen:** Schlägt eine Anfrage an VRChat ohne Antwort fehl (kein Netz, DNS, Zeitüberschreitung), merkt sich die
  App „offline seit …“; die erste erfolgreiche Antwort setzt es zurück. HTTP-Fehler von VRChat (z. B. 429) zählen nicht
  als offline.
- **Zwischenspeicher:** Antworten der lesenden Aktionen `user`, `world`, `worlds`, `avatar`, `avatars`, `favs`,
  `groups`, `group` werden in der Tabelle `offline_cache` gespeichert (je VRChat-Konto, höchstens 60 Einträge,
  je Eintrag höchstens 200 KB, älteste zuerst verdrängt). Offline kommt die gespeicherte Antwort mit
  `offline: true, cached_at` zurück; `notifications` fällt offline auf die gespeicherte Liste zurück.
- **Banner:** oben „Offline – gespeicherte Daten (Stand …)“, mit Knopf „Erneut versuchen“. Verschwindet, sobald VRChat
  wieder antwortet.
- **Abgleich:** beim nächsten Start (wenn die App zuletzt offline war) und sobald das Netz zurück ist: Freundesliste
  neu abgleichen und die zuletzt benutzten Zwischenspeicher-Einträge (höchstens 8) neu laden.

### Konfliktregeln
- VRChat-Daten: **VRChat gewinnt.** Ein Eintrag wird nur durch eine erfolgreiche neue Antwort ersetzt.
- Ein Fehler löscht nie etwas aus dem Zwischenspeicher oder der Datenbank.
- Schreibende Aktionen (Status, Einladungen, Favoriten …) werden **nicht** für später gesammelt – eine verspätet
  verschickte Einladung oder ein überschriebener Status wäre schlimmer als eine klare Meldung „VRChat ist nicht
  erreichbar“. Lokale Daten (Notizen, lokale Favoriten, Memos) gehen ohnehin nur in die eigene Datenbank und werden
  wie bisher abgeglichen.
- Kontowechsel: Einträge gehören zur VRChat-ID; fremde Einträge werden nie angezeigt (und nicht gelöscht).
- Keine 18+-Aktionen im Zwischenspeicher.

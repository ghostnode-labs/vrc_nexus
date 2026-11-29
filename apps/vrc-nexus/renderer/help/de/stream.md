---
title: Stream-Bot & Stream-Studio
summary: Twitch- und YouTube-Chat, Punkte, Befehle, Belohnungen und Overlays – nur in der Windows-App.
keywords: stream bot twitch youtube chat punkte befehle belohnungen ereignisse overlay obs studio szenen token raid abo timer
---
## Stream-Bot
Der Stream-Bot (nur Windows-App) liest den Chat von **Twitch** und **YouTube** und reagiert darauf. Die Reiter:
- **Live-Chat** – Nachrichten mitlesen und selbst schreiben.
- **Punkte** – Zuschauer sammeln Punkte; du siehst die Liste und kannst Punkte anpassen.
- **Befehle** und **Belohnungen** – eigene Chat-Befehle; Belohnungen können VRChat-Makros auslösen.
- **Ereignisse** – Texte für Abos, Raids, Bits, Super Chats usw.
- **Leiste & Twitch-Panel**, **Timer**, **Spiele & Extras** – Ziel-Anzeige, Stream-Leiste und Twitch-Panel, Timer sowie Spiele und Extras für den Chat.
- **Verbindung** – hier richtest du alles ein.

## Verbindung einrichten
- **Twitch:** Kanal und (optional) Bot-Konto eintragen und einen OAuth-Token mit Chat-Rechten (chat:read, chat:edit) speichern. Der Token wird verschlüsselt abgelegt.
- **YouTube:** Link oder ID des Livestreams und einen Google-API-Schlüssel (YouTube Data API v3). Lesen und Auswerten gehen; Antworten des Bots erscheinen im OBS-Chat-Overlay und in der App.
- Mit „Stream-Chat in die VRChat-Chatbox“ landen Chatnachrichten auch im Spiel.

Das OBS-Chat-Overlay hat eine eigene Adresse unter Einstellungen → Integrationen.

## Stream-Studio
Das **Stream-Studio** (eigene Seite, nur Windows) bündelt Nexus-Szenen, die OBS, Chatbox, Timer und Overlays gemeinsam umschalten, mit Vorschau und Alarm-Tests. Panik sperrt und leert alles.

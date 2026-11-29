---
title: Datenschutz & Sicherung
summary: Was lokal bleibt, wie du Daten sicherst und wiederherstellst – Datenbank-Sicherung, Cloud-Sicherung, Einstellungen exportieren und abgleichen.
keywords: datenschutz privatsphäre lokal daten sicherung backup cloud passwort verschlüsselt wiederherstellen export import einstellungen abgleich aufräumen löschen datenbank sqlite
---
## Deine Daten bleiben bei dir
VRC Nexus braucht keinen eigenen Server. Freunde, Verlauf, Spiel-Log, Notizen und Einstellungen liegen in einer **lokalen Datenbank** im Datenordner der App (Werkzeuge → Verknüpfungen → VRC-Nexus-Daten öffnet ihn). Dein VRChat-Passwort wird nie gespeichert; vom Konto bleibt nur das verschlüsselte Sitzungs-Cookie. Die Auswertung „Mein VRChat-Jahr“ und alle Statistiken werden lokal berechnet.

Nach außen geht nur, was du selbst einschaltest: Verbindung zum Dashboard, Discord-Meldungen, Übersetzer, Rich Presence oder Stream-Dienste. Jede dieser Funktionen steht in den Einstellungen.

## Sicherungen
- **Automatische Datenbank-Sicherung** – Einstellungen → System → Sicherung (nie, täglich, wöchentlich; wie viele Sicherungen bleiben, stellst du ein).
- **Cloud-Sicherung** – Einstellungen → Dashboard. Die Datenbank wird gepackt und mit **deinem Sicherungs-Passwort** verschlüsselt (mindestens 8 Zeichen), erst dann in dein eigenes Dashboard hochgeladen. Das Dashboard speichert nur unlesbare Daten. **Merke dir das Passwort** – ohne es ist die Sicherung nicht zu öffnen. Eine Wiederherstellung wird beim nächsten Start der App eingespielt; die alte Datenbank bleibt als Ersatz erhalten.
- **Einstellungen exportieren/importieren** – Einstellungen → Erweitert → Daten & Wartung. Serveradressen und Webhooks werden dabei nie übernommen.
- **Einstellungs-Abgleich** – hält Einstellungen zwischen deinen Geräten gleich (Einstellungen → System), Ende-zu-Ende verschlüsselt mit einem eigenen Abgleich-Passwort.

## Aufräumen
Unter Einstellungen → System → Aufräumen legst du fest, wie lange Freunde-Verlauf, Spiel-Log, Diagramm-Messwerte, Benachrichtigungen und Profil-Zwischenspeicher behalten werden. Das Spiel-Log ist die Grundlage für die Jahresauswertung – kürzere Zeiten bedeuten kürzere Rückblicke.

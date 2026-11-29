---
title: Plugins
summary: Erweiterungen im Format .nxp installieren, Rechte prüfen, pausieren und im Marktplatz finden.
keywords: plugins erweiterungen nxp installieren rechte marktplatz pausieren protokoll ghostnode konto admin panel
---
## Was Plugins sind
Plugins erweitern VRC Nexus und haben das Format **.nxp**. Jedes Plugin läuft abgeschottet in einem eigenen Prozess und darf nur das, was du bei der Installation erlaubst. Installiere trotzdem nur Plugins aus Quellen, denen du vertraust. Die Seite gibt es nur in der Windows-App.

## Installieren
1. Öffne **Plugins → Einstellungen** und wähle **Plugin installieren (.nxp)**.
2. Die App zeigt, was das Plugin möchte („Das Plugin möchte: …“). Prüfe die Rechte und bestätige mit **Erlauben & installieren** – oder brich ab.
3. Das Plugin erscheint als eigener Reiter. Oben schaltest du es an oder aus; **Neu starten** und **Protokoll** helfen bei Fehlern.

## Marktplatz
Im Reiter **Marktplatz** suchst du Plugins. Der Katalog ist signiert, jedes Paket wird vor der Installation auf Echtheit geprüft – die Rechte bestätigst du trotzdem selbst. Aktualisierungen werden im Reiter angezeigt.

## Notbremse
**Alle Plugins pausieren** stoppt alle Plugins sofort; das bleibt auch nach einem Neustart so, bis du es wieder ausschaltest.

## Eigene Plugins
Wie man Plugins schreibt, steht in `docs/PLUGINS.md` im Repository. Plugins mit dem Recht „GhostNode-Konto“ nutzen die Anmeldung, die du unter Plugins → Einstellungen einmal vornimmst.

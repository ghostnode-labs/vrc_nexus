# Update 9.4 – Plan

Ziel: der nächste Roadmap-Block nach 9.0 – **10.0 „Nexus OS“: alles aus einem Guss** – soweit er nicht schon in 9.3 oder im 9.2-Abschnitt von `docs/BACKLOG.md` steht. Langfristiges Ziel: ein zusammenhängendes System aus Client, Webseite, Uhr, Handy und Bot.

Quellen: `/home/user/ghostenode/Roadmap.php` (Block „10.0 – „Nexus OS““, Listen `$planned` und `$rm_default`), `docs/BACKLOG.md` (Abschnitt 9.2), `docs/update-9.3.md`.

Stand der Punkte: Die Erledigt-Zustände in `Roadmap.php` sind nur Vorgaben (`$rm_default`). Für den 10.0-Block gibt es keine Vorgabe, daher gelten alle 39 Punkte als „geplant“. Der Live-Stand auf der Webseite kann abweichen, weil er serverseitig gespeichert wird.

Abgleich: Die Liste `$planned` enthält nur „Ubuntu Touch Version (Android-Ableger)“. Dieser Punkt steht schon im Unsicher-Abschnitt von `docs/update-9.3.md` und ist deshalb hier nicht erneut aufgenommen. Aus dem Abschnitt 9.2 wurde kein Punkt übernommen, weil keiner der 10.0-Punkte dort vorkommt.

Format: `- [ ] **Bereich** – Beschreibung`, Tag in Klammern = empfohlenes Helfer-Modell nach CLAUDE.md (Haiku = mechanisch, Sonnet = klar umrissenes Feature mit Tests, Opus = Entscheidung, Sicherheit, Auth, Lizenz, Design, Cross-Repo).

## 🖥 Client (14)

- [ ] **Client** – Neue Oberfläche aus einem Guss für PC, Handy, Uhr und VR (Opus)
- [ ] **Client** – Plugins 2.0: abgeschottet, mit eigener Oberfläche im Client und auf der Webseite (Opus)
- [ ] **Client** – Lokaler Assistent (ohne Cloud) für Fragen, Einstellungen und Automationen (Opus)
- [ ] **Client** – Vollständige Datensicherung und Umzug auf ein neues Gerät mit einem Klick (Opus)
- [ ] **Client** – Komplett anpassbare Oberfläche (Layouts teilen) (Opus)
- [ ] **Client** – Arbeitsbereiche: Spielen, Streamen, Bauen, Moderieren (Opus)
- [ ] **Client** – Zeitleiste über alles: Treffen, Fotos, Chats, Events (Opus)
- [ ] **Client** – Plugins mit eigener Einstellungs-Seite (Sonnet)
- [ ] **Client** – Smarte Vorschläge (lokal) für Status, Welten und Freunde (Opus)
- [ ] **Client** – Komplette Offline-Hilfe mit Suche (Sonnet)
- [ ] **Client** – Automatische Updates im Hintergrund ohne Neustart (Opus)
- [ ] **Client** – Gesamt-Statistik „Mein VRChat-Jahr“ (Sonnet)
- [ ] **Client** – Familien-/Gruppen-Freigaben für geteilte PCs (Opus)
- [ ] **Client** – Nexus-Begleiter in VR (Handmenü mit allen Funktionen) (Opus)

## 🌐 Webseite (13)

- [ ] **Webseite** – Webseite und Client teilen dieselben Bausteine und dasselbe Design-System (Opus)
- [ ] **Webseite** – Community-Verwaltung für fremde Gruppen und Clubs (als Dienst) (Opus)
- [ ] **Webseite** – Offene Dokumentation aller Schnittstellen mit Spielwiese zum Ausprobieren (Sonnet)
- [ ] **Webseite** – Alles im selben Design wie der Client (Opus)
- [ ] **Webseite** – Webseite und App teilen Widgets und Layouts (Opus)
- [ ] **Webseite** – Mandanten: eigene Instanz für andere Communities (Opus)
- [ ] **Webseite** – Komplette API-Spielwiese im Browser (Sonnet)
- [ ] **Webseite** – Statistik-Center für die Besitzerin (Sonnet)
- [ ] **Webseite** – Automatisierte Moderation mit Mensch-Kontrolle (Opus)
- [ ] **Webseite** – Archiv aller Versionen und Ankündigungen (Sonnet)
- [ ] **Webseite** – Mehrsprachige Hilfe und Wiki (Sonnet)
- [ ] **Webseite** – Öffentliche Roadmap mit Abstimmung (Opus)
- [ ] **Webseite** – Rückmelde-Center für Ideen und Fehler (Sonnet)

## 🔞 NSFW-Major

- [ ] **🔞 NSFW-Major** – 🔞 *** (12 offene Punkte) (Opus)

## Unsicher

- **Client – Vollständige Datensicherung und Umzug:** Verschlüsselte Cloud-Sicherung und Einstellungs-Export/Import existieren; ob der Umzug auf ein neues Gerät mit einem Klick darüber hinausgeht, unklar.
- **Client – Automatische Updates im Hintergrund:** Ein Auto-Updater ist laut Roadmap.php nur für die Uhr belegt; Umfang am Desktop unklar.
- **Client – Plugins 2.0:** Weiterentwicklung des Plugin-Marktplatzes (5.0, teilweise „In Arbeit“) oder eigener Punkt; unklar.
- **Webseite – Statistik-Center für die Besitzerin:** unklar, ob ein interner Admin-Bereich oder eine öffentliche Seite gemeint ist.
- **Webseite – Mehrsprachige Hilfe und Wiki:** Überschneidung mit 9.2 („Mehrsprachigkeit ausbauen“); ob zusammenlegen, unklar.
- **Webseite – Mandanten und Community-Verwaltung als Dienst:** Rahmen (Betrieb fremder Gruppen, Verantwortung, Datenschutz) nicht geklärt.

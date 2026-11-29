# Update 9.4 – Plan

Ziel: der nächste Roadmap-Block nach 9.0 – **10.0 „Nexus OS“: alles aus einem Guss** – soweit er nicht schon in 9.3 oder im 9.2-Abschnitt von `docs/BACKLOG.md` steht. Langfristiges Ziel: ein zusammenhängendes System aus Client, Webseite, Uhr, Handy und Bot.

Quellen: `/home/user/ghostenode/Roadmap.php` (Block „10.0 – „Nexus OS““, Listen `$planned` und `$rm_default`), `docs/BACKLOG.md` (Abschnitt 9.2), `docs/update-9.3.md`.

Stand der Punkte: Die Erledigt-Zustände in `Roadmap.php` sind nur Vorgaben (`$rm_default`). Für den 10.0-Block gibt es keine Vorgabe, daher gelten alle 39 Punkte als „geplant“. Der Live-Stand auf der Webseite kann abweichen, weil er serverseitig gespeichert wird.

Abgleich: Die Liste `$planned` enthält nur „Ubuntu Touch Version (Android-Ableger)“. Dieser Punkt steht schon im Unsicher-Abschnitt von `docs/update-9.3.md` und ist deshalb hier nicht erneut aufgenommen. Aus dem Abschnitt 9.2 wurde kein Punkt übernommen, weil keiner der 10.0-Punkte dort vorkommt.

Format: `- [ ] **Bereich** – Beschreibung`, Tag in Klammern = empfohlenes Helfer-Modell nach CLAUDE.md (Haiku = mechanisch, Sonnet = klar umrissenes Feature mit Tests, Opus = Entscheidung, Sicherheit, Auth, Lizenz, Design, Cross-Repo).

## 🖥 Client (12)

- [ ] **Client** – Neue Oberfläche aus einem Guss für PC, Handy, Uhr und VR (Opus)
- [ ] **Client** – Plugins 2.0: Weiterentwicklung des vorhandenen Plugin-Marktplatzes – abgeschottet, mit eigener Oberfläche im Client und auf der Webseite (Opus)
- [ ] **Client** – Lokaler Assistent (ohne Cloud) für Fragen, Einstellungen und Automationen (Opus)
- [ ] **Client** – Komplett anpassbare Oberfläche (Layouts teilen) (Opus)
- [ ] **Client** – Arbeitsbereiche: Spielen, Streamen, Bauen, Moderieren (Opus)
- [ ] **Client** – Zeitleiste über alles: Treffen, Fotos, Chats, Events (Opus)
- [ ] **Client** – Plugins mit eigener Einstellungs-Seite (Sonnet)
- [ ] **Client** – Smarte Vorschläge (lokal) für Status, Welten und Freunde (Opus)
- [ ] **Client** – Komplette Offline-Hilfe mit Suche (Sonnet)
- [ ] **Client** – Gesamt-Statistik „Mein VRChat-Jahr“ (Sonnet)
- [ ] **Client** – Familien-/Gruppen-Freigaben für geteilte PCs (Opus)
- [ ] **Client** – Nexus-Begleiter in VR (Handmenü mit allen Funktionen) (Opus)

## 🌐 Webseite (13)

- [ ] **Webseite** – Webseite und Client teilen dieselben Bausteine und dasselbe Design-System (Opus)
- [ ] **Webseite** – Community-Verwaltung für fremde Gruppen und Clubs (als Dienst) (Opus)
- [ ] **Webseite** – Offene Dokumentation aller Schnittstellen mit Spielwiese zum Ausprobieren (Sonnet)
- [ ] **Webseite** – Alles im selben Design wie der Client (Opus)
- [ ] **Webseite** – Webseite und App teilen Widgets und Layouts (Opus)
- [ ] **Webseite** – Mandanten: eigene Instanz für andere Communities – optional, Rahmen (Betrieb, Verantwortung, Datenschutz) vor Beginn festlegen (Opus)
- [ ] **Webseite** – Komplette API-Spielwiese im Browser (Sonnet)
- [ ] **Webseite** – Statistik-Center für die Besitzerin (Sonnet)
- [ ] **Webseite** – Automatisierte Moderation mit Mensch-Kontrolle (Opus)
- [ ] **Webseite** – Archiv aller Versionen und Ankündigungen (Sonnet)
- [ ] **Webseite** – Wiki auf der Webseite (mehrsprachig, mit Hilfe-Artikeln) (Sonnet)
- [ ] **Webseite** – Öffentliche Roadmap mit Abstimmung (Opus)
- [ ] **Webseite** – Rückmelde-Center für Ideen und Fehler (Sonnet)

## 🔞 NSFW-Major

- [ ] **🔞 NSFW-Major** – 🔞 *** (12 offene Punkte) (Opus)

## 🛡 Sicherheit (aus der Sicherheitsprüfung vom 29.11.2026 – 1:1 umsetzen)

Bericht mit Details nur intern (nicht im Repo). Alle Punkte kommen in 9.4, mit einer Vorgabe der Besitzerin:
**Die eigene 18+-Vergabe passiert nur auf dem eigenen Profil auf der Webseite – nirgendwo sonst** (keine Selbstauskunft der App).

- [ ] **Client + nexus-live + Webseite** – Fernsteuerung: Absender serverseitig festlegen und Nachrichten je Partnerpaar absichern; LAN-Weg nur mit Kopplung (Opus)
- [ ] **Webseite + Client** – Nexus-Konto nur mit Nachweis, dass das VRChat-Konto einem gehört; 18+ nur über das eigene Webseiten-Profil, App meldet kein Alter mehr (Opus)
- [ ] **Webseite + Server** – Server-Aktionen aus dem Admin (z. B. SSH-Schlüssel) nur mit erneuter Anmeldung + 2FA, Agent-Aufträge enger fassen (Opus)
- [ ] **Server** – automatisches Update nur aus signierten Ständen; Dienste unter getrennten Benutzern; Docker-Ports nicht an der Firewall vorbei; FTP nur verschlüsselt; Backups verschlüsselt (Opus)
- [ ] **Client + D2 Nexus** – Updates mit eigener Signaturprüfung; Release-Workflow nur von festgelegten Zweigen; Content-Security-Policy im App-Fenster; Electron auf eine unterstützte Version (Opus)
- [ ] **Webseite** – Sicherheits-Header zentral (CSP, frame-ancestors, HSTS, Permissions-Policy), CSRF-Token statt nur Herkunftsprüfung, SSRF-Schutz für alle Abrufe, 18+-Seiten nur mit Verified 18+, keine 18+-Auskunft über fremde IDs (Opus)
- [ ] **Discord-Bot** – Rollen im Dashboard nur unterhalb der eigenen höchsten Rolle vergeben; Rechte-Zwischenspeicher kürzer (Opus)
- [ ] **Uhr/Handy** – LAN-Verbindungen verschlüsselt, Schlüssel nicht in der Adresse, Kopplung absichern (Opus)

## Geklärt (29.11.2026)

- Umzug auf ein neues Gerät mit einem Klick: schon fertig – entfällt.
- Automatische Updates am Desktop: schon drin – entfällt.
- Plugins 2.0: Weiterentwicklung des Plugin-Marktplatzes.
- Statistik-Center: bleibt wie geplant.
- Hilfe: als Wiki auf der Webseite (mehrsprachig).
- Mandanten: möglich, Rahmen wird vor Beginn festgelegt.

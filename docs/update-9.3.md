# Update 9.3 – Plan

Ziel: die offenen Punkte des Roadmap-Blocks 9.0 („Kreativ“) umsetzen, die weder schon ausgeliefert noch für 9.2 vorgesehen sind.

Quellen: Roadmap-Block 9.0 (Webseite), `docs/BACKLOG.md` (Abschnitt 9.2), `apps/vrc-nexus/README.md` (New in 9.0.0 / 9.1.0). Nicht in 9.3: 10.0 („Nexus OS“), Ideen-Pool, Webseite-2.0-Phasen (keine Version).

Format: `- [ ] **Bereich** – Beschreibung`, Tag in Klammern = empfohlenes Helfer-Modell nach CLAUDE.md (Haiku = mechanisch, Sonnet = klar umrissenes Feature mit Tests, Opus = Entscheidung, Sicherheit, Auth, Lizenz, Design, Cross-Repo).

## 🖥 Client (13)

- [ ] **Client** – Creator-Studio: Avatar-Parameter, Menüs und OSC-Funktionen visuell planen und testen (Opus)
- [ ] **Client** – Welt-Statistiken für eigene Welten (Besuche, Favoriten, Trends, Spitzenzeiten) (Sonnet)
- [ ] **Client** – Avatar-Test-Bank: Presets, Ausdrücke und Parameter automatisch durchspielen (Sonnet)
- [ ] **Client** – Unity-Werkzeuge 2.0: Nexus-Funktionen per Klick in Avatar und Welt einbauen (Sonnet)
- [ ] **Client** – Foto-Studio: Kamera-Fahrten, Serienbilder und Bearbeitung im Client (Opus)
- [ ] **Client** – Welt-Planer: Treffen in eigenen Welten mit Statistik (Sonnet)
- [ ] **Client** – Avatar-Galerie mit Vorschau, Tags und Notizen (Sonnet)
- [ ] **Client** – Shader- und Leistungs-Check für Avatare (Sonnet)
- [ ] **Client** – Ausdrucks-Rekorder: Gesichtsausdrücke als Preset (Sonnet)
- [ ] **Client** – OSC-Szenen teilen mit Vorschau (Opus, Import fremder Inhalte = Sicherheit)
- [ ] **Client** – Stream-Werkzeuge: Szenen, Overlays und Alerts aus einer Hand (Sonnet)
- [ ] **Client** – Video-Clips der letzten Minuten auf Knopfdruck (Sonnet)
- [ ] **Client** – Musik-Visualisierung für Avatare über OSC (Sonnet)

## 🌐 Webseite (16)

- [ ] **Webseite** – Marktplatz 2.0: Plugins, Widgets, Themes, Automationen und Szenen an einem Ort (Opus)
- [ ] **Webseite** – Creator-Seiten mit Portfolio, Aufträgen und Warteliste (Opus)
- [ ] **Webseite** – Poster 2.0: Zeitplan-Kalender, Statistiken, Freigaben für Gruppen (Opus)
- [ ] **Webseite** – Wettbewerbe und Game-Jams mit Abstimmung (Opus)
- [ ] **Webseite** – Unterstützer-Modell für Creator (Links zu eigenen Shops, keine Provision) (Opus)
- [ ] **Webseite** – Portfolio-Galerie mit Kategorien (Sonnet)
- [ ] **Webseite** – Auftrags-Board für Avatare, Welten und Kunst (Opus)
- [ ] **Webseite** – Tutorial-Bereich mit Videos und Schritten (Sonnet)
- [ ] **Webseite** – Asset-Sammlung mit Lizenz-Hinweisen (Opus)
- [ ] **Webseite** – Kollaborations-Suche (Leute für Projekte finden) (Opus)
- [ ] **Webseite** – Showcase-Seite mit wöchentlichen Highlights (Sonnet)
- [ ] **Webseite** – Statistiken für Creator-Seiten (Sonnet)
- [ ] **Webseite** – Newsletter für Creator-Neuigkeiten, Opt-in (Opus)
- [ ] **Webseite** – Gruppen-Dashboard für Moderatoren im Web (Bans, Rollen, Protokoll) (Opus)
- [ ] **Webseite** – VIP-Tafel 2.0: Abzeichen-Farben je Gruppe und Animationen (Sonnet)
- [ ] **Webseite** – Profil-Widgets im 4er-Raster frei anordnen (Sonnet)

## 🔞 NSFW-Major (16 offen)

- [ ] **🔞 NSFW-Major** – 🔞 *** (16 offene Punkte, Details nur intern) (Opus)

## Bewusst nicht in 9.3 (schon in 9.2)

- Voice 2.0 über Mumble (Sprachräume, Push-to-Talk, Rauschunterdrückung)
- Eigenes Profil bearbeiten (VRChat-Dialog „Edit Profile“)
- Öffnung & Föderation (Fediverse, geräteübergreifender Einstellungs-Abgleich, Mehrsprachigkeit)
- Android 2.0 (Push ohne Google, Sprachanrufe, Offline-Abgleich)
- Webseite: WoltLab-Profilfeld, Online-Box, Kopplung mit dem Nexus-Konto, öffentliche Profilseiten
- Aus 9.1 verschoben: Kachelgrößen der Community-Seiten (Seiten-Schlüssel vereinheitlichen)
- Aus 9.1 verschoben: „Anpassen“ und Layout-Modus zusammenführen
- Aus 9.1 verschoben: ein Hauptknopf je Karte

## Bereits ausgeliefert (aus Roadmap 9.0 ausgenommen)

- Webseite: Event-Seiten mit Anmeldung, Erinnerung und Kalender-Export (laut README 7.0.0 vorhanden)

## Unsicher

- **Client – Live-Untertitel als Overlay für Streams:** Live-Untertitel sind laut README vorhanden (Voice); unklar, ob das Stream-Overlay fehlt.
- **Client – Vorlagen-Sammlung für Chatbox, Overlays und Tasten:** Chatbox-Vorlagen gibt es seit 6.4.0; Overlay- und Tasten-Vorlagen nicht belegt.
- **Client – Offline-Modus mit Zwischenspeicher für Freunde, Welten und Avatare:** Offline-Modus gibt es auf Android (7.x); Umfang am Desktop unklar. Überschneidung mit 9.2 (Android 2.0, Offline-Abgleich).
- **Webseite – Creator-Verifizierung mit Abzeichen:** Creator-Rolle und Abzeichen existieren (8.4.0); ob ein Verifizierungsablauf gemeint ist, unklar.
- **Webseite – Bewertungen und Erfahrungsberichte:** Bewertungen für Welt- und Avatar-Steckbriefe existieren (7.2.2); ob Creator und Assets gemeint sind, unklar.
- **🔞 NSFW-Major:** zwei Punkte sind möglicherweise teilweise ausgeliefert; nur intern im 🔞-Changelog prüfbar.
- **Fest geplant – Ubuntu Touch Version (Android-Ableger):** ohne Version in Roadmap.php, nicht eingeplant.
- **Webseite 2.0 (Phasen 0–4):** keine Version genannt, daher nicht übernommen. „Poster 2.0“ steht schon in 9.0 (Webseite) und ist oben enthalten; falls Phase 3 gemeint ist, zusammenlegen.

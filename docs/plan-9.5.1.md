# Plan 9.5.1 – Tanz-Studio, Weg 1 (live über OSC-Tracker)

Stand 29.11.2026. Grundlage: `docs/BACKLOG.md` (9.5), `docs/research-9.5-tanzstudio.md`. Basis-Zweig: `work/9.4` (nach dem 9.4-Release), Integrations-Zweig `work/9.5.1`.
Eigener Code; fremde Projekte (UnityMMDConverter, MMD6UnityTool, SAFullBodyIK, MMD4Mecanim) nur zum Verstehen, im Code als „studiert“ vermerkt. MMD4Mecanim wird nie eingebunden.

## Ziel
VRC Nexus spielt eine MMD-Tanzdatei (.vmd) live ab: Hüfte, Brust, Füße, Knie und Ellbogen gehen als OSC-Tracker an VRChat (nur VR), Kopf und Hände bleiben bei dir. Die Musik läuft synchron, zusätzlich auf ein virtuelles Mikrofon, damit andere sie hören. Panik und Stopp beenden alles sofort.

## Bausteine und Schnittstellen (vorab festgelegt, damit parallel gearbeitet werden kann)

1. **VMD-Leser** `backend/vmd.js`
   - `parseVmd(buf) → { header, model, bones[{name, frame, pos[3], rot[4], interp[64]}], morphs[{name, frame, weight}], cameras[…], extra }` – Shift-JIS-Namen, strenge Längenprüfung, Grenzen (Dateigröße, Anzahl).
   - `sampler(vmd) → { duration, bonesAt(t) → Map(name → {pos, rot}) }` – MMD-Bézier je Kanal (X, Y, Z, Rotation), Slerp, 30 fps, keine Extrapolation.
2. **Skelett und Tracker** `backend/dance.js`
   - eigenes MMD-Standardskelett (Ruhelage-Versätze, Eltern-Kette inkl. センター/グルーブ/上半身/下半身/足/ひざ/足首, Arm-Kette), Vorwärts-Kinematik, Bein-IK aus 足ＩＫ/つま先ＩＫ (eigener CCD-Löser mit Knie-Grenzen).
   - Umrechnung MMD → Unity/VRChat (Maßstab 0,08 × Körpergröße, Achsen gespiegelt), Kalibrierung (Größe, Spiegeln, Drehung/Standort im Spielbereich, Bodenhöhe).
   - Ausgabe bis 8 Tracker: `/tracking/trackers/1…8/position|rotation` (Meter, Euler Z-X-Y), wählbar welche (Standard: Hüfte, Brust, 2 Füße, 2 Knie, 2 Ellbogen = 8).
   - Wiedergabe: Start/Pause/Stopp, Tempo 50–150 %, Schleife, Abschnitt A–B, Senderate 30–90 Hz, sanftes Ein-/Ausblenden (1 s) beim Start und Ende.
   - **Sicherheit:** Stopp, Panik (`nsfw.panic`), Spielzeug-Stopp und das VR-Handmenü beenden den Tanz sofort (letzte Nachricht: Tracker loslassen). Nur in VR (SteamVR-Helfer meldet aktiv, sonst Hinweis); am Handy nicht verfügbar.
3. **Musik und virtuelles Mikro** `renderer/js/nexus-dance-audio.js` (+ kleine Backend-Einstellungen)
   - Musik-Datei (mp3/ogg/wav/m4a) lokal, Taktgeber für die Bewegung (Bewegung folgt der Musik-Uhr, nicht umgekehrt).
   - Zweiter Ausgang auf ein wählbares Gerät (z. B. virtuelles Audiokabel) mit eigener Lautstärke, Versatz-Regler (−500…+500 ms), optional eigene Stimme dazu (Mikro aus den 9.3-Audio-Einstellungen, eigene Lautstärke).
   - Mithören auf dem eigenen Ausgang bleibt getrennt regelbar. Hinweis: VRChat-Mikro ist sprachoptimiert; Musikrechte liegen bei der Person.
4. **Oberfläche** `renderer/js/nexus-dance.js` – Seite „💃 Tanz-Studio“ (Werkzeuge), 4-Spalten-Raster
   - Dateien laden (VMD + Musik), Vorschau als Strichfigur (Canvas, von vorne/seitlich), Zeitleiste mit Abspielkopf, Tempo, Schleife, Spiegeln, Größe, Tracker-Auswahl, Kalibrieren („stell dich hin, drück Start“), großer Stopp-Knopf.
   - Panik bleibt immer sichtbar. Texte Deutsch (+ en/fr/ja in i18n).

## Helfer (Routing nach CLAUDE.md)

| Name | Modell | Aufgabe | Warum dieses Modell |
|---|---|---|---|
| `vmd` | Sonnet | VMD-Leser + Bézier-Sampler + Tests (die drei Beispiel-Dateien der Besitzerin + erzeugte Testdateien) | klar umrissen, messbar |
| `dance` | Opus | Skelett, Vorwärts-Kinematik, Bein-IK, Tracker-Umrechnung, Kalibrierung, Wiedergabe-Motor, Panik/Stopp-Anbindung | Mathe- und Sicherheits-Urteil, kein externer Prüfstein |
| `audio` | Sonnet | Musik-Uhr, zweiter Ausgang aufs virtuelle Mikro, Lautstärken, Versatz, Stimm-Mix, Anbindung an 9.3-Audio | klar umrissen, testbar |
| `ui` | Sonnet | Tanz-Studio-Seite, Strichfigur-Vorschau, Zeitleiste, Layout-Sweep | UI mit Audit prüfbar |

Reihenfolge: `vmd`, `dance`, `audio` und `ui` starten gleichzeitig mit den festen Schnittstellen oben (`dance` und `ui` nutzen bis zur Zusammenführung einen kleinen Platzhalter-Sampler). Danach führt der Lead zusammen, testet (npm test, Layout-Sweep, Android-Build ohne Tanz-Funktion) und prüft mit einem OSC-Mock, dass Tracker-Werte plausibel sind (Füße am Boden, Hüfte ≈ 0,9–1,0 m bei 1,7 m Größe, keine Sprünge).

## Abnahme
- Alle drei Beispiel-Dateien lesen ohne Fehler; Kamera- und Stuhl-Datei werden erkannt (Weg 1 nutzt nur Knochen, Kamera/Requisite → 9.5.2).
- Tracker-Strom mit 60 Hz über eine Minute ohne Sprünge > 15 cm zwischen zwei Bildern (außer echte Sprünge in der Bewegung).
- Musik und Bewegung bleiben über 3 Minuten synchron (Abweichung < 20 ms gegen die Musik-Uhr).
- Stopp/Panik: innerhalb eines Bildes keine Tracker-Nachrichten mehr, Musik aus, virtuelles Mikro still.
- Test am echten Headset: durch die Besitzerin (Tracker-Haltung, Höhe, Ton für andere).

## Was die Besitzerin braucht
- Für andere hörbare Musik: ein virtuelles Audiokabel (z. B. VB-CABLE) installieren und in VRChat als Mikrofon wählen.
- In VRChat: OSC an, für Tracker ggf. „OSC-Tracker“ in den Kalibrierungs-Optionen.

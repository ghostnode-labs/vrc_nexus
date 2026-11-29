# Plan 9.5.2 – Tanz-Studio, Weg 2 (Konverter für Unity und MMD-Station)

Stand 29.11.2026. Grundlage: `docs/BACKLOG.md` (9.5), `docs/research-9.5-tanzstudio.md` (Abschnitt 7 und Ergänzungen 1–5), 9.5.1 (`backend/vmd.js`, `backend/dance.js`). Basis-Zweig `work/9.5.1` (= Release 9.5.1), Integrations-Zweig `work/9.5.2`.
Eigener Code. MMD4Mecanim wird nie benutzt (seine Bedingungen verbieten VRChat). Fremde Projekte nur als Referenz, im Code als „studiert“ vermerkt.

## Entscheidung: wie ein Humanoid-Clip entsteht
Humanoid-Clips speichert Unity als „Muskel“-Kurven, die nur mit dem Skelett des Ziel-Avatars sauber berechnet werden können. Deshalb zwei Schritte, beide eigener Code:
1. **VRC Nexus** liest die VMD, backt Bein-IK und Finger in lokale Knochen-Drehungen (30 fps, Skelett aus 9.5.1) und schreibt eine Austausch-Datei `*.nexusdance.json` (Version, fps, Länge, Knochen→Humanoid-Name, Drehungen je Bild, Hüft-Position, Morph-Spuren, Kamera, Requisite, Credits).
2. **Unity-Werkzeug** (`apps/unity-tools`, Editor-C#) lädt die Datei, setzt die Pose Bild für Bild auf den gewählten Avatar und nimmt sie mit Unitys `HumanPoseHandler` als echten Humanoid-Clip auf (passend für jeden Avatar). Kamera, Requisite und Morphs entstehen dort als normale Kurven.

## Ergebnis
- **Tanz:** Humanoid-Clip inkl. Finger, Bein-IK eingebacken, Hüfte „Bake Into Pose“, Schleife aus.
- **Gesicht:** Morphs → Blendshapes über eine Zuordnungs-Tabelle (JP/EN, editierbar), Ziel-Mesh wählbar, Werte 0–1 begrenzt, je Ausdruck nur eine Sprache, Warnung bei doppelten Formen.
- **Kamera:** 3-Ebenen-Rig (Ziel → „Distance“ 180° um Y → Kamera mit FOV) als Clip; zusätzlich als Kamerafahrt für das Foto-Studio der App (VRChat-Kamera).
- **Requisite:** VMD einer Requisite (z. B. Stuhl) → Objekt-Animation.
- **Export-Profil „MMD-Station (Welt)“:** je Position Clip + Controller (State „Motion“, Tracking-Steuerung an/zurück), Kamera-Controller, Musik, `credits.txt`; Optionen Write Defaults an/aus, Augen-/Kiefer-Kurven weglassen, keine Gesture-Layer-Steuerung.
- **Eigene schlanke Station** (UdonSharp): Start über Serverzeit mit Nachstarten für Spätere, Augenhöhe setzen und zurücksetzen, Tracking sicher zurückgeben (auch beim Verlassen) + „Steuerung zurück“-Knopf.

## Helfer (sparsam, 3 statt 8)

| Name | Modell | Aufgabe |
|---|---|---|
| `bake` | Opus | App: IK-/Finger-Einbacken, Austausch-Format `nexusdance.json` (Doku + Prüfung), Export-Karte im Tanz-Studio, Morph-Zuordnung + Kamera/Requisite in die Datei, Kamerafahrt fürs Foto-Studio |
| `unity` | Opus | `apps/unity-tools`: Import-Fenster (HumanPoseHandler-Aufnahme, Morph-/Kamera-/Requisiten-Kurven), Export-Profil „MMD-Station“, UdonSharp-Station (Sync, Höhe, Tracking-Rückgabe), Doku |
| — | Lead | Format festlegen, zusammenführen, Tests, Release |

Kein Unity und kein .NET in der Cloud: C# wird nur sorgfältig geschrieben und mit Tests auf der App-Seite (Format) abgesichert; Kompilieren und Ausprobieren in Unity macht die Besitzerin.

## Abnahme
- Die Tanzdatei der Besitzerin ergibt eine gültige `nexusdance.json` (Schema-Test, Füße am Boden wie in 9.5.1, keine Sprünge).
- Kamera-Datei → Rig-Werte plausibel (Abstand, FOV), Requisite → 3 Schlüssel richtig.
- Morphs nie über 1, Doppelte gemeldet.
- In Unity (Besitzerin): Import auf einen Avatar, Clip läuft, Station startet synchron, Tracking kommt zurück.

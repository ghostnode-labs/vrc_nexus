# 🔞 9.9 – offene 18+-Roadmap-Punkte (intern, nicht öffentlich verlinken)

Stand 12.12.2026. Quelle: `ghostenode/Roadmap.php`, Gruppen „🔞 NSFW-Major“ (6.0 – 10.0) und „5.8 – 🔞 NSFW 2.0“,
Status laut `$rm_default` (fehlt ein Eintrag, gilt „planned“). Die drei Punkte von 5.8 stehen schon auf „done“.
Details zu Funktionen stehen nur in `apps/vrc-nexus/backend/CHANGELOG-NSFW.md`; öffentlich nur „🔞 ***“.

Feste Regeln für alles hier: nur Verified 18+ + NSFW-Schalter (ein Tor: `nsfw.need()` / `nc_need_nsfw()`), nie im Privat-Modus,
Panik = 18+-Inhalte und -Werkzeuge aus, Stop = Geräte stoppen, Safeword überall, Einverständnis (9.4-Zentrale), keine Minderjährigen,
alles Intime lokal bzw. Ende-zu-Ende, keine US-Cloud.

Legende: **A** = schon umgesetzt (Roadmap-Status war veraltet) · **B** = in 9.9 gebaut · **E** = braucht Entscheidung der Besitzerin ·
**G** = zu groß / sicherheitskritisch für dieses Paket.

## 6.0 – NSFW-Major

| # | Punkt (Roadmap) | Stand | Einschätzung |
|---|---|---|---|
| 1 | Neue Schnittstellen für weitere Geräte und Inhalte | A | Funscript, Wearables (8.0.16), Musik/Audio, Welt-Brücke, Plugin-Schnittstelle (9.4) |
| 2 | Grenzen-Profil zum Teilen – beim Anfragen automatisch verglichen | **B** | Teilen gab es (7.3.2); neu: Vergleich der mitgeschickten Grenzen-Vorschau mit dem eigenen Grenzen-Profil – rein lokal in der App |
| 3 | 18+-Bereich auf der Webseite: Anfragen, Grenzen und Vorlagen im Browser | A | Anfragen, Grenzen-Vorschau, Vorlagen, Paar-Profile in Nexus Web; das eigene Grenzen-Profil bleibt bewusst lokal/E2E (9.4) |
| 4 | Großes 18+-Update: einheitliche Oberfläche und Einstellungen | A | 18+-Zentrale + gemeinsame Grenzen (9.4), Unterseiten im Menü (9.3) |
| 5 | Szenen-Editor mit Zeitleiste, Stufen und Pausen | **B** | Baukasten hatte Schritte/Pausen/Runden; neu: Zeitleiste über alle Runden (Stärke je Stufe inkl. Steigerung, Pausen), Laufmarke, Schritt duplizieren/nach unten |

## 7.0 – NSFW-Major

| # | Punkt | Stand | Einschätzung |
|---|---|---|---|
| 6 | Gemeinsame Szenen für Paare und Gruppen, synchron über mehrere Geräte | G | braucht ein neues signiertes Szenen-Protokoll über die vorhandene Partner-Kopplung (9.4-Schlüssel) + Latenz-Ausgleich (8.0.14); Sicherheits-Review (Opus) nötig – nicht ohne E2E/Pairing gebaut |
| 7 | Gruppen-Szenen mit Rollen und gemeinsamer Steuerung (wip) | G | wie 6, zusätzlich Rollen-/Rechte-Modell je Gruppe; Basis (Gruppen-Safeword, Vertrauensliste mit Recht „Szenen“) gibt es |
| 8 | Vertrauens-Stufen für Partner | A | Vertrauensliste Partner / Vertraut / Bekannt mit Rechten (7.3.0) |
| 9 | Private Medien-Ordner je Club, verschlüsselt | E/G | braucht E2E-Gruppenschlüssel je Club (Schlüsselverteilung bei Ein-/Austritt) und Speicher auf dem eigenen Server; Entscheidung: Speicherplatz/Grenzen, wer moderiert verschlüsselte Inhalte (Meldeweg ohne Klartext?) |
| 10 | Moderations-Werkzeuge speziell für 18+-Clubs | E | Club-Moderation 18+ mit eigenem Team gibt es (7.3.2); welche zusätzlichen Werkzeuge gewünscht sind (Altersprüfungs-Log, Sperren über Clubs hinweg?) muss die Besitzerin festlegen |
| 11 | Nachbesprechung (Feedback) nach Gruppen-Szenen | **B** | lokale, verschlüsselte Nachbesprechung (gut / ändern / Grenzen anpassen / Stimmung) nach jeder Szene; teilen nur bewusst als Text, nie automatisch |

## 9.0 – NSFW-Major

| # | Punkt | Stand | Einschätzung |
|---|---|---|---|
| 12 | Werkzeuge für 18+-Creator (Avatar-Systeme prüfen und testen) | A | Avatar-Check (9.3) |
| 13 | Eigene 18+-Szenen und Vorlagen im Marktplatz – nur freigeschaltet sichtbar | A | Vorlagen-Bibliothek (7.3.2) + Packs (9.3); ein Plugin-Marktplatz-Eintrag für 18+ wäre E (Marktplatz ist öffentlich) |
| 14 | Kompatibilitäts-Liste für Avatar-Systeme und Geräte | A | 9.3 |
| 15 | Kompatibilitäts-Tests für 18+-Avatar-Systeme | A | 9.3 |
| 16 | Vorlagen für 18+-Avatar-Menüs | A | 9.3 |
| 17 | Creator-Bereich nur für 18+-Inhalte mit Altersprüfung | A | Kreativ-Werkzeuge hinter dem Tor (9.3) |
| 18 | Bewertungen für 18+-Assets (nur freigeschaltet) | A | 1–5 Sterne in der Vorlagen-Bibliothek (7.3.2) |
| 19 | Muster- und Szenen-Packs von Creators | A | 9.3 |
| 20 | Hinweise zu Plattform-Regeln für Creator | A | 9.3 |
| 21 | Vorschau ohne Inhalte für nicht Freigeschaltete | A | 9.3 (neutrale Sperr-Karte) |
| 22 | Melde-Werkzeuge für Creator | **B** | lokal sperren gab es (9.3); neu: Online-Meldeweg für Vorlagen der Bibliothek (Gründe, Moderations-Warteschlange, automatisches Zurückhalten nach 3 Meldungen) |
| 23 | Lizenz-Hinweise für 18+-Assets | **B** | Lizenz je Vorlage (frei anpassen / nur privat / mit Namensnennung / nicht weitergeben), Anzeige in App und Nexus Web |
| 24 | Test-Modus ohne echte Geräte | A | 9.3 |
| 25 | Muster am Musik-Takt ausrichten | A | 9.3 |
| 26 | Profile je Partner für Verlauf und Grenzen | A | 9.3 |
| 27 | Muster aus einer Aufnahme erzeugen und nachbearbeiten | A | 9.3 |

## 10.0 – NSFW-Major

| # | Punkt | Stand | Einschätzung |
|---|---|---|---|
| 28 | Ein durchgehendes 18+-Erlebnis über alle Geräte | A | 9.4 (E2E-Abgleich, nur „sicherer“ automatisch) |
| 29 | Privatsphäre zuerst: verschlüsselt und auf Wunsch nur lokal | A | 9.4 |
| 30 | Einheitliche 18+-Einstellungen für App, Uhr, Handy und Webseite | A | 9.4 |
| 31 | Alles Intime auf Wunsch nur lokal | A | 9.4 „streng lokal“ |
| 32 | Ein-Klick-Privat für alle Geräte | A | 9.4 |
| 33 | Gemeinsame Grenzen über alle Funktionen | A | 9.4 |
| 34 | Neue Schnittstellen über Plugins (geprüft) | A | 9.4 Plugin-Rechte |
| 35 | Sicherheits-Prüfung für alle 18+-Funktionen | A | 9.4 Selbsttest |
| 36 | Klare Erklärungen und Einverständnis überall | A | 9.4 |
| 37 | Export und Löschung aller 18+-Daten | A | 9.4 (`.gn18`, `daten18.php`) |
| 38 | Langzeit-Pflege: Geräte-Updates und Kompatibilität | A | 9.4 Geräte-Kompatibilität |
| 39 | Community-Regeln für 18+ an einem Ort | A | 9.4 `regeln18.php` |

## Was in 9.9 gebaut wird (B)

- **#2 Grenzen-Vergleich** – App: `nsfwx_limits_compare` (nsfwsafe.js) vergleicht den Text einer Grenzen-Vorschau mit dem eigenen
  Profil (gleiche Bezeichnung, ohne Groß-/Kleinschreibung): 💚 beide Ja, 💛 einer Vielleicht, 🚫 Ja ↔ Nein. Nichts geht an den Server,
  nichts wird gespeichert; nicht im Privat-Modus; ohne Freigabe gesperrt. Knopf im 18+-Anfragen-Eingang.
- **#5 Zeitleiste** – `renderer/js/scene-timeline.js` (reine Rechnung, auch im Test geladen) + SVG-Zeitleiste im Szenen-Baukasten
  (Stärke je Stufe nach der gleichen Formel wie `Scenes.level`, Pausen, Runden-Trenner, Laufmarke der laufenden Szene).
- **#11 Nachbesprechung** – App: `nsfwt_debrief_*` (nsfwcare.js), verschlüsselt in `nsfw_care` (fällt damit unter 18+-Export/Löschen
  und „streng lokal“), höchstens 100 Einträge, automatisches Löschen nach 90 Tagen; nach Szenen-Ende / Safeword vorgemerkt.
- **#22 Melden** + **#23 Lizenz** – Webseite: `inc/modules/adult99.php` (eigenes Schema-Flag, additiv, SQLite + MySQL),
  Aktionen `tpl_report`, `tpl_license`, `tpl_reports` (Mods); `nexus-adult.js` in App und Webseite zeigt Lizenz und „⚑ Melden“.

## Texte

Die neuen Texte sind reine Bedien-Texte (Knöpfe, Auswahl, Hinweise zu Sicherheit/Lizenz) – keine Prosa für 18+-Bereiche im Sinne der
Regel „Texte für 18+-Bereiche“; daher kein Grok-Prompt nötig. Sollte die Besitzerin dort Prosa wünschen (z. B. Einleitung der
Nachbesprechung), bitte nach der Webseiten-Regel mit festen Schlüsseln nachrüsten.

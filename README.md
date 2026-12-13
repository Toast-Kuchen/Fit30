# Fit30 – 30-Tage-Training

Installierbare Web-App (PWA) für ein 30-Tage-Ganzkörpertraining ohne Geräte. iPhone-first, offline lauffähig, deutsche Oberfläche, keine Registrierung, keine Cloud, kein Tracking: Alle Daten bleiben auf dem Gerät.

Live: https://toast-kuchen.github.io/Fit30/ (GitHub Pages aus `main`; öffentliches Repo – keine Geheimnisse committen)

Version 1.10.0 (`VERSION` in `index.html`, sichtbar unter „Mehr“), Cache `fit30-v22`.

## Was die App kann

- Fünf Programme, eines ist aktiv. Die Startseite (seit 1.7.0 neu gestaltet) zeigt oben das Datum und alle Programme als kleine Karten mit eigener Farbe und eigenem Symbol (Stand, Stufe, Fortschrittsbalken), darunter eine große Heute-Karte in der Farbe des aktiven Programms: Tag, Dauer, Übungszahl und Runden als Chips, eine Vorschau der ersten drei Übungen und der Startknopf; darunter drei Kennzahlen (Einheiten, noch offen, nächste Ruhe) und die Wochenleiste mit Häkchen für erledigte Tage. Die untere Leiste schwebt mit abgerundeten Ecken über dem Inhalt. Antippen einer Programmkarte öffnet das Programm, ein neues führt zur Wahl des Levels. Gewechselt wird nur dort, nicht unter „Mehr“. Kalender, Verlauf und Mehr (seit 1.8.0) tragen oben den Programmkopf mit Symbol und Farbe, der Kalender eine Legende, der Verlauf Kennzahlen und Statussymbole (✓ absolviert, ! unvollständig, – abgebrochen), und im Training liegt die Animation auf einer Karte. Die Programme: **Fit30** (Ganzkörper), **Bauch & Rumpf**, **HIT Ganzkörper**, **Beine & Gesäß** (seit 1.9.0) und **Rücken & Schultern** (seit 1.10.0). Fit30 und Bauch & Rumpf haben 30 Tage mit 24 Trainingstagen und 6 Ruhetagen (Fit30: Tag 5, 9, 13, 18, 22, 27; Bauch & Rumpf: Tag 5, 10, 15, 20, 25, 30), HIT 13 Trainingstage in 30 Tagen, dreimal pro Woche mit einem Ruhetag dazwischen (Tag 1, 3, 5, 8, 10, 12, 15, 17, 19, 22, 24, 26, 29), Beine & Gesäß 15 Trainingstage jeden zweiten Tag (Tag 1, 3, 5 … 29), Rücken & Schultern 26 Trainingstage mit Ruhetagen an Tag 7, 14, 21 und 28. Jedes Programm hat drei Level und seinen eigenen Fortschritt; ein neues Programm startet nach der Wahl des Levels. Pro Kalendertag zählt ein Training, egal in welchem Programm.
- Fit30: eine Einheit besteht aus 13 Abschnitten mit Pausen (Anfänger 10:40 Minuten, Fortgeschritten 12:50 Minuten, Profi 22:20 Minuten mit zwei Runden). Bauch & Rumpf: 12 Abschnitte (Toter Käfer, Curl-up nach McGill, Umgekehrter Crunch, Fahrrad-Crunch, Beckenheben, Seitstütz links und rechts, Vogel-Hund, Superman-Rudern, Unterarmstütz, Bergsteiger, Russischer Twist) mit je 30 s Arbeit und 20 s Pause, Anfänger 9:40 Minuten (1 Runde), Fortgeschritten und Profi 20:20 Minuten (2 Runden, Profi mit schwereren Varianten). HIT Ganzkörper: 12 Abschnitte (Hampelmann, Schnelle Kniebeuge, Liegestütz, Bergsteiger, Ausfallschritt im Wechsel, Burpee, Kniehebelauf, Hampelmann im Stütz, Skater, Fahrrad-Crunch, Seitstütz links und rechts) mit 30 s Arbeit, 10 s Pause und 90 s Pause zwischen den Runden, Anfänger 7:50 Minuten (1 Runde), Fortgeschritten 17:10 Minuten (2 Runden), Profi 26:30 Minuten (3 Runden, schwerere Varianten mit Sprüngen); vor dem ersten Start erscheint ein Gesundheitshinweis, den man lesen muss. Beine & Gesäß: 13 Abschnitte (Kniebeuge, Beckenheben, Ausfallschritt rückwärts, Wadenheben, Seitlicher Ausfallschritt, Good Morning, Aufstieg auf Stuhl links und rechts, Wandsitz, Seitliches Beinheben links und rechts, Einbeinstand links und rechts) mit 30 s Arbeit und 20 s Pause, Anfänger 10:30 Minuten (1 Runde), Fortgeschritten 12:40 Minuten (40 s, 1 Runde), Profi 22:00 Minuten (2 Runden, schwerere Varianten); es braucht einen stabilen Stuhl und eine freie Wand. Rücken & Schultern: 11 Abschnitte (Katze-Kuh, Vogel-Hund, Superman-Rudern, Y-T-W-Heben, Brustöffner links und rechts, Beckenheben, Seitstütz links und rechts, Wandengel, Good Morning) mit 30 s Arbeit und 20 s Pause, Anfänger 8:50 Minuten (1 Runde), Fortgeschritten 10:40 Minuten (40 s, 1 Runde), Profi 18:40 Minuten (2 Runden, schwerere Varianten); es braucht eine freie Wand und einen weichen Boden. Ein Timer führt durch die Einheit, mit Tönen, Vibration und Animation der Übung. Jede Übung zeigt im Training eine Kurzbeschreibung (bei der Pause die der nächsten Übung). Alle Übungen haben deutsche Namen; es gibt keine erleichterten Varianten, nur die normale Übung und schwerere Stufen.
- Drei Fitnesslevel sind Startpunkte auf einer gemeinsamen Leiter. Fit30: Anfänger (normale Übung, 30 s, 1 Runde), Fortgeschritten (normale Übung, 40 s, 1 Runde) und Profi (schwerere Variante, 30 s, 2 Runden). Bauch & Rumpf: Anfänger 30 s und 1 Runde, Fortgeschritten 30 s und 2 Runden, Profi schwerere Variante, 30 s und 2 Runden. HIT: Anfänger 1 Runde, Fortgeschritten 2 Runden, Profi 3 Runden mit schwereren Varianten; die Arbeitsdauer bleibt fest bei 30 s, gesteigert wird erst über die Runden, dann über Tempo- und Sprungvarianten. Beine & Gesäß: Anfänger 30 s und 1 Runde, Fortgeschritten 40 s und 1 Runde, Profi schwerere Variante, 30 s und 2 Runden. Rücken & Schultern ebenso (Anfänger 30 s und 1 Runde, Fortgeschritten 40 s und 1 Runde, Profi schwerere Variante, 30 s und 2 Runden). Nach jeder Einheit gibt der Nutzer Rückmeldung (Gesamteindruck, Technik, Schmerzen); daraus passt die App die Belastung an: „Zu leicht“ + „Sauber“ steigert bei jeder Einheit, „Richtig“ + „Sauber“ bei jeder zweiten, „Zu schwer“ oder unsaubere Technik senkt. Ist alles am Maximum, bleibt die Stufe stehen.
- **Steigerung mit Runden:** zuerst steigt die Dauer je Übung bis 40 s (jede Steigerung nimmt eine Gruppe von Übungen um 5 s weiter), dann kommt die zweite Runde dazu und die Dauer fällt auf 30 s zurück (60 s Pause zwischen den Runden), dann steigt die Dauer bis zur Obergrenze (45 s, Unterarmstütz und Seitstütz 60 s), dann folgt die schwerere Variante mit wieder 30 s. Ab Anfänger ist die zweite Runde nach 7 Einheiten („Zu leicht“) bzw. 14 Einheiten („Richtig“) erreicht. Der Abstieg kehrt die Schritte um.
- **Ein Tag zählt**, sobald mehr als die Hälfte der Übungen gemacht ist (eine Runde: 13 Übungen, mindestens 7; zwei Runden: 26 Übungen, mindestens 14; übersprungene zählen nicht). Sonst steht die Einheit als „unvollständig“ im Verlauf und der Tag bleibt offen.
- **Ein Training pro Kalendertag.** Ruhetage sind echte Tage: Nach Tag 4 erscheint am Folgetag „Ruhetag“, Tag 6 ist ab dem übernächsten Tag möglich. Es gibt kein festes Startdatum; ein ausgefallener Tag verschiebt nichts.
- Die Dauer im Verlauf ist die aktive Zeit (ohne Unterbrechungen).
- Kalender: Die Tagesansicht zeigt bei absolvierten Tagen die damals trainierte Belastung (Übung, Variante, Dauer, Runden, ausgelassene Übungen), bei kommenden Tagen den Plan mit dem heutigen Stand. Verlauf mit Kennzahlen, Export der Daten als JSON, Hell/Dunkel.
- Eine unterbrochene Einheit lässt sich fortsetzen.

## Installieren (iPhone)

Safari → Teilen → „Zum Home-Bildschirm“. Die installierte App hat einen **eigenen Speicher**; ein im Safari-Tab begonnener Stand erscheint dort nicht.

## Dateien

| Datei | Zweck |
|---|---|
| `index.html` | die ganze App (HTML, CSS, JavaScript in einer Datei) |
| `sw.js` | Service Worker (Offline-Betrieb, Updates) |
| `manifest.json` | App-Name, Farben, Icons |
| `icon-180.png`, `icon-192.png`, `icon-512.png` | Icons (Dateinamen **klein** schreiben, siehe unten) |
| `tests/run-tests.mjs`, `tests/fixtures/`, `package.json` | automatische Tests samt Altbestand für die Migrationstests (nur für die Entwicklung) |
| `CLAUDE.md` | Arbeitsregeln für die Weiterentwicklung mit Claude Code |

## Daten

IndexedDB, Datenbank `fit30` (Version 3): Store `kv` (`progress` = Fortschritt je Programm mit Runden `r`, `snd`, `theme`, `session` = laufende Einheit, `active` = aktives Programm, `legacy1` und `legacy2` = Sicherheitskopien der Stände vor Version 2 und vor Version 3) und Store `hist` (Einheiten mit Programm-, Einheits- und Übungs-IDs und Rundenzahl `rounds`). Pro Gerät, Browser und Adresse; keine Synchronisation. Beim ersten Start der neuen Version werden ältere Daten automatisch übernommen (Version 3 benennt die Übungen im Verlauf um und rückt die Variantenstufen nach unten, weil die erleichterten Varianten entfallen); schlägt das fehl, bleibt die alte Datenbank unverändert und die App zeigt einen Hinweis. Eine ältere App-Version kann eine Datenbank der Version 3 nicht mehr öffnen; vorher unter „Mehr“ exportieren.

Inhalte (Übungen, Einheiten, Programme) stehen als Datensätze im Kopf von `index.html`: eine Übung hat ID, Name, Typ, Varianten, Obergrenze und zwei Posen; eine Einheit ist eine Liste von Übungen mit Pausen; ein Programm ordnet jedem Tag Ruhe oder eine Einheit zu und legt die Progressionsgruppen, die Dauer (`min`, `base`, `step`), die Runden (`rounds`, `roundPause`, `r2at`) und die Startpunkte der drei Level fest. Programme: `fit30` und `bauch-rumpf`; jedes hat Beschreibung, Hinweis und eigene Startpunkte der Level. Seit 1.4.0 ist kein neuer Datenbankstand nötig: `active` und der Fortschritt weiterer Programme sind neue Schlüssel, bestehende Werte ändern sich nicht.

## Updates

Die App holt ihre Startseite bei bestehender Verbindung immer neu und hält eine Kopie für den Offline-Betrieb bereit. Ändert sich eine vorgeladene Datei (Icons, Manifest), muss die Cache-Nummer `V` in `sw.js` erhöht werden. Bei jeder Änderung `VERSION` in `index.html` und `version` in `package.json` zusammen anpassen.

**Wichtig bei Uploads vom iPhone:** iOS benennt Dateien teilweise mit Großbuchstaben in der Endung (`icon-180.PNG`). GitHub Pages unterscheidet Groß- und Kleinschreibung, die App findet solche Dateien dann nicht (und der Service Worker würde sich nicht installieren). Die Tests (S02 bis S04) melden das.

## Tests

```bash
npm ci
CHROME_PATH=/usr/bin/google-chrome npm test
```

46 Tests (6 statische, 40 im echten Chrome): Syntax, Manifest und Icons, Dateiliste des Service Workers, Versionsnummer, Dateiumfang, Start ohne Fehler, Installation des Service Workers, Offline-Start, 50-%-Regel, aktive Dauer, Progression (auch am Maximum, mit Runden und Abstieg), Einheit mit zwei Runden, Tagesansicht, deutsche Namen, Ruhetag-Logik (Monats-/Jahreswechsel, Sommerzeit), Startseite, Rückfrage bei unterbrochenem Training, abgebrochene Datenbank-Transaktion, Migration von Datenbank-Version 1 und 2 (echter Altbestand aus `tests/fixtures/v1-daten.json` und `v2-daten.json`, Sonderfälle, fehlgeschlagene Migration), Stimmigkeit des Datenmodells, Neustart, Level-Wechsel, Töne (Start, Ende, Trainingsende), Bauch & Rumpf (Aufbau, Dauer, Leiter), Programmauswahl und Programmwechsel (getrennter Fortschritt, ein Training pro Kalendertag), Programmübersicht auf der Startseite, Kurzbeschreibung jeder Übung im Training, HIT Ganzkörper (Aufbau, feste Dauer, Leiter, Gesundheitshinweis). Der Test-Webserver ahmt GitHub Pages nach (Unterpfad `/Fit30/`, Groß-/Kleinschreibung, `max-age=600`). Einzelne Tests: `FIT30_TEST_ONLY=S03,B02 npm test`.

## Nicht geprüft

Alle Tests laufen in Chrome (headless). Auf einem echten iPhone mit Safari ist bisher nichts automatisch geprüft (Ton, Bildschirm wach halten, Home-Bildschirm-Installation).

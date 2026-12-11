# Fit30 – 30-Tage-Training

Installierbare Web-App (PWA) für ein 30-Tage-Ganzkörpertraining ohne Geräte. iPhone-first, offline lauffähig, deutsche Oberfläche, keine Registrierung, keine Cloud, kein Tracking: Alle Daten bleiben auf dem Gerät.

Live: https://toast-kuchen.github.io/Fit30/ (GitHub Pages aus `main`; öffentliches Repo – keine Geheimnisse committen)

Version 1.0.1 (`VERSION` in `index.html`, sichtbar unter „Mehr“), Cache `fit30-v11`.

## Was die App kann

- 30 Tage: 24 Trainingstage und 6 Ruhetage (Tag 5, 9, 13, 18, 22, 27).
- Eine Einheit besteht aus 13 Übungen mit Pausen (zu Beginn 10:40 Minuten). Ein Timer führt durch die Einheit, mit Tönen, Vibration und Animation der Übung.
- Drei Fitnesslevel (Anfänger, Fortgeschritten, Profi). Nach jeder Einheit gibt der Nutzer Rückmeldung (Gesamteindruck, Technik, Schmerzen); daraus passt die App die Belastung an.
- Kalender, Verlauf mit Kennzahlen, Export der Daten als JSON, Hell/Dunkel.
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
| `tests/run-tests.mjs`, `package.json` | automatische Tests (nur für die Entwicklung) |
| `CLAUDE.md` | Arbeitsregeln für die Weiterentwicklung mit Claude Code |

## Daten

IndexedDB, Datenbank `fit30`: Store `kv` (Level, Fortschritt, Einstellungen, laufende Einheit) und Store `hist` (abgeschlossene und abgebrochene Einheiten). Pro Gerät, Browser und Adresse; keine Synchronisation.

## Updates

Die App holt ihre Startseite bei bestehender Verbindung immer neu und hält eine Kopie für den Offline-Betrieb bereit. Ändert sich eine vorgeladene Datei (Icons, Manifest), muss die Cache-Nummer `V` in `sw.js` erhöht werden. Bei jeder Änderung `VERSION` in `index.html` und `version` in `package.json` zusammen anpassen.

**Wichtig bei Uploads vom iPhone:** iOS benennt Dateien teilweise mit Großbuchstaben in der Endung (`icon-180.PNG`). GitHub Pages unterscheidet Groß- und Kleinschreibung, die App findet solche Dateien dann nicht (und der Service Worker würde sich nicht installieren). Die Tests (S02 bis S04) melden das.

## Tests

```bash
npm ci
CHROME_PATH=/usr/bin/google-chrome npm test
```

10 Tests (6 statische, 4 im echten Chrome): Syntax, Manifest und Icons, Dateiliste des Service Workers, Versionsnummer, Dateiumfang, Start ohne Fehler, Installation des Service Workers, Offline-Start. Der Test-Webserver ahmt GitHub Pages nach (Unterpfad `/Fit30/`, Groß-/Kleinschreibung, `max-age=600`). Einzelne Tests: `FIT30_TEST_ONLY=S03,B02 npm test`.

## Nicht geprüft

Alle Tests laufen in Chrome (headless). Auf einem echten iPhone mit Safari ist bisher nichts automatisch geprüft (Ton, Bildschirm wach halten, Home-Bildschirm-Installation).

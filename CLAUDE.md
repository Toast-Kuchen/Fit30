# CLAUDE.md – Fit30

30-Tage-Trainingsplan als installierbare Web-App (PWA), iPhone-first, offline lauffähig, deutsche Oberfläche.
Live: https://toast-kuchen.github.io/Fit30/ (GitHub Pages aus `main`, Ordner Wurzel; öffentliches Repo – keine Geheimnisse committen).
Version 1.1.0 (`VERSION` in `index.html`), Cache `fit30-v12`.

## Branches

- `main` ist der Standard-Branch und der aktuelle Stand. GitHub Pages veröffentlicht `main`, jeder Merge baut die Live-Seite neu.
- Neue Arbeit immer auf einem eigenen Branch von `main` (z. B. `claude/<thema>`), Änderungen per Pull Request. Nie direkt auf `main` committen oder pushen.
- Pull Requests werden über die REST-Schnittstelle geöffnet (`gh api`), nicht über `gh pr create`. Gemergt wird vom Nutzer.
- Erledigte Branches löschen macht der Nutzer auf GitHub (der Proxy der Cloud-Umgebung erlaubt kein Löschen).

## Technik

- Reines Vanilla-JS, kein Framework, kein Build-Schritt, keine Module. **Die ganze App steht in `index.html`** (CSS im `<style>`, JavaScript in einem `<script>`). Inline-`onclick`-Handler sind üblich; Texte, die in `innerHTML` landen, dürfen keine ungeprüften Nutzereingaben enthalten.
- Trainingsdaten stehen im Kopf des Skripts: `EX` (13 Übungen), `VR` (Varianten je Übung, 12 Plätze: Seitstütz links/rechts teilen sich Platz 11), `PAUSE`, `ANI` (Animationen als zwei Posen mit je 11 Gelenkpunkten), `GR` (Progressionsgruppen), `REST`/`MX` (Ruhetage).
- Fortschritt: `prog` (Variante und Dauer je Platz), `meta` (Stufe, Gruppenzeiger `ptr`, Zähler `rc` für „Richtig + Sauber“), `applyProg` wertet nach jeder Einheit die Rückmeldung aus. Eine Steigerung überspringt Gruppen, die am Maximum sind; die Stufe zählt nur, wenn sich wirklich etwas ändert.
- Einheit: `S` (laufende Einheit, `act` = aktive Sekunden), `finish(how)` mit `how` = `end` oder `abort`. Status in `hist`: `done` (mehr als 50 % der Übungen gemacht, Tag zählt, Feedback-Abfrage), `partial` (unvollständig); ältere Einträge können `aborted` heißen.
- Kalender: `plan(now)` liefert, ob heute trainiert werden darf (`ready`), sonst Ruhetag (`restNo`) oder „heute schon trainiert“ und das Datum des nächsten Trainings (`next`). Rechnet mit lokalen Kalendertagen.
- Daten: IndexedDB `fit30` (Version 1), Store `kv` (Schlüssel `level`, `skips`, `prog`, `meta`, `snd`, `theme`, `session`) und Store `hist` (`id` automatisch). Eine laufende Einheit liegt unter `session` (Format `v: 2`). Es gibt bisher **keine Migration**: Ändert sich die Struktur gespeicherter Daten, Datenbankversion erhöhen und Migration schreiben.
- Ton: Web Audio plus Ersatzweg über ein Audio-Element (iOS-Besonderheiten), Bildschirm wach halten über Wake Lock.

## Dateien

`index.html`, `sw.js`, `manifest.json`, `icon-180/192/512.png` in der Wurzel (flach, so liefert Pages sie aus). Daneben `tests/run-tests.mjs`, `package.json`, `package-lock.json`, `README.md`, `CLAUDE.md`, `.gitignore`.

## Starten und prüfen

- Lokal: `python3 -m http.server 8080` im Repo-Ordner (oder `npm run serve`), dann http://localhost:8080
- Tests: `npm ci`, dann `CHROME_PATH=/usr/bin/google-chrome npm test` (In der Cloud-Umgebung liegt Chrome unter `/usr/bin/google-chrome`.) Einzelne Tests: `FIT30_TEST_ONLY=S03,B02 npm test`.
- Vor jedem Pull Request die ganze Testreihe. Bei Änderungen an Service Worker, Manifest oder Icons zählen vor allem S02 bis S04 und B02 bis B04.
- Offline-Test von Hand: einmal online laden, Flugmodus, App starten. iPhone: Safari → Teilen → Zum Home-Bildschirm. Der Service Worker braucht HTTPS (localhost ausgenommen).

## Regeln, die leicht übersehen werden

1. **Dateinamen klein schreiben.** iOS-Uploads erzeugen Endungen wie `.PNG`; GitHub Pages unterscheidet Groß- und Kleinschreibung. Eine falsch geschriebene Datei in der Liste des Service Workers verhinderte bis Version 1.0.0, dass er sich überhaupt installierte (kein Offline-Betrieb).
2. **Service Worker:** Ändert sich eine vorgeladene Datei, die Cache-Nummer `V` in `sw.js` hochzählen. `CORE` (Startseite, Manifest) muss ladbar sein, sonst bricht die Installation ab; `EXTRA` (Icons) darf fehlen. Der Service Worker lädt mit `cache:'reload'`, das nicht entfernen (sonst landen bei `max-age` alte Dateien im neuen Cache). Nur erfolgreiche Antworten (`ok`) werden zwischengespeichert.
3. **Neue Web-Datei:** in die Liste `CORE` oder `EXTRA` in `sw.js` **und** in `WEB` in `tests/run-tests.mjs` eintragen. Test S06 meldet unbekannte Dateien in der Wurzel.
4. **Version:** `VERSION` in `index.html`, `version` in `package.json`, Cache-Nummer `V`, README und diese Datei zusammen anpassen (Test S05).
5. **Deutsche Texte:** Alle sichtbaren Texte bleiben Deutsch.
6. **Kein Build-Werkzeug:** Bundler, Transpiler oder Frameworks nicht ohne Absprache einführen. `package.json` dient nur den Tests.
7. **Handy zuerst:** Bedienelemente mindestens 44 px, Safe-Area-Abstände beachten (`env(safe-area-inset-*)`), Touch-Bedienung erhalten.
8. **Ehrlich berichten**, was getestet wurde und was nicht (bisher nur Chrome headless, kein echtes iPhone).

## Arbeitsweise

- Eigener Branch, kleine Commits mit kurzer deutscher Beschreibung, Pull Request. Der Nutzer mergt selbst.
- Der Nutzer schreibt knappe deutsche Anweisungen und erwartet selbständige Ausführung. Bei größeren Vorhaben erst Optionen vorschlagen und auf das Startsignal warten.

## Fahrplan und Entscheidungen (Stand 11.12.2026)

Reihenfolge, je Schritt ein Pull Request:

1. **Technik** (erledigt in 1.0.1): Service Worker, Icons, Manifest, README, `CLAUDE.md`, Tests, Versionsanzeige.
2. **Verhalten** (erledigt in 1.1.0): Ein Tag zählt, sobald mehr als 50 % der Übungen gemacht wurden (13 Übungen: mindestens 7 nicht übersprungene). Dauer = aktive Zeit statt Wanduhr. Progression: „Zu leicht + Sauber“ steigert bei jeder Einheit, „Richtig + Sauber“ bei jeder zweiten. Ruhetage real (**Variante a**): pro Kalendertag zählt nur ein Training, nach Tag 4 erscheint am Folgetag „Ruhetag“, kein festes Startdatum. „Tag überspringen“ (`toggleSkip`, `skips`) wird nicht wiederhergestellt; der tote Code fällt in Schritt 3 weg.
3. **Datenmodell auslagern** ohne sichtbare Änderung, mit Migration der bisherigen Daten: Übung (ID, Name, Typ, Varianten, Obergrenze, Pose), Einheit, Programm; Historie mit `exerciseId`/`programId`.
4. **Baukasten:** Übungen und ganze Trainings in der App anlegen (eigene Übungen mit Pflicht-Kurzbeschreibung), Export und Import, weitere Grundtrainings (z. B. Bauchprogramm, Inhalte werden mit dem Nutzer besprochen).
5. **Animations-Editor** für eigene Übungen (Posen A und B per Fingerzeig auf 11 Gelenkpunkten). Bis dahin keine fremde Animation für eigene Übungen zeigen, nur die Beschreibung.

## Offen

- Echter Test auf iPhone/Safari fehlt (Ton, Wake Lock, Installation, Speicher).
- Die Töne „Geschafft“ und „Pause“ starten im selben Moment (aus dem Code gelesen, nicht auf dem Gerät geprüft).
- Gemeldete Schmerzen haben bisher nur einen Hinweistext zur Folge (`pain` in `prog` wird nicht verwendet).

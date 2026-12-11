# CLAUDE.md – Fit30

30-Tage-Trainingsplan als installierbare Web-App (PWA), iPhone-first, offline lauffähig, deutsche Oberfläche.
Live: https://toast-kuchen.github.io/Fit30/ (GitHub Pages aus `main`, Ordner Wurzel; öffentliches Repo – keine Geheimnisse committen).
Version 1.2.0 (`VERSION` in `index.html`), Cache `fit30-v13`.

## Branches

- `main` ist der Standard-Branch und der aktuelle Stand. GitHub Pages veröffentlicht `main`, jeder Merge baut die Live-Seite neu.
- Neue Arbeit immer auf einem eigenen Branch von `main` (z. B. `claude/<thema>`), Änderungen per Pull Request. Nie direkt auf `main` committen oder pushen.
- Pull Requests werden über die REST-Schnittstelle geöffnet (`gh api`), nicht über `gh pr create`. Gemergt wird vom Nutzer.
- Erledigte Branches löschen macht der Nutzer auf GitHub (der Proxy der Cloud-Umgebung erlaubt kein Löschen).

## Technik

- Reines Vanilla-JS, kein Framework, kein Build-Schritt, keine Module. **Die ganze App steht in `index.html`** (CSS im `<style>`, JavaScript in einem `<script>`). Inline-`onclick`-Handler sind üblich; Texte, die in `innerHTML` landen, dürfen keine ungeprüften Nutzereingaben enthalten.
- **Datenmodell** (Kopf des Skripts, seit 1.2.0): `EXERCISES` (Übung: `id`, `name`, `type` `'zeit'`, `variants` leicht → schwer, `cap` = Obergrenze der Arbeitsdauer in s, `pose` = zwei Posen `a`/`b` mit je 11 Gelenkpunkten plus `per` (Sekunden je Bewegung) und `fast` (Tempofaktor je Level), optional `sides` für Übungen mit zwei Seiten), `SESSIONS` (Einheit: `items` = Übung + `pause`), `PROGRAMS` (Programm: `days` = je Tag `{rest:true}` oder `{session:id}`, `groups` = Progressionsgruppen aus Übungs-IDs, `min`/`step` der Arbeitsdauer). Nachschlagen über `EXI`/`SEI`; aktives Programm `PR` (Fit30 ist das einzige). Die IDs werden in Fortschritt und Verlauf gespeichert und sind **unveränderlich**. Der Seitstütz ist eine Übung mit zwei Seiten (zwei Abschnitte, gemeinsame Variante und Dauer; Anzeigenamen `Side Plank links/rechts`, in Rückmeldung und Progression „Seitstütz“).
- Fortschritt: `progress[programmId]`, in `st` der Zustand des aktiven Programms: `level`, `stage`, `ptr` (Gruppenzeiger), `rc` (Zähler für „Richtig + Sauber“), `ex[id] = {s: Variante, w: Dauer in s, pain}`. `newState`/`normState` erzeugen und reparieren ihn, `applyProg` wertet nach jeder Einheit die Rückmeldung aus. Eine Steigerung überspringt Gruppen, die am Maximum sind; die Stufe zählt nur, wenn sich wirklich etwas ändert. Gespeichert mit `saveProg()`.
- Einheit: `buildSegs(einheit)` ergibt Abschnitte `{t:'w'|'r', k, ex, sd, n, d, p}` (Arbeit/Pause, Nummer, Übungs-ID, Seite −1/0/1, Anzeigename, Sekunden, Pause danach). `S` ist die laufende Einheit (Format `v: 3`, `act` = aktive Sekunden), `finish(how)` mit `how` = `end` oder `abort`. Status in `hist`: `done` (mehr als 50 % der Übungen gemacht, Tag zählt, Feedback-Abfrage), `partial` (unvollständig); ältere Einträge können `aborted` heißen. Verlaufseinträge tragen `programId`, `sessionId`, `count` (Anzahl Übungen) und je Übung `exerciseId` (daneben bleibt der Anzeigename als Momentaufnahme).
- Kalender: `plan(now)` liefert, ob heute trainiert werden darf (`ready`), sonst Ruhetag (`restNo`) oder „heute schon trainiert“ und das Datum des nächsten Trainings (`next`). Rechnet mit lokalen Kalendertagen.
- Daten: IndexedDB `fit30` (Version 2, `DBV`), Store `kv` (Schlüssel `progress`, `snd`, `theme`, `session`, `legacy1`) und Store `hist` (`id` automatisch). **Migration:** `onupgradeneeded` führt für Version 1 → 2 `upgrade2` aus, das die reine Funktion `migrateV1` aufruft (Tabellen des Altstands stehen darin und werden nie angepasst). Fehler in der Migration brechen die Upgrade-Transaktion ab: Die Datenbank bleibt in Version 1, die App zeigt „Daten nicht lesbar“ (Test B21). `legacy1` ist eine Sicherheitskopie der Alt-Werte (`level`, `skips`, `prog`, `meta`, `session`) und kann in einer späteren Version entfallen. `exportData()` liefert den JSON-Export (`format: 2`, `progress`, `history`); einen Import gibt es noch nicht.
- Ton: Web Audio plus Ersatzweg über ein Audio-Element (iOS-Besonderheiten), Bildschirm wach halten über Wake Lock.

## Dateien

`index.html`, `sw.js`, `manifest.json`, `icon-180/192/512.png` in der Wurzel (flach, so liefert Pages sie aus). Daneben `tests/run-tests.mjs`, `tests/fixtures/v1-daten.json` (echter Altbestand, vom Code 1.1.0 erzeugt, Grundlage der Migrationstests), `package.json`, `package-lock.json`, `README.md`, `CLAUDE.md`, `.gitignore`.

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
9. **Gespeicherte Daten ändern ⇒ Migration.** `DBV` erhöhen, in `onupgradeneeded` einen weiteren Schritt anfügen (reine Funktion, tolerant gegen fehlende/ungültige Werte), Fixture und Test dazu. Übungs-, Einheits- und Programm-IDs nie umbenennen oder wiederverwenden. Ein neues Programm oder eine neue Übung muss die Invarianten in Test B18 erfüllen (u. a.: jede Übung des Programms steht in genau einer Progressionsgruppe, Obergrenze passt zur Schrittweite).

## Arbeitsweise

- Eigener Branch, kleine Commits mit kurzer deutscher Beschreibung, Pull Request. Der Nutzer mergt selbst.
- Der Nutzer schreibt knappe deutsche Anweisungen und erwartet selbständige Ausführung. Bei größeren Vorhaben erst Optionen vorschlagen und auf das Startsignal warten.

## Fahrplan und Entscheidungen (Stand 12.12.2026)

Reihenfolge, je Schritt ein Pull Request:

1. **Technik** (erledigt in 1.0.1): Service Worker, Icons, Manifest, README, `CLAUDE.md`, Tests, Versionsanzeige.
2. **Verhalten** (erledigt in 1.1.0): Ein Tag zählt, sobald mehr als 50 % der Übungen gemacht wurden (13 Übungen: mindestens 7 nicht übersprungene). Dauer = aktive Zeit statt Wanduhr. Progression: „Zu leicht + Sauber“ steigert bei jeder Einheit, „Richtig + Sauber“ bei jeder zweiten. Ruhetage real (**Variante a**): pro Kalendertag zählt nur ein Training, nach Tag 4 erscheint am Folgetag „Ruhetag“, kein festes Startdatum. „Tag überspringen“ (`toggleSkip`, `skips`) wird nicht wiederhergestellt; der tote Code fällt in Schritt 3 weg.
3. **Datenmodell** (erledigt in 1.2.0): Übung, Einheit, Programm als Datensätze, Fortschritt je Programm und Übungs-ID, Verlauf mit `programId`/`sessionId`/`exerciseId`, Migration der Datenbank auf Version 2, toter Code entfernt (`toggleSkip`, `skips`, `S.wait`, ungenutzte Posen und Töne, doppelte Hilfsfunktionen). Sichtbar unverändert (mit dem alten Code als Referenz verglichen: alle Ansichten, Trainingsbildschirm, Animationen, Plan, 1260 Progressionsschritte), einzige Ausnahme: Tippen auf das bereits gewählte Level setzt den Fortschritt nicht mehr zurück (war ein Fehler).
   *Absichtlich noch nicht geändert (Entscheidung des Nutzers nötig oder Schritt 4):* gemischte Namen (englische Übungsnamen, deutsche Varianten, „Seitstütz“ vs. „Side Plank“), feste Anzeige „Runde 1 von 1“, Tagesansicht im Kalender zeigt die aktuelle statt der damals trainierten Belastung (die Daten dafür liegen jetzt im Verlauf), Knie-Varianten zeigen die Animation der normalen Übung.
4. **Baukasten:** Übungen und ganze Trainings in der App anlegen (eigene Übungen mit Pflicht-Kurzbeschreibung), Export und Import, weitere Grundtrainings (z. B. Bauchprogramm, Inhalte werden mit dem Nutzer besprochen). Eigene Inhalte haben dieselbe Form wie `EXERCISES`/`SESSIONS`/`PROGRAMS` (neue IDs z. B. mit Präfix `u-`), liegen in der Datenbank (Version 3, Migration anfügen) und werden mit den eingebauten zusammengeführt; Texte aus Nutzereingaben vor `innerHTML` maskieren. Fortschritt gilt je Programm (`progress[programmId]`), auch wenn dieselbe Übung in zwei Programmen vorkommt. Gelöschte Übungen, die im Verlauf stehen, archivieren statt löschen.
5. **Animations-Editor** für eigene Übungen (Posen A und B per Fingerzeig auf 11 Gelenkpunkten). Bis dahin keine fremde Animation für eigene Übungen zeigen, nur die Beschreibung.

## Offen

- Echter Test auf iPhone/Safari fehlt (Ton, Wake Lock, Installation, Speicher).
- Die Töne „Geschafft“ und „Pause“ starten im selben Moment (aus dem Code gelesen, nicht auf dem Gerät geprüft).
- Gemeldete Schmerzen haben bisher nur einen Hinweistext zur Folge (`pain` je Übung in `st.ex` wird nicht verwendet).
- Nicht von Hand geprüft: die Migration auf einem echten Gerät mit echten Daten (getestet nur mit dem Fixture und Sonderfällen).

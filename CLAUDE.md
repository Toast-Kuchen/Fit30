# CLAUDE.md – Fit30

30-Tage-Trainingsplan als installierbare Web-App (PWA), iPhone-first, offline lauffähig, deutsche Oberfläche.
Live: https://toast-kuchen.github.io/Fit30/ (GitHub Pages aus `main`, Ordner Wurzel; öffentliches Repo – keine Geheimnisse committen).
Version 1.3.0 (`VERSION` in `index.html`), Cache `fit30-v14`.

## Branches

- `main` ist der Standard-Branch und der aktuelle Stand. GitHub Pages veröffentlicht `main`, jeder Merge baut die Live-Seite neu.
- Neue Arbeit immer auf einem eigenen Branch von `main` (z. B. `claude/<thema>`), Änderungen per Pull Request. Nie direkt auf `main` committen oder pushen.
- Pull Requests werden über die REST-Schnittstelle geöffnet (`gh api`), nicht über `gh pr create`. Gemergt wird vom Nutzer.
- Erledigte Branches löschen macht der Nutzer auf GitHub (der Proxy der Cloud-Umgebung erlaubt kein Löschen).

## Technik

- Reines Vanilla-JS, kein Framework, kein Build-Schritt, keine Module. **Die ganze App steht in `index.html`** (CSS im `<style>`, JavaScript in einem `<script>`). Inline-`onclick`-Handler sind üblich; Texte, die in `innerHTML` landen, dürfen keine ungeprüften Nutzereingaben enthalten.
- **Datenmodell** (Kopf des Skripts, seit 1.2.0): `EXERCISES` (Übung: `id`, `name`, `type` `'zeit'`, `variants` normal → schwerer (keine erleichterten Varianten, Nutzerentscheidung), `cap` = Obergrenze der Arbeitsdauer in s, `pose` = zwei Posen `a`/`b` mit je 11 Gelenkpunkten plus `per` (Sekunden je Bewegung) und `fast` (Tempofaktor je Level), optional `sides` für Übungen mit zwei Seiten), `SESSIONS` (Einheit: `items` = Übung + `pause`), `PROGRAMS` (Programm: `days` = je Tag `{rest:true}` oder `{session:id}`, `groups` = Progressionsgruppen aus Übungs-IDs, `min` = Untergrenze, `base` = Startdauer nach einer Runden- oder Variantenstufe, `step` der Arbeitsdauer, `rounds` = höchste Rundenzahl, `roundPause`, `r2at` = Dauer, bei der die nächste Runde freigeschaltet wird, `levels` = Startpunkte `{s, w, r}` der Level A/F/P auf der gemeinsamen Leiter). Nachschlagen über `EXI`/`SEI`; aktives Programm `PR` (Fit30 ist das einzige). Die IDs werden in Fortschritt und Verlauf gespeichert und sind **unveränderlich**. Der Seitstütz ist eine Übung mit zwei Seiten (zwei Abschnitte, gemeinsame Variante und Dauer; Anzeigenamen `Seitstütz links/rechts`, in Rückmeldung und Progression „Seitstütz“). Alle Namen sind deutsch (Ausnahmen als eingedeutschte Fachwörter: Superman, Good Morning, Crunch); Variante = Name plus „, “ plus Zusatz (Test B28 prüft auf englische Namen).
- Fortschritt: `progress[programmId]`, in `st` der Zustand des aktiven Programms: `level`, `stage`, `ptr` (Gruppenzeiger), `rc` (Zähler für „Richtig + Sauber“), `r` (Runden), `ru` (Stufe, auf der die letzte Runde dazukam, sonst 0), `ex[id] = {s: Variante, w: Dauer in s, pain}`. `newState`/`normState` erzeugen und reparieren ihn, `applyProg` wertet nach jeder Einheit die Rückmeldung aus. Eine Steigerung überspringt Gruppen, die am Maximum sind; die Stufe zählt nur, wenn sich wirklich etwas ändert. Gespeichert mit `saveProg()`.
- **Leiter (seit 1.3.0):** Die drei Level sind Startpunkte auf einer gemeinsamen Leiter (A: normale Übung, 30 s, 1 Runde; F: 40 s, 1 Runde; P: schwerere Variante, 30 s, 2 Runden). Ein Aufstieg nimmt die nächste Gruppe, die sich bewegen kann (`moveUp` je Übung: bis `r2at` = 40 s, solange eine Runde noch frei zu schalten ist). Kann sich keine Gruppe mehr bewegen und gibt es noch eine Runde, kommt sie dazu: `r++`, `ru = stage`, alle Dauern auf `base` (30 s). Danach steigt die Dauer bis `cap`, dann folgt die schwerere Variante mit `base`. Der Abstieg kehrt um (`moveDown`); auf Stufe `ru` nimmt er die Runde wieder weg und setzt alle Dauern auf `r2at`. Länge der Leiter ab A/F/P: 44/38/19 Stufen (Test B22). Zweite Runde ab Anfänger nach 7 („Zu leicht + Sauber“) bzw. 14 Einheiten („Richtig + Sauber“).
- Einheit: `buildSegs(einheit)` ergibt für `st.r` Runden Abschnitte `{t:'w'|'r', k, rd, ex, sd, n, d, p}` (Arbeit/Pause, Nummer in der Runde, Runde, Übungs-ID, Seite −1/0/1, Anzeigename, Sekunden, Pause danach); die Pause zwischen zwei Runden hat `br: 1` und `roundPause` Sekunden. `S` ist die laufende Einheit (Format `v: 4`; `v: 3` ohne `rd` bleibt lesbar und gilt als eine Runde; `act` = aktive Sekunden), `finish(how)` mit `how` = `end` oder `abort`. Status in `hist`: `done` (mehr als 50 % der Übungen gemacht, Tag zählt, Feedback-Abfrage), `partial` (unvollständig); ältere Einträge können `aborted` heißen. Verlaufseinträge tragen `programId`, `sessionId`, `count` (Anzahl Übungen über alle Runden; die 50-%-Regel gilt über alle Runden), `rounds` und je Übung `exerciseId` (daneben bleibt der Anzeigename als Momentaufnahme).
- Kalender: `plan(now)` liefert, ob heute trainiert werden darf (`ready`), sonst Ruhetag (`restNo`) oder „heute schon trainiert“ und das Datum des nächsten Trainings (`next`). Rechnet mit lokalen Kalendertagen.
- Daten: IndexedDB `fit30` (Version 3, `DBV`), Store `kv` (Schlüssel `progress`, `snd`, `theme`, `session`, `legacy1`, `legacy2`) und Store `hist` (`id` automatisch). **Migration:** `onupgradeneeded` führt je nach Altversion `upgradeWith(t, migrateV1, …)` (1 → 2) und `upgradeWith(t, migrateV2)` (2 → 3) aus, hintereinander in derselben Transaktion; die reinen Funktionen `migrateV1`/`migrateV2` enthalten die Tabellen des jeweiligen Altstands und werden nie angepasst. Fehler brechen die Upgrade-Transaktion ab: Die Datenbank bleibt in der alten Version, die App zeigt „Daten nicht lesbar“ (Tests B21, B26). `migrateV2` rückt den Variantenindex `s` der zehn Übungen mit entfallener erleichterter Stufe um 1 nach unten (Glute Bridge und Hip Hinge nicht), setzt `r = 1`, `ru = 0`, ergänzt `rounds = 1` im Verlauf und erneuert Übungsnamen und Variantentexte im Verlauf und in der laufenden Einheit über die Übungs-ID; entfallene Varianten behalten ihren Text. `legacy1` (Stand vor Version 2) und `legacy2` (Stand vor Version 3: `progress`, `session`, `hist`) sind Sicherheitskopien und können in einer späteren Version entfallen. `exportData()` liefert den JSON-Export (`format: 3`, `progress`, `history`); einen Import gibt es noch nicht. Eine ältere App-Version kann eine Datenbank der Version 3 nicht öffnen.
- Ton: Web Audio plus Ersatzweg über ein Audio-Element (iOS-Besonderheiten), Bildschirm wach halten über Wake Lock.

## Dateien

`index.html`, `sw.js`, `manifest.json`, `icon-180/192/512.png` in der Wurzel (flach, so liefert Pages sie aus). Daneben `tests/run-tests.mjs`, `tests/fixtures/v1-daten.json` und `v2-daten.json` (echter Altbestand, vom Code 1.1.0 bzw. 1.2.0 erzeugt, Grundlage der Migrationstests), `package.json`, `package-lock.json`, `README.md`, `CLAUDE.md`, `.gitignore`.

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
3b. **Grundlagen** (erledigt in 1.3.0, Entscheidungen des Nutzers vom 12.12.2026): Alle Namen deutsch. Keine erleichterten Varianten (nur die normale Übung und schwerere Stufen; Untergrenze der Dauer 20 s, Start 30 s). Dynamische Runden: Die Steigerung bringt nach der Dauer auch eine zweite Runde (Leiter siehe oben), Anzeige „Runde x von y“, Rundenpause 60 s, Datenbank-Version 3 mit Migration. Tagesansicht zeigt für absolvierte Tage die damals trainierte Belastung aus dem Verlauf. Die Knie-Varianten (Animation der normalen Übung) gibt es nicht mehr.
   *Geplant als nächste Pull Requests, je einer nach dem Merge des vorigen (Inhalte und Quellen im Projektdokument „Programmvorschlag“):* 1.4.0 Programmauswahl und Bauch & Rumpf (mit je 3 Level), dann HIT Ganzkörper (30 s Arbeit, 10 s Pause, 1/2/3 Runden), Beine & Gesäß, Rücken & Schultern, Beweglichkeit. Ein aktives Programm, umschaltbar, Fortschritt je Programm.
4. **Baukasten:** Übungen und ganze Trainings in der App anlegen (eigene Übungen mit Pflicht-Kurzbeschreibung), Export und Import, weitere Grundtrainings (z. B. Bauchprogramm, Inhalte werden mit dem Nutzer besprochen). Eigene Inhalte haben dieselbe Form wie `EXERCISES`/`SESSIONS`/`PROGRAMS` (neue IDs z. B. mit Präfix `u-`), liegen in der Datenbank (Version 3, Migration anfügen) und werden mit den eingebauten zusammengeführt; Texte aus Nutzereingaben vor `innerHTML` maskieren. Fortschritt gilt je Programm (`progress[programmId]`), auch wenn dieselbe Übung in zwei Programmen vorkommt. Gelöschte Übungen, die im Verlauf stehen, archivieren statt löschen.
5. **Animations-Editor** für eigene Übungen (Posen A und B per Fingerzeig auf 11 Gelenkpunkten). Bis dahin keine fremde Animation für eigene Übungen zeigen, nur die Beschreibung.

## Offen

- Echter Test auf iPhone/Safari fehlt (Ton, Wake Lock, Installation, Speicher).
- Die Töne „Geschafft“ und „Pause“ starten im selben Moment (aus dem Code gelesen, nicht auf dem Gerät geprüft).
- Der Startton „Los!“ (`beginSeg`, Prüfung auf `g.e===0`) feuert nie, weil das Feld `e` seit 1.2.0 `k` heißt; der erste Abschnitt beginnt mit dem Ton „Weiter“. Nicht geändert, weil nicht abgesprochen.
- Gemeldete Schmerzen haben bisher nur einen Hinweistext zur Folge (`pain` je Übung in `st.ex` wird nicht verwendet).
- Nicht von Hand geprüft: die Migration auf einem echten Gerät mit echten Daten (getestet nur mit den Fixtures und Sonderfällen). Zwei gleichzeitig geöffnete Fit30-Fenster während des Datenbank-Updates sind nicht getestet.

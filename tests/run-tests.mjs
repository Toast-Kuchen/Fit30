// Fit30 – automatisierte Tests (flaches Layout: die Web-Dateien liegen in der Repo-Wurzel)
//
// Aufruf:   npm ci && npm test
// Umgebung: CHROME_PATH       Pfad zu Chrome/Chromium (Standard: google-chrome an üblichen Orten)
//           FIT30_TEST_ONLY   Komma-Liste von Test-IDs, z. B. "S02,B03" (nur diese Tests laufen)
//
// Teil 1 (ohne Browser, S…): Syntax, Manifest, Icons, Service-Worker-Dateiliste, Dateiumfang, Versionsnummer.
// Teil 2 (echter Chrome, B…): Start, Service Worker, Offline-Betrieb, Verhaltensregeln (50-%-Regel, aktive Dauer, Progression, Ruhetage),
//   Datenmodell (Verweise, Plan), Steigerung mit Runden, Tagesansicht, Migration der Datenbank von Version 1 auf 2 und 2 auf 3
//   (Fixtures tests/fixtures/v1-daten.json, vom alten Code 1.1.0 erzeugt, und v2-daten.json, vom alten Code 1.2.0 erzeugt).
// Der Test-Webserver ahmt GitHub Pages nach: App unter /Fit30/, Groß-/Kleinschreibung der Dateinamen wird beachtet
// (auch auf Mac/Windows), alle Antworten mit "Cache-Control: max-age=600".
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Web-Dateien der App. Neue Webdatei ⇒ hier UND in CORE/EXTRA in sw.js eintragen (Test S06 prüft beides).
const WEB = ['icon-180.png', 'icon-192.png', 'icon-512.png', 'index.html', 'manifest.json', 'sw.js'];
const EXTRA_FILES = ['README.md', 'CLAUDE.md', 'package.json', 'package-lock.json', '.gitignore'];
const EXTRA_DIRS = ['tests', 'node_modules', '.git', '.github'];
const BASE_PATH = '/Fit30/';
const CHROME = process.env.CHROME_PATH || [
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('Chrome/Chromium nicht gefunden. Pfad per CHROME_PATH angeben.'); process.exit(2); }

const results = [];
const ONLY = process.env.FIT30_TEST_ONLY ? new Set(process.env.FIT30_TEST_ONLY.split(',').map((x) => x.trim())) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
async function test(id, name, fn) {
  if (ONLY && !ONLY.has(id)) return;
  const t0 = Date.now();
  let r;
  try { r = { id, name, status: 'PASS', detail: String((await fn()) || ''), ms: Date.now() - t0 }; }
  catch (e) { r = { id, name, status: 'FAIL', detail: String((e && e.message) || e), ms: Date.now() - t0 }; }
  results.push(r);
  console.log(`${r.status === 'PASS' ? 'OK  ' : 'FAIL'} ${id} ${name}${r.detail ? ' – ' + r.detail : ''}`);
}

// ---------------------------------------------------------------- Hilfen
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
// Datei existiert mit exakt dieser Schreibweise (auch auf Systemen, die Groß-/Kleinschreibung ignorieren)
const existsExact = (rel) => {
  let dir = ROOT;
  const parts = rel.split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory() || !fs.readdirSync(dir).includes(parts[i])) return false;
    dir = path.join(dir, parts[i]);
  }
  return fs.statSync(dir).isFile();
};
const inlineScript = () => { const m = read('index.html').match(/<script>([\s\S]*?)<\/script>/); assert(m, 'kein Inline-Skript in index.html'); return m[1]; };
function swLists() {
  const ctx = vm.createContext({ self: { addEventListener() {} }, caches: {}, Request: class {} });
  return vm.runInContext(read('sw.js') + '\n;({ V, CORE, EXTRA })', ctx);
}
const pngSize = (rel) => { const b = fs.readFileSync(path.join(ROOT, rel)); assert(b.toString('latin1', 1, 4) === 'PNG', rel + ' ist kein PNG'); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };

// ---------------------------------------------------------------- Teil 1: statisch
await test('S01', 'Syntax von index.html (Inline-Skript) und sw.js', () => {
  new vm.Script(inlineScript(), { filename: 'index.html' });
  new vm.Script(read('sw.js'), { filename: 'sw.js' });
});
await test('S02', 'Manifest: gültiges JSON, Icons vorhanden (exakte Schreibweise) und in der angegebenen Größe', () => {
  const m = JSON.parse(read('manifest.json'));
  assert(m.start_url && m.scope && m.icons && m.icons.length, 'Pflichtfelder fehlen');
  for (const i of m.icons) {
    assert(existsExact(i.src), `Icon fehlt oder falsch geschrieben: ${i.src}`);
    assert(pngSize(i.src) === i.sizes, `${i.src}: Größe ${pngSize(i.src)} statt ${i.sizes}`);
  }
  return m.icons.length + ' Icon-Einträge';
});
await test('S03', 'Service Worker: jede Datei der Liste existiert (exakte Schreibweise)', () => {
  const { CORE, EXTRA } = swLists();
  for (const f of [...CORE, ...EXTRA]) assert(f === './' || existsExact(f), `in sw.js gelistet, aber nicht im Repo: ${f}`);
  return `${CORE.length} Pflicht-, ${EXTRA.length} optionale Dateien`;
});
await test('S04', 'index.html: Verweise auf lokale Dateien (link href) existieren', () => {
  const links = [...read('index.html').matchAll(/<link [^>]*href="([^"]+)"/g)].map((m) => m[1]);
  assert(links.length >= 3, 'zu wenige link-Tags gefunden');
  for (const h of links) {
    assert(!h.startsWith('data:'), 'eingebettetes data:-Icon in index.html (bitte als Datei ablegen)');
    if (!/^https?:/.test(h)) assert(existsExact(h), `index.html verweist auf fehlende Datei: ${h}`);
  }
  return links.join(', ');
});
await test('S05', 'Versionsnummer: VERSION in index.html = version in package.json; Cache-Nummer hat die Form fit30-vNN', () => {
  const v = read('index.html').match(/const VERSION='([^']+)'/);
  assert(v, 'VERSION fehlt in index.html');
  assert(v[1] === JSON.parse(read('package.json')).version, `VERSION ${v[1]} ≠ package.json`);
  assert(/^fit30-v\d+$/.test(swLists().V), 'Cache-Nummer in sw.js hat falsche Form');
  return `Version ${v[1]}, Cache ${swLists().V}`;
});
await test('S06', 'Dateiumfang: keine unbekannten Dateien in der Wurzel; jede Web-Datei steht in der Service-Worker-Liste', () => {
  const known = new Set([...WEB, ...EXTRA_FILES, ...EXTRA_DIRS]);
  const unknown = fs.readdirSync(ROOT).filter((f) => !known.has(f));
  assert(!unknown.length, 'unbekannte Dateien (in tests/run-tests.mjs eintragen oder entfernen): ' + unknown.join(', '));
  const { CORE, EXTRA } = swLists();
  const listed = new Set([...CORE, ...EXTRA].map((f) => (f === './' ? 'index.html' : f)));
  const missing = WEB.filter((f) => f !== 'sw.js' && !listed.has(f));
  assert(!missing.length, 'Web-Datei nicht in der Service-Worker-Liste: ' + missing.join(', '));
});

// ---------------------------------------------------------------- Test-Webserver (ahmt GitHub Pages nach)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
const hidden = new Set(); // Dateien, die der Server gerade nicht ausliefert (Test B04)
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (!p.startsWith(BASE_PATH)) { res.writeHead(404); return res.end('404'); }
  let rel = p.slice(BASE_PATH.length) || 'index.html';
  if (rel.includes('..') || /^(node_modules|\.git)(\/|$)/.test(rel) || hidden.has(rel) || !existsExact(rel)) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(rel)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
  fs.createReadStream(path.join(ROOT, rel)).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_BASE = `http://127.0.0.1:${server.address().port}${BASE_PATH}`;

// ---------------------------------------------------------------- Teil 2: Browser
const needBrowser = !ONLY || [...ONLY].some((x) => x.startsWith('B'));
const browser = needBrowser ? await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server'] }) : null;
async function openApp(ctx) {
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('Skriptfehler: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('Konsole: ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url().replace(URL_BASE, '')}`); });
  await page.goto(URL_BASE + 'index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.getElementById('m') && document.getElementById('m').children.length > 0, { timeout: 8000 });
  return { page, problems };
}
const swState = (page) => page.evaluate(async () => {
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 5000))]);
  const keys = await caches.keys();
  const files = {};
  for (const k of keys) files[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname.replace(/^.*\/Fit30\//, '') || './');
  return { ready: !!reg, active: !!(reg && reg.active), controller: !!navigator.serviceWorker.controller, caches: files };
});

if (browser) {
  await test('B01', 'Start: Startseite erscheint ohne Konsolenfehler und ohne fehlende Dateien', async () => {
    const ctx = await browser.createBrowserContext();
    try {
      const { page, problems } = await openApp(ctx);
      const h1 = await page.$eval('#m h1', (e) => e.textContent);
      assert(/Tag 1 von 30/.test(h1), 'Überschrift: ' + h1);
      await sleep(600);
      assert(!problems.length, problems.join(' | '));
      return h1;
    } finally { await ctx.close(); }
  });

  await test('B02', 'Service Worker installiert sich und legt alle Dateien der Liste im Cache ab', async () => {
    const ctx = await browser.createBrowserContext();
    try {
      const { page } = await openApp(ctx);
      const s = await swState(page);
      assert(s.ready && s.active, 'Service Worker wurde nicht aktiv');
      const { V, CORE, EXTRA } = swLists();
      const have = new Set(s.caches[V] || []);
      const want = [...CORE, ...EXTRA];
      const missing = want.filter((f) => !have.has(f));
      assert(!missing.length, 'nicht im Cache: ' + missing.join(', '));
      return `${V}: ${[...have].join(', ')}`;
    } finally { await ctx.close(); }
  });

  await test('B03', 'Offline-Betrieb: nach dem ersten Laden startet die App ohne Netz', async () => {
    const ctx = await browser.createBrowserContext();
    try {
      const { page } = await openApp(ctx);
      await swState(page);
      await page.reload({ waitUntil: 'load' }); // ab hier steht die Seite unter Kontrolle des Service Workers
      assert((await swState(page)).controller, 'Seite wird nicht vom Service Worker kontrolliert');
      await page.setOfflineMode(true);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => document.getElementById('m').children.length > 0, { timeout: 8000 });
      const h1 = await page.$eval('#m h1', (e) => e.textContent);
      await page.setOfflineMode(false);
      return 'offline: ' + h1;
    } finally { await ctx.close(); }
  });

  await test('B04', 'Fehlende Icons verhindern die Installation nicht (Pflichtdateien schon)', async () => {
    hidden.add('icon-180.png');
    const ctx = await browser.createBrowserContext();
    try {
      const { page } = await openApp(ctx);
      const s = await swState(page);
      assert(s.ready && s.active, 'Service Worker ohne icon-180.png nicht installiert');
      const files = s.caches[swLists().V] || [];
      assert(files.includes('index.html') && !files.includes('icon-180.png'), 'Cache-Inhalt unerwartet: ' + files.join(', '));
    } finally { hidden.delete('icon-180.png'); await ctx.close(); }
    hidden.add('manifest.json');
    const ctx2 = await browser.createBrowserContext();
    try {
      const page = await ctx2.newPage();
      await page.goto(URL_BASE + 'index.html', { waitUntil: 'load' });
      await sleep(2500);
      const s = await swState(page);
      assert(!s.active, 'Service Worker hätte ohne manifest.json nicht installiert werden dürfen');
      return 'optional: ok, Pflicht: bricht ab (erwartet)';
    } finally { hidden.delete('manifest.json'); await ctx2.close(); }
  });

  // ---------------- Verhaltensregeln (Version 1.1.0)
  async function freshApp() {
    const ctx = await browser.createBrowserContext();
    const { page, problems } = await openApp(ctx);
    await page.emulateTimezone('Europe/Berlin');
    const ctl = { accept: true, msgs: [] };
    page.on('dialog', async (d) => { ctl.msgs.push(d.message()); await (ctl.accept ? d.accept() : d.dismiss()); });
    return { ctx, page, problems, ctl };
  }
  // Eine Einheit durchspielen: work = 13 Zeichen ('d' gemacht, 's' übersprungen); Pausen werden immer "gemacht". Danach ggf. ✕ statt Weiterspielen.
  async function playWorkout(page, work, { abortAfter = false } = {}) {
    await page.evaluate(async () => { await startWorkout(1); S.t0 = Date.now() - 3 * 3600 * 1000; });
    const seq = [];
    work.split('').forEach((c, i) => { seq.push(c); if (i < 12) seq.push('d'); });
    const use = abortAfter ? seq.slice(0, seq.length) : seq;
    await page.evaluate((seq) => {
      for (const c of seq) {
        if (!S) break;
        if (c === 'd') { S.remain = 0; advance(true); } else document.getElementById('bS').click();
      }
    }, use);
    if (abortAfter) await page.evaluate(() => document.getElementById('bA').click());
    await page.waitForFunction(() => !S && !document.getElementById('sheet').classList.contains('hide'), { timeout: 8000 });
    return page.evaluate(async () => {
      const h = await hAll(); const x = h[h.length - 1];
      return { status: x.status, nDone: x.segments.filter((s) => s.done).length, total: x.total, plannedTotal: x.plannedTotal, day1: doneDays().has(1), sheet: document.querySelector('#sh h1').textContent };
    });
  }
  const W = (n, c = 'd') => c.repeat(n) + (c === 'd' ? 's' : 'd').repeat(13 - n); // n Übungen mit c, Rest anders

  await test('B05', 'Ein Tag zählt erst bei mehr als 50 % gemachter Übungen (7 von 13 ja, 6 von 13 nein)', async () => {
    const a = await freshApp();
    try {
      const r7 = await playWorkout(a.page, W(7));
      assert(r7.status === 'done' && r7.nDone === 7 && r7.day1, '7 von 13 müssten zählen: ' + JSON.stringify(r7));
      assert(/Einheit geschafft/.test(r7.sheet), 'Feedback-Abfrage fehlt: ' + r7.sheet);
    } finally { await a.ctx.close(); }
    const b = await freshApp();
    try {
      const r6 = await playWorkout(b.page, W(6));
      assert(r6.status === 'partial' && r6.nDone === 6 && !r6.day1, '6 von 13 dürfen nicht zählen: ' + JSON.stringify(r6));
      assert(/unvollständig/.test(r6.sheet), 'Hinweis „unvollständig“ fehlt: ' + r6.sheet);
      const txt = await b.page.evaluate(() => { go('his'); return document.getElementById('m').innerText; });
      assert(/unvollständig/.test(txt), 'Verlauf zeigt „unvollständig“ nicht');
      const st = await b.page.evaluate(() => { go('home'); return { d: curDay(), h1: document.querySelector('#m h1').textContent }; });
      assert(st.d === 1 && /Tag 1 von 30/.test(st.h1), 'Tag 1 muss offen bleiben: ' + JSON.stringify(st));
    } finally { await b.ctx.close(); }
    return '7 ja, 6 nein';
  });

  await test('B06', 'Alles überspringen zählt nicht (vorher: Tag erledigt)', async () => {
    const a = await freshApp();
    try {
      const r = await playWorkout(a.page, 's'.repeat(13));
      assert(r.status === 'partial' && r.nDone === 0 && !r.day1, JSON.stringify(r));
    } finally { await a.ctx.close(); }
  });

  await test('B07', 'Beenden mit ✕: ab 7 Übungen zählt der Tag, davor nicht; die Rückfrage nennt den Stand', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(async () => { await startWorkout(1); return 1; });
      const seq = (n) => { const s = []; for (let i = 0; i < n; i++) { s.push('d', 'd'); } return s; };
      await a.page.evaluate((s) => { for (const c of s) { S.remain = 0; advance(true); } }, seq(7)); // 7 Übungen samt Pausen
      await a.page.evaluate(() => document.getElementById('bA').click());
      await a.page.waitForFunction(() => !S && !document.getElementById('sheet').classList.contains('hide'), { timeout: 8000 });
      const x = await a.page.evaluate(async () => { const h = await hAll(); return { status: h.at(-1).status, sheet: document.querySelector('#sh h1').textContent }; });
      assert(x.status === 'done' && /Einheit geschafft/.test(x.sheet), 'Abbruch nach 7 Übungen müsste zählen: ' + JSON.stringify(x));
      assert(/7 von 13/.test(a.ctl.msgs[0]) && /als erledigt/.test(a.ctl.msgs[0]), 'Rückfrage: ' + a.ctl.msgs[0]);
    } finally { await a.ctx.close(); }
    const b = await freshApp();
    try {
      await b.page.evaluate(async () => { await startWorkout(1); for (let i = 0; i < 3; i++) { S.remain = 0; advance(true); S.remain = 0; advance(true); } });
      await b.page.evaluate(() => document.getElementById('bA').click());
      await b.page.waitForFunction(() => !S && !document.getElementById('sheet').classList.contains('hide'), { timeout: 8000 });
      const x = await b.page.evaluate(async () => { const h = await hAll(); return { status: h.at(-1).status, sheet: document.querySelector('#sh h1').textContent }; });
      assert(x.status === 'partial' && /unvollständig/.test(x.sheet), 'Abbruch nach 3 Übungen darf nicht zählen: ' + JSON.stringify(x));
      assert(/3 von 13/.test(b.ctl.msgs[0]) && /noch nicht/.test(b.ctl.msgs[0]), 'Rückfrage: ' + b.ctl.msgs[0]);
    } finally { await b.ctx.close(); }
  });

  await test('B08', 'Dauer im Verlauf = aktive Zeit, nicht Wanduhr (Start vor 3 Stunden simuliert)', async () => {
    const a = await freshApp();
    try {
      const r = await playWorkout(a.page, W(13));
      assert(r.status === 'done', JSON.stringify(r));
      assert(r.total === r.plannedTotal && r.total === 770, `Dauer ${r.total} s statt 770 s (Wanduhr wären ~10800 s)`);
      const txt = await a.page.evaluate(() => { closeSh(); go('his'); return document.getElementById('m').innerText; });
      assert(/12:50/.test(txt) && !/180:00/.test(txt), 'Verlauf zeigt nicht 12:50');
      return 'total ' + r.total + ' s';
    } finally { await a.ctx.close(); }
  });

  await test('B09', 'Progression: „Richtig + Sauber“ steigert jede zweite Einheit, „Zu leicht + Sauber“ jede', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(() => {
        const run = (lv, n, x) => { st = newState(PR, lv); const o = []; for (let i = 0; i < n; i++) { applyProg(x); o.push(st.stage); } return o; };
        const rs = run('F', 24, { r: 1, t: 0, p: 0 });
        const leicht = run('F', 6, { r: 0, t: 0, p: 0 });
        st = newState(PR, 'F');
        const mix = [{ r: 1, t: 0, p: 0 }, { r: 1, t: 1, p: 0 }, { r: 1, t: 0, p: 0 }, { r: 1, t: 0, p: 0 }, { r: 2, t: 0, p: 0 }].map((x) => { applyProg(x); return st.stage; });
        return { rs, leicht, mix };
      });
      assert(r.rs[0] === 0 && r.rs[1] === 1 && r.rs[2] === 1 && r.rs[3] === 2 && r.rs[23] === 12, 'Richtig+Sauber: ' + r.rs.join(','));
      assert(r.leicht.join() === '1,2,3,4,5,6', 'Zu leicht: ' + r.leicht.join(','));
      assert(r.mix.join() === '0,0,0,1,0', 'Zähler/Abstieg: ' + r.mix.join(','));
      return `24× Richtig → Stufe ${r.rs[23]}`;
    } finally { await a.ctx.close(); }
  });

  await test('B10', 'Progression: Stufe zählt nur hoch, wenn sich wirklich etwas ändert', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(() => {
        const out = {};
        for (const lv of ['A', 'F', 'P']) {
          st = newState(PR, lv);
          let bad = 0, last = '', maxedAt = null;
          for (let i = 1; i <= 60; i++) {
            const before = JSON.stringify(st.ex), s0 = st.stage, ch = applyProg({ r: 0, t: 0, p: 0 });
            const changed = JSON.stringify(st.ex) !== before;
            if (changed !== (st.stage > s0)) bad++;
            if (!changed && maxedAt === null) maxedAt = i;
            last = ch[0];
          }
          out[lv] = { bad, stage: st.stage, maxedAt, last };
        }
        // Abstieg macht den letzten Aufstieg rückgängig (Zeiger stimmt nach dem Überspringen)
        st = newState(PR, 'P');
        for (let i = 0; i < 40; i++) applyProg({ r: 0, t: 0, p: 0 });
        const s = st.stage, before = JSON.stringify(st.ex); applyProg({ r: 2, t: 0, p: 0 });
        out.down = { stageBefore: s, stageAfter: st.stage, changed: JSON.stringify(st.ex) !== before };
        return out;
      });
      for (const lv of ['A', 'F', 'P']) assert(r[lv].bad === 0, `Level ${lv}: ${r[lv].bad} Aufstiege ohne Wirkung zählten als Stufe`);
      assert(r.P.stage < 20 && /Höchste Stufe erreicht/.test(r.P.last), 'Profi: Stufe sollte am Maximum stehen bleiben: ' + JSON.stringify(r.P));
      assert(r.down.stageAfter === r.down.stageBefore - 1 && r.down.changed, 'Abstieg vom Maximum: ' + JSON.stringify(r.down));
      return `Profi: Maximum ab Einheit ${r.P.maxedAt}, Stufe ${r.P.stage}`;
    } finally { await a.ctx.close(); }
  });

  await test('B11', 'Ruhetag-Logik: ein Training pro Kalendertag, Ruhetage zählen als echte Tage', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(() => {
        const L = (y, m, d, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi);
        const mk = (days, lastDate) => days.map((d, i) => ({ programId: 'fit30', status: 'done', day: d, date: (i === days.length - 1 ? lastDate : L(2026, 1, 1 + i)).toISOString() }));
        const res = (now) => { const p = plan(now); return { ready: p.ready, restNo: p.restNo || 0, next: p.next ? p.next.getFullYear() + '-' + (p.next.getMonth() + 1) + '-' + p.next.getDate() : null, d: p.d }; };
        const o = {};
        hist = mk([1, 2, 3, 4], L(2026, 12, 11, 20));            // danach Tag 5 = Ruhetag, dann Tag 6
        o.a1 = res(L(2026, 12, 11, 22)); o.a2 = res(L(2026, 12, 12, 8)); o.a3 = res(L(2026, 12, 13, 0, 10)); o.a4 = res(L(2026, 12, 20)); o.a5 = res(L(2026, 12, 9)); // Uhr zurückgestellt
        hist = mk([1, 2, 3], L(2026, 12, 10, 21));               // danach direkt Tag 4
        o.b1 = res(L(2026, 12, 10, 23, 59)); o.b2 = res(L(2026, 12, 11, 0, 1));
        hist = mk([1, 2, 3], L(2026, 12, 31, 18));               // Jahreswechsel
        o.c1 = res(L(2026, 12, 31, 23)); o.c2 = res(L(2027, 1, 1, 7));
        hist = mk([1, 2, 3], L(2026, 3, 28, 23));                // Sommerzeit-Nacht (29.3.2026)
        o.d1 = res(L(2026, 3, 29, 7));
        hist = mk([1, 2, 3], L(2026, 3, 29, 0, 30)); o.d2 = res(L(2026, 3, 29, 23, 59));
        hist = [{ programId: 'fit30', status: 'partial', day: 1, date: L(2026, 12, 11, 8).toISOString() }]; o.e1 = res(L(2026, 12, 11, 9)); // unvollständig sperrt nicht
        hist = []; o.f1 = res(L(2026, 12, 11, 9));
        return o;
      });
      const eq = (k, ready, restNo, next) => { const x = r[k]; assert(x.ready === ready && x.restNo === restNo && (next === undefined || x.next === next), `${k}: ${JSON.stringify(x)} (erwartet ready=${ready}, restNo=${restNo}, next=${next})`); };
      eq('a1', false, 0, '2026-12-13'); eq('a2', false, 5, '2026-12-13'); eq('a3', true, 0); eq('a4', true, 0); eq('a5', true, 0);
      eq('b1', false, 0, '2026-12-11'); eq('b2', true, 0);
      eq('c1', false, 0, '2027-1-1'); eq('c2', true, 0);
      eq('d1', true, 0); eq('d2', false, 0, '2026-3-30');
      eq('e1', true, 0); eq('f1', true, 0);
      return '13 Fälle (Ruhetag, Monats-/Jahreswechsel, Sommerzeit, Uhr zurück)';
    } finally { await a.ctx.close(); }
  });

  await test('B12', 'Startseite: nach dem Training kein Startknopf, sondern Hinweis; „Ruhetag“ am Folgetag; startWorkout ist gesperrt', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(async () => {
        const at = (dOff, h) => { const t = new Date(); t.setDate(t.getDate() + dOff); t.setHours(h, 0, 0, 0); return t.toISOString(); };
        const days = (last) => [1, 2, 3, 4].map((d, i) => ({ programId: 'fit30', status: 'done', day: d, date: i === 3 ? last : new Date(2026, 0, 1 + i).toISOString() }));
        const o = {};
        hist = days(at(0, 6)); go('home');
        o.heute = { h1: document.querySelector('#m h1').textContent, btn: !!document.querySelector('#m button.p'), txt: document.getElementById('m').innerText };
        await startWorkout(6); o.gestartet = !!S;
        hist = days(at(-1, 18)); go('home');
        o.ruhe = { h1: document.querySelector('#m h1').textContent, btn: !!document.querySelector('#m button.p'), txt: document.getElementById('m').innerText };
        go('cal'); o.cal = document.querySelector('.day.cur').innerText.replace(/\s+/g, ' ');
        dayInfo(6); o.info = document.getElementById('sh').innerText.replace(/\s+/g, ' ');
        hist = days(at(-3, 18)); go('home');
        o.bereit = { h1: document.querySelector('#m h1').textContent, btn: !!document.querySelector('#m button.p') };
        return o;
      });
      assert(/Heute erledigt/.test(r.heute.h1) && !r.heute.btn && /Morgen ist Ruhetag/.test(r.heute.txt) && /Nächstes Training: Tag 6/.test(r.heute.txt), 'heute: ' + JSON.stringify(r.heute));
      assert(!r.gestartet, 'startWorkout hätte gesperrt sein müssen');
      assert(/Ruhetag/.test(r.ruhe.h1) && !r.ruhe.btn && /Tag 6/.test(r.ruhe.txt), 'Ruhetag: ' + JSON.stringify(r.ruhe));
      assert(/^5 /.test(r.cal), 'Kalender hebt nicht den Ruhetag 5 hervor: ' + r.cal);
      assert(/Heute nicht möglich/.test(r.info) && !/Training starten/.test(r.info), 'Tagesansicht: ' + r.info);
      assert(/Tag 6 von 30/.test(r.bereit.h1) && r.bereit.btn, 'danach: ' + JSON.stringify(r.bereit));
    } finally { await a.ctx.close(); }
  });

  await test('B13', 'Unterbrochenes Training: „Training starten“ fragt vor dem Verwerfen nach', async () => {
    const a = await freshApp();
    try {
      await a.page.evaluate(async () => { await startWorkout(1); S.si = 4; });
      a.ctl.accept = false;
      const kept = await a.page.evaluate(async () => { await startWorkout(1); return S.si; });
      assert(kept === 4 && /unterbrochenes Training/.test(a.ctl.msgs.at(-1)), 'Abbruch der Rückfrage muss das Training behalten: ' + kept + ' / ' + a.ctl.msgs.at(-1));
      a.ctl.accept = true;
      const fresh = await a.page.evaluate(async () => { await startWorkout(1); return S.si; });
      assert(fresh === 0, 'nach „OK“ muss ein neues Training beginnen: ' + fresh);
    } finally { await a.ctx.close(); }
  });

  await test('B14', 'Abgebrochene Datenbank-Transaktion lässt die App nicht hängen', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(async () => {
        try { await Promise.race([tx('kv', 'readwrite', (s) => { s.transaction.abort(); }), new Promise((_, rej) => setTimeout(() => rej(new Error('HÄNGT')), 1500))]); return 'erfüllt'; }
        catch (e) { return String(e && e.message || e); }
      });
      assert(r !== 'HÄNGT', 'tx() meldet den Abbruch nicht');
      return r;
    } finally { await a.ctx.close(); }
  });
  // ---------------- Datenmodell und Migration (Version 1.2.0 und 1.3.0)
  const FIX = JSON.parse(read('tests/fixtures/v1-daten.json'));
  // Tabellen des Altstands (Version 1), unabhängig vom Code der App aufgeschrieben
  const V1_IDS = ['jumping-jacks', 'squats', 'push-ups', 'reverse-crunches', 'glute-bridge', 'reverse-lunges', 'superman-rows', 'plank', 'high-knees', 'hip-hinge', 'push-up-rotation', 'side-plank'];
  const V1_NAMES = { 'Jumping Jacks': 'jumping-jacks', Squats: 'squats', 'Push-ups': 'push-ups', 'Reverse Crunches': 'reverse-crunches', 'Glute Bridge': 'glute-bridge', 'Reverse Lunges': 'reverse-lunges', 'Superman-Rudern (Zug)': 'superman-rows', Plank: 'plank', 'High Knees': 'high-knees', 'Hip Hinge': 'hip-hinge', 'Push-up Rotation': 'push-up-rotation', 'Side Plank links': 'side-plank', 'Side Plank rechts': 'side-plank' };
  // Tabellen für den Schritt Version 2 → 3 (Namen, Variantentexte, Variantenindex), ebenfalls unabhängig vom Code der App
  const V3_NAME = { 'jumping-jacks': 'Hampelmann', squats: 'Kniebeuge', 'push-ups': 'Liegestütz', 'reverse-crunches': 'Umgekehrter Crunch', 'glute-bridge': 'Beckenheben', 'reverse-lunges': 'Ausfallschritt rückwärts', 'superman-rows': 'Superman-Rudern', plank: 'Unterarmstütz', 'high-knees': 'Kniehebelauf', 'hip-hinge': 'Good Morning', 'push-up-rotation': 'Liegestütz mit Rotation', 'side-plank': 'Seitstütz' };
  const V3_SIDE = { 'Side Plank links': 'Seitstütz links', 'Side Plank rechts': 'Seitstütz rechts' };
  const V3_VAR = {
    'jumping-jacks': { 'Jumping Jacks': 'Hampelmann', 'Squat Jacks (Jacks mit Hocke)': 'Hampelmann mit Hocke' },
    'push-ups': { Liegestütze: 'Liegestütz', 'Archer-Liegestütze': 'Bogen-Liegestütz' },
    'reverse-crunches': { 'Reverse Crunches': 'Umgekehrter Crunch', 'Reverse Crunches langsam, Beine gestreckt': 'Umgekehrter Crunch langsam, Beine gestreckt' },
    'glute-bridge': { 'Glute Bridge': 'Beckenheben', 'Glute Bridge, 2 s Halten oben': 'Beckenheben, 2 s Halten oben', 'Einbeinige Glute Bridge': 'Einbeiniges Beckenheben' },
    'reverse-lunges': { 'Reverse Lunge': 'Ausfallschritt rückwärts', 'Reverse Lunge, 3 s Absenken': 'Ausfallschritt rückwärts, 3 s Absenken' },
    plank: { 'Plank mit Beinheben': 'Unterarmstütz mit Beinheben' },
    'hip-hinge': { 'Good Morning (Hip Hinge)': 'Good Morning' },
  };
  const V3_KEEP = ['glute-bridge', 'hip-hinge']; // diese zwei behalten alle drei Stufen, bei den anderen zehn fällt die erleichterte Stufe weg
  const v3s = (id, s) => V3_KEEP.includes(id) ? Math.min(2, Math.max(0, s)) : Math.min(1, Math.max(0, s - 1));
  const v3seg = (g) => { const id = g.exerciseId; return { ...g, ex: id ? (V3_SIDE[g.ex] || V3_NAME[id]) : g.ex, variant: (id && V3_VAR[id] && V3_VAR[id][g.variant]) || g.variant }; };
  const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
  const dump = (page) => page.evaluate(() => new Promise((res, rej) => {
    const r = indexedDB.open('fit30');
    r.onsuccess = () => {
      const d = r.result, out = { version: d.version, kv: {}, hist: [] }, t = d.transaction(['kv', 'hist'], 'readonly');
      const c = t.objectStore('kv').openCursor(); c.onsuccess = () => { const x = c.result; if (x) { out.kv[x.key] = x.value; x.continue(); } };
      t.objectStore('hist').getAll().onsuccess = (e) => { out.hist = e.target.result; };
      t.oncomplete = () => { d.close(); res(out); }; t.onerror = () => rej(t.error);
    };
    r.onerror = () => rej(r.error);
  }));
  const seedDb = (page, fx, ver = 1) => page.evaluate((fx, ver) => new Promise((res, rej) => {
    const r = indexedDB.open('fit30', ver);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('hist', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => {
      const d = r.result, t = d.transaction(['kv', 'hist'], 'readwrite');
      for (const [k, v] of Object.entries(fx.kv)) t.objectStore('kv').put(v, k);
      for (const h of fx.hist) t.objectStore('hist').put(h);
      t.oncomplete = () => { d.close(); res(); }; t.onerror = () => rej(t.error);
    };
    r.onerror = () => rej(r.error);
  }), fx, ver);
  const waitApp = (page) => page.waitForFunction(() => document.getElementById('m') && document.getElementById('m').children.length > 0, { timeout: 8000 });
  // Seite mit Altbestand (Datenbank Version 1) vorbereiten, App noch nicht geladen
  async function legacyApp(fx = FIX, hook, ver = 1) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push('Skriptfehler: ' + e.message));
    page.on('dialog', (d) => d.accept());
    await page.emulateTimezone('Europe/Berlin');
    await page.goto(URL_BASE + 'manifest.json', { waitUntil: 'load' }); // gleiche Herkunft, ohne die App zu starten
    await seedDb(page, fx, ver);
    if (hook) await page.evaluateOnNewDocument(hook);
    return { ctx, page, problems, open: async () => { await page.goto(URL_BASE + 'index.html', { waitUntil: 'load' }); await waitApp(page); } };
  }

  await test('B15', 'Migration: Altbestand (Version 1) wird über beide Schritte vollständig auf Version 3 übernommen', async () => {
    const a = await legacyApp();
    try {
      await a.open();
      const d = await dump(a.page);
      assert(d.version === 3, 'Datenbank-Version ' + d.version);
      assert(['progress', 'session', 'snd', 'theme', 'legacy1', 'legacy2'].every((k) => k in d.kv) && !['level', 'skips', 'prog', 'meta'].some((k) => k in d.kv), 'kv-Schlüssel: ' + Object.keys(d.kv).join(','));
      assert(d.kv.snd === false && d.kv.theme === 'dark', 'Ton/Design nicht übernommen');
      // Fortschritt (Variantenindex nach Version 3 verschoben, eine Runde)
      const p = d.kv.progress.fit30, m = FIX.kv.meta;
      assert(p.level === 'F' && p.stage === m.stage && p.ptr === m.ptr && p.rc === (m.rc || 0) && p.r === 1 && p.ru === 0, 'Stufe/Zeiger/Zähler/Runden: ' + JSON.stringify(p));
      const exp = {}; V1_IDS.forEach((id, i) => { exp[id] = { s: v3s(id, FIX.kv.prog[i].s), w: FIX.kv.prog[i].w, pain: !!FIX.kv.prog[i].pain }; });
      assert(canon(p.ex) === canon(exp), 'Dauer/Variante je Übung weichen ab:\n' + canon(p.ex) + '\n' + canon(exp));
      // Verlauf: alte Felder unverändert, neue Felder ergänzt, Namen und Variantentexte über die Übungs-ID erneuert
      assert(d.hist.length === FIX.hist.length, 'Verlauf: ' + d.hist.length + ' statt ' + FIX.hist.length);
      FIX.hist.forEach((o, i) => {
        const want = { ...o, programId: 'fit30', sessionId: 'fit30-ganzkoerper', count: 13, rounds: 1, segments: o.segments.map((s) => v3seg({ ...s, exerciseId: V1_NAMES[s.ex] || null })) };
        if (o.fb) want.fb = { ...o.fb, pe: o.fb.pe == null ? null : V1_IDS[o.fb.pe] };
        assert(canon(d.hist[i]) === canon(want), `Verlaufseintrag ${o.id} (${o.status}) weicht ab:\n${canon(d.hist[i])}\n${canon(want)}`);
      });
      assert(d.hist.find((h) => h.fb && h.fb.pe).fb.pe === 'reverse-crunches', 'Schmerz-Übung (alte Nummer 3) nicht auf reverse-crunches abgebildet');
      // unterbrochene Einheit (bleibt Format 3, Namen neu)
      const s = d.kv.session, o = FIX.kv.session;
      assert(s.v === 3 && s.si === o.si && s.remain === o.remain && s.act === o.act && s.day === o.day && s.segs.length === 25 && s.log.length === o.log.length, 'Einheit: ' + JSON.stringify({ v: s.v, si: s.si, n: s.segs.length }));
      assert(s.segs.every((g, i) => g.t === o.segs[i].t && g.d === o.segs[i].d && g.k === o.segs[i].e), 'Abschnitte (Art/Dauer/Nummer) weichen ab');
      assert(s.segs.filter((g) => g.t === 'w').every((g) => g.ex === V1_IDS[Math.min(g.k, 11)] && g.sd === (g.k === 11 ? 0 : g.k === 12 ? 1 : -1)), 'Übungs-IDs/Seiten der Abschnitte');
      assert(s.segs.filter((g) => g.t === 'w').every((g) => g.n === (g.sd === 0 ? 'Seitstütz links' : g.sd === 1 ? 'Seitstütz rechts' : V3_NAME[g.ex])), 'Namen der Abschnitte: ' + s.segs.filter((g) => g.t === 'w').map((g) => g.n).join(', '));
      assert(s.log.every((l, i) => l.exerciseId === V1_NAMES[o.log[i].ex] && canon(l) === canon(v3seg({ ...o.log[i], exerciseId: V1_NAMES[o.log[i].ex] }))), 'Protokoll der Einheit');
      // Sicherheitskopien
      const L = d.kv.legacy1;
      assert(canon(L.prog) === canon(FIX.kv.prog) && canon(L.meta) === canon(FIX.kv.meta) && canon(L.session) === canon(FIX.kv.session), 'legacy1 enthält nicht die Alt-Werte');
      const L2 = d.kv.legacy2;
      assert(L2.progress.fit30.ex.squats.s === FIX.kv.prog[1].s && L2.hist.length === FIX.hist.length && L2.hist[0].segments[0].ex === FIX.hist[0].segments[0].ex && L2.session.v === 3, 'legacy2 enthält nicht den Stand von Version 2');
      return `${d.hist.length} Einträge, Stufe ${p.stage}, Einheit bei Abschnitt ${s.si + 1}`;
    } finally { await a.ctx.close(); }
  });

  await test('B16', 'Migration: App zeigt den Altbestand richtig an; unterbrochene Einheit lässt sich fortsetzen; zweiter Start ändert nichts', async () => {
    const a = await legacyApp();
    try {
      await a.open();
      const home = await a.page.evaluate(() => ({ h1: document.querySelector('#m h1').textContent, txt: document.getElementById('m').innerText }));
      assert(/Tag 7 von 30/.test(home.h1) && /Unterbrochenes Training/.test(home.txt) && /noch 0:11/.test(home.txt), 'Startseite: ' + home.txt.replace(/\n+/g, ' | '));
      const set = await a.page.evaluate(() => { go('set'); return document.getElementById('m').innerText; });
      assert(/Belastungsstufe 1/.test(set) && /Version 1\.\d+\.\d+/.test(set), 'Mehr: ' + set.replace(/\n+/g, ' | '));
      const his = await a.page.evaluate(() => { go('his'); return document.getElementById('m').innerText; });
      assert(/unvollständig/.test(his) && /abgebrochen/.test(his), 'Verlauf zeigt unvollständig/abgebrochen nicht: ' + his.replace(/\n+/g, ' | '));
      const before = canon(await dump(a.page));
      await a.page.reload({ waitUntil: 'load' }); await waitApp(a.page);
      assert(canon(await dump(a.page)) === before, 'zweiter Start hat Daten verändert');
      // Einheit fortsetzen und beenden
      const r = await a.page.evaluate(async () => {
        let o_ui;
        go('home'); resumeUI(); const si0 = S.si; o_ui = { nm: document.getElementById('nm').textContent, vr: document.getElementById('vr').textContent, rnd: document.getElementById('rnd').textContent, pos: document.getElementById('pos').textContent };
        while (S) { S.remain = 0; advance(true); await new Promise((r) => setTimeout(r, 0)); }
        await new Promise((r) => setTimeout(r, 600));
        const h = await hAll(); const x = h[h.length - 1];
        return { ui: o_ui, si0, n: h.length, status: x.status, total: x.total, pid: x.programId, count: x.count, ids: x.segments.every((s) => s.exerciseId), done: x.segments.filter((s) => s.done).length };
      });
      assert(r.ui.nm === 'Pause' && r.ui.vr === 'Gleich: Ausfallschritt rückwärts' && r.ui.rnd === 'Runde 1 von 1' && r.ui.pos === 'Pause nach Abschnitt 5', 'laufende Einheit (Version 3 ohne Runden): ' + JSON.stringify(r.ui));
      assert(r.si0 === 9 && r.n === FIX.hist.length + 1 && r.status === 'done' && r.total >= 300 && r.pid === 'fit30' && r.count === 13 && r.ids && r.done === 13, 'fortgesetzte Einheit: ' + JSON.stringify(r));
      return `fortgesetzt ab Abschnitt ${r.si0 + 1}, Dauer ${r.total} s`;
    } finally { await a.ctx.close(); }
  });

  await test('B17', 'Migration: Sonderfälle (leer, Level Profi, ungültige Werte, beschädigte Einheit, fehlende Felder)', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(() => {
        const o = {};
        o.leer = migrateV1({ kv: {}, hist: [] });
        o.profi = migrateV1({ kv: { level: 'P' }, hist: [] });
        o.kaputt = migrateV1({ kv: { level: 'X', meta: { stage: 'x', ptr: null }, prog: [{ s: 9, w: 'x', pain: 1 }, null, { s: -3, w: 55 }] }, hist: [] });
        o.skips = migrateV1({ kv: { skips: [3] }, hist: [] });
        const seg = { t: 'w', e: 0, d: 30 }, ok = { v: 2, day: 2, lv: 'F', si: 0, remain: 5000, endAt: 1, run: false, t0: 1, act: 0, segs: [seg], log: [] };
        o.sessOk = migrateV1({ kv: { session: ok }, hist: [] });
        o.sessV1 = migrateV1({ kv: { session: { ...ok, v: 1 } }, hist: [] });
        o.sessE99 = migrateV1({ kv: { session: { ...ok, segs: [{ t: 'w', e: 99, d: 5 }] } }, hist: [] });
        o.sessNull = migrateV1({ kv: { session: { ...ok, segs: [null] } }, hist: [] });
        o.hist = migrateV1({ kv: {}, hist: [
          { id: 1, status: 'done', day: 1, segments: [{ ex: 'Side Plank rechts' }, { ex: 'Unbekannt' }, null], fb: { r: 1, t: 0, p: 1, pe: 11 }, planned: 25 },
          { id: 2, status: 'aborted', day: 2, segments: null, fb: { r: 0, t: 0, p: 0, pe: null } },
          { id: 3, status: 'done', day: 3, segments: [], fb: { pe: 99 } },
        ] }).hist;
        return o;
      });
      const ids = Object.keys(r.leer.set.progress.fit30.ex);
      assert(canon(ids.slice().sort()) === canon(V1_IDS.slice().sort()), 'Übungs-IDs: ' + ids.join());
      assert(r.leer.set.progress.fit30.level === 'F' && V1_IDS.every((id) => canon(r.leer.set.progress.fit30.ex[id]) === canon({ s: 1, w: 30, pain: false })), 'leer: Standardwerte (Fortgeschritten, 30 s)');
      assert(r.leer.del.join() === 'level,skips,prog,meta' && !('session' in r.leer.set) && canon(r.leer.set.legacy1) === '{}', 'leer: Löschliste/Sicherheitskopie');
      assert(V1_IDS.every((id) => r.profi.set.progress.fit30.ex[id].s === 2) && r.profi.set.progress.fit30.level === 'P', 'Profi startet mit Variante 3');
      const k = r.kaputt.set.progress.fit30;
      assert(k.level === 'F' && k.stage === 0 && k.ptr === 0 && k.rc === 0, 'ungültige Meta/Level: ' + JSON.stringify(k));
      assert(canon(k.ex['jumping-jacks']) === canon({ s: 2, w: 30, pain: true }) && canon(k.ex.squats) === canon({ s: 1, w: 30, pain: false }) && canon(k.ex['push-ups']) === canon({ s: 0, w: 55, pain: false }) && canon(k.ex.plank) === canon({ s: 1, w: 30, pain: false }), 'ungültige Werte: ' + canon(k.ex));
      assert(canon(r.skips.set.legacy1.skips) === '[3]', 'skips bleiben in der Sicherheitskopie');
      const s = r.sessOk.set.session;
      assert(s && s.v === 3 && s.segs[0].ex === 'jumping-jacks' && s.segs[0].p === 20 && s.segs[0].sd === -1 && s.remain === 5000 && !r.sessOk.del.includes('session'), 'gültige Einheit: ' + JSON.stringify(s));
      for (const n of ['sessV1', 'sessE99', 'sessNull']) assert(!('session' in r[n].set) && r[n].del.includes('session') && r[n].set.legacy1.session, n + ': beschädigte Einheit muss verworfen, aber gesichert werden');
      const h = r.hist;
      assert(h[0].segments.length === 2 && h[0].segments[0].exerciseId === 'side-plank' && h[0].segments[1].exerciseId === null && h[0].fb.pe === 'side-plank' && h[0].count === 13, 'Verlauf 1: ' + canon(h[0]));
      assert(canon(h[1].segments) === '[]' && h[1].fb.pe === null && h[1].count === 13 && h[1].status === 'aborted', 'Verlauf 2: ' + canon(h[1]));
      assert(h[2].fb.pe === null, 'unbekannte Übungsnummer wird zu null: ' + canon(h[2]));
      return '11 Fälle';
    } finally { await a.ctx.close(); }
  });

  await test('B18', 'Datenmodell: Verweise, Progressionsgruppen, Posen und Plan sind in sich stimmig', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(() => {
        const bad = [], chk = (c, m) => { if (!c) bad.push(m); };
        const uniq = (xs) => new Set(xs).size === xs.length;
        chk(uniq(EXERCISES.map((x) => x.id)) && uniq(SESSIONS.map((x) => x.id)) && uniq(PROGRAMS.map((x) => x.id)), 'IDs nicht eindeutig');
        for (const x of EXERCISES) {
          chk(/^[a-z0-9-]+$/.test(x.id), x.id + ': ID-Form'); chk(x.name && x.type === 'zeit', x.id + ': Name/Typ');
          chk(Array.isArray(x.variants) && x.variants.length >= 2 && uniq(x.variants) && x.variants.every((v) => typeof v === 'string' && v), x.id + ': Varianten (mindestens 2, verschieden)');
          chk(Number.isInteger(x.cap) && x.cap > 0, x.id + ': Obergrenze');
          const p = x.pose; chk(p && p.per > 0, x.id + ': Tempo');
          for (const k of ['a', 'b']) chk(p && p[k].length === 22 && p[k].every((v, i) => Number.isFinite(v) && v >= 0 && v <= (i % 2 ? 120 : 200)), `${x.id}: Pose ${k} (22 Zahlen im Bild)`);
          if (x.sides) chk(x.sides.length === 2 && x.sides.every((s) => s.name), x.id + ': Seiten');
          chk(typeof x.tip === 'string' && x.tip.length >= 40 && x.tip.length <= 220 && !/[<>&]/.test(x.tip), x.id + ': Kurzbeschreibung fehlt oder ist unpassend (40 bis 220 Zeichen, ohne <, > und &)');
        }
        for (const se of SESSIONS) for (const it of se.items) { chk(EXI[it.ex], se.id + ': unbekannte Übung ' + it.ex); chk(Number.isInteger(it.pause) && it.pause > 0, se.id + ': Pause ' + it.ex); }
        for (const pr of PROGRAMS) {
          chk(pr.min > 0 && pr.step > 0 && pr.base >= pr.min && (pr.base - pr.min) % pr.step === 0, pr.id + ': min/base/step');
          chk(Number.isInteger(pr.rounds) && pr.rounds >= 1 && pr.roundPause > 0 && (pr.fixed ? pr.r2at === pr.base && pr.min === pr.base : pr.r2at > pr.base && (pr.r2at - pr.base) % pr.step === 0), pr.id + ': Runden (rounds/roundPause/r2at)');
          chk(LV.every((lv) => { const L = pr.levels[lv]; return L && L.r >= 1 && L.r <= pr.rounds && L.w >= pr.min && (L.w - pr.min) % pr.step === 0 && L.s >= 0; }), pr.id + ': Startpunkte der Level');
          chk(pr.days.every((d) => (d.rest === true) !== !!d.session && (!d.session || SEI[d.session])), pr.id + ': Tage (Ruhetag oder gültige Einheit)');
          const used = progExIds(pr), grp = pr.groups.flat();
          chk(uniq(grp) && grp.length === used.length && used.every((id) => grp.includes(id)), pr.id + ': Gruppen müssen jede Übung genau einmal enthalten');
          for (const id of used) { const e = EXI[id]; chk(pr.fixed || ((e.cap - pr.min) % pr.step === 0 && e.cap - 2 * pr.step >= pr.min && e.cap >= pr.r2at), `${pr.id}/${id}: Obergrenze passt nicht zur Schrittweite`); for (const lv of LV) chk(pr.levels[lv].s < 99 && newState(pr, lv).ex[id].s <= e.variants.length - 1, `${pr.id}/${id}: Startvariante ${lv}`); }
          for (const lv of LV) { const s = newState(pr, lv); chk(canon0(Object.keys(s.ex)) === canon0(used), pr.id + ': Startzustand ' + lv); chk(JSON.stringify(normState(pr, s)) === JSON.stringify(s), pr.id + ': normState verändert gültigen Zustand'); }
          { const g = JSON.parse(JSON.stringify(newState(pr, 'F'))); g.r = 9; g.ru = 5; g.stage = 2; const n = normState(pr, g); chk(n.r === pr.rounds && n.ru === 0, pr.id + ': normState Runden/ru'); const h = JSON.parse(JSON.stringify(newState(pr, 'F'))); h.r = pr.rounds; h.ru = 3; h.stage = 4; const m = normState(pr, h); chk(m.r === pr.rounds && m.ru === (pr.rounds > 1 ? 3 : 0), pr.id + ': normState behält ru'); }
          for (const g of [null, undefined, 5, 'x', [], {}, { ex: 7 }, { level: 'Z', stage: -4, ptr: 99, ex: { plank: { s: 99, w: 'a' } } }]) { try { const s = normState(pr, g); chk(canon0(Object.keys(s.ex)) === canon0(used) && s.ptr < pr.groups.length, pr.id + ': normState ' + JSON.stringify(g)); } catch (e) { bad.push(pr.id + ': normState wirft bei ' + JSON.stringify(g)); } }
        }
        function canon0(x) { return JSON.stringify([...x].sort()); }
        // Plan der Ganzkörper-Einheit
        st = newState(PR, 'A'); const se = sesOf(1), sg = buildSegs(se), w = sg.filter((x) => x.t === 'w');
        chk(sg.length === 25 && w.length === 13 && sg.every((x, i) => x.t === (i % 2 ? 'r' : 'w')) && segsDur(sg) === 640 && sg.every((x) => x.rd === 1 && !x.br), 'Plan (Anfänger): 25 Abschnitte, 13 Übungen, 640 s, eine Runde');
        chk(segsDur(buildSegs(sesOf(1))) === 640 && (st = newState(PR, 'F'), segsDur(buildSegs(sesOf(1)))) === 770, 'Dauer: Anfänger 640 s, Fortgeschritten 770 s');
        st = newState(PR, 'A'); st.r = 2; const s2 = buildSegs(se);
        chk(s2.length === 51 && nWork(s2) === 26 && s2[25].br === 1 && s2[25].t === 'r' && s2[25].d === PR.roundPause && s2[25].rd === 1 && s2[26].t === 'w' && s2[26].rd === 2 && s2[26].k === 0 && s2[50].t === 'w' && s2[50].rd === 2 && segsDur(s2) === 1340 && nRounds(s2) === 2, 'Plan mit zwei Runden: 51 Abschnitte, Rundenpause, 1340 s');
        chk(s2.filter((x) => x.t === 'w').every((x, i) => x.k === i % 13) && s2.filter((x) => x.t === 'r' && !x.br).length === 24, 'Plan mit zwei Runden: Nummer je Runde, 24 gewöhnliche Pausen');
        st = newState(PR, 'A');
        chk(w[11].n === 'Seitstütz links' && w[12].n === 'Seitstütz rechts' && w[11].ex === w[12].ex && w[11].sd === 0 && w[12].sd === 1 && sg[23].d === 20 && sg[24].t === 'w', 'Seitstütz: zwei Seiten, 20 s Pause dazwischen, keine Pause am Ende');
        const pl = poseOf(w[11], 'F'), pr2 = poseOf(w[12], 'F');
        chk(pr2.a.every((v, i) => v === (i % 2 ? pl.a[i] : 200 - pl.a[i])), 'rechte Seite ist die gespiegelte linke');
        chk(poseOf(w[0], 'P').per < poseOf(w[0], 'F').per && poseOf(w[1], 'P').per === poseOf(w[1], 'F').per, 'Profi: nur Hampelmann/Kniehebelauf schneller');
        chk(PROGRAMS.length >= 1 && ND === 30 && NT === 24 && PR.days.filter((d) => d.rest).map((d) => PR.days.indexOf(d) + 1).join() === '5,9,13,18,22,27', 'Fit30: 30 Tage, 24 Trainingstage, Ruhetage 5, 9, 13, 18, 22, 27');
        return bad;
      });
      assert(!r.length, r.join(' | '));
      return 'Übungen, Einheit, Programm, Zustand, Posen';
    } finally { await a.ctx.close(); }
  });

  await test('B19', 'Neustart: Fortschritt und Verlauf bleiben erhalten, Verlauf trägt Programm-, Einheits- und Übungs-IDs; Export enthält alles', async () => {
    const a = await freshApp();
    try {
      await playWorkout(a.page, W(13));
      await a.page.evaluate(() => { fbA(0); fbA(0); fbA(0); });
      await a.page.waitForFunction(() => /Gespeichert/.test(document.getElementById('sh').innerText), { timeout: 5000 });
      const live = await a.page.evaluate(() => ({ st: JSON.parse(JSON.stringify(st)), exp: exportData() }));
      assert(live.st.stage === 1 && live.st.r === 2 && live.st.ru === 1, 'Stufe nach „Zu leicht + Sauber“ (Fortgeschritten steht an der Runde 2): ' + JSON.stringify([live.st.stage, live.st.r, live.st.ru]));
      assert(live.exp.format === 4 && live.exp.version === (await a.page.evaluate(() => VERSION)) && live.exp.custom.v === 1 && live.exp.progress.fit30.stage === 1 && live.exp.history.length === 1 && live.exp.history[0].programId === 'fit30', 'Export: ' + Object.keys(live.exp).join());
      await a.page.reload({ waitUntil: 'load' }); await waitApp(a.page);
      const after = await a.page.evaluate(() => ({ st: JSON.parse(JSON.stringify(st)), h: hist.map((x) => ({ pid: x.programId, sid: x.sessionId, count: x.count, ids: x.segments.every((s) => s.exerciseId), rounds: x.rounds, ch: x.changes.length > 0, stage: x.stage, status: x.status })) }));
      assert(canon(after.st) === canon(live.st), 'Fortschritt nach Neustart anders');
      assert(canon(after.h) === canon([{ pid: 'fit30', sid: 'fit30-ganzkoerper', count: 13, ids: true, rounds: 1, ch: true, stage: 1, status: 'done' }]), 'Verlauf: ' + canon(after.h));
      const d = await dump(a.page);
      assert(d.version === 3 && !('legacy1' in d.kv) && !('legacy2' in d.kv) && ['level', 'skips', 'prog', 'meta'].every((k) => !(k in d.kv)), 'Neuinstallation: ' + d.version + ' ' + Object.keys(d.kv).join());
    } finally { await a.ctx.close(); }
  });

  await test('B20', 'Level wechseln: gleiches Level ändert nichts; anderes setzt mit Rückfrage zurück und bleibt nach Neustart', async () => {
    const a = await freshApp();
    try {
      await a.page.evaluate(async () => { await stg(1); await stg(1); });
      const n0 = a.ctl.msgs.length;
      const same = await a.page.evaluate(() => { const b = JSON.stringify(st); setLv('F'); return JSON.stringify(st) === b && st.stage === 2; });
      assert(same && a.ctl.msgs.length === n0, 'Tippen auf das aktuelle Level darf weder zurücksetzen noch nachfragen');
      a.ctl.accept = false;
      await a.page.evaluate(() => setLv('P'));
      assert(/zurücksetzen/.test(a.ctl.msgs.at(-1)), 'Rückfrage fehlt: ' + a.ctl.msgs.at(-1));
      assert((await a.page.evaluate(() => st.level + st.stage)) === 'F2', 'Abbrechen muss alles lassen');
      a.ctl.accept = true;
      await a.page.evaluate(() => setLv('P')); await sleep(300);
      await a.page.reload({ waitUntil: 'load' }); await waitApp(a.page);
      const r = await a.page.evaluate(() => ({ level: st.level, stage: st.stage, s: Object.values(st.ex).every((x) => x.s === 1 && x.w === 30), rounds: st.r }));
      assert(r.level === 'P' && r.stage === 0 && r.s && r.rounds === 2, 'nach Neustart: ' + JSON.stringify(r));
    } finally { await a.ctx.close(); }
  });

  await test('B21', 'Migration schlägt fehl: Datenbank bleibt unverändert in Version 1, Hinweis erscheint, nächster Start migriert über beide Schritte', async () => {
    const hook = () => { const o = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { if (k === 'progress') throw new Error('Testfehler beim Schreiben'); return o.apply(this, arguments); }; };
    const a = await legacyApp(FIX, hook);
    try {
      await a.open();
      const txt = await a.page.evaluate(() => document.getElementById('m').innerText);
      assert(/Daten nicht lesbar/.test(txt) && /nichts gelöscht/.test(txt), 'Hinweis fehlt: ' + txt.replace(/\n+/g, ' | '));
      const d = await dump(a.page);
      assert(d.version === 1, 'Datenbank hätte in Version 1 bleiben müssen: ' + d.version);
      assert(canon(d.kv) === canon(FIX.kv) && canon(d.hist) === canon(FIX.hist), 'Altbestand wurde verändert');
      assert(!a.problems.length, a.problems.join(' | '));
      const b = await a.ctx.newPage();                       // gleicher Speicher, ohne den künstlichen Fehler
      b.on('pageerror', (e) => a.problems.push(e.message));
      await b.goto(URL_BASE + 'index.html', { waitUntil: 'load' }); await waitApp(b);
      const d2 = await dump(b);
      assert(d2.version === 3 && d2.kv.progress && d2.kv.legacy1 && d2.kv.legacy2 && d2.hist.length === FIX.hist.length, 'zweiter Versuch: ' + d2.version);
      assert(!/Daten nicht lesbar/.test(await b.evaluate(() => document.getElementById('m').innerText)), 'Hinweis müsste verschwunden sein');
      return 'v1 unverändert, danach Version 3';
    } finally { await a.ctx.close(); }
  });

  // ---------------- Runden, Tagesansicht, Namen, Migration 2 → 3 (Version 1.3.0)
  const FIX2 = JSON.parse(read('tests/fixtures/v2-daten.json'));
  // Variantenlisten des Stands von Version 2 (leicht → schwer), unabhängig vom Code der App aufgeschrieben
  const V2_VARIANTS = {
    'jumping-jacks': ['Step Jacks', 'Jumping Jacks', 'Squat Jacks (Jacks mit Hocke)'], squats: ['Teilkniebeuge', 'Kniebeuge, volle Tiefe', 'Kniebeuge, 3 s Absenken, 1 s Pause unten'],
    'push-ups': ['Knie-Liegestütze', 'Liegestütze', 'Archer-Liegestütze'], 'reverse-crunches': ['Kleine Crunches', 'Reverse Crunches', 'Reverse Crunches langsam, Beine gestreckt'],
    'glute-bridge': ['Glute Bridge', 'Glute Bridge, 2 s Halten oben', 'Einbeinige Glute Bridge'], 'reverse-lunges': ['Reverse Lunge, kleiner Umfang', 'Reverse Lunge', 'Reverse Lunge, 3 s Absenken'],
    'superman-rows': ['Superman-Halten mit Armheben', 'Superman-Rudern (W-Zug)', 'Superman-Rudern, 2 s Halten'], plank: ['Unterarmstütz auf Knien', 'Unterarmstütz', 'Plank mit Beinheben'],
    'high-knees': ['Moderates Knieheben', 'Kniehebelauf', 'Schneller Kniehebelauf'], 'hip-hinge': ['Good Morning (Hip Hinge)', 'Good Morning, 3 s Absenken', 'Einbeiniges Kreuzheben'],
    'push-up-rotation': ['Knie-Liegestütz mit Rotation', 'Liegestütz mit Rotation', 'Rotation mit T-Stütz'], 'side-plank': ['Seitstütz, Knie angewinkelt', 'Seitstütz', 'Seitstütz, oberes Bein angehoben'],
  };
  const ENGLISH = /Jumping|Jacks|Squat|Push|Plank|Reverse|Glute|Hip |High Knees|Archer|Side |Dead|Bug\b|Bird|Dog\b|Mountain|Climber|Bicycle|Russian/;
  // zwei Runden im Training durchspielen: die ersten n Übungen gemacht, der Rest übersprungen; Pausen immer gemacht
  const play2 = (page, n) => page.evaluate((n) => { let w = 0; while (S) { const g = S.segs[S.si]; if (g.t === 'w') { if (w++ < n) { S.remain = 0; advance(true); } else document.getElementById('bS').click(); } else { S.remain = 0; advance(true); } } }, n);
  const sheetUp = (page) => page.waitForFunction(() => !S && !document.getElementById('sheet').classList.contains('hide'), { timeout: 8000 });

  await test('B22', 'Steigerung mit Runden: Dauer bis 40 s, zweite Runde bei 30 s, dann bis zur Obergrenze, dann schwerere Variante; Abstieg kehrt um', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(() => {
        const up = { r: 0, t: 0, p: 0 }, down = { r: 2, t: 0, p: 0 }, o = {};
        const snap = () => JSON.parse(JSON.stringify(st));
        const ws = () => Object.values(st.ex).map((x) => x.w), ss = () => Object.values(st.ex).map((x) => x.s);
        const run = (n, x = up) => { let c; for (let i = 0; i < n; i++) c = applyProg(x); return c; };
        // Anfänger: sechs Schritte bis 40 s, siebter Schritt = zweite Runde
        st = newState(PR, 'A'); o.start = snap();
        run(5); o.a5 = { r: st.r, notAll40: !ws().every((w) => w === 40), max: Math.max(...ws()), s0: ss().every((x) => x === 0), stage: st.stage };
        run(1); o.a6 = { r: st.r, all40: ws().every((w) => w === 40), stage: st.stage };
        const c7 = run(1); o.a7 = { r: st.r, ru: st.ru, stage: st.stage, all30: ws().every((w) => w === 30), s0: ss().every((x) => x === 0), ch: c7.join('|') };
        run(9); o.a16 = { r: st.r, stage: st.stage, all45: ws().every((w) => w === 45), s0: ss().every((x) => x === 0) };
        run(1); o.a17 = { pu: st.ex['push-ups'], pl: st.ex.plank, sq: st.ex.squats, stage: st.stage };
        // Umkehr: n Schritte hoch, n runter = Ausgangszustand (bis Stufe 16 genau)
        o.round = [1, 6, 7, 8, 12, 16].map((n) => { st = newState(PR, 'A'); const b = JSON.stringify(st); run(n); run(n, down); return [n, JSON.stringify(st) === b]; }).filter((x) => !x[1]).map((x) => x[0]);
        st = newState(PR, 'A'); run(7); const cd = run(1, down); o.d7 = { r: st.r, ru: st.ru, stage: st.stage, all40: ws().every((w) => w === 40), ch: cd.join('|') };
        run(1); o.d7b = { r: st.r, stage: st.stage, all30: ws().every((w) => w === 30) };
        // Fortgeschritten steht an der zweiten Runde, Profi hat sie schon
        st = newState(PR, 'F'); o.f0 = { r: st.r, all40: ws().every((w) => w === 40), s0: ss().every((x) => x === 0) };
        run(1); o.f1 = { r: st.r, ru: st.ru, stage: st.stage, all30: ws().every((w) => w === 30) };
        st = newState(PR, 'F'); run(1, down); o.fdown = { stage: st.stage, r: st.r };
        st = newState(PR, 'P'); o.p0 = { r: st.r, ru: st.ru, s1: ss().every((x) => x === 1), all30: ws().every((w) => w === 30) };
        // Länge der Leiter und: eine Stufe zählt nur, wenn sich etwas ändert (Dauer, Variante oder Runden)
        o.max = {};
        for (const lv of ['A', 'F', 'P']) {
          st = newState(PR, lv); let bad = 0, last = '';
          for (let i = 0; i < 80; i++) { const b = JSON.stringify([st.r, st.ex]), s0 = st.stage, c = applyProg(up); if ((JSON.stringify([st.r, st.ex]) !== b) !== (st.stage > s0)) bad++; last = c[0]; }
          o.max[lv] = { stage: st.stage, bad, last, r: st.r, final: ws().every((w, i) => w === Object.values(EXI)[i].cap) };
        }
        // Sitzungen bis zur zweiten Runde (Anfänger)
        const n2 = (x) => { st = newState(PR, 'A'); let n = 0; while (st.r < 2 && n < 99) { applyProg(x); n++; } return n; };
        o.sess = { leicht: n2({ r: 0, t: 0, p: 0 }), richtig: n2({ r: 1, t: 0, p: 0 }) };
        // Schmerz hält die Stufe
        st = newState(PR, 'F'); const cp = applyProg({ r: 0, t: 0, p: 1, pe: 'plank' }); o.pain = { stage: st.stage, r: st.r, msg: cp[0] };
        return o;
      });
      assert(r.start.r === 1 && r.start.ru === 0 && Object.values(r.start.ex).every((x) => x.s === 0 && x.w === 30), 'Anfänger startet mit Variante 1, 30 s, einer Runde');
      assert(r.a5.r === 1 && r.a5.notAll40 && r.a5.max === 40 && r.a5.s0 && r.a5.stage === 5, 'nach 5 Schritten: ' + JSON.stringify(r.a5));
      assert(r.a6.r === 1 && r.a6.all40 && r.a6.stage === 6, 'nach 6 Schritten sind alle bei 40 s, noch eine Runde: ' + JSON.stringify(r.a6));
      assert(r.a7.r === 2 && r.a7.ru === 7 && r.a7.stage === 7 && r.a7.all30 && r.a7.s0 && /Neue Stufe: 2 Runden, je Übung 30 s/.test(r.a7.ch), '7. Schritt = zweite Runde, Dauer zurück auf 30 s: ' + JSON.stringify(r.a7));
      assert(r.a16.r === 2 && r.a16.stage === 16 && r.a16.all45 && r.a16.s0, 'Stufe 16: alle bei 45 s, noch keine schwerere Variante: ' + JSON.stringify(r.a16));
      assert(canon(r.a17.pu) === canon({ s: 1, w: 30, pain: false }) && r.a17.pl.s === 0 && r.a17.pl.w === 50 && r.a17.sq.w === 45 && r.a17.stage === 17, 'Stufe 17: Liegestütz auf schwerere Variante mit 30 s, Unterarmstütz geht bis 60 s weiter: ' + JSON.stringify(r.a17));
      assert(!r.round.length, 'Auf- und Abstieg heben sich nicht auf bei n = ' + r.round.join(','));
      assert(r.d7.r === 1 && r.d7.ru === 0 && r.d7.stage === 6 && r.d7.all40 && /Zurück auf 1 Runde, je Übung 40 s/.test(r.d7.ch) && r.d7b.r === 2 && r.d7b.stage === 7 && r.d7b.all30, 'Abstieg von der zweiten Runde: ' + JSON.stringify([r.d7, r.d7b]));
      assert(r.f0.r === 1 && r.f0.all40 && r.f0.s0 && r.f1.r === 2 && r.f1.ru === 1 && r.f1.stage === 1 && r.f1.all30 && r.fdown.stage === 0 && r.fdown.r === 1, 'Fortgeschritten: ' + JSON.stringify([r.f0, r.f1, r.fdown]));
      assert(r.p0.r === 2 && r.p0.ru === 0 && r.p0.s1 && r.p0.all30, 'Profi startet mit schwererer Variante, 30 s, zwei Runden: ' + JSON.stringify(r.p0));
      for (const lv of ['A', 'F', 'P']) assert(r.max[lv].bad === 0 && r.max[lv].r === 2 && /Höchste Stufe erreicht/.test(r.max[lv].last), `Level ${lv}: ` + JSON.stringify(r.max[lv]));
      assert(r.max.A.stage === 44 && r.max.F.stage === 38 && r.max.P.stage === 19, 'Länge der Leiter (A/F/P): ' + [r.max.A.stage, r.max.F.stage, r.max.P.stage].join('/'));
      assert(r.sess.leicht === 7 && r.sess.richtig === 14, 'Einheiten bis zur zweiten Runde: ' + JSON.stringify(r.sess));
      assert(r.pain.stage === 0 && r.pain.r === 1 && /Unterarmstütz/.test(r.pain.msg), 'Schmerz: ' + JSON.stringify(r.pain));
      return `zweite Runde nach 7 (zu leicht) bzw. 14 (richtig) Einheiten; Leiter A/F/P = ${r.max.A.stage}/${r.max.F.stage}/${r.max.P.stage} Stufen`;
    } finally { await a.ctx.close(); }
  });

  await test('B23', 'Einheit mit zwei Runden: Abschnitte, Anzeige, 50-%-Regel über beide Runden, Verlauf, Wiederaufnahme', async () => {
    const mk = async () => { const a = await freshApp(); await a.page.evaluate(() => { st = progress[PR.id] = newState(PR, 'A'); st.r = 2; st.ru = 1; st.stage = 1; render(); }); return a; };
    let a = await mk();
    try {
      const home = await a.page.evaluate(() => document.getElementById('m').innerText);
      assert(/22:20 Min\s+13 Übungen\s+2 Runden/.test(home), 'Startseite: ' + home.replace(/\n+/g, ' | '));
      const r = await a.page.evaluate(async () => {
        await startWorkout(1);
        const ui = (si) => { S.si = si; draw(); return { pos: $('pos').textContent, rnd: $('rnd').textContent, nm: $('nm').textContent, vr: $('vr').textContent, nx: $('nx').textContent, rem: $('rem').textContent }; };
        const o = { v: S.v, n: S.segs.length, w: nWork(S.segs), dur: segsDur(S.segs) };
        o.u0 = ui(0); o.u24 = ui(24); o.u25 = ui(25); o.u26 = ui(26); o.u50 = ui(50);
        return o;
      });
      assert(r.v === 4 && r.n === 51 && r.w === 26 && r.dur === 1340, 'Einheit: ' + JSON.stringify([r.v, r.n, r.w, r.dur]));
      assert(r.u0.pos === 'Abschnitt 1 von 13' && r.u0.rnd === 'Runde 1 von 2' && r.u0.nm === 'Hampelmann' && r.u0.rem === 'Gesamt noch 22:20', 'Anfang: ' + JSON.stringify(r.u0));
      assert(r.u24.pos === 'Abschnitt 13 von 13' && r.u24.rnd === 'Runde 1 von 2' && r.u24.nm === 'Seitstütz rechts' && r.u24.nx === 'Nächste: Hampelmann · 30\u00a0s', 'Ende der ersten Runde: ' + JSON.stringify(r.u24));
      assert(r.u25.pos === 'Pause nach Runde 1' && r.u25.rnd === 'Runde 1 von 2' && r.u25.nm === 'Pause' && r.u25.vr === 'Gleich: Hampelmann', 'Rundenpause: ' + JSON.stringify(r.u25));
      assert(r.u26.pos === 'Abschnitt 1 von 13' && r.u26.rnd === 'Runde 2 von 2' && r.u50.pos === 'Abschnitt 13 von 13' && r.u50.rnd === 'Runde 2 von 2' && r.u50.nx === 'Letzte Übung', 'zweite Runde: ' + JSON.stringify([r.u26, r.u50]));
      // Wiederaufnahme mitten in der zweiten Runde
      await a.page.evaluate(() => { S.si = 30; S.remain = 12000; S.run = false; persist(); });
      await sleep(300);
      await a.page.reload({ waitUntil: 'load' }); await waitApp(a.page);
      const rs = await a.page.evaluate(() => { resumeUI(); return { v: S.v, pos: $('pos').textContent, rnd: $('rnd').textContent, nm: $('nm').textContent }; });
      assert(rs.v === 4 && rs.rnd === 'Runde 2 von 2' && rs.pos === 'Abschnitt 3 von 13' && rs.nm === 'Liegestütz', 'Wiederaufnahme: ' + JSON.stringify(rs));
    } finally { await a.ctx.close(); }
    // genau die erste Runde gemacht = 13 von 26: zählt nicht
    a = await mk();
    try {
      await a.page.evaluate(async () => { await startWorkout(1); });
      await play2(a.page, 13); await sheetUp(a.page);
      const x = await a.page.evaluate(async () => { const h = await hAll(), e = h.at(-1); return { status: e.status, rounds: e.rounds, count: e.count, n: e.segments.length, nd: e.segments.filter((s) => s.done).length, day1: doneDays().has(1), sheet: $('sh').innerText }; });
      assert(x.status === 'partial' && x.rounds === 2 && x.count === 26 && x.n === 26 && x.nd === 13 && !x.day1, '13 von 26: ' + JSON.stringify(x));
      assert(/13 von 26 Übungen gemacht/.test(x.sheet) && /mindestens 14/.test(x.sheet), 'Hinweis: ' + x.sheet.replace(/\n+/g, ' | '));
    } finally { await a.ctx.close(); }
    // 14 von 26: zählt
    a = await mk();
    try {
      await a.page.evaluate(async () => { await startWorkout(1); });
      await play2(a.page, 14); await sheetUp(a.page);
      const x = await a.page.evaluate(async () => { const h = await hAll(), e = h.at(-1); go('his'); return { status: e.status, rounds: e.rounds, count: e.count, day1: doneDays().has(1), sheet: $('sh').innerText, his: $('m').innerText }; });
      assert(x.status === 'done' && x.rounds === 2 && x.count === 26 && x.day1 && /Einheit geschafft/.test(x.sheet), '14 von 26: ' + JSON.stringify(x));
      assert(/14\/26 Übungen · 2 Runden/.test(x.his), 'Verlauf: ' + x.his.replace(/\n+/g, ' | '));
      return '13/26 zählt nicht, 14/26 zählt';
    } finally { await a.ctx.close(); }
  });

  await test('B24', 'Tagesansicht: absolvierte Tage zeigen die damals trainierte Belastung, kommende Tage den Plan mit dem heutigen Stand; Texte werden maskiert', async () => {
    const a = await freshApp();
    try {
      await playWorkout(a.page, W(12));                                  // Tag 1, Fortgeschritten: 40 s, die letzte Übung ausgelassen
      await a.page.evaluate(() => { fbA(0); fbA(0); fbA(0); });
      await a.page.waitForFunction(() => /Gespeichert/.test(document.getElementById('sh').innerText), { timeout: 5000 });
      const now = await a.page.evaluate(() => ({ r: st.r, w: Object.values(st.ex).every((x) => x.w === 30) }));
      assert(now.r === 2 && now.w, 'Der Stand hat sich geändert (zwei Runden, 30 s): ' + JSON.stringify(now));
      const d1 = await a.page.evaluate(() => { closeSh(); dayInfo(1); return $('sh').innerText; });
      assert(/Absolviert am/.test(d1) && /Hampelmann/.test(d1) && /Seitstütz links/.test(d1) && /Seitstütz rechts/.test(d1) && /ausgelassen/.test(d1) && /12 von 13 Übungen/.test(d1) && /Status: absolviert/.test(d1), 'Tag 1: ' + d1.replace(/\n+/g, ' | '));
      assert((d1.match(/40 s/g) || []).length === 12 && !/30 s/.test(d1) && !/Runde/.test(d1), 'Tag 1 zeigt die damals trainierten 40 s, nicht den heutigen Stand: ' + d1.replace(/\n+/g, ' | '));
      const d2 = await a.page.evaluate(() => { closeSh(); dayInfo(2); return $('sh').innerText; });
      assert(/2 Runden · 60 s Pause zwischen den Runden/.test(d2) && /Status: geplant/.test(d2) && (d2.match(/30 s/g) || []).length === 13 && /Gesamt 22:20/.test(d2) && !/absolviert/.test(d2.replace(/Bereits absolviert/, '')), 'Tag 2 (Plan): ' + d2.replace(/\n+/g, ' | '));
      // Tag 2 mit zwei Runden trainieren (den Tag 1 auf gestern setzen, damit trainiert werden darf)
      await a.page.evaluate(async () => { const h = await hAll(), x = h[0], t = new Date(); t.setDate(t.getDate() - 1); x.date = t.toISOString(); await tx('hist', 'readwrite', (s) => s.put(x)); hist = await hAll(); closeSh(); render(); await startWorkout(2); });
      await play2(a.page, 26); await sheetUp(a.page);
      const d2b = await a.page.evaluate(() => { closeSh(); dayInfo(2); return $('sh').innerText; });
      assert(/Runde 1/.test(d2b) && /Runde 2/.test(d2b) && /26 von 26 Übungen in 2 Runden/.test(d2b) && (d2b.match(/30 s/g) || []).length === 26, 'Tag 2 (trainiert, zwei Runden): ' + d2b.replace(/\n+/g, ' | '));
      // Maskierung: ein Verlaufstext mit Markup darf kein Element erzeugen
      const xss = await a.page.evaluate(async () => { const h = await hAll(), x = h[0]; x.segments[0].ex = '<img src=x id="boese">'; x.segments[0].variant = '<b id="boese2">x</b>'; await tx('hist', 'readwrite', (s) => s.put(x)); hist = await hAll(); closeSh(); dayInfo(1); return { img: !!document.getElementById('boese'), b: !!document.getElementById('boese2'), txt: $('sh').innerText }; });
      assert(!xss.img && !xss.b && /<img src=x/.test(xss.txt), 'Verlaufstext wurde nicht maskiert');
      return 'Tag 1 (40 s), Tag 2 (Plan, dann zwei Runden), Maskierung';
    } finally { await a.ctx.close(); }
  });

  await test('B25', 'Migration: Altbestand (Version 2) wird auf Version 3 übernommen (Namen, Varianten, Runden); Anzeige; laufende Einheit; zweiter Start ändert nichts', async () => {
    const a = await legacyApp(FIX2, undefined, 2);
    try {
      await a.open();
      const d = await dump(a.page);
      assert(d.version === 3 && ['progress', 'session', 'snd', 'theme', 'legacy2'].every((k) => k in d.kv) && !('legacy1' in d.kv), 'Datenbank: ' + d.version + ' ' + Object.keys(d.kv).join());
      assert(d.kv.snd === false && d.kv.theme === 'dark', 'Ton/Design nicht übernommen');
      const p = d.kv.progress.fit30, o = FIX2.kv.progress.fit30;
      assert(p.level === o.level && p.stage === o.stage && p.ptr === o.ptr && p.rc === o.rc && p.r === 1 && p.ru === 0, 'Stufe/Zeiger/Zähler/Runden: ' + JSON.stringify(p));
      const exp = {}; V1_IDS.forEach((id) => { exp[id] = { s: v3s(id, o.ex[id].s), w: o.ex[id].w, pain: o.ex[id].pain }; });
      assert(canon(p.ex) === canon(exp), 'Dauer/Variante je Übung weichen ab:\n' + canon(p.ex) + '\n' + canon(exp));
      assert(d.hist.length === FIX2.hist.length, 'Verlauf: ' + d.hist.length);
      FIX2.hist.forEach((h, i) => { const want = { ...h, rounds: 1, segments: h.segments.map(v3seg) }; assert(canon(d.hist[i]) === canon(want), `Verlaufseintrag ${h.id} (${h.status}, Tag ${h.day}) weicht ab:\n${canon(d.hist[i])}\n${canon(want)}`); });
      assert(d.hist.some((h) => h.fb && h.fb.pe === 'push-ups') && d.hist.every((h) => h.segments.every((g) => g.exerciseId)), 'Schmerz-Übung oder Übungs-IDs verändert');
      const s = d.kv.session, q = FIX2.kv.session;
      assert(s.v === 3 && s.si === q.si && s.remain === q.remain && s.act === q.act && s.day === q.day && s.segs.length === q.segs.length && s.log.length === q.log.length, 'Einheit: ' + JSON.stringify({ v: s.v, si: s.si, n: s.segs.length }));
      assert(s.segs.filter((g) => g.t === 'w').every((g) => g.n === (g.sd === 0 ? 'Seitstütz links' : g.sd === 1 ? 'Seitstütz rechts' : V3_NAME[g.ex])) && s.segs.every((g, i) => g.d === q.segs[i].d && g.ex === q.segs[i].ex), 'Namen/Dauer der Abschnitte');
      assert(s.log.every((l, i) => canon(l) === canon(v3seg(q.log[i]))), 'Protokoll der Einheit');
      const L = d.kv.legacy2;
      assert(canon(L.progress) === canon(FIX2.kv.progress) && canon(L.hist) === canon(FIX2.hist) && canon(L.session) === canon(FIX2.kv.session), 'legacy2 enthält nicht den Stand von Version 2');
      // Anzeige
      const home = await a.page.evaluate(() => ({ h1: document.querySelector('#m h1').textContent, txt: document.getElementById('m').innerText }));
      assert(/Tag \d+ von 30/.test(home.h1) && /Unterbrochenes Training/.test(home.txt) && /Min\s+13 Übungen\s+1 Runde/.test(home.txt), 'Startseite: ' + home.txt.replace(/\n+/g, ' | '));
      const days = await a.page.evaluate(() => { const o = {}; for (const d of [1, 2, 3, 4, 6, 7, 8]) { closeSh(); dayInfo(d); o[d] = $('sh').innerText; } closeSh(); return o; });
      assert(/Step Jacks/.test(days[1]) && /Hampelmann/.test(days[1]) && /Knie-Liegestütze/.test(days[1]), 'Tag 1 (Anfänger): entfallene Varianten bleiben stehen, wie trainiert: ' + days[1].replace(/\n+/g, ' | '));
      for (const dn of [2, 3, 4, 6, 7, 8]) assert(!ENGLISH.test(days[dn]) && /Liegestütz/.test(days[dn]) && /Seitstütz links/.test(days[dn]), `Tag ${dn}: alte englische Namen im Verlauf: ` + days[dn].replace(/\n+/g, ' | '));
      assert(/Bogen-Liegestütz/.test(days[7] + days[8]) && /Hampelmann mit Hocke/.test(days[7] + days[8]), 'umbenannte schwere Varianten im Verlauf');
      // zweiter Start ändert nichts
      const before = canon(await dump(a.page));
      await a.page.reload({ waitUntil: 'load' }); await waitApp(a.page);
      assert(canon(await dump(a.page)) === before, 'zweiter Start hat Daten verändert');
      // unterbrochene Einheit fortsetzen und beenden
      const r = await a.page.evaluate(async () => {
        go('home'); resumeUI(); const si0 = S.si, nm = $('nm').textContent;
        while (S) { S.remain = 0; advance(true); await new Promise((r) => setTimeout(r, 0)); }
        await new Promise((r) => setTimeout(r, 600));
        const h = await hAll(), x = h[h.length - 1];
        return { si0, nm, n: h.length, status: x.status, rounds: x.rounds, count: x.count, names: x.segments.map((g) => g.ex), vars: x.segments.map((g) => [g.exerciseId, g.variant]), okVar: x.segments.every((g) => EXI[g.exerciseId].variants.includes(g.variant)) };
      });
      assert(r.si0 === q.si && r.n === FIX2.hist.length + 1 && r.status === 'done' && r.rounds === 1 && r.count === 13, 'fortgesetzte Einheit: ' + JSON.stringify(r));
      assert(r.names.every((n, i) => n === (i === 11 ? 'Seitstütz links' : i === 12 ? 'Seitstütz rechts' : V3_NAME[V1_IDS[i]])) && r.okVar, 'Namen/Varianten der fortgesetzten Einheit: ' + JSON.stringify(r.vars));
      return `${d.hist.length} Einträge, Stufe ${p.stage}, Einheit bei Abschnitt ${s.si + 1}`;
    } finally { await a.ctx.close(); }
  });

  await test('B26', 'Migration 2 → 3 schlägt fehl: Datenbank bleibt unverändert in Version 2, Hinweis erscheint, nächster Start migriert', async () => {
    const hook = () => { const o = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { if (k === 'progress') throw new Error('Testfehler beim Schreiben'); return o.apply(this, arguments); }; };
    const a = await legacyApp(FIX2, hook, 2);
    try {
      await a.open();
      const txt = await a.page.evaluate(() => document.getElementById('m').innerText);
      assert(/Daten nicht lesbar/.test(txt) && /nichts gelöscht/.test(txt), 'Hinweis fehlt: ' + txt.replace(/\n+/g, ' | '));
      const d = await dump(a.page);
      assert(d.version === 2, 'Datenbank hätte in Version 2 bleiben müssen: ' + d.version);
      assert(canon(d.kv) === canon(FIX2.kv) && canon(d.hist) === canon(FIX2.hist), 'Bestand wurde verändert');
      assert(!a.problems.length, a.problems.join(' | '));
      const b = await a.ctx.newPage();
      b.on('pageerror', (e) => a.problems.push(e.message));
      await b.goto(URL_BASE + 'index.html', { waitUntil: 'load' }); await waitApp(b);
      const d2 = await dump(b);
      assert(d2.version === 3 && d2.kv.progress.fit30.r === 1 && d2.kv.legacy2 && d2.hist.length === FIX2.hist.length, 'zweiter Versuch: ' + d2.version);
      assert(!/Daten nicht lesbar/.test(await b.evaluate(() => document.getElementById('m').innerText)), 'Hinweis müsste verschwunden sein');
      return 'v2 unverändert, danach Version 3';
    } finally { await a.ctx.close(); }
  });

  await test('B27', 'Migration 2 → 3: Tabellen stimmen mit dem Datenmodell überein; Sonderfälle (leer, ungültige Werte, beschädigte Einheit, unbekannte Übungen)', async () => {
    const a = await freshApp();
    try {
      // Tabellen gegen das Datenmodell: jede frühere Stufe wird auf die richtige neue Stufe abgebildet
      const model = await a.page.evaluate(() => Object.fromEntries(EXERCISES.map((x) => [x.id, x.variants])));
      const bad = [];
      for (const id of V1_IDS) {
        const old = V2_VARIANTS[id], now = model[id], first = V3_KEEP.includes(id) ? 0 : 1;
        if (now.length !== old.length - first) bad.push(id + ': Anzahl der Stufen');
        for (let j = first; j < old.length; j++) if (((V3_VAR[id] || {})[old[j]] || old[j]) !== now[j - first]) bad.push(`${id}: ${old[j]} → ${((V3_VAR[id] || {})[old[j]] || old[j])}, im Datenmodell ${now[j - first]}`);
      }
      assert(!bad.length, bad.join(' | '));
      const r = await a.page.evaluate((V2) => {
        const o = {}, ex = (s) => Object.fromEntries(Object.keys(V2).map((id) => [id, { s, w: 35, pain: id === 'plank' }]));
        o.leer = migrateV2({ kv: {}, hist: [] });
        o.stufen = [0, 1, 2, 9, -2, 'x', null].map((s) => migrateV2({ kv: { progress: { fit30: { level: 'P', stage: 4, ptr: 2, rc: 1, ex: ex(s) } } }, hist: [] }).set.progress.fit30);
        o.kaputt = migrateV2({ kv: { progress: { fit30: 5, x: { level: 'F' }, y: { ex: 'q' } } }, hist: [] }).set.progress;
        const seg = { t: 'w', k: 0, ex: 'jumping-jacks', sd: -1, n: 'Jumping Jacks', d: 30, p: 20 };
        const ses = { v: 3, pid: 'fit30', sid: 'fit30-ganzkoerper', day: 3, lv: 'F', si: 2, remain: 4000, endAt: 1, run: false, t0: 1, act: 10, segs: [seg, { t: 'r', k: 0, d: 20 }, { ...seg, k: 11, ex: 'side-plank', sd: 0, n: 'Side Plank links' }, { ...seg, k: 12, ex: 'side-plank', sd: 1, n: 'Side Plank rechts' }, null], log: [{ ex: 'Jumping Jacks', exerciseId: 'jumping-jacks', variant: 'Jumping Jacks', work: 30, rest: 20, done: true }, null, { ex: 'Foo', exerciseId: null, variant: 'Bar', done: false }] };
        o.ses = migrateV2({ kv: { session: ses }, hist: [] });
        o.sesBad = migrateV2({ kv: { session: { ...ses, segs: 'x' } }, hist: [] });
        o.sesBad2 = migrateV2({ kv: { session: 7 }, hist: [] });
        o.hist = migrateV2({ kv: {}, hist: [
          { id: 1, status: 'done', day: 1, segments: [{ ex: 'Side Plank rechts', exerciseId: 'side-plank', variant: 'Seitstütz', done: true }, { ex: 'Unbekannt', exerciseId: null, variant: 'Archer-Liegestütze' }, null, { ex: 'Push-ups', exerciseId: 'gibt-es-nicht', variant: 'Liegestütze' }], fb: { r: 1, t: 0, p: 1, pe: 'plank' }, changes: ['Push-ups: 35 s · Liegestütze'], count: 13 },
          { id: 2, status: 'aborted', day: 2, segments: null },
          { id: 3, status: 'done', day: 3, rounds: 2, count: 26, segments: [] },
          null, 'x',
        ] }).hist;
        return o;
      }, V2_VARIANTS);
      assert(canon(r.leer.set.progress) === '{}' && canon(r.leer.set.legacy2) === canon({ hist: [] }) && !('session' in r.leer.set) && r.leer.del.length === 0 && r.leer.hist.length === 0, 'leer: ' + canon(r.leer));
      [0, 1, 2, 9, -2, 'x', null].forEach((s0, i) => {
        const sn = Number.isFinite(s0) ? s0 : 0, p = r.stufen[i];
        assert(V1_IDS.every((id) => p.ex[id].s === v3s(id, sn) && p.ex[id].w === 35 && p.ex[id].pain === (id === 'plank')) && p.r === 1 && p.ru === 0 && p.level === 'P' && p.stage === 4 && p.ptr === 2 && p.rc === 1, `Variantenindex ${s0}: ` + canon(p.ex));
      });
      assert(r.kaputt.fit30 === 5 && canon(r.kaputt.x) === canon({ level: 'F' }) && canon(r.kaputt.y) === canon({ ex: 'q' }), 'ungültiger Fortschritt bleibt unverändert: ' + canon(r.kaputt));
      const s = r.ses.set.session;
      assert(s && s.v === 3 && s.si === 2 && s.remain === 4000 && s.segs[0].n === 'Hampelmann' && s.segs[2].n === 'Seitstütz links' && s.segs[3].n === 'Seitstütz rechts' && s.segs[1].t === 'r' && s.segs[4] === null, 'Einheit: ' + canon(s));
      assert(s.log[0].ex === 'Hampelmann' && s.log[0].variant === 'Hampelmann' && s.log[1] === null && s.log[2].ex === 'Foo' && s.log[2].variant === 'Bar', 'Protokoll: ' + canon(s.log));
      assert(!('session' in r.sesBad.set) && !('session' in r.sesBad2.set) && r.sesBad.set.legacy2.session.segs === 'x', 'beschädigte Einheit wird nicht angefasst, aber gesichert');
      const h = r.hist;
      assert(h.length === 3 && h[0].rounds === 1 && h[0].segments[0].ex === 'Seitstütz rechts' && h[0].segments[1].variant === 'Archer-Liegestütze' && h[0].segments[1].ex === 'Unbekannt' && h[0].segments[2] === null && h[0].segments[3].ex === 'Push-ups' && h[0].segments[3].variant === 'Liegestütze', 'Verlauf 1: ' + canon(h[0]));
      assert(h[0].fb.pe === 'plank' && h[0].changes[0] === 'Push-ups: 35 s · Liegestütze' && h[0].count === 13, 'Rückmeldung/Änderungen bleiben: ' + canon(h[0]));
      assert(h[1].segments === null && h[1].rounds === 1 && h[2].rounds === 2 && h[2].count === 26, 'Verlauf 2/3: ' + canon(h.slice(1)));
      return 'Tabellen = Datenmodell, 7 Variantenwerte, ungültige Daten';
    } finally { await a.ctx.close(); }
  });

  await test('B28', 'Namen: Übungen, Varianten und Seiten sind durchgehend deutsch, Anzeigenamen wie vereinbart', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(() => EXERCISES.flatMap((x) => [x.name, ...x.variants, ...(x.sides || []).map((s) => s.name)]));
      const eng = r.filter((t) => ENGLISH.test(t));
      assert(!eng.length, 'englische Namen: ' + eng.join(', '));
      const names = await a.page.evaluate((ids) => EXERCISES.filter((x) => ids.includes(x.id)).map((x) => x.name), V1_IDS);
      assert(canon(names) === canon(V1_IDS.map((id) => V3_NAME[id])), 'Anzeigenamen: ' + names.join(', '));
      const neu = await a.page.evaluate((ids) => EXERCISES.filter((x) => !ids.includes(x.id)).map((x) => x.id + '=' + x.name), V1_IDS);
      assert(canon(neu) === canon(['dead-bug=Toter Käfer', 'mcgill-curl-up=Curl-up nach McGill', 'bicycle-crunch=Fahrrad-Crunch', 'bird-dog=Vogel-Hund', 'mountain-climbers=Bergsteiger', 'russian-twist=Russischer Twist', 'squat-jumps=Schnelle Kniebeuge', 'alternating-lunges=Ausfallschritt im Wechsel', 'burpees=Burpee', 'plank-jacks=Hampelmann im Stütz', 'skaters=Skater', 'wall-sit=Wandsitz', 'calf-raises=Wadenheben', 'lateral-lunges=Seitlicher Ausfallschritt', 'step-ups=Aufstieg auf Stuhl', 'side-leg-raise=Seitliches Beinheben', 'single-leg-stand=Einbeinstand', 'cat-cow=Katze-Kuh', 'ytw-raises=Y-T-W-Heben', 'wall-angels=Wandengel', 'chest-opener=Brustöffner', 'calf-stretch=Wadendehnung', 'hip-flexor-stretch=Hüftbeuger-Dehnung', 'hamstring-stretch=Beinbeuger-Dehnung', 'glute-stretch=Gesäßdehnung', 'chest-stretch=Brustdehnung', 'childs-pose=Kind-Haltung']), 'Namen der neuen Übungen: ' + neu.join(', '));
      return names.concat(neu.map((x) => x.split('=')[1])).join(', ');
    } finally { await a.ctx.close(); }
  });

  // ---------------- Töne (Version 1.4.0): Start, Ende, Trainingsende
  const tapTones = (page) => page.evaluate(() => {
    window.__t = [];
    const oc = window.cue;
    window.beep = (f, ms, at = 0) => { window.__t[window.__t.length - 1].n.push([f, ms, at]); };
    window.cue = (k) => { window.__t.push({ k, n: [], flash: '' }); oc(k); window.__t[window.__t.length - 1].flash = document.getElementById('flash').textContent; };
  });
  const tones = (page) => page.evaluate(() => window.__t.filter((x) => x.k !== 'tick'));

  await test('B29', 'Töne: genau ein Ton je Wechsel (Start, Ende, Trainingsende), drei verschiedene Klänge, kein Trainingsende-Ton bei Abbruch', async () => {
    const a = await freshApp();
    try {
      await tapTones(a.page);
      // zwei Runden: 26 Arbeitsabschnitte, 24 Pausen + 1 Rundenpause
      await a.page.evaluate(async () => { st.r = 2; await startWorkout(1); });
      const first = await tones(a.page);
      assert(first.length === 1 && first[0].k === 'ws' && first[0].flash === 'Los!', 'Beim Start muss genau der Startton kommen: ' + JSON.stringify(first));
      await a.page.evaluate(() => { while (S) { S.remain = 0; advance(true); } });
      await a.page.waitForFunction(() => !S && !document.getElementById('sheet').classList.contains('hide'), { timeout: 8000 });
      const t = await tones(a.page), ks = t.map((x) => x.k);
      const n = (k) => ks.filter((x) => x === k).length;
      assert(n('ws') === 26 && n('we') === 25 && n('fin') === 1, `Anzahl: ws ${n('ws')} (26), we ${n('we')} (25), fin ${n('fin')} (1)`);
      assert(ks[ks.length - 1] === 'fin' && ks[ks.length - 2] === 'ws', 'Am Ende muss nur das Trainingsende kommen, kein Endeton davor: ' + ks.slice(-3).join(','));
      assert(ks.slice(0, -1).every((k, i) => k === (i % 2 ? 'we' : 'ws')), 'Start und Ende müssen sich abwechseln');
      const note = (k) => t.find((x) => x.k === k);
      const ws = note('ws').n, we = note('we').n, fin = note('fin').n;
      assert(ws.length === 2 && ws[1][0] > ws[0][0], 'Startton: aufsteigend, zwei Töne: ' + JSON.stringify(ws));
      assert(we.length === 2 && we[1][0] < we[0][0], 'Endeton: absteigend, zwei Töne: ' + JSON.stringify(we));
      assert(fin.length === 4 && fin.every((x, i) => !i || x[0] > fin[i - 1][0]), 'Trainingsende: vier aufsteigende Töne: ' + JSON.stringify(fin));
      const sig = (x) => JSON.stringify(x.map((y) => y[0]));
      assert(new Set([sig(ws), sig(we), sig(fin)]).size === 3, 'Die drei Klänge müssen verschieden sein');
      assert(note('we').flash === 'Pause' && note('fin').flash === 'Training abgeschlossen', 'Einblendungen: ' + note('we').flash + ' / ' + note('fin').flash);
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      // Abbruch in frischer App: kein Trainingsende-Ton
      const c = await freshApp();
      try {
        await tapTones(c.page);
        await c.page.evaluate(async () => { await startWorkout(1); });
        await c.page.evaluate(() => { S.remain = 0; advance(true); document.getElementById('bA').click(); });
        await c.page.waitForFunction(() => !S && !document.getElementById('sheet').classList.contains('hide'), { timeout: 8000 });
        await sleep(300);
        const ab = (await tones(c.page)).map((x) => x.k);
        assert(ab.length >= 1 && !ab.includes('fin'), 'Beim Abbruch darf kein Trainingsende-Ton kommen: ' + ab.join(','));
        assert(c.problems.length === 0, 'Fehler beim Abbruch: ' + c.problems.join(' | '));
      } finally { await c.ctx.close(); }
      return `${ks.length} Töne in 2 Runden; ws ${sig(ws)}, we ${sig(we)}, fin ${sig(fin)}`;
    } finally { await a.ctx.close(); }
  });

  await test('B30', 'Ton testen spielt Start, Ende und Trainingsende nacheinander', async () => {
    const a = await freshApp();
    try {
      await tapTones(a.page);
      await a.page.evaluate(() => { testSnd(); });
      await sleep(3600);
      const ks = (await tones(a.page)).map((x) => x.k);
      assert(ks.join() === 'ws,we,fin', 'Reihenfolge: ' + ks.join());
      assert(a.ctl.msgs.some((m) => /Gehört: Start, Ende, Trainingsende/.test(m)), 'Hinweis fehlt: ' + a.ctl.msgs.join(' | '));
      return ks.join(' → ');
    } finally { await a.ctx.close(); }
  });

  // ---------------- Programmauswahl und Bauch & Rumpf (Version 1.4.0)
  const reload = async (page) => { await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => document.getElementById('m') && document.getElementById('m').children.length > 0, { timeout: 8000 }); };
  const yesterday = (page) => page.evaluate(async () => { const t = new Date(); t.setDate(t.getDate() - 1); const h = await hAll(); for (const x of h) { x.date = t.toISOString(); await tx('hist', 'readwrite', (s) => s.put(x)); } hist = await hAll(); });
  const trainAll = async (page) => { await page.evaluate(async () => { await startWorkout(curDay()); S.t0 = Date.now() - 3600 * 1000; while (S) { S.remain = 0; advance(true); } }); await page.waitForFunction(() => !S && !document.getElementById('sheet').classList.contains('hide'), { timeout: 8000 }); };
  const feedback = async (page, a) => { for (const i of a) await page.evaluate((i) => fbA(i), i); await page.waitForFunction(() => /Gespeichert/.test(document.getElementById('sh').textContent), { timeout: 8000 }); await page.evaluate(() => { closeSh(); render(); }); };

  await test('B31', 'Bauch & Rumpf: Aufbau, Dauer je Level, Ruhetage, Leiter (38/31/16 Stufen), Auf und Ab, sechs neue Übungen mit Beschreibung', async () => {
    const a = await freshApp();
    try {
      const r = await a.page.evaluate(() => {
        const bad = [], chk = (c, m) => { if (!c) bad.push(m); };
        const p0 = PR, s0 = st, pr = PRI['bauch-rumpf'], o = {};
        chk(pr && PROGRAMS.length >= 2 && PROGRAMS[0].id === 'fit30' && PROGRAMS[1].id === 'bauch-rumpf', 'Programme: Fit30 zuerst, Bauch & Rumpf danach');
        PR = pr;
        try {
          const se = SEI['bauch-rumpf-einheit'], w = expand(se);
          chk(w.length === 12 && w.map((x) => x.n).join() === 'Toter Käfer,Curl-up nach McGill,Umgekehrter Crunch,Fahrrad-Crunch,Beckenheben,Seitstütz links,Seitstütz rechts,Vogel-Hund,Superman-Rudern,Unterarmstütz,Bergsteiger,Russischer Twist', 'Reihenfolge: ' + w.map((x) => x.n).join());
          chk(pr.days.length === 30 && pr.days.filter((d) => d.session).length === 24 && pr.days.map((d, i) => d.rest ? i + 1 : 0).filter(Boolean).join() === '5,10,15,20,25,30', 'Tage: 24 Trainingstage, Ruhetage 5, 10, 15, 20, 25, 30');
          for (const lv of LV) { st = newState(pr, lv); o[lv] = { r: st.r, dur: segsDur(buildSegs(se)), n: buildSegs(se).length, vars: pr.groups.flat().map((id) => st.ex[id].s).join('') }; }
          chk(o.A.r === 1 && o.A.dur === 580 && o.A.n === 23, 'Anfänger: 1 Runde, 580 s (12 × 30 s + 11 × 20 s), 23 Abschnitte: ' + JSON.stringify(o.A));
          chk(o.F.r === 2 && o.F.dur === 1220 && o.F.n === 47 && /^0+$/.test(o.F.vars), 'Fortgeschritten: 2 Runden, 1220 s (2 × 580 + 60), normale Varianten: ' + JSON.stringify(o.F));
          chk(o.P.r === 2 && o.P.dur === 1220 && !/0/.test(o.P.vars.replace(/^1*/, '')) && o.P.vars.split('').every((c) => c === '1'), 'Profi: 2 Runden, schwerere Varianten: ' + JSON.stringify(o.P));
          // Leiter unabhängig hergeleitet: 6 Dauerstufen (3 Gruppen × 30→40 s) + 1 Rundenstufe + je Gruppe die größte Zahl der Schritte ihrer Übungen
          // (2 Varianten, Obergrenze 45 s: 3+1+3 = 7; Unterarmstütz/Seitstütz mit 60 s: 6+1+6 = 13; Beckenheben mit 3 Varianten: 3+1+3+1+3 = 11): 7 + 13 + 11 = 31
          // → ab Anfänger 6 + 1 + 31 = 38, ab Fortgeschritten 31, ab Profi (jeweils zweite Variante) 3 + 6 + 7 = 16
          const up = { r: 0, t: 0, p: 0 }, down = { r: 2, t: 2, p: 0 };
          for (const [lv, n] of [['A', 38], ['F', 31], ['P', 16]]) {
            st = newState(pr, lv); let ru = 0;
            for (let i = 0; i < 80; i++) { const b = st.stage; applyProg(up); if (st.stage === b) break; if (st.ru && !ru) ru = st.ru; }
            chk(st.stage === n, `Leiter ab ${lv}: ${st.stage} Stufen (erwartet ${n})`);
            chk(Object.entries(st.ex).every(([id, x]) => x.s === EXI[id].variants.length - 1 && x.w === EXI[id].cap) && st.r === 2, `Leiter ab ${lv}: am Ende nicht alles am Maximum`);
            if (lv === 'A') chk(ru === 7, 'Zweite Runde mit der 7. Stufe: ' + ru);
          }
          for (const k of [1, 6, 7, 8, 12]) { st = newState(pr, 'A'); const x0 = JSON.stringify(st); for (let i = 0; i < k; i++) applyProg(up); for (let i = 0; i < k; i++) applyProg(down); chk(JSON.stringify(st) === x0, `Auf und Ab um ${k} Stufen kehrt nicht zum Start zurück`); }
          for (const id of ['dead-bug', 'mcgill-curl-up', 'bicycle-crunch', 'bird-dog', 'mountain-climbers', 'russian-twist']) { const e = EXI[id]; chk(e.tip && e.tip.length > 60 && e.tip.length < 200, id + ': Kurzbeschreibung fehlt oder ist unpassend lang'); chk(e.variants.length === 2, id + ': zwei Stufen'); }
          chk(poseOf({ ex: 'mountain-climbers', sd: -1 }, 'P').per < poseOf({ ex: 'mountain-climbers', sd: -1 }, 'F').per, 'Bergsteiger im Profi-Level schneller');
        } finally { PR = p0; st = s0; }
        return bad;
      });
      assert(!r.length, r.join(' | '));
      return 'A 9:40 · F/P 20:20 · Leiter 38/31/16';
    } finally { await a.ctx.close(); }
  });

  await test('B32', 'Programmwechsel: Auswahl, Level-Wahl, Fortschritt und Verlauf je Programm, ein Training pro Kalendertag über alle Programme, Neustart behält alles', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      // Auswahl
      // „Mehr“ hat keinen Programmwechsel mehr: gewechselt wird nur über die Karten auf der Startseite
      let t = await p.evaluate(() => { go('set'); const x = document.getElementById('m').innerText.replace(/\s+/g, ' '); go('home'); return { x, fn: typeof window.progSheet }; });
      assert(/Training · Fit30/.test(t.x) && !/Wechseln/.test(t.x) && !/Programm wählen/.test(t.x) && t.fn === 'undefined' && /Anzeige: Fenster \d+×\d+ .*Bildschirm \d+×\d+ · Rand oben \d+, unten \d+ · Leiste endet bei \d+ · (Browser|Home-Bildschirm)/.test(t.x), 'Mehr ohne Programmwechsel, mit Messzeile: ' + JSON.stringify(t));
      t = await p.evaluate(() => { pickProg('bauch-rumpf'); return document.getElementById('sh').innerText.replace(/\s+/g, ' '); });
      assert(/Anfänger 9:40 Min · 1 Runde/.test(t) && /Fortgeschritten 20:20 Min · 2 Runden/.test(t) && /Profi 20:20 Min · 2 Runden/.test(t) && /Rückenbeschwerden/.test(t), 'Level-Wahl: ' + t);
      const fit0 = await p.evaluate(() => JSON.stringify(progress.fit30));
      await p.evaluate(() => startProg('bauch-rumpf', 'A'));
      let h = await p.evaluate(() => ({ id: PR.id, lv: st.level, h1: document.querySelector('#m h1').textContent, sub: document.querySelector('#m h1 + .mut').textContent, fit: JSON.stringify(progress.fit30), nav: document.getElementById('m').innerText }));
      assert(h.id === 'bauch-rumpf' && h.lv === 'A' && /Tag 1 von 30/.test(h.h1) && /Bauch & Rumpf · Stufe 0/.test(h.sub), 'nach der Wahl: ' + JSON.stringify(h));
      assert(h.fit === fit0, 'Fit30-Fortschritt darf sich nicht ändern');
      assert(/12 Übungen\s+1 Runde/.test(h.nav) && /9:40 Min/.test(h.nav), 'Startseite: ' + h.nav.slice(0, 300));
      // Training in Bauch & Rumpf, Rückmeldung „zu leicht, sauber, keine Schmerzen“
      await trainAll(p); await feedback(p, [0, 0, 0]);
      const after = await p.evaluate(async () => { const x = (await hAll()).at(-1); return { pid: x.programId, sid: x.sessionId, count: x.count, stage: st.stage, days: [...doneDays()].join(), fit: JSON.stringify(progress.fit30), plankFit: progress.fit30.ex.plank.w, plankBr: st.ex.plank.w, curlBr: st.ex['mcgill-curl-up'].w, ex: x.segments.map((g) => g.exerciseId).join() }; });
      assert(after.pid === 'bauch-rumpf' && after.sid === 'bauch-rumpf-einheit' && after.count === 12 && after.stage === 1 && after.days === '1', 'Verlauf/Stufe: ' + JSON.stringify(after));
      assert(after.fit === fit0 && after.plankFit === JSON.parse(fit0).ex.plank.w && after.plankBr === 30 && after.curlBr === 35, 'Fit30 darf nicht mitwandern, Gruppe 1 von Bauch & Rumpf steigt zuerst (Unterarmstütz Fit30 ' + after.plankFit + ', Bauch & Rumpf ' + after.plankBr + ', Curl-up ' + after.curlBr + ')');
      assert(/dead-bug,mcgill-curl-up,reverse-crunches,bicycle-crunch,glute-bridge,side-plank,side-plank,bird-dog/.test(after.ex), 'Übungs-IDs im Verlauf: ' + after.ex);
      // Zurück zu Fit30: heute schon trainiert (anderes Programm), Start gesperrt
      await p.evaluate(() => setProg('fit30')); await sleep(300);
      const same = await p.evaluate(async () => { go('home'); const o = { h1: document.querySelector('#m h1').textContent, sub: document.querySelector('#m h1 + .mut').textContent, btn: !!document.querySelector('#m button.p'), days: [...doneDays()].length }; await startWorkout(1); o.started = !!S; return o; });
      assert(/Heute erledigt/.test(same.h1) && /Heute schon trainiert: Bauch & Rumpf/.test(same.sub) && !same.btn && !same.started && same.days === 0, 'gleicher Tag: ' + JSON.stringify(same));
      // Am nächsten Tag: Fit30 darf, Bauch & Rumpf ebenfalls (Tag 2)
      await yesterday(p);
      const next = await p.evaluate(() => { go('home'); const f = { ready: plan().ready, d: plan().d }; return f; });
      assert(next.ready && next.d === 1, 'Fit30 am nächsten Tag: ' + JSON.stringify(next));
      await trainAll(p); await feedback(p, [1, 0, 0]);
      // Neustart: aktives Programm und beide Fortschritte bleiben
      await reload(p);
      const re = await p.evaluate(async () => { const kv = (k) => kvGet(k); return { id: PR.id, active: await kv('active'), prog: Object.keys(await kv('progress')).sort().join(), his: document.getElementById('m').innerText.length > 0, fitDays: [...doneDays()].join(), n: hist.length }; });
      assert(re.id === 'fit30' && re.active === 'fit30', 'Neustart: aktives Programm bleibt Fit30: ' + JSON.stringify(re));
      assert(re.prog === 'bauch-rumpf,fit30' && re.fitDays === '1' && re.n === 2, 'Neustart: ' + JSON.stringify(re));
      // Verlauf zeigt den Programmnamen, sobald es mehrere gibt; Export enthält das aktive Programm
      const v = await p.evaluate(() => { go('his'); const t = document.getElementById('m').innerText.replace(/\s+/g, ' '); const e = exportData(); return { t, active: e.active, keys: Object.keys(e.progress).sort().join(), n: e.history.length }; });
      assert(/Tag 1 · .* · Bauch & Rumpf/.test(v.t) && /Tag 1 · .* · Fit30/.test(v.t), 'Verlauf nennt die Programme nicht: ' + v.t.slice(0, 400));
      assert(v.active === re.id && v.keys === 'bauch-rumpf,fit30' && v.n === 2, 'Export: ' + JSON.stringify(v));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'getrennter Fortschritt, ein Training pro Tag über Programme, Neustart';
    } finally { await a.ctx.close(); }
  });

  await test('B33', 'Programmwechsel bei unterbrochenem Training: Rückfrage; ein gespeichertes Training bestimmt beim Start das Programm; unbekanntes Programm wird verworfen', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      await p.evaluate(async () => { await startWorkout(1); S.si = 4; persist(); });
      a.ctl.accept = false; a.ctl.msgs.length = 0;
      const kept = await p.evaluate(() => { pickProg('bauch-rumpf'); return { id: PR.id, s: !!S, sheet: document.getElementById('sh').innerText.slice(0, 40) }; });
      assert(kept.id === 'fit30' && kept.s && /unterbrochenes Training \(Fit30\)/.test(a.ctl.msgs.at(-1)), 'Abbruch der Rückfrage muss alles behalten: ' + JSON.stringify(kept) + ' / ' + a.ctl.msgs.at(-1));
      a.ctl.accept = true;
      await p.evaluate(() => { pickProg('bauch-rumpf'); startProg('bauch-rumpf', 'F'); }); await sleep(400);
      const sw = await p.evaluate(async () => ({ id: PR.id, lv: st.level, r: st.r, s: !!S, kv: await kvGet('session') }));
      assert(sw.id === 'bauch-rumpf' && sw.lv === 'F' && sw.r === 2 && !sw.s && !sw.kv, 'Wechsel verwirft das alte Training: ' + JSON.stringify(sw));
      // gespeichertes Training von Bauch & Rumpf, aktiv gespeichert ist Fit30: das Training gewinnt
      await p.evaluate(async () => { await startWorkout(1); S.si = 3; persist(); await kvSet('active', 'fit30'); });
      await sleep(300); await reload(p);
      const r1 = await p.evaluate(async () => ({ id: PR.id, pid: S && S.pid, active: await kvGet('active'), txt: document.getElementById('m').innerText.replace(/\s+/g, ' ') }));
      assert(r1.id === 'bauch-rumpf' && r1.pid === 'bauch-rumpf' && r1.active === 'bauch-rumpf' && /Unterbrochenes Training/.test(r1.txt), 'Start mit gespeichertem Training: ' + JSON.stringify(r1));
      // unbekanntes Programm in der gespeicherten Einheit: verworfen, App startet
      await p.evaluate(async () => { const s = await kvGet('session'); s.pid = 'gibt-es-nicht'; await kvSet('session', s); });
      await reload(p);
      const r2 = await p.evaluate(async () => ({ s: !!S, kv: await kvGet('session'), id: PR.id }));
      assert(!r2.s && !r2.kv && r2.id === 'bauch-rumpf', 'unbekanntes Programm: ' + JSON.stringify(r2));
      // unbekanntes aktives Programm: Fit30
      await p.evaluate(async () => { await kvSet('active', 'gibt-es-nicht'); }); await reload(p);
      assert(await p.evaluate(() => PR.id === 'fit30' && st.level === 'F'), 'unbekanntes aktives Programm muss auf Fit30 fallen');
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'Rückfrage, Verwerfen, Start mit Training, unbekannte Programme';
    } finally { await a.ctx.close(); }
  });

  await test('B34', 'Training zeigt die Kurzbeschreibung jeder Übung (bei Arbeit die laufende, bei Pause die nächste), auch auf dem kleinsten Bildschirm; fehlt sie, bleibt das Feld leer', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      await p.evaluate(() => startProg('bauch-rumpf', 'A')); await sleep(300);
      await p.evaluate(async () => { await startWorkout(1); });
      const g = (id) => p.evaluate((id) => document.getElementById(id).textContent, id);
      const tip = (id) => p.evaluate((id) => EXI[id].tip, id);
      assert((await g('nm')) === 'Toter Käfer' && (await g('tp')) === (await tip('dead-bug')), 'Arbeit: ' + (await g('tp')));
      await p.evaluate(() => { S.remain = 0; advance(true); });
      assert((await g('nm')) === 'Pause' && (await g('vr')) === 'Gleich: Curl-up nach McGill' && (await g('tp')) === (await tip('mcgill-curl-up')), 'Pause: ' + (await g('tp')));
      const vis = await p.evaluate(() => { const r = document.getElementById('tp').getBoundingClientRect(), c = document.querySelector('#tr .ctl').getBoundingClientRect(); return { top: r.top, h: r.height, ctlBottom: c.bottom, vh: innerHeight }; });
      assert(vis.h > 0 && vis.ctlBottom <= vis.vh + 1, 'Beschreibung und Knöpfe müssen auf den Bildschirm passen: ' + JSON.stringify(vis));
      // alle Übungen auf dem kleinsten gängigen Bildschirm (375 × 667): Beschreibung sichtbar, Knöpfe nicht abgeschnitten
      await p.setViewport({ width: 375, height: 667 });
      const small = await p.evaluate(() => {
        const bad = [];
        for (const e of EXERCISES) {
          if (!st.ex[e.id]) st.ex[e.id] = { s: 0, w: 30 };   // Übung gehört nicht zu diesem Programm: nur für die Anzeige ergänzen
          S.si = 0; S.run = false; S.segs[0].ex = e.id; S.segs[0].n = e.name; draw();
          const t = document.getElementById('tp'), c = document.querySelector('#tr .ctl').getBoundingClientRect();
          if (t.textContent !== e.tip || !e.tip || t.getBoundingClientRect().height <= 0 || c.bottom > innerHeight + 1) bad.push(e.id + ' (Knöpfe bis ' + Math.round(c.bottom) + ' von ' + innerHeight + ')');
        }
        return { bad, n: EXERCISES.length };
      });
      assert(small.bad.length === 0 && small.n >= 23, 'Beschreibung oder Knöpfe passen nicht auf 375 × 667: ' + small.bad.join(', '));
      await p.evaluate(() => { EXI.plank.tip = ''; S.si = 0; S.run = false; S.segs[0].ex = 'plank'; draw(); });   // Übung ohne Beschreibung (künstlich)
      assert((await g('tp')) === '', 'Übung ohne Beschreibung zeigt nichts: ' + (await g('tp')));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'Arbeit, Pause, alle ' + small.n + ' Übungen passen auf 375 × 667, ohne Beschreibung bleibt das Feld leer';
    } finally { await a.ctx.close(); }
  });
  await test('B35', 'Startseite: Programmübersicht zeigt jedes Programm mit Stand; Antippen öffnet es, ein neues Programm führt zur Level-Wahl; bei vielen Programmen scrollbar, das aktive ist sichtbar', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      await p.setViewport({ width: 375, height: 667 });
      const nP = await p.evaluate(() => PROGRAMS.length);
      const cards = () => p.evaluate(() => [...document.querySelectorAll('#m .pc')].map((b) => { const r = b.getBoundingClientRect(); return { id: b.getAttribute('onclick').match(/'(.+)'/)[1], on: b.classList.contains('on'), pressed: b.getAttribute('aria-pressed'), t: b.innerText.replace(/\s+/g, ' ').trim(), w: r.width, h: r.height, left: r.left, right: r.right, bar: b.querySelector('.bar i').style.width }; }));
      const geo = () => p.evaluate(() => { const v = document.querySelector('#m .pov'); return { sw: v.scrollWidth, cw: v.clientWidth, page: document.documentElement.scrollWidth, vw: innerWidth, btn: !!document.querySelector('#m button.p'), h1: document.querySelector('#m h1').textContent, sub: document.querySelector('#m h1 + .mut').textContent, sheetHidden: document.getElementById('sheet').classList.contains('hide') }; });
      // Start: Fit30 aktiv, Bauch & Rumpf neu
      let c = await cards(), g = await geo();
      assert(c.length === nP && c[0].id === 'fit30' && c[0].on && c[0].pressed === 'true' && !c[1].on && c[1].pressed === 'false' && c[2].id === 'hit-ganzkoerper' && !c[2].on, 'Karten: ' + JSON.stringify(c));
      assert(c[0].t === 'Fit30 0 von 24 · Stufe 0' && c[1].t === 'Bauch & Rumpf Neu · Level wählen' && c[2].t === 'HIT Ganzkörper Neu · Level wählen' && c[0].bar === '0%', 'Texte: ' + c.map((x) => x.t).join(' | '));
      assert(c.every((x) => x.h >= 44 && x.w >= 140) && c[1].right <= g.vw && c[2].left < g.vw && c[2].right > g.vw && g.sw > g.cw && g.page <= g.vw, 'zwei Karten ganz sichtbar, die dritte ragt als Hinweis zum Wischen herein, Seite scrollt nicht: ' + JSON.stringify({ c, g }));
      assert(/Tag 1 von 30/.test(g.h1) && g.btn, 'Startseite zeigt weiter das aktive Programm mit Startknopf: ' + g.h1);
      // Neues Programm antippen: Level-Wahl (auch von der Startseite aus sichtbar), Abbrechen schließt das Blatt
      let t = await p.evaluate(() => { document.querySelectorAll('#m .pc')[1].click(); return { txt: document.getElementById('sh').innerText.replace(/\s+/g, ' '), hidden: document.getElementById('sheet').classList.contains('hide'), id: PR.id }; });
      assert(!t.hidden && t.id === 'fit30' && /Bauch & Rumpf/.test(t.txt) && /Mit welchem Level starten\?/.test(t.txt) && /Anfänger 9:40 Min/.test(t.txt), 'Level-Wahl vom Start aus: ' + JSON.stringify(t));
      await p.evaluate(() => { [...document.querySelectorAll('#sh button')].find((b) => /Abbrechen/.test(b.textContent)).click(); });
      t = await p.evaluate(() => ({ hidden: document.getElementById('sheet').classList.contains('hide'), id: PR.id, has: !!progress['bauch-rumpf'] }));
      assert(t.hidden && t.id === 'fit30' && !t.has, 'Abbrechen: Blatt zu, nichts gewechselt, kein Fortschritt angelegt: ' + JSON.stringify(t));
      await p.evaluate(() => document.querySelectorAll('#m .pc')[1].click());
      await p.evaluate(() => { [...document.querySelectorAll('#sh button')].find((b) => /Anfänger/.test(b.textContent)).click(); });
      await p.waitForFunction(() => PR.id === 'bauch-rumpf' && document.getElementById('sheet').classList.contains('hide') && /bauch-rumpf/.test((document.querySelector('#m .pc.on') || { getAttribute: () => '' }).getAttribute('onclick')), { timeout: 8000 });
      c = await cards(); g = await geo();
      assert(c[1].on && !c[0].on && c[1].t === 'Bauch & Rumpf 0 von 24 · Stufe 0' && /Bauch & Rumpf · Stufe 0/.test(g.sub), 'nach der Wahl: ' + JSON.stringify({ c, sub: g.sub }));
      // Ein Training in Bauch & Rumpf: Stand und Balken wandern, Fit30 bleibt
      await trainAll(p); await feedback(p, [0, 0, 0]);
      c = await cards();
      assert(c[1].t === 'Bauch & Rumpf 1 von 24 · Stufe 1' && c[1].bar === '4%' && c[0].t === 'Fit30 0 von 24 · Stufe 0', 'nach einem Training: ' + JSON.stringify(c));
      // Fit30 antippen: wechselt sofort, ohne Blatt, Stand des anderen bleibt sichtbar
      await p.evaluate(() => document.querySelectorAll('#m .pc')[0].click());
      await p.waitForFunction(() => PR.id === 'fit30' && /'fit30'/.test((document.querySelector('#m .pc.on') || { getAttribute: () => '' }).getAttribute('onclick')) && /Heute erledigt/.test(document.querySelector('#m h1').textContent), { timeout: 8000 });
      c = await cards(); g = await geo();
      assert(c[0].on && !c[1].on && g.sheetHidden && /Heute erledigt/.test(g.h1) && /Heute schon trainiert: Bauch & Rumpf/.test(g.sub), 'Wechsel zu Fit30: ' + JSON.stringify({ c: c.map((x) => x.t), g }));
      // Das aktive Programm antippen ändert nichts
      await p.evaluate(() => document.querySelectorAll('#m .pc')[0].click()); await sleep(200);
      assert((await p.evaluate(() => PR.id)) === 'fit30', 'aktives Programm bleibt');
      // Abgeschlossenes Programm
      await p.evaluate(() => { for (let d = 1; d <= 24; d++) hist.push({ programId: 'fit30', status: 'done', day: d, date: new Date().toISOString(), total: 700, segments: [], count: 13, rounds: 1 }); render(); });
      c = await cards();
      assert(c[0].t === 'Fit30 Abgeschlossen' && c[0].bar === '100%', 'Abgeschlossen: ' + c[0].t + ' ' + c[0].bar);
      await p.evaluate(() => { hist = hist.filter((h) => h.programId !== 'fit30'); render(); });
      // Viele Programme: Leiste scrollt, das aktive Programm liegt im sichtbaren Bereich
      await p.evaluate(() => {
        for (const [id, nm] of [['hit', 'HIT Ganzkörper'], ['beine', 'Beine & Gesäß'], ['ruecken', 'Rücken & Schultern'], ['beweglich', 'Beweglichkeit']]) { const cp = JSON.parse(JSON.stringify(PRI['bauch-rumpf'])); cp.id = id; cp.name = nm; PROGRAMS.push(cp); PRI[id] = cp; }
        progress.beweglich = newState(PRI.beweglich, 'A'); useProgram('beweglich'); render();
      });
      c = await cards(); g = await geo();
      const act = c.find((x) => x.on);
      assert(c.length === nP + 4 && act.id === 'beweglich' && g.sw > g.cw && g.page <= g.vw, 'viele Programme, Leiste scrollbar, Seite nicht: ' + JSON.stringify(g));
      assert(act.left >= 0 && act.right <= g.vw && c.every((x) => x.h >= 44 && Math.abs(x.h - c[0].h) < 1), 'aktives Programm sichtbar, Karten gleich hoch: ' + JSON.stringify(c.map((x) => [x.id, Math.round(x.left), Math.round(x.right), Math.round(x.h)])));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'Karten mit Stand, Level-Wahl, Wechsel, Abgeschlossen, viele Programme scrollbar';
    } finally { await a.ctx.close(); }
  });

  await test('B36', 'HIT Ganzkörper: Aufbau, feste Dauer, Dauer je Level, Rhythmus, Leiter über Runden und Varianten, Gesundheitshinweis vor dem ersten Start, Einheit mit drei Runden', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      const r = await p.evaluate(() => {
        const bad = [], chk = (c, m) => { if (!c) bad.push(m); };
        const p0 = PR, s0 = st, pr = PRI['hit-ganzkoerper'], o = {};
        chk(pr && PROGRAMS[2] === pr, 'drittes Programm');
        PR = pr;
        try {
          const se = SEI['hit-einheit'], w = expand(se);
          chk(w.length === 12 && w.map((x) => x.n).join() === 'Hampelmann,Schnelle Kniebeuge,Liegestütz,Bergsteiger,Ausfallschritt im Wechsel,Burpee,Kniehebelauf,Hampelmann im Stütz,Skater,Fahrrad-Crunch,Seitstütz links,Seitstütz rechts', 'Reihenfolge: ' + w.map((x) => x.n).join());
          chk(se.items.every((it) => it.pause === 10) && pr.roundPause === 90 && pr.rounds === 3 && pr.fixed === true && pr.min === 30 && pr.base === 30 && pr.r2at === 30, '30 s Arbeit, 10 s Pause, 90 s Rundenpause, höchstens 3 Runden, feste Dauer');
          const tr = pr.days.map((d, i) => d.session ? i + 1 : 0).filter(Boolean);
          chk(pr.days.length === 30 && tr.join() === '1,3,5,8,10,12,15,17,19,22,24,26,29' && pr.days.filter((d) => d.rest).length === 17, 'Rhythmus: dreimal pro Woche mit Ruhetag dazwischen, 13 Einheiten: ' + tr.join());
          chk(/Brustschmerz/.test(pr.warn) && /Level Anfänger/.test(pr.warn), 'Gesundheitshinweis');
          for (const lv of LV) { st = newState(pr, lv); o[lv] = { r: st.r, dur: segsDur(buildSegs(se)), n: buildSegs(se).length, vars: pr.groups.flat().map((id) => st.ex[id].s).join(''), ws: [...new Set(Object.values(st.ex).map((x) => x.w))].join() }; }
          chk(o.A.r === 1 && o.A.dur === 470 && o.A.n === 23 && /^0+$/.test(o.A.vars) && o.A.ws === '30', 'Anfänger: 1 Runde, 470 s (12 × 30 s + 11 × 10 s): ' + JSON.stringify(o.A));
          chk(o.F.r === 2 && o.F.dur === 1030 && o.F.n === 47 && /^0+$/.test(o.F.vars), 'Fortgeschritten: 2 Runden, 1030 s (2 × 470 + 90): ' + JSON.stringify(o.F));
          chk(o.P.r === 3 && o.P.dur === 1590 && o.P.n === 71 && /^1+$/.test(o.P.vars) && o.P.ws === '30', 'Profi: 3 Runden, 1590 s (3 × 470 + 2 × 90), schwerere Varianten: ' + JSON.stringify(o.P));
          chk(pr.groups.flat().every((id) => EXI[id].variants.length === 2) && pr.groups.length === 5, 'je Übung eine schwerere Variante, fünf Gruppen');
          // Leiter unabhängig hergeleitet: erst die fehlenden Runden (je eine Stufe), danach je Gruppe eine Stufe (alle Übungen haben genau eine schwerere Variante, fünf Gruppen)
          // → ab Anfänger 2 + 5 = 7, ab Fortgeschritten 1 + 5 = 6, ab Profi 0
          const up = { r: 0, t: 0, p: 0 }, down = { r: 2, t: 2, p: 0 };
          for (const [lv, n] of [['A', 7], ['F', 6], ['P', 0]]) {
            st = newState(pr, lv); const seen = [];
            for (let i = 0; i < 20; i++) { const b = st.stage; applyProg(up); if (st.stage === b) break; seen.push(st.r + ':' + pr.groups.flat().map((id) => st.ex[id].s).join('')); }
            chk(st.stage === n, `Leiter ab ${lv}: ${st.stage} Stufen (erwartet ${n})`);
            chk(st.r === 3 && Object.entries(st.ex).every(([id, x]) => x.s === 1 && x.w === 30), `Leiter ab ${lv}: am Ende nicht alles am Maximum`);
            if (lv === 'A') chk(seen[0].startsWith('2:') && seen[1].startsWith('3:') && /^3:0+$/.test(seen[1].replace(/^3:/, '3:')) && seen[2] === '3:' + '11' + '0'.repeat(9) , 'Reihenfolge ab Anfänger: Runden zuerst, dann Gruppen: ' + seen.join(' '));
          }
          for (const [lv, ks] of [['A', [1, 2, 3, 5, 7]], ['F', [1, 3, 6]]]) for (const k of ks) { st = newState(pr, lv); const x0 = JSON.stringify(st); for (let i = 0; i < k; i++) applyProg(up); for (let i = 0; i < k; i++) applyProg(down); chk(JSON.stringify(st) === x0, `Auf und Ab um ${k} Stufen ab ${lv} kehrt nicht zum Start zurück`); }
          // Abstieg am Anfang ändert nichts; Abstieg vom Maximum geht rückwärts durch die Varianten bis zu den Runden
          st = newState(pr, 'A'); applyProg(down); chk(st.stage === 0 && st.r === 1, 'Abstieg am Start ändert nichts');
          st = newState(pr, 'A'); for (let i = 0; i < 7; i++) applyProg(up); applyProg(down); chk(st.stage === 6 && st.ex['burpees'].s === 0 && st.ex['skaters'].s === 0 && st.ex['mountain-climbers'].s === 1 && st.r === 3, 'ein Schritt zurück nimmt zuerst die letzte Gruppe (Burpee, Skater)');
          for (const id of ['squat-jumps', 'alternating-lunges', 'burpees', 'plank-jacks', 'skaters']) { const e = EXI[id]; chk(e.tip && e.tip.length > 60 && e.tip.length < 220, id + ': Kurzbeschreibung'); chk(e.variants.length === 2, id + ': zwei Stufen'); }
        } finally { PR = p0; st = s0; }
        return bad;
      });
      assert(!r.length, r.join(' | '));
      // Gesundheitshinweis: erst lesen, dann Level wählen; danach nie wieder
      let t = await p.evaluate(() => [...document.querySelectorAll('#m .pc')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()).join(' | '));
      assert(/HIT Ganzkörper Neu · Level wählen/.test(t), 'Programmkarten auf der Startseite: ' + t);
      t = await p.evaluate(() => { pickProg('bauch-rumpf'); return document.getElementById('sh').innerText.replace(/\s+/g, ' '); });
      assert(/Mit welchem Level starten\?/.test(t) && !/Bitte vorher lesen/.test(t), 'Bauch & Rumpf hat keinen Hinweis: ' + t);
      t = await p.evaluate(() => { pickProg('hit-ganzkoerper'); return { txt: document.getElementById('sh').innerText.replace(/\s+/g, ' '), hidden: document.getElementById('sheet').classList.contains('hide'), id: PR.id }; });
      assert(!t.hidden && t.id === 'fit30' && /Bitte vorher lesen/.test(t.txt) && /Brustschmerz/.test(t.txt) && /Gelesen, weiter/.test(t.txt) && !/Mit welchem Level/.test(t.txt), 'Hinweis vor der Level-Wahl: ' + JSON.stringify(t));
      t = await p.evaluate(() => { [...document.querySelectorAll('#sh button')].find((b) => /Abbrechen/.test(b.textContent)).click(); return { hidden: document.getElementById('sheet').classList.contains('hide'), has: !!progress['hit-ganzkoerper'] }; });
      assert(t.hidden && !t.has, 'Abbrechen im Hinweisblatt schließt das Blatt, kein Fortschritt: ' + JSON.stringify(t));
      t = await p.evaluate(() => { levelSheet('hit-ganzkoerper'); return document.getElementById('sh').innerText.replace(/\s+/g, ' '); });
      assert(/Anfänger 7:50 Min · 1 Runde/.test(t) && /Fortgeschritten 17:10 Min · 2 Runden/.test(t) && /Profi 26:30 Min · 3 Runden/.test(t) && /Gesteigert wird über Runden/.test(t), 'Level-Wahl: ' + t);
      await p.evaluate(() => startProg('hit-ganzkoerper', 'F')); await p.waitForFunction(() => PR.id === 'hit-ganzkoerper', { timeout: 8000 });
      let h = await p.evaluate(() => ({ h1: document.querySelector('#m h1').textContent, sub: document.querySelector('#m h1 + .mut').textContent, info: document.getElementById('m').innerText.replace(/\s+/g, ' '), cards: [...document.querySelectorAll('#m .pc')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()) }));
      assert(/Tag 1 von 30/.test(h.h1) && /HIT Ganzkörper · Stufe 0/.test(h.sub) && /17:10 Min 12 Übungen 2 Runden/.test(h.info) && /13 noch offen/.test(h.info), 'Startseite: ' + h.info.slice(0, 300));
      // Training: drei Runden gibt es erst auf Stufe 1; hier zwei Runden, 24 Abschnitte, Rundenpause 90 s
      await p.evaluate(async () => { await startWorkout(1); });
      const seg = await p.evaluate(() => ({ n: S.segs.length, rp: S.segs.filter((g) => g.br).map((g) => g.d).join(), pauses: [...new Set(S.segs.filter((g) => g.t === 'r' && !g.br).map((g) => g.d))].join(), work: [...new Set(S.segs.filter((g) => g.t === 'w').map((g) => g.d))].join(), nm: document.getElementById('nm').textContent }));
      assert(seg.n === 47 && seg.rp === '90' && seg.pauses === '10' && seg.work === '30' && seg.nm === 'Hampelmann', 'Einheit: ' + JSON.stringify(seg));
      // Training durchspielen, „zu leicht, sauber, keine Schmerzen“: dritte Runde kommt dazu (erste Stufe ab Fortgeschritten), Dauer bleibt 30 s
      await p.evaluate(() => { S = null; clearInterval(timer); });
      await trainAll(p); await feedback(p, [0, 0, 0]);
      const af = await p.evaluate(async () => { const x = (await hAll()).at(-1); return { pid: x.programId, sid: x.sessionId, count: x.count, rounds: x.rounds, st: st.stage, r: st.r, ws: [...new Set(Object.values(st.ex).map((e) => e.w))].join(), vars: Object.values(st.ex).map((e) => e.s).join(''), pl: plan().ready, last: plan().last && plan().last.day }; });
      assert(af.pid === 'hit-ganzkoerper' && af.sid === 'hit-einheit' && af.count === 24 && af.rounds === 2 && af.st === 1 && af.r === 3 && af.ws === '30' && /^0+$/.test(af.vars) && !af.pl, 'nach dem Training: ' + JSON.stringify(af));
      // Rhythmus: am nächsten Tag Ruhetag (Tag 2), danach Tag 3 mit der neuen Stufe (3 Runden, 26:30)
      await yesterday(p);
      let rd = await p.evaluate(() => { go('home'); const pl = plan(); return { ready: pl.ready, rest: pl.restNo, h1: document.querySelector('#m h1').textContent }; });
      assert(!rd.ready && rd.rest === 2 && /Ruhetag/.test(rd.h1), 'Tag danach ist Ruhetag: ' + JSON.stringify(rd));
      await p.evaluate(async () => { const t = new Date(); t.setDate(t.getDate() - 2); const h = await hAll(); for (const x of h) { x.date = t.toISOString(); await tx('hist', 'readwrite', (s) => s.put(x)); } hist = await hAll(); });
      rd = await p.evaluate(() => { go('home'); const pl = plan(); return { ready: pl.ready, d: curDay(), info: document.getElementById('m').innerText.replace(/\s+/g, ' ') }; });
      assert(rd.ready && rd.d === 3 && /26:30 Min 12 Übungen 3 Runden/.test(rd.info), 'zwei Tage später: Tag 3, drei Runden: ' + JSON.stringify(rd));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'A 7:50 · F 17:10 · P 26:30 · Leiter 7/6/0 · Hinweis vor dem ersten Start';
    } finally { await a.ctx.close(); }
  });

  await test('B37', 'Startseite (1.7.0): Datum, Programmkarten mit Farbe und Symbol, Heute-Karte mit Chips, Vorschau und Startknopf, Kennzahlen, Wochenleiste mit Häkchen, Programmfarbe app-weit, Trainingsbildschirm bleibt blau, schwebende Leiste sitzt unten und verdeckt nichts', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      for (const [w, hgt] of [[390, 844], [375, 667]]) {
        await p.setViewport({ width: w, height: hgt });
        await p.evaluate(() => { useProgram('fit30'); st = progress.fit30 = newState(PR, 'A'); hist = []; render(); });
        const g = await p.evaluate(() => {
          const q = (s) => document.querySelector(s), qa = (s) => [...document.querySelectorAll(s)];
          const n = q('nav').getBoundingClientRect();
          return {
            nP: PROGRAMS.length, date: q('#m .dl') && q('#m .dl').textContent, dataP: document.documentElement.dataset.p,
            icons: qa('#m .pc b svg').length, hero: !!q('#m .hero2'), chips: qa('#m .chip').map((c) => c.innerText.replace(/\s+/g, ' ').trim()),
            tiles: qa('#m .xt').length, tileSvg: qa('#m .xt svg').length, more: q('#m .xt.more') && q('#m .xt.more').textContent,
            btn: q('#m .hero2 button.p') && q('#m .hero2 button.p').innerText.trim(), btnH: q('#m .hero2 button.p').getBoundingClientRect().height,
            stats: qa('#m .stats3 > div').map((d) => d.innerText.replace(/\s+/g, ' ').trim()), pills: qa('#m .pill').length,
            pw: document.documentElement.scrollWidth, vw: innerWidth, vh: innerHeight,
            nav: { l: n.left, r: n.right, b: n.bottom, t: n.top, h: n.height }, navBtnH: Math.min(...qa('nav button').map((b) => b.getBoundingClientRect().height)),
          };
        });
        assert(/\d{1,2}\. \p{L}+$/u.test(g.date) && g.hero && g.icons === g.nP && g.dataP === 'fit30', `${w}×${hgt}: Datum, Symbole, Heute-Karte: ` + JSON.stringify(g));
        assert(g.chips.length === 3 && /^\d+:\d\d Min$/.test(g.chips[0]) && g.chips[1] === '13 Übungen' && g.chips[2] === '1 Runde', `${w}×${hgt}: Chips: ` + g.chips.join(' | '));
        assert(g.tiles === 4 && g.tileSvg === 3 && g.more === '+10' && /Training starten/.test(g.btn) && g.btnH >= 44, `${w}×${hgt}: Vorschau und Startknopf: ` + JSON.stringify(g));
        assert(g.stats.join(' | ') === '0 Einheiten | 24 noch offen | Tag 5 nächste Ruhe' && g.pills === 7 && g.pw <= g.vw, `${w}×${hgt}: Kennzahlen/Wochenleiste: ` + g.stats.join(' | '));
        assert(g.nav.l >= 8 && g.vw - g.nav.r >= 8 && g.nav.b <= g.vh && g.vh - g.nav.b <= 40 && g.nav.h >= 44 && g.navBtnH >= 44, `${w}×${hgt}: schwebende Leiste im Bild, unten und mit großen Tasten: ` + JSON.stringify(g.nav));
        // Am Ende der Seite verdeckt die Leiste nichts
        const cov = await p.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); const m = document.getElementById('m'), last = [...m.children].filter((c) => c.getBoundingClientRect().height > 0).pop(); return { lastBottom: last.getBoundingClientRect().bottom, navTop: document.querySelector('nav').getBoundingClientRect().top }; });
        assert(cov.lastBottom <= cov.navTop, `${w}×${hgt}: Seitenende liegt über der Leiste: ` + JSON.stringify(cov));
      }
      // Programmfarbe: Karten haben je eine eigene Farbe, die Seite folgt dem aktiven Programm, der Trainingsbildschirm bleibt beim Standardton
      await p.setViewport({ width: 390, height: 844 });
      const col = await p.evaluate(async () => {
        const out = {};
        for (const id of PROGRAMS.map((x) => x.id)) {
          if (!progress[id]) progress[id] = newState(PRI[id], 'A');
          useProgram(id); render();
          const rs = getComputedStyle(document.documentElement), btn = getComputedStyle(document.querySelector('#m .hero2 button.p'));
          const card = document.querySelector('#m .pc.on');
          out[id] = { dp: document.documentElement.dataset.p, ac: rs.getPropertyValue('--ac').trim(), btn: btn.backgroundColor, cardOn: !!card && getComputedStyle(card).borderTopColor === btn.backgroundColor };
        }
        const tr = document.getElementById('tr'); const ts = getComputedStyle(tr);
        out.tr = { ac: ts.getPropertyValue('--ac').trim(), ac0: getComputedStyle(document.documentElement).getPropertyValue('--ac0').trim() };
        out.cards = [...document.querySelectorAll('#m .pc')].map((c) => c.getAttribute('style'));
        return out;
      });
      const ids = Object.keys(col).filter((k) => k !== 'tr' && k !== 'cards'), accs = ids.map((id) => col[id].btn);
      assert(ids.length >= 4 && new Set(accs).size === ids.length && ids.every((id) => col[id].dp === id && col[id].cardOn), 'Programmfarben: ' + JSON.stringify(col));
      assert(col.cards.length === ids.length && new Set(col.cards).size === ids.length, 'Karten tragen je eine eigene Farbe: ' + col.cards.join(' | '));
      assert(col.tr.ac === col.tr.ac0 && col.tr.ac !== '', 'Trainingsbildschirm behält den Standardton: ' + JSON.stringify(col.tr));
      // Ruhetag: keine Heute-Kennzahlen eines Starts, kein Startknopf, Hinweistext bleibt
      await p.evaluate(() => { useProgram('fit30'); st = progress.fit30 = newState(PR, 'A'); hist = []; for (let d = 1; d <= 4; d++) hist.push({ programId: 'fit30', status: 'done', day: d, date: new Date(Date.now() - (5 - d) * 864e5).toISOString(), total: 700, segments: [], count: 13, rounds: 1 }); render(); });
      const rest = await p.evaluate(() => ({ h1: document.querySelector('#m h1').textContent, btn: !!document.querySelector('#m .hero2 button.p'), msg: document.querySelector('#m .hmsg') && document.querySelector('#m .hmsg').innerText.replace(/\s+/g, ' '), note: !!document.querySelector('#m .note'), done: document.querySelectorAll('#m .pill.done').length, doneTxt: [...document.querySelectorAll('#m .pill.done small')].map((x) => x.textContent).join('') }));
      assert(/Ruhetag/.test(rest.h1) && !rest.btn && /Heute ist Ruhetag/.test(rest.msg) && /Nächstes Training: Tag 6/.test(rest.msg) && !rest.note && rest.done >= 1 && /^✓+$/.test(rest.doneTxt), 'Ruhetag: ' + JSON.stringify(rest));
      return 'Karte, Chips, Vorschau, Kennzahlen, Farben je Programm, Leiste auf 390×844 und 375×667, Ruhetag';
    } finally { await a.ctx.close(); }
  });

  await test('B38', 'Übrige Seiten (1.8.0): Kalender, Verlauf und Mehr tragen Programmkopf, Legende, Kennzahlen und Statussymbole; das Trainingsbild liegt auf einer Karte und behält Blau und Bernstein', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      await p.setViewport({ width: 375, height: 667 });
      await p.evaluate(() => {
        useProgram('hit-ganzkoerper'); progress['hit-ganzkoerper'] = st = newState(PR, 'F'); hist = [];
        const mk = (d, status) => ({ programId: PR.id, sessionId: Object.keys(SEI)[0], status, day: d, date: new Date(Date.now() - (6 - d) * 864e5).toISOString(), total: 600, segments: expand(curSes()).slice(0, 12).map((x) => ({ exerciseId: x.ex, ex: x.n, variant: 'x', work: 30, done: true })), count: 12, rounds: 1, stage: 1 });
        hist.push(mk(1, 'done'), mk(3, 'partial'), mk(5, 'aborted')); render();
      });
      const pg = await p.evaluate(() => {
        const o = {}, q = (s) => document.querySelector(s), qa = (s) => [...document.querySelectorAll(s)];
        const head = () => ({ name: q('#m .ph span') && q('#m .ph span').textContent, icon: !!q('#m .ph svg'), h1: q('#m h1').textContent, col: q('#m .ph svg') && getComputedStyle(q('#m .ph svg')).color });
        go('cal'); o.cal = { ...head(), legend: q('#m .legend') && q('#m .legend').innerText.replace(/\s+/g, ' '), days: qa('#m .day').length, cur: q('#m .day.cur').innerText.replace(/\s+/g, ' '), curBg: getComputedStyle(q('#m .day.cur')).backgroundColor, bg: getComputedStyle(q('#m .day:not(.cur):not(.rest):not(.done)')).backgroundColor, txt: document.getElementById('m').innerText.replace(/\s+/g, ' '), vw: innerWidth, sw: document.documentElement.scrollWidth };
        go('his'); o.his = { ...head(), stats: qa('#m .stats3 > div').map((d) => d.innerText.replace(/\s+/g, ' ').trim()), rows: qa('#m .he').map((r) => ({ st: r.querySelector('.st').textContent, cls: r.querySelector('.st').className, t: r.innerText.replace(/\s+/g, ' ') })), vw: innerWidth, sw: document.documentElement.scrollWidth };
        go('set'); o.set = { ...head(), txt: document.getElementById('m').innerText.replace(/\s+/g, ' '), segOn: getComputedStyle(q('#m .seg button.on')).color, ac: getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() };
        return o;
      });
      assert(pg.cal.name === 'HIT Ganzkörper' && pg.cal.icon && pg.cal.h1 === 'Kalender' && /fertig Ruhe heute/.test(pg.cal.legend) && pg.cal.days === 30 && /^3 Training/.test(pg.cal.cur) && /17 Ruhetage: 2, 4/.test(pg.cal.txt) && pg.cal.sw <= pg.cal.vw, 'Kalender: ' + JSON.stringify(pg.cal));
      assert(pg.cal.curBg !== pg.cal.bg, 'heutiger Tag hebt sich vom Rest ab (Programmfarbe): ' + pg.cal.curBg + ' / ' + pg.cal.bg);
      assert(pg.his.name === 'HIT Ganzkörper' && pg.his.h1 === 'Verlauf' && pg.his.stats.join(' | ') === '1 Einheiten | 10 Minuten | 0 Stufe' && pg.his.rows.length === 3 && pg.his.sw <= pg.his.vw, 'Verlauf: ' + JSON.stringify(pg.his));
      assert(pg.his.rows.map((r) => r.st).join('') === '–!✓' && /unvollständig/.test(pg.his.rows[1].t) && /abgebrochen/.test(pg.his.rows[0].t) && pg.his.rows[2].cls.trim() === 'st' && pg.his.rows[1].cls === 'st p' && pg.his.rows[0].cls === 'st a', 'Statussymbole (neueste zuerst: abgebrochen, unvollständig, absolviert): ' + JSON.stringify(pg.his.rows));
      assert(pg.set.name === 'HIT Ganzkörper' && pg.set.h1 === 'Mehr' && /Training · HIT Ganzkörper/.test(pg.set.txt) && /Fitnesslevel/.test(pg.set.txt) && /Fit30 Version/.test(pg.set.txt), 'Mehr: ' + JSON.stringify(pg.set));
      // Trainingsbild: Animation auf einer Karte, Arbeit blau, Pause bernstein, unabhängig von der Programmfarbe
      await p.evaluate(() => { go('home'); document.querySelector('#m .hero2 button.p').click(); });
      await p.waitForFunction(() => !document.getElementById('tr').classList.contains('hide'), { timeout: 8000 });
      const tr = await p.evaluate(() => {
        const cs = (e, k) => getComputedStyle(e).getPropertyValue(k).trim(), tr = document.getElementById('tr'), an = document.getElementById('anim'), root = document.documentElement;
        const o = { radius: parseFloat(getComputedStyle(an).borderTopLeftRadius), bg: getComputedStyle(an).backgroundColor, ac: cs(tr, '--ac'), ac0: cs(root, '--ac0'), rest: cs(root, '--rest'), prog: cs(root, '--ac') };
        tr.classList.add('rest'); o.restAc = cs(tr, '--ac'); o.restBg = getComputedStyle(an).backgroundColor; tr.classList.remove('rest');
        return o;
      });
      assert(tr.radius >= 16 && tr.ac === tr.ac0 && tr.ac !== tr.prog && tr.restAc === tr.rest && tr.restBg !== tr.bg, 'Trainingsbild: ' + JSON.stringify(tr));
      return 'Programmkopf, Legende, Kennzahlen, Statussymbole, Karte um die Animation, Farben im Training';
    } finally { await a.ctx.close(); }
  });

  await test('B39', 'Beine & Gesäß: Aufbau, Dauer je Level, Rhythmus jeden zweiten Tag, Leiter (38/32/16 Stufen), sechs neue Übungen mit Beschreibung, Seiten gespiegelt, Level-Wahl und ein Training', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      const r = await p.evaluate(() => {
        const bad = [], chk = (c, m) => { if (!c) bad.push(m); };
        const p0 = PR, s0 = st, pr = PRI['beine-gesaess'], o = {};
        chk(pr && pr.hue === 4 && pr.icon === 'legs' && PROGRAMS[3] === pr, 'Programm an vierter Stelle mit Farbe 4 und Symbol');
        PR = pr;
        try {
          const se = SEI['beine-gesaess-einheit'], w = expand(se);
          chk(w.length === 13 && w.map((x) => x.n).join() === 'Kniebeuge,Beckenheben,Ausfallschritt rückwärts,Wadenheben,Seitlicher Ausfallschritt,Good Morning,Aufstieg auf Stuhl links,Aufstieg auf Stuhl rechts,Wandsitz,Seitliches Beinheben links,Seitliches Beinheben rechts,Einbeinstand links,Einbeinstand rechts', 'Reihenfolge: ' + w.map((x) => x.n).join());
          const tr = pr.days.map((d, i) => d.session ? i + 1 : 0).filter(Boolean);
          chk(pr.days.length === 30 && tr.length === 15 && tr.join() === '1,3,5,7,9,11,13,15,17,19,21,23,25,27,29' && tr.every((d, i) => i === 0 || d - tr[i - 1] === 2), 'Tage: 15 Trainingstage, jeden zweiten Tag, nie zwei hintereinander: ' + tr.join());
          for (const lv of LV) { st = newState(pr, lv); o[lv] = { r: st.r, dur: segsDur(buildSegs(se)), n: buildSegs(se).length, vars: pr.groups.flat().map((id) => st.ex[id].s).join(''), ws: [...new Set(Object.values(st.ex).map((e) => e.w))].join() }; }
          chk(o.A.r === 1 && o.A.dur === 630 && o.A.n === 25 && o.A.ws === '30', 'Anfänger: 1 Runde, 630 s (13 × 30 s + 12 × 20 s), 25 Abschnitte: ' + JSON.stringify(o.A));
          chk(o.F.r === 1 && o.F.dur === 760 && o.F.n === 25 && o.F.ws === '40' && /^0+$/.test(o.F.vars), 'Fortgeschritten: 1 Runde, 40 s, 760 s: ' + JSON.stringify(o.F));
          chk(o.P.r === 2 && o.P.dur === 1320 && o.P.n === 51 && o.P.ws === '30' && o.P.vars.split('').every((c) => c === '1'), 'Profi: 2 Runden, schwerere Varianten, 1320 s (2 × 630 + 60): ' + JSON.stringify(o.P));
          // Leiter unabhängig hergeleitet (Obergrenze 45 s, 2 Varianten: 3 + 1 + 3 = 7; Beckenheben/Good Morning mit 3 Varianten: 3 + 1 + 3 + 1 + 3 = 11; Wandsitz/Einbeinstand mit 60 s: 6 + 1 + 6 = 13)
          // Gruppen: Kraft 7, Hüfte 11, Halt 13 → ab Anfänger 6 Dauerstufen + 1 Runde + 31 = 38, ab Fortgeschritten (schon 40 s) 1 + 31 = 32,
          // ab Profi (zweite Variante, 30 s, 2 Runden): Kraft 3, Hüfte 3 + 1 + 3 = 7, Halt 6 → 16
          const up = { r: 0, t: 0, p: 0 }, down = { r: 2, t: 2, p: 0 };
          for (const [lv, n] of [['A', 38], ['F', 32], ['P', 16]]) {
            st = newState(pr, lv); let ru = 0;
            for (let i = 0; i < 80; i++) { const b = st.stage; applyProg(up); if (st.stage === b) break; if (st.ru && !ru) ru = st.ru; }
            chk(st.stage === n, `Leiter ab ${lv}: ${st.stage} Stufen (erwartet ${n})`);
            chk(Object.entries(st.ex).every(([id, x]) => x.s === EXI[id].variants.length - 1 && x.w === EXI[id].cap) && st.r === 2, `Leiter ab ${lv}: am Ende nicht alles am Maximum`);
            if (lv === 'A') chk(ru === 7, 'Zweite Runde mit der 7. Stufe: ' + ru);
            if (lv === 'F') chk(ru === 1, 'ab Fortgeschritten kommt die zweite Runde sofort: ' + ru);
          }
          for (const k of [1, 6, 7, 8, 12, 20]) { st = newState(pr, 'A'); const x0 = JSON.stringify(st); for (let i = 0; i < k; i++) applyProg(up); for (let i = 0; i < k; i++) applyProg(down); chk(JSON.stringify(st) === x0, `Auf und Ab um ${k} Stufen kehrt nicht zum Start zurück`); }
          const NEU = ['wall-sit', 'calf-raises', 'lateral-lunges', 'step-ups', 'side-leg-raise', 'single-leg-stand'];
          for (const id of NEU) { const e = EXI[id]; chk(e.tip && e.tip.length > 60 && e.tip.length < 220, id + ': Kurzbeschreibung fehlt oder ist unpassend lang'); chk(e.variants.length === 2, id + ': zwei Stufen'); }
          for (const id of ['step-ups', 'side-leg-raise', 'single-leg-stand']) {
            const e = EXI[id], i = w.findIndex((x) => x.ex === id), l = poseOf(w[i], 'F'), rr = poseOf(w[i + 1], 'F');
            chk(e.sides.length === 2 && /links$/.test(w[i].n) && /rechts$/.test(w[i + 1].n) && w[i].sd === 0 && w[i + 1].sd === 1 && rr.a.every((v, k) => v === (k % 2 ? l.a[k] : 200 - l.a[k])) && rr.b.every((v, k) => v === (k % 2 ? l.b[k] : 200 - l.b[k])), id + ': zwei Seiten, rechts gespiegelt');
          }
          chk(!EXI['wall-sit'].sides && !EXI['calf-raises'].sides && !EXI['lateral-lunges'].sides, 'Wandsitz, Wadenheben und Seitlicher Ausfallschritt ohne Seiten');
        } finally { PR = p0; st = s0; }
        return bad;
      });
      assert(!r.length, r.join(' | '));
      // Level-Wahl, Start, ein Training, Rhythmus
      let t = await p.evaluate(() => { levelSheet('beine-gesaess'); return document.getElementById('sh').innerText.replace(/\s+/g, ' '); });
      assert(/Anfänger 10:30 Min · 1 Runde/.test(t) && /Fortgeschritten 12:40 Min · 1 Runde/.test(t) && /Profi 22:00 Min · 2 Runden/.test(t) && /stabilen Stuhl/.test(t) && /jeden zweiten Tag/.test(t), 'Level-Wahl: ' + t);
      await p.evaluate(() => closeSh());
      await p.evaluate(() => startProg('beine-gesaess', 'A')); await p.waitForFunction(() => PR.id === 'beine-gesaess', { timeout: 8000 });
      const h = await p.evaluate(() => ({ h1: document.querySelector('#m h1').textContent, sub: document.querySelector('#m h1 + .mut').textContent, info: document.getElementById('m').innerText.replace(/\s+/g, ' '), dp: document.documentElement.dataset.p, on: document.querySelector('#m .pc.on').innerText.replace(/\s+/g, ' ') }));
      assert(/Tag 1 von 30/.test(h.h1) && /Beine & Gesäß · Stufe 0/.test(h.sub) && /10:30 Min 13 Übungen 1 Runde/.test(h.info) && /15 noch offen/.test(h.info) && h.dp === 'beine-gesaess' && /^Beine & Gesäß 0 von 15 · Stufe 0$/.test(h.on), 'Startseite: ' + JSON.stringify(h));
      await trainAll(p); await feedback(p, [0, 0, 0]);
      const af = await p.evaluate(async () => { const x = (await hAll()).at(-1); return { pid: x.programId, sid: x.sessionId, count: x.count, rounds: x.rounds, st: st.stage, ws: [...new Set(Object.values(st.ex).map((e) => e.w))].join(), pl: plan().ready }; });
      assert(af.pid === 'beine-gesaess' && af.sid === 'beine-gesaess-einheit' && af.count === 13 && af.rounds === 1 && af.st === 1 && af.ws === '35,30' && !af.pl, 'nach dem Training (erste Gruppe 35 s): ' + JSON.stringify(af));
      await yesterday(p);
      let rd = await p.evaluate(() => { go('home'); const pl = plan(); return { ready: pl.ready, rest: pl.restNo, h1: document.querySelector('#m h1').textContent }; });
      assert(!rd.ready && rd.rest === 2 && /Ruhetag/.test(rd.h1), 'Tag danach ist Ruhetag: ' + JSON.stringify(rd));
      await p.evaluate(async () => { const t = new Date(); t.setDate(t.getDate() - 2); const hh = await hAll(); for (const x of hh) { x.date = t.toISOString(); await tx('hist', 'readwrite', (s) => s.put(x)); } hist = await hAll(); });
      rd = await p.evaluate(() => { go('home'); const pl = plan(); return { ready: pl.ready, d: curDay(), info: document.getElementById('m').innerText.replace(/\s+/g, ' ') }; });
      assert(rd.ready && rd.d === 3 && /10:55 Min 13 Übungen 1 Runde/.test(rd.info), 'zwei Tage später: Tag 3, fünf Abschnitte mit 35 s (5 × 35 + 8 × 30 + 12 × 20 = 655 s): ' + JSON.stringify(rd));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'A 10:30 · F 12:40 · P 22:00 · Leiter 38/32/16 · jeden zweiten Tag';
    } finally { await a.ctx.close(); }
  });

  await test('B40', 'Rücken & Schultern: Aufbau, Dauer je Level, Ruhetage 7/14/21/28, Leiter (34/28/13 Stufen), vier neue Übungen mit Beschreibung, Seiten gespiegelt, Level-Wahl und ein Training', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      const r = await p.evaluate(() => {
        const bad = [], chk = (c, m) => { if (!c) bad.push(m); };
        const p0 = PR, s0 = st, pr = PRI['ruecken-schultern'], o = {};
        chk(pr && pr.hue === 5 && pr.icon === 'back' && PROGRAMS[4] === pr, 'Programm an fünfter Stelle mit Farbe 5 und Symbol');
        PR = pr;
        try {
          const se = SEI['ruecken-schultern-einheit'], w = expand(se);
          chk(w.length === 11 && w.map((x) => x.n).join() === 'Katze-Kuh,Vogel-Hund,Superman-Rudern,Y-T-W-Heben,Brustöffner links,Brustöffner rechts,Beckenheben,Seitstütz links,Seitstütz rechts,Wandengel,Good Morning', 'Reihenfolge: ' + w.map((x) => x.n).join());
          const rest = pr.days.map((d, i) => d.rest ? i + 1 : 0).filter(Boolean);
          chk(pr.days.length === 30 && rest.join() === '7,14,21,28' && pr.days.filter((d) => d.session).length === 26, 'Tage: 26 Trainingstage, Ruhetage 7, 14, 21, 28: ' + rest.join());
          for (const lv of LV) { st = newState(pr, lv); o[lv] = { r: st.r, dur: segsDur(buildSegs(se)), n: buildSegs(se).length, vars: pr.groups.flat().map((id) => st.ex[id].s).join(''), ws: [...new Set(Object.values(st.ex).map((e) => e.w))].join() }; }
          chk(o.A.r === 1 && o.A.dur === 530 && o.A.n === 21 && o.A.ws === '30', 'Anfänger: 1 Runde, 530 s (11 × 30 s + 10 × 20 s), 21 Abschnitte: ' + JSON.stringify(o.A));
          chk(o.F.r === 1 && o.F.dur === 640 && o.F.n === 21 && o.F.ws === '40' && /^0+$/.test(o.F.vars), 'Fortgeschritten: 1 Runde, 40 s, 640 s: ' + JSON.stringify(o.F));
          chk(o.P.r === 2 && o.P.dur === 1120 && o.P.n === 43 && o.P.ws === '30' && o.P.vars.split('').every((c) => c === '1'), 'Profi: 2 Runden, schwerere Varianten, 1120 s (2 × 530 + 60): ' + JSON.stringify(o.P));
          // Leiter unabhängig hergeleitet (Obergrenze 45 s, 2 Varianten: 3 + 1 + 3 = 7; Beckenheben/Good Morning mit 3 Varianten: 3 + 1 + 3 + 1 + 3 = 11; Seitstütz mit 60 s: 6 + 1 + 6 = 13)
          // Gruppen: Rückenkette 7, Hüfte und Rumpf 13 (Seitstütz), Beweglichkeit 7 → ab Anfänger 6 Dauerstufen + 1 Runde + 27 = 34, ab Fortgeschritten (schon 40 s) 1 + 27 = 28,
          // ab Profi (zweite Variante, 30 s, 2 Runden): Rückenkette 3, Hüfte 3 + 1 + 3 = 7 (Seitstütz nur 6), Beweglichkeit 3 → 13
          const up = { r: 0, t: 0, p: 0 }, down = { r: 2, t: 2, p: 0 };
          for (const [lv, n] of [['A', 34], ['F', 28], ['P', 13]]) {
            st = newState(pr, lv); let ru = 0;
            for (let i = 0; i < 80; i++) { const b = st.stage; applyProg(up); if (st.stage === b) break; if (st.ru && !ru) ru = st.ru; }
            chk(st.stage === n, `Leiter ab ${lv}: ${st.stage} Stufen (erwartet ${n})`);
            chk(Object.entries(st.ex).every(([id, x]) => x.s === EXI[id].variants.length - 1 && x.w === EXI[id].cap) && st.r === 2, `Leiter ab ${lv}: am Ende nicht alles am Maximum`);
            if (lv === 'A') chk(ru === 7, 'Zweite Runde mit der 7. Stufe: ' + ru);
            if (lv === 'F') chk(ru === 1, 'ab Fortgeschritten kommt die zweite Runde sofort: ' + ru);
          }
          for (const k of [1, 6, 7, 8, 12, 20]) { st = newState(pr, 'A'); const x0 = JSON.stringify(st); for (let i = 0; i < k; i++) applyProg(up); for (let i = 0; i < k; i++) applyProg(down); chk(JSON.stringify(st) === x0, `Auf und Ab um ${k} Stufen kehrt nicht zum Start zurück`); }
          const NEU = ['cat-cow', 'ytw-raises', 'wall-angels', 'chest-opener'];
          for (const id of NEU) { const e = EXI[id]; chk(e.tip && e.tip.length > 60 && e.tip.length < 220, id + ': Kurzbeschreibung fehlt oder ist unpassend lang'); chk(e.variants.length === 2, id + ': zwei Stufen'); }
          { const e = EXI['chest-opener'], i = w.findIndex((x) => x.ex === 'chest-opener'), l = poseOf(w[i], 'F'), rr = poseOf(w[i + 1], 'F');
            chk(e.sides.length === 2 && /links$/.test(w[i].n) && /rechts$/.test(w[i + 1].n) && w[i].sd === 0 && w[i + 1].sd === 1 && rr.a.every((v, k) => v === (k % 2 ? l.a[k] : 200 - l.a[k])) && rr.b.every((v, k) => v === (k % 2 ? l.b[k] : 200 - l.b[k])), 'Brustöffner: zwei Seiten, rechts gespiegelt'); }
          chk(!EXI['cat-cow'].sides && !EXI['ytw-raises'].sides && !EXI['wall-angels'].sides, 'Katze-Kuh, Y-T-W-Heben und Wandengel ohne Seiten');
          for (const id of NEU) { const e = EXI[id]; chk(JSON.stringify(e.pose.a) !== JSON.stringify(e.pose.b) && e.pose.a.length === 22 && e.pose.b.length === 22, id + ': zwei verschiedene Posen mit 11 Gelenkpunkten'); }
        } finally { PR = p0; st = s0; }
        return bad;
      });
      assert(!r.length, r.join(' | '));
      // Level-Wahl, Start, ein Training
      let t = await p.evaluate(() => { levelSheet('ruecken-schultern'); return document.getElementById('sh').innerText.replace(/\s+/g, ' '); });
      assert(/Anfänger 8:50 Min · 1 Runde/.test(t) && /Fortgeschritten 10:40 Min · 1 Runde/.test(t) && /Profi 18:40 Min · 2 Runden/.test(t) && /freie Wand/.test(t) && /Tag 7, 14, 21 und 28/.test(t), 'Level-Wahl: ' + t);
      await p.evaluate(() => closeSh());
      await p.evaluate(() => startProg('ruecken-schultern', 'A')); await p.waitForFunction(() => PR.id === 'ruecken-schultern', { timeout: 8000 });
      const h = await p.evaluate(() => ({ h1: document.querySelector('#m h1').textContent, sub: document.querySelector('#m h1 + .mut').textContent, info: document.getElementById('m').innerText.replace(/\s+/g, ' '), dp: document.documentElement.dataset.p, on: document.querySelector('#m .pc.on').innerText.replace(/\s+/g, ' ') }));
      assert(/Tag 1 von 30/.test(h.h1) && /Rücken & Schultern · Stufe 0/.test(h.sub) && /8:50 Min 11 Übungen 1 Runde/.test(h.info) && /26 noch offen/.test(h.info) && h.dp === 'ruecken-schultern' && /^Rücken & Schultern 0 von 26 · Stufe 0$/.test(h.on), 'Startseite: ' + JSON.stringify(h));
      // kein Programmname auf der Startseite wird abgeschnitten, auch nicht auf dem kleinsten Bildschirm
      for (const [vw, vh] of [[390, 844], [375, 667]]) {
        await p.setViewport({ width: vw, height: vh, deviceScaleFactor: 1 });
        const cut = await p.evaluate(() => [...document.querySelectorAll('#m .pc b em')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
        assert(!cut.length, `Programmnamen abgeschnitten auf ${vw} × ${vh}: ` + cut.join(', '));
      }
      await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
      await trainAll(p); await feedback(p, [0, 0, 0]);
      const af = await p.evaluate(async () => { const x = (await hAll()).at(-1); return { pid: x.programId, sid: x.sessionId, count: x.count, rounds: x.rounds, st: st.stage, ws: [...new Set(Object.values(st.ex).map((e) => e.w))].join(), pl: plan().ready }; });
      assert(af.pid === 'ruecken-schultern' && af.sid === 'ruecken-schultern-einheit' && af.count === 11 && af.rounds === 1 && af.st === 1 && af.ws === '30,35' && !af.pl, 'nach dem Training (erste Gruppe, Rückenkette, 35 s): ' + JSON.stringify(af));
      await yesterday(p);
      const rd = await p.evaluate(() => { go('home'); const pl = plan(); return { ready: pl.ready, d: curDay(), info: document.getElementById('m').innerText.replace(/\s+/g, ' ') }; });
      assert(rd.ready && rd.d === 2 && /9:05 Min 11 Übungen 1 Runde/.test(rd.info), 'am Tag danach: Tag 2, drei Abschnitte mit 35 s (3 × 35 + 8 × 30 + 10 × 20 = 545 s): ' + JSON.stringify(rd));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'A 8:50 · F 10:40 · P 18:40 · Leiter 34/28/13 · Ruhetage 7/14/21/28';
    } finally { await a.ctx.close(); }
  });

  await test('B41', 'Beweglichkeit: Aufbau, Haltezeit je Level, Ruhetage 7/14/21/28, Leiter (31/21/12 Stufen, Level liegen auf einer Leiter), sechs neue Übungen mit Beschreibung, Seiten gespiegelt, Level-Wahl und ein Training', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      const r = await p.evaluate(() => {
        const bad = [], chk = (c, m) => { if (!c) bad.push(m); };
        const p0 = PR, s0 = st, pr = PRI['beweglichkeit'], o = {};
        chk(pr && pr.hue === 6 && pr.icon === 'flex' && PROGRAMS[5] === pr, 'Programm an sechster Stelle mit Farbe 6 und Symbol');
        PR = pr;
        try {
          const se = SEI['beweglichkeit-einheit'], w = expand(se);
          chk(w.length === 12 && w.map((x) => x.n).join() === 'Wadendehnung links,Wadendehnung rechts,Hüftbeuger-Dehnung links,Hüftbeuger-Dehnung rechts,Beinbeuger-Dehnung links,Beinbeuger-Dehnung rechts,Gesäßdehnung links,Gesäßdehnung rechts,Brustöffner links,Brustöffner rechts,Brustdehnung,Kind-Haltung', 'Reihenfolge: ' + w.map((x) => x.n).join());
          const rest = pr.days.map((d, i) => d.rest ? i + 1 : 0).filter(Boolean);
          chk(pr.days.length === 30 && rest.join() === '7,14,21,28' && pr.days.filter((d) => d.session).length === 26, 'Tage: 26 Trainingstage, Ruhetage 7, 14, 21, 28: ' + rest.join());
          for (const lv of LV) { st = newState(pr, lv); o[lv] = { r: st.r, dur: segsDur(buildSegs(se)), n: buildSegs(se).length, vars: pr.groups.flat().map((id) => st.ex[id].s).join(''), ws: [...new Set(Object.values(st.ex).map((e) => e.w))].join() }; }
          // Pausen: 10 s nach jedem Abschnitt außer vor der Brustdehnung (5 s) → je Runde 10 × 10 + 5 = 105 s; Rundenpause 30 s
          chk(o.A.r === 1 && o.A.dur === 345 && o.A.n === 23 && o.A.ws === '20' && /^0+$/.test(o.A.vars), 'Anfänger: 1 Runde, 20 s Halten, 345 s (12 × 20 s + 105 s Pausen), 23 Abschnitte: ' + JSON.stringify(o.A));
          chk(o.F.r === 2 && o.F.dur === 960 && o.F.n === 47 && o.F.ws === '30' && /^0+$/.test(o.F.vars), 'Fortgeschritten: 2 Runden, 30 s, 960 s (2 × 465 + 30): ' + JSON.stringify(o.F));
          chk(o.P.r === 2 && o.P.dur === 1320 && o.P.n === 47 && o.P.ws === '45' && /^0+$/.test(o.P.vars), 'Profi: 2 Runden, 45 s, 1320 s (2 × 645 + 30): ' + JSON.stringify(o.P));
          // Leiter unabhängig hergeleitet: Dauer 20 → 35 (r2at) = 3 Schritte je Gruppe, 3 Gruppen = 9 Stufen, dann die zweite Runde (Dauer zurück auf 30 s) = Stufe 10,
          // danach je Gruppe 30 → 45 (3) + schwerere Variante (1) + 30 → 45 (3) = 7, drei Gruppen = 21 → ab Anfänger 9 + 1 + 21 = 31, ab Fortgeschritten 21,
          // ab Profi (45 s, 1. Variante) je Gruppe 1 + 3 = 4 → 12
          const up = { r: 0, t: 0, p: 0 }, down = { r: 2, t: 2, p: 0 };
          for (const [lv, n] of [['A', 31], ['F', 21], ['P', 12]]) {
            st = newState(pr, lv); let ru = 0;
            for (let i = 0; i < 80; i++) { const b = st.stage; applyProg(up); if (st.stage === b) break; if (st.ru && !ru) ru = st.ru; }
            chk(st.stage === n, `Leiter ab ${lv}: ${st.stage} Stufen (erwartet ${n})`);
            chk(Object.entries(st.ex).every(([id, x]) => x.s === EXI[id].variants.length - 1 && x.w === EXI[id].cap) && st.r === 2, `Leiter ab ${lv}: am Ende nicht alles am Maximum`);
            if (lv === 'A') chk(ru === 10, 'Zweite Runde mit der 10. Stufe: ' + ru);
            if (lv === 'F') chk(ru === 0, 'ab Fortgeschritten gibt es keine neue Runde mehr: ' + ru);
          }
          // Fortgeschritten (Stufe 10) und Profi (Stufe 19) liegen auf der Leiter ab Anfänger
          for (const [k, lv] of [[10, 'F'], [19, 'P']]) {
            st = newState(pr, 'A'); for (let i = 0; i < k; i++) applyProg(up);
            const ref = newState(pr, lv);
            chk(st.r === ref.r && JSON.stringify(st.ex) === JSON.stringify(ref.ex), `Stufe ${k} ab Anfänger entspricht dem Start von ${lv}: ` + JSON.stringify(st.ex) + ' gegen ' + JSON.stringify(ref.ex));
          }
          for (const k of [1, 9, 10, 11, 19, 25]) { st = newState(pr, 'A'); const x0 = JSON.stringify(st); for (let i = 0; i < k; i++) applyProg(up); for (let i = 0; i < k; i++) applyProg(down); chk(JSON.stringify(st) === x0, `Auf und Ab um ${k} Stufen kehrt nicht zum Start zurück`); }
          for (const k of [1, 5, 9]) { st = newState(pr, 'F'); const x0 = JSON.stringify(st); for (let i = 0; i < k; i++) applyProg(up); for (let i = 0; i < k; i++) applyProg(down); chk(JSON.stringify(st) === x0, `Fortgeschritten: Auf und Ab um ${k} Stufen kehrt nicht zum Start zurück`); }
          const NEU = ['calf-stretch', 'hip-flexor-stretch', 'hamstring-stretch', 'glute-stretch', 'chest-stretch', 'childs-pose'];
          for (const id of NEU) { const e = EXI[id]; chk(e.tip && e.tip.length > 60 && e.tip.length < 220, id + ': Kurzbeschreibung fehlt oder ist unpassend lang'); chk(e.variants.length === 2 && e.cap === 45, id + ': zwei Stufen, Obergrenze 45 s'); chk(JSON.stringify(e.pose.a) !== JSON.stringify(e.pose.b) && e.pose.a.length === 22 && e.pose.b.length === 22, id + ': zwei verschiedene Posen mit 11 Gelenkpunkten'); }
          for (const id of ['calf-stretch', 'hip-flexor-stretch', 'hamstring-stretch', 'glute-stretch', 'chest-opener']) {
            const e = EXI[id], i = w.findIndex((x) => x.ex === id), l = poseOf(w[i], 'F'), rr = poseOf(w[i + 1], 'F');
            chk(e.sides.length === 2 && /links$/.test(w[i].n) && /rechts$/.test(w[i + 1].n) && w[i].sd === 0 && w[i + 1].sd === 1 && rr.a.every((v, k) => v === (k % 2 ? l.a[k] : 200 - l.a[k])) && rr.b.every((v, k) => v === (k % 2 ? l.b[k] : 200 - l.b[k])), id + ': zwei Seiten, rechts gespiegelt');
          }
          chk(!EXI['chest-stretch'].sides && !EXI['childs-pose'].sides, 'Brustdehnung und Kind-Haltung ohne Seiten');
        } finally { PR = p0; st = s0; }
        return bad;
      });
      assert(!r.length, r.join(' | '));
      // Level-Wahl, Start, ein Training
      let t = await p.evaluate(() => { levelSheet('beweglichkeit'); return document.getElementById('sh').innerText.replace(/\s+/g, ' '); });
      assert(/Anfänger 5:45 Min · 1 Runde/.test(t) && /Fortgeschritten 16:00 Min · 2 Runden/.test(t) && /Profi 22:00 Min · 2 Runden/.test(t) && /freie Wand/.test(t) && /Tag 7, 14, 21 und 28/.test(t), 'Level-Wahl: ' + t);
      await p.evaluate(() => closeSh());
      await p.evaluate(() => startProg('beweglichkeit', 'A')); await p.waitForFunction(() => PR.id === 'beweglichkeit', { timeout: 8000 });
      await p.waitForFunction(() => /beweglichkeit/.test((document.querySelector('#m .pc.on') || { getAttribute: () => '' }).getAttribute('onclick')), { timeout: 8000 });
      const h = await p.evaluate(() => ({ h1: document.querySelector('#m h1').textContent, sub: document.querySelector('#m h1 + .mut').textContent, info: document.getElementById('m').innerText.replace(/\s+/g, ' '), dp: document.documentElement.dataset.p, on: document.querySelector('#m .pc.on').innerText.replace(/\s+/g, ' ') }));
      assert(/Tag 1 von 30/.test(h.h1) && /Beweglichkeit · Stufe 0/.test(h.sub) && /5:45 Min 12 Übungen 1 Runde/.test(h.info) && /26 noch offen/.test(h.info) && h.dp === 'beweglichkeit' && /^Beweglichkeit 0 von 26 · Stufe 0$/.test(h.on), 'Startseite: ' + JSON.stringify(h));
      for (const [vw, vh] of [[390, 844], [375, 667]]) {
        await p.setViewport({ width: vw, height: vh, deviceScaleFactor: 1 });
        const cut = await p.evaluate(() => [...document.querySelectorAll('#m .pc b em')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
        assert(!cut.length, `Programmnamen abgeschnitten auf ${vw} × ${vh}: ` + cut.join(', '));
      }
      await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
      await trainAll(p); await feedback(p, [0, 0, 0]);
      const af = await p.evaluate(async () => { const x = (await hAll()).at(-1); return { pid: x.programId, sid: x.sessionId, count: x.count, rounds: x.rounds, st: st.stage, ws: [...new Set(Object.values(st.ex).map((e) => e.w))].join(), pl: plan().ready }; });
      assert(af.pid === 'beweglichkeit' && af.sid === 'beweglichkeit-einheit' && af.count === 12 && af.rounds === 1 && af.st === 1 && af.ws === '25,20' && !af.pl, 'nach dem Training (erste Gruppe, Wade und Hüftbeuger, 25 s): ' + JSON.stringify(af));
      await yesterday(p);
      const rd = await p.evaluate(() => { go('home'); const pl = plan(); return { ready: pl.ready, d: curDay(), info: document.getElementById('m').innerText.replace(/\s+/g, ' ') }; });
      assert(rd.ready && rd.d === 2 && /6:05 Min 12 Übungen 1 Runde/.test(rd.info), 'am Tag danach: Tag 2, vier Abschnitte mit 25 s (4 × 25 + 8 × 20 + 105 = 365 s): ' + JSON.stringify(rd));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'A 5:45 · F 16:00 · P 22:00 · Leiter 31/21/12 · Ruhetage 7/14/21/28';
    } finally { await a.ctx.close(); }
  });

  await test('B42', 'Startseite: Programmkarten haben feste, gleiche Breite und Höhe; Namen brechen um und werden nicht abgeschnitten, Untertitel passen; lange eigene Namen werden nach zwei Zeilen gekürzt', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      const measure = () => p.evaluate(() => {
        const v = document.querySelector('#m .pov'), vcs = getComputedStyle(v), inner = v.clientWidth - parseFloat(vcs.paddingLeft) - parseFloat(vcs.paddingRight);
        const cs = [...v.querySelectorAll('.pc')].map((c) => {
          const r = c.getBoundingClientRect(), em = c.querySelector('b em'), sp = c.querySelector(':scope > span'), lh = parseFloat(getComputedStyle(em).lineHeight);
          return { n: em.textContent, w: r.width, h: r.height, left: r.left, right: r.right, lines: Math.round(em.getBoundingClientRect().height / lh), clipY: em.scrollHeight > em.clientHeight + 1, clipX: em.scrollWidth > em.clientWidth + 1, subCut: sp.scrollWidth > sp.clientWidth + 1 };
        });
        return { inner, cs, vw: innerWidth, page: document.documentElement.scrollWidth, sw: v.scrollWidth, cw: v.clientWidth };
      });
      // eingebaute Programme auf drei Bildschirmbreiten
      for (const [vw, vh] of [[390, 844], [375, 667], [430, 932]]) {
        await p.setViewport({ width: vw, height: vh, deviceScaleFactor: 1 });
        const m = await measure(), want = Math.max(0.45 * m.inner, 160);
        assert(m.cs.length >= 6 && m.cs.every((c) => Math.abs(c.w - want) <= 1.5), `gleiche Breite (${want.toFixed(1)} px) auf ${vw} px: ` + m.cs.map((c) => c.n + ' ' + Math.round(c.w)).join(', '));
        assert(m.cs.every((c) => Math.abs(c.h - m.cs[0].h) <= 1 && c.h >= 44), `gleiche Höhe auf ${vw} px: ` + m.cs.map((c) => Math.round(c.h)).join(','));
        assert(m.cs.every((c) => !c.clipX && !c.clipY && c.lines <= 2 && !c.subCut), `Namen und Untertitel vollständig auf ${vw} px: ` + JSON.stringify(m.cs.filter((c) => c.clipX || c.clipY || c.lines > 2 || c.subCut)));
        assert(m.cs[1].right <= m.vw && m.cs[2].left < m.vw && m.cs[2].right > m.vw && m.sw > m.cw && m.page <= m.vw, `zwei Karten ganz sichtbar, die dritte ragt als Hinweis herein auf ${vw} px: ` + JSON.stringify({ r1: m.cs[1].right, l2: m.cs[2].left, vw: m.vw }));
      }
      // Untertitel mit langem Stand (Stufe 44 von 44) passt auf 390 und 375 px
      for (const [vw, vh] of [[390, 844], [375, 667]]) {
        await p.setViewport({ width: vw, height: vh, deviceScaleFactor: 1 });
        const cut = await p.evaluate(() => { const s = document.querySelector('#m .pc.on > span'); const old = s.textContent; s.textContent = '24 von 24 · Stufe 44'; const r = s.scrollWidth > s.clientWidth + 1; s.textContent = old; return r; });
        assert(!cut, `Untertitel „24 von 24 · Stufe 44“ passt auf ${vw} px`);
      }
      // lange eigene Namen (später im Baukasten): Breite bleibt, nach zwei Zeilen gekürzt, ein Riesenwort sprengt die Seite nicht
      await p.setViewport({ width: 375, height: 667, deviceScaleFactor: 1 });
      await p.evaluate(() => { PROGRAMS[1].name = 'Ein sehr langer eigener Programmname mit vielen Wörtern darin'; PROGRAMS[2].name = 'Donaudampfschifffahrtsgesellschaftskapitänsmützenprogramm'; render(); });
      const m = await measure(), want = Math.max(0.45 * m.inner, 160);
      assert(m.cs.every((c) => Math.abs(c.w - want) <= 1.5 && Math.abs(c.h - m.cs[0].h) <= 1), 'lange Namen: Breite und Höhe bleiben gleich: ' + m.cs.map((c) => Math.round(c.w) + '×' + Math.round(c.h)).join(', '));
      assert(m.cs[1].lines === 2 && m.cs[1].clipY && m.cs[2].lines <= 2 && m.page <= m.vw, 'langer Name auf zwei Zeilen gekürzt, Seite scrollt nicht: ' + JSON.stringify({ l1: m.cs[1].lines, c1: m.cs[1].clipY, l2: m.cs[2].lines, page: m.page, vw: m.vw }));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'gleiche Breite 45 % (mindestens 160 px) und Höhe, Umbruch, lange Namen gekürzt';
    } finally { await a.ctx.close(); }
  });

  await test('B43', 'Import: Exportdatei (Format 3 und 4) wird geprüft und repariert, mit Vorschau und Rückfrage eingespielt (alles oder nichts), der Stand davor ist gesichert und wiederherstellbar; Export trägt Format 4 mit eigenen Inhalten', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fit30-imp-'));
    const a = await freshApp(), b = await freshApp();
    try {
      const snap = (pg) => pg.evaluate(() => { const e = exportData(); delete e.exported; return JSON.stringify(e); });
      const sheetText = (pg) => pg.evaluate(() => document.getElementById('sh').innerText.replace(/\s+/g, ' '));
      const sheetBtn = (pg, re) => pg.evaluate((s) => { const x = [...document.querySelectorAll('#sh button')].find((e) => new RegExp(s).test(e.textContent)); if (!x) return false; x.click(); return true; }, re.source);
      const sheetWait = (pg, re) => pg.waitForFunction((s) => !document.getElementById('sheet').classList.contains('hide') && new RegExp(s).test(document.getElementById('sh').innerText), { timeout: 8000 }, re.source);
      // Stand A (Quelle): Fit30 einmal trainiert, danach Bauch & Rumpf einmal trainiert
      await trainAll(a.page); await feedback(a.page, [0, 0, 0]); await yesterday(a.page);
      await a.page.evaluate(() => startProg('bauch-rumpf', 'A')); await a.page.waitForFunction(() => PR.id === 'bauch-rumpf', { timeout: 8000 });
      await trainAll(a.page); await feedback(a.page, [0, 0, 0]);
      const fileA = path.join(dir, 'a.json');
      fs.writeFileSync(fileA, await a.page.evaluate(() => JSON.stringify(exportData())));
      const sA = JSON.parse(await snap(a.page));
      assert(sA.format === 4 && sA.version && sA.custom.v === 1 && Array.isArray(sA.custom.exercises) && sA.history.length === 2 && sA.active === 'bauch-rumpf' && Object.keys(sA.progress).sort().join() === 'bauch-rumpf,fit30', 'Export Format 4: ' + Object.keys(sA).join());
      // Stand B (Ziel): nur Fit30, einmal trainiert, gestern
      const p = b.page;
      await trainAll(p); await feedback(p, [0, 0, 0]); await yesterday(p);
      const sB = await snap(p);
      assert(JSON.parse(sB).history.length === 1, 'B hat einen Eintrag');
      // Mehr: Import-Zeile da, Wiederherstellen noch nicht
      let t = await p.evaluate(() => { go('set'); return document.getElementById('m').innerText.replace(/\s+/g, ' '); });
      assert(/Export \(JSON\)/.test(t) && /Import \(JSON\)/.test(t) && !/Sicherung/.test(t), 'Mehr: ' + t.slice(0, 400));
      const accept = await p.evaluate(() => document.getElementById('impf').accept);
      assert(/json/.test(accept), 'Dateiauswahl nimmt JSON: ' + accept);
      const choose = async (file) => { const [fc] = await Promise.all([p.waitForFileChooser(), p.evaluate(() => document.querySelector('#m button[onclick*="impf"]').click())]); await fc.accept([file]); };
      // Unbrauchbare Dateien: Meldung, nichts verändert
      const junk = path.join(dir, 'junk.json'); fs.writeFileSync(junk, 'das ist kein json {');
      await choose(junk); await sheetWait(p, /Import nicht möglich/);
      t = await sheetText(p); assert(/kein gültiges JSON/.test(t) && /nichts verändert/.test(t), 'Meldung bei Müll: ' + t);
      await sheetBtn(p, /Schließen/);
      const other = path.join(dir, 'other.json'); fs.writeFileSync(other, JSON.stringify({ app: 'Etwas anderes', format: 4 }));
      await choose(other); await sheetWait(p, /Import nicht möglich/);
      t = await sheetText(p); assert(/keine Fit30-Exportdatei/.test(t), 'Meldung bei fremder Datei: ' + t);
      await sheetBtn(p, /Schließen/);
      assert((await snap(p)) === sB, 'nach unbrauchbaren Dateien unverändert');
      // Gültige Datei: Vorschau, Abbrechen ändert nichts
      await choose(fileA); await sheetWait(p, /Daten importieren\?/);
      t = await sheetText(p);
      assert(/Fit30 1 von 24 · Stufe 1/.test(t) && /Bauch & Rumpf 1 von 24 · Stufe 1/.test(t) && /Verlauf 2 Einträge/.test(t) && /Alle jetzigen Daten auf diesem Gerät werden ersetzt/.test(t) && /Jetzt importieren/.test(t), 'Vorschau: ' + t);
      await sheetBtn(p, /Abbrechen/);
      assert((await snap(p)) === sB && !(await p.evaluate(() => kvGet('preimport'))), 'Abbrechen ändert nichts und legt keine Sicherung an');
      // Importieren: Stand A ist da, auch nach Neustart; der Stand B ist gesichert
      await choose(fileA); await sheetWait(p, /Daten importieren\?/); await sheetBtn(p, /Jetzt importieren/); await sheetWait(p, /Importiert/);
      assert(canon(JSON.parse(await snap(p))) === canon(sA), 'Stand nach dem Import gleich dem Export');
      let u = await p.evaluate(() => ({ pid: PR.id, h: hist.length, nav: document.getElementById('m').innerText.replace(/\s+/g, ' '), pre: preAt > 0 }));
      assert(u.pid === 'bauch-rumpf' && u.h === 2 && u.pre && /Sicherung/.test(u.nav), 'nach dem Import: ' + JSON.stringify(u));
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      assert(canon(JSON.parse(await snap(p))) === canon(sA), 'Stand nach Neustart gleich dem Export');
      const pre = await p.evaluate(() => kvGet('preimport'));
      assert(pre && canon({ active: pre.active, progress: pre.progress, history: pre.history, custom: pre.custom }) === canon((({ active, progress, history, custom }) => ({ active, progress, history, custom }))(JSON.parse(sB))), 'Sicherung enthält den Stand von vorher');
      // Wiederherstellen: Stand B zurück, Sicherung weg
      await p.evaluate(() => go('set')); await p.evaluate(() => [...document.querySelectorAll('#m button')].find((x) => /Wiederherstellen/.test(x.textContent)).click());
      await sheetWait(p, /Stand wiederherstellen\?/); await sheetBtn(p, /^Wiederherstellen$/); await sheetWait(p, /Wiederhergestellt/);
      assert((await snap(p)) === sB && !(await p.evaluate(() => kvGet('preimport'))), 'Stand B zurück, Sicherung gelöscht');
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      assert((await snap(p)) === sB, 'Stand B nach Neustart');
      t = await p.evaluate(() => { go('set'); return document.getElementById('m').innerText; });
      assert(!/Sicherung/.test(t), 'keine Wiederherstellen-Zeile mehr');
      // Unterbrochenes Training wird beim Import verworfen
      await p.evaluate(async () => { await startWorkout(curDay()); });
      assert(await p.evaluate(() => !!S), 'Training läuft');
      await p.evaluate(() => { closeSh(); document.getElementById('tr').classList.add('hide'); go('set'); });
      await choose(fileA); await sheetWait(p, /Daten importieren\?/);
      assert(/Das unterbrochene Training wird verworfen/.test(await sheetText(p)), 'Hinweis auf das unterbrochene Training');
      await sheetBtn(p, /Jetzt importieren/); await sheetWait(p, /Importiert/);
      u = await p.evaluate(async () => ({ s: S, k: await kvGet('session') }));
      assert(u.s === null && u.k === undefined, 'Training verworfen: ' + JSON.stringify(u));
      // Prüfen und Reparieren (reine Funktion)
      const chk = await p.evaluate(() => {
        const base = { app: 'Fit30', format: 4, active: 'fit30', progress: {}, history: [] }, out = {};
        for (const [k, v] of Object.entries({ nix: null, zahl: 5, fremd: { app: 'x' }, neuer: { ...base, format: 9 }, alt: { ...base, format: 2 }, ohneVerlauf: { app: 'Fit30', format: 4, progress: {} }, ohneFortschritt: { app: 'Fit30', format: 4, history: [] } })) { const r = parseImport(v); out[k] = r.ok ? 'ok' : r.error; }
        const seg = [{ ex: 'Plank', done: true }], good = (id, extra) => ({ programId: 'fit30', status: 'done', day: 1, date: new Date().toISOString(), total: 600, segments: seg, count: 13, rounds: 1, id, ...extra });
        const r = parseImport({ ...base, active: 'gibt-es-nicht', format: 3,
          progress: { fit30: { level: 'X', stage: -5, ptr: 99, rc: 'a', ex: { plank: { s: 99, w: 'viel' } } }, nope: { stage: 3 }, 'bauch-rumpf': 5, 'u-test': { stage: 2 } },
          history: [good(1), good(1), good(7), good(undefined, { status: 'kaputt' }), good(undefined, { day: 0 }), good(undefined, { date: 'gestern' }), good(undefined, { segments: 'x' }), good(undefined, { programId: 5 }), 5, null] });
        out.rep = r.ok ? { active: r.data.active, lv: r.data.progress.fit30.level, stage: r.data.progress.fit30.stage, ptr: r.data.progress.fit30.ptr, rc: r.data.progress.fit30.rc, keys: Object.keys(r.data.progress).sort().join(), n: r.data.history.length, ids: r.data.history.map((h) => h.id).join(), skipP: r.info.skipP, skipH: r.info.skipH, cu: r.data.custom } : r.error;
        const c = parseImport({ ...base, custom: { exercises: [{ id: 'u-a', name: 'A' }, { id: 'x' }, 7], programs: 'nope', sessions: [{ id: 'u-s' }], archived: [null] } });
        out.cu = c.ok ? JSON.stringify(c.data.custom) : c.error;
        return out;
      });
      assert(chk.nix === 'Das ist keine Fit30-Exportdatei.' && chk.zahl === chk.nix && chk.fremd === chk.nix, 'fremde Dateien: ' + JSON.stringify(chk));
      assert(/neueren Version/.test(chk.neuer) && /Format 9/.test(chk.neuer) && /nicht unterstützt/.test(chk.alt) && /unvollständig/.test(chk.ohneVerlauf) && /unvollständig/.test(chk.ohneFortschritt), 'Formate: ' + JSON.stringify(chk));
      assert(chk.rep.active === 'fit30' && chk.rep.lv === 'F' && chk.rep.stage === 0 && chk.rep.ptr === 0 && chk.rep.rc === 0 && chk.rep.keys === 'fit30,u-test', 'Fortschritt repariert, unbekannte Programme übersprungen: ' + JSON.stringify(chk.rep));
      assert(chk.rep.n === 3 && chk.rep.ids === '1,,7' && chk.rep.skipP === 2 && chk.rep.skipH === 7 && canon(chk.rep.cu) === canon({ v: 1, exercises: [], sessions: [], programs: [], archived: [] }), 'Verlauf geprüft, doppelte Nummer entfernt, Format 3 ohne eigene Inhalte: ' + JSON.stringify(chk.rep));
      assert(canon(JSON.parse(chk.cu)) === canon({ v: 1, exercises: [{ id: 'u-a', name: 'A' }], sessions: [{ id: 'u-s' }], programs: [], archived: [] }), 'eigene Inhalte nur mit u--IDs: ' + chk.cu);
      // Alles oder nichts: ein nicht speicherbarer Eintrag lässt alles beim Alten, auch die Sicherung
      const before = await snap(p), preBefore = await p.evaluate(async () => JSON.stringify(await kvGet('preimport')));
      assert(JSON.parse(preBefore) && JSON.parse(preBefore).at !== 1, 'Sicherung vom letzten Import vorhanden');
      const fail = await p.evaluate(async () => { try { await replaceAll({ active: 'fit30', progress: {}, custom: normCustom(null), history: [{ programId: 'fit30', status: 'done', day: 1, date: new Date().toISOString(), segments: [], bad: () => 1 }] }, { at: 1, active: PR.id, progress, history: hist, custom }); return 'kein Fehler'; } catch (e) { return 'Fehler'; } });
      assert(fail === 'Fehler' && (await snap(p)) === before && (await p.evaluate(async () => JSON.stringify(await kvGet('preimport')))) === preBefore && (await p.evaluate(async () => (await hAll()).length)) === 2, 'Abbruch lässt alles unverändert (auch die Sicherung): ' + fail);
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      assert((await snap(p)) === before, 'nach Neustart unverändert');
      // Eigene Inhalte (Container) überstehen Export, Import und Neustart
      await p.evaluate(async () => { const e = exportData(); e.custom.exercises.push({ id: 'u-test', name: 'Testübung' }); const r = parseImport(e); await replaceAll(r.data, null); });
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      const cu = await p.evaluate(() => ({ c: custom.exercises.map((x) => x.id).join(), e: exportData().custom.exercises.length }));
      assert(cu.c === 'u-test' && cu.e === 1, 'eigene Inhalte nach Neustart: ' + JSON.stringify(cu));
      assert(a.problems.length === 0 && b.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.concat(b.problems).join(' | '));
      return 'Format 4, Vorschau, Import alles oder nichts, Sicherung und Wiederherstellen, Reparatur';
    } finally { await a.ctx.close(); await b.ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });

  await test('B44', 'Eigene Übungen: anlegen mit Prüfung, bearbeiten, löschen (archiviert), im Training Beschreibung statt Animation, Export und Import; strenge IDs', async () => {
    const a = await freshApp(), b = await freshApp();
    try {
      const p = a.page;
      const clickIn = (pg, sel, re) => pg.evaluate((s, r) => { const x = [...document.querySelectorAll(s + ' button')].find((e) => new RegExp(r).test(e.textContent)); if (!x) return false; x.click(); return true; }, sel, re.source);
      const shText = (pg) => pg.evaluate(() => document.getElementById('sh').innerText.replace(/\s+/g, ' '));
      const waitSh = (pg, re) => pg.waitForFunction((s) => !document.getElementById('sheet').classList.contains('hide') && new RegExp(s).test(document.getElementById('sh').innerText), { timeout: 8000 }, re.source);
      const setVal = (pg, sel, v) => pg.evaluate((s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, sel, v);
      const save = async () => { await clickIn(p, '#sh', /^Speichern$/); await sleep(250); return p.evaluate(() => document.getElementById('xe') ? document.getElementById('xe').textContent : ''); };
      // Mehr: Eintrag ohne eigene Übungen
      let t = await p.evaluate(() => { go('set'); return document.getElementById('m').innerText.replace(/\s+/g, ' '); });
      assert(/Eigene Inhalte Eigene Übungen Noch keine Verwalten/.test(t), 'Mehr ohne eigene Übungen: ' + t.slice(0, 300));
      await clickIn(p, '#m', /Verwalten/); await waitSh(p, /Noch keine eigene Übung angelegt/);
      assert(/keine Animation/.test(await shText(p)), 'Hinweis auf fehlende Animation');
      await clickIn(p, '#sh', /Neue Übung/); await waitSh(p, /Kurzbeschreibung/);
      assert(/0 \/ 220 · mindestens 40/.test(await shText(p)), 'Zähler: ' + await shText(p));
      // Prüfungen
      let e = await save(); assert(/mindestens 2 Zeichen/.test(e), 'leerer Name: ' + e);
      await setVal(p, '#xn', 'kniebeuge'); e = await save(); assert(/gibt es schon/.test(e), 'Name doppelt (Groß-/Kleinschreibung egal): ' + e);
      await setVal(p, '#xn', 'Seitstütz links'); e = await save(); assert(/gibt es schon/.test(e), 'Name wie ein Seitenname: ' + e);
      await p.click('#xs'); await setVal(p, '#xn', 'kniebeuge'); e = await save(); assert(/gibt es schon/.test(e), 'Grundname zählt auch bei zwei Seiten: ' + e);
      await setVal(p, '#xn', 'Seitstütz'); e = await save(); assert(/gibt es schon/.test(e), 'Grundname wie eine eingebaute Übung mit Seiten: ' + e);
      await p.click('#xs');
      await setVal(p, '#xn', ''); await p.click('#xn'); await p.type('#xn', 'Liegestütz am Stuhl');
      await setVal(p, '#xt', 'zu kurz'); assert(/7 \/ 220 · mindestens 40/.test(await p.evaluate(() => document.getElementById('xk').textContent)), 'Zähler zählt mit');
      e = await save(); assert(/zu kurz: mindestens 40/.test(e), 'Beschreibung zu kurz: ' + e);
      await p.click('#xt'); await setVal(p, '#xt', '');
      const TIP = 'Hände an die Sitzkante eines festen Stuhls, Körper gerade. Die Brust zur Kante senken, die Ellbogen schräg nach hinten, dann wieder hochdrücken.';
      await p.type('#xt', TIP);
      await setVal(p, '#xh', 'ab'); e = await save(); assert(/mindestens 3 Zeichen/.test(e), 'Variante zu kurz: ' + e);
      assert(await p.evaluate(() => custom.exercises.length) === 0, 'bei Fehlern wird nichts gespeichert');
      await setVal(p, '#xh', '  mit   erhöhten Füßen '); e = await save(); assert(e === '', 'gültig gespeichert: ' + e);
      await waitSh(p, /Eigene Übungen/);
      t = await shText(p); assert(/Liegestütz am Stuhl bis 45 s · schwerer: mit erhöhten Füßen/.test(t) && /Bearbeiten/.test(t), 'Liste: ' + t);
      const id = await p.evaluate(() => custom.exercises[0].id);
      assert(/^u-[a-z0-9]+$/.test(id), 'ID mit Präfix u-: ' + id);
      let x = await p.evaluate((id) => { const e = EXI[id]; return { name: e.name, variants: e.variants, cap: e.cap, own: e.own, pose: e.pose, sides: e.sides, tip: e.tip, type: e.type, inList: OWN.length, inBuiltIn: EXERCISES.some((y) => y.id === id) }; }, id);
      assert(x.name === 'Liegestütz am Stuhl' && x.variants.join('|') === 'Liegestütz am Stuhl|Liegestütz am Stuhl, mit erhöhten Füßen' && x.cap === 45 && x.own === true && x.pose === undefined && x.sides === undefined && x.tip === TIP && x.type === 'zeit' && x.inList === 1 && !x.inBuiltIn, 'Datensatz: ' + JSON.stringify(x));
      t = await p.evaluate(() => document.getElementById('m').innerText.replace(/\s+/g, ' ')); assert(/Eigene Übungen 1 Übung Verwalten/.test(t), 'Mehr zählt mit: ' + t.slice(0, 300));
      // Neustart: bleibt erhalten
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      x = await p.evaluate((id) => ({ has: !!EXI[id], n: OWN.length, c: custom.exercises.length }), id); assert(x.has && x.n === 1 && x.c === 1, 'nach Neustart: ' + JSON.stringify(x));
      // Bearbeiten: umbenennen, zwei Seiten, 60 s; ID bleibt
      await p.evaluate(() => { go('set'); exList(); }); await waitSh(p, /Bearbeiten/);
      await clickIn(p, '#sh', /Bearbeiten/); await waitSh(p, /Übung bearbeiten/);
      assert(await p.evaluate(() => document.getElementById('xn').value) === 'Liegestütz am Stuhl' && await p.evaluate(() => document.getElementById('xt').value) === TIP, 'Formular vorbelegt');
      assert(await save() === '' , 'unverändert speichern geht (kein Namenskonflikt mit sich selbst)');
      await p.evaluate((id) => exForm(id), id); await waitSh(p, /Übung bearbeiten/);
      await setVal(p, '#xn', 'Stuhl-Liegestütz'); await p.click('#xs'); await p.click('#xc60');
      assert(await save() === '', 'Bearbeiten gespeichert');
      x = await p.evaluate((id) => ({ e: EXI[id], n: custom.exercises.length, id: custom.exercises[0].id, at: typeof custom.exercises[0].at }), id);
      assert(x.n === 1 && x.id === id && x.at === 'number' && x.e.name === 'Stuhl-Liegestütz' && x.e.cap === 60 && x.e.sides.map((s) => s.name).join() === 'Stuhl-Liegestütz links,Stuhl-Liegestütz rechts' && x.e.variants[1] === 'Stuhl-Liegestütz, mit erhöhten Füßen', 'nach dem Bearbeiten: ' + JSON.stringify(x));
      // Training: Beschreibung statt Animation; Startseite: Ersatzsymbol
      const run = await p.evaluate(async (id) => {
        custom.exercises.push({ id: 'u-lang', name: 'Sehr lange Übung mit 32 Zeichen!!', tip: 'Wort '.repeat(44).trim(), cap: 45 }); syncCustom();
        const ses = { id: 'u-ts', name: 'T', items: [{ ex: id, pause: 5 }, { ex: 'squats', pause: 5 }, { ex: 'u-lang', pause: 5 }] };
        SESSIONS.push(ses); SEI[ses.id] = ses;
        const pr = { ...PRI.fit30, id: 'u-tp', name: 'Testprogramm', days: [{ session: 'u-ts' }, { session: 'u-ts' }], groups: [[id], ['squats'], ['u-lang']] };
        PROGRAMS.push(pr); PRI[pr.id] = pr; progress[pr.id] = newState(pr, 'A'); useProgram(pr.id); go('home'); render();
        const tiles = [...document.querySelectorAll('.tiles .xt')].map((e) => !!e.querySelector('svg') && /M6\.5 6\.5/.test(e.innerHTML) ? 'hantel' : e.querySelector('svg') ? 'figur' : e.textContent);
        await startWorkout(1);
        const rows = [], H = (el) => document.getElementById(el).classList.contains('hide');
        for (;;) { draw(); const g = S.segs[S.si], nx = nextW(S.segs, S.si), ex = (g.t === 'w' ? g : nx).ex;
          rows.push({ t: g.t, n: g.n, ex, hasPose: !!EXI[ex].pose, animHidden: H('anim'), txtHidden: H('animTxt'), txt: document.getElementById('animTxt').innerText.replace(/\s+/g, ' '), tp: document.getElementById('tp').textContent, aniNull: aniP === null });
          if (S.si >= S.segs.length - 1) break; S.remain = 0; advance(true); }
        S = null; clearInterval(timer); $('tr').classList.add('hide'); await kvDel('session');
        return { tiles, rows };
      }, id);
      assert(run.tiles.slice(0, 3).join() === 'hantel,hantel,figur', 'Startseite: Kacheln ' + JSON.stringify(run.tiles));
      assert(run.rows.length === 7 && run.rows.some((r) => r.ex === 'squats') && run.rows.every((r) => r.hasPose ? !r.animHidden && r.txtHidden && !r.aniNull && r.tp.length > 30 : r.animHidden && !r.txtHidden && r.aniNull && r.tp === '' && r.txt.length > 20), 'Anzeige je Abschnitt: ' + JSON.stringify(run.rows.slice(0, 4)));
      assert(run.rows[0].n === 'Stuhl-Liegestütz links' && run.rows[0].txt.includes(TIP) && run.rows[1].t === 'r', 'erster Abschnitt zeigt die eigene Beschreibung: ' + JSON.stringify(run.rows[0]));
      // Pause vor einer eigenen Übung zeigt ihre Beschreibung, Pause vor einer eingebauten die Figur
      const rest = run.rows.filter((r) => r.t === 'r'); assert(rest.some((r) => !r.hasPose) && rest.some((r) => r.hasPose), 'Pausen folgen der nächsten Übung');
      // Layout im Training mit langem Namen und langer Beschreibung (kleines und großes Handy)
      for (const [w, h] of [[375, 667], [390, 844]]) {
        await p.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
        const L = await p.evaluate(async () => { useProgram('u-tp'); await startWorkout(1); while (S && S.segs[S.si].ex !== 'u-lang') { S.remain = 0; advance(true); } draw();
          const r = (id) => document.getElementById(id).getBoundingClientRect(), c = document.querySelector('.ctl').getBoundingClientRect(), at = r('animTxt'), rw = r('rw');
          const res = { h: innerHeight, w: innerWidth, ctlBottom: c.bottom, txtH: at.height, txtBottom: at.bottom, ringTop: rw.top, overflowX: document.documentElement.scrollWidth > innerWidth, nm: document.getElementById('nm').innerText, scroll: document.getElementById('animTxt').scrollHeight > document.getElementById('animTxt').clientHeight, topClipped: document.querySelector('#animTxt .atx').getBoundingClientRect().top < at.top - 1 };
          S = null; clearInterval(timer); $('tr').classList.add('hide'); await kvDel('session'); return res; });
        assert(L.ctlBottom <= L.h && L.txtH >= 80 && L.txtBottom <= L.ringTop + 1 && !L.overflowX && !L.topClipped, `Layout ${w}×${h}: ` + JSON.stringify(L));
      }
      // Export und Import in ein zweites Gerät
      await p.evaluate(() => { custom.exercises = custom.exercises.filter((x) => x.id !== 'u-lang'); syncCustom(); useProgram('fit30'); });
      const exp = await p.evaluate(() => JSON.stringify(exportData()));
      const imp = await b.page.evaluate(async (s) => { const r = parseImport(JSON.parse(s)); if (!r.ok) return r.error; await replaceAll(r.data, null); return { n: OWN.length, name: EXI[OWN[0].id].name, ids: OWN.map((o) => o.id).join() }; }, exp);
      assert(imp.n === 1 && imp.name === 'Stuhl-Liegestütz' && imp.ids === id, 'Import bringt eigene Übung mit: ' + JSON.stringify(imp));
      await b.page.reload({ waitUntil: 'load' }); await waitApp(b.page);
      assert(await b.page.evaluate((id) => !!EXI[id] && OWN.length === 1, id), 'zweites Gerät nach Neustart');
      // Gefährliche IDs aus einer Importdatei fallen heraus (sie stünden in Inline-Handlern)
      const evil = await b.page.evaluate(() => { const e = exportData(); e.custom.exercises.push({ id: "u-x');alert(1)//", name: 'Böse', tip: 'x'.repeat(50) }, { id: 'u-', name: 'Leer' }, { id: 'u-' + 'a'.repeat(41), name: 'Lang' }); const r = parseImport(e); return r.ok ? r.data.custom.exercises.map((x) => x.id) : r.error; });
      assert(evil.length === 1 && evil[0] === id, 'strenge IDs: ' + JSON.stringify(evil));
      // Löschen: archiviert, bleibt auflösbar, nicht mehr in der Liste
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      await p.evaluate(() => { go('set'); exList(); }); await waitSh(p, /Bearbeiten/);
      await clickIn(p, '#sh', /Löschen/); await waitSh(p, /Noch keine eigene Übung angelegt/);
      x = await p.evaluate((id) => ({ own: OWN.length, ex: custom.exercises.length, ar: custom.archived.map((c) => c.id).join(), res: !!EXI[id] && EXI[id].name, m: document.getElementById('m').innerText.replace(/\s+/g, ' ') }), id);
      assert(x.own === 0 && x.ex === 0 && x.ar === id && x.res === 'Stuhl-Liegestütz' && /Eigene Übungen Noch keine/.test(x.m), 'nach dem Löschen: ' + JSON.stringify(x));
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      x = await p.evaluate((id) => ({ own: OWN.length, res: !!EXI[id], ex: JSON.parse(JSON.stringify(exportData().custom)).archived.length }), id);
      assert(x.own === 0 && x.res && x.ex === 1, 'archiviert nach Neustart und im Export: ' + JSON.stringify(x));
      assert(a.problems.length === 0 && b.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.concat(b.problems).join(' | '));
      return 'anlegen, prüfen, bearbeiten, archivieren, Ersatzanzeige im Training und auf der Startseite, Export/Import';
    } finally { await a.ctx.close(); await b.ctx.close(); }
  });

  await test('B45', 'Eigene Trainings: anlegen mit Prüfung, Auswahl und Reihenfolge, Programmkarte, Start und Training, Leiter, Rhythmus, bearbeiten, löschen, verwendete Übungen gesperrt, Export und Import', async () => {
    const a = await freshApp(), b = await freshApp();
    try {
      const p = a.page;
      const clickIn = (pg, sel, re) => pg.evaluate((s, r) => { const x = [...document.querySelectorAll(s + ' button')].find((e) => new RegExp(r).test(e.textContent) && !e.disabled); if (!x) return false; x.click(); return true; }, sel, re.source);
      const shText = (pg) => pg.evaluate(() => document.getElementById('sh').innerText.replace(/\s+/g, ' '));
      const waitSh = (pg, re) => pg.waitForFunction((s) => !document.getElementById('sheet').classList.contains('hide') && new RegExp(s).test(document.getElementById('sh').innerText), { timeout: 8000 }, re.source);
      const setVal = (pg, sel, v) => pg.evaluate((s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, sel, v);
      const save = async () => { await clickIn(p, '#sh', /^Speichern$/); await sleep(250); return p.evaluate(() => ['tne', 'te'].map((i) => document.getElementById(i) ? document.getElementById(i).textContent : '').join('')); };
      const rowNames = () => p.evaluate(() => [...document.querySelectorAll('#sh .trr span')].map((e) => e.textContent.replace(/^\d+/, '')));
      // zwei eigene Übungen als Baustein
      await p.evaluate(() => { custom.exercises.push({ id: 'u-eins', name: 'Eigene Eins', tip: 'Eine eigene Übung, die ohne Bild gut zu verstehen ist: Ausgangsstellung, Bewegung, Atmung.', cap: 45, harder: 'mit Gewicht' }, { id: 'u-zwei', name: 'Eigene Zwei', tip: 'Eine zweite eigene Übung, die ohne Bild gut zu verstehen ist: Ausgangsstellung, Bewegung, Atmung.', cap: 60, two: true }); syncCustom(); });
      // Mehr: Eintrag ohne Trainings, Liste leer
      let t = await p.evaluate(() => { go('set'); return document.getElementById('m').innerText.replace(/\s+/g, ' '); });
      assert(/Eigene Trainings Noch keine Verwalten/.test(t), 'Mehr ohne eigene Trainings: ' + t.slice(0, 400));
      await p.evaluate(() => trList()); await waitSh(p, /Noch kein eigenes Training angelegt/);
      await clickIn(p, '#sh', /Neues Training/); await waitSh(p, /Pause zwischen den Übungen/);
      assert(/Noch keine Übung gewählt/.test(await shText(p)) && /15 Einheiten in 30 Tagen/.test(await shText(p)) && /13 Einheiten in 30 Tagen/.test(await shText(p)) && /22 Einheiten in 30 Tagen/.test(await shText(p)), 'Formular: ' + (await shText(p)).slice(0, 400));
      // Prüfungen
      let e = await save(); assert(/mindestens 2 Zeichen/.test(e), 'leerer Name: ' + e);
      await setVal(p, '#tn', 'fit30'); e = await save(); assert(/gibt es schon/.test(e), 'Name wie ein eingebautes Programm (Groß-/Kleinschreibung egal): ' + e);
      await setVal(p, '#tn', 'Mein  Training '); e = await save(); assert(/mindestens 3 Übungen/.test(e), 'zu wenige Übungen: ' + e);
      assert(await p.evaluate(() => custom.programs.length) === 0, 'bei Fehlern wird nichts gespeichert');
      // Auswahl: Suche, Zähler, eigene zuerst
      await clickIn(p, '#sh', /Übungen wählen/); await waitSh(p, /Höchstens 20 Übungen/);
      let pk = await p.evaluate(() => ({ rows: document.querySelectorAll('#tl .tpick').length, first: document.querySelector('#tl .tpick').innerText.replace(/\s+/g, ' '), done: document.getElementById('tdone').textContent }));
      assert(pk.rows === 41 && /^Eigene Eins eigene Übung · bis 45 s/.test(pk.first) && pk.done === 'Fertig · keine gewählt', 'Auswahl: ' + JSON.stringify(pk));
      await setVal(p, '#tq', 'stütz'); const vis = await p.evaluate(() => [...document.querySelectorAll('#tl .tpick')].filter((x) => !x.hidden).map((x) => x.querySelector('span').firstChild.textContent));
      assert(vis.length >= 3 && vis.every((n) => /stütz/i.test(n)) && vis.includes('Unterarmstütz'), 'Suche: ' + vis.join());
      await setVal(p, '#tq', '');
      for (const id of ['plank', 'u-eins', 'squats', 'dead-bug', 'u-zwei']) await p.click('#tp-' + id);
      pk = await p.evaluate(() => ({ ex: TF.ex.join(), done: document.getElementById('tdone').textContent, on: document.querySelectorAll('#tl .tpick.on').length, pressed: document.getElementById('tp-plank').getAttribute('aria-pressed') }));
      assert(pk.ex === 'plank,u-eins,squats,dead-bug,u-zwei' && pk.done === 'Fertig · 5 gewählt' && pk.on === 5 && pk.pressed === 'true', 'Wahl: ' + JSON.stringify(pk));
      await p.click('#tp-squats'); assert(await p.evaluate(() => TF.ex.join()) === 'plank,u-eins,dead-bug,u-zwei' && await p.evaluate(() => document.getElementById('tdone').textContent) === 'Fertig · 4 gewählt', 'Abwählen');
      // höchstens 20
      const mx = await p.evaluate(() => { const ids = trAll().map((x) => x.id); TF.ex = ids.slice(0, 20); document.getElementById('tp-' + ids[25]).click(); return { n: TF.ex.length, m: document.getElementById('tm').textContent }; });
      assert(mx.n === 20 && /Höchstens 20/.test(mx.m), 'Obergrenze 20: ' + JSON.stringify(mx));
      await p.evaluate(() => { TF.ex = ['plank', 'u-eins', 'dead-bug', 'u-zwei']; });
      await clickIn(p, '#sh', /^Fertig/); await waitSh(p, /Pause zwischen den Übungen/);
      assert(await p.evaluate(() => document.getElementById('tn').value) === 'Mein  Training ', 'Name bleibt beim Wechsel erhalten');
      // Reihenfolge ändern: Eigene Eins nach oben, Toter Käfer nach unten, Eigene Zwei entfernen und wieder aufnehmen
      let names = await rowNames(); assert(names.join() === 'Unterarmstütz,Eigene Eins,Toter Käfer,Eigene Zwei', 'Reihenfolge: ' + names.join());
      await p.evaluate(() => document.querySelectorAll('#sh .trr')[1].querySelector('button[aria-label="Nach oben"]').click());
      await p.evaluate(() => document.querySelectorAll('#sh .trr')[2].querySelector('button[aria-label="Nach unten"]').click());
      names = await rowNames(); assert(names.join() === 'Eigene Eins,Unterarmstütz,Eigene Zwei,Toter Käfer', 'nach ▲ und ▼: ' + names.join());
      const dis = await p.evaluate(() => ({ first: document.querySelectorAll('#sh .trr')[0].querySelector('button[aria-label="Nach oben"]').disabled, last: document.querySelectorAll('#sh .trr')[3].querySelector('button[aria-label="Nach unten"]').disabled }));
      assert(dis.first && dis.last, 'erste Zeile ohne ▲, letzte ohne ▼');
      await p.evaluate(() => document.querySelectorAll('#sh .trr')[2].querySelector('button[aria-label="Entfernen"]').click());
      names = await rowNames(); assert(names.join() === 'Eigene Eins,Unterarmstütz,Toter Käfer', 'nach ✕: ' + names.join());
      e = await save(); assert(e === '', 'drei Übungen reichen: ' + e);
      await waitSh(p, /Eigene Trainings/); await p.evaluate(() => trForm(custom.programs[0].id)); await waitSh(p, /Training bearbeiten/);
      await clickIn(p, '#sh', /Übungen wählen/); await waitSh(p, /Höchstens/); await p.click('#tp-u-zwei'); await clickIn(p, '#sh', /^Fertig/); await waitSh(p, /Pause zwischen/);
      // Pause, Rhythmus, Farbe, Symbol
      await clickIn(p, '#sh', /^10 s$/); await clickIn(p, '#sh', /Dreimal pro Woche/); await p.click('#sh .tpk button[aria-label="Violett"]'); await p.click('#sh .tpk button[aria-label="Beine"]');
      const fm = await p.evaluate(() => ({ tf: JSON.stringify({ ...TF, name: TF.name }), sum: [...document.querySelectorAll('#sh p.mut')].map((x) => x.textContent).find((x) => /Min im Anfänger/.test(x)) }));
      // Dauer: 3 eingebaute/eigene mit einem Abschnitt + Eigene Zwei mit zwei Seiten = 5 Abschnitte à 30 s, 4 Pausen à 10 s
      assert(/"pause":10/.test(fm.tf) && /"rhythm":"3"/.test(fm.tf) && /"hue":4/.test(fm.tf) && /"icon":"legs"/.test(fm.tf) && /4 Übungen · 3:10 Min im Anfänger-Level/.test(fm.sum), 'Formularzustand: ' + JSON.stringify(fm));
      assert(await save() === '', 'speichern');
      await waitSh(p, /Eigene Trainings/);
      t = await shText(p); assert(/Mein Training 4 Übungen · 3:10 Min · Dreimal pro Woche Bearbeiten Löschen/.test(t), 'Liste: ' + t);
      const raw = await p.evaluate(() => JSON.parse(JSON.stringify(custom.programs)));
      assert(raw.length === 1 && /^u-[a-z0-9]+$/.test(raw[0].id) && raw[0].name === 'Mein Training' && raw[0].ex.join() === 'u-eins,plank,dead-bug,u-zwei' && raw[0].pause === 10 && raw[0].rhythm === '3' && raw[0].hue === 4 && raw[0].icon === 'legs' && typeof raw[0].at === 'number', 'Rohdaten: ' + JSON.stringify(raw));
      const id = raw[0].id;
      // Neustart: bleibt erhalten; Karte auf der Startseite
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      let h = await p.evaluate((id) => { go('home'); const c = [...document.querySelectorAll('.pov .pc')]; const k = c[c.length - 1]; return { n: c.length, name: k.querySelector('em').textContent, sub: k.querySelector('span').textContent, c: k.style.getPropertyValue('--c'), svg: !!k.querySelector('svg'), inPRI: !!PRI[id], ses: !!SEI[id] }; }, id);
      assert(h.n === 7 && h.name === 'Mein Training' && h.sub === 'Neu · Level wählen' && h.c === 'var(--ph4)' && h.svg && h.inPRI && h.ses, 'Karte nach Neustart: ' + JSON.stringify(h));
      assert(await p.evaluate(() => PROGRAMS.length) === 6, 'eingebaute Programme bleiben unverändert (6)');
      // Karte antippen → Level wählen (Dauer je Level)
      await p.evaluate((id) => document.querySelector('.pov .pc:last-child').click(), id); await waitSh(p, /Mit welchem Level starten/);
      t = await shText(p);
      // A: 4 Übungen, Eigene Zwei hat zwei Seiten → 5 Abschnitte: 5·30 + 4·10 = 190 = 3:10, 1 Runde; F: 5·40 + 40 = 240 = 4:00, 1 Runde; P: 2·(5·30+40) + 60 = 440 = 7:20, 2 Runden
      assert(/Mein Training/.test(t) && /Eigenes Training: 4 Übungen, dreimal pro Woche\./.test(t) && /Anfänger 3:10 Min · 1 Runde/.test(t) && /Fortgeschritten 4:00 Min · 1 Runde/.test(t) && /Profi 7:20 Min · 2 Runden/.test(t), 'Levelwahl: ' + t);
      await clickIn(p, '#sh', /^Anfänger/); await sleep(300);
      h = await p.evaluate((id) => ({ act: PR.id, own: PR.own, dh: document.documentElement.dataset.h, ac: getComputedStyle(document.documentElement).getPropertyValue('--ac').trim(), ph4: getComputedStyle(document.documentElement).getPropertyValue('--ph4').trim(), text: document.getElementById('m').innerText.replace(/\s+/g, ' '), nd: ND, nt: NT, rest: [2, 4, 6, 7, 9, 30].map(isRest).join(), train: [1, 3, 5, 8, 29].map((d) => !isRest(d)).join() }), id);
      assert(h.act === id && h.own && h.dh === '4' && h.ac === h.ph4 && h.nd === 30 && h.nt === 13 && h.rest === 'true,true,true,true,true,true' && h.train === 'true,true,true,true,true', 'aktiv: ' + JSON.stringify({ ...h, text: '' }));
      assert(/Tag 1 von 30/.test(h.text) && /3:10 Min/.test(h.text) && /5 Übungen/.test(h.text) && /1 Runde/.test(h.text) && /Mein Training/.test(h.text), 'Startseite: ' + h.text.slice(0, 300));
      assert(await p.evaluate(() => hist.length) === 0, 'noch kein Verlauf');
      // Training: Reihenfolge, Pausen von 10 s, Gruppen
      const run = await p.evaluate(async () => {
        await startWorkout(1); const rows = [];
        for (;;) { const g = S.segs[S.si]; rows.push((g.t === 'w' ? g.n : 'Pause') + ':' + g.d); if (S.si >= S.segs.length - 1) break; S.remain = 0; advance(true); }
        S = null; clearInterval(timer); $('tr').classList.add('hide'); await kvDel('session'); return rows;
      });
      assert(run.join('|') === 'Eigene Eins:30|Pause:10|Unterarmstütz:30|Pause:10|Toter Käfer:30|Pause:10|Eigene Zwei links:30|Pause:10|Eigene Zwei rechts:30', 'Abschnitte: ' + run.join('|'));
      // einmal wirklich trainieren (Zu leicht + Sauber steigert): Verlauf mit programId/sessionId, Gruppe 1 steigt
      await trainAll(p); await feedback(p, [0, 0, 0]);
      const af = await p.evaluate((id) => { const x = hist[hist.length - 1]; return { pid: x.programId, sid: x.sessionId, st: x.status, cnt: x.count, stage: st.stage, w: Object.fromEntries(Object.entries(st.ex).map(([k, v]) => [k, v.w])), day: x.day, ex: x.segments.filter((s) => s.exerciseId).map((s) => s.exerciseId).join() }; }, id);
      assert(af.pid === id && af.sid === id && af.st === 'done' && af.cnt === 5 && af.day === 1 && af.stage === 1 && af.w['u-eins'] === 35 && af.w.plank === 35 && af.w['dead-bug'] === 30 && af.w['u-zwei'] === 30, 'nach dem Training: ' + JSON.stringify(af));
      // Fortschritt überlebt den Neustart; Karte zeigt ihn
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      h = await p.evaluate((id) => { const k = document.querySelector('.pov .pc.on'); return { act: PR.id, stage: st.stage, sub: k.querySelector('span').textContent, em: k.querySelector('em').textContent }; }, id);
      assert(h.act === id && h.stage === 1 && /^1 von 13 · Stufe 1$/.test(h.sub) && h.em === 'Mein Training', 'nach Neustart: ' + JSON.stringify(h));
      // Rhythmus gesperrt, weil schon trainiert wurde; Name, Übungen, Pause bleiben änderbar
      await p.evaluate((id) => { go('set'); trForm(id); }, id); await waitSh(p, /Training bearbeiten/);
      const lk = await p.evaluate(() => ({ dis: [...document.querySelectorAll('#sh .topt')].map((x) => x.disabled).join(), txt: document.getElementById('sh').innerText.replace(/\s+/g, ' '), v: document.getElementById('tn').value, ex: TF.ex.join() }));
      assert(lk.dis === 'true,false,true' && /Der Rhythmus lässt sich nicht mehr ändern/.test(lk.txt) && lk.v === 'Mein Training' && lk.ex === 'u-eins,plank,dead-bug,u-zwei', 'Sperre: ' + JSON.stringify(lk));
      await p.evaluate(() => trSet('rhythm', '2')); assert(await p.evaluate(() => TF.rhythm) === '3', 'gesperrter Rhythmus ändert sich nicht');
      // Bearbeiten: Namen mit anderem Training prüfen, dann umbenennen, Toter Käfer raus, Kniebeuge rein, Pause 20
      await p.evaluate(() => { custom.programs.push({ id: 'u-zweites', name: 'Anderes Training', ex: ['squats', 'plank', 'u-eins'], pause: 20, rhythm: '2', hue: 2, icon: 'core', at: 1 }); syncCustom(); render(); });
      await setVal(p, '#tn', 'anderes training'); e = await save(); assert(/gibt es schon/.test(e), 'Name wie ein anderes eigenes Training: ' + e);
      await setVal(p, '#tn', 'Mein Training 2'); await p.evaluate(() => { TF.ex = TF.ex.filter((x) => x !== 'dead-bug').concat(['squats']); trRender(); }); await clickIn(p, '#sh', /^20 s$/);
      assert(await save() === '', 'Bearbeiten gespeichert');
      const ed = await p.evaluate((id) => ({ n: custom.programs.length, same: PRI[id] === PR, name: PR.name, ex: SEI[id].items.map((i) => i.ex).join(), pause: SEI[id].items[0].pause, stage: st.stage, w: Object.fromEntries(Object.entries(st.ex).map(([k, v]) => [k, v.w])), at: typeof custom.programs.find((c) => c.id === id).at, keys: Object.keys(st.ex).sort().join() }), id);
      assert(ed.n === 2 && ed.same && ed.name === 'Mein Training 2' && ed.ex === 'u-eins,plank,u-zwei,squats' && ed.pause === 20 && ed.stage === 1 && ed.w['u-eins'] === 35 && ed.w.plank === 35 && ed.w.squats === 30 && ed.keys === 'plank,squats,u-eins,u-zwei' && ed.at === 'number', 'nach dem Bearbeiten: ' + JSON.stringify(ed));
      // verwendete eigene Übung kann nicht gelöscht werden
      const before = a.ctl.msgs.length;
      await p.evaluate(() => exDel('u-eins')); await sleep(200);
      const blocked = await p.evaluate(() => ({ still: custom.exercises.some((x) => x.id === 'u-eins'), arch: custom.archived.length }));
      assert(blocked.still && blocked.arch === 0 && a.ctl.msgs.length === before + 1 && /„Eigene Eins“ steckt noch in den Trainings „Mein Training 2“, „Anderes Training“\. Bitte die Übung erst dort entfernen\./.test(a.ctl.msgs.at(-1)), 'Sperre beim Löschen: ' + JSON.stringify(blocked) + ' / ' + a.ctl.msgs.at(-1));
      // Leiter: Länge unabhängig hergeleitet. Gleichförmige Übungen (Obergrenze 45, schwerere Variante): je Gruppe 2 Schritte bis 40 s, 1 Runde, 3 Schritte bis 45 s, 1 schwerere Variante, 3 Schritte bis 45 s.
      //   A = 9·G+1, F = 7·G+1, P = 3·G; ohne schwerere Variante: A = 5·G+1, F = 3·G+1, P = 3·G. G = Anzahl der Gruppen (je höchstens 3 Übungen).
      const lad = await p.evaluate(() => {
        const ex = []; for (let i = 0; i < 6; i++) ex.push({ id: 'u-h' + i, name: 'Hart ' + i, tip: 'x'.repeat(50), cap: 45, harder: 'schwerer' }, { id: 'u-n' + i, name: 'Nett ' + i, tip: 'x'.repeat(50), cap: 45 });
        custom.exercises = custom.exercises.concat(ex); syncCustom();
        const mk = (id, ids) => { const o = ownProg({ id, name: id, ex: ids, pause: 20, rhythm: '2' }); PRI[id] = o.pr; SEI[id] = o.se; return o.pr; };
        const climb = (pr, lv) => { PR = pr; st = progress[pr.id] = newState(pr, lv); let n = 0; for (; n < 200; n++) { const before = JSON.stringify(st); applyProg({ r: 0, t: 0 }); if (JSON.stringify(st) === before) break; } return n; };
        const out = {};
        for (const [k, ids] of Object.entries({ h3: ['u-h0', 'u-h1', 'u-h2'], h6: ['u-h0', 'u-h1', 'u-h2', 'u-h3', 'u-h4', 'u-h5'], n3: ['u-n0', 'u-n1', 'u-n2'], n4: ['u-n0', 'u-n1', 'u-n2', 'u-n3'] })) {
          const pr = mk('u-l-' + k, ids); out[k] = { G: pr.groups.length, sizes: pr.groups.map((g) => g.length).join(), A: climb(pr, 'A'), F: climb(pr, 'F'), P: climb(pr, 'P') };
        }
        return out;
      });
      const want = (G, hard) => hard ? { A: 9 * G + 1, F: 7 * G + 1, P: 3 * G } : { A: 5 * G + 1, F: 3 * G + 1, P: 3 * G };
      for (const [k, hard, G] of [['h3', 1, 1], ['h6', 1, 2], ['n3', 0, 1], ['n4', 0, 2]]) { const w = want(G, hard), l = lad[k]; assert(l.G === G && l.A === w.A && l.F === w.F && l.P === w.P, `Leiter ${k}: ${JSON.stringify(l)} statt ${JSON.stringify(w)}`); }
      assert(lad.h6.sizes === '3,3' && lad.n4.sizes === '2,2', 'Gruppen gleichmäßig: ' + lad.h6.sizes + ' / ' + lad.n4.sizes);
      // Abstieg: von der obersten Stufe bis Stufe 0, jede Stufe genau um 1 niedriger, Zustand bleibt gültig (Dauer zwischen Untergrenze und Obergrenze, Variante und Runden im Rahmen); die Dauer fällt beim Abstieg nie unter die Untergrenze
      const dn = await p.evaluate(() => { const out = {}; for (const k of ['h3', 'h6', 'n4']) { const pr = PRI['u-l-' + k]; for (const lv of ['A', 'F', 'P']) { PR = pr; st = progress[pr.id] = newState(pr, lv); let n = 0; while (n < 100) { const b = JSON.stringify(st); applyProg({ r: 0, t: 0 }); if (JSON.stringify(st) === b) break; n++; } const top = st.stage; let ok = true, m = 0; while (st.stage > 0 && m < 100) { const s0 = st.stage; applyProg({ r: 2, t: 0 }); m++; ok = ok && st.stage === s0 - 1 && st.r >= 1 && st.r <= pr.rounds && Object.entries(st.ex).every(([id, v]) => v.w >= pr.min && v.w <= EXI[id].cap && v.s >= 0 && v.s <= EXI[id].variants.length - 1) && JSON.stringify(normState(pr, st)) === JSON.stringify(st); } out[k + lv] = { top, down: m, ok }; } } return out; });
      for (const [k, v] of Object.entries(dn)) assert(v.down === v.top && v.ok, `Abstieg (${k}): ` + JSON.stringify(v));
      // Invarianten wie B18 für abgeleitete Programme, viele Größen und alle Rhythmen
      const inv = await p.evaluate(() => {
        const bad = [], chk = (c, m) => { if (!c) bad.push(m); }, ids = ['u-eins', 'u-zwei', 'u-h0', 'u-n0'].concat(EXERCISES.map((x) => x.id));
        for (const n of [1, 2, 3, 4, 5, 7, 10, 13, 20]) for (const r of RHY) {
          const sel = ids.slice(0, n), o = ownProg({ id: 'u-inv', name: 'Inv', ex: sel, pause: 10, rhythm: r.id }); PRI['u-inv'] = o.pr; SEI['u-inv'] = o.se; const pr = o.pr, tag = `n${n}/r${r.id}`;
          const used = progExIds(pr), grp = pr.groups.flat(), uniq = (x) => new Set(x).size === x.length;
          chk(pr.days.length === 30 && pr.days.filter((d) => d.session).length === r.n && pr.days.every((d) => (d.rest === true) !== !!d.session), tag + ': Tage');
          chk(uniq(grp) && grp.length === used.length && used.every((x) => grp.includes(x)) && pr.groups.every((g) => g.length >= 1 && g.length <= 3), tag + ': Gruppen');
          chk(pr.min > 0 && pr.step > 0 && pr.base >= pr.min && (pr.base - pr.min) % pr.step === 0 && pr.r2at > pr.base && (pr.r2at - pr.base) % pr.step === 0 && pr.rounds === 2 && pr.roundPause > 0, tag + ': Dauer/Runden');
          chk(['A', 'F', 'P'].every((lv) => { const L = pr.levels[lv]; return L && L.r >= 1 && L.r <= pr.rounds && L.w >= pr.min && (L.w - pr.min) % pr.step === 0 && L.s >= 0; }), tag + ': Level');
          for (const id of used) { const e = EXI[id]; chk((e.cap - pr.min) % pr.step === 0 && e.cap - 2 * pr.step >= pr.min && e.cap >= pr.r2at, tag + '/' + id + ': Obergrenze'); }
          for (const lv of ['A', 'F', 'P']) { const s = newState(pr, lv); chk(JSON.stringify(Object.keys(s.ex).sort()) === JSON.stringify(used.slice().sort()) && JSON.stringify(normState(pr, s)) === JSON.stringify(s), tag + ': Startzustand ' + lv); chk(Object.entries(s.ex).every(([id, v]) => v.s <= EXI[id].variants.length - 1), tag + ': Variante ' + lv); }
          for (const g of [null, 5, 'x', [], {}, { ex: 7 }, { level: 'Z', stage: -4, ptr: 99, ex: { plank: { s: 99, w: 'a' }, 'u-eins': { s: 9, w: 500 } } }]) { try { const s = normState(pr, g); chk(s.ptr < pr.groups.length && Object.values(s.ex).every((v, i) => v.w <= EXI[Object.keys(s.ex)[i]].cap), tag + ': normState ' + JSON.stringify(g)); } catch (e) { bad.push(tag + ': normState wirft ' + e.message); } }
        }
        delete PRI['u-inv']; delete SEI['u-inv']; return bad;
      });
      assert(inv.length === 0, 'Invarianten: ' + inv.slice(0, 5).join(' | '));
      // aufräumen: die Leiterprogramme gehören nicht in den Speicher
      await p.evaluate(() => { custom.exercises = custom.exercises.filter((x) => !/^u-[hn]\d$/.test(x.id)); Object.keys(progress).filter((k) => /^u-l-/.test(k)).forEach((k) => delete progress[k]); syncCustom(); useProgram(custom.programs[0].id); });
      // Export → zweites Gerät: Vorschau zeigt den Namen, Programm und Fortschritt kommen mit
      const id2 = await p.evaluate(() => { custom.programs = custom.programs.filter((x) => x.id !== 'u-zweites'); syncCustom(); return PR.id; });
      assert(id2 === id, 'aktives Training bleibt');
      const exp = await p.evaluate(() => JSON.stringify(exportData()));
      const imp = await b.page.evaluate(async (s) => { const r = parseImport(JSON.parse(s)); if (!r.ok) return r.error; const names = r.info.progs.map((x) => x.name).join(); await replaceAll(r.data, null); return { names, act: PR.id, n: OWNP.length, stage: st.stage, own: PR.own, name: PR.name, h: document.documentElement.dataset.h }; }, exp);
      assert(/Mein Training 2/.test(imp.names) && imp.act === id && imp.n === 1 && imp.stage === 1 && imp.own && imp.name === 'Mein Training 2' && imp.h === '4', 'Import: ' + JSON.stringify(imp));
      await b.page.reload({ waitUntil: 'load' }); await waitApp(b.page);
      const bb = await b.page.evaluate(() => ({ act: PR.id, n: document.querySelectorAll('.pov .pc').length, h: document.documentElement.dataset.h, text: document.getElementById('m').innerText.replace(/\s+/g, ' ') }));
      assert(bb.act === id && bb.n === 7 && bb.h === '4' && /Mein Training 2 1 von 13 · Stufe 1/.test(bb.text), 'zweites Gerät nach Neustart: ' + JSON.stringify(bb));
      // Gefährliche und kaputte Einträge aus einer Importdatei fallen heraus
      const evil = await b.page.evaluate(() => { const e = JSON.parse(JSON.stringify(exportData())); e.custom.programs.push({ id: "u-x');alert(1)//", name: 'Böse', ex: ['plank'] }, { id: 'u-leer', name: 'Leer', ex: ['gibt-es-nicht'] }, { id: 'u-ohne', ex: ['plank'] }); const r = parseImport(e); if (!r.ok) return r.error; const keep = r.data.custom.programs.map((x) => x.id); const probe = ['u-leer', 'u-ohne'].map((i) => ownProg(r.data.custom.programs.find((x) => x.id === i))); return { keep: keep.join(), probe: probe.map((x) => x === null).join() }; });
      assert(evil.keep === id + ',u-leer,u-ohne', 'strenge IDs: ' + JSON.stringify(evil));
      assert(evil.probe === 'true,true', 'Training ohne Übungen oder ohne Namen wird nicht abgeleitet: ' + JSON.stringify(evil));
      // Löschen: Rückfrage, Karte weg, Fortschritt weg, Verlauf bleibt, Name bleibt auflösbar; aktives Programm fällt auf Fit30 zurück
      await p.evaluate(() => { go('set'); trList(); }); await waitSh(p, /Mein Training 2/);
      const nMsg = a.ctl.msgs.length; await clickIn(p, '#sh', /Löschen/); await waitSh(p, /Noch kein eigenes Training angelegt/);
      assert(/„Mein Training 2“ löschen\? Der Fortschritt in diesem Training geht verloren, bisherige Einträge im Verlauf bleiben erhalten\./.test(a.ctl.msgs[nMsg]), 'Rückfrage: ' + a.ctl.msgs[nMsg]);
      let gone = await p.evaluate((id) => { go('home'); return ({ act: PR.id, cards: document.querySelectorAll('.pov .pc').length, prog: id in progress, hist: hist.filter((x) => x.programId === id).length, name: progName(id), gone: !!PRI[id].gone, raw: custom.programs.map((c) => c.id + (c.gone ? ':gone' : '')).join(), dh: document.documentElement.dataset.h === undefined }); }, id);
      assert(gone.act === 'fit30' && gone.cards === 6 && !gone.prog && gone.hist === 1 && gone.name === 'Mein Training 2' && gone.gone && gone.raw === id + ':gone' && gone.dh, 'nach dem Löschen: ' + JSON.stringify(gone));
      assert(await p.evaluate(async () => (await kvGet('active')) === 'fit30'), 'aktives Programm ist gespeichert');
      await p.reload({ waitUntil: 'load' }); await waitApp(p);
      gone = await p.evaluate((id) => ({ act: PR.id, cards: document.querySelectorAll('.pov .pc').length, own: OWNP.length, name: progName(id), inExport: exportData().custom.programs.length }), id);
      assert(gone.act === 'fit30' && gone.cards === 6 && gone.own === 0 && gone.name === 'Mein Training 2' && gone.inExport === 1, 'nach Neustart: ' + JSON.stringify(gone));
      await p.evaluate((id) => useProgram(id), id); assert(await p.evaluate(() => PR.id) === 'fit30', 'ein gelöschtes Training lässt sich nicht aktivieren');
      // jetzt ist „Eigene Eins“ frei: löschen geht (nur noch „Anderes Training“ war weg → keine Verwendung)
      await p.evaluate(() => exDel('u-eins')); await sleep(200);
      const del = await p.evaluate(() => ({ a: custom.archived.some((x) => x.id === 'u-eins'), still: custom.exercises.some((x) => x.id === 'u-eins') }));
      assert(del.a && !del.still, 'nicht mehr verwendet: löschbar: ' + JSON.stringify(del));
      // Layout: Formular und Auswahl auf kleinem und großem Handy
      for (const [w, hgt] of [[375, 667], [390, 844]]) {
        await p.setViewport({ width: w, height: hgt, deviceScaleFactor: 1 });
        const L = await p.evaluate(async () => {
          custom.exercises.push({ id: 'u-lang', name: 'Sehr lange Übung mit 32 Zeichen!!', tip: 'Wort '.repeat(30).trim(), cap: 45 }); syncCustom();
          trForm(); TF.name = 'Ein Trainingsname mit 32 Zeichen!!!'.slice(0, 32); TF.ex = ['u-lang', 'u-zwei', 'plank', 'squats', 'dead-bug', 'bird-dog', 'side-plank', 'wall-sit']; trRender();
          const sh = document.getElementById('sh'), small = (sel) => [...sh.querySelectorAll(sel)].filter((x) => { const r = x.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).length;
          const res = { w: innerWidth, h: innerHeight, sw: sh.scrollWidth, cw: sh.clientWidth, smallForm: small('.trr button') + small('.tpk button') + small('.topt') + small('.seg button'), docX: document.documentElement.scrollWidth > innerWidth, rows: sh.querySelectorAll('.trr').length };
          trPick(); sh.scrollTop = 0; const bar0 = document.querySelector('.tbar button').getBoundingClientRect();
          Object.assign(res, { smallPick: small('.tpick'), pickX: sh.scrollWidth > sh.clientWidth, barBottom: Math.round(bar0.bottom), barVisible: bar0.bottom <= innerHeight && bar0.top >= 0 });
          custom.exercises = custom.exercises.filter((x) => x.id !== 'u-lang'); syncCustom(); closeSh(); return res;
        });
        assert(L.sw <= L.cw && !L.docX && L.smallForm === 0 && L.rows === 8 && L.smallPick === 0 && !L.pickX && L.barVisible, `Layout ${w}×${hgt}: ` + JSON.stringify(L));
      }
      assert(a.problems.length === 0 && b.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.concat(b.problems).join(' | '));
      return 'anlegen, prüfen, wählen, ordnen, Karte, Start, Training, Leiter, Rhythmus-Sperre, bearbeiten, Sperre beim Löschen, löschen, Export/Import, Layout';
    } finally { await a.ctx.close(); await b.ctx.close(); }
  });


  await test('B46', 'Trainingsbild (1.14.1): Uhr bei der Arbeit groß, in der Pause kleiner; Beschreibung bei der Arbeit auf zwei Zeilen gekürzt und klappbar, in der Pause ganz; Hinweis überlagert die Karte; doppelte Variantenzeile entfällt; Figur deutlich größer, auch auf 375 × 667', async () => {
    const a = await freshApp();
    try {
      const p = a.page;
      await p.evaluate(() => startProg('hit-ganzkoerper', 'A')); await sleep(300);
      await p.evaluate(async () => { await startWorkout(1); const w = S.segs.filter((g) => g.t === 'w'); while (S.si < S.segs.indexOf(w[1])) { S.remain = 0; advance(true); } });   // Abschnitt 2: Schnelle Kniebeuge
      // Bildschirm mit Sicherheitsabständen wie auf dem iPhone (env() gibt es im Test nicht): Dynamic Island 59 + 10, Home-Balken 34 + 14. Uhr anhalten, damit die Maße ruhig bleiben.
      const screen = async (w, h, top, bottom) => {
        await p.setViewport({ width: w, height: h });
        await p.evaluate(({ top, bottom }) => { let s = document.getElementById('t46'); if (!s) { s = document.createElement('style'); s.id = 't46'; document.head.appendChild(s); } s.textContent = '#tr{padding-top:' + top + 'px!important;padding-bottom:' + bottom + 'px!important}'; S.run = false; draw(); }, { top, bottom });
        await sleep(100);
      };
      const M = () => p.evaluate(() => {
        const $ = (i) => document.getElementById(i), R = (i) => $(i).getBoundingClientRect(), cs = (i) => getComputedStyle($(i)), tp = $('tp');
        return { rest: $('tr').classList.contains('rest'), card: Math.round(R('anim').height), ring: Math.round(R('rw').height), tm: cs('tm').fontSize, tpw: Math.round(R('tpw').height), tpH: Math.round(R('tp').height), clamp: cs('tp').webkitLineClamp, full: tp.scrollHeight <= tp.clientHeight + 1,
          more: $('tpw').classList.contains('more'), open: tp.classList.contains('open'), aria: $('tpw').getAttribute('aria-expanded'), vrHidden: $('vr').classList.contains('hide'), vr: $('vr').textContent, txt: tp.textContent,
          ctlBottom: Math.round(document.querySelector('#tr .ctl').getBoundingClientRect().bottom), vh: innerHeight, pe: cs('tpw').pointerEvents };
      });
      const J = JSON.stringify;

      // --- iPhone 393 × 800: Arbeit ---
      await screen(393, 800, 69, 48);
      const w1 = await M();
      assert(!w1.rest && Math.abs(w1.ring - 210) <= 2 && w1.tm === '62px', 'Uhr bei der Arbeit unverändert groß (210 px, 62 px): ' + J(w1));
      assert(w1.clamp === '2' && w1.more && w1.tpw >= 44 && w1.tpw <= 48 && w1.aria === 'false' && !w1.open, 'Beschreibung auf zwei Zeilen gekürzt, Fläche mindestens 44 px, Pfeil da: ' + J(w1));
      assert(w1.card >= 170, 'Figurenkarte bei der Arbeit mindestens doppelt so hoch wie vorher (86 px): ' + w1.card);
      assert(w1.vrHidden, 'Variantenzeile entfällt, wenn sie dem Namen gleicht: ' + J(w1));
      assert(Math.abs(w1.ctlBottom - (w1.vh - 48)) <= 1, 'Knöpfe sitzen unten: ' + J(w1));
      assert(await p.evaluate(() => { const t = document.getElementById('tpw'); return t.getAttribute('role') === 'button' && t.tabIndex === 0; }), 'Beschreibung ist als Knopf ausgezeichnet');
      // Aufklappen per Antippen, Zuklappen per Tastatur
      await p.click('#tpw'); await sleep(50);
      const w2 = await M();
      assert(w2.open && w2.aria === 'true' && w2.clamp === 'none' && w2.full && w2.tpH > w1.tpH + 20 && w2.card < w1.card && w2.card >= 110 && w2.ctlBottom === w1.ctlBottom && w2.ring === w1.ring, 'aufgeklappt: ganzer Text, Karte kleiner, Uhr und Knöpfe gleich: ' + J(w2));
      await p.focus('#tpw'); await p.keyboard.press('Enter'); await sleep(50);
      const w3 = await M();
      assert(!w3.open && w3.card === w1.card && w3.clamp === '2', 'Enter klappt wieder zu: ' + J(w3));
      // Hinweis („Los!“) überlagert die Karte und braucht keinen Platz
      await p.evaluate(() => cue('ws')); await sleep(400);
      const f = await p.evaluate(() => { const fl = document.getElementById('flash'), a = document.getElementById('anim').getBoundingClientRect(), r = fl.getBoundingClientRect(); return { pos: getComputedStyle(fl).position, par: fl.parentElement.id, txt: fl.textContent, op: getComputedStyle(fl).opacity, top: Math.round(r.top - a.top), bottom: Math.round(r.bottom - a.top), card: Math.round(a.height) }; });
      assert(f.pos === 'absolute' && f.par === 'stage' && f.txt.length > 0 && +f.op > 0.5 && f.top < 0 && f.bottom > 10 && f.card === w1.card, 'Hinweis liegt über dem oberen Kartenrand, Karte bleibt gleich hoch: ' + J(f));
      // Variante: Zeile erscheint nur, wenn sie sich unterscheidet; bei Übungen mit Seiten zählt der Grundname
      const wv = await p.evaluate(() => { const g = S.segs[S.si]; st.ex[g.ex].s = 1; draw(); const v1 = { h: document.getElementById('vr').classList.contains('hide'), t: document.getElementById('vr').textContent, want: EXI[g.ex].variants[1] }; st.ex[g.ex].s = 0; draw(); return v1; });
      assert(!wv.h && wv.t === wv.want, 'schwerere Variante wird gezeigt: ' + J(wv));
      const sd = await p.evaluate(() => {
        const keep = S.segs[S.si], r = [];
        S.segs[S.si] = { ...keep, ex: 'side-plank', sd: 0, n: 'Seitstütz links' }; st.ex['side-plank'] = { s: 0, w: 30 };
        draw(); r.push(document.getElementById('vr').classList.contains('hide'));
        st.ex['side-plank'].s = 1; draw(); r.push(document.getElementById('vr').classList.contains('hide'), document.getElementById('vr').textContent);
        S.segs[S.si] = keep; delete st.ex['side-plank']; draw(); return r;
      });
      assert(sd[0] === true && sd[1] === false && sd[2] === 'Seitstütz, oberes Bein angehoben', 'Übung mit Seiten: Grundvariante ohne Zeile, schwerere mit Zeile: ' + J(sd));
      // kurzer Text: kein Pfeil; Übung ohne Animation: Beschreibung steht in der Textfläche, nicht darunter
      const sh = await p.evaluate(() => { const g = S.segs[S.si], x = EXI[g.ex], keep = x.tip; x.tip = 'Kurz und klar erklärt.'; draw(); const r = { more: document.getElementById('tpw').classList.contains('more') }; x.tip = keep; draw(); return r; });
      assert(sh.more === false, 'kurzer Text ohne Pfeil: ' + J(sh));
      const np = await p.evaluate(() => { const g = S.segs[S.si], x = EXI[g.ex], keep = x.pose; x.pose = null; draw(); const r = { hidden: document.getElementById('tpw').classList.contains('hide'), txtVisible: !document.getElementById('animTxt').classList.contains('hide'), txt: document.getElementById('animTxt').textContent.includes(x.tip), h: Math.round(document.getElementById('animTxt').getBoundingClientRect().height) }; x.pose = keep; draw(); return r; });
      assert(np.hidden && np.txtVisible && np.txt && np.h >= 170, 'ohne Animation: Beschreibung in der Textfläche, keine zweite Zeile darunter: ' + J(np));

      // --- Pause: Uhr kleiner, Beschreibung der nächsten Übung ganz ---
      await p.evaluate(() => { S.remain = 0; advance(true); S.run = false; draw(); }); await sleep(100);
      const r1 = await M();
      const nextTip = await p.evaluate(() => EXI[S.segs[S.si + 1].ex].tip);
      assert(r1.rest && Math.abs(r1.ring - 160) <= 2 && r1.tm === '52px', 'Uhr in der Pause kleiner (160 px, 52 px): ' + J(r1));
      assert(r1.clamp === 'none' && r1.full && !r1.more && r1.txt === nextTip && r1.pe === 'none', 'Beschreibung der nächsten Übung ganz, nicht klappbar: ' + J(r1));
      assert(/^Gleich: /.test(r1.vr) && !r1.vrHidden && r1.card >= 150 && Math.abs(r1.ctlBottom - (r1.vh - 48)) <= 1, 'Pause: Zeile „Gleich: …“, Karte groß genug, Knöpfe unten: ' + J(r1));
      await p.evaluate(() => tpTog()); assert(!(await M()).open, 'in der Pause lässt sich nichts aufklappen');
      // Aufgeklappt gilt nur für den Abschnitt: nach Pause und nächster Arbeit wieder zu
      await p.evaluate(() => { S.remain = 0; advance(true); S.run = false; draw(); tpTog(); });
      assert((await M()).open, 'bei der nächsten Arbeit lässt sich wieder aufklappen');
      await p.evaluate(() => { S.remain = 0; advance(true); S.remain = 0; advance(true); S.run = false; draw(); });
      assert(!(await M()).open, 'neuer Abschnitt: wieder zugeklappt');

      // --- kleinster gängiger Bildschirm 375 × 667 (ohne Notch: 20 + 10 oben, 14 unten) ---
      await screen(375, 667, 30, 14);
      const s1 = await M();
      assert(Math.abs(s1.ring - 150) <= 2 && s1.tm === '46px' && s1.card >= 150 && s1.tpw >= 44 && s1.ctlBottom <= s1.vh - 14 + 1, 'klein, Arbeit: Uhr wie bisher (150 px), Karte groß, Fläche ≥ 44 px, Knöpfe sichtbar: ' + J(s1));
      await p.evaluate(() => { S.remain = 0; advance(true); S.run = false; draw(); }); await sleep(100);
      const s2 = await M();
      assert(s2.rest && Math.abs(s2.ring - 120) <= 2 && s2.tm === '38px' && s2.full && s2.card >= 110 && s2.ctlBottom <= s2.vh - 14 + 1, 'klein, Pause: Uhr 120 px, ganzer Text, Karte noch brauchbar: ' + J(s2));
      assert(a.problems.length === 0, 'Fehler im Ablauf: ' + a.problems.join(' | '));
      return 'iPhone: Karte ' + w1.card + ' px (vorher 86), Ring ' + w1.ring + ' → ' + r1.ring + ' in der Pause, Beschreibung klappbar (' + w1.tpH + ' → ' + w2.tpH + ' px), Hinweis überlagert; 375 × 667: Karte ' + s1.card + ' / ' + s2.card + ' px';
    } finally { await a.ctx.close(); }
  });

}

if (browser) await browser.close();
server.close();
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${results.length - fail} von ${results.length} Tests bestanden${fail ? `, ${fail} FEHLGESCHLAGEN` : ''}`);
process.exit(fail ? 1 : 0);

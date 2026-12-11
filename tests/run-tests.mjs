// Fit30 – automatisierte Tests (flaches Layout: die Web-Dateien liegen in der Repo-Wurzel)
//
// Aufruf:   npm ci && npm test
// Umgebung: CHROME_PATH       Pfad zu Chrome/Chromium (Standard: google-chrome an üblichen Orten)
//           FIT30_TEST_ONLY   Komma-Liste von Test-IDs, z. B. "S02,B03" (nur diese Tests laufen)
//
// Teil 1 (ohne Browser, S…): Syntax, Manifest, Icons, Service-Worker-Dateiliste, Dateiumfang, Versionsnummer.
// Teil 2 (echter Chrome, B…): Start, Service Worker, Offline-Betrieb, Verhaltensregeln (50-%-Regel, aktive Dauer, Progression, Ruhetage),
//   Datenmodell (Verweise, Plan), Migration der Datenbank von Version 1 auf 2 (Fixture tests/fixtures/v1-daten.json, vom alten Code 1.1.0 erzeugt).
// Der Test-Webserver ahmt GitHub Pages nach: App unter /Fit30/, Groß-/Kleinschreibung der Dateinamen wird beachtet
// (auch auf Mac/Windows), alle Antworten mit "Cache-Control: max-age=600".
import http from 'node:http';
import fs from 'node:fs';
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
      assert(r.total === r.plannedTotal && r.total === 640, `Dauer ${r.total} s statt 640 s (Wanduhr wären ~10800 s)`);
      const txt = await a.page.evaluate(() => { closeSh(); go('his'); return document.getElementById('m').innerText; });
      assert(/10:40/.test(txt) && !/180:00/.test(txt), 'Verlauf zeigt nicht 10:40');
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
        const mk = (days, lastDate) => days.map((d, i) => ({ status: 'done', day: d, date: (i === days.length - 1 ? lastDate : L(2026, 1, 1 + i)).toISOString() }));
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
        hist = [{ status: 'partial', day: 1, date: L(2026, 12, 11, 8).toISOString() }]; o.e1 = res(L(2026, 12, 11, 9)); // unvollständig sperrt nicht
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
        const days = (last) => [1, 2, 3, 4].map((d, i) => ({ status: 'done', day: d, date: i === 3 ? last : new Date(2026, 0, 1 + i).toISOString() }));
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
  // ---------------- Datenmodell und Migration (Version 1.2.0)
  const FIX = JSON.parse(read('tests/fixtures/v1-daten.json'));
  // Tabellen des Altstands (Version 1), unabhängig vom Code der App aufgeschrieben
  const V1_IDS = ['jumping-jacks', 'squats', 'push-ups', 'reverse-crunches', 'glute-bridge', 'reverse-lunges', 'superman-rows', 'plank', 'high-knees', 'hip-hinge', 'push-up-rotation', 'side-plank'];
  const V1_NAMES = { 'Jumping Jacks': 'jumping-jacks', Squats: 'squats', 'Push-ups': 'push-ups', 'Reverse Crunches': 'reverse-crunches', 'Glute Bridge': 'glute-bridge', 'Reverse Lunges': 'reverse-lunges', 'Superman-Rudern (Zug)': 'superman-rows', Plank: 'plank', 'High Knees': 'high-knees', 'Hip Hinge': 'hip-hinge', 'Push-up Rotation': 'push-up-rotation', 'Side Plank links': 'side-plank', 'Side Plank rechts': 'side-plank' };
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
  const seedV1 = (page, fx) => page.evaluate((fx) => new Promise((res, rej) => {
    const r = indexedDB.open('fit30', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('hist', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => {
      const d = r.result, t = d.transaction(['kv', 'hist'], 'readwrite');
      for (const [k, v] of Object.entries(fx.kv)) t.objectStore('kv').put(v, k);
      for (const h of fx.hist) t.objectStore('hist').put(h);
      t.oncomplete = () => { d.close(); res(); }; t.onerror = () => rej(t.error);
    };
    r.onerror = () => rej(r.error);
  }), fx);
  const waitApp = (page) => page.waitForFunction(() => document.getElementById('m') && document.getElementById('m').children.length > 0, { timeout: 8000 });
  // Seite mit Altbestand (Datenbank Version 1) vorbereiten, App noch nicht geladen
  async function legacyApp(fx = FIX, hook) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push('Skriptfehler: ' + e.message));
    page.on('dialog', (d) => d.accept());
    await page.emulateTimezone('Europe/Berlin');
    await page.goto(URL_BASE + 'manifest.json', { waitUntil: 'load' }); // gleiche Herkunft, ohne die App zu starten
    await seedV1(page, fx);
    if (hook) await page.evaluateOnNewDocument(hook);
    return { ctx, page, problems, open: async () => { await page.goto(URL_BASE + 'index.html', { waitUntil: 'load' }); await waitApp(page); } };
  }

  await test('B15', 'Migration: Altbestand (Version 1) wird vollständig auf Version 2 übernommen', async () => {
    const a = await legacyApp();
    try {
      await a.open();
      const d = await dump(a.page);
      assert(d.version === 2, 'Datenbank-Version ' + d.version);
      assert(['progress', 'session', 'snd', 'theme', 'legacy1'].every((k) => k in d.kv) && !['level', 'skips', 'prog', 'meta'].some((k) => k in d.kv), 'kv-Schlüssel: ' + Object.keys(d.kv).join(','));
      assert(d.kv.snd === false && d.kv.theme === 'dark', 'Ton/Design nicht übernommen');
      // Fortschritt
      const p = d.kv.progress.fit30, m = FIX.kv.meta;
      assert(p.level === 'F' && p.stage === m.stage && p.ptr === m.ptr && p.rc === (m.rc || 0), 'Stufe/Zeiger/Zähler: ' + JSON.stringify(p));
      const exp = {}; V1_IDS.forEach((id, i) => { exp[id] = { s: FIX.kv.prog[i].s, w: FIX.kv.prog[i].w, pain: !!FIX.kv.prog[i].pain }; });
      assert(canon(p.ex) === canon(exp), 'Dauer/Variante je Übung weichen ab:\n' + canon(p.ex) + '\n' + canon(exp));
      // Verlauf: alte Felder unverändert, neue Felder ergänzt
      assert(d.hist.length === FIX.hist.length, 'Verlauf: ' + d.hist.length + ' statt ' + FIX.hist.length);
      FIX.hist.forEach((o, i) => {
        const want = { ...o, programId: 'fit30', sessionId: 'fit30-ganzkoerper', count: 13, segments: o.segments.map((s) => ({ ...s, exerciseId: V1_NAMES[s.ex] || null })) };
        if (o.fb) want.fb = { ...o.fb, pe: o.fb.pe == null ? null : V1_IDS[o.fb.pe] };
        assert(canon(d.hist[i]) === canon(want), `Verlaufseintrag ${o.id} (${o.status}) weicht ab:\n${canon(d.hist[i])}\n${canon(want)}`);
      });
      assert(d.hist.find((h) => h.fb && h.fb.pe).fb.pe === 'reverse-crunches', 'Schmerz-Übung (alte Nummer 3) nicht auf reverse-crunches abgebildet');
      // unterbrochene Einheit
      const s = d.kv.session, o = FIX.kv.session;
      assert(s.v === 3 && s.si === o.si && s.remain === o.remain && s.act === o.act && s.day === o.day && s.segs.length === 25 && s.log.length === o.log.length, 'Einheit: ' + JSON.stringify({ v: s.v, si: s.si, n: s.segs.length }));
      assert(s.segs.every((g, i) => g.t === o.segs[i].t && g.d === o.segs[i].d && g.k === o.segs[i].e), 'Abschnitte (Art/Dauer/Nummer) weichen ab');
      assert(s.segs.filter((g) => g.t === 'w').every((g) => g.ex === V1_IDS[Math.min(g.k, 11)] && g.sd === (g.k === 11 ? 0 : g.k === 12 ? 1 : -1)), 'Übungs-IDs/Seiten der Abschnitte');
      assert(s.log.every((l, i) => l.ex === o.log[i].ex && l.exerciseId === V1_NAMES[l.ex]), 'Protokoll der Einheit');
      // Sicherheitskopie
      const L = d.kv.legacy1;
      assert(canon(L.prog) === canon(FIX.kv.prog) && canon(L.meta) === canon(FIX.kv.meta) && canon(L.session) === canon(FIX.kv.session), 'legacy1 enthält nicht die Alt-Werte');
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
        go('home'); resumeUI(); const si0 = S.si;
        while (S) { S.remain = 0; advance(true); await new Promise((r) => setTimeout(r, 0)); }
        await new Promise((r) => setTimeout(r, 600));
        const h = await hAll(); const x = h[h.length - 1];
        return { si0, n: h.length, status: x.status, total: x.total, pid: x.programId, count: x.count, ids: x.segments.every((s) => s.exerciseId), done: x.segments.filter((s) => s.done).length };
      });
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
          chk(Array.isArray(x.variants) && x.variants.length >= 1 && x.variants.every((v) => typeof v === 'string' && v), x.id + ': Varianten');
          chk(Number.isInteger(x.cap) && x.cap > 0, x.id + ': Obergrenze');
          const p = x.pose; chk(p && p.per > 0, x.id + ': Tempo');
          for (const k of ['a', 'b']) chk(p && p[k].length === 22 && p[k].every((v, i) => Number.isFinite(v) && v >= 0 && v <= (i % 2 ? 120 : 200)), `${x.id}: Pose ${k} (22 Zahlen im Bild)`);
          if (x.sides) chk(x.sides.length === 2 && x.sides.every((s) => s.name), x.id + ': Seiten');
        }
        for (const se of SESSIONS) for (const it of se.items) { chk(EXI[it.ex], se.id + ': unbekannte Übung ' + it.ex); chk(Number.isInteger(it.pause) && it.pause > 0, se.id + ': Pause ' + it.ex); }
        for (const pr of PROGRAMS) {
          chk(pr.min > 0 && pr.step > 0, pr.id + ': min/step');
          chk(pr.days.every((d) => (d.rest === true) !== !!d.session && (!d.session || SEI[d.session])), pr.id + ': Tage (Ruhetag oder gültige Einheit)');
          const used = progExIds(pr), grp = pr.groups.flat();
          chk(uniq(grp) && grp.length === used.length && used.every((id) => grp.includes(id)), pr.id + ': Gruppen müssen jede Übung genau einmal enthalten');
          for (const id of used) { const e = EXI[id]; chk((e.cap - pr.min) % pr.step === 0 && e.cap - 2 * pr.step >= pr.min, `${pr.id}/${id}: Obergrenze passt nicht zur Schrittweite`); }
          for (const lv of LV) { const s = newState(pr, lv); chk(canon0(Object.keys(s.ex)) === canon0(used), pr.id + ': Startzustand ' + lv); chk(JSON.stringify(normState(pr, s)) === JSON.stringify(s), pr.id + ': normState verändert gültigen Zustand'); }
          for (const g of [null, undefined, 5, 'x', [], {}, { ex: 7 }, { level: 'Z', stage: -4, ptr: 99, ex: { plank: { s: 99, w: 'a' } } }]) { try { const s = normState(pr, g); chk(canon0(Object.keys(s.ex)) === canon0(used) && s.ptr < pr.groups.length, pr.id + ': normState ' + JSON.stringify(g)); } catch (e) { bad.push(pr.id + ': normState wirft bei ' + JSON.stringify(g)); } }
        }
        function canon0(x) { return JSON.stringify([...x].sort()); }
        // Plan der Ganzkörper-Einheit
        st = newState(PR, 'F'); const se = sesOf(1), sg = buildSegs(se), w = sg.filter((x) => x.t === 'w');
        chk(sg.length === 25 && w.length === 13 && sg.every((x, i) => x.t === (i % 2 ? 'r' : 'w')) && segsDur(sg) === 640, 'Plan: 25 Abschnitte, 13 Übungen, 640 s');
        chk(w[11].n === 'Side Plank links' && w[12].n === 'Side Plank rechts' && w[11].ex === w[12].ex && w[11].sd === 0 && w[12].sd === 1 && sg[23].d === 20 && sg[24].t === 'w', 'Seitstütz: zwei Seiten, 20 s Pause dazwischen, keine Pause am Ende');
        const pl = poseOf(w[11], 'F'), pr2 = poseOf(w[12], 'F');
        chk(pr2.a.every((v, i) => v === (i % 2 ? pl.a[i] : 200 - pl.a[i])), 'rechte Seite ist die gespiegelte linke');
        chk(poseOf(w[0], 'P').per < poseOf(w[0], 'F').per && poseOf(w[1], 'P').per === poseOf(w[1], 'F').per, 'Profi: nur Jumping Jacks/High Knees schneller');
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
      assert(live.st.stage === 1, 'Stufe nach „Zu leicht + Sauber“: ' + live.st.stage);
      assert(live.exp.format === 2 && live.exp.progress.fit30.stage === 1 && live.exp.history.length === 1 && live.exp.history[0].programId === 'fit30', 'Export: ' + Object.keys(live.exp).join());
      await a.page.reload({ waitUntil: 'load' }); await waitApp(a.page);
      const after = await a.page.evaluate(() => ({ st: JSON.parse(JSON.stringify(st)), h: hist.map((x) => ({ pid: x.programId, sid: x.sessionId, count: x.count, ids: x.segments.every((s) => s.exerciseId), ch: x.changes.length > 0, stage: x.stage, status: x.status })) }));
      assert(canon(after.st) === canon(live.st), 'Fortschritt nach Neustart anders');
      assert(canon(after.h) === canon([{ pid: 'fit30', sid: 'fit30-ganzkoerper', count: 13, ids: true, ch: true, stage: 1, status: 'done' }]), 'Verlauf: ' + canon(after.h));
      const d = await dump(a.page);
      assert(d.version === 2 && !('legacy1' in d.kv) && ['level', 'skips', 'prog', 'meta'].every((k) => !(k in d.kv)), 'Neuinstallation: ' + d.version + ' ' + Object.keys(d.kv).join());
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
      const r = await a.page.evaluate(() => ({ level: st.level, stage: st.stage, s: Object.values(st.ex).every((x) => x.s === 2 && x.w === 30) }));
      assert(r.level === 'P' && r.stage === 0 && r.s, 'nach Neustart: ' + JSON.stringify(r));
    } finally { await a.ctx.close(); }
  });

  await test('B21', 'Migration schlägt fehl: Datenbank bleibt unverändert in Version 1, Hinweis erscheint, nächster Start migriert', async () => {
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
      assert(d2.version === 2 && d2.kv.progress && d2.hist.length === FIX.hist.length, 'zweiter Versuch: ' + d2.version);
      assert(!/Daten nicht lesbar/.test(await b.evaluate(() => document.getElementById('m').innerText)), 'Hinweis müsste verschwunden sein');
      return 'v1 unverändert, danach Version 2';
    } finally { await a.ctx.close(); }
  });
}

if (browser) await browser.close();
server.close();
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${results.length - fail} von ${results.length} Tests bestanden${fail ? `, ${fail} FEHLGESCHLAGEN` : ''}`);
process.exit(fail ? 1 : 0);

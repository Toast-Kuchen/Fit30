// Fit30 – automatisierte Tests (flaches Layout: die Web-Dateien liegen in der Repo-Wurzel)
//
// Aufruf:   npm ci && npm test
// Umgebung: CHROME_PATH       Pfad zu Chrome/Chromium (Standard: google-chrome an üblichen Orten)
//           FIT30_TEST_ONLY   Komma-Liste von Test-IDs, z. B. "S02,B03" (nur diese Tests laufen)
//
// Teil 1 (ohne Browser, S…): Syntax, Manifest, Icons, Service-Worker-Dateiliste, Dateiumfang, Versionsnummer.
// Teil 2 (echter Chrome, B…): Start, Service Worker, Offline-Betrieb, Verhaltensregeln (50-%-Regel, aktive Dauer, Progression, Ruhetage).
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
        const run = (lv, n, x) => { level = lv; prog = defProg(lv); meta = { ptr: 0, stage: 0 }; const o = []; for (let i = 0; i < n; i++) { applyProg(x); o.push(meta.stage); } return o; };
        const rs = run('F', 24, { r: 1, t: 0, p: 0 });
        const leicht = run('F', 6, { r: 0, t: 0, p: 0 });
        level = 'F'; prog = defProg('F'); meta = { ptr: 0, stage: 0 };
        const mix = [{ r: 1, t: 0, p: 0 }, { r: 1, t: 1, p: 0 }, { r: 1, t: 0, p: 0 }, { r: 1, t: 0, p: 0 }, { r: 2, t: 0, p: 0 }].map((x) => { applyProg(x); return meta.stage; });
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
          level = lv; prog = defProg(lv); meta = { ptr: 0, stage: 0 };
          let bad = 0, last = '', maxedAt = null;
          for (let i = 1; i <= 60; i++) {
            const before = JSON.stringify(prog), s0 = meta.stage, ch = applyProg({ r: 0, t: 0, p: 0 });
            const changed = JSON.stringify(prog) !== before;
            if (changed !== (meta.stage > s0)) bad++;
            if (!changed && maxedAt === null) maxedAt = i;
            last = ch[0];
          }
          out[lv] = { bad, stage: meta.stage, maxedAt, last };
        }
        // Abstieg macht den letzten Aufstieg rückgängig (Zeiger stimmt nach dem Überspringen)
        level = 'P'; prog = defProg('P'); meta = { ptr: 0, stage: 0 };
        for (let i = 0; i < 40; i++) applyProg({ r: 0, t: 0, p: 0 });
        const s = meta.stage, before = JSON.stringify(prog); applyProg({ r: 2, t: 0, p: 0 });
        out.down = { stageBefore: s, stageAfter: meta.stage, changed: JSON.stringify(prog) !== before };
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
}

if (browser) await browser.close();
server.close();
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${results.length - fail} von ${results.length} Tests bestanden${fail ? `, ${fail} FEHLGESCHLAGEN` : ''}`);
process.exit(fail ? 1 : 0);

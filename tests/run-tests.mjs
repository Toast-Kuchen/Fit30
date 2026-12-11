// Fit30 – automatisierte Tests (flaches Layout: die Web-Dateien liegen in der Repo-Wurzel)
//
// Aufruf:   npm ci && npm test
// Umgebung: CHROME_PATH       Pfad zu Chrome/Chromium (Standard: google-chrome an üblichen Orten)
//           FIT30_TEST_ONLY   Komma-Liste von Test-IDs, z. B. "S02,B03" (nur diese Tests laufen)
//
// Teil 1 (ohne Browser, S…): Syntax, Manifest, Icons, Service-Worker-Dateiliste, Dateiumfang, Versionsnummer.
// Teil 2 (echter Chrome, B…): Start, Service Worker, Offline-Betrieb.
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
}

if (browser) await browser.close();
server.close();
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${results.length - fail} von ${results.length} Tests bestanden${fail ? `, ${fail} FEHLGESCHLAGEN` : ''}`);
process.exit(fail ? 1 : 0);

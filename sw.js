// Cache-Nummer V bei jeder Änderung an einer vorgeladenen Datei hochzählen (und VERSION in index.html anpassen).
const V='fit30-v13';
// CORE muss vollständig ladbar sein, sonst bricht die Installation ab. EXTRA (Icons) darf fehlen, ohne den Offline-Betrieb zu verhindern.
const CORE=['./','index.html','manifest.json'],EXTRA=['icon-180.png','icon-192.png','icon-512.png'];
// cache:'reload' umgeht den HTTP-Cache (GitHub Pages sendet max-age=600), sonst landet beim Update eine alte Datei im neuen Cache.
const fresh=u=>new Request(u,{cache:'reload'});
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(async c=>{await c.addAll(CORE.map(fresh));await Promise.all(EXTRA.map(u=>c.add(fresh(u)).catch(()=>{})))}).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const q=e.request;if(q.method!=='GET')return;
 if(q.mode==='navigate'){e.respondWith(fetch(q).then(n=>{if(n.ok){const c=n.clone();caches.open(V).then(x=>x.put('index.html',c))}return n}).catch(()=>caches.match('index.html')));return}
 e.respondWith(caches.match(q,{ignoreSearch:true}).then(r=>r||fetch(q).then(n=>{if(n.ok){const c=n.clone();caches.open(V).then(x=>x.put(q,c))}return n}).catch(()=>caches.match('index.html'))))});

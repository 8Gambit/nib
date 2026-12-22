/* Nib service worker.
   The app always opens from the copy saved on this device, so it starts instantly with or without a connection.
   A newer copy is fetched in the background; the app's "Reload now" prompt (which adds ?v= to the address) asks for it directly. */
const SHELL = 'nib-shell-20261221105707', LIBS = 'nib-libs-v1';
const INDEX = new URL('./index.html', self.location).href;
const EXTRA = ['./manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png'];
const LIB_URLS = [
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
  'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js'
];
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function freshIndex() {
  const r = await fetch(new URL('./index.html?fresh=' + Date.now(), self.location).href, { cache: 'no-store' });
  if (!r.ok) throw new Error('status ' + r.status);
  const c = await caches.open(SHELL); await c.put(INDEX, r.clone());
  return r;
}
async function cacheLibs() {
  const c = await caches.open(LIBS);
  await Promise.all(LIB_URLS.map(async u => { if (await c.match(u)) return; try { const r = await fetch(u, { mode: 'cors' }); if (r.ok) await c.put(u, r); } catch (e) {} }));
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    try { await freshIndex(); }
    catch (err) { const old = await caches.match(INDEX); if (old) await c.put(INDEX, old); else throw err; }
    // Extras are nice to have; one missing file must never stop the app from working offline.
    await Promise.all(EXTRA.map(u => c.add(u).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter(k => k !== SHELL && k !== LIBS).map(k => caches.delete(k)));
    await self.clients.claim();
    await cacheLibs();
  })());
});

self.addEventListener('message', e => { if (e.data && e.data.type === 'precache') e.waitUntil(cacheLibs()); });

const OFFLINE_PAGE = '<!doctype html><meta name="viewport" content="width=device-width"><body style="font:17px -apple-system,sans-serif;background:#101114;color:#eceaf4;display:grid;place-items:center;height:100vh;margin:0;text-align:center;padding:24px"><div><h2>Nib is not saved on this iPad yet</h2><p>Open it once while connected to the internet. After that it works offline.</p></div>';

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.endsWith('/version.json')) return;
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.open(LIBS).then(async c => (await c.match(req.url)) || fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req.url, r.clone()); return r; })));
    return;
  }
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    e.respondWith((async () => {
      const cached = await caches.match(INDEX);
      if (cached && !url.searchParams.has('v')) { e.waitUntil(freshIndex().catch(() => {})); return cached; }
      try { return await withTimeout(freshIndex(), cached ? 6000 : 20000); }
      catch (err) { return cached || new Response(OFFLINE_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }); }
    })());
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then(c => c.put(req, copy)); } return r; })));
});

// Lets the installed app open without a connection. Online it always takes the newest files and keeps a copy;
// offline, or when the connection hangs, it uses the copy. Older versions are kept once they have been played.
const CACHE = 'irredeemable', FILES = ['./', 'style.css', 'versions.json', 'manifest.webmanifest', 'icons/192.png', 'icons/512.png', 'icons/apple.png',
  ...['app', 'audio', 'body', 'doll', 'game', 'gfx', 'input', 'items', 'main', 'map', 'net', 'pack', 'util', 'world'].map(n => `js/${n}.js`), ...['peerjs', 'rapier', 'three'].map(n => `vendor/${n}.min.js`)];
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//, WAIT = 6000;

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(f))))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || r.url.includes('/downloads/') || !(r.url.startsWith(self.registration.scope) || FONTS.test(r.url))) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), old = await c.match(r, { ignoreSearch: r.mode === 'navigate' });
    const fresh = fetch(r).then(async a => { if (a.ok) await c.put(r.mode === 'navigate' ? r.url.split(/[?#]/)[0] : r, a.clone()).catch(() => {}); return a; }); if (!old) return fresh;
    fresh.catch(() => {}); return Promise.race([fresh.then(a => (a.ok ? a : old), () => old), new Promise(f => setTimeout(f, WAIT, old))]);
  })());
});

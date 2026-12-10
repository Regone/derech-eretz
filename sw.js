// Offline support for the installed web app: everything the app needs is copied to the phone on first visit,
// so it keeps working on the road with no connection. Bump VERSION whenever the app or its data changes.
const VERSION = 'derech-eretz-0.3.4-1';
// Dukhi's recordings live in their own store, which survives app updates: a recording never changes (its file name
// is made from its sentence), so it is downloaded once. Bump VOICE only if existing recordings were re-recorded.
const VOICE = 'derech-eretz-voice-1';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/world.js', 'js/engine.js', 'js/store.js', 'js/audio.js', 'js/mapview.js', 'js/presenter.js',
  'js/screens.js', 'js/voicekey.js', 'js/ui.js', 'js/geo.js', 'js/content.js', 'js/challenges.js',
  'data/israel.json', 'data/facts.json', 'data/demo-routes.json', 'audio/index.json',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'vendor/fonts/rubik-hebrew-wght-normal.woff2', 'vendor/fonts/rubik-latin-wght-normal.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== VOICE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;   // map tiles etc. go straight to the network
  if (/\/audio\/[0-9a-f]+\.mp3$/.test(url.pathname)) {                              // a recording: from the phone if it is there
    e.respondWith(caches.open(VOICE).then(async cache => (await cache.match(e.request, { ignoreSearch: true }))
      || fetch(e.request).then(r => { if (r && r.ok) cache.put(e.request, r.clone()); return r; })));
    return;
  }
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then(r => { if (r && r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || fresh;                                                             // fast from the phone, refreshed quietly
  }));
});

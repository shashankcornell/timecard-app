// Saves every file of the app on the phone, so it opens and reads cards with no internet.
// Change VERSION whenever any file changes; phones then fetch the new copy next time they are online.
const VERSION = 'timecards-4';
const FILES = ['./', 'index.html', 'style.css', 'manifest.json', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/main.js', 'js/camera.js', 'js/card.js', 'js/punches.js', 'js/reader.js', 'js/rules.js', 'js/hours.js', 'js/storage.js',
  'model/reader.onnx', 'model/letters.json', 'lib/ort.wasm.min.mjs', 'lib/ort-wasm-simd-threaded.mjs', 'lib/ort-wasm-simd-threaded.wasm'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('timecards-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { if (e.request.method === 'GET') e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))); });

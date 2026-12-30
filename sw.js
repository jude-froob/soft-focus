// Keeps a copy of the app on the device, so it opens without internet.
// Change VERSION whenever any file changes. Change BIG only when ort.wasm, portrait.onnx or people.onnx changes: they are a large download.
const VERSION = 'soft-focus-6', BIG = 'soft-focus-big-1';
const FILES = ['./', 'blur.js', 'looks.js', 'areas.js', 'curves.js', 'eraser.js', 'eraser-worker.js', 'worker.js', 'ort.mjs', 'font.woff2', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-180.png'];
const isBig = url => /\/(ort\.wasm|portrait\.onnx|people\.onnx)$/.test(url.pathname);

addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(VERSION);
  await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await skipWaiting();
})()));
addEventListener('activate', e => e.waitUntil((async () => {
  // Other apps on the same address have their own copies: remove only ours
  for (const k of await caches.keys()) if (k.startsWith('soft-focus-') && k !== VERSION && k !== BIG) await caches.delete(k);
  await clients.claim();
})()));
addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(isBig(url) ? BIG : VERSION);
    const page = e.request.mode === 'navigate' && (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html'));
    const hit = await c.match(page ? './' : e.request, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(e.request);
    if (isBig(url) && res.status === 200) e.waitUntil(c.put(e.request, res.clone()).catch(() => {}));
    return res;
  })());
});

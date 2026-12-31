/*
 * Service worker:
 * 1) отдаёт файлы игры из памяти телефона по адресу __run__/папка/файл,
 *    поэтому относительные пути (js, картинки, модели, звуки) работают как на сервере;
 * 2) кэширует само приложение, чтобы оно открывалось без интернета.
 */
importScripts('db.js');

const CACHE = 'hv-v9';
const PYTHON = 'hv-python';     // Python и pygame скачиваются один раз
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'zip.js', 'detect.js', 'demo.js', 'github.js', 'backup.js', 'py.html', 'pyrun.py',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...'play file-add folder-add import code folder html file zip more back exit restart rotate joystick help'
    .split(' ').map(n => `icons/${n}.png`)];
const SCOPE = new URL(self.registration.scope).pathname;
const RUN = SCOPE + '__run__/';

const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', cjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json', txt: 'text/plain; charset=utf-8', xml: 'application/xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm',
  wasm: 'application/wasm', glb: 'model/gltf-binary', gltf: 'model/gltf+json',
  ttf: 'font/ttf', woff: 'font/woff', woff2: 'font/woff2'
};

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('hv-') && k !== CACHE && k !== PYTHON).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };

async function fileResponse(parts, request) {
  let node = await FS.resolve(parts);
  if (node && node.kind === 'dir') node = await FS.resolve([...parts, 'index.html']);
  if (!node) return null;
  const data = await FS.read(node.id);
  const ext = node.name.split('.').pop().toLowerCase();
  const headers = {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    'Accept-Ranges': 'bytes'
  };
  // Safari запрашивает звук и видео кусками
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (range && (range[1] || range[2])) {
    const len = data.byteLength;
    const start = range[1] ? Number(range[1]) : Math.max(0, len - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), len - 1) : len - 1;
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${len}` } });
    headers['Content-Range'] = `bytes ${start}-${end}/${len}`;
    return new Response(data.slice(start, end + 1), { status: 206, headers });
  }
  return new Response(data, { headers });
}

async function appShell(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request, { cache: 'no-cache' });
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === 'GET' && url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/pyodide/')) {
    event.respondWith(caches.open(PYTHON).then(async cache => {
      const hit = await cache.match(request);
      if (hit) return hit;
      const res = await fetch(request);
      if (res.ok) cache.put(request, res.clone());
      return res;
    }));
    return;
  }
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.startsWith(RUN)) {
    const parts = url.pathname.slice(RUN.length).split('/').map(decode);
    event.respondWith(fileResponse(parts, request).then(r =>
      r || new Response('Файл не найден: ' + parts.join('/'), { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })));
    return;
  }

  event.respondWith((async () => {
    const client = event.clientId && await self.clients.get(event.clientId);
    const from = client && new URL(client.url).pathname;
    if (from && from.startsWith(RUN)) {
      // игра просит путь вида "/assets/a.png" — ищем его внутри папки игры
      const rel = (url.pathname.startsWith(SCOPE) ? url.pathname.slice(SCOPE.length) : url.pathname.slice(1))
        .split('/').map(decode);
      const dir = from.slice(RUN.length).split('/').map(decode).slice(0, -1);
      for (let i = dir.length; i > 0; i--) {
        const hit = await fileResponse([...dir.slice(0, i), ...rel], request);
        if (hit) return hit;
      }
      return fetch(request);
    }
    return url.pathname.startsWith(SCOPE) ? appShell(request) : fetch(request);
  })());
});

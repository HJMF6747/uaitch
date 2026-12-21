'use strict';

// Faz o app abrir sem internet. As listas não passam por aqui: ficam no localStorage.
const PREFIX = 'uaitch-';
const CACHE = `${PREFIX}v1`;
const SHELL = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png'];
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function fromNetwork(request, key, options) {
  const response = await fetch(request, options);
  if (response.ok) await (await caches.open(CACHE)).put(key, response.clone());
  return response;
}

// Tenta a versão nova primeiro; sem sinal ou com sinal ruim, usa a guardada.
async function appFile(event) {
  const key = event.request.mode === 'navigate' ? './' : event.request;
  // no-cache: confere com o servidor, para nunca misturar arquivos de versões diferentes.
  const network = fromNetwork(event.request, key, { cache: 'no-cache' });
  event.waitUntil(network.catch(() => {}));
  const cached = await caches.match(key, { ignoreSearch: true });
  if (!cached) return network;
  const slow = new Promise((resolve) => setTimeout(resolve, 3000, cached));
  return Promise.race([network.catch(() => cached), slow]);
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const { origin } = new URL(e.request.url);
  if (origin === self.location.origin) e.respondWith(appFile(e));
  else if (FONTS.includes(origin)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fromNetwork(e.request, e.request)));
  }
});

'use strict';

// Faz o app abrir sem internet. As listas não passam por aqui: ficam no localStorage.
const PREFIX = 'uaitch-';
const CACHE = `${PREFIX}v4`;
const SHELL = ['./', 'style.css', 'app.js', 'import.js', 'sync.js', 'notify.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png'];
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
  // Sem espaço para guardar, a página ainda tem que abrir.
  if (response.ok) try { await (await caches.open(CACHE)).put(key, response.clone()); } catch { /* fica sem a cópia */ }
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

/* ---------- Avisos de episódio ---------- */

// A lista é escrita pelo notify.js; o que já avisou fica anotado para não repetir.
async function checkNotices() {
  const cache = await caches.open('avisos-uaitch');
  const read = async (key) => {
    try { const x = await (await cache.match(key)).json(); return Array.isArray(x) ? x.filter(Boolean) : []; } catch { return []; }
  };
  const list = await read('./avisos.json');
  const told = await read('./avisados.json');
  const due = list.filter((x) => x.at <= Date.now() && !told.includes(x.key));
  if (!due.length) return;
  await cache.put('./avisados.json', new Response(JSON.stringify([...told, ...due.map((x) => x.key)].slice(-300))));
  for (const x of due.slice(0, 5)) {
    await self.registration.showNotification(x.title, { body: x.text, tag: x.key, icon: 'icon-192.png', lang: 'pt-BR' });
  }
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'uaitch-episodios') e.waitUntil(checkNotices());
});
self.addEventListener('message', (e) => {
  if (e.data === 'avisos') e.waitUntil(checkNotices());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => (all[0] ? all[0].focus() : self.clients.openWindow('./'))));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const { origin } = new URL(e.request.url);
  if (origin === self.location.origin) e.respondWith(appFile(e));
  else if (FONTS.includes(origin)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fromNetwork(e.request, e.request)));
  }
});

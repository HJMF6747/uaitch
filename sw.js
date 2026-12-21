'use strict';

// Faz o app abrir sem internet. As listas não passam por aqui: ficam no localStorage.
const PREFIX = 'uaitch-';
const CACHE = `${PREFIX}v17`;
const SHELL = ['./', 'style.css', 'app.js', 'import.js', 'sync.js', 'notify.js', 'prints.js', 'recap.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png', 'privacidade.html'];
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

// O endereço com a versão fura qualquer cópia velha no caminho: o que entra aqui fica até a próxima versão.
// Só guarda depois de ter tudo: ou entra a versão inteira, ou nada.
async function fillShell() {
  const files = await Promise.all(SHELL.map(async (url) => {
    const response = await fetch(`${url}?${CACHE}`, { cache: 'reload' });
    if (!response.ok) throw new Error(url);
    return [url, new Response(await response.blob(), { headers: { 'Content-Type': response.headers.get('Content-Type') || '' } })];
  }));
  const cache = await caches.open(CACHE);
  await Promise.all(files.map(([url, response]) => cache.put(url, response)));
}
let filling = null;

self.addEventListener('install', (e) => {
  e.waitUntil(fillShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// A letra não muda: fica num cache que as versões novas do app não apagam.
const LETTERS = 'letras-uaitch';
async function fontFile(request) {
  const cache = await caches.open(LETTERS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  // Sem espaço para guardar, a página ainda tem que abrir.
  if (response.ok) try { await cache.put(request, response.clone()); } catch { /* fica sem a cópia */ }
  return response;
}

// Abre na hora com o que está guardado. Os arquivos de uma versão entram todos juntos na instalação, então nunca se misturam;
// a versão nova baixa por trás e vale na próxima vez.
async function appFile(request) {
  const page = request.mode === 'navigate' && !request.url.includes('/privacidade.html');
  const hit = await caches.match(page ? './' : request, { cacheName: CACHE, ignoreSearch: true });
  if (hit) return hit;
  // O celular apagou o guardado por falta de espaço: busca tudo de novo, por trás.
  if (request.mode === 'navigate') filling ||= fillShell().catch(() => {}).then(() => { filling = null; });
  return fetch(request, { cache: 'no-cache' });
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

/* ---------- Prints ---------- */

// O leitor de texto é pesado e não muda: fica num cache que as versões novas do app não apagam.
const READER = 'leitor-uaitch-7';
async function readerFile(request) {
  const cache = await caches.open(READER);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) try { await cache.put(request, response.clone()); } catch { /* sem espaço: baixa de novo depois */ }
  return response;
}

// O Compartilhar do Android entrega as imagens aqui; o prints.js pega quando a página abre.
async function receivePrints(request) {
  try {
    const files = (await request.formData()).getAll('prints').filter((f) => f instanceof File && /^image\//.test(f.type) && f.size <= 30 * 1024 * 1024);
    const box = await caches.open('prints-uaitch');
    await Promise.all(files.slice(0, 20).map((f) => box.put(`./print-recebido-${crypto.randomUUID()}`, new Response(f, { headers: { 'Content-Type': f.type } }))));
  } catch { /* a página avisa que não chegou nada */ }
  return Response.redirect('./?print', 303);
}

self.addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  const own = origin === self.location.origin;
  if (e.request.method === 'POST' && own && pathname.endsWith('/receber-print')) return e.respondWith(receivePrints(e.request));
  if (e.request.method !== 'GET') return;
  if (own && pathname.includes('/ocr/')) return e.respondWith(readerFile(e.request));
  if (own) {
    e.respondWith(appFile(e.request).finally(() => { if (filling) e.waitUntil(filling); }));
  }
  else if (FONTS.includes(origin)) {
    e.respondWith(fontFile(e.request));
  }
});

/* Offline: guarda todos os arquivos do jogo na instalação e responde sempre do cache, para nunca misturar versões.
   tools/build-web.js troca a versão (hash do conteúdo) e a lista. */
'use strict';
const PREFIX = 'paciencia-web-', CACHE = PREFIX + '__VERSION__';
const FILES = __FILES__;
const ROOT = new URL('./', self.location).href;
const KNOWN = new Set(FILES.map(f => new URL(f, ROOT).href));

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
// o endereço github.io é dividido com outros projetos: só mexe nos caches deste
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'go') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url); u.search = ''; u.hash = '';
  const key = u.href === ROOT + 'index.html' ? ROOT : u.href;
  if (!KNOWN.has(key)) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(key)).then(r => r || fetch(e.request)));
});

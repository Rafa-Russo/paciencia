/* Offline: guarda todos os arquivos do jogo na instalação e responde sempre do cache, para nunca misturar versões.
   tools/build-web.js troca a versão (hash do conteúdo) e a lista. */
'use strict';
const PREFIX = 'paciencia-web-', CACHE = PREFIX + 'e073894e727a';
const FILES = ["21-art.js","21.js","amigos.js","app.js","apple-touch-icon.png","fonts/LICENSE.txt","fonts/placa.woff2","icon-192.png","icon-512.png","icon-maskable-512.png","icons.js","img/feltro-azul.webp","img/feltro.webp","img/madeira.webp","./","manifest.webmanifest","mesa.css","mesa.js","mesa21.js","net/21-net.js","net/box-url.js","net/box.js","net/core.js","net/deck.js","net/friends.js","net/mp.js","net/nearby.js","net/poker-net.js","net/rtc.js","net/secure.js","net/session.js","net/speed-net.js","net/table.js","net/truco-net.js","poker.js","robos.js","speed.js","truco.js","vendor/estrategia-21.js","vendor/poker-forca.js","vendor/qr.js","vendor/ristretto.js","vendor/toranpu.js","version.js","web.js"];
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

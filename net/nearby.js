/* Transporte "perto": ponte para o plugin nativo Nearby (android/.../NearbyPlugin.java).
   Converte cada conexão do Nearby no "link" da sessão. Tudo que vem do plugin é revalidado aqui. */
(function (root) {
  'use strict';
  const C = root.PacNetCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { NetError, V } = C;
  const MAX_FRAME = 4096, MAX_ROOMS = 32;
  const idOk = V.str(64, /^[A-Za-z0-9_-]+$/), nameOk = V.str(24);

  /** Plugin nativo, se o app está rodando no Android com ele registrado. Injetável nos testes. */
  let plugin = null;
  function getPlugin() {
    if (plugin) return plugin;
    const Cap = root.Capacitor;
    if (!Cap || !Cap.isNativePlatform || !Cap.isNativePlatform()) return null;
    plugin = (Cap.Plugins && Cap.Plugins.Nearby) || (Cap.registerPlugin ? Cap.registerPlugin('Nearby') : null);
    return plugin;
  }
  const available = () => !!getPlugin();

  let handler = null, listening = null;
  async function listen() {
    if (listening) return listening;
    const P = getPlugin(); if (!P) throw new NetError('unsupported', 'Nearby indisponível');
    listening = P.addListener('nearby', e => { if (handler) { try { handler(e); } catch (x) { if (typeof console !== 'undefined') console.error('[nearby]', x); } } });
    return listening;
  }

  /** Confere Play Services, permissões e Bluetooth. Pede permissão se faltar. Devolve 'ok' ou o motivo. */
  async function prepare() {
    const P = getPlugin(); if (!P) return 'unsupported';
    let st = await P.status();
    if (!st.playServices) return 'no-play';
    if (!st.permissions) { const r = await P.requestPerms(); if (!r || !r.granted) return 'denied'; st = await P.status(); }
    if (!st.bluetooth) { const r = await P.enableBluetooth(); if (!r || !r.enabled) return 'bt-off'; }
    if (st.location === false) return 'loc-off';
    return 'ok';
  }
  const openSettings = screen => { const P = getPlugin(); return P ? P.openSettings({ screen }) : Promise.resolve(); };
  /** Erro do plugin -> NetError. O número do Nearby vai em `detail`, para a tela dizer o que houve. */
  function pluginError(e) {
    const x = new NetError('transport', 'Nearby');
    const m = /^NB_(-?\d{1,6})$/.exec((e && e.code) || '');
    x.detail = m ? m[1] : String((e && e.code) || 'plugin').replace(/[^A-Z_]/g, '').slice(0, 24);
    return x;
  }

  /** Operações no plugin em fila: um "parar" atrasado de uma tentativa velha não derruba a nova. */
  let opQueue = Promise.resolve();
  const queued = fn => { const p = opQueue.then(fn); opQueue = p.catch(() => {}); return p; };
  let current = null;           // roteador ativo; só ele recebe eventos

  /** Liga as conexões do plugin a links. `onLink(link, id)` é chamado quando uma conexão abre.
      No modo convidado (onRooms definido), só a conexão que nós pedimos vira link. */
  function makeRouter(onLink, onRooms, onFailed) {
    const links = new Map(), rooms = new Map(), r = { links, rooms, wanted: null };
    const P = getPlugin();
    const kill = (id) => {
      const L = links.get(id); if (!L) return;
      links.delete(id); L._closed = true;
      const f = L.onclose; L.onclose = null; L.onmessage = null;
      if (f) f();
    };
    handler = (e) => {
      if (!e || typeof e.type !== 'string') return;
      if (e.type === 'stopped') { if (r.onStopped) r.onStopped(); return; }   // app foi para segundo plano sem partida
      let id; try { id = idOk(e.id); } catch (x) { return; }
      switch (e.type) {
        case 'found': {
          if (!onRooms) return;
          let name; try { name = nameOk(e.name); } catch (x) { return; }
          // cheia: sai a mais antiga. Quem anuncia 32 salas falsas ainda consegue empurrar a real; é como interferir no rádio
          if (!rooms.has(id) && rooms.size >= MAX_ROOMS) rooms.delete(rooms.keys().next().value);
          rooms.set(id, name); onRooms([...rooms].map(([i, n]) => ({ id: i, name: n })));
          return;
        }
        case 'lost':
          if (onRooms && rooms.delete(id)) onRooms([...rooms].map(([i, n]) => ({ id: i, name: n })));
          return;
        case 'connected': {
          if (links.has(id)) return;
          if (onRooms && id !== r.wanted) { P.disconnect({ id }).catch(() => {}); return; }   // convidado só aceita a que pediu
          if (!onRooms && links.size >= r.maxLinks) { P.disconnect({ id }).catch(() => {}); return; }   // teto próprio, além do plugin e da sessão
          const L = { onmessage: null, onclose: null, _closed: false };
          L.send = (bytes) => {
            if (L._closed) throw new NetError('transport', 'conexão fechada');
            if (!C.isBytes(bytes) || !bytes.length || bytes.length > MAX_FRAME) throw new NetError('protocol', 'quadro inválido');
            P.send({ id, data: C.b64u(bytes) }).catch(() => { P.disconnect({ id }).catch(() => {}); kill(id); });
          };
          L.close = () => { if (L._closed) return; P.disconnect({ id }).catch(() => {}); kill(id); };
          links.set(id, L);
          onLink(L, id);
          return;
        }
        case 'data': {
          const L = links.get(id); if (!L) return;
          let bytes;
          try { bytes = C.unb64u(e.data, MAX_FRAME); } catch (x) { L.close(); return; }
          if (!bytes.length) { L.close(); return; }
          if (L.onmessage) L.onmessage(bytes);
          return;
        }
        case 'failed':
          kill(id);
          if (onFailed && id === r.wanted) { r.wanted = null; onFailed(id); }
          return;
        case 'disconnected': kill(id); return;
        default: return;
      }
    };
    r.closeAll = () => { for (const id of [...links.keys()]) { P.disconnect({ id }).catch(() => {}); kill(id); } };
    r.handler = handler;
    return r;
  }

  function host(o) {
    return queued(async () => {
      const P = getPlugin(); if (!P) throw new NetError('unsupported', 'Nearby indisponível');
      await listen();
      const r = makeRouter(o.onLink, null, null); r.onStopped = o.onStopped; r.maxLinks = o.maxPeers; current = r;
      try { await P.startHost({ name: o.name, maxPeers: o.maxPeers, group: !!o.group }); }
      catch (e) { if (current === r) { current = null; handler = null; } throw pluginError(e); }
      return { stop: () => stop(r), door: open => queued(async () => { if (current === r) await P.setDoor({ open }).catch(() => {}); }) };
    });
  }
  function discover(o) {
    return queued(async () => {
      const P = getPlugin(); if (!P) throw new NetError('unsupported', 'Nearby indisponível');
      await listen();
      const r = makeRouter(o.onLink, o.onRooms, o.onFailed); r.onStopped = o.onStopped; current = r;
      try { await P.startDiscovery({ name: o.name, group: !!o.group }); }
      catch (e) { if (current === r) { current = null; handler = null; } throw pluginError(e); }
      return {
        stop: () => stop(r),
        connect: async (id) => {
          idOk(id); if (!r.rooms.has(id)) throw new NetError('protocol', 'sala desconhecida');
          if (r.wanted) throw new NetError('protocol', 'já conectando');
          r.wanted = id;
          try { await P.connect({ id }); } catch (e) { r.wanted = null; throw pluginError(e); }
        },
      };
    });
  }
  /** Para uma tentativa. Se outra já começou depois, só fecha as conexões desta e não mexe no plugin. */
  function stop(r) {
    return queued(async () => {
      const P = getPlugin();
      if (r) r.closeAll();
      if (r && current !== r) return;
      current = null; handler = null;
      if (P) await P.stop().catch(() => {});
    });
  }

  root.PacNearby = Object.freeze({ available, prepare, openSettings, host, discover, stop: () => stop(null), _setPlugin: p => { plugin = p; listening = null; handler = null; } });
  if (typeof module !== 'undefined') module.exports = root.PacNearby;
})(typeof window !== 'undefined' ? window : globalThis);

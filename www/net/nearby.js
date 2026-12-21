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
    if (!st.bluetooth) return 'bt-off';
    return 'ok';
  }
  const openBluetoothSettings = () => { const P = getPlugin(); return P ? P.openBluetoothSettings() : Promise.resolve(); };

  /** Liga as conexões do plugin a links. `onLink(link, id)` é chamado quando uma conexão abre. */
  function makeRouter(onLink, onRooms) {
    const links = new Map(), rooms = new Map();
    const P = getPlugin();
    const kill = (id) => {
      const L = links.get(id); if (!L) return;
      links.delete(id); L._closed = true;
      const f = L.onclose; L.onclose = null; L.onmessage = null;
      if (f) f();
    };
    handler = (e) => {
      if (!e || typeof e.type !== 'string') return;
      let id; try { id = idOk(e.id); } catch (x) { return; }
      switch (e.type) {
        case 'found': {
          if (!onRooms) return;
          let name; try { name = nameOk(e.name); } catch (x) { return; }
          if (!rooms.has(id) && rooms.size >= MAX_ROOMS) return;
          rooms.set(id, name); onRooms([...rooms].map(([i, n]) => ({ id: i, name: n })));
          return;
        }
        case 'lost':
          if (onRooms && rooms.delete(id)) onRooms([...rooms].map(([i, n]) => ({ id: i, name: n })));
          return;
        case 'connected': {
          if (links.has(id)) return;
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
        case 'failed': case 'disconnected': kill(id); return;
        default: return;
      }
    };
    return { links, rooms, closeAll() { for (const id of [...links.keys()]) { P.disconnect({ id }).catch(() => {}); kill(id); } } };
  }

  async function host(o) {
    const P = getPlugin(); if (!P) throw new NetError('unsupported', 'Nearby indisponível');
    await listen();
    const r = makeRouter(o.onLink, null);
    try { await P.startHost({ name: o.name, maxPeers: o.maxPeers }); }
    catch (e) { handler = null; throw new NetError('transport', (e && e.code) || 'ADVERTISE_FAILED'); }
    return { stop: () => stop(r) };
  }
  async function discover(o) {
    const P = getPlugin(); if (!P) throw new NetError('unsupported', 'Nearby indisponível');
    await listen();
    const r = makeRouter(o.onLink, o.onRooms);
    try { await P.startDiscovery({ name: o.name }); }
    catch (e) { handler = null; throw new NetError('transport', (e && e.code) || 'DISCOVERY_FAILED'); }
    return {
      stop: () => stop(r),
      connect: async (id) => {
        idOk(id); if (!r.rooms.has(id)) throw new NetError('protocol', 'sala desconhecida');
        try { await P.connect({ id }); } catch (e) { throw new NetError('transport', (e && e.code) || 'CONNECT_FAILED'); }
      },
    };
  }
  async function stop(r) {
    const P = getPlugin();
    if (r) r.closeAll();
    handler = null;
    if (P) await P.stop().catch(() => {});
  }

  root.PacNearby = Object.freeze({ available, prepare, openBluetoothSettings, host, discover, stop: () => stop(null), _setPlugin: p => { plugin = p; listening = null; handler = null; } });
  if (typeof module !== 'undefined') module.exports = root.PacNearby;
})(typeof window !== 'undefined' ? window : globalThis);

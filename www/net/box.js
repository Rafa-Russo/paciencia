/* Caixa de correio do convite: leva a resposta do convidado ao anfitrião sem um segundo link (servidor em worker/).
   É só um atalho. Qualquer falha aqui devolve o convite ao caminho dos dois links, e nada do que vem da caixa é
   confiável: a resposta passa pelos mesmos filtros de uma resposta colada, pelo pareamento e pelos emojis.

   Do segredo do convite (psk) saem, por HKDF, o código da caixa, a chave de resposta e a chave que cifra a resposta.
   A chave de leitura é sorteada pelo anfitrião e não vai no convite: quem tem o link responde, mas não lê a caixa.
   O formato do convite não muda: app antigo ignora a caixa e continua no segundo link. */
(function (root) {
  'use strict';
  const C = root.PacNetCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { NetError, b64u, utf8, concat } = C;
  const REQ_MS = 5000;             // teto de cada pedido
  const POLL_MS = 2000;            // nos primeiros FAST_MS; depois, POLL_SLOW_MS
  const POLL_SLOW_MS = 4000;
  const FAST_MS = 2 * 60 * 1000;
  const MAX_ANSWER = 5000, MAX_BODY = 600 * 1024;

  async function keys(psk, id) {
    const S = root.crypto.subtle;
    const base = await S.importKey('raw', psk.slice(), 'HKDF', false, ['deriveBits']);
    const d = async (label, n) => new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: id.slice(), info: utf8('pac-box/1 ' + label) }, base, n * 8));
    const [box, write, enc] = await Promise.all([d('box', 16), d('write', 32), d('enc', 32)]);
    return { box: b64u(box), write: b64u(write), aes: await S.importKey('raw', enc, 'AES-GCM', false, ['encrypt', 'decrypt']) };
  }
  const hash = async s => b64u(new Uint8Array(await root.crypto.subtle.digest('SHA-256', utf8(s))));
  /** `at` amarra a mensagem ao lugar e ao sentido: quem opera o servidor não a reaproveita em outro. */
  async function seal(k, code, at) {
    const iv = C.randomBytes(12);
    return concat(iv, new Uint8Array(await root.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(k.box + (at || '')) }, k.aes, utf8(code))));
  }
  async function unseal(k, b, at) {
    if (b.length < 29 || b.length > MAX_ANSWER) throw new NetError('protocol', 'resposta da caixa com tamanho inválido');
    try { return C.fromUtf8(new Uint8Array(await root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: utf8(k.box + (at || '')) }, k.aes, b.slice(12)))); }
    catch (e) { throw new NetError('crypto', 'resposta da caixa não abre'); }
  }

  /* Link de grupo: "PAC2." + base64url( 02 | id(16) | psk(32) | SHA256(chave de quem criou)(32) | hora(4) ). Não leva endereço de rede de ninguém. */
  const ROOM_MS = 2500, GROUP_AGE_S = 60 * 60;
  const JOIN_MS = 90 * 1000;       // quanto quem entra pelo link de grupo espera; o mesmo prazo do pedido no Worker (ASK_TTL)
  function groupCode(id, psk, hR) { const t = new Uint8Array(4); new DataView(t.buffer).setUint32(0, Math.floor(Date.now() / 1000)); return 'PAC2.' + b64u(concat(new Uint8Array([2]), id, psk, hR, t)); }
  function readGroup(text) {
    const all = (typeof text === 'string' && text.length < 9000 && text.match(/PAC2\.[A-Za-z0-9_-]+/g)) || []; if (all.length !== 1) throw new NetError('protocol', 'nenhum convite de mesa no texto');
    const b = C.unb64u(all[0].slice(5), 85); if (b.length !== 85 || b[0] !== 2) throw new NetError('version', 'convite de outra versão');
    const age = Date.now() / 1000 - new DataView(b.buffer, 81, 4).getUint32(0); if (age > GROUP_AGE_S || age < -600) throw new NetError('expired', 'convite vencido');
    return { id: b.slice(1, 17), psk: b.slice(17, 49), hR: b.slice(49, 81) };
  }

  /** o.url: endereço do Worker ('' desliga); o.fetch e o.timers: injetáveis nos testes. */
  function create(o) {
    const url = o.url || '', doFetch = o.fetch || ((...a) => root.fetch(...a)), T = o.timers || {};
    const setT = T.setTimeout || ((f, ms) => setTimeout(f, ms)), clearT = T.clearTimeout || (t => clearTimeout(t)), now = T.now || (() => Date.now());
    const call = (method, path, bearer, body) => ask(method, 'box/' + path, bearer, body);
    /** Lê até MAX_BODY: resposta gigante (ou comprimida para virar gigante) é cortada no caminho. */
    async function limited(r) {
      const rd = r.body.getReader(), parts = []; let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) return concat(...parts); n += value.length; if (n > MAX_BODY) { rd.cancel().catch(() => {}); throw new Error('grande demais'); } parts.push(value); }
    }
    async function ask(method, path, bearer, body) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), REQ_MS);
      try {
        const r = await doFetch(url + '/v1/' + path, { method, body, signal: ac.signal, headers: bearer ? { Authorization: 'Bearer ' + bearer } : {}, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' });
        const data = r.status === 200 ? await limited(r) : null;
        return { status: r.status, data };
      } catch (e) { throw new NetError('transport', 'caixa fora do ar'); }
      finally { clearTimeout(t); }
    }
    /** PUT que insiste enquanto a caixa recusa por excesso (429), falha ou está sem rede. Devolve o último status (0: sem rede). go() diz se ainda vale a pena. */
    async function insist(path, bearer, body, go) {
      for (let n = 0; ; n++) {
        let st = 0; try { st = (await ask('PUT', path, bearer, body)).status; } catch (e) { /* sem rede */ }
        if (st !== 0 && st !== 429 && st < 500) return st;
        await new Promise(ok => setT(ok, Math.min(10000, 2000 * (n + 1)))); if (!go()) return st;
      }
    }
    return {
      enabled: !!url, ask,
      /** Dono da mesa: abre a sala do link de grupo. */
      async openRoom(psk, id) {
        const k = await keys(psk, id), own = b64u(C.randomBytes(32)), w = await hash(k.write), make = () => ask('PUT', 'room/' + k.box, own, JSON.stringify({ w }));
        const r = await make(); if (r.status !== 201) throw new NetError('transport', 'sala não criada: ' + r.status);
        let stopped = false, paused = false, timer = null, born = now(), fails = 0, on = null, lost = null; const seen = new Set();
        const next = () => { if (!stopped && !paused && timer === null) timer = setT(look, ROOM_MS * Math.min(4, 1 + fails)); };
        const look = async () => {
          timer = null; if (stopped || paused) return; let g = { status: 0 };
          try { if (now() - born > 4 * 60 * 1000) { await make(); born = now(); } g = await ask('GET', 'room/' + k.box, own); } catch (e) { /* sem rede: tenta de novo */ }
          if (stopped) return;
          if (g.status === 404) { h.stop(); lost(); return; }
          fails = g.status === 200 ? 0 : fails + 1; if (fails > 8) { h.stop(); lost(); return; }
          if (g.status === 200) {
            let l = []; try { l = JSON.parse(C.fromUtf8(g.data)); } catch (e) { /* resposta estranha: ignora */ }
            for (const x of Array.isArray(l) ? l.slice(0, 8) : []) {
              if (!x || typeof x.s !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(x.s) || typeof x.d !== 'string' || seen.has(x.s)) continue; seen.add(x.s);
              let text; try { text = await unseal(k, C.unb64u(x.d, MAX_ANSWER), ' ask ' + x.s); } catch (e) { continue; }                                     // pedido de quem não tem o link
              // o pedido só é lido uma vez: se a resposta não sair, quem pediu fica esperando à toa. 409: já tinha chegado, a confirmação é que se perdeu
              const end = now() + JOIN_MS;
              on(text, async code => [201, 409].includes(await insist(`room/${k.box}/reply/${x.s}`, own, await seal(k, code, ' reply ' + x.s), () => !stopped && now() < end)));
            }
          }
          next();
        };
        const h = {
          watch(onAsk, onLost) { on = onAsk; lost = onLost; next(); },
          /** Fecha a porta por um tempo (a partida vai começar), ou abre de novo. */
          pause(p) { paused = p; if (p) { if (timer !== null) { clearT(timer); timer = null; } } else { fails = 0; next(); } },
          stop() { if (stopped) return; stopped = true; if (timer !== null) clearT(timer); timer = null; ask('DELETE', 'room/' + k.box, own).catch(() => {}); },
        };
        return h;
      },
      /** Convidado: deixa o pedido na sala e espera a resposta. token.cancel desiste. */
      async askRoom(psk, id, code, token) {
        const k = await keys(psk, id), end = now() + JOIN_MS; let off = false; if (token) token.cancel = () => { off = true; };
        for (let turn = 0; turn < 4 && !off; turn++) {                                    // pedido empurrado para fora por uma enxurrada: tenta de novo
          const slot = b64u(C.randomBytes(16)), path = `room/${k.box}/ask/${slot}`, st = await insist(path, k.write, await seal(k, code, ' ask ' + slot), () => !off && now() < end);
          if (off) break; if (st === 404) throw new NetError('expired', 'a mesa fechou'); if (st !== 201 && st !== 409) throw new NetError('transport', 'pedido recusado: ' + st);
          while (!off && now() < end) {
            await new Promise(ok => setT(ok, 1500)); let g; try { g = await ask('GET', path, k.write); } catch (e) { continue; }
            if (g.status === 200) return unseal(k, g.data, ' reply ' + slot); if (g.status === 404) break;
          }
        }
        throw new NetError(off ? 'closed' : 'timeout', 'sem resposta da mesa');
      },
      /** Anfitrião: cria a caixa. Lança se não der. */
      async open(psk, id) {
        const k = await keys(psk, id), read = b64u(C.randomBytes(32));
        const r = await call('PUT', k.box, null, JSON.stringify({ r: await hash(read), w: await hash(k.write) }));
        if (r.status !== 201) throw new NetError('transport', 'caixa não criada: ' + r.status);
        let stopped = false, timer = null, busy = false;
        const visible = () => { if (root.document && root.document.visibilityState === 'visible') h._poke(); };
        const h = {
          /** Procura a resposta até achar, a caixa sumir (onLost) ou stop(). */
          watch(onAnswer, onLost) {
            const t0 = now();
            const again = slow => { if (!stopped) timer = setT(look, slow || now() - t0 > FAST_MS ? POLL_SLOW_MS : POLL_MS); };
            const look = async () => {
              if (stopped || busy) return;
              busy = true; if (timer !== null) { clearT(timer); timer = null; }
              let g, err = null, text;
              try { g = await call('GET', k.box, read); } catch (e) { g = { status: 0 }; }
              if (g.status === 200) { try { text = await unseal(k, g.data); } catch (e) { err = e; } }
              busy = false;
              if (stopped) return;
              if (g.status === 200) { h.stop(); if (err) onLost(err); else onAnswer(text); }
              else if (g.status === 404) { h.stop(); onLost(new NetError('closed', 'caixa sumiu')); }
              else again(g.status !== 204);       // sem rede ou no limite: tenta mais devagar
            };
            h._poke = look;
            // de volta do WhatsApp: olha na hora, sem esperar o próximo intervalo
            if (root.document) root.document.addEventListener('visibilitychange', visible);
            again(false);
          },
          _poke() {},
          /** Para de procurar e apaga a caixa. */
          stop() {
            if (stopped) return; stopped = true;
            if (timer !== null) { clearT(timer); timer = null; }
            if (root.document) root.document.removeEventListener('visibilitychange', visible);
            call('DELETE', k.box, read).catch(() => {});      // se falhar, a caixa vence sozinha
          },
        };
        return h;
      },
      /** Convidado: deixa a resposta. true se a caixa aceitou; false manda usar o segundo link. */
      async answer(psk, id, code) {
        try { const k = await keys(psk, id); return (await call('PUT', k.box + '/answer', k.write, await seal(k, code))).status === 201; }
        catch (e) { return false; }
      },
    };
  }

  root.PacBox = Object.freeze({ create, keys, seal, unseal, groupCode, readGroup });
  if (typeof module !== 'undefined') module.exports = root.PacBox;
})(typeof window !== 'undefined' ? window : globalThis);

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
  const MAX_ANSWER = 5000;

  async function keys(psk, id) {
    const S = root.crypto.subtle;
    const base = await S.importKey('raw', psk.slice(), 'HKDF', false, ['deriveBits']);
    const d = async (label, n) => new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: id.slice(), info: utf8('pac-box/1 ' + label) }, base, n * 8));
    const [box, write, enc] = await Promise.all([d('box', 16), d('write', 32), d('enc', 32)]);
    return { box: b64u(box), write: b64u(write), aes: await S.importKey('raw', enc, 'AES-GCM', false, ['encrypt', 'decrypt']) };
  }
  const hash = async s => b64u(new Uint8Array(await root.crypto.subtle.digest('SHA-256', utf8(s))));
  async function seal(k, code) {
    const iv = C.randomBytes(12);
    return concat(iv, new Uint8Array(await root.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(k.box) }, k.aes, utf8(code))));
  }
  async function unseal(k, b) {
    if (b.length < 29 || b.length > MAX_ANSWER) throw new NetError('protocol', 'resposta da caixa com tamanho inválido');
    try { return C.fromUtf8(new Uint8Array(await root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: utf8(k.box) }, k.aes, b.slice(12)))); }
    catch (e) { throw new NetError('crypto', 'resposta da caixa não abre'); }
  }

  /** o.url: endereço do Worker ('' desliga); o.fetch e o.timers: injetáveis nos testes. */
  function create(o) {
    const url = o.url || '', doFetch = o.fetch || ((...a) => root.fetch(...a)), T = o.timers || {};
    const setT = T.setTimeout || ((f, ms) => setTimeout(f, ms)), clearT = T.clearTimeout || (t => clearTimeout(t)), now = T.now || (() => Date.now());
    async function call(method, path, bearer, body) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), REQ_MS);
      try {
        const r = await doFetch(url + '/v1/box/' + path, { method, body, signal: ac.signal, headers: bearer ? { Authorization: 'Bearer ' + bearer } : {}, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' });
        const data = r.status === 200 ? new Uint8Array(await r.arrayBuffer()) : null;
        return { status: r.status, data };
      } catch (e) { throw new NetError('transport', 'caixa fora do ar'); }
      finally { clearTimeout(t); }
    }
    return {
      enabled: !!url,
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

  root.PacBox = Object.freeze({ create, keys, seal, unseal });
  if (typeof module !== 'undefined') module.exports = root.PacBox;
})(typeof window !== 'undefined' ? window : globalThis);

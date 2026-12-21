/* Transporte "longe": WebRTC direto entre os dois celulares, com o convite trocado pelo WhatsApp (copiar e colar).
   Nenhum servidor nosso. Servidores STUN públicos só respondem a cada celular qual é o próprio endereço público;
   não veem nem repassam nada da partida. Sem relay (TURN): se a rede não deixa conexão direta, o app avisa.

   Convite (anfitrião -> convidado):  "PAC1." + base64url( 01 01 | id(16) | psk(32) | SHA256(eR)(32) | SDP comprimido )
   Resposta (convidado -> anfitrião): "PAC1." + base64url( 01 02 | id(16) | SDP comprimido )
   O psk e a chave do anfitrião amarram o pareamento a quem recebeu o convite (ver secure.js).
   A resposta não leva segredo: quem a forjar ainda precisa passar pelo pareamento com psk e pelos emojis. */
(function (root) {
  'use strict';
  const C = root.PacNetCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { NetError, fail, concat, b64u, unb64u, isBytes } = C;

  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  const KIND = { offer: 1, answer: 2 };
  const MAX_CODE = 6000;          // caracteres do código colado
  const MAX_SDP = 8000;           // SDP descomprimido
  const MAX_DC_BUFFER = 256 * 1024;
  const MAX_FRAME = 4096;
  const GATHER_MS = 5000;
  const OPEN_MS = 30000;
  const MAX_CANDIDATES = 6;              // endereços aceitos num SDP (o nosso também é cortado)
  const INVITE_MAX_AGE_S = 15 * 60;      // convite mais velho que isso é recusado por quem recebe
  const INVITE_FUTURE_S = 10 * 60;       // tolerância para relógios adiantados

  /* ---------- compressão com limite (bomba de descompressão não passa) ---------- */
  async function deflate(bytes) {
    if (typeof root.CompressionStream === 'undefined') fail('unsupported', 'compressão indisponível');
    const s = new Blob([bytes]).stream().pipeThrough(new root.CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function inflate(bytes, max) {
    if (typeof root.DecompressionStream === 'undefined') fail('unsupported', 'descompressão indisponível');
    const reader = new Blob([bytes]).stream().pipeThrough(new root.DecompressionStream('deflate-raw')).getReader();
    const parts = []; let n = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > max) { reader.cancel().catch(() => {}); fail('protocol', 'convite grande demais'); }
        parts.push(value);
      }
    } catch (e) { if (e instanceof NetError) throw e; throw new NetError('protocol', 'convite corrompido'); }
    return concat(...parts);
  }

  /** IPv4 público e roteável? (nada de rede local, CGNAT, loopback, documentação, multicast, reservado) */
  function publicV4(a) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
    if (!m) return false;
    const o = m.slice(1).map(Number);
    if (o.some(x => x > 255) || m.slice(1).some(x => x.length > 1 && x[0] === '0')) return false;
    const [a0, a1, a2] = o;
    if (a0 === 0 || a0 === 10 || a0 === 127 || a0 >= 224) return false;
    if (a0 === 100 && a1 >= 64 && a1 <= 127) return false;              // CGNAT
    if (a0 === 169 && a1 === 254) return false;                         // link-local
    if (a0 === 172 && a1 >= 16 && a1 <= 31) return false;
    if (a0 === 192 && a1 === 168) return false;
    if (a0 === 192 && a1 === 0 && (a2 === 0 || a2 === 2)) return false;
    if (a0 === 198 && (a1 === 18 || a1 === 19)) return false;
    if (a0 === 198 && a1 === 51 && a2 === 100) return false;
    if (a0 === 203 && a1 === 0 && a2 === 113) return false;
    if (a0 === 192 && a1 === 88 && a2 === 99) return false;              // relay 6to4 (obsoleto)
    return true;
  }
  /** IPv6 global unicast (2000::/3), interpretado por completo: nada de IPv4 embutido, 6to4 ou documentação. */
  function publicV6(a) {
    if (!/^[0-9a-f:]+$/.test(a) || a.length > 39) return false;
    const halves = a.split('::');
    if (halves.length > 2) return false;
    const part = h => (h === '' ? [] : h.split(':'));
    const left = part(halves[0]), right = halves.length === 2 ? part(halves[1]) : [];
    if ([...left, ...right].some(g => !/^[0-9a-f]{1,4}$/.test(g))) return false;
    const fill = halves.length === 2 ? 8 - left.length - right.length : 0;
    if (halves.length === 2 ? fill < 1 : left.length !== 8) return false;
    const g = [...left, ...Array(fill).fill('0'), ...right].map(x => parseInt(x, 16));
    if (g[0] < 0x2000 || g[0] > 0x3fff) return false;                    // só 2000::/3
    if (g[0] === 0x2001 && g[1] === 0x0db8) return false;                // documentação
    if (g[0] === 0x2002) return false;                                   // 6to4 (IPv4 embutido)
    if (g[0] === 0x2001 && g[1] < 0x200) return false;                   // 2001::/23: Teredo, benchmarking, ORCHID
    if (g[0] === 0x3fff && g[1] < 0x1000) return false;                  // 3fff::/20: documentação (RFC 9637)
    return true;
  }
  const MDNS = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.local$/;
  /**
   * Limpa os candidatos (endereços) de um SDP. Sem isso, um convite forjado faria o celular de quem cola mandar
   * pacotes para endereços escolhidos pelo atacante: rede local, outros aparelhos, serviços na internet.
   *  - host: só nomes mDNS que o próprio WebRTC gera (o IP local nunca aparece em claro);
   *  - srflx: só IP público (IPv4 roteável ou IPv6 global), no máximo 2;
   *  - só UDP, componente 1, porta 1024..65535; nada de relay/prflx/TCP; no máximo MAX_CANDIDATES no total.
   * O mesmo filtro corta o nosso SDP antes de virar convite (menos endereços nossos vão na mensagem).
   */
  function sanitizeSdp(sdp) {
    const lines = sdp.split('\r\n'), out = []; let kept = 0, srflx = 0;
    for (const ln of lines) {
      // toda linha é "x=valor" (ou a vazia do fim); qualquer menção a candidato fora do formato exato é descartada
      if (ln !== '' && !/^[a-z]=/.test(ln)) fail('protocol', 'linha de SDP fora do formato');
      if (!ln.startsWith('a=candidate:')) {
        if (/candidate/i.test(ln)) {
          if (!ln.startsWith('a=')) fail('protocol', 'linha estrutural com "candidate"');
          continue;                                          // atributo com cara de candidato fora do formato: some
        }
        out.push(ln); continue;
      }
      const f = ln.slice(12).split(' ');
      // a=candidate:<foundation> <component> <transport> <priority> <address> <port> typ <type> ...
      if (f.length < 8 || f[1] !== '1' || f[2].toLowerCase() !== 'udp' || f[6] !== 'typ') continue;
      if (!/^\d{4,5}$/.test(f[5]) || +f[5] < 1024 || +f[5] > 65535) continue;
      const addr = f[4].toLowerCase(), typ = f[7];
      let ok = false;
      if (typ === 'host') ok = MDNS.test(f[4]);              // exatamente como o WebRTC gera (minúsculas)
      else if (typ === 'srflx' && srflx < 2) { ok = publicV4(addr) || publicV6(addr); if (ok) srflx++; }
      if (ok && kept < MAX_CANDIDATES) { out.push(ln); kept++; }
    }
    return out.join('\r\n');
  }
  /** SDP aceitável: ASCII imprimível com CRLF, começa com v=0, tem impressão digital DTLS, nada de mídia. */
  function checkSdp(sdp) {
    if (typeof sdp !== 'string' || sdp.length < 20 || sdp.length > MAX_SDP) fail('protocol', 'SDP com tamanho inválido');
    if (!sdp.startsWith('v=0\r\n')) fail('protocol', 'SDP sem v=0');
    if (/[^\x20-\x7e\r\n]/.test(sdp)) fail('protocol', 'SDP com caractere inválido');
    // só CRLF: um \n ou \r solto esconderia uma linha do filtro (o parser do WebRTC também quebra em \n)
    if (/\r(?!\n)|(?<!\r)\n/.test(sdp)) fail('protocol', 'SDP com quebra de linha solta');
    if (!/\r\na=fingerprint:sha-256 [0-9A-F:]{95}\r\n/.test(sdp)) fail('protocol', 'SDP sem impressão digital');
    if (/\r\nm=(audio|video)/.test(sdp)) fail('protocol', 'SDP com mídia');
    if (!/\r\nm=application /.test(sdp)) fail('protocol', 'SDP sem canal de dados');
    if ((sdp.match(/\r\nm=/g) || []).length !== 1) fail('protocol', 'SDP com mais de uma seção');
    const clean = sanitizeSdp(sdp);
    if (!/\r\nm=application /.test(clean)) fail('protocol', 'SDP sem canal de dados depois da limpeza');
    return clean;
  }

  /* ---------- código do convite ---------- */
  async function encodeCode(o) {
    const sdp = C.utf8(checkSdp(o.sdp));
    const z = await deflate(sdp);
    let head;
    if (o.kind === 'offer') {
      if (!isBytes(o.id) || o.id.length !== 16 || !isBytes(o.psk) || o.psk.length !== 32 || !isBytes(o.hR) || o.hR.length !== 32) fail('protocol', 'convite incompleto');
      const ts = new Uint8Array(4); new DataView(ts.buffer).setUint32(0, Math.floor((o.now || Date.now()) / 1000));
      head = concat(new Uint8Array([1, KIND.offer]), o.id, o.psk, o.hR, ts);
    } else if (o.kind === 'answer') {
      if (!isBytes(o.id) || o.id.length !== 16) fail('protocol', 'resposta incompleta');
      head = concat(new Uint8Array([1, KIND.answer]), o.id);
    } else fail('protocol', 'tipo de código');
    return 'PAC1.' + b64u(concat(head, z));
  }
  /** Acha o código num texto colado (pode vir com a mensagem do WhatsApp em volta) e decodifica com todas as checagens. */
  async function decodeCode(text, expectKind, nowMs) {
    if (typeof text !== 'string' || text.length > MAX_CODE + 2000) fail('protocol', 'texto grande demais');
    const all = text.match(/PAC1\.[A-Za-z0-9_-]+/g) || [];
    if (all.length !== 1) fail('protocol', all.length ? 'mais de um código no texto' : 'nenhum código no texto');
    const s = all[0].slice(5);
    if (s.length > MAX_CODE) fail('protocol', 'código grande demais');
    const b = unb64u(s, MAX_CODE);
    if (b.length < 2 || b[0] !== 1) fail('version', 'código de outra versão do app');
    const kind = b[1] === KIND.offer ? 'offer' : b[1] === KIND.answer ? 'answer' : null;
    if (!kind) fail('protocol', 'tipo de código desconhecido');
    if (expectKind && kind !== expectKind) fail('protocol', kind === 'offer' ? 'isso é um convite, não uma resposta' : 'isso é uma resposta, não um convite');
    let o = 2;
    const take = n => { if (o + n > b.length) fail('protocol', 'código cortado'); const r = b.slice(o, o + n); o += n; return r; };
    const out = { kind, id: take(16) };
    if (kind === 'offer') {
      out.psk = take(32); out.hR = take(32);
      const ts = new DataView(take(4).buffer).getUint32(0), now = Math.floor((nowMs || Date.now()) / 1000);
      if (now - ts > INVITE_MAX_AGE_S) fail('expired', 'convite vencido');
      if (ts - now > INVITE_FUTURE_S) fail('expired', 'convite com data no futuro');
    }
    const rest = b.slice(o);
    if (rest.length < 8) fail('protocol', 'código cortado');
    out.sdp = checkSdp(C.fromUtf8(await inflate(rest, MAX_SDP)));
    return out;
  }

  /* ---------- WebRTC ---------- */
  function rtcAvailable() { return typeof root.RTCPeerConnection === 'function'; }
  function newPc() {
    if (!rtcAvailable()) fail('unsupported', 'WebRTC indisponível');
    const pc = new root.RTCPeerConnection({ iceServers: ICE, iceCandidatePoolSize: 0, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    // canal pré-combinado (id 0): o outro lado não consegue abrir canais extras que a gente aceitaria
    const dc = pc.createDataChannel('pac', { negotiated: true, id: 0, ordered: true });
    pc.ondatachannel = e => { try { e.channel.close(); } catch (x) { /* nada */ } };
    return { pc, dc };
  }
  /** Espera juntar os candidatos (endereços) ou o tempo acabar; devolve o SDP final. */
  function gathered(pc, ms) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') return resolve();
      const t = setTimeout(done, ms || GATHER_MS);
      function done() { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', chk); resolve(); }
      function chk() { if (pc.iceGatheringState === 'complete') done(); }
      pc.addEventListener('icegatheringstatechange', chk);
    }).then(() => {
      const d = pc.localDescription;
      if (!d || !d.sdp) fail('transport', 'sem descrição local');
      return d.sdp;
    });
  }
  async function makeOffer() {
    const x = newPc();
    try {
      await x.pc.setLocalDescription(await x.pc.createOffer());
      x.sdp = checkSdp(await gathered(x.pc));
      return x;
    } catch (e) { try { x.pc.close(); } catch (y) { /* nada */ } throw e instanceof NetError ? e : new NetError('transport', 'não deu para preparar a conexão'); }
  }
  async function makeAnswer(offerSdp) {
    offerSdp = checkSdp(offerSdp);                          // aplica sempre a versão LIMPA
    const x = newPc();
    try {
      await x.pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      await x.pc.setLocalDescription(await x.pc.createAnswer());
      x.sdp = checkSdp(await gathered(x.pc));
      return x;
    } catch (e) { try { x.pc.close(); } catch (y) { /* nada */ } throw e instanceof NetError ? e : new NetError('transport', 'convite não aceito pelo WebRTC'); }
  }
  async function applyAnswer(pc, answerSdp) {
    answerSdp = checkSdp(answerSdp);                        // aplica sempre a versão LIMPA
    if (pc.signalingState !== 'have-local-offer') fail('protocol', 'resposta fora de hora');
    try { await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp }); }
    catch (e) { throw new NetError('transport', 'resposta não aceita pelo WebRTC'); }
  }
  /** Promessa que resolve quando o canal abre (ou falha por tempo / conexão recusada). */
  function opened(pc, dc, ms, token) {
    return new Promise((resolve, reject) => {
      if (dc.readyState === 'open') return resolve();
      const t = setTimeout(() => { cleanup(); reject(new NetError('timeout', 'conexão direta não abriu')); }, ms || OPEN_MS);
      // fechar o pc não dispara evento: quem desiste chama token.cancel() para não deixar timer vivo
      if (token) token.cancel = () => { cleanup(); reject(new NetError('closed', 'cancelado')); };
      const onOpen = () => { cleanup(); resolve(); };
      const onState = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { cleanup(); reject(new NetError('transport', 'a rede não permitiu conexão direta')); } };
      function cleanup() { clearTimeout(t); dc.removeEventListener('open', onOpen); pc.removeEventListener('connectionstatechange', onState); }
      dc.addEventListener('open', onOpen); pc.addEventListener('connectionstatechange', onState);
    });
  }
  /** Transforma o canal aberto no "link" que a sessão usa. */
  function link(pc, dc) {
    const L = { onmessage: null, onclose: null };
    let closed = false;
    dc.binaryType = 'arraybuffer';
    const down = () => {
      if (closed) return; closed = true;
      try { dc.close(); } catch (e) { /* nada */ }
      try { pc.close(); } catch (e) { /* nada */ }
      const f = L.onclose; L.onclose = null; L.onmessage = null;
      if (f) f();
    };
    dc.onmessage = e => {
      if (closed) return;
      if (!(e.data instanceof ArrayBuffer) || e.data.byteLength === 0 || e.data.byteLength > MAX_FRAME) { down(); return; }
      if (L.onmessage) L.onmessage(new Uint8Array(e.data));
    };
    dc.onclose = down; dc.onerror = down;
    pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') down(); });
    L.send = bytes => {
      if (closed || dc.readyState !== 'open') throw new NetError('transport', 'canal fechado');
      if (dc.bufferedAmount > MAX_DC_BUFFER) throw new NetError('transport', 'canal entupido');
      dc.send(bytes);
    };
    L.close = down;
    return L;
  }

  root.PacRTC = Object.freeze({ encodeCode, decodeCode, checkSdp, sanitizeSdp, publicV4, publicV6, makeOffer, makeAnswer, applyAnswer, opened, link, rtcAvailable, deflate, inflate, ICE, LIMITS: { MAX_CODE, MAX_SDP, MAX_FRAME } });
  if (typeof module !== 'undefined') module.exports = root.PacRTC;
})(typeof window !== 'undefined' ? window : globalThis);

/* Speed em rede, protocolo simétrico (sem árbitro).

   Por que sem árbitro: na primeira versão o anfitrião ordenava as jogadas. O pentest mostrou que um anfitrião
   modificado consegue sempre "furar a fila": vê o pedido do convidado, joga antes na mesma pilha e recusa o pedido
   com uma justificativa válida. Aqui ninguém decide sozinho.

   Como funciona:
     - Cada jogador tem o próprio registro de jogadas. Cada jogada diz a CARTA, a pilha e quantas jogadas do outro
       já tinha visto ("base"). Os dois juntam os dois registros com a MESMA regra (merge) e chegam ao mesmo estado.
     - Jogada que viu a jogada do outro vem depois dela. Duas jogadas que não se viram (simultâneas):
         * se só uma ordem deixa as duas valerem, vale essa;
         * se brigam pela mesma pilha (cada uma só vale sozinha), uma moeda tirada do sorteio decide quem fica;
         * se nenhuma vale nem sozinha, as duas caem.
       LIMITE INERENTE (sem servidor): "joguei antes de ver a sua" não tem como ser verificado. Um app modificado pode
       fingir simultaneidade dentro de STALE_MS e disputar na moeda. Uma versão anterior anulava as duas jogadas nas
       disputas; o pentest mostrou que isso era pior (o trapaceiro anulava a jogada do honesto e jogava de novo na hora).
       Um robô que só reage rápido já vence quase sempre: o objetivo aqui é que a trapaça não seja pior que isso e que
       jogada ilegal, jogada em nome do outro ou resultado forjado sejam impossíveis.
     - Uma jogada que fica ilegal nessa ordem (o outro pegou a pilha antes) é descartada nos dois lados: a carta
       volta para a mão. Isso só é definitivo quando o outro confirma ter visto a jogada ("ak").
     - Cada jogada recebida é conferida contra o estado que QUEM JOGOU via naquele momento (mesmo merge com os
       prefixos certos): carta que não estava na mão ou pilha que não aceitava = trapaça. Um hash desse estado vem junto.
     - A "base" não pode passar do que já mandamos, não pode voltar, e não pode ignorar jogadas nossas mandadas há
       mais de STALE_MS (ninguém finge não ter visto uma jogada antiga para disputar a pilha na moeda).
     - Ninguém joga antes da largada: jogada que chega antes do fim da nossa contagem (com folga) = trapaça.
     - O fim nunca chega por mensagem: cada lado deduz do estado, e só quando o outro já confirmou todas as
       nossas jogadas (aí nada que ainda está a caminho pode mudar a ordem).
     - Prazos: rodada que não larga em 20 s, jogada sem confirmação por 5 s e "pronto para virar" sem resposta
       por 15 s encerram a partida (ninguém congela o jogo para não perder).

   Embaralhamento: compromisso e revelação. Cada lado manda SHA256 de 32 bytes aleatórios e só revela depois de ter
   o compromisso do outro. Baralho = Fisher-Yates sem viés sobre HKDF(revelação do anfitrião || do convidado).

   Índices canônicos: anfitrião = jogador 0, convidado = 1. Cada tela desenha "eu" embaixo (view()). */
(function (root) {
  'use strict';
  const C = root.PacNetCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const SE = root.SpeedEngine || (typeof require !== 'undefined' ? require('../speed.js') : null);
  const { NetError, V, concat, utf8, equalBytes, randomBytes, b64u } = C;

  const MAXI = 2000;            // jogadas de um jogador numa rodada (uma partida real tem dezenas)
  const MAXR = 10000;           // rodadas numa sessão
  const UNACKED = 8;            // jogadas minhas que o outro ainda não confirmou
  const STALE_MS = 2000;        // piso: jogada nossa mais velha que o limite precisa estar na base do outro
  const STALE_MAX_MS = 5000;    // teto do limite adaptativo (ninguém cancela jogada de muito tempo atrás)
  const ACK_MS = 3000;          // jogada nossa sem confirmação por esse tempo = outro travado (honesto confirma na hora)
  const READY_STALL_MS = 10000; // travados, eu pronto e o outro não vira por esse tempo = abandonou
  const ROUND_SETUP_MS = 20000; // do início da rodada até a largada
  const EARLY_GRACE_MS = 400;   // folga na largada além da latência medida no "go" (jitter de rede)
  const COUNTDOWN_MS = 2100;

  const GAME = Object.freeze({
    id: 'speed',
    players: Object.freeze({ min: 2, max: 2 }),
    schemas: {
      sc: { r: V.int(1, MAXR), c: V.bytes(32) },                                            // compromisso
      sr: { r: V.int(1, MAXR), v: V.bytes(32) },                                            // revelação
      go: { r: V.int(1, MAXR) },                                                             // anfitrião largou a contagem
      gk: { r: V.int(1, MAXR) },                                                             // convidado recebeu o "go" (mede a latência)
      mp: { r: V.int(1, MAXR), i: V.int(1, MAXI), b: V.int(0, MAXI), c: V.int(0, 51), p: V.int(0, 1), h: V.int(0, 0xffffffff) },  // jogada
      mr: { r: V.int(1, MAXR), i: V.int(1, MAXI), b: V.int(0, MAXI), h: V.int(0, 0xffffffff) },                                    // pronto para virar
      ak: { r: V.int(1, MAXR), b: V.int(0, MAXI) },                                          // vi b jogadas suas
      again: { r: V.int(2, MAXR) },                                                          // revanche
    },
  });

  /* ---------- regras (puras, iguais nos dois lados) ---------- */
  function settle(st) {
    for (let guard = 0; guard < 64; guard++) {
      if (st.s.over || !SE.stuck(st.s)) { st.stuck = false; st.ready = [false, false]; return st; }
      if (!st.stuck) { st.stuck = true; st.ready = [!st.s.draw[0].length, !st.s.draw[1].length]; }
      if (!(st.ready[0] && st.ready[1])) return st;
      st.s = SE.flip(st.s); st.stuck = false; st.ready = [false, false];
    }
    throw new NetError('desync', 'viradas em laço');
  }
  function initial(deck) { return settle({ s: SE.deal(0, deck), stuck: false, ready: [false, false], n: 0 }); }
  /** Aplica uma jogada de `w`. Devolve o novo estado ou null (ilegal agora). Não altera `st`. */
  function apply(st, w, m) {
    if (st.s.over) return null;
    const nx = { s: st.s, stuck: st.stuck, ready: st.ready.slice(), n: st.n + 1 };
    if (m.k === 'p') {
      if (st.stuck) return null;
      const slot = st.s.hand[w].indexOf(m.c);       // jogada pela CARTA: o espaço da mão pode ter mudado
      if (slot < 0) return null;
      const ns = SE.play(st.s, w, slot, m.p);
      if (!ns) return null;
      nx.s = ns;
    } else if (m.k === 'r') {
      if (!st.stuck || st.ready[w] || !st.s.draw[w].length) return null;
      nx.ready[w] = true;
    } else return null;
    return settle(nx);
  }
  function fnv(str, h) {
    h = h === undefined ? 0x811c9dc5 : h;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
  }
  /** Hash de 32 bits do estado: detecta divergência (a integridade das mensagens já vem da criptografia). */
  function hash(st) {
    const s = st.s;
    return fnv(JSON.stringify([s.hand, s.draw, s.center, s.over ? [s.over.winner, s.over.why] : 0, st.stuck, st.ready, st.n]));
  }
  /**
   * Junta os registros L[0] (anfitrião) e L[1] (convidado), usando só os prefixos n0 e n1.
   * Jogada com base b vem depois das b primeiras do outro. Simultâneas: a moeda (i, j) decide.
   * Devolve { st, dropped: [Set, Set] } (índices descartados por ficarem ilegais nessa ordem).
   */
  function merge(init, L, n0, n1, tieSeed) {
    let st = init, i = 0, j = 0;
    const dropped = [new Set(), new Set()];
    while (i < n0 || j < n1) {
      const r0 = i < n0 && L[0][i].b <= j, r1 = j < n1 && L[1][j].b <= i;
      let w;
      if (r0 && r1) {
        const a = L[0][i], b = L[1][j];
        const x = apply(st, 0, a), u = apply(st, 1, b);
        const ab = x && apply(x, 1, b), ba = u && apply(u, 0, a);
        if (!x && !u) {
          // nenhuma vale nem sozinha: as duas caem juntas (avançar só um lado deixaria a ordem depender de sorte)
          dropped[0].add(i); dropped[1].add(j); i++; j++;
          continue;
        }
        if (ab && ba) w = coin(tieSeed, i, j);               // as duas valem nas duas ordens: tanto faz, a moeda escolhe a vez
        else if (ab) w = 0; else if (ba) w = 1;              // só uma ordem deixa as duas valerem
        else if (x && u) w = coin(tieSeed, i, j);            // disputa pela mesma pilha: a moeda decide quem fica
        else w = x ? 0 : 1;                                  // só uma vale: ela entra, a outra cai
      } else if (r0) w = 0; else if (r1) w = 1;
      else throw new NetError('cheat', 'bases incoerentes');
      const idx = w ? j : i, nx = apply(st, w, L[w][idx]);
      if (nx) st = nx; else dropped[w].add(idx);
      if (w) j++; else i++;
    }
    return { st, dropped };
  }
  /** Moeda (i, j): mistura de 32 bits com todos os bits da semente (o FNV puro tinha o bit baixo previsível). */
  function coin(seed, i, j) {
    let h = (seed ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(j + 1, 0x85ebca77)) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
    return (h >>> 31) & 1;
  }

  /* ---------- embaralhamento justo ---------- */
  async function commitOf(role, round, r) {
    return new Uint8Array(await root.crypto.subtle.digest('SHA-256', concat(utf8('pac-speed commit ' + role + ' ' + round + ' '), r)));
  }
  /** Fisher-Yates com inteiros sem viés (amostragem com rejeição) tirados de um fluxo HKDF. */
  async function deckFrom(rh, rg, round) {
    const ikm = await root.crypto.subtle.importKey('raw', concat(rh, rg), 'HKDF', false, ['deriveBits']);
    let pool = new Uint8Array(0), pos = 0, block = 0;
    const more = async () => {
      pool = new Uint8Array(await root.crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: utf8('pac-speed deck'), info: utf8('r' + round + ' b' + block++) }, ikm, 256 * 8));
      pos = 0;
    };
    const u16 = async () => { if (pos + 2 > pool.length) await more(); const v = (pool[pos] << 8) | pool[pos + 1]; pos += 2; return v; };
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) {
      const m = i + 1, lim = 65536 - (65536 % m);
      let v; do { v = await u16(); } while (v >= lim);
      const j = v % m; const t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    return deck;
  }

  /** Estado visto por `me`: "eu" sempre no índice 0. */
  function view(st, me) {
    if (me === 0) return st;
    const s = st.s, sw = a => [a[1], a[0]];
    const over = s.over ? { winner: s.over.winner === null ? null : 1 - s.over.winner, why: s.over.why } : null;
    return { s: { hand: sw(s.hand), draw: sw(s.draw), center: sw(s.center), over, plays: sw(s.plays) }, stuck: st.stuck, ready: sw(st.ready), n: st.n };
  }
  const toCanonPile = (me, p) => me === 0 ? p : 1 - p;

  /* ---------- um jogador (anfitrião e convidado usam a mesma lógica de partida) ---------- */
  class Player {
    /** peer: { send(obj) -> Promise, close(code) }. opts: { now, setTimeout, clearTimeout, countdownMs, onEvent } */
    constructor(peer, me, opts) {
      opts = opts || {};
      this.peer = peer; this.me = me; this.them = 1 - me;
      this.now = opts.now || (() => Date.now());
      this.setT = opts.setTimeout || ((f, ms) => setTimeout(f, ms));
      this.clearT = opts.clearTimeout || (id => clearTimeout(id));
      this.countdownMs = opts.countdownMs === undefined ? COUNTDOWN_MS : opts.countdownMs;
      this.onEvent = opts.onEvent || (() => {});
      this.round = 0; this.phase = 'lobby'; this.dead = false; this.timer = null;
      this.wantAgain = [false, false];
      this._resetRound();
    }
    _resetRound() {
      this.init = null; this.st = null; this.L = [[], []]; this.sentAt = []; this.acked = 0; this.rtts = [];
      this.reported = new Set(); this.playAt = Infinity; this.goSeen = false; this.readySince = null; this.goSentAt = 0; this.rttGo = null;
      this.myR = null; this.myC = null; this.theirC = null; this.theirR = null; this.sentReveal = false; this.revealing = false; this.dealing = false;
      this.roundStart = this.now();
    }
    _emit(e) { try { this.onEvent(e); } catch (x) { if (typeof console !== 'undefined') console.error('[mp] erro na interface', x); } }
    _send(obj) { if (this.dead) return; this.peer.send(obj).catch(() => { /* a sessão já trata e fecha */ }); }
    /** Toda mensagem do outro lado passa aqui. Violação = fecha a sessão com o código do erro. */
    receive(msg) {
      if (this.dead) return;
      try { this._on(msg); }
      catch (e) { this._kill(e instanceof NetError ? e.code : 'protocol', e); }
    }
    _kill(code, err) {
      if (this.dead) return;
      this.dead = true; this.phase = 'dead'; if (this.timer) this.clearT(this.timer);
      if (err && !(err instanceof NetError) && typeof console !== 'undefined') console.error('[mp] erro inesperado', err);
      try { this.peer.close(code); } finally { this._emit({ type: 'dead', code }); }
    }
    stop() { this.dead = true; if (this.timer) this.clearT(this.timer); }

    /* ----- rodada: compromisso, revelação, largada ----- */
    _newRound(r) {
      if (this.timer) { this.clearT(this.timer); this.timer = null; }
      this._resetRound(); this.round = r; this.phase = 'commit'; this.wantAgain = [false, false];
      this.myR = randomBytes(32);
    }
    async _sendCommit() {
      this.myC = await commitOf(this.me === 0 ? 'host' : 'guest', this.round, this.myR);
      if (this.dead) return;
      this._send({ t: 'sc', r: this.round, c: b64u(this.myC) });
      this._maybeReveal();
    }
    _maybeReveal() {
      if (this.myC && this.theirC && !this.sentReveal && !this.dead) { this.sentReveal = true; this._send({ t: 'sr', r: this.round, v: b64u(this.myR) }); this._maybeDeal(); }
    }
    _onCommit(m) {
      if (this.phase !== 'commit' || m.r !== this.round || this.theirC) throw new NetError('protocol', 'compromisso fora de hora');
      this.theirC = m.c;
    }
    _onReveal(m) {
      if (this.phase !== 'commit' || m.r !== this.round || !this.theirC || this.theirR || this.revealing || !this.sentReveal) throw new NetError('protocol', 'revelação fora de hora');
      this.revealing = true;
      commitOf(this.me === 0 ? 'guest' : 'host', this.round, m.v).then(want => {
        if (this.dead) return;
        if (!equalBytes(want, this.theirC)) throw new NetError('cheat', 'revelação não bate com o compromisso');
        this.theirR = m.v; this.revealing = false; this._maybeDeal();
      }).catch(e => this._kill(e.code || 'protocol', e));
    }
    async _maybeDeal() {
      if (!this.sentReveal || !this.theirR || this.init || this.dealing) return;
      this.dealing = true;
      try {
        const rh = this.me === 0 ? this.myR : this.theirR, rg = this.me === 0 ? this.theirR : this.myR;
        const deck = await deckFrom(rh, rg, this.round);
        if (this.dead) return;
        // semente da moeda: SHA-256 das duas revelações (nenhum lado escolhe; muda a cada rodada)
        const tie = new Uint8Array(await root.crypto.subtle.digest('SHA-256', concat(utf8('pac-speed tie ' + this.round + ' '), rh, rg)));
        if (this.dead) return;
        this.init = initial(deck); this.st = this.init; this.tieSeed = new DataView(tie.buffer).getUint32(0); this.myR.fill(0);
        this._emit({ type: 'dealt', view: this.view() });
        this._dealt();
      } catch (e) { this._kill(e instanceof NetError ? e.code : 'protocol', e); }
      finally { this.dealing = false; }
    }
    _countdown() {
      this.phase = 'countdown'; this.playAt = this.now() + this.countdownMs;
      this._emit({ type: 'countdown', ms: this.countdownMs });
      this.timer = this.setT(() => {
        this.timer = null;
        if (!this.dead && this.phase === 'countdown') { this.phase = 'play'; this._emit({ type: 'play' }); this._afterChange(); }
      }, this.countdownMs);
    }

    /* ----- partida ----- */
    _recompute() {
      const r = merge(this.init, this.L, this.L[0].length, this.L[1].length, this.tieSeed);
      this.st = r.st;
      // jogada minha descartada e já confirmada pelo outro: definitivo, a interface mostra a carta voltando
      for (const idx of r.dropped[this.me]) {
        if (idx < this.acked && !this.reported.has(idx)) { this.reported.add(idx); this._emit({ type: 'rejected', req: { c: this.L[this.me][idx].c } }); }
      }
    }
    _afterChange(who) {
      this._recompute();
      this._emit({ type: 'state', who });
      // fim definitivo: o estado acabou e o outro já viu todas as nossas jogadas (nada a caminho muda a ordem)
      if (this.st.s.over && this.acked >= this.L[this.me].length && this.phase === 'play') {
        this.phase = 'over'; this._emit({ type: 'over', view: this.view() });
      }
      if (this.st.stuck && this.st.ready[this.me] && !this.st.ready[this.them]) { if (this.readySince === null) this.readySince = this.now(); }
      else this.readySince = null;
    }
    /** Estado do jeito que o dono da jogada via quando jogou (k jogadas dele, b do outro). */
    _viewOf(w, k, b) {
      return merge(this.init, this.L, w === 0 ? k : b, w === 0 ? b : k, this.tieSeed).st;
    }
    _started() { return this.me === 0 ? (this.phase === 'countdown' || this.phase === 'play') : this.goSeen; }
    _onMove(m) {
      if (m.r !== this.round || !this.init) throw new NetError('protocol', 'jogada de outra rodada');
      if (this.phase !== 'countdown' && this.phase !== 'play') throw new NetError('protocol', 'jogada fora de hora');
      if (!this._started()) throw new NetError('cheat', 'jogada antes da largada');
      // o "go" pode chegar atrasado (rede): até EARLY_GRACE_MS é tolerado; além disso a rede está ruim demais para o
      // Speed ser justo, e não dá para distinguir atraso de trapaça, então o código é neutro
      // anfitrião: a 1ª jogada honesta do convidado chega pelo menos ~1 RTT depois da largada daqui (ele recebeu o "go"
      // meia volta depois e a resposta leva outra meia volta). Convidado: a do anfitrião chega por volta da largada daqui.
      const earliest = this.me === 0 ? this.playAt + (this.rttGo === null ? 0 : this.rttGo) - EARLY_GRACE_MS : this.playAt - EARLY_GRACE_MS;
      if (this.now() < earliest) throw new NetError('desync', 'largada fora de sincronia');
      const w = this.them, mine = this.L[this.me], theirs = this.L[w];
      if (m.i !== theirs.length + 1) throw new NetError('desync', 'jogada fora de sequência');
      if (m.b > mine.length || m.b < this.acked) throw new NetError('cheat', 'base impossível');
      this._sampleRtt(m.b);
      // não vale fingir que não viu jogada nossa antiga (para disputar a pilha na moeda)
      // limite acompanha a rede medida (tempo até as nossas jogadas serem confirmadas): rota lenta ou assimétrica não
      // derruba honestos; o teto impede cancelar jogadas antigas em cascata
      const worst = this.rtts.length ? Math.max(...this.rtts) : 0;
      const stale = Math.min(STALE_MAX_MS, Math.max(STALE_MS, 3 * worst + 500));
      let old = 0; while (old < this.sentAt.length && this.now() - this.sentAt[old] > stale) old++;
      if (m.b < old) throw new NetError('desync', 'base velha demais (rede lenta ou jogada atrasada de propósito)');
      const mv = m.t === 'mp' ? { k: 'p', c: m.c, p: m.p, b: m.b } : { k: 'r', b: m.b };
      const after = apply(this._viewOf(w, theirs.length, m.b), w, mv);
      if (!after) throw new NetError('cheat', 'jogada ilegal no estado que o outro via');
      if (hash(after) !== m.h) throw new NetError('desync', 'estado divergente');
      theirs.push(mv); this.acked = m.b;
      this._send({ t: 'ak', r: this.round, b: theirs.length });
      this._afterChange('them');
    }
    /** Amostra de ida e volta: jogadas nossas confirmadas agora (as 20 últimas amostras contam). */
    _sampleRtt(b) {
      for (let k = this.acked; k < b; k++) { this.rtts.push(this.now() - this.sentAt[k]); if (this.rtts.length > 20) this.rtts.shift(); }
    }
    _onAck(m) {
      if (m.r !== this.round || !this.init) {
        if (m.r === this.round - 1) return;          // confirmação atrasada da rodada anterior: inofensiva
        throw new NetError('protocol', 'confirmação de outra rodada');
      }
      if (m.b > this.L[this.me].length || m.b < this.acked) throw new NetError('cheat', 'confirmação impossível');
      this._sampleRtt(m.b);
      this.acked = m.b;
      if (this.phase === 'play' || this.phase === 'countdown') this._afterChange();
    }
    _local(mv) {
      if (this.dead || this.phase !== 'play' || !this.st) return false;
      const mine = this.L[this.me];
      if (mine.length - this.acked >= UNACKED || mine.length >= MAXI) return false;
      const after = apply(this.st, this.me, mv);     // st = merge de tudo que conheço = o que vejo agora
      if (!after) return false;
      const b = this.L[this.them].length;
      mine.push(Object.assign({ b }, mv)); this.sentAt.push(this.now());
      const base = { r: this.round, i: mine.length, b, h: hash(after) };
      this._send(mv.k === 'p' ? Object.assign({ t: 'mp', c: mv.c, p: mv.p }, base) : Object.assign({ t: 'mr' }, base));
      this._afterChange('me');
      return true;
    }
    /** Jogada local. slot e pile na visão deste jogador (eu embaixo). */
    play(slot, pile) {
      if (!this.st || this.phase !== 'play' || !Number.isInteger(slot) || (pile !== 0 && pile !== 1)) return false;
      const c = this.st.s.hand[this.me][slot];
      if (c === null || c === undefined) return false;
      return this._local({ k: 'p', c, p: toCanonPile(this.me, pile) });
    }
    ready() { return this._local({ k: 'r' }); }
    legal() { return this.phase === 'play' && this.st ? SE.legal(this.st.s, this.me).map(m => ({ slot: m.slot, pile: toCanonPile(this.me, m.pile) })) : []; }
    view() { return this.st ? view(this.st, this.me) : null; }
    /** Chamar periodicamente: prazos que dependem de silêncio do outro lado. */
    tick() {
      if (this.dead) return;
      const now = this.now();
      if ((this.phase === 'lobby' || this.phase === 'commit' || this.phase === 'countdown') && now - this.roundStart > ROUND_SETUP_MS) return this._kill('timeout');
      // os dois pediram revanche e a rodada nova não começa
      if (this.phase === 'over' && this.wantAgain[0] && this.wantAgain[1] && this.againAt && now - this.againAt > ROUND_SETUP_MS) return this._kill('timeout');
      if (this.acked < this.L[this.me].length && now - this.sentAt[this.acked] > ACK_MS) {
        // o outro parou de confirmar. Se a partida já tinha acabado na nossa tela, quem não confirma é quem perdeu
        // tentando negar o resultado: mostra o fim (marcado como não confirmado) antes de encerrar.
        if (this.st && this.st.s.over && this.phase === 'play') { this.phase = 'over'; this._emit({ type: 'over', view: this.view(), unconfirmed: true }); }
        return this._kill('timeout');
      }
      if (this.phase === 'play' && this.readySince !== null && now - this.readySince > READY_STALL_MS) return this._kill('stall');
    }

    /* ----- revanche ----- */
    again() {
      if (this.dead || this.phase !== 'over' || this.wantAgain[this.me]) return false;
      this.wantAgain[this.me] = true; this._send({ t: 'again', r: this.round + 1 });
      if (this.wantAgain[this.them]) this.againAt = this.now();
      this._maybeAgain(); return true;
    }
    _onAgain(m) {
      if (this.phase !== 'over' || m.r !== this.round + 1 || this.wantAgain[this.them]) throw new NetError('protocol', 'revanche fora de hora');
      this.wantAgain[this.them] = true; this._emit({ type: 'again-asked' });
      if (this.wantAgain[this.me]) this.againAt = this.now();
      this._maybeAgain();
    }
    _onCommon(m) {
      switch (m.t) {
        case 'mp': case 'mr': this._onMove(m); return true;
        case 'ak': this._onAck(m); return true;
        case 'again': this._onAgain(m); return true;
        default: return false;
      }
    }
  }

  /* ---------- quem começa cada rodada ---------- */
  class Host extends Player {
    constructor(peer, opts) { super(peer, 0, opts); }
    /** Começa a primeira rodada (chamar quando a sessão ficar pronta). */
    start() { if (this.phase !== 'lobby' || this.dead) return false; this._newRound(1); this._sendCommit(); return true; }
    _maybeAgain() { if (this.wantAgain[0] && this.wantAgain[1]) { this._newRound(this.round + 1); this._emit({ type: 'round', r: this.round }); this._sendCommit(); } }
    _dealt() { this._send({ t: 'go', r: this.round }); this.goSentAt = this.now(); this._countdown(); }
    _on(m) {
      if (this._onCommon(m)) return;
      switch (m.t) {
        case 'gk':
          if (m.r !== this.round || this.rttGo !== null || !this.goSentAt) throw new NetError('protocol', 'gk fora de hora');
          this.rttGo = Math.min(this.now() - this.goSentAt, 2000);
          return;
        case 'sc': this._onCommit(m); this._maybeReveal(); return;
        case 'sr': this._onReveal(m); return;
        default: throw new NetError('protocol', 'mensagem que o anfitrião não recebe: ' + m.t);
      }
    }
  }
  class Guest extends Player {
    constructor(peer, opts) { super(peer, 1, opts); }
    _maybeAgain() { /* o anfitrião manda o novo compromisso quando os dois pediram */ }
    _dealt() { if (this.goSeen) this._countdown(); }
    _on(m) {
      if (this._onCommon(m)) return;
      switch (m.t) {
        case 'sc': {
          const fresh = this.phase === 'lobby' && m.r === 1;
          const rematch = this.phase === 'over' && m.r === this.round + 1 && this.wantAgain[0] && this.wantAgain[1];
          if (!fresh && !rematch) throw new NetError('protocol', 'compromisso fora de hora');
          this._newRound(m.r);
          if (rematch) this._emit({ type: 'round', r: this.round });
          this._onCommit(m); this._sendCommit(); return;
        }
        case 'sr': this._onReveal(m); return;
        case 'go':
          if (this.phase !== 'commit' || m.r !== this.round || this.goSeen || !this.sentReveal) throw new NetError('protocol', 'go fora de hora');
          this.goSeen = true;
          this._send({ t: 'gk', r: this.round });
          if (this.init) this._countdown();
          return;
        default: throw new NetError('protocol', 'mensagem que o convidado não recebe: ' + m.t);
      }
    }
  }

  root.PacSpeedNet = Object.freeze({ GAME, Host, Guest, Player, apply, merge, coin, initial, settle, hash, deckFrom, commitOf, view, toCanonPile,
    LIMITS: { MAXI, UNACKED, STALE_MS, ACK_MS, READY_STALL_MS, ROUND_SETUP_MS, EARLY_GRACE_MS, COUNTDOWN_MS } });
  if (typeof module !== 'undefined') module.exports = root.PacSpeedNet;
})(typeof window !== 'undefined' ? window : globalThis);

/* 21 a dois: os dois contra a mesma banca, ao mesmo tempo. Protocolo simétrico, sem árbitro.

   Cada aparelho simula a mesa inteira e confere cada jogada do outro com as regras de 21.js. Ninguém manda resultado:
   saldo, banca e vencedor são deduzidos, e um hash da mesa vai junto no começo de cada mão.

   CARTAS. No 21 saber a próxima carta estraga o jogo, então (diferente do Speed) não existe baralho combinado antes.
     - No começo da mão cada lado sorteia três segredos (um por fila de cartas: jogador 0, jogador 1 e banca), aplica
       SHA-256 várias vezes e manda só o último elo de cada corrente (compromisso).
     - Carta k de uma fila = SHA-256(elo k do anfitrião || elo k do convidado), sem reposição, num monte de 6 baralhos da fila.
     - Um elo só é aberto quando a jogada que pede a carta JÁ foi mandada: pedir carta leva o elo de quem pediu, e o outro
       responde com o dele. Antes disso ninguém sabe a carta; depois, ninguém consegue trocar (o elo tem que dar no anterior).
     - A 2ª carta da banca (e as seguintes) só abre quando os dois terminaram. Blackjack da banca devolve o que passou da
       aposta inicial, o que dá as mesmas chances de a banca conferir antes.
     Filas separadas: os dois jogam ao mesmo tempo sem disputar a ordem das cartas.
   Quem responde vê a carta do outro uns milissegundos antes dele. Não serve para nada: a jogada já está feita.
   Ainda dá para largar a partida ao ver uma carta ruim; aí ela termina sem resultado.

   TEMPO. Cada um tem BET_MS para apostar e ACT_MS por jogada. Estourou: o próprio app repete a aposta ou para.
   Se o outro não faz nem isso (app modificado ou travado), a partida termina depois de GRACE_MS. Duas mãos seguidas
   sem tocar em nada encerram a partida. */
(function (root) {
  'use strict';
  const node = typeof require !== 'undefined';
  const C = root.PacNetCore || (node ? require('./core.js') : null);
  const B = root.TwentyOne || (node ? require('../21.js') : null);
  const { NetError, V, concat, utf8, equalBytes, randomBytes, b64u } = C;

  const HANDS = 10, START = 1000;
  const BET_MS = 15000, ACT_MS = 15000, GRACE_MS = 12000, STEP_MS = 12000, RESULT_MS = 7600, DRAW_MS = 1250, IDLE_HANDS = 2;
  const LEN = [48, 48, 16];               // elos por fila: mais cartas do que qualquer mão consegue usar
  const DEALER = 2, MAXR = 100000, MAXB = 1e9;
  const CODES = ['hit', 'double', 'split'];

  const R = V.int(1, MAXR), link = V.bytes(32);
  const GAME = Object.freeze({
    id: '21',
    players: Object.freeze({ min: 2, max: 2 }),
    schemas: {
      bc: { r: R, a: link, b: link, d: link, h: V.int(0, 0xffffffff) },      // compromissos da mão + hash da mesa
      bb: { r: R, b: V.int(B.MIN, MAXB) },                                    // aposta
      bh: { r: R, a: link, b: link, d: link },                                // elos da distribuição
      ba: { r: R, i: V.int(1, 200), a: V.int(0, 2), v: link },                // jogada que pede carta, com o meu elo
      bs: { r: R, i: V.int(1, 200) },                                         // parar
      bv: { r: R, i: V.int(1, 200), v: link },                                // elo que faltava para a carta do outro
      bd: { r: R, v: link },                                                  // elos da banca, depois que os dois terminaram
      bx: { r: R },                                                           // fiquei parado, vou sair
      bz: { r: R },                                                           // revanche
    },
  });

  const sha = async b => new Uint8Array(await root.crypto.subtle.digest('SHA-256', b));
  function fnv(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }

  /** Corrente de um lado: at(k, n) = elo que abre as cartas k..k+n-1 de uma vez. */
  async function chain(len) {
    const x = [randomBytes(32)];
    for (let i = 0; i < len; i++) x.push(await sha(x[i]));
    return { anchor: x[len], link: k => x[len - 1 - k], at: (k, n) => x[len - k - n] };
  }

  class Player {
    /** peer: { send(obj) -> Promise, close(code) }. opts: { now, onEvent } */
    constructor(peer, me, opts) {
      opts = opts || {};
      this.peer = peer; this.me = me; this.them = 1 - me;
      this.now = opts.now || (() => Date.now());
      this.onEvent = opts.onEvent || (() => {});
      this.q = C.serial();
      this.round = 0; this.hand = 0; this.phase = 'lobby'; this.dead = false; this.since = this.now();
      this.seats = [B.seat(START), B.seat(START)]; this.bets = [0, 0]; this.turn = [0, 0];
      this.wantAgain = [false, false]; this.idle = 0; this.next = null; this.pending = null; this.acts = [0, 0];
    }
    get mine() { return this.seats[this.me]; }
    get theirs() { return this.seats[this.them]; }
    _emit(type, e) { try { this.onEvent(Object.assign({ type }, e)); } catch (x) { if (typeof console !== 'undefined') console.error('[mp] erro na interface', x); } }
    _send(o) { if (!this.dead) this.peer.send(Object.assign({ r: this.round }, o)).catch(() => { /* a sessão já trata e fecha */ }); }
    _kill(code, err) {
      if (this.dead) return;
      this.dead = true; this.phase = 'dead';
      if (err && !(err instanceof NetError) && typeof console !== 'undefined') console.error('[mp] erro inesperado', err);
      try { this.peer.close(code); } finally { this._emit('dead', { code }); }
    }
    stop() { this.dead = true; }
    /** Tudo passa por uma fila: conferir um elo é assíncrono, e a ordem das mensagens importa. */
    _run(f) { return this.q(async () => { if (!this.dead) await f(); }).catch(e => this._kill(e instanceof NetError ? e.code : 'protocol', e)); }
    receive(m) { if (!this.dead) this._run(() => this._on(m)); }
    _phase(p) { this.phase = p; this.since = this.now(); }
    _hash() { return fnv(JSON.stringify([this.hand, this.seats.map(s => [s.bank, s.shoe, s.dealer, s.hands.map(h => [h.cards, h.bet, h.res])])])); }

    /* ----- começo da mão: compromissos ----- */
    start() { if (this.phase !== 'lobby' || this.dead) return false; this.phase = 'commit'; this._run(() => this._begin()); return true; }
    async _begin() {
      const h = this._hash();
      this.round++; this.hand++; this._phase('commit');
      this.bets = [0, 0]; this.acts = [0, 0]; this.used = [0, 0, 0]; this.pending = null; this.touched = false; this.dealt = false; this.sentHand = false;
      this.piles = LEN.map(() => Array.from({ length: 312 }, (_, i) => i % 52));
      this.my = await Promise.all(LEN.map(chain)); this.last = null; this.wantHash = h;
      if (this.dead) return;
      this._send({ t: 'bc', a: b64u(this.my[0].anchor), b: b64u(this.my[1].anchor), d: b64u(this.my[2].anchor), h });
      if (this.next) { const m = this.next; this.next = null; this._commit(m); }
    }
    _commit(m) {
      if (m.h !== this.wantHash) throw new NetError('desync', 'mesas diferentes');
      this.last = [m.a, m.b, m.d];
      if (this.last.some(x => this.my.some(c => equalBytes(c.anchor, x)))) throw new NetError('cheat', 'compromisso copiado');
      for (const s of this.seats) { s.phase = 'bet'; s.hands = []; s.dealer = []; s.shoe = []; s.pos = 0; }
      this._phase('bet'); this._emit('bet', { hand: this.hand, ms: BET_MS });
    }

    /* ----- elos e cartas ----- */
    /** Confere o elo do outro (n passos até o último conhecido) e devolve os n elos, da carta mais antiga para a mais nova. */
    async _open(lane, v, n) {
      const out = [v]; let x = v;
      for (let i = 1; i < n; i++) { x = await sha(x); out.unshift(x); }
      if (!equalBytes(await sha(x), this.last[lane])) throw new NetError('cheat', 'elo não bate com o compromisso');
      this.last[lane] = v; return out;
    }
    async _card(lane, theirLink) {
      const k = this.used[lane]++, mine = this.my[lane].link(k), pile = this.piles[lane];
      const d = await sha(concat(utf8(`pac-21 card ${this.round} ${lane} ${k} `), this.me ? theirLink : mine, this.me ? mine : theirLink));
      let n = 0; for (let i = 0; i < 6; i++) n = n * 256 + d[i];                        // 48 bits: o viés do resto é menor que 1 em 10^11
      return pile.splice(n % pile.length, 1)[0];
    }
    async _cards(lane, links) { const out = []; for (const l of links) out.push(await this._card(lane, l)); return out; }

    /* ----- aposta e distribuição ----- */
    _okBet(who, b) { return Number.isInteger(b) && b >= B.MIN && b % B.MIN === 0 && b <= this.seats[who].bank; }
    bet(b, auto) {
      if (this.dead || this.phase !== 'bet' || this.bets[this.me] || !this._okBet(this.me, b)) return false;
      this.bets[this.me] = b; if (!auto) this.touched = true;
      this._send({ t: 'bb', b }); this._emit('state', { who: this.me }); this._maybeDeal(); return true;
    }
    _maybeDeal() {
      if (!this.bets[0] || !this.bets[1] || this.sentHand) return;
      this.sentHand = true; this._phase('deal');
      this._send({ t: 'bh', a: b64u(this.my[0].at(0, 2)), b: b64u(this.my[1].at(0, 2)), d: b64u(this.my[2].at(0, 1)) });
    }
    async _onHand(m) {
      if (this.phase !== 'deal') throw new NetError('protocol', 'cartas fora de hora');
      const c0 = await this._cards(0, await this._open(0, m.a, 2)), c1 = await this._cards(1, await this._open(1, m.b, 2));
      const up = (await this._cards(DEALER, await this._open(DEALER, m.d, 1)))[0];
      if (this.dead) return;
      B.open(this.seats[0], this.bets[0], c0, up); B.open(this.seats[1], this.bets[1], c1, up);
      this._phase('play'); this.turn = [this.since, this.since];
      this._emit('deal', { ms: ACT_MS }); this._maybeDealer();
    }

    /* ----- jogadas ----- */
    can() { return this.phase === 'play' && !this.pending && !this.dead ? B.can(this.mine) : { hit: false, stand: false, double: false, split: false }; }
    act(what, auto) {
      if (!Object.prototype.hasOwnProperty.call(B.NEED, what) || !this.can()[what]) return false;
      if (!auto) this.touched = true;
      const i = ++this.acts[this.me], n = B.NEED[what];
      if (!n) { B.actWith(this.mine, what, []); this._send({ t: 'bs', i }); this._played(this.me); return true; }
      this.pending = { what, n, i, at: this.now() };
      this._send({ t: 'ba', i, a: CODES.indexOf(what), v: b64u(this.my[this.me].at(this.used[this.me], n)) });
      this._emit('state', { who: this.me });
      return true;
    }
    _played(who) { this.turn[who] = this.now(); this._emit('state', { who, moved: true }); this._maybeDealer(); }
    async _onAct(m) {
      const what = m.t === 'bs' ? 'stand' : CODES[m.a], n = B.NEED[what], w = this.them, s = this.seats[w];
      if (this.phase !== 'play' || m.i !== this.acts[w] + 1) throw new NetError('protocol', 'jogada fora de hora');
      if (!B.can(s)[what]) throw new NetError('cheat', 'jogada ilegal');
      this.acts[w]++;
      if (!n) { B.actWith(s, what, []); this._played(w); return; }
      const reply = b64u(this.my[w].at(this.used[w], n)), cards = await this._cards(w, await this._open(w, m.v, n));
      if (this.dead) return;
      this._send({ t: 'bv', i: m.i, v: reply });
      B.actWith(s, what, cards); this._played(w);
    }
    async _onReply(m) {
      const p = this.pending;
      if (!p || m.i !== p.i || this.phase !== 'play') throw new NetError('protocol', 'resposta sem pedido');
      const cards = await this._cards(this.me, await this._open(this.me, m.v, p.n));
      if (this.dead) return;
      this.pending = null; B.actWith(this.mine, p.what, cards); this._played(this.me);
    }

    /* ----- banca e fim da mão ----- */
    _maybeDealer() {
      if (this.phase !== 'play' || this.pending || this.seats.some(s => s.phase !== 'wait')) return;
      this._phase('dealer');
      this._send({ t: 'bd', v: b64u(this.my[DEALER].at(1, LEN[DEALER] - 1)) });             // nada mais a decidir: abre o resto de uma vez
    }
    async _onDealer(m) {
      if (this.phase !== 'dealer') throw new NetError('protocol', 'banca antes da hora');
      const links = await this._open(DEALER, m.v, LEN[DEALER] - 1);
      for (let k = 0; B.dealerMore(this.seats); k++) B.dealerCard(this.seats, await this._card(DEALER, links[k]));
      if (this.dead) return;
      this.seats.forEach(B.pay);
      this.idle = this.touched ? 0 : this.idle + 1;
      const last = this.hand >= HANDS || this.seats.some(s => s.bank < B.MIN);
      this._phase(last ? 'over' : 'done'); if (last) this.wantAgain = [false, false];
      this._emit('done', { last });
      if (this.idle >= IDLE_HANDS && !last) { this._send({ t: 'bx' }); this._kill('idle'); }
    }
    /** 1 = eu na frente, -1 = o outro, 0 = empate. */
    lead() { return Math.sign(this.mine.bank - this.theirs.bank); }

    /* ----- revanche ----- */
    again() {
      if (this.dead || this.phase !== 'over' || this.wantAgain[this.me]) return false;
      this.wantAgain[this.me] = true; this._send({ t: 'bz' }); this._maybeAgain(); return true;
    }
    _maybeAgain() {
      if (!this.wantAgain[0] || !this.wantAgain[1]) return;
      this.phase = 'commit'; this.since = this.now();
      this._run(() => { this.seats = [B.seat(START), B.seat(START)]; this.hand = 0; this.idle = 0; this.wantAgain = [false, false]; this._emit('rematch'); return this._begin(); });
    }

    async _on(m) {
      if (m.t === 'bc') {
        if (m.r === this.round && this.phase === 'commit' && !this.last && this.my) { this._commit(m); return; }
        // o relógio do outro chegou antes na próxima mão (ou ele já começou a revanche): guarda até eu começar também
        if (m.r === this.round + 1 && (this.phase === 'done' || this.phase === 'commit') && !this.next) { this.next = m; return; }
        throw new NetError('protocol', 'compromisso fora de hora');
      }
      if (m.t === 'bx' && m.r === this.round - 1) return this._kill('away');          // o aviso de parado pode chegar com a mão seguinte já aberta
      if (m.r !== this.round) throw new NetError('protocol', 'mensagem de outra mão');
      switch (m.t) {
        case 'bb':
          if (this.phase !== 'bet' || this.bets[this.them]) throw new NetError('protocol', 'aposta fora de hora');
          if (!this._okBet(this.them, m.b)) throw new NetError('cheat', 'aposta inválida');
          this.bets[this.them] = m.b; this._emit('state', { who: this.them }); this._maybeDeal(); return;
        case 'bh': return this._onHand(m);
        case 'ba': case 'bs': return this._onAct(m);
        case 'bv': return this._onReply(m);
        case 'bd': return this._onDealer(m);
        case 'bx': return this._kill('away');
        case 'bz':
          if (this.phase !== 'over' || this.wantAgain[this.them]) throw new NetError('protocol', 'revanche fora de hora');
          this.wantAgain[this.them] = true; this._emit('again-asked'); this._maybeAgain(); return;
        default: throw new NetError('protocol', 'mensagem desconhecida');
      }
    }

    /** Chamado a cada meio segundo: o tempo de cada um, e o silêncio do outro. */
    tick() {
      if (this.dead) return;
      const now = this.now(), t = now - this.since;
      switch (this.phase) {
        case 'commit': case 'deal': case 'dealer': if (t > STEP_MS) this._kill('timeout'); return;
        case 'bet':
          if (!this.bets[this.me] && t >= BET_MS) this.bet(B.clampBet(this.mine, this.mine.bet), true);
          if (!this.bets[this.them] && t > BET_MS + GRACE_MS) this._kill('stall');
          return;
        case 'play':
          if (this.pending) { if (now - this.pending.at > STEP_MS) this._kill('timeout'); }
          else if (this.mine.phase === 'play' && now - this.turn[this.me] >= ACT_MS) this.act('stand', true);
          if (!this.dead && this.phase === 'play' && this.theirs.phase === 'play' && now - this.turn[this.them] > ACT_MS + GRACE_MS) this._kill('stall');
          return;
        case 'done': if (t >= RESULT_MS + DRAW_MS * Math.max(0, this.seats[0].dealer.length - 2)) { this.phase = 'commit'; this.since = now; this.my = null; this._run(() => this._begin()); } return;
      }
    }
  }
  class Host extends Player { constructor(peer, opts) { super(peer, 0, opts); } }
  class Guest extends Player { constructor(peer, opts) { super(peer, 1, opts); } }

  root.Pac21Net = Object.freeze({ GAME, Host, Guest, Player, bothStart: true, chain, LIMITS: Object.freeze({ HANDS, START, BET_MS, ACT_MS, GRACE_MS, STEP_MS, RESULT_MS, DRAW_MS, IDLE_HANDS }) });
  if (typeof module !== 'undefined') module.exports = root.Pac21Net;
})(typeof window !== 'undefined' ? window : globalThis);

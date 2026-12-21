/* Speed em rede: regras de turno compartilhado, embaralhamento justo e quem decide o quê.

   Índices canônicos: anfitrião = jogador 0, convidado = jogador 1. Cada tela desenha "eu" embaixo
   (o convidado vê tudo espelhado; ver view()).

   Quem decide: o anfitrião ordena as jogadas, porque quando os dois jogam na mesma pilha ao mesmo tempo
   alguém precisa dizer quem chegou primeiro. Em troca, o convidado confere tudo:
     - cada evento passa pelas mesmas regras (apply) na cópia dele; jogada ilegal = partida anulada;
     - eventos em nome do convidado só valem se baterem com um pedido que ele fez (o anfitrião não joga por ele);
     - recusas só valem se a jogada pedida for mesmo ilegal naquele momento;
     - um hash do estado vem em cada evento; divergência = partida anulada.
   O fim da partida nunca chega por mensagem: cada lado deduz do estado.

   Embaralhamento: compromisso e revelação. Cada lado manda SHA256 de 32 bytes aleatórios e só revela depois
   de ter o compromisso do outro. O baralho sai de HKDF(revelação do anfitrião || do convidado). */
(function (root) {
  'use strict';
  const C = root.PacNetCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const SE = root.SpeedEngine || (typeof require !== 'undefined' ? require('../speed.js') : null);
  const { NetError, V, concat, utf8, equalBytes, randomBytes, b64u } = C;

  const MAXN = 100000;          // eventos numa partida (uma partida real tem poucas centenas)
  const MAXR = 10000;           // rodadas numa sessão
  const PENDING = 6;            // pedidos do convidado sem resposta
  const STALE_MS = 5000;        // pedido sem resposta por esse tempo = anfitrião travado ou trapaceando
  const PREQUEUE = 8;           // pedidos guardados enquanto a contagem do anfitrião não acabou
  const COUNTDOWN_MS = 2100;

  const GAME = Object.freeze({
    id: 'speed',
    players: Object.freeze({ min: 2, max: 2 }),
    schemas: {
      sc: { r: V.int(1, MAXR), c: V.bytes(32) },                     // compromisso
      sr: { r: V.int(1, MAXR), v: V.bytes(32) },                     // revelação
      go: { r: V.int(1, MAXR) },                                      // anfitrião começou a contagem
      ep: { n: V.int(1, MAXN), w: V.int(0, 1), s: V.int(0, SE.HAND - 1), p: V.int(0, 1), h: V.int(0, 0xffffffff) },   // jogada aceita
      er: { n: V.int(1, MAXN), w: V.int(0, 1), h: V.int(0, 0xffffffff) },                                               // "pronto para virar" aceito
      rp: { s: V.int(0, SE.HAND - 1), p: V.int(0, 1) },              // convidado pede jogada
      rr: {},                                                         // convidado pede virar
      rj: { n: V.int(0, MAXN) },                                      // anfitrião recusa o pedido mais antigo
      again: { r: V.int(2, MAXR) },                                   // quer revanche (número da próxima rodada)
    },
  });

  /* ---------- regras (puras, iguais nos dois lados) ---------- */
  /** Resolve travamento e viradas automáticas até o estado ficar estável. */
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
  /** Aplica um evento. Devolve o novo estado, ou null se a jogada é ilegal agora. Não altera `st`. */
  function apply(st, ev) {
    if (st.s.over) return null;
    const nx = { s: st.s, stuck: st.stuck, ready: st.ready.slice(), n: st.n + 1 };
    if (ev.k === 'p') {
      if (st.stuck) return null;
      const ns = SE.play(st.s, ev.w, ev.s, ev.p);
      if (!ns) return null;
      nx.s = ns;
    } else if (ev.k === 'r') {
      if (!st.stuck || st.ready[ev.w] || !st.s.draw[ev.w].length) return null;
      nx.ready[ev.w] = true;
    } else return null;
    return settle(nx);
  }
  /** FNV-1a de 32 bits do estado. Serve para detectar divergência (a integridade já vem da criptografia). */
  function hash(st) {
    const s = st.s, str = JSON.stringify([s.hand, s.draw, s.center, s.over ? [s.over.winner, s.over.why] : 0, st.stuck, st.ready, st.n]);
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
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

  /* ---------- base comum dos dois lados ---------- */
  class Base {
    /** peer: { send(obj) -> Promise, close(code) }. opts: { now, setTimeout, clearTimeout, countdownMs, onEvent } */
    constructor(peer, me, opts) {
      opts = opts || {};
      this.peer = peer; this.me = me;
      this.now = opts.now || (() => Date.now());
      this.setT = opts.setTimeout || ((f, ms) => setTimeout(f, ms));
      this.clearT = opts.clearTimeout || (id => clearTimeout(id));
      this.countdownMs = opts.countdownMs === undefined ? COUNTDOWN_MS : opts.countdownMs;
      this.onEvent = opts.onEvent || (() => {});
      this.round = 0; this.phase = 'lobby'; this.st = null; this.dead = false;
      this.myR = null; this.myC = null; this.theirC = null; this.theirR = null; this.sentReveal = false;
      this.wantAgain = [false, false]; this.timer = null;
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
    view() { return this.st ? view(this.st, this.me) : null; }
    _newRound(r) {
      this.round = r; this.phase = 'commit'; this.st = null;
      this.myR = randomBytes(32); this.myC = null; this.theirC = null; this.theirR = null; this.sentReveal = false;
      this.wantAgain = [false, false];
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
    async _checkReveal(m) {
      const want = await commitOf(this.me === 0 ? 'guest' : 'host', this.round, m.v);
      if (!equalBytes(want, this.theirC)) throw new NetError('cheat', 'revelação não bate com o compromisso');
      this.theirR = m.v;
    }
    async _maybeDeal() {
      if (!this.sentReveal || !this.theirR || this.st || this.dealing) return;
      this.dealing = true;
      try {
        const rh = this.me === 0 ? this.myR : this.theirR, rg = this.me === 0 ? this.theirR : this.myR;
        const deck = await deckFrom(rh, rg, this.round);
        if (this.dead) return;
        this.st = initial(deck); this.myR.fill(0);
        this._dealt();
      } catch (e) { this._kill(e instanceof NetError ? e.code : 'protocol', e); }
      finally { this.dealing = false; }
    }
    _countdown(then) {
      this.phase = 'countdown'; this._emit({ type: 'countdown', ms: this.countdownMs });
      this.timer = this.setT(() => { this.timer = null; if (!this.dead) then(); }, this.countdownMs);
    }
    _afterChange(ev) {
      this._emit({ type: 'state', ev, who: ev.w === this.me ? 'me' : 'them' });
      if (this.st.s.over) { this.phase = 'over'; this._emit({ type: 'over', view: this.view() }); }
    }
    /** Revanche: os dois pedem; o anfitrião começa a nova rodada. */
    again() {
      if (this.dead || this.phase !== 'over' || this.wantAgain[this.me]) return false;
      this.wantAgain[this.me] = true; this._send({ t: 'again', r: this.round + 1 });
      this._maybeAgain(); return true;
    }
    _onAgain(m) {
      if (this.phase !== 'over' || m.r !== this.round + 1 || this.wantAgain[1 - this.me]) throw new NetError('protocol', 'revanche fora de hora');
      this.wantAgain[1 - this.me] = true; this._emit({ type: 'again-asked' }); this._maybeAgain();
    }
  }

  /* ---------- anfitrião ---------- */
  class Host extends Base {
    constructor(peer, opts) { super(peer, 0, opts); this.pre = []; }
    /** Começa a primeira rodada (chamar quando a sessão ficar pronta). */
    start() { if (this.phase !== 'lobby' || this.dead) return false; this._newRound(1); this._sendCommit(); return true; }
    _maybeAgain() { if (this.wantAgain[0] && this.wantAgain[1]) { this._newRound(this.round + 1); this.pre = []; this._sendCommit(); this._emit({ type: 'round', r: this.round }); } }
    _dealt() {
      this._send({ t: 'go', r: this.round });
      this._emit({ type: 'dealt', view: this.view() });
      this._countdown(() => {
        this.phase = 'play'; this._emit({ type: 'play' });
        const q = this.pre; this.pre = [];
        for (const m of q) { if (this.dead) return; this._guestRequest(m); }
      });
    }
    _on(m) {
      switch (m.t) {
        case 'sc':
          if (this.phase !== 'commit' || m.r !== this.round || this.theirC) throw new NetError('protocol', 'compromisso fora de hora');
          this.theirC = m.c; this._maybeReveal(); return;
        case 'sr':
          if (this.phase !== 'commit' || m.r !== this.round || !this.theirC || this.theirR || this.revealing) throw new NetError('protocol', 'revelação fora de hora');
          this.revealing = true;
          this._checkReveal(m).then(() => { this.revealing = false; this._maybeDeal(); }, e => this._kill(e.code || 'protocol', e));
          return;
        case 'rp': case 'rr':
          if (this.phase === 'countdown' || (this.phase === 'commit' && this.st)) {
            if (this.pre.length >= PREQUEUE) throw new NetError('protocol', 'pedidos demais antes do início');
            this.pre.push(m); return;
          }
          return this._guestRequest(m);
        case 'again': return this._onAgain(m);
        default: throw new NetError('protocol', 'mensagem que o anfitrião não recebe: ' + m.t);
      }
    }
    _guestRequest(m) {
      const ev = m.t === 'rp' ? { k: 'p', w: 1, s: m.s, p: m.p } : { k: 'r', w: 1 };
      const nx = this.phase === 'play' ? apply(this.st, ev) : null;
      if (!nx) { this._send({ t: 'rj', n: this.st ? this.st.n : 0 }); return; }
      this._commit(ev, nx);
    }
    _commit(ev, nx) {
      this.st = nx;
      const h = hash(nx);
      this._send(ev.k === 'p' ? { t: 'ep', n: nx.n, w: ev.w, s: ev.s, p: ev.p, h } : { t: 'er', n: nx.n, w: ev.w, h });
      this._afterChange(ev);
    }
    /** Jogada do anfitrião (índices na visão dele, que é a canônica). */
    play(slot, pile) {
      if (this.dead || this.phase !== 'play') return false;
      const ev = { k: 'p', w: 0, s: slot, p: pile }, nx = apply(this.st, ev);
      if (!nx) return false;
      this._commit(ev, nx); return true;
    }
    ready() {
      if (this.dead || this.phase !== 'play') return false;
      const ev = { k: 'r', w: 0 }, nx = apply(this.st, ev);
      if (!nx) return false;
      this._commit(ev, nx); return true;
    }
    legal() { return this.phase === 'play' ? SE.legal(this.st.s, 0) : []; }
  }

  /* ---------- convidado ---------- */
  class Guest extends Base {
    constructor(peer, opts) { super(peer, 1, opts); this.pending = []; this.goSeen = false; }
    _maybeAgain() { /* o anfitrião manda o novo compromisso quando os dois pediram */ }
    /** Estado otimista: o confirmado mais os pedidos ainda sem resposta (os que deixaram de valer são pulados). */
    _spec() {
      let s = this.st;
      for (const q of this.pending) { const nx = apply(s, q); if (nx) s = nx; }
      return s;
    }
    view() { return this.st ? view(this._spec(), 1) : null; }
    _dealt() { this._emit({ type: 'dealt', view: this.view() }); if (this.goSeen) this._startCountdown(); }
    _startCountdown() { this._countdown(() => { this.phase = 'play'; this._emit({ type: 'play' }); }); }
    _on(m) {
      switch (m.t) {
        case 'sc': {
          const fresh = this.phase === 'lobby' && m.r === 1;
          const rematch = this.phase === 'over' && m.r === this.round + 1 && this.wantAgain[0] && this.wantAgain[1];
          if (!fresh && !rematch) throw new NetError('protocol', 'compromisso fora de hora');
          this._newRound(m.r); this.pending = []; this.goSeen = false;
          this.theirC = m.c;
          if (rematch) this._emit({ type: 'round', r: this.round });
          this._sendCommit(); return;
        }
        case 'sr':
          if (this.phase !== 'commit' || m.r !== this.round || this.theirR || this.revealing || !this.myC) throw new NetError('protocol', 'revelação fora de hora');
          this.revealing = true;
          this._checkReveal(m).then(() => { this.revealing = false; this._maybeDeal(); }, e => this._kill(e.code || 'protocol', e));
          return;
        case 'go':
          if (this.phase !== 'commit' || m.r !== this.round || this.goSeen || !this.sentReveal) throw new NetError('protocol', 'go fora de hora');
          this.goSeen = true;
          if (this.st) this._startCountdown();
          return;
        case 'ep': case 'er': return this._event(m);
        case 'rj': return this._reject(m);
        case 'again': return this._onAgain(m);
        default: throw new NetError('protocol', 'mensagem que o convidado não recebe: ' + m.t);
      }
    }
    _event(m) {
      // o anfitrião pode começar a jogar enquanto a contagem daqui ainda corre (atraso da rede)
      if (!this.st || !this.goSeen || (this.phase !== 'countdown' && this.phase !== 'play')) throw new NetError('protocol', 'evento fora de hora');
      if (m.n !== this.st.n + 1) throw new NetError('desync', 'evento fora de sequência');
      const ev = m.t === 'ep' ? { k: 'p', w: m.w, s: m.s, p: m.p } : { k: 'r', w: m.w };
      if (ev.w === 1) {
        const head = this.pending[0];
        if (!head || head.k !== ev.k || (ev.k === 'p' && (head.s !== ev.s || head.p !== ev.p))) throw new NetError('cheat', 'jogada em meu nome que eu não pedi');
        this.pending.shift();
      }
      const nx = apply(this.st, ev);
      if (!nx) throw new NetError('cheat', 'jogada ilegal do anfitrião');
      if (hash(nx) !== m.h) throw new NetError('desync', 'estado divergente');
      this.st = nx;
      this._afterChange(ev);
    }
    _reject(m) {
      const head = this.pending[0];
      if (!head || !this.st || m.n !== this.st.n) throw new NetError('cheat', 'recusa sem pedido ou fora de sequência');
      if (this.phase === 'play' && apply(this.st, head)) throw new NetError('cheat', 'recusa de jogada legal');
      this.pending.shift();
      this._emit({ type: 'rejected', req: head });
    }
    /** Pede uma jogada. `pile` na visão do convidado. Devolve false se nem localmente é legal. */
    play(slot, pile) {
      if (this.dead || this.phase !== 'play' || this.pending.length >= PENDING) return false;
      const p = toCanonPile(1, pile), ev = { k: 'p', w: 1, s: slot, p };
      if (!apply(this._spec(), ev)) return false;
      if (this.pending.some(q => q.k === 'p' && q.s === slot)) return false;     // essa carta já está a caminho
      this.pending.push(Object.assign({ at: this.now() }, ev));
      this._send({ t: 'rp', s: slot, p });
      return 'pending';
    }
    ready() {
      if (this.dead || this.phase !== 'play' || this.pending.length >= PENDING) return false;
      const ev = { k: 'r', w: 1 };
      if (!apply(this._spec(), ev) || this.pending.some(q => q.k === 'r')) return false;
      this.pending.push(Object.assign({ at: this.now() }, ev));
      this._send({ t: 'rr' });
      return 'pending';
    }
    /** Chamar periodicamente: pedido parado demais significa anfitrião travado ou segurando a jogada. */
    tick() {
      if (this.dead || !this.pending.length) return;
      if (this.now() - this.pending[0].at > STALE_MS) this._kill('timeout');
    }
    legal() { return this.phase === 'play' ? SE.legal(this._spec().s, 1).map(m => ({ slot: m.slot, pile: toCanonPile(1, m.pile) })) : []; }
    isPending(slot) { return this.pending.some(q => q.k === 'p' && q.s === slot); }
  }

  root.PacSpeedNet = Object.freeze({ GAME, Host, Guest, apply, initial, settle, hash, deckFrom, commitOf, view, toCanonPile, LIMITS: { MAXN, PENDING, STALE_MS, PREQUEUE, COUNTDOWN_MS } });
  if (typeof module !== 'undefined') module.exports = root.PacSpeedNet;
})(typeof window !== 'undefined' ? window : globalThis);

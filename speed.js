/* Speed: regras e robô. Sem DOM, roda no navegador e no Node.
   Cartas: número 0..51 = naipe*13 + (valor-1), como no resto do app.
   Cada jogador tem 5 cartas na mão (viradas) e uma pilha de compra de 20. No meio, duas pilhas.
   Vale jogar uma carta de valor um acima ou um abaixo do topo (A liga com 2 e com K).
   A mão é completada da pilha de compra a cada jogada. Quem zerar mão e compra primeiro vence.
   Sem jogadas para os dois: cada um precisa tocar no próprio monte. Quando os dois estão prontos, cada um vira uma carta da compra no meio
   (você na esquerda, o robô na direita). */
(function (root) {
  'use strict';
  const HAND = 5, DRAW = 20;
  const rank = n => n % 13;
  const near = (a, b) => { const d = Math.abs(rank(a) - rank(b)); return d === 1 || d === 12; };

  function mulberry(seed) {
    let a = (seed >>> 0) || 1;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  /** true se `d` é exatamente uma permutação de 0..51 (baralho vindo de fora, como no jogo em rede). */
  function isDeck(d) {
    if (!Array.isArray(d) || d.length !== 52) return false;
    const seen = new Uint8Array(52);
    for (const c of d) { if (!Number.isInteger(c) || c < 0 || c > 51 || seen[c]) return false; seen[c] = 1; }
    return true;
  }
  /** Distribui a partir de uma semente (contra o robô) ou de um baralho já embaralhado (em rede). */
  function deal(seed, given) {
    let deck;
    if (given !== undefined) {
      if (!isDeck(given)) throw new TypeError('baralho inválido');
      deck = given.slice();
    } else {
      const rng = mulberry(seed); deck = Array.from({ length: 52 }, (_, i) => i);
      for (let i = 51; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    }
    let k = 0; const take = n => deck.slice(k, k += n);
    const hand = [take(HAND), take(HAND)], draw = [take(DRAW), take(DRAW)], center = [[deck[k++]], [deck[k++]]];
    return { hand, draw, center, over: null, plays: [0, 0] };
  }
  const clone = s => ({ hand: s.hand.map(h => h.slice()), draw: s.draw.map(d => d.slice()), center: s.center.map(c => c.slice()), over: s.over, plays: s.plays.slice() });
  const top = (s, p) => s.center[p][s.center[p].length - 1];
  const left = (s, who) => s.hand[who].filter(c => c !== null).length + s.draw[who].length;

  /** Jogadas legais de um jogador: { slot, pile } */
  function legal(s, who) {
    const out = [];
    s.hand[who].forEach((c, slot) => { if (c === null) return; for (let p = 0; p < 2; p++) if (near(c, top(s, p))) out.push({ slot, pile: p }); });
    return out;
  }
  function play(s, who, slot, pile) {
    const c = s.hand[who][slot];
    if (s.over || c === null || c === undefined || !near(c, top(s, pile))) return null;
    const n = clone(s);
    n.center[pile].push(c);
    n.hand[who][slot] = n.draw[who].length ? n.draw[who].shift() : null;
    n.plays[who]++;
    if (!left(n, who)) n.over = { winner: who, why: 'cards' };
    return n;
  }
  const stuck = s => !legal(s, 0).length && !legal(s, 1).length;
  /** Os dois viram uma carta da compra no meio. Se nenhum tem mais compra, a partida acaba pelo menor resto. */
  function flip(s) {
    const n = clone(s);
    if (!n.draw[0].length && !n.draw[1].length) {
      const a = left(n, 0), b = left(n, 1);
      n.over = { winner: a === b ? null : (a < b ? 0 : 1), why: 'stuck' };
      return n;
    }
    for (let who = 0; who < 2; who++) if (n.draw[who].length) n.center[who].push(n.draw[who].shift());
    return n;
  }

  /** Dificuldade do robô: tempo de reação em ms (sorteado entre lo e hi) a cada jogada. */
  const LEVELS = { facil: { lo: 2300, hi: 4000 }, normal: { lo: 1300, hi: 2300 }, dificil: { lo: 750, hi: 1350 } };

  /** Uma partida em tempo (ms) controlado por step(dt): serve para o jogo e para simular. */
  function Match(seed, level, opts) {
    opts = opts || {};
    this.s = deal(seed); this.clock = 0;
    this.cfg = typeof level === 'string' ? LEVELS[level] : level;
    this.rng = mulberry((seed ^ 0x9e3779b9) >>> 0);
    this.botAt = null; this.stuck = false; this.ready = [false, false]; this.readyAt = [null, null];
    this.sim = opts.human || null; this.simAt = null;   // "humano" automático, só para simulação
    this.on = opts.on || (() => {});
  }
  Match.prototype.rand = function (lo, hi) { return lo + (hi - lo) * this.rng(); };
  Match.prototype.apply = function (who, slot, pile) {
    const n = play(this.s, who, slot, pile);
    if (!n) return false;
    this.s = n;
    // o meio mudou: quem ainda não agiu precisa olhar de novo
    const min = this.clock + this.cfg.lo * 0.5;
    if (this.botAt !== null && this.botAt < min) this.botAt = min;
    this.on({ type: 'play', who, slot, pile, state: n });
    if (n.over) this.on({ type: 'over', state: n });
    return true;
  };
  Match.prototype.human = function (slot, pile) { return this.apply(0, slot, pile); };
  Match.prototype.pick = function (who, cfg) {
    const ms = legal(this.s, who);
    if (!ms.length) return null;
    return ms[Math.floor(this.rng() * ms.length)];
  };
  /** Toque no próprio monte: só vale quando os dois estão sem jogadas. */
  Match.prototype.humanFlip = function () {
    if (!this.stuck || this.s.over || this.ready[0]) return false;
    this.ready[0] = true; this.on({ type: 'ready', who: 0, state: this.s });
    this.tryFlip(); return true;
  };
  Match.prototype.tryFlip = function () {
    if (!this.ready[0] || !this.ready[1]) return;
    this.stuck = false; this.ready = [false, false]; this.readyAt = [null, null]; this.botAt = null; this.simAt = null;
    this.s = flip(this.s);
    this.on({ type: 'flip', state: this.s });
    if (this.s.over) this.on({ type: 'over', state: this.s });
  };
  Match.prototype.step = function (dt) {
    if (this.s.over) return;
    this.clock += dt;
    if (stuck(this.s)) {
      if (!this.stuck) {   // acabou de travar: quem não tem monte já está pronto; o robô "toca" depois de um tempo
        this.stuck = true;
        this.ready = [!this.s.draw[0].length, !this.s.draw[1].length];
        this.readyAt = [this.sim ? this.clock + this.rand(this.sim.lo, this.sim.hi) * 0.6 : null, this.clock + this.rand(this.cfg.lo, this.cfg.hi) * 0.4];
        this.on({ type: 'stuck', state: this.s, ready: this.ready.slice() });
      }
      if (!this.ready[1] && this.clock >= this.readyAt[1]) { this.ready[1] = true; this.on({ type: 'ready', who: 1, state: this.s }); }
      if (this.sim && !this.ready[0] && this.clock >= this.readyAt[0]) { this.ready[0] = true; this.on({ type: 'ready', who: 0, state: this.s }); }
      this.tryFlip();
      return;
    }
    this.stuck = false;
    // robô
    if (!legal(this.s, 1).length) this.botAt = null;
    else {
      if (this.botAt === null) this.botAt = this.clock + this.rand(this.cfg.lo, this.cfg.hi);
      if (this.clock >= this.botAt) { const m = this.pick(1); this.botAt = null; if (m) this.apply(1, m.slot, m.pile); }
    }
    // humano simulado
    if (this.sim && !this.s.over) {
      if (!legal(this.s, 0).length) this.simAt = null;
      else {
        if (this.simAt === null) this.simAt = this.clock + this.rand(this.sim.lo, this.sim.hi);
        if (this.clock >= this.simAt) { const m = this.pick(0); this.simAt = null; if (m) this.apply(0, m.slot, m.pile); }
      }
    }
  };

  /** Simula uma partida inteira (robô contra um humano com tempo de reação sim). Devolve { winner, ms }. */
  function simulate(seed, level, human, stepMs) {
    const m = new Match(seed, level, { human });
    let guard = 0;
    while (!m.s.over && guard++ < 400000) m.step(stepMs || 50);
    return { winner: m.s.over ? m.s.over.winner : -1, ms: m.clock, why: m.s.over && m.s.over.why, left: [left(m.s, 0), left(m.s, 1)] };
  }

  root.SpeedEngine = { deal, isDeck, clone, legal, play, stuck, flip, near, left, top, Match, simulate, LEVELS, HAND, DRAW, mulberry };
  if (typeof module !== 'undefined') module.exports = root.SpeedEngine;
})(typeof window !== 'undefined' ? window : globalThis);

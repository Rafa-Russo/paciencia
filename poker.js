/* Texas Hold'em sem limite, em torneio: só as regras, sem tela, sem sorteio e sem cartas escondidas.

   O motor não conhece a mão de ninguém. Ele pede o que falta e espera:
     phase 'bet'    alguém precisa agir (turn)
     phase 'board'  faltam `need` cartas na mesa        -> board(g, cartas)
     phase 'show'   quem está em `showers` abre a mão   -> show(g, { cadeira: [c, c] })
     phase 'done'   a mão acabou                        -> next(g)
     phase 'over'   sobrou um
   Assim o mesmo motor serve para jogar sozinho e em rede. Cartas: 0..51 = naipe * 13 + (valor - 1). Regras em docs/poker.md. */
(function (root) {
  'use strict';
  const START = 1500, LEVEL_HANDS = 8;
  const LEVELS = [[10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600], [500, 1000], [1000, 2000], [2000, 4000]];
  const NAMES = ['', 'Straight flush', 'Quadra', 'Full house', 'Flush', 'Sequência', 'Trinca', 'Dois pares', 'Par', 'Carta alta'];

  let lib = root.PokerForca || null;
  const force = () => lib || (lib = root.PokerForca || (typeof require !== 'undefined' ? (p => ({ evaluate: p.evaluateCardCodes, category: p.rankCardCodes }))(require('phe')) : null));
  const code = c => ((c % 13 + 12) % 13) * 4 + (c / 13 | 0);           // a biblioteca conta 2..A, e o app A..K
  /** Força de 5 a 7 cartas: quanto MENOR, melhor. */
  const strength = cards => force().evaluate(cards.map(code));
  const handName = cards => { const n = NAMES[force().category(cards.map(code)) + 1]; return n === 'Straight flush' && strength(cards) === 1 ? 'Royal flush' : n; };

  function create(n, o) {
    if (!Number.isInteger(n) || n < 2 || n > 6) throw new Error('poker é de 2 a 6');
    const stack = (o && o.stack) || START;
    return { n, stacks: Array(n).fill(stack), button: (o && o.button) || 0, hand: 0, phase: 'deal', out: [], winner: null, history: [] };
  }
  const level = hand => LEVELS[Math.min(LEVELS.length - 1, Math.floor((hand - 1) / LEVEL_HANDS))];
  const after = (g, p, ok) => { for (let i = 1; i <= g.n; i++) { const q = (p + i) % g.n; if (ok(q)) return q; } return -1; };
  const live = (g, p) => g.dealt[p] && !g.folded[p];                    // ainda disputa o pote
  const active = (g, p) => live(g, p) && g.stacks[p] > 0;               // ainda pode apostar
  const list = (g, f) => { const a = []; for (let p = 0; p < g.n; p++) if (f(g, p)) a.push(p); return a; };
  const pot = g => g.total.reduce((a, b) => a + b, 0);

  function put(g, p, n) { n = Math.min(n, g.stacks[p]); g.stacks[p] -= n; g.bet[p] += n; g.total[p] += n; return n; }

  function deal(g) {
    if (g.phase !== 'deal') throw new Error('fora de hora');
    g.hand++; [g.sb, g.bb] = level(g.hand);
    g.before = g.stacks.slice(); g.dealt = g.stacks.map(s => s > 0); g.folded = Array(g.n).fill(false);
    g.bet = Array(g.n).fill(0); g.total = Array(g.n).fill(0); g.acted = Array(g.n).fill(false);
    g.table = []; g.need = 0; g.showers = null; g.result = null; g.last = Array(g.n).fill(null);
    const inHand = p => g.dealt[p];
    if (!g.dealt[g.button]) g.button = after(g, g.button, inHand);
    const two = g.dealt.filter(Boolean).length === 2;
    g.sbAt = two ? g.button : after(g, g.button, inHand); g.bbAt = after(g, g.sbAt, inHand);      // a dois, quem dá paga a menor
    put(g, g.sbAt, g.sb); put(g, g.bbAt, g.bb);
    g.high = g.bb; g.step = g.bb;                                       // aposta a cobrir e tamanho mínimo do aumento
    g.phase = 'bet'; g.turn = g.bbAt; advance(g);
    return g;
  }
  /** O que p pode fazer. call = quanto falta; min e max = até quanto dá para aumentar (total da rodada), 0 se não dá. */
  function can(g, p) {
    const o = { fold: false, check: false, call: 0, min: 0, max: 0 };
    if (g.phase !== 'bet' || g.turn !== p) return o;
    const owe = g.high - g.bet[p], all = g.bet[p] + g.stacks[p];
    o.fold = true; o.check = owe <= 0; o.call = owe > 0 ? Math.min(owe, g.stacks[p]) : 0;
    // quem já agiu só pode aumentar de novo se veio um aumento completo; e não adianta aumentar contra quem já apostou tudo
    if (all > g.high && !g.acted[p] && list(g, active).some(q => q !== p)) { o.max = all; o.min = Math.min(all, g.high + g.step); }
    return o;
  }
  /** a: { do: 'fold' | 'check' | 'call' } ou { do: 'raise', to } (total da rodada). */
  function act(g, p, a) {
    const c = can(g, p); if (!c.fold || !a) return false;
    if (a.do === 'fold') g.folded[p] = true;
    else if (a.do === 'check') { if (!c.check) return false; }
    else if (a.do === 'call') { if (!c.call) return false; put(g, p, c.call); }
    else if (a.do === 'raise') {
      if (!c.max || !Number.isInteger(a.to) || a.to < c.min || a.to > c.max) return false;
      const up = a.to - g.high; put(g, p, a.to - g.bet[p]); g.high = a.to;
      if (up >= g.step) { g.step = up; g.acted.fill(false); }           // aumento completo reabre a rodada
    } else return false;
    g.acted[p] = true; g.last[p] = a.do === 'raise' && !g.stacks[p] ? 'allin' : a.do;
    advance(g); return true;
  }
  function advance(g) {
    const alive = list(g, live);
    if (alive.length === 1) { refund(g); return settle(g, { [alive[0]]: 0 }, 'fold'); }
    const can1 = list(g, active);
    // precisa agir: quem ainda deve, ou quem não agiu quando há mais de um com fichas
    const q = after(g, g.turn, p => active(g, p) && (g.bet[p] < g.high || (!g.acted[p] && can1.length > 1)));
    if (q >= 0) { g.turn = q; return; }
    refund(g); g.turn = -1; g.bet.fill(0);
    if (g.table.length === 5) { g.phase = 'show'; g.showers = alive; return; }
    g.phase = 'board'; g.need = g.table.length ? 1 : 3;
  }
  /** O que ninguém pagou volta para quem apostou. */
  function refund(g) {
    const s = g.total.slice().sort((a, b) => b - a), p = g.total.indexOf(s[0]);
    if (s[0] > s[1]) { const x = s[0] - s[1]; g.total[p] -= x; g.stacks[p] += x; }
  }
  function board(g, cards) {
    if (g.phase !== 'board' || !Array.isArray(cards) || cards.length !== g.need) return false;
    const all = g.table.concat(cards);
    if (all.some(c => !Number.isInteger(c) || c < 0 || c > 51) || new Set(all).size !== all.length) return false;
    g.table = all; g.need = 0; g.high = 0; g.step = g.bb; g.acted.fill(false); g.last = g.last.map((x, p) => (x === 'allin' || x === 'fold' ? x : null));
    g.phase = 'bet'; g.turn = g.button; advance(g); return true;
  }
  /** Potes: cada um com o valor e quem pode ganhar. */
  function pots(g) {
    const out = []; let low = 0;
    for (const lv of [...new Set(list(g, live).map(p => g.total[p]))].sort((a, b) => a - b)) {
      let sum = 0; for (let p = 0; p < g.n; p++) sum += Math.max(0, Math.min(g.total[p], lv) - low);
      const who = list(g, live).filter(p => g.total[p] >= lv);
      if (sum) out.push({ sum, who }); low = lv;
    }
    const extra = g.total.reduce((a, t) => a + Math.max(0, t - low), 0);              // de quem desistiu depois de apostar mais
    if (extra && out.length) out[out.length - 1].sum += extra;
    return out;
  }
  function show(g, hands) {
    if (g.phase !== 'show') return false;
    const all = g.table.slice(), s = {};
    for (const p of g.showers) { const h = hands[p]; if (!Array.isArray(h) || h.length !== 2 || h.some(c => !Number.isInteger(c) || c < 0 || c > 51)) return false; all.push(...h); }
    if (new Set(all).size !== all.length) return false;
    for (const p of g.showers) s[p] = strength(g.table.concat(hands[p]));
    settle(g, s, 'show', hands); return true;
  }
  function settle(g, s, why, hands) {
    const won = Array(g.n).fill(0), detail = [];
    for (const x of pots(g)) {
      const best = Math.min(...x.who.map(p => s[p])), w = x.who.filter(p => s[p] === best), each = Math.floor(x.sum / w.length); let rest = x.sum - each * w.length;
      w.forEach(p => { won[p] += each; });
      for (let q = g.button; rest > 0; rest--) { q = after(g, q, p => w.includes(p)); won[q]++; }                   // sobra: a partir da esquerda de quem dá
      detail.push({ sum: x.sum, who: w, of: x.who });
    }
    won.forEach((x, p) => { g.stacks[p] += x; });
    end(g, { why, won, pots: detail, hands: hands || null });
  }
  function end(g, result) {
    g.result = result; g.turn = -1; g.bet.fill(0);
    const gone = list(g, (_, p) => g.dealt[p] && g.stacks[p] === 0).sort((a, b) => g.before[a] - g.before[b]);       // na mesma mão, cai antes quem tinha menos
    g.out.push(...gone); result.gone = gone;
    const left = list(g, (_, p) => g.stacks[p] > 0);
    g.phase = left.length === 1 ? 'over' : 'done'; g.winner = left.length === 1 ? left[0] : null;
  }
  /** Alguém saiu da mesa: a mão é cancelada. A aposta dele é dividida entre quem ainda jogava, e o resto volta. */
  function forfeit(g, p) {
    if (!['bet', 'board', 'show'].includes(g.phase) || !g.dealt[p]) return false;
    let to = list(g, live).filter(q => q !== p); if (!to.length) to = list(g, (_, q) => g.dealt[q] && q !== p);
    const won = g.total.slice(); let x = won[p]; won[p] = 0;
    const each = Math.floor(x / to.length); to.forEach(q => { won[q] += each; x -= each; });
    for (let q = g.button; x > 0; x--) { q = after(g, q, r => to.includes(r)); won[q]++; }
    won.forEach((v, q) => { g.stacks[q] += v; });
    end(g, { why: 'left', won, pots: [], hands: null }); return true;
  }
  /** Mão anulada: tudo volta para quem apostou. */
  function cancel(g) {
    if (!['bet', 'board', 'show'].includes(g.phase)) return false; const won = g.total.slice(); won.forEach((v, q) => { g.stacks[q] += v; });
    end(g, { why: 'void', won, pots: [], hands: null }); return true;
  }
  function next(g) { if (g.phase !== 'done') return false; g.button = after(g, g.button, p => g.stacks[p] > 0); g.phase = 'deal'; return true; }

  root.Poker = Object.freeze({ START, LEVEL_HANDS, LEVELS, create, level, deal, can, act, board, show, forfeit, cancel, next, pots, pot, strength, handName, live, active });
  if (typeof module !== 'undefined') module.exports = root.Poker;
})(typeof window !== 'undefined' ? window : globalThis);

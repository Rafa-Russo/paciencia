/* 21 (blackjack): regras e banca. Sem DOM, roda no navegador e no Node.
   Regras: 6 baralhos, a banca para em 17 (também no 17 com ás valendo 11) e confere o blackjack antes da sua jogada.
   Blackjack paga 3 para 2. Dobrar com as duas primeiras cartas, dividir uma vez (ases divididos recebem uma carta cada),
   dobrar depois de dividir. Sem seguro e sem desistência. As fichas são só do jogo.
   O estado é um objeto simples, que vai para o armazenamento local como está. As mãos guardam a POSIÇÃO da carta no monte
   (s.shoe[i] = 0..51, naipe*13 + valor-1): com 6 baralhos a mesma carta se repete, e a posição identifica cada uma na tela. */
(function (root) {
  'use strict';
  const DECKS = 6, SIZE = DECKS * 52, CUT = Math.floor(SIZE * .75), START = 1000, MIN = 10;
  const RULES = { hitSoft17: false, surrender: 'none', double: 'any', doubleAfterSplit: true, resplitAces: false, offerInsurance: false, numberOfDecks: DECKS, maxSplitHands: 2, strategyComplexity: 'advanced' };

  function shuffled(rnd) {
    const d = Array.from({ length: SIZE }, (_, i) => i % 52);
    for (let i = SIZE - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    return d;
  }
  const create = rnd => ({ v: 1, bank: START, bet: 50, phase: 'bet', shoe: shuffled(rnd), pos: 0, dealer: [], hands: [], cur: 0, streak: 0, paid: 0 });
  /** Valor de 1 a 10 (ás = 1, figuras = 10): o formato da biblioteca de estratégia. */
  const value = (s, i) => Math.min(10, s.shoe[i] % 13 + 1);
  /** Total da mão; soft = um ás está valendo 11. */
  function total(s, cards) {
    let t = 0, ace = false;
    for (const i of cards) { const v = value(s, i); t += v; if (v === 1) ace = true; }
    return ace && t <= 11 ? { t: t + 10, soft: true } : { t, soft: false };
  }
  const natural = (s, cards) => cards.length === 2 && total(s, cards).t === 21;
  const draw = s => s.pos++;
  const clampBet = (s, bet) => Math.max(0, Math.min(Math.floor(bet / MIN) * MIN, Math.floor(s.bank / MIN) * MIN));

  /** Começa uma mão. Devolve false se a aposta não vale. fresh: o monte foi embaralhado (as posições recomeçam). */
  function deal(s, bet, rnd) {
    if (s.phase === 'play' || !Number.isInteger(bet) || bet < MIN || bet % MIN || bet > s.bank) return false;
    if (s.pos > CUT) { s.shoe = shuffled(rnd); s.pos = 0; }
    s.bank -= bet; s.bet = bet; s.paid = 0; s.cur = 0; s.phase = 'play';
    const a = draw(s), up = draw(s), b = draw(s), hole = draw(s);
    s.dealer = [up, hole];
    s.hands = [{ cards: [a, b], bet, doubled: false, done: false, res: null, pay: 0 }];
    if (natural(s, s.dealer) || natural(s, s.hands[0].cards)) { s.hands[0].done = true; settle(s); }
    return true;
  }
  /** O que dá para fazer agora. */
  function can(s) {
    const h = s.phase === 'play' ? s.hands[s.cur] : null;
    if (!h) return { hit: false, stand: false, double: false, split: false };
    const two = h.cards.length === 2, rich = s.bank >= h.bet;
    return { hit: true, stand: true, double: two && rich, split: two && rich && s.hands.length === 1 && value(s, h.cards[0]) === value(s, h.cards[1]) };
  }
  function act(s, what) {
    if (!can(s)[what]) return false;
    const h = s.hands[s.cur];
    if (what === 'hit') h.cards.push(draw(s));
    else if (what === 'stand') h.done = true;
    else if (what === 'double') { s.bank -= h.bet; h.bet *= 2; h.doubled = true; h.cards.push(draw(s)); h.done = true; }
    else {
      s.bank -= h.bet;
      const aces = value(s, h.cards[0]) === 1, n = { cards: [h.cards.pop()], bet: h.bet, doubled: false, done: aces, res: null, pay: 0 };
      h.cards.push(draw(s)); n.cards.push(draw(s)); h.done = aces;
      s.hands.push(n);
    }
    for (const x of s.hands) if (total(s, x.cards).t >= 21) x.done = true;      // 21 ou estouro encerra a mão
    while (s.cur < s.hands.length && s.hands[s.cur].done) s.cur++;
    if (s.cur >= s.hands.length) { if (s.net21) { s.cur = -1; s.phase = 'wait'; } else settle(s); }
    return true;
  }
  /** A banca joga (só se sobrou mão viva) e paga. */
  function settle(s) {
    const split = s.hands.length > 1, dBJ = natural(s, s.dealer), pBJ = !split && natural(s, s.hands[0].cards);
    if (!dBJ && !pBJ && s.hands.some(h => total(s, h.cards).t <= 21)) while (total(s, s.dealer).t < 17) s.dealer.push(draw(s));
    pay(s);
  }
  function pay(s) {
    const split = s.hands.length > 1, dBJ = natural(s, s.dealer), pBJ = !split && natural(s, s.hands[0].cards);
    const d = total(s, s.dealer).t;
    let staked = 0;
    for (const h of s.hands) {
      const t = total(s, h.cards).t; staked += h.bet;
      if (t > 21) h.res = 'bust';
      else if (pBJ && !dBJ) h.res = 'bj';
      else if (dBJ && !pBJ) h.res = 'lose';
      else h.res = d > 21 || t > d ? 'win' : t === d ? 'push' : 'lose';
      h.pay = h.res === 'bj' ? h.bet * 5 / 2 : h.res === 'win' ? h.bet * 2 : h.res === 'push' ? h.bet : 0;
      s.paid += h.pay;
    }
    // em rede a 2ª carta da banca só sai no fim: se der blackjack, volta tudo que passou da aposta inicial
    if (s.net21 && dBJ && staked > s.bet) { s.back = staked - s.bet; s.paid += s.back; }
    s.bank += s.paid; s.net = s.paid - staked; s.cur = -1; s.phase = 'done';
    if (s.net > 0) s.streak++; else if (s.net < 0) s.streak = 0;
  }
  const broke = s => s.phase !== 'play' && s.bank < MIN;
  function refill(s) { if (broke(s)) { s.bank = START; s.bet = 50; s.streak = 0; s.phase = 'bet'; s.hands = []; s.dealer = []; s.paid = 0; } }

  /* ---------- mesa em rede (net/21-net.js): as cartas chegam uma a uma e a banca só compra quando os dois terminam ---------- */
  const NEED = { hit: 1, stand: 0, double: 1, split: 2 };                                 // cartas que cada jogada pede
  const seat = bank => ({ v: 1, net21: true, bank, bet: 50, phase: 'bet', shoe: [], pos: 0, dealer: [], hands: [], cur: 0, streak: 0, paid: 0, net: 0, back: 0 });
  /** Abre a mão com a aposta, as duas cartas do jogador e a carta aberta da banca. */
  function open(s, bet, cards, up) {
    s.shoe = [cards[0], cards[1], up]; s.pos = 3; s.bank -= bet; s.bet = bet; s.paid = 0; s.back = 0; s.net = 0; s.cur = 0; s.phase = 'play'; s.dealer = [2];
    s.hands = [{ cards: [0, 1], bet, doubled: false, done: false, res: null, pay: 0 }];
    if (natural(s, s.hands[0].cards)) { s.hands[0].done = true; s.cur = -1; s.phase = 'wait'; }
  }
  /** Jogada com as cartas já sorteadas. */
  function actWith(s, what, cards) {
    if (!can(s)[what] || cards.length !== NEED[what]) return false;
    s.shoe.push(...cards); return act(s, what);
  }
  /** A banca precisa de mais uma carta? Vale para todos os lugares da mesa ao mesmo tempo. */
  function dealerMore(seats) {
    const s = seats[0];
    if (s.dealer.length < 2) return true;
    if (natural(s, s.dealer) || total(s, s.dealer).t >= 17) return false;
    return seats.some(x => !(x.hands.length === 1 && natural(x, x.hands[0].cards)) && x.hands.some(h => total(x, h.cards).t <= 21));
  }
  function dealerCard(seats, c) { for (const s of seats) { s.shoe.push(c); s.dealer.push(s.pos++); } }

  /** Melhor jogada pela estratégia básica (biblioteca blackjack-strategy), já sem o que as fichas não cobrem. */
  function advice(s, best) {
    const c = can(s); if (!c.hit) return null;
    const h = s.hands[s.cur], cards = h.cards.map(i => value(s, i)), pair = cards.length === 2 && cards[0] === cards[1];
    const r = best(cards, value(s, s.dealer[0]), s.hands.length, true, { ...RULES, double: c.double ? 'any' : 'none', maxSplitHands: pair && c.split ? 2 : 1 });
    return c[r] ? r : 'hit';
  }

  /** Estado vindo do armazenamento: só entra se fizer sentido inteiro. */
  function valid(s) {
    const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
    if (!s || s.v !== 1 || !int(s.bank, 0, 1e12) || !int(s.bet, 0, 1e12) || !int(s.pos, 0, SIZE) || !int(s.streak, 0, 1e9) || !int(s.paid, 0, 1e13)) return false;
    if (!['bet', 'play', 'done'].includes(s.phase) || !Array.isArray(s.shoe) || s.shoe.length !== SIZE || !Array.isArray(s.hands) || !Array.isArray(s.dealer)) return false;
    const n = new Uint8Array(52);
    for (const c of s.shoe) { if (!int(c, 0, 51) || ++n[c] > DECKS) return false; }
    const seen = new Set(), ok = cs => Array.isArray(cs) && cs.length >= 2 && cs.every(i => int(i, 0, s.pos - 1) && !seen.has(i) && seen.add(i));
    if (s.phase === 'bet') return !s.hands.length && !s.dealer.length;
    if (!ok(s.dealer) || !int(s.hands.length, 1, 2) || !s.hands.every(h => h && ok(h.cards) && int(h.bet, MIN, 1e12) && typeof h.done === 'boolean')) return false;
    if (s.phase === 'play') return int(s.cur, 0, s.hands.length - 1) && !s.hands[s.cur].done;
    return Number.isInteger(s.net) && s.hands.every(h => ['bust', 'bj', 'win', 'push', 'lose'].includes(h.res));
  }

  const api = { seat, open, actWith, dealerMore, dealerCard, pay, NEED, create, deal, can, act, total, value, natural, advice, valid, broke, refill, clampBet, START, MIN, RULES, CUT, SIZE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TwentyOne = api;
})(typeof window !== 'undefined' ? window : globalThis);

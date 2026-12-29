/* Robôs do truco e do poker: decidem por simulação. Sorteiam as cartas que não conhecem, jogam muitas vezes e escolhem
   o que dá mais certo, com um pouco de blefe.
   Recebem só o que um jogador na mesma cadeira veria: o estado público e as próprias cartas. */
(function (root) {
  'use strict';
  const node = typeof require !== 'undefined';
  const T = root.Truco || (node ? require('./truco.js') : null);

  const P = root.Poker || (node ? require('./poker.js') : null);

  function pick(pool, n, rnd) { const out = []; for (let i = 0; i < n; i++) { const j = i + Math.floor(rnd() * (pool.length - i)); [pool[i], pool[j]] = [pool[j], pool[i]]; out.push(pool[i]); } return out; }

  /* ---------- truco ---------- */
  /* Chance de ganhar a partida em cada placar, supondo mãos equilibradas: 65% valem 1 e 35% valem 3. */
  const WIN = (() => {
    const w = Array.from({ length: 13 }, () => Array(13).fill(0));
    const at = (a, b) => (a >= 12 ? 1 : b >= 12 ? 0 : w[a][b]);
    for (let s = 22; s >= 0; s--) for (let a = Math.min(11, s); a >= 0; a--) { const b = s - a; if (b > 11) break; w[a][b] = .5 * (.65 * (at(a + 1, b) + at(a, b + 1)) + .35 * (at(a + 3, b) + at(a, b + 3))); }
    return at;
  })();

  /** Um mundo possível: a mão de cada um, coerente com o que já se viu. */
  function world(g, me, mine, known, rnd) {
    const out = new Set([g.vira]); mine.forEach(c => { if (c !== null) out.add(c); });
    for (const t of g.tricks) for (const x of t.plays) if (x.card !== null) out.add(x.card);
    for (const x of g.table) if (x.card !== null) out.add(x.card);
    for (const k in known) known[k].forEach(c => out.add(c));
    const pool = T.DECK.filter(c => !out.has(c)), hands = [];
    // quem pediu truco costuma ter jogo: metade das mãos fracas é descartada no sorteio
    const loud = g.raiser !== null && g.raiser !== T.team(me);
    for (let tries = 0; ; tries++) {
      const cards = pick(pool, Math.min(pool.length, g.n * 3), rnd); let k = 0, top = 0;
      for (let p = 0; p < g.n; p++) {
        hands[p] = g.used[p].map((u, i) => (u ? null : p === me && mine[i] !== null ? mine[i] : known[p] ? known[p][i] : cards[k++]));
        if (T.team(p) !== T.team(me)) for (const c of hands[p]) if (c !== null) top = Math.max(top, T.power(c, g.vira));
      }
      if (!loud || top >= 8 || tries >= 4 || rnd() < .3) return hands;
    }
  }
  /** Jogada simples usada dentro da simulação: ganha com a menor que serve; se o parceiro já ganha ou não dá, a mais fraca. */
  function quick(vira, n, table, hand, p) {
    let lo = -1, hi = -1, win = -1, best = -1, bestT = null;
    for (const x of table) { const v = T.power(x.card, vira); if (v > best) { best = v; bestT = T.team(x.p); } }
    for (let i = 0; i < 3; i++) {
      if (hand[i] === null) continue; const v = T.power(hand[i], vira);
      if (lo < 0 || v < T.power(hand[lo], vira)) lo = i;
      if (hi < 0 || v > T.power(hand[hi], vira)) hi = i;
      if (v > best && (win < 0 || v < T.power(hand[win], vira))) win = i;
    }
    if (!table.length) return hi;
    return bestT === T.team(p) || win < 0 ? lo : win;
  }
  /** Joga a mão até o fim num mundo; devolve 1 se o lado de `me` ganha, 0 se perde, .5 se ninguém. */
  function rollout(g, hands, me, slot, down) {
    const h = hands.map(x => x.slice()), w = g.tricks.map(t => t.winner); let table = g.table.slice(), lead = g.lead, turn = g.turn;
    for (let guard = 0; guard < 12; guard++) {
      const mineNow = slot !== null && turn === me && guard === 0, i = mineNow ? slot : quick(g.vira, g.n, table, h[turn], turn);
      table.push({ p: turn, card: mineNow && down ? null : h[turn][i] }); h[turn][i] = null;
      if (table.length < g.n) { turn = (turn + 1) % g.n; continue; }
      const win = T.leading(g, table);
      if (win !== null) { let b = null; for (const x of table) if (T.team(x.p) === win && (!b || T.power(x.card, g.vira) > T.power(b.card, g.vira))) b = x; lead = b.p; }
      w.push(win); table = []; turn = lead;
      const r = T.handWinner(w); if (r !== undefined) return r === null ? .5 : r === T.team(me) ? 1 : 0;
    }
    return .5;
  }
  function chance(g, me, mine, known, sims, rnd, slot, down) { let s = 0; for (let k = 0; k < sims; k++) s += rollout(g, world(g, me, mine, known, rnd), me, slot, down); return s / sims; }

  /**
   * mine: as três cartas do robô (null nas já jogadas; tudo null na mão de ferro). o: { rnd, sims, known }
   * known: { cadeira: cartas } na mão de onze, quando o parceiro mostra.
   * Devolve { do: 'play', slot, down } | { do: 'raise' | 'accept' | 'run' }.
   */
  function truco(g, me, mine, o) {
    o = o || {}; const rnd = o.rnd || Math.random, sims = o.sims || 120, known = o.known || {}, can = T.can(g, me), t = T.team(me), us = g.score[t], them = g.score[1 - t];
    if (can.answer) {
      const p = chance(g, me, mine, known, sims * 2, rnd, null, false), eleven = g.phase === 'eleven';
      const stake = eleven ? 3 : g.ask.value, lost = eleven ? 1 : g.value;
      const go = p * WIN(us + stake, them) + (1 - p) * WIN(us, them + stake), no = WIN(us, them + lost);
      if (can.raise && p > .8 && rnd() < .6) return { do: 'raise' };
      return { do: go + (rnd() - .5) * .03 >= no ? 'accept' : 'run' };
    }
    if (!can.play) return null;
    const free = [0, 1, 2].filter(i => !g.used[me][i]);
    if (g.iron) return { do: 'play', slot: free[0], down: false };
    let best = null, bp = -1, top = -1;
    for (const i of free) {
      const v = T.power(mine[i], g.vira), p = chance(g, me, mine, known, sims, rnd, i, false) - v * .0015;       // em dúvida, guarda a forte
      if (p > bp) { bp = p; best = { do: 'play', slot: i, down: false }; } top = Math.max(top, v);
    }
    // o parceiro já leva a rodada e a carta não muda nada: às vezes joga coberta para não mostrar
    if (can.down && g.n === 4 && T.leading(g) === t && g.table.length === 3 && rnd() < .35) best.down = true;
    if (can.raise) {
      const need = us + g.value >= T.GOAL ? 2 : (them >= 9 ? .7 : .76) + (g.n === 4 ? .07 : 0);                                           // já ganha a partida sem subir: não sobe
      const bluff = need < 1 && bp > .2 && bp < .5 && g.value === 1 && rnd() < .05;
      if ((bp > need && rnd() < .4 + (bp - need)) || bluff) return { do: 'raise' };
    }
    return best;
  }

  /* ---------- poker ---------- */
  /** Força rápida de duas cartas (0 a ~1), só para sortear mãos plausíveis de quem aumentou. */
  function pre(a, b) {
    const r = c => (c % 13 + 12) % 13, x = Math.max(r(a), r(b)), y = Math.min(r(a), r(b));
    return Math.min(1, x === y ? .5 + x / 24 : (x * 1.6 + y) / 40 + ((a / 13 | 0) === (b / 13 | 0) ? .06 : 0) + (x - y < 3 ? .04 : 0));
  }
  /** Parte do pote que a mão costuma levar contra quem ainda está nela. */
  function equity(g, me, mine, sims, rnd) {
    const vs = []; for (let p = 0; p < g.n; p++) if (p !== me && P.live(g, p)) vs.push(p);
    const pool = []; for (let c = 0; c < 52; c++) if (!mine.includes(c) && !g.table.includes(c)) pool.push(c);
    const bold = vs.map(p => g.last[p] === 'raise' || g.last[p] === 'allin' || g.total[p] > g.bb * 5);
    const miss = 5 - g.table.length; let sum = 0;
    for (let k = 0; k < sims; k++) {
      const d = pick(pool, miss + vs.length * 4, rnd), t = g.table.concat(d.slice(0, miss)), my = P.strength(t.concat(mine)); let same = 1, lost = false;
      for (let i = 0; i < vs.length && !lost; i++) {
        const o = miss + i * 4; let h = [d[o], d[o + 1]];
        // quem aumentou tem, em média, jogo melhor: fica com a melhor de duas mãos sorteadas
        if (bold[i]) { const h2 = [d[o + 2], d[o + 3]], better = g.table.length ? P.strength(g.table.concat(h2)) < P.strength(g.table.concat(h)) : pre(...h2) > pre(...h); if (better) h = h2; }
        const s = P.strength(t.concat(h)); if (s < my) lost = true; else if (s === my) same++;
      }
      if (!lost) sum += 1 / same;
    }
    return sum / sims;
  }
  /** mine: as duas cartas do robô. Devolve { do, to? }. */
  function poker(g, me, mine, o) {
    o = o || {}; const rnd = o.rnd || Math.random, c = P.can(g, me); if (!c.fold) return null;
    const pot = P.pot(g), eq = equity(g, me, mine, o.sims || 160, rnd), vs = []; for (let p = 0; p < g.n; p++) if (p !== me && P.live(g, p)) vs.push(p);
    const fair = 1 / (vs.length + 1), odds = c.call / (pot + c.call || 1), stack = g.stacks[me], short = stack <= g.bb * 9;
    const size = x => { const to = Math.round((g.high + x * (pot + c.call)) / g.sb) * g.sb; return { do: 'raise', to: Math.max(c.min, to >= c.max * .7 ? c.max : Math.min(c.max, to)) }; };
    const pass = () => (c.check ? { do: 'check' } : { do: 'fold' });
    const raised = g.high > g.bb || g.table.length > 0 && g.high > 0;
    if (short && !g.table.length && c.max) {                                              // poucas fichas: tudo ou nada
      if (eq > Math.max(fair * 1.25, odds + (raised ? .1 : 0))) return { do: 'raise', to: c.max };
      return pass();
    }
    const strong = Math.min(.86, fair + (1 - fair) * (raised ? .5 : .32));
    if (c.max && eq > strong && rnd() < .8) return size(.5 + rnd() * .5);
    if (c.max && !raised && eq > fair * .7 && rnd() < (g.table.length ? .12 : .06)) return size(.5 + rnd() * .25);   // blefe
    if (c.check) return { do: 'check' };
    const big = c.call / (stack || 1);                                                  // quanto mais do próprio monte está em jogo, mais folga exige
    return eq > odds + .03 + big * .12 ? { do: 'call' } : { do: 'fold' };
  }

  root.Robos = Object.assign(root.Robos || {}, { truco, poker, equity, pick, WIN });
  if (typeof module !== 'undefined') module.exports = root.Robos;
})(typeof window !== 'undefined' ? window : globalThis);

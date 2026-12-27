/* Regras e robôs do poker: node tests/poker.js. As apostas são comparadas com a biblioteca poker-ts. */
const P = require('../www/poker.js'), R = require('../www/robos.js'), { Table } = (m => m.Table ? m : m.default)(require('poker-ts'));
let ok = 0, bad = 0; const t = (n, c, d) => { if (c) ok++; else { bad++; if (bad < 25) console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
const C = s => 'SHDC'.indexOf(s[1]) * 13 + ({ A: 1, T: 10, J: 11, Q: 12, K: 13 }[s[0]] || +s[0]) - 1, cs = s => s.split(' ').map(C);
const seeded = s => () => { s = s + 0x6D2B79F5 | 0; let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
const sum = a => a.reduce((x, y) => x + y, 0);
for (const [h, n] of [['AS KS QS JS TS 2D 3D', 'Royal flush'], ['9S KS QS JS TS 2D 3D', 'Straight flush'], ['AS AH AD AC TS 2D 3D', 'Quadra'], ['AS AH AD TC TS 2D 3D', 'Full house'], ['AS 9S 4S 2S TS 2D 3D', 'Flush'], ['AS 2H 3D 4C 5S KD KH', 'Sequência'], ['AS AH AD TC 9S 2D 3D', 'Trinca'], ['AS AH TD TC 9S 2D 3D', 'Dois pares'], ['AS AH TD 7C 9S 2D 3D', 'Par'], ['AS JH TD 7C 9S 2D 3D', 'Carta alta']]) t(n, P.handName(cs(h)) === n, P.handName(cs(h)));
const a = (g, ...l) => l.every(x => P.act(g, g.turn, typeof x === 'number' ? { do: 'raise', to: x } : { do: { f: 'fold', k: 'check', c: 'call' }[x] }));
{ const g = P.deal(P.create(2)); t('a dois: quem dá paga a menor e começa', g.sbAt === 0 && g.turn === 0 && g.stacks.join() === '1490,1480'); a(g, 'c'); t('o maior ainda fala', g.turn === 1 && P.can(g, 1).check && P.can(g, 1).min === 40); a(g, 'k'); t('faltam 3 cartas', g.phase === 'board' && g.need === 3); P.board(g, cs('2S 3S 4S')); t('depois o maior começa', g.turn === 1); }
{ const g = P.deal(P.create(4)); t('a quatro: começa depois do maior', g.sbAt === 1 && g.bbAt === 2 && g.turn === 3); a(g, 60); t('aumento mínimo repete o último', P.can(g, 0).min === 100); t('valores inválidos', [99, 100.5, 5000, '100', NaN, undefined, -5].every(x => !P.act(g, 0, { do: 'raise', to: x }))); t('fora da vez', !P.act(g, 1, { do: 'fold' }) && !P.act(g, 0, { do: 'check' }) && !P.act(g, 0, null) && !P.act(g, 0, { do: '__proto__' })); a(g, 'f', 'f', 'f'); t('todos desistiram: leva e recebe o que sobrou', g.result.why === 'fold' && g.stacks.join() === '1500,1490,1480,1530', g.stacks); }
{ const g = P.create(3); g.stacks = [1000, 300, 600]; P.deal(g); a(g, 1000, 'c', 'c'); t('potes separados', JSON.stringify(P.pots(g)) === '[{"sum":900,"who":[0,1,2]},{"sum":600,"who":[0,2]}]' && g.stacks.join() === '400,0,0', P.pots(g)); for (const b of ['2S 7H 9D', 'JC', 'KD']) P.board(g, cs(b)); t('abre os três', g.showers.join() === '0,1,2'); t('mão repetida não abre', !P.show(g, { 0: cs('2S 3C'), 1: cs('AS AH'), 2: cs('QS QH') })); P.show(g, { 0: cs('3S 4C'), 1: cs('AS AH'), 2: cs('QS QH') }); t('cada pote para o seu', g.stacks.join() === '400,900,600' && g.phase === 'done', g.stacks); }
{ const g = P.create(3); g.stacks = [1000, 1000, 70]; P.deal(g); a(g, 60, 'c'); a(g, 70); t('tudo curto não reabre', P.can(g, 0).call === 10 && P.can(g, 0).max === 0, P.can(g, 0)); }
{ const g = P.create(3); g.stacks = [1000, 1000, 1000]; P.deal(g); a(g, 'c', 'f', 'k'); P.board(g, cs('AS KS QS')); a(g, 'k', 'k'); P.board(g, cs('JS')); a(g, 'k', 'k'); P.board(g, cs('TS')); a(g, 'k', 'k'); P.show(g, { 0: cs('2D 3D'), 2: cs('4D 5D') }); t('empate divide; a sobra vai para a esquerda', g.stacks.join() === '1005,990,1005', g.stacks); }
{ const g = P.create(3); P.deal(g); a(g, 100, 'c'); t('quem sai perde a aposta', P.forfeit(g, 0) && g.stacks.join() === '1400,1550,1550' && g.phase === 'done' && !P.forfeit(g, 0), g.stacks); }
{ const g = P.create(4); g.stacks = [0, 500, 500, 0]; g.button = 0; P.deal(g); t('quem saiu não recebe cartas', g.button === 1 && g.sbAt === 1 && g.bbAt === 2); }

/* Mesmas jogadas aqui e na poker-ts: a vez e as opções de cada um precisam bater.
   Três diferenças conhecidas da poker-ts 1.5.0, que por isso não valem como referência:
     - depois de um "tudo" menor que um aumento, ela deixa quem já agiu aumentar de novo e encolhe o aumento mínimo;
     - ela deixa aumentar mesmo quando todos os outros já apostaram tudo;
     - ela tira do pote quem apostou tudo antes e não separa direito a aposta de quem desistiu.
   Os potes são conferidos por uma conta à parte, ficha por ficha. */
function byChip(g, s) {      // quanto cada um deve ganhar, sem contar a sobra das divisões
  const won = Array(g.n).fill(0), live = g.showers; let carry = 0;
  for (let k = Math.max(...g.total); k >= 1; k--) {
    const pay = g.total.filter(x => x >= k).length + carry, who = live.filter(p => g.total[p] >= k);
    if (!who.length) { carry = pay; continue; } carry = 0;
    const best = Math.min(...who.map(p => s[p])), w = who.filter(p => s[p] === best); w.forEach(p => { won[p] += pay / w.length; });
  }
  return won;
}
{ let hands = 0, asked = 0, shows = 0, split = 0;
  for (let s = 1; s <= 4000; s++) {
    const rnd = seeded(s), n = 2 + Math.floor(rnd() * 5), g = P.create(n); g.stacks = g.stacks.map(() => 100 + Math.floor(rnd() * 60) * 10); g.button = Math.floor(rnd() * n);
    const T = new Table({ smallBlind: 10, bigBlind: 20 }, n); g.stacks.forEach((x, i) => T.sitDown(i, x)); P.deal(g); T.startHand(g.button);
    const start = sum(g.before), d = R.pick(Array.from({ length: 52 }, (_, i) => i), 5 + n * 2, rnd); let short = false, same = true;
    while (g.phase === 'bet') {
      const c = P.can(g, g.turn), L = T.legalActions(), theirs = L.actions.includes('raise') || L.actions.includes('bet');
      if (T.playerToAct() !== g.turn) { same = false; break; }
      if (!short && g.stacks.some((x, p) => p !== g.turn && P.active(g, p))) { asked++; t('mesmas opções', !!c.max === theirs && (!c.max || (L.chipRange.min === c.min && L.chipRange.max === c.max)) && c.check === L.actions.includes('check'), [s, c, L]); }
      const x = rnd(), m = c.max && theirs && c.min >= L.chipRange.min && x < .28 ? { do: 'raise', to: rnd() < .3 ? c.max : c.min + Math.floor(rnd() * (Math.min(c.max, c.min * 3) - c.min + 1)) } : c.check ? { do: 'check' } : x < .8 ? { do: 'call' } : { do: 'fold' };
      if (m.do === 'raise' && m.to < g.high + g.step) short = true;
      T.actionTaken(m.do === 'raise' ? (L.actions.includes('bet') ? 'bet' : 'raise') : m.do, m.to); P.act(g, g.turn, m);
      while (g.phase === 'board') { short = false; if (!T.isBettingRoundInProgress() && !T.areBettingRoundsCompleted()) T.endBettingRound(); const k = g.table.length; P.board(g, d.slice(k, k + g.need)); }
    }
    t('mesma vez de jogar', same, s); if (!same) continue;
    if (g.phase === 'show') {
      const H = {}, st = {}; g.showers.forEach(p => { H[p] = d.slice(5 + p * 2, 7 + p * 2); st[p] = P.strength(g.table.concat(H[p])); });
      const want = byChip(g, st), old = g.stacks.slice(); P.show(g, H); shows++; if (g.result.pots.some(x => x.who.length > 1)) split++;
      t('potes ficha por ficha', g.stacks.every((x, p) => Math.abs(x - old[p] - want[p]) < g.result.pots.length + 1), [s, want, g.result]);
    }
    t('nenhuma ficha some', sum(g.stacks) === start, s); hands++;
  }
  console.log(`${hands} mãos; ${asked} decisões iguais à poker-ts; ${shows} potes conferidos, ${split} divididos`); }

/* Torneios inteiros entre robôs. */
function tour(n, seed, brain) {
  const rnd = seeded(seed), g = P.create(n, { button: seed % n }); let steps = 0;
  while (g.phase !== 'over') {
    P.deal(g); const d = R.pick(Array.from({ length: 52 }, (_, i) => i), 5 + n * 2, rnd), H = p => d.slice(5 + p * 2, 7 + p * 2);
    while (!['done', 'over'].includes(g.phase)) {
      if (++steps > 20000) throw new Error('travou');
      if (g.phase === 'bet') { const m = brain[g.turn](g, g.turn, H(g.turn), rnd); if (!P.act(g, g.turn, m)) throw new Error('ilegal ' + JSON.stringify([m, P.can(g, g.turn)])); }
      else if (g.phase === 'board') P.board(g, d.slice(g.table.length, g.table.length + g.need));
      else P.show(g, Object.fromEntries(g.showers.map(p => [p, H(p)])));
    }
    if (sum(g.stacks) !== n * P.START) throw new Error('fichas');
    if (g.phase === 'done') P.next(g);
  }
  if (g.out.length !== n - 1) throw new Error('colocação'); return g;
}
const bot = (g, p, h, rnd) => R.poker(g, p, h, { rnd, sims: 50 });
const dumb = (g, p, h, rnd) => { const c = P.can(g, p), x = rnd(); return c.max && x < .15 ? { do: 'raise', to: Math.min(c.max, c.min * 2) } : c.check ? { do: 'check' } : x < .8 ? { do: 'call' } : { do: 'fold' }; };
for (const n of [2, 4, 6]) { const N = 60, t0 = Date.now(); let w = 0, hands = 0; for (let s = 0; s < N; s++) { const b = Array(n).fill(dumb); b[s % n] = bot; if (tour(n, s + 1, b).winner === s % n) w++; } for (let s = 0; s < 20; s++) hands += tour(n, s + 500, Array(n).fill(bot)).hand; t(`${n}: o robô ganha de quem joga ao acaso`, w / N > (n === 2 ? .65 : 1.6 / n), w / N); console.log(`poker ${n}: robô ${(w / N * 100).toFixed(0)}% (acaso seria ${(100 / n).toFixed(0)}%); ${(hands / 20).toFixed(0)} mãos por torneio entre robôs; ${Date.now() - t0} ms`); }
{ const g = P.deal(P.create(6)), t0 = process.hrtime.bigint(); for (let i = 0; i < 30; i++) R.poker(g, g.turn, cs('AS KS'), {}); console.log('decisão do poker, 6 na mesa:', (Number(process.hrtime.bigint() - t0) / 3e7).toFixed(1), 'ms'); }
console.log(`${ok} ok, ${bad} falhas`); process.exit(bad ? 1 : 0);

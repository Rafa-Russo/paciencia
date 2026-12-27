/* Regras e robôs do truco: node tests/truco.js */
const T = require('../www/truco.js'), R = require('../www/robos.js');
let ok = 0, bad = 0; const t = (n, c, d) => { if (c) ok++; else { bad++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
const C = s => 'SHDC'.indexOf(s.slice(-1)) * 13 + ({ A: 1, J: 11, Q: 12, K: 13 }[s.slice(0, -1)] || +s.slice(0, -1)) - 1;
const seeded = s => () => { s = s + 0x6D2B79F5 | 0; let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
const mk = (n, vira, score) => { const g = T.create(n, n - 1); if (score) g.score = score; return T.deal(g, C(vira)); };   // quem sai é o 0
const go = (g, list) => list.every(([p, i, c]) => T.play(g, p, i, c === null ? null : C(c)));

t('40 cartas', T.DECK.length === 40 && !T.DECK.some(c => [8, 9, 10].includes(T.rank(c))));
for (const [v, m] of [['7S', 12], ['QS', 11], ['JS', 13], ['KH', 1], ['3D', 4], ['6C', 7]]) t('manilha de ' + v, T.manilha(C(v)) === m);
{ const p = ['5D', '5S', '5H', '5C'].map(x => T.power(C(x), C('4S'))); t('paus > copas > espadas > ouros', p.join() === '10,11,12,13'); }
t('3 é a mais forte sem manilha', T.power(C('3S'), C('4S')) > T.power(C('2S'), C('4S')) && T.power(C('4H'), C('5S')) === 0);
const X = null;
for (const [w, r] of [[[0, 0], 0], [[0, 1], undefined], [[0, 1, 1], 1], [[0, 1, X], 0], [[1, 0, X], 1], [[X, 1], 1], [[1, X], 1], [[X, X], undefined], [[X, X, 0], 0], [[X, X, X], null], [[0], undefined]]) t('mão ' + JSON.stringify(w), T.handWinner(w) === r, T.handWinner(w));
{ const g = mk(2, '4S'); t('1 ponto', go(g, [[0, 0, '3S'], [1, 0, 'KS'], [0, 1, '5C'], [1, 1, '3H']]) && g.score.join() === '1,0' && g.phase === 'done'); t('próxima mão troca quem dá', T.next(g) && g.dealer === 0 && g.phase === 'deal'); }
{ const g = mk(2, '4S'); t('fora da vez', !T.play(g, 1, 0, C('KS'))); t('coberta na 1ª não pode', !T.play(g, 0, 0, null)); t('a vira não pode ser jogada', !T.play(g, 0, 0, C('4S')));
  go(g, [[0, 0, '3S']]); t('carta repetida', !T.play(g, 1, 0, C('3S'))); go(g, [[1, 0, '6S']]); t('lugar já usado', !T.play(g, 0, 0, C('KH'))); t('lugares estranhos', [3, -1, 1.5, '1', 'x', undefined, null].every(s => !T.play(g, 0, s, C('KH')))); t('coberta na 2ª pode', T.play(g, 0, 1, null)); }
{ const g = mk(2, '4S'); go(g, [[0, 0, 'KS'], [1, 0, 'KH']]); t('empate: sai quem saiu', g.turn === 0 && g.tricks[0].winner === null); go(g, [[0, 1, '7S'], [1, 1, 'QS']]); t('empate na 1ª: a 2ª decide', g.score.join() === '0,1'); }
{ const g = mk(4, '4S'); go(g, [[0, 0, '3S'], [1, 0, '3H'], [2, 0, '5D'], [3, 0, 'KS']]); t('dupla: a manilha do parceiro leva', g.tricks[0].winner === 0 && g.turn === 2); }
{ const g = mk(4, '4S'); go(g, [[0, 0, '3S'], [1, 0, 'KH'], [2, 0, '3D'], [3, 0, 'KS']]); t('empate entre parceiros não é empate', g.tricks[0].winner === 0 && g.turn === 0); }
{ const g = mk(2, '4S'); t('truco', T.raise(g, 0) && g.phase === 'ask' && g.value === 1); t('quem pediu não responde', !T.accept(g, 0) && !T.run(g, 0) && !T.raise(g, 0)); t('ninguém joga com pedido no ar', !T.play(g, 0, 0, C('3S')));
  t('seis em cima', T.raise(g, 1) && g.ask.value === 6 && g.value === 3); t('correu do seis: 3', T.run(g, 0) && g.score.join() === '0,3'); }
{ const g = mk(2, '4S'); T.raise(g, 0); T.accept(g, 1); t('aceitou: vale 3', g.value === 3 && g.turn === 0); t('não sobe o próprio pedido', !T.raise(g, 0)); go(g, [[0, 0, '3S']]); t('o outro sobe na vez dele', T.raise(g, 1) && g.ask.value === 6); T.raise(g, 0); T.raise(g, 1); t('para no doze', g.ask.value === 12 && !T.raise(g, 0) && T.accept(g, 0) && g.value === 12); }
{ const g = mk(4, '4S'); T.raise(g, 0); t('na dupla, os dois podem responder', T.actors(g).join() === '1,3' && T.accept(g, 3)); }
{ const g = mk(2, '4S', [11, 5]); t('mão de onze', g.phase === 'eleven' && !T.play(g, 0, 0, C('3S')) && !T.accept(g, 1) && !T.raise(g, 0)); T.accept(g, 0); t('vale 3 e ninguém pede', g.value === 3 && !T.raise(g, 0)); go(g, [[0, 0, '3S']]); t('nem o outro', !T.raise(g, 1)); }
{ const g = mk(2, '4S', [5, 11]); T.run(g, 1); t('correr da mão de onze dá 1', g.score.join() === '6,11'); }
{ const g = mk(2, '4S', [11, 11]); t('mão de ferro', g.iron && g.value === 1 && g.phase === 'play' && !T.raise(g, 0)); go(g, [[0, 0, '3S'], [1, 0, 'KS']]); t('sem coberta na de ferro', !T.play(g, 0, 1, null)); go(g, [[0, 1, '3H'], [1, 1, 'KH']]); t('acaba a partida', g.phase === 'over' && g.winner === 0 && !T.next(g)); }
{ const g = mk(2, '4S'); T.raise(g, 0); T.accept(g, 1); t('quem sai perde o valor atual', T.forfeit(g, 1) && g.score.join() === '3,0' && !T.forfeit(g, 1)); }

/* Partidas inteiras entre robôs; `smart` diz quem usa a simulação e quem joga ao acaso. */
function match(n, seed, brain, watch) {
  const rnd = seeded(seed), g = T.create(n, 0); let steps = 0;
  while (g.phase !== 'over') {
    const d = R.pick(T.DECK.slice(), n * 3 + 1, rnd), H = Array.from({ length: n }, (_, p) => d.slice(p * 3, p * 3 + 3)); T.deal(g, d[n * 3]);
    while (!['done', 'over'].includes(g.phase)) {
      if (++steps > 5000) throw new Error('travou');
      const a = T.actors(g), p = a[0], mine = H[p].map((c, i) => (g.used[p][i] || g.iron ? null : c)), known = g.phase === 'eleven' && n === 4 ? { [(p + 2) % 4]: H[(p + 2) % 4] } : {};
      const m = brain[T.team(p)](g, p, mine, known, rnd); if (watch) watch(g, p, m);
      const r = m.do === 'play' ? T.play(g, p, m.slot, m.down ? null : H[p][m.slot]) : T[m.do](g, p);
      if (!r) throw new Error('jogada ilegal ' + JSON.stringify(m) + g.phase);
    }
    if (g.phase === 'done') T.next(g);
  }
  return g;
}
const bot = (g, p, mine, known, rnd) => R.truco(g, p, mine, { rnd, known, sims: 40 });
const dumb = (g, p, mine, known, rnd) => { const c = T.can(g, p); if (c.answer) return { do: rnd() < .5 ? 'accept' : 'run' }; const f = [0, 1, 2].filter(i => !g.used[p][i]); return c.raise && rnd() < .1 ? { do: 'raise' } : { do: 'play', slot: f[Math.floor(rnd() * f.length)], down: c.down && rnd() < .05 }; };
for (const n of [2, 4]) {
  let w = 0, asks = 0, runs = 0, hands = 0; const N = 150, t0 = Date.now();
  for (let s = 0; s < N; s++) { const side = s % 2, g = match(n, s + 1, side ? [dumb, bot] : [bot, dumb]); if (g.winner === side) w++; }
  t(`${n} jogadores: o robô ganha de quem joga ao acaso`, w / N > .8, w / N);
  for (let s = 0; s < 60; s++) { const g = match(n, 900 + s, [bot, bot], (g, p, m) => { if (m.do === 'raise') asks++; if (m.do === 'run') runs++; }); hands += g.hand; }
  t(`${n} jogadores: pede truco de vez em quando`, asks / hands > .15 && asks / hands < .8, asks / hands); t(`${n}: às vezes corre`, runs > 10, runs);
  console.log(`truco ${n}: robô ${(w / N * 100).toFixed(0)}% contra o acaso; ${(asks / hands).toFixed(2)} pedidos e ${(runs / hands).toFixed(2)} fugas por mão; ${(hands / 60).toFixed(1)} mãos por partida; ${Date.now() - t0} ms`);
}
{ const g = mk(4, '4S'), t0 = process.hrtime.bigint(); for (let i = 0; i < 30; i++) R.truco(g, 0, [C('3S'), C('5C'), C('KD')], {}); console.log('decisão do truco:', (Number(process.hrtime.bigint() - t0) / 3e7).toFixed(1), 'ms'); }
console.log(`${ok} ok, ${bad} falhas`); process.exit(bad ? 1 : 0);

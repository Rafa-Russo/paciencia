/* Regras do 21 no Node, sem tela. Uso: npm run test:21 */
'use strict';
const B = require('../www/21.js'), { GetRecommendedPlayerAction: best } = require('blackjack-strategy');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + (x === undefined ? '' : JSON.stringify(x)))); if (!c) fails++; };
const rng = a => () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Mesa com as primeiras cartas escolhidas (valores 1..13), na ordem em que saem: você, banca, você, banca fechada, próximas. */
function table(ranks, bank = 1000) {
  const s = B.create(rng(1)); s.bank = bank;
  ranks.forEach((r, i) => { const j = s.shoe.findIndex((c, k) => k >= i && c % 13 === r - 1); [s.shoe[i], s.shoe[j]] = [s.shoe[j], s.shoe[i]]; });
  return s;
}
const play = (ranks, acts = [], bet = 100, bank) => { const s = table(ranks, bank); B.deal(s, bet, rng(2)); acts.forEach(a => { if (!B.act(s, a)) throw new Error('recusou ' + a); }); return s; };
const is = (n, s, res, bank) => ok(n, s.phase === 'done' && s.hands.map(h => h.res).join() === res && s.bank === bank, { fase: s.phase, res: s.hands.map(h => h.res), saldo: s.bank });

is('blackjack paga 3 para 2', play([1, 5, 13, 9]), 'bj', 1150);
is('blackjack dos dois empata', play([1, 13, 12, 1]), 'push', 1000);
is('banca com blackjack ganha de 20 na hora', play([13, 1, 12, 11]), 'lose', 900);
is('estouro perde sem a banca comprar', play([10, 6, 6, 10, 10], ['hit']), 'bust', 900);
ok('no estouro a banca fica com duas cartas', play([10, 6, 6, 10, 10], ['hit']).dealer.length === 2);
is('maior total ganha', play([10, 10, 10, 8], ['stand']), 'win', 1100);
is('empate devolve', play([10, 10, 8, 8], ['stand']), 'push', 1000);
is('banca compra no 16 e estoura', play([10, 10, 5, 6, 10], ['stand']), 'win', 1100);
ok('banca para no 17 com ás', (s => s.dealer.length === 2 && s.hands[0].res === 'win')(play([10, 6, 8, 1, 5], ['stand'])));
is('dobrar vale o dobro', play([6, 6, 5, 10, 10, 10], ['double']), 'win', 1200);
is('dobrar e perder', play([6, 10, 5, 10, 2], ['double']), 'lose', 800);
is('21 encerra a mão sozinho', play([10, 10, 5, 7, 6], ['hit']), 'win', 1100);
is('dividir: duas mãos, duas apostas', play([8, 6, 8, 10, 10, 10, 10], ['split', 'stand', 'stand']), 'win,win', 1200);
is('dividir ases: uma carta cada, 21 não é blackjack', play([1, 6, 1, 10, 13, 9, 10], ['split']), 'win,win', 1200);
is('dobrar depois de dividir', play([8, 6, 8, 10, 3, 10, 10, 10], ['split', 'double', 'stand']), 'win,win', 1300);
{ const s = play([8, 6, 8, 10, 8, 10], ['split']); ok('só divide uma vez', !B.can(s).split && B.can(s).hit); }
{ const s = play([8, 6, 8, 10], [], 100, 150); ok('sem fichas não dobra nem divide', !B.can(s).double && !B.can(s).split && B.can(s).hit); ok('dica respeita as fichas', ['hit', 'stand'].includes(B.advice(s, best))); }
{ const s = B.create(rng(3)); ok('aposta inválida é recusada', ![0, 5, 15, -10, 1010, 1e9, NaN, '50', 50.5].some(b => B.deal(s, b, rng(1))) && s.bank === 1000); }
{ const s = play([10, 10, 10, 8], []); ok('não distribui no meio da mão', !B.deal(s, 10, rng(1))); }
{ const s = play([10, 10, 8, 10], ['stand'], 1000); ok('zerado recomeça com 1.000', B.broke(s) && (B.refill(s), s.bank === 1000 && s.phase === 'bet')); B.refill(s); s.bank = 700; B.refill(s); ok('recomeçar só vale zerado', s.bank === 700); }
for (const [n, r, up, want] of [['16 contra 10 pede', [10, 6], 10, 'hit'], ['12 contra 4 para', [10, 2], 4, 'stand'], ['11 contra 6 dobra', [6, 5], 6, 'double'], ['par de 8 divide', [8, 8], 10, 'split'], ['par de 10 para', [10, 13], 6, 'stand'], ['ases dividem', [1, 1], 9, 'split'], ['A+7 contra 9 pede', [1, 7], 9, 'hit']])
  { const s = play([r[0], up, r[1], 7]); ok('dica: ' + n, B.advice(s, best) === want, B.advice(s, best)); }

// muitas mãos: contas fecham sempre, estado continua válido, e a vantagem da banca é a que se espera destas regras
const N = 400000, rnd = rng(77); let s = B.create(rnd), net = 0, bad = null, acts = 0, shuffles = 0, t0 = process.hrtime.bigint();
for (let i = 0; i < N && !bad; i++) {
  s.bank = 1000000; const before = s.bank, p0 = s.pos; if (!B.deal(s, 100, rnd)) bad = 'não distribuiu'; if (s.pos < p0) shuffles++;
  while (s.phase === 'play') { const a = B.advice(s, best); acts++; if (!B.act(s, a)) { bad = 'dica ilegal ' + a; break; } }
  if (s.bank - before !== s.net) bad = 'conta não fecha'; if (s.pos > B.SIZE) bad = 'passou do fim do monte';
  if (i % 500 === 0 && !B.valid(JSON.parse(JSON.stringify(s)))) bad = 'estado inválido';
  net += s.net;
}
const us = Number(process.hrtime.bigint() - t0) / 1000 / N, edge = -net / N;
ok(`${N} mãos sem erro (${shuffles} embaralhadas)`, !bad, bad);
ok(`vantagem da banca com a dica: ${edge.toFixed(2)}% (esperado perto de 0,4%)`, edge > -.2 && edge < 1);
ok(`rápido: ${us.toFixed(1)} µs por mão inteira`, us < 100);
// jogadas ao acaso, salvando e lendo a cada passo
{ let x = B.create(rnd), e = null; for (let i = 0; i < 20000 && !e; i++) { B.refill(x); if (x.phase !== 'play') B.deal(x, B.clampBet(x, 10 + Math.floor(rnd() * x.bank)) || 10, rnd); const o = Object.entries(B.can(x)).filter(v => v[1]); if (o.length) B.act(x, o[Math.floor(rnd() * o.length)][0]); x = JSON.parse(JSON.stringify(x)); if (!B.valid(x) || x.bank < 0) e = x; } ok('jogadas ao acaso: salvar e ler nunca quebra', !e, e && { ...e, shoe: 0 }); }
{ const g = B.create(rnd); B.deal(g, 50, rnd); const m = f => { const c = JSON.parse(JSON.stringify(g)); f(c); return B.valid(c); };
  ok('gravação adulterada ou quebrada não entra', ![c => { c.bank = '1'; }, c => { c.shoe.pop(); }, c => { c.shoe[0] = c.shoe[1] = c.shoe[2] = c.shoe[3] = c.shoe[4] = c.shoe[5] = c.shoe[6] = 3; }, c => { c.pos = 0; }, c => { c.dealer[0] = c.dealer[1]; }, c => { c.phase = '<b>'; }, c => { c.hands = []; }].some(m) && !B.valid(null) && !B.valid({})); }
console.log(fails ? fails + ' falharam' : 'tudo certo'); process.exit(fails ? 1 : 0);

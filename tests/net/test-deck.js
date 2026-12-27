/* Baralho secreto: caminho certo e cada trapaça. Uso: node tests/net/test-deck.js [filtro] */
'use strict';
const fs = require('fs'), path = require('path');
(0, eval)(fs.readFileSync(path.join(__dirname, '../../www/vendor/ristretto.js'), 'utf8') + ';globalThis.Ristretto=Ristretto;');
const { C, test, run, assert, rejects } = require('./harness.js');
const { Deck } = require('../../www/net/deck.js');
const R = globalThis.Ristretto, F = R.Fn, table = C.randomBytes(32), range = n => Array.from({ length: n }, (_, i) => i);
const split = (b, n) => range(Math.ceil(b.length / n)).map(i => b.slice(i * n, (i + 1) * n));

/** m partes, cada uma com a sua cópia do baralho. `evil(etapa, trabalho, baralho)` pode trocar o que uma parte manda. */
async function build(m, K = 13, pool = range(52), evil) {
  const parties = range(m), ds = parties.map(me => new Deck({ table, id: 7, parties, me, pool, K }));
  while (!ds[0].ready) {
    const st = ds[0].stage, x = ds[0].turn; let w = await ds[x].work(); if (evil) w = (await evil(st, w, ds[x])) || w;
    for (const d of ds) { for (const p of split(w.points, 18 * 32)) d.addPoints(x, p); if (w.commits) d.addCommits(x, w.commits); }
  }
  return ds;
}
const give = async (ds, from, j) => { const k = await ds[from].key(j); for (const d of ds) await d.addKey(from, j, k); };
const seeds = async ds => { for (const x of ds.keys()) for (const d of ds) await d.addSeed(x, ds[x].seed); };

test('de 1 a 6 partes: as posições abrem em cartas diferentes, e iguais para todos', async () => {
  for (const m of [1, 2, 4, 6]) {
    const ds = await build(m, 17); const got = [];
    for (let j = 0; j < 17; j++) { for (let x = 0; x < m; x++) await give(ds, x, j); const c = await Promise.all(ds.map(d => d.card(j, true))); assert(new Set(c).size === 1 && c[0] >= 0, 'cartas diferentes entre aparelhos'); got.push(c[0]); }
    assert(new Set(got).size === 17, 'carta repetida'); await seeds(ds); for (const d of ds) assert(await d.audit() === -1, 'conferência acusou inocente');
  }
});
test('só a dona vê a carta, e só depois de todas as outras chaves', async () => {
  const ds = await build(4); await give(ds, 1, 0); await give(ds, 2, 0);
  assert(await ds[0].card(0, true) === undefined, 'abriu faltando chave'); await give(ds, 3, 0);
  assert(await ds[0].card(0, true) >= 0, 'dona não viu'); for (const x of [1, 2, 3]) assert(await ds[x].card(0, true) === undefined, 'outro viu');
});
test('todas as cartas saem com a mesma frequência', async () => {
  const n = Array(8).fill(0); for (let t = 0; t < 160; t++) { const ds = await build(2, 1, range(8)); await give(ds, 1, 0); n[await ds[0].card(0, true)]++; }
  const q = n.reduce((a, x) => a + (x - 20) ** 2 / 20, 0); assert(q < 32, 'qui-quadrado ' + q);        // 7 graus: p < 0,0001
});
test('chave trocada, de outra posição, de outra parte ou nula é recusada', async () => {
  const ds = await build(3), k = await ds[1].key(0);
  await rejects(ds[0].addKey(1, 1, k), 'cheat'); await rejects(ds[0].addKey(2, 0, k), 'cheat'); await rejects(ds[0].addKey(1, 0, new Uint8Array(32)), 'cheat'); await rejects(ds[0].addKey(1, 99, k), 'protocol');
});
test('compromisso copiado de outra parte não serve para nada', async () => {
  let first; const ds = await build(2, 5, range(40), (st, w) => { if (st === 2) first = w.commits; if (st === 3) return { points: w.points, commits: first }; });
  await rejects(ds[0].addKey(1, 0, await ds[0].key(0)), 'cheat'); await rejects(ds[0].addKey(1, 0, await ds[1].key(0)), 'cheat');
});
test('pontos inválidos, repetidos, nulos, fora da vez ou a mais são recusados', async () => {
  const mk = () => new Deck({ table, id: 1, parties: [0, 1], me: 1, pool: range(52), K: 5 }), ok = (await new Deck({ table, id: 1, parties: [0, 1], me: 0, pool: range(52), K: 5 }).work()).points;
  const bad = async (f, code) => { let e; try { await f(mk()); } catch (x) { e = x; } assert(e && e.code === code, 'passou: ' + f); };
  await bad(d => d.addPoints(1, ok), 'protocol'); await bad(d => d.addPoints(0, C.concat(ok, ok)), 'protocol'); await bad(d => d.addPoints(0, ok.slice(1)), 'protocol'); await bad(d => d.addPoints(0, new Uint8Array(0)), 'protocol');
  const dup = ok.slice(); dup.copyWithin(32, 0, 32); await bad(d => d.addPoints(0, dup), 'cheat');
  const zero = ok.slice(); zero.fill(0, 0, 32); await bad(d => d.addPoints(0, zero), 'cheat');
  await bad(async d => { const j = ok.slice(); for (let i = 0; i < 52; i++) j.fill(255 - i, i * 32, i * 32 + 32); d.addPoints(0, j); await d.work(); }, 'cheat');
  await bad(d => d.addCommits(0, new Uint8Array(6 * 32)), 'protocol');
});
test('repetir a carta do outro no próprio lugar aparece na conferência, com o nome certo', async () => {
  // quem troca a tranca primeiro copia a posição 3 (do outro) para a 0 (sua)
  const ds = await build(3, 9, range(52), async (st, w, d) => {
    if (st !== 3) return null; const src = d._in(), me = await d._mine(), p = w.points.slice();
    p.set(R.Point.fromBytes(src[3]).multiply(F.mul(F.inv(me.s), me.k[0])).toBytes(), 0); return { points: p, commits: w.commits };
  });
  await seeds(ds); for (const d of ds) assert(await d.audit() === 0, 'culpado errado');
});
test('baralho viciado ao embaralhar aparece na conferência', async () => {
  for (const cheat of [0, 1, 2]) {
    const ds = await build(3, 9, range(52), (st, w) => { if (st !== cheat) return null; const p = w.points.slice(); for (let i = 0; i < 26; i++) p.set(R.Point.BASE.multiply(BigInt(i + 2)).toBytes(), i * 32); return { points: p }; });
    await seeds(ds); assert(await ds[0].audit() === cheat, 'culpado errado');
  }
});
test('compromisso de chave que não veio da semente aparece na conferência', async () => {
  const ds = await build(2, 4, range(40), (st, w) => { if (st !== 3) return null; const c = w.commits.slice(); c[40] ^= 1; return { points: w.points, commits: c }; });
  await seeds(ds); assert(await ds[0].audit() === 1);
});
test('semente errada é recusada', async () => { const ds = await build(2, 3); await rejects(ds[0].addSeed(1, C.randomBytes(32)), 'cheat'); await ds[0].addSeed(1, ds[1].seed); await rejects(ds[0].addSeed(1, ds[1].seed), 'protocol'); });
run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

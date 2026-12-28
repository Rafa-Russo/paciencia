/* Mesa de várias pessoas: partidas inteiras, quedas e um teste por trapaça. Uso: node tests/net/test-table.js [filtro] */
'use strict';
const { sim, C } = require('./table-sim.js');
const { test, run, assert, SEC } = require('./harness.js');
const T = globalThis.Truco || require('../../www/truco.js');
const J = JSON.parse, body = m => J(m.b);
const alive = s => s.live().length, bots = (s, who) => who.forEach(i => s.play(i));
/** Placar inicial forçado, igual para todos. */
const score = (a, b) => t => { const f = t.newMatch; t.newMatch = function (r) { f.call(this, r); this.g.score = [a, b]; }; };
const stacks = l => t => { const f = t.newMatch; t.newMatch = function (r) { f.call(this, r); this.g.stacks = l.slice(); }; };
const okBig = s => assert(!s.big.length, 'mensagem grande demais: ' + s.big);
/** Assina uma mensagem qualquer com a chave verdadeira daquela pessoa (app modificado). */
const forge = (t, b) => t._run(() => { const c = t.bodies.check; t.bodies = { ...t.bodies, check: x => { try { return c(x); } catch (e) { return x; } } }; return t._say(b); });
const seen = (s, i, type) => s.ev[i].filter(e => e.type === type);

test('partidas inteiras de truco, com atraso, em todos os tamanhos de mesa', async () => {
  for (const [n, guests, seed] of [[2, 1, 1], [4, 1, 2], [4, 2, 3], [4, 3, 4]]) {
    const s = sim({ game: 'truco', n, guests, seed, lag: 150, patch: score(6, 6) }); s.start(); bots(s, s.all.keys().toArray ? s.all.keys().toArray() : [...s.all.keys()]);
    assert(await s.go(() => s.done(), 3e6), 'não terminou'); assert(alive(s) === guests + 1 && s.same(), 'mesas diferentes'); okBig(s);
    assert(s.all.every(t => t.audited.all && !t.audited.bad.length), 'conferência');
  }
});
test('torneios inteiros de poker, com 2, 4 e 6 pessoas e robôs', async () => {
  for (const [n, guests, seed] of [[2, 1, 1], [4, 3, 2], [6, 2, 3], [6, 5, 4]]) {
    const s = sim({ game: 'poker', n, guests, seed, lag: 100, patch: stacks(Array(n).fill(150)) }); s.start(); bots(s, [...s.all.keys()]);
    assert(await s.go(() => s.done(), 3e6), 'não terminou ' + n); assert(alive(s) === guests + 1 && s.same(), 'mesas diferentes'); okBig(s);
    const sum = s.host.g.stacks.reduce((a, b) => a + b, 0); assert(sum === 150 * n, 'fichas sumiram'); assert(s.all.every(t => t.audited.all && !t.audited.bad.length));
  }
});
test('revanche: começa quando todos pedem, com placar zerado', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, seed: 8, patch: t => { let first = true; const f = t.newMatch; t.newMatch = function (r) { f.call(this, r); if (first) this.g.score = [10, 10]; first = false; }; } });
  s.start(); bots(s, [0, 1, 2]); assert(await s.go(() => s.done(), 2e6)); s.all[0].wantAgain(); s.all[1].wantAgain(); await s.go(null, 2000); assert(s.host.over(), 'começou sem todos'); s.all[2].wantAgain();
  assert(await s.go(() => s.all.every(t => t.round === 2 && t.g.phase === 'play'), 60000)); assert(s.same() && s.host.g.score[0] === 0);
});
test('emojis iguais em todas as telas, e a partida só começa com todos de acordo', async () => {
  const s = sim({ game: 'poker', n: 5, guests: 3, autoOk: false }); s.start(); await s.go(() => s.all.every(t => t.phase === 'code'), 5000);
  assert(new Set(s.all.map(t => t.emojis.join())).size === 1, 'emojis diferentes'); s.all[0].confirm(); s.all[1].confirm(); s.all[2].confirm(); await s.go(null, 3000); assert(s.host.phase === 'code'); s.all[3].confirm(); assert(await s.go(() => s.all.every(t => t.phase === 'play'), 3000));
});
test('centro que troca a chave de um convidado: promessa quebrada ou emojis diferentes', async () => {
  const kp = await SEC.newKeyPair(), k = C.b64u(kp.pub);
  let s = sim({ game: 'truco', n: 4, guests: 2, autoOk: false, tapDown: (i, m) => { if (m.t === 'tw' && i === 1 && m.p === 2) m.k = k; return [m]; } }); s.start(); await s.go(null, 4000); assert(s.dead(1) === 'cheat', 'aceitou a chave trocada');
  // promessa e chave trocadas juntas: passa na promessa, mas os emojis das duas telas ficam diferentes
  const r = C.b64u(C.randomBytes(32)), sha = async b => new Uint8Array(await crypto.subtle.digest('SHA-256', b)), d = C.b64u((await SEC.newKeyPair()).pub); let tid, fake;
  s = sim({ game: 'truco', n: 4, guests: 2, autoOk: false, tapDown: (i, m) => { if (m.t === 'tg') tid = C.unb64u(m.id); if (i === 1 && m.t === 'tr') m.c[2] = fake; if (i === 1 && m.t === 'tw' && m.p === 2) Object.assign(m, { k, d, r }); return [m]; } });
  s.start(); for (let q = 0; q < 200 && !tid; q++) await s.go(null, 1, 1); fake = C.b64u(await sha(C.concat(C.utf8('pac-mesa/1 promessa 2 '), tid, kp.pub, C.unb64u(d), C.unb64u(r)))); await s.go(null, 4000);
  assert(s.all[1].emojis && s.all[1].emojis.join() !== s.all[2].emojis.join(), 'emojis iguais com chave trocada');
});
test('amigos conferidos dispensam os emojis; um estranho na mesa, ou alguém no meio, não', async () => {
  const key = () => C.randomBytes(32), a = key(), b = key(), c = key(), F = (id, k) => ({ id, key: k });
  let s = sim({ game: 'truco', n: 4, guests: 2, autoOk: false, friends: [[F('1', a), F('2', b)], [F('0', a), F('2', c)], [F('0', b), F('1', c)]] }); s.start(); assert(await s.go(() => s.all.every(t => t.phase === 'play'), 8000), 'amigos não se reconheceram');
  s = sim({ game: 'truco', n: 4, guests: 2, autoOk: false, friends: [[F('1', a), F('2', b)], [F('0', a)], [F('0', b)]] }); s.start(); await s.go(null, 8000); assert(s.all[0].oks.has(0) && !s.all[0].oks.has(1) && s.host.phase === 'code', 'dispensou sem conhecer todos'); assert(s.all[1].verified[0] && !s.all[1].verified[2]);
  s = sim({ game: 'truco', n: 2, guests: 1, autoOk: false, friends: [[F('1', a)], [F('0', key())]] }); s.start(); await s.go(null, 5000); assert(s.host.phase === 'code' && !s.host.verified[1], 'reconheceu impostor');
});
test('centro que altera, inventa, repete, esconde ou reordena jogadas é pego', async () => {
  const cases = {
    altera: m => { if (m.f === 2 && m.b.includes('"mv"')) m.b = m.b.replace('"s":0', '"s":1').replace('"s":2', '"s":1').replace('"v":"', '"v":"A'); return [m]; },
    inventa: (m, i) => (m.f === 2 && m.b.includes('"mv"') ? [m, { ...m, n: m.n + 1 }] : [m]),
    repete: m => (m.f === 2 && m.b.includes('"mv"') ? [m, m] : [m]),
    esconde: m => (m.f === 2 && m.b.includes('"mv"') ? [] : [m]),
  };
  for (const [name, f] of Object.entries(cases)) {
    const s = sim({ game: 'truco', n: 4, guests: 2, seed: 5, tapDown: (i, m) => (i === 1 && m.t === 'tb' ? f(m, i) : [m]) }); s.start(); bots(s, [0, 1, 2]);
    assert(await s.go(() => s.all[1].dead, 120000), name + ': não percebeu'); assert(['cheat', 'protocol', 'transport'].includes(s.dead(1)), name + ' ' + s.dead(1));
  }
  let kept = null; const s = sim({ game: 'truco', n: 4, guests: 2, seed: 5, tapDown: (i, m) => { if (i !== 1 || m.t !== 'tb' || !m.b.includes('"d')) return [m]; if (!kept) { kept = m; return []; } const o = [m, kept]; kept = null; return o; } }); s.start(); bots(s, [0, 1, 2]);
  assert(await s.go(() => s.all[1].dead, 120000), 'reordenar passou');
});
test('histórias diferentes para pessoas diferentes: a mensagem seguinte denuncia', async () => {
  // o centro assina duas reações diferentes com o mesmo número e manda uma para cada
  const s = sim({ game: 'truco', n: 4, guests: 2, seed: 6 }); s.start(); assert(await s.go(() => s.all.every(t => t.phase === 'play' && t.g.phase !== 'deal'), 60000));
  const h = s.host; await new Promise(ok => h._run(async () => {
    const mk = async c => { const b = JSON.stringify({ t: 'sy', c }), n = h.mySent + 1, i = h.log.length, sg = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, h.sign, h._signed(0, n, i, h.head, b))); return { t: 'tb', f: 0, n, i, h: C.b64u(h.head), b, s: C.b64u(sg) }; };
    const ps = [...h.peers.values()]; ps[0].api.send(await mk(1)); ps[1].api.send(await mk(2)); ok();
  }));
  h.stop(); await s.go(null, 200); s.all[2].say(3); let m; s.all[2].up = { send: x => { m = x; }, close() {} }; await s.go(null, 200);
  await s.idle(); s.all[2].lastSay = 0; s.all[2].say(4); await s.idle(); assert(m, 'não mandou'); const chk = C.registry(require('../../www/net/table.js').SCHEMAS).check(m); s.all[1].receive(chk); await s.idle(); assert(s.dead(1) === 'cheat', 'duas histórias passaram');
});
test('jogada ilegal, fora da vez, em nome de outro ou só do centro: a pessoa sai e a mesa continua com um robô', async () => {
  const cases = [
    s => ({ t: 'mv', p: 1, k: 'accept', s: 0, c: false, v: '' }), s => ({ t: 'mv', p: 0, k: 'raise', s: 0, c: false, v: '' }), s => ({ t: 'nx' }), s => ({ t: 'dr', p: 2, w: 'left' }), s => ({ t: 'ag' }), s => ({ t: 'ok' }),
    s => ({ t: 'mv', p: 1, k: 'play', s: 0, c: true, v: '' }), s => ({ t: 'dk', d: s.host.cur.id, j: [3], v: C.b64u(C.randomBytes(32)) }), s => ({ t: 'ds', d: 99, v: C.b64u(new Uint8Array(32)) }), s => ({ t: 'xx' }), s => ({ t: 'sd', i: 0, v: C.b64u(C.randomBytes(32)) }), s => ({ t: 'sb', d: s.host.cur.id, v: C.b64u(C.randomBytes(32)) }), s => ({ t: 'mv', p: 1, k: '__proto__', s: 0, c: false, v: '' }),
  ];
  for (const mk of cases) {
    const s = sim({ game: 'truco', n: 4, guests: 2, seed: 7 }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'play' && t.handsKnown(t.me)) && s.host.nxt && s.host.nxt.ready, 60000)); await s.go(null, 300);
    const b = mk(s); forge(s.all[1], b); assert(await s.go(() => s.ev[2].some(e => e.type === 'gone' && e.p === 1 && e.why === 'cheat'), 20000), 'passou: ' + JSON.stringify(b));
    assert(s.all[1].dead && !s.host.dead && !s.all[2].dead); bots(s, [0, 2]); const h = s.host.g.hand; assert(await s.go(() => s.host.g.hand > h + 1 || s.host.over(), 300000), 'travou depois'); assert(s.same());
  }
});
test('poker: aposta inválida derruba quem mandou, e nenhuma ficha some', async () => {
  for (const b of [{ k: 'raise', v: 9000 }, { k: 'raise', v: 1 }, { k: 'check', v: 5 }, { k: 'fold', v: 0 }]) {
    const s = sim({ game: 'poker', n: 4, guests: 2, seed: 11 }); s.start(); assert(await s.go(() => s.host.g && s.host.g.phase === 'bet' && s.host.g.turn === (b.k === 'fold' ? 0 : 1) && s.host.nxt && s.host.nxt.ready, 60000) || true);
    if (s.host.g.turn !== 1 && b.k !== 'fold') { bots(s, [0, 2]); assert(await s.go(() => s.host.g.phase === 'bet' && s.host.g.turn === 1, 120000)); }
    if (b.k === 'fold' && s.host.g.turn === 1) continue; await s.go(null, 200);
    forge(s.all[1], { t: 'mv', p: 1, ...b }); assert(await s.go(() => s.all[1].dead, 20000), 'passou ' + JSON.stringify(b)); await s.go(null, 500);
    const g = s.host.g; assert(g.stacks.reduce((a, x) => a + x, 0) + (g.phase === 'bet' ? g.total.reduce((a, x) => a + x, 0) : 0) === 6000, 'fichas'); assert(s.same());
  }
});
test('queda em qualquer momento: a mesa continua, e o resto fica igual', async () => {
  for (const game of ['truco', 'poker']) for (const at of [400, 700, 1500, 4000, 9000, 15000, 30000, 47000]) {
    const s = sim({ game, n: 4, guests: 3, seed: at, lag: 60 }); s.start(); bots(s, [0, 1, 2, 3]); await s.go(null, at); s.cut(2); await s.go(null, 1500);
    if (s.host.phase === 'lobby') { assert(s.host.seats[2].k === 0 && !s.all[1].dead, 'sala'); s.host.start(['Zé', 'Lu']); }
    const h = s.host.g ? s.host.g.hand : 0; assert(await s.go(() => (s.host.g && s.host.g.hand > h + 1) || s.done(), 600000), `travou ${game} ${at}`); assert(alive(s) >= 3 && s.same(), `${game} ${at}: ${s.all.map(t => t.why)}`);
  }
});
test('sair no meio da mão de truco dá os pontos ao outro lado; a dois, a partida termina sem resultado', async () => {
  let s = sim({ game: 'truco', n: 4, guests: 3, seed: 21 }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'play'), 60000)); s.cut(1); await s.go(null, 300); assert(s.host.g.score.join() === '1,0' && s.host.isBot(1), s.host.g.score.join());
  s = sim({ game: 'truco', n: 2, guests: 1, seed: 22 }); s.start(); await s.go(() => s.host.g && s.host.g.phase === 'play', 60000); s.cut(1); await s.go(null, 300); assert(s.dead(0) === 'peer-left');
});
test('quem trava é tirado depois do prazo; se o centro trava, os convidados saem com aviso', async () => {
  let mute = false; let s = sim({ game: 'truco', n: 4, guests: 2, seed: 31, tapUp: (i, m) => (mute && i === 1 ? [] : [m]) }); s.start(); bots(s, [0, 2]); await s.go(() => s.host.g && s.host.g.phase === 'play', 60000); mute = true;
  assert(await s.go(() => seen(s, 0, 'gone').length, 90000), 'ninguém tirou'); assert(['stall', 'left'].includes(seen(s, 0, 'gone')[0].why)); const h = s.host.g.hand; assert(await s.go(() => s.host.g.hand > h + 1, 300000));
  let quiet = false; s = sim({ game: 'poker', n: 4, guests: 2, seed: 32, tapDown: (i, m) => (quiet ? [] : [m]) }); s.start(); bots(s, [0, 1, 2]); await s.go(() => s.host.g && s.host.g.phase === 'bet', 60000); quiet = true; assert(await s.go(() => s.all[1].dead && s.all[2].dead, 120000)); assert(['stall', 'unstable', 'transport'].includes(s.dead(1)), s.dead(1));
});
test('centro que cala só uma pessoa: ela percebe que a jogada não voltou', async () => {
  let on = false; const s = sim({ game: 'truco', n: 4, guests: 2, seed: 33, tapUp: (i, m) => (on && i === 1 && m.b && m.b.includes('"mv"') ? [] : [m]) }); s.start(); bots(s, [0, 1, 2]); await s.go(() => s.host.g && s.host.g.phase === 'play', 60000); on = true; assert(await s.go(() => s.all[1].dead, 200000)); assert(['unstable', 'timeout', 'peer-left', 'transport'].includes(s.dead(1)), s.dead(1));
});
test('sem tocar em nada, o app joga por você no fim do tempo', async () => {
  const s = sim({ game: 'truco', n: 2, guests: 1, seed: 41 }); s.start(); assert(await s.go(() => s.host.g && s.host.g.hand > 1, 400000)); assert(alive(s) === 2 && s.same());
  const p = sim({ game: 'poker', n: 3, guests: 2, seed: 42 }); p.start(); assert(await p.go(() => p.host.g && p.host.g.hand > 1, 400000)); assert(alive(p) === 3 && p.same());
});
test('carta alheia nunca chega antes da hora', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, seed: 51 }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'play' && t.handsKnown(t.me)), 60000)); await s.go(null, 200);
  for (const t of s.all) for (let p = 0; p < 4; p++) for (const j of t.holes(p)) { const c = await t.cur.card(j, true); assert(p === t.me ? c >= 0 : c === undefined, `cadeira ${t.me} vê a carta de ${p}`); }
});
test('mão de onze: só o parceiro vê; mão de ferro: ninguém vê as próprias', async () => {
  let s = sim({ game: 'truco', n: 4, guests: 3, seed: 52, patch: score(11, 5) }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'eleven') && s.all[0].mate[2] && s.all[2].mate[0], 60000), 'parceiro não viu');
  assert(s.all[0].hand(2).join() === s.all[2].hand(2).join() && s.all[2].hand(0).join() === s.all[0].hand(0).join()); for (const o of [1, 3]) for (const p of [0, 2]) assert(s.all[o].hand(p).every(c => c === null), 'adversário viu');
  s.all[0].move({ do: 'accept' }); s.all[2].move({ do: 'run' }); assert(await s.go(() => s.host.g.phase !== 'eleven', 5000)); await s.go(null, 500); assert(s.same() && alive(s) === 4, 'duas respostas juntas');
  s = sim({ game: 'truco', n: 4, guests: 3, seed: 53, patch: score(11, 11) }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'play'), 60000)); await s.go(null, 500); for (const t of s.all) assert(t.hand(t.me).every(c => c === null), 'viu a própria');
  bots(s, [0, 1, 2, 3]); assert(await s.go(() => s.done(), 300000)); assert(s.same());
});
test('dupla responde ao mesmo tempo: vale a primeira, e a outra é ignorada', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, seed: 54, lag: 40 }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'play' && t.handsKnown(t.me)), 60000)); const p = s.host.g.turn; s.all[p].move({ do: 'raise' }); assert(await s.go(() => s.all.every(t => t.g.phase === 'ask'), 5000));
  s.all[(p + 1) % 4].move({ do: 'accept' }); s.all[(p + 3) % 4].move({ do: 'run' }); await s.go(null, 600); assert(alive(s) === 4 && s.same(), 'mesa quebrou'); assert(s.host.g.phase !== 'ask');
});
/** Troca o trabalho do baralho de uma pessoa. */
const deckEvil = (who, f) => (t, i) => { if (i !== who) return; const w = t._work; t._work = function (d) { const work = d.work; d.work = async function () { const st = d.stage; return (await f(d, await work.call(d), st)) || null; }; w.call(t, d); }; };
test('baralho estragado para atrapalhar: a carta abre errada, e quem estragou sai', async () => {
  const R = globalThis.Ristretto; for (const [game, n] of [['truco', 4], ['poker', 4]]) {
    const s = sim({ game, n, guests: 2, seed: 61, patch: deckEvil(1, (d, w, st) => { if (st >= d.m && d.id === 1) for (let j = 0; j < d.K; j++) w.points.set(R.Point.fromBytes(w.points.slice(j * 32, j * 32 + 32)).multiply(7n).toBytes(), j * 32); return w; }) }); s.start(); bots(s, [0, 1, 2]);
    assert(await s.go(() => seen(s, 2, 'gone').length, 90000), game + ': ninguém saiu'); const e = seen(s, 2, 'gone')[0]; assert(e.p === 1 && e.why === 'cheat', JSON.stringify(e)); assert(!s.host.dead && s.all[1].dead); const h = s.host.g.hand; assert(await s.go(() => s.host.g.hand > h || s.host.over(), 300000)); assert(s.same());
  }
});
test('reclamação falsa sobre o baralho: sai quem reclamou', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, seed: 62 }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'play'), 60000)); falseDx(s.all[1]); assert(await s.go(() => seen(s, 2, 'gone').length, 30000)); assert(seen(s, 2, 'gone')[0].p === 1);
});
test('ver a carta de outro repetindo-a no próprio lugar: aparece no fim, com o nome', async () => {
  const R = globalThis.Ristretto, F = R.Fn;
  // cadeira 1 troca a tranca logo depois do centro: repete a posição 0 (do centro) na sua. Com a mesma carta na mão, só joga a que não denuncia
  const s = sim({ game: 'truco', n: 4, guests: 2, seed: 63, patch: (t, i) => { score(9, 9)(t); deckEvil(1, async (d, w, st) => { if (st === d.m + 1 && d.id === 1) { const src = d._in(), me = await d._mine(); w.points.set(R.Point.fromBytes(src[0]).multiply(F.mul(F.inv(me.s), me.k[4])).toBytes(), 4 * 32); } return w; })(t, i); if (i === 1) { const sd = t.send; t.send = function (b, k) { if (b.t !== 'dx') sd.call(t, b, k); }; } } });
  s.start(); bots(s, [0, 1, 2]); assert(await s.go(() => s.done() || seen(s, 0, 'gone').length, 2e6)); const bad = seen(s, 0, 'gone').length ? [seen(s, 0, 'gone')[0].p] : s.host.audited.bad; assert(bad.join() === '1', 'culpado: ' + bad);
});
test('ponto inválido no baralho derruba quem mandou, não quem recebeu', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, seed: 64, patch: deckEvil(1, (d, w) => { w.points.fill(255, 0, 32); return w; }) }); s.start(); assert(await s.go(() => seen(s, 2, 'gone').length, 30000)); assert(seen(s, 2, 'gone')[0].p === 1 && !s.all[2].dead);
});
test('sala: lugares, troca de dupla, remover, nome repetido e mesa cheia', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3 }), h = s.host; await s.go(null, 100); assert(h.names().join() === 'P0,P1,P2,P3'); assert(!h.join(9, { send() {}, close() {} }, 'X'), 'entrou em mesa cheia'); h.swap(1, 2); await s.go(null, 100); assert(s.all[1].me === 2 && s.all[2].me === 1); assert(!h.swap(0, 1) && !h.swap(1, 7));
  h.remove(1); await s.go(null, 100); assert(s.all[2].dead && h.seats[1].k === 0); h.join(9, { send() {}, close() {} }, 'P1'); assert(h.names()[1] === 'P1 2');
});
test('lixo e mensagens fora de hora não travam a sala', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, autoOk: false }); s.start(); await s.go(() => s.host.phase === 'code', 5000);
  s.host.receive({ t: 'tc', id: s.host.tid, c: new Uint8Array(32) }, 1); await s.go(null, 500); assert(s.all[1].dead && !s.all[2].dead && s.host.phase === 'lobby', s.host.phase); s.host.start(); assert(await s.go(() => s.all[2].phase === 'code' && s.host.phase === 'code', 8000));
});
/* ---------- pentest, rodada 1: cada achado virou um teste ---------- */
/** Queixa falsa sobre a própria carta, com a chave verdadeira. */
const falseDx = (t, d) => t._run(async () => { d = d || t.cur; const j = t.holes(t.me)[0]; await t._say({ t: 'dx', d: d.id, j: [j], v: C.b64u(await d.key(j)) }); });
const gone = (s, i) => seen(s, i, 'gone').map(e => `P${e.p}:${e.why}`).join();
const evilSay = f => (t, i) => { if (i !== 1) return; const w = t._say; t._say = function (b) { return f.call(this, b, x => w.call(this, x)); }; };
/** Cadeira 1 repete no lugar `mine` a posição `src` (de outro) logo depois do centro: lê a carta alheia. */
const copy = (src, mine) => (t, i) => deckEvil(1, async (d, w, st) => { const F = globalThis.Ristretto.Fn; if (st === d.m + 1 && d.id === 1) { const me = await d._mine(); w.points.set(globalThis.Ristretto.Point.fromBytes(d._in()[src]).multiply(F.mul(F.inv(me.s), me.k[mine])).toBytes(), mine * 32); } return w; })(t, i);
test('revanche rápida não apaga a conferência: sem abrir as sementes, ninguém recomeça', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, seed: 63, patch: (t, i) => { score(9, 9)(t); copy(0, 4)(t, i); if (i === 1) { const sd = t.send; t.send = function (b, k) { if (b.t === 'dx' || b.t === 'sd') return; sd.call(t, b, k); }; } } }); s.start(); bots(s, [0, 1, 2]);
  assert(await s.go(() => (s.host.g && s.host.over()) || gone(s, 0), 2e6)); if (gone(s, 0)) return; await s.go(null, 1000); s.all.forEach(t => t.wantAgain()); await s.go(null, 6000); assert(s.host.round === 1, 'recomeçou sem conferir'); assert(await s.go(() => gone(s, 0) === 'P1:stall', 40000), gone(s, 0));
});
test('ponto a mais no baralho não sobra para o próximo, e mandar aos poucos não estica o prazo', async () => {
  let s = sim({ game: 'truco', n: 4, guests: 3, seed: 5, patch: evilSay(async function (b, say) { if (b.t === 'dc') await say({ t: 'ds', d: b.d, v: this._x }); if (b.t === 'ds') this._x = C.b64u(C.unb64u(b.v).slice(0, 32)); return say(b); }) }); s.start(); assert(await s.go(() => gone(s, 0), 60000)); await s.go(null, 200); assert(gone(s, 0) === 'P1:cheat' && alive(s) === 3, gone(s, 0));
  s = sim({ game: 'truco', n: 4, guests: 2, seed: 5, patch: evilSay(async function (b, say) { if (b.t !== 'ds') return b.t === 'dc' ? null : say(b); const v = C.unb64u(b.v), step = async i => { if (this.dead || i >= v.length) return; await say({ ...b, v: C.b64u(v.slice(i, i + 32)) }); s.clock.setTimeout(() => this._run(() => step(i + 32)), 6000); }; if (!this._slow) { this._slow = true; await step(0); } }) }); s.start(); assert(await s.go(() => gone(s, 0), 60000), 'enrolou sem ser tirado'); assert(gone(s, 0) === 'P1:stall', gone(s, 0));
});
test('sair logo depois de fechar o baralho não faz os honestos parecerem trapaceiros', async () => {
  for (const seed of [1, 2, 3, 4]) { const s = sim({ game: 'poker', n: 4, guests: 3, seed, lag: 40, patch: (t, i) => { if (i !== 3) return; const w = t._say; t._say = async function (b) { const r = await w.call(this, b); if (b.t === 'dc') s.clock.setTimeout(() => s.cut(3), 20 + seed * 12); return r; }; } }); s.start(); bots(s, [0, 1, 2]); assert(await s.go(() => s.host.g && s.host.g.hand > 1, 200000)); assert(gone(s, 0) === 'P3:left' && alive(s) === 3 && s.same(), gone(s, 0)); }
});
test('queixa no fim da partida é ignorada, antes e depois das sementes', async () => {
  for (const late of [false, true]) { const s = sim({ game: 'truco', n: 4, guests: 3, seed: 7, lag: 40, patch: score(11, 11) }); s.start(); bots(s, [0, 1, 2, 3]); assert(await s.go(() => (late ? s.done() : s.all[1].g && s.all[1].over()), 300000)); falseDx(s.all[1], s.all[1].used.at(-1)); await s.go(null, 3000); s.all.forEach(t => t.wantAgain()); assert(await s.go(() => s.all.every(t => t.round === 2), 30000), 'travou'); assert(!gone(s, 0) && alive(s) === 4, gone(s, 0)); }
});
test('queixa falsa não abre as sementes de ninguém: só quem reclamou sai', async () => {
  for (const game of ['truco', 'poker']) { const s = sim({ game, n: 4, guests: 3, seed: 9 }); s.start(); assert(await s.go(() => s.all.every(t => t.g && ['bet', 'play'].includes(t.g.phase) && t.handsKnown(t.me)), 60000)); await s.go(null, 300); const d = s.host.cur; falseDx(s.all[1]); assert(await s.go(() => gone(s, 0), 3000)); assert(gone(s, 0) === 'P1:cheat' && !seen(s, 0, 'blame').length && d.seeds.every(x => !x), 'abriu sementes'); bots(s, [0, 2, 3]); const h = s.host.g.hand; assert(await s.go(() => s.host.g.hand > h, 200000)); assert(s.same() && alive(s) === 3); }
});
test('enxurrada de reações derruba quem manda, não os outros', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, seed: 11 }); s.start(); assert(await s.go(() => s.host.g && s.host.g.phase === 'play', 60000)); for (let i = 0; i < 60; i++) s.all[1].send({ t: 'sy', c: 1 }); await s.go(null, 1500); assert(gone(s, 0) === 'P1:cheat' && alive(s) === 3, gone(s, 0)); assert(seen(s, 2, 'say').length <= 30);
});
test('resposta a um pedido que mudou de valor não vale para o novo', async () => {
  let s; for (let seed = 1; ; seed++) { s = sim({ game: 'truco', n: 4, guests: 3, seed }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'play' && t.handsKnown(t.me)), 60000)); if (s.host.g.turn === 1) break; }
  const slow = s.all[2], up = slow.up.send; slow.up.send = m => { s.clock.setTimeout(() => up(m), 300); return Promise.resolve(); }; s.all[1].move({ do: 'raise' }); await s.go(() => slow.g.phase === 'ask', 3000); s.all[0].move({ do: 'raise' }); slow.move({ do: 'accept' }); await s.go(() => s.all[1].g.ask.value === 6, 250, 5); s.all[1].move({ do: 'raise' }); await s.go(null, 1500); assert(s.host.g.phase === 'ask' && s.host.g.ask.value === 9 && alive(s) === 4 && s.same());
});
test('mão de onze com parceiro robô: a pessoa não entrega as cartas a quem criou a mesa', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 1, seed: 12, patch: score(5, 11) }); s.start(); assert(await s.go(() => s.all[1].g && s.all[1].g.phase === 'eleven' && s.all[1].handsKnown(1), 60000)); await s.go(null, 2000); assert(s.host.hand(1).every(c => c === null) && !Object.keys(s.host.mate).length, 'centro viu'); s.all[1].move({ do: 'accept' }); assert(await s.go(() => s.host.g.phase === 'play', 5000)); assert(s.same());
});
test('jogada segurada pelo centro não vale depois que a mesa mudou, e a desistência automática não atropela uma jogada a caminho', async () => {
  const s = sim({ game: 'truco', n: 2, guests: 1, seed: 13 }); s.start(); assert(await s.go(() => s.all[1].actors().includes(1) || (s.host.actors().includes(0) && s.host.handsKnown(0) && s.host.move({ do: 'play', slot: 0 }) && false), 60000)); const t = s.all[1]; await s.go(() => t.timeLeft() < 4000, 40000); let auto = false; const e = t.onEvent; t.onEvent = x => { if (x.type === 'auto') auto = true; e(x); }; t.up.send = () => Promise.resolve(); t.move({ do: 'play', slot: 0 }); await s.go(() => t.dead, 40000); assert(!auto && ['unstable', 'transport'].includes(s.dead(1)), s.dead(1));
});
test('centro não troca o nome de ninguém', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, autoOk: false }); s.host.seats[1].m = 'P2'; s.host.seats[2].m = 'P1'; s.start(); await s.go(null, 3000); assert(s.dead(1) === 'cheat' || s.dead(2) === 'cheat' || s.host.phase === 'lobby', 'aceitaram nomes trocados');
});
test('poker: quem desistiu pode sair sem cancelar a mão dos outros', async () => {
  let ok = 0; for (let seed = 1; seed <= 6; seed++) { const s = sim({ game: 'poker', n: 4, guests: 3, seed }); s.start(); assert(await s.go(() => s.host.g && s.host.g.phase === 'bet' && s.host.g.turn > 0 && s.all[s.host.g.turn].handsKnown(s.host.g.turn) && s.all[s.host.g.turn].g.turn === s.host.g.turn, 60000) || true); const g = s.host.g, p = g.turn; if (p < 1) continue; assert(s.all[p].move({ do: 'fold' })); await s.go(() => g.folded[p], 3000); await s.go(null, 800); s.cut(p); await s.go(null, 500); assert(g.hand === 1 && !g.result, 'mão cancelada'); bots(s, [0, 1, 2, 3].filter(x => x !== p)); assert(await s.go(() => s.host.g.hand > 1, 200000)); assert(s.same() && s.ev[0].some(e => e.type === 'gone')); ok++; if (ok === 2) break; } assert(ok, 'nenhuma mão serviu');
});
test('um amigo não apresenta um segundo aparelho como se fosse ele', async () => {
  const k = C.randomBytes(32), s = sim({ game: 'truco', n: 4, guests: 2, autoOk: false, friends: [[{ id: 'm', key: k }], [{ id: 'v', key: k }], [{ id: 'v', key: k }]] }); s.start(); await s.go(null, 6000); assert(!s.host.verified[1] && !s.host.verified[2] && s.host.phase === 'code');
});

test('chave pública estragada: sai quem mandou, e os outros continuam na sala', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, autoOk: false, patch: (t, i) => { if (i !== 1) return; const f = t._promise; t._promise = async function () { await f.call(this); this.mine.k = C.randomBytes(65); this.mine.k[0] = 4; return this._digest(this.me, this.mine); }; } }); s.start(); await s.go(null, 4000); assert(s.all[1].dead && !s.all[2].dead && !s.all[3].dead && s.host.phase === 'lobby' && s.host.seats[1].k === 0, s.all.map(t => t.why).join()); s.host.start(); assert(await s.go(() => s.host.phase === 'code' && s.all[3].phase === 'code', 5000));
});
test('quem não manda as etiquetas sai sozinho, e a mesa volta para a sala', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, patch: evilSay(function (b, say) { return b.t === 'id' ? null : say(b); }) }); s.start(); assert(await s.go(() => s.all[1].dead, 40000)); await s.go(null, 500); assert(!s.all[2].dead && !s.all[3].dead && s.host.phase === 'lobby' && s.host.peers.size === 2);
});
test('quedas juntas não deixam lugar fantasma, e um mudo na preparação não derruba os outros', async () => {
  for (const at of [1, 5, 20, 60]) { const s = sim({ game: 'truco', n: 4, guests: 3, autoOk: false }); s.start(); await s.go(null, at, 1); s.cut(1); s.cut(2); await s.go(null, 1500); assert(s.host.phase === 'lobby' && s.host.humans.join() === '0,3', at + ': ' + s.host.humans); s.host.start(); assert(await s.go(() => s.host.phase === 'code' && s.all[3].phase === 'code', 5000)); }
  const s = sim({ game: 'truco', n: 4, guests: 3, lag: 60, autoOk: false, tapUp: (i, m) => (i === 1 && m.t === 'tc' ? [] : [m]) }); s.start(); await s.go(null, 20000); assert(s.all[1].dead && !s.all[2].dead && !s.all[3].dead, s.all.map(t => t.why).join());
});
test('queixa falsa de quem já desistiu não cancela a mão dos outros, nem se ele sair em seguida', async () => {
  let done = 0; for (let seed = 1; seed < 45 && done < 2; seed++) { const s = sim({ game: 'poker', n: 4, guests: 3, seed }); s.start(); await s.go(() => s.host.g && s.host.g.phase === 'bet' && s.host.g.turn === 1 && s.all[1].actors().includes(1) && s.all[1].handsKnown(1), 15000); if (s.host.g.turn !== 1) continue; s.all[1].move({ do: 'fold' }); await s.go(() => s.host.g.folded[1], 3000); await s.go(null, 300); const g = s.host.g; falseDx(s.all[1]); s.clock.setTimeout(() => s.cut(1), 3); assert(await s.go(() => gone(s, 0), 5000)); await s.go(null, 500); assert(!g.result && !s.host.blame, 'cancelou'); bots(s, [0, 2, 3]); assert(await s.go(() => g.hand > 1, 200000)); assert(s.same()); done++; } assert(done, 'nenhuma mão serviu');
});
test('segurar a chave de alguém: o tempo corre contra quem segura', async () => {
  for (const game of ['truco', 'poker']) { const s = sim({ game, n: 3 + (game === 'truco'), guests: 2, seed: 4, patch: evilSay(function (b, say) { if (b.t !== 'dk') return say(b); const v = C.unb64u(b.v); b.j.forEach((j, i) => s.clock.setTimeout(() => this._run(() => (this.cur && this.cur.id === b.d ? say({ ...b, j: [j], v: C.b64u(v.slice(i * 32, i * 32 + 32)) }) : null)), 13000 * (i + 1))); return null; }) }); s.start(); bots(s, [0, 1, 2]); assert(await s.go(() => gone(s, 0), 120000)); assert((game === 'poker' ? /^P1:(stall|cheat)$/ : /^P1:stall$/).test(gone(s, 0)) && !s.all[2].dead, game + ' ' + gone(s, 0)); assert(!seen(s, 2, 'auto').length, 'a vítima perdeu a vez'); }
});

/* ---------- pentest, rodada 2 ---------- */
const sumOf = g => g.stacks.reduce((a, x) => a + x, 0);
test('queixa falsa com alguém já fora da mesa: quem reclamou sai e perde a aposta', async () => {
  let done = 0; for (let seed = 1; seed < 45 && done < 2; seed++) { const s = sim({ game: 'poker', n: 4, guests: 3, seed }); s.start(); assert(await s.go(() => s.host.g && s.host.g.phase === 'bet' && s.host.g.turn === 3 && s.all[3].actors().includes(3) && s.all[3].handsKnown(3), 15000) || true); if (s.host.g.turn !== 3) continue; s.all[3].move({ do: 'fold' }); await s.go(() => s.host.g.folded[3], 3000); s.cut(3); await s.go(null, 800); const d = s.host.cur, g = s.host.g; assert(!g.result && gone(s, 0) === 'P3:left', 'a saída cancelou a mão');
    const put = g.total[1]; falseDx(s.all[1]); assert(await s.go(() => gone(s, 0) === 'P3:left,P1:cheat', 20000), gone(s, 0)); await s.go(null, 200); assert(d.seeds.every(x => !x) && g.result.why === 'left' && g.stacks[1] === 1500 - put && sumOf(g) === 6000 && alive(s) === 2 && s.same(), JSON.stringify(g.result)); bots(s, [0, 2]); assert(await s.go(() => g.hand > 2, 200000), 'travou'); done++; } assert(done, 'nenhuma mão serviu');
});
test('baralho estragado por quem já saiu: a mão é cancelada e a mesa segue', async () => {
  let done = 0; for (let seed = 1; seed < 45 && !done; seed++) { const s = sim({ game: 'poker', n: 4, guests: 3, seed, patch: deckEvil(3, (d, w, st) => { if (st >= d.m && d.id === 1) for (let j = 0; j < 5; j++) w.points.set(globalThis.Ristretto.Point.fromBytes(w.points.slice(j * 32, j * 32 + 32)).multiply(7n).toBytes(), j * 32); return w; }) }); s.start(); await s.go(() => s.host.g && s.host.g.phase === 'bet' && s.host.g.turn === 3 && s.all[3].actors().includes(3) && s.all[3].handsKnown(3), 15000); if (s.host.g.turn !== 3) continue; s.all[3].move({ do: 'fold' }); await s.go(() => s.host.g.folded[3], 3000); s.cut(3); const passar = (i) => { const t = s.all[i], f = () => { if (!t.dead && t.g.hand === 1 && t.actors().includes(t.me) && t.handsKnown(t.me)) t.move({ do: globalThis.Poker.can(t.g, t.me).check ? 'check' : 'call' }); s.clock.setTimeout(f, 300); }; f(); }; [0, 1, 2].forEach(passar); assert(await s.go(() => s.host.g.hand > 1, 200000), 'congelou'); assert(seen(s, 1, 'suspect').some(e => e.l.join() === '3'), 'não disse quem foi'); assert(alive(s) === 3 && s.same()); done = 1; } assert(done);
});
test('com tudo apostado, a queixa de um cúmplice não devolve a aposta perdida', async () => {
  let done = 0; for (let seed = 1; seed < 40 && done < 2; seed++) { const s = sim({ game: 'poker', n: 3, guests: 2, seed }); s.start(); const act = async (p, m) => { if (!await s.go(() => s.host.g && s.host.g.phase === 'bet' && s.host.g.turn === p && s.all[p].actors().includes(p) && s.all[p].handsKnown(p), 12000)) return false; s.all[p].move(m); await s.go(() => s.host.g.turn !== p, 2000); return true; };
    if (!await s.go(() => s.host.g && s.host.g.phase === 'bet', 30000) || s.host.g.turn !== 1) continue; await act(1, { do: 'fold' }); const g = s.host.g; await act(2, { do: 'raise', to: 1500 }); await act(0, { do: 'call' }); if (!await s.go(() => s.all.every(t => t.g.phase === 'board' || t.g.phase === 'show'), 5000)) continue; const d = s.host.cur;
    falseDx(s.all[1]); assert(await s.go(() => g.result, 60000)); assert(gone(s, 0) === 'P1:cheat' && g.result.why === 'show' && alive(s) === 2 && s.same(), JSON.stringify([gone(s, 0), g.result.why])); done++; } assert(done, 'nenhuma mão serviu');
});
test('desistir sem entregar as chaves da mesa não vale', async () => {
  let done = 0; for (let seed = 1; seed < 45 && !done; seed++) { const s = sim({ game: 'poker', n: 4, guests: 3, seed }); s.start(); await s.go(() => s.host.g && s.host.g.phase === 'bet' && s.host.g.turn === 1 && s.all[1].actors().includes(1), 15000); if (s.host.g.turn !== 1) continue; forge(s.all[1], { t: 'mv', p: 1, k: 'fold', v: 0, b: '' }); assert(await s.go(() => gone(s, 0) === 'P1:cheat', 3000)); done = 1; } assert(done);
});
test('rede parada por 20 s não tira ninguém', async () => {
  for (const ms of [12000, 20000]) { let off = false; const held = [], s = sim({ game: 'truco', n: 4, guests: 2, seed: 71 }); const u = s.all[1].up.send, dn = s.links[1].api.send; s.all[1].up.send = m => (off ? (held.push(() => u(m)), Promise.resolve()) : u(m)); s.links[1].api.send = m => (off ? (held.push(() => dn(m)), Promise.resolve()) : dn(m)); s.start(); bots(s, [0, 1, 2]); assert(await s.go(() => s.host.g && s.host.g.phase === 'play', 60000)); await s.go(null, 1500); off = true; await s.go(null, ms); off = false; held.splice(0).forEach(f => f()); const h = s.host.g.hand; assert(await s.go(() => s.host.g.hand > h + 1 || s.host.over(), 300000)); assert(!gone(s, 0) && alive(s) === 3, ms + ' ' + s.all.map(t => t.why)); }
});
test('app congelado em segundo plano não é cobrado pelo tempo parado', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, seed: 72 }); s.start(); assert(await s.go(() => s.host.g && s.host.g.phase === 'play', 60000)); s.all.forEach(t => t.tick()); s.host.duty[1] = { 'ds9:9': s.clock.now() }; s.host.owings = () => ['ds9:9']; const n = s.host._drop; let out = false; s.host._drop = () => { out = true; }; const t0 = s.host.t.now; s.host.t.now = () => t0() + 60000; s.host.tick(); assert(!out, 'cobrou o tempo parado'); s.host._drop = n;
});
test('começo abortado diz quem foi', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, autoOk: false, tapUp: (i, m) => (i === 1 && m.t === 'tc' ? [] : [m]) }); s.start(); await s.go(null, 20000); const e = seen(s, 0, 'aborted')[0]; assert(e && e.name === 'P1' && e.why === 'mute', JSON.stringify(e));
});

/* ---------- pentest, rodada 4 ---------- */
/** Repete uma carta: no baralho 1, a posição `dst` recebe a mesma carta de `src` (feito por quem troca a tranca primeiro). */
const dupBy = (who, src, dst) => deckEvil(who, async (d, w, st) => { if (st === d.m && d.id === 1) { const F = globalThis.Ristretto.Fn, me = await d._mine(); w.points.set(globalThis.Ristretto.Point.fromBytes(d._in()[src]).multiply(F.mul(F.inv(me.s), me.k[dst])).toBytes(), dst * 32); } return w; });
const callAll = (s, i) => { const t = s.all[i], f = () => { if (!t.dead && t.g && t.g.hand === 1 && t.actors().includes(t.me) && t.handsKnown(t.me)) { const c = globalThis.Poker.can(t.g, t.me); t.move(c.max && !t.g.table.length ? { do: 'raise', to: c.max } : { do: c.check ? 'check' : 'call' }); } s.clock.setTimeout(f, 300); }; f(); };
test('queixa verdadeira com tudo apostado: o inocente não é expulso', async () => {
  for (const seed of [1, 2, 3]) { const s = sim({ game: 'poker', n: 4, guests: 3, seed, lag: 60, patch: dupBy(0, 9, 4) }); s.start(); [0, 1, 2, 3].forEach(i => callAll(s, i)); await s.go(() => [1, 2, 3].every(i => s.all[i].dead) || (s.host.g && s.host.g.hand > 1), 120000); assert(!/P\d/.test(gone(s, 1)), 'inocente expulso: ' + gone(s, 1)); assert([1, 2, 3].every(i => s.dead(i) === 'cheat' || s.dead(i) === 'transport'), s.all.map(t => t.why).join()); }
});
test('jogar no poker devendo a chave da carta de alguém não vale', async () => {
  let done = 0; for (let seed = 1; seed < 45 && !done; seed++) { const s = sim({ game: 'poker', n: 4, guests: 3, seed, patch: evilSay(function (b, say) { if (b.t !== 'dk') return say(b); const v = C.unb64u(b.v), at = b.j.map((j, i) => i).filter(i => b.j[i] !== 9); return at.length ? say({ ...b, j: at.map(i => b.j[i]), v: C.b64u(C.concat(...at.map(i => v.slice(i * 32, i * 32 + 32)))) }) : null; }) }); s.start(); await s.go(() => s.host.g && s.host.g.phase === 'bet' && s.host.g.turn === 1 && s.all[1].actors().includes(1) && s.all[1].handsKnown(1), 12000); if (s.host.g.turn !== 1) continue; s.all[1].move({ do: 'fold' }); assert(await s.go(() => gone(s, 0) === 'P1:cheat', 3000), gone(s, 0)); done = 1; } assert(done, 'nenhuma mão serviu');
});
test('mesa de dois: trapaça comprovada encerra para o honesto também', async () => {
  for (const game of ['truco', 'poker']) { const s = sim({ game, n: 2, guests: 1, seed: 5, patch: deckEvil(1, (d, w, st) => { if (st >= d.m && d.id === 1) for (let j = 0; j < d.K; j++) w.points.set(globalThis.Ristretto.Point.fromBytes(w.points.slice(j * 32, j * 32 + 32)).multiply(7n).toBytes(), j * 32); return w; }) }); s.start(); bots(s, [0, 1]); assert(await s.go(() => s.host.dead, 90000), game + ': congelou'); assert(s.dead(0) === 'cheat', s.dead(0)); }
});
test('mão de onze: segurar chaves não impede a dupla de se ver', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, seed: 52, patch: (t, i) => { score(11, 5)(t); evilSay(function (b, say) { if (b.t !== 'dk') return say(b); const v = C.unb64u(b.v), put = at => (at.length ? say({ ...b, j: at.map(q => b.j[q]), v: C.b64u(C.concat(...at.map(q => v.slice(q * 32, q * 32 + 32)))) }) : null), all = b.j.map((_, q) => q); s.clock.setTimeout(() => this._run(() => put(all.filter(q => b.j[q] !== 12))), 1000); return put(all.filter(q => b.j[q] === 12)); })(t, i); } }); s.start(); assert(await s.go(() => s.all.every(t => t.g && t.g.phase === 'eleven') && s.all[0].mate[2] && s.all[2].mate[0], 60000), 'a dupla não se viu');
});
test('fugir depois de receber as cartas, antes de a vira abrir, dá o ponto ao outro lado', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, seed: 53, patch: evilSay(function (b, say) { if (b.t !== 'dk') return say(b); const v = C.unb64u(b.v), at = b.j.map((_, q) => q).filter(q => b.j[q] !== 12); return at.length ? say({ ...b, j: at.map(q => b.j[q]), v: C.b64u(C.concat(...at.map(q => v.slice(q * 32, q * 32 + 32)))) }) : null; }) }); s.start(); assert(await s.go(() => s.host.dealing, 60000)); await s.go(null, 1500); s.cut(1); await s.go(null, 500); assert(s.host.g.score.join() === '1,0', s.host.g.score.join()); bots(s, [0, 2, 3]); assert(await s.go(() => s.host.g.hand > 2, 200000)); assert(s.same());
});

/* ---------- pentest, rodada 5 ---------- */
test('queixa sobre uma carta já aberta para todos não cancela a mão', async () => {
  const s = sim({ game: 'poker', n: 3, guests: 2, seed: 2 }); s.start(); [0, 1, 2].forEach(i => callAll(s, i));
  assert(await s.go(() => { const g = s.all[1].g; return g && g.hand === 1 && g.total.every(x => x === 1500) && [...s.all[1].open.keys()].some(j => s.all[1].owner.get(j) === 1); }, 60000), 'ninguém abriu');
  const t = s.all[1], j = [...t.open.keys()].find(q => t.owner.get(q) === 1); t._run(async () => t._say({ t: 'dx', d: t.cur.id, j: [j], v: C.b64u(await t.cur.key(j)) })); await s.go(null, 3000);
  assert(![0, 2].some(i => seen(s, i, 'blame').length), 'a mão foi anulada'); assert(!s.host.dead && s.host.g.result && s.host.g.result.why !== 'void', JSON.stringify(s.host.g.result)); assert(!/P[02]/.test(gone(s, 0)), gone(s, 0));
});
test('mensagem que cresce ao ser repassada para em quem mandou', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, seed: 3 }); s.start(); bots(s, [0, 2, 3]); assert(await s.go(() => s.host.phase === 'play' && s.host.g && s.host.cnt[1] > 0, 60000));
  const t = s.host, id = [...t.peers].find(([, p]) => p.seat === 1)[0]; let sent = 0; const raw = t._raw; t._raw = function (a, e) { if (e.t === 'tb' && JSON.stringify(e).length > 1024) sent++; return raw.call(this, a, e); };
  t.receive({ t: 'tb', f: 1, n: 1000, i: 1000, h: new Uint8Array(16), b: 'x'.repeat(1000), s: new Uint8Array(64) }, id); await s.go(null, 1500);
  assert(!sent && !s.host.here[1] && s.host.here[2] && s.host.here[3] && !s.all[2].dead && !s.all[3].dead, 'derrubou outros');
});

test('reações em enxurrada tiram quem manda; no ritmo do app, não', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 3, seed: 6 }); s.start(); assert(await s.go(() => s.all.every(t => t.phase === 'play' && t.g), 60000)); bots(s, [0, 1, 2, 3]);
  const nice = () => { if (!s.all[2].dead) { s.all[2].say(1); s.clock.setTimeout(nice, 1500); } }; nice(); await s.go(null, 45000); assert(gone(s, 0) === '', 'ritmo normal expulsou: ' + gone(s, 0));
  const t = s.all[1]; let k = 0; const mad = () => { if (!t.dead && k++ < 60) { t._run(() => t._say({ t: 'sy', c: 0 })); s.clock.setTimeout(mad, 130); } }; mad(); assert(await s.go(() => gone(s, 0) === 'P1:cheat', 20000), gone(s, 0)); assert(!s.all[2].dead && !s.all[3].dead);
});

/* ---------- pentest, rodada 6 ---------- */
test('quem criou a mesa não responde pelo robô parceiro do adversário', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 1, seed: 3 }), h = s.host, v = s.all[1]; s.start();
  assert(await s.go(() => h.g && h.g.phase === 'play' && h.g.turn === 0 && h.handsKnown(0) && !h.sending, 60000)); const was = v.g.score.join(); h.move({ do: 'raise' }); assert(await s.go(() => v.g.phase === 'ask', 5000));
  h._run(() => h._say({ t: 'mv', p: 3, k: 'run', s: 0, c: false, v: '' })).catch(() => {}); await s.go(null, 2000); assert(h.dead && v.dead && v.g.score.join() === was, v.g.score.join());
});
test('sair junto com a última confirmação não deixa um lugar fantasma', async () => {
  const s = sim({ game: 'truco', n: 4, guests: 2, seed: 4, autoOk: false }), h = s.host; s.start(); assert(await s.go(() => s.all.every(t => t.phase === 'code'), 20000)); await s.go(null, 2000);
  s.all[1].confirm(); await s.go(null, 200); h.confirm(); await s.go(null, 200); const rec = h.receive; h.receive = function (m, id) { rec.call(this, m, id); if (m.t === 'tb' && id === 2 && m.b.includes('"ok"')) this.left(1); };
  s.all[2].confirm(); assert(await s.go(() => h.phase === 'play', 5000)); s.links[1].up = false; s.all[1].stop(); assert(await s.go(() => gone(s, 2) === 'P1:left', 3000), gone(s, 2) || 'ficou o fantasma'); bots(s, [0, 2]); assert(await s.go(() => h.g.hand > 1, 100000), 'parou');
});

run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

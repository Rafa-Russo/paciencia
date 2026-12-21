/* Testes do Speed em rede (protocolo simétrico). Uso: node tests/net/test-speed-net.js [filtro] [partidas] */
'use strict';
const H = require('./harness.js');
const { SE, C, SN, Clock, flush, test, run, assert, throws } = H;
const REG = C.registry(SN.GAME.schemas);
const N = +(process.argv[3] || 300);

/** Liga anfitrião e convidado por um "cano" que faz o que a sessão faria: JSON ida e volta + validação de esquema.
    Latência por mensagem sem ultrapassar a anterior na mesma direção. `tap(dir, msg)` troca ou suprime mensagens. */
function wire(o = {}) {
  const clock = Clock();
  const q = [], closed = [], lastAt = { 'h>g': 0, 'g>h': 0 };
  const mkPeer = (dir) => ({
    send(obj) {
      REG.check(JSON.parse(JSON.stringify(obj)));
      const list = o.tap ? o.tap(dir, JSON.parse(JSON.stringify(obj))) : [obj];
      for (const m of list || []) {
        const at = Math.max(lastAt[dir], clock.now() + (o.lat ? o.lat() : 0)); lastAt[dir] = at;
        q.push([dir, JSON.stringify(m), at]);
      }
      return Promise.resolve();
    },
    close(code) { closed.push([dir, code]); },
  });
  const t = { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, countdownMs: o.countdownMs === undefined ? 300 : o.countdownMs };
  const evH = [], evG = [];
  const host = new SN.Host(mkPeer('h>g'), Object.assign({ onEvent: e => evH.push(e) }, t));
  const guest = new SN.Guest(mkPeer('g>h'), Object.assign({ onEvent: e => evG.push(e) }, t));
  async function pump(ms) {
    clock.advance(ms);
    for (let guard = 0; guard < 400; guard++) {
      let i = -1, best = Infinity;
      q.forEach(([, , at], k) => { if (at <= clock.now() && at < best) { best = at; i = k; } });
      if (i < 0) break;
      const [dir, raw] = q.splice(i, 1)[0];
      const to = dir === 'h>g' ? guest : host;
      let msg; try { msg = REG.check(JSON.parse(raw)); } catch (e) { to._kill('protocol', e); continue; }
      to.receive(msg);
      await flush(1);
    }
    host.tick(); guest.tick();
    await flush(2);
  }
  return { clock, host, guest, evH, evG, closed, pump, q };
}
/** `side` fechou a conexão (detectou o problema) com o código dado. */
const closedBy = (w, side, code) => w.closed.some(([d, c]) => d === (side === 'host' ? 'h>g' : 'g>h') && (!code || c === code));

/** Partida com dois "humanos" aleatórios de mesma velocidade. */
async function playMatch(seedish, o = {}) {
  let r = seedish * 2654435761 >>> 0;
  const rnd = () => { r ^= r << 13; r >>>= 0; r ^= r >> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
  const w = wire(Object.assign({ lat: () => 5 + rnd() * 120 }, o));
  w.host.start();
  for (let i = 0; i < 400 && !(w.host.phase === 'play' && w.guest.phase === 'play'); i++) await w.pump(20);
  assert(w.host.phase === 'play' && w.guest.phase === 'play', 'não começou: ' + w.host.phase + '/' + w.guest.phase + ' ' + JSON.stringify(w.closed));
  const act = (p) => {
    const ms = p.legal();
    if (ms.length) { const m = ms[Math.floor(rnd() * ms.length)]; p.play(m.slot, m.pile); }
    else p.ready();
  };
  for (let i = 0; i < 20000 && !(w.host.phase === 'over' && w.guest.phase === 'over') && !w.closed.length; i++) {
    if (rnd() < 0.35) act(w.host);
    if (rnd() < 0.35) act(w.guest);
    await w.pump(10 + rnd() * 60);
  }
  for (let i = 0; i < 50 && w.q.length; i++) await w.pump(200);
  return w;
}

/* ---------- regras ---------- */
test('regras: settle resolve início travado e nunca deixa os dois prontos parados', () => {
  let found = 0;
  for (let seed = 1; seed < 400; seed++) {
    const d0 = SE.deal(seed); const d = [...d0.hand[0], ...d0.hand[1], ...d0.draw[0], ...d0.draw[1], d0.center[0][0], d0.center[1][0]];
    assert(SE.isDeck(d)); const st = SN.initial(d);
    if (st.stuck) found++;
    assert(!st.stuck || !(st.ready[0] && st.ready[1]));
  }
  assert(found > 0, 'algum início travado testado');
});
test('regras: jogada é pela carta (carta fora da mão não vale)', () => {
  const st = SN.initial(Array.from({ length: 52 }, (_, i) => i));
  for (const bad of [52, -1, st.s.hand[1][0]]) assert(SN.apply(st, 0, { k: 'p', c: bad, p: 0 }) === null);
  assert(SN.apply(st, 0, { k: 'x' }) === null);
  if (!st.stuck) assert(SN.apply(st, 0, { k: 'r' }) === null);
});
test('merge: bases incoerentes (os dois viram o outro) são recusadas', () => {
  const st = SN.initial(Array.from({ length: 52 }, (_, i) => i));
  throws(() => SN.merge(st, [[{ k: 'r', b: 1 }], [{ k: 'r', b: 1 }]], 1, 1, 7), 'cheat');
});
test('baralho: compromisso/revelação gera permutação válida, igual nos dois lados, sem viés aparente', async () => {
  const counts = Array.from({ length: 52 }, () => new Array(52).fill(0));
  for (let i = 0; i < 400; i++) {
    const a = C.randomBytes(32), b = C.randomBytes(32);
    const d1 = await SN.deckFrom(a, b, 1), d2 = await SN.deckFrom(a, b, 1);
    assert(SE.isDeck(d1) && d1.join() === d2.join());
    d1.forEach((c, pos) => counts[c][pos]++);
  }
  assert(Math.max(...counts.flat()) < 40, 'distribuição suspeita');
  const a = C.randomBytes(32), b = C.randomBytes(32);
  assert((await SN.deckFrom(a, b, 1)).join() !== (await SN.deckFrom(a, b, 2)).join());
});
test('isDeck recusa baralhos ruins', () => {
  for (const bad of [[], null, Array(52).fill(0), [...Array(51).keys(), 51.5], [...Array(51).keys(), 52], [...Array(53).keys()], [...Array(51).keys(), '51']]) assert(!SE.isDeck(bad));
  throws(() => SE.deal(0, [1, 2, 3]));
});
test('visão espelhada do convidado', () => {
  const st = SN.initial(Array.from({ length: 52 }, (_, i) => i));
  const v = SN.view(st, 1); assert(v.s.hand[0].join() === st.s.hand[1].join() && v.s.center[0].join() === st.s.center[1].join());
});

/* ---------- partidas ---------- */
test(`partidas completas sem divergência (${N}, latência 5 a 125 ms)`, async () => {
  let plays = 0, dropsH = 0, dropsG = 0, winsH = 0, winsG = 0;
  for (let i = 1; i <= N; i++) {
    const w = await playMatch(i);
    assert(!w.closed.length, `partida ${i} fechou: ${JSON.stringify(w.closed)}`);
    assert(w.host.phase === 'over' && w.guest.phase === 'over', `partida ${i} não terminou: ${w.host.phase}/${w.guest.phase}`);
    assert(SN.hash(w.host.st) === SN.hash(w.guest.st), `partida ${i} divergiu`);
    const r = SN.merge(w.host.init, w.host.L, w.host.L[0].length, w.host.L[1].length, w.host.tieSeed);
    const r2 = SN.merge(w.guest.init, w.guest.L, w.guest.L[0].length, w.guest.L[1].length, w.guest.tieSeed);
    assert([...r.dropped[0]].join() === [...r2.dropped[0]].join() && [...r.dropped[1]].join() === [...r2.dropped[1]].join(), 'descartes iguais');
    plays += w.host.st.n; dropsH += r.dropped[0].size; dropsG += r.dropped[1].size;
    const win = w.host.st.s.over.winner; if (win === 0) winsH++; else if (win === 1) winsG++;
  }
  console.log(`     ${N} partidas, ${plays} jogadas; disputas perdidas: anfitrião ${dropsH} × convidado ${dropsG}; vitórias ${winsH} × ${winsG}`);
  assert(dropsH + dropsG > 0, 'o teste deveria provocar disputas pela mesma pilha');
  // sem árbitro: entre jogadores iguais, disputas e vitórias equilibradas
  const share = dropsH / (dropsH + dropsG); assert(share > 0.3 && share < 0.7, 'disputas desequilibradas: ' + share.toFixed(2));
  if (N >= 100) { const ws = winsH / (winsH + winsG); assert(ws > 0.35 && ws < 0.65, 'vitórias desequilibradas: ' + ws.toFixed(2)); }
});
test('revanche: duas rodadas seguidas', async () => {
  const w = await playMatch(77);
  assert(w.host.phase === 'over');
  w.host.again(); await w.pump(50); assert(w.host.phase === 'over', 'só um pediu');
  w.guest.again();
  for (let i = 0; i < 100 && !(w.host.phase === 'play' && w.guest.phase === 'play'); i++) await w.pump(20);
  assert(w.host.phase === 'play' && w.host.round === 2 && w.guest.round === 2, w.host.phase + w.host.round + w.guest.round);
  assert(!w.closed.length, JSON.stringify(w.closed));
});

/* ---------- trapaças, testadas dos dois lados ---------- */
async function started(o = {}) {
  const w = wire(Object.assign({ countdownMs: 300 }, o)); w.host.start();
  for (let i = 0; i < 100 && !(w.host.phase === 'play' && w.guest.phase === 'play'); i++) await w.pump(10);
  assert(w.host.phase === 'play' && w.guest.phase === 'play', 'não começou');
  return w;
}
/** Repete com distribuições novas até achar uma em que o caso testado acontece. */
const until = fn => async () => { for (let i = 0; i < 40; i++) if (await fn() !== 'skip') return; throw new Error('nenhuma distribuição serviu'); };
const SIDES = [['anfitrião', 'host', 'guest', 'h>g'], ['convidado', 'guest', 'host', 'g>h']];
for (const [nome, me, other, dir] of SIDES) {
  test(`${nome} trapaceiro: carta que não estava na mão = anulada`, until(async () => {
    const w = await started({ tap: (d, m) => { if (d === dir && m.t === 'mp' && w.evil) m.c = w[other].st.s.hand[w[other].me][0]; return [m]; } });
    const ms = w[me].legal(); if (!ms.length) return 'skip';
    w.evil = true; w[me].play(ms[0].slot, ms[0].pile); await w.pump(400);
    assert(closedBy(w, other, 'cheat'), JSON.stringify(w.closed));
  }));
  test(`${nome} trapaceiro: pilha que não aceita a carta = anulada`, until(async () => {
    const w = await started();
    const P = w[me], s = P.st.s;
    const c = s.hand[P.me].find(x => x !== null && !SE.near(x, SE.top(s, 0)) && !SE.near(x, SE.top(s, 1))); if (c === undefined) return 'skip';
    P._send({ t: 'mp', r: P.round, i: 1, b: 0, c, p: 0, h: 1 }); await w.pump(400);
    assert(closedBy(w, other, 'cheat'), JSON.stringify(w.closed));
  }));
  test(`${nome} trapaceiro: base maior que o que o outro mandou = anulada`, until(async () => {
    const w = await started({ tap: (d, m) => { if (d === dir && m.t === 'mp') m.b = 5; return [m]; } });
    const ms = w[me].legal(); if (!ms.length) return 'skip';
    w[me].play(ms[0].slot, ms[0].pile); await w.pump(400);
    assert(closedBy(w, other, 'cheat'), JSON.stringify(w.closed));
  }));
  test(`${nome} trapaceiro: fingir não ter visto jogada antiga do outro = encerrada`, until(async () => {
    const w = await started({ tap: (d, m) => { if (d === dir && (m.t === 'mp' || m.t === 'mr') && w.evil) m.b = 0; return [m]; } });
    const O = w[other], ms = O.legal(); if (!ms.length) return 'skip';
    O.play(ms[0].slot, ms[0].pile); for (let k = 0; k < 6; k++) await w.pump(500);   // jogada do outro já passou do limite (piso de 2 s)
    const mm = w[me].legal(); if (!mm.length) return 'skip';
    w.evil = true; w[me].play(mm[0].slot, mm[0].pile); await w.pump(400);
    // já tinha confirmado a jogada: mentir sobre a base é trapaça comprovada; sem confirmação, base velha = 'desync'
    assert(closedBy(w, other, 'cheat') || closedBy(w, other, 'desync'), JSON.stringify(w.closed));
  }));
  test(`${nome} trapaceiro: número de jogada pulado = anulada`, until(async () => {
    const w = await started({ tap: (d, m) => { if (d === dir && m.t === 'mp') m.i += 1; return [m]; } });
    const ms = w[me].legal(); if (!ms.length) return 'skip';
    w[me].play(ms[0].slot, ms[0].pile); await w.pump(400);
    assert(closedBy(w, other, 'desync'), JSON.stringify(w.closed));
  }));
  test(`${nome} trapaceiro: hash de estado errado = divergência`, until(async () => {
    const w = await started({ tap: (d, m) => { if (d === dir && m.t === 'mp') m.h = (m.h + 1) >>> 0; return [m]; } });
    const ms = w[me].legal(); if (!ms.length) return 'skip';
    w[me].play(ms[0].slot, ms[0].pile); await w.pump(400);
    assert(closedBy(w, other, 'desync'), JSON.stringify(w.closed));
  }));
  test(`${nome} trapaceiro: confirmar jogada que não existe = anulada`, async () => {
    const w = await started(); w[me]._send({ t: 'ak', r: 1, b: 3 }); await w.pump(400);
    assert(closedBy(w, other, 'cheat'), JSON.stringify(w.closed));
  });
  test(`${nome} trapaceiro: nunca confirma = tempo esgotado em 3 s`, until(async () => {
    const w = await started({ tap: (d, m) => (d === dir && m.t === 'ak') ? [] : [m] });
    const ms = w[other].legal(); if (!ms.length) return 'skip';
    w[other].play(ms[0].slot, ms[0].pile);
    for (let i = 0; i < 60; i++) await w.pump(100);
    assert(closedBy(w, other, 'timeout'), JSON.stringify(w.closed));
  }));
  test(`${nome} trapaceiro: não revela o embaralhamento = tempo esgotado em 20 s`, async () => {
    const w = wire({ tap: (d, m) => (d === dir && m.t === 'sr') ? [] : [m] }); w.host.start();
    for (let i = 0; i < 25; i++) await w.pump(1000);
    assert(closedBy(w, other, 'timeout'), JSON.stringify(w.closed));
  });
  test(`${nome} trapaceiro: revelação que não bate com o compromisso = anulada`, async () => {
    const w = wire({ tap: (d, m) => { if (d === dir && m.t === 'sr') m.v = C.b64u(C.randomBytes(32)); return [m]; } });
    w.host.start(); for (let i = 0; i < 40; i++) await w.pump(10);
    assert(closedBy(w, other, 'cheat'), JSON.stringify(w.closed));
  });
  test(`${nome} trapaceiro: joga antes da largada = anulada`, until(async () => {
    const w = wire({ countdownMs: 3000 }); w.host.start();
    for (let i = 0; i < 60 && !(w.host.phase === 'countdown' && w.guest.phase === 'countdown'); i++) await w.pump(10);
    const P = w[me], ms = SE.legal(P.st.s, P.me); if (!ms.length) return 'skip';
    const c = P.st.s.hand[P.me][ms[0].slot], after = SN.apply(P.st, P.me, { k: 'p', c, p: ms[0].pile });
    P._send({ t: 'mp', r: 1, i: 1, b: 0, c, p: ms[0].pile, h: SN.hash(after) });
    await w.pump(10);
    assert(closedBy(w, other, 'desync') || closedBy(w, other, 'cheat'), JSON.stringify(w.closed));
  }));
  test(`${nome} trapaceiro: nunca vira quando travado = encerra por abandono em 10 s`, async () => {
    const w = await started();
    let stuck = null;
    for (let seed = 1; seed < 3000 && !stuck; seed++) {
      const d0 = SE.deal(seed); const d = [...d0.hand[0], ...d0.hand[1], ...d0.draw[0], ...d0.draw[1], d0.center[0][0], d0.center[1][0]];
      const st = SN.initial(d); if (st.stuck && !st.ready[0] && !st.ready[1]) stuck = st;
    }
    assert(stuck, 'achei um início travado');
    // coloca os dois lados no mesmo estado travado (só para o teste)
    for (const P of [w.host, w.guest]) { P.init = stuck; P.L = [[], []]; P.sentAt = []; P.acked = 0; P._recompute(); }
    assert(w[other].ready(), 'o honesto vira');
    for (let i = 0; i < 18; i++) await w.pump(1000);
    assert(closedBy(w, other, 'stall'), JSON.stringify(w.closed));
  });
}
test('disputa pela mesma pilha: a moeda decide quem fica e a outra volta (não há anular-e-jogar-de-novo)', () => {
  for (let seed = 1; seed < 3000; seed++) {
    const d0 = SE.deal(seed); const d = [...d0.hand[0], ...d0.hand[1], ...d0.draw[0], ...d0.draw[1], d0.center[0][0], d0.center[1][0]];
    const st = SN.initial(d); if (st.stuck) continue;
    const a = SE.legal(st.s, 0), b = SE.legal(st.s, 1);
    for (const x of a) for (const y of b) {
      if (x.pile !== y.pile) continue;
      const ca = st.s.hand[0][x.slot], cb = st.s.hand[1][y.slot];
      const A = { k: 'p', c: ca, p: x.pile, b: 0 }, B = { k: 'p', c: cb, p: y.pile, b: 0 };
      const ab = SN.apply(SN.apply(st, 0, A), 1, B), ba = SN.apply(SN.apply(st, 1, B), 0, A);
      if (ab || ba) continue;                                   // não é disputa de verdade
      const seen = new Set();
      for (let t = 0; t < 64; t++) {
        const r = SN.merge(st, [[A], [B]], 1, 1, (t * 2654435761) >>> 0);
        assert(r.dropped[0].size + r.dropped[1].size === 1, 'exatamente uma fica');
        seen.add(r.dropped[0].size ? 'convidado' : 'anfitrião');
      }
      assert(seen.size === 2, 'a moeda dá a pilha às vezes para um, às vezes para o outro');
      return;
    }
  }
  throw new Error('nenhuma disputa encontrada');
});
test('moeda: equilibrada e sem padrão por rodada (regressão do FNV)', () => {
  let ones = 0, n = 0;
  for (let s = 0; s < 200; s++) { const seed = (s * 2654435761) >>> 0; for (let i = 0; i < 20; i++) { ones += SN.coin(seed, i, i); n++; } }
  assert(ones / n > 0.45 && ones / n < 0.55, 'moeda viciada: ' + (ones / n));
  const seed = 987654321; const row = Array.from({ length: 32 }, (_, i) => SN.coin(seed, i, i)).join('');
  assert(/0/.test(row) && /1/.test(row), 'a moeda muda ao longo da partida');
});
test('prazo da revanche: os dois pediram e a rodada não começa = tempo esgotado', async () => {
  const w = await playMatch(5, { tap: (d, m) => (d === 'h>g' && m.t === 'sc' && m.r === 2) ? [] : [m] });
  w.guest.again(); w.host.again();
  for (let i = 0; i < 25; i++) await w.pump(1000);
  assert(closedBy(w, 'guest', 'timeout'), JSON.stringify(w.closed));
});
test('anfitrião não aceita "go", compromisso duplicado nem revanche fora de hora', async () => {
  const w = await started(); w.host.receive(REG.check({ t: 'go', r: 1 })); assert(closedBy(w, 'host', 'protocol'));
  const w2 = await started(); w2.host.receive(REG.check({ t: 'sc', r: 1, c: C.b64u(C.randomBytes(32)) })); assert(closedBy(w2, 'host', 'protocol'));
  const w3 = await started(); w3.host.receive(REG.check({ t: 'again', r: 2 })); assert(closedBy(w3, 'host', 'protocol'));
});
test('convidado copia o compromisso do anfitrião: pego', async () => {
  let hc = null;
  const w = wire({ tap: (d, m) => {
    if (d === 'h>g' && m.t === 'sc') hc = m.c;
    if (d === 'g>h' && m.t === 'sc') m.c = hc;
    if (d === 'h>g' && m.t === 'sr') w._hr = m.v;
    if (d === 'g>h' && m.t === 'sr') return [];
    return [m];
  } });
  w.host.start(); for (let i = 0; i < 30; i++) await w.pump(10);
  if (w._hr) { w.host.receive(REG.check({ t: 'sr', r: 1, v: w._hr })); await w.pump(10); }
  assert(closedBy(w, 'host', 'cheat'), JSON.stringify(w.closed));
});
test('furar a fila ficou impossível: quem viu a jogada do outro joga depois dela', until(async () => {
  const w = await started({ lat: () => 40 });
  const gm = w.guest.legal(); if (!gm.length) return 'skip';
  const pileCanon = SN.toCanonPile(1, gm[0].pile), gc = w.guest.st.s.hand[1][gm[0].slot];
  w.guest.play(gm[0].slot, gm[0].pile); await w.pump(45);
  assert(w.host.L[1].length === 1, 'anfitrião recebeu');
  // o anfitrião tenta jogar na mesma pilha logo depois de ver a jogada: a dele vem depois na ordem
  for (const m of SE.legal(w.host.st.s, 0).filter(m => m.pile === pileCanon)) w.host.play(m.slot, m.pile);
  for (let i = 0; i < 10; i++) await w.pump(50);
  assert(!w.closed.length, JSON.stringify(w.closed));
  assert(w.guest.st.s.center[pileCanon].includes(gc) && w.host.st.s.center[pileCanon].includes(gc), 'a carta do convidado ficou');
  assert(SN.hash(w.host.st) === SN.hash(w.guest.st));
}));
test('esquemas: campos fora de faixa são recusados antes do jogo', () => {
  for (const bad of [{ t: 'mp', r: 1, i: 0, b: 0, c: 0, p: 0, h: 0 }, { t: 'mp', r: 1, i: 1, b: 0, c: 52, p: 0, h: 0 }, { t: 'mp', r: 1, i: 1, b: 0, c: 0, p: 2, h: 0 }, { t: 'mp', r: 1, i: 1, b: -1, c: 0, p: 0, h: 0 },
    { t: 'mr', r: 1, i: 1, b: 0, h: 0, x: 1 }, { t: 'ak', r: 0, b: 0 }, { t: 'sc', r: 1, c: 'abc' }, { t: 'again', r: 1 }, { t: 'rp', s: 0, p: 0 }])
    throws(() => REG.check(bad), 'protocol', JSON.stringify(bad));
});
test('depois de morto, nada mais é processado', async () => {
  const w = await started(); w.guest._kill('user');
  const before = w.guest.st.n; w.guest.receive({ t: 'mp', r: 1, i: 1, b: 0, c: 0, p: 0, h: 0 });
  assert(w.guest.st.n === before && w.guest.play(0, 0) === false);
});

if (require.main === module) run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

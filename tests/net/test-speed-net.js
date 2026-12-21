/* Testes do Speed em rede. Uso: node tests/net/test-speed-net.js [filtro] [partidas] */
'use strict';
const H = require('./harness.js');
const { SE, C, SN, Clock, flush, test, run, assert, throws } = H;
const { NetError } = C;
const REG = C.registry(SN.GAME.schemas);
const N = +(process.argv[3] || 300);

/** Liga Host e Guest por um "cano" que faz o que a sessão faria: JSON ida e volta + validação de esquema.
    `tap(dir, msg)` pode trocar ou suprimir mensagens (devolve lista). */
function wire(o = {}) {
  const clock = Clock();
  const q = [];             // fila global de entrega (ordem por direção preservada)
  const closed = [];
  const mkPeer = (dir, get) => ({
    send(obj) {
      REG.check(JSON.parse(JSON.stringify(obj)));      // o lado que manda também valida
      const list = o.tap ? o.tap(dir, JSON.parse(JSON.stringify(obj))) : [obj];
      for (const m of list || []) q.push([dir, JSON.stringify(m), clock.now() + (o.lat ? o.lat() : 0)]);
      return Promise.resolve();
    },
    close(code) { closed.push([dir, code]); },
  });
  const t = { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, countdownMs: o.countdownMs === undefined ? 300 : o.countdownMs };
  const evH = [], evG = [];
  const host = new SN.Host(mkPeer('h>g'), Object.assign({ onEvent: e => evH.push(e) }, t));
  const guest = new SN.Guest(mkPeer('g>h'), Object.assign({ onEvent: e => evG.push(e) }, t));
  // entrega em ordem por direção, respeitando a latência de cada mensagem (sem ultrapassar a anterior)
  const lastAt = { 'h>g': 0, 'g>h': 0 };
  async function pump(ms) {
    clock.advance(ms);
    for (let guard = 0; guard < 200; guard++) {
      const i = q.findIndex(([d, , at]) => at <= clock.now());
      if (i < 0) break;
      const [dir, raw] = q.splice(i, 1)[0];
      let msg; try { msg = REG.check(JSON.parse(raw)); } catch (e) { (dir === 'h>g' ? guest : host)._kill('protocol', e); continue; }
      (dir === 'h>g' ? guest : host).receive(msg);
      await flush(1);
    }
    await flush(2);
  }
  // latência mantendo ordem: cada mensagem nunca chega antes da anterior na mesma direção
  if (o.lat) {
    const raw = o.lat; o.lat = null;
    const origPush = q.push.bind(q);
    q.push = (item) => { const [dir] = item; const at = Math.max(lastAt[dir], clock.now() + raw()); lastAt[dir] = at; item[2] = at; return origPush(item); };
  }
  return { clock, host, guest, evH, evG, closed, pump, q };
}

/** Joga uma partida com "humanos" aleatórios dos dois lados. Devolve o ambiente no fim. */
async function playMatch(seedish, o = {}) {
  let r = seedish * 2654435761 >>> 0;
  const rnd = () => { r ^= r << 13; r >>>= 0; r ^= r >> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
  const w = wire(Object.assign({ lat: () => 5 + rnd() * 120 }, o));
  w.host.start();
  for (let i = 0; i < 400 && w.host.phase !== 'play'; i++) await w.pump(20);
  assert(w.host.phase === 'play', 'anfitrião não começou: ' + w.host.phase);
  for (let i = 0; i < 20000 && !(w.host.phase === 'over' && w.guest.phase === 'over') && !w.closed.length; i++) {
    // anfitrião
    if (rnd() < 0.35) {
      const ms = w.host.legal();
      if (ms.length) { const m = ms[Math.floor(rnd() * ms.length)]; w.host.play(m.slot, m.pile); }
      else w.host.ready();
    }
    // convidado (às vezes tenta jogadas inválidas de propósito)
    if (w.guest.phase === 'play' && rnd() < 0.35) {
      const ms = w.guest.legal();
      if (ms.length && rnd() < 0.9) { const m = ms[Math.floor(rnd() * ms.length)]; w.guest.play(m.slot, m.pile); }
      else if (!ms.length) w.guest.ready();
      else w.guest.play(Math.floor(rnd() * 5), Math.floor(rnd() * 2));
    }
    w.guest.tick();
    await w.pump(10 + rnd() * 60);
  }
  // esvazia o que ainda está no cano
  for (let i = 0; i < 50 && w.q.length; i++) await w.pump(200);
  return w;
}

test('regras: settle resolve início travado e fim por travamento', () => {
  let found = 0;
  for (let seed = 1; seed < 400; seed++) {
    const deck = SE.deal(seed); const d = [...deck.hand[0], ...deck.hand[1], ...deck.draw[0], ...deck.draw[1], deck.center[0][0], deck.center[1][0]];
    const st = SN.initial(d); assert(SE.isDeck(d));
    if (st.stuck) found++;
    assert(!st.stuck || !(st.ready[0] && st.ready[1]), 'estável');
  }
  assert(found > 0, 'algum início travado testado');
});
test('regras: ready só quando travado e com monte', () => {
  const st = SN.initial(Array.from({ length: 52 }, (_, i) => i));
  if (!st.stuck) assert(SN.apply(st, { k: 'r', w: 0 }) === null);
  assert(SN.apply(st, { k: 'x', w: 0 }) === null);
});
test('baralho: compromisso/revelação gera permutação válida e igual nos dois lados', async () => {
  const counts = Array.from({ length: 52 }, () => new Array(52).fill(0));
  for (let i = 0; i < 400; i++) {
    const a = C.randomBytes(32), b = C.randomBytes(32);
    const d1 = await SN.deckFrom(a, b, 1), d2 = await SN.deckFrom(a, b, 1);
    assert(SE.isDeck(d1) && d1.join() === d2.join());
    d1.forEach((c, pos) => counts[c][pos]++);
  }
  // sanidade de uniformidade: nenhuma carta presa numa posição
  const max = Math.max(...counts.flat()); assert(max < 40, 'distribuição suspeita ' + max);
  const a = C.randomBytes(32), b = C.randomBytes(32);
  assert((await SN.deckFrom(a, b, 1)).join() !== (await SN.deckFrom(a, b, 2)).join(), 'rodadas diferentes, baralhos diferentes');
});
test('isDeck recusa baralhos ruins e deal recusa', () => {
  for (const bad of [[], null, Array(52).fill(0), [...Array(51).keys(), 51.5], [...Array(51).keys(), 52], [...Array(53).keys()], [...Array(51).keys(), '51']]) assert(!SE.isDeck(bad));
  throws(() => SE.deal(0, [1, 2, 3]));
});
test('visão espelhada do convidado', () => {
  const st = SN.initial(Array.from({ length: 52 }, (_, i) => i));
  const v = SN.view(st, 1); assert(v.s.hand[0].join() === st.s.hand[1].join() && v.s.center[0].join() === st.s.center[1].join());
  assert(SN.toCanonPile(1, 0) === 1 && SN.toCanonPile(0, 0) === 0);
});

test(`partidas completas sem divergência (${N}, latência 5 a 125 ms)`, async () => {
  let overs = 0, rejects = 0, plays = 0;
  for (let i = 1; i <= N; i++) {
    const w = await playMatch(i);
    assert(!w.closed.length, `partida ${i} fechou: ${JSON.stringify(w.closed)}`);
    assert(w.host.phase === 'over' && w.guest.phase === 'over', `partida ${i} não terminou: ${w.host.phase}/${w.guest.phase}`);
    assert(SN.hash(w.host.st) === SN.hash(w.guest.st), `partida ${i} divergiu`);
    assert(w.guest.pending.length === 0, 'pedidos pendentes no fim');
    overs++; rejects += w.evG.filter(e => e.type === 'rejected').length; plays += w.host.st.n;
  }
  console.log(`     ${overs} partidas, ${plays} eventos, ${rejects} corridas perdidas pelo convidado`);
  assert(rejects > 0, 'o teste deveria provocar corridas na mesma pilha');
});
test('revanche: duas rodadas seguidas', async () => {
  const w = await playMatch(77);
  assert(w.host.phase === 'over');
  w.host.again(); await w.pump(50); assert(w.host.phase === 'over', 'só um pediu');
  w.guest.again();
  for (let i = 0; i < 100 && w.host.phase !== 'play'; i++) await w.pump(20);
  assert(w.host.phase === 'play' && w.host.round === 2 && w.guest.round === 2, w.host.phase + w.host.round + w.guest.round);
  assert(!w.closed.length);
});

/* ---------- trapaças do anfitrião (o convidado precisa pegar) ---------- */
async function started(o = {}) {
  const w = wire(Object.assign({ countdownMs: 0 }, o)); w.host.start();
  for (let i = 0; i < 100 && !(w.host.phase === 'play' && w.guest.phase === 'play'); i++) await w.pump(10);
  assert(w.host.phase === 'play' && w.guest.phase === 'play', 'não começou ' + w.host.phase + w.guest.phase);
  return w;
}
/** Repete o corpo com distribuições novas até achar uma em que o caso testado acontece. */
const until = fn => async () => { for (let i = 0; i < 40; i++) if (await fn() !== 'skip') return; throw new Error('nenhuma distribuição serviu'); };
const guestClosed = (w, code) => w.closed.some(([d, c]) => d === 'g>h' && (!code || c === code));
test('anfitrião manda jogada ilegal: anulada', until(async () => {
  let evil = false;
  const w = await started({ tap: (d, m) => { if (evil && d === 'h>g' && m.t === 'ep') { m.p = 1 - m.p; m.h = SN.hash(w.host.st); } return [m]; } });
  // procura uma jogada do anfitrião que só vale numa pilha
  evil = true;
  const ms = w.host.legal(); const only = ms.find(m => !ms.some(x => x.slot === m.slot && x.pile !== m.pile));
  if (!only) return 'skip';
  w.host.play(only.slot, only.pile); await w.pump(20);
  assert(guestClosed(w, 'cheat'), JSON.stringify(w.closed));
}));
test('anfitrião joga em nome do convidado: anulada', until(async () => {
  const w = await started();
  const ms = SE.legal(w.host.st.s, 1); if (!ms.length) return 'skip';
  // forja um evento w=1 sem pedido
  const nx = SN.apply(w.host.st, { k: 'p', w: 1, s: ms[0].slot, p: ms[0].pile });
  w.host.st = nx; w.host._send({ t: 'ep', n: nx.n, w: 1, s: ms[0].slot, p: ms[0].pile, h: SN.hash(nx) });
  await w.pump(20);
  assert(guestClosed(w, 'cheat'), JSON.stringify(w.closed));
}));
test('anfitrião recusa jogada legal: anulada', until(async () => {
  const w = await started({ tap: (d, m) => d === 'h>g' && m.t === 'ep' && m.w === 1 ? [{ t: 'rj', n: m.n - 1 }] : [m] });
  const ms = w.guest.legal(); if (!ms.length) return 'skip';
  w.guest.play(ms[0].slot, ms[0].pile); await w.pump(20);
  assert(guestClosed(w, 'cheat'), JSON.stringify(w.closed));
}));
test('anfitrião manda hash errado: divergência', until(async () => {
  const w = await started({ tap: (d, m) => { if (d === 'h>g' && m.t === 'ep') m.h = (m.h + 1) >>> 0; return [m]; } });
  const ms = w.host.legal(); if (!ms.length) return 'skip';
  w.host.play(ms[0].slot, ms[0].pile); await w.pump(20);
  assert(guestClosed(w, 'desync'), JSON.stringify(w.closed));
}));
for (const delta of [1, -1]) test('anfitrião ' + (delta > 0 ? 'pula' : 'repete') + ' número de evento', until(async () => {
  const w = await started({ tap: (d, m) => { if (d === 'h>g' && m.t === 'ep') m.n += delta; return [m]; } });
  const ms = w.host.legal(); if (!ms.length) return 'skip';
  w.host.play(ms[0].slot, ms[0].pile); await w.pump(20);
  assert(guestClosed(w), 'delta ' + delta);
}));
test('anfitrião segura o pedido do convidado: tempo esgotado', until(async () => {
  const w = await started({ tap: (d, m) => d === 'g>h' && m.t === 'rp' ? [] : [m] });
  const ms = w.guest.legal(); if (!ms.length) return 'skip';
  w.guest.play(ms[0].slot, ms[0].pile);
  for (let i = 0; i < 70; i++) { w.guest.tick(); await w.pump(100); }
  assert(guestClosed(w, 'timeout'), JSON.stringify(w.closed));
}));
test('revelação que não bate com o compromisso', async () => {
  const w = wire({ countdownMs: 0, tap: (d, m) => { if (d === 'h>g' && m.t === 'sr') m.v = C.b64u(C.randomBytes(32)); return [m]; } });
  w.host.start(); for (let i = 0; i < 40; i++) await w.pump(10);
  assert(guestClosed(w, 'cheat'), JSON.stringify(w.closed));
});
test('convidado copia o compromisso do anfitrião: pego', async () => {
  let hc = null;
  const w = wire({ countdownMs: 0, tap: (d, m) => {
    if (d === 'h>g' && m.t === 'sc') hc = m.c;
    if (d === 'g>h' && m.t === 'sc') m.c = hc;
    if (d === 'h>g' && m.t === 'sr') w._hr = m.v;
    if (d === 'g>h' && m.t === 'sr') return [];                 // segura até ver a do anfitrião
    return [m];
  } });
  w.host.start(); for (let i = 0; i < 30; i++) await w.pump(10);
  if (w._hr) { w.host.receive(REG.check({ t: 'sr', r: 1, v: w._hr })); await w.pump(10); }
  assert(w.closed.some(([d, c]) => d === 'h>g' && c === 'cheat'), JSON.stringify(w.closed));
});

/* ---------- abusos do convidado (o anfitrião precisa aguentar) ---------- */
const hostClosed = (w, code) => w.closed.some(([d, c]) => d === 'h>g' && (!code || c === code));
test('convidado manda mensagens do anfitrião: fecha', async () => {
  for (const m of [{ t: 'ep', n: 1, w: 1, s: 0, p: 0, h: 0 }, { t: 'go', r: 1 }, { t: 'rj', n: 0 }, { t: 'er', n: 1, w: 0, h: 1 }]) {
    const w = await started(); w.host.receive(REG.check(m)); await w.pump(5);
    assert(hostClosed(w, 'protocol'), m.t);
  }
});
test('convidado pede jogada ilegal: recusa sem quebrar', async () => {
  const w = await started();
  for (let s = 0; s < 5; s++) for (let p = 0; p < 2; p++) w.host.receive({ t: 'rp', s, p });
  await w.pump(5);
  assert(!hostClosed(w), JSON.stringify(w.closed));
});
test('convidado manda compromisso duas vezes ou revanche fora de hora: fecha', async () => {
  const w = await started(); w.host.receive(REG.check({ t: 'sc', r: 1, c: C.b64u(C.randomBytes(32)) })); await w.pump(5);
  assert(hostClosed(w, 'protocol'));
  const w2 = await started(); w2.host.receive(REG.check({ t: 'again', r: 2 })); await w2.pump(5);
  assert(hostClosed(w2, 'protocol'));
});
test('convidado enche a fila antes do início: fecha', async () => {
  const w = wire({ countdownMs: 5000 }); w.host.start();
  for (let i = 0; i < 40 && w.host.phase !== 'countdown'; i++) await w.pump(10);
  assert(w.host.phase === 'countdown');
  for (let i = 0; i < 9; i++) w.host.receive({ t: 'rp', s: 0, p: 0 });
  assert(hostClosed(w, 'protocol'));
});
test('esquemas: campos fora de faixa são recusados antes do jogo', () => {
  for (const bad of [{ t: 'rp', s: 5, p: 0 }, { t: 'rp', s: 0, p: 2 }, { t: 'rp', s: -1, p: 0 }, { t: 'rp', s: 0, p: 0, x: 1 }, { t: 'ep', n: 0, w: 0, s: 0, p: 0, h: 0 }, { t: 'ep', n: 1, w: 2, s: 0, p: 0, h: 0 }, { t: 'sc', r: 1, c: 'abc' }, { t: 'again', r: 1 }, { t: 'rj', n: -1 }])
    throws(() => REG.check(bad), 'protocol', JSON.stringify(bad));
});
test('depois de morto, nada mais é processado', async () => {
  const w = await started(); w.guest._kill('user');
  const before = w.guest.st.n; w.guest.receive({ t: 'ep', n: before + 1, w: 0, s: 0, p: 0, h: 0 });
  assert(w.guest.st.n === before && w.guest.play(0, 0) === false);
});

if (require.main === module) run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

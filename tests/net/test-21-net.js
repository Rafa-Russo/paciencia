/* 21 a dois: protocolo. Uso: node tests/net/test-21-net.js [filtro] [partidas] */
'use strict';
const H = require('./harness.js');
const { B21: B, N21, C, Clock, flush, test, run, assert } = H;
const { GetRecommendedPlayerAction: best } = require('blackjack-strategy');
const L = N21.LIMITS, REG = C.registry(N21.GAME.schemas), N = +(process.argv[3] || 25);

/** Os dois ligados por um cano com latência, sem ultrapassagem na mesma direção. tap(dir, msg, w) troca, soma ou some com mensagens. */
function wire(o = {}) {
  const clock = Clock(), q = [], closed = [], log = [], lastAt = {};
  const w = { clock, q, closed, log };
  const peer = dir => ({
    send(obj) {
      const m = JSON.parse(JSON.stringify(obj)); REG.check(m); log.push([dir, m]);
      for (const x of (o.tap ? o.tap(dir, m, w) : [m]) || []) { const at = Math.max(lastAt[dir] || 0, clock.now() + (o.lat ? o.lat() : 0)); lastAt[dir] = at; q.push([dir, JSON.stringify(x), at]); }
      return Promise.resolve();
    },
    close(code) { closed.push([dir, code]); },
  });
  const ev = { h: [], g: [] };
  w.ev = ev;
  w.host = new N21.Host(peer('h>g'), { now: clock.now, onEvent: e => { ev.h.push(e.type); } });
  w.guest = new N21.Guest(peer('g>h'), { now: clock.now, onEvent: e => { ev.g.push(e.type); } });
  w.pump = async ms => {
    clock.advance(ms);
    for (let guard = 0; guard < 300; guard++) {
      let i = -1, b = Infinity; q.forEach(([, , at], k) => { if (at <= clock.now() && at < b) { b = at; i = k; } });
      if (i < 0) break;
      const [dir, raw] = q.splice(i, 1)[0], to = dir === 'h>g' ? w.guest : w.host;
      let m; try { m = REG.check(JSON.parse(raw)); } catch (e) { to._kill('protocol', e); continue; }
      to.receive(m); await to.q(() => {});
    }
    w.host.tick(); w.guest.tick(); await w.host.q(() => {}); await w.guest.q(() => {});
  };
  w.until = async (f, ms = 60000, step = 20) => { for (let t = 0; t < ms && !f(); t += step) await w.pump(step); return f(); };
  w.begin = async () => { w.host.start(); w.guest.start(); assert(await w.until(() => w.host.phase === 'bet' && w.guest.phase === 'bet' && !q.length), 'não abriu: ' + w.host.phase + w.guest.phase + JSON.stringify(closed)); };
  w.deal = async (a = 100, b = 50) => { await w.begin(); w.host.bet(a); w.guest.bet(b); await w.until(() => w.host.phase !== 'bet' && w.host.phase !== 'deal' && w.guest.phase !== 'bet' && w.guest.phase !== 'deal'); };
  return w;
}
const table = p => JSON.stringify(p.seats.map(s => [s.bank, s.shoe, s.dealer, s.hands, s.phase]));
const closedBy = (w, side, code) => w.closed.some(([d, c]) => d === (side === 'host' ? 'h>g' : 'g>h') && c === code);
const why = w => JSON.stringify(w.closed) + w.host.phase + '/' + w.guest.phase;
function rng(a) { return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Um passo de jogador: aposta ou joga (pela dica ou ao acaso). */
function step(p, rnd) {
  if (p.phase === 'bet' && !p.bets[p.me]) p.bet(B.clampBet(p.mine, 10 + Math.floor(rnd() * 300)) || 10);
  else if (p.can().stand) { const c = Object.entries(p.can()).filter(x => x[1]); p.act(rnd() < .7 ? B.advice(p.mine, best) : c[Math.floor(rnd() * c.length)][0]); }
}
/** Tenta até sair uma mão em que o convidado ainda pode jogar (sem blackjack de ninguém). */
async function dealt(o) { for (let k = 0; k < 40; k++) { const w = wire(o); await w.deal(); if (w.host.phase === 'play' && w.guest.can().hit && w.host.can().hit) return w; } throw new Error('sem mão jogável'); }

test(`${N} partidas inteiras com rede lenta e variável: as duas mesas sempre iguais`, async () => {
  let hands = 0, wins = [0, 0, 0], broke = 0;
  for (let k = 0; k < N; k++) {
    const rnd = rng(k * 77 + 5), w = wire({ lat: () => 5 + rnd() * 400 });
    await w.begin();
    for (let i = 0; i < 20000 && !(w.host.phase === 'over' && w.guest.phase === 'over') && !w.closed.length; i++) {
      if (rnd() < .2) step(w.host, rnd); if (rnd() < .2) step(w.guest, rnd);
      const r = w.host.round, before = w.host.phase;
      await w.pump(20 + rnd() * 120);
      if (w.host.phase === 'done' && w.guest.phase === 'done' && w.host.round === w.guest.round && before !== 'done') assert(table(w.host) === table(w.guest), 'mesas diferentes na mão ' + r);
    }
    assert(!w.closed.length && w.host.phase === 'over', why(w)); assert(table(w.host) === table(w.guest));
    assert(w.host.lead() === -w.guest.lead(), 'vencedor diferente');
    assert(w.host.hand === L.HANDS || w.host.seats.some(s => s.bank < B.MIN), 'acabou cedo'); hands += w.host.hand; if (w.host.hand < L.HANDS) broke++;
    wins[w.host.lead() + 1]++;
  }
  console.log(`     ${hands} mãos; vitórias ${wins[2]} × ${wins[0]}, empates ${wins[1]}, ${broke} terminaram por falta de fichas`);
});
test('revanche: zera as fichas e começa quando os dois pedem', async () => {
  const w = wire({ lat: () => 40 }), rnd = rng(9); await w.begin();
  await w.until(() => { step(w.host, rnd); step(w.guest, rnd); return w.host.phase === 'over' && w.guest.phase === 'over'; }, 3e6, 100);
  assert(w.host.phase === 'over' && w.guest.phase === 'over', why(w)); assert(w.host.again() && !w.host.again()); await w.pump(200); await w.pump(200); assert(w.ev.g.includes('again-asked') && w.host.phase === 'over', why(w) + w.ev.g.slice(-3));
  w.guest.again(); assert(await w.until(() => w.host.phase === 'bet' && w.guest.phase === 'bet'), why(w));
  assert(w.host.hand === 1 && w.guest.hand === 1 && w.host.seats.every(s => s.bank === L.START) && w.host.round > 1);
});
test('cartas: ninguém tem como saber a carta antes de a jogada ser mandada', async () => {
  const w = await dealt();
  // tudo que o convidado conhece do anfitrião para a fila dele é um elo que não leva ao próximo (o hash só anda para trás)
  const k = w.guest.used[1], next = w.host.my[1].link(k), known = w.guest.last[1];
  assert(!C.equalBytes(next, known)); assert(C.equalBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', next)), known));
  const sent = JSON.stringify(w.log); for (const lane of [0, 1, 2]) for (let j = w.host.used[lane]; j < w.host.used[lane] + 3; j++) for (const p of [w.host, w.guest]) assert(!sent.includes(C.b64u(p.my[lane].link(j))), 'elo futuro já foi mandado');
  assert(w.host.seats.every(s => s.dealer.length === 1), 'a 2ª carta da banca ainda não existe');
});
test('cartas: distribuição uniforme e sem reposição', async () => {
  const cnt = new Array(13).fill(0); let n = 0;
  for (let k = 0; k < 120; k++) { const w = wire(); await w.deal(10, 10); for (const c of [...w.host.seats[0].shoe.slice(0, 2), ...w.host.seats[1].shoe]) { cnt[c % 13]++; n++; } for (const p of w.host.piles) assert(p.length >= 312 - 48); }
  const e = n / 13, chi = cnt.reduce((a, c) => a + (c - e) ** 2 / e, 0); assert(chi < 45, 'qui-quadrado ' + chi.toFixed(1));
});
test('tempo: sem aposta repete a última; sem jogada, para; duas mãos parado encerra e avisa', async () => {
  const w = wire({ lat: () => 30 }); await w.begin(); w.host.bet(200); w.host.touched = true;
  await w.until(() => w.guest.bets[1], 20000); assert(w.guest.bets[1] === 50, 'aposta automática'); assert(Math.abs(w.clock.now() - w.guest.since) < 1000 || w.guest.phase !== 'bet');
  const rnd = rng(3);
  await w.until(() => { step(w.host, rnd); return w.closed.length; }, 120000, 100); await w.pump(200); await w.pump(200);
  assert(closedBy(w, 'guest', 'idle') && closedBy(w, 'host', 'away'), why(w)); assert(w.guest.hand === 2);
});
test('tempo: quem joga normalmente nunca é dado como parado', async () => {
  const w = wire({ lat: () => 300 }), rnd = rng(4); await w.begin(); let last = 0;
  await w.until(() => { if (w.clock.now() - last > 13500) { step(w.host, rnd); step(w.guest, rnd); last = w.clock.now(); } return w.closed.length || w.host.phase === 'over'; }, 5e6, 200);
  assert(!w.closed.length, why(w));
});
test('tempo: app que ignora o próprio prazo não segura a mesa', async () => {
  const w = await dealt(); w.guest.tick = () => {}; w.host.act('stand');
  await w.until(() => w.closed.length, 60000, 200); assert(closedBy(w, 'host', 'stall'), why(w));
  const x = wire(); await x.begin(); x.guest.tick = () => {}; x.host.bet(10); await x.until(() => x.closed.length, 60000, 200); assert(closedBy(x, 'host', 'stall'), why(x));
});
test('tempo: não responder ao pedido de carta encerra', async () => {
  const w = await dealt({ tap: (d, m) => (d === 'h>g' && m.t === 'bv' ? [] : [m]) }); w.guest.act('hit');
  assert(!w.guest.act('hit') && !w.guest.act('stand'), 'uma jogada por vez');
  await w.until(() => w.closed.length, 60000, 200); assert(w.closed.length, why(w));
});

/* ---------- trapaças: o anfitrião honesto tem que encerrar ---------- */
const forge = async (name, code, f) => test('trapaça: ' + name, async () => { const w = await dealt(); await f(w); await w.until(() => w.closed.length, 3000); assert(closedBy(w, 'host', code), why(w)); });
const say = (w, m) => w.q.push(['g>h', JSON.stringify(Object.assign({ r: w.guest.round }, m)), w.clock.now()]);
const junk = () => C.b64u(C.randomBytes(32));
forge('elo inventado para escolher a carta', 'cheat', w => say(w, { t: 'ba', i: 1, a: 0, v: junk() }));
forge('elo antigo repetido', 'cheat', w => say(w, { t: 'ba', i: 1, a: 0, v: C.b64u(w.guest.my[1].link(w.guest.used[1] - 1)) }));
forge('elo adiantado (pular uma carta ruim)', 'cheat', w => say(w, { t: 'ba', i: 1, a: 0, v: C.b64u(w.guest.my[1].link(w.guest.used[1] + 1)) }));
forge('jogada fora de sequência', 'protocol', w => say(w, { t: 'bs', i: 2 }));
forge('jogar depois de parar', 'cheat', w => { say(w, { t: 'bs', i: 1 }); say(w, { t: 'ba', i: 2, a: 0, v: C.b64u(w.guest.my[1].at(w.guest.used[1], 1)) }); });
forge('abrir a banca antes de o outro terminar', 'protocol', w => say(w, { t: 'bd', v: C.b64u(w.guest.my[2].at(1, 15)) }));
forge('trocar a aposta depois das cartas', 'protocol', w => say(w, { t: 'bb', b: 1000 }));
forge('responder pedido que não existe', 'protocol', w => say(w, { t: 'bv', i: 1, v: junk() }));
forge('mensagem de outra mão', 'protocol', w => say(w, { t: 'bs', i: 1, r: 9 }));
forge('distribuir de novo', 'protocol', w => say(w, { t: 'bh', a: junk(), b: junk(), d: junk() }));
forge('começar outra mão no meio', 'protocol', w => say(w, { t: 'bc', r: w.guest.round + 1, a: junk(), b: junk(), d: junk(), h: 1 }));
forge('revanche no meio', 'protocol', w => say(w, { t: 'bz' }));
test('trapaça: dividir cartas diferentes', async () => {
  for (let k = 0; k < 60; k++) { const w = await dealt(); if (w.guest.can().split) continue; say(w, { t: 'ba', i: 1, a: 2, v: C.b64u(w.guest.my[1].at(w.guest.used[1], 2)) }); await w.until(() => w.closed.length, 3000); assert(closedBy(w, 'host', 'cheat'), why(w)); return; }
});
test('trapaça: apostar mais do que tem, dobrar sem fichas', async () => {
  for (const [b, code] of [[1010, 'cheat'], [15, 'cheat'], [5, 'protocol'], [-10, 'protocol'], [1e12, 'protocol']]) { const w = wire(); await w.begin(); say(w, { t: 'bb', b }); await w.until(() => w.closed.length, 3000); assert(closedBy(w, 'host', code), b + why(w)); }
  for (let k = 0; k < 40; k++) { const w = wire(); await w.deal(10, 1000); if (!w.guest.can().hit) continue; assert(!w.guest.can().double); say(w, { t: 'ba', i: 1, a: 1, v: C.b64u(w.guest.my[1].at(w.guest.used[1], 1)) }); await w.until(() => w.closed.length, 3000); assert(closedBy(w, 'host', 'cheat'), why(w)); return; }
});
test('trapaça: copiar o compromisso do outro', async () => {
  const w = wire({ tap: (d, m, x) => { if (m.t !== 'bc') return [m]; if (d === 'h>g') { x.hc = m; return [m]; } return x.hc ? [Object.assign({}, x.hc)] : []; } });
  w.host.start(); await w.pump(10); w.guest.start(); await w.until(() => w.closed.length, 20000); assert(closedBy(w, 'host', 'cheat'), why(w));
});
test('mesa adulterada é percebida na mão seguinte', async () => {
  const w = await dealt(); w.host.act('stand'); w.guest.act('stand'); await w.until(() => w.guest.phase === 'done' && w.host.phase === 'done', 9000);
  w.guest.seats[1].bank += 500; await w.until(() => w.closed.length, 20000); assert(closedBy(w, 'host', 'desync'), why(w));
});
test('mensagens fora do formato não passam', () => {
  for (const m of [{ t: 'bb', r: 1, b: 5 }, { t: 'bb', r: 1, b: 10, x: 1 }, { t: 'ba', r: 1, i: 1, a: 3, v: junk() }, { t: 'ba', r: 1, i: 1, a: 0, v: 'abc' }, { t: 'bs', r: 0, i: 1 }, { t: 'zz', r: 1 }]) { let e = null; try { REG.check(m); } catch (x) { e = x; } assert(e, JSON.stringify(m)); }
});
/* ---------- regra da banca sem conferir antes ---------- */
test('blackjack da banca: perde só a aposta inicial, mesmo tendo dobrado ou dividido', () => {
  const mk = (cards, acts, dealer) => { const s = B.seat(1000); B.open(s, 100, cards, dealer[0]); for (const [a, c] of acts) assert(B.actWith(s, a, c), a); assert(s.phase === 'wait'); B.dealerCard([s], dealer[1]); B.pay(s); return s; };
  const A = 0, T = 9, n = v => v - 1;
  assert(mk([n(6), n(5)], [['double', [T]]], [T, A]).bank === 900, 'dobrou');
  assert(mk([n(8), n(8)], [['split', [T, T]], ['stand', []], ['stand', []]], [T, A]).bank === 900, 'dividiu');
  assert(mk([n(6), T], [['hit', [T]]], [T, A]).bank === 900, 'estourou');
  assert(mk([A, T], [], [T, A]).bank === 1000, 'empate de blackjack');
  assert(mk([A, T], [], [T, n(9)]).bank === 1150, 'blackjack paga');
});
run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

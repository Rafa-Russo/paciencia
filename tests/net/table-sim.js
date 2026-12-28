/* Mesa simulada em memória: relógio falso, mensagens com atraso e ganchos para trapacear. */
'use strict';
const fs = require('fs'), path = require('path'), W = p => path.join(__dirname, '../../www', p);
if (!globalThis.Ristretto) (0, eval)(fs.readFileSync(W('vendor/ristretto.js'), 'utf8') + ';globalThis.Ristretto=Ristretto;');
const { C, Clock } = require('./harness.js');
const TB = require(W('net/table.js')), TR = require(W('net/truco-net.js')), PK = require(W('net/poker-net.js')), R = require(W('robos.js'));
const real = setTimeout, nap = ms => new Promise(r => real(r, ms || 0));
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const check = C.registry(TB.SCHEMAS);

/** o: { game: 'truco'|'poker', n, guests, seed, lag: ms, friends: [..por aparelho], tapUp(quem, msg), tapDown(quem, msg), patch(tabela, quem) } */
function sim(o) {
  const clock = Clock(), Cls = (o.game === 'poker' ? PK : TR).Table, rnd = mulberry(o.seed || 1), big = [], all = [], ev = [], links = [];
  const b = C.b64u, T = { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout };
  const mk = (i, x) => { ev[i] = []; const t = new Cls({ ...x, ...T, rnd: mulberry((o.seed || 1) * 100 + i), friends: { keys: (o.friends && o.friends[i]) || [] }, onEvent: e => { ev[i].push(e); if (e.type === 'state') t.snap = { ...t.snap, [t.log.length]: JSON.stringify(t.g) + b(t.head) }; if (e.type === 'code' && o.autoOk !== false) clock.setTimeout(() => t.confirm(), 100); } }); all[i] = t; const kill = t._kill; t._kill = function (c, e) { if (!t.dead) t.why = (e && e.message) || c; kill.call(t, c, e); }; if (o.patch) o.patch(t, i); return t; };
  const host = mk(0, { host: true, n: o.n, name: 'P0' });
  const wire = (tap, who, to) => { let last = 0; return m => { const s = JSON.stringify(m); let list = [JSON.parse(s)]; if (tap) list = tap(who, list[0]) || []; for (const x of list) { if (JSON.stringify(x).length > 1024) { big.push(x.t + ' ' + JSON.stringify(x).length); continue; } last = Math.max(last, clock.now() + (o.lag ? Math.ceil(rnd() * o.lag) : 1)); clock.setTimeout(() => to(x), last - clock.now()); } return Promise.resolve(); }; };
  for (let i = 1; i <= o.guests; i++) {
    const L = links[i] = { up: true }; let g;
    const hostApi = { send: m => (L.up ? wireDown(m) : Promise.reject()), close: c => { L.closed = c; cut(i); } }, upApi = { send: m => (L.up ? wireUp(m) : Promise.reject()), close: () => cut(i) };
    const parse = f => m => { let v; try { v = check.check(m); } catch (e) { cut(i); return; } f(v); };
    const wireDown = wire(o.tapDown, i, parse(m => L.up && g.receive(m))), wireUp = wire(o.tapUp, i, parse(m => L.up && host.receive(m, i)));
    g = mk(i, { host: false, name: 'P' + i, up: upApi }); L.api = hostApi; host.join(i, hostApi, 'P' + i);
  }
  const cut = i => { if (!links[i].up) return; links[i].up = false; clock.setTimeout(() => { host.left(i); if (!all[i].dead) all[i]._kill('transport'); }, 5); };
  const idle = async () => { for (let k = 0; k < 3; k++) { await nap(); for (const t of all) await t.q(() => {}); } };
  /** Anda o relógio até `until()` ou `max` ms simulados. */
  const go = async (until, max = 60000, step = 50) => {
    const end = clock.now() + max; let k = 0;
    while (clock.now() < end) { await idle(); if (until && until()) return true; clock.advance(step); if (++k % 10 === 0) for (const t of all) t.tick(); }
    await idle(); return until ? !!until() : true;
  };
  /** Cada pessoa joga sozinha, com os robôs de simulação decidindo. */
  const play = (i, delay = 300) => {
    const t = all[i], loop = () => { if (t.dead) return; if (t.phase === 'play' && !t.blame && !t.sending && t.actors().includes(t.me) && t.handsKnown(t.me)) { const h = t.hand(t.me), m = o.game === 'poker' ? R.poker(t.g, t.me, h, { rnd, sims: 12 }) : R.truco(t.g, t.me, h.map((c, q) => (t.g.used[t.me][q] || t.g.iron ? null : c)), { rnd, sims: 6 }); if (m) t.move(m); } clock.setTimeout(loop, delay * (.5 + rnd())); };
    clock.setTimeout(loop, delay);
  };
  const live = () => all.filter(t => !t.dead);
  /** Mesmo jogo em todos os aparelhos, em cada ponto da história que todos já viram? */
  const same = () => { const l = live(); if (!l.length) return true; const n = Math.min(...l.map(t => t.log.length)); for (let k = 1; k <= n; k++) { const v = new Set(l.map(t => t.snap && t.snap[k])); if (v.size > 1) { console.log('  diferença na mensagem', k, [...v].map(x => String(x).slice(0, 700)).join('\n    ')); return false; } } return true; };
  return { big, clock, all, ev, links, host, go, idle, play, live, same, cut, rnd, dead: i => (ev[i].find(e => e.type === 'dead') || {}).code, start: () => host.start(['Bia', 'Léo', 'Duda', 'Rui', 'Ana']), done: () => live().every(t => t.g && t.over() && t.audited) };
}
module.exports = { sim, mulberry, C, TB, TR, PK, R, nap };

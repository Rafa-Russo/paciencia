/* Ferramentas dos testes de rede: relógio simulado, par de links em memória e mini executor de testes. */
'use strict';
const path = require('path');
const W = p => path.join(__dirname, '..', '..', 'www', p);
const SE = require(W('speed.js'));
globalThis.SpeedEngine = SE;
const C = require(W('net/core.js'));
const SEC = require(W('net/secure.js'));
const SES = require(W('net/session.js'));
const SN = require(W('net/speed-net.js'));
const B21 = require(W('21.js'));
const N21 = require(W('net/21-net.js'));

/** Relógio simulado com setTimeout/setInterval. */
function Clock() {
  let t = 1e6, id = 1; const timers = new Map();
  return {
    now: () => t,
    setTimeout: (f, ms) => { const k = id++; timers.set(k, { at: t + Math.max(0, ms | 0), f, every: 0 }); return k; },
    clearTimeout: k => timers.delete(k),
    setInterval: (f, ms) => { const k = id++; timers.set(k, { at: t + ms, f, every: ms }); return k; },
    clearInterval: k => timers.delete(k),
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let next = null;
        for (const [k, v] of timers) if (v.at <= end && (!next || v.at < next[1].at)) next = [k, v];
        if (!next) break;
        const [k, v] = next; t = Math.max(t, v.at);
        if (v.every) v.at += v.every; else timers.delete(k);
        v.f();
      }
      t = end;
    },
  };
}
/** Deixa as promessas (inclusive WebCrypto, que roda fora da thread) terminarem. */
async function flush(n = 4) { for (let i = 0; i < n; i++) { await new Promise(r => setImmediate(r)); await new Promise(r => setTimeout(r, 0)); } }

/** Par de links ligados. `tap(dir, frame)` pode alterar/derrubar/duplicar quadros (devolve lista de quadros a entregar). */
function linkPair(opts = {}) {
  const mk = name => ({ name, onmessage: null, onclose: null, closed: false, sent: [] });
  const a = mk('a'), b = mk('b');
  const deliver = (to, frames) => {
    for (const f of frames) Promise.resolve().then(() => { if (!to.closed && to.onmessage) to.onmessage(f); });
  };
  const wire = (from, to, dir) => {
    from.send = frame => {
      if (from.closed) throw new Error('link fechado');
      if (!(frame instanceof Uint8Array)) throw new Error('quadro não binário');
      from.sent.push(frame);
      const out = opts.tap ? opts.tap(dir, frame.slice()) : [frame.slice()];
      deliver(to, out || []);
    };
    from.close = () => {
      if (from.closed) return; from.closed = true;
      Promise.resolve().then(() => { if (!to.closed) { to.closed = true; if (to.onclose) to.onclose(); } });
    };
    from.inject = frame => deliver(from, [frame]);      // quadro chegando "de fora" neste link
  };
  wire(a, b, 'a>b'); wire(b, a, 'b>a');
  return [a, b];
}

/** Executor mínimo: test(nome, fn async). */
const tests = [];
function test(name, fn) { tests.push([name, fn]); }
async function run(filter) {
  let pass = 0, fail = 0;
  for (const [name, fn] of tests) {
    if (filter && !name.includes(filter)) continue;
    try { await fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join('\n     ')); }
  }
  console.log(`\n${pass} passaram, ${fail} falharam`);
  return fail;
}
function assert(c, msg) { if (!c) throw new Error(msg || 'falhou'); }
async function rejects(p, code, msg) {
  try { await p; } catch (e) { if (code && e.code !== code) throw new Error((msg || '') + ` esperava ${code}, veio ${e.code}: ${e.message}`); return e; }
  throw new Error((msg || '') + ' esperava erro');
}
function throws(fn, code, msg) {
  try { fn(); } catch (e) { if (code && e.code !== code) throw new Error((msg || '') + ` esperava ${code}, veio ${e.code}: ${e.message}`); return e; }
  throw new Error((msg || '') + ' esperava erro');
}

module.exports = { SE, B21, N21, C, SEC, SES, SN, Clock, flush, linkPair, test, run, assert, rejects, throws };

/* O Worker de verdade (worker/src) rodando no Node, com um Durable Object em memória. Devolve um fetch para os testes. */
'use strict';
const path = require('path'), esbuild = require('esbuild');
class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
function load() {
  globalThis.__DO = DurableObject;
  const r = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../worker/src/index.js')], bundle: true, write: false, format: 'cjs', external: ['cloudflare:workers'] });
  const m = { exports: {} }; new Function('module', 'exports', 'require', r.outputFiles[0].text)(m, m.exports, n => (n === 'cloudflare:workers' ? { DurableObject } : require(n))); return m.exports;
}
/** o.limit: liga o limite por IP. log recebe cada pedido, como quem opera o servidor veria. */
module.exports = function worker(o = {}) {
  const W = load(), space = Cls => { const all = new Map(); return { all, idFromName: n => n, get(n) {
    let e = all.get(n); if (!e) { const kv = new Map(); e = { kv, q: Promise.resolve() }; e.obj = new Cls({ storage: { get: async k => structuredClone(kv.get(k)), put: async (k, v) => { kv.set(k, structuredClone(v)); }, delete: async k => { for (const x of [].concat(k)) kv.delete(x); }, deleteAll: async () => kv.clear(), setAlarm: async t => { e.alarm = t; }, deleteAlarm: async () => { e.alarm = null; } } }, {}); all.set(n, e); }
    return new Proxy(e.obj, { get: (t, k) => (...a) => { const p = e.q.then(() => t[k](...a)); e.q = p.catch(() => {}); return p; } });
  } }; };
  let hits = 0; const lim = { limit: async () => ({ success: !o.limit || ++hits <= o.limit }) };
  const env = { ALLOWED_ORIGINS: 'https://localhost', SITE: 'https://site.test/', BOX: space(W.Box), ROOM: space(W.Room), MAIL: space(W.Mail), WRITE_LIMIT: lim, READ_LIMIT: lim }, log = [];
  const fetch = async (url, x = {}) => {
    if (o.down && o.down()) throw new TypeError('sem rede');
    log.push({ m: x.method, url: String(url), body: x.body ? Buffer.from(x.body) : null, auth: (x.headers || {}).Authorization });
    return W.default.fetch(new Request(url, { method: x.method || 'GET', body: x.body, headers: { Origin: 'https://localhost', ...x.headers } }), env);
  };
  return { fetch, env, log, url: 'https://caixa.local' };
};

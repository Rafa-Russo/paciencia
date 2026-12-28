/* Entrada do Worker. Além do endereço dos convites (link.js), três serviços independentes, todos com conteúdo cifrado: a caixa do convite para uma pessoa (aqui),
   a sala do link de grupo (room.js) e o correio dos amigos (mail.js).

   Caixa de correio do convite: guarda por até 10 minutos UMA resposta cifrada, para o anfitrião buscar.
   O Worker nunca vê o segredo do convite nem abre a resposta, e a partida não passa por aqui.

   PUT    /v1/box/<id>          cria        corpo {"r": sha256(chave de leitura), "w": sha256(chave de resposta)}
   PUT    /v1/box/<id>/answer   responde    Authorization: Bearer <chave de resposta>, corpo binário
   GET    /v1/box/<id>          lê          Authorization: Bearer <chave de leitura>; 204 enquanto está vazia
   DELETE /v1/box/<id>          apaga       Authorization: Bearer <chave de leitura> */
import { DurableObject } from 'cloudflare:workers';
import { ID, KEY, b64, sha256 } from './store.js';
import { Room } from './room.js';
import { Mail } from './mail.js';
import { link } from './link.js';
export { Room, Mail };

const TTL_MS = 10 * 60 * 1000;
const MAX_ANSWER = 5000;          // bytes
const MAX_CREATE = 200;
const PATH = /^\/v1\/box\/([A-Za-z0-9_-]{22})(\/answer)?$/;

/** Lê o corpo sem passar do limite; null se passar. */
async function readBody(req, max) {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader(), parts = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export class Box extends DurableObject {
  async live() {
    const b = await this.ctx.storage.get('box');
    return b && b.until > Date.now() ? b : null;
  }
  async create(r, w) {
    const b = await this.live();
    if (b) return b.r === r && b.w === w ? 201 : 409;      // repetir o mesmo pedido não é erro
    const until = Date.now() + TTL_MS;
    await this.ctx.storage.put('box', { r, w, until, answer: null });
    await this.ctx.storage.setAlarm(until);
    return 201;
  }
  async answer(w, data) {
    const b = await this.live();
    if (!b || b.w !== w) return 404;
    if (b.answer) return 409;                              // uma resposta por caixa
    b.answer = data;
    await this.ctx.storage.put('box', b);
    return 201;
  }
  /** Fica até o anfitrião apagar: se a rede dele cair no meio da leitura, dá para ler de novo. */
  async read(r) {
    const b = await this.live();
    return b && b.r === r ? { status: b.answer ? 200 : 204, data: b.answer } : { status: 404, data: null };
  }
  async remove(r) {
    const b = await this.live();
    if (!b || b.r !== r) return 404;
    await this.wipe();
    return 204;
  }
  async wipe() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
  async alarm() { await this.wipe(); }
}

const GROUP = /^\/v1\/(room|mail)\/([A-Za-z0-9_-]{22})(?:\/(ask|reply|key|msg)\/([A-Za-z0-9_-]{1,22}))?$/;
const MAX_MAIL = 3000;
/** Salas e correios. Toda operação leva a chave no cabeçalho; aqui só chega e se guarda o resumo dela. */
async function group(req, env, url, [, kind, id, what, sub], reply) {
  const M = req.method, json = v => reply(200, JSON.stringify(v), { 'Content-Type': 'application/json' });
  const auth = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get('Authorization') || ''); if (!auth) return reply(401);
  const key = await sha256(auth[1]), stub = (ns => ns.get(ns.idFromName(id)))(kind === 'room' ? env.ROOM : env.MAIL);
  const read = async (min, max) => { const b = await readBody(req, max); return !b ? reply(413) : b.length < min ? reply(400) : b; };
  const obj = async () => { const b = await readBody(req, MAX_CREATE); if (!b) return null; try { const v = JSON.parse(new TextDecoder().decode(b)); return v && typeof v === 'object' && typeof v.w === 'string' && KEY.test(v.w) ? v : null; } catch { return null; } };
  if (kind === 'room') {
    if (!what) {
      if (M === 'PUT') { const v = await obj(); return v ? reply(await stub.create(key, v.w)) : reply(400); }
      if (M === 'GET') { const l = await stub.list(key); return l ? json(l.map(x => ({ s: x.s, d: b64(x.d) }))) : reply(404); }
      if (M === 'DELETE') return reply(await stub.remove(key));
    } else if (!ID.test(sub)) return reply(404);
    else if (what === 'ask' && M === 'GET') { const a = await stub.answer(key, sub); return reply(a.status, a.data || null, a.data ? { 'Content-Type': 'application/octet-stream' } : {}); }
    else if ((what === 'ask' || what === 'reply') && M === 'PUT') { const b = await read(29, MAX_ANSWER); return b instanceof Response ? b : reply(await stub[what](key, sub, b)); }
    return reply(405);
  }
  if (!what) {
    if (M === 'PUT') return reply(await stub.create(key));
    if (M === 'GET') { const l = await stub.list(key); return l ? json(l.map(x => ({ i: x.i, k: x.k, d: b64(x.d) }))) : reply(404); }
    if (M === 'DELETE') return reply(await stub.remove(key));
  } else if (what === 'key' && ID.test(sub)) {
    if (M === 'PUT') { const v = await obj(); return v ? reply(await stub.allow(key, sub, v.w, v.once === true)) : reply(400); }
    if (M === 'DELETE') return reply(await stub.revoke(key, sub));
  } else if (what === 'msg') {
    if (M === 'PUT' && ID.test(sub)) { const b = await read(29, MAX_MAIL); return b instanceof Response ? b : reply(await stub.post(sub, key, b, url.searchParams.get('t') === 'c')); }
    if (M === 'DELETE' && /^\d{1,9}$/.test(sub)) return reply(await stub.read(key, +sub));
  }
  return reply(405);
}

export default {
  async fetch(req, env) {
    const page = link(req, env, new URL(req.url).pathname); if (page) return page;
    const origin = req.headers.get('Origin');
    const allowed = origin !== null && env.ALLOWED_ORIGINS.split(',').includes(origin);
    const reply = (status, body = null, extra = {}) => new Response(body, {
      status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': origin } : {}), ...extra },
    });
    const url = new URL(req.url), m = PATH.exec(url.pathname), g = m ? null : GROUP.exec(url.pathname);
    if (!m && !g) return reply(404);
    if (!allowed) return reply(403);
    if (req.method === 'OPTIONS') {
      return reply(204, null, { 'Access-Control-Allow-Methods': 'GET, PUT, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '7200' });
    }
    const isAnswer = !!m && !!m[2];
    if (m && !(req.method === 'PUT' || (!isAnswer && (req.method === 'GET' || req.method === 'DELETE')))) return reply(405);

    const ip = req.headers.get('CF-Connecting-IP') || 'local';
    const { success } = await (req.method === 'PUT' ? env.WRITE_LIMIT : env.READ_LIMIT).limit({ key: ip });
    if (!success) return reply(429);

    if (g) return group(req, env, url, g, reply);
    const box = () => env.BOX.get(env.BOX.idFromName(m[1]));
    if (req.method === 'PUT' && !isAnswer) {
      const body = await readBody(req, MAX_CREATE);
      if (!body) return reply(413);
      let v; try { v = JSON.parse(new TextDecoder().decode(body)); } catch { return reply(400); }
      if (!v || typeof v.r !== 'string' || typeof v.w !== 'string' || !KEY.test(v.r) || !KEY.test(v.w)) return reply(400);
      return reply(await box().create(v.r, v.w));
    }
    const auth = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get('Authorization') || '');
    if (!auth) return reply(401);
    const key = await sha256(auth[1]);
    if (isAnswer) {
      const data = await readBody(req, MAX_ANSWER);
      if (!data) return reply(413);
      if (data.length < 29) return reply(400);             // nonce + etiqueta + 1 byte
      return reply(await box().answer(key, data));
    }
    if (req.method === 'DELETE') return reply(await box().remove(key));
    const got = await box().read(key);
    return reply(got.status, got.data, got.data ? { 'Content-Type': 'application/octet-stream' } : {});
  },
};

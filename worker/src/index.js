/* Caixa de correio do convite: guarda por até 10 minutos UMA resposta cifrada, para o anfitrião buscar.
   O Worker nunca vê o segredo do convite nem abre a resposta, e a partida não passa por aqui.

   PUT    /v1/box/<id>          cria        corpo {"r": sha256(chave de leitura), "w": sha256(chave de resposta)}
   PUT    /v1/box/<id>/answer   responde    Authorization: Bearer <chave de resposta>, corpo binário
   GET    /v1/box/<id>          lê          Authorization: Bearer <chave de leitura>; 204 enquanto está vazia
   DELETE /v1/box/<id>          apaga       Authorization: Bearer <chave de leitura> */
import { DurableObject } from 'cloudflare:workers';

const TTL_MS = 10 * 60 * 1000;
const MAX_ANSWER = 5000;          // bytes
const MAX_CREATE = 200;
const PATH = /^\/v1\/box\/([A-Za-z0-9_-]{22})(\/answer)?$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;   // 32 bytes em base64url

async function sha256(text) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...h)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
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

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const allowed = origin !== null && env.ALLOWED_ORIGINS.split(',').includes(origin);
    const reply = (status, body = null, extra = {}) => new Response(body, {
      status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': origin } : {}), ...extra },
    });
    const m = PATH.exec(new URL(req.url).pathname);
    if (!m) return reply(404);
    if (!allowed) return reply(403);
    if (req.method === 'OPTIONS') {
      return reply(204, null, { 'Access-Control-Allow-Methods': 'GET, PUT, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '7200' });
    }
    const isAnswer = !!m[2];
    if (!(req.method === 'PUT' || (!isAnswer && (req.method === 'GET' || req.method === 'DELETE')))) return reply(405);

    const ip = req.headers.get('CF-Connecting-IP') || 'local';
    const { success } = await (req.method === 'PUT' ? env.WRITE_LIMIT : env.READ_LIMIT).limit({ key: ip });
    if (!success) return reply(429);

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

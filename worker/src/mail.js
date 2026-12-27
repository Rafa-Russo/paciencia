/* Correio de uma pessoa: os amigos dela deixam convites cifrados. Cada amigo tem a própria chave de escrita, que o dono pode cortar.
   O Worker não sabe o nome de ninguém: só vê códigos sorteados.

   PUT    /v1/mail/<id>             dono: cria (a chave do dono vale daí em diante)
   GET    /v1/mail/<id>             dono: recados   [{"i": número, "k": chave usada, "d": recado}]
   DELETE /v1/mail/<id>             dono: apaga tudo
   PUT    /v1/mail/<id>/key/<k>     dono: libera uma chave de escrita   {"w": sha256(chave), "once": serve uma vez só, vale 24 h}
   DELETE /v1/mail/<id>/key/<k>     dono: corta a chave, com os recados dela
   PUT    /v1/mail/<id>/msg/<k>     amigo: deixa um recado. ?t=c: guarda 7 dias; sem isso, 10 minutos
   DELETE /v1/mail/<id>/msg/<i>     dono: já li */
import { DurableObject } from 'cloudflare:workers';
const DAY = 24 * 3600 * 1000, LIFE = 180 * DAY, SHORT = 10 * 60 * 1000, LONG = 7 * DAY, MAX_KEYS = 64, PER_KEY = 2;

export class Mail extends DurableObject {
  async load() {
    const m = await this.ctx.storage.get('m'); if (!m || m.until <= Date.now()) return null;
    const now = Date.now(); let dirty = false;
    for (const k in m.keys) if (m.keys[k].end && m.keys[k].end <= now) { delete m.keys[k]; dirty = true; }
    const old = m.msgs.filter(x => x.end <= now || (!m.keys[x.k] && !x.once)); if (old.length) { m.msgs = m.msgs.filter(x => !old.includes(x)); await this.ctx.storage.delete(old.map(x => 'd' + x.i)); dirty = true; }
    if (dirty) await this.save(m); return m;
  }
  save(m) { return this.ctx.storage.put('m', m); }
  async owner(r) { const m = await this.load(); return m && m.r === r ? m : null; }
  async create(r) {
    const m = await this.load(); if (m) return m.r === r ? 201 : 409;
    await this.ctx.storage.deleteAll(); const until = Date.now() + LIFE; await this.save({ r, until, keys: {}, msgs: [], n: 0 }); await this.ctx.storage.setAlarm(until); return 201;
  }
  async list(r) {
    const m = await this.owner(r); if (!m) return null;
    if (m.until < Date.now() + LIFE - DAY) { m.until = Date.now() + LIFE; await this.save(m); await this.ctx.storage.setAlarm(m.until); }      // some depois de 6 meses sem uso
    const out = []; for (const x of m.msgs) out.push({ i: x.i, k: x.k, d: await this.ctx.storage.get('d' + x.i) }); return out;
  }
  async allow(r, k, w, once) {
    const m = await this.owner(r); if (!m) return 404;
    if (m.keys[k] && m.keys[k].w !== w) return 409;
    if (!m.keys[k] && Object.keys(m.keys).length >= MAX_KEYS) return 413;      // lista cheia (429 é só o limite por IP)
    m.keys[k] = once ? { w, end: Date.now() + DAY } : { w }; await this.save(m); return 201;
  }
  async revoke(r, k) {
    const m = await this.owner(r); if (!m) return 404; delete m.keys[k];
    const old = m.msgs.filter(x => x.k === k); m.msgs = m.msgs.filter(x => x.k !== k); if (old.length) await this.ctx.storage.delete(old.map(x => 'd' + x.i)); await this.save(m); return 204;
  }
  async post(k, w, data, long) {
    const m = await this.load(), key = m && m.keys[k]; if (!key || key.w !== w) return 404;
    const once = !!key.end, mine = m.msgs.filter(x => x.k === k);
    if (once) delete m.keys[k]; else while (mine.length >= PER_KEY) { const x = mine.shift(); m.msgs = m.msgs.filter(y => y !== x); await this.ctx.storage.delete('d' + x.i); }      // o convite novo empurra o antigo do mesmo amigo
    const i = ++m.n; m.msgs.push({ i, k, once, end: Date.now() + (long ? LONG : SHORT) }); await this.ctx.storage.put('d' + i, data); await this.save(m); return 201;
  }
  async read(r, i) { const m = await this.owner(r); if (!m) return 404; if (m.msgs.some(x => x.i === i)) { m.msgs = m.msgs.filter(x => x.i !== i); await this.ctx.storage.delete('d' + i); await this.save(m); } return 204; }
  async remove(r) { if (!await this.owner(r)) return 404; await this.wipe(); return 204; }
  async wipe() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
  async alarm() { const m = await this.ctx.storage.get('m'); if (m && m.until > Date.now() + 1000) await this.ctx.storage.setAlarm(m.until); else await this.wipe(); }
}

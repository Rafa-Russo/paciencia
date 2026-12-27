/* Sala do link de grupo: quem recebe o link deixa um pedido de entrada cifrado, e quem criou a mesa responde a cada um.

   PUT    /v1/room/<id>               cria ou renova   {"r": sha256(chave do dono), "w": sha256(chave do link)}
   GET    /v1/room/<id>               dono: pedidos sem resposta   [{"s": lugar, "d": pedido}]
   DELETE /v1/room/<id>               dono: fecha
   PUT    /v1/room/<id>/ask/<lugar>   link: deixa um pedido (o lugar é um código sorteado, só de quem pediu)
   GET    /v1/room/<id>/ask/<lugar>   link: resposta, ou 204 enquanto não há
   PUT    /v1/room/<id>/reply/<lugar> dono: responde */
import { DurableObject } from 'cloudflare:workers';
const TTL = 10 * 60 * 1000, ASK_TTL = 90 * 1000, MAX_ASKS = 8;

export class Room extends DurableObject {
  async load() {
    const m = await this.ctx.storage.get('m'); if (!m || m.until <= Date.now()) return null;
    for (const s in m.asks) if (m.asks[s] <= Date.now()) { delete m.asks[s]; await this.ctx.storage.delete(['a' + s, 'r' + s]); }
    return m;
  }
  save(m) { return this.ctx.storage.put('m', m); }
  async create(r, w) {
    let m = await this.load(); if (m && (m.r !== r || m.w !== w)) return 409;
    if (!m) { await this.ctx.storage.deleteAll(); m = { r, w, asks: {} }; }
    m.until = Date.now() + TTL; await this.save(m); await this.ctx.storage.setAlarm(m.until); return 201;
  }
  async ask(w, slot, data) {
    const m = await this.load(); if (!m || m.w !== w) return 404;
    if (m.asks[slot]) return 409;
    // cheia: sai o mais antigo. Assim uma enxurrada de pedidos falsos não fecha a sala para os outros
    const old = Object.keys(m.asks).sort((a, b) => m.asks[a] - m.asks[b]); while (old.length >= MAX_ASKS) { const s = old.shift(); delete m.asks[s]; await this.ctx.storage.delete(['a' + s, 'r' + s]); }
    m.asks[slot] = Date.now() + ASK_TTL; await this.ctx.storage.put('a' + slot, data); await this.save(m); return 201;
  }
  async list(r) {
    const m = await this.load(); if (!m || m.r !== r) return null;
    const out = []; for (const s in m.asks) { const d = await this.ctx.storage.get('a' + s); if (d) out.push({ s, d }); } return out;
  }
  async reply(r, slot, data) {
    const m = await this.load(); if (!m || m.r !== r || !m.asks[slot]) return 404;
    if (await this.ctx.storage.get('r' + slot)) return 409;
    await this.ctx.storage.put('r' + slot, data); await this.ctx.storage.delete('a' + slot); return 201;      // respondido: sai da lista do dono
  }
  async answer(w, slot) {
    const m = await this.load(); if (!m || m.w !== w || !m.asks[slot]) return { status: 404 };
    const data = await this.ctx.storage.get('r' + slot); if (!data) return { status: 204 };
    return { status: 200, data };
  }
  async remove(r) { const m = await this.load(); if (!m || m.r !== r) return 404; await this.wipe(); return 204; }
  async wipe() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
  async alarm() { const m = await this.ctx.storage.get('m'); if (m && m.until > Date.now() + 1000) await this.ctx.storage.setAlarm(m.until); else await this.wipe(); }
}

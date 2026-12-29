/* Amigos, correio e sala do link de grupo contra o Worker real em memória. Uso: node tests/net/test-friends.js [filtro] */
'use strict';
const { C, test, run, assert, rejects } = require('./harness.js'), worker = require('./worker-local.js');
const BOX = require('../../www/net/box.js'), { Friends } = require('../../www/net/friends.js'), MPX = require('../../www/net/mp.js');
const SIM = require('./table-sim.js');
const person = (w, name, st = { v: '' }) => { const ev = [], box = BOX.create({ url: w.url, fetch: w.fetch }), f = new Friends({ box, read: () => st.v, write: x => { st.v = x; }, name: () => name, onEvent: e => ev.push(e) }); return { f, ev, st, box, name, take: t => ev.filter(e => e.type === t) }; };
async function pair(w, a, b) { await b.f.accept('oi ' + await a.f.link() + ' ' ); await a.f.poll(); await b.f.poll(); return [a.f.list.at(-1), b.f.list.at(-1)]; }
const friends = async w => { const a = person(w, 'Ana'), b = person(w, 'Beto'), [x, y] = await pair(w, a, b); a.f.confirm(x.id); b.f.confirm(y.id); return { a, b, x, y }; };
const CODE = 'PAC1.' + 'A'.repeat(900);

test('adicionar: nomes trocados e os mesmos emojis dos dois lados; só vale depois de conferir', async () => {
  const w = worker(), a = person(w, 'Ana'), b = person(w, 'Beto'), [x, y] = await pair(w, a, b);
  assert(x.name === 'Beto' && y.name === 'Ana' && x.st === 'check' && y.st === 'check'); assert(x.emojis.join() === y.emojis.join() && x.emojis.length === 4);
  await rejects(a.f.invite(x.id, 'truco', CODE), 'gone'); assert((await a.f.keys()).length === 0); a.f.confirm(x.id); b.f.confirm(y.id);
  assert(C.equalBytes((await a.f.keys())[0].key, (await b.f.keys())[0].key), 'chaves da mesa diferentes');
});
test('convidar: chega cifrado, uma vez só, com o jogo e o código', async () => {
  const w = worker(), { a, b, x } = await friends(w); await a.f.invite(x.id, 'poker', CODE); await b.f.poll(); await b.f.poll(); const i = b.take('invite'); assert(i.length === 1 && i[0].name === 'Ana' && i[0].game === 'poker' && i[0].code === CODE);
});
test('o servidor não vê nome, código nem emojis, e as chaves não passam em claro no corpo', async () => {
  const w = worker(), { a, x } = await friends(w); await a.f.invite(x.id, 'poker', CODE); const all = w.log.map(l => l.url + (l.body ? l.body.toString('latin1') : '')).join('\n'); for (const t of ['Ana', 'Beto', 'poker', 'AAAAAAAA']) assert(!all.includes(t), 'vazou ' + t);
});
test('link de amizade serve uma vez, e o próprio link é recusado', async () => {
  const w = worker(), a = person(w, 'Ana'), b = person(w, 'B'), c = person(w, 'C'), l = await a.f.link(); await rejects(a.f.accept(l), 'user'); await b.f.accept(l); await rejects(c.f.accept(l), 'expired'); await a.f.poll(); assert(a.f.list.length === 1);
  await rejects(b.f.accept('nada aqui'), 'protocol'); const old = C.unb64u(l.slice(5)); old.fill(0, 146); await rejects(c.f.accept('PAC3.' + C.b64u(old)), 'expired');
});
test('remover corta o acesso: o convite do ex-amigo não entra', async () => {
  const w = worker(), { a, b, x, y } = await friends(w); b.f.remove(y.id); await b.f.q(() => {}); await rejects(a.f.invite(x.id, 'truco', CODE), 'gone'); await b.f.poll(); assert(!b.take('invite').length && !b.f.list.length);
});
test('sem rede ao remover: o corte acontece quando a rede volta', async () => {
  let down = false; const w = worker({ down: () => down }), { a, b, x, y } = await friends(w); down = true; b.f.remove(y.id); await b.f.q(() => {}); down = false; await a.f.invite(x.id, 'truco', CODE); await b.f.poll(); assert(!b.take('invite').length); await rejects(a.f.invite(x.id, 'truco', CODE), 'gone');
});
test('quem está no meio, com o link nas mãos, não consegue os mesmos emojis', async () => {
  const w = worker(), a = person(w, 'Ana'), b = person(w, 'Beto'), m1 = person(w, 'Ana'), m2 = person(w, 'Beto'); const la = await a.f.link(); await m2.f.accept(la); await a.f.poll(); await m2.f.poll(); await b.f.accept(await m1.f.link()); await m1.f.poll(); await b.f.poll();
  assert(a.f.list[0].emojis.join() !== b.f.list[0].emojis.join());
});
test('recado trocado, estragado, velho ou de quem não é amigo é ignorado', async () => {
  const w = worker(), { a, b, x } = await friends(w), f = a.f.d.list[0]; await a.f._post(f, C.randomBytes(300)); await b.f.poll(); assert(!b.take('invite').length);
  const now = Date.now; await a.f.invite(x.id, 'truco', CODE); Date.now = () => now() + 9 * 60 * 1000; await b.f.poll(); assert(b.take('invite').length === 1); Date.now = now;
  Date.now = () => now() - 3600e3; const s = await a.f.invite(x.id, 'truco', CODE).then(() => 1, () => 0); Date.now = now; await b.f.poll(); assert(b.take('invite').length === 1, 'aceitou convite com hora velha');
  assert((await w.fetch(`${w.url}/v1/mail/${b.f.d.box}/msg/${f.kid}`, { method: 'PUT', body: new Uint8Array(50), headers: { Authorization: 'Bearer ' + C.b64u(C.randomBytes(32)) } })).status === 404);
  assert((await w.fetch(`${w.url}/v1/mail/${b.f.d.box}`, { method: 'GET', headers: { Authorization: 'Bearer ' + f.tok } })).status === 404, 'amigo leu o correio');
});
test('um amigo não enche o correio: ficam só os dois últimos convites dele', async () => {
  const w = worker(), { a, b, x } = await friends(w); for (let i = 0; i < 6; i++) await a.f.invite(x.id, 'truco', CODE + i); await b.f.poll(); assert(b.take('invite').map(i => i.code.slice(-1)).join('') === '45');
});
test('rede cai no meio do pareamento: tenta de novo e fecha certo', async () => {
  let n = 1e9; const w = worker({ down: () => --n < 0 }), a = person(w, 'Ana'), b = person(w, 'Beto'); await b.f.accept(await a.f.link()); for (let k = 0; k < 6; k++) { n = k; await a.f.poll().catch(() => {}); } n = 1e9; await a.f.poll(); await b.f.poll(); assert(a.f.list.length === 1 && b.f.list[0].st === 'check' && a.f.list[0].emojis.join() === b.f.list[0].emojis.join());
});
test('correio apagado por falta de uso é refeito com as mesmas chaves', async () => {
  const w = worker(), { a, b, x } = await friends(w); w.env.MAIL.all.get(b.f.d.box).kv.clear(); await b.f.poll(); await a.f.invite(x.id, 'truco', CODE); await b.f.poll(); assert(b.take('invite').length === 1);
});
test('gravação volta igual, e gravação estragada começa do zero sem travar', async () => {
  const w = worker(), { a, b, x } = await friends(w), b2 = person(w, 'Beto', b.st); await a.f.invite(x.id, 'speed', CODE); await b2.f.poll(); assert(b2.take('invite').length === 1);
  for (const v of ['', '{', 'null', '{"v":1}', '{"v":1,"box":"x","own":"y","list":5}', '[]']) assert(person(w, 'Z', { v }).f.list.length === 0); const d = JSON.parse(b.st.v); d.list[0].key = 5; assert(person(w, 'Z', { v: JSON.stringify(d) }).f.list.length === 0);
});
test('quem não tem amigos não faz nenhum pedido', async () => { const w = worker(), a = person(w, 'Ana'); await a.f.poll(); assert(!w.log.length); });

/* ---------- sala do link de grupo ---------- */
/** WebRTC de mentira: ofertas e respostas viram pares de canais. */
function fakeRtc() {
  const { linkPair } = require('./harness.js'), RTC = require('../../www/net/rtc.js'), offers = new Map(); let n = 0;
  /** Como o canal de verdade: nada se perde entre abrir e alguém escutar. */
  const hold = L => { if (L.held) return L; L.held = []; let f = m => L.held.push(m); Object.defineProperty(L, 'onmessage', { get: () => m => f(m), set: g => { f = g || (() => {}); if (g) L.held.splice(0).forEach(g); } }); return L; };
  const sdp = i => `v=0\r\no=- ${i} 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\nc=IN IP4 0.0.0.0\r\na=fingerprint:sha-256 ${Array(32).fill('AB').join(':')}\r\na=mid:0\r\n`;
  const num = s => +/o=- (\d+)/.exec(s)[1], pc = () => ({ close() { this.dead = true; } });
  return { ...RTC, encodeCode: RTC.encodeCode, decodeCode: RTC.decodeCode,
    makeOffer: async () => { const x = { pc: pc(), dc: {}, sdp: sdp(++n) }; x.pc.pair = linkPair().map(hold); offers.set(n, x); return x; },
    makeAnswer: async s => { const o = offers.get(num(s)); return { pc: Object.assign(pc(), { side: o.pc.pair[1], peer: o }), dc: {}, sdp: s }; },
    applyAnswer: async p => { p.ok = true; }, opened: async (p) => { for (let i = 0; i < 400 && !(p.ok || (p.peer && p.peer.pc.ok)); i++) await new Promise(r => setTimeout(r, 10)); if (!(p.ok || p.peer.pc.ok)) throw new C.NetError('timeout'); },
    link: p => hold(p.side || p.pair[0]) };

}
const fast = { setTimeout: (f, ms) => setTimeout(f, Math.min(ms, ms / 40)), clearTimeout, now: () => performance.now() * 1 };
const mk = (w, rtc, name, game, o = {}) => { const ev = [], m = new MPX.MP({ name, game, rtc, nearby: null, box: BOX.create({ url: w.url, fetch: w.fetch, timers: { setTimeout: (f, ms) => setTimeout(f, ms / 25), clearTimeout } }), onEvent: e => ev.push(e), ...o }); m.g = []; m.onGame = e => m.g.push(e); m.ev = ev; return m; };
const until = async (f, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 15)); } return true; };

test('mesa: pedido ou resposta recusados por excesso (429), ou com a confirmação perdida, saem na nova tentativa', async () => {
  const w = worker(), rtc = fakeRtc(), n = { ask: 0, reply: 0 }, one = (kind, k) => (kind === 'ask' ? k <= 2 : k <= 3);
  // os primeiros pedidos e respostas falham: 429 (não chegou) e, no último de cada tipo, erro de rede depois de o servidor já ter guardado
  const fetch = async (u, x) => { const m = x.method === 'PUT' && /\/(ask|reply)\//.exec(u); if (!m || !one(m[1], ++n[m[1]])) return w.fetch(u, x); if (n[m[1]] === 1) return new Response(null, { status: 429 }); await w.fetch(u, x); throw new TypeError('rede caiu'); };
  const v = { ...w, fetch }, h = mk(v, rtc, 'Dono', 'poker'), code = await h.createTable(6), gs = ['A', 'B', 'C', 'D', 'E'].map(x => mk(v, rtc, x)); gs.forEach(g => g.joinGroup(code).catch(() => {}));
  assert(await until(() => gs.every(g => g.phase === 'table'), 20000), gs.map(g => g.phase).join()); assert(h.ctl.peers.size === 5 && n.ask > 5 && n.reply > 5, JSON.stringify(n)); [h, ...gs].forEach(m => m.leave());
});
test('link de grupo: três pessoas entram pelo mesmo link, e a mesa começa', async () => {
  const w = worker(), rtc = fakeRtc(), h = mk(w, rtc, 'Dono', 'truco'), code = await h.createTable(4); assert(/^PAC2\.[\w-]{114}$/.test(code), code); const gs = ['A', 'B', 'C'].map(n => mk(w, rtc, n)); gs.forEach(g => g.joinGroup('vem ' + code + '.z').catch(() => {}));
  assert(await until(() => gs.every(g => g.phase === 'table') && h.ctl.peers.size === 3), gs.map(g => g.phase + ' ' + JSON.stringify(g.ev.at(-1))).join()); h.ctl.start(); assert(await until(() => [h, ...gs].every(m => m.ctl.phase === 'code'))); assert(new Set([h, ...gs].map(m => m.ctl.emojis.join())).size === 1);
  [h, ...gs].forEach(m => m.ctl.confirm()); assert(await until(() => [h, ...gs].every(m => m.ctl.g && m.ctl.g.phase !== 'deal'), 20000)); assert(!h.room, 'sala continua aberta');
  const tarde = mk(w, rtc, 'Tarde'); let e; await tarde.joinGroup(code).catch(x => { e = x; }); assert(e && e.code === 'expired'); [h, ...gs].forEach(m => m.leave());
});
test('sala: só o dono lê os pedidos, só quem pediu lê a resposta, e há teto de pedidos', async () => {
  const w = worker(), b = BOX.create({ url: w.url, fetch: w.fetch }), psk = C.randomBytes(32), id = C.randomBytes(16), room = await b.openRoom(psk, id), k = await BOX.keys(psk, id), u = 'room/' + k.box, r = () => C.b64u(C.randomBytes(16)), own = w.log[0].auth.slice(7);
  assert((await b.ask('GET', u, k.write)).status === 404, 'link leu os pedidos'); const s = r(); assert((await b.ask('PUT', `${u}/ask/${s}`, k.write, C.randomBytes(100))).status === 201); assert((await b.ask('PUT', `${u}/ask/${s}`, k.write, C.randomBytes(100))).status === 409);
  assert((await b.ask('PUT', `${u}/reply/${s}`, k.write, C.randomBytes(100))).status === 404, 'link respondeu no lugar do dono'); assert((await b.ask('PUT', `${u}/reply/${s}`, own, C.randomBytes(100))).status === 201); assert((await b.ask('PUT', `${u}/reply/${s}`, own, C.randomBytes(100))).status === 409); assert((await b.ask('GET', `${u}/ask/${s}`, k.write)).status === 200); assert((await b.ask('GET', `${u}/ask/${r()}`, k.write)).status === 404);
  for (let i = 0; i < 9; i++) assert((await b.ask('PUT', `${u}/ask/${r()}`, k.write, C.randomBytes(100))).status === 201); assert(JSON.parse(C.fromUtf8((await b.ask('GET', u, own)).data)).length === 8);
  assert((await b.ask('PUT', `${u}/ask/x`, k.write, C.randomBytes(100))).status === 404 && (await b.ask('PUT', `${u}/ask/${r()}`, k.write, C.randomBytes(9000))).status === 413 && (await b.ask('DELETE', u, k.write)).status === 404); room.stop();
});
test('lixo na sala não derruba o dono nem impede quem é de verdade', async () => {
  const w = worker(), rtc = fakeRtc(), h = mk(w, rtc, 'Dono', 'poker'), code = await h.createTable(6), g = BOX.readGroup(code), k = await BOX.keys(g.psk, g.id), b = h.box; await b.ask('PUT', `room/${k.box}/ask/${C.b64u(C.randomBytes(16))}`, k.write, C.randomBytes(200)); await b.ask('PUT', `room/${k.box}/ask/${C.b64u(C.randomBytes(16))}`, k.write, await BOX.seal(k, 'PAC1.lixo', ' ask x'));
  const a = mk(w, rtc, 'A'); a.joinGroup(code).catch(() => {}); assert(await until(() => a.phase === 'table')); assert(h.phase === 'table'); h.leave(); a.leave();
});
test('caixa fora do ar: um convite por pessoa continua funcionando', async () => {
  const w = worker({ down: () => true }), rtc = fakeRtc(), h = mk(w, rtc, 'Dono', 'truco'); assert(await h.createTable(4) === null); const [i1, i2] = [await h.tableInvite(), await h.tableInvite()], a = mk(w, rtc, 'A'), b = mk(w, rtc, 'B'), ra = await a.joinInvite(i1), rb = await b.joinInvite(i2); await Promise.all([h.tableAnswer(rb), h.tableAnswer(ra)]); assert(await until(() => a.phase === 'table' && b.phase === 'table' && h.ctl.peers.size === 2)); await rejects(h.tableAnswer(ra), 'protocol'); [h, a, b].forEach(m => m.leave());
});
test('convite de Speed pelo correio de um amigo dispensa os emojis', async () => {
  const w = worker(), rtc = fakeRtc(), h = mk(w, rtc, 'Dono', 'speed', { trusted: true }), code = await h.createInvite(), g = mk(w, rtc, 'A', 'speed', { trusted: true }); g.joinInvite(code).catch(() => {}); assert(await until(() => h.phase === 'playing' && g.phase === 'playing'), h.phase + g.phase); assert(!h.ev.some(e => e.type === 'sas')); h.leave(); g.leave();
});
test('pentest: quem fica mudo ao parear não esconde os lugares, e tirar alguém troca o link', async () => {
  const w = worker(), rtc = fakeRtc(), h = mk(w, rtc, 'Dono', 'truco'), code = await h.createTable(4), mudos = [1, 2, 3].map(() => { const m = mk(w, rtc, 'X'); const f = m._newSession; m._newSession = function (r) { const s = f.call(this, r); s.listeners.sas = []; return s; }; m.joinGroup(code).catch(() => {}); return m; });
  assert(await until(() => h.session.live().length === 3)); const g = mk(w, rtc, 'Beto'); g.joinGroup(code).catch(() => {}); assert(await until(() => g.phase === 'table'), 'não entrou'); const novo = await h._openRoom(); assert(novo && novo !== code); h.ctl.remove(1); const de = mk(w, rtc, 'Beto'); let e; await de.joinGroup(code).catch(x => { e = x; }); assert(e && e.code === 'expired', 'voltou pelo link velho'); [h, g, ...mudos].forEach(m => m.leave());
});
test('pentest: sala reaberta por outra pessoa com o mesmo link não engana quem chega depois', async () => {
  const w = worker(), rtc = fakeRtc(), h = mk(w, rtc, 'Rafa', 'truco'), code = await h.createTable(2), g = BOX.readGroup(code); h.leave(); await until(() => false, 200);
  const m = mk(w, rtc, 'Rafa', 'truco'), open = m.box.openRoom; m.box.openRoom = () => open(g.psk, g.id); await m.createTable(2); const v = mk(w, rtc, 'V'); v.joinGroup(code).catch(() => {}); assert(await until(() => v.phase === 'closed')); assert(m.ctl.peers.size === 0); m.leave();
});
test('pentest: servidor não reaproveita pedido em outro lugar, nem trava o app com resposta gigante', async () => {
  const w = worker(), b = BOX.create({ url: w.url, fetch: w.fetch }), k = await BOX.keys(C.randomBytes(32), C.randomBytes(16)), x = await BOX.seal(k, 'oi', ' ask a'); await rejects(BOX.unseal(k, x, ' ask b'), 'crypto'); await rejects(BOX.unseal(k, x, ' reply a'), 'crypto');
  let read = 0; const big = BOX.create({ url: 'https://x', fetch: async () => new Response(new ReadableStream({ pull(c) { read++; c.enqueue(new Uint8Array(65536)); if (read > 5000) c.close(); } })) }); await rejects(big.ask('GET', 'room/x', 'k'), 'transport'); assert(read < 20, 'leu ' + read);
});
test('pentest: convite repetido pelo servidor não aparece de novo, nem depois de reabrir o app', async () => {
  const w = worker(), { a, b, x } = await friends(w); await a.f.invite(x.id, 'truco', CODE); const real = w.fetch, keep = (u, o) => (o.method === 'DELETE' && /\/msg\//.test(u) ? new Response(null, { status: 204 }) : real(u, o)), b2 = person({ ...w, fetch: keep }, 'Beto', b.st); await b2.f.poll(); const b3 = person({ ...w, fetch: keep }, 'Beto', b.st); await b3.f.poll(); assert(b2.take('invite').length === 1 && b3.take('invite').length === 0);
});
test('pentest: nome com espaço na última letra entra e joga', async () => { const { cleanName } = require('../../www/net/session.js'), n = cleanName('Maria Eduarda Souza X'); assert(n === cleanName(n)); });
test('pentest: correio perdido volta inteiro mesmo com a rede caindo no meio, e endereço tomado por outro é trocado', async () => {
  let n = 1e9; const w = worker({ down: () => --n < 0 }), b = person(w, 'Beto'), as = []; for (const nome of ['A', 'B', 'C']) { const a = person(w, nome), [x, y] = await pair(w, a, b); a.f.confirm(x.id); b.f.confirm(y.id); as.push([a, x]); }
  w.env.MAIL.all.get(b.f.d.box).kv.clear(); for (const k of [2, 1, 2, 1]) { n = k; await b.f.poll().catch(() => {}); } n = 1e9; await b.f.poll(); for (const [a, x] of as) await a.f.invite(x.id, 'truco', CODE); await b.f.poll(); assert(b.take('invite').length === 3);
  w.env.MAIL.all.get(b.f.d.box).kv.clear(); await b.box.ask('PUT', 'mail/' + b.f.d.box, C.b64u(C.randomBytes(32))); await b.f.poll().catch(() => {}); await b.f.poll().catch(() => {}); b.f.d.made = false; await b.f.link(); assert(b.f.d.made);
});
test('pentest: limite por IP no meio do pareamento não perde o pedido', async () => {
  const w = worker(), a = person(w, 'Ana'), b = person(w, 'Beto'); await b.f.accept(await a.f.link()); const f = w.fetch; let full = true; a.f.o.box = BOX.create({ url: w.url, fetch: (u, o) => (full && o.method === 'PUT' ? Promise.resolve(new Response(null, { status: 429 })) : f(u, o)) }); await a.f.poll(); assert(!a.f.list.length); full = false; await a.f.poll(); assert(a.f.list.length === 1);
});
test('pentest: quem foi tirado não volta por conexão de reserva', async () => {
  const w = worker(), rtc = fakeRtc(), h = mk(w, rtc, 'Dono', 'truco'), code = await h.createTable(4), m = mk(w, rtc, 'X'), f = m._newSession; m._newSession = function (r) { const s = f.call(this, r); s.listeners.sas = []; return s; }; m.joinGroup(code).catch(() => {}); assert(await until(() => h.session.live().length === 1)); await h._openRoom(); assert(h.session.live().length === 0 && h.ctl.peers.size === 0); h.leave(); m.leave();
});
run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

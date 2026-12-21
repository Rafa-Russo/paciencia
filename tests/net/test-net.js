/* Testes da camada de rede (Node). Uso: node tests/net/test-net.js [filtro] */
'use strict';
const H = require('./harness.js');
const { SE, C, SEC, SES, SN, Clock, flush, linkPair, test, run, assert, rejects, throws } = H;
const { NetError, V } = C;

/* ================= core ================= */
test('base64url: ida e volta em tamanhos 0..300', () => {
  for (let n = 0; n <= 300; n++) {
    const b = crypto.getRandomValues(new Uint8Array(n));
    const s = C.b64u(b); assert(/^[A-Za-z0-9_-]*$/.test(s));
    assert(C.equalBytes(C.unb64u(s), b), 'tamanho ' + n);
    assert(s === Buffer.from(b).toString('base64url'), 'igual ao Node ' + n);
  }
});
test('base64url: recusa entrada inválida e não canônica', () => {
  for (const bad of ['A', 'AB=C', 'AB+C', 'AB/C', 'AB C', 'ÁBCD', 'AB\nC', 'AF', 'AAB']) throws(() => C.unb64u(bad), 'protocol', bad);
  throws(() => C.unb64u(123), 'protocol');
  throws(() => C.unb64u('AAAA', 2), 'protocol', 'limite');
});
test('validador: objeto exige chaves exatas e protótipo simples', () => {
  const s = V.obj({ a: V.int(0, 5) });
  assert(s({ a: 3 }).a === 3);
  throws(() => s({ a: 3, b: 1 }), 'protocol');
  throws(() => s({}), 'protocol');
  throws(() => s(JSON.parse('{"a":1,"__proto__":{"x":1}}')), 'protocol', '__proto__');
  throws(() => s(Object.create({ a: 1 })), 'protocol');
  throws(() => s([1]), 'protocol'); throws(() => s(null), 'protocol');
  throws(() => s({ a: 6 }), 'protocol'); throws(() => s({ a: 1.5 }), 'protocol'); throws(() => s({ a: '1' }), 'protocol');
  const out = s(JSON.parse('{"a":2}')); assert(Object.keys(out).join() === 'a');
});
test('validador: texto recusa controle, bidi e excesso', () => {
  const s = V.str(5);
  assert(s('Ana') === 'Ana'); assert(s('😀😀😀😀😀') === '😀😀😀😀😀');
  for (const bad of ['abcdef', 'a\u0000', 'a\u202eb', 'a\u200bb', 'a\nb', 7, null]) throws(() => s(bad), 'protocol', JSON.stringify(bad));
});
test('parseJson: limite, UTF-8 inválido, tipos', () => {
  throws(() => C.parseJson(new Uint8Array(2000), 1024), 'protocol');
  throws(() => C.parseJson(new Uint8Array([0xff, 0xfe]), 1024), 'protocol');
  throws(() => C.parseJson(C.utf8('[1]'), 1024), 'protocol');
  throws(() => C.parseJson(C.utf8('3'), 1024), 'protocol');
  throws(() => C.parseJson(C.utf8('{'), 1024), 'protocol');
  assert(C.parseJson(C.utf8('{"t":"x"}'), 1024).t === 'x');
});
test('registro: tipo desconhecido e campo extra', () => {
  const r = C.registry({ a: { x: V.int(0, 1) } });
  assert(r.check({ t: 'a', x: 1 }).x === 1);
  throws(() => r.check({ t: 'b' }), 'protocol'); throws(() => r.check({ t: 'a', x: 1, y: 2 }), 'protocol');
  throws(() => r.check({ t: 'constructor' }), 'protocol'); throws(() => r.check({ t: '__proto__' }), 'protocol');
});
test('balde de taxa', () => {
  let t = 0; const b = C.bucket(10, 3, () => t);
  assert(b.take() && b.take() && b.take() && !b.take());
  t += 100; assert(b.take() && !b.take());
});
test('emojis: 64 distintos', () => { assert(C.EMOJI.length === 64 && new Set(C.EMOJI).size === 64); });

/* ================= secure ================= */
async function pair(oI = {}, oR = {}) {
  const I = new SEC.Handshake(Object.assign({ role: 'I' }, oI)), R = new SEC.Handshake(Object.assign({ role: 'R' }, oR));
  const log = [];
  let m = await I.start(); log.push(m);
  m = await R.recv(m); log.push(m);
  m = await I.recv(m); log.push(m);
  m = await R.recv(m); log.push(m);
  m = await I.recv(m); log.push(m);
  await R.recv(m);
  return { I, R, log };
}
test('pareamento sem psk: chaves e emojis iguais', async () => {
  const { I, R } = await pair();
  assert(I.done && R.done); assert(I.result.sas.join() === R.result.sas.join());
  const a = new SEC.Channel(I.result), b = new SEC.Channel(R.result);
  for (let i = 0; i < 50; i++) { const o = await b.open(await a.seal({ t: 'x', i })); assert(o.i === i); }
  for (let i = 0; i < 50; i++) { const o = await a.open(await b.seal({ t: 'y', i })); assert(o.i === i); }
});
test('pareamento com psk e chave do convite', async () => {
  const psk = C.randomBytes(32), kp = await SEC.newKeyPair(), expectR = await SEC.sha256(kp.pub);
  const { I, R } = await pair({ psk, expectR }, { psk, keyPair: kp });
  assert(I.result.sas.join() === R.result.sas.join());
});
test('psk diferente: falha na confirmação', async () => {
  await rejects(pair({ psk: C.randomBytes(32) }, { psk: C.randomBytes(32) }), 'crypto');
  await rejects(pair({ psk: C.randomBytes(32) }, {}), 'crypto', 'só um lado com psk');
});
test('chave do anfitrião diferente da do convite: recusa', async () => {
  const psk = C.randomBytes(32), kp = await SEC.newKeyPair(), other = await SEC.newKeyPair();
  await rejects(pair({ psk, expectR: await SEC.sha256(other.pub) }, { psk, keyPair: kp }), 'crypto');
});
test('qualquer bit trocado em qualquer mensagem do pareamento derruba', async () => {
  for (let which = 0; which < 5; which++) {
    for (const pos of [0, 1, 2, 17, 40, 70, 98]) {
      const I = new SEC.Handshake({ role: 'I' }), R = new SEC.Handshake({ role: 'R' });
      const parties = [I, R, I, R, I, R];
      let m = await I.start(), failed = false;
      for (let k = 0; k < 5 && !failed; k++) {
        if (k === which) { if (pos >= m.length) { failed = 'skip'; break; } m = m.slice(); m[pos] ^= 1; }
        try { m = await parties[k + 1].recv(m); } catch (e) { failed = true; }
      }
      assert(failed, `mensagem ${which + 1}, byte ${pos} adulterado passou`);
    }
  }
});
test('mensagens fora de ordem, repetidas e tamanhos errados no pareamento', async () => {
  const I = new SEC.Handshake({ role: 'I' }), R = new SEC.Handshake({ role: 'R' });
  const m1 = await I.start();
  await rejects(I.recv(m1), 'protocol', 'I recebendo M1');
  const R2 = new SEC.Handshake({ role: 'R' }); await rejects(R2.recv(m1.slice(0, 20)), 'protocol', 'curto');
  const R3 = new SEC.Handshake({ role: 'R' }); await rejects(R3.recv(C.concat(m1, new Uint8Array(1))), 'protocol', 'longo');
  const R4 = new SEC.Handshake({ role: 'R' }); const v = m1.slice(); v[1] = 2; await rejects(R4.recv(v), 'version');
  const m2 = await R.recv(m1);
  await rejects(R.recv(m1), 'protocol', 'M1 repetida');
  await rejects(R.recv(m2), 'closed', 'depois de morto');
});
test('chave pública inválida (fora da curva, comprimida) é recusada', async () => {
  const I = new SEC.Handshake({ role: 'I' }), R = new SEC.Handshake({ role: 'R' });
  const m1 = await I.start(); const m2 = (await R.recv(m1)).slice();
  for (let i = 3; i < 66; i++) m2[i] = 0x11;      // ponto qualquer: quase certamente fora da curva
  await rejects(I.recv(m2), 'crypto');
  const I2 = new SEC.Handshake({ role: 'I' }), R2 = new SEC.Handshake({ role: 'R' });
  const n1 = await I2.start(); const n2 = (await R2.recv(n1)).slice(); n2[2] = 0x02;
  await rejects(I2.recv(n2), 'crypto');
});
test('compromisso: trocar a chave de I depois do M1 é detectado', async () => {
  const I = new SEC.Handshake({ role: 'I' }), R = new SEC.Handshake({ role: 'R' }), X = new SEC.Handshake({ role: 'I' });
  const m1 = await I.start(); await X.start();
  const m2 = await R.recv(m1); const m3x = await X.recv(m2);     // M3 de outra chave
  await rejects(R.recv(m3x), 'crypto');
});
test('canal: repetição, reordenação, corte, adulteração e tipo errado derrubam', async () => {
  const mk = async () => { const { I, R } = await pair(); return [new SEC.Channel(I.result), new SEC.Channel(R.result)]; };
  let [a, b] = await mk(); const f1 = await a.seal({ t: 'a' }); await b.open(f1); await rejects(b.open(f1), 'crypto', 'repetido');
  [a, b] = await mk(); const g1 = await a.seal({ t: 'a' }), g2 = await a.seal({ t: 'b' }); await rejects(b.open(g2), 'crypto', 'fora de ordem');
  [a, b] = await mk(); const h1 = (await a.seal({ t: 'a' })).slice(); h1[h1.length - 1] ^= 1; await rejects(b.open(h1), 'crypto', 'adulterado');
  [a, b] = await mk(); const k1 = (await a.seal({ t: 'a' })).slice(); k1[0] = 0x11; await rejects(b.open(k1), 'protocol', 'tipo');
  [a, b] = await mk(); const k2 = (await a.seal({ t: 'a' })).slice(); k2[1] = 9; await rejects(b.open(k2), 'version', 'versão');
  [a, b] = await mk(); await rejects(b.open(new Uint8Array(5000)), 'protocol', 'gigante');
  [a, b] = await mk(); const r = await a.seal({ t: 'a' }); await rejects(a.open(r), 'crypto', 'reflexo para quem mandou');
  [a, b] = await mk(); await rejects(a.seal({ t: 'x'.repeat(2000) }), 'protocol', 'mensagem grande demais');
  [a, b] = await mk(); await rejects(b.open(g1), 'crypto', 'quadro de outra sessão');
});
test('canal morto continua morto', async () => {
  const { I, R } = await pair(); const a = new SEC.Channel(I.result), b = new SEC.Channel(R.result);
  const f = (await a.seal({ t: 'a' })).slice(); f[5] ^= 1; await rejects(b.open(f), 'crypto');
  await rejects(b.open(await a.seal({ t: 'b' })), 'closed');
});
test('psk é copiado: apagar o do chamador logo depois não muda nada (regressão)', async () => {
  const psk = C.randomBytes(32), copy = psk.slice();
  const I = new SEC.Handshake({ role: 'I', psk }); psk.fill(0);
  const R = new SEC.Handshake({ role: 'R', psk: copy.slice() });
  let m = await I.start(); m = await R.recv(m); m = await I.recv(m); m = await R.recv(m); m = await I.recv(m); await R.recv(m);
  assert(I.done && R.done, 'pareou com o psk certo');
  // e quem tem só zeros (ou outro psk) não pareia com quem tem o psk de verdade
  await rejects(pair({}, { psk: copy.slice() }), 'crypto', 'sem psk contra psk');
  const z = C.randomBytes(32); await rejects(pair({ psk: z }, { psk: copy.slice() }), 'crypto', 'psk errado');
  throws(() => new SEC.Handshake({ role: 'I', psk: new Uint8Array(32) }), 'protocol', 'psk zerado é recusado');
});
test('contexto diferente (outro convite) não pareia', async () => {
  const psk = C.randomBytes(32);
  await rejects(pair({ psk, context: C.randomBytes(48) }, { psk: psk.slice(), context: C.randomBytes(48) }), 'crypto');
  const ctx = C.randomBytes(48); const ok = await pair({ psk, context: ctx }, { psk: psk.slice(), context: ctx.slice() });
  assert(ok.I.done && ok.R.done);
  throws(() => new SEC.Handshake({ role: 'I', context: new Uint8Array(200) }), 'protocol');
});
test('parâmetros inválidos no construtor', () => {
  throws(() => new SEC.Handshake({ role: 'X' }), 'protocol');
  throws(() => new SEC.Handshake({ role: 'I', psk: new Uint8Array(5) }), 'protocol');
  throws(() => new SEC.Handshake({ role: 'R', expectR: new Uint8Array(32) }), 'protocol');
  throws(() => new SEC.Handshake({ role: 'I', keyPair: {} }), 'protocol');
});

/* ================= sessão ================= */
const G = { id: 'teste', players: { min: 2, max: 2 }, schemas: { jogo: { x: V.int(0, 9) } } };
function sessions(opts = {}) {
  const clock = Clock();
  const t = { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval };
  const host = new SES.Session(Object.assign({ role: 'host', game: opts.game || G, name: 'Ana' }, t));
  const guest = new SES.Session(Object.assign({ role: 'guest', game: opts.guestGame || opts.game || G, name: 'Bia' }, t));
  const ev = { host: [], guest: [] };
  for (const [k, s] of [['host', host], ['guest', guest]]) for (const e of ['sas', 'ready', 'message', 'peer-closed', 'closed']) s.on(e, (...a) => ev[k].push([e, ...a]));
  const step = async (ms = 10, n = 1) => { for (let i = 0; i < n; i++) { clock.advance(ms); await flush(); } };
  return { clock, host, guest, ev, step };
}
async function connected(o = {}) {
  const env = sessions(o);
  const [la, lb] = linkPair(o.link || {});
  env.hp = env.host.attach(la, o.hsec || {}); env.gp = env.guest.attach(lb, o.gsec || {});
  env.la = la; env.lb = lb;
  await env.step(10, 20);
  return env;
}
test('sessão: pareia, mostra emojis iguais e nomes, confirma e troca mensagens', async () => {
  const e = await connected();
  assert(e.hp.state === 'confirm' && e.gp.state === 'confirm', e.hp.state + ' ' + e.gp.state);
  assert(e.hp.sas.join('') === e.gp.sas.join('') && e.hp.sas.length === 4);
  assert(e.hp.name === 'Bia' && e.gp.name === 'Ana');
  e.hp.confirm(); await e.step(10, 5); assert(e.hp.state === 'confirm', 'só um confirmou');
  e.gp.confirm(); await e.step(10, 5);
  assert(e.hp.state === 'ready' && e.gp.state === 'ready');
  await e.gp.send({ t: 'jogo', x: 4 }); await e.step(10, 5);
  const m = e.ev.host.find(x => x[0] === 'message'); assert(m && m[2].x === 4);
});
test('sessão: mensagem de jogo antes da confirmação derruba', async () => {
  const e = await connected();
  await H.rejects(e.gp.send({ t: 'jogo', x: 1 }), 'closed', 'send local recusa');
  // forçar pelo canal: cifra direto e injeta
  const f = await e.gp.channel.seal({ t: 'jogo', x: 1 }); e.la.inject(f); await e.step(10, 5);
  assert(e.hp.state === 'closed', 'anfitrião deveria fechar');
});
test('sessão: anfitrião de Speed (2 jogadores) recusa segunda conexão', async () => {
  const e = await connected();
  const [x, y] = linkPair(); let closed = false; x.close = () => { closed = true; };
  assert(e.host.attach(x, {}) === null && closed, 'segunda conexão deveria ser recusada');
  const big = { id: 'quatro', players: { min: 2, max: 4 }, schemas: {} };
  const s = new SES.Session({ role: 'host', game: big, name: 'A' });
  const L = () => { const [p] = linkPair(); return p; };
  assert(s.attach(L()) && s.attach(L()) && s.attach(L()), 'jogo de 4 aceita 3');
  assert(s.attach(L()) === null, 'quarto convidado recusado'); s.close();
});
test('sessão: vaga liberada só quando o par fecha', async () => {
  const e = await connected();
  e.hp.close('user'); await e.step(10, 5);
  const [x] = linkPair(); assert(e.host.attach(x, {}) !== null, 'vaga volta depois de recusar');
});
test('sessão: jogo diferente ou versão diferente fecha', async () => {
  const e = await connected({ guestGame: { id: 'outro', players: { min: 2, max: 2 }, schemas: {} } });
  assert(e.hp.state === 'closed' || e.gp.state === 'closed');
});
test('sessão: sem resposta por 10 s fecha por tempo', async () => {
  const e = await connected(); e.hp.confirm(); e.gp.confirm(); await e.step(10, 5);
  e.lb.send = () => {};      // convidado para de mandar (sem fechar o link)
  await e.step(500, 30);
  assert(e.hp.state === 'closed'); const c = e.ev.host.find(x => x[0] === 'peer-closed'); assert(c && c[2] === 'timeout', c && c[2]);
});
test('sessão: pings mantêm a conexão viva por 2 minutos', async () => {
  const e = await connected(); e.hp.confirm(); e.gp.confirm(); await e.step(10, 5);
  await e.step(250, 480);
  assert(e.hp.state === 'ready' && e.gp.state === 'ready');
});
test('sessão: confirmação esquecida expira', async () => {
  const e = await connected();
  await e.step(1000, 35);
  assert(e.hp.state === 'closed' && e.gp.state === 'closed');
});
test('sessão: pareamento que não termina expira', async () => {
  const e = sessions(); const [la] = linkPair(); la.send = () => {};
  const p = e.guest.attach(la, {}); await e.step(1000, 8); assert(p.state !== 'closed', 'cedo demais');
  await e.step(1000, 3); assert(p.state === 'closed');
});
test('sessão: inundação de mensagens derruba', async () => {
  const e = await connected(); e.hp.confirm(); e.gp.confirm(); await e.step(10, 5);
  const frames = []; for (let i = 0; i < 80; i++) frames.push(await e.gp.channel.seal({ t: 'ping' }));
  for (const f of frames) e.la.inject(f);
  await e.step(1, 10);
  assert(e.hp.state === 'closed');
});
test('sessão: 10 tentativas falhas em 1 min pausam a sala por 15 s, sem fechar', async () => {
  const e = sessions(); let busy = 0; e.host.on('busy', () => busy++);
  for (let i = 0; i < 10; i++) {
    const [la] = linkPair(); la.send = () => {};
    const p = e.host.attach(la, {}); assert(p, 'tentativa ' + i + ' recusada cedo demais');
    la.inject(new Uint8Array([1, 1, 2, 3])); await e.step(10, 3);
  }
  assert(!e.host.closed && busy === 1, 'sala continua aberta e avisa');
  const [x] = linkPair(); assert(e.host.attach(x, {}) === null, 'em pausa recusa');
  await e.step(1000, 16);
  const [y] = linkPair(); y.send = () => {}; assert(e.host.attach(y, {}) !== null, 'depois da pausa aceita de novo');
});
test('sessão: travar na confirmação pesa 5 tentativas e 2 travadas pausam a sala (regressão da rodada 3)', async () => {
  const e = sessions(); let busy = 0; e.host.on('busy', () => busy++);
  for (let k = 0; k < 2; k++) {
    const [la, lb] = linkPair(); const hp = e.host.attach(la, {});
    const g = new SES.Session({ role: 'guest', game: G, name: 'X', now: e.clock.now, setTimeout: e.clock.setTimeout, clearTimeout: e.clock.clearTimeout, setInterval: e.clock.setInterval, clearInterval: e.clock.clearInterval });
    g.attach(lb, {}); await e.step(10, 20);
    assert(hp.state === 'confirm', 'chegou à confirmação: ' + hp.state);
    await e.step(1000, 32);                                  // nunca confirma
    assert(hp.state === 'closed'); g.close();
  }
  assert(busy === 1, 'pausou depois de 2 travadas: ' + busy);
});
test('sessão: tentativas espalhadas no tempo não pausam a sala', async () => {
  const e = sessions(); let busy = 0; e.host.on('busy', () => busy++);
  for (let i = 0; i < 20; i++) {
    const [la] = linkPair(); la.send = () => {};
    e.host.attach(la, {}); la.inject(new Uint8Array([9])); await e.step(10, 2);
    await e.step(1000, 7);
  }
  assert(busy === 0);
});
test('sessão: conexão muda perde a vaga em 3 s', async () => {
  const e = sessions(); const [la] = linkPair(); la.send = () => {};
  const p = e.host.attach(la, {}); await e.step(500, 5); assert(p.state !== 'closed');
  await e.step(500, 3); assert(p.state === 'closed', p.state);
  const [y] = linkPair(); assert(e.host.attach(y, {}) !== null);
});
test('sessão: quadro binário inválido, vazio ou enorme', async () => {
  for (const bad of [new Uint8Array(0), new Uint8Array(3000), 'texto', null]) {
    const e = await connected(); e.la.inject(bad); await e.step(10, 3);
    assert(e.hp.state === 'closed', String(bad && bad.length));
  }
});
test('sessão: bye fecha como saída do outro', async () => {
  const e = await connected(); e.hp.confirm(); e.gp.confirm(); await e.step(10, 5);
  e.gp.close('user'); await e.step(10, 5);
  const c = e.ev.host.find(x => x[0] === 'peer-closed'); assert(c && c[2] === 'peer-left', c && c[2]);
});
test('sessão: sair com quadro ainda sendo cifrado não vira erro de segurança do outro lado (regressão)', async () => {
  const e = await connected(); e.hp.confirm(); e.gp.confirm(); await e.step(10, 5);
  e.gp.send({ t: 'jogo', x: 3 }).catch(() => {}); e.gp.close('user');
  await e.step(100, 10);
  const c = e.ev.host.find(x => x[0] === 'peer-closed'); assert(c && c[2] === 'peer-left', c && c[2]);
  assert(e.ev.host.some(x => x[0] === 'message' && x[2].x === 3), 'a última mensagem chegou');
});
test('sessão: pareou e não se apresenta (só manda ping) perde a vaga em 5 s (regressão)', async () => {
  const e = sessions();
  const [la, lb] = linkPair(); const hp = e.host.attach(la, {});
  // convidado "mudo": faz o pareamento com o protocolo real mas nunca manda "hi"
  const I = new SEC.Handshake({ role: 'I' });
  let ch = null;
  lb.onmessage = async f => { const out = await I.recv(f).catch(() => null); if (out) lb.send(out); if (I.done && !ch) ch = new SEC.Channel(I.result); };
  lb.send(await I.start());
  await e.step(10, 20);
  assert(hp.state === 'hello', 'pareou: ' + hp.state);
  await e.step(1000, 6);
  assert(hp.state === 'closed', 'expirou: ' + hp.state);
  assert(e.host.peers.size === 0, 'par fechado sai do mapa');
});
test('sessão: ping antes da apresentação derruba', async () => {
  const e = sessions();
  const [la, lb] = linkPair(); const hp = e.host.attach(la, {});
  const I = new SEC.Handshake({ role: 'I' }); let ch = null;
  lb.onmessage = async f => { const out = await I.recv(f).catch(() => null); if (out) lb.send(out); if (I.done && !ch) ch = new SEC.Channel(I.result); };
  lb.send(await I.start()); await e.step(10, 20);
  lb.send(await ch.seal({ t: 'ping' })); await e.step(10, 5);
  assert(hp.state === 'closed');
});
test('sessão: nomes reservados e jogos inválidos', () => {
  throws(() => new SES.Session({ role: 'host', game: { id: 'x', players: { max: 2 }, schemas: { hi: {} } } }), 'protocol');
  throws(() => new SES.Session({ role: 'host', game: { id: 'x', players: { max: 1 }, schemas: {} } }), 'protocol');
  throws(() => new SES.Session({ role: 'rei', game: G }), 'protocol');
  assert(SES.cleanName('  \u202eAna\u0000  ') === 'Ana' && SES.cleanName('') === 'Jogador' && [...SES.cleanName('x'.repeat(50))].length === 20);
});
test('sessão: send valida o próprio esquema', async () => {
  const e = await connected(); e.hp.confirm(); e.gp.confirm(); await e.step(10, 5);
  await H.rejects(e.gp.send({ t: 'jogo', x: 99 }), 'protocol');
  await H.rejects(e.gp.send({ t: 'ok' }), 'protocol');
});

module.exports = { pair, sessions, connected };
if (require.main === module) run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

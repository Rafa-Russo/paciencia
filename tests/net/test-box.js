/* Testes da caixa de correio do convite, contra um servidor falso com as mesmas regras do worker/src/index.js.
   O Worker de verdade é testado em tests/net/worker.js. */
'use strict';
const H = require('./harness.js');
const path = require('path');
const { C, Clock, flush, linkPair, test, run, assert, rejects } = H;
const RTC = require(path.join(__dirname, '../../www/net/rtc.js'));
const BOX = require(path.join(__dirname, '../../www/net/box.js'));
const MPm = require(path.join(__dirname, '../../www/net/mp.js'));

const FP = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0')).join(':');
const fakeSdp = tag => `v=0\r\no=- ${tag} 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\nc=IN IP4 0.0.0.0\r\na=fingerprint:sha-256 ${FP}\r\na=mid:0\r\n`;
const sha = async s => C.b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', C.utf8(s))));

function server() {
  const S = { boxes: new Map(), log: [], down: false, seen: [] };
  S.fetch = async (url, o) => {
    const p = new URL(url).pathname.split('/').slice(3), id = p[0], b = S.boxes.get(id);
    S.log.push(o.method + (p[1] ? ' answer' : ''));
    if (S.down) throw new TypeError('sem rede');
    const key = o.headers.Authorization ? await sha(o.headers.Authorization.slice(7)) : null;
    S.seen.push(url, JSON.stringify(o.headers), typeof o.body === 'string' ? o.body : o.body ? Buffer.from(o.body).toString('latin1') : '');
    const R = (st, d) => new Response(d || null, { status: st });
    if (o.method === 'PUT' && !p[1]) { if (b) return R(409); S.boxes.set(id, Object.assign(JSON.parse(o.body), { answer: null })); return R(201); }
    if (o.method === 'PUT') { if (!b || b.w !== key) return R(404); if (b.answer) return R(409); b.answer = o.body; return R(201); }
    if (!b || b.r !== key) return R(404);
    if (o.method === 'DELETE') { S.boxes.delete(id); return R(204); }
    return b.answer ? R(200, b.answer) : R(204);
  };
  return S;
}
function fakeRtc() {
  const byTag = new Map(); let n = 0;
  const mk = () => { const pc = { tag: ++n, closed: false, close() { this.closed = true; } }; byTag.set(pc.tag, pc); return pc; };
  return {
    encodeCode: RTC.encodeCode, decodeCode: RTC.decodeCode,
    async makeOffer() { const pc = mk(); return { pc, dc: {}, sdp: fakeSdp(pc.tag) }; },
    async makeAnswer(offer) { const pc = mk(); pc.offerTag = +/o=- (\d+)/.exec(offer)[1]; return { pc, dc: {}, sdp: fakeSdp(pc.tag) }; },
    async applyAnswer(pc, ans) { const g = byTag.get(+/o=- (\d+)/.exec(ans)[1]); if (!g || g.offerTag !== pc.tag) throw new C.NetError('transport'); const [a, b] = linkPair(); pc.link = a; g.link = b; (g.wait || (() => {}))(); },
    opened(pc) { return pc.link ? Promise.resolve() : new Promise(res => { pc.wait = res; }); },
    link(pc) { return pc.link; },
  };
}
function env() {
  const k = Clock(), S = server(), rtc = fakeRtc();
  const timers = { now: k.now, setTimeout: k.setTimeout, clearTimeout: k.clearTimeout, setInterval: k.setInterval, clearInterval: k.clearInterval, countdownMs: 50 };
  const mp = (name, on = true) => {
    const ev = [], m = new MPm.MP({ name, rtc, timers, box: BOX.create({ url: on ? 'https://caixa.test' : '', fetch: S.fetch, timers }), onEvent: e => ev.push(e) });
    m.ev = ev; m.has = t => ev.some(e => e.type === t); return m;
  };
  const step = async (ms, n = 1) => { for (let i = 0; i < n; i++) { k.advance(ms); await flush(); } };
  return { S, mp, step };
}

test('caixa: um link só, sem colar nada, até os emojis iguais; a caixa é apagada', async () => {
  const e = env(), A = e.mp('Ana'), B = e.mp('Bia');
  const offer = await A.createInvite(); assert(A.oneLink && e.S.boxes.size === 1);
  await B.joinInvite(offer); assert(B.oneLink, 'resposta entregue pela caixa');
  await e.step(500, 12);
  assert(A.phase === 'pairing' && B.phase === 'pairing', A.phase + ' ' + B.phase);
  const s = m => m.ev.find(x => x.type === 'sas').emojis.join('');
  assert(s(A) === s(B)); assert(e.S.boxes.size === 0, 'caixa apagada');
});
test('caixa: o servidor não recebe o segredo do convite nem a resposta aberta', async () => {
  const e = env(), A = e.mp('Ana'), B = e.mp('Bia');
  const offer = await A.createInvite(), o = await RTC.decodeCode(offer, 'offer');
  const ans = await B.joinInvite(offer), all = e.S.seen.join('\n');
  for (const [n, v] of [['psk', C.b64u(o.psk)], ['id', C.b64u(o.id)], ['convite', offer], ['resposta', ans], ['PAC1', 'PAC1.']]) assert(!all.includes(v), n + ' vazou');
});
test('caixa fora do ar ao criar: o convite sai igual e usa o segundo link', async () => {
  const e = env(), A = e.mp('Ana'), B = e.mp('Bia'); e.S.down = true;
  const offer = await A.createInvite(); assert(!A.oneLink && A.phase === 'inviting');
  e.S.down = false;
  const ans = await B.joinInvite(offer); assert(!B.oneLink && B.phase === 'joining');
  await A.acceptAnswer(ans); await e.step(10, 60); assert(A.phase === 'pairing' && B.phase === 'pairing');
});
test('caixa: queda de rede no meio não perde a resposta', async () => {
  const e = env(), A = e.mp('Ana'), B = e.mp('Bia');
  await B.joinInvite(await A.createInvite());
  e.S.down = true; await e.step(2000, 5); assert(A.phase === 'inviting');
  e.S.down = false;
  // a busca volta em segundos; o pareamento anda em passos curtos (senão o relógio simulado vence os prazos antes das mensagens)
  for (let i = 0; i < 60 && A.phase !== 'pairing' && A.phase !== 'closed'; i++) { if (A.phase === 'inviting') await e.step(1000, 1); await e.step(10, 60); }
  assert(A.phase === 'pairing', A.phase);
});
test('caixa sumiu: avisa e o segundo link ainda conecta', async () => {
  const e = env(), A = e.mp('Ana'), B = e.mp('Bia');
  const offer = await A.createInvite(); e.S.boxes.clear(); await e.step(2000, 2);
  assert(A.has('box-lost') && !A.oneLink && A.phase === 'inviting');
  const ans = await B.joinInvite(offer); assert(!B.oneLink);
  await A.acceptAnswer(ans); await e.step(10, 60); assert(A.phase === 'pairing');
});
test('caixa com lixo: não derruba o convite', async () => {
  const e = env(), A = e.mp('Ana'), B = e.mp('Bia');
  const offer = await A.createInvite(); [...e.S.boxes.values()][0].answer = C.randomBytes(300);
  const ans = await B.joinInvite(offer); assert(!B.oneLink, 'caixa ocupada: convidado usa o segundo link');
  await e.step(2000, 2); assert(A.has('box-lost') && A.phase === 'inviting');
  await A.acceptAnswer(ans); await e.step(10, 60); assert(A.phase === 'pairing');
});
test('versões misturadas: um lado sem caixa continua com dois links', async () => {
  for (const [a, b] of [[true, false], [false, true]]) {
    const e = env(), A = e.mp('Ana', a), B = e.mp('Bia', b);
    const ans = await B.joinInvite(await A.createInvite()); assert(!B.oneLink);
    await A.acceptAnswer(ans); await e.step(10, 60); assert(A.phase === 'pairing' && B.phase === 'pairing');
    assert(e.S.boxes.size === 0);
  }
});
test('caixa: resposta colada à mão ganha da caixa, sem conectar duas vezes', async () => {
  const e = env(), A = e.mp('Ana'), B = e.mp('Bia');
  const ans = await B.joinInvite(await A.createInvite()); await A.acceptAnswer(ans);
  await e.step(500, 12); assert(A.phase === 'pairing' && B.phase === 'pairing' && !A.has('box-lost'));
});
test('caixa: cancelar para as consultas e apaga; abandonar gasta no máximo 200 pedidos', async () => {
  let e = env(), A = e.mp('Ana'); await A.createInvite(); A.leave(); await flush();
  assert(e.S.boxes.size === 0); let n = e.S.log.length; await e.step(4000, 5); assert(e.S.log.length === n);
  e = env(); A = e.mp('Ana'); await A.createInvite(); await e.step(1000, 610);
  assert(A.phase === 'closed'); n = e.S.log.length; console.log('     pedidos de um convite abandonado: ' + n); assert(n < 200, n);
});
test('caixa: quem só tem o convite não consegue ler', async () => {
  const S = server(), b = BOX.create({ url: 'https://caixa.test', fetch: S.fetch }), psk = C.randomBytes(32), id = C.randomBytes(16);
  const h = await b.open(psk, id), k = await BOX.keys(psk, id);
  const r = await S.fetch('https://caixa.test/v1/box/' + k.box, { method: 'GET', headers: { Authorization: 'Bearer ' + k.write } });
  assert(r.status === 404); h.stop();
  await rejects(BOX.unseal(await BOX.keys(C.randomBytes(32), id), await BOX.seal(k, 'x')), 'crypto');
});
test('endereço dos convites: autoriza o app e leva quem não tem para a entrada do site', async () => {
  const w = require('./worker-local.js')(), get = (p, x) => w.fetch(w.url + p, { headers: { Origin: '' }, ...x });
  const a = await get('/.well-known/assetlinks.json'), j = await a.json(); assert(a.status === 200 && a.headers.get('Content-Type') === 'application/json' && j[0].target.package_name === 'com.russo.paciencia' && /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(j[0].target.sha256_cert_fingerprints[0]), 'assetlinks');
  const r = await get('/j'); assert(r.status === 302 && r.headers.get('Location') === 'https://site.test/entrar.html' && !r.headers.get('Location').includes('#'), 'destino');
  assert((await get('/j', { method: 'POST' })).status === 405 && (await get('/jx')).status === 404 && (await get('/j/x')).status === 404);
  const host = new URL(/PAC_BOX_URL = '([^']+)'/.exec(require('fs').readFileSync(path.join(__dirname, '../../www/net/box-url.js'), 'utf8'))[1]).hostname, mf = require('fs').readFileSync(path.join(__dirname, '../../android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert(mf.includes(`android:scheme="https" android:host="${host}" android:path="/j"`), 'o manifesto do Android aponta para outro endereço');
});
run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

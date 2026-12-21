/* Testes da cola do multiplayer (convite, Nearby falso, partida inteira com criptografia real). */
'use strict';
const H = require('./harness.js');
const path = require('path');
const { C, SN, Clock, flush, linkPair, test, run, assert, rejects } = H;
const RTC = require(path.join(__dirname, '../../www/net/rtc.js'));
const MPm = require(path.join(__dirname, '../../www/net/mp.js'));

const FP = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0')).join(':');
const fakeSdp = (tag) => `v=0\r\no=- ${tag} 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=group:BUNDLE 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\nc=IN IP4 0.0.0.0\r\na=ice-ufrag:abcd\r\na=ice-pwd:${'x'.repeat(24)}\r\na=fingerprint:sha-256 ${FP}\r\na=setup:actpass\r\na=mid:0\r\na=sctp-port:5000\r\n`;

/* ---------- codec do convite ---------- */
test('convite: ida e volta, oferta e resposta', async () => {
  const id = C.randomBytes(16), psk = C.randomBytes(32), hR = C.randomBytes(32);
  const code = await RTC.encodeCode({ kind: 'offer', id, psk, hR, sdp: fakeSdp(1) });
  assert(/^PAC1\.[A-Za-z0-9_-]+$/.test(code) && code.length < 1200, code.length);
  const o = await RTC.decodeCode('Bora jogar! cole isto no app:\n\n' + code + '\n', 'offer');
  assert(C.equalBytes(o.id, id) && C.equalBytes(o.psk, psk) && C.equalBytes(o.hR, hR) && o.sdp === fakeSdp(1));
  const ans = await RTC.encodeCode({ kind: 'answer', id, sdp: fakeSdp(2) });
  const a = await RTC.decodeCode(ans, 'answer'); assert(C.equalBytes(a.id, id) && !a.psk);
});
test('convite: tipo trocado, dois códigos, nenhum, versão, cortado e lixo', async () => {
  const code = await RTC.encodeCode({ kind: 'offer', id: C.randomBytes(16), psk: C.randomBytes(32), hR: C.randomBytes(32), sdp: fakeSdp(1) });
  await rejects(RTC.decodeCode(code, 'answer'), 'protocol', 'tipo');
  await rejects(RTC.decodeCode(code + ' ' + code, 'offer'), 'protocol', 'dois');
  await rejects(RTC.decodeCode('oi tudo bem', 'offer'), 'protocol', 'nenhum');
  const b = C.unb64u(code.slice(5)); b[0] = 9; await rejects(RTC.decodeCode('PAC1.' + C.b64u(b)), 'version', 'versão');
  await rejects(RTC.decodeCode(code.slice(0, 60)), 'protocol', 'cortado');
  await rejects(RTC.decodeCode('PAC1.' + C.b64u(C.randomBytes(300))), undefined, 'lixo');
  await rejects(RTC.decodeCode('x'.repeat(9000)), 'protocol', 'texto enorme');
  await rejects(RTC.decodeCode(12), 'protocol');
});
test('convite: bomba de descompressão é cortada', async () => {
  const big = new Uint8Array(5 * 1024 * 1024).fill(65);
  const z = await RTC.deflate(big);
  const bin = C.concat(new Uint8Array([1, 2]), C.randomBytes(16), z);
  const s = 'PAC1.' + C.b64u(bin);
  if (s.length <= RTC.LIMITS.MAX_CODE) await rejects(RTC.decodeCode(s, 'answer'), 'protocol');
  await rejects(RTC.inflate(z, 8000), 'protocol');
});
test('convite: SDP com mídia, sem impressão digital ou com caractere estranho é recusado', () => {
  const bad = [fakeSdp(1).replace('m=application', 'm=audio'), fakeSdp(1).replace(/a=fingerprint[^\r]*\r\n/, ''), fakeSdp(1) + 'a=x:\u00e9\r\n', 'v=1\r\n' + fakeSdp(1).slice(5), fakeSdp(1) + 'a=x:' + 'y'.repeat(9000) + '\r\n'];
  for (const s of bad) H.throws(() => RTC.checkSdp(s), 'protocol');
});

/* ---------- transportes falsos ---------- */
function fakeRtc() {
  // cada "pc" guarda o próprio SDP; applyAnswer liga os dois por um par de links
  const byTag = new Map(); let n = 0;
  const mk = () => { const tag = ++n; const pc = { tag, closed: false, close() { this.closed = true; }, signalingState: 'have-local-offer' }; byTag.set(tag, pc); return pc; };
  return {
    encodeCode: RTC.encodeCode, decodeCode: RTC.decodeCode,
    async makeOffer() { const pc = mk(); return { pc, dc: {}, sdp: fakeSdp(pc.tag) }; },
    async makeAnswer(offer) { const pc = mk(); pc.offerTag = +/o=- (\d+)/.exec(offer)[1]; return { pc, dc: {}, sdp: fakeSdp(pc.tag) }; },
    async applyAnswer(pc, ans) {
      const g = byTag.get(+/o=- (\d+)/.exec(ans)[1]);
      if (!g || g.offerTag !== pc.tag) throw new C.NetError('transport', 'não casa');
      const [a, b] = linkPair(); pc.link = a; g.link = b; (g.wait || (() => {}))();
    },
    opened(pc) { return pc.link ? Promise.resolve() : new Promise((res) => { pc.wait = res; }); },
    link(pc) { return pc.link; },
  };
}
function env() {
  const clock = Clock();
  const timers = { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval, countdownMs: 50 };
  const step = async (ms = 10, k = 1) => { for (let i = 0; i < k; i++) { clock.advance(ms); await flush(); } };
  return { clock, timers, step };
}
function mp(e, name, extra = {}) {
  const ev = [];
  const m = new MPm.MP(Object.assign({ name, timers: e.timers, onEvent: x => ev.push(x) }, extra));
  m.ev = ev; m.gev = []; m.onGame = x => m.gev.push(x);
  return m;
}
const last = (m, type) => [...m.ev].reverse().find(x => x.type === type);

test('convite de ponta a ponta: pareia, confirma emojis e joga uma partida inteira', async () => {
  const e = env(), rtc = fakeRtc();
  const A = mp(e, 'Ana', { rtc }), B = mp(e, 'Bia', { rtc });
  const offer = await A.createInvite(); assert(A.phase === 'inviting');
  const answer = await B.joinInvite('olha: ' + offer); assert(B.phase === 'joining');
  await A.acceptAnswer(answer);
  await e.step(10, 20);
  assert(A.phase === 'pairing' && B.phase === 'pairing', A.phase + ' ' + B.phase);
  const sa = last(A, 'sas'), sb = last(B, 'sas');
  assert(sa.emojis.join('') === sb.emojis.join('') && sa.name === 'Bia' && sb.name === 'Ana');
  A.confirm(); B.confirm(); await e.step(10, 10);
  assert(A.phase === 'playing' && B.phase === 'playing');
  const h = last(A, 'start').ctl, g = last(B, 'start').ctl;
  for (let i = 0; i < 40 && !(h.phase === 'play' && g.phase === 'play'); i++) await e.step(20);
  assert(h.phase === 'play' && g.phase === 'play', h.phase + g.phase);
  for (let i = 0; i < 6000 && !(h.phase === 'over' && g.phase === 'over'); i++) {
    if (i % 3 === 0) { const ms = h.legal(); if (ms.length) h.play(ms[0].slot, ms[0].pile); else h.ready(); }
    if (i % 4 === 1 && g.phase === 'play') { const ms = g.legal(); if (ms.length) g.play(ms[0].slot, ms[0].pile); else g.ready(); }
    await e.step(15);
  }
  assert(h.phase === 'over' && g.phase === 'over', 'terminou: ' + h.phase + g.phase);
  assert(SN.hash(h.st) === SN.hash(g.st));
  B.leave(); await e.step(100, 10);
  assert(A.phase === 'closed' && last(A, 'closed').code === 'peer-left', A.phase + ' ' + (last(A, 'closed') || {}).code);
});
test('convite: resposta de outro convite é recusada e 5 erros matam o convite', async () => {
  const e = env(), rtc = fakeRtc();
  const A = mp(e, 'Ana', { rtc }), X = mp(e, 'X', { rtc }), B = mp(e, 'Bia', { rtc });
  const offerX = await X.createInvite(); await A.createInvite();
  const wrong = await B.joinInvite(offerX);
  for (let i = 0; i < 4; i++) { await rejects(A.acceptAnswer(wrong), 'protocol'); assert(A.phase === 'inviting'); }
  await rejects(A.acceptAnswer('lixo'), 'protocol'); assert(A.phase === 'closed');
});
test('convite: convidado não pode colar a própria resposta nem convite velho depois de usado', async () => {
  const e = env(), rtc = fakeRtc();
  const A = mp(e, 'Ana', { rtc }), B = mp(e, 'Bia', { rtc });
  const offer = await A.createInvite();
  await rejects(A.acceptAnswer(offer), 'protocol', 'colou o próprio convite');
  const ans = await B.joinInvite(offer); await A.acceptAnswer(ans); await e.step(10, 10);
  await rejects(A.acceptAnswer(ans), 'protocol', 'reusar resposta');
});
test('convite expira em 10 minutos', async () => {
  const e = env(), rtc = fakeRtc(); const A = mp(e, 'Ana', { rtc });
  await A.createInvite(); await e.step(60000, 11);
  assert(A.phase === 'closed' && last(A, 'closed').code === 'timeout');
});
test('convite com psk vazado: intruso pareia mas emojis não ajudam o intermediário; anfitrião recusa e encerra', async () => {
  const e = env(), rtc = fakeRtc();
  const A = mp(e, 'Ana', { rtc }), Mallory = mp(e, 'Bia', { rtc });
  const offer = await A.createInvite();
  const ans = await Mallory.joinInvite(offer); await A.acceptAnswer(ans); await e.step(10, 20);
  assert(A.phase === 'pairing'); A.refuse(); await e.step(10, 5);
  assert(A.phase === 'closed');
});

/* ---------- Nearby falso ---------- */
function fakeNearby() {
  const hosts = new Map();       // id -> host handler
  let n = 0;
  return {
    hosts,
    async host(o) { const id = 'h' + (++n); hosts.set(id, o); return { stop: async () => { hosts.delete(id); } }; },
    async discover(o) {
      return {
        stop: async () => {},
        connect: async (id) => { const h = hosts.get(id); if (!h) throw new C.NetError('transport', 'sumiu'); const [a, b] = linkPair(); h.onLink(a); o.onLink(b); },
        list: () => [...hosts.keys()],
      };
    },
    stop: async () => {},
  };
}
test('Nearby: segundo convidado é recusado enquanto o primeiro está na sala', async () => {
  const e = env(), nb = fakeNearby();
  const A = mp(e, 'Ana', { nearby: nb }), B = mp(e, 'Bia', { nearby: nb }), Cc = mp(e, 'Caio', { nearby: nb });
  await A.hostNearby(); const hid = [...nb.hosts.keys()][0];
  await B.discoverNearby(); await Cc.discoverNearby();
  await B.connectNearby(hid); await e.step(10, 20);
  assert(A.phase === 'pairing' && B.phase === 'pairing');
  await Cc.connectNearby(hid); await e.step(10, 20);
  assert(Cc.phase !== 'pairing' && Cc.phase !== 'playing', 'terceiro não pode parear: ' + Cc.phase);
  assert(A.session.live().length === 1);
});
test('Nearby: anfitrião recusa emojis e a sala reabre para outra pessoa', async () => {
  const e = env(), nb = fakeNearby();
  const A = mp(e, 'Ana', { nearby: nb }), M = mp(e, 'Intruso', { nearby: nb }), B = mp(e, 'Bia', { nearby: nb });
  await A.hostNearby(); let hid = [...nb.hosts.keys()][0];
  await M.discoverNearby(); await M.connectNearby(hid); await e.step(10, 20);
  assert(A.phase === 'pairing'); A.refuse(); await e.step(10, 20);
  assert(A.phase === 'hosting', 'reabriu: ' + A.phase);
  hid = [...nb.hosts.keys()][0];
  await B.discoverNearby(); await B.connectNearby(hid); await e.step(10, 20);
  assert(A.phase === 'pairing' && last(A, 'sas').name === 'Bia');
  A.confirm(); B.confirm(); await e.step(10, 10);
  assert(A.phase === 'playing' && B.phase === 'playing');
});
test('ações fora de hora lançam erro e não mudam a fase', async () => {
  const e = env(); const A = mp(e, 'Ana', { rtc: fakeRtc(), nearby: fakeNearby() });
  await rejects(A.acceptAnswer('x'), 'protocol'); await rejects(A.connectNearby('h1'), 'protocol');
  assert(A.phase === 'idle');
  await A.createInvite(); await rejects(A.hostNearby(), 'protocol'); await rejects(A.joinInvite('x'), 'protocol');
});

if (require.main === module) run(process.argv[2]).then(f => process.exit(f ? 1 : 0));

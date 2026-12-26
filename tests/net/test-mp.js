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

test('convite: só mDNS do WebRTC e IP público em srflx passam (regressão da varredura, rodadas 1 e 2)', () => {
  const base = fakeSdp(1);
  const cand = (addr, port, extra = 'udp', typ = 'host') => `a=candidate:1 1 ${extra} 2122260223 ${addr} ${port} typ ${typ} generation 0\r\n`;
  const uuid = i => `0f2d3c4b-1a2b-4c3d-8e9f-0011223344${String(i).padStart(2, '0')}.local`;
  const bad = [
    cand('127.0.0.1', 5000), cand('0.0.0.0', 5000), cand('224.0.0.1', 5000), cand('169.254.1.1', 5000), cand('::1', 5000), cand('fe80::1', 5000),
    cand('192.168.0.5', 50000), cand('10.0.0.1', 50000), cand('172.20.1.1', 50000), cand('100.64.0.1', 50000),     // rede local / CGNAT em host
    cand('192.168.0.5', 50000, 'udp', 'srflx'), cand('10.1.1.1', 50000, 'udp', 'srflx'), cand('100.100.1.1', 50000, 'udp', 'srflx'),
    cand('203.0.113.7', 40000, 'udp', 'srflx'), cand('8.8.8.8', 40000),                                          // documentação; IP em host
    cand('0:0:0:0:0:0:0:1', 5000, 'udp', 'srflx'), cand('::ffff:7f00:1', 5000, 'udp', 'srflx'), cand('::ffff:a9fe:a9fe', 5000, 'udp', 'srflx'),
    cand('64:ff9b::7f00:1', 5000, 'udp', 'srflx'), cand('fec0::1', 5000, 'udp', 'srflx'), cand('fc00::1', 5000, 'udp', 'srflx'),
    cand('2002:7f00:1::1', 5000, 'udp', 'srflx'), cand('2001:db8::1', 5000, 'udp', 'srflx'), cand('2001:0:4136:e378::1', 5000, 'udp', 'srflx'),
    cand('8.8.8.8', 53, 'udp', 'srflx'), cand('8.8.8.8', 5000, 'tcp', 'srflx'), cand('8.8.8.8', 5000, 'udp', 'relay'), cand('8.8.8.8', 5000, 'udp', 'prflx'),
    cand('evil.example', 5000), cand('aaaa.local', 5000), cand('999.1.1.1', 5000, 'udp', 'srflx'), cand('08.8.8.8', 5000, 'udp', 'srflx'),
  ];
  const good = [cand(uuid(1), 54000), cand(uuid(2), 54001), cand('8.8.4.4', 50001, 'udp', 'srflx'), cand('2800:3f0:4001::1', 50002, 'udp', 'srflx'), cand('1.1.1.1', 50003, 'udp', 'srflx')];
  const out = RTC.checkSdp(base + bad.join('') + good.join(''));
  const kept = out.split('\r\n').filter(l => l.startsWith('a=candidate:'));
  assert(kept.length === 4, 'ficaram ' + kept.length + ': ' + kept.join(' | '));
  assert(kept.some(l => l.includes(uuid(1))) && kept.some(l => l.includes('8.8.4.4')) && kept.some(l => l.includes('2800:3f0')), 'os bons ficaram');
  assert(!kept.some(l => l.includes('1.1.1.1')), 'no máximo 2 srflx');
  const many = RTC.checkSdp(base + Array.from({ length: 20 }, (_, i) => cand(uuid(i), 50000 + i)).join(''));
  assert(many.split('\r\n').filter(l => l.startsWith('a=candidate:')).length === 6, 'no máximo 6 no total');
  H.throws(() => RTC.checkSdp(base + 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'), 'protocol', 'duas seções');
});
test('convite: candidato escondido atrás de quebra de linha solta é recusado (regressão da rodada 3)', () => {
  const base = fakeSdp(1);
  for (const sneaky of ['a=x:1\na=candidate:1 1 udp 1 192.168.1.50 50000 typ host', 'a=x:1\ra=candidate:1 1 udp 1 127.0.0.1 50000 typ host',
    'a=mid:0\n\na=candidate:1 1 udp 1 10.0.0.1 50000 typ host'])
    H.throws(() => RTC.checkSdp(base + sneaky + '\r\n'), 'protocol', JSON.stringify(sneaky));
  for (const odd of [' a=candidate:1 1 udp 1 192.168.1.50 50000 typ host', 'A=candidate:1 1 udp 1 192.168.1.50 50000 typ host'])
    H.throws(() => RTC.checkSdp(base + odd + '\r\n'), 'protocol', 'linha fora do formato: ' + odd);
  const out = RTC.checkSdp(base + 'a=x-candidate:1 1 udp 1 192.168.1.50 50000 typ host\r\na=Candidate:1 1 udp 1 192.168.1.50 50000 typ host\r\n');
  assert(!/192\.168/.test(out), 'menção a candidato fora do formato exato é descartada');
});
test('convite: ajustes da revisão do filtro (rodada 3b)', () => {
  const base = fakeSdp(1);
  const cand = (addr, typ = 'srflx') => `a=candidate:1 1 udp 2122260223 ${addr} 50000 typ ${typ} generation 0\r\n`;
  H.throws(() => RTC.checkSdp(base.replace('webrtc-datachannel', 'candidate')), 'protocol', 'm= com "candidate"');
  for (const a of ['2001:2::1', '2001:10::1', '2001:20::1', '3fff::1', '192.88.99.1']) {
    const out = RTC.checkSdp(base + cand(a));
    assert(!out.includes(a), 'faixa não roteável passou: ' + a);
  }
  const up = RTC.checkSdp(base + cand('1F0E2D3C-1A2B-4C3D-8E9F-A5B4C3D2E1F0.LOCAL', 'host'));
  assert(!/\.LOCAL/.test(up), 'mDNS em maiúsculas recusado');
});
test('convite: vencido ou com data no futuro é recusado por quem recebe', async () => {
  const mk = now => RTC.encodeCode({ kind: 'offer', id: C.randomBytes(16), psk: C.randomBytes(32), hR: C.randomBytes(32), sdp: fakeSdp(1), now });
  const t0 = Date.now();
  await rejects(RTC.decodeCode(await mk(t0 - 16 * 60000), 'offer'), 'expired', 'velho');
  await rejects(RTC.decodeCode(await mk(t0 + 11 * 60000), 'offer'), 'expired', 'futuro');
  assert((await RTC.decodeCode(await mk(t0 - 60000), 'offer')).kind === 'offer');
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
/** Liga A (convida) e B (entra) até os emojis. */
async function meet(A, B, e) { const o = await A.createInvite(), a = await B.joinInvite(o); await A.acceptAnswer(a); await e.step(10, 20); }
test('21 a dois: quem entra não escolhe o jogo, descobre pelo anfitrião, e a partida anda', async () => {
  const e = env(), rtc = fakeRtc(), A = mp(e, 'Ana', { rtc, game: '21' }), B = mp(e, 'Bia', { rtc });
  await meet(A, B, e);
  assert(last(A, 'sas').game === '21' && last(B, 'sas').game === '21' && last(A, 'sas').name === 'Bia'); assert(last(A, 'sas').emojis.join() === last(B, 'sas').emojis.join());
  A.confirm(); B.confirm(); await e.step(10, 10);
  const h = last(A, 'start').ctl, g = last(B, 'start').ctl; assert(last(B, 'start').game === '21');
  const go = async f => { for (let i = 0; i < 400 && !f(); i++) await e.step(100); return f(); };
  for (let k = 1; k <= 2; k++) {
    assert(await go(() => h.phase === 'bet' && g.phase === 'bet'), h.phase + g.phase); h.bet(100); g.bet(20);
    assert(await go(() => { for (const p of [h, g]) if (p.can().stand) p.act('stand'); return h.phase === 'done' && g.phase === 'done'; }), h.phase + g.phase);
    assert(JSON.stringify(h.seats) === JSON.stringify(g.seats) && h.hand === k);
  }
  B.leave(); await e.step(100, 10); assert(last(A, 'closed').code === 'peer-left');
});
test('versões: app antigo (só Speed) joga Speed com o novo nos dois sentidos, e não entra no 21', async () => {
  const old = m => { const f = m._newSession.bind(m); m._newSession = r => { const s = f(r); s.games = [s.game]; return s; }; return m; };
  for (const [ga, gb, oldA, oldB, good] of [['speed', 'speed', true, false, true], ['speed', 'speed', false, true, true], ['21', 'speed', false, true, false]]) {
    const e = env(), rtc = fakeRtc(), A = mp(e, 'Ana', { rtc, game: ga }), B = mp(e, 'Bia', { rtc, game: gb });
    if (oldA) old(A); if (oldB) old(B); await meet(A, B, e);
    if (good) assert(A.phase === 'pairing' && B.phase === 'pairing' && last(B, 'sas').game === 'speed', A.phase + B.phase);
    else assert(A.phase === 'closed' && B.phase === 'closed', A.phase + B.phase);
    A.leave(); B.leave(); await e.step(10, 5);
  }
});
test('jogo desconhecido vira Speed só para quem cria, nunca chega à rede', () => { const e = env(), m = mp(e, 'Ana', { game: '__proto__' }); assert(m.game.id === 'speed'); });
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
test('convite: quem tem o código adulterado (psk trocado) não pareia com o anfitrião (regressão do psk zerado)', async () => {
  const e = env(), rtc = fakeRtc();
  const A = mp(e, 'Ana', { rtc }), M = mp(e, 'Intruso', { rtc });
  const offer = await A.createInvite();
  const o = await RTC.decodeCode(offer, 'offer');
  const forged = await RTC.encodeCode({ kind: 'offer', id: o.id, psk: C.randomBytes(32), hR: o.hR, sdp: o.sdp });
  const ans = await M.joinInvite(forged); await A.acceptAnswer(ans); await e.step(10, 20);
  assert(A.phase === 'closed' && M.phase === 'closed', A.phase + ' ' + M.phase);
  assert(last(M, 'closed').code === 'crypto', 'intruso falha na confirmação de chave: ' + last(M, 'closed').code);
  assert(!A.ev.some(x => x.type === 'sas') && !M.ev.some(x => x.type === 'sas'), 'não pode chegar aos emojis');
});
test('convite: dois toques em "Conectar" não derrubam a conexão (regressão)', async () => {
  const e = env(), rtc = fakeRtc();
  const A = mp(e, 'Ana', { rtc }), B = mp(e, 'Bia', { rtc });
  const ans = await B.joinInvite(await A.createInvite());
  const p1 = A.acceptAnswer(ans), p2 = A.acceptAnswer(ans).then(() => null, e => e);
  await p1; const e2 = await p2; assert(e2 && e2.code === 'protocol', 'segundo toque recusado');
  await e.step(10, 20);
  assert(A.phase === 'pairing' && B.phase === 'pairing', A.phase + ' ' + B.phase);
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

/* ---------- ponte Nearby com plugin falso ---------- */
const NB = require(path.join(__dirname, '../../www/net/nearby.js'));
function fakePlugin() {
  const calls = []; let listener = null;
  const P = {
    calls, emit: e => listener && listener(e),
    addListener: (n, f) => { listener = f; return Promise.resolve({ remove() {} }); },
    status: async () => ({ playServices: true, permissions: true, bluetooth: true }),
    requestPerms: async () => ({ granted: true }),
    startHost: async a => { calls.push(['host', a]); }, startDiscovery: async a => { calls.push(['disc', a]); },
    connect: async a => { calls.push(['connect', a.id]); }, send: async a => { calls.push(['send', a.id]); },
    disconnect: async a => { calls.push(['disconnect', a.id]); }, stop: async () => { calls.push(['stop']); },
  };
  return P;
}
test('Nearby: convidado só aceita a conexão que pediu e é avisado quando a sala recusa', async () => {
  const P = fakePlugin(); NB._setPlugin(P);
  const links = []; let failed = 0, rooms = [];
  const d = await NB.discover({ name: 'Bia', onLink: l => links.push(l), onRooms: r => { rooms = r; }, onFailed: () => failed++ });
  P.emit({ type: 'found', id: 'A1', name: 'Ana' }); P.emit({ type: 'found', id: 'X9', name: '<b>x</b>' });
  assert(rooms.length === 2);
  P.emit({ type: 'connected', id: 'X9' });
  assert(links.length === 0 && P.calls.some(c => c[0] === 'disconnect' && c[1] === 'X9'), 'conexão não pedida derrubada');
  await d.connect('A1'); P.emit({ type: 'failed', id: 'A1' });
  assert(failed === 1, 'recusa avisada');
  await d.connect('A1'); P.emit({ type: 'connected', id: 'A1' });
  assert(links.length === 1);
  P.emit({ type: 'data', id: 'A1', data: '!!!' }); await flush(1);
  assert(P.calls.some(c => c[0] === 'disconnect' && c[1] === 'A1'), 'dado inválido derruba');
  await d.stop();
});
test('Nearby: "parar" atrasado da tentativa anterior não derruba a busca nova (regressão)', async () => {
  const P = fakePlugin(); NB._setPlugin(P);
  const h = await NB.host({ name: 'Ana', maxPeers: 1, onLink: () => {} });
  const old = h.stop();                                   // cancelou a sala...
  const d = await NB.discover({ name: 'Ana', onLink: () => {}, onRooms: () => {} });   // ...e já foi procurar
  await old;
  const stops = P.calls.filter(c => c[0] === 'stop').length;
  const order = P.calls.map(c => c[0]).join(',');
  assert(/host,stop,disc/.test(order) && stops === 1, 'ordem: ' + order);
  let rooms = 0; const d2 = d; P.emit({ type: 'found', id: 'Z', name: 'Zé' });
  await d2.stop(); void rooms;
});
test('Nearby: app em segundo plano avisa e a sala fecha', async () => {
  const P = fakePlugin(); NB._setPlugin(P);
  let stopped = 0;
  await NB.host({ name: 'Ana', maxPeers: 1, onLink: () => {}, onStopped: () => stopped++ });
  P.emit({ type: 'stopped' }); assert(stopped === 1);
  await NB.stop();
});

test('Nearby: pede permissão e Bluetooth na hora, e diz o que faltou', async () => {
  const mk = (st, over) => { const P = Object.assign(fakePlugin(), { status: async () => st, enableBluetooth: async () => { st.bluetooth = true; return { enabled: true }; } }, over || {}); NB._setPlugin(P); return NB.prepare(); };
  const base = o => Object.assign({ playServices: true, permissions: true, bluetooth: true, location: true }, o);
  assert(await mk(base()) === 'ok');
  assert(await mk(base({ bluetooth: false })) === 'ok', 'ligou pelo pedido do sistema');
  assert(await mk(base({ bluetooth: false }), { enableBluetooth: async () => ({ enabled: false }) }) === 'bt-off');
  assert(await mk(base({ permissions: false }), { requestPerms: async () => ({ granted: false }) }) === 'denied');
  assert(await mk(base({ location: false })) === 'loc-off');
  assert(await mk(base({ playServices: false })) === 'no-play');
});
test('Nearby: o código do erro do Android chega à tela', async () => {
  const e = env(), P = fakePlugin(); P.startHost = P.startDiscovery = async () => { throw Object.assign(new Error('x'), { code: 'NB_8034' }); };
  NB._setPlugin(P);
  for (const go of ['hostNearby', 'discoverNearby']) {
    const A = mp(e, 'Ana', { nearby: NB }); await rejects(A[go](), 'transport');
    assert(last(A, 'closed').detail === '8034', go);
  }
});

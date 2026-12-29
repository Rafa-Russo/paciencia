/* Lista de amigos: adiciona uma vez por link ou QR; depois, convidar é tocar no nome. Sem conta e sem senha.

   Cada app tem um CORREIO no Worker (código e chave de dono sorteados). Cada amigo recebe uma chave de escrita só dele,
   que dá para cortar. O conteúdo vai cifrado com uma chave que só os dois têm: o Worker não lê nada nem sabe nomes.

   ADICIONAR. A = quem mostra o link, B = quem abre.
     link  "PAC3." + base64url( 03 | correio de A(16) | nº da chave(16) | chave de escrita de uma vez só(32) | eA(65) | promessa(16) | hora(4) )
     B->A  eB(65) + cifra{ nome, correio de B, chave de escrita para A }        no correio de A, com a chave de uma vez
     A->B  cifra{ nome, correio de A, chave de escrita para B, rA }              no correio de B
     K = HKDF( ECDH(eA, eB), sal = SHA-256(link) ).  Emojis = SHA-256( K, eA, eB, rA ).
   A promessa é SHA-256(rA, eA): quem estiver no meio precisa escolher as próprias chaves antes de conhecer rA, então não consegue
   procurar uma combinação que dê os mesmos emojis. Só depois de a pessoa conferir os emojis o amigo pode convidar e ser convidado.

   CONVITE: { jogo, código do convite, hora } cifrado para o amigo. Vale 10 minutos. O código é o mesmo que iria no link. */
(function (root) {
  'use strict';
  const node = typeof require !== 'undefined';
  const C = root.PacNetCore || (node ? require('./core.js') : null);
  const SES = root.PacNetSession || (node ? require('./session.js') : null);
  const { NetError, V, concat, utf8, b64u, unb64u, randomBytes, equalBytes } = C;
  const MAX = 50, LINK_S = 24 * 3600, INVITE_S = 11 * 60, L = 'pac-amigo/1 ';
  const S = () => root.crypto.subtle, sha = async b => new Uint8Array(await S().digest('SHA-256', b)), hash = async s => b64u(await sha(utf8(s)));
  const now = () => Math.floor(Date.now() / 1000), rnd = n => b64u(randomBytes(n));
  const card = { n: V.str(20), b: V.str(22, /^[A-Za-z0-9_-]{22}$/), k: V.str(22, /^[A-Za-z0-9_-]{22}$/), t: V.str(43, /^[A-Za-z0-9_-]{43}$/) };
  const CARD_B = V.obj(card), CARD_A = V.obj({ ...card, r: V.bytes(16) });
  const INVITE = V.obj({ g: V.oneOf('speed', '21', 'truco', 'poker'), c: V.str(2400, /^PAC[12]\.[A-Za-z0-9_-]+$/), s: V.int(0, 2 ** 40), q: V.str(11, /^[A-Za-z0-9_-]{11}$/) });
  const clean = s => SES.cleanName(s);

  async function derive(K, info, n) { const k = await S().importKey('raw', K, 'HKDF', false, ['deriveBits']); return new Uint8Array(await S().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8(L + info) }, k, (n || 32) * 8)); }
  const aes = async (K, info) => S().importKey('raw', await derive(K, info), 'AES-GCM', false, ['encrypt', 'decrypt']);
  async function seal(k, box, obj) { const iv = randomBytes(12); return concat(iv, new Uint8Array(await S().encrypt({ name: 'AES-GCM', iv, additionalData: utf8(box) }, k, utf8(JSON.stringify(obj))))); }
  async function open(k, box, b) {
    if (b.length < 29) throw new NetError('protocol', 'recado curto');
    let p; try { p = new Uint8Array(await S().decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: utf8(box) }, k, b.slice(12))); } catch (e) { throw new NetError('crypto', 'recado não abre'); }
    return C.parseJson(p, 3000);
  }
  async function pairKey(priv, pub, link) {
    let p; try { p = await S().importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, false, []); } catch (e) { throw new NetError('crypto', 'chave inválida'); }
    const z = await S().deriveBits({ name: 'ECDH', public: p }, priv, 256), k = await S().importKey('raw', z, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await S().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: await sha(link), info: utf8(L + 'chave') }, k, 256));
  }
  const promise = async (r, eA) => (await sha(concat(utf8(L + 'promessa '), r, eA))).slice(0, 16);
  async function emojis(K, eA, eB, r) { const h = await sha(concat(utf8(L + 'emojis '), K, eA, eB, r)), v = (h[0] << 16) | (h[1] << 8) | h[2]; return [18, 12, 6, 0].map(b => (v >> b) & 63); }

  function readLink(text) {
    const all = (typeof text === 'string' && text.length < 9000 && text.match(/PAC3\.[A-Za-z0-9_-]+/g)) || []; if (all.length !== 1) throw new NetError('protocol', 'nenhum convite de amizade no texto');
    const b = unb64u(all[0].slice(5), 150); if (b.length !== 150 || b[0] !== 3) throw new NetError('version', 'convite de outra versão');
    let o = 1; const take = n => b.slice(o, o += n), out = { raw: b, box: b64u(take(16)), kid: b64u(take(16)), tok: b64u(take(32)), eA: take(65), promise: take(16) }, age = now() - new DataView(b.buffer, 146, 4).getUint32(0);
    if (age > LINK_S || age < -600) throw new NetError('expired', 'convite vencido'); return out;
  }

  /* gravação: { v, box, own, made, list: [...], adds: [...], cuts: [...] } */
  const s = (v, re, n) => typeof v === 'string' && v.length <= n && re.test(v), B = /^[A-Za-z0-9_-]+$/;
  function load(text) {
    let d = null; try { d = JSON.parse(text); } catch (e) { /* começa do zero */ }
    if (!d || d.v !== 1 || !s(d.box, B, 22) || !s(d.own, B, 43)) return { v: 1, box: rnd(16), own: rnd(32), made: false, list: [], adds: [], cuts: [], redo: [] };
    const okF = f => f && s(f.id, B, 22) && typeof f.name === 'string' && s(f.key, B, 43) && ['wait', 'check', 'ok'].includes(f.st) && s(f.mine, B, 22) && s(f.mt, B, 43);
    return { v: 1, box: d.box, own: d.own, made: d.made === true, list: (Array.isArray(d.list) ? d.list : []).filter(okF).slice(0, MAX), adds: (Array.isArray(d.adds) ? d.adds : []).filter(a => a && typeof a.jwk === 'object').slice(-5), cuts: (Array.isArray(d.cuts) ? d.cuts : []).filter(k => s(k, B, 22)).slice(0, 64), redo: (Array.isArray(d.redo) ? d.redo : []).filter(k => s(k, B, 22)).slice(0, 64) };
  }

  /** o: { box (PacBox.create), read() -> texto, write(texto), name() -> meu nome, onEvent(e) } */
  class Friends {
    constructor(o) { this.o = o; this.d = load(o.read()); this.q = C.serial(); this.seen = new Set(); }
    _emit(e) { try { this.o.onEvent(e); } catch (x) { if (typeof console !== 'undefined') console.error('[amigos]', x); } }
    _save() { this.o.write(JSON.stringify(this.d)); }
    _call(m, p, body, key) { return this.o.box.ask(m, p, key || this.d.own, body); }
    async _mail(last) {
      if (!this.o.box.enabled) throw new NetError('unsupported', 'sem correio'); if (this.d.made) return; const r = await this._call('PUT', 'mail/' + this.d.box);
      if (r.status === 409) { Object.assign(this.d, { box: rnd(16), own: rnd(32), list: [], adds: [], cuts: [], redo: [] }); this._save(); this._emit({ type: 'list' }); this._emit({ type: 'lost' }); if (last) throw new NetError('transport', 'correio recusado'); return this._mail(true); }      // outro ficou com o endereço depois de meses sem uso
      if (r.status !== 201) throw new NetError('transport', 'correio não criado: ' + r.status); this.d.made = true; this._save();
    }
    /** O correio sumiu por falta de uso: refaz, com as mesmas chaves dos amigos, uma a uma (o que falhar fica para a próxima). */
    async _again() { this.d.made = false; this.d.redo = this.d.list.map(f => f.mine); this.seen.clear(); this._save(); await this._redo(); }
    async _redo() { if (this.d.redo.length) await this._mail(); for (const k of this.d.redo.slice()) { const f = this.d.list.find(x => x.mine === k); if (f) await this._allow(k, f.mt); this.d.redo = this.d.redo.filter(x => x !== k); this._save(); } }
    async _allow(kid, tok, once, last) {
      const r = await this._call('PUT', `mail/${this.d.box}/key/${kid}`, JSON.stringify({ w: await hash(tok), once: !!once }));
      if (r.status === 404 && !last) { this.d.made = false; this.d.redo = this.d.list.map(f => f.mine); this._save(); await this._mail(); return this._allow(kid, tok, once, true); }
      if (r.status !== 201) throw new NetError(r.status === 413 ? 'full' : 'transport', 'chave não criada: ' + r.status);
    }
    async _post(f, bytes, long) { const r = await this._call('PUT', `mail/${f.box}/msg/${f.kid}${long ? '?t=c' : ''}`, bytes, f.tok); if (r.status !== 201) throw new NetError(r.status === 404 ? 'gone' : 'transport', 'recado não entregue: ' + r.status); }
    get list() { return this.d.list.map(f => ({ id: f.id, name: f.name, st: f.st, emojis: f.sas ? f.sas.map(i => C.EMOJI[i]) : null })); }
    /** Precisa olhar o correio? Quem não tem amigo nem convite aberto não gasta pedido nenhum. */
    get active() { return this.d.made && (this.d.list.length > 0 || this.d.adds.length > 0 || this.d.cuts.length > 0); }

    /** Link para adicionar alguém. Serve uma vez, por 24 horas. */
    link() {
      return this.q(async () => {
        if (this.d.list.length >= MAX) throw new NetError('full', 'lista cheia'); await this._mail();
        const kp = await S().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), eA = new Uint8Array(await S().exportKey('raw', kp.publicKey)), r = randomBytes(16), kid = rnd(16), tok = rnd(32), mine = rnd(16), mtok = rnd(32);
        await this._allow(kid, tok, true);
        const t = new Uint8Array(4); new DataView(t.buffer).setUint32(0, now()); const raw = concat(new Uint8Array([3]), unb64u(this.d.box), unb64u(kid), unb64u(tok), eA, await promise(r, eA), t);
        this.d.adds = this.d.adds.filter(a => now() - a.t < LINK_S).slice(-4); this.d.adds.push({ kid, jwk: await S().exportKey('jwk', kp.privateKey), eA: b64u(eA), r: b64u(r), raw: b64u(raw), mine, mtok, t: now() }); this._save();
        return 'PAC3.' + b64u(raw);
      });
    }
    /** Abri o link de alguém. */
    accept(text) {
      return this.q(async () => {
        const x = readLink(text); if (x.box === this.d.box) throw new NetError('user', 'é o seu próprio link'); if (this.d.list.some(f => f.box === x.box)) throw new NetError('dup', 'já está na lista'); if (this.d.list.length >= MAX) throw new NetError('full', 'lista cheia'); await this._mail();
        const kp = await S().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']), eB = new Uint8Array(await S().exportKey('raw', kp.publicKey)), K = await pairKey(kp.privateKey, x.eA, x.raw), mine = rnd(16), mtok = rnd(32);
        await this._allow(mine, mtok);
        const body = concat(eB, await seal(await aes(K, 'B>A'), x.box, { n: clean(this.o.name()), b: this.d.box, k: mine, t: mtok }));
        try { await this._post({ box: x.box, kid: x.kid, tok: x.tok }, body, true); } catch (e) { this.d.cuts.push(mine); this._save(); if (e.code === 'gone') throw new NetError('expired', 'convite já usado'); throw e; }
        const f = { id: rnd(8), name: '', key: b64u(K), st: 'wait', mine, mt: mtok, eA: b64u(x.eA), eB: b64u(eB), pr: b64u(x.promise), box: x.box, t: now() }; this.d.list.push(f); this._save(); this._emit({ type: 'list' }); return f.id;
      });
    }
    /** Os emojis batem: agora é amigo. */
    confirm(id) {
      const f = this.d.list.find(x => x.id === id); if (!f || f.st !== 'check') return false; f.st = 'ok'; delete f.sas;
      this._save(); this._emit({ type: 'list' }); return true;
    }
    remove(id) { const f = this.d.list.find(x => x.id === id); if (!f) return false; this.d.list = this.d.list.filter(x => x !== f); this.d.cuts.push(f.mine); this._save(); this._emit({ type: 'list' }); this.q(() => this._cut()).catch(() => {}); return true; }
    async _cut() { for (const k of this.d.cuts.slice()) { const r = await this._call('DELETE', `mail/${this.d.box}/key/${k}`); if (r.status === 204 || r.status === 404) { this.d.cuts = this.d.cuts.filter(x => x !== k); this._save(); } } }

    /** Convida um amigo: `code` é o convite que iria no link. */
    invite(id, game, code) {
      return this.q(async () => { const f = this.d.list.find(x => x.id === id && x.st === 'ok'); if (!f) throw new NetError('gone', 'não é amigo'); await this._post(f, await seal(await aes(unb64u(f.key), 'convite ' + this.d.box), f.box, { g: game, c: code, s: now(), q: rnd(8) })); });
    }
    /** Chaves para os amigos se reconhecerem na mesa. */
    async keys() { const out = []; for (const f of this.d.list) if (f.st === 'ok') out.push({ id: f.box, key: await derive(unb64u(f.key), 'mesa') }); return out; }

    /** Olha o correio. */
    poll() {
      return this.q(async () => {
        if (!this.active) return; if (this.d.cuts.length) await this._cut(); if (this.d.redo.length) await this._redo();
        const r = await this._call('GET', 'mail/' + this.d.box); if (r.status === 404) { await this._again(); return; }
        if (r.status !== 200) return;
        let l = []; try { l = JSON.parse(C.fromUtf8(r.data)); } catch (e) { return; }
        for (const m of Array.isArray(l) ? l.slice(0, 200) : []) {
          if (!m || !Number.isInteger(m.i) || typeof m.k !== 'string' || typeof m.d !== 'string') continue; let done = true;
          if (!this.seen.has(m.i)) try { await this._one(m.k, unb64u(m.d, 3000)); this.seen.add(m.i); } catch (e) { done = e.code !== 'transport'; }      // sem rede no meio: tenta na próxima; estragado: joga fora
          if (done) await this._call('DELETE', `mail/${this.d.box}/msg/${m.i}`);
        }
      });
    }
    async _one(kid, b) {
      const add = this.d.adds.find(a => a.kid === kid);
      if (add) {                                                                          // alguém abriu o meu link
        const eB = b.slice(0, 65), eA = unb64u(add.eA), priv = await S().importKey('jwk', add.jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']), K = await pairKey(priv, eB, unb64u(add.raw));
        const v = CARD_B(await open(await aes(K, 'B>A'), this.d.box, b.slice(65))), f = { id: rnd(8), name: clean(v.n), key: b64u(K), st: 'check', mine: add.mine, mt: add.mtok, box: v.b, kid: v.k, tok: v.t, sas: await emojis(K, eA, eB, unb64u(add.r)), t: now() };
        await this._allow(add.mine, add.mtok); await this._post(f, await seal(await aes(K, 'A>B'), v.b, { n: clean(this.o.name()), b: this.d.box, k: add.mine, t: add.mtok, r: add.r }), true);
        this.d.adds = this.d.adds.filter(a => a !== add); if (this.d.list.length < MAX) this.d.list.push(f); this._save(); this._emit({ type: 'list' }); this._emit({ type: 'check', id: f.id, name: f.name }); return;
      }
      const f = this.d.list.find(x => x.mine === kid); if (!f) return;
      const K = unb64u(f.key);
      if (f.st === 'wait') {                                                              // a resposta de quem me mandou o link
        const v = CARD_A(await open(await aes(K, 'A>B'), this.d.box, b)), eA = unb64u(f.eA);
        if (!equalBytes(await promise(v.r, eA), unb64u(f.pr)) || v.b !== f.box) throw new NetError('cheat', 'promessa quebrada');
        Object.assign(f, { name: clean(v.n), kid: v.k, tok: v.t, st: 'check', sas: await emojis(K, eA, unb64u(f.eB), v.r) }); delete f.eA; delete f.eB; delete f.pr; this._save(); this._emit({ type: 'list' }); this._emit({ type: 'check', id: f.id, name: f.name }); return;
      }
      if (f.st !== 'ok') return;
      const v = INVITE(await open(await aes(K, 'convite ' + f.box), this.d.box, b)); if (Math.abs(now() - v.s) > INVITE_S) return;
      const old = Array.isArray(f.old) ? f.old : []; if (old.includes(v.q)) return; f.old = [...old, v.q].slice(-20); this._save();      // o servidor não consegue repetir um convite já visto, nem depois de reabrir o app
      this._emit({ type: 'invite', id: f.id, name: f.name, game: v.g, code: v.c });
    }
  }

  root.PacFriends = Object.freeze({ Friends, readLink, MAX });
  if (typeof module !== 'undefined') module.exports = root.PacFriends;
})(typeof window !== 'undefined' ? window : globalThis);

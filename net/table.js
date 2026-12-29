/* Mesa de várias pessoas: sala, código de emojis, jogadas assinadas em ordem, baralho secreto, quedas e robôs.
   O jogo em si fica em truco-net.js e poker-net.js, que herdam de Table.

   FORMATO. Quem criou a mesa (cadeira 0) é o centro: os outros só falam com ele, que põe tudo em ordem e repassa.
   Ele não é árbitro. Cada aparelho tem a sua cópia do jogo, aplica as mesmas mensagens na mesma ordem e confere cada uma.

   MENSAGEM. { t:'tb', f: cadeira, n: contador da cadeira, i: quantas mensagens ela já tinha visto, h: resumo delas, b: corpo, s: assinatura }
     - assinatura ECDSA P-256 com uma chave feita só para esta mesa: o centro não inventa nem altera jogada de ninguém;
     - n sobe de um em um: ele não repete nem esconde uma mensagem no meio de outras;
     - i e h: se ele mostrar histórias diferentes a pessoas diferentes, a mensagem seguinte de qualquer uma denuncia.
   Ele ainda pode atrasar ou calar alguém. Quem é calado vê que a própria jogada não voltou e sai com aviso.

   CÓDIGO DA MESA. Cada um promete (SHA-256) as chaves e um número sorteado, e só mostra depois de receber as promessas de todos.
   Os emojis saem de tudo isso: iguais em todas as telas quer dizer que ninguém no meio trocou chave de ninguém.
   Amigos (friends.js) se reconhecem sozinhos: se todos na mesa são amigos conferidos, o app dispensa os emojis.

   DECISÃO ATRASADA. Vale a ordem do centro. Se uma jogada não cabe mais porque outra chegou antes, e quem a mandou ainda não
   tinha visto essa outra, ela é ignorada. Se tinha visto, é trapaça, e a pessoa sai da mesa. */
(function (root) {
  'use strict';
  const node = typeof require !== 'undefined';
  const C = root.PacNetCore || (node ? require('./core.js') : null);
  const DK = root.PacDeck || (node ? require('./deck.js') : null);
  const { NetError, V, concat, utf8, b64u, equalBytes, randomBytes } = C;

  const T = Object.freeze({
    act: 20000,            // tempo de cada decisão
    slack: 8000,           // folga antes de o centro tirar quem não respondeu
    deck: 28000,           // cada passo do baralho, cada chave e a conferência
    guest: 20000,          // folga a mais antes de um convidado desistir de esperar o centro agir
    echo: 30000,           // a própria mensagem precisa voltar nesse prazo
    setup: 15000,          // troca de promessas e chaves
    code: 180000,          // conferir os emojis
    next: 3200,            // resultado da mão na tela
  });
  /** Limites da conexão: o baralho vai em muitas mensagens, e quem cai tem 25 s para voltar. */
  const LIMITS = Object.freeze({ rate: 80, burst: 200, deadMs: 25000, seatRate: 8, seatBurst: 30, sayRate: 0.8, sayBurst: 20, confirmMs: 8000 });
  const CHUNK = 18,                    // pontos, chaves ou sementes por mensagem: com a assinatura, cabe em 1 KB
    MAXN = 6, TAGS = 60, SAYS = 8, MAX_ENV = 1024;      // MAX_ENV: o mesmo teto do canal cifrado
  const sha = async b => new Uint8Array(await root.crypto.subtle.digest('SHA-256', b));
  const S = () => root.crypto.subtle;
  const seat = V.int(0, MAXN - 1), did = V.int(0, 1e6);
  const KINDS = Object.freeze({ open: 0, host: 1, human: 2, bot: 3 });

  /* mensagens do canal */
  const SCHEMAS = {
    tl: { n: V.int(2, MAXN), me: seat, s: V.list(V.obj({ k: V.int(0, 3), m: V.str(20) }), MAXN) },                   // sala: lugares
    tg: { id: V.bytes(16), me: seat, s: V.list(V.obj({ k: V.int(1, 3), m: V.str(20) }), MAXN) },                      // vai começar
    tc: { id: V.bytes(16), c: V.bytes(32) },                                                                                           // promessa de um
    tr: { c: V.list(V.str(43, /^[A-Za-z0-9_-]*$/), MAXN) },                                                           // promessas de todos
    tv: { id: V.bytes(16), k: V.bytes(65), d: V.bytes(65), r: V.bytes(32) },                                                           // chaves de um
    tw: { p: seat, k: V.bytes(65), d: V.bytes(65), r: V.bytes(32) },                                                  // chaves de cada um
    tb: { f: seat, n: V.int(1, 1e7), i: V.int(0, 1e7), h: V.bytes(16), b: V.str(1000), s: V.bytes(64) },              // mensagem assinada
  };
  /* corpos assinados; os do jogo entram por `moves` */
  const BODIES = {
    id: { v: V.blob(TAGS * 8, 8) },                                   // etiquetas que só os meus amigos reconhecem
    ok: {},                                                           // os emojis batem
    ds: { d: did, v: V.blob(CHUNK * 32, 32) },                        // pedaço do baralho
    dc: { d: did, v: V.blob(18 * 32, 32) },                           // compromissos
    dk: { d: did, j: V.list(V.int(0, 17), 18), v: V.blob(18 * 32, 32) },   // chaves de cartas
    dx: { d: did, j: V.list(V.int(0, 17), 2), v: V.blob(64, 32) },       // uma carta minha abriu errada: mostro a chave dela, e todos conferem
    sb: { d: did, v: V.bytes(32) },                                   // semente do baralho em questão
    sd: { i: did, v: V.blob(CHUNK * 32, 32) },                           // sementes dos baralhos da partida que faltam, na ordem; i = o primeiro
    nx: {},                                                           // próxima mão (só o centro)
    dr: { p: seat, w: V.oneOf('left', 'stall', 'cheat', 'kick') },    // alguém saiu (só o centro)
    ag: {},                                                           // quero revanche
    sy: { c: V.int(0, SAYS - 1) },                                    // reação pronta
  };

  const defaults = o => ({
    now: o.now || ((typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now()),
    setTimeout: o.setTimeout || ((f, ms) => setTimeout(f, ms)), clearTimeout: o.clearTimeout || (t => clearTimeout(t)),
  });

  class Table {
    /**
     * o: { host: bool, n (só o centro), name, friends: { keys: [{ id, key }] }, onEvent(e), rnd, now, setTimeout, clearTimeout }
     * Convidado: `up` = { send(obj), close(code) }. O centro recebe gente por join().
     */
    constructor(o) {
      this.o = o; this.host = !!o.host; this.t = defaults(o); this.onEvent = o.onEvent || (() => {}); this.rnd = o.rnd || Math.random;
      this.game = this.constructor.GAME; this.bodies = C.registry({ ...BODIES, ...this.constructor.moves });
      this.q = C.serial(); this.dead = false; this.phase = 'lobby'; this.up = o.up || null; this.peers = new Map(); this.timers = new Set();
      this.n = this.host ? o.n : 0; this.me = 0; this.since = this.t.now(); this.friends = (o.friends && o.friends.keys) || [];
      this.seats = this.host ? Array.from({ length: this.n }, (_, p) => (p ? { k: KINDS.open, m: '' } : { k: KINDS.host, m: o.name })) : [];
      this.verified = []; this.starts = 0; this._reset();
    }
    _reset() {
      this.log = []; this.cnt = Array(MAXN).fill(0); this.mySent = 0; this.waiting = []; this.sent = new Set(); this.oks = new Set(); this.ids = new Map();
      this.commits = null; this.rows = []; this.R = null; this.sign = null; this.dh = null; this.nonce = null; this.lastMove = 0; this.duty = Array(MAXN).fill(null);
      this.here = []; this.g = null; this.cur = this.nxt = this.blame = null; this.used = []; this.deckId = 0; this.released = new Map(); this.known = new Map(); this.open = new Map(); this.delays = new Map(); this.owner = new Map(); this.chat = new Map();
    }
    _emit(type, e) { try { this.onEvent(Object.assign({ type }, e)); } catch (x) { if (typeof console !== 'undefined') console.error('[mesa] erro na interface', x); } }
    _run(f) { return this.q(async () => { if (!this.dead) await f(); }).catch(e => this._kill(e instanceof NetError ? e.code : 'protocol', e)); }
    _later(ms, f) { const id = this.t.setTimeout(() => { this.timers.delete(id); if (!this.dead) f(); }, ms); this.timers.add(id); return id; }
    _kill(code, err) {
      if (this.dead) return; this.dead = true;
      if (err && !(err instanceof NetError) && typeof console !== 'undefined') console.error('[mesa] erro inesperado', err);
      this.stop();
      try { if (this.up) this.up.close(code); for (const p of this.peers.values()) p.api.close(code); } finally { this._emit('dead', { code }); }
    }
    stop() { this.dead = true; for (const id of this.timers) this.t.clearTimeout(id); this.timers.clear(); }
    _raw(api, o) { try { Promise.resolve(api.send(o)).catch(() => { /* a sessão já trata e fecha */ }); } catch (e) { /* idem */ } }

    /* ---------- sala (antes de começar) ---------- */
    get humans() { return this.seats.map((s, p) => (s.k === KINDS.host || s.k === KINDS.human ? p : -1)).filter(p => p >= 0); }
    names() { return this.seats.map(s => s.m); }
    _lobby() { this._emit('lobby', { seats: this.seats.map(s => ({ ...s })), me: this.me, n: this.n }); }
    _tell() { for (const [, p] of this.peers) if (p.seat >= 0) this._raw(p.api, { t: 'tl', n: this.n, me: p.seat, s: this.seats.map(s => ({ k: s.k, m: s.m })) }); this._lobby(); }
    /** Centro: alguém entrou. Devolve false se não cabe. */
    join(id, api, name) {
      if (!this.host || this.dead || this.phase !== 'lobby') return false;
      const p = this.seats.findIndex(s => s.k === KINDS.open); if (p < 0) return false;
      const used = this.names(); let m = name; for (let i = 2; used.includes(m); i++) m = [...name].slice(0, 17).join('') + ' ' + i;       // dois "Ana" confundem
      this.seats[p] = { k: KINDS.human, m }; this.peers.set(id, { api, seat: p }); this._tell(); return true;
    }
    /** Centro: a conexão de alguém caiu. */
    left(id) {
      const p = this.peers.get(id); if (!p) return; this.peers.delete(id); if (this.dead) return;
      if (this.phase === 'lobby') { this.seats[p.seat] = { k: KINDS.open, m: '' }; this._tell(); }
      else if (this.phase === 'setup' || this.phase === 'code') this._back(p.seat);
      else this._drop(p.seat, 'left');
    }
    /** Alguém saiu antes de a partida começar: todos voltam para a sala. */
    _back(p, why) {
      const name = p > 0 && this.seats[p] ? this.seats[p].m : '';
      this._run(() => { if (this.phase === 'lobby') { this._free(p); this._tell(); return; }
        if (this.phase === 'play' && p > 0) return this._sayDrop(p, why === 'cheat' || why === 'kick' ? why : 'left');      // caiu junto com a última confirmação: a partida já começou
        if (this.phase !== 'setup' && this.phase !== 'code') return; this._reset(); this.phase = 'lobby'; for (const s of this.seats) if (s.k === KINDS.bot) { s.k = KINDS.open; s.m = ''; } this._free(p); this._tell(); this._emit('aborted', { name, why: why || 'left' }); });
    }
    /** Lugar de gente sem conexão fica livre. p: também este. */
    _free(p) { const on = new Set([...this.peers.values()].map(x => x.seat)); this.seats.forEach((s, q) => { if (q > 0 && s.k === KINDS.human && (q === p || !on.has(q))) this.seats[q] = { k: KINDS.open, m: '' }; }); }
    /** Centro: troca dois lugares (o 0 é sempre dele). É assim que se escolhem as duplas. */
    swap(a, b) {
      if (!this.host || this.phase !== 'lobby' || a === b || [a, b].some(p => !(Number.isInteger(p) && p > 0 && p < this.n))) return false;
      [this.seats[a], this.seats[b]] = [this.seats[b], this.seats[a]]; for (const p of this.peers.values()) p.seat = p.seat === a ? b : p.seat === b ? a : p.seat; this._tell(); return true;
    }
    /** why: por que o próprio app tirou; sem isso, foi a pessoa que criou a mesa. */
    remove(p, why) {
      if (!this.host || !(p > 0)) return false; const e = [...this.peers].find(([, x]) => x.seat === p); if (!e) { if (this.phase === 'lobby') { this._free(-1); this._tell(); } return false; }
      if (this.phase === 'play') { this._drop(p, 'kick'); return true; }
      e[1].api.close('user'); this.peers.delete(e[0]); if (this.phase === 'lobby') { this.seats[p] = { k: KINDS.open, m: '' }; this._tell(); } else this._back(p, why || 'kick'); return true;
    }
    /** Centro: fecha a sala. Lugares vazios viram robôs com estes nomes. */
    start(botNames) {
      if (!this.host || this.phase !== 'lobby' || this.dead || this.peers.size < 1) return false; this._free(-1);
      const free = (botNames || []).filter(x => !this.names().includes(x)); this.seats.forEach(s => { if (s.k === KINDS.open) { s.k = KINDS.bot; s.m = free.shift() || 'Robô'; } });
      this._reset(); this.phase = 'setup'; this.since = this.t.now(); this.tid = randomBytes(16); this.commits = Array(this.n).fill(null);
      this._run(async () => {
        const c = await this._promise(); this.commits[0] = c;
        for (const p of this.peers.values()) this._raw(p.api, { t: 'tg', id: b64u(this.tid), me: p.seat, s: this.seats.map(s => ({ k: s.k, m: s.m })) });
        this._emit('setup');
      });
      return true;
    }

    /* ---------- promessas, chaves e código ---------- */
    async _promise() {
      const kp = await S().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']), dh = await S().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
      const raw = async k => new Uint8Array(await S().exportKey('raw', k));
      this.sign = kp.privateKey; this.dh = dh.privateKey; this.nonce = randomBytes(32); this.mine = { k: await raw(kp.publicKey), d: await raw(dh.publicKey), r: this.nonce };
      return this._digest(this.me, this.mine);
    }
    _digest(p, v) { return sha(concat(utf8(`pac-mesa/1 promessa ${p} `), this.tid, v.k, v.d, v.r)); }
    _show() { return { k: b64u(this.mine.k), d: b64u(this.mine.d), r: b64u(this.mine.r) }; }
    async _onSetup(from, m) {
      if (this.host) {
        const p = from.seat;
        if (this.phase !== 'setup') { if (this.phase === 'lobby' || !m.id || !equalBytes(m.id, this.tid)) return; throw new NetError('protocol', 'fora de hora'); }
        if (m.id && !equalBytes(m.id, this.tid)) return;                                    // resposta a um começo que já foi cancelado
        if (m.t === 'tc') {
          if (this.commits[p]) throw new NetError('protocol', 'promessa repetida'); this.commits[p] = m.c;
          if (this.humans.every(q => this.commits[q])) for (const x of this.peers.values()) this._raw(x.api, { t: 'tr', c: this.commits.map(c => (c ? b64u(c) : '')) });
        } else if (m.t === 'tv') {
          if (!this.humans.every(q => this.commits[q]) || this.rows[p]) throw new NetError('protocol', 'chaves fora de hora');
          if (!equalBytes(await this._digest(p, m), this.commits[p])) throw new NetError('cheat', 'chaves não batem com a promessa');
          await this._import(m); this.rows[p] = m;                                        // chave estragada: a culpa é de quem mandou, antes de repassar
          if (this.humans.every(q => q === 0 || this.rows[q])) {                          // o centro mostra as suas por último, junto com as dos outros
            this.rows[0] = this.mine;
            for (const x of this.peers.values()) for (const q of this.humans) if (q !== x.seat) this._raw(x.api, { t: 'tw', p: q, k: b64u(this.rows[q].k), d: b64u(this.rows[q].d), r: b64u(this.rows[q].r) });
            await this._code();
          }
        } else throw new NetError('protocol', 'fora de hora');
        return;
      }
      if (m.t === 'tl') {
        if (this.phase === 'play') throw new NetError('protocol', 'sala no meio da partida');
        if (m.s.length !== m.n || !this.constructor.sizes.includes(m.n) || m.me < 1 || m.me >= m.n || m.s[m.me].k !== KINDS.human) throw new NetError('protocol', 'sala inválida');
        this._reset(); this.phase = 'lobby'; this.n = m.n; this.me = m.me; this.seats = m.s; this._lobby(); return;
      }
      if (m.t === 'tg') {
        if (this.phase !== 'lobby' || m.s.length !== this.n || ++this.starts > 40 || !this.constructor.sizes.includes(this.n) || m.me < 1 || m.me >= this.n || m.s[0].k !== KINDS.host || m.s[m.me].k !== KINDS.human || m.s.filter(s => s.k === KINDS.host).length !== 1 || !this._myName(m.s[m.me].m)) throw new NetError('protocol', 'começo inválido');
        this._reset(); this.phase = 'setup'; this.since = this.t.now(); this.tid = m.id; this.me = m.me; this.seats = m.s;
        const c = await this._promise(); this.promise = c; this._raw(this.up, { t: 'tc', id: b64u(this.tid), c: b64u(c) }); this._emit('setup'); return;
      }
      if (this.phase !== 'setup') throw new NetError('protocol', 'fora de hora');
      if (m.t === 'tr') {
        if (this.commits || m.c.length !== this.n || m.c.some((c, p) => (c === '') !== (this.seats[p].k === KINDS.bot))) throw new NetError('protocol', 'promessas inválidas');
        this.commits = m.c.map(c => (c ? V.bytes(32)(c) : null));
        if (!equalBytes(this.commits[this.me], this.promise)) throw new NetError('cheat', 'minha promessa foi trocada');
        this.rows[this.me] = this.mine; this._raw(this.up, { t: 'tv', id: b64u(this.tid), ...this._show() });
      } else if (m.t === 'tw') {
        if (!this.commits || this.rows[m.p] || !this.commits[m.p]) throw new NetError('protocol', 'chaves fora de hora');
        if (!equalBytes(await this._digest(m.p, m), this.commits[m.p])) throw new NetError('cheat', 'chaves não batem com a promessa');
        this.rows[m.p] = m; if (this.humans.every(q => this.rows[q])) await this._code();
      } else throw new NetError('protocol', 'fora de hora');
    }
    /** Quem criou a mesa não pode me apresentar aos outros com outro nome: só acrescentar um número, se havia repetido. */
    _myName(m) { const n = this.o.name; return m === n || new RegExp(' \\d$').test(m) && m.slice(0, -2) === [...n].slice(0, 17).join(''); }
    async _import(v) {
      try { await S().importKey('raw', v.d, { name: 'ECDH', namedCurve: 'P-256' }, false, []); return await S().importKey('raw', v.k, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); }
      catch (e) { throw new NetError('cheat', 'chave pública inválida'); }
    }
    async _code() {
      const parts = [utf8(`pac-mesa/1 mesa ${this.game.id} ${this.n} `), this.tid];
      for (let p = 0; p < this.n; p++) { const m = utf8(this.seats[p].m), r = this.rows[p]; parts.push(new Uint8Array([p, this.seats[p].k, m.length]), m); if (r) parts.push(r.k, r.d, r.r); }
      this.R = await sha(concat(...parts)); this.head = this.R.slice(0, 16); this.heads = [this.head];
      this.pub = []; for (const p of this.humans) {
        this.pub[p] = await this._import(this.rows[p]);
      }
      const v = (this.R[16] << 16) | (this.R[17] << 8) | this.R[18]; this.emojis = [18, 12, 6, 0].map(b => C.EMOJI[(v >> b) & 63]);
      this.here = this.seats.map(s => s.k !== KINDS.bot); this.phase = 'code'; this.since = this.t.now(); this.verified = this.seats.map(() => false);
      this._emit('code', { emojis: this.emojis.slice(), seats: this.seats.map(s => ({ ...s })), me: this.me, n: this.n });
      await this._sendId();
    }
    /** Uma etiqueta por amigo, e enchimento: quem não é amigo não descobre nem quantos eu tenho. */
    async _tag(key, p) { const k = await S().importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return new Uint8Array(await S().sign('HMAC', k, concat(utf8(`pac-mesa/1 amigo ${p} `), this.R))).slice(0, 8); }
    async _sendId() {
      const tags = []; for (const f of this.friends.slice(0, TAGS)) tags.push(await this._tag(f.key, this.me)); while (tags.length < TAGS) tags.push(randomBytes(8));
      for (let i = tags.length - 1; i > 0; i--) { const j = randomBytes(1)[0] % (i + 1); [tags[i], tags[j]] = [tags[j], tags[i]]; }
      await this._say({ t: 'id', v: b64u(concat(...tags)) });
    }
    /** A pessoa conferiu os emojis. */
    confirm() { if (this.phase !== 'code' || this.sent.has('ok')) return false; this.sent.add('ok'); const R = this.R; this._run(() => { if (this.phase === 'code' && this.R === R) return this._say({ t: 'ok' }); }); return true; }

    /* ---------- mensagens assinadas ---------- */
    _signed(f, n, i, h, b) { return utf8(`pac-mesa/1 msg ${b64u(this.R)} ${f} ${n} ${i} ${b64u(h)} ${b}`); }
    /** Assina e manda. No centro, entra direto na ordem. Só chamar de dentro da fila. */
    async _say(body) {
      this.bodies.check(body); const b = JSON.stringify(body), i = this.log.length, h = this.head, n = ++this.mySent;
      const s = new Uint8Array(await S().sign({ name: 'ECDSA', hash: 'SHA-256' }, this.sign, this._signed(this.me, n, i, h, b)));
      const env = { t: 'tb', f: this.me, n, i, h: b64u(h), b, s: b64u(s) };
      if (this.host) { await this._apply(SCHEMA.check(env), env); } else { this.waiting.push(this.t.now()); this._raw(this.up, env); }
    }
    send(body, key) { if (this.dead || (key && this.sent.has(key))) return; if (key) this.sent.add(key); this._run(() => { if (this.phase === 'play' || this.phase === 'code') return this._say(body); }); }

    receive(m, id) {
      if (this.dead) return;
      const from = this.host ? this.peers.get(id) : null; if (this.host && !from) return;
      this._run(async () => {
        if (this.host && this.peers.get(id) !== from) return;
        try {
          if (m.t !== 'tb') { await this._onSetup(from, m); return; }
          const env = { t: 'tb', f: m.f, n: m.n, i: m.i, h: b64u(m.h), b: m.b, s: b64u(m.s) };
          if (this.phase !== 'code' && this.phase !== 'play') { if (this.host) return; throw new NetError('protocol', 'mensagem antes do código'); }
          // ninguém consegue usar o centro para afogar os outros: folga grande para o baralho, nenhuma para enxurrada
          if (this.host && !(from.flow = from.flow || C.bucket(LIMITS.seatRate, LIMITS.seatBurst, this.t.now)).take()) throw new NetError('cheat', 'mensagens demais');
          if (this.host && m.f !== from.seat) throw new NetError('cheat', 'mensagem em nome de outro');
          // número escrito de outro jeito (1e3) cresce ao ser repassado e o canal dos outros recusaria
          if (this.host && utf8(JSON.stringify(env)).length > MAX_ENV) throw new NetError('protocol', 'mensagem grande demais para repassar');
          await this._apply(m, env);
        } catch (e) {
          if (!this.host) throw e;                                                       // convidado: o centro já deveria ter barrado, então a mesa não é confiável
          if (this.unsafe) { this.unsafe = false; throw e; }
          const p = from.seat; if (!(e instanceof NetError)) { if (typeof console !== 'undefined') console.error('[mesa] erro inesperado', e); }
          from.api.close(e.code || 'protocol'); this.peers.delete(id);
          if (this.phase === 'play') await this._sayDrop(p, 'cheat'); else this._back(p, 'cheat');
        }
      });
    }
    /** Confere e aplica uma mensagem na ordem. No centro, repassa se deu certo. */
    async _apply(m, env) {
      if (!this.here[m.f] || m.n !== this.cnt[m.f] + 1) throw new NetError('cheat', 'mensagem repetida, faltando ou de quem saiu');
      if (m.i > this.log.length || !equalBytes(this.heads[m.i], m.h)) throw new NetError('cheat', 'histórias diferentes na mesa');
      const data = this._signed(m.f, m.n, m.i, m.h, m.b);
      if (!await S().verify({ name: 'ECDSA', hash: 'SHA-256' }, this.pub[m.f], m.s, data)) throw new NetError('cheat', 'assinatura não confere');
      const body = this.bodies.check(C.parseJson(utf8(m.b), 1024));
      const at = this.log.length + 1; this.nowAt = at;
      await this._on(m.f, body, m.i < this.lastMove, m); if (this.dead) return;
      this.cnt[m.f] = m.n; this.log.push(1); this.head = (await sha(concat(this.head, data, m.s))).slice(0, 16); this.heads.push(this.head);
      if (this.host) for (const p of this.peers.values()) this._raw(p.api, env);
      if (m.f === this.me && !this.host) this.waiting.shift();
      // daqui em diante a mensagem já foi repassada: um erro é nosso, não de quem mandou
      this.unsafe = this.host; await this._advance(); this.unsafe = false; this._pump();
    }
    moved() { this.lastMove = this.nowAt; this.since = this.t.now(); }
    /** Fora de hora: ignorado se a pessoa ainda não tinha visto a jogada que mudou tudo; senão, trapaça. */
    _late(stale, why) { if (!stale) throw new NetError('cheat', why); }

    async _on(f, m, stale) {
      if (this.phase === 'code') {
        if (m.t === 'id') { if (this.ids.has(f)) throw new NetError('protocol', 'etiquetas repetidas'); this.ids.set(f, m.v); if (this.ids.size === this.humans.length) await this._recognize(); return; }
        if (m.t === 'ok') { if (this.oks.has(f) || !this.ids.has(f)) throw new NetError('protocol', 'confirmação repetida ou antes das etiquetas'); this.oks.add(f); this._emit('oks', { oks: [...this.oks] }); if (this.humans.every(p => this.oks.has(p) && this.ids.has(p))) { this.phase = 'play'; this.moved(); this._match(); } return; }
        throw new NetError('protocol', 'jogada antes da confirmação');
      }
      const center = () => { if (f !== 0) throw new NetError('cheat', 'só quem criou a mesa pode'); };
      const deckOf = d => (this.cur && this.cur.id === d ? this.cur : this.nxt && this.nxt.id === d ? this.nxt : null);
      switch (m.t) {
        case 'sy':
          // o app manda no máximo uma a cada 1,5 s; mais que isso só serve para entupir quem está com a rede ruim
          if (this.host && f !== this.me) { let b = this.chat.get(f); if (!b) this.chat.set(f, b = C.bucket(LIMITS.sayRate, LIMITS.sayBurst, this.t.now)); if (!b.take()) throw new NetError('cheat', 'reações demais'); }
          this._emit('say', { p: f, c: m.c }); return;
        case 'dr': center(); if (!this.here[m.p] || m.p === 0) throw new NetError('protocol', 'saída inválida'); await this._gone(m.p, m.w); return;
        case 'ds': case 'dc': {
          const d = deckOf(m.d); if (!d) { this._late(m.d <= this.deckId, 'baralho que não existe'); return; }
          if (this.blame) return;
          if (m.t === 'dc') d.addCommits(f, m.v); else { if (this.host ? f !== 0 : f === 0) await d.validate(m.v); d.addPoints(f, m.v); }
          return;
        }
        case 'dk': {
          const d = this.cur; if (!d || d.id !== m.d) { this._late(m.d <= this.deckId, 'chave de outro baralho'); return; }
          if (!m.j.length || new Set(m.j).size !== m.j.length || m.v.length !== m.j.length * 32) throw new NetError('protocol', 'chaves mal formadas');
          const owed = this._owedKeys(f), at = m.j.map((j, i) => i).filter(i => owed.includes(m.j[i])); if (at.length < m.j.length) this._late(stale, 'chave fora de hora');       // a mão pode ter acabado com a chave a caminho
          const ks = at.map(i => m.v.slice(i * 32, i * 32 + 32)); m.j = at.map(i => m.j[i]); for (let i = 0; i < ks.length; i++) await d.checkKey(f, m.j[i], ks[i]);
          const held = this.blocked(this.me); for (let i = 0; i < ks.length; i++) await d.addKey(f, m.j[i], ks[i]);
          if (held && !this.blocked(this.me)) this.since = this.t.now();                // só agora vi as minhas cartas: o meu tempo começa aqui
          return;
        }
        case 'dx': {
          const d = this.cur; if (!d || d.id !== m.d || this.blame || this.over() || this.between()) { this._late(m.d <= this.deckId, 'queixa sobre outro baralho'); return; }      // no fim, a conferência já cobre
// ninguém abre semente por causa de uma queixa sem prova: com a chave de quem reclama, a carta se abre aqui mesmo
          const n = m.j.length, got = []; if (!d.ready || !n || m.v.length !== n * 32 || new Set(m.j).size !== n || !m.j.every(j => this.owner.get(j) === f)) throw new NetError('cheat', 'queixa inválida');
          for (const [i, j] of m.j.entries()) got.push(await d.card(j, false, { [f]: await d.checkKey(f, j, m.v.slice(i * 32, i * 32 + 32)) }));
          if (got.includes(undefined) || !(got.includes(null) || new Set(got).size < n || got.some(c => [...this.open].some(([q, x]) => x === c && !m.j.includes(q))))) { this._late(stale, 'queixa falsa'); return; }
          await this._accuse(d); return;
        }
        case 'sb': {
          const b = this.blame; if (!b || b.deck.id !== m.d) { this._late(m.d <= this.deckId && stale, 'semente fora de hora'); return; }
          await b.deck.addSeed(f, m.v); await this._judge(); return;
        }
        case 'sd': {
          if (!this.over()) throw new NetError('cheat', 'semente antes do fim');
          const own = this._unseeded(f), k = m.v.length / 32; if (!own.length || m.i !== own[0].id || k !== Math.min(CHUNK, own.length)) throw new NetError('protocol', 'sementes fora de ordem');
          for (let q = 0; q < k; q++) await own[q].checkSeed(f, m.v.slice(q * 32, q * 32 + 32));      // todas ou nenhuma
          for (let q = 0; q < k; q++) await own[q].addSeed(f, m.v.slice(q * 32, q * 32 + 32));
          return;
        }
        case 'nx': center(); if (!this.between()) throw new NetError('cheat', 'próxima mão fora de hora'); this.nextHand(); this.moved(); return;
        case 'ag':
          if (!this.over() || this.again.has(f)) throw new NetError('protocol', 'revanche fora de hora');
          this.again.add(f); this._emit('again', { p: f, all: this.again.size, of: this.here.filter(Boolean).length }); return;
        default: if (this.blame) return; await this.onMove(f, m, stale);
      }
    }
    async _recognize() {
      const who = new Map();                                    // cada amigo vale por uma cadeira só: ele não apresenta um segundo aparelho como se fosse ele
      for (const [p, v] of this.ids) {
        if (p === this.me) { this.verified[p] = true; continue; }
        for (const f of this.friends) { const t = await this._tag(f.key, p); for (let i = 0; i < v.length; i += 8) if (equalBytes(v.slice(i, i + 8), t)) { who.set(f.id, [...(who.get(f.id) || []), p]); break; } }
      }
      for (const l of who.values()) if (l.length === 1) this.verified[l[0]] = true;
      const all = this.humans.every(p => this.verified[p]); this._emit('friends', { verified: this.verified.slice(), all });
      if (all) { const R = this.R; this._later(0, () => { if (this.R === R) this.confirm(); }); }
    }

    /* ---------- partida ---------- */
    /** Quem guarda as cartas de uma cadeira: a própria pessoa, ou o centro se for robô. */
    keeper(p) { return this.here[p] ? p : 0; }
    isBot(p) { return !this.here[p]; }
    _match() {
      this.again = new Set(); this.used = []; this.cur = this.nxt = null; this.audited = null; this._clear();
      this.round = (this.round || 0) + 1; const r = this.R[19 + this.round % 12] % this.n; this.newMatch(r); this._emit('match', { round: this.round });
    }
    _deck() { this.deckId++; return new DK.Deck({ table: this.R, id: this.deckId, parties: this.parties(), me: this.me, pool: this.pool, K: this.K }); }
    /** Mão nova: usa o baralho já adiantado, se as pessoas ainda são as mesmas. */
    async _advance() {
      if (this.phase !== 'play' || this.blame) return;
      for (let guard = 0; guard < 60; guard++) {
        if (this.waitingDeal()) {
          if (!this.cur) {
            const n = this.nxt; this.nxt = null; this._clear();
            if (n && n.parties.join() === this.parties().join()) this.cur = n; else this.cur = this._deck();
            this._emit('deck');
          }
          if (!this.cur.ready) return;
          this.used.push(this.cur); this.startHand(); this.moved(); continue;
        }
        await this._reveal(); if (this.blame) return;
        if (!await this.settle()) break;                                                // o jogo andou sozinho (abriu carta, fechou aposta): vê de novo
      }
      if (this.cur && !this.nxt && !this.waitingDeal() && !this.between() && !this.over() && this.cur.ready) this.nxt = this._deck();
      if (this.over()) await this._over(); this._emit('state');
    }
    /** Libera posições: `to` é a cadeira dona, ou null para todos. ms: pausa antes de cada um mandar a chave (ritmo da mesa). */
    release(js, to, ms) { for (const j of js) { if (to !== null && to !== undefined && !this.owner.has(j)) this.owner.set(j, this.keeper(to)); this.released.set(j, to === null || to === undefined ? null : this.keeper(to)); this.delays.set(j, this.t.now() + (ms || 0)); } }
    _owedKeys(f) { const d = this.cur, o = []; if (!d || !d.ready || !d.parties.includes(f)) return o; for (const [j, to] of this.released) if (to !== f && !d.has(f, j)) o.push(j); return o; }
    /** A mão segue sem essa cadeira? */
    spare() { return false; }
    /** Vira carta o que já tem chaves suficientes. open: públicas, iguais em todos os aparelhos. known: só as minhas. */
    async _reveal() {
      const d = this.cur; if (!d || !d.ready) return; const bad = js => { if (this.sent.has('dx' + d.id)) return; this.sent.add('dx' + d.id); this._run(async () => { if (this.cur !== d || this.blame || this.over() || this.between()) return; const ks = []; for (const j of js) ks.push(await d.key(j)); await this._say({ t: 'dx', d: d.id, j: js, v: b64u(concat(...ks)) }); }); };
      for (const [j, to] of this.released) {
        if (to === null) {
          if (this.open.has(j)) continue;
          const c = await d.card(j, false); if (c === undefined) continue;                // só com chaves que todos viram
          if (c === null || [...this.open.values()].includes(c)) { await this._accuse(d); return; }
          this.open.set(j, c); const q = [...this.known].find(([q, x]) => x === c && q !== j && this.owner.get(q) === this.me); if (q) bad([q[0]]);
        } else if (to === this.me && !this.known.has(j)) {
          const c = await d.card(j, true); if (c === undefined) continue;
          const q = [...this.known].find(([q, x]) => x === c && this.owner.get(q) === this.me); if (c === null || q || [...this.open.values()].includes(c)) { bad(q ? [j, q[0]] : [j]); continue; }
          this.known.set(j, c);
        }
      }
    }
    /** Carta que eu posso ver na posição j, ou null. */
    see(j) { return this.open.has(j) ? this.open.get(j) : this.known.has(j) ? this.known.get(j) : null; }
    /** Baralho comprovadamente estragado: todos abrem a semente dele, a mão é cancelada e quem não seguiu o combinado sai. */
    async _accuse(d) { if (this.blame) return; d.exposed = true; this.nxt = null; this.blame = { deck: d }; this.moved(); this._emit('blame'); await this._judge(); }

    _drop(p, why) { this._run(() => this._sayDrop(p, why)); }
    async _sayDrop(p, why) { if (this.phase === 'play' && this.here[p]) await this._say({ t: 'dr', p, w: why }); }
    /** Quem ainda está na mesa já abriu a semente? Então dá para apontar o culpado. Se alguém saiu no meio, só quem ficou é julgado. */
    async _judge() {
      const b = this.blame; if (!b || b.deck.parties.some((p, x) => this.here[p] && !b.deck.seeds[x])) return;
      const d = b.deck, who = await d.audit(); this.blame = null; this.moved();
      if (who >= 0 && this.here[who]) await this._gone(who, 'cheat', true);
      else { const l = who >= 0 ? [who] : d.parties.filter((p, x) => !d.seeds[x]); if (l.length) this._emit('suspect', { l }); }      // todos que ficaram passaram: foi alguém que já saiu
      if (this.dead || d !== this.cur || this.over() || this.between()) return;
      if (this.waitingDeal()) this.cur = null; else this.cancel(); this.released.clear(); this.pending = null; this.moved();
    }
    /** proven: este aparelho conferiu a trapaça; sem isso, é só o que quem criou a mesa disse. */
    async _gone(p, why, proven) {
      if (p === 0) { this._kill('cheat'); return; }                                            // quem criou a mesa trapaceou: acaba para todos
      if (!this.here[p]) return;
      if (p === this.me) throw new NetError(why === 'cheat' ? 'cheat' : why === 'kick' ? 'kicked' : 'timeout', 'fui tirado da mesa');
      this.here[p] = false; this.again.delete(p);
      if (this.host) { const e = [...this.peers].find(([, x]) => x.seat === p); if (e) { this.peers.delete(e[0]); e[1].api.close(why === 'kick' ? 'user' : 'closed'); } }
      this._emit('gone', { p, why, proven: !!proven });
      if (this.n === 2) { this._kill(why === 'cheat' ? 'cheat' : 'peer-left'); return; }          // fim normal, não erro de quem mandou a mensagem
      if (this.over()) { await this._judge(); return; }
      if (this.nxt && this.nxt.parties.includes(p)) this.nxt = null;
      if (this.cur && this.cur.parties.includes(p) && !this.between()) {
        if (this.waitingDeal()) this.cur = null; else if (this.spare(p)) { await this._judge(); return; }      // já tinha desistido: a mão dos outros continua como estava
        else { this.forfeit(p); if (this.waitingDeal()) this.cur = null; }
        this.released.clear(); this.pending = null;
      }
      this.moved(); await this._judge();
    }
    /** Fim da mão: o baralho sai de cena. Chamar em nextHand(). */
    dropDeck() { this.cur = null; this._clear(); }
    _clear() { this.released.clear(); this.known.clear(); this.open.clear(); this.delays.clear(); this.owner.clear(); }

    async _over() {
      const wait = this.used.some(d => d.parties.some((p, x) => this.here[p] && !d.seeds[x])); if (wait) return;                    // a revanche também espera: sem as sementes de todos, uma trapaça ficaria sem conferência
      if (!this.audited && !this.checking) this._audit();
      if (this.again.size && this.here.every((h, p) => !h || this.again.has(p))) { this._match(); await this._advance(); }
    }
    _audit() {
      this.checking = true; const round = this.round, list = this.used, all = list.every(d => d.audited);
      // fora da fila: conferir muitas mãos demora, e a revanche não precisa esperar
      (async () => { const bad = new Set(); for (const d of list) { const w = await d.audit(); if (w >= 0) bad.add(w); } return [...bad]; })()
        .then(bad => { this.checking = false; if (this.dead) return; if (this.round === round) this.audited = { bad, all }; this._emit('audit', { bad, all, hands: list.length }); if (this.round !== round) this._run(() => { if (this.phase === 'play' && this.over()) return this._over(); }); }, e => { this.checking = false; this._kill('protocol', e); });
    }
    wantAgain() { if (this.phase !== 'play' || !this.over() || this.sent.has('ag' + this.round)) return false; this.send({ t: 'ag' }, 'ag' + this.round); return true; }
    say(c) { const now = this.t.now(); if (this.phase !== 'play' || (this.lastSay && now - this.lastSay < 1500)) return false; this.lastSay = now; this.send({ t: 'sy', c }); return true; }

    /* ---------- o que cada um deve agora ---------- */
    /** Baralhos da partida de que a cadeira ainda não abriu a semente. */
    _unseeded(p) { return this.used.filter(d => d.parties.includes(p) && !d.seeds[d.parties.indexOf(p)]); }
    /** Falta chave de outra pessoa para p ver as próprias cartas? Então o tempo dele não corre: corre o de quem está devendo. */
    blocked(p) { const d = this.cur, k = this.keeper(p); if (!d || !d.ready) return false; for (const [j, to] of this.released) if (to === k && this.mineAt(p, j) && d.parties.some(q => q !== k && !d.has(q, j))) return true; return false; }
    /** A primeira obrigação da cadeira, em texto, ou ''. */
    owing(p) { return this.owings(p)[0] || ''; }
    /** Tudo que a cadeira p deve agora. Cada obrigação tem o seu prazo: cumprir uma não esconde a outra. */
    owings(p) {
      const o = []; if (!this.here[p] || this.phase !== 'play') return o;
      if (this.blame) { const x = this.blame.deck.parties.indexOf(p); if (x >= 0 && !this.blame.deck.seeds[x]) o.push('sb' + this.blame.deck.id); return o; }
      if (this.over()) { const u = this._unseeded(p); if (u.length) o.push('sd' + u[0].id); return o; }
      for (const d of [this.cur, this.nxt]) if (d && d.turn === p) o.push('ds' + d.id + ':' + d.stage);                  // o prazo é da etapa inteira: mandar aos pedaços não ganha tempo
      for (const j of this._owedKeys(p)) o.push('dk' + this.cur.id + ':' + j);
      if (p === 0 && this.between()) o.push('nx' + this.lastMove);
      const a = this.actors(); if ((a.includes(p) || (p === 0 && a.length && a.every(q => this.isBot(q)))) && !this.blocked(p)) o.push('mv' + this.lastMove);
      return o;
    }
    /** Faz o que é automático e meu: embaralhar, mandar chaves, abrir sementes, próxima mão, robôs. */
    _pump() {
      if (this.dead || this.phase !== 'play') return;
      if (this.blame) { const d = this.blame.deck; if (d.x >= 0 && !d.seeds[d.x]) this.send({ t: 'sb', d: d.id, v: b64u(d.seed) }, 'sb' + d.id); return; }
      if (this.over()) {
        const own = this._unseeded(this.me);
        if (own.length) this.send({ t: 'sd', i: own[0].id, v: b64u(concat(...own.slice(0, CHUNK).map(d => d.seed))) }, 'sd' + own[0].id); return;
      }
      for (const d of [this.cur, this.nxt]) if (d && d.turn === this.me && d.part.length === 0 && !d.held && !this.sent.has(`ds${d.id}:${d.stage}`)) { this.sent.add(`ds${d.id}:${d.stage}`); this._work(d); break; }
      this._keys();
      if (this.host && this.between() && !this.sent.has('nx' + this.lastMove)) { const k = 'nx' + this.lastMove; this.sent.add(k); this._later(this.restMs(), () => this._run(() => { if (this.between() && 'nx' + this.lastMove === k) return this._say({ t: 'nx' }); })); }
      if (this.host) this._bots();
    }
    _work(d) {
      const st = d.stage;
      d.work().then(w => this._run(async () => {
        if (d !== this.cur && d !== this.nxt || d.stage !== st || this.blame) return;
        const size = CHUNK * 32; for (let i = 0; i < w.points.length; i += size) await this._say({ t: 'ds', d: d.id, v: b64u(w.points.slice(i, i + size)) });
        if (w.commits) await this._say({ t: 'dc', d: d.id, v: b64u(w.commits) });
      })).catch(e => this._kill(e instanceof NetError ? e.code : 'protocol', e));
    }
    _keys() {
      if (this.blame) return; const d = this.cur, now = this.t.now(), o = this._owedKeys(this.me).filter(j => !this.sent.has(`dk${d.id}:${j}`)); if (!o.length) return;
      const js = o.filter(j => (this.delays.get(j) || 0) <= now);
      if (js.length < o.length) this._later(Math.max(10, Math.min(...o.filter(j => !js.includes(j)).map(j => this.delays.get(j) - now))), () => this._run(() => this._keys()));
      if (!js.length) return; js.forEach(j => this.sent.add(`dk${d.id}:${j}`));
      this._run(async () => { const ks = []; for (const j of js) ks.push(await d.key(j)); if (this.cur === d && !this.blame && js.every(j => this._owedKeys(this.me).includes(j))) await this._say({ t: 'dk', d: d.id, j: js, v: b64u(concat(...ks)) }); else js.forEach(j => this.sent.delete(`dk${d.id}:${j}`)); });
    }
    _bots() {
      const a = this.actors(); if (!a.length || a.some(p => !this.isBot(p)) || this.sent.has('bot' + this.lastMove)) return;
      const k = this.lastMove, p = a[Math.floor(this.rnd() * a.length)]; this.sent.add('bot' + k);
      this._later(this.botMs(), () => this._run(async () => { if (this.lastMove !== k || this.over() || this.blame) return; if (!this.handsKnown(p)) { this.sent.delete('bot' + k); this._later(400, () => this._pump()); return; } const m = await this.botMove(p); if (m && this.lastMove === k) await this._say(m); }));
    }
    /** Quanto tempo a decisão atual ainda tem. */
    timeLeft() { return Math.max(0, T.act + (this.grace || 0) - (this.t.now() - this.since)); }

    /** Chamado a cada meio segundo. */
    tick() {
      if (this.dead) return; const now = this.t.now(), gap = now - (this.lastTick || now); this.lastTick = now;
      // o app ficou congelado (segundo plano): as mensagens que chegaram ainda estão na fila, então ninguém é cobrado por esse tempo
      if (gap > 3000 && !this.frozen) { this.frozen = true; this.waiting = this.waiting.map(t => t + gap); for (const d of this.duty) for (const o in d || {}) d[o] += gap; return; }
      this.frozen = false;                                      // (se o relógio anda sempre aos saltos, só o primeiro é perdoado)
      if (this.phase === 'setup' && now - this.since > T.setup + (this.host ? 0 : T.guest)) { if (this.host) { const all = this.humans.every(q => this.commits[q]), p = this.humans.find(q => q && (!this.commits[q] || (all && !this.rows[q]))); if (p) this.remove(p, 'mute'); else this._back(-1); } else this._kill('timeout'); return; }
      if (this.phase === 'code') {
        const t = now - this.since; if (!this.host) { if (t > T.code + T.guest) this._kill('timeout'); return; }
        // quem falta volta a mesa para a sala, sem ele; os outros ficam
        const p = this.humans.find(q => q && ((t > T.setup && !this.ids.has(q)) || (t > T.code && !this.oks.has(q)))); if (p) this.remove(p, 'mute'); else if (t > T.code) this._back(-1);
        return;
      }
      if (this.phase !== 'play') return;
      if (this.waiting.length && now - this.waiting[0] > T.echo) { this._kill('unstable'); return; }
      if (!this.blame && this.actors().includes(this.me) && !this.blocked(this.me) && this.timeLeft() === 0 && !this.sending && !this.sent.has('auto' + this.lastMove)) { const k = 'auto' + this.lastMove; this.sent.add(k); this._run(async () => { if ('auto' + this.lastMove !== k) return; const m = await this.autoMove(); if (m) { this._emit('auto'); await this._say(m); } }); }
      for (let p = 0; p < this.n; p++) {
        const due = p === this.me ? [] : this.owings(p), was = this.duty[p] || {}, at = this.duty[p] = {}; for (const o of due) at[o] = o in was ? was[o] : now;
        for (const o of due) {
          const max = (o.startsWith('mv') ? T.act + (this.grace || 0) + T.slack : o.startsWith('nx') ? 12000 : T.deck) + (this.host ? 0 : T.guest);
          if (now - at[o] > max) { if (this.host) { this.duty[p] = null; this._drop(p, 'stall'); } else this._kill('stall'); return; }
        }
      }
    }
    /** Alguém que está atrasando a mesa há alguns segundos (rede ruim), ou -1. */
    slow() { const now = this.t.now(); return this.duty.findIndex((d, p) => p !== this.me && this.here[p] && Object.keys(d || {}).some(o => !o.startsWith('mv') && !o.startsWith('nx') && now - d[o] > 5000)); }
    /** Jogada da pessoa. Devolve false se não é a hora. */
    move(m) {
      if (this.dead || this.phase !== 'play' || this.blame || !this.actors().includes(this.me)) return false;
      const k = 'my' + this.lastMove; if (this.sent.has(k)) return false; this.sent.add(k);
      this._run(async () => { if ('my' + this.lastMove !== k) return; const b = await this.body(this.me, m); if (b) await this._say(b); else this.sent.delete(k); }); return true;
    }
    get sending() { return this.sent.has('my' + this.lastMove); }

    /* ---------- recado cifrado para uma cadeira (parceiro na mão de onze) ---------- */
    async _pair(p) {
      const pub = await S().importKey('raw', this.rows[p].d, { name: 'ECDH', namedCurve: 'P-256' }, false, []), z = await S().deriveBits({ name: 'ECDH', public: pub }, this.dh, 256);
      const k = await S().importKey('raw', z, 'HKDF', false, ['deriveKey']);
      return S().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: this.R, info: utf8('pac-mesa/1 parceiro') }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    }
    async sealTo(p, plain) { const iv = randomBytes(12); return concat(iv, new Uint8Array(await S().encrypt({ name: 'AES-GCM', iv, additionalData: new Uint8Array([this.me, p]) }, await this._pair(p), plain))); }
    async openFrom(p, b) { return new Uint8Array(await S().decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: new Uint8Array([p, this.me]) }, await this._pair(p), b.slice(12))); }
  }
  const SCHEMA = C.registry(SCHEMAS);

  root.PacTable = Object.freeze({ Table, LIMITS, SCHEMAS, KINDS, TIMES: T, SAYS });
  if (typeof module !== 'undefined') module.exports = root.PacTable;
})(typeof window !== 'undefined' ? window : globalThis);

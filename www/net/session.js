/* Rede, parte 3: sessão genérica. Junta transporte + canal seguro + confirmação por emojis + vida da conexão.
   Não sabe nada de Speed: cada jogo declara quantos jogadores aceita e quais mensagens existem.

   Estados de um par: handshake -> hello -> confirm -> ready -> closed (sem volta).
   Mensagens da sessão (reservadas): hi, ok, ping, bye. As do jogo só passam no estado ready.

   O "link" é o que o transporte entrega: { send(Uint8Array), close(), onmessage, onclose }.
   Relógio e timers são injetáveis para os testes rodarem em tempo simulado. */
(function (root) {
  'use strict';
  const C = root.PacNetCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const SEC = root.PacNetSecure || (typeof require !== 'undefined' ? require('./secure.js') : null);
  const { NetError, V } = C;

  const PROTO = 1;
  const LIMITS = Object.freeze({
    handshakeMs: 15000,      // do link aberto até o canal cifrado
    confirmMs: 120000,       // tempo para os dois tocarem em "Os emojis batem"
    pingMs: 1000,            // manda ping se ficou esse tempo sem mandar nada
    deadMs: 10000,           // sem receber nada por esse tempo = conexão perdida
    handshakeFrames: 6,      // quadros aceitos antes do canal cifrado (o protocolo usa 2 ou 3)
    rate: 30, burst: 45,     // mensagens por segundo por par, com folga para rajadas
    attempts: 10,            // pareamentos que falham antes de a sala fechar sozinha
  });

  const SESSION_MSGS = {
    hi: { v: V.int(1, 1000), game: V.str(16, /^[a-z0-9-]+$/), name: V.str(20) },
    ok: {},
    ping: {},
    bye: {},
  };

  /** Limpa o nome digitado: tira controles, normaliza e corta. Vazio vira "Jogador". */
  function cleanName(s) {
    s = typeof s === 'string' ? s.normalize('NFC') : '';
    s = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').trim();
    s = [...s].slice(0, 20).join('');
    return s || 'Jogador';
  }

  function defaults(o) {
    return {
      now: o.now || (() => Date.now()),
      setTimeout: o.setTimeout || ((f, ms) => setTimeout(f, ms)),
      clearTimeout: o.clearTimeout || (id => clearTimeout(id)),
      setInterval: o.setInterval || ((f, ms) => setInterval(f, ms)),
      clearInterval: o.clearInterval || (id => clearInterval(id)),
    };
  }

  class Session {
    /**
     * opts.role 'host' | 'guest'
     * opts.game { id, players: { min, max }, schemas: { tipo: { campo: validador } } }
     * opts.name nome deste jogador
     */
    constructor(opts) {
      if (!opts || (opts.role !== 'host' && opts.role !== 'guest')) throw new NetError('protocol', 'papel inválido');
      const g = opts.game;
      if (!g || typeof g.id !== 'string' || !g.players || !Number.isInteger(g.players.max) || g.players.max < 2 || g.players.max > 8) throw new NetError('protocol', 'jogo inválido');
      for (const t of Object.keys(g.schemas || {})) if (Object.prototype.hasOwnProperty.call(SESSION_MSGS, t)) throw new NetError('protocol', 'mensagem reservada: ' + t);
      this.role = opts.role; this.game = g; this.name = cleanName(opts.name);
      this.limits = Object.assign({}, LIMITS, opts.limits || {});
      this.t = defaults(opts);
      this.reg = C.registry(Object.assign({}, SESSION_MSGS, g.schemas || {}));
      // anfitrião: uma vaga por jogador além dele. Convidado: só o anfitrião.
      this.capacity = this.role === 'host' ? g.players.max - 1 : 1;
      this.peers = new Map(); this.nextId = 1; this.failures = 0;
      this.closed = false; this.listeners = {};
      this.hb = this.t.setInterval(() => this._beat(), 250);
    }
    on(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); return this; }
    _emit(ev, ...a) {
      for (const fn of this.listeners[ev] || []) {
        try { fn(...a); } catch (e) { if (typeof console !== 'undefined') console.error('[mp] erro no ouvinte de', ev, e); }
      }
    }
    /** Pares vivos (qualquer estado menos closed). É isso que ocupa vaga. */
    live() { return [...this.peers.values()].filter(p => p.state !== 'closed'); }
    isFull() { return this.live().length >= this.capacity; }

    /**
     * Liga um transporte recém-aberto. Recusa (fecha o link e devolve null) se a sala está cheia ou encerrada.
     * sec: { psk, keyPair } no anfitrião (convite) ou { psk, expectR } no convidado.
     */
    attach(link, sec) {
      sec = sec || {};
      if (!link || typeof link.send !== 'function' || typeof link.close !== 'function') throw new NetError('protocol', 'link inválido');
      if (this.closed || this.isFull()) { try { link.close(); } catch (e) { /* já fechado */ } return null; }
      const p = new Peer(this, this.nextId++, link, sec);
      this.peers.set(p.id, p);
      p._start();
      return p;
    }

    /** Encerra tudo. `code` vai para a interface. */
    close(code) {
      if (this.closed) return;
      this.closed = true; this.t.clearInterval(this.hb);
      for (const p of this.peers.values()) p.close('closed', true);
      this._emit('closed', code || 'closed');
    }

    _peerFailed(p, code) {
      if (p.state !== 'ready' && p.everHandshook !== true) this.failures++;
      if (this.failures >= this.limits.attempts) this.close('too-many');
    }
    _beat() { for (const p of this.live()) p._beat(); }
  }

  class Peer {
    constructor(s, id, link, sec) {
      this.s = s; this.id = id; this.link = link; this.state = 'handshake';
      this.name = null; this.sas = null; this.localOk = false; this.remoteOk = false;
      this.hsFrames = 0; this.channel = null;
      const now = s.t.now();
      this.lastRecv = now; this.lastSend = now; this.born = now; this.confirmAt = null;
      this.bucket = C.bucket(s.limits.rate, s.limits.burst, s.t.now);
      this.q = C.serial();
      const role = s.role === 'host' ? 'R' : 'I';
      this.hs = new SEC.Handshake({ role, psk: sec.psk || null, expectR: role === 'I' ? (sec.expectR || null) : null, keyPair: role === 'R' ? (sec.keyPair || null) : null });
    }

    _start() {
      this.link.onmessage = (frame) => this._onFrame(frame);
      this.link.onclose = () => this.close('transport');
      if (this.hs.role === 'I') {
        this.q(async () => { const m1 = await this.hs.start(); this._raw(m1); }).catch(e => this._fail(e));
      }
    }

    _raw(bytes) {
      if (this.state === 'closed') return;
      try { this.link.send(bytes); this.lastSend = this.s.t.now(); }
      catch (e) { this.close('transport'); }
    }

    _onFrame(frame) {
      if (this.state === 'closed') return;
      // checagens baratas e síncronas antes de enfileirar qualquer trabalho de criptografia
      if (!C.isBytes(frame) || frame.length === 0 || frame.length > SEC.MAX_FRAME) return this._fail(new NetError('protocol', 'quadro inválido'));
      if (!this.bucket.take()) return this._fail(new NetError('protocol', 'mensagens demais'));
      if (!this.channel && ++this.hsFrames > this.s.limits.handshakeFrames) return this._fail(new NetError('protocol', 'pareamento longo demais'));
      this.q(() => this._process(frame)).catch(e => this._fail(e));
    }

    async _process(frame) {
      if (this.state === 'closed') return;
      if (!this.channel) {
        const out = await this.hs.recv(frame);
        if (this.state === 'closed') return;
        if (out) this._raw(out);
        if (this.hs.done) {
          this.everHandshook = true;
          this.channel = new SEC.Channel(this.hs.result);
          this.sas = this.hs.result.sas.map(i => C.EMOJI[i]);
          this.hs = null; this.state = 'hello';
          await this._send({ t: 'hi', v: PROTO, game: this.s.game.id, name: this.s.name });
        }
        return;
      }
      const raw = await this.channel.open(frame);
      if (this.state === 'closed') return;
      const msg = this.s.reg.check(raw);
      this.lastRecv = this.s.t.now();
      switch (msg.t) {
        case 'ping': return;
        case 'bye': return this.close('peer-left');
        case 'hi':
          if (this.state !== 'hello') throw new NetError('protocol', 'hi fora de hora');
          if (msg.v !== PROTO) throw new NetError('version', 'versão do jogo diferente');
          if (msg.game !== this.s.game.id) throw new NetError('version', 'jogo diferente');
          this.name = cleanName(msg.name); this.state = 'confirm'; this.confirmAt = this.s.t.now();
          this.s._emit('sas', this);
          return;
        case 'ok':
          if (this.state !== 'confirm' || this.remoteOk) throw new NetError('protocol', 'ok fora de hora');
          this.remoteOk = true; this._maybeReady();
          return;
        default:
          if (this.state !== 'ready') throw new NetError('protocol', 'mensagem do jogo antes da confirmação');
          this.s._emit('message', this, msg);
      }
    }

    async _send(obj) {
      if (this.state === 'closed' || !this.channel) throw new NetError('closed', 'par fechado');
      const frame = await this.channel.seal(obj);
      this._raw(frame);
    }

    /** Usuário confirmou que os emojis batem. */
    confirm() {
      if (this.state !== 'confirm' || this.localOk) return false;
      this.localOk = true;
      this._send({ t: 'ok' }).then(() => this._maybeReady(), e => this._fail(e));
      return true;
    }
    _maybeReady() {
      if (this.state === 'confirm' && this.localOk && this.remoteOk) { this.state = 'ready'; this.s._emit('ready', this); }
    }

    /** Mensagem do jogo. Valida contra o próprio esquema antes de mandar: bug local não vira quadro estranho. */
    send(obj) {
      if (this.state !== 'ready') return Promise.reject(new NetError('closed', 'par não está pronto'));
      try { this.s.reg.check(obj); } catch (e) { return Promise.reject(e); }
      if (SESSION_MSGS[obj.t]) return Promise.reject(new NetError('protocol', 'mensagem reservada'));
      return this._send(obj).catch(e => { this._fail(e); throw e; });
    }

    _beat() {
      if (this.state === 'closed') return;
      const now = this.s.t.now(), L = this.s.limits;
      if (!this.channel) { if (now - this.born > L.handshakeMs) this._fail(new NetError('timeout', 'pareamento demorou')); return; }
      if (this.state === 'confirm' && now - this.confirmAt > L.confirmMs) return this._fail(new NetError('timeout', 'confirmação demorou'));
      if (now - this.lastRecv > L.deadMs) return this._fail(new NetError('timeout', 'sem resposta'));
      if (now - this.lastSend >= L.pingMs) { this.lastSend = now; this._send({ t: 'ping' }).catch(e => this._fail(e)); }
    }

    _fail(e) {
      if (this.state === 'closed') return;
      const code = e instanceof NetError ? e.code : 'protocol';
      if (!(e instanceof NetError) && typeof console !== 'undefined') console.error('[mp] erro inesperado', e);
      this.close(code);
    }

    /** Fecha este par. `quiet` = não avisa a sessão de falha (fechamento pedido por nós). */
    close(code, quiet) {
      if (this.state === 'closed') return;
      const was = this.state;
      // aviso educado de saída: só se o canal existe e fomos nós que decidimos sair
      const ch = this.channel, link = this.link;
      this.state = 'closed';
      link.onmessage = null; link.onclose = null;
      if (ch && (code === 'user' || code === 'closed') && was !== 'handshake') {
        ch.seal({ t: 'bye' })
          .then(f => { try { link.send(f); } catch (e) { /* link já caiu */ } }, () => {})
          .finally(() => {
            ch.close();
            // dá tempo do "bye" chegar antes de o transporte cair (senão o outro lado vê só "conexão perdida")
            this.s.t.setTimeout(() => { try { link.close(); } catch (e) { /* idem */ } }, 300);
          });
      } else {
        if (ch) ch.close();
        try { link.close(); } catch (e) { /* idem */ }
      }
      this.channel = null; this.hs = null;
      if (!quiet) this.s._peerFailed(this, code);
      this.s._emit('peer-closed', this, code, was);
    }
  }

  root.PacNetSession = Object.freeze({ Session, LIMITS, PROTO, cleanName });
  if (typeof module !== 'undefined') module.exports = root.PacNetSession;
})(typeof window !== 'undefined' ? window : globalThis);

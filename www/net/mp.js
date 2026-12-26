/* Multiplayer: junta transporte (Nearby ou WebRTC) + sessão segura + jogo. A interface (app.js) só fala com isto.

   Fases: idle -> hosting | discovering | inviting | joining -> pairing (emojis) -> playing -> closed.
   Um objeto por tentativa: depois de closed, crie outro. */
(function (root) {
  'use strict';
  const C = root.PacNetCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const SEC = root.PacNetSecure || (typeof require !== 'undefined' ? require('./secure.js') : null);
  const SES = root.PacNetSession || (typeof require !== 'undefined' ? require('./session.js') : null);
  const SN = root.PacSpeedNet || (typeof require !== 'undefined' ? require('./speed-net.js') : null);
  const BOX = root.PacBox || (typeof require !== 'undefined' ? require('./box.js') : null);
  const N21 = root.Pac21Net || (typeof require !== 'undefined' ? require('./21-net.js') : null);
  const { NetError } = C;
  /** Jogos em rede, pelo id que viaja na apresentação. Jogo novo entra aqui. */
  const GAMES = Object.freeze({ speed: SN, 21: N21 });

  const INVITE_MS = 10 * 60 * 1000;      // convite vale 10 minutos
  const ANSWER_TRIES = 5;                // respostas erradas coladas antes de o convite morrer
  const LOBBY_MS = 10 * 60 * 1000;       // sala ou busca Nearby aberta sem ninguém por mais que isso fecha sozinha

  /* Folga por transporte. Perto: a primeira mensagem pode atrasar enquanto o Nearby troca de Bluetooth para Wi-Fi.
     Longe: quem respondeu ainda está no WhatsApp quando a conexão abre e precisa voltar para conferir os emojis. */
  const SESSION_LIMITS = Object.freeze({
    nearby: Object.freeze({ firstByteMs: 8000, handshakeMs: 15000, confirmMs: 60000 }),
    rtc: Object.freeze({ confirmMs: 180000 }),
  });

  class MP {
    /**
     * o.name: nome deste jogador; o.onEvent(e): avisos para a interface; o.game: id do jogo de quem cria a sala ou o convite (Speed por padrão); quem entra segue o do anfitrião
     * o.box: caixa de correio do convite (padrão: a do endereço em box-url.js)
     * o.rtc / o.nearby: transportes (injetáveis nos testes); o.timers: { setTimeout, clearTimeout, ... }
     */
    constructor(o) {
      this.name = SES.cleanName(o.name);
      this.onEvent = o.onEvent || (() => {});
      this.onGame = () => {};
      this.game = (Object.keys(GAMES).includes(o.game) ? GAMES[o.game] : SN).GAME;
      this.rtc = o.rtc || root.PacRTC; this.nearby = o.nearby || root.PacNearby;
      this.timers = o.timers || {};
      this.box = o.box || BOX.create({ url: root.PAC_BOX_URL || '', timers: this.timers });
      this.oneLink = false;       // a resposta vai (ou foi) pela caixa: não precisa do segundo link
      this.setT = this.timers.setTimeout || ((f, ms) => setTimeout(f, ms));
      this.clearT = this.timers.clearTimeout || (id => clearTimeout(id));
      this.phase = 'idle'; this.session = null; this.peer = null; this.ctl = null;
      this.cleanup = [];          // só antes da partida (convites pendentes etc.)
      this.stopTransport = null;  // ao encerrar tudo
      this.inviteT = null; this.invite = null;
    }
    _emit(e) { try { this.onEvent(e); } catch (x) { if (typeof console !== 'undefined') console.error('[mp] erro na interface', x); } }
    _phase(p) { this.phase = p; this._emit({ type: 'phase', phase: p }); }
    _need(...ph) { if (!ph.includes(this.phase)) throw new NetError('protocol', 'ação fora de hora: ' + this.phase); }

    _newSession(role) {
      const s = new SES.Session(Object.assign({ role, game: this.game, games: Object.values(GAMES).map(g => g.GAME), name: this.name, limits: SESSION_LIMITS[this.mode] }, this.timers));
      s.on('sas', p => {
        if (this.peer && this.peer !== p) return;
        this.peer = p; this._phase('pairing');
        this._emit({ type: 'sas', emojis: p.sas.slice(), name: p.name, game: s.game.id });
      });
      s.on('ready', p => this._ready(p));
      s.on('message', (p, m) => { if (p === this.peer && this.ctl) this.ctl.receive(m); });
      s.on('peer-closed', (p, code, was) => {
        if (this.phase === 'closed') return;
        // antes da confirmação, no anfitrião Nearby: a sala reabre para outra pessoa
        if (role === 'host' && was !== 'ready' && this.mode === 'nearby' && !s.closed) {
          if (this.peer === p) this.peer = null;
          this._emit({ type: 'notice', code });
          this._reopenHost();
          return;
        }
        this._close(code);
      });
      s.on('closed', code => this._close(code));
      s.on('busy', ms => this._emit({ type: 'busy', ms }));
      this.session = s;
      return s;
    }

    _ready(p) {
      if (p !== this.peer || this.phase === 'closed') return;
      // sala cheia: para de procurar/anunciar e de aceitar outras conexões
      for (const f of this.cleanup.splice(0)) { try { f(); } catch (e) { /* já parado */ } }
      if (this.inviteT) { this.clearT(this.inviteT); this.inviteT = null; }
      if (this.lobbyT) { this.clearT(this.lobbyT); this.lobbyT = null; }
      const peerApi = { send: o => p.send(o), close: code => p.close(code) };
      this.game = this.session.game;
      const G = GAMES[this.game.id], Ctl = this.session.role === 'host' ? G.Host : G.Guest;
      this.ctl = new Ctl(peerApi, Object.assign({ onEvent: e => this.onGame(e) }, this.timers));
      this._phase('playing');
      // prazos do jogo valem em todas as fases (embaralhamento, revanche), não só com a mesa rodando
      const si = this.timers.setInterval || ((f, ms) => setInterval(f, ms));
      this.tickT = si(() => { if (this.ctl) this.ctl.tick(); }, 500);
      this._emit({ type: 'start', role: this.session.role, name: p.name, ctl: this.ctl, game: this.game.id });
      if (this.session.role === 'host' || G.bothStart) this.ctl.start();
    }

    /* ---------- perto (Nearby) ---------- */
    _lobbyTimer() {
      if (this.lobbyT) this.clearT(this.lobbyT);
      this.lobbyT = this.setT(() => { if (this.phase === 'hosting' || this.phase === 'discovering' || this.phase === 'starting') this._close('timeout'); }, LOBBY_MS);
    }
    async hostNearby() {
      this._need('idle'); this.mode = 'nearby'; this._phase('starting'); this._lobbyTimer();
      this._newSession('host');
      await this._advertise();
    }
    async _advertise() {
      const s = this.session;
      try {
        const h = await this.nearby.host({ name: this.name, maxPeers: this.game.players.max - 1,
          onLink: link => { s.attach(link, {}); /* sala cheia: attach recusa e fecha */ },
          onStopped: () => { if (this.phase !== 'playing') this._close('closed'); } });
        if (this.phase === 'closed') { h.stop(); return; }
        this.stopTransport = () => h.stop();
        this._phase('hosting');
      } catch (e) { this._close(e.code || 'transport', e.detail); throw e; }
    }
    /** O plugin para de anunciar quando a sala lota; se quem entrou saiu antes de confirmar, anuncia de novo. */
    _reopenHost() {
      if (this.phase === 'closed' || this.reopening) return;
      this.reopening = true; this._phase('starting');
      const old = this.stopTransport; this.stopTransport = null;
      Promise.resolve(old && old()).catch(() => {}).then(() => this._advertise()).catch(() => {}).finally(() => { this.reopening = false; });
    }
    async discoverNearby() {
      this._need('idle'); this.mode = 'nearby'; this._phase('starting'); this._lobbyTimer();
      const s = this._newSession('guest');
      try {
        this.disc = await this.nearby.discover({
          name: this.name,
          onRooms: list => this._emit({ type: 'rooms', rooms: list }),
          onFailed: () => { if (this.phase === 'connecting') this._close('refused'); },
          onStopped: () => { if (this.phase !== 'playing') this._close('closed'); },
          onLink: link => { if (!s.attach(link, {})) { /* já tem uma */ } },
        });
        if (this.phase === 'closed') { this.disc.stop(); return; }
        this.stopTransport = () => this.disc.stop();
        this._phase('discovering');
      } catch (e) { this._close(e.code || 'transport', e.detail); throw e; }
    }
    async connectNearby(id) {
      this._need('discovering');
      this._phase('connecting');
      try { await this.disc.connect(id); }
      catch (e) { if (this.phase === 'connecting') this._phase('discovering'); throw e; }
    }

    /* ---------- longe (WebRTC + convite) ---------- */
    async createInvite() {
      this._need('idle'); this.mode = 'rtc'; this._phase('starting');
      const s = this._newSession('host');
      try {
        const kp = await SEC.newKeyPair(), psk = C.randomBytes(32), id = C.randomBytes(16);
        // a caixa abre enquanto os endereços são juntados; se falhar, segue sem ela
        const opening = this.box.enabled ? this.box.open(psk, id).catch(() => null) : null;
        let x, mail;
        try { x = await this.rtc.makeOffer(); }
        catch (e) { if (opening) opening.then(b => { if (b) b.stop(); }); throw e; }
        mail = await opening;
        if (mail) this.cleanup.push(() => mail.stop());
        if (this.phase === 'closed') { if (mail) mail.stop(); try { x.pc.close(); } catch (e) { /* nada */ } return null; }
        this.cleanup.push(() => { if (!this.peer || this.peer.state !== 'ready') { try { x.pc.close(); } catch (e) { /* nada */ } } });
        this.invite = { x, kp, psk, id, tries: 0, used: false };
        const code = await this.rtc.encodeCode({ kind: 'offer', id, psk, hR: await SEC.sha256(kp.pub), sdp: x.sdp });
        this.inviteT = this.setT(() => { if (this.phase === 'inviting') this._close('timeout'); }, INVITE_MS);
        if (this.phase === 'closed') return null;
        this.oneLink = !!mail; this.invite.mail = mail;
        this._phase('inviting');
        if (mail) {
          const lost = () => { if (this.phase === 'inviting') { this.oneLink = false; this._emit({ type: 'box-lost' }); } };
          mail.watch(text => { if (this.phase === 'inviting') this.acceptAnswer(text).catch(lost); }, lost);
        }
        return code;
      } catch (e) { this._close(e.code || 'transport'); throw e; }
    }
    /** Anfitrião cola a resposta do convidado. Código errado não mata o convite (até ANSWER_TRIES). */
    async acceptAnswer(text) {
      this._need('inviting');
      const inv = this.invite;
      if (inv.used || inv.busy) throw new NetError('protocol', 'convite já usado');
      inv.busy = true;           // toque duplo em "Conectar" não processa a resposta duas vezes
      let a;
      try {
        a = await this.rtc.decodeCode(text, 'answer');
        if (!C.equalBytes(a.id, inv.id)) throw new NetError('protocol', 'resposta de outro convite');
      } catch (e) {
        inv.busy = false;
        if (++inv.tries >= ANSWER_TRIES) this._close('too-many');
        throw e;
      }
      inv.used = true; if (inv.mail) inv.mail.stop();      // a resposta chegou, por qualquer caminho: a caixa não serve mais
      this._phase('connecting');
      try {
        await this.rtc.applyAnswer(inv.x.pc, a.sdp);
        const wait = { cancel: null }; this.cleanup.push(() => { if (wait.cancel) wait.cancel(); });
        await this.rtc.opened(inv.x.pc, inv.x.dc, undefined, wait);
        if (this.phase === 'closed') return;
        const link = this.rtc.link(inv.x.pc, inv.x.dc);
        // o contexto amarra o pareamento a ESTE convite (id + chave do anfitrião)
        const context = C.concat(inv.id, await SEC.sha256(inv.kp.pub));
        if (!this.session.attach(link, { psk: inv.psk, keyPair: inv.kp, context })) throw new NetError('full', 'sala cheia');
        inv.psk.fill(0); this.invite = { used: true };
      } catch (e) { this._close(e.code || 'transport'); throw e; }
    }
    /** Convidado abre o convite; devolve o código de resposta. Com `oneLink`, a resposta já foi pela caixa. */
    async joinInvite(text) {
      this._need('idle'); this.mode = 'rtc'; this._phase('starting');
      const s = this._newSession('guest');
      try {
        const o = await this.rtc.decodeCode(text, 'offer');
        const x = await this.rtc.makeAnswer(o.sdp);
        if (this.phase === 'closed') { try { x.pc.close(); } catch (e) { /* nada */ } return null; }
        this.cleanup.push(() => { if (!this.peer || this.peer.state !== 'ready') { try { x.pc.close(); } catch (e) { /* nada */ } } });
        const code = await this.rtc.encodeCode({ kind: 'answer', id: o.id, sdp: x.sdp });
        const psk = o.psk.slice();      // o pareamento zera o original, e pode terminar antes da caixa responder
        this._phase('joining');
        // espera o anfitrião colar a resposta (pode levar minutos); cancelar a tentativa cancela a espera
        const wait = { cancel: null };
        this.cleanup.push(() => { if (wait.cancel) wait.cancel(); });
        this.rtc.opened(x.pc, x.dc, INVITE_MS, wait).then(() => {
          if (this.phase !== 'joining') return;
          this._phase('connecting');
          const link = this.rtc.link(x.pc, x.dc);
          s.attach(link, { psk: o.psk, expectR: o.hR, context: C.concat(o.id, o.hR) });
          o.psk.fill(0);
        }, e => { if (this.phase === 'joining') this._close(e.code || 'transport'); });
        if (this.box.enabled) this.oneLink = await this.box.answer(psk, o.id, code);
        psk.fill(0);
        return this.phase === 'closed' ? null : code;
      } catch (e) { this._close(e.code || 'transport'); throw e; }
    }

    /* ---------- comum ---------- */
    confirm() { if (this.phase === 'pairing' && this.peer && this.peer.confirm()) this._emit({ type: 'waiting', name: this.peer.name }); }
    /** Emojis diferentes: recusa esse aparelho. */
    refuse() {
      if (this.phase !== 'pairing' || !this.peer) return;
      if (this.mode === 'nearby' && this.session.role === 'host') this.peer.close('user');   // a sala reabre
      else this._close('user');
    }
    leave() { this._close('user'); }

    _close(code, detail) {
      if (this.phase === 'closed') return;
      this.phase = 'closed';
      if (this.ctl) this.ctl.stop();
      if (this.tickT) { (this.timers.clearInterval || (id => clearInterval(id)))(this.tickT); this.tickT = null; }
      if (this.inviteT) { this.clearT(this.inviteT); this.inviteT = null; }
      if (this.lobbyT) { this.clearT(this.lobbyT); this.lobbyT = null; }
      if (this.invite && this.invite.psk) this.invite.psk.fill(0);
      this.invite = null;
      if (this.session && !this.session.closed) this.session.close(code);
      for (const f of this.cleanup.splice(0)) { try { f(); } catch (e) { /* já parado */ } }
      if (this.stopTransport) { const f = this.stopTransport; this.stopTransport = null; Promise.resolve().then(f).catch(() => {}); }
      this._emit({ type: 'closed', code: code || 'closed', detail });
    }
  }

  root.PacMP = Object.freeze({ MP, INVITE_MS, GAMES });
  if (typeof module !== 'undefined') module.exports = root.PacMP;
})(typeof window !== 'undefined' ? window : globalThis);

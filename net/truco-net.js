/* Truco em rede: as regras de truco.js sobre a mesa de table.js. Posições do baralho: cadeira * 3 + lugar; a vira é a última. */
(function (root) {
  'use strict';
  const node = typeof require !== 'undefined';
  const C = root.PacNetCore || (node ? require('./core.js') : null);
  const TB = root.PacTable || (node ? require('./table.js') : null);
  const T = root.Truco || (node ? require('../truco.js') : null);
  const R = root.Robos || (node ? require('../robos.js') : null);
  const { NetError, V, b64u } = C;
  const HOLD = 2550;                                         // a rodada fechada fica um pouco na tela
  const key = v => (v === '' ? null : V.bytes(32)(v));

  class TrucoTable extends TB.Table {
    get pool() { return T.DECK; } get K() { return this.n * 3 + 1; }
    parties() { return this.humans.filter(p => this.here[p]); }
    newMatch(r) { this.g = T.create(this.n, r); this.pending = null; this.dealing = false; this.mail = []; this.mate = {}; this.grace = 0; }
    mineAt(p, j) { return j >= p * 3 && j < p * 3 + 3; }
    waitingDeal() { return this.g.phase === 'deal' && !this.dealing; }
    between() { return this.g.phase === 'done'; }
    over() { return this.g.phase === 'over'; }
    pos(p, i) { return p * 3 + i; }
    holes(p) { return [0, 1, 2].map(i => this.pos(p, i)); }
    hand(p) { return this.holes(p).map((j, i) => { const c = this.see(j); return c !== null ? c : this.mate[p] ? this.mate[p][i] : null; }); }
    handsKnown(p) { return this.iron() || this.holes(p).every((j, i) => this.g.used[p][i] || this.known.has(j)); }
    iron() { return this.g.score[0] === 11 && this.g.score[1] === 11; }

    startHand() {
      this.dealing = true; this.pending = null; this.mate = {}; this.mail = []; this.release([this.n * 3], null);
      if (!this.iron()) for (let p = 0; p < this.n; p++) this.release(this.holes(p), p);           // mão de ferro: ninguém recebe as próprias
      this._emit('hand');
    }
    /** O que anda sozinho. true: algo mudou. */
    async settle() {
      const g = this.g;
      for (const x of this.mail.splice(0)) await this._mate(x.f, x.m);
      if (this.dealing) {
        const v = this.open.get(this.n * 3); if (v === undefined || [...this.released].some(([j, to]) => this.cur.parties.some(q => q !== to && !this.cur.has(q, j)))) return false;      // só vale quando todos podem ver as suas
        T.deal(g, v); this.dealing = false; this.grace = 3000; this.moved(); this._emit('dealt'); await this._showMate(); return true;
      }
      if (this.pending) {
        const { p, slot } = this.pending, c = this.open.get(this.pos(p, slot)); if (c === undefined) return false;
        const k = g.tricks.length; this.pending = null; if (!T.play(g, p, slot, c)) throw new NetError('desync', 'carta não entrou');
        this.grace = g.tricks.length > k ? HOLD : 0; this.moved(); this._emit('played', { p, k: 'play' }); return true;
      }
      return false;
    }
    /** Mão de onze em dupla: cada um mostra as cartas só para o parceiro, com um recado cifrado. */
    async _showMate() {
      const g = this.g; if (g.phase !== 'eleven' || this.n !== 4 || !this.cur) return;
      for (const p of [g.eleven, g.eleven + 2]) {
        const q = (p + 2) % 4, to = this.keeper(q); if (this.keeper(p) !== this.me || to === this.me || T.team(to) !== g.eleven) continue;      // robô do outro lado da mesa: quem guarda as cartas dele é adversário
        const ks = []; for (const j of this.holes(p)) ks.push(await this.cur.key(j));
        this.send({ t: 'dp', d: this.cur.id, p, v: b64u(await this.sealTo(to, C.concat(...ks))) }, `dp${this.cur.id}:${p}`);
      }
    }
    async _mate(f, m) {
      const d = this.cur, q = (m.p + 2) % 4; if (!d || d.id !== m.d || this.keeper(m.p) !== f || this.keeper(q) !== this.me || T.team(this.me) !== this.g.eleven || f === this.me || this.g.phase !== 'eleven' || T.team(m.p) !== this.g.eleven) return;
      try {                                                   // não muda a partida: se vier estragado, só não aparece
        const b = await this.openFrom(f, m.v), out = []; if (b.length !== 96) return;
        for (const [i, j] of this.holes(m.p).entries()) { const c = await d.card(j, true, { [f]: await d.checkKey(f, j, b.slice(i * 32, i * 32 + 32)) }); if (c === undefined) { if (this.mail.length < 4) this.mail.push({ f, m }); return; } if (c === null) return; out.push(c); }      // falta chave de alguém: tenta de novo quando ela chegar
        this.mate[m.p] = out;
      } catch (e) { /* idem */ }
    }

    actors() { return !this.g || this.pending || this.dealing ? [] : T.actors(this.g); }
    async onMove(f, m, stale) {
      const g = this.g;
      if (m.t === 'dp') { await this._mate(f, m); return; }
      if (m.p >= this.n || this.keeper(m.p) !== f) throw new NetError('cheat', 'jogada em nome de outro');
      if (stale) return;                                        // feita antes de ver a última mudança: não vale para a situação nova (nem se alguém segurou a mensagem de propósito)
      const c = this.actors().length ? T.can(g, m.p) : { play: false, down: false, raise: 0, answer: false }, p = m.p;
      if (m.k === 'play') {
        if (!c.play || g.used[p][m.s]) { this._late(stale, 'carta fora da vez'); return; }
        if (m.c) { if (!c.down || m.v) throw new NetError('cheat', 'carta coberta inválida'); const k = g.tricks.length; T.play(g, p, m.s, null); this.grace = g.tricks.length > k ? HOLD : 0; }
        else {
          if (!m.v) throw new NetError('protocol', 'carta sem chave'); const j = this.pos(p, m.s);
          await this.cur.addKey(f, j, m.v); this.release([j], null); this.pending = { p, slot: m.s };
        }
      } else {
        // pedido e mão de onze: havendo gente na dupla, quem responde é ela. Senão, quem criou a mesa correria pelo robô parceiro do adversário
        if (c.answer && this.isBot(p) && this.actors().some(q => !this.isBot(q))) throw new NetError('cheat', 'robô respondeu no lugar de gente');
        if (m.s || m.c || m.v) throw new NetError('protocol', 'jogada mal formada');
        if (m.k === 'raise' ? !c.raise : !c.answer) { this._late(stale, 'resposta fora de hora'); return; }
        const el = g.phase === 'eleven', v = g.ask && g.ask.value; T[m.k](g, p); this.grace = 0; this.moved(); this._emit('played', { p, k: m.k, eleven: el, was: v }); return;
      }
      this.moved(); if (m.c) this._emit('played', { p, k: 'play' });
    }
    async body(p, m) {
      if (m.do !== 'play') return { t: 'mv', p, k: m.do, s: 0, c: false, v: '' };
      if (!this.cur || (!m.down && !this.handsKnown(p))) return null;
      return { t: 'mv', p, k: 'play', s: m.slot, c: !!m.down, v: m.down ? '' : b64u(await this.cur.key(this.pos(p, m.slot))) };
    }
    async autoMove() {
      const c = T.can(this.g, this.me); if (c.answer) return this.body(this.me, { do: 'run' }); if (!c.play) return null;
      const h = this.hand(this.me), free = [0, 1, 2].filter(i => !this.g.used[this.me][i]); if (!this.g.iron) free.sort((a, b) => T.power(h[a], this.g.vira) - T.power(h[b], this.g.vira));
      return this.body(this.me, { do: 'play', slot: free[0] });
    }
    botMove(p) {
      const g = this.g, q = (p + 2) % 4, mine = this.hand(p).map((c, i) => (g.used[p][i] || g.iron ? null : c)), k = this.n === 4 && g.phase === 'eleven' ? this.hand(q) : null;
      return this.body(p, R.truco(g, p, mine, { rnd: this.rnd, sims: 120, known: k && k.every(c => c !== null) ? { [q]: k } : {} }));
    }
    botMs() { return this.grace + (this.g.phase === 'play' ? 1300 + this.rnd() * 900 : 2200 + this.rnd() * 1000); }
    restMs() { return TB.TIMES.next + (this.g.result.why === 'cards' ? HOLD : 0); }
    forfeit(p) { if (this.dealing) { this.dealing = false; T.abandon(this.g, T.team(p)); } else T.forfeit(this.g, T.team(p)); this.grace = 0; }
    cancel() { if (this.dealing) { this.dealing = false; this.cur = null; } else T.cancel(this.g); this.grace = 0; }
    nextHand() { T.next(this.g); this.dropDeck(); this.pending = null; }
  }
  TrucoTable.sizes = [2, 4];
  TrucoTable.moves = {
    mv: { p: V.int(0, 3), k: V.oneOf('play', 'raise', 'accept', 'run'), s: V.int(0, 2), c: V.bool(), v: key },
    dp: { d: V.int(0, 1e6), p: V.int(0, 3), v: V.blob(124) },
  };
  TrucoTable.GAME = Object.freeze({ id: 'truco', players: Object.freeze({ min: 2, max: 4 }), schemas: TB.SCHEMAS, limits: TB.LIMITS, extra: 4 });

  root.PacTrucoNet = Object.freeze({ GAME: TrucoTable.GAME, Table: TrucoTable, table: true });
  if (typeof module !== 'undefined') module.exports = root.PacTrucoNet;
})(typeof window !== 'undefined' ? window : globalThis);

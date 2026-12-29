/* Poker em rede: as regras de poker.js sobre a mesa de table.js. Posições do baralho: 0 a 4 na mesa; cadeira p tem 5 + 2p e 6 + 2p. */
(function (root) {
  'use strict';
  const node = typeof require !== 'undefined';
  const C = root.PacNetCore || (node ? require('./core.js') : null);
  const TB = root.PacTable || (node ? require('./table.js') : null);
  const P = root.Poker || (node ? require('../poker.js') : null);
  const R = root.Robos || (node ? require('../robos.js') : null);
  const { NetError, V } = C;
  const POOL = Array.from({ length: 52 }, (_, i) => i), PACE = { board: 1200, bare: 2000, show: 1300 };

  class PokerTable extends TB.Table {
    get pool() { return POOL; } get K() { return 5 + this.n * 2; }
    /** Embaralha quem está no torneio; quem criou a mesa também, enquanto houver robô vivo (as cartas dele ficam lá). */
    parties() {
      const g = this.g, alive = p => (g.phase === 'deal' ? g.stacks[p] > 0 : g.dealt[p]), out = [];
      for (let p = 0; p < this.n; p++) if (this.here[p] && (alive(p) || (p === 0 && this.here.some((h, q) => !h && alive(q))))) out.push(p);
      return out;
    }
    newMatch(r) { this.g = P.create(this.n, { button: r }); this.grace = 0; }
    mineAt(p, j) { return j === 5 + p * 2 || j === 6 + p * 2; }
    waitingDeal() { return this.g.phase === 'deal'; }
    between() { return this.g.phase === 'done'; }
    over() { return this.g.phase === 'over'; }
    holes(p) { return [5 + p * 2, 6 + p * 2]; }
    hand(p) { return this.holes(p).map(j => this.see(j)); }
    handsKnown(p) { return this.holes(p).every(j => this.known.has(j)); }

    startHand() { P.deal(this.g); for (let p = 0; p < this.n; p++) if (this.g.dealt[p]) this.release(this.holes(p), p); this.grace = 3500; this._emit('hand'); this._emit('dealt'); }
    _bare() { const g = this.g; return g.dealt.filter((_, p) => P.active(g, p)).length <= 1; }
    async settle() {
      const g = this.g;
      if (g.phase === 'board') {
        const js = Array.from({ length: g.need }, (_, i) => g.table.length + i);
        if (!this.released.has(js[0])) { this.release(js, null, this._bare() ? PACE.bare : PACE.board); this.moved(); return false; }
        if (!js.every(j => this.open.has(j))) return false;
        if (!P.board(g, js.map(j => this.open.get(j)))) throw new NetError('desync', 'cartas da mesa não entraram'); this.grace = 0; this.moved(); this._emit('board'); return true;
      }
      if (g.phase === 'show') {
        const js = g.showers.flatMap(p => this.holes(p));
        if (this.released.get(js[0]) !== null) { this.release(js, null, PACE.show); this.moved(); return false; }
        if (!js.every(j => this.open.has(j))) return false;
        if (!P.show(g, Object.fromEntries(g.showers.map(p => [p, this.hand(p)])))) throw new NetError('desync', 'mãos não entraram'); this.moved(); this._emit('shown'); return true;
      }
      return false;
    }
    /** Chaves da mesa que vão junto com a desistência de p, se quem a guarda (f) não tem mais ninguém na mão. As dos que ainda jogam continuam
        escondendo as cartas, e assim a saída de quem desistiu não cancela a mão dos outros. */
    parting(f, p) {
      const g = this.g, o = []; for (let q = 0; q < this.n; q++) if (q !== p && this.keeper(q) === f && P.live(g, q)) return o;
      for (let j = g.table.length; j < 5; j++) o.push(j); return o;
    }
    spare(p) { const g = this.g, d = this.cur; if (!d.ready || !g.dealt || !g.folded[p] || !['bet', 'board', 'show'].includes(g.phase)) return false; for (let j = 0; j < this.K; j++) if ((j < 5 ? j >= g.table.length : g.dealt[(j - 5) >> 1] && !g.folded[(j - 5) >> 1]) && !d.has(p, j)) return false; return true; }
    cancel() { P.cancel(this.g); this.grace = 0; }
    actors() { return this.g && this.g.phase === 'bet' ? [this.g.turn] : []; }
    async onMove(f, m, stale) {
      if (m.p >= this.n || this.keeper(m.p) !== f) throw new NetError('cheat', 'jogada em nome de outro');
      if (stale) return;                                        // feita antes de ver a última mudança: não vale para a situação nova
      if (!this.actors().includes(m.p)) { this._late(stale, 'aposta fora da vez'); return; }
      if (m.k !== 'raise' && m.v) throw new NetError('protocol', 'aposta mal formada');
      // quem joga já entregou as chaves das cartas dos outros e já vê as suas: sem isso, daria para desistir devendo e escolher depois se a mão vale
      if (this._owedKeys(f).some(j => j > 4) || this.blocked(m.p)) throw new NetError('cheat', 'jogou devendo chave');
      const js = m.k === 'fold' ? this.parting(f, m.p) : [], b = m.b === '' ? new Uint8Array(0) : m.b; if (b.length !== js.length * 32) throw new NetError('protocol', 'desistência sem as chaves da mesa');
      for (const [i, j] of js.entries()) await this.cur.checkKey(f, j, b.slice(i * 32, i * 32 + 32));
      if (!P.act(this.g, m.p, { do: m.k, to: m.v })) throw new NetError('cheat', 'aposta inválida');
      for (const [i, j] of js.entries()) await this.cur.addKey(f, j, b.slice(i * 32, i * 32 + 32));
      this.grace = 0; this.moved(); this._emit('played', { p: m.p, k: m.k });
    }
    async body(p, m) {
      if (!this.handsKnown(p)) return null;
      const ks = []; if (m.do === 'fold') for (const j of this.parting(this.me, p)) ks.push(await this.cur.key(j));
      return { t: 'mv', p, k: m.do, v: m.do === 'raise' ? m.to : 0, b: ks.length ? C.b64u(C.concat(...ks)) : '' };
    }
    async autoMove() { return this.body(this.me, { do: P.can(this.g, this.me).check ? 'check' : 'fold' }); }
    async botMove(p) { return this.body(p, R.poker(this.g, p, this.hand(p), { rnd: this.rnd })); }
    botMs() { return this.grace + 1200 + this.rnd() * 1000; }
    restMs() { return this.g.result.why === 'show' ? 5200 : 2800; }
    forfeit(p) { P.forfeit(this.g, p); this.grace = 0; }
    nextHand() { P.next(this.g); this.dropDeck(); }
  }
  PokerTable.sizes = [2, 3, 4, 5, 6];
  PokerTable.moves = { mv: { p: V.int(0, 5), k: V.oneOf('fold', 'check', 'call', 'raise'), v: V.int(0, 6 * P.START), b: v => (v === '' ? '' : V.blob(160, 32)(v)) } };
  PokerTable.GAME = Object.freeze({ id: 'poker', players: Object.freeze({ min: 2, max: 6 }), schemas: TB.SCHEMAS, limits: TB.LIMITS, extra: 4 });

  root.PacPokerNet = Object.freeze({ GAME: PokerTable.GAME, Table: PokerTable, table: true });
  if (typeof module !== 'undefined') module.exports = root.PacPokerNet;
})(typeof window !== 'undefined' ? window : globalThis);

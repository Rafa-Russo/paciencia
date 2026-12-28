/* Baralho secreto da mesa: ninguém distribui, e ninguém vê carta que não é sua. Serve para qualquer jogo de cartas escondidas.

   PARTES são os aparelhos que embaralham (cadeiras de gente; quem criou a mesa guarda as cartas dos robôs). m partes, D cartas, K posições.
   Cada carta é um ponto público do grupo ristretto255. Multiplicar por um número secreto tranca; a ordem das trancas não importa.
     1. Embaralhar: cada parte, uma depois da outra, multiplica TODOS os pontos pelo mesmo segredo s e troca a ordem.
        Basta uma parte honesta para ninguém conhecer a ordem.
     2. Trocar a tranca: cada parte, uma depois da outra, tira o s e põe um segredo k por posição (só nas K que serão usadas).
        Junto vão os compromissos: SHA-256 de cada k, e SHA-256 da semente de onde tudo saiu.
     3. Abrir a posição j: as partes entregam o seu k de j, conferido contra o compromisso. Carta de alguém: todas menos a dona.
     4. Conferência: cada parte entrega a semente do baralho. Dela saem s, a ordem e todos os k, então dá para refazer tudo
        e apontar quem não seguiu o combinado.
   LIMITE CONHECIDO: uma trapaça no passo 1 ou 2 (por exemplo, repetir a carta de outro no próprio lugar) só aparece na conferência,
   que acontece no fim da partida, ou na hora se uma carta abrir errada. Está em docs/seguranca.md. */
(function (root) {
  'use strict';
  const node = typeof require !== 'undefined';
  const C = root.PacNetCore || (node ? require('./core.js') : null);
  const { NetError, concat, utf8, b64u } = C;
  const lib = () => { if (!root.Ristretto) throw new NetError('unsupported', 'biblioteca do baralho não carregada'); return root.Ristretto; };
  const PT = 32, LABEL = 'pac-mesa/1 ';
  const sha = async (alg, b) => new Uint8Array(await root.crypto.subtle.digest(alg, b));
  /** Deixa a tela respirar no meio das contas. */
  const breathe = () => new Promise(r => setTimeout(r, 0));
  const EVERY = 6;

  /* pontos das cartas: iguais para todos, e ninguém sabe a relação entre eles */
  let base = null;
  function cards() {
    if (!base) {
      const L = lib(); base = { pt: [], of: new Map() };
      for (let c = 0; c < 52; c++) { const p = L.hashToPoint(utf8(LABEL + 'carta ' + c)); base.pt.push(p); base.of.set(b64u(p.toBytes()), c); }
    }
    return base;
  }
  function point(b) {
    const L = lib(); let p;
    try { p = L.Point.fromBytes(b); } catch (e) { throw new NetError('cheat', 'ponto inválido'); }
    if (p.equals(L.Point.ZERO)) throw new NetError('cheat', 'ponto nulo');
    return p;
  }
  function scalar(b) {
    const F = lib().Fn; let k;
    try { k = F.fromBytes(b); } catch (e) { throw new NetError('cheat', 'chave inválida'); }
    if (k === 0n) throw new NetError('cheat', 'chave nula');
    return k;
  }
  const slices = (b, n) => { const o = []; for (let i = 0; i < b.length; i += n) o.push(b.slice(i, i + n)); return o; };

  /** Tudo o que uma parte usa num baralho sai de uma semente de 32 bytes. */
  async function derive(seed, D, K) {
    const F = lib().Fn, blk = (l, i) => sha('SHA-512', concat(utf8(`${LABEL}${l} ${i} `), seed));
    const sc = async (l, i) => { const b = await blk(l, i); let n = 0n; for (const x of b) n = (n << 8n) | BigInt(x); n = F.create(n); return n === 0n ? 1n : n; };
    const s = await sc('s', 0), k = await Promise.all(Array.from({ length: K }, (_, j) => sc('k', j)));
    const perm = Array.from({ length: D }, (_, i) => i); let buf = null, at = 64, n = 0;
    for (let i = D - 1; i > 0; i--) {
      if (at + 6 > 64) { buf = await blk('ordem', n++); at = 0; }
      let v = 0; for (let q = 0; q < 6; q++) v = v * 256 + buf[at++];                    // 48 bits: viés desprezível
      const j = v % (i + 1); [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    return { s, k, perm };
  }

  class Deck {
    /** o: { table (32 bytes da mesa), id, parties: [cadeiras], me (cadeira ou -1), pool: [cartas do jogo], K, seed? } */
    constructor(o) {
      this.table = o.table; this.id = o.id; this.parties = o.parties.slice(); this.pool = o.pool.slice(); this.D = o.pool.length; this.K = o.K;
      this.x = this.parties.indexOf(o.me); this.seed = this.x < 0 ? null : (o.seed || C.randomBytes(32)); this.mine = null;
      this.m = this.parties.length; this.stage = 0;                                       // 0..m-1 embaralhar, m..2m-1 trocar a tranca, 2m pronto
      this.out = []; this.part = []; this.commits = Array(this.m).fill(null); this.keys = this.parties.map(() => ({})); this.seeds = Array(this.m).fill(null);
      cards();
    }
    get ready() { return this.stage === 2 * this.m; }
    /** Cadeira que deve trabalhar agora, ou -1. */
    get turn() { return this.ready ? -1 : this.parties[this.stage % this.m]; }
    get shuffling() { return this.stage < this.m; }
    async _mine() { return this.mine || (this.mine = await derive(this.seed, this.D, this.K)); }
    _in() { return this.stage ? this.out[this.stage - 1] : this.pool.map(c => cards().pt[c].toBytes()); }
    async _commit(x, j, k) { return sha('SHA-256', concat(utf8(`${LABEL}chave ${this.id} ${this.parties[x]} ${j} `), this.table, k)); }
    async _seedCommit(x, seed) { return sha('SHA-256', concat(utf8(`${LABEL}semente ${this.id} ${this.parties[x]} `), this.table, seed)); }

    /** Minha vez: devolve { points } ao embaralhar, ou { points, commits } ao trocar a tranca. */
    async work() {
      const F = lib().Fn, me = await this._mine(), src = this._in(), out = [], shuffle = this.shuffling, inv = shuffle ? 0n : F.inv(me.s), first = this.stage === 0;
      for (let i = 0; i < (shuffle ? this.D : this.K); i++) {
        const p = first ? cards().pt[this.pool[me.perm[i]]] : point(src[shuffle ? me.perm[i] : i]);
        out.push(p.multiply(shuffle ? me.s : F.mul(inv, me.k[i])).toBytes()); if (i % EVERY === EVERY - 1) await breathe();
      }
      if (shuffle) return { points: concat(...out) };
      const com = [await this._seedCommit(this.x, this.seed)];
      for (let j = 0; j < this.K; j++) com.push(await this._commit(this.x, j, F.toBytes(me.k[j])));
      return { points: concat(...out), commits: concat(...com) };
    }
    /** Quem criou a mesa confere os pontos de um convidado antes de repassar, para a culpa cair em quem mandou. */
    async validate(bytes) { const l = slices(bytes, PT); for (let i = 0; i < l.length; i++) { point(l[i]); if (i % EVERY === EVERY - 1) await breathe(); } }
    /** Recebe um pedaço do trabalho da cadeira da vez. Só avança quando chegou inteiro. */
    addPoints(seat, bytes) {
      const total = (this.shuffling ? this.D : this.K) * PT, have = this.part.reduce((a, b) => a + b.length, 0);
      if (seat !== this.turn || this.held) throw new NetError('protocol', 'baralho fora da vez');
      if (!bytes.length || bytes.length % PT || have + bytes.length > total) throw new NetError('protocol', 'pedaço do baralho com tamanho errado');
      if (have + bytes.length < total) { this.part.push(bytes); return; }
      const list = slices(concat(...this.part, bytes), PT);
      if (new Set(list.map(b64u)).size !== list.length) throw new NetError('cheat', 'carta repetida no baralho');
      for (const b of list) if (b.every(x => x === 0)) throw new NetError('cheat', 'ponto nulo');
      this.part = [];
      if (this.shuffling) { this.out[this.stage++] = list; return; }
      this.held = list;                                                                  // espera os compromissos da mesma parte
    }
    addCommits(seat, bytes) {
      if (seat !== this.turn || this.shuffling || !this.held || this.part.length) throw new NetError('protocol', 'compromissos fora da vez');
      if (bytes.length !== (this.K + 1) * 32) throw new NetError('protocol', 'compromissos com tamanho errado');
      this.commits[this.stage - this.m] = slices(bytes, 32); this.out[this.stage++] = this.held; this.held = null;
    }

    /* ----- abrir cartas ----- */
    async key(j) { return lib().Fn.toBytes((await this._mine()).k[j]); }
    has(seat, j) { return this.keys[this.parties.indexOf(seat)][j] !== undefined; }
    /** Confere sem guardar. */
    async checkKey(seat, j, b) {
      const x = this.parties.indexOf(seat);
      if (x < 0 || !this.ready || !(j >= 0 && j < this.K)) throw new NetError('protocol', 'chave de carta que não existe');
      if (!C.equalBytes(await this._commit(x, j, b), this.commits[x][j + 1])) throw new NetError('cheat', 'chave não bate com o compromisso');
      return scalar(b);
    }
    async addKey(seat, j, b) { this.keys[this.parties.indexOf(seat)][j] = await this.checkKey(seat, j, b); }
    /** A carta da posição j. own: usa também a minha chave. extra: { cadeira: escalar }. undefined: falta chave. null: não é carta. */
    async card(j, own, extra) {
      const F = lib().Fn; let k = 1n;
      for (let x = 0; x < this.m; x++) {
        let v = this.keys[x][j]; if (v === undefined && extra) v = extra[this.parties[x]]; if (v === undefined && own && x === this.x) v = (await this._mine()).k[j];
        if (v === undefined) return undefined; k = F.mul(k, v);
      }
      return this._open(j, k);
    }
    _open(j, k) {
      let p; try { p = point(this.out[2 * this.m - 1][j]); } catch (e) { return null; }
      const c = cards().of.get(b64u(p.multiply(lib().Fn.inv(k)).toBytes()));
      return c === undefined || !this.pool.includes(c) ? null : c;
    }

    /* ----- conferência ----- */
    async addSeed(seat, seed) { this.seeds[await this.checkSeed(seat, seed)] = seed; }
    /** Confere sem guardar. Devolve o lugar de quem mandou neste baralho. */
    async checkSeed(seat, seed) {
      const x = this.parties.indexOf(seat);
      if (x < 0 || this.seeds[x]) throw new NetError('protocol', 'semente repetida');
      if (!this.commits[x] || !C.equalBytes(await this._seedCommit(x, seed), this.commits[x][0])) throw new NetError('cheat', 'semente não bate com o compromisso');
      return x;
    }
    get audited() { return this.seeds.every(Boolean); }
    /** Cadeira de quem não seguiu o combinado, ou -1. Com todas as sementes, refaz só o resultado final; faltando alguma
        (alguém saiu), refaz os passos de cada um dos outros, porque cada passo só depende da semente de quem o fez. */
    async audit() {
      const F = lib().Fn, all = []; for (const s of this.seeds) all.push(s && await derive(s, this.D, this.K));
      for (let x = 0; x < this.m; x++) for (let j = 0; all[x] && j < this.K; j++) if (!C.equalBytes(await this._commit(x, j, F.toBytes(all[x].k[j])), this.commits[x][j + 1])) return this.parties[x];
      if (this.audited) {
        let ok = true; const last = this.out[2 * this.m - 1];
        for (let j = 0; j < this.K && ok; j++) {
          let i = j, k = 1n; for (let x = this.m - 1; x >= 0; x--) { i = all[x].perm[i]; k = F.mul(k, all[x].k[j]); }
          ok = C.equalBytes(cards().pt[this.pool[i]].multiply(k).toBytes(), last[j]); if (j % EVERY === EVERY - 1) await breathe();
        }
        if (ok) return -1;
      }
      let src = this.pool.map(c => cards().pt[c].toBytes());
      for (let st = 0; st < 2 * this.m; src = this.out[st++]) {
        const x = st % this.m, w = all[x], sh = st < this.m, inv = w && !sh ? F.inv(w.s) : 0n; if (!w) continue;
        for (let i = 0; i < (sh ? this.D : this.K); i++) {
          let p; try { p = point(src[sh ? w.perm[i] : i]); } catch (e) { return this.parties[(st - 1) % this.m]; }
          if (!C.equalBytes(p.multiply(sh ? w.s : F.mul(inv, w.k[i])).toBytes(), this.out[st][i])) return this.parties[x];
          if (i % EVERY === EVERY - 1) await breathe();
        }
      }
      return -1;
    }
  }

  root.PacDeck = Object.freeze({ Deck, derive, cards, PT });
  if (typeof module !== 'undefined') module.exports = root.PacDeck;
})(typeof window !== 'undefined' ? window : globalThis);

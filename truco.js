/* Truco paulista: só as regras, sem tela, sem sorteio e sem cartas escondidas.

   O motor NÃO conhece a mão de ninguém: uma carta só entra aqui quando é jogada (`play` diz o lugar na mão e a carta).
   Quem distribui (o jogo sozinho ou a rede) garante que a carta é mesmo a daquele lugar. Assim o mesmo motor serve
   para os dois casos, e nem um robô nem uma tela conseguem ler dele uma carta que não deveriam ver.

   Cartas: 0..51 = naipe * 13 + (valor - 1), naipes S H D C, como no resto do app. Sem 8, 9 e 10.
   Lugares: 0..n-1 na ordem de jogar; em 4, os pares são 0+2 e 1+3. Regras completas em docs/truco.md. */
(function (root) {
  'use strict';
  const ORDER = [4, 5, 6, 7, 12, 11, 13, 1, 2, 3];      // da mais fraca para a mais forte: 4 5 6 7 Q J K A 2 3
  const POWER = []; ORDER.forEach((r, i) => { POWER[r] = i; });
  const SUIT = [1, 2, 0, 3];                            // manilhas: ouros < espadas < copas < paus
  const DECK = []; for (let c = 0; c < 52; c++) if (POWER[c % 13 + 1] !== undefined) DECK.push(c);
  const GOAL = 12, NEXT = { 1: 3, 3: 6, 6: 9, 9: 12 };
  const NAMES = { 3: 'Truco', 6: 'Seis', 9: 'Nove', 12: 'Doze' };

  const rank = c => c % 13 + 1, suit = c => c / 13 | 0;
  const manilha = vira => ORDER[(POWER[rank(vira)] + 1) % 10];
  /** Força na mesa: coberta -1, comum 0..9, manilha 10..13. */
  const power = (c, vira) => (c === null ? -1 : rank(c) === manilha(vira) ? 10 + SUIT[suit(c)] : POWER[rank(c)]);
  const team = p => p % 2;

  function create(n, dealer) {
    if (n !== 2 && n !== 4) throw new Error('truco é de 2 ou 4');
    return { n, score: [0, 0], dealer: dealer || 0, hand: 0, phase: 'deal', winner: null };
  }
  /** Começa a mão. A vira já é pública; as mãos ficam com quem distribuiu. */
  function deal(g, vira) {
    if (g.phase !== 'deal') throw new Error('fora de hora');
    if (!DECK.includes(vira)) throw new Error('vira inválida');
    const at11 = g.score.map(s => s === GOAL - 1);
    g.hand++; g.vira = vira; g.iron = at11[0] && at11[1]; g.eleven = !g.iron && at11[0] ? 0 : !g.iron && at11[1] ? 1 : null;
    g.value = 1; g.raiser = null; g.ask = null;          // raiser: quem pediu por último (só o outro lado pode subir)
    g.used = Array.from({ length: g.n }, () => [false, false, false]);
    g.first = (g.dealer + 1) % g.n; g.turn = g.first; g.lead = g.first;
    g.table = []; g.tricks = []; g.result = null;
    g.phase = g.eleven === null ? 'play' : 'eleven';
    return g;
  }
  const canRaise = (g, t) => !g.iron && g.eleven === null && !!NEXT[g.value] && g.raiser !== t;
  /** O que o jogador p pode fazer agora. */
  function can(g, p) {
    const o = { play: false, down: false, raise: 0, answer: false };
    if (g.phase === 'eleven') o.answer = team(p) === g.eleven;
    else if (g.phase === 'ask') { o.answer = team(p) !== g.ask.team; if (o.answer) o.raise = NEXT[g.ask.value] || 0; }
    else if (g.phase === 'play' && g.turn === p) {
      o.play = true; o.down = g.tricks.length > 0 && !g.iron;
      if (canRaise(g, team(p))) o.raise = NEXT[g.value];
    }
    return o;
  }
  const seen = g => [g.vira].concat(...g.tricks.map(t => t.plays.map(x => x.card)), g.table.map(x => x.card)).filter(c => c !== null);

  /** Joga a carta do lugar `slot`. card === null: coberta (não vale nada, e ninguém vê qual era). */
  function play(g, p, slot, card) {
    const c = can(g, p);
    if (!c.play || !Number.isInteger(slot) || slot < 0 || slot > 2 || g.used[p][slot] !== false) return false;
    if (card === null ? !c.down : !DECK.includes(card) || seen(g).includes(card)) return false;
    g.used[p][slot] = true; g.table.push({ p, slot, card });
    if (g.table.length < g.n) { g.turn = (p + 1) % g.n; return true; }
    closeTrick(g); return true;
  }
  /** Lado que está levando a rodada (0, 1) ou null: vazia ou empatada entre lados diferentes. */
  function leading(g, table) {
    let best = -2, who = null;
    for (const x of table || g.table) { const v = power(x.card, g.vira); if (v > best) { best = v; who = team(x.p); } else if (v === best && who !== team(x.p)) who = null; }
    return who;
  }
  function closeTrick(g) {
    const w = leading(g), top = Math.max(...g.table.map(x => power(x.card, g.vira)));
    const by = w === null ? g.lead : g.table.find(x => team(x.p) === w && power(x.card, g.vira) === top).p;    // empatou: sai quem saiu
    g.tricks.push({ lead: g.lead, plays: g.table, winner: w, by }); g.table = []; g.lead = g.turn = by;
    const r = handWinner(g.tricks.map(t => t.winner));
    if (r !== undefined) finish(g, r, 'cards');
  }
  /** Vencedor da mão pelos resultados das rodadas (null = empate): 0, 1, null (ninguém) ou undefined (continua). */
  function handWinner(w) {
    if (w.length < 2) return undefined;
    const first = w.find(x => x !== null);
    if (w[0] === null || w[1] === null) return first !== undefined ? first : w.length < 3 ? undefined : null;
    if (w[0] === w[1]) return w[0];
    return w.length < 3 ? undefined : w[2] === null ? w[0] : w[2];
  }
  function finish(g, t, why, pts) {
    const points = t === null ? 0 : pts || g.value;
    if (t !== null) g.score[t] = Math.min(GOAL, g.score[t] + points);
    g.result = { team: t, points, why }; g.ask = null;
    g.winner = g.score[0] >= GOAL ? 0 : g.score[1] >= GOAL ? 1 : null;
    g.phase = g.winner === null ? 'done' : 'over';
  }
  /** Pede truco (ou seis, nove, doze). Na resposta, subir já aceita o pedido do outro. */
  function raise(g, p) {
    const v = can(g, p).raise; if (!v) return false;
    if (g.phase === 'ask') g.value = g.ask.value;
    g.raiser = team(p); g.ask = { team: team(p), by: p, value: v }; g.phase = 'ask'; return true;
  }
  /** Aceita o pedido, ou decide jogar a mão de onze. */
  function accept(g, p) {
    if (!can(g, p).answer) return false;
    if (g.phase === 'eleven') g.value = 3; else { g.value = g.ask.value; g.ask = null; }
    g.phase = 'play'; return true;
  }
  /** Corre: o outro lado leva o que a mão já valia. */
  function run(g, p) {
    if (!can(g, p).answer) return false;
    if (g.phase === 'eleven') { g.value = 1; finish(g, 1 - g.eleven, 'run'); } else finish(g, g.ask.team, 'run');
    return true;
  }
  /** Alguém saiu da mesa: a mão vai para o outro lado pelo valor atual. */
  function forfeit(g, t) { if (!['play', 'ask', 'eleven'].includes(g.phase)) return false; finish(g, 1 - t, 'left'); return true; }
  /** Alguém saiu com as cartas já a caminho, antes de a vira abrir: o outro lado leva 1. Senão valeria a pena ver a própria mão e fugir. */
  function abandon(g, t) { if (g.phase !== 'deal') return false; g.hand++; g.value = 1; g.ask = null; g.eleven = null; g.iron = false; g.used = Array.from({ length: g.n }, () => [false, false, false]); g.table = []; g.tricks = []; finish(g, 1 - t, 'left'); return true; }
  /** Mão anulada: ninguém pontua. */
  function cancel(g) { if (!['play', 'ask', 'eleven'].includes(g.phase)) return false; finish(g, null, 'void'); return true; }
  function next(g) { if (g.phase !== 'done') return false; g.dealer = (g.dealer + 1) % g.n; g.phase = 'deal'; return true; }
  /** Quem precisa agir agora (na resposta, qualquer um do lado). */
  function actors(g) { const a = []; for (let p = 0; p < g.n; p++) { const c = can(g, p); if (c.play || c.answer) a.push(p); } return a; }

  root.Truco = Object.freeze({ DECK: Object.freeze(DECK), GOAL, NEXT, NAMES, create, deal, can, play, raise, accept, run, forfeit, abandon, cancel, next, actors, leading, handWinner, power, manilha, rank, suit, team });
  if (typeof module !== 'undefined') module.exports = root.Truco;
})(typeof window !== 'undefined' ? window : globalThis);

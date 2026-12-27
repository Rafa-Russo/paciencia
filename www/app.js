/* Paciência: interface do jogo. As regras, o solucionador e a arte das cartas vêm da biblioteca
   Toranpu (MIT, arte CC0 / domínio público), empacotada em vendor/toranpu.js. */
(() => {
'use strict';
const T = window.Toranpu;
const K = T.klondike, F = T.freecell, SP = T.spider;
const $ = s => document.querySelector(s);

/* ---------- cartas: número 0-51 = naipe*13 + (valor-1), naipes S H D C ---------- */
const SUITL = 'SHDC';
const SUITG = '♠♥♦♣';
const RANKCH = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const rankOf = n => n % 13 + 1;
const suitOf = n => Math.floor(n / 13);
const redOf = n => { const s = suitOf(n); return s === 1 || s === 2; };
const faceId = n => 'A23456789TJQK'[rankOf(n) - 1] + SUITL[suitOf(n)];
const cardText = n => RANKCH[rankOf(n) - 1] + SUITG[suitOf(n)];
const suitRange = (s, n) => Array.from({ length: n }, (_, i) => s * 13 + i);
const cols = (n, from) => Array.from({ length: n }, (_, i) => String(i + from));

const PIPS = {
  1: [[.5, .5]], 2: [[.5, .2], [.5, .8]], 3: [[.5, .2], [.5, .5], [.5, .8]],
  4: [[.3, .22], [.7, .22], [.3, .78], [.7, .78]],
  5: [[.3, .22], [.7, .22], [.5, .5], [.3, .78], [.7, .78]],
  6: [[.3, .22], [.7, .22], [.3, .5], [.7, .5], [.3, .78], [.7, .78]],
  7: [[.3, .22], [.7, .22], [.5, .36], [.3, .5], [.7, .5], [.3, .78], [.7, .78]],
  8: [[.3, .22], [.7, .22], [.5, .36], [.3, .5], [.7, .5], [.5, .64], [.3, .78], [.7, .78]],
  9: [[.3, .2], [.7, .2], [.3, .4], [.7, .4], [.5, .5], [.3, .6], [.7, .6], [.3, .8], [.7, .8]],
  10: [[.3, .2], [.7, .2], [.5, .3], [.3, .4], [.7, .4], [.3, .6], [.7, .6], [.5, .7], [.3, .8], [.7, .8]],
};

/* ---------- baralhos, temas, versos ---------- */
const DECKS = {
  indice: { name: 'Índice grande', ratio: 1.4 },
  ingles: { name: 'Inglês clássico', ratio: 1.5, design: T.ENGLISH_PATTERN },
  realista: { name: 'Realista', ratio: 242.667 / 167.087, design: T.REALISTIC },
};
const THEMES = [
  { id: 'flat', name: 'Flat' },
  { id: 'classico', name: 'Clássico' },
  { id: 'coral', name: 'Escuro coral' },
  { id: 'dourado', name: 'Escuro dourado' },
  { id: 'oled', name: 'OLED (preto puro)' },
];
const BACKS = [
  { id: 'tema', name: 'Do tema' },
  { id: 'red', name: 'Vermelho', lib: 'classic-red' },
  { id: 'blue', name: 'Azul', lib: 'classic-blue' },
  { id: 'ink', name: 'Tinta', lib: 'ink-dots' },
];

/* ---------- jogos: cada um traduz a mesa da Toranpu para a tela ---------- */
const GAMES = {
  klondike: {
    layout: { cols: 7, top: [['s', 0, 'stock'], ['w', 1, 'waste'], ['S', 3, 'found'], ['H', 4, 'found'], ['D', 5, 'found'], ['C', 6, 'found']], tab: cols(7, 1) },
    deal: (seed, o) => K.dealKlondike(K.deckOf(K.dealOfSeed(seed)), { draw: o.draw, passes: 9999 }),
    view(t) {
      const P = [
        { key: 's', kind: 'stock', cards: t.stock, down: t.stock.length },
        { key: 'w', kind: 'waste', cards: t.waste, down: 0 },
      ];
      'SHDC'.split('').forEach((k, i) => P.push({ key: k, kind: 'found', cards: suitRange(i, t.foundation[i]), down: 0 }));
      t.tableau.forEach((c, i) => P.push({ key: String(i + 1), kind: 'tab', cards: c.cards, down: c.down }));
      return P;
    },
    liftable: (t, sp) => K.liftable(t, sp),
    moveFor: (t, sp, to) => K.moveFor(t, sp, to),
    home: (t, sp) => K.homeMove(t, sp),
    stock: t => K.stockMove(t),
    play: (t, m) => K.playKlondike(t, m),
    won: t => K.klondikeWon(t),
    finishing: t => (K.allFaceUp(t) ? K.finishingMoves(t) : null),
    stuck: t => K.stuck(t),
    moves: t => K.movesFrom(t),
    solve: (t, b) => K.solveKlondike(t, b).moves,
    rate: (t, b) => { const r = K.solveKlondike(t, b); return r.moves ? { effort: r.moves.length } : null; },
    isCol: k => /^[1-7]$/.test(k),
    colIndex: k => +k - 1,
    tap(t, sp) {
      const h = K.homeMove(t, sp); if (h) return h;
      if (/^[SHDC]$/.test(sp.pile)) return null;
      for (const pass of [0, 1]) for (let j = 0; j < 7; j++) {
        const to = String(j + 1); if (to === sp.pile) continue;
        if ((pass === 0) !== (t.tableau[j].cards.length > 0)) continue;
        if (pass === 1 && /^[1-7]$/.test(sp.pile) && sp.index === 0) continue;
        const m = K.moveFor(t, sp, to); if (m) return m;
      }
      return null;
    },
    describe(t, m) {
      if (m.kind !== 'carry') return { kind: m.kind };
      let idx, len;
      if (/^[1-7]$/.test(m.from)) { len = t.tableau[+m.from - 1].cards.length; idx = K.carriedFrom(t, +m.from - 1, m.to); }
      else if (m.from === 'w') { len = t.waste.length; idx = len - 1; }
      else { len = t.foundation[SUITL.indexOf(m.from)]; idx = len - 1; }
      return { kind: 'carry', from: m.from, idx, count: len - idx, to: m.to };
    },
    pile: (t, k) => K.pileCards(t, k),
    score(t, m, d) {
      if (m.kind === 'draw') return 2;
      if (m.kind === 'recycle') return 1;
      const toFound = /^[SHDC]$/.test(m.to);
      if (toFound) return 100;
      if (/^[SHDC]$/.test(m.from)) return -30;
      if (m.from === 'w') return 50;
      const col = t.tableau[+m.from - 1];
      const toEmpty = t.tableau[+m.to - 1].cards.length === 0;
      if (d.idx === col.down && col.down > 0) return 70;
      if (d.idx === 0 && toEmpty) return -100;
      if (d.idx === 0) return 15;
      return -50;
    },
  },
  freecell: {
    layout: { cols: 8, top: [['a', 0, 'cell'], ['b', 1, 'cell'], ['c', 2, 'cell'], ['d', 3, 'cell'], ['S', 4, 'found'], ['H', 5, 'found'], ['D', 6, 'found'], ['C', 7, 'found']], tab: cols(8, 1) },
    deal: seed => F.dealFreeCell(K.deckOf(K.dealOfSeed(seed)), 4),
    view(t) {
      const P = [];
      F.CELL_PILES.forEach((k, i) => P.push({ key: k, kind: 'cell', cards: t.cells[i] === null ? [] : [t.cells[i]], down: 0 }));
      'SHDC'.split('').forEach((k, i) => P.push({ key: k, kind: 'found', cards: suitRange(i, t.foundation[i]), down: 0 }));
      t.tableau.forEach((c, i) => P.push({ key: String(i + 1), kind: 'tab', cards: c, down: 0 }));
      return P;
    },
    liftable: (t, sp) => F.freeCellLiftable(t, sp),
    moveFor: (t, sp, to) => F.freeCellMoveFor(t, sp, to),
    home: (t, sp) => F.freeCellHomeMove(t, sp),
    stock: () => null,
    play: (t, m) => F.playFreeCell(t, m),
    won: t => F.freeCellWon(t),
    finishing: t => F.freeCellFinishingMoves(t),
    stuck: t => F.freeCellStuck(t),
    moves: t => F.movesFrom(t),
    solve: (t, b) => F.solveFreeCell(t, b).moves,
    rate: (t, b) => { const r = F.solveFreeCell(t, b); return r.moves ? { effort: r.tables } : null; },
    isCol: k => /^[1-8]$/.test(k),
    colIndex: k => +k - 1,
    tap(t, sp) {
      const h = F.freeCellHomeMove(t, sp); if (h) return h;
      if (/^[SHDC]$/.test(sp.pile)) return null;
      for (const pass of [0, 1]) for (let j = 0; j < 8; j++) {
        const to = String(j + 1); if (to === sp.pile) continue;
        if ((pass === 0) !== (t.tableau[j].length > 0)) continue;
        if (pass === 1 && /^[1-8]$/.test(sp.pile) && sp.index === 0) continue;
        const m = F.freeCellMoveFor(t, sp, to); if (m) return m;
      }
      if (/^[1-8]$/.test(sp.pile)) for (const c of F.CELL_PILES) { const m = F.freeCellMoveFor(t, sp, c); if (m) return m; }
      return null;
    },
    describe(t, m) {
      const len = F.freeCellPileCards(t, m.from).length;
      return { kind: 'carry', from: m.from, idx: len - m.count, count: m.count, to: m.to };
    },
    pile: (t, k) => F.freeCellPileCards(t, k),
    score(t, m, d) {
      if (/^[SHDC]$/.test(m.to)) return 100;
      if (/^[a-d]$/.test(m.to)) return -20;
      if (/^[a-d]$/.test(m.from)) return 60;
      const len = t.tableau[+m.from - 1].length;
      const toEmpty = t.tableau[+m.to - 1].length === 0;
      if (d.idx === 0 && toEmpty) return -100;
      if (d.idx === 0) return 40;
      return 20;
    },
  },
  spider: {
    layout: { cols: 10, top: [['s', 0, 'stock'], ...cols(8, 0).map((k, i) => ['f' + i, 2 + i, 'done'])], tab: cols(10, 0) },
    deal: (seed, o) => SP.dealSpider(SP.spiderDeckOf(SP.spiderDealOfSeed(seed, o.suits), o.suits)),
    view(t) {
      const P = [{ key: 's', kind: 'stock', cards: t.stock, down: t.stock.length }];
      for (let i = 0; i < 8; i++) {
        const cards = i < t.done.length ? Array.from({ length: 13 }, (_, r) => t.done[i] * 13 + 12 - r) : [];
        P.push({ key: 'f' + i, kind: 'done', cards, down: 0 });
      }
      t.tableau.forEach((c, i) => P.push({ key: String(i), kind: 'tab', cards: c.cards, down: c.down }));
      return P;
    },
    liftable: (t, sp) => SP.spiderLiftable(t, sp),
    moveFor: (t, sp, to) => (/^[0-9]$/.test(to) ? SP.spiderMoveFor(t, sp, to) : null),
    home: () => null,
    stock: t => SP.spiderDealMove(t),
    play: (t, m) => SP.playSpider(t, m),
    won: t => SP.spiderWon(t),
    finishing: t => (t.stock.length === 0 && SP.allShowing(t) ? SP.spiderFinishingMoves(t) : null),
    stuck: t => SP.spiderStuck(t),
    moves: t => SP.movesFrom(t),
    solve: (t, b) => SP.solveSpider(t, b).moves,
    rate: (t, b) => { const r = SP.solveSpider(t, b); return r.moves ? { effort: r.tables } : null; },
    isCol: k => /^[0-9]$/.test(k),
    colIndex: k => +k,
    tap: (t, sp) => SP.spiderBestMove(t, sp),
    describe(t, m) {
      if (m.kind !== 'carry') return { kind: m.kind };
      const len = t.tableau[m.from].cards.length;
      return { kind: 'carry', from: String(m.from), idx: len - m.count, count: m.count, to: String(m.to) };
    },
    pile: (t, k) => (/^[0-9]$/.test(k) ? t.tableau[+k].cards : []),
    score(t, m, d) {
      if (m.kind === 'deal') return 1;
      const src = t.tableau[m.from], dst = t.tableau[m.to];
      const foot = src.cards[d.idx], top = dst.cards[dst.cards.length - 1];
      let sc = 5;
      if (top !== undefined && suitOf(top) === suitOf(foot)) sc += 55;
      if (d.idx === src.down && src.down > 0) sc += 40;
      if (d.idx === 0) sc += (dst.cards.length === 0 ? -120 : 25);
      else if (dst.cards.length === 0) sc -= 15;
      return sc;
    },
  },
};
const VARIANTS = [
  { id: 'k1', game: 'klondike', opts: { draw: 1 }, short: 'Klondike · 1 carta' },
  { id: 'k3', game: 'klondike', opts: { draw: 3 }, short: 'Klondike · 3 cartas' },
  { id: 'fc', game: 'freecell', opts: {}, short: 'FreeCell' },
  { id: 's1', game: 'spider', opts: { suits: 1 }, short: 'Spider · 1 naipe' },
  { id: 's2', game: 'spider', opts: { suits: 2 }, short: 'Spider · 2 naipes' },
  { id: 's4', game: 'spider', opts: { suits: 4 }, short: 'Spider · 4 naipes' },
];
const variantOf = id => VARIANTS.find(v => v.id === id) || VARIANTS[1];

/* ---------- estado ---------- */
const board = $('#board');
let S = null;                    // jogo atual
let prefs = { theme: 'coral', deck: 'indice', chip: true, back: 'tema', variant: 'k3', tier: 'any', icons: 'carta' };
let insts = [], nextIid = 0, pileInsts = new Map(), where = new Map();
let L = { cw: 50, ch: 70, gap: 6, W: 360, H: 600, topY: 6, tabY: 90, ox: 0 };
let spots = {}, slotEls = {};
let timerId = null, busy = false, fxRaf = 0, hintTimer = 0, toastTimer = 0, builtGame = null;
const G = () => GAMES[S.game];

const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const hashParams = new URLSearchParams(location.hash.slice(1));
const fmt = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const rnd = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };

function toast(msg, ms = 2600) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  const bar = $('#bar'); if (bar) el.style.bottom = Math.round(innerHeight - bar.getBoundingClientRect().top + 10) + 'px';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}

/* ---------- elementos de carta ---------- */
const faceCache = new Map();
function faceUrl(deck, n) {
  const key = deck + n;
  if (!faceCache.has(key)) {
    const opts = { design: DECKS[deck].design };
    let u = null;
    try { u = T.cardFaceUrl(faceId(n), opts); } catch (e) {}
    if (!u) { const svg = T.cardFaceSvg(faceId(n), opts); u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }
    faceCache.set(key, u);
  }
  return faceCache.get(key);
}
const useSvg = (cls, id, style) => `<svg class="${cls}" viewBox="0 0 100 100"${style ? ` style="${style}"` : ''}><use href="#${id}"/></svg>`;
function buildCardEl(n, deck) {
  deck = deck || prefs.deck;
  const r = rankOf(n), sy = SUITL[suitOf(n)], rk = RANKCH[r - 1];
  const el = document.createElement('div');
  el.className = 'card s' + suitOf(n) + ' ' + (redOf(n) ? 'red' : 'blk') + (deck !== 'indice' ? ' art' : '');
  const idx = `<span class="rk${r === 10 ? ' ten' : ''}">${rk}</span>${useSvg('su', 's' + sy)}`;
  if (deck === 'indice') {
    const mid = r <= 10 ? useSvg('pip big', 's' + sy, 'left:50%;top:67%') : useSvg('face', 'f' + rk);
    el.innerHTML = `<div class="idx tl">${idx}</div>${mid}`;
  } else {
    const img = document.createElement('img');
    img.className = 'artimg'; img.alt = ''; img.draggable = false; img.src = faceUrl(deck, n);
    el.appendChild(img);
    el.insertAdjacentHTML('beforeend', `<div class="idx tl">${idx}</div>`);
  }
  return el;
}
function createInst(num) {
  const el = buildCardEl(num);
  const inst = { iid: nextIid++, num, el, pile: null, idx: 0 };
  el.dataset.iid = inst.iid;
  board.appendChild(el);
  insts[inst.iid] = inst;
  return inst;
}
function clearInsts() {
  board.querySelectorAll('.card').forEach(e => e.remove());
  insts = []; nextIid = 0; pileInsts = new Map(); where = new Map();
}
function rebuildElements() {
  insts.forEach(inst => {
    if (!inst) return;
    const el = buildCardEl(inst.num); el.dataset.iid = inst.iid;
    inst.el.replaceWith(el); inst.el = el;
  });
}

/* ---------- espaços (slots) e layout ---------- */
function buildSlots() {
  Object.values(slotEls).forEach(e => e.remove());
  slotEls = {};
  const lay = G().layout;
  const mk = (key, kind) => {
    const s = document.createElement('div');
    s.className = 'slot'; s.dataset.pile = key; s.dataset.kind = kind;
    if (kind === 'found') s.innerHTML = useSvg('', 's' + key);
    board.insertBefore(s, board.firstChild);
    slotEls[key] = s;
  };
  lay.top.forEach(([key, , kind]) => mk(key, kind));
  lay.tab.forEach(key => mk(key, 'tab'));
  builtGame = S.game;
}
function computeLayout() {
  const W = board.clientWidth || 360, H = board.clientHeight || 600;
  const lay = G().layout, nc = lay.cols;
  const gap = Math.max(3, Math.round(W * (nc > 8 ? .011 : .016)));
  const pad = Math.max(4, Math.round(W * .014));
  const ratio = DECKS[prefs.deck].ratio;
  // tela baixa (celular deitado, na web): a altura manda, para sobrar espaço para as colunas abaixo do topo
  const cw = Math.max(20, Math.min(112, Math.floor((W - 2 * pad - (nc - 1) * gap) / nc), Math.floor((H - 30) / 3.4 / ratio)));
  const ch = Math.round(cw * ratio);
  const ox = Math.round((W - (nc * cw + (nc - 1) * gap)) / 2);
  L = { cw, ch, gap, W, H, ox, topY: 6, tabY: 6 + ch + Math.round(gap * 3) };
  board.style.setProperty('--cw', cw + 'px');
  board.style.setProperty('--ratio', ratio);
  const xs = i => ox + i * (cw + gap);
  spots = {};
  lay.top.forEach(([key, col, kind]) => { spots[key] = { x: xs(col), y: L.topY, kind }; });
  lay.tab.forEach((key, i) => { spots[key] = { x: xs(i), y: L.tabY, kind: 'tab' }; });
  Object.entries(spots).forEach(([key, p]) => {
    const el = slotEls[key]; if (el) el.style.transform = `translate3d(${p.x}px,${p.y}px,0)`;
  });
}

/* ---------- ligar cartas (instâncias) às pilhas da mesa ---------- */
function reconcile(view) {
  const free = new Map();
  insts.forEach(inst => { if (!inst) return; if (!free.has(inst.num)) free.set(inst.num, []); free.get(inst.num).push(inst); });
  const result = new Map(), deferred = [];
  for (const p of view) {
    const arr = new Array(p.cards.length).fill(null);
    result.set(p.key, arr);
    p.cards.forEach((num, i) => {
      const list = free.get(num);
      let at = -1;
      if (list) for (let j = 0; j < list.length; j++) if (list[j].pile === p.key) { at = j; break; }
      if (at >= 0) arr[i] = list.splice(at, 1)[0]; else deferred.push([arr, i, num]);
    });
  }
  for (const [arr, i, num] of deferred) {
    const list = free.get(num);
    arr[i] = list && list.length ? list.shift() : createInst(num);
  }
  free.forEach(list => list.forEach(inst => { inst.el.remove(); insts[inst.iid] = null; }));
  result.forEach((arr, key) => arr.forEach((inst, i) => { inst.pile = key; inst.idx = i; }));
  pileInsts = result;
}
const basePos = new Map();
function setPos(inst, x, y, z, down, flat, delay) {
  const el = inst.el;
  el.style.transform = `translate3d(${x}px,${y}px,0)`;
  el.style.zIndex = z;
  el.style.transitionDelay = delay ? delay + 'ms' : '';
  el.classList.toggle('down', down);
  el.classList.toggle('flat', flat);
  basePos.set(inst.iid, [x, y]);
}
function place(view, deal) {
  const { cw, ch } = L;
  const U = cw * .6, D = cw * .2;
  where = new Map();
  const nTab = G().layout.tab.length;
  view.forEach(p => {
    const arr = pileInsts.get(p.key), sp = spots[p.key];
    if (!arr || !sp) return;
    arr.forEach((inst, i) => where.set(inst.iid, { pile: p.key, idx: i, kind: p.kind }));
    if (p.kind === 'tab') {
      let total = 0;
      for (let i = 0; i < arr.length - 1; i++) total += i < p.down ? D : U;
      const avail = L.H - sp.y - ch - 10;
      const k = total > avail && total > 0 ? Math.max(L.H < 420 ? .25 : .4, avail / total) : 1;
      const ci = G().colIndex(p.key);
      let y = sp.y;
      arr.forEach((inst, i) => {
        setPos(inst, sp.x, y, 10 + i, i < p.down, false, deal ? (i * nTab + ci) * 14 : 0);
        y += (i < p.down ? D : U) * k;
      });
    } else if (p.kind === 'waste') {
      const n = arr.length, fan = true;
      arr.forEach((inst, i) => setPos(inst, sp.x + (fan ? Math.max(0, i - (n - 3)) : 0) * cw * .24, sp.y, 10 + i, false, i < n - 3, 0));
    } else {
      arr.forEach((inst, i) => setPos(inst, sp.x, sp.y, 10 + i, i < p.down, i < arr.length - 1, 0));
    }
  });
}
function render(opts = {}) {
  if (!S) return;
  if (builtGame !== S.game) buildSlots();
  const A = G(), view = A.view(S.table);
  computeLayout();
  if (opts.instant || opts.deal) board.classList.add('instant');
  reconcile(view);
  if (opts.deal) {
    const st = spots[A.layout.top[0][0]];
    insts.forEach(inst => { if (inst) inst.el.style.transform = `translate3d(${st.x}px,${st.y}px,0)`; });
  }
  if (opts.instant || opts.deal) void board.offsetWidth;
  place(view, opts.deal);
  if (opts.instant || opts.deal) {
    void board.offsetWidth;
    board.classList.remove('instant');
  }
  if (opts.deal) setTimeout(() => insts.forEach(i => { if (i) i.el.style.transitionDelay = ''; }), 1800);
  updateUi();
  saveSoon();
}
function updateUi() {
  const v = variantOf(S.variant);
  let name = v.short;
  if (S.game === 'spider') name += ` · ${Math.ceil(S.table.stock.length / 10)} dist.`;
  $('#gname').textContent = name.replace(' · ', '\u00a0· ');
  $('#moves').textContent = S.moves;
  $('#time').textContent = fmt(S.t);
  $('#undo').disabled = !S.hist.length || S.won;
  // recicla o descarte no Klondike
  if (slotEls.s) slotEls.s.textContent = S.game === 'klondike' && !S.table.stock.length && S.table.waste.length ? '↻' : '';
  let fin = null;
  if (!S.won) { try { fin = G().finishing(S.table); } catch (e) { fin = null; } }
  S.fin = fin && fin.length ? fin : null;
  $('#finish').classList.toggle('on', !!S.fin);
}

/* ---------- partida ---------- */
function startTimer() { S.started = true; if (menuOpen() || document.hidden) return; if (!timerId && !S.won) timerId = setInterval(() => { S.t++; $('#time').textContent = fmt(S.t); }, 1000); }
const menuOpen = () => !!document.querySelector('.ov.on:not(#win)');
/** Relógio das paciências só corre com o jogo começado, sem menu aberto e com o app na frente. */
function syncPause() {
  if (MS) MS.resume();
  if (!S) return;
  if (menuOpen() || document.hidden || S.won) stopTimer();
  else if (S.started) startTimer();
}
/** Fecha o que estiver por cima (confirmação, depois menus, depois o resultado). Devolve se fechou algo. */
function closeTop() {
  for (const id of ['modal', 'sheetMp', 'sheetDead', 'sheetCfg', 'sheetNew', 'win']) {
    const el = $('#' + id);
    if (el.classList.contains('on')) { if (id === 'sheetMp') { closeMp(); return true; } el.classList.remove('on'); if (id === 'win') clearFx(); return true; }
  }
  return false;
}
function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }
function startVariant(id, opts = {}) {
  stopMesa(); stop21(); stop21Net();
  if (SPD) { stopSpeed(); $('#win h2').textContent = 'Você venceu!'; $('#winNew').textContent = 'Novo jogo'; }
  prefs.speed = false; busy = false; drag = null;
  const v = variantOf(id);
  prefs.variant = v.id; savePrefs();
  stopTimer(); clearFx(); clearHint();
  $('#win').classList.remove('on'); $('#sheetDead').classList.remove('on');
  const seed = opts.seed || Math.floor(rnd() * 999999) + 1;
  S = { variant: v.id, game: v.game, opts: v.opts, seed, table: GAMES[v.game].deal(seed, v.opts), hist: [], moves: 0, t: 0, started: false, won: false, fin: null, since: 0 };
  S.best = progressOf(S.table);
  buildSlots(); clearInsts();
  const view = G().view(S.table);
  view.forEach(p => p.cards.forEach(num => { createInst(num).pile = p.key; }));
  render({ deal: !opts.noAnim, instant: !!opts.noAnim });
}
function applyMove(m) {
  const A = G();
  const next = A.play(S.table, m);
  if (!next) return false;
  clearHint(); cancelSearch(); S.lost = false;
  S.hist.push({ table: S.table, moves: S.moves });
  if (S.hist.length > 250) S.hist.shift();
  S.table = next;
  if (m.kind !== 'draw' && m.kind !== 'recycle' && m.kind !== 'deal') S.moves++;
  startTimer();
  const pg = progressOf(S.table);
  if (pg > S.best) { S.best = pg; S.since = 0; } else S.since++;
  render();
  if (A.won(S.table)) { S.won = true; stopTimer(); render(); const me = S; setTimeout(() => { if (S === me) showWin(); }, 450); }
  else if (A.stuck(S.table)) showDead();
  else checkStagnation();
  return true;
}
function undo() {
  if (!S || !S.hist.length || S.won || busy) return;
  clearHint();
  const h = S.hist.pop(); S.table = h.table; S.moves = h.moves; S.lost = false;
  render();
}
function doStock() {
  const m = G().stock(S.table);
  if (m) { applyMove(m); return; }
  if (S.game === 'spider' && S.table.stock.length) toast('Preencha todas as colunas antes de distribuir mais cartas.');
}
function runAuto() {
  if (busy || !S.fin) return;
  busy = true;
  const list = S.fin.slice(), me = S;
  const step = () => {
    if (S !== me) return;              // começou outro jogo no meio: startVariant já liberou a mesa
    let go = false;
    try {
      const m = list.shift();
      go = !!m && !S.won && applyMove(m) && !S.won && list.length > 0;
    } catch (e) { go = false; }
    if (go) setTimeout(step, 110); else busy = false;
  };
  step();
}

/* ---------- jogo sem saída: busca exata ---------- */
/* Percorre TODAS as posições alcançáveis (cada uma uma vez só). Se acabar sem achar vitória, o jogo está sem saída de verdade.
   Roda em fatias curtas para não travar a tela, tem teto de posições e é cancelada na primeira jogada do usuário. */
const EXACT_CAP = 120000;       // posições
const EXACT_MS = 1500;          // teto de tempo total
const exactCache = new Map();
function progressOf(t) {
  if (S.game === 'klondike') return t.foundation.reduce((x, y) => x + y, 0) * 2 - t.tableau.reduce((x, c) => x + c.down, 0);
  if (S.game === 'freecell') return t.foundation.reduce((x, y) => x + y, 0);
  return t.done.length * 20 - t.tableau.reduce((x, c) => x + c.down, 0) - t.stock.length / 10;
}
const ch = n => String.fromCharCode(48 + n);
function stateKey(game, t) {
  if (game === 'klondike') return t.foundation.join('') + '|' + t.stock.map(ch).join('') + '|' + t.waste.map(ch).join('') + '|' + t.tableau.map(c => c.down + c.cards.map(ch).join('')).sort().join('/');
  if (game === 'freecell') return t.foundation.join('') + '|' + t.cells.filter(x => x !== null).sort((x, y) => x - y).map(ch).join('') + '|' + t.tableau.map(c => c.map(ch).join('')).sort().join('/');
  return t.done.length + '|' + t.stock.length + '|' + t.tableau.map(c => c.down + c.cards.map(ch).join('')).sort().join('/');
}
const isHome = to => typeof to === 'string' && /^[SHDC]$/.test(to);
function safeHomeMove(A, t, moves) {
  if (S.game === 'spider') return null;
  const f = S.game === 'klondike' ? t.foundation : t.foundation;
  for (const m of moves) {
    if (m.kind !== 'carry' || !isHome(m.to)) continue;
    const pile = A.pile(t, m.from), card = pile[pile.length - 1];
    if (card === undefined) continue;
    const r = rankOf(card);
    if (r <= 2) return m;
    const red = redOf(card);
    if ([0, 1, 2, 3].filter(s => (s === 1 || s === 2) !== red).every(s => f[s] >= r - 1)) return m;
  }
  return null;
}
/** Resolve: { result: 'win'|'dead'|'unknown', line } */
function exactSearch(game, start, token) {
  const A = GAMES[game];
  return new Promise(resolve => {
    const t0 = performance.now();
    const seen = new Set([stateKey(game, start)]);
    const stack = [{ t: start, ms: null, i: 0, via: null }];
    let nodes = 1, capped = false;
    const path = () => stack.map(f => f.via).filter(Boolean);
    const step = () => {
      if (S.searchToken !== token) return resolve({ result: 'cancel' });
      const slice = performance.now() + 8;
      while (stack.length) {
        if (performance.now() > slice) { setTimeout(step, 4); return; }   // 8 ms de trabalho, 4 ms de descanso
        if (performance.now() - t0 > EXACT_MS) return resolve({ result: 'unknown' });
        const fr = stack[stack.length - 1];
        if (fr.ms === null) {
          const all = A.moves(fr.t);
          const safe = safeHomeMove(A, fr.t, all);
          fr.ms = safe ? [safe] : all.map(m => [A.score(fr.t, m, A.describe(fr.t, m)), m]).sort((x, y) => y[0] - x[0]).map(x => x[1]);
        }
        if (fr.i >= fr.ms.length) { stack.pop(); continue; }
        const m = fr.ms[fr.i++];
        const n = A.play(fr.t, m);
        if (!n) continue;
        if (A.won(n)) return resolve({ result: 'win', line: [...path(), m] });
        const k = stateKey(game, n);
        if (seen.has(k)) continue;
        if (nodes >= EXACT_CAP) { capped = true; continue; }
        seen.add(k); nodes++;
        stack.push({ t: n, ms: null, i: 0, via: m });
      }
      resolve({ result: capped ? 'unknown' : 'dead', nodes });
    };
    step();
  });
}
/** Análise da posição atual: usa o solucionador rápido da biblioteca primeiro e só então a busca exata. */
async function analyse() {
  const t = S.table, key = S.variant + stateKey(S.game, t);
  if (exactCache.has(key)) return exactCache.get(key);
  let line = null;
  try { line = G().solve(t, 12000); } catch (e) {}
  if (line && line.length) { const r = { result: 'win', line }; exactCache.set(key, r); return r; }
  S.searchToken = (S.searchToken || 0) + 1;
  const r = await exactSearch(S.game, t, S.searchToken);
  if (r.result !== 'cancel') exactCache.set(key, r);
  return r;
}
function cancelSearch() { if (S) S.searchToken = (S.searchToken || 0) + 1; }
function showDead(proven = true) {
  if (!S || S.won) return;
  clearHint();
  S.lost = true;
  S.since = 0;
  $('#sheetDead').classList.add('on');
}
function checkStagnation() {
  if (S.won || S.since < 40 || $('#sheetDead').classList.contains('on')) return;
  S.since = 20;                                   // confere de novo só depois de mais 20 jogadas
  analyse().then(r => {
    if (!S || S.won) return;
    if (r.result === 'dead') showDead();
    else if (r.result === 'unknown') S.since = -40; // não deu para provar: espera bem mais antes de gastar bateria de novo
  });
}

/* ---------- dica ---------- */
function clearHint() {
  clearTimeout(hintTimer);
  board.querySelectorAll('.hint').forEach(e => e.classList.remove('hint'));
}
function hintMove(t) {
  const A = GAMES[S.game];
  let line = null;
  try { line = A.solve(t, 6000); } catch (e) {}
  if (line && line.length) return { move: line[0], solved: true };
  const moves = A.moves(t);
  if (!moves.length) return null;
  const key = x => JSON.stringify(x, (k, v) => (k === 'recycles' ? undefined : v));
  const seen = new Set(S.hist.map(h => key(h.table)));
  seen.add(key(t));
  let best = null, bestScore = -1e9;
  moves.forEach(m => {
    const n = A.play(t, m);
    if (!n || seen.has(key(n))) return;       // não sugere voltar a uma posição já vista
    const sc = A.score(t, m, A.describe(t, m));
    if (sc > bestScore) { bestScore = sc; best = m; }
  });
  return best ? { move: best, solved: false, score: bestScore } : null;
}
function describeHint(h) {
  const A = G(), t = S.table, m = h.move, d = A.describe(t, m);
  if (d.kind === 'draw') return { text: 'Compre uma carta do baralho.', src: [], dst: 's' };
  if (d.kind === 'recycle') return { text: 'Vire o descarte de volta para o baralho.', src: [], dst: 's' };
  if (d.kind === 'deal') return { text: 'Distribua uma nova linha de cartas.', src: [], dst: 's' };
  const fromCards = A.pile(t, d.from);
  const card = fromCards[d.idx];
  const srcIdx = []; for (let i = d.idx; i < fromCards.length; i++) srcIdx.push(i);
  const toCards = A.pile(t, d.to);
  const kind = spots[d.to] ? spots[d.to].kind : 'tab';
  let where;
  if (kind === 'found') where = 'para a fundação';
  else if (kind === 'cell') where = 'para um espaço livre';
  else if (!toCards.length) where = 'para a coluna vazia';
  else where = 'sobre o ' + cardText(toCards[toCards.length - 1]);
  const extra = d.count > 1 ? ` (${d.count} cartas)` : '';
  return { text: `Mova o ${cardText(card)}${extra} ${where}.`, src: srcIdx.map(i => [d.from, i]), dst: d.to, dstEmpty: !toCards.length };
}
async function showHint() {
  if (!S || S.won || busy) return;
  clearHint();
  const t = S.table;
  if (G().stuck(t)) { showDead(); return; }
  let h = hintMove(t);
  if (!h || (!h.solved && h.score <= 0)) {
    toast('Analisando as jogadas…', 5000);
    const r = await analyse();
    if (S.table !== t) return;                    // o jogo andou enquanto isso
    if (r.result === 'dead') { $('#toast').classList.remove('on'); showDead(); return; }
    if (r.result === 'win') h = { move: r.line[0], solved: true };
    else if (!h) { toast('Não achei uma jogada boa, mas não consegui provar que acabou. Tente voltar algumas jogadas.', 5000); return; }
  }
  const info = describeHint(h);
  info.src.forEach(([pile, i]) => { const inst = pileInsts.get(pile)[i]; if (inst) inst.el.classList.add('hint'); });
  const dstArr = pileInsts.get(info.dst) || [];
  if (dstArr.length && !info.dstEmpty) dstArr[dstArr.length - 1].el.classList.add('hint');
  else if (slotEls[info.dst]) slotEls[info.dst].classList.add('hint');
  if (!info.src.length && dstArr.length) dstArr[dstArr.length - 1].el.classList.add('hint');
  toast(info.text, 3200);
  hintTimer = setTimeout(clearHint, 3400);
}

/* ---------- toque e arrasto ---------- */
let drag = null;
board.addEventListener('pointerdown', e => {
  if (!S || busy || S.won || e.button > 0) return;
  clearHint();
  const cardEl = e.target.closest('.card'), slot = e.target.closest('.slot');
  if (cardEl) {
    const inst = insts[+cardEl.dataset.iid], w = inst && where.get(inst.iid);
    if (!w) return;
    if (w.kind === 'stock') { doStock(); return; }
    const sp = { pile: w.pile, index: w.idx };
    let lift = [];
    try { lift = G().liftable(S.table, sp); } catch (er) {}
    if (!lift.length) return;
    drag = { sp, n: lift.length, sx: e.clientX, sy: e.clientY, moving: false, pid: e.pointerId, el: cardEl,
      insts: pileInsts.get(w.pile).slice(w.idx) };
  } else if (slot && slot.dataset.kind === 'stock') doStock();
});
window.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  if (!drag.moving && Math.hypot(dx, dy) > 7) {
    drag.moving = true;
    drag.insts.forEach((inst, i) => { inst.el.classList.add('drag'); inst.el.style.zIndex = 1000 + i; inst.el.style.transitionDelay = ''; });
  }
  if (drag.moving) drag.insts.forEach(inst => { const [x, y] = basePos.get(inst.iid); inst.el.style.transform = `translate3d(${x + dx}px,${y + dy}px,0)`; });
});
function endDrag(e, cancel) {
  if (!drag || e.pointerId !== drag.pid) return;
  const d = drag; drag = null;
  if (d.moving) {
    d.insts.forEach(inst => inst.el.classList.remove('drag'));
    const [bx, by] = basePos.get(d.insts[0].iid);
    const cx = bx + (e.clientX - d.sx) + L.cw / 2, cy = by + (e.clientY - d.sy) + L.ch / 2;
    const m = cancel ? null : resolveDrop(d.sp, cx, cy);
    if (!(m && applyMove(m))) render();
  } else if (!cancel) {
    let m = null;
    try { m = G().tap(S.table, d.sp); } catch (er) {}
    if (!(m && applyMove(m))) { d.el.classList.remove('shake'); void d.el.offsetWidth; d.el.classList.add('shake'); }
  }
}
window.addEventListener('pointerup', e => endDrag(e, false));
window.addEventListener('pointercancel', e => endDrag(e, true));
function resolveDrop(sp, cx, cy) {
  const A = G(), t = S.table, lay = A.layout;
  if (cy < L.tabY - L.gap * .5) {
    const near = lay.top.filter(([k, , kind]) => (kind === 'found' || kind === 'cell') && Math.abs(cx - (spots[k].x + L.cw / 2)) < L.cw * .9)
      .sort((a, b) => Math.abs(cx - spots[a[0]].x) - Math.abs(cx - spots[b[0]].x));
    for (const [k, , kind] of near) {
      const m = kind === 'found' ? A.home(t, sp) : A.moveFor(t, sp, k);
      if (m) return m;
    }
  }
  const cand = lay.tab.map(k => ({ k, d: Math.abs(cx - (spots[k].x + L.cw / 2)) })).filter(o => o.d < L.cw * .8).sort((a, b) => a.d - b.d);
  for (const o of cand) { if (o.k === sp.pile) continue; const m = A.moveFor(t, sp, o.k); if (m) return m; }
  return null;
}

/* ---------- recordes ---------- */
function loadStats() { try { return JSON.parse(lsGet('pac2.stats') || '{}'); } catch (e) { return {}; } }
/** Registra uma vitória; devolve quais recordes foram batidos. */
function recordWin(variant, t, moves) {
  const all = loadStats(), r = all[variant] || { wins: 0, bestTime: null, bestMoves: null };
  const out = { time: r.bestTime === null || t < r.bestTime, moves: r.bestMoves === null || moves < r.bestMoves, first: r.wins === 0 };
  r.wins++;
  if (out.time) r.bestTime = t;
  if (out.moves) r.bestMoves = moves;
  all[variant] = r; lsSet('pac2.stats', JSON.stringify(all));
  return out;
}
/** Número inteiro não negativo ou null: o que vem do armazenamento local não vira HTML. */
const safeInt = v => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(0, Math.floor(+v)) : null);
function renderRecords() {
  const all = loadStats();
  const rows = VARIANTS.map(v => {
    const raw = all[v.id];
    const r = raw && typeof raw === 'object' ? { bestTime: safeInt(raw.bestTime), bestMoves: safeInt(raw.bestMoves), wins: safeInt(raw.wins) || 0 } : null;
    return `<div class="rec"><span><b>${v.short}</b></span><span>${r && r.bestTime !== null ? fmt(r.bestTime) : '-'}</span><span>${r && r.bestMoves !== null ? r.bestMoves : '-'}</span><span>${r ? r.wins : 0}</span></div>`;
  });
  $('#recList').innerHTML = '<div class="rec h"><span>Jogo</span><span>Tempo</span><span>Jogadas</span><span>Vit.</span></div>' + rows.join('');
  const b = all.bj && typeof all.bj === 'object' ? all.bj : {}, n = v => (safeInt(v) === null ? '-' : money(safeInt(v)));
  $('#recList').insertAdjacentHTML('beforeend', `<div class="rec h"><span>Fichas</span><span>Saldo</span><span>Seguidas</span><span>Vit.</span></div><div class="rec"><span><b>21</b></span><span>${n(b.bestBank)}</span><span>${n(b.bestStreak)}</span><span>${safeInt(b.wins) || 0}</span></div>`);
  const m = [['tr', 'Truco'], ['pk', 'Poker']].map(([k, name]) => { const r = all[k] && typeof all[k] === 'object' ? all[k] : {}; return `<div class="rec"><span><b>${name}</b></span><span>${safeInt(r.games) || 0}</span><span>${safeInt(r.best) || 0}</span><span>${safeInt(r.wins) || 0}</span></div>`; });
  $('#recList').insertAdjacentHTML('beforeend', '<div class="rec h"><span>Mesas</span><span>Partidas</span><span>Seguidas</span><span>Vit.</span></div>' + m.join(''));
}

/* ---------- vitória ---------- */
function showWin() {
  $('#win h2').textContent = 'Você venceu!';
  const rec = recordWin(S.variant, S.t, S.moves);
  const best = loadStats()[S.variant];
  const tags = (rec.first ? '' : (rec.time ? '<span class="newrec">Novo recorde de tempo!</span>' : '') + (rec.moves ? '<span class="newrec">Novo recorde de jogadas!</span>' : ''));
  $('#winStats').innerHTML = `${safeInt(S.moves) || 0} jogadas em ${fmt(safeInt(S.t) || 0)}<br><small>Seus recordes: ${fmt(safeInt(best.bestTime) || 0)} · ${safeInt(best.bestMoves) || 0} jogadas</small>` + (tags ? '<br>' + tags : '<br><span class="newrec">Primeira vitória neste modo!</span>');
  renderRecords();
  $('#win').classList.add('on');
  celebrate();
}
function clearFx() { cancelAnimationFrame(fxRaf); $('#fx').innerHTML = ''; }
function celebrate() {
  const fx = $('#fx'); fx.innerHTML = '';
  fx.style.setProperty('--cw', L.cw + 'px'); fx.style.setProperty('--ratio', DECKS[prefs.deck].ratio);
  const br = board.getBoundingClientRect();
  const homes = G().layout.top.filter(([, , k]) => k === 'found' || k === 'done').map(([k]) => spots[k]);
  const parts = []; let n = 0, last = 0;
  const loop = ts => {
    if (!S.won) return;
    if (n < 52 && ts - last > 140) {
      last = ts;
      const sp = homes[n % homes.length];
      const el = buildCardEl(Math.floor(Math.random() * 52)); el.style.transition = 'none'; fx.appendChild(el);
      parts.push({ el, x: br.left + sp.x, y: br.top + sp.y, vx: (Math.random() * 4 + 2) * (Math.random() < .5 ? -1 : 1), vy: -Math.random() * 6 });
      n++;
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.vy += .55; p.x += p.vx; p.y += p.vy;
      const floor = innerHeight - L.ch;
      if (p.y > floor) { p.y = floor; p.vy *= -.74; }
      p.el.style.transform = `translate3d(${p.x}px,${p.y}px,0)`;
      if (p.x < -L.cw * 1.2 || p.x > innerWidth + L.cw) { p.el.remove(); parts.splice(i, 1); }
    }
    fxRaf = requestAnimationFrame(loop);
  };
  fxRaf = requestAnimationFrame(loop);
}

/* ---------- preferências e janelas ---------- */
function savePrefs() { lsSet('pac2.prefs', JSON.stringify(prefs)); }
function backCss() {
  const b = BACKS.find(x => x.id === prefs.back);
  if (!b || !b.lib) return '';
  try { return `url(${JSON.stringify(T.cardBackUrl(b.lib))}) center/100% 100% no-repeat`; } catch (e) { return ''; }
}
function applyPrefs(rebuild) {
  document.documentElement.dataset.theme = prefs.theme;
  const colors = { flat: '#262f47', classico: '#123a25', coral: '#0f1115', dourado: '#0f1115', oled: '#000000' };
  document.querySelector('meta[name=theme-color]').content = colors[prefs.theme];
  board.classList.toggle('nochip', !prefs.chip);
  const css = backCss();
  if (css) document.documentElement.style.setProperty('--back', css); else document.documentElement.style.removeProperty('--back');
  document.querySelectorAll('#themeList .tbtn').forEach(b => b.classList.toggle('sel', b.dataset.id === prefs.theme));
  document.querySelectorAll('#deckList .tbtn').forEach(b => b.classList.toggle('sel', b.dataset.id === prefs.deck));
  document.querySelectorAll('#backList .tbtn').forEach(b => b.classList.toggle('sel', b.dataset.id === prefs.back));
  document.querySelectorAll('#iconList .tbtn').forEach(b => b.classList.toggle('sel', b.dataset.id === prefs.icons));
  document.querySelectorAll('#chipSeg button').forEach(b => b.classList.toggle('sel', (b.dataset.v === '1') === prefs.chip));
  document.querySelectorAll('#deckList .prev').forEach(p => p.classList.toggle('nochip', !prefs.chip));
  savePrefs();
  if (rebuild && S) { rebuildElements(); render({ instant: true }); }
  if (MS) MS[rebuild ? 'rebuild' : 'render'](true);
  if (rebuild && TO) { clear21(); render21(true); }
  if (rebuild && TN) { clear21(); render21Net(true); }
  if (rebuild && SPD) { spEls.forEach((el, k) => { if (k[0] === 'c') { el.remove(); spEls.delete(k); } }); spEndDrags(); spRender(true); }
}
function buildConfigUi() {
  const tl = $('#themeList');
  THEMES.forEach(t => {
    const b = document.createElement('button'); b.className = 'tbtn'; b.dataset.id = t.id;
    const prev = document.createElement('div'); prev.className = 'prev'; prev.dataset.theme = t.id;
    prev.style.setProperty('--cw', '32px'); prev.style.setProperty('--ratio', '1.4');
    [12, 24, 32, 39].forEach(n => prev.appendChild(buildCardEl(n, 'indice')));   // um naipe de cada: mostra as quatro cores
    b.appendChild(prev); b.appendChild(document.createTextNode(t.name));
    b.onclick = () => { prefs.theme = t.id; applyPrefs(false); };
    tl.appendChild(b);
  });
  const dl = $('#deckList');
  Object.entries(DECKS).forEach(([id, d]) => {
    const b = document.createElement('button'); b.className = 'tbtn'; b.dataset.id = id;
    const prev = document.createElement('div'); prev.className = 'prev';
    prev.style.setProperty('--cw', '36px'); prev.style.setProperty('--ratio', d.ratio);
    [12, 24, 6].forEach(n => prev.appendChild(buildCardEl(n, id)));
    b.appendChild(prev); b.appendChild(document.createTextNode(d.name));
    b.onclick = () => { prefs.deck = id; applyPrefs(true); };
    dl.appendChild(b);
  });
  const bl = $('#backList');
  BACKS.forEach(bk => {
    const b = document.createElement('button'); b.className = 'tbtn'; b.dataset.id = bk.id;
    if (bk.lib) { const img = document.createElement('img'); try { img.src = T.cardBackUrl(bk.lib); } catch (e) {} b.appendChild(img); }
    else { const sw = document.createElement('div'); sw.className = 'bsw'; b.appendChild(sw); }
    b.appendChild(document.createTextNode(bk.name));
    b.onclick = () => { prefs.back = bk.id; applyPrefs(false); };
    bl.appendChild(b);
  });
  const il = $('#iconList');
  Object.entries(GameIcons.STYLES).forEach(([id, st]) => {
    const b = document.createElement('button'); b.className = 'tbtn'; b.dataset.id = id;
    b.innerHTML = `<div class="icons">${['klondike', 'spider', 'speed'].map(g => GameIcons.svg(id, g)).join('')}</div>${st.name}`;
    b.onclick = () => { prefs.icons = id; applyPrefs(false); };
    il.appendChild(b);
  });
  $('#chipSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; prefs.chip = b.dataset.v === '1'; applyPrefs(false); };
}
/* ---------- menu "Novo jogo": uma linha por jogo, com os modos em botões ---------- */
const FAMILIES = [
  { game: 'klondike', name: 'Klondike', sub: 'O clássico', modes: [['k1', '1 carta'], ['k3', '3 cartas']], lead: 'k3' },
  { game: 'freecell', name: 'FreeCell', sub: 'Tudo à vista, 4 espaços livres', modes: [['fc', 'Jogar']], lead: 'fc' },
  { game: 'spider', name: 'Spider', sub: 'Sequências do rei ao ás', modes: [['s1', '1 naipe'], ['s2', '2 naipes'], ['s4', '4 naipes']], lead: 's1' },
  { game: 'speed', name: 'Speed', sub: 'Tempo real', modes: [['sp', 'Robô'], ['spmp', 'A dois']], lead: 'sp' },
  { game: '21', name: '21', sub: 'Blackjack contra a banca', modes: [['bj', 'Sozinho'], ['bjmp', 'A dois']], lead: 'bj' },
  { game: 'truco', name: 'Truco', sub: 'Paulista, contra robôs ou amigos', modes: [['tr2', '1 contra 1'], ['tr4', 'Em dupla'], ['trmp', 'Com amigos']], lead: 'tr4' },
  { game: 'poker', name: 'Poker', sub: "Texas Hold'em, contra robôs ou amigos", modes: [['pk4', '4 na mesa'], ['pk6', '6 na mesa'], ['pkmp', 'Com amigos']], lead: 'pk4' },
];
const currentMode = () => (MS ? (MS.net ? MS.id.slice(0, 2) + 'mp' : MS.id) : TN ? 'bjmp' : TO ? 'bj' : SPD ? (SPD.net ? 'spmp' : 'sp') : S ? S.variant : null);

function buildNewUi() {
  const tr = $('#tierRow'); tr.innerHTML = '';
  TIERS.forEach(([k, name]) => {
    const b = document.createElement('button'); b.textContent = name; if ((prefs.tier || 'any') === k) b.className = 'sel';
    b.onclick = () => { prefs.tier = k; savePrefs(); buildNewUi(); prefetchSoon(); };
    tr.appendChild(b);
  });
  const list = $('#newList'); list.innerHTML = '';
  const now = currentMode();
  FAMILIES.forEach(f => {
    const row = document.createElement('div'); row.className = 'game'; row.dataset.game = f.game;
    const here = f.modes.some(([id]) => id === now);
    const art = document.createElement('button');
    art.className = 'mini'; art.tabIndex = -1; art.setAttribute('aria-hidden', 'true');   // repete os botões ao lado: fora da leitura de tela
    art.innerHTML = GameIcons.svg(prefs.icons, f.game);
    art.onclick = () => requestNew(here ? now : f.modes.some(([id]) => id === prefs.variant) ? prefs.variant : f.lead);   // tocar na figura: o último modo jogado
    const info = document.createElement('div'); info.className = 'info';
    info.innerHTML = `<b>${f.name}${here ? '<i>Atual</i>' : ''}</b><small>${f.sub}</small><div class="modes"></div>`;
    f.modes.forEach(([id, label]) => {
      const b = document.createElement('button'); b.className = 'play' + (id === now ? ' sel' : ''); b.dataset.id = id; b.textContent = label;
      b.setAttribute('aria-label', label === 'Jogar' ? `Jogar ${f.name}` : `${f.name}, ${label}`);
      b.onclick = () => requestNew(id);
      info.lastChild.appendChild(b);
    });
    row.append(art, info); list.appendChild(row);
  });
}
let modalYes = null;
function confirmBox(text, yes, label) {
  $('#modalText').textContent = text; $('#modalYes').textContent = label || 'Continuar';
  modalYes = yes; $('#modal').classList.add('on');
}
/* ---------- Speed: jogo em tempo real contra o robô (regras em speed.js) ---------- */
const SE = window.SpeedEngine;
const SPEED_V = { id: 'sp', game: 'speed', short: 'Speed' };
const SPEED_LEVEL = { any: 'normal', easy: 'facil', mid: 'normal', hard: 'dificil' };
const SPEED_NAME = { facil: 'Fácil', normal: 'Normal', dificil: 'Difícil' };
let SPD = null, spTimer = null, spLast = 0, spEls = new Map(), spSel = null, spGeo = null, spHintT = null;
const spBoard = $('#speedBoard');
const speedActive = () => !!SPD;
function stopSpeed() {
  if (SPD && SPD.net && SPD.mp) {   // partida em rede: avisa o outro e fecha a conexão
    const m = SPD.mp; SPD.mp = null; if (MPX === m) MPX = null;
    m.leave();
  }
  $('#win').classList.remove('net'); $('#winNew').disabled = false;
  clearInterval(spTimer); spTimer = null; SPD = null; spSel = null; spEndDrags();
  spEls.forEach(e => e.remove()); spEls.clear(); spBoard.innerHTML = '';
  board.classList.remove('speedmode');
  $('#movesLbl').textContent = 'JOGADAS';
}
function spLayout() {
  const W = board.clientWidth || 360, H = board.clientHeight || 600;
  const gap = Math.max(5, Math.round(W * .02)), pad = Math.max(6, Math.round(W * .02));
  const ratio = DECKS[prefs.deck].ratio;
  const cw = Math.max(36, Math.min(92, Math.floor((W - 2 * pad - 4 * gap) / 5), Math.floor((H - 90) / 3 / ratio)));
  const ch = Math.round(cw * ratio), colX = c => Math.round(pad + (W - 2 * pad - (5 * cw + 4 * gap)) / 2 + c * (cw + gap));
  const yBot = 26, yYou = H - ch - 24, yMid = Math.round((yBot + ch + yYou) / 2 - ch / 2) + 4;
  spGeo = { W, H, cw, ch, colX, yBot, yYou, yMid, ratio };
  spBoard.style.setProperty('--cw', cw + 'px'); spBoard.style.setProperty('--ratio', ratio);
  spBoard.style.setProperty('--rad', '');
  return spGeo;
}
const spPos = {
  hand: (who, i) => ({ x: spGeo.colX(i), y: who === 0 ? spGeo.yYou : spGeo.yBot }),
  pile: p => ({ x: spGeo.colX(p === 0 ? 1.5 : 2.5), y: spGeo.yMid }),
  draw: who => ({ x: spGeo.colX(who === 0 ? 0 : 4), y: spGeo.yMid }),
};
function spPut(key, mk, x, y, z, from, cls) {
  let el = spEls.get(key), fresh = false;
  if (!el) {
    el = mk(); el.classList.add('sp'); spBoard.appendChild(el); spEls.set(key, el); fresh = true;
    if (from) { el.style.transition = 'none'; el.style.transform = `translate3d(${from.x}px,${from.y}px,0)`; void el.offsetWidth; el.style.transition = ''; }
  }
  if (!el.classList.contains('drag')) { el.style.transform = `translate3d(${x}px,${y}px,0)`; el.style.zIndex = z; }
  el.dataset.x = x; el.dataset.y = y;
  if (cls) Object.entries(cls).forEach(([k, v]) => el.classList.toggle(k, !!v));
  return el;
}
function spRender(instant) {
  if (!SPD || !SPD.m.s) return;
  const s = SPD.m.s; spLayout();
  const want = new Set();
  const card = (key, n, x, y, z, from, cls) => { want.add(key); const el = spPut(key, () => { const e = buildCardEl(n); return e; }, x, y, z, from, cls); };
  for (let who = 0; who < 2; who++) s.hand[who].forEach((n, i) => {
    if (n === null) return;
    const q = spPos.hand(who, i);
    card('c' + n, n, q.x, q.y, 10, spPos.draw(who), { mine: who === 0, bot: who === 1, sel: who === 0 && spSel === i });
    spEls.get('c' + n).dataset.slot = i;
  });
  for (let p = 0; p < 2; p++) {
    const c = s.center[p], q = spPos.pile(p);
    c.slice(-2).forEach((n, k, arr) => card('c' + n, n, q.x, q.y, 20 + k, spPos.draw(p === 0 ? 0 : 1), { mine: false, bot: false, sel: false }));
    c.slice(-2).forEach(n => { const e = spEls.get('c' + n); delete e.dataset.slot; });
  }
  for (let who = 0; who < 2; who++) {
    const key = 'd' + who, n = s.draw[who].length, q = spPos.draw(who);
    want.add(key);
    const el = spPut(key, () => { const e = document.createElement('div'); e.className = 'card down dp'; return e; }, q.x, q.y, 5, null, { dp: true });
    el.dataset.n = n; el.style.visibility = n ? '' : 'hidden';
    const m = SPD.m, mine = who === 0;
    el.classList.toggle('flipme', mine && m.stuck && !m.ready[0] && n > 0);
    el.classList.toggle('ready', m.stuck && m.ready[who] && n > 0);
    const lk = 'l' + who; want.add(lk);
    const lb = spPut(lk, () => { const e = document.createElement('div'); e.className = 'pilelbl'; return e; }, q.x, q.y + spGeo.ch + 3, 4, null, null);
    lb.textContent = mine ? 'SEU MONTE' : oppLabel(); lb.style.width = spGeo.cw + 'px';
  }
  // faixa de virada: aparece sempre que ninguém tem jogada (não some com Dica nem com toques errados)
  const m = SPD.m, fk = 'flip';
  if (m.stuck && !s.over) {
    want.add(fk);
    const wait = m.ready[0] || !s.draw[0].length;
    const fb = spPut(fk, () => { const e = document.createElement('button'); e.id = 'spFlip'; return e; }, 0, spGeo.yMid - 52, 30, null, { waiting: wait });
    fb.style.width = spGeo.W + 'px';
    // nome do outro jogador vem de fora: só textContent
    const sp = document.createElement('span');
    if (wait) sp.textContent = `Esperando ${oppName()} virar…`;
    else { sp.append('Ninguém tem jogada · '); const bb = document.createElement('b'); bb.textContent = 'Toque para virar'; sp.append(bb); }
    fb.replaceChildren(sp);
  }
  spEls.forEach((el, key) => { if (!want.has(key)) { el.remove(); spEls.delete(key); } });
  if (instant) { spEls.forEach(el => { el.style.transition = 'none'; }); void spBoard.offsetWidth; spEls.forEach(el => { el.style.transition = ''; }); }
  spUpdateHud();
}
let spHud = '';
function spUpdateHud() {
  if (!SPD || !SPD.m.s) return;
  const s = SPD.m.s, t = fmt(Math.floor(SPD.m.clock / 1000)), r = SE.left(s, 0) + ' × ' + SE.left(s, 1);
  if (t + r === spHud) return;          // roda 25 vezes por segundo: só mexe no DOM quando muda
  spHud = t + r; $('#time').textContent = t; $('#moves').textContent = r;
}
function spLabels() {
  const a = document.createElement('div'), b = document.createElement('div');
  a.className = b.className = 'splbl'; a.style.top = '6px'; b.style.bottom = '4px';
  a.textContent = SPD && SPD.net ? SPD.opp.toUpperCase() : 'ROBÔ'; b.textContent = 'VOCÊ';
  spBoard.append(a, b);
}
/** "o robô" ou o nome do outro jogador (texto vindo de fora: usar só com textContent). */
const oppName = () => (SPD && SPD.net ? SPD.opp : 'o robô');
const oppLabel = () => (SPD && SPD.net ? [...SPD.opp.toUpperCase()].slice(0, 10).join('') : 'ROBÔ');
function startSpeed(seedIn, o = {}) {
  stopMesa(); stop21(); stop21Net();
  stopSpeed(); stopTimer(); clearFx(); clearHint(); cancelSearch && cancelSearch();
  $('#win').classList.remove('on'); $('#sheetDead').classList.remove('on');
  clearTimeout(saveT); S = null; lsSet('pac2.save', ''); prefs.speed = true; savePrefs();
  const level = SPEED_LEVEL[prefs.tier || 'any'], seed = seedIn || Math.floor(rnd() * 999999) + 1;
  board.classList.add('speedmode');
  SPD = { seed, level, over: false };
  SPD.m = new SE.Match(seed, level, { on: spOnEvent });
  $('#gname').textContent = 'Speed\u00a0· ' + SPEED_NAME[level];
  $('#movesLbl').textContent = 'RESTAM'; $('#undo').disabled = true; $('#finish').classList.remove('on');
  spLabels(); spLayout(); spRender(false);
  SPD.started = false;
  if (o.skipIntro) { spBegin(); return; }
  spBoard.insertAdjacentHTML('beforeend', `<div id="spIntro"><div><h3>Speed · ${SPEED_NAME[level]}</h3><p>Jogue uma carta um acima ou um abaixo do topo das pilhas do meio. Zere suas cartas antes do robô.</p><button class="btn" id="spGo">Começar</button><button class="btn" id="spMp" style="margin-top:8px;background:var(--btn);color:var(--ink)">Jogar com alguém</button></div></div>`);
  $('#spMp').onclick = () => openMp();
  $('#spGo').onclick = e => {
    if (e.currentTarget.disabled) return;
    e.currentTarget.disabled = true;
    const box = $('#spIntro'); let n = 3;
    const tick = () => {
      if (!SPD || !box.isConnected) return;
      if (spPaused()) { setTimeout(tick, 200); return; }   // menu aberto: a contagem espera
      if (n === 0) { box.remove(); spBegin(); return; }
      box.innerHTML = `<div class="count">${n}</div>`; n--;
      setTimeout(tick, 700);
    };
    tick();
  };
}
function spBegin() {
  if (!SPD) return;
  SPD.started = true; spRun();
}
function spRun() {
  spLast = performance.now(); clearInterval(spTimer);
  spTimer = setInterval(() => { const now = performance.now(), dt = Math.min(120, now - spLast); spLast = now; spStep(dt); }, 40);
}
function spPaused() { if (SPD && SPD.net) return document.hidden; return !!document.querySelector('.ov.on:not(#win)') || document.hidden; }
function spStep(dt) {
  if (!SPD || SPD.over || !SPD.started || spPaused()) return;
  SPD.m.step(dt); spUpdateHud();
}
function spOnEvent(e) {
  if (!SPD) return;
  if (e.type === 'over') { SPD.over = true; clearInterval(spTimer); spTimer = null; spEndDrags(); spRender(false); const me = SPD; setTimeout(() => { if (SPD === me) spShowEnd(); }, 650); return; }
  if (spSel !== null && !SE.legal(SPD.m.s, 0).some(x => x.slot === spSel)) spSel = null;
  spRender(false);
}
function spShowEnd() {
  if (!SPD) return;
  if (SPD.net) return spNetShowEnd();
  const s = SPD.m.s, w = s.over.winner, secs = Math.floor(SPD.m.clock / 1000);
  const l0 = SE.left(s, 0), l1 = SE.left(s, 1);
  $('#win h2').textContent = w === 0 ? 'Você venceu!' : w === 1 ? 'O robô foi mais rápido' : 'Empate';
  $('#winStats').innerHTML = `${SPEED_NAME[SPD.level]} · ${fmt(secs)}<br><small>Sobraram ${l0} carta${l0 === 1 ? '' : 's'} para você e ${l1} para o robô</small>`;
  $('#win').classList.add('on');
  if (w === 0) celebrateSpeed();
}
function celebrateSpeed() { /* a chuva de cartas do solitário usa a mesa; aqui basta o painel */ }
/** Tenta jogar a carta da sua mão no `slot` sobre a pilha `pile` (ou a única possível). */
function spTry(slot, pile) {
  if (!SPD || SPD.over) return false;
  const moves = SE.legal(SPD.m.s, 0).filter(m => m.slot === slot && (pile === undefined || m.pile === pile));
  if (!moves.length) { const el = [...spEls.values()].find(e => e.classList.contains('mine') && +e.dataset.slot === slot); if (el) { el.classList.add('nope'); setTimeout(() => el.classList.remove('nope'), 300); } return false; }
  if (pile === undefined && moves.length > 1 && spSel !== slot) { spSel = slot; spRender(false); return 'choose'; }
  spSel = null;
  spClearHint();
  return SPD.m.human(slot, moves[0].pile);
}
function spClearHint() { clearTimeout(spHintT); spBoard.querySelectorAll('.hint').forEach(e => e.classList.remove('hint')); }
function speedHint() {
  if (!SPD || SPD.over) return;
  spClearHint();
  const ms = SE.legal(SPD.m.s, 0);
  if (!ms.length) {
    const m = SPD.m;
    if (m.stuck && !m.ready[0] && SPD.m.s.draw[0].length) toast('Ninguém tem jogada: toque no seu monte para virar.', 2600);
    else if (m.stuck) toast(`Esperando ${oppName()} virar.`, 2000);
    else toast(`Nenhuma carta sua serve agora. Fique de olho: ${oppName()} vai mudar o meio.`, 2600);
    return;
  }
  ms.forEach(m => { const el = [...spEls.values()].find(e => e.classList.contains('mine') && +e.dataset.slot === m.slot); if (el) el.classList.add('hint'); });
  spHintT = setTimeout(spClearHint, 1800);
  toast(ms.length === 1 ? 'Só uma jogada possível.' : 'Estas cartas podem ser jogadas.', 1800);
}
function spPileAt(x, y) {
  let best = null, bd = 1e9;
  for (let p = 0; p < 2; p++) { const q = spPos.pile(p), d = Math.hypot(q.x + spGeo.cw / 2 - x, q.y + spGeo.ch / 2 - y); if (d < bd) { bd = d; best = p; } }
  return bd < spGeo.cw * 1.3 ? best : null;
}
function spFlipTap() {
  if (!SPD.m.stuck) return false;
  SPD.m.humanFlip(); spRender(false); return true;
}
const spDrags = new Map();   // um arrasto por dedo: dá para jogar com os dois polegares
function spEndDrags() { spDrags.forEach(d => { d.el.classList.remove('drag'); }); spDrags.clear(); }
spBoard.addEventListener('pointerdown', e => {
  if (!SPD || SPD.over || !SPD.started || spPaused() || e.button > 0) return;
  if (e.target.closest('#spFlip')) { spFlipTap(); return; }
  const pile = e.target.closest('.card.dp');
  if (pile) {
    if (spFlipTap()) return;
    pile.classList.remove('nope'); void pile.offsetWidth; pile.classList.add('nope');
    toast('Ainda há jogada no meio. Só vira quando ninguém puder jogar.', 2000);
    return;
  }
  const el = e.target.closest('.card.mine');
  const br = spBoard.getBoundingClientRect();
  if (!el) {
    if (spSel !== null) {   // carta escolhida: toque numa pilha do meio
      const p = spPileAt(e.clientX - br.left, e.clientY - br.top), sl = spSel;
      spSel = null;
      if (p === null || !spTry(sl, p)) spRender(false);
    } else if (SPD.m.stuck && !SPD.m.ready[0]) spFlipTap();   // travado: qualquer toque na mesa vira
    return;
  }
  if ([...spDrags.values()].some(d => d.el === el)) return;
  spDrags.set(e.pointerId, { el, slot: +el.dataset.slot, x0: e.clientX, y0: e.clientY, moved: false });
  try { el.setPointerCapture(e.pointerId); } catch (er) {}
});
window.addEventListener('pointermove', e => {
  const d = spDrags.get(e.pointerId);
  if (!d) return;
  const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
  if (!d.moved && Math.hypot(dx, dy) < 9) return;
  if (!d.moved) { d.moved = true; d.el.classList.add('drag'); }
  d.el.style.transform = `translate3d(${+d.el.dataset.x + dx}px,${+d.el.dataset.y + dy}px,0)`;
});
function spPointerEnd(e, cancel) {
  const d = spDrags.get(e.pointerId);
  if (!d) return;
  spDrags.delete(e.pointerId);
  d.el.classList.remove('drag');
  if (!SPD || SPD.over) { spRender(false); return; }
  if (!d.moved) { if (!cancel && spTry(d.slot) === false) spRender(false); return; }
  const br = spBoard.getBoundingClientRect(), p = cancel ? null : spPileAt(e.clientX - br.left, e.clientY - br.top);
  if (p === null || !spTry(d.slot, p)) spRender(false);
}
window.addEventListener('pointerup', e => spPointerEnd(e, false));
window.addEventListener('pointercancel', e => spPointerEnd(e, true));

/* ---------- 21: mesa e fichas (regras em 21.js, melhor jogada na biblioteca blackjack-strategy) ----------
   Nada roda enquanto o jogo espera a sua vez: as cartas andam por transição de CSS e só há um timer curto, no fim da mão. */
const T21 = window.TwentyOne;
const CHIPS = [10, 50, 100, 500], STEP21 = 200;
const ACTS21 = [['hit', 'Pedir'], ['stand', 'Parar'], ['double', 'Dobrar'], ['split', 'Dividir']];
const SAY21 = { hit: 'peça carta', stand: 'pare', double: 'dobre', split: 'divida' };
const RES21 = { bj: 'Blackjack', win: 'Ganhou', push: 'Empate', lose: 'Perdeu', bust: 'Estourou' };
let TO = null;                     // { s: estado, bet: aposta sendo montada, wait: a banca está revelando }
let toEls = new Map(), toTimer = null, skip21 = hashParams.has('fresh');   // #fresh ignora a gravação só na abertura
const toBoard = $('#bjBoard');
const money = n => Math.floor(n).toLocaleString('pt-BR');
const toCalm = () => hashParams.has('noanim') || matchMedia('(prefers-reduced-motion:reduce)').matches;
function save21() { if (TO) lsSet('pac2.21', JSON.stringify(TO.s)); }
function clear21() { toEls.forEach(e => e.remove()); toEls.clear(); }
function stop21() {
  if (!TO) return;
  save21(); clearTimeout(toTimer); TO = null; clear21(); toBoard.replaceChildren();
  board.classList.remove('bjmode'); prefs.bj = false;
  $('#timeLbl').textContent = 'TEMPO'; $('#movesLbl').textContent = 'JOGADAS';
}
function start21() {
  if (TO) return;
  stopMesa(); stop21Net();
  stopSpeed(); stopTimer(); clearFx(); clearHint(); cancelSearch(); genToken++;
  $('#win').classList.remove('on'); $('#sheetDead').classList.remove('on');
  clearTimeout(saveT); S = null; lsSet('pac2.save', ''); prefs.speed = false; prefs.bj = true; savePrefs();
  let s = null;
  if (!skip21) try { s = JSON.parse(lsGet('pac2.21')); } catch (e) { /* gravação quebrada: começa de novo */ }
  skip21 = false;
  if (!T21.valid(s)) s = T21.create(rnd);
  TO = { s, bet: T21.clampBet(s, s.bet), wait: false };
  board.classList.add('bjmode');
  $('#gname').textContent = '21'; $('#timeLbl').textContent = 'FICHAS'; $('#movesLbl').textContent = 'APOSTA';
  $('#undo').disabled = true; $('#finish').classList.remove('on');
  TO.ui = ui21(false);
  render21(true);
}
/* ----- mesa: o mesmo desenho serve ao 21 sozinho e a dois (artes em 21-art.js) ----- */
const div21 = (cls, html = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; toBoard.append(e); return e; };   // html: só artes nossas
function ui21(net) {
  const medal = () => div21('tot', Art21.medal() + '<b></b><small></small>');
  const ui = { sun: div21('sun', Art21.sun()), spots: [div21('slot'), div21('slot')] };
  if (net) { ui.them = div21('who'); ui.theirBar = div21('tbar'); }
  Object.assign(ui, { dealer: medal(), hands: [medal(), medal()], spot: div21('spot', Art21.spot() + '<div class="pile"></div><span></span>'), msg: div21('msg'), note: div21('note') });
  if (net) ui.myBar = div21('tbar mine');
  ui.ctl = div21('ctl'); ui.msg.setAttribute('role', 'status'); ui.note.setAttribute('role', 'status');
  return ui;
}
/** Medidas da mesa. top: espaço do parceiro; bar: espaço da barra de tempo. */
function layout21(n, top = 0, bar = 0) {
  const W = board.clientWidth || 360, H = board.clientHeight || 600, ratio = DECKS[prefs.deck].ratio, lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const ctl = Math.round(lim(H * .275, 98, 172)), note = 26, room = H - top - ctl - note - bar - 8, gap = Math.round(lim(room * .25, 46, 106));
  const cw = Math.floor(lim((room - gap) / 2 / ratio, 30, Math.min(116, W * .275))), ch = Math.round(cw * ratio);
  const free = Math.max(0, room - gap - 2 * ch), yD = Math.round(top + 6 + free * .3), yP = yD + ch + gap + Math.round(free * .3);
  toBoard.style.setProperty('--cw', cw + 'px'); toBoard.style.setProperty('--ratio', ratio);
  const area = n > 1 ? [{ x: 10, w: W / 2 - 16 }, { x: W / 2 + 6, w: W / 2 - 16 }] : [{ x: 10, w: W - 20 }];
  const fw = Math.min(W, 460), aw = Math.floor(Math.min((ctl - 24) / 1.42, fw * .254, 116));      // cartas de jogada
  return { W, H, cw, ch, yD, yP, ctl, aw, fw, cy: (yD + ch + yP) / 2, spot: Math.min(92, yP - yD - ch - 6), medal: Math.round(lim(cw * .74, 46, 80)), area, all: { x: 10, w: W - 20 } };
}
/** Onde ficam n cartas de largura w dentro da faixa a. */
function span21(n, a, w) { const step = n > 1 ? Math.min(w * .54, (a.w - w) / (n - 1)) : 0, len = w + step * (n - 1); return { x: a.x + (a.w - len) / 2, step, len }; }
const pop21 = (el, frames, ms, o) => { if (!toCalm() && el.animate) el.animate(frames, Object.assign({ duration: ms, easing: 'cubic-bezier(.2,.9,.3,1.2)' }, o)); };
const POP = [{ scale: '1' }, { scale: '1.22' }, { scale: '1' }];
/** Vira a carta no lugar. */
function flip21(el, calm) {
  if (calm || !el.animate) { el.classList.remove('down'); return; }
  pop21(el, [{ scale: '1 1' }, { scale: '0 1' }, { scale: '1 1' }], 260, { easing: 'ease-in-out' }); setTimeout(() => el.classList.remove('down'), 130);
}
/** Medalhão: v = { n, label, cls, name } ou null. */
function medal21(el, v, x, y, size) {
  el.hidden = !v; if (!v) { el.dataset.n = ''; return; }
  const n = String(v.n), changed = el.dataset.n && el.dataset.n !== n; el.dataset.n = n;
  el.className = 'tot' + (v.cls ? ' ' + v.cls : ''); el.children[1].textContent = n; el.children[2].textContent = v.label; el.setAttribute('aria-label', `${v.name} ${n}`);
  el.style.setProperty('--m', Math.round(size) + 'px'); el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  if (changed) pop21(el, POP, 280);
}
/** Troca os botões só quando muda o conjunto (key); senão atualiza os que estão lá. */
function ctl21(ui, key, build, update) {
  if (ui.key !== key) { ui.key = key; ui.ctl.className = 'ctl ' + key.split(' ')[0]; ui.ctl.replaceChildren(...build()); }
  if (update) update(ui.ctl.children);
}
const btn21 = (cls, html, on) => { const b = document.createElement('button'); b.className = cls; b.innerHTML = html; b.onclick = on; return b; };
/** Botão largo com cara de carta: [texto, valor] em cima da arte. */
function wide21(g, w, kind, lines, on, tilt) {
  const h = Math.round(Math.min(g.ctl * .62, 104)), b = btn21('wcard' + (lines[2] ? ' big' : ''), Art21.wide(w, h, kind) + (lines[1] ? Art21.chip(lines[1], true) : '') + '<span></span>', on);
  b.style.cssText = `width:${w}px;height:${h}px;rotate:${tilt}deg;font-size:${Math.round(Math.max(13, Math.min(18, w / 8.6)))}px`; b.lastChild.textContent = lines[0]; if (lines[2]) { const v = document.createElement('b'); v.textContent = ' ' + lines[2]; b.lastChild.append(v); }
  return b;
}
/** As quatro jogadas, em leque. */
function fan21(ui, g, can, act) {
  ctl21(ui, `fan ${g.W}x${g.H}`, () => ACTS21.map(([k, name], i) => {
    const b = btn21('act', Art21.action(k, name), () => { pop21(b, [{ translate: '0 0' }, { translate: `0 ${-g.aw * .3}px` }, { translate: '0 0' }], 260); act(k); }), gap = Math.min(g.aw * .935, (g.fw - g.aw - 16) / 3), d = i - 1.5;
    b.dataset.act = k; b.style.cssText = `width:${g.aw}px;height:${Math.round(g.aw * 1.42)}px;left:${Math.round(g.W / 2 + d * gap - g.aw / 2)}px;top:${Math.round(6 + Math.abs(d) * Math.abs(d) * g.aw * .055)}px;rotate:${d * 4.6}deg;animation-delay:${i * 45}ms`;
    return b;
  }), kids => { for (const b of kids) { b.disabled = !can[b.dataset.act]; b.classList.remove('hint'); } });
}
/** Fichas e os dois botões da aposta. */
function bets21(ui, g, s, bet, set, name, go) {
  const w = Math.min(g.fw - 24, 420), small = g.ctl < 130;
  ctl21(ui, `bets ${g.W}x${g.H}`, () => {
    const c = Math.round(Math.min(g.ctl * .4, 64)), h = Math.round(g.ctl - c - (small ? 14 : 26)), m = Math.max(0, Math.floor((w - 4 * c - 30) / 8));
    const chips = CHIPS.map(v => { const b = btn21('chip', Art21.chip(v), () => { fly21(ui, b, v); set(v); }); b.style.cssText = `width:${c}px;height:${c}px;margin:0 ${m}px`; b.setAttribute('aria-label', `Somar ${v} à aposta`); return b; });
    const mk = (part, kind, text, on) => { const x = wide21({ ctl: h / .62 }, Math.round((w - 10) * part), kind, [text], on, 0); return x; };
    const br = document.createElement('i'); br.className = 'br';                          // as fichas sempre numa linha só delas
    return [...chips, br, mk(.36, 'split', 'Limpar', () => set(0)), mk(.64, 'hit', name, go)];
  }, kids => { CHIPS.forEach((v, i) => { kids[i].disabled = bet + v > s.bank; }); kids[5].disabled = !bet; kids[6].disabled = bet < T21.MIN; });
}
/** A ficha tocada voa até o círculo. */
function fly21(ui, from, v) {
  if (toCalm() || !from.animate) return;
  const a = from.getBoundingClientRect(), b = ui.spot.getBoundingClientRect(), o = toBoard.getBoundingClientRect(), e = div21('fly', Art21.chip(v));
  e.style.cssText = `left:${a.left - o.left}px;top:${a.top - o.top}px;width:${a.width}px;height:${a.height}px`;
  const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2;
  const end = () => e.remove(); e.animate([{ transform: 'none' }, { transform: `translate(${dx}px,${dy}px) scale(.6) rotate(200deg)` }], { duration: 260, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = end; setTimeout(end, 500);
}
function burst21(ui, g) {
  if (toCalm() || !ui.msg.animate) return;
  for (let i = 0; i < 9; i++) {
    const e = div21('fly', Art21.chip(CHIPS[i % 4], true)), z = 18 + (i * 7) % 16, a = Math.PI * (1.08 + .84 * i / 8), r = g.W * (.3 + (i % 3) * .08);
    e.style.cssText = `left:${g.W / 2 - z / 2}px;top:${g.cy - z / 2}px;width:${z}px;height:${z}px`;
    const x = Math.cos(a) * r, y = Math.sin(a) * r * .7, end = () => e.remove();
    e.animate([{ transform: 'scale(.4)', opacity: 1 }, { transform: `translate(${x}px,${y}px) rotate(${200 + i * 40}deg)`, opacity: 1, offset: .45, easing: 'ease-in' }, { transform: `translate(${x * 1.25}px,${y + g.H * .3}px) rotate(${420 + i * 50}deg)`, opacity: 0 }], { duration: 900 + i * 25, easing: 'cubic-bezier(.1,.7,.3,1)' }).onfinish = end; setTimeout(end, 1500);
  }
}
let count21 = 0;
/** Saldo no placar: conta até o valor novo quando você ganha. */
function bank21(to, up) {
  const el = $('#time'), from = parseInt(el.textContent.replace(/\D/g, ''), 10); cancelAnimationFrame(count21);
  if (!up || toCalm() || !(to > from)) { el.textContent = money(to); return; }
  const t0 = performance.now(), step = t => { const k = Math.min(1, Math.max(0, (t - t0) / 600)); el.textContent = money(from + (to - from) * (1 - (1 - k) ** 3)); if (k < 1) count21 = requestAnimationFrame(step); };
  count21 = requestAnimationFrame(step);
}
const say21 = v => (v.soft && v.t < 21 ? { n: v.t, label: `ou ${v.t - 10}` } : { n: v.t });
/** Desenha a mesa. v: { s, over, bet: valor no círculo, betting, note, tip } */
function paint21(ui, g, v) {
  const s = v.s, over = v.over, two = s.hands.length > 1, m = g.medal;
  ui.sun.style.transform = `translate(${g.W / 2}px,${g.cy}px) translate(-50%,-50%)`;
  ui.spots.forEach((e, k) => { e.hidden = !v.betting; e.style.transform = `translate(${Math.round((g.W - g.cw) / 2)}px,${k ? g.yP : g.yD}px)`; });
  // total ao lado das cartas; se elas ocupam a largura toda, desce para o canto de baixo, sem tapar o número
  const place = (sp, y, right, size) => { const x = right ? Math.min(g.W - size - 7, sp.x + sp.len + 26) : Math.max(7, sp.x - size - 26), hit = right ? sp.x + sp.len > x - 2 : sp.x < x + size + 2; return [x, hit ? y + g.ch - size * .72 : y + (g.ch - size) / 2]; };
  if (s.dealer.length) {
    const n = over ? s.dealer.length : 2, t = T21.total(s, over ? s.dealer : [s.dealer[0]]), d = over ? { n: t.t } : say21(t), [x, y] = place(span21(n, g.all, g.cw), g.yD, true, m * .9);
    medal21(ui.dealer, { n: d.n, label: over && t.t > 21 ? 'estourou' : d.label || 'banca', name: 'Banca', cls: over && t.t > 21 ? 'out' : '' }, x, y, m * .9);
  } else medal21(ui.dealer, null);
  ui.hands.forEach((el, k) => {
    const h = s.hands[k]; if (!h) { medal21(el, null); return; }
    const t = T21.total(s, h.cards), sp = span21(h.cards.length, g.area[k], g.cw), back = k === 0 ? s.back || 0 : 0, r = over && h.res ? h.res : t.t > 21 ? 'bust' : '', d = say21(t), size = two ? m * .84 : m;
    const [x, y] = two ? [Math.max(2, sp.x - size * .3), g.yP + g.ch - size * .72] : place(sp, g.yP, false, size), cur = s.phase === 'play' && k === s.cur;
    medal21(el, { n: r ? t.t : d.n, label: r ? RES21[r].toLowerCase() : d.label || (two ? (cur ? 'agora' : k > s.cur && s.cur >= 0 ? 'depois' : 'pronta') : 'você'), name: two ? `Mão ${k + 1}` : 'Você',
      cls: r && h.pay > h.bet ? 'good' : r && h.pay + back < h.bet ? 'out' : two && cur ? 'cur' : '' }, x, y, size);
    if (over && h.pay > h.bet) h.cards.forEach(i => { const c = toEls.get((v.tag || '') + i) || toEls.get(i); if (c) c.classList.add('lit'); });
  });
  // aposta no centro, ou a faixa do resultado
  ui.spot.hidden = over; ui.spot.style.cssText = `--s:${g.spot}px;transform:translate(${Math.round((g.W - g.spot) / 2)}px,${Math.round(g.cy - g.spot / 2)}px)`;
  const pile = ui.spot.children[1], key = String(v.bet);
  if (pile.dataset.key !== key) { pile.dataset.key = key; pile.innerHTML = Art21.stack(v.bet, 5).reverse().map((c, i) => `<i style="bottom:${i * 11}%">${Art21.chip(c)}</i>`).join(''); pop21(pile, [{ scale: '1' }, { scale: '1.14' }, { scale: '1' }], 200); }
  ui.spot.children[2].textContent = v.bet ? money(v.bet) : 'aposte';
  const bj = over && s.net > 0 && s.hands.some(h => h.res === 'bj'), text = !over ? '' : s.net > 0 ? `${bj ? 'Blackjack! +' : 'Ganhou '}${money(s.net)}` : s.net < 0 ? `Perdeu ${money(-s.net)}` : 'Empate';
  if (ui.msg.dataset.key !== text) {
    ui.msg.dataset.key = text; ui.msg.innerHTML = text ? Art21.ribbon(s.net > 0 ? 'win' : s.net < 0 ? 'lose' : 'push', text) : '';
    if (text && !v.instant) { pop21(ui.msg, [{ scale: '.3', opacity: 0 }, { scale: '1.08', opacity: 1, offset: .6 }, { scale: '1', opacity: 1 }], s.net > 0 ? 420 : 260); if (s.net > 0) burst21(ui, g); }
  }
  const mw = Math.min(g.W, 430, (g.yP - g.yD - g.ch + 10) * 4.24); ui.msg.style.cssText = `width:${mw}px;left:${(g.W - mw) / 2}px;top:${Math.round(g.cy - mw * .118)}px`;
  ui.note.style.top = g.yP + g.ch + 4 + 'px'; ui.note.textContent = v.note || ''; ui.note.className = 'note' + (v.quiet ? ' quiet' : '');
  ui.ctl.style.height = g.ctl + 'px';
}
/** instant: sem animação (abrir, girar a tela, trocar o baralho). */
function render21(instant) {
  if (!TO) return;
  const s = TO.s, g = layout21(s.hands.length), ui = TO.ui, over = s.phase === 'done', calm = instant || toCalm();
  const want = [], keep = new Set();
  const row = (cards, a, y, hidden, dim) => {
    const sp = span21(cards.length, a, g.cw);
    cards.forEach((i, k) => want.push({ i, x: Math.round(sp.x + k * sp.step), y, z: k + 1, down: hidden && k === 1, dim }));
  };
  s.hands.forEach((h, k) => row(h.cards, g.area[k], g.yP, false, s.phase === 'play' && s.hands.length > 1 && k !== s.cur));
  if (s.dealer.length) row(s.dealer, g.all, g.yD, !over, false);
  // na primeira distribuição as cartas saem na ordem do monte: você, banca, você, banca
  const fresh = want.filter(c => !toEls.has(c.i)).sort((a, b) => a.i - b.i);
  for (const c of fresh) {
    const el = buildCardEl(s.shoe[c.i]);
    el.style.transform = `translate3d(${g.W}px,${-g.ch - 20}px,0)`; if (calm) el.style.transition = 'none';
    if (c.down) el.classList.add('down');
    toBoard.append(el); toEls.set(c.i, el);
  }
  if (fresh.length && !calm) void toBoard.offsetWidth;                                  // um só recálculo para todas as cartas novas
  const reveal = over && !calm && !TO.shown ? 1 : 0;
  for (const c of want) {
    const el = toEls.get(c.i), n = fresh.indexOf(c), flip = !c.down && el.classList.contains('down');
    keep.add(c.i);
    el.style.transition = calm ? 'none' : '';
    el.style.transitionDelay = n < 0 ? '0ms' : (n + (reveal && s.dealer.length > 2 && !TO.dealt ? 1 : 0)) * STEP21 + 'ms';
    if (flip) flip21(el, calm);
    el.style.transform = `translate3d(${c.x}px,${c.y}px,0)`; el.style.zIndex = c.z; el.classList.toggle('dim', c.dim);
  }
  toEls.forEach((el, i) => { if (!keep.has(i)) { el.remove(); toEls.delete(i); } });
  TO.dealt = false;
  const pause = reveal ? (fresh.length + 1) * STEP21 + 120 : 0;
  clearTimeout(toTimer);
  if (over && !TO.shown && pause) { TO.wait = true; panel21(g); toTimer = setTimeout(() => { if (!TO) return; TO.wait = false; TO.shown = true; panel21(layout21(TO.s.hands.length), false, true); }, pause); return; }
  TO.wait = false; if (over) TO.shown = true;
  panel21(g, calm);
}
/** Totais, mensagem, botões e placar. */
function panel21(g, instant, up) {
  const s = TO.s, ui = TO.ui, wait = TO.wait, over = s.phase === 'done' && !wait, betting = s.phase === 'bet', broke = T21.broke(s) && !wait;
  const bet = betting ? TO.bet : s.hands.reduce((a, h) => a + h.bet, 0);
  paint21(ui, g, { s, over, bet, betting, instant, note: broke ? 'Suas fichas acabaram' : '' });
  bank21(s.bank - (wait ? s.paid : 0), up && s.net > 0);                                 // o saldo só muda depois que a banca mostra as cartas
  $('#moves').textContent = money(bet);
  if (broke) ctl21(ui, `end broke ${g.W}x${g.H}`, () => [wide21(g, Math.min(g.fw - 40, 300), 'hit', ['Recomeçar com', 1000, '1.000'], () => { T21.refill(s); clear21(); TO.bet = s.bet; TO.shown = false; save21(); render21(true); }, 0)]);
  else if (betting) bets21(ui, g, s, TO.bet, v => { TO.bet = v ? T21.clampBet(s, TO.bet + v) : 0; panel21(g); }, 'Distribuir', () => deal21(TO.bet));
  else if (over) {
    const again = T21.clampBet(s, s.bet), w = Math.min(g.fw - 34, 420);
    ctl21(ui, `end ${again} ${g.W}x${g.H}`, () => [wide21(g, Math.round(w * .42), 'split', ['Mudar aposta'], bet21, -2.5), wide21(g, Math.round(w * .56), 'hit', ['Repetir', 50, money(again)], () => deal21(again), 2)]);
  } else { const c = T21.can(s); fan21(ui, g, wait ? {} : c, act21); }
}
function deal21(bet) {
  if (!TO || TO.wait || !T21.deal(TO.s, bet, rnd)) return;
  clear21(); TO.shown = false; TO.dealt = true; end21(); save21(); render21(false);
}
function act21(what) {
  if (!TO || TO.wait || !T21.act(TO.s, what)) return;
  end21(); save21(); render21(false);
}
function bet21() { const s = TO.s; if (s.phase !== 'done' || TO.wait) return; s.phase = 'bet'; s.hands = []; s.dealer = []; TO.bet = T21.clampBet(s, s.bet); TO.shown = false; clear21(); save21(); render21(true); }
/** Fim da mão: recordes de saldo, sequência e vitórias. */
function end21() {
  const s = TO.s; if (s.phase !== 'done') return;
  const all = loadStats(), r = all.bj && typeof all.bj === 'object' ? all.bj : {};
  all.bj = { wins: (safeInt(r.wins) || 0) + (s.net > 0 ? 1 : 0), bestBank: Math.max(safeInt(r.bestBank) || 0, s.bank), bestStreak: Math.max(safeInt(r.bestStreak) || 0, s.streak) };
  lsSet('pac2.stats', JSON.stringify(all));
}
function hint21() {
  const s = TN ? TN.ctl.mine : TO.s, ui = (TN || TO).ui; if ((TN || TO).wait || (TN && TN.ctl.pending)) return;
  const a = T21.advice(s, Estrategia21.best);
  if (!a) { toast(T21.broke(s) ? 'Toque em Recomeçar para ganhar fichas novas.' : s.phase === 'bet' ? 'Some fichas e confirme a aposta.' : 'A dica vale durante a mão.'); return; }
  const h = s.hands[s.cur], t = T21.total(s, h.cards), up = T21.value(s, s.dealer[0]), v = T21.value(s, h.cards[0]);
  const mine = a === 'split' ? `par de ${v === 1 ? 'ases' : v}` : t.t + (t.soft ? ' com ás' : '');
  ui.note.textContent = `Com ${mine} contra ${up === 1 ? 'ás' : up}, ${SAY21[a]}`;      // debaixo das suas cartas: um aviso por cima taparia as jogadas
  ui.note.className = 'note tip';
  ui.ctl.querySelectorAll('[data-act]').forEach(b => b.classList.toggle('hint', b.dataset.act === a));
}

/* ---------- truco e poker: as mesas ficam em mesa.js; aqui, só a ligação com o resto do app ---------- */
let MS = null, mesaToken = 0, pokerLib = null;
/** A tabela de força do poker é grande: só carrega quando alguém abre o poker. */
const loadPoker = () => pokerLib || (pokerLib = window.PokerForca ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/poker-forca.js'; s.onload = ok; s.onerror = () => { pokerLib = null; s.remove(); no(new Error('poker')); }; document.head.append(s); }));
function stopMesa() {
  mesaToken++; if (!MS) return;
  const m = MS; MS = null; m.stop(); board.classList.remove('mesamode'); $('#app').classList.remove('mesa', 'feltro', 'emrede'); prefs.mesa = null;
  if (m.net) { clearInterval(m.tickT); const x = m.mp; m.mp = null; if (x) { if (MPX === x) MPX = null; x.leave(); } AM.closed(); }
}
/** resume: volta para a partida gravada (ao abrir o app). Pelo menu, começa sempre uma nova. */
async function startMesa(id, resume) {
  const token = ++mesaToken; if (id[0] === 'p') try { await loadPoker(); } catch (e) { toast('Não deu para abrir o poker. Tente de novo.'); return; }
  if (token !== mesaToken) return;
  stopMesa(); stop21(); stop21Net(); stopSpeed(); stopTimer(); clearFx(); clearHint(); cancelSearch(); genToken++;
  $('#win').classList.remove('on'); $('#sheetDead').classList.remove('on'); $('#finish').classList.remove('on'); $('#undo').disabled = true;
  clearTimeout(saveT); S = null; lsSet('pac2.save', ''); prefs.speed = false; prefs.bj = false; prefs.mesa = id; savePrefs();
  let saved = null; if (resume && !hashParams.has('fresh')) try { saved = JSON.parse(lsGet('pac2.mesa')); } catch (e) { /* gravação quebrada: começa de novo */ }
  board.classList.add('mesamode'); $('#app').classList.add('mesa'); $('#app').classList.toggle('feltro', id[0] === 'p');
  let live = true;
  MS = Mesa.start(id, {
    board, root: $('#mesaBoard'), card: n => buildCardEl(n), ratio: () => DECKS[prefs.deck].ratio, ownBack: () => prefs.back === 'tema', rnd, calm: toCalm, toast, money,
    menu: () => $('#new').click(), paused: () => menuOpen() || document.hidden, level: () => prefs.tier || 'any', keep: o => { live = !!o; lsSet('pac2.mesa', o ? JSON.stringify(o) : ''); },
    stat(game, won) {
      const all = loadStats(), r = all[game] && typeof all[game] === 'object' ? all[game] : {}, streak = won ? (safeInt(r.streak) || 0) + 1 : 0;
      all[game] = { games: (safeInt(r.games) || 0) + 1, wins: (safeInt(r.wins) || 0) + (won ? 1 : 0), streak, best: Math.max(safeInt(r.best) || 0, streak) }; lsSet('pac2.stats', JSON.stringify(all));
    },
  }, saved);
  MS.going = () => live && (MS.g.hand > 1 || MS.g.score && MS.g.score.some(x => x > 0));
}

/** Mesa em rede: a partida vem de net/table.js e a tela é a mesma do jogo sozinho. */
function startMesaNet(m, ctl, game) {
  stopMesa(); stop21(); stop21Net(); stopSpeed(); stopTimer(); clearFx(); clearHint(); cancelSearch(); genToken++; MPX = m;
  ['win', 'sheetDead', 'sheetMp', 'sheetNew', 'sheetCfg', 'finish'].forEach(id => $('#' + id).classList.remove('on')); mpState = null;
  clearTimeout(saveT); S = null; lsSet('pac2.save', ''); prefs.speed = false; prefs.bj = false; prefs.mesa = game === 'poker' ? 'pk4' : 'tr4'; savePrefs();
  board.classList.add('mesamode'); $('#app').classList.add('mesa', 'emrede'); $('#app').classList.toggle('feltro', game === 'poker');
  const check = () => { const a = ctl.audited; return a && a.bad.length ? `${a.bad.map(p => ctl.names()[p]).join(' e ')} mexeu no baralho` : ''; };
  MS = Mesa.startNet(game, {
    board, root: $('#mesaBoard'), card: n => buildCardEl(n), ratio: () => DECKS[prefs.deck].ratio, ownBack: () => prefs.back === 'tema', rnd, calm: toCalm, toast, money,
    menu: () => $('#new').click(), paused: () => false, level: () => 'any', keep() {}, stat() {}, leave: leaveNet, check: only => (check() ? (only ? '' : ' · ') + check() : ''),
  }, ctl);
  const me = MS; me.mp = m; me.going = () => false; me.tickT = setInterval(() => { if (MS === me && !document.hidden) me.tick(); }, 500);
}

/* ---------- Speed a dois: telas de conexão e partida em rede (protocolo em net/) ----------
   Tudo que vem do outro aparelho (nome, emojis) entra na tela só por textContent. */
let MPX = null, mpState = null, mpInviteCode = '', mpGame = 'speed';
const MP_NAMES = { speed: 'Speed', 21: '21', truco: 'Truco', poker: 'Poker' };
const mpTable = () => mpGame === 'truco' || mpGame === 'poker', mpHead = g => MP_NAMES[g] + (g === 'truco' || g === 'poker' ? ' com amigos' : ' a dois');
const MP_ERR = {
  timeout: 'A conexão demorou demais.', transport: 'A conexão caiu.', 'peer-left': 'O outro jogador saiu.',
  protocol: 'O outro aparelho mandou algo inesperado. Conexão encerrada.', crypto: 'Não foi possível conectar com segurança. Confiram se os dois estão com o app atualizado e tentem de novo.',
  cheat: 'Partida anulada: o outro aparelho fez uma jogada inválida.',
  version: 'O outro celular está com outra versão do app.', desync: 'A conexão ficou instável demais (ou os apps estão em versões diferentes). Partida encerrada.', full: 'A sala já está cheia.', unsupported: 'Este aparelho não tem suporte a este modo.',
  'too-many': 'Tentativas demais. Comece de novo.', refused: 'Não deu para entrar nessa sala. Tente de novo.', expired: 'Esse convite venceu. Peça um novo.', stall: 'O outro parou de jogar. Partida encerrada.',
  kicked: 'Quem criou a mesa tirou você.', unstable: 'Sua jogada não chegou à mesa. Partida encerrada.',
  idle: 'Você ficou duas mãos sem jogar. Partida encerrada.', away: 'O outro ficou duas mãos sem jogar. Partida encerrada.', closed: null, user: null,
};
const mpMsg = code => (code in MP_ERR ? MP_ERR[code] : 'A conexão foi encerrada.');
function mpEl(tag, props, kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'text') e.textContent = v; else if (k === 'cls') e.className = v; else if (k === 'on') e.onclick = v;
    else if (k === 'disabled') e.disabled = !!v; else e.setAttribute(k, v);
  }
  for (const c of kids || []) if (c) e.append(c);
  return e;
}
const mpOpt = (title, sub, on, disabled) => mpEl('button', { cls: 'opt', on, disabled }, [mpEl('span', {}, [mpEl('b', { text: title }), mpEl('small', { text: sub })])]);
const mpWait = text => mpEl('div', { cls: 'wait' }, [mpEl('i'), mpEl('span', { text })]);
const mpPlug = n => window.Capacitor && Capacitor.Plugins && Capacitor.Plugins[n];
async function mpCopy(text) {
  try { const P = mpPlug('Clipboard'); if (P) await P.write({ string: text }); else await navigator.clipboard.writeText(text); toast('Copiado.'); }
  catch (e) { toast('Não deu para copiar. Segure o texto e copie.'); }
}
async function mpPaste(ta) {
  try { const P = mpPlug('Clipboard'); const v = P ? (await P.read()).value : await navigator.clipboard.readText(); if (typeof v === 'string') ta.value = v.slice(0, 9000); }
  catch (e) { toast('Não deu para colar. Segure a caixa e cole.'); }
}
async function mpShare(text) {
  try { const P = mpPlug('Share'); if (P) await P.share({ text }); else if (navigator.share) await navigator.share({ text }); else await mpCopy(text); }
  catch (e) { /* compartilhamento cancelado, ou o navegador exige um toque: o botão da tela continua lá */ }
}
/* Convite e resposta viajam como links. O código vai depois do #, que o navegador não manda para o site.
   O ".z" no fim evita que o WhatsApp corte um código terminado em "-" ou "_". */
const MP_SITE = window.PAC_SITE || 'https://rafa-russo.github.io/paciencia/';   // PAC_*: só na versão web (web/web.js)
const mpUrl = c => `${MP_SITE}#${c}.z`;
const MP_INVITE_TXT = c => `Bora jogar ${MP_NAMES[mpGame]}? Toque no link para entrar:\n${mpUrl(c)}`;
const MP_ANSWER_TXT = c => `Entrei! Toque no link para a gente começar:\n${mpUrl(c)}`;
/** Link que abriu o app. Só o formato exato passa, e nada se conecta antes de a pessoa tocar em "Entrar". */
async function mpOpenLink(url) {
  const m = typeof url === 'string' && /^paciencia:\/\/j\/(PAC[123]\.[A-Za-z0-9_-]{20,6000})$/.exec(url);
  if (!m) return;
  const kind = m[1][3];
  if (kind !== '1') {
    try { (kind === '2' ? PacBox.readGroup : PacFriends.readLink)(m[1]); } catch (e) { toast(e.code === 'expired' ? MP_ERR.expired : e.code === 'version' ? MP_ERR.version : 'Esse link não é válido.', 3500); return; }
    if (inNet() || (MPX && ['connecting', 'pairing', 'playing', 'table'].includes(MPX.phase))) { toast('Termine a partida atual primeiro e toque no link de novo.', 3500); return; }
    ['sheetNew', 'sheetCfg', 'sheetDead', 'modal'].forEach(id => $('#' + id).classList.remove('on')); if (MPX) closeMp();
    $('#mpTitle').textContent = kind === '2' ? 'Jogar com amigos' : 'Amigos'; mpShow(kind === '2' ? 'ask' : 'askfriend', { code: m[1], app: window.PAC_APP_LINK && window.PAC_APP_LINK(m[1]) }); $('#sheetMp').classList.add('on'); return;
  }
  let o;
  try { o = await PacRTC.decodeCode(m[1]); }
  catch (e) { toast(e.code === 'expired' ? MP_ERR.expired : e.code === 'version' ? MP_ERR.version : 'Esse link não é válido.', 3500); return; }
  if (o.kind === 'answer') {
    if (MPX && MPX.phase === 'table' && AM.L && AM.L.host) AM.answer(m[1]);
    else if (MPX && MPX.phase === 'inviting') mpAnswer(m[1]);
    else if (!MPX) toast('Esse convite já fechou. Mande outro.', 3500);
    return;
  }
  if (inNet() || (MPX && ['connecting', 'pairing', 'playing', 'table'].includes(MPX.phase))) { toast('Termine a partida atual antes de entrar em outra.', 3500); return; }
  ['sheetNew', 'sheetCfg', 'sheetDead', 'modal'].forEach(id => $('#' + id).classList.remove('on'));
  if (MPX) closeMp();
  $('#mpTitle').textContent = 'Jogar a dois'; mpShow('ask', { code: m[1] }); $('#sheetMp').classList.add('on');
}

const AM = window.Amigos.create({
  $, el: mpEl, opt: mpOpt, wait: mpWait, toast, confirm: confirmBox, share: mpShare, copy: mpCopy, paste: mpPaste, prefs, savePrefs, lsGet, lsSet, loadPoker, url: mpUrl,
  show: (st, d) => mpShow(st, d), state: () => mpState, game: () => mpGame, title: g => { mpGame = g; $('#mpTitle').textContent = mpHead(g); }, titleText: t => { $('#mpTitle').textContent = t; }, nameBox: () => mpName(),
  inviteText: c => `Bora jogar ${MP_NAMES[mpGame].toLowerCase()}? Toque no link para entrar:\n${mpUrl(c)}`, fresh: () => mpNew(), nearReady: () => mpNearbyReady(), discover: g => mpDiscover(g), join: (c, t) => mpJoin(c, t), close: () => closeMp(), hide: () => { mpState = null; $('#sheetMp').classList.remove('on'); },
  busy: () => inNet() || !!(MPX && MPX.phase !== 'idle' && MPX.phase !== 'closed'), startNet: (m, c, g) => startMesaNet(m, c, g), board: e => { if (MS && MS.net) MS.onNet(e); }, talk: (p, t) => { if (MS && MS.net) MS.talk(p, t); },
});
function openMp(game) {
  if (TN || (SPD && SPD.net) || (MS && MS.net)) { toast('Você já está numa partida em rede.'); return; }
  mpGame = game in MP_NAMES ? game : 'speed'; $('#mpTitle').textContent = mpHead(mpGame);
  $('#sheetNew').classList.remove('on');
  mpShow('menu'); $('#sheetMp').classList.add('on');
}
function closeMp() {
  if (mpState === 'talk') { mpState = null; $('#sheetMp').classList.remove('on'); return; }
  if (MPX) { const m = MPX; MPX = null; m.leave(); } AM.closed();
  mpState = null; $('#sheetMp').classList.remove('on');
}
async function mpNew(o) {
  if (MPX) { const o = MPX; MPX = null; o.leave(); } AM.closed();
  const friends = await AM.keys().catch(() => []);
  const m = new PacMP.MP({ game: mpGame, name: prefs.mpName || '', friends, trusted: !!(o && o.trusted), onEvent: e => { if (m === MPX) mpOnEvent(e); } });
  MPX = m; return m;
}
let mpName = null;
/** Desenha uma tela do painel. Só textContent para o que vem de fora. */
function mpShow(st, d = {}) {
  mpState = st;
  const b = $('#mpBody'), add = (...k) => k.forEach(x => x && b.append(x));
  b.replaceChildren();
  $('#mpCancel').textContent = ['menu', 'friends', 'addfriend', 'talk'].includes(st) ? 'Fechar' : st === 'lobby' ? 'Sair da mesa' : 'Cancelar';
  const nameBox = () => {
    const name = mpEl('input', { type: 'text', maxlength: '20', placeholder: 'Jogador', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Seu nome' });
    name.value = prefs.mpName || '';
    name.oninput = () => { prefs.mpName = name.value.slice(0, 20); savePrefs(); };
    return [mpEl('div', { cls: 'lbl', text: 'Seu nome', style: 'margin-top:0' }), name];
  };
  mpName = nameBox;
  if (st === 'menu') $('#mpTitle').textContent = mpHead(mpGame);
  if (AM.show(st, d, add)) return;
  const link = (text, on) => mpEl('button', { cls: 'lnk', text, on });
  if (st === 'menu') {
    const near = PacNearby.available(), far = PacRTC.rtcAvailable(), no = 'Só no app instalado no Android';
    const gente = far && AM.callList(f => mpCreateInvite(f));
    add(...nameBox(), gente && mpEl('div', { cls: 'step', text: 'Chamar um amigo' }), gente,
      mpEl('div', { cls: 'opts', style: 'margin-top:14px' }, [
        mpOpt('Chamar pelo WhatsApp', 'Mande um link, de qualquer lugar', mpCreateInvite, !far),
        window.PAC_WEB ? null : mpOpt('Criar sala aqui perto', near ? 'Os dois no mesmo lugar, sem internet' : no, mpHostNearby, !near),
        window.PAC_WEB ? null : mpOpt('Entrar numa sala perto', near ? 'Quando o outro já criou' : no, () => mpDiscover(), !near),
        window.PAC_BOX_URL ? mpOpt('Amigos', 'Adicione uma vez e chame pelo nome', () => mpShow('friends')) : null]),
      mpGame === '21' && mpEl('div', { cls: 'note', text: 'Os dois contra a mesma banca, em 10 mãos, com 15 segundos por jogada. Ganha quem terminar com mais fichas.' }),
      link('Recebi um convite e o link não abriu', () => mpShow('paste')));
  } else if (st === 'ask') {
    const app = window.PAC_APP_LINK && window.PAC_APP_LINK(d.code);      // navegador no Android: o app pode estar instalado
    add(mpEl('div', { cls: 'step', text: d.code.startsWith('PAC2.') ? 'Te chamaram para uma mesa' : 'Te chamaram para uma partida' }), ...nameBox(),
      app && mpEl('button', { cls: 'btn main', style: 'margin-top:14px', text: 'Abrir no app', on: () => { location.href = app; } }),
      mpEl('button', { cls: app ? 'btn' : 'btn main', style: app ? 'width:100%;margin-top:8px' : 'margin-top:14px', text: app ? 'Jogar aqui no navegador' : 'Entrar', on: () => mpJoin(d.code) }),
      mpEl('div', { cls: 'note', text: (window.PAC_BOX_URL || d.code.startsWith('PAC2.') ? '' : 'Depois é só escolher a conversa e mandar a resposta. ') + 'Só entre se você conhece quem mandou.' }));
  } else if (st === 'hosting') {
    add(mpWait('Sala aberta. Esperando o outro…'),
      mpEl('p', { text: `No outro celular: ${MP_NAMES[mpGame]} a dois › Entrar numa sala perto › “${PacNetSession.cleanName(prefs.mpName)}”.` }));
  } else if (st === 'discovering') {
    add(mpWait(mpTable() ? 'Procurando mesas por perto…' : 'Procurando salas por perto…'), mpEl('div', { cls: 'opts', id: 'mpRooms' }));
    mpRooms(d.rooms || []);
  } else if (st === 'invite') {
    const one = MPX && MPX.oneLink;
    if (d.friend) { add(mpWait(`Esperando ${d.friend} entrar…`), mpEl('p', { text: 'O convite aparece para a pessoa com o Paciência aberto. Vale por 10 minutos.' })); return; }
    add(mpWait(one ? 'Esperando o outro entrar…' : 'Esperando a resposta…'),
      mpEl('p', { text: one ? 'Quando o outro tocar no seu link, a conexão começa sozinha. Mande o convite e volte para cá. Vale por 10 minutos.'
        : 'O outro toca no seu link e te manda um de volta. Toque no link dele para começar. Vale por 10 minutos.' }),
      mpEl('button', { cls: 'btn main', text: window.PAC_WEB ? 'Mandar o convite' : 'Mandar o convite de novo', on: () => mpShare(MP_INVITE_TXT(d.code)) }),
      window.PAC_WEB && navigator.share && link('Copiar o convite', () => mpCopy(MP_INVITE_TXT(d.code))),
      link(one ? 'Recebi um link de resposta' : 'A resposta chegou e o link não abriu', () => mpShow('pasteAnswer', d)));
  } else if (st === 'paste' || st === 'pasteAnswer') {
    const ans = st === 'pasteAnswer', ta = mpEl('textarea', { cls: 'code', placeholder: 'Cole a mensagem aqui' });
    add(mpEl('div', { cls: 'step', text: ans ? 'Cole a mensagem da resposta' : 'Cole a mensagem do convite' }), ta,
      mpEl('div', { cls: 'row' }, [mpEl('button', { cls: 'btn', text: 'Colar', on: () => mpPaste(ta) }), mpEl('button', { cls: 'btn main', style: 'margin-top:0', text: ans ? 'Conectar' : 'Continuar', on: () => (ans ? (AM.L ? AM.answer(ta.value) : mpAnswer(ta.value)) : mpJoin(ta.value)) })]));
  } else if (st === 'elsewhere') {           // versão web: a resposta abriu numa aba, a conexão espera em outra
    const app = !d.got && window.PAC_APP_LINK && window.PAC_APP_LINK(d.code);
    add(mpEl('div', { cls: 'step', text: d.got ? 'Pronto! Volte para a outra aba.' : 'Volte para onde você criou o convite.' }),
      mpEl('p', { text: d.got ? 'A partida começa na aba em que você criou o convite. Pode fechar esta.' : 'A conexão continua lá. Se não começar, cole nela a mensagem que você recebeu.' }),
      app && mpEl('button', { cls: 'btn main', text: 'Criei no app', on: () => { location.href = app; } }));
  } else if (st === 'joined') {
    add(mpWait('Conectando com quem te chamou…'),
      mpEl('p', { text: 'A resposta já foi. Se demorar, peça para a pessoa abrir o Paciência na tela do convite.' }),
      link('Não conectou? Mandar a resposta por link', () => { mpShow('answer', d); mpShare(MP_ANSWER_TXT(d.code)); }));
  } else if (st === 'answer') {
    add(mpWait('Esperando o outro tocar no seu link…'),
      mpEl('p', { text: 'Mande a resposta para quem te chamou e volte para cá.' }),
      mpEl('button', { cls: 'btn main', text: 'Mandar a resposta de novo', on: () => mpShare(MP_ANSWER_TXT(d.code)) }));
  } else if (st === 'sas') {
    add(mpEl('div', { cls: 'step', text: 'Os emojis são iguais nos dois celulares?' }),
      mpEl('div', { cls: 'sas', 'aria-label': 'emojis de confirmação' }, d.emojis.map(x => mpEl('span', { text: x }))),
      mpEl('p', { text: 'Confira com a outra pessoa, de perto, por ligação ou mensagem. Se forem diferentes ou ela não vir nenhum, outro aparelho entrou no lugar dela.' }),
      mpEl('div', { cls: 'note', style: 'margin:0 0 10px', text: `Nome que o outro aparelho mandou: ${d.name}` }),
      mpEl('div', { cls: 'row' }, [mpEl('button', { cls: 'btn', text: 'São diferentes', on: () => { if (MPX) MPX.refuse(); } }), mpEl('button', { cls: 'btn main', style: 'margin-top:0', text: 'São iguais', on: () => { if (MPX) MPX.confirm(); } })]));
  } else if (st === 'waiting') {
    add(mpWait(`Esperando ${d.name} confirmar…`));
  } else {
    add(mpWait(d.text || 'Conectando…'));
  }
}
function mpRooms(rooms) {
  const box = $('#mpRooms'); if (!box) return;
  box.replaceChildren(...rooms.map(r => mpOpt(r.name, 'Tocar para entrar', () => mpConnect(r.id))));
}
function mpOnEvent(e) {
  switch (e.type) {
    case 'rooms': if (mpState === 'discovering') mpRooms(e.rooms); break;
    case 'phase':
      if (e.phase === 'connecting' && mpState !== 'connecting') mpShow('connecting');
      else if (e.phase === 'hosting' && mpState !== 'hosting' && $('#sheetMp').classList.contains('on')) mpShow('hosting');
      break;
    case 'table': AM.table(MPX, e); mpGame = e.game; break;
    case 'room-lost': AM.roomLost(); break;
    case 'box-lost': if (mpState === 'invite') mpShow('invite', { code: mpInviteCode }); break;
    case 'sas': if (e.game in MP_NAMES) { mpGame = e.game; $('#mpTitle').textContent = mpHead(mpGame); } mpShow('sas', e); break;
    case 'waiting': mpShow('waiting', e); break;
    case 'notice': toast('O outro celular saiu. A sala continua aberta.'); break;
    case 'busy': toast(`Muitas tentativas de conexão. A sala volta a aceitar em ${Math.round(e.ms / 1000)} s.`, 3500); break;
    case 'start': {
      mpShow('wait', { text: 'Embaralhando…' });
      const m = MPX;
      if (e.game === '21') { m.onGame = ev => { if (ev.type === 'bet' && m === MPX) { m.onGame = net21Event; start21Net(m, e.ctl, e.name); net21Event(ev); } }; break; }
      // a mesa só aparece quando o baralho está pronto (os dois já revelaram a parte deles)
      m.onGame = ev => { if (ev.type === 'dealt' && m === MPX) { m.onGame = spNetEvent; startSpeedNet(m, e.ctl, e.name); spNetEvent(ev); } };
      break;
    }
    case 'closed': mpClosed(e.code, e.detail); break;
  }
}
function mpClosed(code, detail) {
  MPX = null;
  if (MS && MS.net) {
    MS.mp = null; clearInterval(MS.tickT); AM.closed(); const over = MS.g && MS.g.phase === 'over', msg = code === 'user' || code === 'closed' ? 'Quem criou a mesa saiu.' : code === 'peer-left' || code === 'transport' ? 'A conexão com a mesa caiu.' : mpMsg(code);
    MS.net.stop(); if (over) { MS.render(); toast(msg, 3500); return; }
    MS.clock.clear(); $('#win h2').textContent = 'Partida interrompida'; $('#winStats').replaceChildren(document.createTextNode(msg || 'A conexão foi encerrada.'), document.createElement('br'), mpEl('small', { text: 'Sem resultado.' }));
    $('#winNew').textContent = 'Revanche indisponível'; $('#winNew').disabled = true; $('#win').classList.add('net', 'on'); return;
  }
  AM.closed();
  if (TN && !TN.closed) { closed21Net(code); return; }
  // partida já terminada: mantém a mesa e o resultado na tela; só a revanche deixa de existir
  if (SPD && SPD.net && SPD.over) {
    SPD.mp = null; SPD.closed = true;
    $('#winNew').textContent = 'Revanche indisponível'; $('#winNew').disabled = true;
    toast(code === 'peer-left' || code === 'user' ? 'O outro jogador saiu.' : 'A conexão foi encerrada.', 3000);
    return;
  }
  // antes da partida, erros de protocolo, cripto e versão têm a mesma frase: quem estiver no meio da conexão
  // consegue provocar qualquer um deles, então o texto não deve afirmar a causa
  if (!(SPD && SPD.net) && (code === 'protocol' || code === 'version')) code = 'crypto';
  const msg = detail ? `Não deu para usar o modo perto (código ${detail}).` : mpMsg(code);
  if (SPD && SPD.net) {
    SPD.mp = null; SPD.closed = true;   // já fechou: stopSpeed não precisa avisar ninguém
    if (SPD.started && SPD.m.s) {
      // no meio da partida: a mesa fica congelada na tela, sem resultado, com o motivo
      SPD.over = true; clearInterval(spTimer); spTimer = null; spEndDrags(); spRender(false);
      const s = SPD.m.s, l0 = SE.left(s, 0), l1 = SE.left(s, 1);
      $('#win h2').textContent = 'Partida interrompida';
      $('#winStats').replaceChildren(document.createTextNode(msg || 'A conexão foi encerrada.'), document.createElement('br'),
        mpEl('small', { text: `Faltavam ${l0} carta${l0 === 1 ? '' : 's'} para você e ${l1} para ${SPD.opp}. Sem resultado.` }));
      $('#winNew').textContent = 'Revanche indisponível'; $('#winNew').disabled = true;
      $('#win').classList.add('net', 'on');
      return;
    }
    $('#win').classList.remove('on');
    stopSpeed(); startSpeed();
    if (msg) toast(msg, 4500);
    return;
  }
  if ($('#sheetMp').classList.contains('on')) mpShow('menu');
  if (msg) toast(msg, detail ? 8000 : 4000);
}
async function mpNearbyReady() {
  let r;
  try { r = await PacNearby.prepare(); } catch (e) { r = 'error'; }
  if (r === 'ok') return true;
  if (r === 'denied') confirmBox('O Paciência precisa da permissão de dispositivos próximos para achar o outro celular. Em Ajustes, abra Permissões e permita.', () => PacNearby.openSettings('app'), 'Abrir ajustes');
  else if (r === 'loc-off') confirmBox('Nesta versão do Android, a Localização precisa estar ligada para achar o outro celular.', () => PacNearby.openSettings('location'), 'Abrir ajustes');
  else toast({ 'bt-off': 'Ligue o Bluetooth para jogar perto.', 'no-play': 'Este modo precisa do Google Play Services.', unsupported: 'Só funciona no app instalado.' }[r] || 'Não deu para usar o modo perto.', 3500);
  return false;
}
async function mpHostNearby() {
  if (!(await mpNearbyReady())) return;
  mpShow('hosting'); const m = await mpNew();
  try { await m.hostNearby(); } catch (e) { /* o evento 'closed' já avisou */ }
}
async function mpDiscover(group) {
  if (!(await mpNearbyReady())) return;
  mpShow('discovering'); const m = await mpNew();
  try { await m.discoverNearby(group); } catch (e) { /* idem */ }
}
async function mpConnect(id) {
  if (!MPX) return;
  try { await MPX.connectNearby(id); } catch (e) { toast('Não deu para entrar nessa sala.' + (e.detail ? ` (código ${e.detail})` : ''), 6000); if (MPX && MPX.phase === 'discovering') mpShow('discovering'); }
}
/** friend: manda o convite para um amigo da lista, em vez de abrir o compartilhar. */
async function mpCreateInvite(friend) {
  friend = friend && friend.id ? friend : null; mpShow('wait', { text: 'Preparando o convite…' }); const m = await mpNew({ trusted: !!friend });
  try { const code = await m.createInvite(); if (m === MPX && code && m.phase === 'inviting') { mpInviteCode = code;
    if (friend) { if (!m.oneLink) { toast('Sem conexão agora. Tente de novo.'); closeMp(); return; } mpShow('invite', { code, friend: friend.name }); await AM.send(friend, mpGame, code); return; }
    mpShow('invite', { code }); mpShare(MP_INVITE_TXT(code)); } } catch (e) { /* idem */ }
}
async function mpJoin(text, trusted) {
  if (/PAC2\./.test(text)) {
    try { PacBox.readGroup(text); } catch (e) { toast(e.code === 'expired' ? MP_ERR.expired : e.code === 'version' ? MP_ERR.version : 'Não achei um convite válido nesse texto.', 3500); return; }
    mpShow('wait', { text: 'Pedindo para entrar na mesa…' }); $('#sheetMp').classList.add('on'); const m = await mpNew(); try { await m.joinGroup(text); } catch (e) { /* o evento 'closed' já avisou */ } return;
  }
  // confere o texto antes de abrir conexão: erro de colagem não é erro de rede
  try { await PacRTC.decodeCode(text, 'offer'); }
  catch (e) { toast(e.code === 'version' ? MP_ERR.version : e.code === 'expired' ? MP_ERR.expired : /resposta/.test(e.message) ? 'Isso é uma resposta. Aqui vai o convite que você recebeu.' : 'Não achei um convite válido nesse texto.', 3500); return; }
  mpShow('wait', { text: 'Lendo o convite…' }); $('#sheetMp').classList.add('on'); const m = await mpNew({ trusted });
  try {
    const code = await m.joinInvite(text);
    // a conexão pode ter aberto enquanto a caixa respondia: aí a tela já é outra
    if (m !== MPX || !code || m.phase !== 'joining') return;
    if (m.oneLink) mpShow('joined', { code }); else { mpShow('answer', { code }); mpShare(MP_ANSWER_TXT(code)); }
  } catch (e) { /* idem */ }
}
async function mpAnswer(text) {
  const m = MPX; if (!m) return;
  try { await m.acceptAnswer(text); }
  catch (e) { if (m === MPX && m.phase === 'inviting') toast(/outro convite/.test(e.message) ? 'Essa resposta é de outro convite.' : /convite, não/.test(e.message) ? 'Esse é o seu convite. Cole a resposta que o outro mandou.' : 'Não achei uma resposta válida nesse texto.', 3500); }
}

/** Adaptador: a mesa do Speed desenha a partida em rede como se fosse o Match do robô (eu sempre embaixo). */
function spNetAdapter(ctl) {
  return {
    net: true, clock: 0,
    get s() { const v = ctl.view(); return v ? v.s : null; },
    get stuck() { const v = ctl.view(); return !!(v && v.stuck); },
    get ready() { const v = ctl.view(); return v ? v.ready : [false, false]; },
    human(slot, pile) { return ctl.play(slot, pile); },
    humanFlip() { return ctl.ready(); },
    step(dt) { if (ctl.phase === 'play') this.clock += dt; if (ctl.tick) ctl.tick(); },
  };
}
function startSpeedNet(m, ctl, name) {
  stopMesa(); stop21(); stop21Net();
  stopSpeed(); stopTimer(); clearFx(); clearHint(); cancelSearch();
  $('#win').classList.remove('on'); $('#sheetDead').classList.remove('on'); $('#sheetMp').classList.remove('on'); $('#sheetNew').classList.remove('on');
  clearTimeout(saveT); S = null; lsSet('pac2.save', ''); prefs.speed = true; savePrefs();
  board.classList.add('speedmode');
  SPD = { net: true, mp: m, ctl, opp: name, level: 'net', seed: 0, over: false, started: false };
  SPD.m = spNetAdapter(ctl);
  $('#gname').textContent = 'Speed\u00a0· ' + name;
  $('#movesLbl').textContent = 'RESTAM'; $('#undo').disabled = true; $('#finish').classList.remove('on');
  spLabels(); spLayout();
}
function spNetCountdown(ms) {
  const old = $('#spIntro'); if (old) old.remove();
  const box = mpEl('div', { id: 'spIntro' }); spBoard.append(box);
  let n = 3; const me = SPD, step = Math.max(150, Math.floor(ms / 3));
  const tick = () => {
    if (SPD !== me || !box.isConnected) return;
    if (n === 0) { box.remove(); return; }
    box.replaceChildren(mpEl('div', { cls: 'count', text: String(n) })); n--;
    setTimeout(tick, step);
  };
  tick();
}
function spNetEvent(ev) {
  if (!SPD || !SPD.net) return;
  switch (ev.type) {
    case 'dealt':
      SPD.over = false; SPD.started = false; SPD.m.clock = 0; spSel = null; SPD.bounced = 0;
      $('#win').classList.remove('on', 'net'); $('#winNew').disabled = false;
      spRender(true); break;
    case 'countdown': spNetCountdown(ev.ms); break;
    case 'play': SPD.started = true; spRun(); spRender(false); break;
    case 'state':
      if (spSel !== null && !SE.legal(SPD.m.s, 0).some(x => x.slot === spSel)) spSel = null;
      spRender(false); break;
    case 'rejected': {
      SPD.bounced = (SPD.bounced || 0) + 1;
      spRender(false);
      const el = spEls.get('c' + ev.req.c);       // a carta que voltou para a mão
      if (el) { el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope'); }
      break;
    }
    case 'over': {
      SPD.over = true; SPD.unconfirmed = !!ev.unconfirmed; clearInterval(spTimer); spTimer = null; spEndDrags(); spRender(false);
      const me = SPD; setTimeout(() => { if (SPD === me && SPD.over) spShowEnd(); }, 650); break;
    }
    case 'again-asked': toast(`${SPD.opp} quer revanche.`, 2200); break;
    case 'round':
      SPD.over = false; $('#win').classList.remove('on', 'net'); $('#winNew').disabled = false;
      toast('Embaralhando…', 1500); break;
  }
}
function spNetShowEnd() {
  const s = SPD.m.s, w = s.over.winner, secs = Math.floor(SPD.m.clock / 1000);
  const l0 = SE.left(s, 0), l1 = SE.left(s, 1);
  $('#win h2').textContent = w === 0 ? 'Você venceu!' : w === 1 ? `${SPD.opp} foi mais rápido` : 'Empate';
  // sinal, não prova: entre jogadores normais é raro passar de 8 cartas devolvidas numa partida
  const many = (SPD.bounced || 0) >= 8 ? ` · ${SPD.bounced} cartas suas voltaram em disputas. Se isso acontece sempre com o mesmo jogador, o app dele pode estar modificado` : '';
  const small = mpEl('small', { text: `Sobraram ${l0} carta${l0 === 1 ? '' : 's'} para você e ${l1} para ${SPD.opp}` + (SPD.unconfirmed ? ' · o outro aparelho parou de responder antes de confirmar o fim' : '') + many });
  $('#winStats').replaceChildren(document.createTextNode('Speed a dois · ' + fmt(secs)), document.createElement('br'), small);
  const again = SPD.ctl.wantAgain && SPD.ctl.wantAgain[SPD.ctl.me];
  $('#winNew').textContent = SPD.closed ? 'Revanche indisponível' : again ? `Esperando ${SPD.opp}…` : 'Revanche'; $('#winNew').disabled = !!again || !!SPD.closed;
  $('#win').classList.add('net', 'on');
}

/* ---------- 21 a dois: os dois contra a mesma banca, com tempo (protocolo em net/21-net.js) ----------
   Reaproveita a mesa do 21: mesmas cartas, botões e avisos. O parceiro aparece menor, em cima. */
let TN = null;                     // { mp, ctl, opp, bet, over, closed, wait, shown }
/** Há uma partida a dois em andamento, de qualquer jogo? */
const inNet = () => !!((SPD && SPD.net && !SPD.over) || (TN && !TN.over) || (MS && MS.net && MS.mp && !(MS.g && MS.g.phase === 'over')));
const leaveText = () => (MS && MS.net ? 'Sair da mesa? Os outros continuam, com um robô no seu lugar.' : `Sair da partida com ${TN ? TN.opp : SPD.opp}?`);
function stop21Net() {
  if (!TN) return;
  const m = TN.mp; if (m) { TN.mp = null; if (MPX === m) MPX = null; m.leave(); }
  clearTimeout(toTimer); TN = null; clear21(); toBoard.replaceChildren(); toBoard.classList.remove('net');
  board.classList.remove('bjmode'); $('#win').classList.remove('net', 'on'); $('#winNew').disabled = false; prefs.bj = false;
  $('#timeLbl').textContent = 'TEMPO'; $('#movesLbl').textContent = 'JOGADAS';
}
/** Sai da partida a dois e volta para o mesmo jogo, sozinho. */
function leaveNet() { if (MS && MS.net) { const id = MS.id[0] === 'p' ? 'pk4' : 'tr4'; $('#win').classList.remove('on', 'net'); $('#winNew').disabled = false; stopMesa(); startMesa(id); return; } if (TN) { stop21Net(); start21(); } else { stopSpeed(); startSpeed(); } }
function start21Net(m, ctl, name) {
  stopMesa(); stop21(); stop21Net(); stopSpeed(); stopTimer(); clearFx(); clearHint(); cancelSearch(); genToken++;
  ['win', 'sheetDead', 'sheetMp', 'sheetNew'].forEach(id => $('#' + id).classList.remove('on'));
  clearTimeout(saveT); S = null; lsSet('pac2.save', ''); prefs.speed = false; prefs.bj = true; savePrefs();
  TN = { mp: m, ctl, opp: name, bet: 0, over: false, closed: false, wait: false, shown: false };
  board.classList.add('bjmode'); toBoard.classList.add('net');
  $('#timeLbl').textContent = 'VOCÊ'; $('#movesLbl').textContent = [...name.toUpperCase()].slice(0, 10).join('');
  $('#undo').disabled = true; $('#finish').classList.remove('on');
  TN.ui = ui21(true);
}
/** A mesa a dois é a mesma, com uma faixa em cima para o parceiro e a barra de tempo acima das jogadas. */
function layout21Net(n) {
  const H = board.clientHeight || 600, pw = Math.round(Math.max(22, Math.min(38, H * .062))), ph = Math.round(pw * DECKS[prefs.deck].ratio);
  return Object.assign(layout21(n, 28 + ph, 12), { pw, ph, yT: 27 });
}
function render21Net(instant) {
  if (!TN) return;
  const c = TN.ctl, s = c.mine, o = c.theirs, g = layout21Net(s.hands.length), calm = instant || toCalm(), want = [];
  const row = (st, tag, cards, a, y, w, dim) => {
    const sp = span21(cards.length, a, w);
    cards.forEach((i, k) => want.push({ key: tag + i, num: i < 0 ? 0 : st.shoe[i], x: Math.round(sp.x + k * sp.step), y, z: k + 1, w, dim, down: i < 0 }));
  };
  const over = c.phase === 'done' || c.phase === 'over' || TN.closed;
  o.hands.forEach((h, k) => row(o, 'p', h.cards, o.hands.length > 1 ? { x: k ? g.W / 2 + 6 : 10, w: g.W / 2 - 16 } : g.all, g.yT, g.pw, false));
  // a 2ª carta da banca só é sorteada no fim: até lá, uma carta fechada marca o lugar
  if (s.dealer.length) row(s, 'd', s.dealer.length < 2 ? [s.dealer[0], -1] : s.dealer, g.all, g.yD, g.cw, false);
  s.hands.forEach((h, k) => row(s, 'm', h.cards, g.area[k], g.yP, g.cw, s.phase === 'play' && s.hands.length > 1 && k !== s.cur));
  const fresh = want.filter(x => !toEls.has(x.key)), reveal = fresh.some(x => x.key[0] === 'd' && !x.down) && s.dealer.length > 1;
  fresh.sort((a, b) => 'mpd'.indexOf(a.key[0]) - 'mpd'.indexOf(b.key[0]));
  for (const x of fresh) {
    const el = buildCardEl(x.num); if (x.down) el.classList.add('down');
    if (x.w !== g.cw) el.style.setProperty('--cw', x.w + 'px');
    const flip = reveal && x.key === 'd' + s.dealer[1];                                  // vira no lugar da carta fechada
    el.style.transform = flip ? `translate3d(${x.x}px,${x.y}px,0)` : `translate3d(${g.W}px,${-g.ch - 20}px,0)`; if (calm) el.style.transition = 'none';
    toBoard.append(el); toEls.set(x.key, el);
    if (flip && !calm) pop21(el, [{ scale: '0 1' }, { scale: '1 1' }], 180, { easing: 'ease-out' });
  }
  if (fresh.length && !calm) void toBoard.offsetWidth;
  const keep = new Set(); let n = 0;
  for (const x of want) {
    const el = toEls.get(x.key), late = fresh.includes(x) ? (reveal ? (x.key[0] === 'd' ? n++ : 0) : fresh.indexOf(x)) : 0;
    keep.add(x.key); el.style.transition = calm ? 'none' : ''; el.style.transitionDelay = Math.min(late, 12) * (reveal ? STEP21 : STEP21 / 2) + 'ms';
    if (x.w !== g.cw) el.style.setProperty('--cw', x.w + 'px');
    el.style.transform = `translate3d(${x.x}px,${x.y}px,0)`; el.style.zIndex = x.z; el.classList.toggle('dim', x.dim);
  }
  toEls.forEach((el, k) => { if (!keep.has(k)) { el.remove(); toEls.delete(k); } });
  if (over && !TN.shown) {
    clearTimeout(toTimer); const pause = calm ? 0 : n * STEP21 + 350, me = TN;
    TN.wait = pause > 0;
    const done = () => { if (TN !== me) return; TN.wait = false; TN.shown = true; panel21Net(null, calm, true); if (c.phase === 'over' && !TN.closed) toTimer = setTimeout(() => { if (TN === me && TN.ctl.phase === 'over') end21Net(); }, 1600); };
    if (pause) toTimer = setTimeout(done, pause); else { done(); return; }
  }
  panel21Net(g, calm);
}
/** Barra de tempo: uma animação de CSS só (transform), que o celular desenha sem acordar o JavaScript. */
function bar21(el, on, since, ms) {
  const key = on ? String(since) : '';
  if (el.dataset.key === key) return;
  el.dataset.key = key; el.replaceChildren();
  if (!on) return;
  const i = document.createElement('i'); i.style.animationDuration = ms + 'ms'; i.style.animationDelay = -Math.max(0, TN.ctl.now() - since) + 'ms'; el.append(i);
}
function panel21Net(g, instant, up) {
  const c = TN.ctl, s = c.mine, o = c.theirs, ui = TN.ui, wait = TN.wait, betting = c.phase === 'bet', over = (c.phase === 'done' || c.phase === 'over') && !wait;
  g = g || layout21Net(s.hands.length);
  const sum = x => x.hands.reduce((a, h) => a + h.bet, 0), net = n => (n > 0 ? `+${money(n)}` : n < 0 ? `−${money(-n)}` : 'empatou');
  const mineOn = c.phase === 'play' && s.phase === 'play', sent = betting && c.bets[c.me], live = !TN.closed && !c.dead, done = over && s.hands.length > 0 && !!s.hands[0].res;
  // parceiro
  const theirs = betting ? (c.bets[c.them] ? `apostou ${money(c.bets[c.them])}` : 'apostando…') : done ? net(o.net) : o.hands.length ? o.hands.map(h => T21.total(o, h.cards).t).map(t => (t > 21 ? 'estourou' : t)).join(' e ') + ` · ${money(sum(o))}` + (o.phase === 'wait' ? ' ✓' : '') : '';
  ui.them.textContent = `${TN.opp} ${theirs}`.trim(); ui.them.className = 'who' + (done && o.net > 0 ? ' good' : '');
  // mesa
  const bet = betting ? sent || TN.bet : sum(s), note = sent ? `Esperando ${TN.opp} apostar…` : !wait && c.phase === 'play' && s.phase === 'wait' ? `Esperando ${TN.opp} jogar…` : done && c.phase === 'done' && live ? 'A próxima mão já vem' : '';
  paint21(ui, g, { s, tag: 'm', over: done, bet, betting, instant, note, quiet: true });
  // tempo
  const L = Pac21Net.LIMITS;
  bar21(ui.myBar, live && ((betting && !sent) || (mineOn && !c.pending)), betting ? c.since : c.turn[c.me], betting ? L.BET_MS : L.ACT_MS);
  bar21(ui.theirBar, live && ((betting && !c.bets[c.them]) || (c.phase === 'play' && o.phase === 'play')), betting ? c.since : c.turn[c.them], betting ? L.BET_MS : L.ACT_MS);
  ui.myBar.style.bottom = g.ctl + 3 + 'px';
  // placar
  $('#gname').textContent = `21\u00a0· ${Math.max(1, c.hand)} de ${L.HANDS}`;
  bank21(s.bank - (wait ? s.paid : 0), up && s.net > 0); $('#moves').textContent = money(o.bank - (wait ? o.paid : 0));
  if (betting && !sent && live) bets21(ui, g, s, TN.bet, v => { if (!TN) return; TN.bet = v ? T21.clampBet(s, TN.bet + v) : 0; panel21Net(); }, 'Apostar', () => { if (TN) c.bet(TN.bet); });
  else if (mineOn && live) fan21(ui, g, c.can(), a => { if (TN) TN.ctl.act(a); });
  else ctl21(ui, 'none', () => []);
}
function net21Event(ev) {
  if (!TN) return;
  switch (ev.type) {
    case 'bet':
      clearTimeout(toTimer); clear21(); TN.shown = false; TN.wait = false; TN.over = false; TN.bet = T21.clampBet(TN.ctl.mine, TN.ctl.mine.bet); render21Net(true); break;
    case 'deal': case 'state': render21Net(false); break;
    case 'done': if (ev.last) TN.over = true; render21Net(false); break;
    case 'again-asked': toast(`${TN.opp} quer revanche.`, 2200); break;
    case 'rematch': $('#win').classList.remove('on', 'net'); $('#winNew').disabled = false; break;
  }
}
function end21Net(why) {
  const c = TN.ctl, l = c.lead();
  $('#win h2').textContent = why !== undefined ? 'Partida interrompida' : l > 0 ? 'Você venceu!' : l < 0 ? `${TN.opp} venceu` : 'Empate';
  const line = `Você ${money(c.mine.bank)} · ${TN.opp} ${money(c.theirs.bank)}`;
  $('#winStats').replaceChildren(...(why !== undefined ? [document.createTextNode(why || 'A conexão foi encerrada.'), document.createElement('br'), mpEl('small', { text: line + '. Sem resultado.' })]
    : [document.createTextNode(line), document.createElement('br'), mpEl('small', { text: c.hand < Pac21Net.LIMITS.HANDS ? 'As fichas acabaram' : `Depois de ${c.hand} mãos` })]));
  const again = c.wantAgain[c.me];
  $('#winNew').textContent = TN.closed ? 'Revanche indisponível' : again ? `Esperando ${TN.opp}…` : 'Revanche'; $('#winNew').disabled = again || TN.closed;
  $('#win').classList.add('net', 'on');
}
/** A conexão fechou durante (ou depois de) uma partida de 21. */
function closed21Net(code) {
  const ended = TN.ctl.hand > 0 && TN.over; TN.mp = null; TN.closed = true; TN.over = true;
  if (ended) { if ($('#win').classList.contains('on')) { $('#winNew').textContent = 'Revanche indisponível'; $('#winNew').disabled = true; } else { clearTimeout(toTimer); TN.wait = false; TN.shown = true; panel21Net(); end21Net(); } toast(code === 'peer-left' || code === 'user' ? 'O outro jogador saiu.' : 'A conexão foi encerrada.', 3000); return; }
  clearTimeout(toTimer); TN.wait = false; TN.shown = true; panel21Net(); end21Net(TN.ctl.phase === 'dealer' && code !== 'idle' ? `${TN.opp} saiu antes de mostrar as cartas da banca.` : mpMsg(code));
}

/* ---------- jogos sorteados com solução garantida e faixa de dificuldade ----------
   Cada distribuição é testada com o solucionador da Toranpu: só entra se ele achou uma vitória.
   Dificuldade: Klondike = nº de jogadas da solução; FreeCell e Spider = esforço de busca
   (posições que o solucionador precisou examinar). Cortes = terços de 300 jogos medidos. */
const TIERS = [['any', 'Qualquer'], ['easy', 'Fácil'], ['mid', 'Médio'], ['hard', 'Difícil']];
const CUTS = { k1: [126, 133], k3: [113, 126], fc: [1357, 2473], s1: [1356, 2987], s2: [2544, 4377], s4: [7933, 11180] };
const BUDGET = { klondike: 3000, freecell: 20000, spider: 20000 };
const tierOf = (id, e) => { const c = CUTS[id]; return e <= c[0] ? 'easy' : e <= c[1] ? 'mid' : 'hard'; };
const pool = {};
const poolOf = id => pool[id] || (pool[id] = { easy: [], mid: [], hard: [] });
const tierRank = { easy: 0, mid: 1, hard: 2 };
let genToken = 0;
const tick = ms => new Promise(r => setTimeout(r, ms));

/** Sorteia até achar uma distribuição vencível da faixa pedida. Devolve { seed, tier, exact }. */
async function findDeal(v, want, maxMs, token) {
  const P = poolOf(v.id), A = GAMES[v.game], t0 = performance.now();
  const takeFrom = k => (P[k].length ? { seed: P[k].shift(), tier: k, exact: true } : null);
  const fromPool = () => {
    if (want === 'any') return takeFrom('easy') && null || ['mid', 'easy', 'hard'].map(takeFrom).find(Boolean) || null;
    return takeFrom(want);
  };
  let got = fromPool(); if (got) return got;
  while (performance.now() - t0 < maxMs) {
    if (token !== genToken) return null;
    const seed = Math.floor(rnd() * 999999) + 1;
    let r = null;
    try { r = A.rate(A.deal(seed, v.opts), BUDGET[v.game]); } catch (e) {}
    if (r) {
      const k = tierOf(v.id, r.effort);
      if (want === 'any' || k === want) return { seed, tier: k, exact: true };
      if (P[k].length < 6) P[k].push(seed);
    }
    await tick(0);
  }
  // acabou o tempo: o mais próximo da faixa pedida entre os já achados
  for (const k of Object.keys(tierRank).sort((a, b) => Math.abs(tierRank[a] - tierRank[want]) - Math.abs(tierRank[b] - tierRank[want]))) {
    got = takeFrom(k); if (got) return { ...got, exact: false };
  }
  return { seed: Math.floor(rnd() * 999999) + 1, tier: null, exact: false };
}
const MP_MODES = { spmp: 'speed', bjmp: '21', trmp: 'truco', pkmp: 'poker' };
let prepTimer = null, preparing = false;
async function newGame(id) {
  if (id === 'sp') { startSpeed(); return; }
  if (id === 'bj') { start21(); return; }
  if (Mesa.MODES.includes(id)) { startMesa(id); return; }
  if (MP_MODES[id]) { if (TN || (SPD && SPD.net) || (MS && MS.net)) leaveNet(); openMp(MP_MODES[id]); return; }
  if (preparing) return;
  const v = variantOf(id), want = prefs.tier || 'any';
  if (SPD) SPD.started = false;   // o robô não continua jogando enquanto o próximo jogo é preparado
  preparing = true; genToken++; const token = genToken;
  prepTimer = setTimeout(() => $('#prep').classList.add('on'), 250);
  let d = null;
  try { d = await findDeal(v, want, 7000, token); } catch (e) {}
  clearTimeout(prepTimer); $('#prep').classList.remove('on'); preparing = false;
  if (!d) d = { seed: 0, exact: true };
  startVariant(id, { seed: d.seed || undefined });
  if (S) S.tier = d.tier || null;
  if (!d.exact && want !== 'any') toast('Não achei um jogo ' + TIERS.find(t => t[0] === want)[1].toLowerCase() + ' a tempo. Peguei o mais próximo.', 3600);
  prefetchSoon();
}
/** Com o jogo já rolando, deixa a próxima distribuição pronta (um teste por vez, sem travar). */
let preTimer = null;
function prefetchSoon() {
  clearTimeout(preTimer);
  if (!S) return;
  const v = variantOf(S.variant), want = prefs.tier || 'any', A = GAMES[v.game], token = genToken;
  let tries = 0;
  const step = () => {
    const P = poolOf(v.id);
    const have = want === 'any' ? P.easy.length + P.mid.length + P.hard.length : P[want].length;
    if (have >= 1 || tries++ > 60 || document.hidden || !S || S.variant !== v.id || token !== genToken || preparing) return;
    const seed = Math.floor(rnd() * 999999) + 1;
    try {
      const r = A.rate(A.deal(seed, v.opts), BUDGET[v.game]);
      if (r) { const k = tierOf(v.id, r.effort); if (P[k].length < 6) P[k].push(seed); }
    } catch (e) {}
    preTimer = setTimeout(step, 60);
  };
  preTimer = setTimeout(step, 2500);
}
function requestNew(id) {
  $('#sheetNew').classList.remove('on');
  if (inNet()) { confirmBox(leaveText(), () => newGame(id), 'Sair'); return; }
  if (MP_MODES[id]) { newGame(id); return; }
  if (MS && MS.going()) { confirmBox('Começar um novo jogo? A partida atual será perdida.', () => newGame(id), 'Novo jogo'); return; }
  if (SPD && !SPD.over && SPD.m.s.plays[0] + SPD.m.s.plays[1] > 0) confirmBox('Começar um novo jogo? A partida atual será perdida.', () => newGame(id), 'Novo jogo');
  else if (S && !S.won && !S.lost && S.moves > 0) confirmBox('Começar um novo jogo? O jogo atual será perdido.', () => newGame(id), 'Novo jogo');
  else newGame(id);
}

/* ---------- salvar e restaurar ---------- */
/* gravar a partida a cada render custava serializar até 120 mesas por jogada; agora junta as gravações
   e grava de imediato quando o app vai para o fundo */
let saveT = 0;
function saveSoon() { clearTimeout(saveT); saveT = setTimeout(save, 400); }
function save() {
  clearTimeout(saveT);
  if (!S) return;
  lsSet('pac2.save', JSON.stringify({ v: 2, variant: S.variant, seed: S.seed, table: S.table, hist: S.hist.slice(-120), moves: S.moves, t: S.t, started: S.started, won: S.won }));
}
function restore() {
  let d = null;
  try { d = JSON.parse(lsGet('pac2.save')); } catch (e) {}
  if (!d || d.v !== 2 || d.won) return false;
  try {
    const v = variantOf(d.variant);
    const A = GAMES[v.game];
    const total = A.view(d.table).reduce((a, p) => a + p.cards.length, 0);
    if (total !== (v.game === 'spider' ? 104 : 52)) return false;
    S = { variant: v.id, game: v.game, opts: v.opts, seed: d.seed, table: d.table, hist: d.hist || [], moves: d.moves || 0, t: d.t || 0, started: !!d.started, won: false, fin: null, since: 0 };
    S.best = progressOf(S.table);
    buildSlots(); clearInsts();
    A.view(S.table).forEach(p => p.cards.forEach(num => { createInst(num).pile = p.key; }));
    render({ instant: true });
    if (S.started) startTimer();
    return true;
  } catch (e) { return false; }
}

/* ---------- atualização do app (só no APK) ---------- */
const UPD_REPO = 'Rafa-Russo/paciencia';
const UPD_EVERY = 20 * 3600 * 1000;
let upd = null;                                   // { version, url, size, sha256 }
const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
function cmpVer(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0), pb = String(b).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1; }
  return 0;
}
function updState() { try { return JSON.parse(lsGet('pac2.upd') || '{}'); } catch (e) { return {}; } }
function renderUpdate() {
  const st = updState(), show = !!upd && st.skip !== upd.version;
  $('#cfg').classList.toggle('dot', show);
  $('#updCard').classList.toggle('on', !!upd);
  if (upd) {
    $('#updTitle').textContent = 'Nova versão ' + upd.version;
    $('#updSub').textContent = 'Você está na ' + window.APP_VERSION + (upd.size ? ' · download de ' + (upd.size / 1048576).toFixed(1) + ' MB' : '');
  }
}
/**
 * Escolhe o APK da release só se tudo bate: tag vX.Y.Z, arquivo Paciencia-X.Y.Z.apk, link das releases DESTE repositório,
 * tamanho plausível e um SHA-256 conhecido (o "digest" que o GitHub calcula no envio, ou a linha "SHA-256: ..." que o
 * CI escreve nas notas). Sem hash, a atualização não é oferecida: o app não instala o que não consegue conferir.
 */
function pickRelease(j) {
  if (!j || typeof j.tag_name !== 'string' || !/^v\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(j.tag_name)) return null;
  const version = j.tag_name.slice(1), name = `Paciencia-${version}.apk`;
  const asset = (Array.isArray(j.assets) ? j.assets : []).find(x => x && x.name === name);
  if (!asset) return null;
  const url = String(asset.browser_download_url || '');
  if (url !== `https://github.com/${UPD_REPO}/releases/download/v${version}/${name}`) return null;
  if (!Number.isInteger(asset.size) || asset.size < 500000 || asset.size > 200 * 1048576) return null;
  let sha = typeof asset.digest === 'string' && /^sha256:[0-9a-f]{64}$/i.test(asset.digest) ? asset.digest.slice(7).toLowerCase() : null;
  const m = typeof j.body === 'string' && /SHA-256:\s*([0-9a-f]{64})\b/i.exec(j.body);
  if (m) {
    const fromBody = m[1].toLowerCase();
    if (sha && sha !== fromBody) return null;          // as duas fontes discordam: não confia em nenhuma
    sha = fromBody;
  }
  if (!sha) return null;
  return { version, url, size: asset.size, sha256: sha };
}
/** Verificação silenciosa: no máximo 1 vez a cada 20 h, com limite de 8 s, sem avisar de erro. */
async function checkUpdate(o = {}) {
  const f = o.fetchImpl || window.fetch.bind(window);
  const cur = o.current || window.APP_VERSION;
  if (!o.force) {
    if (!o.skipNativeCheck && !isNative()) return null;
    if (Date.now() - (updState().last || 0) < UPD_EVERY) return null;
  }
  if (!cur || cur === 'dev') return null;
  try {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = setTimeout(() => ctl && ctl.abort(), 8000);
    let r, j;
    try {
      // o limite de 8 s cobre também a leitura do corpo, não só os cabeçalhos
      r = await f(`https://api.github.com/repos/${UPD_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: ctl ? ctl.signal : undefined });
      if (!r.ok) { if (o.status) o.status.v = 'error'; return null; }
      j = await Promise.race([r.json(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
    } finally { clearTimeout(to); }
    const st = updState(); st.last = Date.now(); lsSet('pac2.upd', JSON.stringify(st));
    const found = pickRelease(j);
    if (!found || cmpVer(found.version, cur) <= 0) { upd = null; renderUpdate(); if (o.status) o.status.v = 'latest'; return null; }
    upd = found;
    renderUpdate();
    return upd;
  } catch (e) { if (o.status) o.status.v = 'error'; return null; }
}
/** Botão das configurações: verifica agora (sem o intervalo de 20 h) e já baixa o APK se houver versão nova. */
async function manualUpdate(o = {}) {
  const btn = $('#updCheck'), msg = $('#updStatus'), cur = o.current || window.APP_VERSION;
  if (!cur || cur === 'dev') { msg.textContent = 'Versão de desenvolvimento: não verifica atualização.'; return 'dev'; }
  btn.disabled = true; btn.textContent = 'Procurando…'; msg.textContent = '';
  const status = { v: '' };
  const st = updState(); delete st.skip; lsSet('pac2.upd', JSON.stringify(st));
  const found = await checkUpdate({ force: true, status, fetchImpl: o.fetchImpl, current: o.current });
  btn.disabled = false; btn.textContent = 'Buscar atualização';
  if (found) {
    msg.textContent = 'Nova versão ' + found.version + ' encontrada.';
    if (o.noInstall || !isNative()) return 'found';
    installUpdate();
    return 'found';
  }
  msg.textContent = status.v === 'error' ? 'Não consegui consultar agora. Tente de novo mais tarde.' : 'Você já está na versão mais recente (' + cur + ').';
  return status.v || 'latest';
}
const UPD_ERR = {
  HASH_MISMATCH: 'O arquivo baixado não bate com o da versão oficial. Foi descartado; tente de novo mais tarde.',
  WRONG_SIGNER: 'A atualização não foi assinada pela mesma chave do app. Foi descartada.',
  WRONG_PACKAGE: 'O arquivo baixado é de outro app. Foi descartado.',
  NOT_NEWER: 'O arquivo baixado não é a versão anunciada. Foi descartado.',
};
const UPD_OLD_ANDROID = 'Neste Android a atualização pelo app está desligada por segurança. Baixe a versão nova na página do projeto no GitHub.';
const UPD_FILE = /^update(-\d+)?\.apk$/;
let updBusy = false;                                // uma instalação por vez: duas ao mesmo tempo misturariam arquivos
/** Apaga APKs de tentativas anteriores (baixados pela metade, recusados ou já instalados). */
async function updCleanup(fs) {
  try {
    const d = await fs.readdir({ path: '', directory: 'CACHE' });
    for (const f of (d && d.files) || []) {
      const n = typeof f === 'string' ? f : f && f.name;
      if (typeof n === 'string' && UPD_FILE.test(n)) { try { await fs.deleteFile({ path: n, directory: 'CACHE' }); } catch (e) { /* já foi */ } }
    }
  } catch (e) { /* pasta vazia ou sem permissão: nada a limpar */ }
}
async function installUpdate() {
  if (!upd || updBusy) return;
  const P = window.Capacitor && window.Capacitor.Plugins, fs = P && P.Filesystem, op = P && P.FileOpener, uv = P && P.UpdateVerifier;
  if (!fs || !op || !uv) { toast('Atualização automática só funciona no app instalado.'); return; }
  const u = Object.assign({}, upd);                 // fotografia: uma busca no meio não troca URL/hash desta instalação
  const bar = $('#updBar'), fill = bar.firstElementChild, go = $('#updGo');
  updBusy = true;
  go.disabled = true; fill.style.width = '0';
  let lis = null, file = null, phase = 'download';
  try {
    const sup = await uv.supported().catch(() => null);
    if (!sup || sup.ok !== true) { toast(UPD_OLD_ANDROID, 6000); return; }
    await updCleanup(fs);
    bar.style.display = 'block'; go.textContent = 'Baixando…';
    lis = await fs.addListener('progress', p => { if (p.contentLength) fill.style.width = Math.round(100 * p.bytes / p.contentLength) + '%'; });
    file = 'update-' + Date.now() + '.apk';         // nome novo a cada tentativa
    const res = await fs.downloadFile({ url: u.url, path: file, directory: 'CACHE', progress: true, connectTimeout: 15000, readTimeout: 30000 });
    fill.style.width = '100%';
    // confere hash, pacote, versão e assinatura no lado nativo ANTES de abrir o instalador
    phase = 'verify'; go.textContent = 'Conferindo…';
    try { await uv.verify({ path: res.path, sha256: u.sha256, version: u.version }); }
    catch (e) {
      try { await fs.deleteFile({ path: file, directory: 'CACHE' }); } catch (x) { /* já não existe */ }
      const code = e && e.code;
      toast(code === 'OLD_ANDROID' ? UPD_OLD_ANDROID : UPD_ERR[code] || 'A atualização baixada não passou na conferência e foi descartada.', 5000);
      go.textContent = 'Atualizar';
      return;
    }
    phase = 'open';
    await op.open({ filePath: res.path, contentType: 'application/vnd.android.package-archive' });
    go.textContent = 'Abrindo o instalador…';
  } catch (e) {
    if (phase === 'download' && file) { try { await fs.deleteFile({ path: file, directory: 'CACHE' }); } catch (x) { /* não chegou a existir */ } }
    toast(phase === 'open' ? 'Não consegui abrir o instalador do Android. Tente de novo.' : 'Não consegui baixar a atualização. Tente de novo mais tarde.', 4000);
    go.textContent = 'Atualizar';
  } finally {
    if (lis && lis.remove) lis.remove();
    updBusy = false;
    go.disabled = false; bar.style.display = 'none';
    setTimeout(() => { go.textContent = 'Atualizar'; }, 4000);
  }
}

/* ---------- início ---------- */
/** Só para desenvolvimento: #sheet=new ou #sheet=cfg abre a janela junto. */
function openSheet() {
  if (hashParams.get('sheet') === 'cfg') { renderRecords(); $('#sheetCfg').classList.add('on'); }
  if (hashParams.get('sheet') === 'new') { buildNewUi(); $('#sheetNew').classList.add('on'); }
}
function init() {
  try { Object.assign(prefs, JSON.parse(lsGet('pac2.prefs') || '{}')); } catch (e) {}
  ['theme', 'deck', 'variant', 'back', 'icons'].forEach(k => { if (hashParams.get(k) && !['bj', ...Mesa.MODES].includes(hashParams.get(k))) prefs[k] = hashParams.get(k); });
  if (hashParams.has('nochip')) prefs.chip = false;
  if (!DECKS[prefs.deck]) prefs.deck = 'indice';
  if (!Object.keys(GameIcons.STYLES).includes(prefs.icons)) prefs.icons = 'carta';
  buildConfigUi();
  applyPrefs(false);
  $('#undo').onclick = undo;
  $('#hintBtn').onclick = () => (MS && MS.net ? toast('Contra gente não tem dica.') : MS ? MS.hint() : TO || TN ? hint21() : SPD ? speedHint() : showHint());
  $('#new').onclick = () => { buildNewUi(); $('#sheetNew').classList.add('on'); };
  $('#cfg').onclick = () => { renderRecords(); $('#sheetCfg').classList.add('on'); };
  $('#closeNew').onclick = () => $('#sheetNew').classList.remove('on');
  $('#closeCfg').onclick = () => $('#sheetCfg').classList.remove('on');
  ['sheetNew', 'sheetCfg', 'sheetDead'].forEach(id => $('#' + id).addEventListener('click', e => { if (e.target.id === id) e.target.classList.remove('on'); }));
  $('#modalNo').onclick = () => $('#modal').classList.remove('on');
  $('#modalYes').onclick = () => { $('#modal').classList.remove('on'); if (modalYes) modalYes(); };
  $('#winNew').onclick = () => {
    if (TN) { if (TN.ctl.again()) { $('#winNew').textContent = `Esperando ${TN.opp}…`; $('#winNew').disabled = true; } return; }
    if (SPD && SPD.net) { if (SPD.ctl.again()) { $('#winNew').textContent = `Esperando ${SPD.opp}…`; $('#winNew').disabled = true; } return; }
    if (SPD) { $('#win').classList.remove('on'); $('#new').click(); } else newGame(S.variant);
  };
  $('#winLeave').onclick = () => { $('#win').classList.remove('on'); if (TN || (SPD && SPD.net) || (MS && MS.net)) leaveNet(); };
  $('#talk').onclick = () => { if (!MS || !MS.net || !AM.L) return; $('#mpTitle').textContent = 'Falar na mesa'; mpShow('talk'); $('#sheetMp').classList.add('on'); };
  $('#friends').onclick = () => { $('#sheetNew').classList.remove('on'); if (inNet()) { toast('Termine a partida atual primeiro.'); return; } if (MPX) closeMp(); mpShow('friends'); $('#sheetMp').classList.add('on'); };
  if (!window.PAC_BOX_URL) $('#friends').hidden = true;
  AM.start();
  $('#mpCancel').onclick = closeMp;
  $('#finish').onclick = runAuto;
  $('#updGo').onclick = installUpdate;
  $('#updCheck').onclick = () => manualUpdate();
  $('#updStatus').textContent = 'Versão instalada: ' + (window.APP_VERSION === 'dev' ? 'desenvolvimento' : window.APP_VERSION);
  $('#updLater').onclick = () => { if (upd) { const st = updState(); st.skip = upd.version; lsSet('pac2.upd', JSON.stringify(st)); } renderUpdate(); $('#sheetCfg').classList.remove('on'); };
  setTimeout(() => checkUpdate(), 4000);
  $('#deadBack').onclick = () => { $('#sheetDead').classList.remove('on'); for (let i = 0; i < 10; i++) undo(); S.since = 0; S.best = progressOf(S.table); };
  $('#deadRestart').onclick = () => { $('#sheetDead').classList.remove('on'); startVariant(S.variant, { seed: S.seed }); };
  $('#deadNew').onclick = () => { $('#sheetDead').classList.remove('on'); buildNewUi(); $('#sheetNew').classList.add('on'); };
  // app no fundo: para os relógios (o tempo não conta e não gasta bateria) e grava a partida
  let mpHiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      save();
      if (SPD) { clearInterval(spTimer); spTimer = null; }
      mpHiddenAt = Date.now();
    } else {
      if (SPD && SPD.started && !SPD.over) spRun();
      // sala ou busca Nearby esquecida em segundo plano por mais de 2 min: fecha (o nome não fica anunciado)
      if (MPX && Date.now() - mpHiddenAt > 120000 && ['hosting', 'discovering'].includes(MPX.phase)) closeMp();
    }
    syncPause();
  });
  // uma página nova não herda sala ou busca Nearby de uma página anterior (recarga do WebView)
  if (window.PacNearby && PacNearby.available()) PacNearby.stop().catch(() => {});
  // menu aberto = jogo pausado (o Speed já checa isso a cada passo; aqui é o relógio das paciências)
  const mo = new MutationObserver(syncPause);
  document.querySelectorAll('.ov').forEach(o => mo.observe(o, { attributes: true, attributeFilter: ['class'] }));
  // botão voltar do Android: fecha o menu aberto; sem menu, minimiza o app (não fecha o jogo)
  const AppP = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.App;
  if (AppP && AppP.addListener) AppP.addListener('backButton', () => {
    if (closeTop()) return;
    // em rede, voltar não minimiza direto: sair do app derruba a partida
    if (inNet()) { confirmBox(leaveText(), leaveNet, 'Sair'); return; }
    if (AppP.minimizeApp) AppP.minimizeApp();
  });
  // link de convite: app já aberto (evento) ou aberto pelo link (só na primeira carga da página)
  if (AppP && AppP.addListener) {
    AppP.addListener('appUrlOpen', e => { mpOpenLink(e && e.url); });
    let seen = false; try { seen = !!sessionStorage.getItem('pac2.launch'); sessionStorage.setItem('pac2.launch', '1'); } catch (e) { /* sem armazenamento */ }
    if (!seen && AppP.getLaunchUrl) AppP.getLaunchUrl().then(r => { if (r && r.url) mpOpenLink(r.url); }).catch(() => {});
  }
  addEventListener('keydown', e => { if (e.key === 'Escape') closeTop(); });
  addEventListener('pagehide', () => save());
  new ResizeObserver(() => { if (S) render({ instant: true }); else if (SPD) spRender(true); else if (TO) render21(true); else if (TN) render21Net(true); else if (MS) MS.render(true); }).observe(board);
  const seed = hashParams.get('seed') ? parseInt(hashParams.get('seed'), 10) : 0;
  const mesa = Mesa.MODES.includes(hashParams.get('variant')) ? hashParams.get('variant') : !seed && !hashParams.has('fresh') && !hashParams.get('variant') && Mesa.MODES.includes(prefs.mesa) ? prefs.mesa : null;
  if (mesa) { startMesa(mesa, true); openSheet(); return; }
  if (hashParams.get('variant') === 'bj' || (!seed && !hashParams.has('fresh') && prefs.bj)) { start21(); openSheet(); return; }
  if (!seed && !hashParams.has('fresh') && prefs.speed) { startSpeed(); return; }
  if (!seed && !hashParams.has('fresh') && restore()) return;
  startVariant(prefs.variant, { seed, noAnim: hashParams.has('noanim') });
  openSheet();
}

window.__pac = { get AM() { return AM; }, startMesaNet, get MS() { return MS; }, startMesa, stopMesa, inNet, layout21, start21Net, net21Event, get TN() { return TN; }, stop21Net, leaveNet, render21Net, get TO() { return TO; }, start21, stop21, deal21, act21, bet21, render21, hint21, toEls: () => toEls, mpOpenLink, get MPX() { return MPX; }, openMp, closeMp, mpShow, startSpeedNet, spNetEvent, get mpState() { return mpState; },
  get S() { return S; }, closeTop, syncPause, get busy() { return busy; }, startSpeed, stopSpeed, spStep, spTry, speedHint, get SPD() { return SPD; }, spEls: () => spEls, manualUpdate, installUpdate, newGame, toast, requestNew, doStock, findDeal, tierOf, TIERS, CUTS, poolOf, GAMES2: GAMES, get prefs() { return prefs; }, recordWin, loadStats, renderRecords, showWin, cmpVer, checkUpdate, renderUpdate, getUpd: () => upd, analyse, exactSearch, stateKey, checkStagnation, showDead, GAMES, VARIANTS, startVariant, applyMove, undo, hintMove, describeHint, showHint, render, rebuildElements,
  insts: () => insts, where: () => where, spots: () => spots, L: () => L, prefs, applyPrefs, pileInsts: () => pileInsts, T, doStock, runAuto, setS: v => { S = v; } };
const hot = window.claude && window.claude.hot;
if (hot && hot.ready) hot.ready(() => init()); else init();
})();

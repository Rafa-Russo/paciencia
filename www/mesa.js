/* Mesas do truco e do poker: telas e o jogo sozinho contra robôs. Regras em truco.js e poker.js, robôs em robos.js.
   Estilo em docs/mesa.md.

   Cada mesa é um objeto { render(instant), hint(), resume(), save(), stop() }. A tela só lê o motor, que não conhece as
   cartas escondidas; quem as guarda é a parte "distribuidor" de cada mesa.
   host (app.js): { board, root, card(n), ratio(), ownBack(), rnd, calm(), toast(t), money(n), menu(), paused(), level(), keep(obj), stat(jogo, ganhou), again(id) } */
(function () {
  'use strict';
  const T = window.Truco, P = window.Poker, R = window.Robos, CW = 108;
  const NAMES = ['Bia', 'Léo', 'Duda', 'Rui', 'Ana', 'Caio', 'Nina', 'Beto'];
  const RK = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], SUIT = ['espadas', 'copas', 'ouros', 'paus'];
  const cardName = c => `${RK[c % 13]} de ${SUIT[c / 13 | 0]}`;
  /* Ritmo da mesa, em ms: [mínimo, sorteio a mais]. É aqui que se deixa o jogo mais rápido ou mais lento. */
  const PACE = {
    card: 110, settle: 900,                                                              // distância entre cartas dadas; pausa depois da última
    play: [1300, 900], answer: [2200, 1000], advice: 2800,                               // truco: jogar, responder a um pedido, opinião do parceiro
    trick: 2000, collect: 550, hand: 3000,                                               // truco: rodada na mesa, recolher, resultado da mão
    fold: [1100, 600], call: [1500, 800], raise: [2000, 1000],                           // poker, por tipo de decisão
    board: 1400, bare: 2100, open: 1300, show: 5000, quiet: 2600,                        // poker: cartas da mesa, idem com tudo apostado, abrir as mãos, resultado
  };
  const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

  /* ---------- palco: tudo é desenhado num tamanho de referência e escalado de uma vez ---------- */
  function makeStage(host) {
    const root = host.root, stage = document.createElement('div'); stage.className = 'stage'; root.replaceChildren(stage);
    const els = {}, cards = new Map(); let calm = true;
    const S = {
      el: stage, W: 390, H: 690, wide: false,
      /** min: [largura, altura] mínimas em pé e deitado. */
      fit(up, side) {
        const w = host.board.clientWidth || 390, h = host.board.clientHeight || 690; S.wide = w > h * 1.2;
        const [mw, mh] = S.wide ? side : up, k = Math.min(w / mw, h / mh, S.wide ? 2.2 : 1.4);
        S.W = w / k; S.H = h / k; S.h = CW * host.ratio(); S.edge = Math.max(12, S.W / 2 - 450);      // tela muito larga: placar e botões não fogem para os cantos
        stage.style.cssText = `width:${S.W}px;height:${S.H}px;transform:scale(${k});--ratio:${host.ratio()}`; stage.classList.toggle('proprio', host.ownBack());
      },
      begin(instant) { calm = instant || host.calm(); S.calm = calm; },
      /** Elemento fixo da mesa, criado na primeira vez. */
      get(id, cls, tag) { let e = els[id]; if (!e) { e = els[id] = document.createElement(tag || 'div'); e.className = cls; stage.append(e); } return e; },
      hide(id) { if (els[id]) els[id].hidden = true; },
      /** Põe pelo centro. */
      at(e, x, y, rot, k) { e.hidden = false; e.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${rot || 0}deg) scale(${k || 1})`; },
      box(e, x, y, w, h) { e.hidden = false; e.style.transform = `translate(${x}px,${y}px)`; e.style.width = w + 'px'; e.style.height = h + 'px'; },
      /** Carta. num null: só o verso, sem saber qual é. o: { x, y, w, rot, z, down, op, delay, from, cls } */
      card(key, num, o) {
        let c = cards.get(key); const sig = num === null ? '?' : num + host.ratio(), down = num === null || !!o.down; let turned = false;
        if (!c || c.sig !== sig) {
          let e; if (num === null) { e = document.createElement('div'); e.className = 'card down'; } else e = host.card(num);
          if (c) { e.style.transform = c.el.style.transform; e.style.zIndex = c.el.style.zIndex; turned = c.down && !down; c.el.replaceWith(e); }
          else { const f = o.from || { x: S.W / 2, y: -90 }; e.style.transform = tf(f.x, f.y, .4, 0); if (calm) e.style.transition = 'none'; stage.append(e); }
          c = { el: e, sig, down }; cards.set(key, c); if (!calm) void e.offsetWidth;
        } else turned = c.down && !down;
        const e = c.el; c.down = down; c.seen = true;
        e.classList.toggle('down', down); e.classList.toggle('mine', !!o.mine); e.classList.toggle('lit', !!o.lit); e.classList.toggle('dim', !!o.dim); e.classList.toggle('hint', !!o.hint);
        e.style.transition = calm ? 'none' : ''; e.style.transitionDelay = !calm && o.delay ? o.delay + 'ms' : '0ms';
        e.style.zIndex = o.z || 1; e.style.opacity = o.op === undefined ? 1 : o.op; e.style.transform = tf(o.x, o.y, o.w / CW, o.rot || 0);
        if (turned && !calm && e.animate) e.animate([{ transform: e.style.transform + ' scale(0,1)' }, { transform: e.style.transform }], { duration: 260, easing: 'ease-out' });
        return e;
      },
      sweep() { cards.forEach((c, k) => { if (!c.seen) { c.el.remove(); cards.delete(k); } c.seen = false; }); },
      clear() { cards.forEach(c => c.el.remove()); cards.clear(); },
      redo() { cards.forEach(c => { c.sig = null; }); },
      cards,
      /** Fim de partida, no centro, com a mesa escurecida. acts: [{ id, t, cls, on }]. Devolve os botões já posicionados. */
      finish(title, sub, acts) {
        const w = 300, v = S.get('veu', 'veu'), f = S.get('fim', 'aviso fim'); f.setAttribute('role', 'status');
        f.replaceChildren(title, Object.assign(document.createElement('small'), { textContent: sub })); f.hidden = false; f.style.width = w + 'px'; f.style.height = 'auto';
        const top = f.offsetHeight, h = top + 8 + acts.length * 64, x = (S.W - w) / 2, y = Math.max(8, (S.H - h) / 2);      // o texto pode ocupar mais de uma linha
        v.classList.toggle('lado', S.wide); S.box(v, 0, 0, S.W, S.H); S.box(f, x, y, w, h);
        if (f.dataset.k !== title) { f.dataset.k = title; S.pop(f); }
        return acts.map((a, i) => ({ ...a, x: x + 22, y: y + top - 2 + i * 64, w: w - 44, h: 54 }));
      },
      /** Fala de alguém: o nome vem no balão, e o rabicho vai até a plaquinha. o: { id, name, t, x, y, to: [x, y], big, cls } */
      speak(o) {
        const b = S.get(o.id, 'balao'), q = S.get(o.id + 'r', 'rabicho'), k = o.name + o.t; if (!b.firstChild) { b.append(document.createElement('small'), document.createElement('b')); b.setAttribute('role', 'status'); }
        b.className = 'balao ' + (o.cls || '') + (o.big ? ' grande' : ''); b.firstChild.textContent = o.name; b.lastChild.textContent = o.t;
        b.hidden = false; const w = b.offsetWidth / 2 + 6, x = Math.max(w, Math.min(S.W - w, o.x)), fx = Math.max(x - w + 34, Math.min(x + w - 34, o.to[0])), dx = o.to[0] - fx, dy = o.to[1] - o.y;      // sai do lado do balão que está mais perto da pessoa
        S.at(b, x, o.y); q.hidden = false; q.style.height = Math.hypot(dx, dy) + 'px'; q.style.transform = `translate(${fx - 13}px,${o.y}px) rotate(${Math.atan2(-dx, dy)}rad)`;
        if (b.dataset.k !== k) { b.dataset.k = k; S.pop(b); }
      },
      hush(id) { S.hide(id); S.hide(id + 'r'); if (els[id]) els[id].dataset.k = ''; },
      unfinish() { S.hide('veu'); S.hide('fim'); if (els.fim) els.fim.dataset.k = ''; },
      /** Botões: refeitos só quando muda o conjunto. list: [{ id, t, sub, cls, on, off, x, y, w, h }] */
      buttons(list) {
        const key = list.map(b => b.id).join(); if (S.bkey !== key) { S.bkey = key; stage.querySelectorAll('.bt').forEach(b => b.remove()); S.b = {}; for (const b of list) { const e = document.createElement('button'); e.dataset.id = b.id; e.append(document.createElement('span'), document.createElement('small')); stage.append(e); S.b[b.id] = e; } }
        for (const b of list) {
          const e = S.b[b.id]; e.className = 'bt ' + (b.cls || ''); e.disabled = !!b.off; e.onclick = b.on; if (b.label) e.setAttribute('aria-label', b.label);
          if (e.firstChild.textContent !== b.t) e.firstChild.textContent = b.t; e.lastChild.textContent = b.sub || ''; e.lastChild.hidden = !b.sub; S.box(e, b.x, b.y, b.w, b.h);
        }
      },
      /** Aparece crescendo no lugar. A escala vai depois da posição: a propriedade scale, sozinha, também multiplicaria a posição. */
      pop(e) { if (calm || !e.animate) return; const t = e.style.transform; e.animate([{ transform: t + ' scale(.7)', opacity: 0 }, { transform: t + ' scale(1.05)', opacity: 1, offset: .7 }, { transform: t }], { duration: 260, easing: 'ease-out' }); },
    };
    const tf = (x, y, k, r) => `translate3d(${(x - CW / 2).toFixed(1)}px,${(y - S.h / 2).toFixed(1)}px,0) rotate(${r}deg) scale(${k.toFixed(3)})`;
    return S;
  }
  /** Um passo por vez, que espera se houver menu aberto ou o app estiver no fundo. */
  function makeClock(host) {
    let t = null, held = null;
    const fire = f => { if (host.paused()) held = f; else f(); };
    return { set(ms, f) { clearTimeout(t); held = null; t = setTimeout(() => { t = null; fire(f); }, ms); }, clear() { clearTimeout(t); t = held = null; }, resume() { if (held && !host.paused()) { const f = held; held = null; f(); } }, get idle() { return !t && !held; } };
  }
  const pickNames = (n, rnd) => ['Você', ...R.pick(NAMES.slice(), n - 1, rnd)];
  const goodNames = (a, n) => Array.isArray(a) && a.length === n && a[0] === 'Você' && a.slice(1).every(x => NAMES.includes(x)) && new Set(a).size === n;
  const isDeck = (d, n, pool) => Array.isArray(d) && d.length === n && d.every(c => pool(c)) && new Set(d).size === n;

  /* ---------- em rede: o jogo vem de net/truco-net.js ou net/poker-net.js, e a mesa só mostra ----------
     `net` é o objeto da mesa. A tela não guarda nada do jogo: olha net.g e net.hand(p), e anima pelos avisos dele. */
  const netNames = net => net.names().map((m, p) => (p === net.me ? 'Você' : net.isBot(p) ? 'Robô ' + m : m));
  const secs = net => Math.ceil(net.timeLeft() / 1000);
  /** Fim da partida em rede: revanche quando todos aceitam. */
  const netActs = (net, host, extra) => [{ id: 'again', t: net.again.has(net.me) || net.sent.has('ag' + net.round) ? `Esperando (${net.again.size} de ${net.here.filter(Boolean).length})` : net.again.size ? `Revanche (${net.again.size} já ${net.again.size > 1 ? 'pediram' : 'pediu'})` : 'Revanche', cls: 'verde', off: net.dead || net.sent.has('ag' + net.round), on: () => net.wantAgain() }, ...(extra || []), { id: 'menu', t: 'Sair da mesa', cls: 'claro', on: host.leave }];

  /* ---------- truco ---------- */
  const bean = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M-8 0C-8 -7 8 -7 8 0C8 6 3 5 0 3.4C-3 5 -8 6 -8 0Z" fill="#8a3d26" stroke="#3d170c" stroke-width=".8"/><path d="M-5 -2.500Q0 -5.500 5 -2.500" stroke="#d58f6f" stroke-width="1.500" fill="none" stroke-linecap="round"/></g>`;
  /** Pontos em feijões, de cinco em cinco. */
  const beans = n => { let s = ''; for (let i = 0; i < n; i++) { const g = i / 5 | 0, k = i % 5; s += bean(10 + g * 53 + [0, 15, 29, 7, 22][k], 9 + [0, -2, 1, 14, 15][k], (i * 71 + 20) % 180); } return `<svg viewBox="0 0 150 36" aria-hidden="true">${s}</svg>`; };
  const coaster = (m, v) => `<svg viewBox="-100 -100 200 200" aria-hidden="true"><circle r="99" fill="#efe0bd"/><circle r="92" fill="none" stroke="#b3262e" stroke-width="4"/><circle r="85" fill="none" stroke="#b3262e" stroke-width="1.5"/><path id="arcA" d="M-66 0A66 66 0 0 1 66 0" fill="none"/><path id="arcB" d="M-80 0A80 80 0 0 0 80 0" fill="none"/><g font-size="23" font-weight="700" fill="#b3262e" letter-spacing="2.500" text-anchor="middle"><text><textPath href="#arcA" startOffset="50%">MANILHA ${m}</textPath></text><text><textPath href="#arcB" startOffset="50%">VALE ${v}</textPath></text></g></svg>`;
  const SAY = { 3: 'Truco!', 6: 'Seis!', 9: 'Nove!', 12: 'Doze!' };

  function truco(host, n, saved, net) {
    const S = makeStage(host), clock = makeClock(host), rnd = host.rnd, id = 'tr' + n, me = net ? net.me : 0, us = T.team(me), opp = (me + 1) % n;
    let g, H, deck, acts, start, names, seenTricks = 0, says = null, down = false, tip = null, opinion = false, fresh = false, dealing = false, dead = false, counted = false, ended = false;
    const span = r => r[0] + rnd() * r[1];
    const rel = p => (p - me + n) % n, spot = p => (n === 2 ? [0, 2][rel(p)] : rel(p));                      // 0 embaixo, 1 direita, 2 em cima, 3 esquerda
    const hold = () => g.tricks.length > seenTricks, team = t => (n === 2 ? names[t] : t === us ? 'Nós' : 'Eles');

    function hand(d) {
      deck = d; acts = []; start = { score: g.score.slice(), dealer: g.dealer, hand: g.hand };
      H = Array.from({ length: n }, (_, p) => d.slice(p * 3, p * 3 + 3)); T.deal(g, d[n * 3]);
      seenTricks = 0; says = null; down = false; tip = null; opinion = false;
    }
    const newHand = () => {
      hand(R.pick(T.DECK.slice(), n * 3 + 1, rnd)); S.clear(); fresh = dealing = true; save(); render(); fresh = false;
      clock.set(n * 3 * PACE.card + PACE.settle, () => { dealing = false; render(); step(); });            // ninguém joga antes de as cartas chegarem
    };
    function play(p, m) {
      const ok = m.do === 'play' ? T.play(g, p, m.slot, m.down ? null : H[p][m.slot]) : m.do === 'raise' ? T.raise(g, p) : m.do === 'accept' ? T.accept(g, p) : m.do === 'run' ? T.run(g, p) : false;
      if (ok) acts.push([p, m.do, m.slot === undefined ? -1 : m.slot, !!m.down]); return ok;
    }
    /** again: revanche, com as mesmas pessoas. */
    function begin(again) { g = T.create(n, again ? (g.dealer + 1) % n : Math.floor(rnd() * n)); if (!again) names = pickNames(n, rnd); counted = ended = false; newHand(); }
    function load(s) {
      if (!s || s.id !== id || !goodNames(s.names, n) || !Array.isArray(s.score) || s.score.length !== 2 || !s.score.every(x => int(x, 0, T.GOAL - 1)) || !int(s.dealer, 0, n - 1) || !int(s.hand, 0, 999) || !isDeck(s.deck, n * 3 + 1, c => T.DECK.includes(c)) || !Array.isArray(s.acts) || s.acts.length > 60) return false;
      g = T.create(n, s.dealer); g.score = s.score.slice(); g.hand = s.hand; names = s.names; hand(s.deck);
      for (const a of s.acts) if (!Array.isArray(a) || !int(a[0], 0, n - 1) || !play(a[0], { do: a[1], slot: a[2], down: a[3] === true })) return false;
      if (g.phase === 'over') return false;
      seenTricks = g.tricks.length; return true;
    }
    const save = () => { if (!dead) host.keep(g.phase === 'over' ? null : { id, names, ...start, deck, acts }); };
    function view(p) { return H[p].map((c, i) => (g.used[p][i] || g.iron ? null : c)); }
    const known = p => (g.phase === 'eleven' && n === 4 ? { [(p + 2) % 4]: H[(p + 2) % 4] } : {});

    function act(p, m) {
      if (net) { if (!net.move(m)) return false; down = false; tip = null; render(); return true; }
      const ask = g.ask && g.ask.value, eleven = g.phase === 'eleven';
      if (!play(p, m)) return false;
      tip = null; down = false; opinion = false;
      if (m.do === 'raise') says = { p, t: SAY[g.ask.value], big: true };
      else if (m.do === 'accept') says = { p, t: eleven ? 'Jogo!' : ask >= 6 ? 'Desce!' : 'Aceito!' };
      else if (m.do === 'run') says = { p, t: 'Corro' };
      else if (says && !says.big) says = null; else if (g.phase !== 'ask') says = null;
      save(); render(); step(); return true;
    }
    function step() {
      if (dead || dealing) return;
      clock.clear();                                                                    // o que estava marcado (a opinião do parceiro, por exemplo) já não vale
      if (g.phase === 'over' && !counted) { counted = true; host.stat('tr', g.winner === us); }      // conta na hora: a pessoa pode sair antes de a tela mostrar o fim
      if (hold()) { clock.set(PACE.trick, () => { seenTricks = g.tricks.length; render(); clock.set(PACE.collect, step); }); return; }
      if (g.phase === 'over') { save(); if (!ended) clock.set(g.result.why === 'run' ? 1700 : 500, () => { ended = true; render(); }); return; }
      if (g.phase === 'done') { clock.set(PACE.hand, () => { T.next(g); newHand(); }); return; }
      const a = T.actors(g);
      if (a.includes(me)) {                                                              // sua vez; na dupla, o parceiro só dá a opinião
        if (n === 4 && a.length > 1 && !opinion) clock.set(PACE.advice, () => { opinion = true; const m = R.truco(g, 2, view(2), { rnd, known: known(2) }); says = { p: 2, t: m.do === 'run' ? 'Corre!' : 'Bora!', keep: true }; render(); });
        return;
      }
      const p = a[Math.floor(rnd() * a.length)];
      clock.set(span(g.phase === 'play' ? PACE.play : PACE.answer), () => {
        let m = R.truco(g, p, view(p), { rnd, known: known(p), sims: host.level() === 'hard' ? 260 : 120 });
        if (host.level() === 'easy' && rnd() < .3) { const c = T.can(g, p), f = [0, 1, 2].filter(i => !g.used[p][i]); m = c.answer ? { do: rnd() < .5 ? 'accept' : 'run' } : { do: 'play', slot: f[Math.floor(rnd() * f.length)] }; }
        act(p, m);
      });
    }
    const mine = () => !dead && !dealing && !hold() && !(net && (net.pending || net.blame || net.sending || net.dealing || net.dead)) && T.can(g, me);

    /** Rede: as mãos que eu posso ver, e nada na tela até as primeiras cartas chegarem. */
    function sync() { g = net.g; H = Array.from({ length: n }, (_, p) => net.hand(p)); }
    function render(instant) {
      if (dead) return;
      if (net) { if (!start) { S.begin(instant); S.fit([390, 690], [780, 330]); const e = S.get('nota', 'nota'); e.textContent = 'Embaralhando'; S.at(e, S.W / 2, S.H / 2); return; } if (net.g.phase !== 'deal') sync(); }
      S.begin(instant); S.fit([390, 690], [780, 330]);
      const { W, H: SH, wide } = S, cx = W / 2, side = Math.min(cx - 42, 200), spare = Math.max(0, SH - 690), low = Math.max(0, SH - 330), mid = low * .4, can = mine() || {}, L = wide
        ? { cy: 132 + mid, hand: SH - 74 - low * .1, hw: 92, step: 78, tw: 54, seat: { 1: [cx + 246, 96 + mid], 2: [cx, 30 + low * .12], 3: [cx - 246, 96 + mid] }, out: { 0: [cx + 82, 132 + mid], 1: [cx + 158, 132 + mid], 2: [cx - 82, 132 + mid], 3: [cx - 158, 132 + mid] } }
        : { cy: 296 + spare * .34, hand: SH - 198, hw: 108, step: 91, tw: 54, seat: { 1: [cx + side, 312 + spare * .34], 2: [cx, 150 + spare * .1], 3: [cx - side, 312 + spare * .34] }, out: { 0: [cx, 386 + spare * .4], 1: [cx + 87, 304 + spare * .34], 2: [cx, 205 + spare * .3], 3: [cx - 87, 304 + spare * .34] } };
      // placar
      [us, 1 - us].forEach((t, i) => {
        const e = S.get('l' + i, 'lousa ' + (i ? 'eles' : 'nos')); if (!e.firstChild) e.innerHTML = '<b></b><i></i><em></em><span></span>';
        e.children[0].textContent = team(t); const sc = g.score[t], show = hold() ? start.score[t] : sc;
        if (e.dataset.n !== String(show)) { const up = e.dataset.n !== undefined; e.dataset.n = show; e.children[2].textContent = show; e.children[3].innerHTML = beans(show); if (up && !S.calm) S.pop(e.children[2]); }
        const w = g.phase === 'deal' ? [] : g.tricks.slice(0, seenTricks); e.children[1].replaceChildren(...w.filter(x => x.winner === t || x.winner === null).map(x => { const u = document.createElement('u'); if (x.winner === null) u.className = 't'; return u; }));
        e.setAttribute('aria-label', `${team(t)}: ${show} pontos`);
        const lw = wide ? 178 : Math.min(178, W / 2 - 14); if (wide) S.box(e, S.edge, SH - 190 + i * 93, lw, 84); else S.box(e, i ? cx + 5 : cx - 5 - lw, 12, lw, 84);
      });
      // bolacha com a vira
      const co = S.get('bolacha', 'bolacha'), key = T.manilha(g.vira) + '/' + g.value; if (co.dataset.k !== key) { co.dataset.k = key; co.innerHTML = coaster(RK[T.manilha(g.vira) - 1], g.value); co.setAttribute('aria-label', `Manilha ${RK[T.manilha(g.vira) - 1]}, a mão vale ${g.value}`); }
      S.at(co, cx, L.cy); S.card('vira', g.vira, { x: cx, y: L.cy, w: 46, rot: 3, z: 3, delay: fresh ? n * 3 * PACE.card : 0 });
      // pessoas
      const acting = dealing || hold() || (net && (net.pending || net.blame)) || g.phase === 'done' || g.phase === 'over' ? [] : T.actors(g);
      for (let p = 0; p < n; p++) {
        if (p === me) continue; const e = S.get('n' + p, 'papel'), [x, y] = L.seat[spot(p)];
        const talks = says && says.p === p && !ended; e.textContent = names[p]; e.className = 'papel ' + (T.team(p) === us ? 'nos' : 'eles') + (talks ? ' fala' : acting.includes(p) ? ' vez' : ''); S.at(e, x + (e.classList.contains('vez') ? [0, -5, 0, 5][spot(p)] : 0), y, [0, 1, -1.5, -1][spot(p)], e.classList.contains('vez') ? 1.14 : 1); e.style.zIndex = 12;
      }
      // cartas
      const table = hold() ? g.tricks[g.tricks.length - 1].plays : g.table, last = hold() ? g.tricks[g.tricks.length - 1] : null, showP = g.phase === 'eleven' && n === 4 && g.eleven === us;
      for (let p = 0; p < n; p++) {
        // em rede, alguém pode já ter jogado na rodada seguinte enquanto esta ainda está na tela: a carta espera na mão
        const used = i => g.used[p][i] && !(last && g.table.some(x => x.p === p && x.slot === i)), s = spot(p), left = [0, 1, 2].filter(i => !used(i)), [sx, sy] = p === me ? [cx, L.hand] : L.seat[s];
        for (let i = 0; i < 3; i++) {
          const delay = fresh ? (((p - g.first + n) % n) + i * n) * PACE.card : 0, k = p + ':' + i, t = table.findIndex(x => x.p === p && x.slot === i);
          if (t >= 0) {
            const x = table[t], [ox, oy] = L.out[s], win = last && last.winner !== null && last.by === p;
            S.card(k, x.card === null ? (p === me ? H[me][i] : null) : x.card, { x: ox, y: oy, w: L.tw, rot: [-3, 8, -4, -8][s], z: 5 + t, down: x.card === null, lit: win, dim: last && !win });
          } else if (used(i)) {                                                     // rodada recolhida: vai para quem ganhou
            const tr = g.tricks.find(q => q.plays.some(x => x.p === p && x.slot === i)), x = tr.plays.find(q => q.p === p), [bx, by] = tr.winner === null ? [cx, L.cy] : tr.by === me ? [cx, SH + 40] : L.seat[spot(tr.by)];
            S.card(k, x.card, { x: bx, y: by, w: 34, z: 2, op: 0 });
          } else {
            const q = left.indexOf(i) - (left.length - 1) / 2;
            if (p === me) {
              const c = H[me][i], known = !g.iron && c !== null, e = S.card(k, known ? c : null, { x: cx + q * L.step, y: L.hand + Math.abs(q) * 9, w: L.hw, rot: q * 8, z: 30 + i, delay, mine: true, lit: known && !fresh && T.power(c, g.vira) >= 10, dim: !dealing && !acting.includes(me), hint: tip && tip.slot === i });
              e.onclick = () => { if (!clockBusy() && T.can(g, me).play) act(me, { do: 'play', slot: i, down }); };
              e.setAttribute('role', 'button'); e.setAttribute('aria-label', known ? cardName(c) : `Carta ${i + 1}, fechada`);
            } else if (showP && s === 2) S.card(k, H[p][i], { x: sx + q * 46, y: sy + (wide ? 44 : 46), w: 50, rot: q * 5, z: 14 + i, delay });
            else if (s === 2) S.card(k, null, { x: sx + q * 22, y: sy - (wide ? 4 : 24), w: 38, rot: q * 9, z: 4 + i, delay });
            else S.card(k, null, { x: sx + (s === 1 ? 17 + Math.abs(q) * 3 : -17 - Math.abs(q) * 3), y: sy - 50 + q * 22, w: 38, rot: 90 + (s === 1 ? -1 : 1) * q * 9, z: 4 + i, delay });
          }
        }
      }
      S.sweep();
      // falas
      if (says && !ended && !(says.p === me && !says.big && !['done', 'over'].includes(g.phase))) {
        const s = spot(says.p), [px, py] = says.p === me ? [cx, L.hand - 40] : L.seat[s], o = { id: 'balao', name: names[says.p], t: says.t, big: says.big, cls: T.team(says.p) === us ? 'nos' : 'eles' };
        if (s === 0) Object.assign(o, { x: wide ? cx + 196 : cx, y: L.hand - (wide ? 62 : 106), to: wide ? [cx + 96, L.hand - 26] : [px, py] });
        else if (s === 2) Object.assign(o, wide || showP ? { x: cx + (says.big ? 160 : 136), y: py + (showP ? 40 : 6), to: [cx + 34, py + 2] } : { x: cx + 118, y: py + 26, to: [cx + 30, py + 2] });
        else { const d = s === 1 ? 1 : -1; Object.assign(o, { x: px + (wide ? 0 : d * 40), y: wide ? Math.max(50, py - 78) : L.cy - 104, to: [px, py - 8] }); }
        S.speak(o);
      } else S.hush('balao');
      // resultado
      const av = S.get('aviso', 'aviso'); av.setAttribute('role', 'status');
      if (!hold() && g.phase === 'done') {
        const r = g.result, pt = x => `${x} ponto${x > 1 ? 's' : ''}`, won = r.team === us;
        const head = r.why === 'void' ? 'Mão cancelada' : r.team === null ? 'Tudo empatado' : won ? (n === 2 ? 'Você levou a mão' : 'A mão é nossa') : (n === 2 ? `${names[opp]} levou a mão` : 'A mão é deles');
        const sub = (r.why === 'run' && says && says.t === 'Corro' ? `${says.p === me ? 'Você' : names[says.p]} correu · ` : '') + (r.team === null ? 'Ninguém marca' : '+' + pt(r.points));
        av.replaceChildren(head, Object.assign(document.createElement('small'), { textContent: sub })); S.at(av, cx, L.cy); if (av.dataset.k !== head) { av.dataset.k = head; S.pop(av); }
      } else { av.hidden = true; av.dataset.k = ''; }
      // recado curto acima dos botões
      const note = S.get('nota', 'nota'), text = tip ? tip.text : g.phase === 'eleven' && can.answer ? 'Mão de onze: vale 3 e ninguém pede truco' : g.iron && g.phase === 'play' ? 'Mão de ferro: ninguém vê as próprias cartas' : down ? 'Escolha a carta que vai coberta' : '', turn = turnText(acting);
      note.textContent = text || turn; note.classList.toggle('vez', !text && acting.includes(me)); if (text || turn) S.at(note, cx, wide ? L.hand - 82 : SH - 90); else note.hidden = true;
      // botões
      const off = clockBusy(), h = 60, col = (i, k) => (wide ? { x: W - S.edge - 150, y: SH - 12 - (k - i) * 68, w: 150, h } : { x: cx - 177 + i * (354 + 9) / k, y: SH - 74, w: (354 + 9) / k - 9, h }), list = [];
      if (g.phase === 'over') {
        const win = g.winner === us, a = g.score[g.winner], b = g.score[1 - g.winner];
        if (ended) list.push(...S.finish(win ? (n === 2 ? 'Você ganhou!' : 'Vocês ganharam!') : n === 2 ? `${names[opp]} ganhou` : 'Eles ganharam', `${a} a ${b}` + (net ? host.check() : ''), net ? netActs(net, host) : [{ id: 'again', t: 'Revanche', cls: 'verde', on: () => begin(true) }, { id: 'menu', t: 'Novo jogo', cls: 'claro', on: host.menu }]));
      } else if (can.answer) {
        const el = g.phase === 'eleven', v = el ? 3 : g.ask.value, k = can.raise ? 3 : 2;
        list.push({ id: 'run', t: 'Correr', sub: `perde ${el ? 1 : g.value}`, cls: 'claro' + hintCls('run'), on: () => act(me, { do: 'run' }), ...col(0, k) }, { id: 'accept', t: el ? 'Jogar' : 'Aceitar', sub: `vale ${v}`, cls: 'verde' + hintCls('accept'), on: () => act(me, { do: 'accept' }), ...col(1, k) });
        if (can.raise) list.push({ id: 'raise', t: `Pedir ${can.raise}`, cls: hintCls('raise'), on: () => act(me, { do: 'raise' }), ...col(2, k) });
      } else {
        const v = T.NEXT[g.value] || 12, two = g.tricks.length > 0 && !g.iron, mute = g.iron || g.eleven !== null, k = two && !mute ? 2 : 1, a = col(0, k); if (k === 1 && !wide) { a.x = cx - 100; a.w = 200; }
        if (!mute) list.push({ id: 'truco', t: v === 3 ? 'Truco' : `Pedir ${v}`, cls: hintCls('raise'), off: off || !can.raise, on: () => act(me, { do: 'raise' }), ...a });
        if (two) list.push({ id: 'down', t: 'Coberta', cls: down ? 'on' : 'claro', off: off || !can.down, on: () => { down = !down; tip = null; render(); }, ...(mute ? a : col(1, 2)) });
      }
      if (!ended) S.unfinish();
      S.buttons(list);
    }
    /** De quem é a vez, por escrito. */
    function turnText(a) {
      if (dealing) return 'Dando as cartas';
      if (net) { if (net.blame) return 'Conferindo o baralho'; if (net.slow() >= 0) return `Esperando ${names[net.slow()]}`; if (net.g.phase === 'deal') return net.dealing ? '' : 'Embaralhando'; const s = a.length && secs(net), t = turnWho(a); return t && s <= (a.includes(me) ? 20 : 10) ? `${t} · ${s}` : t; }
      return turnWho(a);
    }
    function turnWho(a) {
      if (!a.length) return '';
      const who = g.phase === 'ask' ? `${names[g.ask.by]} pediu ${SAY[g.ask.value].replace('!', '').toLowerCase()}` : '';
      if (a.includes(me)) return who ? `${who}: ${n === 4 ? 'vocês respondem' : 'você responde'}` : 'Sua vez';
      return a.length > 1 ? (who ? `${who}: eles decidem` : 'Eles estão decidindo') : g.phase === 'play' ? `Vez de ${names[a[0]]}` : `${names[a[0]]} está decidindo`;
    }
    const hintCls = w => (tip && tip.do === w ? ' hint' : '');
    const clockBusy = () => dealing || hold() || ['done', 'over'].includes(g.phase);
    function hint() {
      const c = mine(); if (!c || (!c.play && !c.answer)) { host.toast(g.phase === 'over' ? 'A partida acabou.' : 'Espere a sua vez.'); return; }
      const m = R.truco(g, me, view(me), { rnd, known: known(me), sims: 400 });
      const p = m.do === 'play' ? (g.iron ? 'Qualquer carta: ninguém sabe a sua' : `Jogue ${cardName(H[me][m.slot])}`) : m.do === 'raise' ? `Dá para pedir ${SAY[c.raise].replace('!', '').toLowerCase()}` : m.do === 'accept' ? 'Vale a pena aceitar' : 'Melhor correr';
      tip = { ...m, text: p }; down = false; render();
    }
    /** Avisos da mesa em rede. As pausas daqui são só da tela: o jogo dos outros não espera. */
    function onNet(e) {
      if (dead) return; names = netNames(net);
      if (e.type === 'match') { counted = ended = false; S.unfinish(); }
      else if (e.type === 'hand') { score = net.g.score.slice(); }
      else if (e.type === 'dealt') {
        clock.clear(); start = { score }; seenTricks = 0; says = null; down = false; tip = null; S.clear(); fresh = dealing = true; render(); fresh = false;
        clock.set(n * 3 * PACE.card + PACE.settle, () => { dealing = false; render(); }); return;
      } else if (e.type === 'played') {
        const { p, k } = e, a = net.g.ask; tip = null;
        says = k === 'raise' ? { p, t: SAY[a.value], big: true } : k === 'accept' ? { p, t: e.eleven ? 'Jogo!' : e.was >= 6 ? 'Desce!' : 'Aceito!' } : k === 'run' ? { p, t: 'Corro' } : null;
        if (net.g.tricks.length > seenTricks) { const m = net.g.tricks.length; clock.set(PACE.trick, () => { seenTricks = m; render(); finish(); }); } else finish();
      } else if (e.type === 'gone') { net.g.phase !== 'deal' && finish(); }
      render();
    }
    let score = [0, 0]; const finish = () => { if (net.g.phase === 'over' && !ended && net.g.tricks.length <= seenTricks) clock.set(net.g.result.why === 'cards' ? 500 : 1700, () => { ended = true; render(); }); };
    if (net) { g = net.g; names = netNames(net); start = null; render(true); return { id, net, render, hint, save() {}, onNet, tick() { if (!dead && start) render(); }, talk(p, t) { says = { p, t }; render(); clearTimeout(S.talk); S.talk = setTimeout(() => { if (!dead && says && says.p === p && says.t === t) { says = null; render(); } }, 2200); }, resume() {}, rebuild() { S.redo(); render(true); }, stop() { dead = true; clock.clear(); host.root.replaceChildren(); }, get g() { return net.g; }, get H() { return H; }, act, S, clock, get busy() { return dealing || hold(); } }; }
    if (!load(saved)) begin(); else { render(true); step(); }
    return { id, render, hint, save, resume: () => clock.resume(), rebuild() { S.redo(); render(true); }, stop() { save(); dead = true; clock.clear(); host.root.replaceChildren(); }, get g() { return g; }, get H() { return H; }, act, S, clock, get busy() { return dealing || hold(); } };
  }

  /* ---------- poker ---------- */
  function poker(host, n, saved, net) {
    const S = makeStage(host), clock = makeClock(host), rnd = host.rnd, id = 'pk' + n, me = net ? net.me : 0, money = host.money, ALL = Array.from({ length: 52 }, (_, i) => i);
    let g, H, deck, acts, start, names, tip = null, raiseTo = 0, pickSize = 0, fresh = false, dealing = false, dead = false, counted = false, ended = false, watching = false;
    const span = r => r[0] + rnd() * r[1];
    function hand(d) {
      deck = d; acts = []; start = { stacks: g.stacks.slice(), button: g.button, hand: g.hand, out: g.out.slice() };
      H = Array.from({ length: n }, (_, p) => d.slice(5 + p * 2, 7 + p * 2)); P.deal(g); tip = null; raiseTo = 0;
    }
    const newHand = () => {
      hand(R.pick(ALL.slice(), 5 + n * 2, rnd)); S.clear(); fresh = dealing = true; save(); render(); fresh = false;
      clock.set((g.dealt.filter(Boolean).length * 2 * PACE.card + PACE.settle) * quick(), () => { dealing = false; render(); step(); });
    };
    function begin(again) { g = P.create(n, { button: Math.floor(rnd() * n) }); if (!again) names = pickNames(n, rnd); counted = ended = watching = false; newHand(); }
    const boardNext = () => P.board(g, deck.slice(g.table.length, g.table.length + g.need));
    const open = () => P.show(g, Object.fromEntries(g.showers.map(p => [p, H[p]])));
    function load(s) {
      if (!s || s.id !== id || !goodNames(s.names, n) || !Array.isArray(s.stacks) || s.stacks.length !== n || !s.stacks.every(x => int(x, 0, n * P.START)) || s.stacks.reduce((a, b) => a + b, 0) !== n * P.START || s.stacks.filter(x => x > 0).length < 2) return false;
      if (!int(s.button, 0, n - 1) || !int(s.hand, 0, 9999) || !Array.isArray(s.out) || s.out.length !== s.stacks.filter(x => !x).length || new Set(s.out).size !== s.out.length || !s.out.every(p => int(p, 0, n - 1) && !s.stacks[p]) || !isDeck(s.deck, 5 + n * 2, c => int(c, 0, 51)) || !Array.isArray(s.acts) || s.acts.length > 400) return false;
      g = P.create(n, { button: s.button }); g.stacks = s.stacks.slice(); g.hand = s.hand; g.out = s.out.slice(); names = s.names; hand(s.deck);
      for (const a of s.acts) { while (g.phase === 'board') boardNext(); if (!Array.isArray(a) || !P.act(g, a[0], { do: a[1], to: a[2] })) return false; acts.push(a); }
      watching = !g.dealt[me]; counted = watching || s.counted === true;                 // a derrota já anotada não conta de novo
      return g.phase !== 'over';
    }
    const save = () => { if (!dead) host.keep(g.phase === 'over' ? null : { id, names, ...start, deck, acts, counted }); };
    function act(p, m) { if (net) { if (!net.move(m)) return false; tip = null; raiseTo = 0; render(); return true; } if (!P.act(g, p, m)) return false; acts.push([p, m.do, m.to]); tip = null; raiseTo = 0; save(); render(); step(); return true; }
    const outMe = () => !g.dealt[me] || (g.stacks[me] === 0 && ['done', 'over'].includes(g.phase));
    const quick = () => (outMe() ? .35 : 1);
    /** Sem mais apostas possíveis (alguém apostou tudo): as mãos já ficam abertas. */
    const bare = () => g.phase === 'show' || (g.result && g.result.why === 'show') || (g.phase === 'board' && g.dealt.filter((_, p) => P.active(g, p)).length <= 1 && g.dealt.filter((_, p) => P.live(g, p)).length > 1);
    function step() {
      if (dead || dealing) return;
      clock.clear();                                                                    // o que estava marcado (a opinião do parceiro, por exemplo) já não vale
      if ((g.phase === 'done' || g.phase === 'over') && outMe() && !counted) { counted = true; host.stat('pk', false); save(); }
      if (g.phase === 'over') { if (!counted) { counted = true; host.stat('pk', g.winner === me); } save(); if (!ended) clock.set(g.result.why === 'show' ? 3600 : 1500, () => { ended = true; render(); }); return; }
      if (g.phase === 'done' && outMe() && !watching && !ended) { clock.set(g.result.why === 'show' ? 3600 : 1500, () => { ended = true; render(); }); return; }      // fora do torneio: espera a pessoa escolher
      if (ended) return;
      if (g.phase === 'done') { clock.set((g.result.why === 'show' ? PACE.show : PACE.quiet) * quick(), () => { P.next(g); newHand(); }); return; }
      if (g.phase === 'board') { clock.set((bare() ? PACE.bare : PACE.board) * quick(), () => { boardNext(); g.dealt.forEach(() => {}); render(); step(); }); return; }
      if (g.phase === 'show') { clock.set(PACE.open * quick(), () => { open(); render(); step(); }); return; }
      if (g.turn === me) return;
      const p = g.turn;
      clock.set(500 * quick(), () => {
        let m = R.poker(g, p, H[p], { rnd, sims: host.level() === 'hard' ? 320 : 140 });
        if (host.level() === 'easy' && rnd() < .35) { const c = P.can(g, p); m = c.check ? { do: 'check' } : { do: 'call' }; }
        clock.set((span(PACE[m.do] || PACE.fold) - 500) * quick(), () => act(p, m));      // desistir é rápido; aumentar, a pessoa pensa mais
      });
    }
    const POS = { D: 'Dealer', SB: 'Small blind', BB: 'Big blind' };
    const chip = v => Art21.chip([500, 100, 50, 10].find(x => v >= x) || 10, true);
    const ORD = ['', 'Você ganhou o torneio!', 'Você ficou em 2º lugar', 'Você ficou em 3º lugar', 'Você ficou em 4º lugar', 'Você ficou em 5º lugar', 'Você ficou em 6º lugar'];
    const place = () => (g.winner === me ? 1 : g.out.includes(me) ? n - g.out.indexOf(me) : 0);
    function seats(W, wide, low) {
      const k = n - 1, cx = W / 2;
      if (wide) { const st = Math.min(118, (W - 40) / k); return Array.from({ length: k }, (_, i) => [cx + (i - (k - 1) / 2) * st, 62 + low * .2]); }
      const st = k === 1 ? 0 : k === 2 ? 150 : k === 3 ? 130 : k === 4 ? 98 : 76.5; return Array.from({ length: k }, (_, i) => [cx + (i - (k - 1) / 2) * st, k > 3 && i % 2 ? 78 : k > 3 ? 136 : 100]);
    }
    function render(instant) {
      if (dead) return;
      if (net) { if (!start) { S.begin(instant); S.fit([390, 690], [780, 330]); const e = S.get('nota', 'nota'); e.textContent = 'Embaralhando'; S.at(e, S.W / 2, S.H / 2); return; } if (net.g.phase === 'deal') return; g = net.g; H = Array.from({ length: n }, (_, p) => net.hand(p)); }
      S.begin(instant); S.fit([390, 690], [780, 330]);
      const { W, H: SH, wide } = S, cx = W / 2, spare = Math.max(0, SH - 690), low = Math.max(0, SH - 330), mid = low * .32, over = g.phase === 'done' || g.phase === 'over', c = dealing || (net && (net.blame || net.sending || H[me][0] === null)) ? {} : P.can(g, me), my = !!c.fold;
      const L = wide ? { pano: [cx - 205, 100 + mid, 410, 122], pot: [cx - 262, 160 + mid], by: 160 + mid, bw: 62, hand: SH - 58 - low * .08, hw: 78, me: [cx - 150, SH - 48 - low * .08], nome: [cx + 150, SH - 48 - low * .08] }
        : { pano: [cx - 174, 192 + spare * .25, 348, 196 + spare * .1], pot: [cx, 226 + spare * .25], by: 306 + spare * .3, bw: 58, hand: SH - 208, hw: 98, me: [cx - 145, SH - 214], nome: [cx + 145, SH - 214] };
      S.box(S.get('pano', 'pano'), ...L.pano);
      // pote e apostas
      const pot = S.get('pote', 'fichas pote'), total = over ? g.result.won.reduce((a, b) => a + b, 0) : P.pot(g); if (pot.dataset.k !== String(total)) { pot.dataset.k = total; pot.innerHTML = chip(total) + '<b></b>'; pot.lastChild.textContent = money(total); pot.setAttribute('aria-label', `Pote ${total}`); } S.at(pot, ...L.pot);
      const bl = S.get('cegas', 'nota'); bl.textContent = `Blinds ${money(g.sb)}/${money(g.bb)}`; bl.style.color = 'rgba(239,227,192,.8)'; if (wide) S.at(bl, cx + 262, L.by); else S.at(bl, cx, L.pano[1] + L.pano[3] - 23);
      for (let i = 0; i < 5; i++) {
        const x = cx + (i - 2) * (L.bw + 5), v = S.get('v' + i, 'vaga'), h = L.bw * host.ratio(); if (g.table[i] === undefined) S.box(v, x - L.bw / 2, L.by - h / 2, L.bw, h); else v.hidden = true;
        if (g.table[i] !== undefined) S.card('b' + i, g.table[i], { x, y: L.by, w: L.bw, z: 6, delay: g.table.length === 3 ? i * 90 : 0, from: { x: cx, y: 60 } });
      }
      // pessoas
      const seat = seats(W, wide, low), show = bare(), won = over ? g.result.won : null;
      for (let p = 0; p < n; p++) {
        const mineP = p === me, [x, y] = mineP ? L.me : seat[(p - me + n) % n - 1], e = S.get('n' + p, 'papel'); if (!e.firstChild) e.innerHTML = '<span></span><small></small>';
        const gone = !g.dealt[p] || (over && !g.stacks[p]); e.children[0].textContent = names[p]; e.children[1].textContent = gone ? 'fora' : money(g.stacks[p]);
        e.className = 'papel' + (g.phase === 'bet' && !dealing && g.turn === p || (won && won[p] > 0) ? ' vez' : '') + (gone || g.folded[p] ? ' fora' : ''); { const on = e.classList.contains('vez'), edge = on ? Math.max(0, 47 - x) - Math.max(0, x + 47 - W) : 0; S.at(e, x + edge, y, 0, on ? 1.12 : 1); e.style.zIndex = on ? 13 : 12; }
        // aposta da rodada, ou o que a pessoa fez
        const f = S.get('f' + p, 'fichas'), l = g.last[p], txt = won ? (won[p] > 0 && g.result.why !== 'left' ? '+' + money(won[p]) : '') : gone ? '' : g.folded[p] ? 'desistiu' : g.bet[p] ? (g.stacks[p] ? money(g.bet[p]) : `tudo ${money(g.bet[p])}`) : l === 'allin' || !g.stacks[p] ? 'tudo' : l === 'check' ? 'passou' : '';
        // fichas de posição: a dois, quem dá as cartas também paga a menor
        const mk = won && won[p] > 0 ? [] : [g.button === p && 'D', g.sbAt === p && 'SB', g.bbAt === p && 'BB'].filter(Boolean), say = mk.length && g.folded[p] ? '' : txt;
        const key = mk.join() + '|' + say + (g.bet[p] > 0); if (f.dataset.k !== key) { f.dataset.k = key; f.innerHTML = mk.map(x => `<i class="pos ${x}" role="img" aria-label="${POS[x]}">${x}</i>`).join('') + (!mk.length && (g.bet[p] || (won && won[p])) ? chip(g.bet[p] || won[p]) : '') + '<b></b>'; f.lastChild.textContent = say; }
        f.classList.toggle('justo', mk.length > 0 && say.length > 4);                          // ficha e texto juntos, entre duas plaquinhas
        if (say || mk.length) S.at(f, x, mineP ? y - 41 : y + 37); else f.hidden = true;
        if (!g.dealt[p]) continue;
        const face = !g.folded[p] && show && H[p][0] !== null, delay = fresh ? (((p - g.button - 1 + n) % n)) * PACE.card : 0;
        for (let i = 0; i < 2; i++) {
          const q = i - .5;
          if (mineP) { const el = S.card(p + ':' + i, H[p][i], { x: cx + q * (wide ? 74 : 90), y: L.hand + 3, w: L.hw, rot: q * 12, z: 30 + i, delay: delay + (fresh ? i * n * PACE.card : 0), dim: g.folded[p], lit: won && won[p] > 0 && g.result.why === 'show' }); el.setAttribute('role', 'img'); el.setAttribute('aria-label', H[p][i] === null ? 'Carta fechada' : cardName(H[p][i])); }
          else if (g.folded[p]) S.card(p + ':' + i, null, { x: cx, y: L.pano[1], w: 28, z: 2, op: 0 });
          else S.card(p + ':' + i, face ? H[p][i] : null, { x: x + q * (face ? 34 : 19), y: y - (face ? (wide ? 40 : 47) : 31), w: face ? 36 : 31, rot: q * (face ? 8 : 15), z: (face ? 14 : 4) + i, delay: delay + (fresh ? i * n * PACE.card : 0), lit: face && won && won[p] > 0 });
        }
      }
      S.sweep();
      // nome da mão
      const nm = S.get('nome', 'aviso'), mineLive = g.dealt[me] && !g.folded[me], nome = !mineLive || H[me][0] === null ? '' : g.table.length >= 3 ? P.handName(g.table.concat(H[me])) : H[me][0] % 13 === H[me][1] % 13 ? 'Par' : '';
      nm.textContent = nome; if (nome) { S.at(nm, ...L.nome); nm.style.cssText += ';font-size:20px;line-height:22px;padding:5px 7px;width:' + (wide ? 'auto' : '84px') + ';z-index:12;box-sizing:border-box'; } else nm.hidden = true;
      // resultado
      const av = S.get('aviso', 'aviso'); av.setAttribute('role', 'status');
      if (over && !ended) {
        const w = g.result.won.map((x, p) => [x, p]).filter(x => x[0] > 0).map(x => x[1]);
        const best = g.result.why === 'show' && g.result.pots.length ? g.result.pots[0].who[0] : -1, who = w.length > 1 && g.result.pots.length < 2 ? w.map(p => names[p]).join(' e ') + ' dividem' : best >= 0 ? `${names[best]} ${'ganhou'}` : `${names[w[0]]} ganhou`;
        const off = ['left', 'void'].includes(g.result.why), head = off ? 'Mão cancelada' : who, sub = off ? 'As apostas voltaram' : best >= 0 ? P.handName(g.table.concat(H[best])) : 'Os outros desistiram';
        av.replaceChildren(head, Object.assign(document.createElement('small'), { textContent: sub })); S.at(av, cx, wide ? L.by : g.table.length ? L.pano[1] + L.pano[3] - 4 : L.by); if (av.dataset.k !== head + g.hand) { av.dataset.k = head + g.hand; S.pop(av); }
      } else { av.hidden = true; av.dataset.k = ''; }
      const note = S.get('nota', 'nota'), text = ended ? '' : tip ? tip.text : !g.dealt[me] && place() ? `${ORD[place()]}. ${net ? 'A mesa segue' : 'Os robôs seguem'} jogando` : dealing ? 'Dando as cartas' : net && net.blame ? 'Conferindo o baralho' : net && net.slow() >= 0 ? `Esperando ${names[net.slow()]}` : g.phase === 'bet' ? (g.turn === me ? 'Sua vez' : `Vez de ${names[g.turn]}`) + (net && secs(net) <= (g.turn === me ? 20 : 10) ? ' · ' + secs(net) : '') : ''; note.textContent = text; note.classList.toggle('vez', my && !tip); if (text) S.at(note, cx, !g.dealt[me] ? L.hand + 48 : wide ? L.hand - 72 : L.hand - 86); else note.hidden = true;
      controls(L, c, my);
    }
    const sizes = c => { const p = P.pot(g) + c.call, r = v => Math.max(c.min, Math.min(c.max, Math.round(v / g.sb) * g.sb)); return [c.min, r(g.high + p / 2), r(g.high + p), c.max]; };
    function controls(L, c, my) {
      const { W, H: SH, wide } = S, cx = W / 2, list = [];
      if (ended) {
        const pl = place(), watch = { id: 'watch', t: 'Assistir até o fim', cls: 'claro', on: () => { ended = false; watching = true; render(); if (!net) step(); } }, acts = net ? (g.phase === 'over' ? netActs(net, host) : [watch, { id: 'menu', t: 'Sair da mesa', cls: 'claro', on: host.leave }]) : [{ id: 'again', t: 'Revanche', cls: 'verde', on: () => begin(true) }, { id: 'menu', t: 'Novo jogo', cls: 'claro', on: host.menu }];
        if (!net && g.phase !== 'over') acts.push(watch);
        S.buttons(S.finish(pl === 1 ? 'Você ganhou!' : `Você ficou em ${pl}º`, (net && g.phase === 'over' ? host.check(true) : '') || (pl === 1 ? 'Levou todas as fichas' : g.phase === 'over' ? `${names[g.winner]} ganhou o torneio` : 'O torneio continua sem você'), acts)); S.hide('valor'); return;
      }
      S.unfinish();
      if (g.phase === 'over' || (outMe() && g.phase !== 'bet') || !g.dealt[me]) { if (watching && !net && g.phase !== 'over') list.push({ id: 'again', t: 'Revanche', cls: 'verde', on: () => begin(true), ...(wide ? { x: W - S.edge - 160, y: SH - 74, w: 160, h: 60 } : { x: cx - 105, y: SH - 74, w: 210, h: 60 }) }); S.buttons(list); S.hide('valor'); return; }
      const sz = my && c.max ? sizes(c) : [0, 0, 0, 0]; if (my && c.max && (raiseTo < c.min || raiseTo > c.max)) { raiseTo = sz[0]; pickSize = 0; }
      const can = my && !!c.max, first = g.phase === 'bet' && !g.high, y1 = wide ? 0 : SH - 124, hs = hint => (tip && tip.do === hint ? ' hint' : '');
      const seg = (i, t) => ({ id: 's' + i, t, cls: 'fino' + (can && pickSize === i ? ' on' : ''), off: !can, on: () => { raiseTo = sz[i]; pickSize = i; render(); }, ...(wide ? { x: S.edge + (i % 2) * 74, y: SH - 148 + (i >> 1) * 44, w: 70, h: 40 } : { x: cx - 181 + i * 53, y: y1, w: 50, h: 38 }) });
      const move = d => () => { raiseTo = Math.max(c.min, Math.min(c.max, raiseTo + d * g.bb)); pickSize = -1; render(); };
      list.push(seg(0, 'mín'), seg(1, '½'), seg(2, 'pote'), seg(3, 'tudo'));
      const px = wide ? S.edge : cx + 37, py = wide ? SH - 58 : y1;
      list.push({ id: 'less', t: '−', label: 'Diminuir a aposta', cls: 'fino', off: !can || raiseTo <= c.min, on: move(-1), x: px, y: py, w: 40, h: wide ? 44 : 38 }, { id: 'more', t: '+', label: 'Aumentar a aposta', cls: 'fino', off: !can || raiseTo >= c.max, on: move(1), x: px + 104, y: py, w: 40, h: wide ? 44 : 38 });
      const v = S.get('valor', 'valor'); v.textContent = can ? money(raiseTo) : ''; S.box(v, px + 40, py + (wide ? 4 : 1), 64, 36);
      const bx = (i, w, x) => (wide ? { x: W - S.edge - 150, y: SH - 12 - (3 - i) * 66, w: 150, h: 58 } : { x: cx + x, y: SH - 74, w, h: 60 });
      list.push({ id: 'fold', t: 'Desistir', cls: 'claro' + hs('fold'), off: !my, on: () => act(me, { do: 'fold' }), ...bx(0, 112, -181) },
        { id: 'call', t: my && c.call ? (c.call === g.stacks[me] ? 'Pagar tudo' : 'Pagar') : 'Passar', sub: my && c.call ? money(c.call) : '', cls: 'verde' + hs('call') + hs('check'), off: !my, on: () => act(me, { do: c.check ? 'check' : 'call' }), ...bx(1, 112, -61) },
        { id: 'raise', t: can && raiseTo === c.max ? 'Apostar tudo' : first ? 'Apostar' : 'Aumentar', sub: can ? money(raiseTo) : '', cls: hs('raise'), off: !can, on: () => act(me, { do: 'raise', to: raiseTo }), ...bx(2, 122, 59) });
      S.buttons(list);
    }
    function hint() {
      if (dealing || !P.can(g, me).fold) { host.toast(g.phase === 'over' ? 'O torneio acabou.' : 'Espere a sua vez.'); return; }
      const m = R.poker(g, me, H[me], { rnd, sims: 500 }), eq = Math.round(R.equity(g, me, H[me], 500, rnd) * 100);
      tip = { ...m, text: `${{ fold: 'Melhor desistir', check: 'Passe', call: 'Vale pagar', raise: m.to === P.can(g, me).max ? 'Dá para apostar tudo' : `Aposte ${money(m.to || 0)}` }[m.do]}: ganha umas ${eq} em cada 100` };
      if (m.do === 'raise') { raiseTo = m.to; pickSize = -1; } render();
    }
    function onNet(e) {
      if (dead) return; names = netNames(net);
      if (e.type === 'match') { counted = ended = watching = false; S.unfinish(); }
      else if (e.type === 'dealt') {
        if (ended) { ended = false; watching = true; } clock.clear(); start = true; tip = null; raiseTo = 0; S.clear(); fresh = dealing = true; render(); fresh = false;
        clock.set(net.g.dealt.filter(Boolean).length * 2 * PACE.card + PACE.settle, () => { dealing = false; render(); }); return;
      } else if (e.type === 'played' && e.p === me) { tip = null; raiseTo = 0; }
      if (!ended && start && (net.g.phase === 'over' || (net.g.phase === 'done' && outMe() && !watching)) && !ending) { ending = true; clock.set(net.g.result.why === 'show' ? 3600 : 1500, () => { ending = false; if (net.g.phase === 'over' || !watching) ended = true; render(); }); }
      if (e.type === 'match') ending = false; render();
    }
    let ending = false;
    if (net) { g = net.g; H = Array.from({ length: n }, () => [null, null]); names = netNames(net); start = null; render(true); return { id, net, render, hint, save() {}, onNet, tick() { if (!dead && start && !ended) render(); }, talk(p, t) { const mineP = p === me, [x, y] = mineP ? (S.wide ? [S.W / 2 - 150, S.H - 48] : [S.W / 2 - 145, S.H - 214]) : seats(S.W, S.wide, Math.max(0, S.H - 330))[(p - me + n) % n - 1]; S.speak({ id: 'fala', name: names[p], t, x, y: y + (mineP ? -78 : 84), to: [x, y + (mineP ? -10 : 10)] }); clearTimeout(S.talk); S.talk = setTimeout(() => S.hush('fala'), 2200); }, resume() {}, rebuild() { S.redo(); render(true); }, stop() { dead = true; clock.clear(); host.root.replaceChildren(); }, get g() { return net.g; }, get H() { return H; }, act, S, clock, get busy() { return dealing; } }; }
    if (!load(saved)) begin(); else { render(true); step(); }
    return { id, render, hint, save, resume: () => clock.resume(), rebuild() { S.redo(); render(true); }, stop() { save(); dead = true; clock.clear(); host.root.replaceChildren(); }, get g() { return g; }, get H() { return H; }, act, S, clock, get busy() { return dealing; } };
  }

  const MODES = { tr2: h => s => truco(h, 2, s), tr4: h => s => truco(h, 4, s), pk4: h => s => poker(h, 4, s), pk6: h => s => poker(h, 6, s) };
  window.Mesa = { MODES: Object.keys(MODES), kit: { makeStage, makeClock, cardName }, start: (id, host, saved) => MODES[id](host)(saved),
    /** Mesa em rede. host.leave(): sair; host.check(so): o que dizer da conferência do baralho. */
    startNet: (game, host, net) => (game === 'poker' ? poker : truco)(host, net.n, null, net) };
})();

/* Mesa do 21, sozinho e a dois. Usa o palco, os botões e o relógio de mesa.js; regras em 21.js, rede em net/21-net.js.
   Estilo em docs/mesa.md, ritmo em PACE.

   O motor resolve a mão inteira de uma vez. A tela mostra aos poucos: `seen` guarda as cartas que já apareceram, e next()
   põe a próxima depois da pausa certa. Só há jogada quando tudo que existe já está na mesa.
   host: o mesmo de mesa.js, mais { fast(), keep21(s), result(s) } e, em rede, { leave() }. */
(function () {
  'use strict';
  const B = window.TwentyOne, { makeStage, makeClock, cardName } = window.Mesa.kit, CHIPS = [10, 50, 100, 500];
  /* Ritmo, em ms: quanto esperar ANTES de cada passo. */
  const PACE = {
    first: 250, deal: 330, settle: 650,          // primeira carta, cada carta da distribuição, e a pausa antes da sua vez
    hit: 160, after: 700,                        // carta pedida, e o tempo de ler o total antes de seguir
    bank: 1000, hole: 1150, draw: 1250,          // a banca assume, depois de virar a fechada, entre uma compra e outra
    result: 900,                                 // último total na mesa antes do resultado
  };
  const ACTS = { hit: 'Pedir', stand: 'Parar', double: 'Dobrar', split: 'Dividir' }, SAY = { hit: 'peça carta', stand: 'pare', double: 'dobre', split: 'divida' };
  const RES = { bj: 'blackjack', bust: 'estourou', win: 'ganhou', lose: 'perdeu', push: 'empate' };
  const stake = s => s.hands.reduce((a, h) => a + h.bet, 0);
  const arc = '<svg viewBox="0 0 330 92" aria-hidden="true"><path id="arc21a" d="M12 12Q165 82 318 12" fill="none"/><path id="arc21b" d="M40 48Q165 104 290 48" fill="none"/><text class="a"><textPath href="#arc21a" startOffset="50%">BLACKJACK PAGA 3 PARA 2</textPath></text><text class="b"><textPath href="#arc21b" startOffset="50%">A banca para em 17</textPath></text></svg>';

  /** net: { ctl, name } ou nada. */
  function table(host, saved, net) {
    const S = makeStage(host), clock = makeClock(host), rnd = host.rnd, money = host.money, c = net && net.ctl;
    let s = c ? c.mine : B.valid(saved) ? saved : B.create(rnd), bet = B.clampBet(s, s.bet), seen = new Set(), landed = new Set(), turned = false, ended = false, bank = false, ready = true, tip = null, dead = false, closed = null, last = false, finale = false;
    const o = () => (c ? c.theirs : null), over = () => (c ? s.hands.length > 0 && !!s.hands[0].res : s.phase === 'done'), betting = () => (c ? c.phase === 'bet' || c.phase === 'deal' || c.phase === 'commit' && !s.hands.length : s.phase === 'bet');
    const sent = () => !!c && !!c.bets[c.me];

    /* ---------- o que já apareceu ---------- */
    /** Cartas que faltam mostrar, na ordem em que alguém as daria. A banca vem por último. */
    function missing() {
      const out = []; const add = (t, h, k, j) => { const key = t + h; if (!seen.has(key)) out.push({ key, t, at: k * 10 + j }); };
      s.hands.forEach((h, q) => h.cards.forEach((i, k) => add('m', i, s.hands.length > 1 ? 9 + k + q * 5 : k, 0)));
      if (o()) o().hands.forEach((h, q) => h.cards.forEach((i, k) => add('p', i, o().hands.length > 1 ? 9 + k + q * 5 : k, 1)));
      if (s.dealer.length) { add('d', s.dealer[0], 0, 2); if (!seen.has('dx') && !turned) out.push({ key: 'dx', t: 'd', at: 12 }); }
      return out.sort((a, b) => a.at - b.at);
    }
    /** A carta sai para a mesa; o total só muda quando ela chega. */
    function show(key) {
      seen.add(key); if (host.fast() || host.calm()) { landed.add(key); return; }
      setTimeout(() => { if (!dead && seen.has(key)) { landed.add(key); render(); } }, 340);
    }
    const all = () => { missing().forEach(x => seen.add(x.key)); if (over()) { turned = ended = true; s.dealer.forEach(i => seen.add('d' + i)); } landed = new Set(seen); bank = false; ready = true; };
    /** Marca o próximo passo. Chamado depois de cada mudança; quando não há mais nada, a vez é de quem joga. */
    function next() {
      if (dead || ended) return;
      const wait = (ms, f, keep) => { if (!keep) ready = false; clock.set(host.fast() ? 0 : ms, () => { f(); render(); next(); }); }, m = missing();
      if (m.length) { const first = !seen.size, x = m[0]; wait(first ? PACE.first : seen.has('dx') || turned ? PACE.hit : PACE.deal, () => { show(x.key); }, ready && x.t === 'p'); return; }      // a carta do outro não tira a sua vez
      if (over()) {
        if (!bank) { wait(PACE.after, () => { bank = true; }); return; }
        if (!turned) { wait(PACE.bank, () => { turned = true; seen.delete('dx'); show('d' + s.dealer[1]); }); return; }
        const d = s.dealer.find(i => !seen.has('d' + i)); if (d !== undefined) { wait(s.dealer.indexOf(d) === 2 ? PACE.hole : PACE.draw, () => { show('d' + d); }); return; }
        wait(PACE.result, () => { ended = true; bank = false; if (c && c.phase === 'over') setTimeout(() => { if (!dead && c.phase === 'over') { finale = true; render(); } }, host.fast() ? 0 : 2200); }); return;
      }
      if (!ready) { const n = seen.size; wait(n <= (o() ? 6 : 4) ? PACE.settle : PACE.after, () => { ready = true; }); }
    }
    function clear() { clock.clear(); seen = new Set(); landed = new Set(); turned = ended = bank = finale = false; ready = true; tip = null; S.clear(); }

    /* ---------- jogadas ---------- */
    const mine = () => ready && !bank && !closed && (c ? c.can() : B.can(s));
    function deal(v) {
      if (c) { if (c.bet(v)) render(); return; }
      if (!betting() && !ended || !B.deal(s, v, rnd)) return;
      clear(); ready = false; if (s.phase === 'done') host.result(s); save(); render(); next();
    }
    function act(what) {
      if (!mine()[what]) return; tip = null;
      if (c) { c.act(what); return; }
      B.act(s, what); ready = false; if (s.phase === 'done') host.result(s); save(); render(); next();
    }
    function toBet() { if (!ended || c) return; s.phase = 'bet'; s.hands = []; s.dealer = []; bet = B.clampBet(s, s.bet); clear(); save(); render(); }
    const save = () => { if (!dead && !c) host.keep21(s); };
    function hint() {
      if (closed || !ready || bank) return; const a = B.advice(s, window.Estrategia21.best);
      if (!a) { host.toast(B.broke(s) ? 'Toque em Recomeçar para ganhar fichas novas.' : betting() ? 'Some fichas e confirme a aposta.' : 'A dica vale durante a mão.'); return; }
      const h = s.hands[s.cur], t = B.total(s, h.cards), up = B.value(s, s.dealer[0]), v = B.value(s, h.cards[0]), what = a === 'split' ? `par de ${v === 1 ? 'ases' : v}` : t.t + (t.soft ? ' com ás' : '');
      tip = { do: a, text: `Com ${what} contra ${up === 1 ? 'ás' : up}, ${SAY[a]}` }; render();
    }

    /* ---------- desenho ---------- */
    const secs = () => { const L = window.Pac21Net.LIMITS; return Math.max(0, Math.ceil(((betting() ? L.BET_MS : L.ACT_MS) - (c.now() - (betting() ? c.since : c.turn[c.me]))) / 1000)); };
    /** Total só das cartas que já apareceram. */
    function total(id, st, cards, x, y, res, cur) {
      const e = S.get(id, 'soma'), vis = cards.filter(i => landed.has(id[1] + i)); if (!vis.length) { e.hidden = true; e.dataset.k = ''; return; }
      if (!e.firstChild) e.append(document.createElement('b'), document.createElement('small'));
      const t = B.total(st, vis), n = String(t.t), bust = t.t > 21, bj = cards.length === 2 && vis.length === 2 && t.t === 21 && (id === 'td' || st.hands.length === 1), cap = bust ? 'estourou' : bj ? 'blackjack' : t.soft && t.t < 21 ? `ou ${t.t - 10}` : '', up = e.dataset.k && e.dataset.k !== n;
      e.firstChild.textContent = n; e.lastChild.textContent = cap; e.lastChild.hidden = !cap; e.className = 'soma' + (bust || res === 'lose' ? ' fora' : '') + (res === 'win' || res === 'bj' ? ' boa' : '') + (cur ? ' vez' : ''); e.setAttribute('aria-label', `${id === 'td' ? 'Banca' : 'Total'} ${n}`);
      S.at(e, x, y); if (up) S.pop(e); e.dataset.k = n;
    }
    const plate = (id, name, val, x, y, on, k) => { const e = S.get(id, 'papel'); if (!e.firstChild) e.append(document.createElement('span'), document.createElement('small')); e.children[0].textContent = name; e.children[1].textContent = val; e.children[1].hidden = !val; e.className = 'papel' + (on ? ' vez' : ''); S.at(e, x, y, 0, (k || 1) * (on ? 1.08 : 1)); e.style.zIndex = 12; return e; };
    /** Uma fila de cartas centrada em x, sem passar de max de largura. */
    function row(t, st, cards, x, y, w, max, o2) {
      const vis = cards.filter(i => (i === 'x' ? seen.has('dx') : seen.has(t + i))), n = Math.max(vis.length, 1), step = n > 1 ? Math.min(w * .53, (max - w) / (n - 1)) : 0;
      vis.forEach((i, k) => { const e = S.card(t === 'd' && k === 1 ? 'dx' : t + i, i === 'x' ? null : st.shoe[i], { x: x + (k - (n - 1) / 2) * step, y, w, rot: 0, z: (o2.z || 20) + k, from: { x: S.W / 2 + 60, y: -80 }, dim: o2.dim, lit: o2.lit }); e.setAttribute('role', 'img'); e.setAttribute('aria-label', i === 'x' ? 'Carta fechada' : cardName(st.shoe[i])); });
      return w + (n - 1) * step;
    }
    const slot = (id, x, y, w, on) => { const h = w * host.ratio(); if (on) S.box(S.get(id, 'vaga'), x - w / 2, y - h / 2, w, h); else S.get(id, 'vaga').hidden = true; };
    function render(instant) {
      if (dead) return; if (c) s = c.mine;
      S.begin(instant); S.fit([390, 690], [780, 330]);
      const { W, H: SH, wide } = S, cx = W / 2, up = Math.max(0, SH - 690), low = Math.max(0, SH - 330), bets = betting(), two = s.hands.length > 1, can = mine() || {}, my = !!can.hit, waiting = !!c && !bets && !over() && s.phase === 'wait';
      const L = wide ? { dy: 66 + low * .1, dw: 72, arc: [cx, 158 + low * .36, .8], pile: [cx - 222, 150 + low * .36], hand: SH - 62 - low * .08, hw: 80, ot: [cx - 316, 96 + low * .2], msg: [cx, 160 + low * .36] }
        : { dy: 96 + up * .12, dw: 84, arc: [cx, 216 + up * .3, 1], pile: [c ? cx - 30 : cx, 306 + up * .38], hand: SH - 212, hw: 98, ot: [cx + 122, 300 + up * .38], msg: [cx, 300 + up * .38] };
      const room = wide ? 224 : 206;
      // banca
      const hidden = !turned, dc = hidden ? s.dealer.slice(0, 1).concat(s.dealer.length ? ['x'] : []) : s.dealer, dl = row('d', s, dc, cx, L.dy, L.dw, wide ? 300 : 270, { z: 6 }), far = Math.max(145, dl / 2 + 40);
      plate('bn', 'Banca', '', cx - Math.min(cx - 42, far), L.dy, bank);
      total('td', s, hidden ? s.dealer.slice(0, 1) : s.dealer, cx + Math.min(cx - 40, far), L.dy, '', false);
      slot('v0', cx - 28, L.dy, L.dw, bets); slot('v1', cx + 28, L.dy, L.dw, bets);
      // letreiro no feltro
      const ar = S.get('letreiro', 'letreiro'); if (!ar.firstChild) ar.innerHTML = arc; if (c && !wide) ar.hidden = true; else S.at(ar, L.arc[0], L.arc[1], 0, L.arc[2]); ar.style.opacity = ended && wide ? .15 : 1;
      // minhas cartas
      const w = two && !wide ? 82 : L.hw, y = L.hand; let wide1 = 0;
      s.hands.forEach((h, k) => {
        const x = two ? cx + (k ? 1 : -1) * (wide ? 100 : 98) : cx, r = ended ? h.res : '', cur = two && s.phase === 'play' && k === s.cur && ready;
        wide1 = row('m', s, h.cards, x, y, w, two ? (wide ? 180 : 184) : W - 24 > 400 ? 300 : W - 24, { z: 26 + k * 8, dim: two && s.phase === 'play' && k !== s.cur || (ended && ['lose', 'bust'].includes(r)), lit: ended && h.pay > h.bet });
        total(k ? 'tm1' : 'tm', s, h.cards, two ? x + (k ? 14 : -14) : cx + 145, two || wide1 > room ? y - (wide ? 74 : 92) : y, r, cur);
      });
      if (!two) S.hide('tm1'); if (!s.hands.length) S.hide('tm');
      slot('v2', cx - 32, y, L.hw, bets); slot('v3', cx + 32, y, L.hw, bets);
      const hold = over() && !ended ? s.paid : 0, high = two || wide1 > room;                     // o saldo só muda depois que a banca mostra as cartas
      plate('n0', 'Você', money(s.bank - hold - (bets && !sent() ? bet : 0)), two && wide ? cx - 240 : cx - 145, two ? (wide ? y : L.pile[1]) : high ? y - (wide ? 74 : 92) : y, my || (bets && !sent() && !closed) || (ended && s.net > 0));
      // aposta: um monte de fichas no círculo; no fim, vai para quem ganhou
      const v = bets ? sent() || bet : stake(s), ring = S.get('circulo', 'circulo'), pile = S.get('monte', 'monte'), val = S.get('aposta', 'fichas pote'), k = String(v);
      S.at(ring, ...L.pile, 0, wide ? .82 : 1); if (pile.dataset.k !== k) { pile.dataset.k = k; pile.innerHTML = Art21.stack(v, 5).reverse().map((x, i) => `<i style="bottom:${i * 8}px">${Art21.chip(x)}</i>`).join(''); }
      const go = !ended || !s.net ? L.pile : s.net > 0 ? [cx - 145, y] : [cx - 145, L.dy]; S.at(pile, go[0], go[1] - 6, 0, wide ? .82 : 1); pile.style.opacity = ended && s.net ? 0 : 1; pile.style.transition = S.calm ? 'none' : '';
      val.textContent = v ? money(v) : 'aposte'; if (ended && !c) val.hidden = true; else S.at(val, L.pile[0], L.pile[1] + (wide ? 44 : 54), 0, .8);
      // parceiro
      if (c) {
        const p = o(), [x, y2] = L.ot, act2 = !closed && ((bets && !c.bets[c.them]) || (!bets && !over() && p.phase === 'play')), ph = over() && !ended ? p.paid : 0, two2 = p.hands.length > 1;
        plate('n1', net.name, money(p.bank - ph), x, y2, act2 && ready || (ended && p.net > 0));
        p.hands.forEach((h, q) => row('p', p, h.cards, x + (two2 ? (q ? 40 : -40) : 0), y2 - 56, 42, two2 ? 74 : 120, { z: 4 + q * 9 }));
        const f = S.get('f1', 'fichas'), sums = p.hands.map(h => B.total(p, h.cards.filter(i => landed.has('p' + i))).t).map(t => (t > 21 ? 'estourou' : t)).join(' e ');
        f.textContent = bets ? (c.bets[c.them] ? `apostou ${money(c.bets[c.them])}` : 'apostando') : ended ? (p.net > 0 ? `${sums} · +${money(p.net)}` : p.net < 0 ? `${sums} · −${money(-p.net)}` : `${sums} · empatou`) : +sums || sums.length > 2 ? `${sums} · vale ${money(stake(p))}` : ''; S.at(f, x, y2 + 38);
      }
      S.sweep();
      // resultado
      const av = S.get('aviso', 'aviso'); av.setAttribute('role', 'status');
      if (ended && !finale && !closed) {
        const bj = s.hands.some(h => h.res === 'bj'), dt = B.total(s, s.dealer).t, mt = B.total(s, s.hands[0].cards).t;
        const head = s.net > 0 ? (bj ? `Blackjack! +${money(s.net)}` : `Você ganhou ${money(s.net)}`) : s.net < 0 ? `Você perdeu ${money(-s.net)}` : 'Empate', sub = two ? `Mão 1 ${RES[s.hands[0].res]}, mão 2 ${RES[s.hands[1].res]}` : s.hands[0].res === 'bust' ? 'Passou de 21' : dt > 21 ? 'A banca estourou' : bj ? 'Paga 3 para 2' : `${mt} contra ${dt}`;
        av.replaceChildren(head, Object.assign(document.createElement('small'), { textContent: sub })); S.at(av, ...L.msg); const key = head + sub + (c ? c.hand : s.pos); if (av.dataset.k !== key) { av.dataset.k = key; S.pop(av); }
      } else { av.hidden = true; av.dataset.k = ''; }
      // de quem é a vez
      const note = S.get('nota', 'nota'), T = c && !closed && (my || (bets && !sent())) ? ` · ${secs()}` : '', broke = B.broke(s) && (bets || ended) && !c;
      const text = finale || closed ? '' : tip ? tip.text : broke ? 'Suas fichas acabaram' : bets ? (sent() ? `Esperando ${net.name} apostar` : 'Faça a sua aposta' + T) : ended ? (c && c.phase !== 'over' ? 'A próxima mão já vem' : '') : bank ? 'Vez da banca' : my ? (two ? `Sua vez: mão ${s.cur + 1}` : 'Sua vez') + T : missing().length && !seen.has('dx') && !turned ? 'Dando as cartas' : waiting && ready ? `Vez de ${net.name}` : '';
      note.textContent = text; note.classList.toggle('vez', !tip && (my || (bets && !sent() && !broke))); if (text) S.at(note, cx, y - (wide ? 74 : 92) ); else note.hidden = true; 
      const hd = S.get('mao', 'nota'); if (c) { hd.textContent = `Mão ${Math.max(1, c.hand)} de ${window.Pac21Net.LIMITS.HANDS}`; hd.style.color = 'rgba(239,227,192,.8)'; S.at(hd, wide ? W - S.edge - 60 : cx, wide ? 24 : L.dy + 78); }
      controls(can, bets, broke);
    }
    function controls(can, bets, broke) {
      const { W, H: SH, wide } = S, cx = W / 2, list = [], hs = x => (tip && tip.do === x ? ' hint' : ''), rx = W - S.edge - 150;
      const wideAt = (i, n, h) => ({ x: rx, y: SH - 12 - (n - i) * (h + 7) + 7, w: 150, h });
      if (finale || closed) {
        const l = c.lead(), full = closed ? closed.done : finale, name = net.name, line = `Você ${money(c.mine.bank)} · ${name} ${money(c.theirs.bank)}`, asked = c.wantAgain[c.me];
        S.buttons(S.finish(full ? (l > 0 ? 'Você venceu!' : l < 0 ? `${name} venceu` : 'Empate') : 'Partida interrompida', full ? line : closed.text, [...(closed ? [] : [{ id: 'again', t: asked ? `Esperando ${name}` : c.wantAgain[c.them] ? `Revanche (${name} já pediu)` : 'Revanche', cls: 'verde', off: asked, on: () => { c.again(); render(); } }]), { id: 'menu', t: closed ? 'Fechar' : 'Sair da mesa', cls: 'claro', on: host.leave }])); chips([]); return;
      }
      S.unfinish();
      if (broke) list.push({ id: 'new', t: 'Recomeçar com 1.000', cls: 'verde', on: () => { B.refill(s); bet = s.bet; clear(); save(); render(); }, ...(wide ? { ...wideAt(0, 1, 60), x: rx - 60, w: 210 } : { x: cx - 130, y: SH - 74, w: 260, h: 60 }) });
      else if (bets) {
        if (!sent()) {
          const at = wide ? { x: rx, y: SH - 70, w: 150, h: 58 } : { x: cx - 57, y: SH - 74, w: 238, h: 60 };
          list.push({ id: 'zero', t: 'Limpar', cls: 'claro', off: !bet, on: () => { bet = 0; render(); }, ...(wide ? { x: rx, y: SH - 121, w: 150, h: 44 } : { x: cx - 181, y: SH - 74, w: 114, h: 60 }) }, { id: 'deal', t: c ? 'Apostar' : 'Dar as cartas', cls: 'verde', off: bet < B.MIN, on: () => deal(bet), ...at });
        }
      } else if (ended) {
        const again = B.clampBet(s, s.bet);
        if (!c) list.push({ id: 'bet', t: 'Mudar aposta', cls: 'claro', on: toBet, ...(wide ? wideAt(0, 2, 58) : { x: cx - 181, y: SH - 74, w: 168, h: 60 }) }, { id: 'again', t: again === s.bet ? 'De novo' : 'Apostar tudo', sub: money(again), cls: 'verde', on: () => deal(again), ...(wide ? wideAt(1, 2, 58) : { x: cx - 4, y: SH - 74, w: 185, h: 60 }) });
      } else {
        const put = (id, cls, sub, i, x, y, w, hh) => list.push({ id, t: ACTS[id], sub, cls: cls + hs(id), off: !can[id], on: () => act(id), ...(wide ? wideAt(i, 4, 54) : { x: cx + x, y: SH - y, w, h: hh }) });
        put('double', 'claro', '', 0, -181, 128, 177, 44); put('split', 'claro', '', 1, 4, 128, 177, 44); put('stand', '', '', 2, -181, 74, 177, 60); put('hit', 'verde', '', 3, 4, 74, 177, 60);
      }
      S.buttons(list);
      chips(bets && !sent() && !broke ? CHIPS.map((v, i) => ({ v, off: bet + v > s.bank, x: wide ? rx + 38 + (i % 2) * 74 : cx + (i - 1.5) * 92, y: wide ? SH - 228 + (i >> 1) * 70 : SH - 113, k: wide ? .84 : .9 })) : []);
    }
    /** Fichas de apostar. Ficam na mesa, e a tocada vai até o círculo. */
    function chips(list) {
      CHIPS.forEach((v, i) => {
        const e = S.get('c' + v, 'ficha', 'button'), x = list[i]; if (!e.firstChild) { e.innerHTML = Art21.chip(v); e.setAttribute('aria-label', `Somar ${v} à aposta`); }
        if (!x) { e.hidden = true; return; } e.disabled = x.off; S.at(e, x.x, x.y, 0, x.k);
        e.onclick = () => { bet = B.clampBet(s, bet + v); fly(e, v); render(); };
      });
    }
    function fly(from, v) {
      const to = S.get('circulo', 'circulo'); if (S.calm || !from.animate) return; const e = document.createElement('div'); e.className = 'ficha voa'; e.innerHTML = Art21.chip(v); S.el.append(e);
      e.animate([{ transform: from.style.transform }, { transform: to.style.transform + ' scale(.8) rotate(180deg)' }], { duration: 300, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = () => e.remove(); setTimeout(() => e.remove(), 600);
    }

    /* ---------- rede ---------- */
    function onNet(e) {
      if (dead) return; s = c.mine;
      if (e.type === 'done' && e.last) last = true;
      if (e.type === 'bet') { clear(); bet = B.clampBet(s, s.bet); render(); }
      else if (e.type === 'rematch') { last = false; clear(); S.unfinish(); render(); }
      else if (e.type === 'deal') { clear(); ready = false; render(); next(); }
      else if (e.type === 'again-asked') { host.toast(`${net.name} quer revanche.`, 2200); render(); }
      else { const m = missing(); if ((m.length || over()) && clock.idle) { if (over() || m.some(x => x.t !== 'p')) ready = false; render(); next(); } else render(); }
    }
    /** A conexão fechou. text: o motivo, para quem fica. */
    function close(text) { if (closed) return; closed = { text, done: last }; clock.clear(); all(); render(); }

    if (!c) all(); render(true);
    return {
      get s() { return s; }, get bet() { return bet; }, get ready() { return ready; }, get ended() { return ended; }, get closed() { return !!closed; }, get over() { return !!closed || last; }, get seen() { return seen; }, S, clock, PACE,
      ctl: c, opp: net && net.name, render, act, deal, hint, onNet, close, save, resume: () => clock.resume(), tick() { if (!dead && c && !closed && !finale) render(); },
      rebuild() { S.redo(); render(true); }, stop() { save(); dead = true; clock.clear(); host.root.replaceChildren(); },
    };
  }
  window.Mesa21 = { start: (host, saved) => table(host, saved, null), startNet: (host, ctl, name) => table(host, null, { ctl, name }), PACE };
})();

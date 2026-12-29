/* Telas da mesa com amigos (sala, código, convite) e da lista de amigos. A parte de rede está em net/table.js e net/friends.js.
   Fica fora do app.js e recebe dele o que precisa. Nome de gente de fora só entra por textContent. */
window.Amigos = { create(A) {
  'use strict';
  const { $, el, opt, wait, toast } = A, SIZES = { truco: [[2, '1 contra 1'], [4, 'Em dupla']], poker: [2, 3, 4, 5, 6].map(n => [n, String(n)]) };
  const BOTS = ['Bia', 'Léo', 'Duda', 'Rui', 'Ana', 'Caio', 'Nina', 'Beto'], GAME = { speed: 'Speed', 21: '21', truco: 'truco', poker: 'poker' };
  const SAY = { truco: ['Boa!', 'Vamos!', 'Tô forte', 'Tô fraco', 'Deixa comigo', 'Calma', 'Kkkk', 'Eita!'], poker: ['Boa mão!', 'Boa sorte!', 'Hmm…', 'Que azar!', 'Duvido', 'Paga pra ver', 'Kkkk', 'Eita!'] };
  let F = null, pollT = null, touched = Date.now(), pending = null, L = null, pick = '', link = '', invited = new Set();      // pick: jogo já escolhido antes de abrir a lista. L: { m, ctl, code, seats, me }
  const btn = (text, on, cls, off) => el('button', { cls: 'btn' + (cls ? ' ' + cls : ''), text, on, disabled: !!off }), lnk = (text, on) => el('button', { cls: 'lnk', text, on }), step = text => el('div', { cls: 'step', text });
  const load = (src, name) => (window[name] ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(name)); }; document.head.append(s); }));

  /* ---------- amigos ---------- */
  const box = () => PacBox.create({ url: window.PAC_BOX_URL || '' });
  function friends() {
    if (!F) F = new PacFriends.Friends({ box: box(), read: () => A.lsGet('pac2.amigos') || '', write: t => A.lsSet('pac2.amigos', t), name: () => A.prefs.mpName || '', onEvent });
    return F;
  }
  function onEvent(e) {
    if (e.type === 'lost') toast('Sua lista de amigos venceu por falta de uso. Adicione as pessoas de novo.', 6000);
    if (e.type === 'invite') { invite(e); return; }
    if (e.type === 'check') toast(`${e.name} entrou na sua lista. Falta conferir os emojis.`, 4000);
    if (A.state() === 'friends' || (e.type === 'check' && A.state() === 'addfriend')) A.show('friends'); else if (A.state() === 'lobby') lobby();
  }
  function invite(e) {
    if (A.busy()) { toast(`${e.name} te chamou para jogar ${GAME[e.game]}.`, 4000); return; }
    pending = e;
    A.confirm(`${e.name} te chamou para jogar ${GAME[e.game]}.`, () => { const p = pending; pending = null; if (!p) return; A.close(); A.join(p.code, true); }, 'Entrar');
  }
  const OFTEN = 8000, SELDOM = 60000;
  function schedule(ms) { clearTimeout(pollT); pollT = setTimeout(look, ms); }
  async function look() { clearTimeout(pollT); if (document.hidden) return; const f = friends(); if (f.active) { try { await f.poll(); } catch (e) { /* sem rede: tenta depois */ } } schedule(Date.now() - touched > 10 * 60 * 1000 || A.busy() ? SELDOM : OFTEN); }
  /** Quem nunca adicionou ninguém não faz pedido nenhum. */
  function start() { if (!window.PAC_BOX_URL) return; addEventListener('pointerdown', () => { const old = Date.now() - touched > 10 * 60 * 1000; touched = Date.now(); if (old) look(); }, { capture: true, passive: true }); document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); }); schedule(1500); }
  const errText = e => ({ dup: 'Essa pessoa já está na sua lista. Tire e adicione de novo se precisar.', expired: 'Esse link já foi usado ou venceu. Peça outro.', full: 'Sua lista está cheia.', user: 'Esse é o seu próprio link. Mande para a outra pessoa.', version: 'Esse link é de outra versão do app.', gone: 'Não chegou. Talvez a pessoa tenha tirado você da lista dela.', protocol: 'Não achei um convite de amizade nesse texto.', unsupported: 'A lista de amigos precisa de internet.' }[e.code] || 'Sem conexão agora. Tente de novo.');

  async function addFriend() {
    A.show('wait', { text: 'Preparando o link…' });
    try { link = await friends().link(); if (A.state() !== 'wait') return; A.show('addfriend'); schedule(OFTEN / 2); } catch (e) { toast(errText(e), 3500); A.show('friends'); }
  }
  async function acceptFriend(text) {
    A.show('wait', { text: 'Mandando seu cartão…' });
    try { await friends().accept(text); toast('Pronto. Quando a outra pessoa abrir o app, os emojis aparecem aqui.', 4500); schedule(1000); } catch (e) { toast(errText(e), 3500); }
    if (A.state() === 'wait') A.show('friends');
  }
  async function qr(into) {
    try { await load('vendor/qr.js', 'QR'); } catch (e) { return; }
    const m = window.QR.matrix(A.url(link)), n = m.length, c = el('canvas', { cls: 'qr', role: 'img', 'aria-label': 'QR do seu link de amizade' }), k = 6; c.width = c.height = (n + 8) * k; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
    m.forEach((r, y) => r.forEach((v, x) => { if (v) g.fillRect((x + 4) * k, (y + 4) * k, k, k); })); into.append(c);
  }

  /** Amigos para chamar para o jogo atual. send(f) faz o convite. */
  function callList(send) {
    const ok = window.PAC_BOX_URL ? friends().list.filter(f => f.st === 'ok') : []; if (!ok.length) return null;
    return el('div', { cls: 'gente' }, ok.map(f => { const done = invited.has(f.id); return el('div', { cls: 'pessoa' }, [el('b', { text: f.name }), el('button', { cls: 'mini-bt', text: done ? 'Chamado' : 'Chamar', disabled: done, 'aria-label': `Chamar ${f.name}`, on: () => send(f) })]); }));
  }
  async function send(f, game, code) {
    invited.add(f.id); if (A.state() === 'lobby') lobby();
    try { await friends().invite(f.id, game, code); toast(`Convite enviado. Aparece para ${f.name} com o Paciência aberto.`, 3500); setTimeout(() => { invited.delete(f.id); if (A.state() === 'lobby') lobby(); }, 30000); }
    catch (e) { invited.delete(f.id); toast(errText(e), 3500); if (A.state() === 'lobby') lobby(); }
  }

  /** Chama um amigo para um jogo. n: lugares na mesa (truco e poker); sem ele, o último usado. */
  function call(f, g, n) { A.title(g); if (!SIZES[g]) { A.invite(f); return; } if (n) { A.prefs['mesa_' + g] = n; A.savePrefs(); } create(false, f); }

  /* ---------- mesa ---------- */
  const size = g => { const v = A.prefs['mesa_' + g]; return SIZES[g].some(([n]) => n === v) ? v : g === 'truco' ? 4 : 6; };
  async function ready(game) { const j = [load('vendor/ristretto.js', 'Ristretto')]; if (game === 'poker') j.push(A.loadPoker()); await Promise.all(j); }
  /** guest: amigo que já vai ser chamado assim que a mesa abrir. */
  async function create(near, guest) {
    const g = A.game(), n = size(g); if (near && !(await A.nearReady())) return; invited = new Set();
    A.show('wait', { text: 'Abrindo a mesa…' }); try { await ready(g); } catch (e) { toast('Não deu para abrir a mesa. Tente de novo.'); A.show('menu'); return; }
    const m = await A.fresh(); try { if (near) await m.hostTableNearby(n); else { const code = await m.createTable(n); if (L && L.m === m) { L.code = code; L.solo = !code; lobby(); if (guest) { if (code) send(guest, g, code); else toast('Sem conexão para chamar agora. Mande um convite por link.', 4000); } } } } catch (e) { /* o evento 'closed' já avisou */ }
  }
  /** O app avisou que há uma mesa (criada por mim ou de quem me chamou). */
  function table(m, e) {
    L = { m, ctl: e.ctl, host: e.host, game: e.game, near: m.mode === 'nearby', code: null, seats: e.ctl.seats.map(s => ({ ...s })), me: 0 }; m.onGame = ev => { if (L && L.m === m) onTable(ev); }; A.title(e.game);
    if (!e.host) { A.show('wait', { text: 'Entrando na mesa…' }); ready(e.game).catch(() => { toast('Não deu para abrir a mesa.'); m.leave(); }); } else lobby();
  }
  function onTable(e) {
    const c = L.ctl, name = p => c.names()[p];
    switch (e.type) {
      case 'lobby': if (L.emojis && !L.host) toast('Alguém saiu antes de começar. A mesa voltou para a sala.', 3500); L.emojis = null; L.all = false; L.seats = e.seats; L.me = e.me; L.oked = false; lobby(); break;
      case 'aborted': if (e.name && e.why !== 'kick') toast(`${e.name} ${{ mute: 'não respondeu', cheat: 'mandou algo inválido' }[e.why] || 'saiu'} antes de começar. A mesa voltou para a sala.`, 5000); break;
      case 'setup': A.show('wait', { text: 'Preparando a mesa…' }); break;
      case 'code': L.oks = []; L.all = false; L.emojis = e.emojis; L.seats = e.seats; L.me = e.me; A.show('code'); break;
      case 'friends': L.all = e.all; if (A.state() === 'code') A.show('code'); break;
      case 'oks': L.oks = e.oks; if (A.state() === 'code') A.show('code'); break;
      case 'match': if (!L.on) { L.on = true; A.startNet(L.m, c, L.game); } else A.board(e); break;
      case 'say': A.talk(e.p, SAY[L.game][e.c]); break;
      case 'gone': if (e.p !== c.me) toast({ left: `${name(e.p)} caiu. Um robô assume o lugar.`, stall: `${name(e.p)} parou de responder. Um robô assume o lugar.`, kick: `${name(e.p)} foi tirado por quem criou a mesa.`, cheat: e.proven ? `${name(e.p)} saiu: mexeu no baralho.` : `Quem criou a mesa tirou ${name(e.p)}, dizendo que o app dele mandou algo inválido.` }[e.why], 4500); A.board(e); break;
      case 'suspect': toast(`O baralho veio estragado, e a mão foi cancelada. Só pode ter sido ${e.l.map(name).join(' ou ')}, que já saiu.`, 7000); A.board(e); break;
      case 'again': if (e.p !== c.me) toast(`${name(e.p)} quer revanche.`, 2200); A.board(e); break;
      case 'audit': if (e.bad.length) toast(`Conferência do baralho: ${e.bad.map(name).join(' e ')} mexeu nas cartas.`, 8000); else if (!e.all) toast('Alguém saiu antes do fim: parte do baralho ficou sem conferência.', 4000); A.board(e); break;
      case 'auto': toast('Seu tempo acabou: o app jogou por você.', 2500); break;
      default: A.board(e);
    }
  }
  /** Tirar alguém troca o link do grupo, para a pessoa não voltar por ele. */
  async function kick(p) { L.ctl.remove(p); await relink(); }
  async function relink() { const l = L; if (!l || !l.code) return; l.code = null; lobby(); const c = await l.m._openRoom().catch(() => null); if (L !== l) return; l.code = c; l.solo = !c; invited = new Set(); lobby(); }
  const lobby = () => { if (L && L.ctl.phase === 'lobby') A.show('lobby'); };
  /** A mesa m acabou (sem m: qualquer uma). */
  const closed = m => { if (!m || (L && L.m === m)) { L = null; invited = new Set(); } };

  /** Telas daqui. Devolve true se a tela é nossa. */
  function show(st, d, add) {
    if (st === 'menu' && SIZES[A.game()]) {
      const g = A.game(), n = size(g), near = PacNearby.available(), far = PacRTC.rtcAvailable(), gente = far && callList(f => call(f, g));
      add(...A.nameBox(), el('div', { cls: 'lbl', text: g === 'truco' ? 'Tipo de jogo' : 'Lugares na mesa' }),
        el('div', { cls: 'seg fino', style: `grid-template-columns:repeat(${SIZES[g].length},1fr)` }, SIZES[g].map(([v, t]) => { const b = el('button', { text: t, 'aria-pressed': String(v === n), on: () => { A.prefs['mesa_' + g] = v; A.savePrefs(); A.show('menu'); } }); if (v === n) b.className = 'sel'; return b; })),
        el('div', { cls: 'note', style: 'margin-top:8px', text: 'Lugar que sobrar fica com um robô.' }),
        gente && step('Chamar um amigo'), gente,
        el('div', { cls: 'opts', style: 'margin-top:14px' }, [opt('Criar mesa', gente ? 'E mandar o link' : 'Chame os amigos pela lista ou por um link', () => create(false), !far),
          window.PAC_WEB ? null : opt('Criar mesa aqui perto', near ? 'Todos no mesmo lugar, sem internet' : 'Só no app instalado no Android', () => create(true), !near),
          window.PAC_WEB ? null : opt('Entrar numa mesa perto', near ? 'Quando alguém já criou' : 'Só no app instalado no Android', () => ready(g).then(() => A.discover(true), () => toast('Não deu para abrir a mesa.')), !near),
          window.PAC_BOX_URL ? opt('Amigos', friends().list.length ? `${friends().list.length} na lista` : 'Adicione uma vez e chame pelo nome', () => A.show('friends', { game: g })) : null]),
        lnk('Recebi um convite e o link não abriu', () => A.show('paste'))); return true;
    }
    if (st === 'lobby') {
      if (!L) return true; const c = L.ctl, free = L.seats.filter(s => s.k === 0).length, people = L.seats.filter(s => s.k === 1 || s.k === 2).length, duo = L.game === 'truco' && c.n === 4;
      const row = p => { const s = L.seats[p], me = p === L.me; return el('div', { cls: 'pessoa' + (s.k ? '' : ' vaga') }, [el('b', { text: s.k ? s.m + (me ? ' (você)' : '') : L.host ? 'Lugar livre (robô)' : 'Lugar livre' }), s.k === 1 && !me ? el('small', { text: 'criou a mesa' }) : null, L.host && s.k === 2 ? el('button', { cls: 'mini-bt', text: 'Tirar', 'aria-label': `Tirar ${s.m} da mesa`, on: () => kick(p) }) : null]); };
      if (duo) { const mine = L.me % 2; add(el('div', { cls: 'duplas' }, [0, 1].map(k => { const t = k ? 1 - mine : mine; return el('div', {}, [el('div', { cls: 'lbl', text: k ? 'Eles' : 'Nós' }), row(k ? t : L.me), row(k ? t + 2 : (L.me + 2) % 4)]); }))); if (L.host && people > 1) add(lnk('Trocar as duplas', () => { const o = [1, 3]; L.turn = ((L.turn || 0) + 1) % 2; c.swap(2, o[L.turn]); })); }
      else add(el('div', { cls: 'gente' }, L.seats.map((_, p) => row(p))));
      if (!L.host) { add(wait('Esperando quem criou a mesa começar…')); return true; }
      if (free) {
        const code = L.code, list = code && callList(f => send(f, L.game, code));
        if (L.near) add(el('p', { text: `Nos outros celulares: ${L.game === 'truco' ? 'Truco' : 'Poker'} com amigos › Entrar numa mesa perto › “${c.names()[0]}”.` }));
        else if (code) add(list && step('Chamar amigos'), list, el('div', { cls: 'row' }, [btn(list ? 'Mandar link' : 'Mandar o link', () => A.share(A.inviteText(code))), btn('Copiar link', () => A.copy(A.inviteText(code)))]), el('div', { cls: 'note', text: 'O mesmo link serve para todos. Vale enquanto esta tela estiver aberta.' }), lnk('Trocar o link', () => { relink(); toast('Link novo criado. O antigo não funciona mais.', 3000); }));
        else if (L.solo) add(el('p', { text: 'O link de grupo está fora do ar. Mande um convite para cada pessoa: ela responde com outro link, e você toca nele.' }), btn('Convidar uma pessoa', one, 'main'), lnk('A resposta chegou e o link não abriu', () => A.show('pasteAnswer', {})));
        else add(wait('Criando o link…'));
      }
      add(btn(people < 2 ? 'Esperando alguém entrar' : free ? `Começar com ${free} robô${free > 1 ? 's' : ''}` : 'Começar', () => c.start(BOTS.slice().sort(() => Math.random() - .5)), 'main', people < 2)); return true;
    }
    if (st === 'code') {
      if (!L) return true; const hum = L.seats.map((s, p) => (s.k === 3 ? -1 : p)).filter(p => p >= 0), left = hum.filter(p => !L.oks.includes(p)), mine = L.oks.includes(L.me);
      add(step(L.all ? 'Todos aqui são seus amigos' : 'Os emojis são iguais em todos os celulares?'), el('div', { cls: 'sas', 'aria-label': 'emojis de confirmação' }, L.emojis.map(x => el('span', { text: x }))));
      if (mine || L.all) add(wait(left.length ? `Esperando ${left.filter(p => p !== L.me).map(p => L.seats[p].m).join(', ') || 'a mesa'}…` : 'Começando…'), L.host && mine && el('div', { cls: 'gente' }, left.filter(p => p !== L.me).map(p => el('div', { cls: 'pessoa' }, [el('b', { text: L.seats[p].m }), el('button', { cls: 'mini-bt', text: 'Tirar', 'aria-label': `Tirar ${L.seats[p].m} da mesa`, on: () => kick(p) })]))));
      else add(el('p', { text: 'Confiram juntos, de perto ou no grupo. Se alguém vir emojis diferentes, tem outro aparelho no meio da conexão.' }), el('div', { cls: 'row' }, [btn('São diferentes', () => L.m.leave()), btn('São iguais', () => { L.ctl.confirm(); L.oks = [...L.oks, L.me]; A.show('code'); }, 'main')]));
      return true;
    }
    if (st === 'friends') {
      const l = friends().list; if (d && d.game !== undefined) pick = d.game; A.titleText(pick ? `Chamar para o ${GAME[pick]}` : 'Amigos'); add(...A.nameBox());
      if (l.length) add(el('div', { cls: 'gente', style: 'margin-top:14px' }, l.map(f => el('div', { cls: 'pessoa' + (f.st === 'check' ? ' alta' : '') }, [el('b', { text: f.name || 'Esperando a outra pessoa' }), f.st === 'check' ? el('div', { cls: 'sas', text: f.emojis.join(' ') }) : null,
        f.st === 'check' ? el('p', { text: 'Os emojis são iguais no celular da outra pessoa? Confiram por mensagem ou ligação.' }) : null,
        f.st === 'check' ? el('div', { cls: 'row' }, [btn('Diferentes', () => { friends().remove(f.id); toast('Tirado da lista. Mande outro link.'); }), btn('Iguais', () => { friends().confirm(f.id); toast(`${f.name} agora é seu amigo.`); }, 'main')])
          : f.st === 'ok' ? el('button', { cls: 'mini-bt chamar', text: 'Chamar', 'aria-label': `Chamar ${f.name} para jogar`, on: () => (pick ? call(f, pick) : A.show('callgame', { id: f.id, name: f.name })) }) : null,
        f.st === 'check' ? null : el('button', { cls: 'tirar', text: '✕', 'aria-label': `Tirar ${f.name || 'convite'} da lista`, on: () => A.confirm(`Tirar ${f.name || 'este convite'} da lista? A pessoa não consegue mais te chamar.`, () => friends().remove(f.id), 'Tirar') })]))));
      else add(el('p', { style: 'margin-top:14px', text: 'Adicione alguém uma vez. Depois é só tocar em Chamar, sem mandar link.' }));
      add(btn('Adicionar amigo', addFriend, l.some(f => f.st === 'ok') ? 'largo' : 'main'), lnk('Recebi um link de amizade e ele não abriu', () => A.show('pasteFriend')), el('div', { cls: 'note', text: 'O convite aparece quando a pessoa está com o Paciência aberto. A lista fica só neste aparelho.' })); return true;
    }
    if (st === 'callgame') {
      const far = PacRTC.rtcAvailable(), go = (g, n) => () => call(d, g, n);
      A.titleText(`Chamar ${d.name}`); add(el('div', { cls: 'opts' }, [opt('Speed', '', go('speed'), !far), opt('21', '', go('21'), !far), opt('Truco 1 contra 1', '', go('truco', 2), !far), opt('Truco em dupla', 'Mesa de 4', go('truco', 4), !far), opt('Poker', `Mesa de ${size('poker')}`, go('poker', size('poker')), !far)]), lnk('Voltar para a lista', () => A.show('friends'))); return true;
    }
    if (st === 'addfriend') {
      const q = el('div', { cls: 'qrbox' }); add(step('A outra pessoa aponta a câmera para cá'), q, el('p', { text: 'Ou mande o link. Ele serve para uma pessoa e vale por 24 horas.' }), btn('Mandar o link', () => A.share(`Me adiciona no Paciência para a gente jogar:\n${A.url(link)}`), 'main'), lnk('Voltar para a lista', () => A.show('friends'))); qr(q); return true;
    }
    if (st === 'askfriend') { add(step('Querem te adicionar como amigo'), ...A.nameBox(), d.app && btn('Abrir no app', () => { location.href = d.app; }, 'main'), btn(d.app ? 'Adicionar aqui no navegador' : 'Adicionar', () => acceptFriend(d.code), d.app ? '' : 'main'), el('div', { cls: 'note', text: 'Só aceite se você conhece quem mandou. Depois vocês conferem quatro emojis.' })); return true; }
    if (st === 'pasteFriend') { const ta = el('textarea', { cls: 'code', placeholder: 'Cole a mensagem aqui' }); add(step('Cole a mensagem que você recebeu'), ta, el('div', { cls: 'row' }, [btn('Colar', () => A.paste(ta)), btn('Continuar', () => acceptFriend(ta.value), 'main')])); return true; }
    if (st === 'talk') { if (!L) return true; add(el('div', { cls: 'falas' }, SAY[L.game].map((t, i) => btn(t, () => { L.ctl.say(i); A.hide(); })))); return true; }
    return false;
  }
  async function one() { try { const c = await L.m.tableInvite(); A.share(A.inviteText(c)); } catch (e) { toast('Não deu para criar o convite.'); } }
  async function answer(text) { try { await L.m.tableAnswer(text); } catch (e) { toast(/outro convite/.test(e.message) ? 'Essa resposta é de outro convite, ou já foi usada.' : 'Não deu para conectar essa pessoa. Mande outro convite.', 3500); } lobby(); }

  return { start, show, table, closed, ready, friends, callList, send, answer, acceptFriend, look, get L() { return L; }, errText, keys: () => (window.PAC_BOX_URL ? friends().keys() : Promise.resolve([])), roomLost() { if (L) { L.code = null; L.solo = true; lobby(); } } };
} };

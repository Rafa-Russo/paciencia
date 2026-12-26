/* Só existe na versão web (tools/build-web.js põe no <head>). O jogo em si é o mesmo www/ do APK.
   Cuida de: links de convite no navegador, app Android instalado, uso offline, instalação e aviso ao sair. */
(function () {
  'use strict';
  const android = /Android/i.test(navigator.userAgent), ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const LINK = /^#(PAC1\.[A-Za-z0-9_-]{20,6000})(?:\.z)?(\.w)?$/;
  const KEY = 'pac2.answer', ANSWER_MS = 10 * 60 * 1000;
  window.PAC_WEB = true;
  window.PAC_SITE = location.origin + location.pathname.replace(/index\.html$/, '');

  /** Endereço que abre o app instalado; sem o app, o Chrome volta para esta página (".w" evita tentar de novo). */
  const appLink = code => `intent://j/${code}#Intent;scheme=paciencia;package=com.russo.paciencia;S.browser_fallback_url=${encodeURIComponent(`${window.PAC_SITE}#${code}.z.w`)};end`;
  window.PAC_APP_LINK = code => (android ? appLink(code) : null);

  /* Convite (tipo 1) ou resposta (tipo 2): está nos primeiros bytes do código. A validação de verdade é do app.js. */
  const isAnswer = code => /^PAC1\.AQ[I-L]/.test(code);      // bytes 01 02 + 2 bits do id (sorteado)
  const pac = () => window.__pac;
  const store = { get() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } }, del() { try { localStorage.removeItem(KEY); } catch (e) { /* idem */ } } };

  let pending = null;
  function take() {
    const m = LINK.exec(location.hash);
    if (!m) return;
    pending = { code: m[1], back: !!m[2] };
    history.replaceState(null, '', location.pathname + location.search);     // o segredo do convite não fica no endereço
  }
  /* O link da resposta abre outra aba, mas a conexão espera na aba que criou o convite. A resposta passa de uma para a
     outra pelo armazenamento local: funciona mesmo se a outra aba estava congelada, porque ela confere ao voltar. */
  function collect() {
    const a = store.get(), P = pac();
    if (!a || !P) return;
    if (typeof a.code !== 'string' || !(Date.now() - a.t < ANSWER_MS)) { store.del(); return; }
    if (P.MPX && P.MPX.phase === 'inviting') { store.del(); P.mpOpenLink('paciencia://j/' + a.code); }
  }
  /* Ao sair da aba com um convite aberto, deixa uma marca: a resposta que chegar é para o navegador, não para o app. */
  const HOST = 'pac2.webhost';
  function mark() {
    try {
      if (document.visibilityState === 'hidden' && pac() && pac().MPX && pac().MPX.phase === 'inviting') localStorage.setItem(HOST, String(Date.now()));
      else if (document.visibilityState === 'visible' && pac() && pac().MPX) localStorage.removeItem(HOST);
    } catch (e) { /* sem armazenamento */ }
  }
  const webHost = () => { try { return Date.now() - Number(localStorage.getItem(HOST)) < ANSWER_MS; } catch (e) { return false; } };
  function deliver(code, back) {
    const P = pac();
    if (P.MPX && P.MPX.phase === 'inviting') { P.mpOpenLink('paciencia://j/' + code); return; }
    store.set({ code, t: Date.now() });
    const t0 = Date.now(), show = got => { P.mpShow('elsewhere', { code, got }); document.querySelector('#sheetMp').classList.add('on'); };
    const t = setInterval(() => {
      if (!store.get()) { clearInterval(t); show(true); }
      else if (Date.now() - t0 > 1200) { clearInterval(t); show(false); if (android && !back && !webHost()) location.href = appLink(code); }
    }, 100);
  }
  function open() {
    if (!pending || !pac()) return;
    const { code, back } = pending; pending = null;
    if (isAnswer(code)) { deliver(code, back); return; }
    pac().mpOpenLink('paciencia://j/' + code);
    if (android && !back) location.href = appLink(code);        // quando o navegador deixa, abre o app sem precisar do botão
  }
  take();
  addEventListener('hashchange', () => { take(); open(); });
  addEventListener('storage', e => { if (e.key === KEY && e.newValue) collect(); });
  document.addEventListener('visibilitychange', () => { mark(); if (document.visibilityState === 'visible') collect(); });

  // fechar ou recarregar a aba derruba a partida em rede
  addEventListener('beforeunload', e => { const S = pac() && pac().SPD; if (S && S.net && !S.over) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- instalar ---------- */
  let prompt = null;
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  function installUi() {
    const b = document.querySelector('#updCheck'), s = document.querySelector('#updStatus');
    s.textContent = `Versão web ${window.APP_VERSION}. Atualiza sozinha.`;
    b.hidden = standalone() || !(prompt || ios);
    b.style.display = b.hidden ? 'none' : '';
    b.textContent = 'Instalar neste aparelho';
    b.onclick = () => {
      if (prompt) { const p = prompt; prompt = null; p.prompt(); p.userChoice.finally(installUi); }
      else pac().toast('No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”.', 6000);
    };
  }
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; if (pac()) installUi(); });
  addEventListener('appinstalled', () => { prompt = null; installUi(); });

  /* ---------- offline e atualização ---------- */
  let touched = false;
  addEventListener('pointerdown', () => { touched = true; }, { once: true, capture: true });
  async function offline(hadInvite) {
    if (!('serviceWorker' in navigator)) return;
    try {
      const r = await navigator.serviceWorker.register('sw.js');
      // versão nova já baixada: troca só na abertura, nunca no meio de um jogo ou de um convite
      if (r.waiting && navigator.serviceWorker.controller && !touched && !hadInvite) {
        navigator.serviceWorker.addEventListener('controllerchange', () => { if (!touched) location.reload(); }, { once: true });
        r.waiting.postMessage('go');
      }
    } catch (e) { /* sem offline, o jogo funciona igual */ }
  }
  addEventListener('load', () => { const had = !!pending; installUi(); open(); offline(had); });
})();

/* Página de entrada de um convite. Só chega aqui quem não abriu direto no app: sem o app, com uma versão antiga dele, ou
   fora do Android. No Android oferece o app; no resto, segue para o jogo.
   Fica fora do cache offline de propósito: um site antigo guardado no aparelho não conheceria um tipo novo de convite. */
(function () {
  'use strict';
  const m = /^#(PAC([1-9])\.[A-Za-z0-9_-]{20,6000})(?:\.z)?(\.w)?$/.exec(location.hash), android = /Android/i.test(navigator.userAgent);
  const here = location.origin + location.pathname, $ = id => document.getElementById(id);
  const within = (ms, p) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);

  /** Antes de seguir, troca o jogo guardado no navegador pela versão atual. Sem rede ou demorando, segue assim mesmo. */
  async function fresh() {
    const sw = navigator.serviceWorker, r = sw && await sw.getRegistration('./'); if (!r) return;
    await r.update().catch(() => {}); const w = r.installing || r.waiting; if (!w) return;
    await new Promise(ok => { const see = () => { if (w.state === 'installed') w.postMessage('go'); if (w.state === 'activated' || w.state === 'redundant') ok(); }; w.addEventListener('statechange', see); see(); });
  }
  let going = false;
  async function play() { if (going) return; going = true; $('web').textContent = 'Abrindo…'; try { await within(8000, fresh()); } catch (e) { /* segue com o que tiver */ } location.replace('./' + (m ? `#${m[1]}.z.w` : '')); }

  if (!m || !android) { play(); return; }
  history.replaceState(null, '', location.pathname);                          // o segredo do convite não fica no endereço
  const app = `intent://j/${m[1]}#Intent;scheme=paciencia;package=com.russo.paciencia;S.browser_fallback_url=${encodeURIComponent(`${here}#${m[1]}.z.w`)};end`;
  document.querySelector('h1').textContent = m[2] === '3' ? 'Querem te adicionar como amigo' : 'Te chamaram para jogar';
  $('app').href = app; $('web').addEventListener('click', e => { e.preventDefault(); play(); });
  document.querySelector('main').hidden = false;
  if (!m[3]) location.href = app;                                             // quando o navegador deixa, nem precisa do botão
})();

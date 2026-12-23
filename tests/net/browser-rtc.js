/* Teste de ponta a ponta no Chrome de verdade: dois "celulares" (duas abas isoladas), WebRTC real em loopback,
   interface real (convite, resposta, emojis), partida e saída.
   Uso: npm i --no-save puppeteer-core && node tests/net/browser-rtc.js
   (precisa do google-chrome instalado; STUN bloqueado não atrapalha, os candidatos locais bastam) */
'use strict';
const path = require('path');
let puppeteer;
try { puppeteer = require('puppeteer-core'); } catch (e) { puppeteer = require(process.env.PUPPETEER_PATH || '/tmp/pt/node_modules/puppeteer-core'); }
const URL = 'file://' + path.join(__dirname, '..', '..', 'www', 'index.html') + '#fresh&noanim';

const out = []; const ok = (n, c, x) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + (x || ''))); console.log(out[out.length - 1]); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(page, fn, ms = 20000, arg) {
  const t0 = Date.now();
  for (;;) { const v = await page.evaluate(fn, arg).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(100); }
}
const clickText = (page, text) => page.evaluate(t => { const b = [...document.querySelectorAll('#sheetMp button')].find(x => x.textContent.includes(t)); if (!b) return false; b.click(); return true; }, text);

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] });
  try {
    const ctxA = await browser.createBrowserContext(), ctxB = await browser.createBrowserContext();
    const A = await ctxA.newPage(), B = await ctxB.newPage();
    for (const [p, n] of [[A, 'A'], [B, 'B']]) {
      p.on('pageerror', e => ok('sem erro de JS em ' + n, false, e.message));
      await p.setViewport({ width: 390, height: 800 });
      await p.evaluateOnNewDocument(() => { window.__shared = []; navigator.share = async o => { window.__shared.push(o.text); }; });
      await p.goto(URL); await sleep(400);
    }
    // nomes: B usa um nome com HTML para provar que nada vira marcação
    await A.evaluate(() => { __pac.prefs.mpName = 'Ana'; __pac.openMp(); });
    await B.evaluate(() => { __pac.prefs.mpName = '<img src=x onerror=alert(1)>Bia'; __pac.openMp(); });
    await A.screenshot({ path: '/tmp/s-menu.png' });
    ok('painel abre com três opções', await A.evaluate(() => document.querySelectorAll('#mpBody .opt').length === 3));
    ok('modo perto desativado fora do Android', await A.evaluate(() => document.querySelectorAll('#mpBody .opt[disabled]').length === 2));

    // o caminho do link: mensagem compartilhada -> página do convite -> endereço que o Android entrega ao app
    const site = await ctxB.newPage(); site.on('pageerror', e => ok('página do convite sem erro', false, e.message));
    const viaSite = async msg => {
      const u = /https:\/\/\S+$/.exec(msg)[0];
      await site.goto('about:blank');
      await site.goto('file://' + path.join(__dirname, '..', '..', 'site', 'index.html') + u.slice(u.indexOf('#')));
      const href = await site.evaluate(() => { const a = document.querySelector('#open'); return a.hidden ? '' : a.getAttribute('href'); });
      const m = /^intent:(\/\/j\/[^#]+)#Intent;scheme=paciencia;package=com\.russo\.paciencia;end$/.exec(href);
      return m ? 'paciencia:' + m[1] : null;
    };
    const open = (p, u) => p.evaluate(x => __pac.mpOpenLink(x), u);

    await clickText(A, 'Chamar pelo WhatsApp');
    const inv = await until(A, () => window.__shared[0], 15000);
    ok('um toque já abre o compartilhar com o link', !!inv && /^Bora jogar Speed\?[^\n]*\nhttps:\/\/rafa-russo\.github\.io\/paciencia\/#PAC1\.[\w-]+\.z$/.test(inv), String(inv).slice(0, 80));
    ok(`convite cabe numa mensagem (${inv && inv.length})`, inv && inv.length < 1500);
    const u1 = await viaSite(inv);
    ok('página do convite monta o link do app', !!u1, u1);

    await B.evaluate(() => __pac.closeMp());
    for (const bad of ['paciencia://j/', 'paciencia://x/' + u1.slice(14), 'https://evil.example/' + u1.slice(14), u1 + '/<b>', 'paciencia://j/PAC1.' + 'A'.repeat(200)]) await open(B, bad);
    ok('links malformados não abrem nada', await B.evaluate(() => !document.querySelector('#sheetMp').classList.contains('on') && !__pac.MPX));
    await open(B, u1);
    ok('link abre a pergunta e não conecta sozinho', await B.evaluate(() => __pac.mpState === 'ask' && !__pac.MPX));
    await B.screenshot({ path: '/tmp/s-ask.png' });
    await clickText(B, 'Entrar');
    const ans = await until(B, () => window.__shared[0], 15000);
    ok('entrar já abre o compartilhar com a resposta', !!ans && /^Entrei![^\n]*\nhttps:\/\/rafa-russo\.github\.io\/paciencia\/#PAC1\.[\w-]+\.z$/.test(ans), String(ans).slice(0, 80));
    await A.screenshot({ path: '/tmp/s-invite.png' }); await B.screenshot({ path: '/tmp/s-answer.png' });
    const u2 = await viaSite(ans);

    // colar lixo à mão não mata o convite, e o link da resposta conecta sem colar nada
    await clickText(A, 'o link não abriu');
    await A.evaluate(() => { document.querySelector('#mpBody textarea').value = 'qualquer coisa'; });
    await clickText(A, 'Conectar'); await sleep(300);
    ok('resposta inválida não derruba o convite', await A.evaluate(() => __pac.MPX && __pac.MPX.phase === 'inviting'));
    await open(A, u2);

    const sasA = await until(A, () => __pac.mpState === 'sas' && [...document.querySelectorAll('#mpBody .sas span')].map(s => s.textContent).join(''), 25000);
    const sasB = await until(B, () => __pac.mpState === 'sas' && [...document.querySelectorAll('#mpBody .sas span')].map(s => s.textContent).join(''), 5000);
    ok('WebRTC conectou e os dois veem emojis', !!sasA && !!sasB, `${sasA} / ${sasB}`);
    await A.screenshot({ path: '/tmp/s-sas.png' });
    ok('emojis iguais nos dois', sasA === sasB);
    ok('nome hostil aparece como texto', await A.evaluate(() => !document.querySelector('#mpBody img') && document.querySelector('#mpBody').textContent.includes('<img')));

    await clickText(A, 'São iguais'); await sleep(200);
    ok('esperando o outro confirmar', await A.evaluate(() => __pac.mpState === 'waiting'));
    await clickText(B, 'São iguais');
    const playing = await until(A, () => __pac.SPD && __pac.SPD.net && __pac.SPD.ctl.phase === 'play', 15000) && await until(B, () => __pac.SPD && __pac.SPD.net && __pac.SPD.ctl.phase === 'play', 5000);
    ok('partida começou nos dois', !!playing);
    ok('mesa desenhada com o nome do outro', await A.evaluate(() => [...document.querySelectorAll('#speedBoard .splbl')].some(e => e.textContent.includes('<IMG'))));
    ok('painel fechado', await A.evaluate(() => !document.querySelector('#sheetMp').classList.contains('on')));
    const pz = await A.evaluate(async () => { if (__pac.SPD.ctl.phase !== 'play') return 'acabou'; document.querySelector('#sheetCfg').classList.add('on'); const c0 = __pac.SPD.m.clock; await new Promise(r => setTimeout(r, 400)); const c1 = __pac.SPD.m.clock; document.querySelector('#sheetCfg').classList.remove('on'); return c1 > c0 ? 'ok' : 'parou ' + c0 + ' ' + c1 + ' ' + __pac.SPD.ctl.phase; });
    ok('menu aberto não pausa a partida em rede (' + pz + ')', pz === 'ok', pz);

    await open(B, u1);
    ok('convite tocado durante a partida não derruba a partida', await B.evaluate(() => __pac.SPD && __pac.SPD.net && !document.querySelector('#sheetMp').classList.contains('on')));

    // joga alguns segundos pelos dois lados, pela mesma função que o toque usa
    for (let i = 0; i < 60; i++) {
      for (const p of [A, B]) await p.evaluate(() => {
        const P = __pac, m = P.SPD && P.SPD.m; if (!m || !m.s || P.SPD.over) return;
        const ms = window.SpeedEngine.legal(m.s, 0);
        if (ms.length) P.spTry(ms[0].slot, ms[0].pile); else if (m.stuck && !m.ready[0]) m.humanFlip();
      });
      await sleep(80);
    }
    await sleep(600);
    const hA = await A.evaluate(() => PacSpeedNet.hash(__pac.SPD.ctl.st)), hB = await B.evaluate(() => PacSpeedNet.hash(__pac.SPD.ctl.st));
    const nA = await A.evaluate(() => __pac.SPD.ctl.st.n);
    ok(`estado igual nos dois depois de ${nA} eventos`, hA === hB && nA > 5, `${hA} ${hB}`);
    ok('HUD mostra cartas restantes', await A.evaluate(() => /\d+ × \d+/.test(document.querySelector('#moves').textContent)));

    // B sai: durante a partida A volta ao robô com aviso; com a partida já terminada, o resultado fica na tela
    const wasOver = await A.evaluate(() => __pac.SPD.over);
    await B.evaluate(() => { __pac.stopSpeed(); });
    if (wasOver) {
      const kept = await until(A, () => __pac.SPD && __pac.SPD.net && __pac.SPD.closed && document.querySelector('#winNew').disabled && document.querySelector('#toast').textContent, 15000);
      ok('partida terminada: resultado fica, revanche desativada, aviso da saída', !!kept && /saiu|encerrada/.test(kept), kept);
    } else {
      const back = await until(A, () => __pac.SPD && !__pac.SPD.net && document.querySelector('#toast').textContent, 15000);
      ok('saída do outro avisada e volta ao robô', !!back && /saiu|caiu/.test(back), back);
    }
  } finally { await browser.close(); }
  const fails = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - fails} passaram, ${fails} falharam`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

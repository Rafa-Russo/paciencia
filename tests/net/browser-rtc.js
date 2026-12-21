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
      await p.goto(URL); await sleep(400);
    }
    // nomes: B usa um nome com HTML para provar que nada vira marcação
    await A.evaluate(() => { __pac.prefs.mpName = 'Ana'; __pac.openMp(); });
    await B.evaluate(() => { __pac.prefs.mpName = '<img src=x onerror=alert(1)>Bia'; __pac.openMp(); });
    ok('painel abre com as quatro opções', await A.evaluate(() => document.querySelectorAll('#mpBody .opt').length === 4));
    ok('modo perto desativado fora do Android', await A.evaluate(() => document.querySelectorAll('#mpBody .opt[disabled]').length === 2));

    await clickText(A, 'Criar convite');
    const offer = await until(A, () => { const t = document.querySelector('#mpBody textarea[readonly]'); return t && t.value; }, 15000);
    ok('convite gerado', !!offer && /^PAC1\./.test(offer), String(offer).slice(0, 30));
    ok('convite cabe numa mensagem', offer && offer.length < 2500, offer && offer.length);

    await clickText(B, 'Tenho um convite');
    await B.evaluate(t => { document.querySelector('#mpBody textarea').value = 'Bora jogar Speed? ...\n\n' + t; }, offer);
    await clickText(B, 'Continuar');
    const answer = await until(B, () => { const t = document.querySelector('#mpBody textarea[readonly]'); return t && t.value; }, 15000);
    ok('resposta gerada', !!answer && /^PAC1\./.test(answer));

    // anfitrião cola primeiro um lixo (não deve matar o convite) e depois a resposta certa
    await A.evaluate(() => { document.querySelectorAll('#mpBody textarea')[1].value = 'qualquer coisa'; });
    await clickText(A, 'Conectar'); await sleep(300);
    ok('resposta inválida não derruba o convite', await A.evaluate(() => __pac.MPX && __pac.MPX.phase === 'inviting'));
    await A.evaluate(t => { document.querySelectorAll('#mpBody textarea')[1].value = t; }, answer);
    await clickText(A, 'Conectar');

    const sasA = await until(A, () => __pac.mpState === 'sas' && [...document.querySelectorAll('#mpBody .sas span')].map(s => s.textContent).join(''), 25000);
    const sasB = await until(B, () => __pac.mpState === 'sas' && [...document.querySelectorAll('#mpBody .sas span')].map(s => s.textContent).join(''), 5000);
    ok('WebRTC conectou e os dois veem emojis', !!sasA && !!sasB, `${sasA} / ${sasB}`);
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

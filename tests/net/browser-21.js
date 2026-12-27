/* 21 a dois de ponta a ponta no Chrome: dois "celulares", WebRTC real, convite, emojis, partida inteira, tempo, revanche e queda.
   Uso: npm i --no-save puppeteer-core && node tests/net/browser-21.js [pasta para as capturas] */
'use strict';
const path = require('path');
let puppeteer;
try { puppeteer = require('puppeteer-core'); } catch (e) { puppeteer = require(process.env.PUPPETEER_PATH || '/tmp/pt/node_modules/puppeteer-core'); }
const URL = 'file://' + path.join(__dirname, '..', '..', 'www', 'index.html') + '#fresh', DIR = process.argv[2];
const out = []; const ok = (n, c, x) => { out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + JSON.stringify(x === undefined ? '' : x))); console.log(out[out.length - 1]); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (p, fn, ms = 20000, a) => { const t = Date.now(); for (;;) { const v = await p.evaluate(fn, a).catch(() => null); if (v) return v; if (Date.now() - t > ms) return null; await sleep(60); } };
const click = (p, t, box = '#sheetMp') => p.evaluate((t, box) => { const b = [...document.querySelectorAll(box + ' button:not(:disabled)')].find(x => x.textContent.includes(t)); if (!b) return false; b.click(); return true; }, t, box);
const shot = (p, n) => DIR && p.screenshot({ path: path.join(DIR, n + '.png') });
(async () => {
  const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] });
  try {
    const pages = [];
    for (const n of ['A', 'B']) {
      const p = await (await br.createBrowserContext()).newPage(); pages.push(p);
      p.on('pageerror', e => ok('sem erro de JS em ' + n, false, e.message));
      await p.setViewport({ width: 390, height: 800, deviceScaleFactor: 2 });
      await p.evaluateOnNewDocument(() => { window.__shared = []; navigator.share = async o => { window.__shared.push(o.text); }; });
      await p.goto(URL); await sleep(300);
    }
    const [A, B] = pages;
    await A.evaluate(() => { __pac.prefs.mpName = 'Ana'; __pac.requestNew('bjmp'); });
    await B.evaluate(() => { __pac.prefs.mpName = '<b>Bia'; });
    ok('menu diz que é o 21', await A.evaluate(() => document.querySelector('#mpTitle').textContent === '21 a dois' && /15 segundos/.test(document.querySelector('#mpBody').textContent)));
    await shot(A, 'n0');
    await click(A, 'Chamar pelo WhatsApp');
    const inv = await until(A, () => window.__shared[0]); ok('convite fala do 21', /^Bora jogar 21\?/.test(inv || ''), inv);
    const u = m => 'paciencia://j/' + /#(PAC1\.[\w-]+)\.z$/.exec(m)[1];
    await B.evaluate(x => __pac.mpOpenLink(x), u(inv)); await until(B, () => __pac.mpState === 'ask'); await click(B, 'Entrar');
    await A.evaluate(x => __pac.mpOpenLink(x), u(await until(B, () => window.__shared[0])));
    const sas = p => until(p, () => __pac.mpState === 'sas' && document.querySelector('#mpTitle').textContent + [...document.querySelectorAll('.sas span')].map(s => s.textContent).join(''));
    const sa = await sas(A), sb = await sas(B); ok('quem entra descobre o jogo e vê os mesmos emojis', sa && sa === sb && sa.startsWith('21 a dois'), [sa, sb]);
    await click(A, 'São iguais'); await click(B, 'São iguais');
    const bet = p => until(p, () => __pac.TN && __pac.TN.ctl.phase === 'bet' && !__pac.TN.ctl.bets[__pac.TN.ctl.me]);
    ok('mesa abre nos dois', await bet(A) && await bet(B));
    ok('nome do outro entra como texto', await A.evaluate(() => !document.querySelector('#bjBoard .who *') && document.querySelector('#bjBoard .who').textContent.startsWith('<b>Bia')));
    await sleep(250); await shot(A, 'n1');
    await A.evaluate(() => document.querySelectorAll('#bjBoard .chip')[2].click()); await click(A, 'Apostar', '#bjBoard'); await sleep(200);
    ok('avisa que espera o outro apostar', await A.evaluate(() => /Esperando .*apostar/.test(document.querySelector('#bjBoard .note').textContent) && !document.querySelector('#bjBoard .ctl button')));
    ok('B vê a aposta de A', await B.evaluate(() => /apostou 150/.test(document.querySelector('#bjBoard .who').textContent)));
    const table = p => p.evaluate(() => JSON.stringify(__pac.TN.ctl.seats.map(s => [s.bank, s.shoe, s.dealer])));
    let hands = 0, same = true, peek = 0, domBad = 0, shots = { play: 0, wait: 0, done: 0 };
    const act = p => p.evaluate(() => {
      const P = __pac, c = P.TN && P.TN.ctl; if (!c) return '';
      const b = t => [...document.querySelectorAll('#bjBoard .ctl button:not(:disabled)')].find(x => x.textContent.startsWith(t));
      if (c.phase === 'bet') { const x = b('Apostar'); if (x) x.click(); }
      else if (c.can().stand) { const a = TwentyOne.advice(c.mine, Estrategia21.best), x = document.querySelector(`#bjBoard [data-act=${a}]:not(:disabled)`); if (x) x.click(); }
      return c.phase;
    });
    const over = p => p.evaluate(() => !!__pac.TN && __pac.TN.ctl.phase === 'over');
    for (let i = 0, r = 0; i < 1500 && !(await over(A) && await over(B)); i++) {
      const f = await A.evaluate(() => { const c = __pac.TN.ctl, s = c.mine; const n = s.hands.reduce((a, h) => a + h.cards.length, 0) + c.theirs.hands.reduce((a, h) => a + h.cards.length, 0) + (s.dealer.length === 1 ? 2 : s.dealer.length); return { ph: c.phase, mine: s.phase, pend: !!c.pending, r: c.round, n, dom: document.querySelectorAll('#bjBoard .card').length, closed: document.querySelectorAll('#bjBoard .card.down').length, d: s.dealer.length }; });
      if (f.ph === 'play' && f.d !== 1) peek++;
      if (f.ph === 'play' && !f.pend && f.dom !== f.n) domBad++;
      if (f.ph === 'play' && f.mine === 'play' && !shots.play++) { await sleep(900); await shot(A, 'n2'); }
      if (f.ph === 'play' && f.mine === 'wait' && !shots.wait++) await shot(A, 'n3');
      if (f.ph === 'done' && !shots.done++) { await sleep(2300); await shot(A, 'n4'); }
      if (f.ph === 'done' && r !== f.r && await B.evaluate(() => __pac.TN.ctl.phase === 'done')) { r = f.r; hands++; if (await table(A) !== await table(B)) same = false; }
      await act(A); if (i % 2) await act(B); await sleep(40);
    }
    ok(`partida inteira pelos botões (${hands} mãos conferidas), mesas sempre iguais`, same && hands >= 1 && await over(A) && await over(B), { hands, same });
    ok('banca só ganha a 2ª carta no fim, e a tela mostra todas as cartas', !peek && !domBad, { peek, domBad });
    const t = p => until(p, () => document.querySelector('#win.on.net') && document.querySelector('#win h2').textContent, 8000);
    const ta = await t(A), tb = await t(B), won = x => /^Você venceu/.test(x) ? 1 : /^Empate/.test(x) ? 0 : -1; ok(`resultado combina: "${ta}" × "${tb}"`, ta && tb && won(ta) === -won(tb)); await shot(A, 'n5');
    await click(A, 'Revanche', '#win'); await until(B, () => __pac.TN.ctl.wantAgain[__pac.TN.ctl.them]); await click(B, 'Revanche', '#win');
    ok('revanche recomeça com 1.000', await bet(A) && await bet(B) && await A.evaluate(() => __pac.TN.ctl.hand === 1 && document.querySelector('#time').textContent === '1.000' && !document.querySelector('#win.on')));
    const t0 = Date.now(); await click(A, 'Apostar', '#bjBoard');
    ok('quem não aposta em 15 s aposta sozinho', await until(A, () => __pac.TN.ctl.bets[1] === 50 || __pac.TN.ctl.phase !== 'bet', 20000) && Date.now() - t0 > 12000, Date.now() - t0);
    ok('com o menu aberto o tempo continua', await A.evaluate(async () => { document.querySelector('#sheetCfg').classList.add('on'); const a = __pac.TN.ctl.now(); await new Promise(r => setTimeout(r, 200)); document.querySelector('#sheetCfg').classList.remove('on'); return __pac.TN.ctl.now() > a && !__pac.TN.closed; }));
    ok('pedir outro jogo pergunta antes de sair', await A.evaluate(() => { __pac.requestNew('k1'); const on = document.querySelector('#modal').classList.contains('on'); document.querySelector('#modalNo').click(); return on && !!__pac.TN; }));
    await B.evaluate(() => __pac.leaveNet());
    ok('saída no meio: A vê a partida interrompida', await until(A, () => /interrompida/.test(document.querySelector('#win h2').textContent) && /saiu/.test(document.querySelector('#winStats').textContent), 15000)); await shot(A, 'n6');
    await click(A, 'Sair', '#win');
    ok('sair volta ao 21 sozinho, com o saldo separado', await A.evaluate(() => !__pac.TN && !!__pac.TO && __pac.TO.s.bank === 1000 && document.querySelector('#timeLbl').textContent === 'FICHAS' && !document.querySelector('#bjBoard.net')) && await B.evaluate(() => !!__pac.TO));
  } finally { await br.close(); }
  const f = out.filter(l => l.startsWith('FAIL')).length; console.log(`\n${out.length - f} passaram, ${f} falharam`); process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

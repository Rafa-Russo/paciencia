/* Versão web de ponta a ponta no Chrome: site montado, offline, atualização, links de convite e partida entre dois navegadores.
   Uso: cd worker && npx wrangler dev --var ALLOWED_ORIGINS:http://localhost:8123 --var SITE:http://localhost:8123/paciencia/      (em outro terminal)
        node tests/web.js      (precisa de puppeteer-core e google-chrome) */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), { execFileSync } = require('child_process');
let puppeteer;
try { puppeteer = require('puppeteer-core'); } catch (e) { puppeteer = require(process.env.PUPPETEER_PATH || '/tmp/pt/node_modules/puppeteer-core'); }
const root = path.join(__dirname, '..'), { build, serve } = require('../tools/build-web.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacw-')), src = path.join(tmp, 'www'), out = path.join(tmp, 'site'), BASE = 'http://localhost:8123/paciencia/', BOXU = 'http://localhost:8787';
fs.cpSync(path.join(root, 'www'), src, { recursive: true });
execFileSync('node', [path.join(root, 'tools', 'set-box-url.js'), 'http://localhost:8787', src]);
build(out, src);
const PHONE = 'Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + JSON.stringify(x))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (p, fn, ms = 20000) => { const t = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t > ms) return null; await sleep(100); } };
const click = (p, t) => p.evaluate(x => { const b = [...document.querySelectorAll('#sheetMp button')].find(e => e.textContent.includes(x)); if (b) b.click(); return !!b; }, t);
(async () => {
  let srv = await serve(out, 8123, '/paciencia/');
  const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = async (ctx, url = BASE, o = {}) => {
    const p = await ctx.newPage(); p.intents = [];
    p.on('pageerror', e => ok('sem erro de JS', false, e.message));
    p.on('console', m => { if (/Content Security|CORS|manifest/i.test(m.text())) ok('CSP, CORS e manifest', false, m.text()); });
    const cdp = await p.createCDPSession(); await cdp.send('Page.enable'); await cdp.send('Network.enable');
    cdp.on('Page.frameRequestedNavigation', e => { if (e.url.startsWith('intent:')) p.intents.push(e.url); });
    if (o.ua) await p.setUserAgent(o.ua);
    await p.setViewport(o.view || { width: 390, height: 800 });
    await p.evaluateOnNewDocument(() => { window.__shared = []; navigator.share = async s => { window.__shared.push(s.text); }; });
    await p.goto(url); await until(p, o.entry ? () => !!document.querySelector('#web') : () => !!window.__pac); return p;
  };
  try {
    /* site, instalação e offline */
    let ctx = await br.createBrowserContext(), p = await page(ctx);
    ok('abre com cartas na mesa', await until(p, () => document.querySelectorAll('#board .card').length === 52));
    ok('versão do package.json', await p.evaluate(v => window.APP_VERSION === v, require('../package.json').version));
    ok('modo perto não aparece na web', await p.evaluate(() => { __pac.openMp(); const t = [...document.querySelectorAll('#mpBody .opt')].map(x => x.textContent).join('|'); __pac.closeMp(); return /WhatsApp/.test(t) && !/perto/.test(t); }));
    const cdp = await p.createCDPSession(), man = await cdp.send('Page.getAppManifest');
    ok('manifest válido', man.url && !man.errors.length, man.errors);
    const inst = await cdp.send('Page.getInstallabilityErrors'); ok('instalável', !inst.installabilityErrors.filter(e => e.errorId !== 'in-incognito').length, inst.installabilityErrors);
    await until(p, () => navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller));
    await p.evaluate(() => { __pac.startVariant('fc', { seed: 7, noAnim: true }); }); await sleep(300);
    await new Promise(r => { srv.close(r); srv.closeAllConnections(); });
    await p.reload(); ok('recarrega sem internet, com o jogo salvo', await until(p, () => window.__pac && document.querySelectorAll('#board .card').length === 52 && /FreeCell/.test(document.querySelector('#gname').textContent), 5000));
    const p2 = await page(ctx, BASE + 'index.html'); ok('index.html também abre offline', await until(p2, () => !!window.__pac, 3000)); await p2.close();
    /* atualização: nova versão entra na abertura seguinte */
    fs.appendFileSync(path.join(src, 'app.js'), '\nwindow.__novo = 1;\n'); build(out, src); srv = await serve(out, 8123, '/paciencia/');
    await p.goto('about:blank'); await p.goto(BASE);
    ok('versão nova não troca no meio', await p.evaluate(() => !window.__novo));
    await until(p, () => navigator.serviceWorker.getRegistration().then(r => !!r.waiting), 8000);
    await p.goto('about:blank'); await p.goto(BASE); ok('versão nova entra na abertura seguinte', await until(p, () => window.__novo === 1, 8000));
    ok('cache antigo removido', await until(p, () => caches.keys().then(k => k.length === 1)));
    await ctx.close();

    /* telas grandes */
    ctx = await br.createBrowserContext();
    for (const [n, w, h] of [['desktop', 1440, 900], ['deitado', 844, 390], ['tablet', 820, 1180]]) { const q = await page(ctx, BASE + '#seed=5&noanim', { view: { width: w, height: h } }); await sleep(300); 
      ok(`${n}: cartas inteiras dentro da mesa`, await q.evaluate(() => { const b = document.querySelector('#board').getBoundingClientRect(); return [...document.querySelectorAll('#board .card')].every(c => { const r = c.getBoundingClientRect(); return r.bottom <= b.bottom + 1 && r.right <= b.right + 1 && r.left >= b.left - 1; }); }));
      await q.screenshot({ path: `/tmp/w-${n}.png` });
      if (n === 'deitado') for (const v of ['s4', 'fc', 'speed']) { await q.evaluate(x => (x === 'speed' ? __pac.startSpeed() : __pac.startVariant(x, { seed: 5, noAnim: true })), v); await sleep(500); await q.screenshot({ path: `/tmp/w-d-${v}.png` }); }
       await q.close(); }
    await ctx.close();

    /* partida entre dois navegadores, por link */
    const cA = await br.createBrowserContext(), cB = await br.createBrowserContext();
    const A = await page(cA); await A.evaluate(() => { __pac.prefs.mpName = 'Ana'; __pac.openMp(); }); await click(A, 'Chamar pelo WhatsApp');
    const inv = await until(A, () => window.__shared[0]), url = /http\S+$/.exec(inv)[0]; ok('convite aponta para o endereço que abre o app', url.startsWith(BOXU + '/j#PAC1.'), url.slice(0, 60));
    const B = await page(cB, url);
    ok('link pergunta antes de entrar e some do endereço', await until(B, () => __pac.mpState === 'ask' && !location.hash && !__pac.MPX)); await B.screenshot({ path: '/tmp/w-ask.png' });
    ok('no computador não oferece o app', await B.evaluate(() => !document.querySelector('#mpBody').textContent.includes('Abrir no app')));
    await click(B, 'Entrar');
    const sas = () => __pac.mpState === 'sas' && document.querySelector('#mpBody .sas').textContent, a = await until(A, sas), b = await until(B, sas);
    ok('conectou pelo link, emojis iguais', a && a === b, [a, b]);
    await click(A, 'São iguais'); await click(B, 'São iguais');
    const play = () => __pac.SPD && __pac.SPD.net && __pac.SPD.ctl.phase === 'play'; ok('partida começou nos dois', await until(A, play) && await until(B, play));
    await cA.close(); await cB.close();

    /* Android sem abrir direto no app: página de entrada, com o app primeiro */
    ctx = await br.createBrowserContext(); const D = await page(ctx, url, { ua: PHONE, entry: true }); await sleep(400);
    ok('Android cai na página de entrada, que tenta abrir o app uma vez', D.url() === BASE + 'entrar.html' && D.intents.length === 1 && /^intent:\/\/j\/PAC1\.[\w-]+#Intent;scheme=paciencia;package=com\.russo\.paciencia;S\.browser_fallback_url=http[^;#]+;end$/.test(D.intents[0]), [D.url(), D.intents]);
    ok('e oferece os dois caminhos', await D.evaluate(() => document.querySelector('h1').textContent === 'Te chamaram para jogar' && document.querySelector('#app').href.startsWith('intent://j/PAC1.') && !!document.querySelector('#web'))); await D.screenshot({ path: '/tmp/w-android.png' });
    const fb = decodeURIComponent(/fallback_url=([^;]+)/.exec(D.intents[0] || '')?.[1] || ''), F = await page(ctx, fb, { ua: PHONE, entry: true }); await sleep(400);
    ok('volta sem o app: a mesma página, sem tentar de novo', F.intents.length === 0 && await F.evaluate(() => !document.querySelector('main').hidden && !location.hash), F.url());
    await F.evaluate(() => document.querySelector('#web').click()); ok('continuar no navegador chega no convite, sem chamar o app', await until(F, () => window.__pac && __pac.mpState === 'ask' && !location.hash) && F.intents.length === 0);
    const FR = 'PAC3.' + 'A'.repeat(60), Q = await page(ctx, BOXU + '/j#' + FR + '.z', { ua: PHONE, entry: true }); ok('convite de amizade tem o próprio texto', await Q.evaluate(() => document.querySelector('h1').textContent) === 'Querem te adicionar como amigo');
    await ctx.close();

    /* quem já tinha o site guardado de uma versão antiga entra pela versão nova */
    ctx = await br.createBrowserContext(); const V = await page(ctx); await until(V, () => navigator.serviceWorker.controller !== undefined && navigator.serviceWorker.getRegistration().then(r => !!(r && r.active))); await V.close();
    fs.appendFileSync(path.join(src, 'app.js'), '\nwindow.__nova = true;\n'); build(out, src);
    const N = await page(ctx, url); ok('link abre a versão nova, não a guardada', await until(N, () => window.__nova && __pac.mpState === 'ask')); await ctx.close();

    /* caixa fora do ar: a resposta abre em outra aba e chega na aba do convite */
    const cX = await br.createBrowserContext(), cY = await br.createBrowserContext();
    const noBox = q => q.evaluateOnNewDocument(() => { const f = window.fetch; window.fetch = (u, o) => (/8787/.test(String(u)) ? Promise.reject(new TypeError('x')) : f(u, o)); });
    const X = await page(cX), Y = await page(cY); for (const q of [X, Y]) { await noBox(q); await q.reload(); await until(q, () => !!window.__pac); }
    await X.evaluate(() => __pac.openMp()); await click(X, 'Chamar pelo WhatsApp'); const i2 = /http\S+$/.exec(await until(X, () => window.__shared[0]))[0];
    await Y.goto(i2); await until(Y, () => __pac.mpState === 'ask'); await click(Y, 'Entrar'); const r2 = /http\S+$/.exec(await until(Y, () => window.__shared[0]))[0];
    const Z = await page(cX, r2); ok('aba da resposta manda voltar', await until(Z, () => __pac.mpState === 'elsewhere' && /outra aba/.test(document.querySelector('#mpBody').textContent)));
    const x = await until(X, sas), y = await until(Y, sas); ok('segundo link entre abas conecta', x && x === y, [x, y]);
    ok('resposta não fica guardada', await Z.evaluate(() => localStorage.getItem('pac2.answer') === null));
  } finally { await br.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(bad ? `\n${bad} falharam` : '\ntudo passou'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

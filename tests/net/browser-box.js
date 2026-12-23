/* Convite de um link só, de ponta a ponta: dois Chromes, WebRTC real, CSP de produção e o Worker de verdade rodando local.
   Uso: cd worker && npx wrangler dev --var ALLOWED_ORIGINS:http://localhost:8123
        node tests/net/browser-box.js   (precisa de puppeteer-core e google-chrome) */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), { execFileSync } = require('child_process');
let puppeteer;
try { puppeteer = require('puppeteer-core'); } catch (e) { puppeteer = require(process.env.PUPPETEER_PATH || '/tmp/pt/node_modules/puppeteer-core'); }
const root = path.join(__dirname, '..', '..'), WORKER = 'http://localhost:8787';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pac-')); fs.cpSync(path.join(root, 'www'), dir, { recursive: true });
execFileSync('node', [path.join(root, 'tools', 'set-box-url.js'), WORKER, dir]);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css' };
const srv = http.createServer((q, r) => { const f = path.join(dir, path.normalize(new URL(q.url, 'http://x').pathname)); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(d || ''); }); });
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + x)); };
const until = async (p, fn, ms = 20000) => { const t = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 100)); } };
const click = (p, t) => p.evaluate(x => { const b = [...document.querySelectorAll('#sheetMp button')].find(e => e.textContent.includes(x)); if (b) b.click(); return !!b; }, t);
(async () => {
  await new Promise(r => srv.listen(8123, r));
  const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  try {
    const pages = [];
    for (const n of ['Ana', 'Bia']) {
      const p = await (await br.createBrowserContext()).newPage(); pages.push(p);
      p.on('pageerror', e => ok('sem erro de JS', false, e.message));
      p.on('console', m => { if (/Content Security|CORS/.test(m.text())) ok('CSP e CORS', false, m.text()); });
      await p.setViewport({ width: 390, height: 800 });
      await p.evaluateOnNewDocument(() => { window.__shared = []; navigator.share = async o => { window.__shared.push(o.text); }; });
      await p.goto('http://localhost:8123/index.html#fresh&noanim'); await until(p, () => !!window.__pac);
      await p.evaluate(x => { __pac.prefs.mpName = x; }, n);
    }
    const [A, B] = pages;
    await A.evaluate(() => __pac.openMp()); await click(A, 'Chamar pelo WhatsApp');
    const inv = await until(A, () => window.__shared[0]);
    ok('convite criado com caixa', await A.evaluate(() => __pac.MPX.oneLink)); await A.screenshot({ path: '/tmp/b-invite.png' });
    const u = 'paciencia://j/' + /#(PAC1\.[\w-]+)\.z/.exec(inv)[1];
    await B.evaluate(x => __pac.mpOpenLink(x), u); await until(B, () => __pac.mpState === 'ask'); await B.screenshot({ path: '/tmp/b-ask.png' });
    const t0 = Date.now(); await click(B, 'Entrar');
    if (await until(B, () => __pac.mpState === 'joined', 12000)) await B.screenshot({ path: '/tmp/b-joined.png' });
    const sas = () => __pac.mpState === 'sas' && [...document.querySelectorAll('#mpBody .sas span')].map(s => s.textContent).join('');
    const a = await until(A, sas), b = await until(B, sas);
    ok(`conectou sem segundo link em ${((Date.now() - t0) / 1000).toFixed(1)} s, emojis iguais`, a && a === b, a + '/' + b);
    ok('convidado não precisou compartilhar nada', await B.evaluate(() => window.__shared.length === 0));
    await click(A, 'São iguais'); await click(B, 'São iguais');
    const play = () => __pac.SPD && __pac.SPD.net && __pac.SPD.ctl.phase === 'play';
    ok('partida começou nos dois', await until(A, play) && await until(B, play));
  } finally { await br.close(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

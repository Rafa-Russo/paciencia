/* Monta a versão web em dist-web/: www/ (o jogo, igual ao do APK) + web/ (o que só o navegador usa).
   Uso: npm run build:web            monta
        npm run web                  monta e abre em http://localhost:8080 */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');

function build(out = path.join(root, 'dist-web'), src = path.join(root, 'www')) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true, filter: f => !/[\\/]test\.(js|html)$/.test(f) });
  fs.cpSync(path.join(root, 'web'), out, { recursive: true });
  const version = require(path.join(root, 'package.json')).version;
  fs.writeFileSync(path.join(out, 'version.js'), `window.APP_VERSION='${version}';\n`);

  const html = path.join(out, 'index.html'), title = '<title>Paciência</title>';
  const s = fs.readFileSync(html, 'utf8');
  if (s.split(title).length !== 2) throw new Error('index.html sem o <title> esperado');
  const desc = 'Klondike, FreeCell, Spider e Speed. Sem anúncios, direto no navegador.', site = 'https://rafa-russo.github.io/paciencia/';
  fs.writeFileSync(html, s.replace(title, () => `${title}
<meta name="description" content="${desc}">
<meta name="referrer" content="no-referrer">
<meta property="og:title" content="Paciência">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${site}icon-512.png">
<meta property="og:url" content="${site}">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-192.png">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<script src="web.js"></script>`));

  const files = fs.readdirSync(out, { recursive: true }).map(f => f.split(path.sep).join('/')).filter(f => f !== 'sw.js' && !f.startsWith('entrar.') && fs.statSync(path.join(out, f)).isFile()).sort();
  const h = crypto.createHash('sha256');
  for (const f of files) h.update(f + '\0').update(fs.readFileSync(path.join(out, f)));
  const sw = path.join(out, 'sw.js'), list = files.map(f => (f === 'index.html' ? './' : f));
  h.update(fs.readFileSync(sw));
  fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace('__VERSION__', h.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(list)));
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  return out;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
/** Servidor local só para testes. base imita o endereço do GitHub Pages. */
function serve(dir, port, base = '/') {
  return new Promise(r => {
    const s = require('http').createServer((q, a) => {
      const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      const f = p.startsWith(base) ? path.join(dir, path.normalize('/' + (p.slice(base.length) || 'index.html'))) : '';
      fs.readFile(f, (e, d) => { a.writeHead(e ? 404 : 200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); a.end(e ? '' : d); });
    }).listen(port, () => r(s));
  });
}
module.exports = { build, serve };
if (require.main === module) {
  const out = build();
  console.log('Versão web em ' + path.relative(process.cwd(), out));
  if (process.argv[2] === 'serve') serve(out, 8080).then(() => console.log('Abra http://localhost:8080 (Ctrl+C para parar)'));
}

/* Liga o app à caixa de correio do convite. Uso: npm run box:url -- https://paciencia-caixa.SEU-NOME.workers.dev
   Sem endereço ("off"), desliga. Troca o www/net/box-url.js e libera só esse endereço na CSP. */
'use strict';
const fs = require('fs'), path = require('path');
const arg = process.argv[2], www = path.resolve(process.argv[3] || path.join(__dirname, '..', 'www'));
let url = '';
if (arg !== 'off') {
  try { url = new URL(arg).origin; } catch (e) { /* cai na checagem */ }
  if (!/^https:\/\/[a-z0-9.-]+$/.test(url) && !/^http:\/\/localhost:\d+$/.test(url)) { console.error('Endereço inválido. Exemplo: https://paciencia-caixa.seu-nome.workers.dev (ou "off").'); process.exit(1); }
}
const js = path.join(www, 'net', 'box-url.js'), html = path.join(www, 'index.html');
const a = fs.readFileSync(js, 'utf8'), b = fs.readFileSync(html, 'utf8');
const a2 = a.replace(/window\.PAC_BOX_URL = '[^']*';/, () => `window.PAC_BOX_URL = '${url}';`);
const b2 = b.replace(/connect-src 'self' https:\/\/api\.github\.com[^;]*;/, () => `connect-src 'self' https://api.github.com${url ? ' ' + url : ''};`);
if (!a2.includes(`'${url}'`) || !/connect-src 'self' https:\/\/api\.github\.com/.test(b2)) { console.error('Não achei onde trocar o endereço.'); process.exit(1); }
fs.writeFileSync(js, a2); fs.writeFileSync(html, b2);
// o app só abre sozinho os convites deste endereço
if (!process.argv[3] && /^https:/.test(url)) { const mf = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), x = fs.readFileSync(mf, 'utf8'), y = x.replace(/(android:scheme="https" android:host=")[^"]*/, (t, h) => h + new URL(url).hostname); fs.writeFileSync(mf, y); }
console.log(url ? `Caixa ligada: ${url}` : 'Caixa desligada: o convite usa os dois links.');

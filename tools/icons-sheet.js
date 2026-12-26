/* Gera docs/img/icones.jpg: todos os ícones dos jogos, nos dois estilos (regras em docs/icones.md).
   Uso: npm run icons:sheet   (precisa do Google Chrome e do ImageMagick, comando "convert") */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icones-'));
const symbols = /<svg width="0"[\s\S]*?<\/svg>/.exec(fs.readFileSync(path.join(root, 'www/index.html'), 'utf8'))[0];
const window = {};
new Function('window', fs.readFileSync(path.join(root, 'www/icons.js'), 'utf8'))(window);
const { STYLES, svg } = window.GameIcons, games = Object.keys(STYLES.carta.draw);
const NAMES = { freecell: 'FreeCell' }, name = g => NAMES[g] || g[0].toUpperCase() + g.slice(1);
const rows = Object.entries(STYLES).map(([id, st]) => `<span class="l">${st.name}</span>${games.map(g => svg(id, g)).join('')}`).join('');
fs.writeFileSync(path.join(dir, 'i.html'), `<!DOCTYPE html><meta charset="utf-8"><style>
body{margin:0;background:#1b1e25;color:#f2ead8;font:600 17px system-ui}
#g{display:grid;grid-template-columns:90px repeat(${games.length},150px);gap:14px 18px;padding:22px;align-items:center;text-align:center}
.l{text-align:left}.gicon{display:block;width:150px;height:161px;border-radius:18px}</style>${symbols}<div id="g"><span></span>${games.map(g => `<span>${name(g)}</span>`).join('')}${rows}</div>`);
const png = path.join(dir, 'i.png');
execFileSync('google-chrome', ['--headless=new', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${134 + games.length * 168},420`, `--screenshot=${png}`, 'file://' + path.join(dir, 'i.html')], { stdio: 'ignore' });
execFileSync('convert', [png, '-resize', '1000x', '-quality', '88', path.join(root, 'docs/img/icones.jpg')]);
fs.rmSync(dir, { recursive: true });
console.log('docs/img/icones.jpg atualizado');

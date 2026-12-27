/* Artes da mesa do 21: cartas de jogada, medalhões, faixa de resultado e fichas. SVG escrito em código, sem imagem externa.
   Estilo em docs/21.md. Os naipes são os símbolos #sS... e o dourado é o gradiente #gold21, os dois do index.html. */
(function () {
  'use strict';
  const PAPER = '#fcf6e8', INK = '#14161c', GOLD = 'url(#gold21)', GOLD1 = '#f3c55e', GOLD2 = '#c98620';
  const ACT = {
    hit: { c: '#1f6b45', l: '#2f8f60' }, stand: { c: '#b3262e', l: '#cf3f43' },
    double: { c: '#a8680f', l: '#d9942a' }, split: { c: '#1d4377', l: '#2f63a5' },
  };
  const CHIP = { 10: '#2f6fb5', 50: '#b3262e', 100: '#1f6b45', 500: '#5a3fa0' };
  let uid = 0;
  const suit = (s, x, y, w, fill) => `<use href="#s${s}" x="${x}" y="${y}" width="${w}" height="${w}" fill="${fill}"/>`;
  const rays = (x, y, r, color, op) => `<g opacity="${op}" fill="${color}">${Array.from({ length: 20 }, (_, i) => `<path d="M${x} ${y}l-${r * .1} -${r}h${r * .2}z" transform="rotate(${i * 18} ${x} ${y})"/>`).join('')}</g>`;
  /** Moldura com os cantos recortados, a m da borda. */
  const notch = (w, h, m, n) => `M${m + n} ${m}H${w - m - n}Q${w - m - n} ${m + n} ${w - m} ${m + n}V${h - m - n}Q${w - m - n} ${h - m - n} ${w - m - n} ${h - m}H${m + n}Q${m + n} ${h - m - n} ${m} ${h - m - n}V${m + n}Q${m + n} ${m + n} ${m + n} ${m}Z`;

  const edge = '<rect x="-8" y="-48" width="16" height="13" fill="' + PAPER + '"/>';
  /** Ficha de 100 x 100 centrada em (0, 0). text: valor; sem ele, o naipe. */
  const chipG = (color, text, s) => `<circle r="48" fill="${color}"/>${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<g transform="rotate(${i * 45})">${edge}</g>`).join('')}`
    + (text ? `<circle r="33" fill="none" stroke="${PAPER}" stroke-width="2" opacity=".75"/><text y="10.5" text-anchor="middle" font-size="29" font-weight="800" fill="#fff">${text}</text>`
      : `<circle r="32" fill="${PAPER}"/>${suit(s || 'S', -17, -18, 34, color)}`);
  const chip = (value, plain) => `<svg viewBox="-50 -50 100 100" aria-hidden="true">${chipG(CHIP[value], plain ? '' : String(value))}</svg>`;
  const at = (x, y, r, g) => `<g transform="translate(${x} ${y}) scale(${r / 50})">${g}</g>`;
  const card = (x, y, w, rot, s, color, line) => `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="${-w / 2}" y="${-w * .7}" width="${w}" height="${w * 1.4}" rx="${w * .12}" fill="${PAPER}" stroke="${line}"/>${suit(s, -9, -9, 18, color)}${suit(s, -w / 2 + 2.5, -w * .7 + 3, 7, color)}</g>`;

  /* desenho de cada jogada, em 80 x 84 */
  const DRAW = {
    hit: c => [6, 3, 0].map(d => `<rect x="${19 + d * .3}" y="${50 + d}" width="42" height="30" rx="4" fill="${PAPER}" stroke="${c}" stroke-width="1.3"/>`).join('')
      + `<rect x="22.5" y="53.5" width="35" height="23" rx="2" fill="none" stroke="${c}" stroke-width="1.4"/><path d="M22.5 65L31.2 53.5L40 65L48.8 53.5L57.5 65L48.8 76.5L40 65L31.2 76.5Z" fill="${c}" fill-opacity=".85"/>`
      + card(42, 33, 33, 9, 'S', c, c) + `<path d="M14 40V20M7.5 27L14 19.5L20.5 27" fill="none" stroke="${GOLD1}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
    stand: c => `<g transform="translate(40 42)"><path d="M-15 20H15V44H-15Z" fill="${GOLD1}"/><path d="M-15 27H15M-15 32H15" stroke="${GOLD2}" stroke-width="2"/>`
      + `<path d="M-16 -8V12C-16 22 -9 27 0 27C10 27 16 20 18 12L26 -6C27.5 -11 21.5 -14 18.5 -10L13.5 -1V-25C13.5 -31 6 -31 6 -25V-32C6 -38 -1.5 -38 -1.5 -32V-27C-1.5 -33 -9 -33 -9 -27V-18C-9 -24 -16 -24 -16 -18Z" fill="${PAPER}" stroke="${c}" stroke-width="1.6" stroke-linejoin="round"/>`
      + `<path d="M6 -25V-4M-1.5 -27V-4M-9 -18V-3" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/>${suit('H', -8, 5, 13, c)}</g>`,
    double: c => at(27, 30, 19.5, chipG('#b3262e', '', 'D')) + `<circle cx="53" cy="55" r="21.5" fill="${c}"/>` + at(53, 55, 19.5, chipG('#1f6b45', '', 'S'))
      + `<path d="M61 13V27M54 20H68" stroke="${PAPER}" stroke-width="4.2" stroke-linecap="round"/>`,
    split: c => card(22, 45, 31, -13, 'H', '#b3262e', c) + card(58, 45, 31, 13, 'H', '#b3262e', c)
      + `<path d="M45 4L35 33H43L34 80L50 41H41.5L51 4Z" fill="${GOLD1}" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`,
  };
  /** Carta de jogada, 100 x 142. */
  function action(kind, name) {
    const id = 'a21' + (++uid), { c, l } = ACT[kind];
    return `<svg viewBox="0 0 100 142" aria-hidden="true"><clipPath id="${id}"><rect width="100" height="142" rx="11"/></clipPath><g clip-path="url(#${id})"><rect width="100" height="142" fill="${c}"/>${rays(50, 58, 130, l, .75)}</g>`
      + `<g transform="translate(3 10) scale(1.18)">${DRAW[kind](c)}</g><path d="M0 109H100V131Q100 142 89 142H11Q0 142 0 131Z" fill="${INK}"/><path d="M0 109H100" stroke="${GOLD}" stroke-width="2"/>`
      + `<path d="M8 104V20Q20 20 20 8H80Q80 20 92 20V104" fill="none" stroke="${GOLD}" stroke-width="1.2"/><rect x="1.3" y="1.3" width="97.4" height="139.4" rx="10" fill="none" stroke="${GOLD}" stroke-width="2.6"/>`
      + `<text x="50" y="132.3" text-anchor="middle" font-size="18.5" font-weight="800" fill="#f7d88c">${name}</text></svg>`;
  }
  /** Fundo de um botão largo, no tamanho certo em pixels. kind: cor de uma das jogadas. */
  function wide(w, h, kind) {
    const id = 'w21' + (++uid), { c, l } = ACT[kind];
    return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><clipPath id="${id}"><rect width="${w}" height="${h}" rx="12"/></clipPath><g clip-path="url(#${id})"><rect width="${w}" height="${h}" fill="${c}"/>${rays(w / 2, h / 2, w, l, .6)}</g>`
      + `<rect x="1.3" y="1.3" width="${w - 2.6}" height="${h - 2.6}" rx="11" fill="none" stroke="${GOLD}" stroke-width="2.6"/><path d="${notch(w, h, 7, 8)}" fill="none" stroke="${GOLD}" stroke-width="1.1"/></svg>`;
  }
  /** Medalhão do total. O texto entra por cima, em HTML. */
  const medal = () => `<svg viewBox="-50 -50 100 100" aria-hidden="true"><circle r="50" fill="${GOLD}"/><circle class="m-in" r="47.5"/>${Array.from({ length: 32 }, (_, i) => `<circle cy="-43.8" r="2.1" fill="${GOLD}" transform="rotate(${i * 11.25})"/>`).join('')}<circle r="40" fill="${GOLD}"/><circle class="m-in m-mid" r="38"/><circle class="m-line" r="35" fill="none" stroke="${GOLD}" stroke-width="1.3"/></svg>`;
  /** Círculo da aposta, no meio da mesa. */
  const spot = () => `<svg viewBox="0 0 92 92" aria-hidden="true"><circle cx="46" cy="46" r="44" fill="${INK}"/><circle cx="46" cy="46" r="43" fill="none" stroke="${GOLD}" stroke-width="2"/><circle cx="46" cy="46" r="38" fill="none" stroke="${GOLD}" stroke-dasharray="2 4"/></svg>`;
  const RIBBON = { win: ['#b3262e', '#5e1117'], lose: ['#30343e', '#1b1e25'], push: ['#1d4377', '#0f2645'] };
  /** Faixa do resultado, 390 x 92. text entra escapado (só números e palavras nossas). */
  function ribbon(kind, text) {
    const [c, d] = RIBBON[kind], tail = 'M4 26L70 18V78L4 86L24 56Z M386 26L320 18V78L386 86L366 56Z';
    return `<svg viewBox="0 0 390 92" aria-hidden="true"><path d="${tail}" fill="${d}" stroke="${GOLD}" stroke-width="1.8"/><path d="M42 8Q195 -8 348 8V76Q195 60 42 76Z" fill="${c}" stroke="${GOLD}" stroke-width="2.5"/>`
      + `<path d="M48 15Q195 -1 342 15M48 69Q195 53 342 69" fill="none" stroke="${GOLD}" stroke-width="1.2"/><text x="195" y="${text.length > 13 ? 50 : 53}" text-anchor="middle" font-size="${text.length > 16 ? 29 : text.length > 13 ? 34 : 42}" font-weight="900" fill="${PAPER}">${text}</text></svg>`;
  }
  /** Raios dourados que saem do círculo da aposta. */
  const sun = () => `<svg viewBox="-300 -300 600 600" aria-hidden="true"><g stroke="#e2ad48" fill="none">${Array.from({ length: 36 }, (_, i) => `<path d="M0 -52V-${i % 3 ? 150 : 250}" transform="rotate(${i * 10})" stroke-width="${i % 3 ? 1 : 1.8}"/>`).join('')}</g></svg>`;
  /** Fichas que somam a aposta, da maior para a menor, no máximo max. */
  function stack(bet, max) {
    const out = []; for (const v of [500, 100, 50, 10]) while (bet >= v && out.length < max) { out.push(v); bet -= v; }
    return out;
  }
  window.Art21 = { action, wide, medal, spot, ribbon, sun, chip, stack };
})();

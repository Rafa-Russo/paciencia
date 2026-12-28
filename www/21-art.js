/* Fichas do 21 e do poker: SVG escrito em código, sem imagem externa. Os naipes são os símbolos #sS... do index.html. */
(function () {
  'use strict';
  const PAPER = '#fcf6e8', CHIP = { 10: '#2f6fb5', 50: '#b3262e', 100: '#1f6b45', 500: '#5a3fa0' };
  const suit = (s, x, y, w, fill) => `<use href="#s${s}" x="${x}" y="${y}" width="${w}" height="${w}" fill="${fill}"/>`;
  const edge = '<rect x="-8" y="-48" width="16" height="13" fill="' + PAPER + '"/>';
  /** Ficha de 100 x 100 centrada em (0, 0). text: valor; sem ele, o naipe. */
  const chipG = (color, text, s) => `<circle r="48" fill="${color}"/>${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<g transform="rotate(${i * 45})">${edge}</g>`).join('')}`
    + (text ? `<circle r="33" fill="none" stroke="${PAPER}" stroke-width="2" opacity=".75"/><text y="10.5" text-anchor="middle" font-size="29" font-weight="800" fill="#fff">${text}</text>`
      : `<circle r="32" fill="${PAPER}"/>${suit(s || 'S', -17, -18, 34, color)}`);
  const chip = (value, plain) => `<svg viewBox="-50 -50 100 100" aria-hidden="true">${chipG(CHIP[value], plain ? '' : String(value))}</svg>`;
  /** Fichas que somam a aposta, da maior para a menor, no máximo max. */
  function stack(bet, max) {
    const out = []; for (const v of [500, 100, 50, 10]) while (bet >= v && out.length < max) { out.push(v); bet -= v; }
    return out;
  }
  window.Art21 = { chip, stack };
})();

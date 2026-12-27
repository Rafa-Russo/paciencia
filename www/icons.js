/* Ícones dos jogos (menu "Novo jogo"). Dois estilos, escolhidos em Configurações: "carta" (padrão) e "emblema".
   Desenhos próprios em SVG, 108 x 116.
   Vai criar o ícone de um jogo novo? As regras de desenho e as cores estão em docs/icones.md.
   Os naipes vêm dos símbolos #sS, #sH, #sD e #sC do index.html. */
(function () {
  'use strict';
  const PAPER = '#fcf6e8', GOLD = '#f3c55e';
  const SPADE = 'M50 4C92 38 102 62 80 77C67 86 54 80 50 70C51 84 57 92 66 97L34 97C43 92 49 84 50 70C46 80 33 86 20 77C-2 62 8 38 50 4Z';
  let uid = 0;
  const wrap = (g, fit = 'meet') => `<svg class="gicon" viewBox="0 0 108 116" preserveAspectRatio="xMidYMid ${fit}" aria-hidden="true">${g}</svg>`;
  const suit = (s, x, y, w, fill) => `<use href="#s${s}" x="${x}" y="${y}" width="${w}" height="${w}" fill="${fill}"/>`;
  const twice = g => g + `<g transform="rotate(180 54 58)">${g}</g>`;      // espelhado, como nas figuras do baralho

  /** A aranha é o naipe de espadas com oito pernas. thread: pendurada no fio. */
  function spider(x, y, k, fill, eye, thread) {
    const legs = '<path d="M11 -4C22 -12 27 -20 27 -35M15 3C28 0 38 -6 42 -20M15 9C28 8 38 14 41 28M10 14C20 17 26 26 25 41"/>';
    return `<g transform="translate(${x} ${y}) scale(${k})"><g fill="none" stroke="${fill}" stroke-width="3.4" stroke-linecap="round">`
      + (thread ? '<path d="M0 -22V-120" stroke-width="1.6"/>' : '') + legs + `<g transform="scale(-1 1)">${legs}</g></g>`
      + `<path transform="translate(-22 -24) scale(.44 .46)" d="${SPADE}" fill="${fill}"/><circle cx="-5" cy="6" r="2.3" fill="${eye}"/><circle cx="5" cy="6" r="2.3" fill="${eye}"/></g>`;
  }
  function web(color) {
    const n = 12, at = (r, i) => [54 + r * Math.cos(i * Math.PI / 6), 58 + r * Math.sin(i * Math.PI / 6)].map(v => v.toFixed(1)).join(' ');
    let d = '';
    for (let i = 0; i < n; i++) d += `M54 58L${at(70, i)}`;
    for (const r of [17, 29, 41, 54]) for (let i = 0; i < n; i++) d += `M${at(r, i)}Q${at(r * .86, i + .5)} ${at(r, i + 1)}`;
    return `<path d="${d}" fill="none" stroke="${color}"/>`;
  }

  /** Ficha de aposta com o naipe no meio. */
  function chip(x, y, r, body, mark, ink) {
    const marks = Array.from({ length: 8 }, (_, i) => `<rect x="-${r * .16}" y="-${r}" width="${r * .32}" height="${r * .27}" fill="${mark}" transform="rotate(${i * 45})"/>`).join('');
    return `<g transform="translate(${x} ${y})"><circle r="${r}" fill="${body}"/>${marks}<circle r="${r * .66}" fill="${mark}"/><circle r="${r * .58}" fill="none" stroke="${body}" stroke-width="${r * .05}"/>${suit('S', -r * .34, -r * .36, r * .68, ink)}</g>`;
  }

  /* ---------- carta ilustrada: cada jogo é uma carta do mesmo baralho, com o seu naipe ---------- */
  function card(s, color, art) {
    const id = 'gi' + (++uid);
    const corner = `<rect x="15.7" y="8" width="17" height="18" rx="6" fill="${PAPER}"/>${suit(s, 18, 10.5, 12, color)}`;
    return wrap(`<defs><filter id="${id}s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="3" stdDeviation="3.5" flood-opacity=".45"/></filter><clipPath id="${id}c"><rect x="22" y="15" width="64" height="86" rx="3"/></clipPath></defs>`
      + `<g transform="rotate(-5 54 58)"><rect x="15" y="7" width="78" height="102" rx="8" fill="${PAPER}" filter="url(#${id}s)"/><g clip-path="url(#${id}c)">${art}</g>`
      + `<rect x="22" y="15" width="64" height="86" rx="3" fill="none" stroke="${color}" stroke-width="1.4"/>${twice(corner)}</g>`);
  }
  /** Feijões: os pontos do truco. */
  const beans = (c, l) => [[38, 27, 20], [58, 25, -25], [72, 36, 50]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M-9 0C-9 -8 9 -8 9 0C9 7 3 6 0 4C-3 6 -9 7 -9 0Z" fill="${c}"/><path d="M-5 -3Q0 -6 5 -3" stroke="${l}" stroke-width="2" fill="none" stroke-linecap="round"/></g>`).join('');
  const fillArt = c => `<rect x="22" y="15" width="64" height="86" fill="${c}"/>`;
  const carta = {
    klondike: () => card('H', '#b3262e', fillArt('#f7dfc0')
      + twice(`<g transform="translate(54 56) scale(.84) translate(-54 -56)"><path d="M35 57L29 27L43 39L54 20L65 39L79 27L73 57Z" fill="#e8ab35"/><path d="M54 20L65 39L79 27L73 57H54Z" fill="#c98620"/><circle cx="29" cy="26" r="3.6" fill="#b3262e"/><circle cx="54" cy="19" r="4.2" fill="#b3262e"/><circle cx="79" cy="26" r="3.6" fill="#b3262e"/><path d="M54 37l5 6.5-5 6.5-5-6.5z" fill="${PAPER}"/></g>`)
      + '<rect x="22" y="53" width="64" height="10" fill="#b3262e"/>' + [34, 44, 54, 64, 74].map(x => `<circle cx="${x}" cy="58" r="2" fill="${GOLD}"/>`).join('')),
    freecell: () => card('C', '#1d4377', fillArt('#cfe0f2') + '<path d="M22 15H54V101H86V58H22Z" fill="#1d4377"/>'
      + suit('S', 29, 29, 19, PAPER) + suit('H', 60, 28, 19, '#c4343a') + suit('D', 29, 68, 19, '#c4343a') + suit('C', 60, 68, 19, PAPER)
      + `<path d="M54 15V101M22 58H86" stroke="${PAPER}" stroke-width="3"/>`),
    spider: () => card('S', '#2b2140', fillArt('#e4dcf3') + web('#a99acb') + spider(54, 57, .64, '#2b2140', GOLD, false)),
    speed: () => card('D', '#c23b22', fillArt('#f0a02e') + '<path d="M22 15H80L45 62L63 54L28 101H22Z" fill="#c23b22"/>'
      + `<path d="M80 15L45 62L63 54L28 101" fill="none" stroke="${PAPER}" stroke-width="4"/>` + suit('D', 27, 36, 17, PAPER) + suit('D', 64, 63, 17, PAPER)),
    21: () => card('S', '#1f6b45', fillArt('#cfe6d6') + twice(`<circle cx="86" cy="15" r="21" fill="none" stroke="#8fc3a4" stroke-width="4"/>`) + chip(54, 58, 27, '#1f6b45', PAPER, '#1f6b45')),
    truco: () => card('C', '#a02c63', fillArt('#f6d9e6') + twice(beans('#a02c63', '#e06a9f')) + suit('C', 37, 41, 34, '#a02c63')),
    poker: () => card('H', '#12626b', fillArt('#cfe8ea') + twice('<path d="M22 15H86L54 58Z" fill="#12626b"/>' + suit('H', 45, 23, 18, PAPER)) + twice(suit('S', 24, 49, 18, '#12626b'))),
  };

  /* ---------- emblema: um símbolo só, sobre a cor do jogo ---------- */
  function ground(a, b, art) {
    const id = 'gi' + (++uid);
    return wrap(`<defs><radialGradient id="${id}" cx=".35" cy=".2" r="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient></defs><rect width="108" height="116" fill="url(#${id})"/>${art}`, 'slice');
  }
  const emblema = {
    klondike: () => ground('#e8635a', '#a82f35', [[-20, .38], [0, .62], [20, 1]].map(([r, o]) => `<g transform="rotate(${r} 54 104)"><rect x="33" y="24" width="42" height="60" rx="6.5" fill="#a82f35"/><rect x="33" y="24" width="42" height="60" rx="6.5" fill="${PAPER}" fill-opacity="${o}"/>${o === 1 ? suit('S', 40, 40, 28, '#a82f35') : ''}</g>`).join('')),
    freecell: () => ground('#4b93dd', '#1f4f92', '<g transform="translate(54 58) scale(1.16) translate(-54 -58)">'
      + [[23, 24], [57, 24], [23, 60]].map(([x, y]) => `<rect x="${x + 1.75}" y="${y + 1.75}" width="24.5" height="28.5" rx="5.5" fill="#fff" fill-opacity=".1" stroke="${PAPER}" stroke-width="3.5"/>`).join('')
      + `<rect x="57" y="60" width="28" height="32" rx="6.5" fill="${PAPER}"/>${suit('S', 62, 67, 18, '#1f4f92')}</g>`),
    spider: () => ground('#7a5cc0', '#38246e', spider(54, 60, 1.02, PAPER, '#38246e', true)),
    speed: () => ground('#f5ae3d', '#c8661a', [[-26, .22], [-13, .42], [0, 1]].map(([d, o]) => `<g transform="translate(${61 + d} 58) rotate(12)"><rect x="-23" y="-33" width="46" height="66" rx="7" fill="${PAPER}" fill-opacity="${o}"/>${o === 1 ? '<path d="M8 -34L-17 5H-2L-8 34L17 -7H2Z" transform="rotate(-6) scale(.78)" fill="#c8661a"/>' : ''}</g>`).join('')),
    21: () => ground('#3fae78', '#17603f', chip(54, 58, 40, PAPER, '#17603f', PAPER)),
    truco: () => ground('#e06a9f', '#8f2657', `<path d="M20 26H88Q96 26 96 34V70Q96 78 88 78H56L38 96V78H20Q12 78 12 70V34Q12 26 20 26Z" fill="${PAPER}"/>${suit('C', 35, 33, 38, '#8f2657')}`),
    poker: () => ground('#35b0b5', '#0f5a63', [[-13, -17, 'S'], [13, 17, 'H']].map(([r, d, s]) => `<g transform="translate(${54 + d} 60) rotate(${r})"><rect x="-23" y="-34" width="46" height="68" rx="7" fill="${PAPER}" stroke="#0f5a63" stroke-width="3"/>${suit(s, -15, -15, 30, '#0f5a63')}</g>`).join('')),
  };

  const STYLES = { carta: { name: 'Carta', draw: carta }, emblema: { name: 'Emblema', draw: emblema } };
  window.GameIcons = { STYLES, svg: (style, game) => (STYLES[style] || STYLES.carta).draw[game]() };
})();

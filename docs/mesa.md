# Mesas do truco e do poker

`www/mesa.js` desenha as duas mesas e conduz o jogo sozinho. `www/mesa.css` tem o estilo.

## Estilo

- **O tema fica na mesa e no placar, e o botão é liso.** Madeira, lousa, feijões, bolacha de chope e papel já dão o clima. O botão é uma peça reta, de uma cor só: sem raios, moldura, rebite, rotação ou desenho.
- **Cores dos botões:** vermelho para subir a aposta, verde para seguir, papel para desistir. O amarelo marca a vez, a escolha ativa e a dica.
- **Pedido de truco:** um balão de papel que sai de quem pediu. Nunca cobre a vira nem a manilha, que são o que a pessoa precisa ver para responder.
- **Fonte:** Barlow Condensed (`fonts/placa.woff2`). Nada de letra à mão.
- As mesas têm cores próprias e não mudam com o tema do app. As cartas seguem o baralho e o verso escolhidos nas configurações.

## Como funciona

- **Palco:** tudo é posicionado numa medida de referência (390 x 690 em pé, 780 x 330 deitado) e escalado de uma vez. Um tamanho novo de tela não pede contas novas.
- **Cartas:** um elemento por carta, com a chave `cadeira:lugar`. A carta de outra pessoa é um elemento vazio, sem número, até ser aberta.
- **Relógio:** um passo por vez. Com um menu aberto ou o app no fundo, o passo espera.
- **Gravação (`pac2.mesa`):** o começo da mão, o baralho e as jogadas. Ao voltar, as jogadas passam de novo pelo motor: gravação estragada não passa, e começa outra partida.
- A madeira é uma imagem de 6 KB já pronta. Só transform e opacity são animados, e parado nada roda.

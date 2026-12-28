# Mesas do truco, do poker e do 21

`www/mesa.js` desenha as duas mesas e conduz o jogo sozinho. `www/mesa.css` tem o estilo.

## Estilo

- **Truco é boteco; poker é salão.** O truco tem madeira, lousa, feijões, bolacha de chope e papel. O poker tem feltro verde na mesa toda, placas escuras e filete dourado (`.feltro` no `mesa.css`).
- **O tema fica na mesa e no placar, e o botão é liso.** Os objetos já dão o clima. O botão é uma peça reta, de uma cor só: sem raios, moldura, rebite, rotação ou desenho.
- **Cores dos botões:** vermelho para subir a aposta, verde para seguir e papel para desistir. No feltro o verde sumiria: seguir é claro, e desistir é escuro. O amarelo marca a vez, a escolha ativa e a dica.
- **Falas:** o balão traz o nome de quem falou, na cor da dupla (azul, nós; vermelho, eles), e o rabicho vai até a plaquinha, que fica da mesma cor. O balão nunca cobre a vira nem a manilha, que são o que a pessoa precisa ver para responder.
- **De quem é a vez:** três sinais juntos. A plaquinha da pessoa cresce e fica amarela, um texto diz "Vez de Bia" ou "Sua vez", e no truco as suas cartas ficam apagadas até chegar a sua vez.
- **Posições no poker:** fichas `D` (dealer, clara), `SB` (azul) e `BB` (vermelha) ao lado da aposta de cada um. A dois, a mesma pessoa tem `D` e `SB`.
- **21 é a mesa azul:** as mesmas placas e botões do poker, em feltro azul. Detalhes em [21.md](21.md).
- **Fim de partida:** quadro no centro, com a mesa escurecida. "Revanche" mantém as mesmas pessoas e "Novo jogo" abre a lista. No poker, quem cai antes do fim também pode assistir.
- **Pouco texto:** a tela não explica regra nem repete o que já se vê (total, carta, quem falou). Fica só o que a pessoa precisa para agir: a vez, os botões, os valores e o resultado.
- **Fonte:** Barlow Condensed (`fonts/placa.woff2`). Nada de letra à mão.
- As mesas têm cores próprias e não mudam com o tema do app. As cartas seguem o baralho e o verso escolhidos nas configurações.

## Como funciona

- **Palco:** tudo é posicionado numa medida de referência (390 x 690 em pé, 780 x 330 deitado) e escalado de uma vez. No computador sobra altura: as pessoas e o centro descem para o meio, e placar e botões ficam a no máximo 450 do centro. Um tamanho novo de tela não pede contas novas.
- **Cartas:** um elemento por carta, com a chave `cadeira:lugar`. A carta de outra pessoa é um elemento vazio, sem número, até ser aberta.
- **Ritmo:** todos os tempos ficam em `PACE`, no começo do `mesa.js`. Ninguém joga antes de as cartas chegarem, e quem aumenta pensa mais do que quem desiste.
- **Relógio:** um passo por vez. Com um menu aberto ou o app no fundo, o passo espera.
- **Gravação (`pac2.mesa`):** o começo da mão, o baralho e as jogadas. Ao voltar, as jogadas passam de novo pelo motor: gravação estragada não passa, e começa outra partida.
- A madeira e o feltro são imagens pequenas já prontas, repetidas no fundo. Só transform e opacity são animados, e parado nada roda.

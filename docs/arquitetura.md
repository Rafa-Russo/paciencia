# Arquitetura

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `www/index.html` | Marcação, CSS dos temas (`[data-theme=...]`), barra inferior e janelas (sheets) |
| `www/app.js` | Toda a lógica, em uma função autoexecutável |
| `www/21.js` | Regras e banca do 21, sem tela. A mesa fica em `mesa21.js`. Detalhes em [21.md](21.md) |
| `www/21-art.js` | Fichas do 21 e do poker, em SVG |
| `www/truco.js`, `www/poker.js` | Regras do truco e do poker, sem tela e sem conhecer as cartas escondidas. Detalhes em [truco.md](truco.md) e [poker.md](poker.md) |
| `www/robos.js` | Decisões dos robôs das duas mesas |
| `www/mesa.js`, `www/mesa.css` | Telas das duas mesas e o jogo sozinho. Detalhes em [mesa.md](mesa.md) |
| `www/vendor/poker-forca.js` | Biblioteca `phe` empacotada: força da mão de poker. Só carrega ao abrir o poker |
| `www/vendor/estrategia-21.js` | Biblioteca `blackjack-strategy` empacotada (gerada por `npm run build:vendor`): a dica do 21 |
| `www/icons.js` | Ícones dos jogos no menu, em dois estilos (`carta` e `emblema`). Regras em [icones.md](icones.md) |
| `www/version.js` | Define `window.APP_VERSION`. Vale `dev` no repositório e é reescrito no build |
| `www/vendor/toranpu.js` | Toranpu empacotada com esbuild (gerada por `npm run build:vendor`) |

## Cartas e mesa

Uma carta é um número de 0 a 51: `naipe * 13 + (valor - 1)`, com naipes na ordem S, H, D, C.
A mesa de cada jogo é um objeto imutável da Toranpu. Cada jogada gera uma mesa nova.
O histórico (desfazer) é uma pilha de mesas, limitada a 250.

## Um adaptador por jogo

`app.js` mantém `GAMES = { klondike, freecell, spider }`. Cada adaptador traduz a Toranpu para a tela:

- `view(mesa)`: lista de pilhas para desenhar
- `liftable`, `moveFor`, `play`: o que pode ser pego, para onde vai e a mesa resultante
- `moves`, `stuck`, `won`, `finishing`: jogadas legais, travamento e vitória
- `solve` e `rate`: solucionador e medida de esforço (ver [jogos e dificuldade](jogos-e-dificuldade.md))
- `describe`, `tap`, `home`, `stock`, `pile`, `score`: dica em texto, toque, fundação, compra e progresso

A interface é genérica e funciona sobre esses adaptadores. Para um jogo novo, escreve-se só o adaptador e uma entrada em `VARIANTS`.

## Desenho das cartas

Cada carta na tela é um elemento DOM que persiste entre jogadas (instância).
A cada renderização, as instâncias são ligadas às pilhas da mesa e movidas por `transform`, o que dá a animação sem recriar elementos.
Baralhos ilustrados usam a imagem da Toranpu com um índice grande por cima.

## Armazenamento local

| Chave | Conteúdo |
| --- | --- |
| `pac2.prefs` | tema, baralho, verso, modo atual, dificuldade |
| `pac2.save` | partida em andamento |
| `pac2.stats` | recordes por modo |
| `pac2.21` | fichas, monte e mão em andamento do 21 |
| `pac2.mesa` | partida em andamento do truco ou do poker |
| `pac2.upd` | controle da verificação de atualização |

## Android

O Capacitor copia `www/` para dentro do app. Plugins usados: `@capacitor/filesystem` (baixar o APK), `@capacitor-community/file-opener` (abrir o instalador) e `@capacitor/app` (botão voltar: fecha o menu aberto e, sem menu, minimiza o app em vez de fechar).
Qualquer menu aberto pausa o jogo: o relógio das paciências e a partida do Speed.
O manifesto declara `REQUEST_INSTALL_PACKAGES` para a atualização.
O tamanho de letra do celular não muda o app: `MainActivity` fixa o `textZoom` do WebView em 100, porque as cartas e as mesas têm medidas fixas.

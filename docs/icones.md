# Ícones dos jogos

Os ícones do menu "Novo jogo" ficam em `www/icons.js`. São SVG escritos em código, sem imagem externa. Cada jogo tem **um desenho em cada estilo**:

| Estilo | Onde | Ideia |
| --- | --- | --- |
| `carta` (padrão) | `carta.<jogo>` | cada jogo é uma carta do mesmo baralho, com o seu naipe |
| `emblema` | `emblema.<jogo>` | um símbolo só, claro, sobre a cor do jogo |

A pessoa troca em Configurações, "Ícones dos jogos" (`prefs.icons`).

![Os dois estilos, jogo por jogo](img/icones.jpg)

## De onde sai a ideia do desenho

Desenhe **o que só aquele jogo tem**, não "um jogo de cartas". Um teste rápido: sem o nome ao lado, dá para saber qual é?

| Jogo | Ideia | Carta | Emblema |
| --- | --- | --- | --- |
| Klondike | o clássico, o rei abre a coluna | coroa espelhada | leque com o ás na frente |
| FreeCell | quatro espaços livres | brasão de quatro partes | quatro espaços, um ocupado |
| Spider | a aranha do nome | aranha na teia | aranha pendurada no fio |
| Speed | duelo e velocidade | carta partida por um raio | carta com raio e rastro |
| 21 | as apostas | ficha sobre o feltro | ficha |
| Truco | feijões marcam os pontos, e o pedido é gritado | paus (a manilha mais forte) entre feijões | balão de fala com o paus |
| Poker | as duas cartas da mão | dois triângulos espelhados, com os quatro naipes | duas cartas lado a lado |

A mesma ideia pode aparecer nos dois estilos (a aranha usa a mesma função `spider()`), e isso ajuda quem troca de estilo.

## Regras dos dois estilos

- Área de 108 x 116, centro em (54, 58).
- **Uma ideia por ícone.** Nada de mesa em miniatura com várias cartinhas: foi a primeira versão, e as letras ficavam ilegíveis.
- Sem letras nem números.
- Formas cheias e chapadas. Traço só para o que é linha de verdade (perna, fio, teia, raio), com 3 a 4 de espessura no que é principal. A teia usa 1 porque é fundo.
- Os naipes vêm de `suit()`, os mesmos símbolos das cartas do jogo. Não redesenhe naipe.
- O branco é sempre `PAPER` (`#fcf6e8`), e o dourado de detalhe é `GOLD` (`#f3c55e`).
- As cores são fixas e não mudam com o tema. Só o fundo atrás da carta acompanha a mesa.
- Tem que funcionar pequeno: a prévia em Configurações mostra o ícone com uns 45 px de largura.
- Desenho próprio. Não copie ícone, personagem ou marca de outro app.

## Estilo carta

Use `card(naipe, cor, arte)`. A função já faz papel, sombra, inclinação de -5 graus, moldura e naipe nos cantos. Você só desenha a arte, que é recortada na moldura.

- A moldura vai de (22, 15) a (86, 101). Comece com `fillArt(cor)` para cobrir o fundo.
- **Giro de 180 graus:** a composição se repete de cabeça para baixo, como nas figuras do baralho. Use `twice()` ou posicione os pares em (x, y) e (108 - x, 116 - y). No FreeCell o giro troca o naipe, mas mantém as formas e as cores. A aranha e a ficha são exceções: são únicas e ficam no centro.
- Deixe livres o canto de cima à esquerda e o de baixo à direita, onde ficam os naipes.
- De duas a quatro cores: a cor do jogo, um fundo claro ou vivo, `PAPER` e, se precisar, `GOLD`.
- Volume só com duas cores chapadas lado a lado, como na coroa. Sem degradê.

## Estilo emblema

Use `ground(corClara, corEscura, arte)`. A função faz o fundo com luz vindo de cima à esquerda.

- Um símbolo só em `PAPER`, centralizado, ocupando uns 60% a 80% da área. O fio da aranha pode sair pela borda de cima.
- Detalhe dentro do símbolo na `corEscura` do fundo.
- Repetição e movimento por transparência do próprio `PAPER` (as cartas de trás do Klondike, o rastro do Speed).
- O fundo cobre tudo, sem borda nem canto arredondado: quem arredonda é o menu.

## Cores em uso

| Jogo | Naipe | Cor na carta | Fundo do emblema |
| --- | --- | --- | --- |
| Klondike | copas `H` | `#b3262e` | `#e8635a` → `#a82f35` |
| FreeCell | paus `C` | `#1d4377` | `#4b93dd` → `#1f4f92` |
| Spider | espadas `S` | `#2b2140` | `#7a5cc0` → `#38246e` |
| Speed | ouros `D` | `#c23b22` | `#f5ae3d` → `#c8661a` |
| 21 | espadas `S` (repetido) | `#1f6b45` | `#3fae78` → `#17603f` |
| Truco | paus `C` (repetido) | `#a02c63` | `#e06a9f` → `#8f2657` |
| Poker | copas `H` (repetido) | `#12626b` | `#35b0b5` → `#0f5a63` |

**Próximos jogos:** os quatro naipes já têm dono, então do quinto em diante o naipe se repete e quem diferencia é a cor. Escolha o naipe que combina com o desenho e uma cor ainda livre. Sugestões, nesta ordem:

| Cor | Na carta | Fundo do emblema |
| --- | --- | --- |
| Marrom | `#6b3f26` | `#b07a4e` → `#5c341f` |
| Cinza | `#3a4150` | `#8089a0` → `#30343e` |

## Adicionar um jogo

1. Em `www/icons.js`, crie `carta.<jogo>` e `emblema.<jogo>`. O nome é o mesmo do campo `game`.
2. Em `www/app.js`, acrescente o jogo em `FAMILIES` (nome, frase curta, modos e `lead`, o modo que abre ao tocar na figura). Modos do mesmo jogo são botões na mesma linha e usam o mesmo ícone.
3. Rode `npm test`. Ele falha se faltar o ícone em algum estilo ou se dois jogos tiverem o mesmo desenho.
4. Olhe o resultado ao lado dos outros, nos dois estilos: `www/index.html#fresh&sheet=new&icons=carta` e `&icons=emblema`. Repita com `theme=classico` e `theme=oled`, e numa tela de 320 px.
5. Atualize as tabelas daqui e rode `npm run icons:sheet` para refazer a imagem do topo.

Esqueleto:

```js
// carta: arte espelhada
nome: () => card('H', '#6b3f26', fillArt('#ecd9c6') + twice('<path d="..." fill="#6b3f26"/>')),
// emblema: um símbolo
nome: () => ground('#b07a4e', '#5c341f', `<path d="..." fill="${PAPER}"/>`),
```

## Antes de aprovar

- Dá para reconhecer o jogo sem o nome?
- Dá para confundir com outro ícone da lista?
- Ao lado dos outros, parece feito pela mesma mão (peso, folga até a borda, cores)?
- Continua claro na prévia pequena de Configurações?

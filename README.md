# Paciência

Jogo de paciência para Android, sem anúncios, feito para ler as cartas de relance.
Klondike, FreeCell, Spider, Speed, 21, truco e poker, com temas, baralhos ilustrados, dica, recordes e jogos de solução garantida.

![Paciência em quatro temas](docs/img/hero.jpg)

## O que tem

- **Sete jogos:** Klondike (1 ou 3 cartas), FreeCell, Spider (1, 2 ou 4 naipes), Speed, um jogo de reflexo em tempo real contra o robô, 21, truco paulista (1 contra 1 ou em dupla) e poker Texas Hold'em em torneio, com fichas de brincadeira.
- **A dois:** Speed e 21 com outra pessoa, por perto ou por link, sem servidor no meio.
- **Com amigos:** truco em até 4 e poker em até 6, por perto ou por link, com lista de amigos para chamar pelo nome. Robôs completam a mesa.
- **Cartas legíveis:** índice grande no canto e no centro, pensado para telas pequenas.
- **Cinco temas:** Flat, Clássico, Escuro coral, Escuro dourado e OLED (preto puro, para economizar bateria).
- **Baralhos:** Índice grande, Inglês clássico e Realista, com escolha de verso.
- **Dica** que explica a jogada em texto e **tela de "sem saída"** quando o jogo não tem mais solução.
- **Jogos vencíveis e dificuldade:** cada distribuição é testada antes de ser entregue, com faixas Fácil, Médio e Difícil.
- **Recordes** de tempo e de jogadas por modo, jogo salvo automaticamente e desfazer.
- **Aviso de nova versão** discreto, que baixa o APK em segundo plano.

<p>
  <img src="docs/img/novo-jogo.jpg" width="23%" alt="Menu de novo jogo com seletor de dificuldade">
  <img src="docs/img/config.jpg" width="23%" alt="Configurações com temas e baralhos">
  <img src="docs/img/classico.jpg" width="23%" alt="Klondike no tema Clássico com baralho Inglês">
  <img src="docs/img/spider.jpg" width="23%" alt="Spider de 2 naipes">
</p>

## Como funciona

O app é uma página web (HTML, CSS e JavaScript sem framework) dentro de um app Android criado com [Capacitor](https://capacitorjs.com/).
A pasta `www/` é o jogo inteiro e roda igual no navegador e no celular.

As regras das paciências, o solucionador e a arte das cartas vêm da biblioteca [Toranpu](https://www.npmjs.com/package/@johnmorrisdotca/toranpu).
O Speed, com as regras e o robô, é código próprio (`www/speed.js`), e as regras do 21 também (`www/21.js`). A melhor jogada do 21 vem da biblioteca [blackjack-strategy](https://github.com/gsdriver/blackjack-strategy). No poker, a força da mão vem da [phe](https://github.com/thlorenz/phe); as regras do truco e do poker e os robôs são código próprio. O resto do projeto cuida do que fica em volta: interface, animações, dica, busca de jogos sem saída, dificuldade, recordes, temas e atualização.

```
www/            o jogo (index.html, app.js, speed.js, 21.js, 21-art.js, truco.js, poker.js, robos.js, mesa.js, mesa21.js, icons.js, vendor/toranpu.js)
web/            o que só a versão web usa (offline, instalação, links)
worker/         caixa do convite do Speed a dois (Cloudflare Worker)
android/        projeto Android gerado pelo Capacitor
tests/          testes automáticos no Chrome headless
vendor-src/     entrada para empacotar a Toranpu
docs/           documentação detalhada
```

## Rodar e testar

Para jogar no computador, abra `www/index.html` no navegador.
Para os testes, use `npm install` e depois `npm test`.

## Documentação

- [Arquitetura](docs/arquitetura.md): como o código é organizado e como o estado do jogo funciona
- [Jogos, dica e dificuldade](docs/jogos-e-dificuldade.md): solucionador, busca de jogos sem saída e faixas de dificuldade
- [Desenvolvimento](docs/desenvolvimento.md): testes, como atualizar a Toranpu e convenções
- [21](docs/21.md): regras, dica e por que essa biblioteca
- [Truco](docs/truco.md) e [poker](docs/poker.md): regras e robôs
- [Mesas](docs/mesa.md): telas e estilo do truco e do poker
- [Mesa com amigos](docs/mesa-em-rede.md): truco e poker em rede, baralho secreto e lista de amigos
- [Ícones dos jogos](docs/icones.md): estilos, cores e como desenhar o de um jogo novo
- [Versão web](docs/web.md): site, uso offline e convites no navegador
- [Lançamento](docs/lancamento.md): build do APK, assinatura e verificação de atualização

## Licença

[MIT](LICENSE). Componentes de terceiros em [THIRD-PARTY.md](THIRD-PARTY.md).

## Créditos

- Regras, solucionador e faces das cartas: [Toranpu](https://www.npmjs.com/package/@johnmorrisdotca/toranpu) (MIT)
- Arte do baralho "Inglês clássico": Dmitry Fomin (CC0)
- Arte do baralho "Realista": Byron Knoll (domínio público)

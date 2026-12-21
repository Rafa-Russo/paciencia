# Jogos, dica e dificuldade

## Dica

A dica escolhe uma jogada pela pontuação do adaptador (`score`) e a descreve em texto.
Ela evita jogadas que levam a uma mesa que já apareceu no histórico, para não ficar em ciclo.
Quando não há jogada boa, a busca exata (abaixo) decide se o jogo acabou.

## Busca exata de "sem saída"

O solucionador da Toranpu só procura vitórias. Ele poda jogadas, então a falta de resposta não prova que o jogo está perdido.
Por isso existe uma busca exata em `app.js`:

- Percorre todas as jogadas legais, sem repetir mesas equivalentes (chave canônica por jogo).
- Jogadas "seguras" para a fundação são forçadas, sem ramificar.
- Roda em fatias de tempo (8 ms de trabalho, 4 ms de descanso) para não travar a tela nem gastar bateria.
- Teto de 120 mil posições ou 1,5 s. Se estourar, o resultado é "não sei" e o jogo segue normalmente.
- Só dispara em três casos: dica sem boa jogada, muitas jogadas sem progresso, ou nenhuma jogada legal.

A tela de "sem saída" só aparece quando a busca provou que não há vitória.

## Jogos garantidos

Cada jogo novo é sorteado por semente e testado com o solucionador (`rate`). Só entra se ele achou uma vitória.
O solucionador não acha vitória em todo jogo vencível. No Klondike de 1 carta ele acha cerca de 47% e no de 3 cartas cerca de 17%.
Os jogos entregues são sempre vencíveis, mas pendem para os que ele consegue resolver.

O próximo jogo é preparado aos poucos enquanto você joga. Se faltar, aparece "Preparando um jogo…" por até 7 segundos.
Se a faixa pedida não for encontrada a tempo, o app usa a mais próxima e avisa.

## Faixas de dificuldade

A medida é relativa ao modo e aproximada:

| Modo | Medida | Corte Fácil / Médio | Corte Médio / Difícil |
| --- | --- | --- | --- |
| Klondike 1 carta | jogadas da solução | 126 | 133 |
| Klondike 3 cartas | jogadas da solução | 113 | 126 |
| FreeCell | posições examinadas | 1357 | 2473 |
| Spider 1 naipe | posições examinadas | 1356 | 2987 |
| Spider 2 naipes | posições examinadas | 2544 | 4377 |
| Spider 4 naipes | posições examinadas | 7933 | 11180 |

Os cortes são os terços de 300 jogos medidos por modo. No FreeCell e no Spider, o número de jogadas quase não varia entre jogos, por isso a medida é o esforço de busca.
Se mudar o solucionador ou os orçamentos (`BUDGET` em `app.js`), refaça a medição.

## Speed

Jogo em tempo real contra o robô. O motor de regras e o robô ficam em `www/speed.js`, sem dependência de tela, e rodam também no Node.

- Cada jogador tem 5 cartas na mão, viradas, e uma pilha de compra de 20. No meio, duas pilhas.
- Vale jogar uma carta de valor um acima ou um abaixo do topo (o Ás liga com o 2 e com o K). A mão é completada pela compra.
- Quem zerar mão e compra primeiro vence.
- Sem jogadas para os dois, aparece a faixa "Ninguém tem jogada · Toque para virar". Você toca nela, no seu monte ou em qualquer lugar da mesa; o robô "toca" depois de um tempo. Quando os dois estão prontos, cada um vira uma carta no meio (o seu monte fica à esquerda e vira na pilha da esquerda).
- Se as compras acabam e ninguém joga, vence quem tiver menos cartas (pode dar empate).

O robô joga uma carta legal qualquer depois de um tempo de reação sorteado. A dificuldade é só essa velocidade (`LEVELS` em `speed.js`).
Contra um jogador simulado que reage em 0,9 a 1,8 s, o robô ganha cerca de 5% no Fácil, 16% no Normal e 72% no Difícil.
Para refazer a medição: `Match` com a opção `human`, ou `simulate(seed, nível, {lo, hi})`.

## Teste de robustez

`sh tests/run.sh tests/monkey.js 600000` joga 36 partidas de Speed e várias de paciência só com toques simulados na tela (inclusive dois dedos ao mesmo tempo, arrastos cancelados, menus abertos no meio e troca de baralho). Falha se algo travar sem indicar o que fazer, se uma carta ficar presa, se a mesa ficar bloqueada ou se houver erro de JavaScript.

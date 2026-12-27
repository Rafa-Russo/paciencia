# Truco

Truco paulista, 1 contra 1 ou em dupla. As regras ficam em `www/truco.js`, os robôs em `www/robos.js` e a tela em `www/mesa.js` ([mesa.md](mesa.md)).

## Regras

- 40 cartas (sem 8, 9 e 10), 3 para cada um. Da mais fraca para a mais forte: 4, 5, 6, 7, Q, J, K, A, 2, 3.
- A vira define a manilha: a carta seguinte na ordem. Entre manilhas: ouros, espadas, copas, paus, da mais fraca para a mais forte.
- A mão vale 1. Pedidos: 3, 6, 9 e 12, alternando os lados, sempre na vez de quem pede. Quem corre entrega o valor anterior. A partida vai a 12.
- Empate na primeira rodada: a segunda decide. Empate depois: ganha quem fez a primeira. Três empates: ninguém marca. Depois de um empate, sai quem tinha saído.
- Mão de onze: a dupla com 11 vê as cartas uma da outra e escolhe jogar valendo 3 ou correr e perder 1. Ninguém pede truco.
- Mão de ferro (11 a 11): vale 1, e ninguém vê as próprias cartas.
- Carta coberta a partir da segunda rodada, menos na mão de ferro. Não vale nada.
- Em dupla, vale a primeira resposta de qualquer um dos dois. Contra robôs, o parceiro só dá a opinião ("Bora!" ou "Corre!") e você decide.

## O motor não conhece as cartas escondidas

Uma carta só entra no motor quando é jogada. Quem distribuiu garante que a carta é a daquele lugar da mão. Assim nem a tela nem um robô conseguem ler dele o que não deveriam, e o mesmo código serve para jogar em rede.

## Robôs

Sorteiam as cartas que não veem, jogam a mão até o fim muitas vezes e escolhem a melhor jogada. Contra quem pediu truco, a maior parte das mãos fracas sai do sorteio. Pedir, aceitar ou correr depende também do placar (`WIN`), com um pouco de blefe.
Recebem só o que uma pessoa na mesma cadeira veria. Contra quem joga ao acaso, ganham perto de 90% das partidas. A dificuldade do menu muda o número de simulações, e no Fácil parte das jogadas é ao acaso.

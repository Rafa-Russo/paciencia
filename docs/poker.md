# Poker

Texas Hold'em sem limite, em torneio, de 2 a 6 pessoas. As regras ficam em `www/poker.js`, os robôs em `www/robos.js` e a tela em `www/mesa.js` ([mesa.md](mesa.md)).

## Regras

- Todos começam com 1.500 fichas de brincadeira. Não se compram nem valem dinheiro.
- As apostas obrigatórias começam em 10/20 e sobem a cada 8 mãos (`LEVELS`), até sobrar um.
- A dois, quem dá as cartas paga a menor e fala primeiro.
- O aumento mínimo repete o último aumento. Um "tudo" menor que isso não deixa quem já falou aumentar de novo.
- Potes separados quando alguém aposta tudo. O que ninguém pagou volta para quem apostou. Na divisão, a ficha que sobra vai para o primeiro à esquerda de quem dá.
- Quem perde tudo na mesma mão que outro fica atrás se tinha menos fichas.

O motor também não conhece as cartas escondidas: pede as cartas da mesa (`board`) e as mãos (`show`) só na hora de abrir.

## O que é pronto e o que é nosso

- **Força da mão:** [`phe`](https://github.com/thlorenz/phe) (MIT). As tabelas dela ocupam 380 KB, então o arquivo só carrega ao abrir o poker.
- **Apostas:** código próprio, comparado com a [`poker-ts`](https://github.com/claudijo/poker-ts) (MIT) em 4.000 mãos nos testes. Ela não serviu como motor porque erra em três casos: aumento depois de um "tudo" curto, aumento contra quem já apostou tudo e divisão dos potes com vários "tudo". Os potes são conferidos por uma conta independente, ficha por ficha.

## Robôs

Estimam a chance da mão sorteando as cartas que faltam e comparam com o preço de continuar. Quem aumentou recebe, no sorteio, a melhor de duas mãos. Com menos de 9 apostas mínimas, jogam tudo ou nada antes das cartas da mesa.
Contra quem joga ao acaso, ganham 78% a dois e 67% com 6 na mesa.

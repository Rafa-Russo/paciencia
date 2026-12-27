# Mesa com amigos

Truco (1 contra 1 ou em dupla) e poker (2 a 6 pessoas) entre celulares, sem servidor de partida. Lugar vazio vira robô.

## Arquivos

| Arquivo | O que faz |
|---|---|
| `www/net/table.js` | Sala, código de emojis, mensagens assinadas em ordem, prazos, quedas, robôs, conferência e revanche |
| `www/net/deck.js` | Baralho secreto (ristretto255, em `www/vendor/ristretto.js`) |
| `www/net/truco-net.js`, `poker-net.js` | O que cada jogo põe sobre a mesa |
| `www/net/friends.js` | Lista de amigos e convites |
| `www/net/mp.js` | Liga a mesa ao WebRTC e ao Nearby |
| `worker/src/room.js`, `mail.js` | Sala do link de grupo e correio dos amigos |
| `www/amigos.js` | Telas: sala, emojis, lista de amigos |
| `www/mesa.js` | A mesma mesa do jogo sozinho; `startNet` mostra a partida em rede |

O formato das mensagens e o porquê de cada parte estão no começo de cada arquivo.

## Como funciona

1. Quem cria a mesa é o centro: os outros se ligam a ele, e ele põe as mensagens em ordem e repassa. Não é árbitro: cada aparelho confere tudo.
2. Cada um assina o que manda e aponta para o que já viu. O centro não consegue alterar, inventar, repetir nem mostrar histórias diferentes sem ser pego.
3. Um código de emojis vale para a mesa inteira. Se todos são amigos conferidos, o app dispensa.
4. Cada pessoa embaralha e tranca o baralho. Uma carta só abre quando as outras entregam a chave dela.
5. No fim da partida todos abrem as sementes, e cada app refaz os embaralhamentos.

## Prazos e quedas

- 20 s por decisão. No fim, o próprio app joga: passa ou desiste no poker; corre ou joga a mais fraca no truco.
- Quem some por 25 s, ou não responde a tempo, sai. A mão acaba (`forfeit`) e um robô assume. No poker, se a pessoa já tinha desistido, a mão continua.
- Quem recebe uma carta que abre errada manda uma queixa (`dx`) com a chave dela. Se for verdade, todos abrem as sementes daquele baralho e a mão é cancelada (`cancel`). Se for falsa, quem reclamou sai.
- Mesa de dois, ou queda de quem criou: termina sem resultado.
- Se alguém está atrasando, a mesa mostra “Esperando Fulano”.
- Os tempos estão em `T` (`table.js`) e em `PACE` (`mesa.js`).

## Lista de amigos

- Adicionar é uma vez, por link ou QR (uso único, 24 h). Depois os dois conferem quatro emojis.
- O convite vai cifrado para o correio do amigo e vale 10 minutos. Só aparece com o app aberto: não há notificação.
- O Worker não vê nomes nem convites. Vê códigos sorteados, horários e endereços IP, como qualquer servidor.
- A lista fica no aparelho (`pac2.amigos`).
- Quem nunca adicionou ninguém não faz pedido nenhum. Com amigos, o app olha o correio a cada 8 s, ou a cada 60 s se estiver parado ou em partida.

## Limites conhecidos

- Duas pessoas podem combinar cartas por fora.
- Quem cria a mesa guarda as cartas dos robôs: um app modificado pode vê-las.
- Uma trapaça no embaralhamento que não estrague cartas só aparece na conferência do fim.
- Um app modificado vê, depois da partida, cartas descartadas sem mostrar.
- Quem criou a mesa pode tirar alguém. Todos veem.

## Jogo novo na mesa

Herde de `Table` e defina `pool`, `K`, `parties`, `newMatch`, `startHand`, `settle`, `actors`, `onMove`, `body`, `autoMove`, `botMove`, `forfeit` e `nextHand`. Registre em `GAMES` (`mp.js`), em `SIZES` e `SAY` (`amigos.js`) e em `startNet` (`mesa.js`).

## Testes

```
npm run test:net                       # protocolo, trapaças, quedas, amigos e Worker em memória
node tests/net/browser-mesa.js pasta   # Chromes de verdade; veja o começo do arquivo
```

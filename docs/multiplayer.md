# Jogar a dois (multiplayer)

Dois celulares jogam Speed (um contra o outro) ou 21 (os dois contra a banca), direto de um para o outro, sem servidor do app.

## Como se conecta

| Modo | Quando | Como funciona |
| --- | --- | --- |
| **Perto** | Os dois no mesmo lugar | Nearby Connections do Google: Bluetooth para achar a sala, Wi-Fi direto entre os aparelhos para jogar. Não precisa de internet nem de roteador. Só no app Android com Google Play Services. |
| **Longe** | Cada um num lugar | WebRTC direto entre os celulares. O anfitrião manda um link pelo WhatsApp, o outro toca, entra e manda um link de resposta, o anfitrião toca nele. Colar a mensagem à mão continua possível se o link não abrir. |

No modo longe, servidores STUN públicos (Google e Cloudflare) só dizem a cada celular qual é o próprio endereço público. Eles não veem nem repassam nada da partida. Não existe relay (TURN): se a rede de um dos dois não permite conexão direta, o app avisa que não deu para conectar.

**Um link só.** Com a caixa do convite ligada (`worker/`, endereço em `www/net/box-url.js`), o segundo link deixa de ser necessário: o app do convidado deixa a resposta cifrada na caixa e o do anfitrião busca. O segundo link continua como alternativa se a caixa falhar ou se um dos dois tiver um app antigo; o formato do convite é o mesmo.

- Do `psk` do convite saem, por HKDF, o código da caixa, a chave de resposta e a chave AES-GCM que cifra a resposta. O `psk` nunca vai ao servidor.
- A chave de leitura é sorteada pelo anfitrião e não vai no convite: quem tem o link consegue responder, mas não ler.
- O Worker vê os IPs, os horários e um pacote cifrado. Não vê o convite, os nomes nem a partida.
- A resposta da caixa passa pelos mesmos filtros de uma resposta colada, pelo pareamento e pelos emojis.

O link abre a versão web (`docs/web.md`), que repassa o convite ao app instalado ou deixa jogar no navegador (`paciencia://j/<código>`, com o pacote do Paciência fixado). O código vai depois do `#`, que o navegador não envia ao servidor. Um link recebido só abre a pergunta "Entrar": nada se conecta sem esse toque. O site é publicado no GitHub Pages em `https://rafa-russo.github.io/paciencia/`.

Nos dois modos, as duas telas mostram 4 emojis. Se forem iguais e na mesma ordem, ninguém está no meio da conexão.

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `www/net/core.js` | Utilitários: erros, bytes, base64url estrito, validação de mensagens, limite de taxa |
| `www/net/secure.js` | Pareamento e canal cifrado |
| `www/net/session.js` | Sessão genérica: vagas por jogo, confirmação por emojis, ping, limite de mensagens |
| `www/net/speed-net.js` | Speed em rede: embaralhamento justo, quem decide o quê, validação |
| `www/net/21-net.js` | 21 em rede: carta sorteada na hora, tempo de cada um, validação |
| `www/net/rtc.js` | Transporte WebRTC e formato do convite |
| `www/net/box.js` | Caixa do convite: cifra, entrega e busca da resposta |
| `www/net/box-url.js` | Endereço da caixa (vazio = desligada) |
| `worker/` | Servidor da caixa (Cloudflare Worker) |
| `www/net/nearby.js` | Ponte para o plugin nativo |
| `www/net/mp.js` | Junta tudo; é o que a interface usa |
| `android/.../NearbyPlugin.java` | Plugin nativo do Nearby (porteiro de conexões) |
| `www/app.js`, seções "Speed a dois" e "21 a dois" | Telas e mesas das partidas em rede |

Cada camada só confia no que validou. O plugin nativo e o transporte são tratados como hostis pela camada de cima.

## Pareamento (versão 1)

I é quem entra (convidado) e R é quem recebe (anfitrião).

```
M1  I->R  [01 V] commitI = SHA256("pac-mp/1 commit" || eI || nI)
M2  R->I  [02 V] eR (P-256, 65 bytes) || nR (32)
M3  I->R  [03 V] eI || nI                          R confere o compromisso
M4  R->I  [04 V] HMAC(kc, "R" || th)
M5  I->R  [05 V] HMAC(kc, "I" || th)
th  = SHA256("pac-mp/1" || flagPsk || M1 || M2 || M3)
ikm = ECDH(eI, eR) || psk (zeros sem convite)
HKDF-SHA256(ikm, sal = th)        th inclui ctx = id do convite || SHA256(eR) (vazio no Nearby) -> chave I->R | chave R->I | kc | 8 bytes para os emojis
Dados: [10 V] AES-256-GCM, nonce = contador de 64 bits por direção, AAD = [10 V]
```

- O compromisso em M1 impede que alguém no meio procure, tentativa após tentativa, uma chave que faça os emojis baterem. Cada tentativa de interceptação acerta com chance de 1 em 16,7 milhões (24 bits) e, quando erra, os jogadores veem emojis diferentes.
- No convite vão o `psk` (32 bytes), o SHA256 da chave do anfitrião e a data de criação, gerados na hora e usados uma vez. O convidado recusa outra chave e convite com mais de 15 minutos.
- O SDP do convite e da resposta passa por um filtro: só UDP, porta 1024 ou mais; candidato local só como nome mDNS gerado pelo WebRTC (nunca IP em claro); IP só em candidato srflx, só público (IPv4 roteável ou IPv6 global, interpretado por completo), no máximo 2; no máximo 6 candidatos. Sem isso, um convite forjado faria o celular de quem cola mandar pacotes para a rede local ou para terceiros. Ainda dá para apontar até 2 endereços públicos, como em qualquer convite WebRTC.
- Consequência: no modo longe, dois celulares na mesma rede Wi-Fi conectam pelo endereço público (depende do roteador). Para quem está junto, o modo perto é o indicado.
- Qualquer falha (tamanho, ordem, versão, autenticação) encerra a conexão de vez. O outro lado não recebe o motivo.

## Sessão

- Etapas: pareando, apresentação, confirmação, pronto, fechado. Mensagens do jogo só passam na etapa "pronto".
- **Qual jogo:** o anfitrião anuncia na apresentação (`hi`) e o convidado segue, se conhecer o jogo. O convite não precisa dizer qual é, então o formato do link não mudou. Quem tem app sem o 21 continua jogando Speed com quem tem, e recebe "outra versão do app" se cair numa sala de 21.
- Jogo novo: um arquivo com `GAME`, `Host` e `Guest`, e uma linha em `GAMES` no `mp.js`.
- Cada jogo declara `players: { min, max }`. O anfitrião aceita `max - 1` conexões e recusa as demais; o Speed declara `max: 2`. Um jogo futuro de 4 jogadores aceita 3 sem mudar a sessão.
- O plugin nativo também barra: no máximo `maxPeers` conexões, e para de anunciar quando a sala lota. O convidado só aceita a conexão que ele mesmo pediu.
- Ping a cada 1 s sem tráfego. Sem receber nada por 10 s, a conexão é dada como perdida.
- Até 30 mensagens por segundo (rajada de 45). 10 conexões que caem antes da partida em 1 minuto pausam a sala por 30 s (sem fechar).
- Conexão muda perde a vaga em 8 s no modo perto (o Nearby pode atrasar a primeira mensagem ao trocar de Bluetooth para Wi-Fi) e em 3 s no longe; quem pareia e não se apresenta, em 5 s. A conferência dos emojis tem 1 min no perto e 3 min no longe.

## Speed em rede (sem árbitro)

- O anfitrião é o jogador 0 e o convidado o 1. Cada tela desenha quem está jogando embaixo.
- **Embaralhamento:** cada lado manda o hash de 32 bytes aleatórios e só revela depois de receber o hash do outro. O baralho sai de HKDF(revelações) com Fisher-Yates sem viés.
- **Ninguém decide a ordem sozinho.** Cada jogador mantém o próprio registro de jogadas. Cada jogada diz a carta, a pilha e quantas jogadas do outro já tinha visto (a "base"). Os dois juntam os registros com a mesma regra e chegam ao mesmo estado:
  - uma jogada que viu a jogada do outro fica depois dela;
  - duas jogadas que não se viram (simultâneas) e cabem em qualquer ordem são ordenadas por uma moeda tirada do sorteio conjunto; se só uma ordem deixa as duas valerem, vale essa;
  - se as duas brigam pela mesma pilha (cada uma só vale sozinha), a moeda decide quem fica e a outra carta volta para a mão;
  - se nenhuma vale nem sozinha, as duas caem;
  - uma jogada que fica ilegal na ordem final é descartada nos dois lados, e a carta volta para a mão.
- **Cada jogada recebida é conferida** contra o estado que quem jogou via naquele momento. Carta fora da mão ou pilha que não aceita encerram a partida como trapaça. Um hash desse estado vem junto para detectar divergência.
- **Limites da base:** a base não pode passar do que já mandamos nem voltar (trapaça comprovada). Também não pode ignorar uma jogada nossa mais velha que um limite que acompanha a rede medida (3 × a pior ida e volta recente + 0,5 s, entre 2 e 5 s). Se ignorar, a partida encerra como "conexão instável", porque rede lenta e trapaça se confundem.
- **Largada:** o convidado confirma o "go" e o anfitrião mede a ida e volta. Jogada que chega antes do que a rede medida permite (com 0,4 s de folga) encerra como "conexão instável".
- **Partida interrompida:** se a conexão cai no meio, a mesa fica congelada na tela, com o motivo e sem resultado.
- **Sinal de app modificado:** no fim, se 8 ou mais cartas do jogador voltaram em disputas, a tela avisa que, se isso acontece sempre com o mesmo adversário, o app dele pode estar modificado. É um sinal, não uma acusação: entre jogadores normais isso é raro.
- **Fim:** o fim nunca chega por mensagem. Cada lado deduz do estado, e só quando o outro já confirmou todas as suas jogadas; assim nada que ainda está a caminho muda o resultado.
- **Prazos:** rodada (ou revanche aceita) que não larga em 20 s, jogada sem confirmação por 3 s e "pronto para virar" sem resposta do outro por 10 s encerram a partida. Os prazos rodam em todas as fases. Se a partida já tinha acabado na tela de quem espera a confirmação, o resultado aparece mesmo assim (o perdedor não consegue negar a vitória do outro), marcado como não confirmado.
- Quando o outro sai depois do fim, o resultado continua na tela; só a revanche fica indisponível.
- No multiplayer, abrir o menu não pausa a partida. Sair do app derruba a conexão em até 10 s.

## 21 em rede (sem árbitro)

- Os dois jogam **ao mesmo tempo** contra a mesma banca, em 10 mãos, com 1.000 fichas cada. Acaba antes se alguém ficar sem fichas. Ganha quem tiver mais.
- Cada aparelho simula a mesa inteira e confere cada jogada do outro com as regras de `21.js`. Nenhum resultado viaja: saldo e vencedor são deduzidos, e um hash da mesa anterior vai no começo de cada mão.
- **Cartas.** Diferente do Speed, não há baralho combinado antes, porque saber a próxima carta estragaria o jogo:
  - no começo da mão cada lado cria três correntes de SHA-256 (jogador 0, jogador 1 e banca) e manda só o último elo de cada uma;
  - a carta k de uma fila sai de SHA-256(elo k do anfitrião, elo k do convidado), sem reposição, de um monte de 6 baralhos daquela fila;
  - pedir carta leva o elo de quem pediu, e o outro responde com o dele. Antes da jogada ninguém sabe a carta; depois, ninguém troca, porque o elo precisa dar no anterior;
  - a 2ª carta da banca só abre quando os dois terminaram. Se ela fizer blackjack, volta o que passou da aposta inicial, o que dá as mesmas chances de a banca conferir antes.
- **Tempo:** 15 s para apostar e 15 s por jogada. No fim, o próprio app repete a aposta ou para. Se o outro app não fizer nem isso em mais 6 s, a partida encerra. Duas mãos seguidas sem tocar em nada também encerram, com aviso para os dois.
- **Queda ou saída no meio:** a mesa congela, com o motivo e sem resultado.
- As fichas da partida não se misturam com o saldo do 21 sozinho.

## Limites conhecidos

- **21: sair ao ver carta ruim.** Quem responde ao pedido vê a carta alguns milissegundos antes e pode derrubar a partida. Ela termina sem resultado, e não há placar para manipular.
- **21: robô.** Um app modificado pode seguir a melhor jogada sempre, mas a dica do app já faz isso.

- **No Speed, as cartas não ficam em segredo.** Os dois aparelhos conhecem a semente do baralho, então um app modificado consegue saber a ordem das cartas. Ninguém consegue fazer jogada ilegal, mas esconder as cartas exigiria um protocolo bem mais complexo ("mental poker").
- **O Speed a dois é justo entre amigos, não contra um app modificado.** Sem servidor, "joguei antes de ver a sua" não tem como ser verificado. Na simulação do pentest, um app que finge simultaneidade e disputa na moeda vence cerca de 84% das partidas. Um robô que só reage rápido, sem mentir nada, vence 99%. O app garante o que dá para garantir sem servidor: nenhuma jogada ilegal, nenhuma jogada em nome do outro, nenhum resultado forjado, os dois aparelhos sempre com o mesmo estado e partidas honestas sem falsas acusações.
- **Largada.** Um app modificado pode começar a jogar alguns décimos de segundo antes do outro (no pentest: sem ganho mensurável e pego em parte das tentativas).
- **Abandono seletivo.** Quem revela por último no embaralhamento vê o baralho antes do outro e pode sair antes de jogar. O app mostra a saída; não há placar global para punir.
- **Robô.** Não há como impedir que um app modificado jogue sozinho.
- **Convite.** O convite é um segredo de uso único. Quem receber o texto do convite antes do amigo consegue entrar no lugar dele. A proteção é a conferência dos emojis **com a pessoa, por outro meio** (de perto, ligação ou mensagem): na tela dela precisam aparecer os mesmos emojis. A tela de confirmação diz isso.
- **Caixa do convite.** Quem interceptar o convite pode ocupar a caixa com lixo; o app avisa e volta ao segundo link. Quem gastar a cota do Worker tem o mesmo efeito: só o atalho para.
- **Endereços de rede.** O convite leva endereços de rede do anfitrião (no máximo 8, filtrados) para quem recebe a mensagem; isso é inerente a uma conexão direta. Os servidores STUN públicos também veem o IP de quem conecta.
- **Nearby.** Quem está perto consegue tentar conectar várias vezes. Depois de 10 falhas em 1 minuto a sala ignora conexões por 30 s, e conexões mudas perdem a vaga em 8 s (5 s depois do pareamento sem se apresentar). O nome do jogador é anunciado a quem está perto enquanto a sala está aberta.

## Testes

```
npm run test:net                       # protocolo, criptografia, sessão, convite (Node)
npm i --no-save puppeteer-core
node tests/net/browser-rtc.js          # dois "celulares" no Chrome com WebRTC real (Speed)
node tests/net/browser-21.js           # idem, uma partida inteira de 21
```

Os testes da caixa contra o Worker de verdade estão em `worker/README.md`.

O CI roda `npm run test:net` antes de compilar o APK.

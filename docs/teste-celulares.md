# Roteiro de teste do Speed a dois nos celulares

Use o APK da branch `feat/multiplayer-speed`: Actions › Build APK › a execução mais recente da branch › Artifacts. Instale nos dois celulares.

## Perto (Nearby)

1. Nos dois: Novo jogo › Speed a dois. Digite um nome em cada um.
2. Celular A: Criar sala. Na primeira vez o Android pede permissão de dispositivos próximos (ou de localização no Android 12 ou anterior). Aceite.
3. Celular B: Procurar sala. A sala de A aparece com o nome dele. Toque nela.
4. Os dois mostram 4 emojis. Confira se são iguais e estão na mesma ordem e toque em **São iguais** nos dois.
5. Jogue uma partida inteira. Tente jogar na mesma pilha ao mesmo tempo algumas vezes: uma das cartas volta para a mão.
6. No fim, peça revanche nos dois.

Confira também:
- Com o Bluetooth desligado, o app pede para ligar.
- Com um terceiro celular procurando enquanto A e B estão conectados, a sala não aparece para ele.
- Com A mandando o app para segundo plano durante a partida, B recebe o aviso "A conexão caiu" em até 10 s.
- Com A em "Sala aberta" e o app em segundo plano por um tempo, a sala some da busca de B.

## Longe (convite pelo WhatsApp)

1. Celular A: Criar convite › Compartilhar › mande para B pelo WhatsApp.
2. Celular B: copie a mensagem inteira › Speed a dois › Tenho um convite › Colar › Continuar › Compartilhar a resposta para A.
3. Celular A: copie a resposta › Colar › Conectar.
4. Confiram os emojis um com o outro (por ligação ou mensagem) e toquem em **São iguais**.
5. Joguem uma partida.

Teste em redes diferentes, por exemplo um no Wi-Fi e o outro no 4G/5G. Se aparecer "a rede não permitiu conexão direta", anote quais redes eram: algumas operadoras e Wi-Fi corporativo bloqueiam a conexão direta.

## O que anotar se algo der errado

Modelo e versão do Android de cada celular, modo (perto ou longe), a rede de cada um, em que tela estava e a mensagem que apareceu.

# Segurança do Speed a dois

Registro dos testes de invasão do multiplayer. Cada tipo de ataque foi testado por um agente novo, que recebeu só o código e o tipo de ataque, sem o desenho da solução nem as notas de quem a escreveu. Cada achado precisava vir com prova de conceito executável contra o código real.

## Rodada 1 (commit `dc3c145`)

| Vetor | Resultado | Principais achados |
| --- | --- | --- |
| Atacante na rede | Núcleo cripto resistiu (escuta, MITM, adulteração, colisão de emojis) | Vaga presa no estado "hello" com pings (média) |
| Conexões extras | Limite de 2 jogadores resistiu em JS e no plugin | Sala fechava com 10 falhas; conexão muda segurava a vaga (média/baixa) |
| Repetição e injeção | Nenhuma mensagem forjada aceita em 1.714 variações | Pedidos antes da largada; "bye" com buraco no contador; texto de erro escolhido pelo atacante (média/baixa) |
| Entrada malformada e DoS | ~6 milhões de entradas sem erro fora do esperado | Toque duplo em "Conectar"; timers vazando; corrida no Nearby (baixa) |
| Oponente trapaceiro | Jogada ilegal, embaralhamento e fim forjado resistiram | **Anfitrião furava a fila** (alta); largada antecipada; travar a virada (média/baixa) |
| Android e XSS | Nenhum XSS (8 cargas em todas as telas) | Permissão do Android 12; sala no ar em segundo plano; recordes locais em `innerHTML` (preexistente); sem CSP |
| Criptografia | Compromisso, nonces, reflexão e downgrade resistiram | **psk apagado antes de ser usado** (alta); transcript sem o convite (média) |
| Convite | Forja de resposta e replay resistiram | **SDP do convite fazia o celular mandar pacotes a terceiros** (alta); convite sem validade; texto da conferência induzia a confiar no nome |

### Correções

- **psk apagado:** o pareamento passou a copiar o psk e o contexto, e o transcript inclui o id do convite e o hash da chave do anfitrião. Um teste de regressão garante que quem tem o convite adulterado não chega aos emojis.
- **Anfitrião furando a fila:** o Speed em rede foi reescrito **sem árbitro** (ver `multiplayer.md`). Com jogadores iguais, as disputas e as vitórias ficam equilibradas (teste com 300 partidas). Cada trapaça da lista virou um teste, dos dois lados.
- **SDP:** filtro de candidatos (só UDP host/srflx, porta ≥ 1024, sem loopback/multicast/link-local, no máximo 8) e exigência de uma única seção de dados.
- **Convite:** carrega a data de criação e vence em 15 minutos; o toque duplo em "Conectar" é ignorado; a espera da conexão é cancelável.
- **Sala Nearby:** falhas contam numa janela de 1 minuto e pausam a sala por 30 s em vez de fechá-la. Conexão muda perde a vaga em 3 s, quem não se apresenta em 5 s, e o plugin libera conexão pendente em 10 s. Pares fechados saem da memória. O plugin limita a 60 mensagens por segundo, para de anunciar quando o app vai para segundo plano sem partida, e uma página nova limpa salas antigas.
- **Interface:** a tela dos emojis manda conferir com a pessoa por outro meio, e o nome recebido aparece só como detalhe. Erros antes da partida usam uma frase neutra.
- **Android:** o pedido de localização do Android 12 inclui COARSE, e o manifesto deixou de usar `neverForLocation` (revertido na 1.7.6: a lista oficial do Nearby usa a marca, e sem ela o Android 13+ exige uma permissão de localização que o app não pede).
- **Preexistentes:** recordes do armazenamento local só entram na tela como números, e a página tem CSP. `'unsafe-inline'` em script é necessário porque, em WebViews antigos, o Capacitor injeta a ponte nativa como script inline.

## Limites aceitos

Estão em "Limites conhecidos" em `multiplayer.md`: cartas visíveis para um app modificado, moeda das disputas com base atrasada em até 1,5 s, abandono seletivo, robôs, convite interceptado (mitigado pela conferência dos emojis com a pessoa) e endereços de rede no convite.

## Rodada 2 (commit `c5ddf61`, agentes novos, sem acesso à documentação)

| Vetor | Resultado | Principais achados |
| --- | --- | --- |
| Atacante na rede | Cripto e canal resistiram; MITM só com emojis diferentes | Vizinho segura a sala Nearby parado na confirmação (média) |
| Conexões extras | Nunca houve 2ª vaga em nenhuma fase | A pausa contra abuso vira negação de serviço (média); conexão pendente segura a vaga (baixa) |
| Repetição e injeção | 76 adulterações de transporte e 57 injeções de jogo barradas | Moeda previsível; atraso de rede virava "trapaça" contra honesto; prazos fora da mesa não rodavam |
| Entrada malformada e DoS | ~1,3 milhão de entradas sem erro inesperado | IPv6 não canônico passava pelo filtro do convite (baixa) |
| Oponente trapaceiro | 26 de 26 mensagens maliciosas barradas; 60 de 60 resultados iguais | **Roubo de disputas com base velha + moeda conhecida: 74 a 79% de vitórias** (alta); perdedor negava a vitória; virada lenta |
| Android e XSS | Nenhum XSS | CSP com `'unsafe-inline'`; corridas e lista de salas lotável no plugin |
| Criptografia | psk e contexto chegam à derivação; compromisso e canal resistiram | **Moeda de desempate fixa por rodada** (defeito do FNV: o anfitrião ganhava todas as disputas empatadas) |
| Convite | Forjas, réplicas e bombas resistiram | IPs de rede local e públicos arbitrários ainda passavam no SDP (média) |

### Correções

- **Disputas:** quando duas jogadas simultâneas brigam pela mesma pilha, as duas voltam. A moeda passou a usar uma mistura de 32 bits com semente SHA-256 das revelações. Rodando a prova de conceito do pentest contra o código novo, o trapaceiro ficou com 40 a 46% de vitórias, igual ao honesto (antes, 74 a 79%).
- **Prazos:** rodam em todas as fases (a cola do multiplayer chama `tick()` a cada 0,5 s). Confirmação em 3 s, virada em 10 s, rodada e revanche em 20 s. O vencedor vê a vitória mesmo se o perdedor parar de confirmar (prova de conceito: 46 de 46).
- **Rede lenta:** atraso na largada e base velha encerram como "conexão instável", não como trapaça.
- **Convite:** só nomes mDNS do WebRTC como candidato local; IP só público, no máximo 2, com IPv6 interpretado por completo.
- **Plugin:** número de tentativa nos prazos e nas respostas atrasadas, lista de salas que descarta a mais antiga, limpeza única por endpoint, prazo de conexão pendente de 6 s, nomes sem marcas combinantes nem caracteres invisíveis. Compilado contra stubs com os cenários do pentest.
- **CSP:** `script-src 'self'` sem inline, com `android.minWebViewVersion = 100` (a ponte do Capacitor entra por script de início de documento, fora da CSP).
- **Interface:** resultado fica na tela se o outro sai depois do fim.

### Limites aceitos nesta rodada

- **Vizinho por perto (Nearby):** quem está perto consegue atrapalhar a sala com tentativas repetidas, ou ficar parado na tela dos emojis até 1 minuto. O anfitrião vê os emojis e pode recusar. É o equivalente a interferir no rádio.
- **Convite interceptado:** quem tem o texto do convite entra no lugar do amigo. A defesa é conferir os emojis com a pessoa por outro meio.
- **Plugins nativos alcançáveis por um XSS** (troca do caminho do servidor, instalador de APK): nenhum XSS foi encontrado, e a CSP agora barra script inline. O atualizador do app baixar APK sem conferir hash é anterior ao multiplayer e fica como recomendação.

## Rodada 3 (commit `411f399`, agentes novos, só nos vetores corrigidos)

| Vetor | Resultado | Achados |
| --- | --- | --- |
| Criptografia | Nada quebrado: psk e contexto chegam à derivação com qualquer tipo de buffer; moeda sem viés nem correlação | Moeda ainda decidia quando nenhuma das duas jogadas valia sozinha (baixa); testar emojis e abortar no Nearby (baixa, ~1 em 800 mil por pareamento) |
| Conexões extras | Nunca houve 2ª vaga, nem com 20 conexões simultâneas | Vizinho parado na confirmação segurava a vaga 60 s por vez; pausa trava o legítimo (inerente) |
| Entrada malformada e DoS | ~70 mil quadros e eventos e 142 mil operações concorrentes no plugin Java sem erro, travamento ou vazamento | Travar na confirmação não disparava a pausa (baixa) |
| Convite | **Candidato escondido atrás de `\n` solto passava pelo filtro do SDP** | O agente foi interrompido pelos filtros de segurança da Anthropic antes do relatório; a prova de conceito ficou e foi usada para corrigir. Uma revisão nova, só em Node, não achou outra brecha (cerca de 900 mil entradas) e apontou 4 ajustes baixos |

### Correções

- **SDP:** quebra de linha solta e linha fora do formato `x=` são recusadas; atributo que cite "candidate" fora do formato exato é descartado; a versão limpa é a que vai para o WebRTC; faixas não roteáveis e mDNS em maiúsculas saem. A prova de conceito do agente agora falha nas três variantes.
- **Disputas:** jogadas simultâneas que não valem nem sozinhas caem juntas (a moeda não decide mais nada que mude o resultado).
- **Nearby:** confirmação em 30 s; quem trava no pareamento ou na confirmação pesa 5 tentativas, e 2 travadas pausam a sala por 15 s (prova de conceito: recusas ao legítimo caíram de 112 para 12 em 10 ciclos); a ponte JS tem teto próprio de conexões.

### Limites aceitos

- Quem está perto consegue atrapalhar a sala Nearby (tentativas repetidas, 32 salas falsas na lista). Não há autenticação no nível do rádio; o equivalente é interferir no Bluetooth.
- Quem revela por último no embaralhamento pode desistir depois de ver o baralho; a desistência aparece como saída.
- O código do convite (com o segredo) fica na mensagem e na área de transferência até o convite vencer.

## Rodada 3, oponente trapaceiro (relatório final)

O agente mediu 19 estratégias nos dois papéis com bots de mesma velocidade, rodando as classes reais do protocolo.

- **Achado alto:** a regra da rodada 2, que anulava as duas cartas numa disputa, era explorável. O trapaceiro fingia simultaneidade, anulava a jogada do honesto e jogava de novo na hora: 98% de vitórias.
- **Correção:** a disputa voltou a ser decidida pela moeda, e quem perde só devolve a própria carta. Com a prova de conceito do agente contra o código novo, o roubo caiu para 82 a 87%, o mesmo patamar da melhor correção que ele mediu (moeda imprevisível, 84%). Entre honestos, as cartas devolvidas por partida caíram de cerca de 4,5 para cerca de 1,1.
- **Largada:** a folga passou a usar a ida e volta medida no "go" (confirmado pelo convidado) mais 0,4 s. Largar antes deixou de dar vantagem e é pego em 20 a 41% das tentativas.
- **Falsos positivos:** o limite de "base velha" acompanha a rede medida (3 × a pior ida e volta recente + 0,5 s, entre 2 e 5 s). Em 750 partidas honestas simuladas com redes ruins (picos, rota assimétrica, Bluetooth), só 1 foi encerrada. Antes eram 14% com picos e 94% com rota assimétrica.
- **Desistência:** se a conexão cai no meio, a mesa fica na tela com "Partida interrompida", em vez de sumir.
- **Sinal:** 8 ou mais cartas devolvidas numa partida geram um aviso no fim. No pentest, isso dá cerca de 2,5% de falso positivo e pega cerca de 75% dos trapaceiros agressivos.

**Conclusão:** contra um app modificado, o limite é inerente a um jogo de reflexo sem servidor. Um robô honesto já vence 99%. O que o protocolo impede de fato resistiu em todas as rodadas: jogada ilegal, jogada em nome do outro, resultado forjado, estados diferentes nos dois aparelhos e escuta ou adulteração da conexão.

## Mesa com amigos, lista de amigos e 21 a dois (dezembro de 2026)

Agentes independentes, um ataque por agente, só com o código e tudo local. Todo achado precisou de prova que roda. Cada um virou teste em `tests/net/test-table.js` ou `tests/net/test-friends.js`, salvo os do código Java, que não roda nos testes.

### Achados graves, corrigidos

| Problema | Correção |
| --- | --- |
| Espiar a carta de outro e pedir revanche antes da conferência apagava a prova | A revanche espera todos abrirem as sementes |
| Uma queixa sobre o baralho fazia todos abrirem as cartas, e a mão podia seguir ou ser cancelada a favor de alguém | Quem reclama mostra só a própria carta, e todos conferem na hora. Queixa falsa expulsa quem reclamou e não abre mais nada |
| Mão de onze com parceiro robô mandava as cartas da pessoa a quem criou a mesa | Só vai para quem é da mesma dupla |
| Segurar a chave de alguém fazia essa pessoa perder a vez e ser tirada | Cada obrigação tem prazo próprio, e o tempo de quem espera não corre |
| Reclamar da própria carta já aberta anulava a mão, sempre que se quisesse | Carta aberta não conta como repetida contra ela mesma |
| Queixa verdadeira com tudo apostado expulsava a vítima | A queixa vale para quem recebeu a carta, mesmo depois de aberta |
| Desistir devendo uma chave deixava o cúmplice escolher se a mão valia | Jogar devendo chave é trapaça |
| Quem criou a mesa pedia truco e corria pelo robô parceiro do adversário | Havendo gente na dupla, só ela responde |
| Cúmplice que já tinha desistido saía para cancelar uma aposta perdida | Desistir entrega junto as chaves da mesa, e a saída não cancela a mão |

### Outros pontos corrigidos

- **Inocente acusado:** mensagens honestas que cruzavam com o fim da mão ou da partida viravam trapaça.
- **Mesa travada:** pontos a mais no baralho, queixa no fim, etiquetas não enviadas e duas quedas juntas.
- **Jogada segurada:** quem criou a mesa podia soltá-la quando o valor já tinha mudado. Jogada feita antes da última mudança não vale mais.
- **Link de grupo:** entupir a sala, reabri-la no lugar do dono, voltar depois de ser tirado.
- **Rede ruim:** 20 s sem conexão não tiram ninguém, e o app em segundo plano não é cobrado pelo tempo parado.
- **Perto:** um vizinho fazia a sala sumir da busca. O plugin voltou a anunciar em todos os casos.
- **Mesa de dois:** a trapaça comprovada congelava o aparelho honesto.
- **Truco:** segurar uma chave impedia a dupla de se ver na mão de onze, ou deixava fugir da mão sem perder o ponto.
- **Repasse:** uma mensagem no tamanho máximo crescia ao ser repassada e derrubava todos. Reações em enxurrada derrubavam quem estava com a rede ruim.
- **21:** aviso de "ficou parado" não chegava, e um engasgo de 7 s encerrava a partida.

### Limites aceitos

- Combinar cartas por fora.
- Quem cria a mesa vê as cartas dos robôs, escolhe as jogadas deles (pode fazer um robô jogar mal), pode encerrar a mesa e pode tirar alguém. Se disser que a pessoa trapaceou ou travou, a tela mostra que é a palavra dele.
- Trapaça no embaralhamento que não estraga cartas só aparece na conferência do fim da partida.
- Um cúmplice pode estragar o baralho para cancelar uma mão, mas é identificado, mesmo que já tenha saído.
- Quem sai no meio da mão, sem ter desistido, cancela aquela mão no poker e perde o que apostou.
- No poker, se a desistência de alguém cruzar com uma saída que muda a vez, ela é ignorada, mas as chaves da mesa já foram. Só serve se todos os outros estiverem combinados.
- No 21, um app modificado pode largar a partida ao ver que perdeu. A tela diz que ele saiu antes de mostrar a banca.
- Quem tem o link, ou está por perto com rádio, consegue atrapalhar a entrada enquanto continuar tentando.
- O operador do Worker vê endereços IP e horários e pode negar o serviço. Não lê convites nem nomes.

## 21 a dois

O 21 usa o mesmo pareamento, canal e sessão das rodadas acima, com um protocolo de jogo novo (`www/net/21-net.js`). Passou pela rodada de dezembro de 2026, acima, sem achado de carta vista antes da hora ou jogada ilegal. Há também testes automáticos das trapaças previstas (`tests/net/test-21-net.js`): elo inventado, repetido ou adiantado, compromisso copiado, jogada ilegal ou fora de ordem, aposta inválida, trocar a aposta depois das cartas, abrir a banca antes da hora, mesa adulterada e segurar a partida.
A sessão mudou em um ponto: o convidado que aceita mais de um jogo espera a apresentação do anfitrião antes de mandar a dele.

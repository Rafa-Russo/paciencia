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
- **Android:** o pedido de localização do Android 12 inclui COARSE, e o manifesto deixou de usar `neverForLocation`, que pode esconder aparelhos da busca.
- **Preexistentes:** recordes do armazenamento local só entram na tela como números, e a página tem CSP. `'unsafe-inline'` em script é necessário porque, em WebViews antigos, o Capacitor injeta a ponte nativa como script inline.

## Limites aceitos

Estão em "Limites conhecidos" em `multiplayer.md`: cartas visíveis para um app modificado, moeda das disputas com base atrasada em até 1,5 s, abandono seletivo, robôs, convite interceptado (mitigado pela conferência dos emojis com a pessoa) e endereços de rede no convite.

## Rodada 2

Ver abaixo, após o reteste com agentes novos.

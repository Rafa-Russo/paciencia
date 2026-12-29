# Caixa do convite

Cloudflare Worker que leva a resposta do convidado ao anfitrião, para o Speed a dois precisar de um link só.
Também guarda a sala do link de grupo (até 5 pedidos de entrada por vez, 10 minutos) e o correio da lista de amigos (convites por 10 minutos, cartões de amizade por 7 dias; some depois de 6 meses sem uso).
A partida continua direta entre os celulares. Tudo que ele guarda chega cifrado, e ele não tem a chave.

## Publicar pela primeira vez

1. Crie uma conta grátis em https://dash.cloudflare.com/sign-up
2. No computador, dentro da pasta `worker`:
   ```
   npm ci
   npx wrangler login
   npx wrangler deploy
   ```
   O último comando mostra o endereço, como `https://paciencia-caixa.SEU-NOME.workers.dev`.
3. Na raiz do projeto, ligue o app a esse endereço e gere o APK:
   ```
   npm run box:url -- https://paciencia-caixa.SEU-NOME.workers.dev
   ```
   Para desligar: `npm run box:url -- off`. Sem endereço, o convite usa os dois links.

## Publicar pelo GitHub (opcional)

Crie os Secrets `CLOUDFLARE_API_TOKEN` (modelo "Edit Cloudflare Workers") e `CLOUDFLARE_ACCOUNT_ID`. Mudanças em `worker/` na `main` passam a ser publicadas sozinhas.

## Testar

```
cd worker && npx wrangler dev --var ALLOWED_ORIGINS:https://localhost,http://localhost:8123
node tests/net/worker.js        # regras do Worker (em outro terminal, na raiz)
node tests/net/browser-box.js   # dois Chromes; espere 1 minuto depois do anterior, por causa do limite por IP
```

## Limites

- 60 escritas (uma mesa de 6 na mesma rede usa 11) e 120 leituras por minuto por IP; uma resposta por caixa, até 5 KB.
- A checagem de origem só barra outros sites no navegador. Fora dele, qualquer programa pode chamar o Worker e gastar a cota.
- O app consulta a cada 2 s nos 2 primeiros minutos e depois a cada 4 s: cerca de 180 pedidos num convite abandonado.

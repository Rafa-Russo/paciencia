# Versão web

O mesmo jogo do APK, em `https://rafa-russo.github.io/paciencia/`. `tools/build-web.js` junta `www/` (o jogo) e `web/` (o que só o navegador usa) em `dist-web/`.

```
npm run web          # monta e abre em http://localhost:8080
npm run build:web    # só monta
node tests/web.js    # teste de ponta a ponta (instruções no arquivo)
```

| Arquivo | Papel |
| --- | --- |
| `web/web.js` | Links de convite, abrir o app instalado, instalação, aviso ao sair no meio da partida |
| `web/entrar.html`, `web/entrar.js` | Entrada de quem abre um convite sem o app. Fora do cache offline |
| `web/sw.js` | Uso offline. Responde sempre do cache; versão nova entra na abertura seguinte, nunca no meio do jogo |
| `web/manifest.webmanifest`, `web/*.png` | Instalação na tela inicial |
| `.github/workflows/deploy-web.yml` | Publica na branch `gh-pages` a cada mudança na `main` |

## Convites

- O link é `https://<worker>/j#<código>`. Com o app instalado, o Android abre o app direto, sem navegador (App Links): `worker/src/link.js` autoriza o app e o `AndroidManifest.xml` pede o endereço. O Android confere isso ao instalar ou atualizar, então o Worker precisa estar no ar antes.
- Sem o app, o Worker manda para `web/entrar.html`. No Android ela oferece o app, o navegador ou baixar. Nos outros aparelhos, segue para o jogo. Antes de seguir, troca o site guardado no navegador pela versão atual, para um convite novo nunca cair num site antigo.
- A resposta de um convite (só quando a caixa falha) continua indo pelo endereço do site: quem convidou pode estar no navegador.
- O código vai depois do `#`, que não vai ao servidor. O código sai do endereço assim que é lido.
- No Android, a página tenta abrir o app. Sem o app, oferece jogar no navegador. Nos outros aparelhos, joga no navegador.
- Se a caixa do convite falhar, o link de resposta abre em outra aba. A resposta passa para a aba do convite pelo armazenamento local e é apagada em seguida.

## Diferenças para o app

- Sem o modo perto (o Nearby só existe no Android).
- Jogo salvo e recordes ficam no navegador, separados do app.
- Com o celular deitado, placar e botões vão para os lados. O app trava em pé.
- O navegador pode congelar a aba em segundo plano. Quem convida precisa voltar para ela.

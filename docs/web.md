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
| `web/sw.js` | Uso offline. Responde sempre do cache; versão nova entra na abertura seguinte, nunca no meio do jogo |
| `web/manifest.webmanifest`, `web/*.png` | Instalação na tela inicial |
| `.github/workflows/deploy-web.yml` | Publica na branch `gh-pages` a cada mudança na `main` |

## Convites

- O link abre o site com o código depois do `#`, que não vai ao servidor. O código sai do endereço assim que é lido.
- No Android, a página tenta abrir o app. Sem o app, oferece jogar no navegador. Nos outros aparelhos, joga no navegador.
- Se a caixa do convite falhar, o link de resposta abre em outra aba. A resposta passa para a aba do convite pelo armazenamento local e é apagada em seguida.

## Diferenças para o app

- Sem o modo perto (o Nearby só existe no Android).
- Jogo salvo e recordes ficam no navegador, separados do app.
- Com o celular deitado, placar e botões vão para os lados. O app trava em pé.
- O navegador pode congelar a aba em segundo plano. Quem convida precisa voltar para ela.

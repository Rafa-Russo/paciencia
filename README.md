# Paciência

Klondike sem anúncios, com 4 temas de carta (Flat, Clássico, Escuro coral, Escuro dourado), cartas de leitura fácil, desfazer e jogo salvo automaticamente.

O jogo é uma página só (`www/index.html`) empacotada como app Android com Capacitor.

## Gerar uma nova versão do APK

1. Aumente o campo `version` no `package.json` (por exemplo `1.0.1`).
2. Faça commit e push na `main`.

O GitHub Actions compila o APK e cria a Release `v1.0.1` com o arquivo `Paciencia-1.0.1.apk`. Push sem mudar a versão só gera o APK em Actions > Artifacts.

## Assinatura

O APK é assinado com `android/app/paciencia.jks` (senha `paciencia`), para que cada versão atualize a anterior sem desinstalar. Mantenha o repositório privado.

## Jogos, dica e baralhos (v1.1)

- Jogos: Klondike (1 ou 3 cartas), FreeCell e Spider (1, 2 ou 4 naipes).
- Regras, solucionador (usado na dica) e arte das cartas vêm da biblioteca [Toranpu](https://www.npmjs.com/package/@johnmorrisdotca/toranpu) (MIT), empacotada em `www/vendor/toranpu.js` (`npm run build:vendor`).
- Arte dos baralhos "Inglês clássico" (figuras de Dmitry Fomin, CC0) e "Realista" (Byron Knoll, domínio público).
- Testes automáticos: `npm test` (Chrome headless).

## Assinatura do APK

A chave de assinatura não fica no repositório. O workflow lê os Secrets `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_PASSWORD` e `KEY_ALIAS`.

# Lançamento

## Gerar uma versão

1. Aumente `version` no `package.json`.
2. Faça commit e push na `main`.

O workflow `.github/workflows/build-apk.yml` grava a versão em `www/version.js`, sincroniza o Capacitor, compila o APK assinado e cria a Release `v<versão>` com `Paciencia-<versão>.apk`.
Antes de compilar, ele roda `npm test` e `npm run test:net`: se um teste falha, nada é publicado.
Se a Release dessa versão já existe, o APK fica só em Actions > Artifacts.
O `versionCode` do Android é o número da execução do workflow.

## Assinatura

A chave não fica no repositório (`*.jks` e `*.keystore` estão no `.gitignore`).
O workflow lê estes Secrets do GitHub:

| Secret | Conteúdo |
| --- | --- |
| `KEYSTORE_BASE64` | arquivo `.jks` codificado em base64 |
| `KEYSTORE_PASSWORD` | senha do keystore |
| `KEY_PASSWORD` | senha da chave |
| `KEY_ALIAS` | apelido da chave |

Sem os Secrets o workflow falha logo no início, com mensagem explicando.
Guarde uma cópia do `.jks` e das senhas fora do GitHub. Trocar a chave obriga a desinstalar o app antes de instalar a nova versão, e a trocar o certificado em `worker/src/link.js` (o build falha se for outro): sem isso, os convites voltam a abrir no navegador.

Para gerar uma chave nova:

```
keytool -genkeypair -v -keystore paciencia-release.jks -alias paciencia -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 paciencia-release.jks
```

## Verificação de atualização

Ao abrir, depois de 4 segundos e no máximo uma vez a cada 20 horas, o app consulta `releases/latest` da API do GitHub.
Se há versão maior, baixa o APK para o cache e mostra um ponto vermelho em Config.. Tocar em "Atualizar" abre o instalador do Android.

- Falhas (sem internet, sem APK na Release) são ignoradas em silêncio.
- A consulta sem token só funciona com o repositório público.
- O Android sempre pede um toque para instalar, não há instalação totalmente silenciosa.
- Só roda no app instalado e quando `APP_VERSION` não é `dev`.

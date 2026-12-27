# Desenvolvimento

## Rodar

Abra `www/index.html` no navegador. Parâmetros úteis depois do `#`, combináveis com `&`:

| Parâmetro | Efeito |
| --- | --- |
| `fresh` | ignora o jogo salvo |
| `seed=123` | distribuição fixa |
| `variant=k1` | modo (`k1`, `k3`, `fc`, `s1`, `s2`, `s4`, `bj` para o 21, `tr2` e `tr4` para o truco, `pk4` e `pk6` para o poker) |
| `theme=oled`, `deck=ingles` | tema e baralho |
| `icons=emblema` | estilo dos ícones dos jogos (`carta` ou `emblema`) |
| `sheet=new` ou `sheet=cfg` | abre uma janela |
| `noanim` | sem animação de entrada |

## Testes

```
npm install
npm test
```

Os testes rodam em Chrome headless (`tests/run.sh`) e cobrem distribuições, jogadas aleatórias, desfazer, dica, toque e arrasto, trocas de tema e baralho, solucionador, busca exata, jogos garantidos, recordes e verificação de atualização.
`sh tests/run.sh tests/monkey.js 600000` roda o teste "macaco" (toques aleatórios, procura travamentos).
`npm run test:cartas` testa as regras e os robôs do truco e do poker, no Node. `sh tests/run.sh tests/mesa.js 60000000` joga partidas inteiras nas telas deles, só por toques. Os dois já fazem parte do `npm test`.
`npm run test:21` testa só as regras do 21, no Node (já faz parte do `npm test`).
`npm run test:perf` mede o tempo real da busca exata, que o `run.sh` não consegue medir porque usa tempo virtual.

## Atualizar a Toranpu

```
npm install @johnmorrisdotca/toranpu@latest
npm run build:vendor
```

Depois rode os testes e refaça a medição de dificuldade se o solucionador mudou.

## Convenções

- Sem framework e sem etapa de build para o jogo. `www/` roda como está.
- Textos da interface curtos e diretos, em português.
- Jogo novo no menu? Siga [icones.md](icones.md) para desenhar os ícones.
- Mexeu na lógica? Acrescente um teste em `tests/test.js`.

#!/bin/sh
# Roda os testes automáticos no Chrome headless. Uso: sh tests/run.sh [arquivo] [orçamento ms]
cd "$(dirname "$0")/.." || exit 1
T="${1:-tests/test.js}"; BUDGET="${2:-90000}"
cp "$T" www/test.js
python3 - <<'PY'
# app.js e speed.js entram inline: assim os erros de JavaScript aparecem com a mensagem real (file:// esconde)
s = open('www/index.html').read()
# a página de teste injeta scripts inline; a CSP de produção (sem inline) é testada à parte em tests/net/browser-rtc.js
import re
s = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', '', s)
for f in ('speed.js', '21.js', 'truco.js', 'poker.js', 'robos.js', 'mesa.js', 'amigos.js', 'app.js'):
    s = s.replace('<script src="%s"></script>' % f, '<script>' + open('www/' + f).read().replace('</script', '<\\/script') + '</script>')
s = s.replace('</body>', '<script src="test.js"></script></body>')
open('www/test.html', 'w').write(s)
PY
google-chrome --headless=new --no-sandbox --virtual-time-budget=$BUDGET --dump-dom "file://$PWD/www/test.html#fresh&noanim" 2>/dev/null \
 | python3 -c "
import re, sys, html
m = re.search(r'<pre id=\"res\">(.*?)</pre>', sys.stdin.read(), re.S)
r = html.unescape(m.group(1)) if m else 'SEM RESULTADO'
print(r)
# falha, erro no meio ou nenhum resultado: o comando sai com erro, para o npm test parar
sys.exit(0 if re.search('^PASS', r, re.M) and not re.search('^(FAIL|ERR)', r, re.M) else 1)"
R=$?
rm -f www/test.js www/test.html
exit $R

#!/bin/sh
# Roda os testes automáticos no Chrome headless. Uso: sh tests/run.sh
cd "$(dirname "$0")/.." || exit 1
cp tests/test.js www/test.js
sed 's#<script src="app.js"></script>#<script src="app.js"></script><script src="test.js"></script>#' www/index.html > www/test.html
google-chrome --headless=new --no-sandbox --virtual-time-budget=90000 --dump-dom "file://$PWD/www/test.html#fresh&noanim" 2>/dev/null \
 | python3 -c "import re,sys,html;m=re.search(r'<pre id=\"res\">(.*?)</pre>',sys.stdin.read(),re.S);print(html.unescape(m.group(1)) if m else 'SEM RESULTADO')"
rm -f www/test.js www/test.html

#!/bin/sh
# Mede o tempo real da análise "sem saída" (Chrome sem relógio virtual). Uso: sh tests/perf.sh
cd "$(dirname "$0")/.." || exit 1
cp tests/perf.js www/perf.js
sed 's#<script src="app.js"></script>#<script src="app.js"></script><script src="perf.js"></script>#' www/index.html > www/perf.html
google-chrome --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=/tmp/perfprof "file://$PWD/www/perf.html#fresh&noanim" >/dev/null 2>&1 &
PID=$!
for i in $(seq 1 120); do
  T=$(curl -s http://127.0.0.1:9333/json | python3 -c "import sys,json;print([x['title'] for x in json.load(sys.stdin) if x['type']=='page'][0])" 2>/dev/null)
  case "$T" in PERF*) break;; esac; sleep 2
done
echo "$T"
kill $PID 2>/dev/null; rm -f www/perf.js www/perf.html

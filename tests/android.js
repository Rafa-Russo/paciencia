/* Ajustes do Android que os testes no Chrome não enxergam. Uso: node tests/android.js */
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../android/app/src/main/java/com/russo/paciencia/MainActivity.java'), 'utf8').replace(/\/\/.*/g, '');
const at = src.indexOf('setTextZoom(100)'), ok = at > src.indexOf('super.onCreate(') && at > 0;
console.log((ok ? 'PASS' : 'FAIL') + ' a letra do celular não muda o tamanho das cartas (textZoom fixo em 100, depois do onCreate)');
process.exit(ok ? 0 : 1);

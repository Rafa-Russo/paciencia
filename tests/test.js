(async()=>{
const out=[];const ok=(n,c,x)=>out.push((c?'PASS ':'FAIL ')+n+(c?'':' '+(x||'')));
const P=window.__pac;const wait=ms=>new Promise(r=>setTimeout(r,ms));
let seedR=12345;const rr=()=>{seedR=(seedR*1103515245+12345)&0x7fffffff;return seedR/0x7fffffff};
function count(){const A=P.GAMES[P.S.game];return A.view(P.S.table).reduce((a,p)=>a+p.cards.length,0)}
function domOk(){ // every inst el exists, positions set, instances per pile match table
  const A=P.GAMES[P.S.game];const view=A.view(P.S.table);const pi=P.pileInsts();
  for(const p of view){const arr=pi.get(p.key);if(!arr||arr.length!==p.cards.length)return 'pile '+p.key;
    for(let i=0;i<arr.length;i++)if(arr[i].num!==p.cards[i])return 'card '+p.key+i;}
  const n=P.insts().filter(Boolean).length;if(n!==count())return 'insts '+n+' vs '+count();
  const els=document.querySelectorAll('#board .card').length;if(els!==n)return 'els '+els;return null}
for(const v of P.VARIANTS){
  P.startVariant(v.id,{seed:7,noAnim:true});await wait(50);
  const A=P.GAMES[v.game];const exp=v.game==='spider'?104:52;
  ok(v.id+' deal count',count()===exp,count());
  ok(v.id+' dom after deal',!domOk(),domOk());
  let n=0,bad=null;const h0=P.S.hist.length;
  for(let i=0;i<200&&!P.S.won;i++){
    const ms=A.moves(P.S.table);if(!ms.length)break;
    const m=ms[Math.floor(rr()*ms.length)];
    if(!P.applyMove(m)){bad='rejected '+JSON.stringify(m);break}
    n++;const d=domOk();if(d){bad=d;break}
    if(count()!==exp){bad='count';break}
  }
  ok(v.id+' random play '+n,!bad,bad);
  // undo all
  let u=0;while(P.S.hist.length){P.undo();u++}
  ok(v.id+' undo all '+u,JSON.stringify(P.S.table)===JSON.stringify(A.deal(7,v.opts))&&!domOk(),domOk());
  // hint legality over a playthrough using hints only
  let hbad=null,hn=0,solvedHint=0;
  for(let i=0;i<400&&!P.S.won;i++){
    const h=P.hintMove(P.S.table);if(!h)break;
    if(h.solved)solvedHint++;
    const info=P.describeHint(h);if(!info.text){hbad='notext';break}
    if(!P.applyMove(h.move)){hbad='illegal hint '+JSON.stringify(h.move);break}hn++;
    if(domOk()){hbad=domOk();break}
    if(A.finishing(P.S.table)){const f=A.finishing(P.S.table);for(const m of f)if(!P.applyMove(m))break;}
  }
  const prog=v.game==='klondike'?P.S.table.foundation.reduce((a,b)=>a+b,0):v.game==='spider'?P.S.table.done.length:P.S.table.foundation.reduce((a,b)=>a+b,0);
  ok(v.id+' hints '+hn+' (solver '+solvedHint+') won='+P.S.won+' progress='+prog+' moves='+P.S.moves,!hbad,hbad);
}
// UI checks on klondike: show hint highlights, tap, drag
P.startVariant('k3',{seed:7,noAnim:true});await wait(50);
P.showHint();await wait(50);
ok('hint highlight',document.querySelectorAll('.hint').length>0);
ok('hint toast',document.querySelector('#toast').classList.contains('on')&&document.querySelector('#toast').textContent.length>5,document.querySelector('#toast').textContent);
function pe(type,x,y,t){(t||window).dispatchEvent?0:0;const ev=new PointerEvent(type,{clientX:x,clientY:y,pointerId:1,bubbles:true,button:0,isPrimary:true});return ev}
// tap stock
const stockBefore=P.S.table.stock.length;
const st=P.insts().find(i=>i&&i.pile==='s');const sr=st.el.getBoundingClientRect();
st.el.dispatchEvent(pe('pointerdown',sr.left+5,sr.top+5));window.dispatchEvent(pe('pointerup',sr.left+5,sr.top+5));
ok('tap stock draws 3',P.S.table.stock.length===stockBefore-3&&P.S.table.waste.length===3,P.S.table.stock.length);
// tap-move: find a column top with an available tap move
P.startVariant('k1',{seed:7,noAnim:true});await wait(50);
let tapped=false;
for(let tries=0;tries<30&&!tapped;tries++){
  const t=P.S.table;
  for(let c=1;c<=7&&!tapped;c++){const col=t.tableau[c-1];if(!col.cards.length)continue;const sp={pile:String(c),index:col.cards.length-1};const m=P.GAMES.klondike.tap(t,sp);
    if(m){const inst=P.pileInsts().get(String(c))[col.cards.length-1];const r=inst.el.getBoundingClientRect();const cnt=P.S.moves;
      inst.el.dispatchEvent(pe('pointerdown',r.left+8,r.top+8));window.dispatchEvent(pe('pointerup',r.left+8,r.top+8));
      tapped=P.S.moves===cnt+1;ok('tap moves card',tapped);}}
  if(!tapped){P.doStock();}
}
if(!tapped)ok('tap moves card',false,'no tap found');
// drag: legal move via moveFor
P.startVariant('k1',{seed:7,noAnim:true});await wait(50);
let dragged=false;
for(let tries=0;tries<40&&!dragged;tries++){
  const t=P.S.table;
  for(let c=1;c<=7&&!dragged;c++){const col=t.tableau[c-1];if(!col.cards.length)continue;
    for(let d=1;d<=7&&!dragged;d++){if(d===c)continue;const sp={pile:String(c),index:col.cards.length-1};const m=P.GAMES.klondike.moveFor(t,sp,String(d));
      if(m&&t.tableau[d-1].cards.length){const inst=P.pileInsts().get(String(c))[col.cards.length-1];const r=inst.el.getBoundingClientRect();
        const dst=P.pileInsts().get(String(d));const dr=dst[dst.length-1].el.getBoundingClientRect();const cnt=P.S.moves;
        inst.el.dispatchEvent(pe('pointerdown',r.left+8,r.top+8));
        window.dispatchEvent(pe('pointermove',r.left+30,r.top+30));
        window.dispatchEvent(pe('pointermove',dr.left+8,dr.top+dr.height*.3));
        window.dispatchEvent(pe('pointerup',dr.left+8,dr.top+dr.height*.3));
        dragged=P.S.moves===cnt+1;ok('drag moves card',dragged,P.S.moves+' '+cnt);}}}
  if(!dragged)P.doStock();
}
if(!dragged)ok('drag moves card',false,'none');
// drop outside returns
{const t=P.S.table;let c=1;while(!t.tableau[c-1].cards.length)c++;const inst=P.pileInsts().get(String(c)).slice(-1)[0];const r=inst.el.getBoundingClientRect();const cnt=P.S.moves;
 inst.el.dispatchEvent(pe('pointerdown',r.left+8,r.top+8));window.dispatchEvent(pe('pointermove',r.left+9,r.top+300));window.dispatchEvent(pe('pointerup',r.left+9,r.top+300));
 ok('drop outside keeps state',P.S.moves===cnt&&!domOk(),domOk());}
// deck switch & theme switch keep dom consistent
for(const d of ['ingles','realista'.replace('a','')+'','indice']){ if(!P.T)break; }
for(const d of ['ingles','realista','indice']){P.prefs.deck=d;P.applyPrefs(true);await wait(50);ok('deck '+d,!domOk()&&document.querySelectorAll('#board .card.art').length===(d==='indice'?0:P.insts().filter(Boolean).length),domOk());}
// config UI
ok('config built',document.querySelectorAll('#themeList .tbtn').length===5&&document.querySelectorAll('#deckList .tbtn').length===3&&document.querySelectorAll('#backList .tbtn').length===4);
// spider empty col message
P.startVariant('s1',{seed:7,noAnim:true});await wait(50);
// finishing flow: freecell forced win through solver
P.startVariant('fc',{seed:7,noAnim:true});await wait(50);
const line=P.GAMES.freecell.solve(P.S.table,20000);
ok('freecell solver line',!!line&&line.length>0);
if(line){let g=true;for(const m of line){if(!P.applyMove(m)){g=false;break}}ok('freecell solved via solver -> won',g&&P.S.won,P.S.won);
 await wait(700);ok('win overlay',document.querySelector('#win').classList.contains('on'));}
// save/restore
P.startVariant('s2',{seed:11,noAnim:true});await wait(50);
const ms=P.GAMES.spider.moves(P.S.table);P.applyMove(ms[0]);await wait(500);
const saved=localStorage.getItem('pac2.save');ok('saved',!!saved&&JSON.parse(saved).variant==='s2');

// busca exata
{
  P.startVariant('k3',{seed:7,noAnim:true});await wait(50);
  const mk=(waste,cols)=>({rules:{draw:3,passes:9999},tableau:cols.map(c=>({down:0,cards:c})),stock:[],waste,foundation:[0,0,0,0],recycles:0});
  P.setS(Object.assign({},P.S,{table:mk([12,11,10],[[4],[17],[30],[43],[8],[21],[34]]),searchToken:1}));
  let t0=performance.now();let r=await P.analyse();
  ok('exact: ciclo de descarte sem saída = dead',r.result==='dead',JSON.stringify(r)+' '+Math.round(performance.now()-t0)+'ms');
  // mesa vencível: A de cada naipe no descarte e colunas vazias -> win
  const w=mk([],[[51],[],[],[],[],[],[]]);w.foundation=[13,13,13,12];
  P.setS(Object.assign({},P.S,{table:w}));
  r=await P.analyse();ok('exact: posição com solução não é dead',r.result!=='dead',r.result);
}
// exatidão: posições do meio de uma partida vencível nunca são "dead"
{
  P.startVariant('fc',{seed:7,noAnim:true});await wait(50);
  const line=P.GAMES.freecell.solve(P.S.table,20000);let bad=0,n=0,maxms=0;
  for(let i=0;i<line.length&&i<100;i++){P.applyMove(line[i]);
    if(i%10===9){const t0=performance.now();const r=await P.analyse();maxms=Math.max(maxms,performance.now()-t0);n++;if(r.result==='dead')bad++;}}
  ok('exact: '+n+' posições vencíveis do FreeCell sem falso dead (máx '+Math.round(maxms)+'ms)',bad===0,bad);
}
// consistência: se o solucionador da biblioteca acha vitória, a busca exata nunca pode dizer "dead"; linhas "win" devem vencer ao serem jogadas
{
  let falseDead=0,checked=0,badLine=0,deads=0;
  for(const vid of ['k1','k3','fc','s1']){
    for(let seed=1;seed<=8;seed++){
      P.startVariant(vid,{seed,noAnim:true});await wait(5);
      const A=P.GAMES[P.S.game];const t=P.S.table;
      let lib=null;try{lib=A.solve(t,12000)}catch(e){}
      const r=await P.exactSearch(P.S.game,t,P.S.searchToken=(P.S.searchToken||0)+1);
      checked++;
      if(lib&&lib.length&&r.result==='dead')falseDead++;
      if(r.result==='dead'&&!(lib&&lib.length))deads++;
      if(r.result==='win'){let x=t;for(const m of r.line){x=A.play(x,m);if(!x)break}if(!x||!A.won(x))badLine++;}
    }
  }
  ok('exact: consistência com o solucionador ('+checked+' jogos, '+deads+' dead provados)',falseDead===0&&badLine===0,'falseDead='+falseDead+' badLine='+badLine);
}
// atualização do app
{
  ok('versões: 1.10.0 > 1.9.0 e v1.2.0 = 1.2.0',P.cmpVer('1.10.0','1.9.0')===1&&P.cmpVer('v1.2.0','1.2.0')===0&&P.cmpVer('1.0.9','1.1.0')===-1);
  const H64='ab'.repeat(32);
  const asset=(tag,o={})=>Object.assign({name:'Paciencia-'+tag.slice(1)+'.apk',browser_download_url:'https://github.com/Rafa-Russo/paciencia/releases/download/'+tag+'/Paciencia-'+tag.slice(1)+'.apk',size:3000000,digest:'sha256:'+H64},o);
  const rel=(tag,apk=true,o={},body)=>async()=>({ok:true,json:async()=>({tag_name:tag,body,assets:apk?[asset(tag,o)]:[]})});
  localStorage.removeItem('pac2.upd');
  let u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.3.0')});
  ok('update: detecta versão nova',u&&u.version==='1.3.0'&&document.querySelector('#cfg').classList.contains('dot')&&document.querySelector('#updCard').classList.contains('on'));
  u=await P.checkUpdate({force:true,current:'1.3.0',fetchImpl:rel('v1.3.0')});
  ok('update: mesma versão = nada, sem bolinha',u===null&&!document.querySelector('#cfg').classList.contains('dot'));
  u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:async()=>{throw new Error('offline')}});
  ok('update: sem internet não quebra',u===null);
  u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:async()=>({ok:false,status:404})});
  ok('update: 404 (repo privado) é ignorado',u===null);
  u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.4.0',false)});
  ok('update: release sem APK é ignorada',u===null);
  // conferência da origem e do hash
  u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.4.0')});
  ok('update: guarda o SHA-256 do digest do GitHub',u&&u.sha256===H64);
  u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.4.0',true,{digest:undefined})});
  ok('update: sem hash nenhum, não oferece',u===null);
  u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.4.0',true,{digest:undefined},'Notas\nSHA-256: '+'cd'.repeat(32))});
  ok('update: hash das notas da release vale quando não há digest',u&&u.sha256==='cd'.repeat(32));
  u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.4.0',true,{},'SHA-256: '+'cd'.repeat(32))});
  ok('update: digest e notas discordando, não oferece',u===null);
  for(const [nome,o] of [['outro host',{browser_download_url:'https://evil.example/Paciencia-1.4.0.apk'}],['outro repo',{browser_download_url:'https://github.com/outro/paciencia/releases/download/v1.4.0/Paciencia-1.4.0.apk'}],
    ['nome estranho',{name:'app.apk'}],['tamanho absurdo',{size:10}],['digest malformado',{digest:'sha256:xyz'}]]){
    u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.4.0',true,o)});ok('update: recusa '+nome,u===null);
  }
  u=await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.4.0-rc1')});
  ok('update: tag fora do padrão é ignorada',u===null);
  localStorage.setItem('pac2.upd',JSON.stringify({last:Date.now()}));
  let called=0;u=await P.checkUpdate({skipNativeCheck:true,current:'1.0.0',fetchImpl:async()=>{called++;return rel('v9.0.0')()}});
  ok('update: no máximo 1 verificação por 20 h',called===0&&u===null);
  u=await P.checkUpdate({force:true,current:'dev',fetchImpl:rel('v9.0.0')});
  ok('update: versão dev não verifica',u===null);
  // botão "Buscar atualização"
  localStorage.setItem('pac2.upd',JSON.stringify({last:Date.now(),skip:'1.3.0'}));
  let r=await P.manualUpdate({current:'1.0.0',fetchImpl:rel('v1.3.0'),noInstall:true});
  ok('botão buscar: acha versão nova mesmo dentro das 20 h e mesmo após "Depois"',r==='found'&&document.querySelector('#updCard').classList.contains('on')&&/1\.3\.0/.test(document.querySelector('#updStatus').textContent)&&!document.querySelector('#updCheck').disabled);
  r=await P.manualUpdate({current:'1.3.0',fetchImpl:rel('v1.3.0'),noInstall:true});
  ok('botão buscar: já na última',r==='latest'&&/mais recente/.test(document.querySelector('#updStatus').textContent));
  r=await P.manualUpdate({current:'1.0.0',fetchImpl:async()=>{throw new Error('off')},noInstall:true});
  ok('botão buscar: erro mostra mensagem (não silencioso)',r==='error'&&/Não consegui/.test(document.querySelector('#updStatus').textContent));
  ok('versão dev: botão avisa',(await P.manualUpdate({current:'dev'}))==='dev');
  // baixar e abrir o instalador (plugins simulados)
  await P.checkUpdate({force:true,current:'1.0.0',fetchImpl:rel('v1.3.0')});
  let opened=null,dl=null,ver=null,del=[],vres=null,sup=true,dlImpl=null,openErr=null,cacheFiles=['update.apk','update-12.apk','outro.txt'];
  window.Capacitor={Plugins:{Filesystem:{addListener:async(n,cb)=>{cb({bytes:1,contentLength:2});return{remove(){}}},
      downloadFile:async a=>{dl=a;if(dlImpl)return dlImpl(a);return{path:'/data/cache/'+a.path}},deleteFile:async a=>{del.push(a.path)},readdir:async()=>({files:cacheFiles.map(name=>({name}))})},
    FileOpener:{open:async a=>{if(openErr)throw openErr;opened=a}},UpdateVerifier:{supported:async()=>({ok:sup}),verify:async a=>{ver=a;if(vres)throw vres;return{ok:true}}}}};
  document.querySelector('#updGo').click();await wait(100);
  ok('update: baixa, confere no nativo e abre o instalador',dl&&dl.url==='https://github.com/Rafa-Russo/paciencia/releases/download/v1.3.0/Paciencia-1.3.0.apk'&&dl.directory==='CACHE'&&/^update-\d+\.apk$/.test(dl.path)&&dl.connectTimeout>0&&dl.readTimeout>0&&ver&&ver.sha256===H64&&ver.version==='1.3.0'&&ver.path==='/data/cache/'+dl.path&&opened&&opened.contentType==='application/vnd.android.package-archive'&&opened.filePath==='/data/cache/'+dl.path,JSON.stringify([dl,ver,opened]));
  ok('update: limpa APKs antigos do cache (e só eles)',del.includes('update.apk')&&del.includes('update-12.apk')&&!del.includes('outro.txt'),JSON.stringify(del));
  cacheFiles=[];
  for(const code of ['HASH_MISMATCH','WRONG_SIGNER','WRONG_PACKAGE','NOT_NEWER']){
    opened=null;del=[];vres=Object.assign(new Error('x'),{code});
    document.querySelector('#updGo').click();await wait(100);
    ok('update: conferência falhou ('+code+') = não abre o instalador e apaga o arquivo',opened===null&&del.length===1&&del[0]===dl.path&&/descartad/.test(document.querySelector('#toast').textContent));
  }
  vres=null;
  // Android antigo: nem baixa
  opened=null;dl=null;sup=false;
  document.querySelector('#updGo').click();await wait(100);
  ok('update: Android antigo não baixa nem abre nada',dl===null&&opened===null&&/GitHub/.test(document.querySelector('#toast').textContent));
  sup=true;
  // download falhou no meio: apaga o pedaço
  del=[];dlImpl=async()=>{throw new Error('rede')};
  document.querySelector('#updGo').click();await wait(100);
  ok('update: download que falha apaga o arquivo parcial',opened===null&&del.length===1&&/^update-\d+\.apk$/.test(del[0])&&/baixar/.test(document.querySelector('#toast').textContent));
  dlImpl=null;
  // instalador não abriu: mensagem certa
  openErr=new Error('x');
  document.querySelector('#updGo').click();await wait(100);
  ok('update: falha ao abrir o instalador diz isso (não "baixar")',/instalador/.test(document.querySelector('#toast').textContent));
  openErr=null;
  // duas instalações ao mesmo tempo: a segunda é ignorada
  let release;dlImpl=a=>new Promise(r=>{release=()=>r({path:'/data/cache/'+a.path})});let n=0;const origDl=window.Capacitor.Plugins.Filesystem.downloadFile;
  window.Capacitor.Plugins.Filesystem.downloadFile=async a=>{n++;return origDl(a)};
  document.querySelector('#updGo').click();await wait(50);P.installUpdate();await wait(50);
  ok('update: segunda instalação simultânea não começa outro download',n===1,String(n));
  release();await wait(100);dlImpl=null;window.Capacitor.Plugins.Filesystem.downloadFile=origDl;
  document.querySelector('#updLater').click();
  ok('update: "Depois" some com a bolinha',!document.querySelector('#cfg').classList.contains('dot'));
  delete window.Capacitor;localStorage.removeItem('pac2.upd');
}
// recordes
{
  localStorage.removeItem('pac2.stats');
  let r=P.recordWin('k1',100,50);ok('recorde: primeira vitória grava',r.first&&P.loadStats().k1.bestTime===100&&P.loadStats().k1.wins===1);
  r=P.recordWin('k1',120,40);ok('recorde: só jogadas melhorou',!r.time&&r.moves&&P.loadStats().k1.bestTime===100&&P.loadStats().k1.bestMoves===40&&P.loadStats().k1.wins===2);
  r=P.recordWin('k1',90,60);ok('recorde: só tempo melhorou',r.time&&!r.moves&&P.loadStats().k1.bestTime===90&&P.loadStats().k1.bestMoves===40);
  r=P.recordWin('s2',300,200);ok('recorde: modos independentes',r.first&&P.loadStats().s2.wins===1&&P.loadStats().k1.wins===3);
  // vitória real pelo jogo
  P.startVariant('fc',{seed:7,noAnim:true});await wait(50);
  const ln=P.GAMES.freecell.solve(P.S.table,20000);for(const m of ln)P.applyMove(m);await wait(700);
  const st=P.loadStats().fc;
  ok('recorde: vitória real é registrada e aparece na tela',P.S.won&&st&&st.wins===1&&st.bestMoves===P.S.moves&&/recorde|Primeira/.test(document.querySelector('#winStats').textContent),document.querySelector('#winStats').textContent);
  P.renderRecords();
  ok('recorde: lista nas configurações',document.querySelectorAll('#recList .rec').length===12&&document.querySelector('#recList').textContent.includes('FreeCell'));
  ok('recorde: não existe botão de zerar',!document.querySelector('#recReset')&&!/zerar/i.test(document.querySelector('#sheetCfg').textContent));
  localStorage.setItem('pac2.stats','{}');
}
// tempo/bateria: pior caso deve respeitar teto de tempo
for(const v of ['k3','s4']){
  P.startVariant(v,{seed:7,noAnim:true});await wait(50);
  const t0=performance.now();const r=await P.exactSearch(P.S.game,P.S.table,P.S.searchToken=1);
  const ms=performance.now()-t0;
  ok('exact '+v+' teto de tempo: '+r.result+' em '+Math.round(ms)+'ms',ms<4000,ms);
}
// sem saída pela dica
P.startVariant('k3',{seed:7,noAnim:true});await wait(50);
let dead=false,steps=0;
for(let i=0;i<400&&!dead;i++){
  await P.showHint();dead=document.querySelector('#sheetDead').classList.contains('on');if(dead)break;
  const h=P.hintMove(P.S.table);if(!h)break;P.applyMove(h.move);steps++;
  dead=document.querySelector('#sheetDead').classList.contains('on');
}
ok('hints em jogo longo: sem erro ('+steps+' jogadas, dead='+dead+')',true);
P.showDead();
{
  const before=P.S.hist.length;document.querySelector('#deadBack').click();
  ok('dead: voltar 10',P.S.hist.length<=Math.max(0,before-10)&&!document.querySelector('#sheetDead').classList.contains('on'),before+'->'+P.S.hist.length);
  P.showDead();document.querySelector('#deadRestart').click();
  ok('dead: recomeçar mesma semente',P.S.seed===7&&P.S.moves===0&&JSON.stringify(P.S.table)===JSON.stringify(P.GAMES.klondike.deal(7,{draw:3})));
}

// ---- jogos garantidos + dificuldade ----
{
  const A=P.GAMES2;
  for(const id of ['k1','k3','fc','s1','s2']){
    const v=P.VARIANTS.find(x=>x.id===id);
    const d=await P.findDeal(v,'any',8000,0);
    const g=A[v.game];const r=g.rate(g.deal(d.seed,v.opts),v.game==='klondike'?3000:20000);
    ok('garantia '+id+': a semente sorteada é vencível ('+d.tier+')',!!r&&d.exact,JSON.stringify(d));
  }
  for(const t of ['easy','hard']){
    const v=P.VARIANTS.find(x=>x.id==='k1');
    const d=await P.findDeal(v,t,8000,0);
    const r=A.klondike.rate(A.klondike.deal(d.seed,v.opts),3000);
    ok('faixa '+t+' k1: esforço '+(r&&r.effort)+' cai na faixa',d.exact?(r&&P.tierOf('k1',r.effort)===t):true,JSON.stringify(d));
  }
  P.prefs.tier='mid';document.querySelector('#new').click();
  ok('seletor de dificuldade: 4 botões, Médio marcado',document.querySelectorAll('#tierRow button').length===4&&document.querySelector('#tierRow .sel').textContent==='Médio');
  document.querySelector('#sheetNew').classList.remove('on');
  P.prefs.tier='any';
  await P.newGame('fc');await wait(50);
  ok('newGame sorteia e começa jogo vencível',P.S.variant==='fc'&&P.S.moves===0&&!!P.S.tier);
}
// ---- klondike 1 carta: leque de 3 no descarte ----
{
  P.startVariant('k1',{seed:11,noAnim:true});await wait(50);
  for(let i=0;i<4;i++){document.querySelector('.slot[data-k=s], #board .slot')&&0;P.doStock&&P.doStock();}
  await wait(300);
  const w=P.S.table.waste;
  const xs=w.map(n=>{const el=P.insts().find(i=>i&&i.num===n);return el?+(/translate3d\(([-\d.]+)px/.exec(el.el.style.transform)||[])[1]:null;}).slice(-3);
  ok('k1: descarte em leque com as 3 últimas ('+w.length+' cartas)',w.length>=3&&xs.length===3&&xs[0]<xs[1]&&xs[1]<xs[2],JSON.stringify(xs));
}
{ // com 1 ou 2 cartas compradas, a primeira fica no lugar marcado
  let bad='';for(const v of ['k1','k3']){P.startVariant(v,{seed:11,noAnim:true});await wait(30);const x=n=>+(/translate3d\(([-\d.]+)px/.exec(P.insts().find(i=>i&&i.num===n).el.style.transform)||[])[1],home=P.spots().w.x;
    if(v==='k1')for(let k=1;k<=5;k++){P.doStock();await wait(30);const w=P.S.table.waste;if(Math.abs(x(w[Math.max(0,w.length-3)])-home)>.6||(k<3&&Math.abs(x(w[0])-home)>.6))bad+=v+k+':'+x(w[0])+'/'+home+' ';}
    else{P.doStock();await wait(30);if(Math.abs(x(P.S.table.waste[0])-home)>.6)bad+=v;}}
  ok('descarte começa sempre no lugar marcado',!bad,bad);
}
// ---- sem confirmação depois de perder ----
{
  P.startVariant('k3',{seed:7,noAnim:true});await wait(50);
  P.S.moves=5;P.S.lost=false;
  document.querySelector('#modal').classList.remove('on');
  P.requestNew&&0;
  P.showDead();
  ok('perdeu: flag de derrota',P.S.lost===true);
  document.querySelector('#deadNew').click();await wait(20);
  document.querySelector('#newList .play').click();await wait(400);
  ok('perdeu: novo jogo sem caixa de confirmação',!document.querySelector('#modal').classList.contains('on'));
}
// ---- quatro cores nos temas escuros ----
{
  const col=th=>{P.prefs.theme=th;P.applyPrefs(false);const g=n=>{const el=P.insts().find(i=>i&&i.num===n);return getComputedStyle(el.el).color;};return [g(0),g(13),g(26),g(39)];};
  P.prefs.deck='indice';P.applyPrefs(true);
  for(const th of ['coral','dourado','oled']){const c=col(th);ok('4 cores '+th+': todos os naipes diferentes',new Set(c).size===4,c.join(' | '));}
  const f=col('flat');ok('flat continua em 2 cores',f[1]===f[2]&&f[0]===f[3]&&f[0]!==f[1],f.join(' | '));
  P.prefs.theme='coral';P.applyPrefs(false);
}
// ---- Speed ----
{
  const E=window.SpeedEngine;
  let bad=null;
  for(let sd=1;sd<=40&&!bad;sd++){const d=E.deal(sd);const all=[...d.hand[0],...d.hand[1],...d.draw[0],...d.draw[1],...d.center[0],...d.center[1]];if(new Set(all).size!==52)bad='baralho '+sd;}
  ok('speed: distribuição usa as 52 cartas sem repetir',!bad,bad);
  ok('speed: vizinhança (A com 2 e com K; 5 não com 7)',E.near(0,1)&&E.near(0,12)&&E.near(13,25)&&!E.near(4,6)&&!E.near(5,5));
  let ends=0,never=0;
  for(let sd=1;sd<=30;sd++){const r=E.simulate(sd,'normal',{lo:900,hi:1800},100);if(r.winner===-1)never++;else ends++;}
  ok('speed: 30 partidas simuladas terminam',never===0&&ends===30,never);
  // regras
  const d=E.deal(3);let ill=E.play(d,0,0,0);const lg=E.legal(d,0);
  ok('speed: jogada ilegal é recusada, legal é aceita',(lg.length?!!E.play(d,0,lg[0].slot,lg[0].pile):true)&&(E.near(d.hand[0][0],E.top(d,0))?true:ill===null));
  // interface
  document.querySelector('#new').click();await wait(30);
  ok('menu: todos os modos, um botão cada',[...document.querySelectorAll('#newList .play')].map(b=>b.dataset.id).join()===[...P.VARIANTS.map(v=>v.id),'sp','spmp','bj','bjmp','tr2','tr4','trmp','pk4','pk6','pkmp'].join());
  {const pics=()=>[...document.querySelectorAll('#newList .gicon')].map(e=>e.innerHTML.replace(/gi\d+/g,''));
  const a=pics();document.querySelector('#iconList [data-id=emblema]').click();document.querySelector('#new').click();const b=pics();
  const games=[...document.querySelectorAll('#newList .game')].map(e=>e.dataset.game);
  for(const st of Object.keys(GameIcons.STYLES)){const d=GameIcons.STYLES[st].draw;const miss=games.filter(g=>typeof d[g]!=='function');
    ok('ícones: todo jogo do menu tem desenho no estilo '+st,!miss.length,miss.join());
    ok('ícones: nenhum desenho repetido no estilo '+st,new Set(games.filter(g=>d[g]).map(g=>d[g]().replace(/gi\d+/g,''))).size===games.length);}
  ok('ícones: padrão é a carta, um desenho por jogo',a.length===games.length&&new Set(a).size===a.length);
  ok('ícones: trocar para emblema muda o menu e fica salvo',b.length===a.length&&b.every((x,i)=>x!==a[i])&&JSON.parse(localStorage.getItem('pac2.prefs')).icons==='emblema');
  document.querySelector('#iconList [data-id=carta]').click();document.querySelector('#new').click();}
  ok('speed: aparece na lista de jogos',[...document.querySelectorAll('#newList .play')].some(b=>b.dataset.id==='sp'));
  document.querySelector('#sheetNew').classList.remove('on');
  P.prefs.tier='any';P.startSpeed(5);await wait(100);
  ok('speed: mostra o prompt de início e não começa sozinho',!!document.querySelector('#spIntro #spGo')&&!P.SPD.started);
  for(let i=0;i<20;i++)P.spStep(100);
  ok('speed: parado antes de começar (relógio em 0)',P.SPD.m.clock===0);
  document.querySelector('#spGo').click();await wait(2500);
  ok('speed: contagem 3-2-1 e depois começa',!document.querySelector('#spIntro')&&P.SPD.started);
  P.startSpeed(5,{skipIntro:true});await wait(300);
  ok('speed: tela montada (10 cartas de mão + 2 piles de compra + centro)',document.querySelectorAll('#speedBoard .card.mine').length===5&&document.querySelectorAll('#speedBoard .card.bot').length===5&&document.querySelectorAll('#speedBoard .card.dp').length===2&&document.querySelector('#board').classList.contains('speedmode')&&P.S===null);
  ok('speed: HUD mostra nome e cartas',/Speed/.test(document.querySelector('#gname').textContent)&&document.querySelector('#moves').textContent==='25 × 25'&&document.querySelector('#movesLbl').textContent==='RESTAM');
  // jogar de verdade pela interface
  let m=E.legal(P.SPD.m.s,0)[0],tries=0;
  while(!m&&tries++<80){P.spStep(500);m=E.legal(P.SPD.m.s,0)[0];}
  if(m){const before=P.SPD.m.s.plays[0];const r=P.spTry(m.slot,m.pile);ok('speed: jogada do usuário é aplicada ('+r+')',!!r&&P.SPD.m.s.plays[0]===before+1);}
  // robô joga sozinho com o tempo
  const b0=P.SPD.m.s.plays[1];for(let i=0;i<900&&P.SPD.m.s.plays[1]===b0&&!P.SPD.m.s.over;i++){const h=E.legal(P.SPD.m.s,0)[0];if(h&&i%7===0)P.spTry(h.slot,h.pile);P.spStep(100);}
  ok('speed: robô joga com o passar do tempo',P.SPD.m.s.plays[1]>b0||P.SPD.m.s.over,JSON.stringify({b0,p:P.SPD.m.s.plays,clock:P.SPD.m.clock,ov:[...document.querySelectorAll('.ov.on')].map(x=>x.id),hid:document.hidden,botAt:P.SPD.m.botAt,stuckAt:P.SPD.m.stuckAt,bl:E.legal(P.SPD.m.s,1).length,hl:E.legal(P.SPD.m.s,0).length}));
  // travamento: o usuário precisa tocar no monte
  {
    const T=window.SpeedEngine;P.startSpeed(9,{skipIntro:true});await wait(100);
    let g=0;while(!P.SPD.m.stuck&&g++<4000){const h=T.legal(P.SPD.m.s,0)[0];if(h&&g%5===0)P.spTry(h.slot,h.pile);P.spStep(100);}
    ok('speed: travou e pede o toque no monte',P.SPD.m.stuck&&document.querySelector('#speedBoard .dp.flipme')!==null&&!!document.querySelector('#spFlip'));
    const c0=P.SPD.m.s.draw[0].length;
    for(let i=0;i<60;i++)P.spStep(100);
    ok('speed: sem o toque do usuário, não vira sozinho',P.SPD.m.s.draw[0].length===c0&&P.SPD.m.ready[1]);
    const tapPile=()=>{const el=document.querySelector('#speedBoard .dp');const r=el.getBoundingClientRect();return el;};
    document.querySelector('#speedBoard').dispatchEvent(new Event('x'));
    const d0=[...document.querySelectorAll('#speedBoard .dp')].find(e=>e.style.transform&&+/translate3d\(([-\d.]+)px/.exec(e.style.transform)[1]>100)||document.querySelectorAll('#speedBoard .dp')[0];
    d0.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));
    ok('speed: toque no monte vira as cartas dos dois',P.SPD.m.s.draw[0].length===c0-1&&P.SPD.m.s.draw[1].length>=0&&!P.SPD.m.stuck);
  }
  // joga até o fim com um humano automático
  let guard=0;
  while(!P.SPD.over&&guard++<6000){
    const ms=E.legal(P.SPD.m.s,0);
    if(ms.length&&guard%9===0)P.spTry(ms[0].slot,ms[0].pile);
    P.spStep(100);
  }
  await wait(900);
  ok('speed: partida termina e mostra o resultado',P.SPD.over&&document.querySelector('#win').classList.contains('on')&&/Você venceu|robô|Empate/.test(document.querySelector('#win h2').textContent),document.querySelector('#win h2').textContent);
  document.querySelector('#win').classList.remove('on');
  // volta para as paciências
  P.startVariant('k1',{seed:3,noAnim:true});await wait(50);
  ok('speed -> paciência: volta ao normal',!document.querySelector('#board').classList.contains('speedmode')&&!!P.S&&document.querySelector('#movesLbl').textContent==='JOGADAS'&&document.querySelectorAll('#board .card').length===52&&document.querySelector('#win h2').textContent==='Você venceu!');
}
// ---- menus pausam e "voltar" fecha o menu ----
{
  P.startVariant('k1',{seed:3,noAnim:true});await wait(30);
  const mv=P.GAMES.klondike.moves(P.S.table)[0];P.applyMove(mv);await wait(2200);
  const t0=P.S.t;ok('relógio anda com o jogo aberto',t0>=1,t0);
  document.querySelector('#cfg').click();await wait(3200);
  ok('configurações abertas pausam o relógio',P.S.t===t0,P.S.t+' vs '+t0);
  ok('voltar fecha o menu (e não o jogo)',P.closeTop()===true&&!document.querySelector('#sheetCfg').classList.contains('on')&&!!P.S);
  await wait(2200);ok('fechar o menu retoma o relógio',P.S.t>t0);
  document.querySelector('#new').click();document.querySelector('#modal').classList.add('on');
  P.closeTop();ok('voltar fecha primeiro a confirmação, depois o menu',document.querySelector('#sheetNew').classList.contains('on')&&!document.querySelector('#modal').classList.contains('on'));
  P.closeTop();ok('segundo voltar fecha o menu',!document.querySelector('#sheetNew').classList.contains('on'));
  ok('sem menu, voltar não fecha nada (o app minimiza)',P.closeTop()===false);
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));document.querySelector('#cfg').click();window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
  ok('Esc fecha o menu no navegador',!document.querySelector('#sheetCfg').classList.contains('on'));
  // Speed: contagem e jogo esperam o menu
  P.startSpeed(4);await wait(30);document.querySelector('#spGo').click();document.querySelector('#cfg').click();await wait(3000);
  ok('speed: contagem espera o menu fechar',!P.SPD.started);
  P.closeTop();await wait(2600);ok('speed: começa depois de fechar o menu',P.SPD.started);
  document.querySelector('#cfg').click();const c0=P.SPD.m.clock;await wait(1500);
  ok('speed: configurações pausam a partida',P.SPD.m.clock===c0);
  P.closeTop();await wait(500);ok('speed: retoma ao fechar',P.SPD.m.clock>c0);
  P.startVariant('k1',{seed:3,noAnim:true});
}
// ---- nada da mesa aparece por cima dos menus ----
{
  P.startSpeed(4);await wait(30);document.querySelector('#new').click();await wait(30);
  const b=document.querySelector('#spGo').getBoundingClientRect();const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
  ok('menu aberto cobre a tela de início do Speed',!!hit.closest('#sheetNew'),hit.id||hit.className);
  P.closeTop();
  P.startVariant('k1',{seed:3,noAnim:true});await wait(30);P.showHint();const hc=document.querySelector('#board .card.hint');
  document.querySelector('#cfg').click();await wait(30);
  if(hc){const r=hc.getBoundingClientRect();const h2=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);ok('menu aberto cobre a carta da dica',!!h2.closest('.ov'),h2.className);}
  P.closeTop();
}
// ---- dica embaixo, tema oled ----
{
  const bottomY=document.querySelector('#bar').getBoundingClientRect().top;
  document.querySelector('#toast').classList.remove('on');
  P.toast('teste');await wait(400);
  const tr=document.querySelector('#toast').getBoundingClientRect();const bottomY2=document.querySelector('#bar').getBoundingClientRect().top;
  ok('toast/dica fica embaixo, acima da barra',tr.bottom<=bottomY2+10&&tr.top>innerHeight/2,tr.top+' '+tr.bottom+' '+bottomY+' ih='+innerHeight+' ch='+document.documentElement.clientHeight+' b='+getComputedStyle(document.querySelector('#toast')).bottom+' tf='+getComputedStyle(document.querySelector('#toast')).transform);
  P.prefs.theme='oled';P.applyPrefs(false);
  ok('tema oled: fundo preto puro',getComputedStyle(document.querySelector('#bar')).backgroundColor==='rgb(0, 0, 0)');
  P.prefs.theme='coral';P.applyPrefs(false);
}
{ // link de convite pelo endereço que abre o app direto
  const u=window.PAC_BOX_URL+'/j#',st=()=>P.mpState;
  await P.mpOpenLink('https://outro.site/j#PAC3.'+'A'.repeat(60));const no=st();await P.mpOpenLink(u+'PAC3.'+'A'.repeat(60)+'.z');await wait(50);
  ok('link do app: só o nosso endereço vale, e link quebrado só avisa',!no&&!st()&&/não é válido|outra versão/.test(document.querySelector('#toast').textContent),document.querySelector('#toast').textContent);
}
{ // 21: a tela (as regras têm teste próprio em tests/21.js)
  const q=x=>document.querySelector(x),bt=id=>q(`#mesaBoard .bt[data-id=${id}]`),txt=id=>(q('#mesaBoard '+id)||{}).textContent,seen=x=>!!x&&!x.hidden,cards=()=>document.querySelectorAll('#mesaBoard .card'),plate=n=>[...document.querySelectorAll('#mesaBoard .papel')].find(x=>x.textContent.startsWith(n));
  const until=async(f,ms=6000)=>{const t=performance.now();while(!f()&&performance.now()-t<ms)await wait(10);return !!f()},ready=()=>until(()=>P.TO.ready&&(P.TO.s.phase!=='done'||P.TO.ended));
  P.startVariant('k1',{seed:7,noAnim:true});
  localStorage.removeItem('pac2.21');q('#new').click();q('#newList .play[data-id=bj]').click();await wait(50);
  ok('21: abre pelo menu com 1.000 fichas',!!P.TO&&!P.S&&P.TO.s.bank===1000&&plate('Você').textContent==='Você950'&&q('#undo').disabled&&!!q('#app.mesa.vinteum'));
  {const b=q('#board'),w=b.style.cssText;let bad='';for(const [W,H] of [[300,560],[390,700],[430,900],[600,380],[820,380],[1400,800],[2400,1000]]){b.style.cssText='flex:none;width:'+W+'px;height:'+H+'px';P.TO.render(true);const o=q('#mesaBoard').getBoundingClientRect(),r=[...document.querySelectorAll('#mesaBoard .bt,#mesaBoard .ficha')].map(x=>x.getBoundingClientRect());
    if(r.length!==6||r.some((x,i)=>x.left<o.left-1||x.right>o.right+1||x.bottom>o.bottom+1||x.top<o.top||r.some((y,j)=>j>i&&Math.min(x.right,y.right)-Math.max(x.left,y.left)>3&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>3)))bad+=W+' ';}
    b.style.cssText=w;P.TO.render(true);ok('21: fichas e botões dentro da mesa e sem se cobrir, em qualquer tamanho',!bad,bad);}
  bt('zero').click();const off=bt('deal').disabled;[...document.querySelectorAll('#mesaBoard .ficha')][2].click();
  ok('21: fichas somam na aposta',off&&P.TO.bet===100&&txt('.pote')==='100'&&plate('Você').textContent==='Você900');
  const set=(r)=>{const s=P.TO.s;r.forEach((x,i)=>{const at=s.pos+i,j=s.shoe.findIndex((c,k)=>k>=at&&c%13===x-1);[s.shoe[at],s.shoe[j]]=[s.shoe[j],s.shoe[at]]})};
  set([10,6,2,10,3,8]);bt('deal').click();ok('21: ninguém joga antes de as cartas chegarem',bt('stand').disabled&&cards().length===0);await ready();
  const total=k=>q(`#mesaBoard .soma[aria-label^="${k}"]`).getAttribute('aria-label');
  ok('21: carta da banca fechada e total só da aberta',document.querySelectorAll('#mesaBoard .card.down').length===1&&cards().length===4&&total('Banca')==='Banca 6'&&P.TO.s.bank===900&&/^Sua vez/.test(txt('.nota')),txt('.nota'));
  P.TO.hint();ok('21: dica destaca o botão',bt('stand').classList.contains('hint')&&/12 contra 6/.test(txt('.nota')),txt('.nota'));
  const before=JSON.stringify(P.TO.s);P.stop21();const gone=!q('#mesaBoard *')&&!q('#app.mesa');
  P.start21();ok('21: sair e voltar no meio da mão mantém as mesmas cartas',gone&&JSON.stringify(P.TO.s)===before&&cards().length===4&&!bt('stand').disabled);
  bt('stand').click();ok('21: resultado gravado antes de aparecer, e a tela ainda não conta',JSON.parse(localStorage.getItem('pac2.21')).phase==='done'&&!P.TO.ended&&cards().length===4&&total('Banca')==='Banca 6');
  await ready();ok('21: banca mostra as cartas e perde ou ganha',P.TO.s.dealer.length===3&&cards().length===5&&!document.querySelectorAll('#mesaBoard .card.down').length&&/^Você perdeu 100/.test(txt('.aviso'))&&plate('Você').textContent==='Você900',txt('.aviso'));
  bt('again').click();await ready();ok('21: de novo começa outra mão com a mesma aposta',P.TO.s.phase!=='bet'&&P.TO.s.bet===100);
  for(let i=0;i<30&&!(P.TO.s.phase==='done'&&P.TO.ended);i++){if(P.TO.s.phase==='play')P.TO.act('stand');await ready()}
  set([10,8,1,10]);bt('again').click();await ready();ok('21: blackjack vai direto ao resultado',P.TO.ended&&/^Blackjack! \+150/.test(txt('.aviso'))&&/blackjack/.test(txt('.soma.boa')),txt('.aviso'));
  bt('bet').click();ok('21: mudar aposta limpa a mesa',P.TO.s.phase==='bet'&&!cards().length&&!!bt('deal'));
  set([8,6,8,10,3,2]);P.TO.deal(50);await ready();bt('split').click();await ready();ok('21: dividir mostra as duas mãos e de qual é a vez',cards().length===6&&[...document.querySelectorAll('#mesaBoard .soma')].filter(seen).length===3&&/mão 1/.test(txt('.nota')),txt('.nota'));
  P.stop21();localStorage.setItem('pac2.21','{"v":1,"bank":"<img>"}');P.start21();ok('21: gravação quebrada vira jogo novo',P.TO.s.bank===1000);
  P.renderRecords();ok('21: aparece nos recordes',[...document.querySelectorAll('#recList .rec b')].some(b=>b.textContent==='21'));
  P.startVariant('k1',{seed:7,noAnim:true});ok('21: trocar de jogo limpa a mesa',!P.TO&&!cards().length&&P.S.game==='klondike'&&!q('#board').classList.contains('mesamode')&&!q('#app.mesa'));
}
// o índice (número + naipe) cabe na carta em todo baralho e tema; a letra 30% maior, como a de um celular com letra grande, tem que ser acusada
{
  const deck0=P.prefs.deck,theme0=P.prefs.theme;
  const spill=()=>{const bad=[];for(const i of P.insts()){if(!i)continue;const a=i.el.querySelector('.idx.tl').getBoundingClientRect(),c=i.el.getBoundingClientRect();
    if(!a.width||a.left<c.left||a.top<c.top||a.right>c.right||a.bottom>c.bottom)bad.push(i.num)}return bad};
  // mede com as fontes do Android (Roboto e, no tema Clássico, Noto Serif): as do computador variam e podem ser mais largas
  for(const [n,f] of [['TesteSans','roboto'],['TesteSerif','noto-serif']])document.fonts.add(await new FontFace(n,`url(../node_modules/@fontsource/${f}/files/${f}-latin-700-normal.woff2)`,{weight:'700'}).load());
  const fs=document.createElement('style');fs.textContent='.card .rk{font-family:TesteSans}[data-theme=classico] .card:not(.art) .rk{font-family:TesteSerif}';document.head.append(fs);
  P.startVariant('fc',{seed:7,noAnim:true});await wait(50);
  for(const d of ['indice','ingles','realista'])for(const th of ['flat','classico','coral','dourado','oled']){
    P.prefs.deck=d;P.prefs.theme=th;P.applyPrefs(true);await wait(30);const b=spill();ok('número cabe na carta: '+d+', '+th,P.insts().filter(Boolean).length===52&&!b.length,b.join());}
  const big=document.createElement('style');big.textContent='.rk{font-size:calc(var(--cw)*.73)!important}.rk.ten{font-size:calc(var(--cw)*.6)!important}';
  document.head.append(big);P.prefs.deck='indice';P.applyPrefs(true);await wait(30);ok('a medição acusa letra 30% maior',spill().length>0);big.remove();fs.remove();
  P.prefs.deck=deck0;P.prefs.theme=theme0;P.applyPrefs(true);
}
document.title='DONE '+out.filter(x=>x.startsWith('FAIL')).length+' fails';
const pre=document.createElement('pre');pre.id='res';pre.textContent=out.join('\n');document.body.appendChild(pre);
})().catch(e=>{document.title='ERR';const pre=document.createElement('pre');pre.id='res';pre.textContent='ERR '+e.stack;document.body.appendChild(pre)});

/* Telas do truco e do poker, jogadas só por toques. Uso: sh tests/run.sh tests/mesa.js 900000 */
(async()=>{
const out=[];const ok=(n,c,x)=>out.push((c?'PASS ':'FAIL ')+n+(c?'':' '+(x===undefined?'':typeof x==='string'?x:JSON.stringify(x))));
try{
const P=window.__pac,q=s=>document.querySelector(s),qa=s=>[...document.querySelectorAll(s)],wait=ms=>new Promise(r=>setTimeout(r,ms));
const errs=[];addEventListener('error',e=>errs.push(e.message+' '+(e.error&&e.error.stack||'').split('\n').slice(0,4).join(' < ')));addEventListener('unhandledrejection',e=>errs.push('rej '+e.reason));
let sr=4242;const R=()=>{sr=(sr*1103515245+12345)&0x7fffffff;return sr/0x7fffffff},pick=a=>a[Math.floor(R()*a.length)];
/* toque de verdade: acerta o que estiver por cima naquele ponto */
const tap=el=>{const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);if(!t)return false;t.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:x,clientY:y}));return el===t||el.contains(t)};
const bt=()=>qa('#mesaBoard .bt').filter(b=>!b.disabled&&!b.hidden),id=i=>q(`#mesaBoard .bt[data-id=${i}]`);
const cards=()=>[...P.MS.S.cards];
/* carta de outra pessoa só pode ter frente se já foi jogada ou aberta; e o verso não guarda nada */
function leak(){const m=P.MS,g=m.g,bad=[];
  for(const [k,c] of cards()){if(!/^[1-5]:/.test(k))continue;const [p,i]=k.split(':').map(Number);
    const isT=m.id[0]==='t',open=isT?(g.used[p][i]?[...g.tricks.flatMap(t=>t.plays),...g.table].some(x=>x.p===p&&x.slot===i&&x.card!==null):g.phase==='eleven'&&g.eleven===0&&p===2):!g.folded[p]&&(g.phase==='show'||(g.result&&g.result.why==='show')||(g.phase==='board'&&g.dealt.filter((_,s)=>Poker.active(g,s)).length<=1));
    if(!open&&(c.el.innerHTML||!c.el.classList.contains('down')||c.sig!=='?'||c.el.getAttribute('aria-label')))bad.push(k)}
  if(m.id[0]==='t'&&g.iron)for(const [k,c] of cards())if(k[0]==='0'&&!g.used[0][+k[2]]&&c.el.innerHTML)bad.push('ferro '+k);
  return bad}

/* parada de verdade: 15 s sem nada mudar na mesa, fora da minha vez */
let lastG='',still=0;const stuck=g=>{const s=JSON.stringify(g)+P.MS.busy;if(s===lastG)still++;else{lastG=s;still=0}return still>100};
// menu
q('#new').click();ok('menu tem truco e poker com os modos',['tr2','tr4','pk4','pk6'].every(i=>q(`#newList [data-id=${i}]`))&&!q('#newList [data-game=truco] .mini').innerHTML.includes('undefined'));
q('#newList [data-id=tr2]').click();await wait(50);
ok('abre pelo menu',P.MS&&P.MS.id==='tr2'&&q('#board.mesamode')&&q('#app.mesa')&&!q('#sheetNew.on'));
ok('o placar das paciências some',getComputedStyle(q('#hud')).display==='none');

// truco: partidas inteiras
for(const mode of ['tr2','tr4']){
  P.startMesa(mode);await wait(50);let over=0,bad=[],hands=0,down=0,ans=0,missed=0;
  for(let i=0;i<40000&&over<4&&bad.length<4;i++){
    await wait(150);const m=P.MS,g=m.g;bad.push(...leak());
    if(g.phase==='over'){hands+=g.hand;over++;await wait(4600);const f=q('#mesaBoard .fim'),who=JSON.stringify([...qa('#mesaBoard .papel')].map(x=>x.textContent));if(!id('again')||!f||f.hidden){bad.push('sem fim');break}
      const r=f.getBoundingClientRect(),o=q('#board').getBoundingClientRect();if(Math.abs(r.left+r.right-o.left-o.right)>4||Math.abs(r.top+r.bottom-o.top-o.bottom)>6)bad.push('fim fora do centro');if(qa('#mesaBoard .bt').some(b=>{const z=b.getBoundingClientRect();return z.top<r.top||z.bottom>r.bottom}))bad.push('botão fora do fim');
      if(!tap(id('menu'))||!q('#sheetNew.on'))bad.push('novo jogo não abre a lista');q('#closeNew').click();await wait(30);if(!tap(id('again')))missed++;await wait(60);if(P.MS.g.score.join()!=='0,0'||!f.hidden)bad.push('não recomeçou');if(who!==JSON.stringify(qa('#mesaBoard .papel').map(x=>x.textContent)))bad.push('revanche com outras pessoas');continue}
    const r=R();
    if(r<.02){P.prefs.deck=pick(['indice','ingles','realista']);P.applyPrefs(true)}
    else if(r<.04){q('#cfg').click();const a=JSON.stringify([g.table,g.tricks,g.phase]);await wait(3000);if(JSON.stringify([m.g.table,m.g.tricks,m.g.phase])!==a)bad.push('jogou com o menu aberto');q('#closeCfg').click()}
    else if(r<.08)tap(q('#hintBtn'));
    const c=Truco.can(g,0);if(m.busy||!(c.play||c.answer)){if(stuck(g))bad.push('parado '+g.phase);continue}still=0;
    if(R()<.4)continue;
    if(c.answer){ans++;tap(pick(bt()));continue}
    if(c.raise&&R()<.08){tap(id('truco'));continue}
    if(c.down&&R()<.15){if(!tap(id('down')))missed++;down++;await wait(20)}
    const mine=qa('#mesaBoard .card.mine'),n=g.used[0].filter(x=>x).length;if(mine.length!==3-n){bad.push('cartas na mão '+mine.length);break}
    if(!tap(pick(mine)))missed++;else if(P.MS.g.used[0].filter(x=>x).length!==n+1)bad.push('toque não jogou');
  }
  ok(`${mode}: 4 partidas por toque (${hands} mãos, ${ans} respostas, ${down} cobertas)`,over===4&&!bad.length,bad.slice(0,4)+' fim '+over);ok(`${mode}: nada tapa o que se toca`,!missed,missed);
}
// gravar e voltar
P.startMesa('tr4');await wait(50);for(let i=0;i<400&&!(P.MS.g.tricks.length===1&&!P.MS.busy&&Truco.can(P.MS.g,0).play);i++){await wait(150);const c=Truco.can(P.MS.g,0);if(!P.MS.busy&&c.answer)P.MS.act(0,{do:'accept'});if(!P.MS.busy&&c.play&&!P.MS.g.tricks.length)P.MS.act(0,{do:'play',slot:0})}
{const snap=()=>JSON.stringify([P.MS.g,P.MS.H]),a=snap(),raw=localStorage.getItem('pac2.mesa');const h=location.hash;P.stopMesa();ok('sair limpa a mesa',!P.MS&&!q('#mesaBoard').children.length&&!q('#board.mesamode')&&!q('#app.mesa'));
 const start=s=>{const S=Mesa.start('tr4',{board:q('#board'),root:q('#mesaBoard'),card:n=>document.createElement('div'),ratio:()=>1.4,ownBack:()=>true,rnd:Math.random,calm:()=>true,toast(){},money:String,paused:()=>true,level:()=>'any',keep(){},stat(){}},s);const r=JSON.stringify([S.g,S.H]);S.stop();return r};
 ok('volta igual ao que estava',start(JSON.parse(raw))===a);
 const o=JSON.parse(raw),trash=[null,5,'x',[],{},{...o,id:'tr2'},{...o,score:[12,0]},{...o,score:[-1,0]},{...o,score:['1',0]},{...o,dealer:9},{...o,deck:o.deck.slice(1)},{...o,deck:o.deck.map(()=>1)},{...o,deck:o.deck.map((c,i)=>i?c:7)},{...o,acts:[[0,'__proto__',0,false]]},{...o,acts:[[9,'play',0,false]]},{...o,acts:Array(99).fill(o.acts[0])},{...o,names:['<img>','Bia','Léo','Duda']},{...o,hand:1e99}];
 ok('gravação estragada começa outra partida',trash.every(t=>{try{const r=JSON.parse(start(t))[0];return r.hand===1&&r.score.join()==='0,0'}catch(e){return false}}))}

// poker: torneios inteiros
for(const mode of ['pk4','pk6']){
  await P.startMesa(mode);await wait(50);const n=+mode[2];let over=0,bad=[],hands=0,raises=0,missed=0,watched=0;
  for(let i=0;i<60000&&over<2&&bad.length<4;i++){
    await wait(150);const m=P.MS,g=m.g;bad.push(...leak());
    if(g.stacks.reduce((a,b)=>a+b,0)+(['done','over'].includes(g.phase)?0:Poker.pot(g))!==n*1500)bad.push('fichas');
    if(g.phase==='over'){hands+=g.hand;over++;await wait(5200);if(!q('#mesaBoard .fim')||q('#mesaBoard .fim').hidden)bad.push('sem fim');if(id('watch'))bad.push('assistir depois do fim');tap(id('again'));await wait(60);if(P.MS.g.hand!==1)bad.push('não recomeçou');continue}
    if(id('watch')){if(!tap(id('watch')))missed++;await wait(50);continue}
    if(!g.dealt[0]){watched++;if(stuck(g))bad.push('parado sem mim');continue}
    const r=R();if(r<.02){P.prefs.deck=pick(['indice','ingles','realista']);P.applyPrefs(true)}else if(r<.05)tap(q('#hintBtn'));
    if(g.turn!==0){if(stuck(g))bad.push('parado '+g.phase);if(bt().some(b=>['fold','call','raise'].includes(b.dataset.id)))bad.push('botão fora da vez');continue}still=0;
    if(R()<.3)continue;const k=R(),c=Poker.can(g,0);if(m.busy)continue;
    if(k<.3&&c.max){raises++;for(let j=0;j<3;j++){const b=pick(bt().filter(b=>/^s|less|more/.test(b.dataset.id)));if(b&&!tap(b))missed++;}
      const v=+id('raise').lastChild.textContent.replace(/\D/g,'');if(v<c.min||v>c.max)bad.push('valor '+v+' fora de '+c.min+'-'+c.max);const b0=g.stacks[0]+g.bet[0];if(!tap(id('raise')))missed++;}
    else if(!tap(id(k<.42&&!c.check?'fold':'call')))missed++;
  }
  ok(`${mode}: 2 torneios por toque (${hands} mãos, ${raises} aumentos, ${watched} vezes assistindo)`,over===2&&!bad.length,bad.slice(0,4)+' fim '+over);ok(`${mode}: nada tapa o que se toca`,!missed,missed);
}
// gravação do poker
for(let i=0;i<3000&&!(P.MS.g.turn===0&&P.MS.g.table.length>=3);i++){await wait(150);if(!P.MS.g.dealt[0]||id('watch'))await P.startMesa('pk6');if(P.MS.g.turn===0&&P.MS.g.table.length<3){const c=Poker.can(P.MS.g,0);P.MS.act(0,{do:c.check?'check':'call'})}}
{const part=(g,H)=>JSON.stringify([g.stacks,g.total,g.folded,g.button,g.hand,g.out,H]),a=part(P.MS.g,P.MS.H),raw=JSON.parse(localStorage.getItem('pac2.mesa')),mk=s=>{const S=Mesa.start('pk6',{board:q('#board'),root:document.createElement('div'),card:()=>document.createElement('div'),ratio:()=>1.4,ownBack:()=>true,rnd:Math.random,calm:()=>true,toast(){},money:String,paused:()=>true,level:()=>'any',keep(){},stat(){}},s);const r=[part(S.g,S.H),S.g.hand];S.stop();return r};
 {const b=mk(raw)[0];ok('poker volta igual ao que estava',b===a,a+' >>> '+b+' '+JSON.stringify(raw.acts)+' '+P.MS.g.phase+' t'+P.MS.g.turn+' mesa '+P.MS.g.table.length);}
 ok('poker: gravação estragada começa outro torneio',[null,{},{...raw,stacks:[9000,0,0,0,0,0]},{...raw,stacks:[1e9,0,0,0,0,0]},{...raw,stacks:raw.stacks.map(String)},{...raw,out:[0]},{...raw,button:7},{...raw,deck:raw.deck.map(()=>3)},{...raw,acts:[[0,'raise',1e9]]},{...raw,acts:[null]}].every(t=>{try{return mk(t)[1]===1}catch(e){return false}}))}

// perder tudo, fechar o app antes do próximo passo e voltar: a derrota conta uma vez só
{const cs=s=>s.split(' ').map(x=>'SHDC'.indexOf(x.slice(-1))*13+({A:1,J:11,Q:12,K:13}[x.slice(0,-1)]||+x.slice(0,-1))-1);let losses=0,kept=null;
 const saved={id:'pk4',names:['Você','Bia','Léo','Duda'],stacks:[200,1800,2000,2000],button:0,hand:9,out:[],deck:cs('10S JH QD 4C 4D 2H 7S 9S 8S AH KC AD AC'),acts:[[3,'raise',900],[0,'call'],[1,'fold'],[2,'fold']]};
 const host={board:q('#board'),root:document.createElement('div'),card:()=>document.createElement('div'),ratio:()=>1.4,ownBack:()=>true,rnd:Math.random,calm:()=>true,toast(){},money:String,menu(){},paused:()=>false,level:()=>'any',keep:o=>{kept=JSON.parse(JSON.stringify(o))},stat:(k,w)=>{if(!w)losses++}};
 let m=Mesa.start('pk4',host,saved);for(let i=0;i<400&&!losses;i++)await wait(100);await wait(200);m.stop();const once=losses;m=Mesa.start('pk4',host,kept);await wait(30000);m.stop();ok('perder e fechar o app conta uma derrota só',once===1&&losses===1,[once,losses])}

// medidas: nada fora da mesa nem botão em cima de botão ou das cartas da mão, em qualquer tamanho
{const b=q('#board'),was=b.style.cssText,bad=[];
 for(const mode of ['tr2','tr4','pk4','pk6']){await P.startMesa(mode);for(const [w,h] of [[300,440],[320,470],[360,530],[390,690],[430,820],[600,800],[690,370],[800,300],[1200,700]]){
  b.style.cssText=`flex:none;width:${w}px;height:${h}px`;P.MS.render(true);const o=b.getBoundingClientRect(),B=qa('#mesaBoard .bt').filter(x=>!x.hidden).map(x=>x.getBoundingClientRect()),M=cards().filter(([k])=>k[0]==='0').map(([,c])=>c.el.getBoundingClientRect()),hit=(a,c)=>Math.min(a.right,c.right)-Math.max(a.left,c.left)>1&&Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top)>1;
  if(B.some(r=>r.left<o.left-1||r.right>o.right+1||r.bottom>o.bottom+1||r.top<o.top-1))bad.push(`${mode} ${w}x${h} botão fora`);
  B.forEach((r,i)=>B.forEach((s,j)=>{if(i<j&&hit(r,s))bad.push(`${mode} ${w}x${h} botões juntos`)}));if(M.some(r=>B.some(s=>hit(r,s))))bad.push(`${mode} ${w}x${h} botão na carta`);
  const N=qa('#mesaBoard .papel').filter(x=>!x.hidden).map(x=>x.getBoundingClientRect());if(N.some(r=>r.left<o.left-2||r.right>o.right+2||r.top<o.top-2))bad.push(`${mode} ${w}x${h} nome fora`);N.forEach((r,i)=>N.forEach((s,j)=>{if(i<j&&hit(r,s))bad.push(`${mode} ${w}x${h} nomes juntos`)}));}}
 b.style.cssText=was;ok('cabe em todos os tamanhos',!bad.length,[...new Set(bad)].slice(0,8))}

// responder antes de o parceiro opinar, e a vez continuar sendo minha: a opinião atrasada não pode disparar
{let n=0;const was=errs.length;for(let i=0;i<300&&n<6;i++){await P.startMesa('tr4');const g=P.MS.g;for(let j=0;j<200&&P.MS&&P.MS.g===g&&g.phase!=='done';j++){await wait(100);const c=Truco.can(g,0);if(P.MS.busy)continue;if(c.answer&&g.phase==='ask'){P.MS.act(0,{do:'accept'});if(Truco.can(g,0).play){n++;await wait(4000)}break}if(c.play){if(c.raise&&g.raiser===null){P.MS.act(0,{do:'raise'})}else P.MS.act(0,{do:'play',slot:[0,1,2].find(x=>!g.used[0][x])})}}}
 ok(`opinião atrasada do parceiro não dá erro (${n} casos)`,n>0&&errs.length===was,errs.slice(was,was+2))}

// a vez: uma plaquinha só, no lugar dela, e o texto diz quem é; ninguém joga antes de as cartas chegarem
{const bad=[];for(const mode of ['tr2','tr4','pk6']){await P.startMesa(mode);const at0=JSON.stringify(P.MS.g.table||[])+P.MS.g.turn;let t=0;while(P.MS.busy&&t<9000){await wait(100);t+=100;if(P.MS.busy&&JSON.stringify(P.MS.g.table||[])+P.MS.g.turn!==at0)bad.push(mode+' jogou na distribuição')}if(t<1000)bad.push(mode+' começou cedo: '+t);
  let last='',since=0,quick=0,turns=0;for(let i=0;i<400;i++){await wait(100);const m=P.MS,g=m.g;if(!m.busy&&g.phase==='ask'&&Truco.can(g,0).answer){m.act(0,{do:'accept'});last='';continue}
    if(g.dealt&&(!g.dealt[0]||id('watch'))){P.stopMesa();await P.startMesa(mode);last='';continue}
    if(m.busy||!['bet','play'].includes(g.phase)){last='';continue}
    const who=g.turn,k=who+'/'+g.hand+'/'+(g.tricks?g.tricks.length:g.table.length)+'/'+JSON.stringify(g.bet||g.table.length)+(g.folded||'');if(k!==last){if(last&&since<900&&!quickMe)quick++;last=k;since=0;turns++}else since+=100;var quickMe=who===0;
    const on=qa('#mesaBoard .papel.vez').filter(x=>!x.hidden),note=qa('#mesaBoard .nota').filter(x=>!x.hidden).map(x=>x.textContent).join(' ');
    const names=qa('#mesaBoard .papel').filter(x=>!x.hidden).map(x=>x.firstChild.textContent);
    if(who===0?!/Sua vez/.test(note):on.length!==1||!note.includes('Vez de '+(on[0].children[0]||on[0]).textContent))bad.push(mode+' vez de '+who+': '+note+' / '+on.length);
    if(who!==0&&on[0]){const r=on[0].getBoundingClientRect(),c=cards().filter(([x])=>x[0]===String(who)).map(([,x])=>x.el.getBoundingClientRect());if(since>400&&c.length&&!c.some(z=>Math.abs((z.left+z.right)/2-(r.left+r.right)/2)<70&&Math.abs((z.top+z.bottom)/2-(r.top+r.bottom)/2)<110))bad.push(mode+' plaquinha longe das cartas')}
    if(mode[0]==='p'){const chips=qa('#mesaBoard .pos').filter(x=>!x.closest('[hidden]')).map(x=>x.textContent).sort().join();if(chips!=='BB,D,SB')bad.push('fichas de posição: '+chips);for(const f of qa('#mesaBoard .fichas:not(.pote)').filter(x=>!x.hidden&&x.querySelector('.pos'))){const r=f.getBoundingClientRect();if(qa('#mesaBoard .papel:not(.vez)').some(n=>{const z=n.getBoundingClientRect();return Math.min(z.right,r.right)-Math.max(z.left,r.left)>3&&Math.min(z.bottom,r.bottom)-Math.max(z.top,r.top)>6}))bad.push('ficha em cima de nome: '+f.textContent)}if(qa('#mesaBoard .pos').some(x=>x.scrollWidth>28))bad.push('ficha estourada')}
    if(who===0&&since>300){if(mode[0]==='t')m.act(0,{do:'play',slot:[0,1,2].find(i=>!g.used[0][i])});else{const c=Poker.can(g,0);m.act(0,{do:c.check?'check':'call'})}}
    if(bad.length>5)break}
  if(quick)bad.push(mode+' robô rápido demais '+quick);if(turns<8)bad.push(mode+' poucas vezes '+turns)}
 ok('a vez aparece certa e os robôs não têm pressa',!bad.length,[...new Set(bad)].slice(0,5))}

// convivência com os outros jogos
{const b=q('#board'),w=b.style.cssText;b.style.cssText='flex:none;width:1440px;height:790px';P.startMesa('tr4');await wait(30);const m=P.MS,g=m.g,mid=e=>{const r=e.getBoundingClientRect(),o=q('#mesaBoard').getBoundingClientRect();return (r.top+r.height/2-o.top)/o.height};
 const y=mid(q('#mesaBoard .bolacha'));ok('tela de computador: a mesa fica no meio, não no topo',y>.33&&y<.5,y);while(m.busy)await wait(50);m.clock.clear();g.phase='play';g.ask=null;g.raiser=null;g.value=1;g.iron=false;g.eleven=null;g.turn=1;m.act(1,{do:'raise'});m.clock.clear();const n=[...document.querySelectorAll('#mesaBoard .papel.fala')],v=q('#mesaBoard .balao');
 ok('fala: o balão diz quem pediu, na cor da dupla, e a plaquinha acende',n.length===1&&n[0].classList.contains('eles')&&v.classList.contains('eles')&&v.firstChild.textContent===n[0].textContent&&v.lastChild.textContent==='Truco!'&&q('#mesaBoard .nota').textContent.startsWith(n[0].textContent+' pediu truco'),v.textContent);b.style.cssText=w;P.stopMesa()}
P.startMesa('tr4');await wait(30);P.start21();ok('ir para o 21 fecha a mesa',!P.MS&&P.TO&&q('#app.vinteum'));P.startMesa('tr2');await wait(30);ok('voltar fecha o 21',P.MS&&!P.TO&&!q('#app.vinteum'));
P.startVariant('k1',{seed:3,noAnim:true});ok('ir para a paciência fecha a mesa',!P.MS&&P.S&&getComputedStyle(q('#hud')).display!=='none');
P.startMesa('pk4');P.startVariant('k1',{seed:3,noAnim:true});await wait(200);ok('trocar enquanto o poker carrega não volta para ele',!P.MS);
P.renderRecords();const rec=q('#recList').textContent;ok('recordes têm truco e poker',/Truco[1-9]/.test(rec)&&/Poker[1-9]/.test(rec),rec.slice(-90));
P.startMesa('tr4');await wait(30);ok('partida no começo troca sem perguntar',!P.MS.going());P.MS.g.score[0]=3;P.requestNew('k1');ok('no meio, pergunta antes',q('#modal.on')&&P.MS);q('#modalNo').click();P.stopMesa();
ok('sem erros de JavaScript',!errs.length,errs.slice(0,4));
}catch(e){out.push('FAIL EXCEÇÃO '+e.stack)}
document.body.insertAdjacentHTML('beforeend','<pre id="res">'+out.join('\n').replace(/</g,'&lt;')+'</pre>');
})();

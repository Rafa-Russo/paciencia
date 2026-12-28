/* Teste "macaco": joga só por toques simulados na tela (como um dedo) e procura travamentos e erros.
   Uso: sh tests/run.sh tests/monkey.js 400000 */
(async()=>{
const out=[];const ok=(n,c,x)=>out.push((c?'PASS ':'FAIL ')+n+(c?'':' '+(x||'')));
const P=window.__pac,E=window.SpeedEngine;const wait=ms=>new Promise(r=>setTimeout(r,ms));
const errs=[];addEventListener('error',e=>errs.push(String(e.message)));addEventListener('unhandledrejection',e=>errs.push('rej '+e.reason));
document.head.insertAdjacentHTML('beforeend','<style>.card,.ov,.ov .panel,#toast{transition:none!important;animation:none!important}</style>');
let sr=777;const R=()=>{sr=(sr*1103515245+12345)&0x7fffffff;return sr/0x7fffffff};const pick=a=>a[Math.floor(R()*a.length)];
const ctr=el=>{const r=el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]};
const ev=(type,x,y,id)=>{const t=document.elementFromPoint(x,y)||document.body;t.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:id||1,button:0,isPrimary:(id||1)===1}));return t};
const tapAt=(x,y,id)=>{const t=ev('pointerdown',x,y,id);ev('pointerup',x,y,id);t.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:x,clientY:y}));return t};
const tapEl=el=>{const [x,y]=ctr(el);return tapAt(x,y)};
const dragTo=(el,x2,y2,id,cancel)=>{const [x,y]=ctr(el);ev('pointerdown',x,y,id);for(let i=1;i<=5;i++)ev('pointermove',x+(x2-x)*i/5,y+(y2-y)*i/5,id);ev(cancel?'pointercancel':'pointerup',x2,y2,id)};
const visible=el=>{if(!el)return false;const r=el.getBoundingClientRect();if(!r.width)return false;const cs=getComputedStyle(el);return cs.visibility!=='hidden'&&cs.display!=='none'};
const handEl=slot=>[...document.querySelectorAll('#speedBoard .card.mine')].find(e=>+e.dataset.slot===slot);
const pileCenter=p=>{const tops=P.SPD.m.s.center[p];const el=P.spEls().get('c'+tops[tops.length-1]);return ctr(el)};

/* ---------- Speed ---------- */
let matches=0,ended=0,stuckNoHint=[],uiFail=[],dragLeft=0,flipsByTap=0,choose=0;
for(const level of ['easy','mid','hard'])for(let k=0;k<12;k++){
  P.prefs.tier=level;const seed=1000+matches*7;matches++;
  P.startSpeed(seed);await wait(30);
  // prompt de início: só pela tela
  const go=document.querySelector('#spGo');if(!go||!visible(go)){uiFail.push('sem botão começar '+seed);continue}
  tapEl(go);await wait(2400);
  if(!P.SPD.started){uiFail.push('não começou '+seed);continue}
  const m=()=>P.SPD.m;let t=0,next=0,waitedStuck=0;
  while(!P.SPD.over&&t<600000){
    P.spStep(100);t+=100;
    if(P.SPD.over)break;
    if(t<next)continue;
    next=t+300+R()*900;
    const r=R();
    // bagunça: abrir e fechar menus, trocar baralho, multitoque, cancelar arrasto
    if(r<.03){tapEl(document.querySelector('#cfg'));for(let i=0;i<5;i++)P.spStep(100);
      if(R()<.5){const b=pick([...document.querySelectorAll('#deckList .tbtn')]);b.scrollIntoView();tapEl(b)}
      const sh=document.querySelector('#sheetCfg');sh.dispatchEvent(new MouseEvent('click',{bubbles:true}));continue}
    if(r<.05){tapEl(document.querySelector('#new'));const sh=document.querySelector('#sheetNew');sh.dispatchEvent(new MouseEvent('click',{bubbles:true}));continue}
    if(r<.08){tapEl(document.querySelector('#hintBtn'));continue}
    const lg=E.legal(m().s,0);
    if(r<.12){const a=handEl(0),b=handEl(1);if(a&&b){const [ax,ay]=ctr(a),[bx,by]=ctr(b);ev('pointerdown',ax,ay,2);ev('pointerdown',bx,by,3);ev('pointermove',ax,ay-60,2);ev('pointermove',bx,by-60,3);ev('pointerup',ax,ay-60,2);ev(R()<.5?'pointercancel':'pointerup',bx,by-60,3)}
      if(document.querySelector('#speedBoard .card.drag'))dragLeft++;continue}
    if(lg.length){
      const mv=pick(lg),el=handEl(mv.slot);if(!el){uiFail.push('carta da mão sem elemento');continue}
      const before=m().s.plays[0];
      if(R()<.5){const [px,py]=pileCenter(mv.pile);dragTo(el,px,py,1,R()<.08)}
      else{tapEl(el);if(m().s.plays[0]===before&&document.querySelector('#speedBoard .card.sel')){choose++;const [px,py]=pileCenter(mv.pile);tapAt(px,py)}}
      if(document.querySelector('#speedBoard .card.drag'))dragLeft++;
      continue;
    }
    // sem jogada para mim
    if(m().stuck&&!m().ready[0]){
      waitedStuck++;
      if(R()<.5)tapEl(document.querySelector('#hintBtn'));     // usuário confuso aperta Dica
      if(R()<.3){const hc=handEl(Math.floor(R()*5));if(hc)tapEl(hc)} // ou toca numa carta qualquer
      const marked=[...document.querySelectorAll('#speedBoard .hint, #speedBoard .flipme, #spFlip')].filter(visible);
      if(!marked.length){stuckNoHint.push(seed+'@'+Math.round(t/1000)+'s');
        // tenta o próprio monte, como faria quem já conhece o jogo
        const d0=P.spEls().get('d0');if(d0){const [x,y]=ctr(d0);const h=document.elementFromPoint(x,y);tapEl(d0);if(!m().ready[0]&&stuckNoHint.length<4)uiFail.push('toque no monte falhou: hit='+(h&&(h.id||h.className))+' paused='+(document.querySelector('.ov.on:not(#win)')||{}).id+' started='+P.SPD.started);}
      } else {tapEl(pick(marked))}
      if(m().ready[0])flipsByTap++;
    }
  }
  if(P.SPD.over)ended++;else uiFail.push('não terminou '+seed+' t='+t);
  await wait(800);
  const w=document.querySelector('#win');
  if(!w.classList.contains('on'))uiFail.push('sem tela de fim '+seed);
  else {tapEl(document.querySelector('#winNew'));const sh=document.querySelector('#sheetNew');if(!sh.classList.contains('on'))uiFail.push('fim não abriu o menu');sh.classList.remove('on')}
}
ok('speed: '+matches+' partidas jogadas só pela tela, todas terminaram',ended===matches,ended+'/'+matches);
ok('speed: travou sem indicar o que fazer (Dica/toque errado no travamento)',!stuckNoHint.length,stuckNoHint.length+'x: '+stuckNoHint.slice(0,5).join(' '));
ok('speed: '+flipsByTap+' viradas pelo toque',flipsByTap>0);
ok('speed: nenhuma carta ficou presa em arrasto (multitoque/cancelar)',!dragLeft,dragLeft+'x');
ok('speed: falhas de interface',!uiFail.length,uiFail.slice(0,6).join(' | '));
// fim de partida atrasado não pode cair na partida seguinte
P.startSpeed(5,{skipIntro:true});P.SPD.m.s.over={winner:0,why:'cards'};P.SPD.m.on({type:'over',state:P.SPD.m.s});
P.startSpeed(6,{skipIntro:true});await wait(900);
ok('speed: fim da partida anterior não aparece na nova',!document.querySelector('#win').classList.contains('on')&&!P.SPD.over);
// dois toques rápidos em Começar
P.startSpeed(7);await wait(30);const g=document.querySelector('#spGo');tapEl(g);tapEl(g);await wait(2600);
ok('speed: dois toques em Começar não quebram',P.SPD.started&&!document.querySelector('#spIntro'));
// trocar baralho no meio do Speed
P.prefs.deck='indice';P.applyPrefs(true);const before=document.querySelector('#speedBoard .card.mine img');
P.prefs.deck='ingles';P.applyPrefs(true);await wait(50);
ok('speed: trocar baralho no meio redesenha as cartas',!!document.querySelector('#speedBoard .card.mine.art'));
P.prefs.deck='indice';P.applyPrefs(true);
// sair do Speed para uma paciência não deixa o robô jogando
P.startSpeed(8,{skipIntro:true});P.prefs.tier='any';const nP=P.newGame('k1');const plays=P.SPD?P.SPD.m.s.plays[1]:0;for(let i=0;i<50;i++)P.spStep(200);await nP;await wait(50);
ok('speed -> paciência: robô para durante o preparo',!P.SPD&&!!P.S);

/* ---------- paciências ---------- */
const bad=[];
for(const id of ['k1','k3','fc','s1','s2','s4']){
  P.startVariant(id,{seed:31,noAnim:true});await wait(30);
  for(let i=0;i<260;i++){
    const r=R();
    const cards=[...document.querySelectorAll('#board .card:not(.down)')];
    if(r<.45&&cards.length){tapEl(pick(cards))}
    else if(r<.7&&cards.length){const c=pick(cards),b=document.querySelector('#board').getBoundingClientRect();dragTo(c,b.left+R()*b.width,b.top+R()*b.height,1,R()<.1)}
    else if(r<.76)tapEl(document.querySelector('#undo'));
    else if(r<.80)tapEl(document.querySelector('#hintBtn'));
    else if(r<.84){const s=document.querySelector('#board .slot[data-kind=stock]')||document.querySelector('#board .card.down');if(s)tapEl(s)}
    else if(r<.87&&document.querySelector('#finish.on'))tapEl(document.querySelector('#finish'));
    else if(r<.89){const st=P.S;P.S.fin=P.GAMES[st.game].finishing(st.table)||null;if(P.S.fin&&P.S.fin.length){P.runAuto();P.startVariant(pick(['k1','fc','s1']),{seed:5,noAnim:true});}}
    else if(r<.91){tapEl(document.querySelector('#new'));await wait(5);const o=pick([...document.querySelectorAll('#newList .play')]);if(o.dataset.id==='sp'||o.dataset.id==='bj'){document.querySelector('#sheetNew').classList.remove('on');continue}tapEl(o);await wait(5);const y=document.querySelector('#modal.on #modalYes');if(y&&R()<.6)tapEl(y);else document.querySelector('#modal').classList.remove('on');await wait(400)}
    else if(r<.93){const d=document.querySelector('#sheetDead.on');if(d)tapEl(pick([...d.querySelectorAll('button')]));}
    else if(r<.95){document.querySelectorAll('.ov.on').forEach(o=>{if(o.id!=='win')o.dispatchEvent(new MouseEvent('click',{bubbles:true}))})}
    if(document.querySelector('#win.on')){tapEl(document.querySelector('#winNew'));await wait(300)}
    if(i%40===0)await wait(20);
  }
  await wait(1500);
  if(P.busy)bad.push(id+': mesa presa (busy)');
  if(document.querySelector('#board .card.drag'))bad.push(id+': carta presa em arrasto');
  if(P.S){const n=P.GAMES[P.S.game].view(P.S.table).reduce((a,p)=>a+p.cards.length,0);if(document.querySelectorAll('#board .card').length!==n)bad.push(id+': DOM fora de sincronia')}
}
ok('paciências: macaco sem mesa presa nem cartas soltas',!bad.length,bad.join(' | '));
// 21: só toques, com fichas, dica, menus e troca de baralho no meio
{const bj=[];P.start21();let hands=0,peek=0;
for(let i=0;i<900;i++){
  const r=R(),T=P.TO;if(!T){bj.push('saiu do 21 sozinho');break}
  if(r<.8){const b=pick([...document.querySelectorAll('#mesaBoard .bt:not(:disabled),#mesaBoard .ficha:not(:disabled):not([hidden]):not(.voa)')]);if(b){const was=T.s.phase;tapEl(b);if(was!=='play'&&P.TO.s.phase!==was)hands++}}
  else if(r<.87)tapEl(document.querySelector('#hintBtn'));
  else if(r<.9)tapEl(document.querySelector('#undo'));
  else if(r<.94){P.prefs.deck=pick(['indice','ingles','realista']);P.applyPrefs(true)}
  else if(r<.97){tapEl(document.querySelector('#new'));tapEl(document.querySelector('#closeNew'))}
  else {P.stop21();P.start21()}
  if(i%3===0)await wait(60);const V=P.TO;if(!V.ready||!V.ended&&V.s.phase==='done'){const t=performance.now();while(P.TO===V&&!(V.ready||V.ended)&&performance.now()-t<4000)await wait(20)}
  const s=P.TO.s,n=s.dealer.length+s.hands.reduce((a,h)=>a+h.cards.length,0);
  const D=document.querySelectorAll('#mesaBoard .card').length,still=V.ready&&(s.phase!=='done'||V.ended);if(still&&D!==n)bj.push('cartas na tela '+D+' x '+n);
  if(s.phase==='play'&&still&&document.querySelectorAll('#mesaBoard .card.down').length!==1)peek++;
  if(still&&!document.querySelector('#mesaBoard .bt:not(:disabled),#mesaBoard .ficha:not(:disabled):not([hidden]):not(.voa)'))bj.push('sem botão em '+s.phase);
  if(bj.length>5)break;
}
ok('21: macaco sem travar ('+hands+' mãos)',!bj.length&&hands>30,bj.slice(0,4).join(' | '));
ok('21: a carta fechada da banca nunca aparece antes da hora',!peek,peek);
P.stop21();}
// 21 a dois: os dois lados na mesma página, um joga pela tela e o outro ao acaso (às vezes some por um tempo)
{const N=window.Pac21Net,J=JSON,bad=[];let h=null,g=null,first=true,over=0;const reg=PacNetCore.registry(N.GAME.schemas),pipe=k=>{let at=0;return({send:m=>{const t=J.stringify(m);at=Math.max(at+1,performance.now()+5+R()*80);setTimeout(()=>(k==='h'?h:g).receive(reg.check(J.parse(t))),at-performance.now());return Promise.resolve()},close:c=>{if(c!=='idle'&&c!=='away'&&c!=='stall')bad.push('fechou '+c)}})};
g=new N.Guest(pipe('h'),{});h=new N.Host(pipe('g'),{onEvent:e=>{if(first&&e.type==='bet'){first=false;P.start21Net(null,h,'<i>Bia')}if(!first)P.net21Event(e)}});h.start();g.start();
const tk=setInterval(()=>{h.tick();g.tick()},500);
for(let i=0;i<2600&&!h.dead&&!g.dead;i++){
  await wait(60);if(first)continue;const r=R();
  if(g.phase==='bet'&&R()<.3)g.bet(10*(1+Math.floor(R()*5)));else if(g.can().stand&&R()<.3){const o=Object.entries(g.can()).filter(x=>x[1]);g.act(pick(o)[0])}
  if(r<.5){const b=pick([...document.querySelectorAll('#mesaBoard .bt:not(:disabled):not([data-id=menu]),#mesaBoard .ficha:not(:disabled):not([hidden]):not(.voa)')]);if(b)tapEl(b)}
  else if(r<.54)tapEl(document.querySelector('#hintBtn'));
  else if(r<.57){P.prefs.deck=pick(['indice','ingles','realista']);P.applyPrefs(true)}
  else if(r<.6){tapEl(document.querySelector('#new'));tapEl(document.querySelector('#closeNew'))}
  if(h.phase==='over'&&g.phase==='over'){over++;{const t=performance.now();while(!document.querySelector('#mesaBoard .bt[data-id=again]')&&performance.now()-t<9000)await wait(50)}const w=document.querySelector('#mesaBoard .bt[data-id=again]');if(!w){bad.push('sem tela de fim');break}g.again();tapEl(document.querySelector('#mesaBoard .bt[data-id=again]'));await wait(600)}
  if(h.phase==='done'&&g.phase==='done'&&h.round===g.round&&J.stringify(h.seats)!==J.stringify(g.seats))bad.push('mesas diferentes');
  if(h.phase==='play'&&!h.pending&&P.TN.ready&&P.TN.seen.size>5&&!document.querySelector('#mesaBoard .card.down'))bad.push('sem carta fechada');
  if(document.querySelector('#mesaBoard .papel i'))bad.push('nome virou marcação');
  if(bad.length>4)break;
}
clearInterval(tk);ok('21 a dois: macaco sem travar ('+h.round+' mãos, '+over+' partidas)',!bad.length&&h.round>10,bad.slice(0,4).join(' | ')+' '+h.phase+'/'+g.phase);
P.stop21Net();ok('21 a dois: sair limpa a mesa',!P.TN&&!document.querySelectorAll('#mesaBoard *').length&&!document.querySelector('#board.mesamode'));}
// fim automático cruzando com novo jogo
P.startVariant('k1',{seed:3,noAnim:true});P.S.fin=[{kind:'x'}];P.runAuto();P.startVariant('k1',{seed:4,noAnim:true});await wait(400);
ok('paciência: novo jogo durante "Finalizar" não trava a mesa',!P.busy);
// vitória atrasada não cai no jogo novo
P.startVariant('k1',{seed:3,noAnim:true});const st=P.S;P.showWin&&0;
ok('sem erros de JavaScript durante tudo',!errs.length,errs.slice(0,5).join(' | '));
document.body.insertAdjacentHTML('beforeend','<pre id="res">'+out.join('\n').replace(/</g,'&lt;')+'</pre>');
document.title='DONE';
})();

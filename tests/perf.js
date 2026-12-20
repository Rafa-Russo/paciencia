(async()=>{
const P=window.__pac;const wait=ms=>new Promise(r=>setTimeout(r,ms));const rows=[];
let worst=0;
for(const v of P.VARIANTS){
  for(const seed of [1,2,3,4,5,6]){
    P.startVariant(v.id,{seed,noAnim:true});await wait(20);
    const t0=performance.now();P.S.searchToken=(P.S.searchToken||0)+1;
    const r=await P.analyse();const ms=performance.now()-t0;worst=Math.max(worst,ms);
    rows.push(v.id+' seed'+seed+' '+r.result+(r.nodes?' nodes='+r.nodes:'')+' '+Math.round(ms)+'ms');
  }
}
// posição de beco real: seguir só as dicas até a tela de sem saída
for(const [vid,seed] of [['k3',7],['k1',3],['s2',5]]){
  P.startVariant(vid,{seed,noAnim:true});await wait(20);
  let steps=0,res='nenhum';
  for(let i=0;i<300;i++){
    const h=P.hintMove(P.S.table);if(!h)break;
    if(!P.applyMove(h.move))break;steps++;
    if(steps%10===0){const t0=performance.now();P.S.searchToken=(P.S.searchToken||0)+1;const r=await P.analyse();const ms=performance.now()-t0;
      if(r.result==='dead'){res='dead após '+steps+' jogadas, '+(r.nodes||0)+' posições, '+Math.round(ms)+'ms';break}
      worst=Math.max(worst,ms);}
  }
  rows.push('BECO '+vid+' seed'+seed+': '+res);
}
rows.push('WORST '+Math.round(worst)+'ms');
document.title='PERF '+rows.join(' ; ');
const pre=document.createElement('pre');pre.id='res';pre.textContent=rows.join('\n');document.body.appendChild(pre);
})();

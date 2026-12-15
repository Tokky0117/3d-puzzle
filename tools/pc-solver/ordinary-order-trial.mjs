import {readFileSync,writeFileSync} from 'node:fs';
import {generateLayout,geometryKey} from './ordinary-assets.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {officialWitness} from './ordinary-search-kernel.mjs';
import {auditRoute} from './ordinary-route-audit.mjs';

const output=process.argv[2];
if(!output)throw Error('usage: ordinary-order-trial.mjs OUTPUT.json');
const prior=JSON.parse(readFileSync(new URL('./joint-trials/ordinary-calibration-v1.json',import.meta.url)));
const groups=[];
for(const [n,minPieces,maxPieces] of [[4,3,5],[5,4,7],[6,5,9]]){
 const seed=34527;
 const geometry=stage=>geometryKey(n,stage.layers[0].blocks);
 const used=new Set(prior.groups.find(g=>g.n===n).candidates.map(a=>geometry(a.stage)));
 const pool=[];
 for(let index=0;index<240;index++){
  generateLayout(index,{n,seed,minPieces,maxPieces,pairs:2,qualityCap:0},state=>{
   const root=ordinaryBinaryKey(state);
   const proof=solveCompact(root,{heuristic:'support',budget:2500});
   if(proof.status==='solved'&&proof.shortest>=8&&proof.shortest<=17){
    const {stage,path}=officialWitness(root,proof.codes);
    const key=geometry(stage);
    if(!used.has(key)){
     const audit=auditRoute(stage,proof.shortest,2400,{order:true});
     if(audit.status==='solved'&&audit.shortest===proof.shortest&&audit.essential.length>=2){
      pool.push({index,key,stage,path,shortest:proof.shortest,audit});
      used.add(key);
     }
    }
   }
   return {status:'limit',visited:proof.visited};
  });
 }
 const candidates=[],pairs=[];
 for(let k=0;k<2;k++){
  let best=null;
  for(const a of pool)for(const b of pool){
   if(candidates.includes(a)||candidates.includes(b)||Math.abs(a.shortest-b.shortest)>1||
      a.audit.total!==b.audit.total||a.audit.essential.length!==b.audit.essential.length)continue;
   const gap=b.audit.precedence.length-a.audit.precedence.length;
   const slides=Math.abs(b.audit.minSlides-a.audit.minSlides);
   if(gap<1||slides>2)continue;
   const score=3*gap-2*slides-2*Math.abs(a.shortest-b.shortest);
   if(!best||score>best.score)best={a,b,score};
  }
  if(!best)break;
  const {a,b}=best;
  pairs.push({lower:a,higher:b});
  candidates.push(a,b);
 }
 if(candidates.length!==4)throw Error('insufficient matched candidates for '+n);
 const order=[candidates[0],candidates[3],candidates[1],candidates[2]];
 order.forEach((a,i)=>{a.id='ordinary-order-'+n+'-'+(i+1);delete a.key;});
 groups.push({n,seed,candidates:order,pairs:pairs.map(({lower,higher})=>[lower.id,higher.id])});
 console.log(n,order.map(a=>[a.shortest,a.audit.essential.length,a.audit.total,a.audit.minSlides,a.audit.precedence.length]));
}
writeFileSync(output,JSON.stringify({groups},null,2)+'\n',{flag:'wx'});

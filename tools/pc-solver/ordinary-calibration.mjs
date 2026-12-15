// Prepare ordinary-stage comparison candidates without changing the live trial.
import {writeFileSync} from 'node:fs';
import {generateLayout,geometryKey} from './ordinary-assets.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {officialWitness} from './ordinary-search-kernel.mjs';
import {screen} from './ordinary-prune.mjs';
import {auditRoute} from './ordinary-route-audit.mjs';

const output=process.argv[2];
if(!output)throw Error('usage: ordinary-calibration.mjs OUTPUT.json');
const bands=[[5,9],[10,12],[13,18]];
const groups=[];
for(const [n,minPieces,maxPieces] of [[4,3,5],[5,4,7],[6,5,9]]){
 const pool=[],families=new Set();
 for(let index=0;index<280;index++){
  generateLayout(index,{n,minPieces,maxPieces,seed:34411,pairs:3,qualityCap:0},state=>{
   const root=ordinaryBinaryKey(state),proof=solveCompact(root,{heuristic:'support',budget:5000});
   if(proof.status==='solved'&&bands.some(([lo,hi])=>proof.shortest>=lo&&proof.shortest<=hi)){
    const {stage,path}=officialWitness(root,proof.codes);
    const geometry=geometryKey(n,stage.layers[0].blocks);
    const metrics=screen(stage,proof.shortest,5000);
    const audit={...metrics,total:stage.layers[0].blocks.length,shortest:proof.shortest};
    if(audit.status==='solved'&&audit.shortest===proof.shortest){
     const essentialRate=audit.essential.length/audit.total;
     pool.push({index,geometry,stage,path,shortest:proof.shortest,audit,essentialRate,
      witnessMoved:new Set(path.filter(a=>a.kind==='move').map(a=>a.i)).size});
    }
   }
   return {status:'limit',visited:proof.visited};
  });
 }
 const candidates=[];
 for(const [lo,hi] of bands){
  const eligible=pool.filter(a=>a.shortest>=lo&&a.shortest<=hi).sort((a,b)=>a.essentialRate-b.essentialRate);
  for(const fraction of [0.25,0.75]){
   const remaining=eligible.filter(a=>!families.has(a.geometry));
   if(!remaining.length)continue;
   const {geometry,...candidate}=remaining[Math.floor((remaining.length-1)*fraction)];
   const verified=auditRoute(candidate.stage,candidate.shortest,20000);
   if(verified.shortest!==candidate.shortest||verified.essential.join()!==candidate.audit.essential.join()||verified.minSlides!==candidate.audit.minSlides)throw Error("candidate audit mismatch");
   candidate.audit=verified;
   families.add(geometry);
   candidates.push({id:'ordinary-calibration-'+n+'-'+(candidates.length+1),...candidate});
  }
 }
 console.log(n,pool.length,candidates.map(a=>[a.shortest,a.audit.essential.length,a.audit.total]));
 groups.push({n,poolSize:pool.length,candidates});
}
writeFileSync(output,JSON.stringify({seed:34411,groups},null,2)+'\n',{flag:'wx'});

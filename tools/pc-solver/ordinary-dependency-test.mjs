import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {strengthen,addBlock} from './ordinary-dependency.mjs';
import {auditRoute} from './ordinary-route-audit.mjs';
import {ordinaryBinaryKey,encodeOrdinaryAsset} from './ordinary-cache.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {officialWitness} from './ordinary-search-kernel.mjs';
const parents=JSON.parse(readFileSync(new URL('./joint-trials/pruned-12.json',import.meta.url))).rows;
const report={source:'pruned-12.json',cap:32000,rows:[]};
for(const p of parents){
 const r=strengthen(p.stage,p.path,{cap:report.cap});
 const row={index:p.index,...r};report.rows.push(row);
 if(!r.best)continue;
 const b=r.best,stage=addBlock(p.stage,b.cells),key=ordinaryBinaryKey(stage);
 const proof=solveCompact(key,{heuristic:'support',budget:100000});
 assert.equal(proof.shortest,b.shortest);
 const canonical=officialWitness(key,proof.codes);
 const audit=auditRoute(stage,b.shortest,100000,{order:true});
 assert.equal(audit.shortest,b.shortest);assert.equal(audit.minSlides,b.minSlides);
 assert.equal(audit.activeWithinHorizon,b.active);
 assert.deepEqual(audit.essential,b.essential);
 assert(p.audit.essential.every(i=>audit.essential.includes(i)));
 assert(audit.essential.includes(stage.layers[0].blocks.length-1));
 assert(b.shortest>=p.shortest&&b.minSlides>=p.audit.minSlides);
 // Restore original IDs for the replay, including the new piece at the end.
 const ids=canonical.stage.layers[0].blocks.map(q=>stage.layers[0].blocks.findIndex(x=>JSON.stringify(x.cells)===JSON.stringify(q.cells)));
 assert(!ids.includes(-1));
 const path=canonical.path.map(a=>a.kind==='move'?{...a,i:ids[a.i]}:a);
 assert.equal(encodeOrdinaryAsset(stage,path).key,key);
 const moved=path.filter(a=>a.kind==='move').map(a=>a.i);
 for(const [i,j] of audit.precedence)assert(moved.indexOf(i)>=0&&moved.indexOf(i)<moved.indexOf(j));
 Object.assign(row,{stage,path,audit});
 console.log(p.index,audit.shortest,audit.minSlides,audit.essential.length,audit.precedence.length,audit.visited);
}
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report)+'\n',{flag:'wx'});

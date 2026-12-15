// Keep paths even for shorter variants. Parent index and added cells
// reconstruct the exact board from pruned-12.json. Codes use cell anchors.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {addBlock} from './ordinary-dependency.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {officialWitness} from './ordinary-search-kernel.mjs';
import {auditRoute} from './ordinary-route-audit.mjs';
const parents=JSON.parse(readFileSync(new URL('./joint-trials/pruned-12.json',import.meta.url))).rows;
const {rows}=JSON.parse(readFileSync(process.argv[2]));
const proofs=[];
for(const r of rows)for(const t of r.attempts){
 if(t.status==='incomplete')continue;
 const stage=addBlock(parents[r.index].stage,t.cells),key=ordinaryBinaryKey(stage);
 const a=solveCompact(key,{heuristic:'support',budget:100000});
 assert.equal(a.status,t.status);
 if(a.status==='unsolvable')continue;
 assert.equal(a.shortest,t.shortest);
 officialWitness(key,a.codes);
 proofs.push({index:r.index,cells:t.cells,shortest:a.shortest,codes:a.codes});
}
const longest=proofs.reduce((a,b)=>a.shortest>=b.shortest?a:b);
const audit=auditRoute(addBlock(parents[longest.index].stage,longest.cells),longest.shortest,100000,{order:true});
assert.equal(audit.shortest,longest.shortest);longest.audit=audit;
console.log(proofs.length,longest);
if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify({source:'pruned-12.json',proofs})+'\n',{flag:'wx'});

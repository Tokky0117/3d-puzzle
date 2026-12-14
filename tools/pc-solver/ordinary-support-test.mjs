import assert from 'node:assert/strict';
import {openSearch} from './ordinary-persistent-search.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {successors,lowerBound,supportBound} from './ordinary-search-kernel.mjs';
for(const [n,minPieces,maxPieces] of [[4,3,5],[6,5,9],[9,13,20],[12,23,36]]){
 const s=openSearch(':memory:',{heuristic:'support'});
 s.addLayouts({n,minPieces,maxPieces,seed:34123,pairs:2},0,12);
 let edges=0,stronger=0,proved=0;
 const rows=s.db.prepare('SELECT root FROM jobs ORDER BY id').all();
 for(const {root} of rows){
  const k=Buffer.from(root).toString('latin1');
  for(const x of [k,...successors(k).filter(t=>!t.clear).map(t=>t.k)]){
   const h=supportBound(x);assert(h>=lowerBound(x));
   if(h>lowerBound(x))stronger++;
   for(const t of successors(x)){edges++;assert(h<=1+(t.clear?0:lowerBound(t.k)));}
  }
  const a=solveCompact(k,{budget:128,heuristic:false});
  const b=solveCompact(k,{budget:128,heuristic:'support'});
  if(a.status!=='incomplete'){
   assert.equal(a.status,b.status);assert.equal(a.shortest,b.shortest);proved++;
  }
 }
 console.log({n,edges,stronger,proved});
 if(n===4){
  for(let i=0;i<rows.length;i++)s.slice(128,{memoryNodes:10000});
  const result=s.guide({size:n,variants:4});
  assert(result.added>0);console.log(result);
  for(let i=0;i<result.added;i++)s.slice(128,{memoryNodes:10000});
  for(const a of s.db.prepare("SELECT root,shortest FROM jobs WHERE status='solved'").all()){
   assert.equal(solveCompact(Buffer.from(a.root).toString('latin1'),{heuristic:false}).shortest,a.shortest);
  }
 }
 s.close();
}
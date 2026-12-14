import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openSearch} from './ordinary-persistent-search.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
const dir=mkdtempSync(join(tmpdir(),'ordinary-'));
try{
 for(const [n,minPieces,maxPieces] of [[4,3,5],[6,5,9],[9,13,20],[12,23,36]]){
  const source=openSearch(':memory:');
  source.addLayouts({n,minPieces,maxPieces,seed:34123,pairs:2},0,4);
  const keys=source.db.prepare('SELECT root FROM jobs ORDER BY id').all().map(a=>Buffer.from(a.root).toString('latin1'));
  source.close();
  const budget=n===12?4096:512;
  const root=keys.find(k=>solveCompact(k,{budget:n===12?4096:64}).status==='incomplete')??keys[0];
  assert(root);if(n===12)assert.equal(solveCompact(root,{budget}).status,"incomplete");
  let expected,expectedVisited;
  for(const mode of ['memory','hybrid','disk','resume']){
   const file=join(dir,n+mode+'.db');
   let s=openSearch(file);s.enqueue(root);
   const hash=createHash('sha256'),trace=k=>hash.update(k,'latin1');
   const start=performance.now();
   let r,ram=0;
   if(mode==='memory')r=solveCompact(root,{budget,trace});
   else{
    if(mode==='resume'){
     r=s.slice(32,{memoryNodes:100000,trace});ram=r.ramExpanded;
     s.close();s=openSearch(file);
    }
    if(!r||['incomplete','witness-unproved'].includes(r.status)){
     r=s.slice(budget-(r?.expanded??0),{memoryNodes:mode==='disk'?0:mode==='resume'?1500:100000,trace});
     ram+=r.ramExpanded;
    }
   }
   const ms=Math.round(performance.now()-start);
   const result={status:r.status==='witness-unproved'?'incomplete':r.status,expanded:r.totalExpanded??r.expanded,best:r.shortest??r.best??null,order:hash.digest('hex')};
   expected??=result;assert.deepEqual(result,expected);
   const visited=r.visited??s.status().nodes;
   if(result.status==='incomplete'){if(mode==='memory')expectedVisited=visited;else assert.equal(visited,expectedVisited);}
   console.log({n,mode,ms,ram,visited,...result,order:result.order.slice(0,8)});
   s.close();
  }

 }
}finally{rmSync(dir,{recursive:true,force:true});}
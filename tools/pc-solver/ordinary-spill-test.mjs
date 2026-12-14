import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openSearch} from './ordinary-persistent-search.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
const dir=mkdtempSync(join(tmpdir(),'spill-'));
try{
 const src=openSearch(':memory:');
 src.addLayouts({n:12,minPieces:23,maxPieces:36,seed:34123,pairs:2},0,6);
 const roots=src.db.prepare('SELECT root FROM jobs ORDER BY id').all().map(x=>Buffer.from(x.root).toString('latin1'));
 src.close();
 assert.equal(roots.length,12);
 for(const heuristic of ['pdb','support']){
  const totals={heuristic,ms:0,expanded:0,disk:0,bytes:0,results:[]};
  for(const [i,root] of roots.entries()){
   const file=join(dir,heuristic+i),budget=1024;
   const hash=createHash('sha256'),ref=createHash('sha256');
   const expected=solveCompact(root,{heuristic,budget,trace:k=>ref.update(k,'latin1')});
   const start=performance.now();
   let s=openSearch(file,{heuristic});s.enqueue(root);
   let r;
   for(let j=0;j<4;j++){
    if(j===2){s.close();s=openSearch(file,{heuristic});}
    r=s.slice(256,{memoryNodes:1500,trace:k=>hash.update(k,'latin1')});
    totals.disk+=r.expanded-r.ramExpanded;
    if(['solved','unsolvable'].includes(r.status))break;
   }
   s.close();totals.ms+=performance.now()-start;
   assert.equal(hash.digest('hex'),ref.digest('hex'));
   assert.equal(r.totalExpanded,expected.expanded);
   assert.equal(r.status==='witness-unproved'?'incomplete':r.status,expected.status);
   if(r.status==='solved')assert.equal(r.best,expected.shortest);
   totals.results.push(r.status==='solved'?r.best:r.status);
   totals.expanded+=r.totalExpanded;
   totals.bytes+=statSync(file).size;
  }
  totals.ms=Math.round(totals.ms);console.log(JSON.stringify(totals));
 }
}finally{rmSync(dir,{recursive:true,force:true});}

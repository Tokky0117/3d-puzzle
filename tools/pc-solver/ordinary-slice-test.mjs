import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openSearch} from './ordinary-persistent-search.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
const dir=mkdtempSync(join(tmpdir(),'slice-'));
try{
 const src=openSearch(':memory:');
 src.addLayouts({n:12,minPieces:23,maxPieces:36,seed:34123,pairs:2},0,1);
 const root=Buffer.from(src.db.prepare('SELECT root FROM jobs ORDER BY id DESC LIMIT 1').get().root).toString('latin1');
 src.close();
 for(const heuristic of ['pdb','support']){
  let expected;
  for(const mode of ['ram','warm','cold']){
   const file=join(dir,heuristic+mode);
   let s=openSearch(file,{heuristic});s.enqueue(root);
   const hash=createHash('sha256'),trace=k=>hash.update(k,'latin1');
   const start=performance.now();
   let visited,reused=0;
   if(mode==='ram'){
    const r=solveCompact(root,{heuristic,budget:4096,trace});
    assert.equal(r.status,'incomplete');visited=r.visited;
   }else{
    for(let i=0;i<8;i++){
     if(i&&mode==='cold'){s.close();s=openSearch(file,{heuristic});}
     const r=s.slice(512,{memoryNodes:100000,trace});
     assert.equal(r.status,'incomplete');assert.equal(r.totalExpanded,(i+1)*512);
     reused+=Number(!!r.reused);
    }
    visited=s.status().nodes;
   }
   assert.equal(reused,mode==='warm'?7:0);
   const ms=Math.round(performance.now()-start);
   const result={visited,hash:hash.digest('hex')};
   expected??=result;assert.deepEqual(result,expected);
   s.close();
   console.log(heuristic,mode,ms,visited,result.hash.slice(0,12),reused,statSync(file).size);
  }
 }
 // A rolled-back slice must not leak mutated nodes into the next one.
 const file=join(dir,'rollback'),s=openSearch(file);
 s.enqueue(root);
 const options={memoryNodes:10000};
 const first=s.slice(8,options);
 assert.throws(()=>s.slice(8,{...options,trace(){throw Error('abort');}}),/abort/);
 const after=s.slice(8,options);
 assert.equal(after.reused,false);
 assert.equal(after.totalExpanded,16);
 const other=openSearch(file);
 other.slice(8,options);other.close();
 const external=s.slice(8,options);
 assert.equal(external.reused,false);
 assert.equal(external.totalExpanded,32);
 s.addLayouts({n:12,minPieces:23,maxPieces:36,seed:34123,pairs:2},1,2);
 const burst=s.slice(8,{...options,continueJob:true});
 assert.equal(burst.id,first.id);assert.equal(burst.reused,true);
 const next=s.slice(8,options);
 assert.notEqual(next.id,first.id);assert.equal(next.reused,false);
 s.close();
}finally{rmSync(dir,{recursive:true,force:true});}
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openSearch} from './ordinary-persistent-search.mjs';
import {buildRoute,addRoute,denseControl} from './ordinary-route-builder.mjs';
import {auditRoute} from './ordinary-route-audit.mjs';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
import {officialWitness} from './ordinary-search-kernel.mjs';
const report=JSON.parse(readFileSync(new URL('./joint-trials/route-12.json',import.meta.url),'utf8'));
const dir=mkdtempSync(join(tmpdir(),'route-test-'));
try{
 const db=join(dir,'proof.db'),options={heuristic:'support'};
 let s=openSearch(db,options);
 for(const a of report.long){
  const {seed,index}=a.origin;
  const {key}=encodeOrdinaryAsset(a.stage,a.path);
  const dense=denseControl(seed,index);
  if(a.mode==='dense'){
   assert.equal(dense,key);assert(s.enqueue(key));
  }else{
   const b=buildRoute(seed,index);
   assert.equal(b.root,key);
   assert.equal(key.slice(2),dense.slice(2));
   assert(officialWitness(key,b.witness).shortest>=a.shortest);
   assert(addRoute(s,seed,index));assert(!addRoute(s,seed,index));
  }
  const audit=auditRoute(a.stage,a.shortest);
  assert.equal(audit.shortest,a.shortest);
  assert.deepEqual(audit,a.audit);
 }
 assert(s.status().witnessUnproved>0);
 s.slice(1,{memoryNodes:5000});s.close();
 s=openSearch(db,options);
 for(let i=0;i<400;i++)if(!s.slice(128,{schedule:'priority',memoryNodes:5000}))break;
 const solved=new Map([...s.exportSolved()].map(a=>[encodeOrdinaryAsset(a.stage,a.path).key,a.shortest]));
 assert.equal(solved.size,report.long.length);
 for(const a of report.long)assert.equal(solved.get(encodeOrdinaryAsset(a.stage,a.path).key),a.shortest);
 console.log(s.status());s.close();
}finally{rmSync(dir,{recursive:true,force:true});}

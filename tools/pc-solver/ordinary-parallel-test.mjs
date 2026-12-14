// Fixed candidate comparison, actual SQLite and one writer; capped outcomes
// can vary with cache visibility, but every shared shortest must agree.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
const cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url)),game=createNaturalGame();
const dir=mkdtempSync(join(tmpdir(),'ordinary-parallel-')),results=[];
function run(db,args){
 const start=performance.now(),p=spawnSync(process.execPath,[cli,'--db',db,...args],{encoding:'utf8',maxBuffer:64*1024*1024,timeout:240000});
 assert.equal(p.status,0,p.stderr||p.error?.message||p.stdout);
 return {ms:Math.round(performance.now()-start),rows:p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x))};
}
function assets(db){
 const map=new Map();
 for(const a of run(db,['--exportLimit','10000']).rows){
  const k=encodeOrdinaryAsset(a.stage,a.path).key;
  assert.ok(!map.has(k));assert.equal(a.shortest,a.path.length);map.set(k,a);
 }
 const d=new DatabaseSync(db,{readOnly:true});
 try{assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(d.prepare('SELECT count(*) AS n FROM assets').get().n,map.size);}
 finally{d.close();}
 return map;
}
function compare(reference,actual){
 let common=0,onlyActual=0,onlyReference=0,confirmed=0;
 for(const [k,a] of actual){
  if(reference.has(k)){assert.equal(reference.get(k).shortest,a.shortest);common++;}
  else{onlyActual++;const p=game.solve(game.initial(a.stage),100000,{maxMoves:a.shortest});assert.equal(p.status,'solved');assert.equal(p.path.length,a.shortest);confirmed++;}
 }
 for(const k of reference.keys())if(!actual.has(k))onlyReference++;
 return {common,onlyActual,onlyReference,confirmed};
}
try{
 for(const n of [4,6]){
  const count=n===4?16:8,pairs=n===4?8:4,cap=n===4?3000:1024;
  const flags=['--n',String(n),'--seed','34121','--minPieces',String(n===4?3:5),'--maxPieces',String(n===4?5:9),'--pairs',String(pairs),'--cap',String(cap),'--maxMoves','16'];
  let reference=null,referenceCounts=null;
  for(const workers of [1,2,3,4,8]){
   const db=join(dir,n+'-'+workers+'.sqlite'),first=run(db,[...flags,'--count',String(count),'--workers',String(workers),'--measure','1']);
   const summary=first.rows.at(-1).summary,layouts=first.rows.slice(0,-1),actual=assets(db);
   assert.equal(summary.generated,count);assert.equal(summary.totalAssets,actual.size);
   const attempted=layouts.reduce((a,r)=>a+r.attempted,0);
   const counts=layouts.map(r=>[r.index,r.attempted,r.status]);
   const comparison=reference?compare(reference,actual):null;
   if(!reference){reference=actual;referenceCounts=counts;}
   else{assert.deepEqual(counts,referenceCounts);if(n===4){assert.equal(comparison.onlyActual,0);assert.equal(comparison.onlyReference,0);}}
   if(n===4)assert.equal(summary.pending,0);
   const repeat=run(db,[...flags,'--count',String(count),'--workers',String(workers)]).rows.at(-1).summary;
   assert.equal(repeat.generated,0);assert.equal(repeat.reused,count);assert.equal(repeat.totalAssets,actual.size);
   const row={n,workers,attempted,assets:actual.size,pending:summary.pending,elapsedMs:first.ms,assetsPerSecond:actual.size*1000/first.ms,performance:summary.performance,parallel:summary.parallel,comparison,integrity:'ok'};
   results.push(row);console.log(JSON.stringify(row));
  }
  // Start in serial mode, then switch only workers on the same DB and
  // complete the missing indices, retaining existing assets and progress.
  const mixed=join(dir,n+'-mixed.sqlite');
  run(mixed,[...flags,'--count','3']);
  const prefix=assets(mixed),resume=run(mixed,[...flags,'--count',String(count),'--workers','3']).rows.at(-1).summary;
  assert.equal(resume.reused,3);assert.equal(resume.generated,count-3);
  const final=assets(mixed),comparison=compare(reference,final);
  for(const [k,a] of prefix)assert.equal(final.get(k)?.shortest,a.shortest);
  if(n===4){assert.equal(comparison.onlyActual,0);assert.equal(comparison.onlyReference,0);}
  console.log(JSON.stringify({mixed:{n,reused:resume.reused,generated:resume.generated,assets:final.size,comparison,integrity:'ok'}}));
 }
 if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({version:1,platform:process.platform,results},null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

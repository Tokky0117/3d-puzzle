// Longer fixed-work comparison for large boards, using disposable DBs only.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
const n=Number(process.argv[2]??9),count=Number(process.argv[3]??24),output=process.argv[4];
const ranges={6:[5,9],9:[13,20],12:[23,36]};
if(!ranges[n]||!Number.isSafeInteger(count)||count<4||count>256)throw Error('bad benchmark size/count');
const [minPieces,maxPieces]=ranges[n],large=n>=7,cap=large?1024:3000,pairs=large?2:4,maxMoves=large?12:20,seed=34123;
const cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url)),game=createNaturalGame();
const dir=mkdtempSync(join(tmpdir(),'ordinary-schedule-')),results=[];
const flags=['--n',String(n),'--seed',String(seed),'--minPieces',String(minPieces),'--maxPieces',String(maxPieces),'--pairs',String(pairs),'--cap',String(cap),'--maxMoves',String(maxMoves)];
function run(db,args){
 const start=performance.now(),p=spawnSync(process.execPath,[cli,'--db',db,...args],{encoding:'utf8',maxBuffer:64*1024*1024,timeout:240000});
 assert.equal(p.status,0,p.stderr||p.error?.message||p.stdout);
 return {ms:Math.round(performance.now()-start),rows:p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x))};
}
function inspect(db){
 const d=new DatabaseSync(db,{readOnly:true});
 try{
  assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  const layouts=d.prepare('SELECT idx,summary FROM layouts ORDER BY idx').all().map(r=>({index:r.idx,...JSON.parse(r.summary)}));
  const a=new Map();
  for(const row of run(db,['--exportLimit',String(count*pairs)]).rows){
   const key=encodeOrdinaryAsset(row.stage,row.path).key;
   assert.ok(!a.has(key));assert.equal(row.shortest,row.path.length);a.set(key,row);
  }
  assert.equal(d.prepare('SELECT count(*) AS n FROM assets').get().n,a.size);
  return {layouts,assets:a,pending:d.prepare('SELECT count(*) AS n FROM pending').get().n};
 }finally{d.close();}
}
function compare(reference,actual){
 let common=0,onlyActual=0,onlyReference=0,auditLimited=0,confirmed=0;
 for(const [k,v] of actual){
  if(reference.has(k)){assert.equal(v.shortest,reference.get(k).shortest);common++;}
  else{onlyActual++;const p=game.solve(game.initial(v.stage),24000,{maxMoves:v.shortest});
   if(p.status==='limit')auditLimited++;
   else{assert.equal(p.status,'solved');assert.equal(p.path.length,v.shortest);confirmed++;}
  }
 }
 for(const k of reference.keys())if(!actual.has(k))onlyReference++;
 return {common,onlyActual,onlyReference,confirmed,auditLimited};
}
try{
 let reference=null,referenceCandidates=null;
 for(const [workers,schedule] of [[1,'wave'],[3,'wave'],[2,'rolling'],[3,'rolling'],[4,'rolling']]){
  const db=join(dir,workers+'-'+schedule+'.sqlite'),a=run(db,[...flags,'--count',String(count),'--workers',String(workers),'--schedule',schedule,'--measure','1']);
  const s=a.rows.at(-1).summary,actual=inspect(db);
  assert.equal(s.generated,count);assert.equal(actual.layouts.length,count);assert.equal(s.totalAssets,actual.assets.size);assert.equal(s.pending,actual.pending);
  assert.deepEqual(actual.layouts.map(r=>r.index),Array.from({length:count},(_,i)=>i));
  const candidates=actual.layouts.map(r=>[r.index,r.attempted,r.status]),attempted=actual.layouts.reduce((v,r)=>v+r.attempted,0);
  const comparison=reference?compare(reference,actual.assets):null;
  if(reference)assert.deepEqual(candidates,referenceCandidates);else{reference=actual.assets;referenceCandidates=candidates;}
  const row={n,workers,schedule,count,attempted,assets:s.totalAssets,pending:s.pending,elapsedMs:a.ms,candidatesPerSecond:attempted*1000/a.ms,assetsPerSecond:s.totalAssets*1000/a.ms,performance:s.performance,parallel:s.parallel,comparison,integrity:'ok'};
  results.push(row);console.log(JSON.stringify(row));
 }
 // Resume with a deliberately non-contiguous set of completed indices.
 const db=join(dir,'gaps.sqlite');
 run(db,[...flags,'--from','0','--count','1']);
 run(db,[...flags,'--from','3','--count','1']);
 const before=inspect(db),r=run(db,[...flags,'--count',String(count),'--workers','3','--schedule','rolling']).rows.at(-1).summary;
 assert.equal(r.reused,2);assert.equal(r.generated,count-2);
 const after=inspect(db);assert.equal(after.layouts.length,count);
 for(const [k,v] of before.assets)assert.equal(after.assets.get(k)?.shortest,v.shortest);
 const repeat=run(db,[...flags,'--count',String(count),'--workers','3','--schedule','rolling']).rows.at(-1).summary;
 assert.equal(repeat.reused,count);assert.equal(repeat.generated,0);
 const resume={n,reused:r.reused,generated:r.generated,comparison:compare(reference,after.assets),repeatGenerated:0,integrity:'ok'};
 console.log(JSON.stringify({resume}));
 if(output)writeFileSync(output,JSON.stringify({version:1,platform:process.platform,n,count,cap,pairs,seed,maxMoves,results,resume},null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

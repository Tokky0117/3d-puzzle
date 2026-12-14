// Abrupt process termination while rolling workers are active.
// Commit order is intentionally nondeterministic, so compare normalized
// proof sets and exact layout indices, not class IDs or witness bytes.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url));
const hook=new URL('./ordinary-recovery-hook.mjs',import.meta.url).href;
const dir=mkdtempSync(join(tmpdir(),'ordinary-rolling-recovery-')),game=createNaturalGame();
const count=12,target=4,results=[];
const flags=['--n','6','--seed','34121','--minPieces','5','--maxPieces','9','--pairs','4','--cap','1024','--maxMoves','16','--count',String(count)];
function run(path,args){
 const p=spawnSync(process.execPath,[cli,'--db',path,...args],{encoding:'utf8',maxBuffer:64*1024*1024,timeout:120000});
 assert.equal(p.status,0,p.stderr||p.error?.message||p.stdout);
 return p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x));
}
function snapshot(path){
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  const layouts=db.prepare('SELECT idx,summary FROM layouts ORDER BY idx').all().map(r=>({index:r.idx,...JSON.parse(r.summary)}));
  const ids=new Set(layouts.map(r=>r.index));
  const classes=new Map(db.prepare('SELECT id,example FROM classes').all().map(r=>[r.id,ordinaryClassCodec(Buffer.from(r.example).toString('latin1'))]));
  const assets=new Map();
  for(const a of run(path,['--exportLimit','10000'])){
   const key=encodeOrdinaryAsset(a.stage,a.path).key;
   assert.ok(ids.has(a.origin.index));assert.ok(!assets.has(key));assets.set(key,a);
  }
  const pending=new Map();
  for(const r of db.prepare('SELECT g,k,max_moves,cap,origin FROM pending').all()){
   const raw=classes.get(r.g).decode(Buffer.from(r.k).toString('latin1'));
   assert.ok(ids.has(JSON.parse(r.origin).index));pending.set(raw+':'+r.max_moves,r.cap);
  }
  assert.equal(assets.size,db.prepare('SELECT count(*) AS n FROM assets').get().n);
  const distanceCount=db.prepare('SELECT count(*) AS n FROM distances').get().n;
  return {layouts,assets,pending,distanceCount};
 }finally{db.close();}
}
function killAt(path,phase){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--import',hook,cli,'--db',path,...flags,'--workers','3','--schedule','rolling'],{
   env:{...process.env,ORDINARY_RECOVERY_PHASE:phase,ORDINARY_RECOVERY_COMMIT:String(target)},
   stdio:['ignore','pipe','pipe']
  });
  let stderr='',ready=false,killed=false;child.stdout.resume();
  const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('recovery marker timeout: '+stderr));},60000);
  child.stderr.on('data',chunk=>{
   stderr+=chunk.toString();
   if(!ready&&stderr.includes('ORDINARY_RECOVERY_READY '+phase+' '+target+'\n')){ready=true;killed=child.kill('SIGKILL');}
  });
  child.on('error',e=>{clearTimeout(timer);reject(e);});
  child.on('close',(code,signal)=>{
   clearTimeout(timer);
   try{assert.ok(ready&&killed,stderr);assert.notEqual(code,0);assert.equal(signal,'SIGKILL');resolve(signal);}
   catch(e){reject(e);}
  });
 });
}
function compare(expected,actual){
 let common=0,onlyActual=0,onlyExpected=0,auditLimited=0,confirmed=0;
 for(const [k,a] of actual){
  if(expected.has(k)){assert.equal(expected.get(k).shortest,a.shortest);common++;}
  else{
   onlyActual++;const p=game.solve(game.initial(a.stage),24000,{maxMoves:a.shortest});
   if(p.status==='limit')auditLimited++;
   else{assert.equal(p.status,'solved');assert.equal(p.path.length,a.shortest);confirmed++;}
  }
 }
 for(const k of expected.keys())if(!actual.has(k))onlyExpected++;
 return {common,onlyActual,onlyExpected,confirmed,auditLimited};
}
try{
 const baseline=join(dir,'baseline.sqlite');run(baseline,flags);const expected=snapshot(baseline);
 assert.equal(expected.layouts.length,count);assert.ok(expected.pending.size>0);
 for(const phase of ['before','after']){
  const path=join(dir,phase+'.sqlite'),signal=await killAt(path,phase),before=snapshot(path);
  const committed=phase==='before'?target-1:target;
  assert.equal(before.layouts.length,committed);
  // Resume via the same runKey but a different worker count.
  const resumed=run(path,[...flags,'--workers','2','--schedule','rolling']).at(-1).summary;
  assert.equal(resumed.reused,committed);assert.equal(resumed.generated,count-committed);
  const after=snapshot(path);
  assert.deepEqual(after.layouts.map(r=>r.index),Array.from({length:count},(_,i)=>i));
  for(const [k,a] of before.assets)assert.equal(after.assets.get(k)?.shortest,a.shortest);
  assert.ok(after.distanceCount>=before.distanceCount);
  const comparison=compare(expected.assets,after.assets);
  const repeat=run(path,[...flags,'--workers','3','--schedule','rolling']).at(-1).summary;
  assert.equal(repeat.generated,0);assert.equal(repeat.reused,count);
  assert.deepEqual(snapshot(path),after);
  const row={phase,signal,committedIndices:before.layouts.map(r=>r.index),assetsBefore:before.assets.size,pendingBefore:before.pending.size,resumed:resumed.generated,assetsAfter:after.assets.size,pendingAfter:after.pending.size,comparison,integrity:'ok'};
  results.push(row);console.log(JSON.stringify(row));
 }
 if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({version:1,platform:process.platform,count,target,results},null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

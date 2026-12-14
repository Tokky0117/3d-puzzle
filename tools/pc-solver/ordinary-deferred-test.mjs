// Persistent deferred roots: retry only candidates stopped by the state cap.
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
const dir=mkdtempSync(join(tmpdir(),'ordinary-deferred-'));
const args=['--n','5','--minPieces','4','--maxPieces','7','--seed','34121','--count','8','--pairs','4','--maxMoves','20'];
function run(db,options){
 const start=performance.now(),p=spawnSync(process.execPath,[cli,'--db',db,...options],{encoding:'utf8',maxBuffer:64*1024*1024});
 assert.equal(p.status,0,p.stderr||p.error?.message||p.stdout);
 return {ms:Math.round(performance.now()-start),rows:p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x))};
}
function inspect(path){
 const db=new DatabaseSync(path);
 try{
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  return {pending:db.prepare('SELECT g,hex(k) AS k,max_moves,cap,origin FROM pending ORDER BY g,k,max_moves').all(),layouts:db.prepare('SELECT idx,summary FROM layouts ORDER BY idx').all(),assets:db.prepare('SELECT g,hex(k) AS k,shortest FROM assets ORDER BY g,k').all()};
 }finally{db.close();}
}
function assets(path){
 const result=new Map();
 for(const a of run(path,['--exportLimit','32']).rows){
  const b=encodeOrdinaryAsset(a.stage,a.path);
  assert.ok(!result.has(b.key));result.set(b.key,a);
 }
 return result;
}
try{
 const db=join(dir,'deferred.sqlite'),baseline=join(dir,'high.sqlite');
 const low=run(db,[...args,'--cap','3000']),first=low.rows.at(-1).summary,before=inspect(db);
 assert.equal(first.newAssets,26);assert.equal(first.pending,6);assert.equal(before.pending.length,6);
 assert.ok(before.pending.every(p=>p.cap===3000&&p.max_moves===20));
 const same=run(db,['--retryCap','3000']).rows[0].retrySummary;
 assert.equal(same.attempted,0);assert.deepEqual(inspect(db),before);
 const lowAssets=assets(db),high=run(baseline,[...args,'--cap','12000']),highAssets=assets(baseline);
 // Exercise bounded batches and a repeated invocation.
 const part=run(db,['--retryCap','12000','--retryLimit','2']),a=part.rows[0].retrySummary;
 assert.equal(a.attempted,2);
 const rest=run(db,['--retryCap','12000']),b=rest.rows[0].retrySummary;
 assert.equal(b.attempted,4);
 const after=inspect(db),finalAssets=assets(db);
 assert.deepEqual(after.layouts,before.layouts);
 assert.equal(after.pending.length,6-a.solved-b.solved-a.noSolutionWithinDepth-b.noSolutionWithinDepth);
 assert.ok(after.pending.every(p=>p.cap===12000));
 for(const [k,v] of lowAssets)assert.equal(finalAssets.get(k)?.shortest,v.shortest);
 let common=0,onlyDeferred=0,onlyHigh=0,confirmed=0;
 for(const [k,v] of finalAssets){
  if(highAssets.has(k)){assert.equal(v.shortest,highAssets.get(k).shortest);common++;}else onlyDeferred++;
  if(!lowAssets.has(k)){
   const p=game.solve(game.initial(v.stage),100000,{maxMoves:v.shortest});
   assert.equal(p.status,'solved');assert.equal(p.path.length,v.shortest);confirmed++;
  }
 }
 for(const k of highAssets.keys())if(!finalAssets.has(k))onlyHigh++;
 assert.ok(confirmed>0);
 assert.equal(finalAssets.size,first.newAssets+a.newAssets+b.newAssets);
 const repeat=run(db,['--retryCap','12000']).rows[0].retrySummary;
 assert.equal(repeat.attempted,0);assert.deepEqual(inspect(db),after);
 const result={version:1,low:first,retryBatches:[a,b],fullHigh:high.rows.at(-1).summary,elapsedMs:{low:low.ms,retry:part.ms+rest.ms,high:high.ms},common,onlyDeferred,onlyHigh,confirmed,pending:after.pending.length,integrity:'ok'};
 console.log(JSON.stringify(result));
 if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSearch} from './ordinary-persistent-search.mjs';
const dir=mkdtempSync(join(tmpdir(),'queue-'));
try{
 const path=join(dir,'queue.db'),options={heuristic:'support'};
 let s=openSearch(path,options);
 const {added}=s.addLayouts({n:12,seed:34123,minPieces:23,maxPieces:36,pairs:2},0,4);
 assert.equal(added,8);
 const opt={schedule:'priority',memoryNodes:5000};
 assert.throws(()=>s.slice(32,{...opt,schedule:'oops'}),/bad schedule/);
 const snapshot=()=>JSON.stringify([
  s.db.prepare("SELECT v FROM metadata WHERE k='priority_turn'").get(),
  s.db.prepare("SELECT * FROM priorities ORDER BY id").all(),
  s.db.prepare("SELECT id,status,rounds,expanded FROM jobs ORDER BY id").all()
 ]);
 const before=snapshot();
 assert.throws(()=>s.slice(128,{...opt,trace(){throw Error('stop');}}),/stop/);
 assert.equal(snapshot(),before);
 for(let i=1;i<=added;i++){
  const r=s.slice(128,{...opt,continueJob:true});
  assert.equal(r.id,i);assert(r.expanded<=128);
 }
 for(let i=0;i<12;i++){
  const snap=snapshot();
  s.close();s=openSearch(path,options);assert.equal(snapshot(),snap);
  const expected=s.db.prepare("SELECT id FROM jobs WHERE status='queued' ORDER BY rounds,id LIMIT 1").get();
  if(!expected)break;
  const r=s.slice(16,opt);
  if(i%4===3)assert.equal(r.id,expected.id);
  const queued=s.db.prepare("SELECT id FROM jobs WHERE status='queued' ORDER BY id").all();
  assert.deepEqual(s.db.prepare("SELECT id FROM priorities ORDER BY id").all(),queued);
 }
 assert.equal(s.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 console.log(s.status());s.close();
}finally{rmSync(dir,{recursive:true,force:true});}

// Independently verify both long fixtures against the official game BFS.
import {readFileSync} from 'node:fs';
import {shortestRouteMetrics} from './quality-audit.mjs';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
const long=JSON.parse(readFileSync(new URL('./joint-trials/priority-18.json',import.meta.url),'utf8'));
assert.equal(long.length,2);
const proof=openSearch(':memory:',{heuristic:'support'});
for(const {stage,path,shortest,route} of long){
 const result=shortestRouteMetrics(stage,shortest,50000);
 assert.equal(result.depth,18);
 assert.equal(result.minimumSlides,route.minimumSlides);
 const {key,bytes}=encodeOrdinaryAsset(stage,path);
 const b=Buffer.from(bytes);
 proof.enqueue(key,{},Array.from({length:b.length/2},(_,i)=>b.readUInt16LE(2*i)));
}
for(let i=0;i<24;i++)if(!proof.slice(128,{schedule:'priority',memoryNodes:10000}))break;
assert.deepEqual([...proof.exportSolved()].map(a=>a.shortest),[18,18]);
proof.close();

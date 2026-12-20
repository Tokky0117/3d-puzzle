// Persistent exact A* over ordinary canonical states. Separate sidecar DB;
// the running v2 catalogue is never opened for writing here.
import {frontierCodec} from './ordinary-frontier-codec.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {generateLayout} from './ordinary-assets.mjs';
import {OrdinaryCache,ordinaryBinaryKey,decodeOrdinaryAsset} from './ordinary-cache.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {parseKey,successors,supportBound,lowerBound,officialWitness,stageFromKey,actionCode} from './ordinary-search-kernel.mjs';
import {reverseConstruct} from './ordinary-reverse-construction.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame(),blob=k=>Buffer.from(k,'latin1'),str=k=>Buffer.from(k).toString('latin1');
const signatureFiles=['./ordinary-frontier-codec.mjs','./ordinary-compact-solver.mjs','./ordinary-search-kernel.mjs','./ordinary-persistent-search.mjs','./ordinary-reverse-construction.mjs','./ordinary-assets.mjs','./ordinary-cache.mjs','./ordinary-class-codec.mjs','../layered-test/natural-game.mjs','../layered-test/natural-physics.mjs','../layered-test/natural-move-resolution.mjs'];
function signature(files){const hash=createHash('sha256');for(const f of files)hash.update(readFileSync(new URL(f,import.meta.url)));return hash.digest('hex');}
// Size selection changes scheduling only. Recognize the previous persisted
// signature (LF or CRLF) while the other proof and codec sources still match.
const previousSources=new Set([
 '483a4d24ffa754f7c1cf70693d0f77f63b001212c34eb15010c147685a44f6df',
 '3ff7e74ceec47a86c4c2a505fceb630ac2682c13af82e5f8c010794ea6c67db6'
]);
function compatibleSource(stored,expected,heuristic){
 if(stored===expected)return true;
 const meta=JSON.parse(stored);
 if(meta.schema!==2||meta.heuristic!==heuristic||!previousSources.has(meta.source))return false;
 const rest=createHash('sha256');
 for(const f of signatureFiles)if(f!=='./ordinary-persistent-search.mjs')
  rest.update(readFileSync(new URL(f,import.meta.url),'utf8').replace(/\r\n/g,'\n'));
 return rest.digest('hex')==='f0b5c67cfadffc800b06f2245075f8eabd65fc9ad1220622cecc68ad4b5c76f7';
}
export function openSearch(path,{catalogue=null,heuristic='pdb',size=null}={}){
 if(size!==null&&(!Number.isSafeInteger(size)||size<4||size>12))throw Error('invalid search size');
 const sizeFilter=size===null?'':` AND jobs.root>=X'${size.toString(16).padStart(2,'0')}' AND jobs.root<X'${(size+1).toString(16).padStart(2,'0')}'`;
 if(!['pdb','zero','support'].includes(heuristic))throw Error('unknown heuristic');
 if(catalogue&&resolve(catalogue)===resolve(path))throw Error('sidecar must differ from catalogue');
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA cache_size=-32768;
 CREATE TABLE IF NOT EXISTS metadata(k TEXT PRIMARY KEY,v TEXT NOT NULL) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,root BLOB UNIQUE NOT NULL,status TEXT NOT NULL,expanded INTEGER NOT NULL DEFAULT 0,rounds INTEGER NOT NULL DEFAULT 0,best BLOB,shortest INTEGER,origin TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS job_queue ON jobs(status,rounds,id);
 CREATE TABLE IF NOT EXISTS nodes(job INTEGER NOT NULL,k BLOB NOT NULL,g INTEGER NOT NULL,f INTEGER NOT NULL,parent BLOB,action INTEGER,closed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(job,k)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS frontier ON nodes(job,f,g DESC,k) WHERE closed=0;
 CREATE TABLE IF NOT EXISTS exact(k BLOB PRIMARY KEY,d INTEGER NOT NULL,action INTEGER NOT NULL) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS origins(run TEXT NOT NULL,idx INTEGER NOT NULL,PRIMARY KEY(run,idx)) WITHOUT ROWID;`);
 const meta=JSON.stringify({schema:2,source:signature(signatureFiles),heuristic});
 db.prepare('INSERT OR IGNORE INTO metadata VALUES(?,?)').run('signature',meta);
 if(!compatibleSource(db.prepare('SELECT v FROM metadata WHERE k=?').get('signature').v,meta,heuristic))throw Error('sidecar version differs');
 const old=catalogue?new DatabaseSync(catalogue,{readOnly:true}):null;
 if(old){
  const expected=JSON.stringify({schema:2,source:signature(['../layered-test/natural-move-resolution.mjs','../layered-test/natural-physics.mjs','../layered-test/natural-game.mjs','./ordinary-cache.mjs','./ordinary-assets.mjs','./ordinary-class-codec.mjs'])});
  if(old.prepare('SELECT v FROM metadata WHERE k=?').get('signature').v!==expected)throw Error('catalogue version differs');
 }
 const h=heuristic==='support'?supportBound:heuristic==='pdb'?lowerBound:()=>0;
 const insertJob=db.prepare("INSERT OR IGNORE INTO jobs(root,status,origin) VALUES(?,'queued',?)");
 const jobByRoot=db.prepare('SELECT id,status FROM jobs WHERE root=?');
 const addNode=db.prepare('INSERT INTO nodes(job,k,g,f,parent,action) VALUES(?,?,?,?,?,?) ON CONFLICT(job,k) DO UPDATE SET g=excluded.g,f=excluded.f,parent=excluded.parent,action=excluded.action,closed=0 WHERE excluded.g<nodes.g');
 const getNode=db.prepare('SELECT g,parent,action,closed FROM nodes WHERE job=? AND k=?');
 // All enabled lower bounds are consistent. A lower g on a closed
 // state signals a broken invariant and must roll back the whole slice.
 db.exec("CREATE TEMP TRIGGER guard_closed BEFORE UPDATE OF g ON nodes WHEN OLD.closed=1 AND NEW.g<OLD.g BEGIN SELECT RAISE(ABORT,'inconsistent heuristic'); END");
 const next=db.prepare('SELECT k,g,f FROM nodes WHERE job=? AND closed=0 ORDER BY f,g DESC,k LIMIT 1');
 const closeNode=db.prepare('UPDATE nodes SET closed=1 WHERE job=? AND k=?');
 // Scheduling never prunes a state. Store priorities separately from
 // proof distances; the index avoids rescanning the queue on every slice.
 db.exec(`CREATE TABLE IF NOT EXISTS priorities(id INTEGER PRIMARY KEY,difficulty INTEGER NOT NULL,score INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS priority_order ON priorities(score DESC,id);
 INSERT OR IGNORE INTO metadata VALUES('priority_turn','0');`);
 const freshJob=db.prepare(`SELECT * FROM jobs WHERE status='queued' AND rounds=0${sizeFilter} ORDER BY id LIMIT 1`);
 const priorityJob=db.prepare(`SELECT jobs.* FROM priorities CROSS JOIN jobs ON jobs.id=priorities.id WHERE jobs.status='queued'${sizeFilter} ORDER BY priorities.score DESC,priorities.id LIMIT 1`);
 const turn=db.prepare("SELECT CAST(v AS INTEGER) AS n FROM metadata WHERE k='priority_turn'");
 const tick=db.prepare("UPDATE metadata SET v=(CAST(v AS INTEGER)+1)%4 WHERE k='priority_turn'");
 const rank=db.prepare('INSERT OR REPLACE INTO priorities(id,difficulty,score) VALUES(?,?,?)');
 const difficultyOf=db.prepare('SELECT difficulty FROM priorities WHERE id=?');
 // Count occupied cells on a cheapest four-neighbour route. This
 // ignores gravity and piece motion. It is a scheduling hint only.
 function difficulty(k){
  const {n,b,h,blocks}=parseKey(k),area=n*n;
  const occupied=new Uint8Array(area),cost=new Int16Array(area).fill(32767);
  for(const piece of blocks)for(const cell of piece)occupied[cell]=1;
  const q=[b];cost[b]=0;
  for(let i=0;i<q.length;i++){
   const p=q[i];
   for(const t of [p-n,p+n,p%n?p-1:-1,p%n<n-1?p+1:-1]){
    if(t<0||t>=area)continue;
    const v=cost[p]+occupied[t];
    if(v<cost[t]){cost[t]=v;q.push(t);}
   }
  }
  return Math.ceil(successors(k).length/12)+4*cost[h];
 }
 function updatePriority(id,difficulty,lower,upper,rounds){
  // Favor narrow trees and proven depth. Give a bonus to small proof
  // gaps, never to the length of an unproved solution.
  const bonus=upper===null?0:Math.max(0,6-(upper-lower));
  rank.run(id,difficulty,2*Math.min(lower,16)-difficulty+bonus-3*rounds);
 }
 const selectJob=db.prepare(`SELECT * FROM jobs WHERE status='queued'${sizeFilter} ORDER BY rounds,id LIMIT 1`);
 const oldGroup=old?.prepare('SELECT id FROM classes WHERE header=?'),oldRecord=old?.prepare('SELECT d,action FROM distances WHERE g=? AND k=?');
 const oldAsset=old?.prepare('SELECT shortest FROM assets WHERE g=? AND k=?');
 function existing(k){
  if(!old)return false;
  const codec=ordinaryClassCodec(k),g=oldGroup.get(blob(codec.header))?.id;
  return g!==undefined&&!!oldAsset.get(g,blob(codec.encode(k)));
 }
 const exactGet=db.prepare('SELECT d,action FROM exact WHERE k=?'),exactPut=db.prepare('INSERT OR IGNORE INTO exact VALUES(?,?,?)');
 function knownSuffix(k,codec,g){
  const cache=new OrdinaryCache();cache.records={get:raw=>exactGet.get(blob(raw))??(g!==undefined?oldRecord.get(g,blob(codec.encode(raw))):undefined)};
  const r=cache.records.get(k);if(!r||r.action===65535)return null;
  let s;
  try{s=game.initial(stageFromKey(k));}catch{return null;}
  const path=cache.suffix(s),codes=[];
  for(const a of path){codes.push(actionCode(s,a));s=game.apply(s,a).state;}
  if(codes.length!==r.d)throw Error('bad catalogue suffix');
  return codes;
 }
 function enqueue(k,origin={},witness=null){
  const s=game.initial(stageFromKey(k));if(ordinaryBinaryKey(s)!==k||s.layers[0].blocks.some(b=>b.cells.some(p=>p[0]===s.layers[0].holes[0][0]&&p[1]===s.layers[0].holes[0][1])))throw Error('invalid root');
  if(existing(k))return false;
  const r=insertJob.run(blob(k),JSON.stringify(origin));if(!r.changes)return false;
  addNode.run(r.lastInsertRowid,frontierCodec(ordinaryClassCodec(k)).encode(k),0,h(k),null,null);
  updatePriority(r.lastInsertRowid,difficulty(k),h(k),witness?.length??null,0);
  if(witness){officialWitness(k,witness);db.prepare('UPDATE jobs SET best=? WHERE id=?').run(pack(witness),r.lastInsertRowid);}
  return true;
 }
 function atomic(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
 function recover({limit=100,scanLimit=1000,size=null}={}){
  if(!old)throw Error('catalogue required');
  let scanned=0,added=0,layouts=0;
  // Reproduce candidates from the exact historical settings, including
  // depth-limited failures omitted by the old pending queue.
  const seen=db.prepare('SELECT 1 FROM origins WHERE run=? AND idx=?'),mark=db.prepare('INSERT INTO origins VALUES(?,?)');
  for(const row of old.prepare('SELECT run,idx FROM layouts ORDER BY run,idx').iterate()){
   if(seen.get(row.run,row.idx))continue;
   const {settings}=JSON.parse(row.run);if(size!==null&&settings.n!==size)continue;
   if(layouts>=limit||scanned>=scanLimit)break;
   atomic(()=>{
    let candidate=0;
    generateLayout(row.idx,{...settings,qualityCap:0},s=>{
     candidate++;scanned++;if(enqueue(ordinaryBinaryKey(s),{run:row.run,index:row.idx,candidate}))added++;
     return {status:'limit',path:[],visited:0};
    });
    mark.run(row.run,row.idx);layouts++;
   });
  }
  return {layouts,scanned,added};
 }
 function addLayouts(settings,from,count){
  let added=0,attempted=0;
  for(let i=from;i<from+count;i++)atomic(()=>{
   generateLayout(i,{...settings,qualityCap:0},s=>{attempted++;if(enqueue(ordinaryBinaryKey(s),{settings,index:i,candidate:attempted}))added++;return {status:'limit',path:[],visited:0};});
  });
  return {added,attempted};
 }
 function pathTo(id,k){
  const a=[];let node=getNode.get(id,k);
  while(node.parent!==null){a.push(node.action);node=getNode.get(id,node.parent);if(!node)throw Error('missing parent');}
  return a.reverse();
 }
 function pack(a){const b=Buffer.alloc(a.length*2);a.forEach((v,i)=>b.writeUInt16LE(v,i*2));return b;}
 function unpack(b){b=Buffer.from(b);return Array.from({length:b.length/2},(_,i)=>b.readUInt16LE(i*2));}
 // Retain one committed search only. Never publish speculative heap
 // changes until COMMIT succeeds, and invalidate on external writes.
 let resident=null;
 const version=db.prepare('PRAGMA data_version');
 const overLimit=db.prepare('SELECT 1 FROM nodes WHERE job=? LIMIT 1 OFFSET ?');
 function slice(budget,{memoryNodes=0,trace=null,continueJob=false,schedule='round'}={}){
  if(!['round','priority'].includes(schedule))throw Error('bad schedule');
  if(!Number.isSafeInteger(memoryNodes)||memoryNodes<0)throw Error('bad memory threshold');
  if(!Number.isSafeInteger(budget)||budget<1)throw Error('bad expansion budget');
  let previous=resident;
  resident=null;
  let pending=null;
  const result=atomic(()=>{
   const epoch=memoryNodes?version.get().data_version:null;
   let cached=previous&&previous.epoch===epoch&&memoryNodes?previous:null;
   const priority=schedule==='priority';
   const fair=priority&&turn.get().n===3;
   const j=(priority&&!fair&&freshJob.get())||(!fair&&continueJob&&cached&&db.prepare("SELECT * FROM jobs WHERE id=? AND status='queued'").get(cached.id))
    ||(priority&&!fair&&priorityJob.get())||selectJob.get();
   if(!j)return null;
   if(priority){
    tick.run();
    // Probe every untried candidate before committing a full slice.
    if(j.rounds===0)budget=Math.min(budget,128);
   }
   previous=null;
   const reused=!!cached&&cached.id===j.id&&cached.rounds===j.rounds&&cached.nodes.size<memoryNodes;
   if(!reused)cached=null;
   const codec=ordinaryClassCodec(str(j.root)),g=oldGroup?.get(blob(codec.header))?.id;
   const disk=frontierCodec(codec);
   let expanded=0,status='queued',best=j.best===null?null:unpack(j.best);
   function witness(a){if(best===null||a.length<best.length)best=a;}
   // The transaction owns a consistent snapshot. Save only changed rows.
   // A soft threshold can be exceeded by one expansion. Continue on disk
   // within the same transaction, including all previously closed states.
   let ramExpanded=0;
   if(reused||memoryNodes&&!overLimit.get(j.id,memoryNodes-1)){
    function* restore(){
     for(const a of db.prepare('SELECT k,g,f,parent,action,closed FROM nodes WHERE job=?').iterate(j.id))
      yield {k:disk.decode(a.k),g:a.g,f:a.f,parent:a.parent===null?null:disk.decode(a.parent),action:a.action,closed:a.closed};
    }
    function checkpoint(nodes,dirty,path,heap){
     if(nodes.size<memoryNodes)pending={nodes,heap,id:j.id,rounds:j.rounds+1,epoch};
     best=path;
     for(const key of dirty){
      const a=nodes.get(key),k=disk.encode(key);
      addNode.run(j.id,k,a.g,a.f,a.parent===null?null:disk.encode(a.parent),a.action);
      if(a.closed)closeNode.run(j.id,k);
     }
    }
    const useCache=old||db.prepare('SELECT 1 FROM exact LIMIT 1').get();
    const r=solveCompact(str(j.root),{budget,heuristic:heuristic==='zero'?false:heuristic,capacity:memoryNodes,
     resident:reused?cached:null,restore:restore(),initialBest:best,checkpoint,trace,lookup:useCache?k=>knownSuffix(k,codec,g):null});
    expanded=ramExpanded=r.expanded;
    if(r.status!=='incomplete'){status=r.status;best=r.codes??null;}
   }
   while(status==='queued'&&expanded<budget){
    const r=next.get(j.id);
    if(!r){status=best?'solved':'unsolvable';break;}
    if(best&&r.f>=best.length){status='solved';break;}
    const raw=disk.decode(r.k),suffix=knownSuffix(raw,codec,g);
    trace?.(raw);
    if(suffix){witness([...pathTo(j.id,r.k),...suffix]);closeNode.run(j.id,r.k);expanded++;continue;}
    for(const t of successors(raw)){
     if(t.clear){witness([...pathTo(j.id,r.k),t.action]);continue;}
     const g=r.g+1;
     const f=g+h(t.k);if(best&&f>=best.length)continue;
     // The conditional UPSERT also rejects equal or worse duplicates.
     addNode.run(j.id,disk.encode(t.k),g,f,r.k,t.action);
    }
    closeNode.run(j.id,r.k);expanded++;
   }
   // Final proof may be available exactly at a slice boundary.
   if(status==='queued'){const r=next.get(j.id);if(!r)status=best?'solved':'unsolvable';else if(best&&r.f>=best.length)status='solved';}
   if(status==='solved'){
    const v=officialWitness(str(j.root),best);if(v.shortest!==best.length)throw Error('proof mismatch');
    let s=game.initial(v.stage);
    for(let i=0;i<v.path.length;i++){
     const k=blob(ordinaryBinaryKey(s)),d=v.path.length-i,old=exactGet.get(k);
     if(old&&old.d!==d)throw Error('contradictory exact suffix');
     exactPut.run(k,d,actionCode(s,v.path[i]));s=game.apply(s,v.path[i]).state;
    }
   }
   db.prepare('UPDATE jobs SET status=?,expanded=expanded+?,rounds=rounds+1,best=?,shortest=? WHERE id=?').run(status,expanded,best?pack(best):null,status==='solved'?best.length:null,j.id);
   if(status==='queued'){
    const lower=next.get(j.id).f;
    updatePriority(j.id,difficultyOf.get(j.id).difficulty,lower,best?.length??null,j.rounds+1);
   }else db.prepare('DELETE FROM priorities WHERE id=?').run(j.id);
   // Retain best witness and proof status; reclaim search space only on proof.
   if(status!=='queued')db.prepare('DELETE FROM nodes WHERE job=?').run(j.id);
   return {id:j.id,reused,ramExpanded,status:status==='queued'?(best?'witness-unproved':'incomplete'):status,expanded,totalExpanded:j.expanded+expanded,best:best?.length??null};
  });
  if(result&&['incomplete','witness-unproved'].includes(result.status))resident=pending;
  return result;
 }
 function status(){return {jobs:db.prepare('SELECT status,count(*) AS count,sum(expanded) AS expanded FROM jobs GROUP BY status').all(),witnessUnproved:db.prepare("SELECT count(*) AS n FROM jobs WHERE status='queued' AND best IS NOT NULL").get().n,nodes:db.prepare('SELECT count(*) AS n FROM nodes').get().n,frontier:db.prepare('SELECT count(*) AS n FROM nodes WHERE closed=0').get().n};}
 function* exportSolved(){for(const r of db.prepare("SELECT root,best,shortest,origin FROM jobs WHERE status='solved' ORDER BY id").iterate()){const a=decodeOrdinaryAsset(str(r.root),r.best);if(a.shortest!==r.shortest)throw Error('bad proof');yield {...a,origin:JSON.parse(r.origin)};}}
 function guide({size,limit=10,steps=2,seed=34123,variants=1}={}){
  if(!Number.isSafeInteger(size)||size<4||size>12)throw Error('invalid size');
  const sizeHex=size.toString(16).toUpperCase().padStart(2,'0');
  const seeds=new Map();
  if(old){
   const rows=old.prepare("SELECT a.k,a.path,a.shortest,c.example FROM assets a JOIN classes c ON a.g=c.id WHERE hex(substr(c.header,5,1))=? ORDER BY a.shortest DESC,a.g,a.k LIMIT ?").all(sizeHex,limit);
   for(const a of rows){const k=ordinaryClassCodec(str(a.example)).decode(str(a.k));seeds.set(k,{root:k,path:unpack(a.path),shortest:a.shortest});}
  }
  for(const a of db.prepare("SELECT root,best,shortest FROM jobs WHERE status='solved' AND hex(substr(root,1,1))=? ORDER BY shortest DESC,id LIMIT ?").all(sizeHex,limit)){
   const k=str(a.root);seeds.set(k,{root:k,path:unpack(a.best),shortest:a.shortest});
  }
  const rows=[...seeds.values()].sort((a,b)=>b.shortest-a.shortest||(a.root<b.root?-1:1)).slice(0,limit);
  let added=0,moves=0,slides=0;
  for(let i=0;i<rows.length;i++){
   const a=rows[i];
   let v=null,score=-1;
   for(let attempt=0;attempt<variants;attempt++){
    const trialSeed=(seed+i+Math.imul(attempt,0x9e3779b9))>>>0;
    const trial=reverseConstruct(a.root,a.path,{seed:trialSeed,steps});
    if(!trial.addedSteps||jobByRoot.get(blob(trial.root))||existing(trial.root))continue;
    const bound=supportBound(trial.root);
    if(bound>score){v={...trial,trialSeed};score=bound;}
   }
   if(!v)continue;
   moves+=v.addedSteps;slides+=v.slides;
   if(v.addedSteps&&atomic(()=>enqueue(v.root,{strategy:'reverse',seed,index:i,trialSeed:v.trialSeed,lowerBound:score,parentShortest:a.shortest,knownWitness:v.witness.length},v.witness)))added++;
  }
  return {seeds:rows.length,added,moves,slides,steps};
 }
 return {db,enqueue:(k,o,w)=>atomic(()=>enqueue(k,o,w)),recover,addLayouts,guide,slice,status,exportSolved,close(){old?.close();db.close();}};
}

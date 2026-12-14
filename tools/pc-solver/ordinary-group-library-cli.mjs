// Node >=22.13: grouped binary ordinary catalogue; v2 database.
// Run one writer per database. Each layout is committed as one transaction.
import {DatabaseSync} from 'node:sqlite';
import {Worker} from 'node:worker_threads';
import {freemem} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {assetSettings,generateLayout} from './ordinary-assets.mjs';
import {OrdinaryCache,solveCachedOrdinary,ordinaryBinaryKey,encodeOrdinaryAsset,decodeOrdinaryAsset} from './ordinary-cache.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
const args=process.argv.slice(2),opts={qualityCap:0};let dbPath='ordinary-group-assets.sqlite',from=0,count=100,learnBounds=0,exportLimit=null,memoGroups=4,memoLimit=20000,memoPreload=1,importFiles=[],importCap=100000,retryCap=null,retryLimit=100,workers=1,workerHeapMB=384,minFreeMB=0,measure=0,schedule='wave';
if(args.includes('--help')){console.log('node ordinary-group-library-cli.mjs --db FILE --from 0 --count 100 [--learnBounds 0|1] [--exportLimit N] [--memoGroups 4 --memoLimit 20000 --memoPreload 0|1] [--importFile FILE (repeatable) --importCap 100000] [--retryCap N --retryLimit 100] [--workers 1..8 --workerHeapMB 384 --minFreeMB 0 --measure 0|1 --schedule wave|rolling] [ordinary asset options]');process.exit(0);}
const allowed=new Set(Object.keys(assetSettings()));
for(let i=0;i<args.length;i+=2){
 const a=args[i],v=args[i+1],name=a.replace(/^--/,'');if(!a.startsWith('--')||v===undefined||v.startsWith('--'))throw Error('expected --option value');
 if(name==='db')dbPath=v;else if(name==='from')from=Number(v);else if(name==='count')count=Number(v);else if(name==='learnBounds')learnBounds=Number(v);else if(name==='exportLimit')exportLimit=Number(v);else if(name==='memoGroups')memoGroups=Number(v);else if(name==='memoLimit')memoLimit=Number(v);else if(name==='memoPreload')memoPreload=Number(v);else if(name==='importFile')importFiles.push(v);else if(name==='importCap')importCap=Number(v);else if(name==='retryCap')retryCap=Number(v);else if(name==='retryLimit')retryLimit=Number(v);else if(name==='workers')workers=Number(v);else if(name==='workerHeapMB')workerHeapMB=Number(v);else if(name==='minFreeMB')minFreeMB=Number(v);else if(name==='measure')measure=Number(v);else if(name==='schedule')schedule=v;else if(allowed.has(name))opts[name]=Number(v);else throw Error('unknown option '+name);
}
if(retryCap!==null&&(!Number.isSafeInteger(retryCap)||retryCap<1||importFiles.length||exportLimit!==null)||!Number.isSafeInteger(retryLimit)||retryLimit<1||retryLimit>100000||!Number.isSafeInteger(importCap)||importCap<1||importFiles.length&&exportLimit!==null||![0,1].includes(memoPreload)||!Number.isSafeInteger(memoGroups)||memoGroups<0||memoGroups>64||!Number.isSafeInteger(memoLimit)||memoLimit<0||memoLimit>1000000||!Number.isSafeInteger(from)||from<0||!Number.isSafeInteger(count)||count<1||from+count>0xffffffff||![0,1].includes(learnBounds)||exportLimit!==null&&(!Number.isSafeInteger(exportLimit)||exportLimit<1))throw Error('bad arguments');
if(!['wave','rolling'].includes(schedule)||![0,1].includes(measure)||!Number.isSafeInteger(workers)||workers<1||workers>8||!Number.isSafeInteger(workerHeapMB)||workerHeapMB<128||workerHeapMB>2048||!Number.isSafeInteger(minFreeMB)||minFreeMB<0||minFreeMB>65536)throw Error('bad worker options');
if(workers>1&&(learnBounds||retryCap!==null||importFiles.length||exportLimit!==null))throw Error('parallel generation only, exact cache only');
const settings=assetSettings(opts);
if(settings.qualityCap!==0)throw Error('library generation separates quality checks; use --qualityCap 0');
const hash=createHash('sha256');for(const name of ['../layered-test/natural-move-resolution.mjs','../layered-test/natural-physics.mjs','../layered-test/natural-game.mjs','./ordinary-cache.mjs','./ordinary-assets.mjs','./ordinary-class-codec.mjs'])hash.update(readFileSync(new URL(name,import.meta.url)));
const signature=JSON.stringify({schema:2,source:hash.digest('hex')});
const db=new DatabaseSync(dbPath);db.exec(`
 PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
 PRAGMA cache_size=-32768;
 CREATE TABLE IF NOT EXISTS metadata(k TEXT PRIMARY KEY,v TEXT NOT NULL) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS classes(id INTEGER PRIMARY KEY,header BLOB UNIQUE NOT NULL,example BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS distances(g INTEGER NOT NULL,k BLOB NOT NULL,d INTEGER NOT NULL,action INTEGER NOT NULL,PRIMARY KEY(g,k)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS assets(g INTEGER NOT NULL,k BLOB NOT NULL,path BLOB NOT NULL,shortest INTEGER NOT NULL,origin TEXT NOT NULL,PRIMARY KEY(g,k)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS layouts(run TEXT NOT NULL,idx INTEGER NOT NULL,summary TEXT NOT NULL,PRIMARY KEY(run,idx)) WITHOUT ROWID;
`);
const meta=db.prepare('SELECT v FROM metadata WHERE k=?'),putMeta=db.prepare('INSERT OR IGNORE INTO metadata VALUES(?,?)');
putMeta.run('signature',signature);if(meta.get('signature').v!==signature)throw Error('library version differs; migrate or use another database');
// Additive queue, compatible with existing v2 libraries. Old capped layouts
// are not retroactively queued; only newly attempted candidates enter it.
db.exec(`CREATE TABLE IF NOT EXISTS pending(g INTEGER NOT NULL,k BLOB NOT NULL,max_moves INTEGER NOT NULL,cap INTEGER NOT NULL,origin TEXT NOT NULL,PRIMARY KEY(g,k,max_moves)) WITHOUT ROWID; CREATE INDEX IF NOT EXISTS pending_cap ON pending(cap);`);
const get=db.prepare('SELECT d,action FROM distances WHERE g=? AND k=?'),put=db.prepare('INSERT INTO distances VALUES(?,?,?,?) ON CONFLICT(g,k) DO UPDATE SET d=excluded.d,action=excluded.action');
const blob=k=>Buffer.from(k,'latin1'),unblob=k=>Buffer.from(k).toString('latin1');
const addClass=db.prepare('INSERT OR IGNORE INTO classes(header,example) VALUES(?,?)'),getClass=db.prepare('SELECT id FROM classes WHERE header=?');
function groupFor(k){const codec=ordinaryClassCodec(k),h=blob(codec.header);let row=getClass.get(h);if(!row){addClass.run(h,blob(k));row=getClass.get(h);}return {codec,g:row.id};}
// Optional full-class snapshot: the compound primary key supports a bounded
// prefix scan. A complete snapshot proves absence without a point query.
// Single writer only; a snapshot is discarded on eviction or process failure.
const scan=db.prepare('SELECT k,d,action FROM distances WHERE g=? ORDER BY k LIMIT ?');
const hot=new Map();let memoHits=0,dbReads=0,dbWrites=0,preloadQueries=0,preloadRows=0,completeMisses=0,preloadOverflow=0;
function groupCache(codec,g){
 if(hot.has(g)){const c=hot.get(g);hot.delete(g);hot.set(g,c);return c;}
 const cache=new OrdinaryCache(),memo=new Map();let complete=false;
 if(memoPreload&&memoGroups&&memoLimit){
  preloadQueries++;dbReads++;
  const rows=scan.all(g,memoLimit+1);preloadRows+=rows.length;
  if(rows.length<=memoLimit){for(const r of rows)memo.set(codec.decode(unblob(r.k)),{d:r.d,action:r.action});complete=true;}
  else preloadOverflow++;
 }
 function remember(k,r){
  if(!memoLimit)return;
  if(memo.has(k))memo.delete(k);
  else if(memo.size>=memoLimit){complete=false;memo.delete(memo.keys().next().value);}
  memo.set(k,r);
 }
 cache.records={
  get:k=>{
   if(memo.has(k)){memoHits++;const r=memo.get(k);remember(k,r);return r;}
   if(complete){memoHits++;completeMisses++;return undefined;}
   dbReads++;const r=get.get(g,blob(codec.encode(k)));remember(k,r);return r;
  },
  set:(k,r)=>{dbWrites++;put.run(g,blob(codec.encode(k)),r.d,r.action);remember(k,r);}
 };
 if(memoGroups){if(hot.size>=memoGroups)hot.delete(hot.keys().next().value);hot.set(g,cache);}
 return cache;
}
const getLayout=db.prepare('SELECT summary FROM layouts WHERE run=? AND idx=?'),putLayout=db.prepare('INSERT INTO layouts VALUES(?,?,?)'),putAsset=db.prepare('INSERT OR IGNORE INTO assets VALUES(?,?,?,?,?)');
// Import historical assets atomically; never trust a claimed shortest length
// or a legal witness alone as a shortest-path proof.
if(importFiles.length){
 const game=createNaturalGame(),seen=new Set(),ids=new Set();let imported=0,duplicates=0,reproved=0;
 const existingAsset=db.prepare('SELECT shortest FROM assets WHERE g=? AND k=?');
 db.exec('BEGIN IMMEDIATE');
 try{
  for(const file of importFiles){
   const bytes=readFileSync(file),source=JSON.parse(bytes.toString('utf8')),sourceHash=createHash('sha256').update(bytes).digest('hex');
   if(source.version!==1||!Array.isArray(source.rows))throw Error('unsupported import source');
   for(const layout of source.rows){
    if(!Array.isArray(layout.assets))throw Error('missing asset list');
    for(const a of layout.assets){
     if(typeof a.id!=='string'||!a.id||ids.has(a.id)||a.proof?.status!=='solved'||!Array.isArray(a.proof.path)||!Number.isSafeInteger(a.shortest)||a.shortest<1||a.shortest!==a.proof.path.length)throw Error('invalid historical asset');
     ids.add(a.id);
     const b=encodeOrdinaryAsset(a.stage,a.proof.path);
     if(seen.has(b.key))throw Error('duplicate source board');seen.add(b.key);
     const restored=decodeOrdinaryAsset(b.key,b.bytes);
     if(restored.shortest!==a.shortest)throw Error('invalid historical witness');
     const hole=a.stage.layers[0].holes[0];
     if(a.stage.layers[0].blocks.some(p=>p.cells.some(q=>q[0]===hole[0]&&q[1]===hole[1])))throw Error('initial hole covered');
     const root=game.initial(a.stage);
     const proof=game.solve(root,importCap,{maxMoves:a.shortest});
     if(proof.status!=='solved'||proof.path.length!==a.shortest)throw Error('historical shortest not confirmed: '+a.id);
     const {codec,g}=groupFor(b.key),k=blob(codec.encode(b.key));
     const cached=solveCachedOrdinary(root,importCap,{maxMoves:a.shortest,cache:groupCache(codec,g),learnBounds:false});
     if(cached.status!=='solved'||cached.path.length!==a.shortest)throw Error('cache proof mismatch: '+a.id);
     reproved++;
     const old=existingAsset.get(g,k);
     if(old&&old.shortest!==a.shortest)throw Error('existing shortest mismatch: '+a.id);
     const origin={id:a.id,seed:source.settings?.seed,index:layout.index,qualityStatus:a.quality?.status,sourceSha256:sourceHash};
     const changes=Number(putAsset.run(g,k,b.bytes,a.shortest,JSON.stringify(origin)).changes);
     imported+=changes;duplicates+=1-changes;
    }
   }
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');db.close();throw e;}
 console.log(JSON.stringify({importSummary:{imported,duplicates,reproved,totalAssets:db.prepare('SELECT count(*) AS n FROM assets').get().n,totalDistances:db.prepare('SELECT count(*) AS n FROM distances').get().n}}));
 db.close();process.exit(0);
}
const putPending=db.prepare('INSERT INTO pending VALUES(?,?,?,?,?) ON CONFLICT(g,k,max_moves) DO UPDATE SET cap=max(cap,excluded.cap)');
const delPending=db.prepare('DELETE FROM pending WHERE g=? AND k=? AND max_moves=?');
const pendingCount=()=>db.prepare('SELECT count(*) AS n FROM pending').get().n;
const getAsset=db.prepare('SELECT shortest FROM assets WHERE g=? AND k=?');
function stageFromKey(k){
 const n=k.charCodeAt(0),point=i=>[i%n,Math.floor(i/n)],blocks=[];
 let p=4;for(let i=0;i<k.charCodeAt(3);i++){const size=k.charCodeAt(p++),cells=[];for(let j=0;j<size;j++)cells.push(point(k.charCodeAt(p++)));blocks.push({fixed:false,cells});}
 if(p!==k.length)throw Error('bad pending key');
 return {n,layers:[{holes:[point(k.charCodeAt(1))],blocks,caves:[]}],ball:{z:0,p:point(k.charCodeAt(2))},waters:[],stones:[],winds:[]};
}
if(retryCap!==null){
 const game=createNaturalGame(),jobs=db.prepare('SELECT p.*,c.example FROM pending p JOIN classes c ON p.g=c.id WHERE p.cap<? ORDER BY p.cap,p.g,p.k,p.max_moves LIMIT ?').all(retryCap,retryLimit);
 let solved=0,limited=0,noSolutionWithinDepth=0,newAssets=0,expanded=0;
 for(const j of jobs){
  db.exec('BEGIN IMMEDIATE');
  try{
   const codec=ordinaryClassCodec(unblob(j.example)),raw=codec.decode(unblob(j.k)),stage=stageFromKey(raw),root=game.initial(stage);
   if(ordinaryBinaryKey(root)!==raw)throw Error('pending root mismatch');
   const p=solveCachedOrdinary(root,retryCap,{maxMoves:j.max_moves,cache:groupCache(codec,j.g),learnBounds:!!learnBounds});
   expanded+=p.expanded;
   if(p.status==='limit'){limited++;putPending.run(j.g,j.k,j.max_moves,retryCap,j.origin);}
   else{
    delPending.run(j.g,j.k,j.max_moves);
    if(p.status==='solved'){
     solved++;const b=encodeOrdinaryAsset(stage,p.path),old=getAsset.get(j.g,j.k);
     if(b.key!==raw||old&&old.shortest!==p.path.length)throw Error('retry proof mismatch');
     newAssets+=Number(putAsset.run(j.g,j.k,b.bytes,p.path.length,j.origin).changes);
    }else if(p.status==='no-solution-within-depth')noSolutionWithinDepth++;
    else throw Error('unexpected retry status');
   }
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 console.log(JSON.stringify({retrySummary:{attempted:jobs.length,solved,limited,noSolutionWithinDepth,newAssets,expanded,pending:pendingCount(),dbReads,dbWrites}}));
 db.close();process.exit(0);
}
const run=JSON.stringify({settings,learnBounds});let generated=0,reused=0,newAssets=0,expanded=0,exactHits=0,boundPrunes=0;
if(exportLimit!==null){
 for(const r of db.prepare('SELECT a.k,a.path,a.shortest,a.origin,c.example FROM assets a JOIN classes c ON a.g=c.id ORDER BY a.shortest DESC,a.g,a.k LIMIT ?').iterate(exportLimit)){
  const a=decodeOrdinaryAsset(ordinaryClassCodec(unblob(r.example)).decode(unblob(r.k)),r.path);
  if(a.shortest!==r.shortest)throw Error('stored length mismatch');
  console.log(JSON.stringify({...a,origin:JSON.parse(r.origin)}));
 }
 db.close();process.exit(0);
}
const measuredStart=performance.now(),measuredCpu=process.cpuUsage();
let parallelMetrics=null;
if(workers>1){
 const pool=[],started=performance.now(),cpuStart=process.cpuUsage(),io={reads:0,preloaded:0,hits:0};
 let peakRss=process.memoryUsage().rss,peakWorkerHeap=0,minimumFree=freemem(),waves=0,peakActive=0,active=0;
 const sample=()=>{peakRss=Math.max(peakRss,process.memoryUsage().rss);minimumFree=Math.min(minimumFree,freemem());};
 const timer=setInterval(sample,100);timer.unref();
 function task(w,index){
  if(w.failed||w.threadId===-1)return Promise.reject(w.failed||Error('worker unavailable'));
  return new Promise((ok,fail)=>{
   const cleanup=()=>{w.off('message',done);w.off('error',error);w.off('exit',exit);};
   const done=r=>{cleanup();if(r.index!==index)fail(Error('worker index mismatch'));else ok(r);};
   const error=e=>{cleanup();fail(e);},exit=code=>error(Error('worker exited '+code));
   w.once('message',done);w.once('error',error);w.once('exit',exit);
   w.postMessage({index,settings});
  });
 }
 function commit(r){
  db.exec('BEGIN IMMEDIATE');
  try{
   if(getLayout.get(run,r.index)){reused++;db.exec('COMMIT');return;}
   for(let j=0;j<r.roots.length;j++){
    const p=r.roots[j],{codec,g}=groupFor(p.raw),k=blob(codec.encode(p.raw));
    const origin=JSON.stringify({id:'ordinary-'+settings.n+'-'+settings.seed+'-'+r.index+'-'+(j+1),seed:settings.seed,index:r.index});
    if(p.status==='limit')putPending.run(g,k,p.maxMoves,p.cap,origin);
    else delPending.run(g,k,p.maxMoves);
   }
   // Exact paths may differ across snapshots; existing equal-distance policy
   // remains authoritative. All suffix records are merged atomically.
   for(const [raw,record] of r.delta){
    const {codec,g}=groupFor(raw);
    groupCache(codec,g).exact(raw,record.d,record.action);
   }
   let added=0;
   for(const a of r.assets){
    const restored=decodeOrdinaryAsset(a.key,a.bytes);
    if(restored.shortest!==a.shortest)throw Error('worker asset mismatch');
    const {codec,g}=groupFor(a.key),k=blob(codec.encode(a.key)),old=getAsset.get(g,k);
    if(old&&old.shortest!==a.shortest)throw Error('parallel shortest mismatch');
    added+=Number(putAsset.run(g,k,a.bytes,a.shortest,JSON.stringify({id:a.id,seed:settings.seed,index:r.index})).changes);
   }
   const summary={status:r.status,counts:r.counts,attempted:r.attempted,added,...r.stats};
   putLayout.run(run,r.index,JSON.stringify(summary));db.exec('COMMIT');
   generated++;newAssets+=added;expanded+=r.stats.expanded;exactHits+=r.stats.exactHits;boundPrunes+=r.stats.boundPrunes;
   for(const k of Object.keys(io))io[k]+=r.io[k];
   peakWorkerHeap=Math.max(peakWorkerHeap,r.heapUsed);
   console.log(JSON.stringify({index:r.index,...summary}));
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 try{
  for(let i=0;i<Math.min(workers,count);i++){
   const w=new Worker(new URL('./ordinary-parallel-worker.mjs',import.meta.url),{workerData:{dbPath:resolve(dbPath),memoGroups,memoLimit,memoPreload},resourceLimits:{maxOldGenerationSizeMb:workerHeapMB}});
   // Keep an error listener even between tasks; active task also rejects.
   w.on('error',e=>{w.failed=e;});w.on('exit',code=>{w.failed??=Error('worker exited '+code);});pool.push(w);
  }
  let i=from;
  function nextIndex(){
   while(i<from+count){const index=i++;if(getLayout.get(run,index)){reused++;continue;}return index;}
   return null;
  }
  function admit(){
   sample();if(minFreeMB&&freemem()<minFreeMB*1048576)throw Error('low system memory; reduce workers and resume');
  }
  async function execute(w,index){
   active++;peakActive=Math.max(peakActive,active);
   try{return await task(w,index);}finally{active--;}
  }
  if(schedule==='wave'){
   while(i<from+count){
    const jobs=[];
    while(jobs.length<pool.length){const index=nextIndex();if(index===null)break;jobs.push(index);}
    if(!jobs.length)continue;
    admit();
    const results=await Promise.all(jobs.map((index,j)=>execute(pool[j],index)));
    sample();for(const r of results)commit(r);waves++;
   }
  }else{
   // Each worker takes the next index immediately after its own commit.
   // No wave barrier, no unbounded result buffer; only one JS writer.
   // Completion order may vary; progress is tracked by exact layout index.
   let failure=null;
   async function lane(w){
    try{
     while(!failure){
      const index=nextIndex();if(index===null)break;
      admit();const r=await execute(w,index);
      if(failure)break;
      sample();commit(r);
     }
    }catch(e){failure??=e;}
   }
   await Promise.all(pool.map(lane));
   if(failure)throw failure;
  }
 }finally{clearInterval(timer);await Promise.all(pool.map(w=>w.terminate()));}
 const cpu=process.cpuUsage(cpuStart),elapsedMs=performance.now()-started;
 parallelMetrics={workers,schedule,waves,peakActive,elapsedMs:Math.round(elapsedMs),cpuMs:Math.round((cpu.user+cpu.system)/1000),peakRssBytes:peakRss,peakWorkerHeapSampleBytes:peakWorkerHeap,minSystemFreeBytes:minimumFree,workerReads:io.reads,workerPreloaded:io.preloaded,workerHits:io.hits};
}else for(let i=from;i<from+count;i++){
 db.exec('BEGIN IMMEDIATE');
 try{
  const existing=getLayout.get(run,i);
  if(existing){reused++;db.exec('COMMIT');continue;}
  const stats={expanded:0,exactHits:0,boundPrunes:0};
  let candidate=0;
  const row=generateLayout(i,settings,(s,cap,o)=>{
   candidate++;const raw=ordinaryBinaryKey(s),{codec,g}=groupFor(raw),k=blob(codec.encode(raw));
   const p=solveCachedOrdinary(s,cap,{...o,cache:groupCache(codec,g),learnBounds:!!learnBounds});
   const origin=JSON.stringify({id:'ordinary-'+settings.n+'-'+settings.seed+'-'+i+'-'+candidate,seed:settings.seed,index:i});
   if(p.status==='limit')putPending.run(g,k,o.maxMoves,cap,origin);
   else delPending.run(g,k,o.maxMoves);
   for(const k of Object.keys(stats))stats[k]+=p[k];return p;
  });
  let added=0;
  for(const a of row.assets){const b=encodeOrdinaryAsset(a.stage,a.proof.path);const {codec,g}=groupFor(b.key);added+=Number(putAsset.run(g,blob(codec.encode(b.key)),b.bytes,a.shortest,JSON.stringify({id:a.id,seed:settings.seed,index:i})).changes);}
  const summary={status:row.status,counts:row.counts,attempted:row.attempted??0,added,...stats};
  putLayout.run(run,i,JSON.stringify(summary));db.exec('COMMIT');generated++;newAssets+=added;expanded+=stats.expanded;exactHits+=stats.exactHits;boundPrunes+=stats.boundPrunes;console.log(JSON.stringify({index:i,...summary}));
 }catch(e){db.exec('ROLLBACK');throw e;}
}
const measuredDelta=process.cpuUsage(measuredCpu),performanceMetrics=measure?{workers,elapsedMs:Math.round(performance.now()-measuredStart),cpuMs:Math.round((measuredDelta.user+measuredDelta.system)/1000),maxRssKiB:process.resourceUsage().maxRSS}:null;
const totalAssets=db.prepare('SELECT count(*) AS n FROM assets').get().n,totalDistances=db.prepare('SELECT count(*) AS n FROM distances').get().n,totalClasses=db.prepare('SELECT count(*) AS n FROM classes').get().n;
console.log(JSON.stringify({summary:{generated,reused,newAssets,totalAssets,totalDistances,totalClasses,expanded,exactHits,boundPrunes,memoHits,dbReads,dbWrites,preloadQueries,preloadRows,completeMisses,preloadOverflow,pending:pendingCount(),...(parallelMetrics?{parallel:parallelMetrics}:{}),...(performanceMetrics?{performance:performanceMetrics}:{})}}));db.close();

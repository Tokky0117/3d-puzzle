// Read-only worker. One snapshot per layout; publish exact proofs only.
import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {generateLayout} from './ordinary-assets.mjs';
import {OrdinaryCache,solveCachedOrdinary,ordinaryBinaryKey,encodeOrdinaryAsset} from './ordinary-cache.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
const db=new DatabaseSync(workerData.dbPath,{readOnly:true});
db.exec('PRAGMA busy_timeout=5000; PRAGMA cache_size=-8192;');
const blob=k=>Buffer.from(k,'latin1'),unblob=k=>Buffer.from(k).toString('latin1');
const find=db.prepare('SELECT id FROM classes WHERE header=?'),scan=db.prepare('SELECT k,d,action FROM distances WHERE g=? ORDER BY k LIMIT ?'),get=db.prepare('SELECT d,action FROM distances WHERE g=? AND k=?');
parentPort.on('message',({index,settings})=>{
 const delta=new Map(),hot=new Map(),roots=[],stats={expanded:0,exactHits:0,boundPrunes:0},io={reads:0,preloaded:0,hits:0};
 function cacheFor(raw){
  const codec=ordinaryClassCodec(raw),header=codec.header;
  if(hot.has(header)){const c=hot.get(header);hot.delete(header);hot.set(header,c);return c;}
  io.reads++;const g=find.get(blob(header))?.id;
  const memo=new Map(),limit=workerData.memoLimit;let complete=g===undefined;
  if(g!==undefined&&workerData.memoPreload&&limit){
   io.reads++;const rows=scan.all(g,limit+1);io.preloaded+=rows.length;
   if(rows.length<=limit){complete=true;for(const r of rows)memo.set(codec.decode(unblob(r.k)),{d:r.d,action:r.action});}
  }
  const cache=new OrdinaryCache();
  cache.records={
   get:k=>{
    if(delta.has(k)){io.hits++;return delta.get(k);}
    if(memo.has(k)){io.hits++;return memo.get(k);}
    if(complete){io.hits++;return undefined;}
    io.reads++;const r=get.get(g,blob(codec.encode(k)));
    if(limit){if(memo.size>=limit)memo.delete(memo.keys().next().value);memo.set(k,r);}
    return r;
   },
   set:(k,r)=>{if(r.action===65535)throw Error('parallel exact-only');delta.set(k,r);}
  };
  if(workerData.memoGroups){if(hot.size>=workerData.memoGroups)hot.delete(hot.keys().next().value);hot.set(header,cache);}
  return cache;
 }
 db.exec('BEGIN');
 try{
  const row=generateLayout(index,settings,(s,cap,o)=>{
   const raw=ordinaryBinaryKey(s),p=solveCachedOrdinary(s,cap,{...o,cache:cacheFor(raw),learnBounds:false});
   roots.push({raw,status:p.status,maxMoves:o.maxMoves,cap});
   for(const k of Object.keys(stats))stats[k]+=p[k];
   return p;
  });
  const assets=row.assets.map(a=>({...encodeOrdinaryAsset(a.stage,a.proof.path),shortest:a.shortest,id:a.id}));
  db.exec('COMMIT');
  parentPort.postMessage({index,roots,assets,delta:[...delta],stats,io,status:row.status,counts:row.counts,attempted:row.attempted??0,heapUsed:process.memoryUsage().heapUsed});
 }catch(e){db.exec('ROLLBACK');throw e;}
});

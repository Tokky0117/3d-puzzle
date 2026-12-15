// Experimental PC entry point. Never writes to the v2 catalogue.
import {addRoute,denseControl} from './ordinary-route-builder.mjs';
import {openSearch} from './ordinary-persistent-search.mjs';
import {mergeProven} from './ordinary-search-merge.mjs';
import {mkdirSync,statfsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
const [command,...args]=process.argv.slice(2),o={};
const allowed=new Set(['db','catalogue','size','limit','scanLimit','budget','slices','minFreeMB','heuristic','steps','seed','from','count','stopped','memoryNodes','variants','burst','schedule','probe','cap','extra','minDepth']);
for(let i=0;i<args.length;i+=2){const k=args[i].slice(2),v=args[i+1];if(!args[i].startsWith('--')||!allowed.has(k)||v===undefined||v.startsWith('--'))throw Error('invalid option '+args[i]);o[k]=v;}
if(!['strengthen','prune','route','dense','recover','work','status','export','guide','generate','check','merge'].includes(command)||!o.db)throw Error('usage: ordinary-search-pc.mjs strengthen|prune|route|dense|recover|work|status|export|guide|generate|check|merge --db SIDECAR [--catalogue V2_DB] [--size 4..12 --limit 100 --budget 512 --slices 100 --minFreeMB 2048]');
const num=(k,d,min,max)=>{const v=Number(o[k]??d);if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('invalid '+k);return v;};
const path=resolve(o.db),catalogue=o.catalogue?resolve(o.catalogue):null;mkdirSync(dirname(path),{recursive:true});
if(command==='merge'){
 if(!catalogue||o.stopped!=='1')throw Error('merge requires --catalogue and --stopped 1, after every writer is stopped');
 console.log(JSON.stringify({merge:mergeProven(path,catalogue,{stopped:true,heuristic:o.heuristic??'pdb'})}));process.exit(0);
}
const size=o.size?num('size',4,4,12):null,limit=num('limit',100,1,100000),seed=num('seed',34123,0,0xffffffff),search=openSearch(path,{catalogue,heuristic:o.heuristic??'pdb'});
try{
 if(command==='strengthen'){
  if(size!==12)throw Error('experimental construction requires --size 12');
  const {strengthen,addBlock}=await import('./ordinary-dependency.mjs');
  const {ordinaryBinaryKey,decodeOrdinaryAsset}=await import('./ordinary-cache.mjs');
  const cap=num('cap',32000,1,100000),minDepth=num('minDepth',10,1,Number.MAX_SAFE_INTEGER);
  const free=num('minFreeMB',2048,0,1000000);
  let cursor=num('from',1,1,Number.MAX_SAFE_INTEGER);
  const next=search.db.prepare("SELECT id,root,best FROM jobs WHERE id>=? AND status='solved' AND shortest>=? AND hex(substr(root,1,1))='0C' AND coalesce(json_extract(origin,'$.strategy'),'')!='strengthen' ORDER BY id LIMIT 1");
  for(let i=0;i<limit;i++){
   const row=next.get(cursor,minDepth);if(!row)break;
   const fs=statfsSync(dirname(path));
   if(fs.bavail*fs.bsize<free*1048576){console.log(JSON.stringify({paused:'low disk space',next:cursor}));break;}
   const {stage,path:actions}=decodeOrdinaryAsset(Buffer.from(row.root).toString('latin1'),row.best);
   const r=strengthen(stage,actions,{cap});
   const trials=r.attempts??[];
   let added=0;
   // The screen is a ranking aid. Proofs, paths, and resumable searches
   // belong to the normal sidecar; retain even shorter and unfinished cases.
   for(const t of [r.best,...trials.filter(a=>a!==r.best)]){
    if(!t||t.status==='unsolvable')continue;
    const root=ordinaryBinaryKey(addBlock(stage,t.cells));
    if(search.enqueue(root,{strategy:'strengthen',parent:row.id,cap,selected:t===r.best,screen:t}))added++;
   }
   cursor=row.id+1;
   console.log(JSON.stringify({parent:row.id,status:r.status,added,best:r.best,incomplete:trials.filter(t=>t.status==='incomplete').length,next:cursor}));
  }
 }
 if(command==='prune'){
  if(size!==12)throw Error('experimental pruning requires --size 12');
  const {prune}=await import('./ordinary-prune.mjs');
  const {stageFromKey}=await import('./ordinary-search-kernel.mjs');
  const {ordinaryBinaryKey}=await import('./ordinary-cache.mjs');
  const from=num('from',1,1,Number.MAX_SAFE_INTEGER),minDepth=num('minDepth',10,1,Number.MAX_SAFE_INTEGER);
  const cap=num('cap',5000,1,100000),extra=num('extra',8,0,144),free=num('minFreeMB',2048,0,1000000);
  const next=search.db.prepare("SELECT id,root,shortest FROM jobs WHERE id>=? AND status='solved' AND shortest>=? AND hex(substr(root,1,1))='0C' AND coalesce(json_extract(origin,'$.strategy'),'')!='prune' ORDER BY id LIMIT 1");
  let cursor=from;
  for(let i=0;i<limit;i++){
   const row=next.get(cursor,minDepth);if(!row)break;
   const fs=statfsSync(dirname(path));
   if(fs.bavail*fs.bsize<free*1048576){console.log(JSON.stringify({paused:'low disk space',next:cursor}));break;}
   const stage=stageFromKey(Buffer.from(row.root).toString('latin1'));
   const r=prune(stage,row.shortest,{cap,extra});
   const added=r.status==='selected'&&search.enqueue(ordinaryBinaryKey(r.stage),{strategy:'prune',parent:row.id,removed:r.removed,cap,extra});
   cursor=row.id+1;
   console.log(JSON.stringify({parent:row.id,status:r.status,added,removed:r.removed,incomplete:r.attempts?.filter(a=>a.status==='incomplete').length,next:cursor}));
  }
 }
 if(command==='recover')console.log(JSON.stringify({recover:search.recover({limit,scanLimit:num('scanLimit',1000,1,1000000),size})}));
 if(command==='guide')console.log(JSON.stringify({guide:search.guide({size,limit,seed,variants:num('variants',1,1,32),steps:num('steps',2,1,1000)})}));
 if(command==='route'||command==='dense'){
  if(size!==12)throw Error('experimental construction requires --size 12');
  const from=num('from',0,0,0xfffffffe),count=num('count',1,1,100000),probe=num('probe',640,1,10000);
  if(from+count>0xffffffff)throw Error('index range overflow');
  const free=num('minFreeMB',2048,0,1000000);
  let added=0,attempted=0;
  for(let i=from;i<from+count;i++){
   const fs=statfsSync(dirname(path));
   if(fs.bavail*fs.bsize<free*1048576){console.log(JSON.stringify({paused:'low disk space'}));break;}
   const ok=command==='route'?addRoute(search,seed,i,probe):search.enqueue(denseControl(seed,i),{strategy:'dense',seed,index:i});
   attempted++;if(ok)added++;
  }
  console.log(JSON.stringify({command,attempted,added,next:from+attempted}));
 }
 if(command==='generate'){
  if(size===null)throw Error('size required');const ranges={4:[3,5],5:[4,7],6:[5,9],7:[8,12],8:[10,16],9:[13,20],10:[16,25],11:[19,31],12:[23,36]},[minPieces,maxPieces]=ranges[size];
  console.log(JSON.stringify({generate:search.addLayouts({n:size,seed,minPieces,maxPieces,pairs:size>=7?2:4,qualityCap:0},num('from',0,0,0xfffffffe),num('count',100,1,100000))}));
 }
 if(command==='work'){
  const burst=num("burst",1,1,64),budget=num('budget',512,1,100000),slices=num('slices',100,1,1000000),free=num('minFreeMB',2048,0,1000000);
  for(let i=0;i<slices;i++){
   const fs=statfsSync(dirname(path));if(fs.bavail*fs.bsize<free*1048576){console.log(JSON.stringify({paused:'low disk space'}));break;}
   const start=performance.now(),r=search.slice(budget,{schedule:o.schedule??'round',continueJob:i%burst!==0,memoryNodes:num('memoryNodes',0,0,500000)});if(!r)break;console.log(JSON.stringify({...r,elapsedMs:Math.round(performance.now()-start)}));
  }
 }
 if(command==='check'){const r=search.db.prepare('PRAGMA integrity_check').all();if(r.length!==1||r[0].integrity_check!=='ok')throw Error(JSON.stringify(r));console.log(JSON.stringify({integrity:'ok'}));}
 if(command==='export'){for(const a of search.exportSolved())console.log(JSON.stringify(a));}
 else console.log(JSON.stringify({status:search.status()}));
}finally{search.close();}


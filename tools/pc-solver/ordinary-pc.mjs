// PC entry point: one local SQLite writer, deterministic target per size.
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,statSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {assetSettings} from './ordinary-assets.mjs';
const cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url));
const profiles={4:[3,5],5:[4,7],6:[5,9],7:[8,12],8:[10,16],9:[13,20],10:[16,25],11:[19,31],12:[23,36]};
const command=process.argv[2],args=process.argv.slice(3),opts={size:'all',seed:'34123',target:'8',batch:'16',retryCap:'12000',retryLimit:'100',workers:'1',workerHeapMB:'384',minFreeMB:'512',schedule:'wave',measure:'0'};
if(!command||command==='--help'){
 console.log('node ordinary-pc.mjs init|generate|status|retry|check --db ABSOLUTE_OR_RELATIVE_FILE [--size all|4..12 --seed 34123 --target 8 --batch 16 --retryCap 12000 --retryLimit 100 --workers 1..8 --workerHeapMB 384 --minFreeMB 512 --schedule wave|rolling --measure 0|1]');process.exit(0);
}
const allowed=new Set(['db','size','seed','target','batch','retryCap','retryLimit','workers','workerHeapMB','minFreeMB','schedule','measure']);
for(let i=0;i<args.length;i+=2){
 const k=args[i].slice(2),v=args[i+1];
 if(!args[i].startsWith('--')||!allowed.has(k)||v===undefined||v.startsWith('--'))throw Error('invalid option '+args[i]);
 opts[k]=v;
}
if(!opts.db||!['init','generate','status','retry','check'].includes(command))throw Error('explicit --db and valid command required');
const dbPath=resolve(opts.db);
const number=(k,min,max)=>{const v=Number(opts[k]);if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('invalid '+k);return v;};
const seed=number('seed',0,0xffffffff),target=number('target',1,10000000),batch=number('batch',1,1000),retryCap=number('retryCap',1,1000000),retryLimit=number('retryLimit',1,100000);
const workers=number('workers',1,8),workerHeapMB=number('workerHeapMB',128,2048),minFreeMB=number('minFreeMB',0,65536);
const measure=number('measure',0,1);if(!['wave','rolling'].includes(opts.schedule))throw Error('invalid schedule');
const sizes=opts.size==='all'?Object.keys(profiles).map(Number):[number('size',4,12)];
function run(args){
 const start=Date.now();
 const p=spawnSync(process.execPath,[cli,'--db',dbPath,...args],{stdio:'inherit'});
 if(p.status!==0)throw Error(p.error?.message||'generator stopped: '+(p.signal||p.status));
 console.log(JSON.stringify({batchElapsedMs:Date.now()-start}));
}
function open(){return new DatabaseSync(dbPath,{readOnly:true});}
function status(){
 const db=open();
 try{
  const rows={};for(const n of Object.keys(profiles))rows[n]={assets:0,distances:0,pending:0,classes:0,layouts:0};
  for(const table of ['assets','distances','pending','classes']){
   const sql=table==='classes'?'SELECT hex(substr(header,5,1)) AS n,count(*) AS count FROM classes GROUP BY n':'SELECT hex(substr(c.header,5,1)) AS n,count(*) AS count FROM '+table+' a JOIN classes c ON c.id=a.g GROUP BY n';
   for(const r of db.prepare(sql).all()){const n=parseInt(r.n,16);if(rows[n])rows[n][table]=r.count;}
  }
  for(const r of db.prepare('SELECT run,count(*) AS count FROM layouts GROUP BY run').all()){
   const n=JSON.parse(r.run).settings.n;if(rows[n])rows[n].layouts+=r.count;
  }
  const bytes=p=>existsSync(p)?statSync(p).size:0;
  console.log(JSON.stringify({status:{db:dbPath,dbBytes:bytes(dbPath),walBytes:bytes(dbPath+'-wal'),bySize:rows}}));
 }finally{db.close();}
}
if(command==='init'){
 mkdirSync(dirname(dbPath),{recursive:true});
 const files=['ordinary-assets-smoke-v1.json','ordinary-assets-008-019-v1.json','ordinary-assets-020-039-v1.json'].map(f=>fileURLToPath(new URL('./joint-trials/'+f,import.meta.url)));
 run(files.flatMap(f=>['--importFile',f]));status();
}else{
 if(!existsSync(dbPath))throw Error('database missing; run init first');
 if(command==='status')status();
 if(command==='check'){
  const db=open();try{const r=db.prepare('PRAGMA integrity_check').all();if(r.length!==1||r[0].integrity_check!=='ok')throw Error(JSON.stringify(r));console.log(JSON.stringify({integrity:'ok'}));}finally{db.close();}
 }
 if(command==='retry'){run(['--retryCap',String(retryCap),'--retryLimit',String(retryLimit)]);status();}
 if(command==='generate'){
  for(const n of sizes){
   const [minPieces,maxPieces]=profiles[n],large=n>=7;
   const values={n,seed,minPieces,maxPieces,pairs:large?2:4,cap:large?1024:3000,maxMoves:large?12:20,qualityCap:0};
   const settings=assetSettings(values),runKey=JSON.stringify({settings,learnBounds:0});
   const db=open();let gaps=[];
   try{
    let next=0;
    for(const r of db.prepare('SELECT idx FROM layouts WHERE run=? AND idx<? ORDER BY idx').iterate(runKey,target)){
     if(r.idx>next)gaps.push([next,r.idx]);next=r.idx+1;
    }
    if(next<target)gaps.push([next,target]);
   }finally{db.close();}
   const flags=Object.entries(values).flatMap(([k,v])=>['--'+k,String(v)]);
   for(const [lo,hi] of gaps)for(let from=lo;from<hi;from+=batch){
    const count=Math.min(batch,hi-from);
    console.log(JSON.stringify({generate:{n,seed,from,count,target}}));
    run([...flags,'--from',String(from),'--count',String(count),'--workers',String(workers),'--workerHeapMB',String(workerHeapMB),'--minFreeMB',String(minFreeMB),'--schedule',opts.schedule,'--measure',String(measure)]);
   }
  }
  status();
 }
}

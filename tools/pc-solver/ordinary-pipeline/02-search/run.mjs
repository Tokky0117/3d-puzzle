import {statfsSync} from 'node:fs';
import {decodeOrdinaryAsset} from '../../ordinary-cache.mjs';
import {parseKey,stageFromKey} from '../../ordinary-search-kernel.mjs';
import {screen} from '../../ordinary-prune.mjs';
import {integer,keyString,openPipeline,options} from '../database.mjs';

const args=process.argv.slice(2);
if(args.includes('--help')){
  console.log('node 02-search/run.mjs --dir DIR [--catalogue FILE --slices 100 --budget 1024 --memoryNodes 40000 --auditCap 70000 --limit 100 --minFreeMB 1024]\nnode 02-search/run.mjs --dir DIR --show ROOT_HEX');
  process.exit(0);
}
const o=options(args,['dir','catalogue','slices','budget','memoryNodes','auditCap','limit','minFreeMB','show']);
const slices=integer(o,'slices',100,0,1000000), budget=integer(o,'budget',1024,1,1000000);
const memoryNodes=integer(o,'memoryNodes',40000,0,1000000), auditCap=integer(o,'auditCap',70000,1,5000000);
const limit=integer(o,'limit',100,0,100000), minFreeMB=integer(o,'minFreeMB',1024,0);
const {search,dir}=openPipeline(o,{useCatalogue:true});
const db=search.db;

function show(id){
  if(!/^(?:[0-9a-f]{2})+$/i.test(id))throw Error('--show expects a hexadecimal board ID');
  const root=Buffer.from(id,'hex'), k=keyString(root);
  const proof=db.prepare('SELECT best,shortest FROM pipeline_proofs WHERE root=?').get(root);
  const job=db.prepare('SELECT status,expanded,best FROM jobs WHERE root=?').get(root);
  if(!proof&&!job)throw Error('unknown board');
  const audit=db.prepare('SELECT result FROM pipeline_audit WHERE root=?').get(root);
  const result={id,stage:stageFromKey(k),status:proof?'solved':job.status,expanded:job?.expanded??null,
    audit:audit?JSON.parse(audit.result):null};
  if(proof){
    const {path}=decodeOrdinaryAsset(k,proof.best);
    Object.assign(result,{shortest:proof.shortest,path});
  }
  console.log(JSON.stringify(result,null,2));
}

function searchSlices(){
  // Previously certified imports can also be found by a later generation run.
  db.exec('BEGIN IMMEDIATE');
  try{
    db.exec(`UPDATE jobs SET status='imported' WHERE status='queued' AND root IN (SELECT root FROM pipeline_imported);
      DELETE FROM nodes WHERE job IN (SELECT id FROM jobs WHERE status='imported');
      DELETE FROM priorities WHERE id IN (SELECT id FROM jobs WHERE status='imported');`);
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  let ran=0,expanded=0,paused=null;
  for(;ran<slices;ran++){
    const disk=statfsSync(dir);
    if(disk.bavail*disk.bsize<minFreeMB*1048576){paused='low-disk-space';break;}
    const result=search.slice(budget,{memoryNodes,schedule:'priority',continueJob:true});
    if(!result)break;
    expanded+=result.expanded;
    if((ran+1)%25===0)console.log(JSON.stringify({slices:ran+1,expanded}));
  }
  return {slices:ran,expanded,paused};
}

function auditProof(row){
  const k=keyString(row.root), {n,blocks}=parseKey(k);
  const shortest=row.shortest, pieces=blocks.length, minimumMoves=2*n-1, minimumUsed=Math.ceil(pieces/2);
  const basic={shortest,pieces,minimumMoves,minimumUsed};
  if(shortest<minimumMoves)return {...basic,status:'below-moves'};
  const {stage,path}=decodeOrdinaryAsset(k,row.best);
  if(path.length!==shortest)throw Error('proof length mismatch');
  const witnessUsed=new Set(path.filter(a=>a.kind==='move').map(a=>a.i)).size;
  if(witnessUsed<minimumUsed)return {...basic,status:'below-usage',witnessUsed};
  const result=screen(stage,shortest,auditCap,false,{distinct:true,levelMetrics:true});
  if(result.status==='incomplete')return {...basic,...result,status:'audit-pending'};
  if(result.status!=='solved')throw Error('shortest proof and audit disagree');
  return {...basic,...result,status:result.minDistinct<minimumUsed?'below-usage':'passed'};
}

function auditBatch(){
  const pending=db.prepare(`SELECT p.root,p.best,p.shortest FROM pipeline_proofs p LEFT JOIN pipeline_audit a ON a.root=p.root
    WHERE a.root IS NULL OR (a.status='audit-pending' AND a.cap<?)
    LIMIT ?`).all(auditCap,limit);
  const write=db.prepare(`INSERT INTO pipeline_audit VALUES(?,?,?,?)
    ON CONFLICT(root) DO UPDATE SET status=excluded.status,result=excluded.result,cap=excluded.cap
    WHERE pipeline_audit.status='audit-pending' AND pipeline_audit.cap<excluded.cap`);
  for(const row of pending){
    const result=auditProof(row);
    write.run(row.root,result.status,JSON.stringify(result),auditCap);
  }
  return {audited:pending.length,audits:db.prepare('SELECT status,count(*) AS count FROM pipeline_audit GROUP BY status').all()};
}

try{
  if(o.show)show(o.show);
  else console.log(JSON.stringify({search:searchSlices(),audit:auditBatch(),status:search.status()}));
}finally{search.close();}

import {runProgress} from '../progress.mjs';
import {statfsSync} from 'node:fs';
import {decodeOrdinaryAsset} from '../../ordinary-cache.mjs';
import {parseKey,stageFromKey} from '../../ordinary-search-kernel.mjs';
import {screen} from '../../ordinary-prune.mjs';
import {integer,keyString,openPipeline,options} from '../database.mjs';

const args=process.argv.slice(2);
if(args.includes('--help')){
  console.log('node 02-search/run.mjs --dir DIR [--size 4..12|all --catalogue FILE --slices 100 --budget 1024 --memoryNodes 40000 --auditCap 70000 --limit 100 --minFreeMB 1024]\nnode 02-search/run.mjs --dir DIR --show ROOT_HEX');
  process.exit(0);
}
runProgress(log=>{
  const o=options(args,['dir','size','catalogue','slices','budget','memoryNodes','auditCap','limit','minFreeMB','show']);
  const size=o.size&&o.size!=='all'?integer(o,'size',4,4,12):null;
  const selectedSizes=size===null?[4,5,6,7,8,9,10,11,12]:[size];
  const sizeFilter=size===null?'':` AND root>=X'${size.toString(16).padStart(2,'0')}' AND root<X'${(size+1).toString(16).padStart(2,'0')}'`;
  const slices=integer(o,'slices',100,0,1000000), budget=integer(o,'budget',1024,1,1000000);
  const memoryNodes=integer(o,'memoryNodes',40000,0,1000000), auditCap=integer(o,'auditCap',70000,1,5000000);
  const limit=integer(o,'limit',100,0,100000), minFreeMB=integer(o,'minFreeMB',1024,0);
  const {search,dir}=log.phase('DB',()=>{
    log.step('探索DBを開く');
    return openPipeline(o,{useCatalogue:true,size});
  });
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
    log.step('取り込み済み盤面を整理中');
    db.exec('BEGIN IMMEDIATE');
    try{
      db.exec(`UPDATE jobs SET status='imported' WHERE status='queued' AND root IN (SELECT root FROM pipeline_imported)${sizeFilter};
        DELETE FROM nodes WHERE job IN (SELECT id FROM jobs WHERE status='imported'${sizeFilter});
        DELETE FROM priorities WHERE id IN (SELECT id FROM jobs WHERE status='imported'${sizeFilter});`);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    let ran=0,expanded=0,paused=null;
    log.step(`対象 ${size===null?'全サイズ':size+'×'+size}・区間上限 ${slices}`);
    for(;ran<slices;ran++){
      const disk=statfsSync(dir);
      if(disk.bavail*disk.bsize<minFreeMB*1048576){paused='low-disk-space';break;}
      const result=search.slice(budget,{memoryNodes,schedule:'priority',continueJob:true});
      if(!result)break;
      expanded+=result.expanded;
      if((ran+1)%25===0&&ran+1<slices)log.step(`${ran+1} / ${slices} 区間完了・累計展開数 ${expanded}`);
    }
    log.step(`${ran} / ${slices} 区間完了`);
    log.step(`累計展開数 ${expanded}`);
    if(paused)log.step('空き容量の下限に達したため次の区間は保留');
    return {size:size??'all',slices:ran,expanded,paused};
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

  function rejectShortProofs(){
    db.function('ordinary_piece_count',root=>BigInt(root[3]));
    const reject=db.prepare(`
      INSERT OR IGNORE INTO pipeline_audit (root,status,result,cap)
      SELECT p.root,'below-moves',json_object(
        'shortest',p.shortest,'pieces',ordinary_piece_count(p.root),
        'minimumMoves',?,'minimumUsed',(ordinary_piece_count(p.root)+1)/2,
        'status','below-moves'),0
      FROM pipeline_proofs p
      WHERE p.root>=? AND p.root<? AND p.shortest<?
        AND NOT EXISTS (SELECT 1 FROM pipeline_audit a WHERE a.root=p.root)
    `);
    let rejected=0;
    for(const size of selectedSizes){
      log.context(`${size}×${size} の手数不足を一括判定中`);
      const minimumMoves=2*size-1;
      const result=reject.run(minimumMoves,Buffer.from([size]),Buffer.from([size+1]),minimumMoves);
      const count=Number(result.changes);
      if(count)log.step(`${size}×${size} の手数不足 ${count} 盤面`);
      rejected+=count;
    }
    log.step(`手数不足 ${rejected} 盤面を一括判定`);
    return rejected;
  }

  function auditBatch(){
    const belowMovesBatched=limit?rejectShortProofs():0;
    log.step('手数条件を満たした盤面を取得中');
    db.function('ordinary_size',root=>root[0]);
    const pending=db.prepare(`SELECT p.root,p.best,p.shortest FROM pipeline_proofs p LEFT JOIN pipeline_audit a ON a.root=p.root
      WHERE (a.root IS NULL OR (a.status='audit-pending' AND a.cap<?))
        AND p.shortest>=2*ordinary_size(p.root)-1
        AND p.root>=? AND p.root<?
      ORDER BY CASE WHEN ordinary_size(p.root) IN (5,6) THEN 0 ELSE 1 END,
        a.root IS NOT NULL,p.root
      LIMIT ?`).all(auditCap,Buffer.from([size??4]),Buffer.from([(size??12)+1]),limit);
    const write=db.prepare(`INSERT INTO pipeline_audit VALUES(?,?,?,?)
      ON CONFLICT(root) DO UPDATE SET status=excluded.status,result=excluded.result,cap=excluded.cap
      WHERE pipeline_audit.status='audit-pending' AND pipeline_audit.cap<excluded.cap`);
    log.step(`対象 ${pending.length} 盤面`);
    for(const [index,row] of pending.entries()){
      log.context(`${index+1} / ${pending.length} 盤面を監査中`);
      const result=auditProof(row);
      write.run(row.root,result.status,JSON.stringify(result),auditCap);
      const done=index+1;
      if(done%10===0||done===pending.length)log.step(`${done} / ${pending.length} 完了`);
    }
    return {audited:pending.length,belowMovesBatched};
  }

  function summary(audit){
    log.step('監査結果を集計中');
    const audits=db.prepare('SELECT status,count(*) AS count FROM pipeline_audit GROUP BY status').all();
    log.step('探索ジョブを集計中');
    const jobs=db.prepare('SELECT status,count(*) AS count,sum(expanded) AS expanded FROM jobs GROUP BY status').all();
    const witnessUnproved=db.prepare("SELECT count(*) AS n FROM jobs WHERE status='queued' AND best IS NOT NULL").get().n;
    log.step('探索状態数を集計中');
    const nodes=db.prepare('SELECT count(*) AS n FROM nodes').get().n;
    const frontier=db.prepare('SELECT count(*) AS n FROM nodes WHERE closed=0').get().n;
    return {audit:{...audit,audits},status:{jobs,witnessUnproved,nodes,frontier}};
  }

  try{
    if(o.show)log.phase('証明確認',()=>show(o.show));
    else{
      const searchResult=log.phase('探索',searchSlices);
      const audited=log.phase('監査',auditBatch);
      const counts=log.phase('集計',()=>summary(audited));
      console.log(JSON.stringify({search:searchResult,...counts}));
    }
  }finally{log.phase('DB',()=>search.close(),{start:'終了処理中',end:'終了処理完了'});}
});

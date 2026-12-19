import {closeSync,mkdirSync,openSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {decodeOrdinaryAsset} from '../ordinary-cache.mjs';

export function readCatalogue(directory,log,read){
  const dir=resolve(directory), path=join(dir,'boards.sqlite');
  const db=log.phase('DB',()=>{
    log.step('カタログを読み取り専用で開く');
    return new DatabaseSync(path,{readOnly:true});
  });
  try{
    log.phase('DB',()=>{
      log.step('DB形式を確認し、読み取りを開始');
      const signature=JSON.parse(db.prepare("SELECT v FROM metadata WHERE k='signature'").get()?.v??'null');
      if(signature?.schema!==2||signature.heuristic!=='support')throw Error('incompatible boards.sqlite');
      db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
    });
    const result=read(db,dir,path);
    log.phase('DB',()=>db.exec('COMMIT'),{start:'読み取り終了処理中',end:'読み取り終了処理完了'});
    return result;
  }finally{log.phase('DB',()=>db.close(),{start:'終了処理中',end:'終了処理完了'});}
}

export function writeExport(path,write){
  mkdirSync(dirname(path),{recursive:true});
  const temp=path+'.'+process.pid+'.tmp';
  const fd=openSync(temp,'wx');
  let opened=true;
  try{
    const result=write(value=>writeFileSync(fd,value));
    closeSync(fd);opened=false;
    renameSync(temp,path);
    return result;
  }finally{
    if(opened)closeSync(fd);
    rmSync(temp,{force:true});
  }
}

export function levelMetrics(result){
  const {shortest,minDirectionalMoves,minBallMovingMoves,minDistinct,pieces}=JSON.parse(result);
  if(![shortest,minDirectionalMoves,minBallMovingMoves,minDistinct,pieces].every(Number.isSafeInteger)||
      shortest<1||minDirectionalMoves<0||minBallMovingMoves<1||minBallMovingMoves>shortest||
      minDistinct<1||minDistinct>pieces||2*minDistinct<pieces)
    throw Error('invalid certified stage metrics');
  return {level:calculateLevel(shortest,minDirectionalMoves,minBallMovingMoves),
    levelVersion:1,shortest,minDirectionalMoves,minBallMovingMoves,minDistinct,pieces};
}

export function certifiedStage(row){
  const root=Buffer.from(row.root), id=root.toString('hex');
  const metrics=levelMetrics(row.result);
  const {stage,path,shortest}=decodeOrdinaryAsset(root.toString('latin1'),row.best);
  if(shortest!==metrics.shortest||shortest!==row.shortest||shortest<2*stage.n-1||
      metrics.pieces!==stage.layers[0].blocks.length)throw Error('inconsistent stage proof '+id);
  return {id,stage,path,...metrics};
}

function storageSize(path){
  const bytes=file=>statSync(file,{throwIfNoEntry:false})?.size??0;
  const mainBytes=bytes(path),walBytes=bytes(path+'-wal');
  return {mainBytes,walBytes,totalBytes:mainBytes+walBytes};
}

const states=['waiting','inProgress','unsolvable','awaitingAudit','auditPending','belowMoves','belowUsage','passed'];
function empty(size){
  return {size,generatedLayouts:0,recoveredLayouts:0,boards:0,proven:0,...Object.fromEntries(states.map(k=>[k,0])),
    levels:{},shortestMoves:{},passRate:null,passRateDenominator:0};
}
function increment(bin,key,count){bin[key]=(bin[key]??0)+count;}
export function progress(db,path,log){
  const sizes=Array.from({length:9},(_,i)=>empty(i+4)), bySize=new Map(sizes.map(row=>[row.size,row])), total=empty('all');
  log.step('新規・復元配置数を集計中');
  for(const [sql,key] of [
    ["SELECT json_extract(settings,'$.n') AS size,sum(next_index) AS count FROM pipeline_generation GROUP BY 1",'generatedLayouts'],
    ["SELECT json_extract(run,'$.settings.n') AS size,count(*) AS count FROM origins GROUP BY 1",'recoveredLayouts']
  ])for(const row of db.prepare(sql).iterate()){
    if(!bySize.has(row.size))continue;
    bySize.get(row.size)[key]=row.count;
    total[key]+=row.count;
  }
  log.step('探索・監査の状態とLv／手数分布を集計中');
  const groups=db.prepare(`
    WITH boards AS (
      SELECT root, 'solved' AS status, 0 AS rounds, shortest FROM pipeline_imported
      UNION ALL
      SELECT root,status,rounds,shortest FROM jobs
        WHERE NOT EXISTS (SELECT 1 FROM pipeline_imported WHERE pipeline_imported.root=jobs.root)
    )
    SELECT hex(substr(b.root,1,1)) AS size,b.status, b.rounds>0 AS started,b.shortest,
      a.status AS audit,
      CASE WHEN a.status='passed' THEN json_extract(a.result,'$.minDirectionalMoves') END AS direction,
      CASE WHEN a.status='passed' THEN json_extract(a.result,'$.minBallMovingMoves') END AS ball,
      count(*) AS count
    FROM boards b LEFT JOIN pipeline_audit a ON a.root=b.root
    GROUP BY 1,2,3,4,5,6,7`);
  const auditStates={'audit-pending':'auditPending','below-moves':'belowMoves','below-usage':'belowUsage',passed:'passed'};
  for(const row of groups.iterate()){
    const size=bySize.get(parseInt(row.size,16));
    if(!size)continue;
    const state=row.status==='queued'?(row.started?'inProgress':'waiting'):
      row.status==='solved'?(row.audit?auditStates[row.audit]:'awaitingAudit'):row.status;
    if(!states.includes(state))throw Error('unexpected board status: '+row.status+' / '+row.audit);
    for(const bin of [size,total]){
      bin.boards+=row.count;
      bin[state]+=row.count;
      if(row.status==='solved'){
        bin.proven+=row.count;
        increment(bin.shortestMoves,row.shortest,row.count);
      }
      if(state==='passed')increment(bin.levels,calculateLevel(row.shortest,row.direction,row.ball),row.count);
    }
  }
  for(const bin of [...sizes,total]){
    bin.passRateDenominator=bin.passed+bin.belowMoves+bin.belowUsage;
    if(bin.passRateDenominator)bin.passRate=bin.passed/bin.passRateDenominator;
  }
  log.step('DB容量を確認中');
  return {version:1,total,sizes,database:storageSize(path),
    scope:'通常1層4×4〜12×12。生成済み配置は処理済み配置番号（充填失敗を含む）。新規と旧配置復元を別集計し、異なる設定間の配置は合算。盤面は同じIDを1回だけ数え、取り込み済み証明を優先。',
    proofScope:'最短証明済みは監査待ち・監査未完了・手数不足・積み木使用率不足・合格の小計。最短手数分布は証明済み、Lv分布は合格盤面のみ。',
    passRateScope:'合格 / (合格 + 手数不足 + 積み木使用率不足)。解なしと未判定は分母に含まない。'};
}

export function calculateLevel(shortest,direction,ball){
  if(![shortest,direction,ball].every(Number.isSafeInteger))throw Error('missing proven level metrics');
  return Math.ceil(shortest+direction+0.5*ball-7);
}

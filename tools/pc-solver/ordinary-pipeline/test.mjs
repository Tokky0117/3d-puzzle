import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createTrialEngine} from '../../layered-test/natural-trial.mjs';

const scratch=mkdtempSync(join(process.cwd(),'ordinary-pipeline-'));
const catalogue=join(scratch,'legacy.sqlite'), dir=join(scratch,'new');
function run(relative,...args){
  const target=fileURLToPath(new URL(relative,import.meta.url));
  const r=spawnSync(process.execPath,[target,...args],{encoding:'utf8'});
  if(!relative.startsWith('../'))assert.match(r.stderr,/\[完了\] 処理時間/);
  if(relative==='02-search/run.mjs'&&!args.includes('--show')){
    for(const label of ['探索','監査','集計'])assert(r.stderr.includes(`[${label}] 開始`));
    assert.match(r.stderr,/\[監査\] 対象 \d+ 盤面/);
    assert.match(r.stderr,/\[探索\] 累計展開数/);
    assert.match(r.stderr,/\[DB\] 終了処理完了/);
  }
  assert.equal(r.status,0,r.stderr+'\n'+r.stdout);
  if(r.stdout.startsWith('{'+String.fromCharCode(10)))return [JSON.parse(r.stdout)];
  return r.stdout.trim().split('\n').map(line=>JSON.parse(line));
}
function pipeline(relative,...args){return run(relative,'--dir',dir,...args);}
try{
  run('../ordinary-group-library-cli.mjs','--db',catalogue,'--n','4','--count','8');
  const original=readFileSync(catalogue);
  const first=pipeline('01-generate/run.mjs','--catalogue',catalogue,'--size','4','--limit','100').at(-1);
  assert(first.imported>0);
  assert(first.recovered[0].added>0);
  const second=pipeline('01-generate/run.mjs','--catalogue',catalogue,'--size','4','--limit','100').at(-1);
  assert.equal(second.imported,0);
  assert.equal(second.recovered[0].added,0);
  assert.deepEqual(readFileSync(catalogue),original);
  const fresh=pipeline('01-generate/run.mjs','--size','4','--seed','34123','--target','6').at(-1);
  assert.equal(fresh.attempted,24);
  assert.equal(pipeline('01-generate/run.mjs','--size','4','--seed','34123','--target','6').at(-1).attempted,0);
  const overlap=pipeline('01-generate/run.mjs','--size','4','--seed','34121','--target','1').at(-1);
  assert(overlap.added>0);
  const searchOnly=pipeline('02-search/run.mjs','--slices','0','--limit','0','--minFreeMB','0').at(-1);
  assert.equal(searchOnly.audit.belowMovesBatched,0);
  assert.equal(searchOnly.audit.audits.length,0);
  const batch=pipeline('02-search/run.mjs','--slices','0','--limit','1','--auditCap','1','--minFreeMB','0').at(-1);
  assert(batch.audit.belowMovesBatched>1);
  assert.equal(batch.audit.audited,1);
  const rejected=batch.audit.audits.find(row=>row.status==='below-moves');
  assert.equal(rejected.count,batch.audit.belowMovesBatched);
  const checkDb=new DatabaseSync(join(dir,'boards.sqlite'),{readOnly:true});
  try{
    for(const row of checkDb.prepare("SELECT root,result FROM pipeline_audit WHERE status='below-moves'").iterate()){
      const result=JSON.parse(row.result);
      assert.equal(result.pieces,row.root[3]);
      assert.equal(result.minimumUsed,Math.ceil(result.pieces/2));
      assert(result.shortest<result.minimumMoves);
    }
  }finally{checkDb.close();}
  const partial=pipeline('02-search/run.mjs','--slices','1','--budget','1','--minFreeMB','0','--auditCap','1').at(-1);
  assert(partial.status.frontier>0);
  assert(partial.audit.audits.some(row=>row.status==='audit-pending'));
  const next=pipeline('02-search/run.mjs','--slices','300','--limit','300','--minFreeMB','0').at(-1);
  assert.equal(next.status.frontier,0);
  assert(!next.audit.audits.some(row=>row.status==='audit-pending'));
  assert(next.audit.audits.some(row=>row.status==='below-moves'));
  assert(next.audit.audits.some(row=>row.status==='below-usage'));
  const levels=pipeline('03-level/run.mjs').at(-1);
  assert(levels.stages>0);
  const records=readFileSync(levels.output,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(new Set(records.map(row=>row.id)).size,levels.stages);
  for(const row of records){
    assert(row.shortest>=2*row.stage.n-1);
    assert(2*row.minDistinct>=row.pieces);
    assert.equal(row.level,Math.ceil(row.shortest+row.minDirectionalMoves+0.5*row.minBallMovingMoves-7));
  }
  const [proof]=pipeline('02-search/run.mjs','--show',records[0].id);
  assert.equal(proof.path.length,proof.shortest);
  assert.equal(proof.audit.status,'passed');
  const before=readFileSync(join(dir,'boards.sqlite'));
  const [status]=run('04-selection/run.mjs','status','--dir',dir);
  assert.equal(status.total.boards,next.status.jobs.reduce((n,g)=>n+(g.status==='imported'?0:g.count),first.imported));
  assert(next.status.jobs.some(g=>g.status==='imported'));
  assert.equal(status.total.passed,levels.stages);
  assert.equal(status.total.proven,status.total.awaitingAudit+status.total.auditPending+
    status.total.belowMoves+status.total.belowUsage+status.total.passed);
  assert.equal(status.total.passRateDenominator,status.total.passed+status.total.belowMoves+status.total.belowUsage);
  const select=(...args)=>run('04-selection/run.mjs','export','--dir',dir,'--size','4',...args)[0];
  const page=select('--limit','2');
  const pageText=readFileSync(page.output,'utf8');
  const candidates=pageText.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(candidates.length,2);
  const metadata=JSON.parse(readFileSync(page.summary,'utf8'));
  assert.equal(metadata.selection.sha256,createHash('sha256').update(pageText).digest('hex'));
  assert(page.hasMore);
  const nextPage=select('--limit','2','--after',page.nextAfter);
  assert(readFileSync(nextPage.output,'utf8').split('\n').filter(Boolean).every(line=>
    JSON.parse(line).id>page.nextAfter));
  const filtered=select('--minLv',String(candidates[0].level),'--maxLv',String(candidates[0].level),'--maxBytes','2048');
  assert.equal(filtered.count,1);
  assert(filtered.bytes<=2048);
  assert.equal(JSON.parse(readFileSync(filtered.output,'utf8')).level,candidates[0].level);
  const [empty]=run('04-selection/run.mjs','export','--dir',dir,'--size','12');
  assert.equal(empty.count,0);
  assert.equal(readFileSync(empty.output,'utf8'),'');
  const selection=join(dir,'04-selection','selected.json');
  const ids=candidates.map(v=>v.id).reverse();
  writeFileSync(selection,JSON.stringify({ids}));
  const [app]=pipeline('05-app/run.mjs');
  const payload=readFileSync(app.output,'utf8');
  const stages=JSON.parse(payload);
  assert.deepEqual(stages.map(v=>v.id),ids);
  assert.deepEqual((await import(pathToFileURL(app.module))).ordinarySelectedStages,stages);
  const engine=createTrialEngine();
  for(const stage of stages){
    assert.equal(stage.natural,true);
    assert(!Object.hasOwn(stage,'path'));
    let state=engine.initialFormal(stage);
    for(const action of candidates.find(c=>c.id===stage.id).path){
      const result=engine.tryAct(state,action);
      assert.equal(result.status,'ok');
      state=result.state;
    }
    assert(state.clear);
  }
  assert.equal(readFileSync(pipeline('05-app/run.mjs')[0].output,'utf8'),payload);
  for(const [badIds, message] of [[[ids[0], ids[0].toUpperCase()],/duplicate/],[['04000000'],/unknown/]]){
    writeFileSync(selection,JSON.stringify({ids:badIds}));
    const r=spawnSync(process.execPath,[fileURLToPath(new URL('05-app/run.mjs',import.meta.url)),'--dir',dir],{encoding:'utf8'});
    assert.notEqual(r.status,0);
    assert.match(r.stderr,message);
    assert.match(r.stderr,/\[エラー\] アプリ用出力/);
    assert.equal(readFileSync(app.output,'utf8'),payload);
  }
  assert.deepEqual(readFileSync(join(dir,'boards.sqlite')),before);
  pipeline('01-generate/run.mjs','--size','6','--target','3');
  // Use the previous Windows signature to check that migration does not
  // replace metadata or introduce a new database.
  const oldSignature=JSON.stringify({schema:2,source:'3ff7e74ceec47a86c4c2a505fceb630ac2682c13af82e5f8c010794ea6c67db6',heuristic:'support'});
  const file=join(dir,'boards.sqlite');
  const writeDb=new DatabaseSync(file);
  try{writeDb.prepare("UPDATE metadata SET v=? WHERE k='signature'").run(oldSignature);}
  finally{writeDb.close();}
  function snapshot(){
    const db=new DatabaseSync(file,{readOnly:true});
    try{return {
      other:db.prepare("SELECT id,status,rounds,expanded,shortest FROM jobs WHERE substr(root,1,1)<>X'06' ORDER BY id").all(),
      otherAudit:db.prepare("SELECT hex(root) AS id,status,result FROM pipeline_audit WHERE substr(root,1,1)<>X'06' ORDER BY root").all(),
      six:db.prepare("SELECT sum(expanded) AS n FROM jobs WHERE substr(root,1,1)=X'06'").get().n,
      signature:db.prepare("SELECT v FROM metadata WHERE k='signature'").get().v
    };}finally{db.close();}
  }
  const beforeSix=snapshot();
  const sixRun=pipeline('02-search/run.mjs','--size','6','--slices','20','--budget','16','--limit','10','--minFreeMB','0').at(-1);
  const afterSix=snapshot();
  assert.equal(sixRun.search.size,6);
  assert(afterSix.six>beforeSix.six);
  assert.deepEqual(afterSix.other,beforeSix.other);
  assert.deepEqual(afterSix.otherAudit,beforeSix.otherAudit);
  assert.equal(afterSix.signature,oldSignature);
  const heartbeat=spawnSync(process.execPath,['--eval',`
    import(${JSON.stringify(new URL('progress.mjs',import.meta.url).href)}).then(({runProgress})=>
      runProgress(log=>log.phase('監査',()=>{
        log.step('同期処理テスト');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1000);
      }),{heartbeatMs:50}));
  `],{encoding:'utf8'});
  assert.equal(heartbeat.status,0,heartbeat.stderr);
  assert.match(heartbeat.stderr,/\[監査\] 同期処理テスト・処理中/);
  assert.equal(heartbeat.stdout,'');
  console.log('Generation, import, search resume, thresholds, level export, statistics, selection, and app playback passed.');
}finally{rmSync(scratch,{recursive:true,force:true});}

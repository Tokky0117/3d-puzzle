import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const scratch=mkdtempSync(join(process.cwd(),'ordinary-pipeline-'));
const catalogue=join(scratch,'legacy.sqlite'), dir=join(scratch,'new');
function run(relative,...args){
  const target=fileURLToPath(new URL(relative,import.meta.url));
  const r=spawnSync(process.execPath,[target,...args],{encoding:'utf8'});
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
  console.log('Generation, import, search resume, thresholds, and level export passed.');
}finally{rmSync(scratch,{recursive:true,force:true});}

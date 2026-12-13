import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {buildNaturalDifficultyReport,loadDryReference} from './natural-difficulty.mjs';
import {scaledLevel} from './vendor/gamefactory/quality.mjs';

const saved=JSON.parse(readFileSync(new URL('./natural-difficulty-v1.json',import.meta.url),'utf8'));
const report=buildNaturalDifficultyReport();
const precision=(_key,value)=>typeof value==='number'&&!Number.isInteger(value)?Number(value.toFixed(9)):value;
assert.equal(JSON.stringify(report,precision),JSON.stringify(saved,precision));
const anchor=report.references.find(row=>row.id===report.referenceId);
assert.equal(anchor.shortest,59);
assert.deepEqual(anchor.movesByLayer,[18,27,14]);
assert.equal(anchor.draftLevel,100);
assert.equal(scaledLevel(anchor.score*1.2,anchor.score),120);
const puzzles=report.groups.flatMap(group=>group.puzzles);
assert.equal(puzzles.length,28);
assert.ok(puzzles.some(row=>row.layerRises>0&&row.layerFalls>=2));

const binary=process.argv[2];
if(binary){
 const cases=report.references.map(({id})=>loadDryReference(id));
 const run=spawnSync(binary,['game'],{
  input:JSON.stringify(cases.map(({stage,witness})=>({state:stage,actions:witness,cap:0}))),
  encoding:'utf8',
  maxBuffer:4*1024*1024,
 });
 if(run.error||run.status!==0)throw Error(String(run.error??run.stderr));
 const results=JSON.parse(run.stdout);
 assert.equal(results.length,cases.length);
 for(const [i,c] of cases.entries()){
  const result=results[i].Ok;
  assert.ok(result);
  assert.equal(result.replay.length,c.witness.length);
  assert.ok(result.replay.every(step=>step&&!step.state.failed));
  assert.equal(result.replay.at(-1).state.clear,true);
  assert.deepEqual(result.replay.flatMap((step,index)=>
   step.events.includes('fall')?[index+1]:[]
  ),[c.movesByLayer[0],c.movesByLayer[0]+c.movesByLayer[1]]);
 }
}
console.log('Natural difficulty:',puzzles.length,'puzzles;',anchor.id,anchor.shortest,'moves and Lv.',anchor.draftLevel+(binary?' (Rust reference replays passed)':''));

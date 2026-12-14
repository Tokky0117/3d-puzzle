import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compareAccumulated} from './accumulated-contrast.mjs';
import {evaluateDenseCandidate} from './dense-goal.mjs';
const read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const stable=r=>({poolSize:r.poolSize,candidates:r.candidates,...Object.fromEntries(['latest','accumulated'].map(k=>[k,{rows:r[k].rows.map(({proofMs,...v})=>v),history:r[k].history,replayCount:r[k].replayCount,certified:r[k].certified,layerPass:r[k].layerPass,primaryVisited:r[k].primaryVisited}]))});
for(const row of read('4x4-accumulated-contrast-v1.json').rows){
 const r=compareAccumulated({...row.contrast,required:row.report.settings.required,exclude:row.exclude},row.report.settings);
 assert.deepEqual(stable(r),stable(row.report));
}
const fresh=read('4x4-accumulated-fresh-v1.json');
for(const run of fresh.runs)for(const row of run.rows)for(const v of row.variants){
 if(!v.comparison)continue;
 const r=compareAccumulated({stage:v.proposal.stage,positive:v.proposal.witness,negative:v.negative,required:run.opts.required},v.comparison.settings);
 assert.deepEqual(stable(r),stable(v.comparison));
}
for(const row of read('4x4-accumulated-fresh-quality-v1.json').rows){
 const required=fresh.runs.find(r=>r.settings.config.special===row.special).opts.required;
 assert.deepEqual(evaluateDenseCandidate({id:row.id,stage:row.result.stage},{cap:6000,minimum:8,maximum:26,required}),row.result);
}
console.log('Accumulated contrast comparison and fresh quality audits reproduced');

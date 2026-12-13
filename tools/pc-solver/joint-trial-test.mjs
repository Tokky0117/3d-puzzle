import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyTrial} from './joint-exact.mjs';
import {learningTrialStages,learningTrialReveal} from '../layered-test/learning-trial-stages.mjs';
const data=JSON.parse(readFileSync(new URL('./joint-trials/4x4-selected.json',import.meta.url),'utf8')).selected;
assert.equal(data.length,10);assert.equal(new Set(data.map(x=>x.group)).size,10);
assert.equal(new Set(data.map(x=>x.id)).size,10);
for(const row of data){
 const ui=learningTrialStages.find(s=>s.id===row.id);
 assert.ok(ui?.natural&&ui.learningTrial&&ui.n===4);
 const {name,id,natural,learningTrial,...stage}=ui;
 assert.deepEqual(stage,row.stage);
 assert.equal(learningTrialReveal[id].shortest,row.proof.normal.path.length);
 assert.deepEqual(learningTrialReveal[id].path,row.proof.normal.path);
}
assert.equal(verifyTrial(data).length,10);
console.log('4x4 selected stages: all ten re-proved, UI catalogue matches');

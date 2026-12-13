import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyTrial} from './joint-exact.mjs';
import {geometryMetrics,shortestRouteMetrics} from './quality-audit.mjs';
import {assessBlockFirst} from './block-first-policy.mjs';
import {learningTrialStages,learningTrialReveal} from '../layered-test/learning-trial-b2.mjs';
const data=JSON.parse(readFileSync(new URL('./joint-trials/4x4-dense-selected.json',import.meta.url),'utf8')).selected;
assert.equal(data.length,10);assert.equal(new Set(data.map(x=>x.id)).size,10);
for(const row of data){
 const ui=learningTrialStages.find(s=>s.id===row.id),{name,id,natural,learningTrial,...stage}=ui;
 assert.deepEqual(stage,row.stage);assert.ok(natural&&learningTrial);
 const shortest=row.proof.normal.path.length;
 assert.equal(learningTrialReveal[id].shortest,shortest);assert.deepEqual(learningTrialReveal[id].path,row.proof.normal.path);
 const route=shortestRouteMetrics(stage,shortest,60000);
 assert.equal(route.status,'solved');assert.equal(route.depth,shortest);assert.equal(route.minimumSlides,row.audit.route.minimumSlides);
 assert.deepEqual(geometryMetrics(stage),row.audit.geometry);
 assert.ok(shortest>=8&&route.minimumSlides>=4&&row.review.essential>=2);
 assert.ok(assessBlockFirst({...row.audit,route}).accepted);
}
assert.equal(verifyTrial(data).length,10);
console.log('Dense trial 10: JS shortest, required effects, minimum slides, stored counterfactual screening, UI catalogue verified');

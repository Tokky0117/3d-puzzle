import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {certify} from './joint-exact.mjs';
import {shortestRouteMetrics} from './quality-audit.mjs';
import {learningTrialStages,learningTrialReveal} from '../layered-test/learning-trial-b3.mjs';
import {createTrialEngine} from '../layered-test/natural-trial.mjs';
const rows=JSON.parse(readFileSync(new URL('./joint-trials/4x4-b3-selected.json',import.meta.url),'utf8')).selected;
assert.equal(rows.length,9);assert.equal(learningTrialStages.length,9);
const E=createTrialEngine();
for(const row of rows){
 const {id,name,natural,learningTrial,...stage}=learningTrialStages.find(s=>s.id===row.id);
 assert.ok(natural&&learningTrial);assert.deepEqual(stage,row.stage);
 const p=learningTrialReveal[id],d=p.shortest;
 assert.deepEqual(p.path,row.proof.normal.path);assert.equal(d,p.path.length);
 assert.equal(certify(stage,row.required,d,60000).status,'certified');
 assert.deepEqual(shortestRouteMetrics(stage,d,60000,{perLayer:true}),row.audit.route);
 let state=E.initialFormal({natural:true,...stage});
 for(const a of p.path){const r=E.tryAct(state,a);assert.equal(r.status,'ok');state=r.state;}
 assert.ok(state.clear);assert.equal(state.moves,d);
}
console.log('Third trial nine: exact JS proof and UI engine replay pass');

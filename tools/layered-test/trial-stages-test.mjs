import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {makeEngine,stages} from './engine.mjs';
import {trialStages} from './trial-stages.mjs';
const E=makeEngine(),read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ids=new Set(),rows=[];
assert.equal(trialStages.length,13);
for(const stage of trialStages){
  assert.ok(!ids.has(stage.id));ids.add(stage.id);
  const c=JSON.parse(read('../pc-solver/'+stage.id+'.json'));
  assert.equal(c.status,'candidate');
  assert.equal(c.shortest,c.witness.length);
  if(stage.waterEnabled){
    assert.equal(c.normal.status,'solved');assert.equal(c.normal.shortest,c.shortest);
    assert.equal(c.water_necessity,'all_solutions');assert.equal(c.rise_necessity,'all_solutions');
    assert.equal(c.strict_audit.status,'pass');
  }else assert.equal(c.proof,'dry-unique-entry-v1');
  const {name,id,...geometry}=stage,{name:sourceName,...sourceGeometry}=c.stage;
  assert.deepEqual(geometry,sourceGeometry,'trial geometry differs from certificate '+id);
  assert.ok(!('witness' in stage)&&!('shortest' in stage));
  let s=E.initialFormal(stage),falls=0,rises=0,water=0;
  for(const a of c.witness){
    assert.ok(!s.clear,'early clear');
    const r=E.tryAct(s,a);assert.equal(r.status,'ok',id+' illegal stored action');
    if(a.kind==='insert')water++;
    for(const f of r.frames){if(f.kind==='fall')falls++;if(f.kind==='rise')rises++;}
    s=r.state;
  }
  assert.ok(s.clear,id+' replay failed');assert.equal(s.moves,c.shortest);
  if(stage.waterEnabled){assert.equal(water,c.water_inserts);assert.equal(rises,c.rises);}
  rows.push({id,n:stage.n,layers:stage.layers.length,shortest:c.shortest,water,falls,rises});
}
const html=read('index.html'),sw=read('sw.js');
assert.ok(html.includes('const rawStages=[...legacyStages,...trialStages,...iceStages,...initialWaterStages,...certifiedSpecialStages,...naturalTrialStages,...learningTrialStages]'));
assert.ok(html.includes("get('stage')"));
assert.ok(html.includes('learningCatalogue?'));assert.ok(html.includes('id="targetmoves"'));
assert.ok(sw.includes("'trial-stages.mjs'"));
assert.ok(stages.length>=15);
console.log(JSON.stringify({status:'pass',trialCount:rows.length,legacyCount:stages.length,rows},null,2));

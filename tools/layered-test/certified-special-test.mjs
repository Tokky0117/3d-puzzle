import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeEngine} from './engine.mjs';
import {certifiedSpecialStages as stages,certifiedSpecialShortest as shortest} from './certified-special-stages.mjs';
import {trialStages} from './trial-stages.mjs';
import {replayCheckpoint} from './trial-aids.mjs';
import {createDiscoveryStore,floorPoint} from './hole-discovery.mjs';
import {thresholds,rateClear} from './trial-progress.mjs';
const E=makeEngine(),read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const manifest=read('../pc-solver/certified-special-catalogue.json');
assert.equal(manifest.schema,1);assert.equal(stages.length,21);assert.equal(manifest.entries.length,stages.length);
const audit=read('../pc-solver/variable-hole-audit-v1.json');
const ids=new Set(trialStages.map(s=>s.id));let actions=0,frames=0,water=0,ice=0,compound=0;
for(const [i,entry] of manifest.entries.entries()){
 const stage=stages[i];assert.equal(stage.id,entry.id);assert.ok(!ids.has(stage.id));ids.add(stage.id);
 const c=read('../pc-solver/'+entry.file).candidates[entry.index];
 const {name,id,...geometry}=stage,{name:sourceName,...source}=c.stage;
 assert.deepEqual(geometry,source);assert.equal(shortest[id],c.shortest);assert.equal(c.shortest,c.witness.length);
 assert.equal(stage.waterEnabled,false);
 const hasWater=!!stage.initialWaters?.length,hasIce=stage.layers.some(l=>l.blocks.some(b=>b.ice));
 if(hasWater){assert.equal(c.strict_hole_audit,'pass');assert.equal(c.audit.status,'pass');}
 else{const proof=audit.rows.find(r=>r.stage.name===sourceName);assert.equal(proof.status,'pass');assert.equal(c.without_break.status,'unsolvable');}
 if(hasIce&&hasWater){assert.equal(c.without_break.status,'unsolvable');compound++;}
 else if(hasWater)water++;else if(hasIce)ice++;
 let s=E.initialFormal(stage),last=s;const discovery=createDiscoveryStore(null,[stage]);discovery.observe(id,s);
 for(const a of c.witness){
  assert.notEqual(a.kind,'insert');assert.ok(!s.clear);assert.ok(!E.actions(s).some(a=>a.kind==='insert'));
  const r=E.tryAct(s,a);assert.equal(r.status,'ok',id);last=s;
  if(a.kind==='rotate')r.state.layers[a.z].woodTurn=((s.layers[a.z].woodTurn||0)+a.d+4)%4;
  s=r.state;for(const [z,l] of s.layers.entries())assert.deepEqual(l.holes.map(p=>floorPoint(s.n,p,l.woodTurn||0).join(',')).sort(),stage.layers[z].holes.map(String).sort());
  discovery.observe(id,s);actions++;frames+=r.frames.length;
 }
 assert.ok(s.clear);assert.equal(s.moves,c.shortest);assert.equal(rateClear(id,s.moves),3);assert.equal(thresholds(id).shortest,c.shortest);
 const checkpoint=replayCheckpoint(E,stage,c.witness.slice(0,-1));assert.ok(checkpoint);assert.deepEqual(checkpoint.state,last);
 const sol=E.solve(E.initialFormal(stage),30000);assert.equal(sol.status,'solved',id);assert.equal(sol.path.length,c.shortest,id);
}
assert.deepEqual({water,ice,compound},{water:15,ice:1,compound:5});
console.log(JSON.stringify({status:'pass',stages:stages.length,water,ice,compound,actions,frames}));

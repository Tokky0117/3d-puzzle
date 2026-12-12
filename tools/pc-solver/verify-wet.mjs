import {readFileSync} from 'node:fs';
import {makeEngine} from '../layered-test/engine.mjs';
import {generator} from '../layered-test/generator.mjs';
import {strict as assert} from 'node:assert';
const E=makeEngine(),data=JSON.parse(readFileSync(process.argv[2],'utf8'));
function check(stage,report){
  const path=report.witness;
  if(!Array.isArray(path))throw Error('missing witness');
  let s=E.initial(stage),rises=0,water=0;
  for(const a of path){
    if(a.kind==='insert')water++;
    const r=E.act(s,a);assert.ok(r,'illegal Rust witness');
    rises+=r.frames.filter(f=>f.kind==='rise').length;s=r.state;
  }
  assert.equal(s.clear,true);
  assert.equal(path.length,report.normal.shortest);
  assert.equal(water,report.water_inserts);assert.equal(rises,report.rises);
  if(report.water_necessity==='all_solutions')assert.equal(report.without_water.status,'unsolvable');
  if(report.rise_necessity==='all_solutions')assert.equal(report.without_rise.status,'unsolvable');
  const audit=generator.audit(stage,path);
  assert.equal(audit.clear,true);
  const quality={holeCount:audit.holeCount,ballHoles:audit.ballHoles,waterHoles:audit.waterHoles,
    supportedHoles:audit.supportedHoles,unusedByBall:audit.unusedByBall,
    allHolesUsed:audit.allHolesUsed,strictWitness:audit.allHolesUsed&&audit.supportedHoles.length<=1};
  console.log('Hole audit (one shortest path only)',JSON.stringify(quality));
  console.log(stage.name,path.length,'moves',water,'water',rises,'rises',report.water_necessity,report.rise_necessity);
}
if(data.rows){for(const row of data.rows){assert.equal(row.report.status,'solved');check(row.stage,row.report);}}
else if(data.status==='candidate'||data.status==='pending'){check(data.stage,data);}
else{assert.equal(data.status,'no-candidate');console.log('no candidate within bounds');}

for(const p of data.pending??[]){
  assert.ok(p.rise_necessity==='unknown'||p.strict_audit?.status!=='pass');check(p.stage,p);
}
for(const p of data.witness_only??[]){
  assert.equal(p.shortest,null);assert.equal(p.witness.length,p.verifiedMoves);
  const d=generator.audit(p.stage,p.witness);assert.equal(d.clear,true);
  assert.equal(d.counts.insert,p.water_inserts);assert.equal(d.counts.rise,p.rises);
  console.log('JS verified non-optimality-certified witness',p.seed,p.verifiedMoves);
}

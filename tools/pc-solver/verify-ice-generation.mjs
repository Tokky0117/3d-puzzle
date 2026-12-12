import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {makeEngine} from '../layered-test/engine.mjs';
const E=makeEngine(),report=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.ok(['no-candidate','experimental-candidates'].includes(report.status));
assert.equal(report.status==='no-candidate',report.candidates.length===0);
for(const c of report.candidates){
 assert.equal(c.normal.status,'solved');assert.equal(c.shortest,c.witness.length);
 assert.equal(c.without_break.status,'unsolvable');
 assert.equal(c.strict_hole_audit,'not-run');
 let state=E.initialFormal(c.stage),breaks=0,falls=0,rises=0,water=0;
 for(const a of c.witness){
  assert.ok(!state.clear);const r=E.tryAct(state,a);assert.equal(r.status,'ok');
  for(const f of r.frames){if(f.kind==='ice-break')breaks++;if(f.kind==='fall')falls++;if(f.kind==='rise')rises++;}
  if(a.kind==='insert')water++;state=r.state;
 }
 assert.ok(state.clear);assert.equal(state.moves,c.shortest);
 assert.ok(breaks>0);assert.deepEqual([breaks,falls,rises,water],[c.breaks,c.falls,c.rises,c.water_inserts]);
 if(report.mode==='wet'){
  assert.equal(c.without_water.status,'unsolvable');assert.equal(c.without_rise.status,'unsolvable');
  assert.ok(water>0&&rises>0);
 }
}
console.log('Ice candidate witness replay:',report.candidates.length,'passed; strict hole audit not run');

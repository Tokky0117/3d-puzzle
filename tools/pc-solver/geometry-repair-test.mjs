import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {geometryProposals} from './geometry-repair.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {shortestRouteMetrics} from './quality-audit.mjs';
import {certify} from './joint-exact.mjs';
const read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const water=read('4x4-layer-openings-effect-v1.json').rows.flatMap(r=>r.proofs).find(p=>p.status==='accepted');
const normal=read('4x4-dense-selected.json').selected[9];
const game=createNaturalGame();
for(const run of read('4x4-geometry-repair-v1.json').runs){
 const source=run.id==='water'?water:normal;
 const pool=geometryProposals(source.stage,source.proof.normal?.path??source.proof.path,run.report.settings.z);
 assert.equal(pool.candidates.length,run.report.poolSize);
 assert.deepEqual(pool.trace,run.report.trace);
 for(const c of run.report.rows){
  const {id,stage,edit,replay,score}=c;
  assert.deepEqual(pool.candidates[id],{id,stage,edit,replay,score});
  const r=game.solve(game.initial(stage),run.report.settings.cap,{maxMoves:run.report.settings.maximum});
  assert.deepEqual(r,c.proof);
  if(c.route)assert.deepEqual(shortestRouteMetrics(stage,r.path.length,run.report.settings.cap,{perLayer:true}),c.route);
 }
 assert.equal(run.report.baseline.improved,0);assert.equal(run.report.directed.improved,0);
}
const joint=read('4x4-geometry-goal-joint-v1.json').rows.find(r=>r.group==='water'&&r.id===11);
for(const p of joint.results){
 assert.equal(p.proof.path.length,12);
 assert.deepEqual(shortestRouteMetrics(p.stage,12,7000,{perLayer:true}).layerSlides,[{z:0,minimum:2,maximum:2},{z:1,minimum:5,maximum:5}]);
 assert.equal(certify(p.stage,['rise'],12,7000).status,'counterexample');
}
console.log('Geometry candidates, shortest paths, layer bounds and water bypass counterexamples reproduced');

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ordinaryExitProfile,exitPositions} from './ordinary-exits.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const read=name=>JSON.parse(readFileSync(new URL('./joint-trials/'+name,import.meta.url),'utf8'));
const catalogue=['ordinary-assets-smoke-v1.json','ordinary-assets-008-019-v1.json','ordinary-assets-020-039-v1.json'].flatMap(f=>read(f).rows).flatMap(r=>r.assets);
const byId=new Map(catalogue.map(a=>[a.id,a])),sample=read('ordinary-exit-profiles-v1.json'),game=createNaturalGame();
assert.equal(catalogue.length,122);assert.equal(new Set(catalogue.map(a=>a.key)).size,122);
let solvedExits=0,differentCosts=0;
for(const row of sample.rows){
 const a=byId.get(row.id);assert.equal(a.quality.status,'accepted');
 const profile=ordinaryExitProfile(a.stage,sample.settings);
 assert.deepEqual(profile,row.profile);
 const solved=profile.exits.filter(e=>e.status==='solved');
 assert.equal(Math.min(...solved.map(e=>e.shortest)),a.shortest);
 if(new Set(solved.map(e=>e.shortest)).size>1)differentCosts++;
 for(const e of solved){
  let s=game.initial(a.stage);
  for(const move of e.path){const r=game.apply(s,move);assert.ok(r&&!r.state.failed);s=r.state;}
  assert.ok(s.clear);assert.deepEqual(s.ball.p,e.p);assert.equal(e.path.length,e.shortest);solvedExits++;
 }
}
assert.equal(sample.rows.length,14);assert.equal(solvedExits,31);assert.equal(differentCosts,11);
const tiny=ordinaryExitProfile(byId.get(sample.rows[0].id).stage,{cap:1,maxMoves:24});
assert.equal(tiny.status,'limit');assert.ok(tiny.exits.every(e=>e.status==='unknown-limit'));
assert.deepEqual(exitPositions({n:5,layers:[{holes:[[2,2]]}]}),[{p:[2,2],turns:[0,1,2,3]}]);
console.log('ordinary conditional exits: 14 profiles, 31 proven paths');

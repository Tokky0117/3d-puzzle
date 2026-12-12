import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {makeEngine,stages} from './engine.mjs';
import {makeEngine as makeLegacy} from './physics-reference-test-data.mjs';
import {trialStages} from './trial-stages.mjs';
import {iceStages} from './ice-stages.mjs';
import {stageWitness} from './test-stage-witness.mjs';
const old=makeLegacy(),now=makeEngine();let actions=0,frames=0,breaks=0,solves=0,water=0;
function compare(stage,path){
 let a=old.initial(stage),b=now.initial(stage);assert.deepEqual(b,a);
 for(const action of path){assert.deepEqual(now.actions(b),old.actions(a),stage.name+' legal actions');
  const x=old.tryAct(a,action),y=now.tryAct(b,action);assert.deepEqual(y,x,stage.name+' exact frames/state');
  actions++;if(y.status==='ok'){frames+=y.frames.length;breaks+=y.frames.filter(f=>f.kind==='ice-break').length;water+=y.frames.filter(f=>f.waterMoves.length>0||f.kind==='rise').length;a=x.state;b=y.state;}
 }
 return b;
}
for(const stage of stages){const result=stageWitness(old,stage);assert.equal(result.status,'solved');assert.ok(compare(stage,result.path).clear);}
for(const stage of trialStages){const r=JSON.parse(readFileSync(new URL('../pc-solver/'+stage.id+'.json',import.meta.url),'utf8'));assert.ok(compare(stage,r.witness).clear);}
const fixturePath=fileURLToPath(new URL('../pc-solver/ice-fixtures.mjs',import.meta.url));
const fixtures=JSON.parse(execFileSync(process.execPath,[fixturePath],{encoding:'utf8'})).cases;
for(const {stage,path,checkSolve} of fixtures){compare(stage,path);if(checkSolve){assert.deepEqual(now.solve(now.initial(stage),20000),old.solve(old.initial(stage),20000),stage.name+' search parity');solves++;}}
let seed=18273;const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
for(const stage of [...stages,...trialStages,...iceStages]){let s=old.initial(stage),path=[];for(let i=0;i<16&&!s.clear;i++){const aa=old.actions(s);if(!aa.length)break;const a=aa[rnd(aa.length)];path.push(a);const r=old.tryAct(s,a);if(r.status==='ok')s=r.state;}compare(stage,path);}
assert.ok(breaks>=5);assert.ok(water>0);assert.equal(fixtures.length,20);
const swText=readFileSync(new URL('./sw.js',import.meta.url),'utf8');assert.ok(swText.includes("'vendor/gamefactory/grid-physics.mjs'"));
console.log(JSON.stringify({status:'pass',actions,frames,breaks,water,solves,iceFixtures:fixtures.length,stages:stages.length+trialStages.length+iceStages.length}));

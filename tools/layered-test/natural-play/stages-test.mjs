import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from '../natural-game.mjs';
import {geometry} from '../gamefactory-graphics.mjs';
import {stages} from './stages.mjs';

const batches=JSON.parse(readFileSync(new URL('../natural-generated-stages.json',import.meta.url),'utf8'));
const game=createNaturalGame();
const graphics=geometry({natural:true});
assert.equal(new Set(stages.map(entry=>entry.id)).size,stages.length);
for(const {stage,batch,puzzle} of stages){
 const source=batches.find(group=>group.id===batch).stages[puzzle-1];
 assert.deepEqual(stage,source.stage);
 let state=game.initial(stage);
 for(const [view] of state.layers.entries()){
  const layer=graphics.layer(state,view,view);
  for(const mesh of [layer.mesh,layer.marks,layer.waterMesh])assert.ok(mesh.every(Number.isFinite));
 }
 for(const action of source.path){
  const result=game.apply(state,action);
  assert.ok(result&&!result.state.failed);
  state=result.state;
 }
 assert.ok(state.clear);
}
console.log('Natural play catalogue:',stages.length,'verified boards and winning paths');

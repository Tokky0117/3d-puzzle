import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {screen} from './ordinary-prune.mjs';

const game = createNaturalGame();
const fixture = {
  n:4, ball:{z:0,p:[1,1]},
  layers:[{holes:[[3,2]],blocks:[
    [[1,0],[2,0]], [[2,1]], [[1,2]], [[2,2]], [[0,3],[1,3],[2,3]]
  ].map(cells => ({cells,fixed:false}))}]
};

// Exhaustive official-rule BFS over state and moved mask, independent
// of the fixed-frame transitions, heuristic, and subset pruning.
function officialMinimum(stage, depth) {
  const root = game.initial(stage);
  let layer = [{state:root,mask:0}];
  for (let d = 1; d <= depth; d++) {
    const next = new Map(), goalCounts = [];
    for (const {state,mask} of layer) for (const action of game.actions(state)) {
      const child = game.apply(state,action).state;
      assert(!child.failed);
      const moved = action.kind === 'move' ? mask|(1<<action.i) : mask;
      if (child.clear) goalCounts.push(moved.toString(2).replaceAll('0','').length);
      else if (d < depth) next.set(game.key(child)+'/'+moved,{state:child,mask:moved});
    }
    if (goalCounts.length) {
      assert.equal(d,depth);
      return goalCounts.reduce((best,count) => Math.min(best,count),Infinity);
    }
    layer = next.values();
  }
  assert.fail('no clear at the proven depth');
}

const key = ordinaryBinaryKey(game.initial(fixture));
const proof = solveCompact(key,{heuristic:'support'});
assert.equal(proof.shortest,4);
const twoPieceRoute = [
  {kind:'move',z:0,i:0,d:3},
  {kind:'move',z:0,i:1,d:0},
  {kind:'rotate',z:0,d:1},
  {kind:'rotate',z:0,d:-1}
];
let state = game.initial(fixture);
for (const action of twoPieceRoute) state = game.apply(state,action).state;
assert(state.clear);
assert.equal(twoPieceRoute.length,proof.shortest);
assert.equal(new Set(twoPieceRoute.filter(a => a.kind === 'move').map(a => a.i)).size,2);
assert.equal(screen(fixture,4).essential.length,0);
assert.equal(officialMinimum(fixture,4),1);
assert.equal(screen(fixture,4,5000,false,{distinct:true}).minDistinct,1);
assert.equal(screen(fixture,4,1,false,{distinct:true}).reason,'state-limit');
assert.equal(screen(fixture,4,5000,false,{distinct:true,maskCap:1}).reason,'mask-limit');

const trial = JSON.parse(readFileSync(new URL('./joint-trials/ordinary-short-trial-v1.json',import.meta.url),'utf8'));
for (const {stage,shortest,id} of trial.pairs.flatMap(pair => pair.stages)) {
  const result = screen(stage,shortest,50000,false,{distinct:true});
  assert.equal(result.status,'solved',id);
  assert.equal(result.minDistinct,officialMinimum(stage,shortest),id);
}
console.log('Minimum distinct usage verified by official BFS for 13 boards.');

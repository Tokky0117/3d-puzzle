import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from './natural-game.mjs';
import {createTrialEngine,trialWindArrows} from './natural-trial.mjs';
import {naturalTrialStages} from './natural-trial-stages.mjs';
import {createProgressStore} from './trial-progress.mjs';

const batches=JSON.parse(readFileSync(new URL('./natural-generated-stages.json',import.meta.url),'utf8'));
const engine=createTrialEngine(),game=createNaturalGame();
const memory=new Map();
const storage={getItem:key=>memory.get(key)??null,setItem:(key,value)=>memory.set(key,value)};
const progress=createProgressStore(storage);
for(const stage of naturalTrialStages){
 const report=batches.find(group=>group.id===stage.source.batch).stages[stage.source.puzzle-1];
 const {n,layers,ball,waters,stones,winds}=stage;
 assert.deepEqual(JSON.parse(JSON.stringify({n,layers,ball,waters,stones,winds})),report.stage);
 let state=engine.initialFormal(stage);
 let reference=game.initial(report.stage);
 assert.equal(engine.legal(state,{kind:'insert',z:0,p:stage.layers[0].holes[0]}),false);
 for(const [i,a] of report.path.entries()){
  assert.equal(engine.legal(state,a),true);
  const result=engine.tryAct(state,a);
  const expected=game.apply(reference,a);
  assert.equal(result.status,'ok');
  assert.equal(result.frames[0].state.moves,i+1);
  assert.deepEqual(result.frames.slice(1).map(frame=>frame.kind),expected.events.map(event=>event.kind));
  assert.deepEqual(result.state.ball,expected.state.ball);
  assert.equal(result.state.clear,expected.state.clear);
  assert.equal(result.state.failed,expected.state.failed);
  assert.deepEqual(result.proofEvents,expected.proofEvents);
  state=result.state;
  reference=expected.state;
  if(stage.winds?.length)for(const arrow of trialWindArrows(state,state.ball.z))assert.equal(arrow.d.length,2);
 }
 assert.equal(state.clear,true);
 assert.equal(state.moves,stage.shortest);
 assert.equal(progress.clear(stage.id,state.moves).stars,3);
 const reopened=createProgressStore(storage).goals(stage.id);
 assert.equal(reopened.bestMoves,stage.shortest);
 assert.equal(reopened.star3,stage.shortest);
}

let frozen=engine.initialFormal(naturalTrialStages.find(stage=>stage.id==='natural-freeze-wind-1'));
const rotation={kind:'rotate',z:0,d:1};
frozen=engine.act(engine.act(frozen,rotation).state,rotation).state;
assert.equal(frozen.failed,true);
assert.equal(engine.legal(frozen,rotation),false);
assert.equal(engine.act(frozen,rotation),null);
console.log('Natural integration:',naturalTrialStages.length,'verified walks, saved stars and terminal lock');

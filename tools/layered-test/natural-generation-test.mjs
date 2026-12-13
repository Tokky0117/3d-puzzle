import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from './natural-game.mjs';
import {generateNaturalStages} from './natural-generate.mjs';

const game=createNaturalGame();
const batches=JSON.parse(readFileSync(new URL('./natural-generated-stages.json',import.meta.url),'utf8'));
const cases=[];

function verify(state,cap,{avoidEvent,maxMoves}={}){
 const root=game.initial(state);
 const result=game.solve(root,cap,{avoidEvent,maxMoves});
 const {path,status}=result;
 const events=[];
 const proofEvents=[];
 let current=root;
 for(const action of path){
  const next=game.apply(current,action);
  assert.ok(next&&!next.state.failed);
  current=next.state;
  events.push(next.events.map(event=>event.kind));
  proofEvents.push(next.proofEvents);
 }
 if(status==='solved')assert.equal(current.clear,true);
 const allEvents=[...events.flat(),...proofEvents.flat()];
 if(avoidEvent)assert.ok(!allEvents.includes(avoidEvent));
 cases.push({request:{state,cap,avoidEvent,maxMoves,actions:path},expected:{...result,events,proofEvents}});
 return {...result,events:allEvents};
}

let stageCount=0;
let proofCount=0;
for(const {id,...batch} of batches){
 assert.deepEqual(generateNaturalStages(batch.options),batch,id+' reproducibility');
 assert.equal(batch.stages.length,batch.options.count,id+' stage count');
 for(const {stage,shortest,path,search,proofs} of batch.stages){
  stageCount++;
  const solved=verify(stage,batch.options.cap);
  assert.equal(solved.status,'solved');
  assert.equal(solved.path.length,shortest);
  assert.deepEqual(solved.path,path);
  assert.equal(solved.visited,search.visited);
  assert.equal(solved.expanded,search.expanded);
  assert.deepEqual(proofs.map(proof=>proof.event),batch.options.required);
  for(const {event,maxMoves,without} of proofs){
   proofCount++;
   if(event==='cave-exit'){
    const {z,p}=stage.ball;
    assert.ok(!stage.layers[z].caves?.some(cave=>cave.cells.some(cell=>String(cell.p)===String(p))));
   }
   assert.ok(solved.events.includes(event));
   assert.equal(maxMoves,shortest);
   const restricted=verify(stage,batch.options.cap,{avoidEvent:event,maxMoves});
   assert.equal(restricted.status,'no-solution-within-depth');
   assert.equal(restricted.visited,without.visited);
   assert.equal(restricted.expanded,without.expanded);
  }
 }
}

function iceAlternatives(ball,ice,block){
 return {n:3,ball:{z:0,p:ball},layers:[{holes:[[0,0]],blocks:[
  {fixed:true,ice:true,cells:[ice]}, {fixed:false,cells:[block]},
 ]}]};
}

const longer=iceAlternatives([1,2],[1,0],[0,2]);
const shortest=verify(longer,150);
assert.equal(shortest.path.length,3);
assert.ok(shortest.events.includes('ice-break'));
const avoidance={avoidEvent:'ice-break',maxMoves:3};
assert.equal(verify(longer,150,avoidance).status,'no-solution-within-depth');
assert.equal(verify(longer,150,{...avoidance,maxMoves:4}).path.length,4);
assert.equal(verify(longer,1,avoidance).status,'limit');

const ties=iceAlternatives([2,2],[2,0],[1,2]);
assert.ok(verify(ties,150).events.includes('ice-break'));
const equal=verify(ties,150,avoidance);
assert.equal(equal.status,'solved');
assert.equal(equal.path.length,3);

const binary=process.argv[2];
if(binary){
 const run=spawnSync(binary,['game'],{
  input:JSON.stringify(cases.map(test=>test.request)),
  encoding:'utf8',
 });
 if(run.error||run.status!==0)throw Error(String(run.error??run.stderr));
 const results=JSON.parse(run.stdout);
 assert.equal(results.length,cases.length);
 for(const [i,result] of results.entries()){
  assert.ok(result.Ok,JSON.stringify(result));
  const {status,path,visited,expanded,replay}=result.Ok;
  assert.deepEqual({
   status,path,visited,expanded,
   events:replay.map(step=>step.events),
   proofEvents:replay.map(step=>step.proofEvents??[]),
  },cases[i].expected);
  if(status==='solved')assert.equal(replay.at(-1).state.clear,true);
 }
}
console.log('Natural generation:',stageCount,'stages;',proofCount,'shortest-path proofs;',cases.length,'searches'+(binary?' matched Rust':''));

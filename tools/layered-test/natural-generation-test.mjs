import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from './natural-game.mjs';
import {generateNaturalStages} from './natural-generate.mjs';
import {largeBoardFixture} from './natural-game-test.mjs';

const game=createNaturalGame();
const batches=JSON.parse(readFileSync(new URL('./natural-generated-stages.json',import.meta.url),'utf8'));
const cases=[];

function verify(state,cap,{avoidEvent,maxMoves}={}){
 const root=game.initial(state);
 assert.equal(game.key(root),game.legacyKey(root),'root canonical key');
 const result=game.solve(root,cap,{avoidEvent,maxMoves});
 const {path,status}=result;
 const events=[];
 const proofEvents=[];
 let current=root;
 for(const action of path){
  const next=game.apply(current,action);
  assert.ok(next&&!next.state.failed);
  current=next.state;
  assert.equal(game.key(current),game.legacyKey(current),'replay canonical key');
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
 if(id==='gated-elbow-3'){
  const {stage,path,shortest}=batch.stages[0];
  assert.equal(shortest,13);
  assert.equal(path.filter(a=>a.kind==='move').length,8);
  assert.equal(new Set(path.filter(a=>a.kind==='move').map(a=>a.z)).size,2);
  assert.ok(stage.layers.slice(0,2).every(l=>l.blocks.some(b=>!b.fixed&&b.cells.length===3)&&l.blocks.some(b=>b.fixed)));
 }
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

// Experimental scale generation: never relax the production three-layer default.
// Each workload runs in a fresh process for independently measured peak RSS.
assert.throws(()=>generateNaturalStages({depth:4}),/invalid natural stage generator options/);
assert.throws(()=>generateNaturalStages({depth:6,experimentalDepth:true}),/invalid natural stage generator options/);
assert.throws(()=>generateNaturalStages({depth:4,experimentalDepth:'true'}),/invalid natural stage generator options/);

const generatorUrl=new URL('./natural-generate.mjs',import.meta.url).href;
const generationWorker=`
 import {performance} from 'node:perf_hooks';
 import {generateNaturalStages} from ${JSON.stringify(generatorUrl)};
 const start=performance.now();
 const batch=generateNaturalStages(JSON.parse(process.argv[1]));
 console.log(JSON.stringify({batch,ms:Math.round(performance.now()-start),
  peakRssMiB:Math.round(process.resourceUsage().maxRSS/1024)}));
`;
const scaleCases=[
 {n:6,depth:3,cap:6000},
 {n:8,depth:4,cap:8000,experimentalDepth:true},
 {n:12,depth:5,cap:12000,experimentalDepth:true},
];
let largestCertifiedStage;
for(const options of scaleCases){
 const run=spawnSync(process.execPath,['--input-type=module','-e',generationWorker,JSON.stringify({
  seed:24,required:['ice-break'],attempts:3,count:1,minMoves:3,maxMoves:20,
  movableSize:1,layout:'covered-exit',...options,
 })],{encoding:'utf8',maxBuffer:16*1024*1024});
 if(run.error||run.status!==0)throw Error(String(run.error??run.stderr));
 const {batch,ms,peakRssMiB}=JSON.parse(run.stdout);
 const {stats,stages}=batch;
 const rejected=Object.entries(stats).filter(([key])=>key!=='attempted').reduce((sum,[,v])=>sum+v,0);
 assert.equal(stats.attempted,rejected+stages.length);
 // These fixed-seed covered-exit workloads were certified in the scale baseline.
 assert.equal(stages.length,batch.options.count,'scale generation regression '+options.n+'x'+options.depth);
 if(options.depth===5)largestCertifiedStage=stages[0].stage;
 for(const {stage,shortest,path,proofs} of stages){
  assert.equal(stage.layers.length,options.depth);
  assert.equal(stage.n,options.n);
  const solved=verify(stage,options.cap);
  assert.equal(solved.status,'solved');
  assert.equal(solved.path.length,shortest);
  assert.deepEqual(solved.path,path);
  assert.ok(solved.events.includes('ice-break'));
  assert.deepEqual(proofs.map(p=>p.event),['ice-break']);
  for(const {event,maxMoves,without} of proofs){
   assert.equal(maxMoves,shortest);
   const restricted=verify(stage,options.cap,{avoidEvent:event,maxMoves});
   assert.equal(restricted.status,'no-solution-within-depth');
   assert.deepEqual({status:restricted.status,visited:restricted.visited,expanded:restricted.expanded},without);
   proofCount++;
  }
  stageCount++;
 }
 console.log('Natural scale generation:',JSON.stringify({
  ...options,stats,accepted:stages.length,
  stages:stages.map(({shortest,search,proofs})=>({shortest,search,proofs})),
  ms,peakRssMiB,
 }));
 // Exploratory batches may be empty, but these baseline fixtures must remain certified.
}

// Bounded exploratory matrix. A zero-yield batch is reported, never
// promoted as a certified stage. The original fixed-seed scale tests remain strict.
assert.throws(()=>generateNaturalStages({n:4,depth:2,layout:'guided-compound',required:['ice-break']}),/invalid natural stage generator options/);
assert.throws(()=>generateNaturalStages({n:3,depth:2,layout:'guided-compound',required:['ice-break','wind']}),/invalid natural stage generator options/);
assert.throws(()=>generateNaturalStages({n:6,depth:3,layout:'guided-compound',required:['ice-break','wind'],coveredLayers:3}),/invalid natural stage generator options/);
assert.throws(()=>generateNaturalStages({diagnostics:'true'}),/invalid natural stage generator options/);
assert.throws(()=>generateNaturalStages({movableSize:3}),/invalid natural stage generator options/);
assert.throws(()=>generateNaturalStages({n:5,depth:3,movableSize:3,layout:'guided-compound',required:['ice-break','wind','cave-exit']}),/invalid natural stage generator options/);
const knownBatch=batches.find(b=>b.id==='ice-wind');
const diagnosticBatch=generateNaturalStages({...knownBatch.options,diagnostics:true});
assert.deepEqual(diagnosticBatch.stats,knownBatch.stats);
assert.deepEqual(diagnosticBatch.stages,knownBatch.stages);
for(const event of knownBatch.options.required)assert.ok(diagnosticBatch.diagnostic[event].proved>=knownBatch.stages.length);
const compoundCases=[
 {id:'scatter-6x3-ice-wind',n:6,depth:3,cap:8000,attempts:6,layout:'scatter',required:['ice-break','wind'],movableSize:2},
 {id:'guided-6x3-ice-wind',n:6,depth:3,cap:8000,attempts:4,layout:'guided-compound',required:['ice-break','wind'],movableSize:1},
 {id:'guided-8x4-ice-wind',n:8,depth:4,cap:12000,attempts:4,layout:'guided-compound',required:['ice-break','wind'],movableSize:1},
 {id:'guided-12x5-ice-wind',n:12,depth:5,cap:24000,attempts:3,layout:'guided-compound',required:['ice-break','wind'],movableSize:1},
 {id:'guided-6x3-cave-ice-wind',n:6,depth:3,cap:12000,attempts:4,layout:'guided-compound',required:['ice-break','wind','cave-exit'],movableSize:2},
 {id:'gated-6x3-ice-wind',n:6,depth:3,cap:16000,attempts:3,layout:'guided-compound',required:['ice-break','wind'],movableSize:1,coveredLayers:2},
 {id:'gated-8x4-ice-wind',n:8,depth:4,cap:24000,attempts:2,layout:'guided-compound',required:['ice-break','wind'],movableSize:1,coveredLayers:2},
];
for(const {id,...options} of compoundCases){
 const run=spawnSync(process.execPath,['--input-type=module','-e',generationWorker,JSON.stringify({
  seed:24,count:1,minMoves:5,maxMoves:24,experimentalDepth:options.depth>3,diagnostics:true,...options,
 })],{encoding:'utf8',maxBuffer:16*1024*1024,timeout:180000});
 if(run.error||run.status!==0)throw Error(id+': '+String(run.error??run.stderr));
 const {batch,ms,peakRssMiB}=JSON.parse(run.stdout);
 const {stats,stages}=batch;
 const rejected=Object.entries(stats).filter(([key])=>key!=='attempted').reduce((sum,[,v])=>sum+v,0);
 assert.equal(stats.attempted,rejected+stages.length,id+' accounting');
 assert.ok(stats.attempted<=options.attempts);
 const diagnostic=batch.diagnostic;
 assert.deepEqual(Object.keys(diagnostic),options.required);
 assert.equal(Object.values(diagnostic).reduce((sum,d)=>sum+d.proofLimit,0),stats.proofLimit);
 for(const d of Object.values(diagnostic))assert.ok(d.proved>=stages.length);
 for(const {stage,shortest,path,search,proofs} of stages){
  assert.equal(stage.layers.length,options.depth);
  assert.equal(stage.n,options.n);
  if(options.coveredLayers)for(let z=0;z<options.coveredLayers;z++){
   assert.ok(stage.layers[z].blocks.some(b=>!b.fixed&&b.cells.some(p=>stage.layers[z].holes.some(h=>String(p)===String(h)))));
  }
  const solved=verify(stage,options.cap);
  assert.deepEqual({status:solved.status,visited:solved.visited,expanded:solved.expanded},search);
  assert.equal(solved.status,'solved');
  assert.equal(solved.path.length,shortest);
  assert.deepEqual(solved.path,path);
  assert.deepEqual(proofs.map(p=>p.event),options.required);
  for(const {event,maxMoves,without} of proofs){
   assert.ok(solved.events.includes(event));
   assert.equal(maxMoves,shortest);
   const restricted=verify(stage,options.cap,{avoidEvent:event,maxMoves});
   assert.equal(restricted.status,'no-solution-within-depth');
   assert.deepEqual({status:restricted.status,visited:restricted.visited,expanded:restricted.expanded},without);
   proofCount++;
  }
  stageCount++;
 }
 console.log('Natural compound generation:',JSON.stringify({id,options:batch.options,stats,diagnostic,accepted:stages.length,
  ms,peakRssMiB,stages:stages.map(({stage,shortest,path,search,proofs})=>({
   stage,shortest,path,search,proofs,quality:{
    movableBlocks:stage.layers.reduce((sum,l)=>sum+l.blocks.filter(b=>!b.fixed).length,0),
    fixedBlocks:stage.layers.reduce((sum,l)=>sum+l.blocks.filter(b=>b.fixed).length,0),
    caveCells:stage.layers.reduce((sum,l)=>sum+(l.caves??[]).reduce((a,c)=>a+c.cells.length,0),0),
    blockMoves:path.filter(a=>a.kind==='move').length,rotations:path.filter(a=>a.kind==='rotate').length,
   }
  }))}));
}

// Diagnose hot functions separately from the unprofiled generation timing.
const gameUrl=new URL('./natural-game.mjs',import.meta.url).href;
const physicsUrl=new URL('./natural-physics.mjs',import.meta.url).href;
const profileWorker=`
 import {Session} from 'node:inspector';
 import {performance} from 'node:perf_hooks';
 import {createNaturalGame} from ${JSON.stringify(gameUrl)};
 import {createNaturalPhysics} from ${JSON.stringify(physicsUrl)};
 const {state,cap,avoidEvent,maxMoves,keyMode,windCache}=JSON.parse(process.argv[1]);
 const game=createNaturalGame(createNaturalPhysics({windCache})),root=game.initial(state);
 const session=new Session();
 session.connect();
 const post=(method,params={})=>new Promise((resolve,reject)=>{
  session.post(method,params,(error,result)=>error?reject(error):resolve(result));
 });
 try {
  await post('Profiler.enable');
  await post('Profiler.setSamplingInterval',{interval:1000});
  await post('Profiler.start');
  const start=performance.now();
  const result=game.solve(root,cap,{avoidEvent,maxMoves,keyMode});
  const ms=Math.round(performance.now()-start);
  const peakRssMiB=Math.round(process.resourceUsage().maxRSS/1024);
  const {profile}=await post('Profiler.stop');
  const frames=new Map(profile.nodes.map(node=>[node.id,node.callFrame]));
  const times=new Map();
  for(let i=0;i<(profile.samples??[]).length;i++){
   const frame=frames.get(profile.samples[i]);
   if(!frame)continue;
   const file=frame.url.split('/').pop();
   const label=(frame.functionName||'(anonymous)')+(file?' '+file+':'+(frame.lineNumber+1):'');
   times.set(label,(times.get(label)??0)+(profile.timeDeltas?.[i]??0));
  }
  const total=[...times.values()].reduce((sum,value)=>sum+value,0);
  const hot=[...times.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12)
   .map(([functionName,us])=>({functionName,selfMs:Math.round(us/1000),
    sharePct:total?Math.round(us/total*1000)/10:0}));
  console.log(JSON.stringify({result,ms,peakRssMiB,hot,samples:profile.samples?.length??0}));
 }finally{session.disconnect();}
`;
const profileCases=[
 {name:'5-layer certified ice',state:largestCertifiedStage,cap:12000,expected:'solved',moves:12},
 {name:'5-layer ice avoidance',state:largestCertifiedStage,cap:12000,avoidEvent:'ice-break',maxMoves:12,expected:'no-solution-within-depth'},
 {name:'5-layer mixed fixture',state:largeBoardFixture(12,5,'mixed'),cap:5000,expected:'solved',moves:8},
 {name:'5-layer dense capped search',state:largeBoardFixture(12,5,'load'),cap:12000,expected:'limit'},
];
for(const {name,state,cap,avoidEvent,maxMoves,expected,moves} of profileCases){
 const reference=verify(state,cap,{avoidEvent,maxMoves});
 const {events,...referenceResult}=reference;
 const modes=[{keyMode:'legacy',windCache:false},{keyMode:'ordered',windCache:false}];
 if(name==='5-layer mixed fixture')modes.push({keyMode:'ordered',windCache:true});
 for(const {keyMode,windCache} of modes){
  const run=spawnSync(process.execPath,['--input-type=module','-e',profileWorker,JSON.stringify({state,cap,avoidEvent,maxMoves,keyMode,windCache})],
   {encoding:'utf8',maxBuffer:16*1024*1024});
  if(run.error||run.status!==0)throw Error(String(run.error??run.stderr));
  const {result,ms,peakRssMiB,hot,samples}=JSON.parse(run.stdout);
  assert.equal(result.status,expected,name);
  if(moves!==undefined)assert.equal(result.path.length,moves,name);
  assert.deepEqual(result,referenceResult,name+' '+keyMode+' windCache='+windCache+' preserves search');
  console.log('Natural search profile:',JSON.stringify({
   name,keyMode,windCache,cap,avoidEvent,maxMoves,status:result.status,moves:result.path.length,
   visited:result.visited,expanded:result.expanded,ms,peakRssMiB,samples,hot,
  }));
 }
}

// Exercise exact key strings for JSON metadata and different property orders,
// not just collision counts or shortest-path results.
const keyFixture=game.initial(largestCertifiedStage);
const reorder=x=>{
 if(!x||typeof x!=='object')return x;
 if(Array.isArray(x))return x.map(reorder);
 return Object.fromEntries(Object.keys(x).reverse().map(k=>[k,reorder(x[k])]));
};
keyFixture.layers[0].metadata=JSON.parse('{"z":null,"10":false,"2":[true,0,"あ"],"__proto__":{"a":1},"a":{"y":2,"x":1}}');
assert.equal(game.key(keyFixture),game.legacyKey(keyFixture));
assert.equal(game.key(keyFixture),game.key(reorder(keyFixture)));
assert.notEqual(game.key(keyFixture),game.key({...keyFixture,riseSupport:99}));

const binary=process.argv[2];
if(binary){
 const run=spawnSync(binary,['game'],{
  input:JSON.stringify(cases.map(test=>test.request)),
  encoding:'utf8',maxBuffer:16*1024*1024,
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

import {pathToFileURL} from 'node:url';
import {createNaturalGame,naturalProofEvents} from './natural-game.mjs';

function randomIndex(seed){
 let state=seed>>>0;
 return count=>{
  state=(Math.imul(state,1664525)+1013904223)>>>0;
  return Math.floor(state/4294967296*count);
 };
}

function makeCave(n,p,occupied,pick){
 const directions=[[0,-1],[1,0],[0,1],[-1,0]];
 const add=([x,y],[dx,dy])=>[x+dx,y+dy];
 const inside=point=>point.every(value=>value>=0&&value<n);
 const openingsFrom=point=>directions.filter(d=>inside(add(point,d)));
 const choices=openingsFrom(p);
 const first=choices[pick(choices.length)];
 if(pick(2)===0){
  const q=add(p,first);
  if(!occupied.has(String(q))){
   const reverse=directions.find(([dx,dy])=>dx===-first[0]&&dy===-first[1]);
   const entrances=choices.filter(d=>d!==first);
   const exits=openingsFrom(q).filter(d=>d!==reverse);
   return {cells:[
    {p,openings:[first,entrances[pick(entrances.length)]]},
    {p:q,openings:[reverse,exits[pick(exits.length)]]},
   ]};
  }
 }
 const second=choices.filter(d=>d!==first);
 return {cells:[{p,openings:[first,second[pick(second.length)]]}]};
}

function candidate({n,depth,required,movableSize,layout,coveredLayers=1},pick){
 if(layout==='covered-exit'){
  const layers=Array.from({length:depth},()=>({holes:[[n-1,0]],blocks:[]}));
  const topBlock={fixed:false,cells:[[n-1,0]]};
  if(movableSize===2)topBlock.cells.push(pick(2)?[n-2,0]:[n-1,1]);
  layers[0].blocks.push(topBlock);
  const exit=[pick(n),pick(2)];
  layers[depth-1]={holes:[exit],blocks:[{fixed:true,ice:true,cells:[exit]}]};
  return {n,layers,ball:{z:0,p:[0,n-1]}};
 }
 if(layout==='guided-compound'){
  // Start with a covered upper exit and a mandatory ice gate at the bottom.
  // A fixed world-space wind crosses the top row. Optionally place a tunnel
  // in its path; actual necessity is decided only by restricted BFS.
  const mirror=pick(2)===0;
  const x=value=>mirror?n-1-value:value;
  const p=(a,b)=>[x(a),b];
  const layers=Array.from({length:depth},()=>({holes:[p(n-1,0)],blocks:[]}));
  // Three-cell gates form an elbow around a fixed obstacle. This can
  // force additional preparation moves instead of simply shifting a tile.
  for(let z=0;z<coveredLayers;z++){
   const cells=[p(n-1,0)];
   if(movableSize>=2)cells.push(p(n-1,1));
   if(movableSize===3)cells.push(p(n-2,1));
   layers[z].blocks.push({fixed:false,cells});
   if(movableSize===3)layers[z].blocks.push({fixed:true,cells:[p(n-2,0)]});
  }
  if(required.includes('cave-exit')){
   const cx=1+pick(n-2);
   layers[0].caves=[{cells:[{p:p(cx,0),openings:[[-1,0],[1,0]]}]}];
  }
  const exit=p(pick(n),pick(2));
  layers[depth-1]={holes:[exit],blocks:[{fixed:true,ice:true,cells:[exit]}]};
  return {n,layers,ball:{z:0,p:p(0,n-1)},winds:[{p:p(0,0),d:[mirror?-1:1,0]}]};
 }
 const point=()=>[pick(n),pick(n)];
 const layers=Array.from({length:depth},()=>({holes:[point()],blocks:[]}));
 const state={n,layers,ball:{z:0,p:[pick(n),n-1]},waters:[],stones:[],winds:[]};
 const occupied=layers.map(()=>new Set());
 occupied[0].add(String(state.ball.p));
 function place(z,p){
  const cell=String(p);
  if(occupied[z].has(cell))return false;
  occupied[z].add(cell);
  return true;
 }
 function block(z,p,fixed,ice=false){
  if(place(z,p))layers[z].blocks.push({fixed,ice,cells:[p]});
 }
 if(required.includes('freeze')||required.includes('rise')){
  const z=required.includes('rise')?1:pick(depth);
  const p=[pick(n),n-1];
  if(place(z,p))state.waters.push({z,p,id:1});
 }
 const stoneRequired=required.includes('stone-break');
 if(stoneRequired||required.includes('ice-break')||required.includes('freeze')){
  block(pick(depth),point(),true,true);
  if(stoneRequired||pick(2)===0){
   const z=pick(depth),p=[pick(n),n-1];
   if(place(z,p))state.stones.push({z,p,id:1});
  }
 }
 if(required.includes('cave-exit')){
  const z=pick(depth),p=point();
  if(place(z,p)){
   const cave=makeCave(n,p,occupied[z],pick);
   for(const cell of cave.cells)occupied[z].add(String(cell.p));
   layers[z].caves=[cave];
  }
 }
 if(required.includes('wind')){
  const side=pick(2),y=pick(n);
  state.winds.push({p:[side?0:n-1,y],d:[side?1:-1,0]});
 }
 for(let z=0;z<depth;z++){
  const p=point();
  if(movableSize===1){
   block(z,p,false);
  }else{
   const [x,y]=p;
   const neighbors=[[x-1,y],[x+1,y],[x,y-1],[x,y+1]].filter(
    q=>q.every(value=>value>=0&&value<n)&&!occupied[z].has(String(q))
   );
   if(neighbors.length&&place(z,p)){
    const q=neighbors[pick(neighbors.length)];
    place(z,q);
    layers[z].blocks.push({fixed:false,cells:[p,q]});
   }
  }
  if(pick(2)===0)block(z,point(),true);
 }
 return state;
}

function replayEvents(game,root,path){
 let state=root;
 const kinds=new Set();
 for(const action of path){
  const next=game.apply(state,action);
  if(!next||next.state.failed)throw Error('invalid search witness');
  for(const event of next.events)kinds.add(event.kind);
  for(const event of next.proofEvents)kinds.add(event);
  state=next.state;
 }
 if(!state.clear)throw Error('search witness did not clear');
 return kinds;
}

function outcome({status,visited,expanded}){
 return {status,visited,expanded};
}

export function generateNaturalStages(input={}){
 const options={seed:1,n:3,depth:1,required:['ice-break'],attempts:2000,cap:2000,count:1,minMoves:3,maxMoves:12,movableSize:1,layout:'scatter',...input};
 const {seed,n,depth,required,attempts,cap,count,minMoves,maxMoves,movableSize,layout,coveredLayers=1,diagnostics=false}=options;
 if(![seed,n,depth,attempts,cap,count,minMoves,maxMoves].every(Number.isInteger)||
    seed<0||seed>0xffffffff||n<3||n>12||depth<1||depth>(options.experimentalDepth===true?5:3)||
    (options.experimentalDepth!==undefined&&typeof options.experimentalDepth!=='boolean')||attempts<1||cap<1||count<1||
    typeof diagnostics!=='boolean'||!Number.isInteger(coveredLayers)||coveredLayers<1||
    (layout==='guided-compound'?coveredLayers>=depth:coveredLayers!==1)||
    minMoves<1||maxMoves<minMoves||!([1,2].includes(movableSize)||(movableSize===3&&layout==='guided-compound'&&!required?.includes?.('cave-exit')))||!['scatter','covered-exit','guided-compound'].includes(layout)||
    !Array.isArray(required)||!required.length||
    new Set(required).size!==required.length||required.some(event=>!naturalProofEvents.includes(event))||
    (required.includes('rise')&&depth<2)||(layout==='covered-exit'&&(depth<2||required.length!==1||required[0]!=='ice-break'))||
    (layout==='guided-compound'&&(n<4||depth<2||!required.includes('ice-break')||!required.includes('wind')||
     required.some(event=>!['ice-break','wind','cave-exit'].includes(event))))){
  throw Error('invalid natural stage generator options');
 }
 const game=createNaturalGame(),pick=randomIndex(seed),seen=new Set();
 const stages=[],stats={attempted:0,invalid:0,duplicate:0,unsolvable:0,limit:0,moveRange:0,avoidable:0,proofLimit:0};
 const diagnostic=Object.fromEntries(required.map(event=>[event,{missingFromWitness:0,avoidableAtShortest:0,proofLimit:0,proved:0}]));
 for(let i=0;i<attempts&&stages.length<count;i++){
  stats.attempted++;
  const stage=candidate(options,pick);
  let root;
  try{root=game.initial(stage);}
  catch(error){
   if(error.message!=='unstable start')throw error;
   stats.invalid++;
   continue;
  }
  const identity=game.key(root);
  if(seen.has(identity)){stats.duplicate++;continue;}
  seen.add(identity);
  const solution=game.solve(root,cap);
  if(solution.status!=='solved'){stats[solution.status]++;continue;}
  const shortest=solution.path.length;
  if(shortest<minMoves||shortest>maxMoves){stats.moveRange++;continue;}
  const events=replayEvents(game,root,solution.path);
  const missing=required.filter(event=>!events.has(event));
  if(missing.length){for(const event of missing)diagnostic[event].missingFromWitness++;stats.avoidable++;continue;}
  const proofs=[];
  for(const event of required){
   const search=game.solve(root,cap,{avoidEvent:event,maxMoves:shortest});
   if(search.status!=='no-solution-within-depth'){
    stats[search.status==='limit'?'proofLimit':'avoidable']++;
    diagnostic[event][search.status==='limit'?'proofLimit':'avoidableAtShortest']++;
    break;
   }
   diagnostic[event].proved++;
   proofs.push({event,maxMoves:shortest,without:outcome(search)});
  }
  if(proofs.length===required.length){
   stages.push({stage,shortest,path:solution.path,search:outcome(solution),proofs});
  }
 }
 stages.sort((a,b)=>a.shortest-b.shortest);
 return {options,stats,stages,...(diagnostics?{diagnostic}: {})};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=generateNaturalStages(process.argv[2]?JSON.parse(process.argv[2]):{});
 console.log(JSON.stringify(result));
 if(result.stages.length<result.options.count)process.exitCode=1;
}

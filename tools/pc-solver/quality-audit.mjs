// Game-specific counterfactual and shortest-route diagnostics.
// A bounded result is not proof of absence. Deleting an object can invalidate
// the initial state; report that separately instead of crediting it as useful.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame();
const copy=x=>JSON.parse(JSON.stringify(x));
export function geometryMetrics(stage){
 const area=stage.n**2*stage.layers.length;
 const blocks=stage.layers.flatMap(l=>l.blocks);
 const movable=blocks.filter(b=>!b.fixed),fixed=blocks.filter(b=>b.fixed&&!b.ice),ice=blocks.filter(b=>b.ice);
 const cells=xs=>xs.reduce((a,b)=>a+b.cells.length,0);
 return {area,movablePieces:movable.length,fixedPieces:fixed.length,icePieces:ice.length,
  movableCells:cells(movable),fixedCells:cells(fixed),iceCells:cells(ice),
  movableDensity:cells(movable)/area,fixedDensity:cells(fixed)/area,
  fixedPieceFraction:fixed.length/(movable.length+fixed.length||1),
  layers:stage.layers.map(l=>({movableCells:cells(l.blocks.filter(b=>!b.fixed)),fixedCells:cells(l.blocks.filter(b=>b.fixed&&!b.ice))}))};
}
export function shortestRouteMetrics(stage,d,cap=60000,{perLayer=false}={}){
 const root=game.initial(stage),queue=[{s:root,depth:0,minMoves:0,maxMoves:0,parents:[],edges:[],...(perLayer?{layerMin:stage.layers.map(()=>0),layerMax:stage.layers.map(()=>0)}:{})}],seen=new Map([[game.key(root),0]]);
 let goalDepth=null,goals=[],expanded=0;
 for(let i=0;i<queue.length;i++){
  const node=queue[i];if(node.s.clear){goalDepth=node.depth;goals.push(i);continue;}
  if(node.depth>=d||goalDepth!==null&&node.depth>=goalDepth)continue;
  expanded++;
  for(const a of game.actions(node.s)){
   const r=game.apply(node.s,a);if(!r||r.state.failed)continue;
   const k=game.key(r.state),dep=node.depth+1,cost=a.kind==='move'?1:0;
   let j=seen.get(k);
   if(j===undefined){if(queue.length>=cap)return {status:'incomplete',visited:queue.length,expanded};j=queue.length;seen.set(k,j);queue.push({s:r.state,depth:dep,minMoves:Infinity,maxMoves:-Infinity,parents:[],edges:[],...(perLayer?{layerMin:stage.layers.map(()=>Infinity),layerMax:stage.layers.map(()=>-Infinity)}:{})});}
   const child=queue[j];if(child.depth!==dep)continue;
   child.minMoves=Math.min(child.minMoves,node.minMoves+cost);child.maxMoves=Math.max(child.maxMoves,node.maxMoves+cost);
   if(perLayer)for(let z=0;z<stage.layers.length;z++){const c=cost&&a.z===z?1:0;child.layerMin[z]=Math.min(child.layerMin[z],node.layerMin[z]+c);child.layerMax[z]=Math.max(child.layerMax[z],node.layerMax[z]+c);}
   child.parents.push(i);node.edges.push({to:j,action:a});
  }
 }
 if(goalDepth===null)return {status:'no-solution-within-depth',visited:queue.length,expanded};
 const optimal=new Set(goals);
 for(let i=queue.length-1;i>=0;i--)if(optimal.has(i))for(const p of queue[i].parents)optimal.add(p);
 let choices=0,forced=0;
 for(const i of optimal){const n=queue[i];if(n.s.clear)continue;
  const k=n.edges.filter(e=>optimal.has(e.to)).length;if(k>1)choices++;else forced++;}
 return {status:'solved',depth:goalDepth,visited:queue.length,expanded,
  minimumSlides:Math.min(...goals.map(i=>queue[i].minMoves)),
  maximumSlides:Math.max(...goals.map(i=>queue[i].maxMoves)),
  optimalBranchStates:choices,optimalForcedStates:forced,
  rootOptimalActions:queue[0].edges.filter(e=>optimal.has(e.to)).map(e=>e.action),
  ...(perLayer?{layerSlides:stage.layers.map((_,z)=>({z,minimum:Math.min(...goals.map(i=>queue[i].layerMin[z])),maximum:Math.max(...goals.map(i=>queue[i].layerMax[z]))}))}:{})};
}
function compare(variant,d,cap){
 let root;try{root=game.initial(variant);}catch{return {status:'invalid-initial'};}
 const r=game.solve(root,cap,{maxMoves:d});
 if(r.status==='solved')return {status:r.path.length<d?'shorter':'same-length',shortest:r.path.length,visited:r.visited};
 if(r.status==='no-solution-within-depth')return {status:'longer-or-unsolvable',visited:r.visited};
 return {status:'unknown',visited:r.visited};
}
export function ablationMetrics(stage,d,cap=60000){
 const objects=[];
 for(const [z,l] of stage.layers.entries()){
  for(const [i,b] of l.blocks.entries()){
   const removed=copy(stage);removed.layers[z].blocks.splice(i,1);
   const deletion=compare(removed,d,cap);
   let immobilized=null;
   if(!b.fixed){const fixed=copy(stage);fixed.layers[z].blocks[i].fixed=true;immobilized=compare(fixed,d,cap);}
   objects.push({kind:b.ice?'ice':b.fixed?'fixed':'movable',z,i,cells:b.cells.length,deletion,immobilized});
  }
  for(const [i,c] of (l.caves??[]).entries()){
   const empty=copy(stage);empty.layers[z].caves.splice(i,1);
   const fixed=copy(empty);fixed.layers[z].blocks.push({fixed:true,cells:c.cells.map(x=>x.p)});
   objects.push({kind:'cave',z,i,deletion:compare(empty,d,cap),ordinaryReplacement:compare(fixed,d,cap)});
  }
 }
 for(const field of ['waters','stones'])for(const [i,o] of stage[field].entries()){
  const removed=copy(stage);removed[field].splice(i,1);
  objects.push({kind:field==='waters'?'water':'stone',z:o.z,i,deletion:compare(removed,d,cap)});
 }
 return {scope:'single-object counterfactual at original shortest horizon; equal length is not behavioral equivalence',objects};
}
export function qualityAudit(stage,d,cap=60000){return {geometry:geometryMetrics(stage),route:shortestRouteMetrics(stage,d,cap),ablation:ablationMetrics(stage,d,cap)};}

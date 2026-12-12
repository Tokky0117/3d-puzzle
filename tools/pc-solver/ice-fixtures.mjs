import {makeEngine} from '../layered-test/engine.mjs';
import {iceStages} from '../layered-test/ice-stages.mjs';
const E=makeEngine(),cases=[],rotate=(d,z=0)=>({kind:'rotate',z,d}),move=(i,d,z=0)=>({kind:'move',z,i,d});
const [a,b,c]=iceStages;
function add(stage,path,checkSolve=false){cases.push({stage,path,checkSolve});}
add(a,[rotate(1)],true);
add(b,[rotate(1),rotate(1),rotate(1),rotate(1)],true);
add(b,[rotate(-1),rotate(1),rotate(1)],true);
add(a,[move(1,1),move(1,3),rotate(1)],true);
add(c,[rotate(1)],true);
add({...c,name:'fall-without-runup',layers:[c.layers[0],c.layers[2]]},[rotate(1)],true);
add({...c,name:'fall-then-side-contact',layers:[c.layers[0],{holes:[[3,3]],blocks:[{ice:true,fixed:false,cells:[[0,2]]}]}]},[rotate(1)],true);
add({...c,name:'solid-floor-before-ice',layers:[c.layers[0],{...c.layers[1],holes:[[3,3]]},c.layers[2]]},[rotate(1)],true);
add({name:'chain-ice',n:5,start:[0,4],layers:[{holes:[[4,4]],blocks:[{ice:true,fixed:false,cells:[[2,4]]},{ice:true,fixed:false,cells:[[3,4]]}]}]},[rotate(1)],true);
// The second ice moves after the first is removed; survivor indices must match.
add({name:'removed-piece-index',n:5,start:[0,4],layers:[{holes:[[0,0]],blocks:[{ice:true,fixed:false,cells:[[2,4]]},{fixed:false,cells:[[2,0]]},{ice:true,fixed:false,cells:[[4,0]]}]}]},[rotate(1),move(0,1)],true);
let rng=124031;const rnd=n=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng%n;};
// Deterministic legal walks across sizes and water/no-water variants.
// Choose stages with stable initial ball and several movable ice/ordinary cells.
for(const n of [4,6,8,10,12])for(const waterEnabled of [false,true]){
 const stage={name:'ice-walk-'+n+'-'+waterEnabled,n,start:[n-1,n-1],waterEnabled,layers:[
 {holes:[[0,n-2],[n-2,n-1]],blocks:[{fixed:false,ice:true,cells:[[0,1]]},{fixed:false,cells:[[1,0]]},{fixed:true,cells:[[0,0]]}]},
 {holes:[[0,n-1]],blocks:[{fixed:false,ice:true,cells:[[n-1,1]]},{fixed:false,cells:[[1,1]]}]},
 {holes:[[n-1,0]],blocks:[{fixed:false,ice:true,cells:[[n-2,n-2]]}]}
 ]};
 let s=E.initialFormal(stage);const path=[];
 for(let k=0;k<40&&!s.clear;k++){
  const actions=E.actions(s);
  if(!actions.length)break;
  const start=rnd(actions.length);let ok=false;
  for(let j=0;j<actions.length;j++){
   const a=actions[(start+j)%actions.length],r=E.tryAct(s,a);if(r.status!=='ok')continue;
   path.push(a);s=r.state;ok=true;break;
  }
  if(!ok)break;
 }
 add(stage,path);
}
// Assert fixture paths before Rust runs; invalid paths are test failures, not silently skipped.
for(const c of cases){let s=E.initialFormal(c.stage);for(const a of c.path){const r=E.tryAct(s,a);if(r.status!=='ok')throw Error(c.stage.name+' illegal action '+JSON.stringify(a));s=r.state;}}
console.log(JSON.stringify({cases},null,2));

import {readFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {fixtures} from '../layered-test/natural-game-test.mjs';
const game=createNaturalGame();
const batches=JSON.parse(readFileSync(new URL('../layered-test/natural-generated-stages.json',import.meta.url),'utf8'));
const cases=batches.flatMap(b=>b.stages.map((s,i)=>({name:b.id+'-'+i,...s})));
for(const f of fixtures().filter(f=>f.expected!=='limit'&&f.n!==12)){
 const root=game.initial(f.state), solved=game.solve(root,f.cap);
 cases.push({name:f.name,stage:f.state,path:solved.path,search:solved,proofs:[]});
}
function snapshot(s){
 return {state:s,actions:game.actions(s).map(a=>{
  const r=game.apply(s,a);
  return {action:a,state:r.state,events:[...new Set([...r.events.map(e=>e.kind),...r.proofEvents])].sort()};
 })};
}
console.log(JSON.stringify(cases.map(c=>{
 let s=game.initial(c.stage),steps=[snapshot(s)];
 for(const a of c.path){s=game.apply(s,a).state;steps.push(snapshot(s));}
 return {name:c.name,stage:c.stage,path:c.path,search:c.search,proofs:c.proofs,steps};
})));
